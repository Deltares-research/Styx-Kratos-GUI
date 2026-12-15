"""The project schema — the single source of truth for the model.

Coordinates are X across, Y up and Z out of plane, metres, y = 0 at the ground
datum. A 2D model is the x-y plane at z = 0; a 3D model extrudes it along Z.

Units are the project's own (`Project.unit_system`, `core/model/units.py`): length in metres,
time in seconds, and force and mass in the system's units -- N and kg, or kN and t. Every
value a property set, load or pressure holds is in that system and goes into the deck as
it stands. Property sets hold what Kratos reads: a constitutive law name and a
`Variables` block under Kratos' own names (`KratosPropertySet`).

Part keys (`Project.part_keys`) are the contract with the frozen frontend: each one is a
`userData.key` on a picked mesh, an `obj:` on a model-tree node, and a key in
`App.OBJECT_PROPS`. gmsh physical group names must equal them.
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable, Mapping, Sequence
from typing import Annotated, Any, Literal, NamedTuple

from pydantic import (AfterValidator, BaseModel, Field, SerializerFunctionWrapHandler,
                      ValidationError, computed_field, field_validator, model_serializer,
                      model_validator)

from core.model import migration, polylines, regions, soil_models, solver, units

Hex = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Ident = Annotated[str, Field(min_length=1, max_length=64)]
PositiveSize = Annotated[float, Field(gt=0)]


def _not_blank(name: str) -> str:
    if not name.strip():
        raise ValueError("a name cannot be empty")
    return name


RequiredName = Annotated[str, AfterValidator(_not_blank)]

GIVEN_BODY_NAME = re.compile(r"Part \d+")
"""The name a new soil body is given, `Part 1`, ... (`Project.split_soil`). A body with it
says its layer's or soil surface's name before it (`soil_body_labels`); a body the user
renamed is called by its new name alone."""

ATTACHMENT_TOLERANCE = 1e-6
"""Metres. How close an anchor head must be to a sheet pile to count as on it."""


class Base(BaseModel):
    model_config = {"extra": "forbid"}

class CustomPart(Base):
    key: Ident
    label: str
    color: Hex = "#888888"
    source: Literal["import", "gui"]
    source_file: str | None = None
    recipe: dict | None = None
    imported_from: str | None = None
    """The CAD file an imported part was read from, absolute, when the importer knew it
    (`kratos-cli volume import`; a browser upload names only the file). A model script
    reads it again when the part's .brep is gone (`core.scripting.with_solids`)."""
    # A drawn or imported solid becomes *soil* once it is given a material: it then
    # carries the same strength/stiffness/permeability set as a stack layer and is
    # meshed as a soil body. Left unset, the part stays plain display geometry.
    mat: Ident | None = None
    bbox: tuple[float, float, float, float, float, float] | None = None
    """Where this part is, as (xmin, ymin, zmin, xmax, ymax, zmax) in metres.

    Measured by gmsh when the part is drawn or imported (`primitives.process_creation`,
    `cad_import`), and kept so `Project.extent` knows how far the model reaches without
    reopening every .brep. Optional: a project saved before this was recorded still
    loads, and simply contributes nothing to the extent."""

    def section_outline(self) -> tuple[tuple[tuple[float, float], ...], float, float] | None:
        """Its outline in the x-y section and the z range it spans, when a line can cut it,
        else None.

        A line cuts soil, so the part needs a material, and it cuts across z, so the part
        has to be a prism along z: a `polygon_extrude` swept along z from corners at one z,
        which every 2D soil surface is (`drafts.section_prism`), or a `box`. An imported
        solid, a cylinder or a prism swept another way is left whole."""
        if self.mat is None or not self.recipe:
            return None
        recipe = self.recipe
        try:
            if recipe.get("kind") == "polygon_extrude":
                vertices = recipe["vertices"]
                ex, ey, ez = (float(v) for v in recipe["extrusion"])
                levels = {float(v[2]) for v in vertices}
                if len(vertices) < 3 or abs(ex) > 1e-12 or abs(ey) > 1e-12 \
                        or abs(ez) <= 1e-12 or len(levels) != 1:
                    return None
                z = levels.pop()
                outline = tuple((float(v[0]), float(v[1])) for v in vertices)
                return outline, min(z, z + ez), max(z, z + ez)
            if recipe.get("kind") == "box":
                (x, y, z), (dx, dy, dz) = recipe["origin"], recipe["size"]
                (x0, x1), (y0, y1), (z0, z1) = (sorted((float(a), float(a) + float(d)))
                                                for a, d in ((x, dx), (y, dy), (z, dz)))
                return ((x0, y0), (x1, y0), (x1, y1), (x0, y1)), z0, z1
        except (KeyError, TypeError, ValueError, IndexError):
            return None
        return None


# ── Domain ──────────────────────────────────────────────────────────────────

class Domain(Base):
    x0: float
    x1: float
    z0: float
    z1: float
    y_top: float
    y_bottom: float

    @model_validator(mode="after")
    def _ordered(self) -> Domain:
        if self.x1 <= self.x0 or self.z1 <= self.z0 or self.y_top <= self.y_bottom:
            raise ValueError("domain extents must be strictly increasing (x0<x1, z0<z1, y_bottom<y_top)")
        return self

    @property
    def dx(self) -> float:
        return self.x1 - self.x0

    @property
    def dy(self) -> float:
        return self.y_top - self.y_bottom

    @property
    def dz(self) -> float:
        return self.z1 - self.z0

    @property
    def center(self) -> tuple[float, float, float]:
        return ((self.x0 + self.x1) / 2, (self.y_top + self.y_bottom) / 2,
                (self.z0 + self.z1) / 2)

    def contains_plan(self, x0: float, x1: float, z0: float, z1: float) -> bool:
        """Is this plan rectangle inside the box? Plan is x across, z out of plane."""
        return self.x0 <= x0 and x1 <= self.x1 and self.z0 <= z0 and z1 <= self.z1

    def contains(self, x: float, y: float, z: float) -> bool:
        """Is this point inside the model box? Closed, so a structure may sit on a face."""
        return (self.x0 <= x <= self.x1 and self.y_bottom <= y <= self.y_top
                and self.z0 <= z <= self.z1)


# ── Ground model ────────────────────────────────────────────────────────────

VariableName = Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9_]*$", max_length=96)]
VariableValue = float | int | bool | str | list[float] | list[list[float]]


def _finite(value: object) -> bool:
    if isinstance(value, (bool, str)):
        return True
    if isinstance(value, (int, float)):
        return math.isfinite(value)
    if isinstance(value, list):
        return all(_finite(v) for v in value)
    return True


SOIL_LAW_PAIRS = {law: (dim, model.laws[5 - dim])
                  for model in soil_models.MODELS.values()
                  for dim, law in model.laws.items()}
"""Soil laws that exist in one dimension only: law -> (its dimension, its counterpart),
one pair per soil model (`core/model/soil_models.py`). GeoMechanics registers no 3D
`GeoLinearElastic` law; its one 3D linear elastic soil law is the incremental one. A
project keeps such a law in step with its own dimension
(`Project._soil_laws_follow_the_dimension`), so what it shows is what it writes."""


class KratosPropertySet(Base):
    """What Kratos reads for one property set: a constitutive law and its `Variables`,
    exactly as `MaterialParameters.json` carries them, in the project's unit system.

    Written into the deck as they stand. The exporter adds only what is missing and can
    be derived (`core/kratos/materials.py`), and says so; it never rewrites a value the
    user gave. `tables` is Kratos' own `Tables` block, carried verbatim."""
    constitutive_law: str = Field(min_length=1)
    variables: dict[VariableName, VariableValue] = Field(default_factory=dict)
    tables: dict[str, Any] = Field(default_factory=dict)

    @field_validator("variables")
    @classmethod
    def _finite_values(cls, value: dict) -> dict:
        for name, entry in value.items():
            if not _finite(entry):
                raise ValueError(f"variable {name} must be finite")
        # A drained set's drainage type as it was named before 2026-11-04, from a saved
        # project, a script or a deck: under its name now. Written as it was.
        return soil_models.project_drainage(value)

    def number(self, name: str) -> float | None:
        """A numeric variable, or None when it is absent or not a number."""
        value = self.variables.get(name)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
        return float(value)


class Material(KratosPropertySet):
    """A soil property set. Its law and variables are Kratos'; `r_inter` and
    `interface_permeability` are this application's, the defaults an interface along
    this soil starts from (the Interfaces tab of the material editor)."""

    @model_validator(mode="before")
    @classmethod
    def _old_shape(cls, value: object) -> object:
        """Built from the fields this had before 2026-10-10 (a script written against
        them, say): converted the way a saved project in that shape is (`core/model/migration.py`)."""
        if isinstance(value, dict) and migration.is_old_record("materials", value):
            return migration.without_water(migration.material(value, 2))
        return value

    id: Ident
    name: str
    color: Hex
    r_inter: float = Field(default=0.70, gt=0, le=1)
    interface_permeability: Literal["Neutral", "Drain", "Impermeable"] = "Neutral"

    @model_validator(mode="after")
    def _the_water_is_the_project_s(self) -> Material:
        """Every soil has the same water in its pores, so its density, bulk modulus and
        viscosity are the project's (`Project.fluid`), written into every soil by the
        export. One a soil carried would be a second water nobody sees."""
        own = [name for name in soil_models.WATER if name in self.variables]
        if own:
            raise ValueError(
                f"{', '.join(own)} belong{'s' if len(own) == 1 else ''} to the project's "
                "water, not to a soil: set the water's unit weight, bulk modulus and "
                "viscosity under Water in the material window (`kratos-cli fluid`)")
        return self


class SoilLayer(Base):
    id: Ident
    name: str
    mat: Ident
    top: float       # level (y) of the layer's top, m
    bottom: float    # level (y) of the layer's bottom, m

    @model_validator(mode="after")
    def _positive_thickness(self) -> SoilLayer:
        if self.bottom > self.top:
            raise ValueError(f"layer {self.id}: bottom {self.bottom} above top {self.top}")
        return self


def validate_layer_stack(layers: list[SoilLayer]) -> None:
    """The stack is gap-free: each layer's bottom is the next layer's top."""
    for upper, lower in zip(layers, layers[1:]):
        if abs(upper.bottom - lower.top) > 1e-9:
            raise ValueError(
                f"layer stack is not contiguous: "
                f"{upper.id} bottom {upper.bottom} != {lower.id} top {lower.top}"
            )


# ── Structures ──────────────────────────────────────────────────────────────

class Line(Base):
    """A line in the 2D section: where it crosses a soil layer from one edge to another,
    the layer becomes separate soil bodies (`Project.split_soil`, `core.model.regions`).
    A solid model has the same line, swept across the domain's z range."""
    id: Ident
    name: RequiredName
    points: list[tuple[float, float]]      # in-plane (x, y), metres

    @model_validator(mode="after")
    def _usable_polyline(self) -> Line:
        if len(self.points) < 2:
            raise ValueError(f"line {self.id!r} needs at least two points")
        if not all(math.isfinite(v) for point in self.points for v in point):
            raise ValueError(f"line {self.id!r} has a non-finite coordinate")
        for first, second in zip(self.points, self.points[1:]):
            if first == second:
                raise ValueError(
                    f"line {self.id!r} repeats the point {first}; every segment needs length"
                )
        return self


class SoilBody(Base):
    """A piece of a soil layer, or of a drawn soil surface, that lines or sheet piles cut
    off, with what the user calls it. Its part key is `soil_<layer>__<id>`, or
    `<part>__<id>` for a piece of the custom part `part`, which stages and conditions name.

    `point` lies inside the piece and ties this record to it when the lines change: what
    is cut off by a new line elsewhere leaves this piece, its key and its name alone. A
    script may leave the records out; `Project.split_soil` makes them."""
    id: Ident
    name: RequiredName
    layer: Ident | None = None
    """The layer it is a piece of; or `part` says which drawn soil surface."""
    part: Ident | None = None
    """The custom part (`CustomPart.key`) it is a piece of, when it is not a layer's."""
    point: tuple[float, float]             # in-plane (x, y), metres
    mat: Ident | None = None
    """Its material, in every stage. A record made without one, by a script or by a line
    that cuts a new piece off, takes its layer's or part's then (`Project._split_the_soil`).
    An edit that gives the layer or the part another material gives it to every piece of it
    too (`session._parts_take_their_layers_material`)."""
    removed: bool = False
    """Deleted on its own (`session.remove_body`): the soil there is left out of the model,
    a void, while the rest of its layer or surface stays. The record stays too, so its
    `point` keeps the piece out when the lines change; a piece with no line left to cut it
    off comes back with its layer or surface."""

    @field_validator("id")
    @classmethod
    def _no_separator(cls, value: str) -> str:
        if "__" in value:
            raise ValueError(f"a soil body's id cannot hold '__', which ends the layer's "
                             f"in its key: {value!r}")
        return value

    @model_validator(mode="after")
    def _one_owner(self) -> SoilBody:
        if (self.layer is None) == (self.part is None):
            raise ValueError(f"soil body {self.id!r} needs either a layer or a part, "
                             "and not both")
        return self

    @model_serializer(mode="wrap")
    def _leave_out_the_other_owner(self, handler: SerializerFunctionWrapHandler) -> dict:
        """Only the owner it has, and `removed` only on a removed piece, so a file written
        before pieces of parts, or before a piece could be removed, reads the same."""
        data = handler(self)
        return {key: value for key, value in data.items()
                if (value is not None or key not in ("layer", "part"))
                and (value or key != "removed")}

    @property
    def owner_key(self) -> str:
        """The part key of what it is a piece of: `soil_<layer>`, or the custom part's."""
        return f"soil_{self.layer}" if self.layer is not None else str(self.part)

    @property
    def key(self) -> str:
        """Its part key, `<owner key>__<id>`."""
        return f"{self.owner_key}__{self.id}"


class SoilPiece(NamedTuple):
    """One closed piece of soil, as `Project.split_soil` finds it."""
    key: str
    layer: SoilLayer | None
    """The layer it is a piece of; `None` for a piece of a drawn soil surface (`part`)."""
    piece: regions.Piece
    body: SoilBody | None
    """Its record; `None` for a layer in one piece, which is its own body."""
    part: CustomPart | None = None
    """The drawn soil surface it is a piece of, when it is not a layer's."""
    z: tuple[float, float] | None = None
    """The z range a piece of a part spans (`CustomPart.section_outline`); a layer's piece
    spans the domain."""

    @property
    def owner_key(self) -> str:
        if self.layer is not None:
            return f"soil_{self.layer.id}"
        assert self.part is not None
        return self.part.key

    @property
    def owner_name(self) -> str:
        if self.layer is not None:
            return self.layer.name
        assert self.part is not None
        return self.part.label

    @property
    def owner_mat(self) -> str:
        if self.layer is not None:
            return self.layer.mat
        assert self.part is not None and self.part.mat is not None
        return self.part.mat


class Excavation(Base):
    """The void of the full build's demo pit, cut down to its floor. A layered model has
    none: its soil is split with lines. A saved layered project's pit becomes lines when it
    is opened (`Project._a_layered_model_has_no_pit`)."""
    x0: float
    x1: float
    z0: float
    z1: float
    floor_y: float
    """The floor. Always `levels[-1]` -- see `_levels_are_the_truth`."""

    levels: list[float] = Field(default_factory=list)
    """The levels the pit was dug to, shallowest first, each strictly below the last: what
    a saved layered project's lines are made from. The full build takes one, its floor,
    and a project written before this field reads as `[floor_y]`."""

    @model_validator(mode="before")
    @classmethod
    def _reconcile_floor_and_levels(cls, value: object) -> object:
        """Keep `floor_y` and `levels` from ever disagreeing, without guessing.

        Two fields describing one hole can drift, so the pair is reconciled on the way
        in. Three cases, and the third is the reason this is not a one-liner:

        *   **No `levels`** -- every project saved before this field. It becomes a
            single lift at `floor_y`, so old files keep opening.
        *   **They agree, or only `levels` is given** -- `floor_y` is (re)derived from
            the last level. This is the round-trip case, and the common one.
        *   **They disagree** -- refused, whatever the level count. Which field the
            caller meant to edit is not knowable from the payload, and silently
            rewriting the one they just changed is the outcome that must not happen.
            Editing the pit floor therefore means editing `levels`, and omitting
            `floor_y` is always allowed.
        """
        if not isinstance(value, dict):
            return value
        levels, floor = value.get("levels"), value.get("floor_y")
        if not levels:
            return value if floor is None else {**value, "levels": [floor]}
        if floor is None or floor == levels[-1]:
            return {**value, "floor_y": levels[-1]}
        raise ValueError(
            f"excavation floor_y ({floor}) disagrees with the last of its "
            f"{len(levels)} levels ({levels[-1]}); edit levels, which floor_y follows"
        )

    @model_validator(mode="after")
    def _ordered(self) -> Excavation:
        if self.x1 <= self.x0 or self.z1 <= self.z0:
            raise ValueError("excavation extents must be strictly increasing")
        if not all(math.isfinite(level) for level in self.levels):
            raise ValueError("excavation levels must all be finite")
        for upper, lower in zip(self.levels, self.levels[1:]):
            if lower >= upper:
                raise ValueError(
                    f"excavation levels must descend: {lower} does not lie below "
                    f"{upper}"
                )
        return self


class Wall(Base):
    """Retaining wall ring around the excavation, built outboard of the pit face."""
    thickness: float = Field(gt=0)
    top_y: float
    toe_y: float

    @model_validator(mode="after")
    def _ordered(self) -> Wall:
        if self.top_y <= self.toe_y:
            raise ValueError("wall top must be above its toe")
        return self


class Struts(Base):
    xs: list[float]
    y: float
    radius: float = Field(gt=0)
    overhang: float = Field(default=0.8, ge=0)   # extension past each pit face, m
    waler_width: float = Field(default=0.5, gt=0)
    waler_height: float = Field(default=0.6, gt=0)
    waler_offset: float = Field(default=0.5, gt=0)  # waler axis, outboard of the pit face


class AnchorRows(Base):
    """The seeded 3D anchor rows: aggregate display geometry, not individual members.

    Renamed from `Anchors` when `anchors` became the first-class collection below. It
    still draws the 3D cylinders under the part key `anchors`, exactly as before; only
    the project field moved, and `Project._migrate` accepts the old name.
    """
    xs: list[float]
    head_y: float
    length: float = Field(gt=0)
    inclination_deg: float = Field(gt=0, lt=90)
    radius: float = Field(gt=0)
    head_offset: float = Field(default=0.4, ge=0)
    """Anchor head position, measured inward from the wall's *outer* face.

    The head bears on the wall, so it sits within the wall thickness; the first
    `(thickness - head_offset) / cos(inclination)` of each shaft is embedded in wall
    material rather than soil.
    """


class Piles(Base):
    xs: list[float]
    zs: list[float]
    radius: float = Field(gt=0)
    length: float = Field(gt=0)
    top_y: float


class PointLoad(Base):
    id: Ident
    name: str
    kind: Literal["point"] = "point"
    x: float
    y: float
    thickness: float = Field(default=0.25, gt=0)
    components: tuple[float, float]  # in-plane x/y, a force
    distribution: Literal["Uniform"] = "Uniform"
    active: bool = True
    derived_from: Ident | None = None
    """The load in the other dimension this one is the translation of, if any.

    A surface load and a line load are one load seen from two dimensions, and both
    records are kept so a round trip does not widen the footprint (`core/model/load_translation.py`).
    Set on the *derived* record only; the one the user authored carries None."""

    @model_validator(mode="after")
    def _valid_condition(self) -> PointLoad:
        if not all(math.isfinite(value) for value in (self.x, self.y)):
            raise ValueError("point load coordinates must be finite")
        if not all(math.isfinite(value) for value in self.components):
            raise ValueError("load components must be finite")
        return self


class LineLoad(Base):
    id: Ident
    name: str
    kind: Literal["line"] = "line"
    x0: float
    x1: float
    y: float
    """The elevation at `x0`."""
    y1: float | None = None
    """The elevation at `x1` of a load on a sloping line: the straight line from
    `(x0, y)` to `(x1, y1)`. None -- what every load saved before this field reads as --
    is a level load at `y`."""
    thickness: float = Field(default=0.15, gt=0)
    components: tuple[float, float]  # in-plane x/y, a force per length along the line
    distribution: Literal["Uniform"] = "Uniform"
    active: bool = True
    derived_from: Ident | None = None
    """The load in the other dimension this one is the translation of, if any.

    A surface load and a line load are one load seen from two dimensions, and both
    records are kept so a round trip does not widen the footprint (`core/model/load_translation.py`).
    Set on the *derived* record only; the one the user authored carries None."""

    @model_validator(mode="after")
    def _valid_condition(self) -> LineLoad:
        if self.x1 <= self.x0:
            raise ValueError("line load extents must be strictly increasing")
        if not all(math.isfinite(value) for value in (self.x0, self.x1, self.y, self.end_y)):
            raise ValueError("line load coordinates must be finite")
        if not all(math.isfinite(value) for value in self.components):
            raise ValueError("load components must be finite")
        return self

    @property
    def end_y(self) -> float:
        """The elevation at `x1`."""
        return self.y if self.y1 is None else self.y1

    @property
    def level(self) -> bool:
        """Whether the load lies level, at `y` all the way."""
        return self.end_y == self.y

    def distance_to(self, x: float, y: float) -> float:
        """How far `(x, y)` is from the loaded stretch, ends included."""
        dx, dy = self.x1 - self.x0, self.end_y - self.y
        t = ((x - self.x0) * dx + (y - self.y) * dy) / (dx * dx + dy * dy)
        t = min(1.0, max(0.0, t))
        return math.hypot(x - (self.x0 + t * dx), y - (self.y + t * dy))


class SurfaceLoad(Base):
    id: Ident
    name: str
    kind: Literal["surface"] = "surface"
    x0: float
    x1: float
    z0: float
    z1: float
    y: float | None = None
    """The elevation the pad lies at. None means the top of the model.

    Carried rather than rederived because rederiving it is not exact: `ground_y` is
    built from gmsh bounding boxes, which are padded by 1e-7, so a pad placed there
    floats just above the face it is meant to imprint. A translated load keeps the
    elevation of the line load it came from, which is on the face by construction.

    None is what every project saved before this field reads as, and it still means
    what it always did."""
    thickness: float = Field(gt=0)
    components: tuple[float, float, float]  # world x/y/z, a stress; y is vertical
    distribution: Literal["Uniform"] = "Uniform"
    active: bool = True
    derived_from: Ident | None = None
    """The load in the other dimension this one is the translation of, if any.

    A surface load and a line load are one load seen from two dimensions, and both
    records are kept so a round trip does not widen the footprint (`core/model/load_translation.py`).
    Set on the *derived* record only; the one the user authored carries None."""

    @model_validator(mode="after")
    def _valid_condition(self) -> SurfaceLoad:
        if self.x1 <= self.x0 or self.z1 <= self.z0:
            raise ValueError("load footprint extents must be strictly increasing")
        if not all(math.isfinite(value) for value in self.components):
            raise ValueError("load components must be finite")
        return self


class BeamSection(KratosPropertySet):
    """A reusable structural profile, shared by every sheet pile and member that uses it.

    One `MaterialParameters.json` entry per part that uses it, with these variables
    (`YOUNG_MODULUS`, `POISSON_RATIO`, `DENSITY`, `CROSS_AREA`, `I33`, and in 3D `I22`,
    `TORSIONAL_INERTIA`; `AREA_EFFECTIVE_Y/Z` for shear). Values are per member: in 2D
    the exporter divides the extensive ones by `spacing` to give the metre run plane
    strain models -- geometry, not a unit conversion.
    """

    @model_validator(mode="before")
    @classmethod
    def _old_shape(cls, value: object) -> object:
        """Built from the fields this had before 2026-10-10 (a script written against
        them, say): converted the way a saved project in that shape is (`core/model/migration.py`)."""
        if migration.is_old_record("beam_sections", value):
            return migration.CONVERTERS['beam_sections'](value)
        return value

    id: Ident
    name: str
    constitutive_law: str = Field(default="TimoshenkoBeamElasticConstitutiveLaw", min_length=1)
    spacing: float = Field(default=1.0, gt=0)
    """Out-of-plane spacing in metres. 1.0 is a continuous wall -- the usual sheet
    pile -- and a larger value smears a discrete row of piles over the plane. A
    plane-strain device: a 3D member is discrete already, and ignores it."""


class Beam(Base):
    """One sheet pile: an open polyline meshed as 1D structural elements.

    Dimension-native, exactly like a 2D load (see `LineLoad`): the points are in-plane
    `(x, y)` only, with no hidden `z`. The section plane's own offset places the curve
    in the 3D build workspace; it is never stored on the record.
    """
    id: Ident
    name: str
    kind: Literal["beam"] = "beam"
    """Defaulted, so every project saved before the 3D kinds existed still loads as
    the 2D sheet pile it was written as."""
    section: Ident
    points: list[tuple[float, float]]      # in-plane (x, y), metres
    active: bool = True
    derived_from: Ident | None = None
    """The structure in the other dimension this one is the translation of, if any.

    A sheet pile and a wall panel are one wall seen from two dimensions, and both
    records are kept so a plan footprint survives a trip through the section, which has
    no z to remember it by (`core/model/wall_translation.py`). Set on the *derived* record only."""

    @model_validator(mode="after")
    def _usable_polyline(self) -> Beam:
        if len(self.points) < 2:
            raise ValueError(f"beam {self.id!r} needs at least two points")
        if not all(math.isfinite(v) for point in self.points for v in point):
            raise ValueError(f"beam {self.id!r} has a non-finite coordinate")
        for first, second in zip(self.points, self.points[1:]):
            if first == second:
                raise ValueError(
                    f"beam {self.id!r} repeats the point {first}; every segment needs length"
                )
        return self


class AnchorSection(KratosPropertySet):
    """A reusable tendon or bar, shared by every anchor installed with it
    (`YOUNG_MODULUS`, `CROSS_AREA`, `DENSITY`, per anchor).

    `spacing` matters more here than for a sheet pile: anchors are discrete members at
    centres along the wall, and plane strain smears them over a metre run.
    """

    @model_validator(mode="before")
    @classmethod
    def _old_shape(cls, value: object) -> object:
        """Built from the fields this had before 2026-10-10 (a script written against
        them, say): converted the way a saved project in that shape is (`core/model/migration.py`)."""
        if migration.is_old_record("anchor_sections", value):
            return migration.CONVERTERS['anchor_sections'](value)
        return value

    id: Ident
    name: str
    constitutive_law: str = Field(default="TrussConstitutiveLaw", min_length=1)
    spacing: float = Field(default=2.5, gt=0)
    tension_limit: float | None = Field(default=None, gt=0)
    """Force per anchor, in the project's units. A design value Kratos has no property
    for; kept in the project and named in the export's warnings."""
    compression_limit: float | None = Field(default=None, gt=0)
    """Left None for a tendon, which takes no compression at all."""


class GroutSection(KratosPropertySet):
    """The grout body of a ground anchor: a reusable material, shared by every grouted
    anchor installed with it (`Anchor.grout`).

    A grouted anchor is two parts in the deck, as GeoMechanics' own `grouted_anchor`
    test writes it: the free length, a truss of the anchor's tendon from the head to
    where the grout begins, bonded to nothing on the way; and the grout body, a truss of
    this material along the last `Anchor.grout_length` metres, on nodes of its own, tied
    to the soil around it by a line interface (`core.kratos.writer._grout_bodies`).

    `variables` are the body's truss (`YOUNG_MODULUS`, `DENSITY`, per anchor): the
    composite stiffness of the tendon and the grout around it. Its `CROSS_AREA` is not
    one of them: it is always that of the `diameter` (pi d^2 / 4), as the interface's
    `GEO_CONTACT_SURFACE_PERIMETER` is always pi d, so the two cannot disagree. A
    stiffer or softer body is a `YOUNG_MODULUS`. In 2D both are smeared over the
    spacing of the anchor's tendon, as the tendon's own area is.

    `interface` is the contact between the body and the soil, an interface material
    (`InterfaceSection`). None is a contact derived from the soil the body runs
    through, as an interface material that leaves its numbers out is, of the law
    `contact_law`: elastic, its stiffness the soil's, or Coulomb, which slips at the
    soil's strength reduced by its Rinter as well. A linear elastic soil has no strength
    to give, so a Coulomb contact through one needs an interface material of its own.

    The perimeter scaling needs a Kratos with `GEO_CONTACT_SURFACE_PERIMETER`
    (KratosMultiphysics PR 14950); one without it refuses the deck.
    """
    id: Ident
    name: str
    constitutive_law: str = Field(default="TrussConstitutiveLaw", min_length=1)
    diameter: float = Field(default=0.15, gt=0)
    """Metres: the grout body's own diameter, which its area and perimeter are of."""
    interface: Ident | None = None
    """The interface material of the contact with the soil, or None for one derived from
    the soil, of `contact_law`."""
    contact_law: str = migration.INTERFACE_LAW
    """The law of the contact derived from the soil: the elastic interface law, or a
    Coulomb one (`migration.COULOMB_INTERFACE_LAWS`). Not read when `interface` names an
    interface material, which has a law of its own."""

    @field_validator("contact_law")
    @classmethod
    def _an_interface_law(cls, value: str) -> str:
        laws = (migration.INTERFACE_LAW, *migration.COULOMB_INTERFACE_LAWS)
        if value not in laws:
            raise ValueError(f"a grout's contact law is one of {', '.join(laws)}, "
                             f"not {value!r}")
        return value

    @model_validator(mode="after")
    def _area_of_the_diameter(self) -> "GroutSection":
        if "CROSS_AREA" in self.variables:
            raise ValueError(
                f"grout {self.id!r} has a CROSS_AREA; a grout body's area is that of its "
                f"diameter, which is set instead (a stiffer body is a YOUNG_MODULUS)")
        return self

    @property
    def perimeter(self) -> float:
        """Metres: the grout body's skin per metre of its length, per anchor."""
        return math.pi * self.diameter

    @property
    def area(self) -> float:
        """Square metres: the grout body's section, per anchor."""
        return math.pi * self.diameter ** 2 / 4.0


AnchorEnd = Literal["free", "fixed"]
"""What an anchor end is joined to: the mesh ("free") -- for a head the structure it is
on, or else the soil; for a tail the soil -- or nothing, held in place ("fixed")."""

TailEnd = Literal["free", "fixed", "grouted"]
"""What a 2D anchor's tail is joined to: as `AnchorEnd`, or the soil along a grout body
("grouted", `Anchor.grout_length`)."""


class Anchor(Base):
    """One anchor: a two-node tie from its head to its tail.

    A single `LinearTrussElement2D2N`. What each end is joined to is `head_end` and
    `tail_end`. A free head on a sheet pile shares the beam's node; a free head on no
    pile is a node of the soil mesh (`Project.anchor_on_structure`). A free tail is a
    node of the soil mesh, so the tie pulls on the soil there. A fixed end belongs to no
    other element and is held by its own node group, the formulation Kratos' reference
    decks write for the tail, which idealises the grouted body as a fixed point.

    Dimension-native `(x, y)` like every other 2D record.
    """
    id: Ident
    name: str
    kind: Literal["anchor"] = "anchor"
    section: Ident
    head: tuple[float, float]
    tail: tuple[float, float]
    prestress: float = 0.0
    """Kratos' `TRUSS_PRESTRESS_PK2` for this anchor, a stress in the project's units,
    positive in tension (smeared by the tendon's spacing in 2D, like its area). Per
    anchor rather than per section: two anchors of the same tendon are routinely
    stressed differently, and each anchor is its own property set in the deck."""
    head_end: AnchorEnd = "free"
    """"free": the head is a node of the structure it is on, or of the soil mesh.
    "fixed": the head is in no element and held in place, and is not snapped onto a
    structure. A record that does not say is free, which is what every head was before
    the choice existed."""
    tail_end: TailEnd = "fixed"
    """"free": the tail is a node of the soil mesh. "fixed": the tail is in no element
    and held in place. "grouted": the last `grout_length` metres are a grout body of
    the material `grout`, tied to the soil along its length (`GroutSection`). A new
    anchor is free (`core.model.drafts.anchor`, `App.Anchors.draft`); a record that does
    not say is fixed, which is what every anchor was before the choice existed, so a
    project saved then gives the same results."""
    grout: Ident | None = None
    """The grout material (`Project.grout_sections`) of a grouted tail. Kept when the
    tail is made free or fixed, so switching back finds it again."""
    grout_length: float = Field(default=0.0, ge=0)
    """Metres, along the anchor from the tail towards the head: the grout body of a
    grouted tail. The rest, from the head, is the free length."""
    active: bool = True

    @model_validator(mode="after")
    def _usable_line(self) -> Anchor:
        if not all(math.isfinite(v) for v in self.head + self.tail):
            raise ValueError(f"anchor {self.id!r} has a non-finite coordinate")
        if self.head == self.tail:
            raise ValueError(f"anchor {self.id!r} must have a non-zero length")
        if not math.isfinite(self.prestress):
            raise ValueError(f"anchor {self.id!r} has a non-finite prestress")
        if not math.isfinite(self.grout_length):
            raise ValueError(f"anchor {self.id!r} has a non-finite grout length")
        if self.grouted:
            if self.grout is None:
                raise ValueError(f"anchor {self.id!r} has a grouted tail but no grout "
                                 "material")
            if not 0.0 < self.grout_length < self.length - GROUT_FREE_MINIMUM:
                raise ValueError(
                    f"anchor {self.id!r} has a grout length of {self.grout_length:g} m; "
                    f"it has to be more than 0 and leave a free length of at least "
                    f"{GROUT_FREE_MINIMUM:g} m of the anchor's {self.length:g} m")
        return self

    @property
    def grouted(self) -> bool:
        return self.tail_end == "grouted"

    @property
    def length(self) -> float:
        return math.dist(self.head, self.tail)

    @property
    def grout_start(self) -> tuple[float, float]:
        """Where the grout body begins: `grout_length` back from the tail towards the
        head. The free length runs from the head to here."""
        fraction = self.grout_length / self.length
        return (self.tail[0] + (self.head[0] - self.tail[0]) * fraction,
                self.tail[1] + (self.head[1] - self.tail[1]) * fraction)


GROUT_FREE_MINIMUM = 0.01
"""Metres: the shortest free length a grouted anchor may keep, so the free truss from
the head to the grout body has a length."""

GROUT_SUFFIX = "__grout"
"""The key of a grouted anchor's grout body, after the anchor's id: the curve the soil
mesh is given along it (`solid_model._embed_beams`) and the deck's parts of it
(`core.kratos.writer._grout_bodies`). Not a part key: the anchor is the part."""



STRETCH_TOLERANCE = 1e-6
"""Metres. How close From and To must be to the pile, and how much two interfaces on
one face may overlap before they are refused. The window and `drafts.interface` snap a
typed point onto the pile first (`drafts.STRETCH_SNAP`), so a stored one is on it."""


FACE_ORDER = ("left", "right", "below", "above")
"""The faces in the order a refusal names the first of two (`App.Interfaces`, too)."""


def _xy(point: Sequence[float]) -> str:
    return "(" + ", ".join(f"{value:g}" for value in point) + ")"


def _runs_along(line: Sequence[Sequence[float]], pile: Sequence[Sequence[float]]) -> bool:
    """Whether some segment of `line` lies on a segment of `pile` over a length."""
    for a, b in zip(line, line[1:]):
        for c, d in zip(pile, pile[1:]):
            dx, dy = d[0] - c[0], d[1] - c[1]
            size = math.hypot(dx, dy)
            if size == 0.0:
                continue
            off = [abs(dx * (p[1] - c[1]) - dy * (p[0] - c[0])) / size for p in (a, b)]
            if max(off) > STRETCH_TOLERANCE:
                continue
            along = sorted(((p[0] - c[0]) * dx + (p[1] - c[1]) * dy) / size for p in (a, b))
            if min(along[1], size) - max(along[0], 0.0) > STRETCH_TOLERANCE:
                return True
    return False


# ── Interfaces ──────────────────────────────────────────────────────────────
#
# An interface is the sliding, opening contact between a structure and the ground it
# stands in. Kratos models it as a *zero-thickness* element: two coincident faces whose
# nodes are separate, so the wall and the soil can move relative to one another instead
# of being welded together the way `_embed_beams` leaves them.
#
# The formulation is read off Kratos' reference decks, which are exactly this: the sheet
# pile owns its own nodes, each side of the soil owns a duplicate set, and one
# `Geo_UPwLineInterfacePlaneStrainDiffOrderElement3Plus3N` per side per beam segment
# ties them together. See the element table in core/kratos/writer.py and the node split in
# core/kratos/interfaces.py.


class InterfaceSection(KratosPropertySet):
    """A reusable interface property set, shared by every interface using it.

    Its variables are Kratos' (`INTERFACE_NORMAL_STIFFNESS`, `INTERFACE_SHEAR_STIFFNESS`,
    `GEO_COHESION`, `GEO_FRICTION_ANGLE`, ...). Any left out are derived at export from
    the soil the contact runs against -- shear stiffness its shear modulus over
    `virtual_thickness`, normal ten times that, strength the soil's reduced by `r_inter`
    -- which is what `core/kratos/materials.py` does and where the reasoning lives.

    *Which* soil is the adjacent body's by default, one property set per body, as the
    reference deck does it. `material` overrides that for the whole contact.
    """

    @model_validator(mode="before")
    @classmethod
    def _old_shape(cls, value: object) -> object:
        """Built from the fields this had before 2026-10-10 (a script written against
        them, say): converted the way a saved project in that shape is (`core/model/migration.py`)."""
        if migration.is_old_record("interface_sections", value):
            return migration.CONVERTERS['interface_sections'](value)
        return value

    id: Ident
    name: str
    constitutive_law: str = Field(default="GeoIncrementalLinearElasticInterfaceLaw",
                                  min_length=1)
    material: Ident | None = None
    """One soil for the whole contact, overriding the per-body default."""
    r_inter: float | None = Field(default=None, gt=0, le=1)
    """The strength reduction for the whole contact. None -- each stretch of contact takes
    the Rinter of the soil it runs against (`Material.r_inter`). That is the rule here and
    the one Kratos' Mohr-Coulomb staged-excavation reference follows: a clay and a
    sand along the same wall are reduced by different factors."""
    virtual_thickness: float = Field(default=1.0, gt=0)       # m
    """The element size normal to the interface, which the derived stiffnesses are the
    soil's shear modulus over. 1.0 is the reference deck's own."""
    permeability: Literal["Neutral", "Drain", "Impermeable"] = "Neutral"


class Interface(Base):
    """One interface: a line along which the mesh is split and re-tied by contact.

    Two ways to place one, and exactly one of them per record:

    *   `structure` names a sheet pile. The interface runs the whole pile, or the part
        of it between the two points of `stretch`, and `side` says which of the two
        soils is unglued from it. This is the usual arrangement -- a wall slides
        against the ground on both faces.
    *   `points` is a free polyline in the section, which splits soil from soil: an
        excavation face, a slip surface, a lining. There is no structure in the middle,
        so one soil keeps the original nodes and the other is detached; `side` says
        which, and `both` is meaningless without a structure to sit between them.

    `side` names a face as the screen shows it, whichever way the line was drawn: for a
    line steeper than 45 degrees "left" is the face toward -x and "right" the face toward
    +x; for a flatter line the faces are "below" and "above" (`core.model.polylines`).
    The deck's `_Left_face` and `_Right_face` parts and the Kratos-side
    InterfaceInserter use the same words. `Project` turns a "left" on a flat line into
    "below", and back, so a record follows its line when the line is changed.

    Dimension-native `(x, y)`, like every other 2D record. Interfaces are plane strain
    only -- see core/kratos/writer.py's `INTERFACES` table for why.
    """
    id: Ident
    name: str
    kind: Literal["interface"] = "interface"
    section: Ident
    structure: Ident | None = None
    points: list[tuple[float, float]] | None = None
    side: Literal["both", "left", "right", "below", "above"] = "both"
    stretch: tuple[tuple[float, float], tuple[float, float]] | None = None
    """From and To: the two points on the pile between which the interface runs, or
    None for the whole pile. Only with `structure`. `Project` checks that both are on
    the pile and saves a stretch from one end of the pile to the other as None."""
    active: bool = True

    @model_validator(mode="after")
    def _usable_line(self) -> Interface:
        if (self.structure is None) == (self.points is None):
            raise ValueError(
                f"interface {self.id!r} needs either a structure to follow or its own "
                "points, and not both"
            )
        if self.stretch is not None:
            if self.structure is None:
                raise ValueError(
                    f"interface {self.id!r} has From and To but follows no sheet pile; "
                    "From and To are points on the pile it follows"
                )
            start, end = self.stretch
            if not all(math.isfinite(v) for v in start + end):
                raise ValueError(f"interface {self.id!r} has a non-finite From or To")
            if start == end:
                raise ValueError(
                    f"interface {self.id!r} has From and To at the same point; the part "
                    "of the pile it holds needs length"
                )
        if self.structure is None:
            if self.side == "both":
                raise ValueError(
                    f"interface {self.id!r} has no structure between its two sides, so "
                    "it must detach one of them: set side to 'left' or 'right'"
                )
            points = self.points or []
            if len(points) < 2:
                raise ValueError(f"interface {self.id!r} needs at least two points")
            if not all(math.isfinite(v) for point in points for v in point):
                raise ValueError(f"interface {self.id!r} has a non-finite coordinate")
            for first, second in zip(points, points[1:]):
                if first == second:
                    raise ValueError(
                        f"interface {self.id!r} repeats the point {first}; every "
                        "segment needs length"
                    )
        return self


class NormalLoad(Base):
    """A pressure load normal to a free polyline -- an exposed excavation face, a
    sloped boundary -- rather than a fixed x/y vector on a flat horizontal run like
    `LineLoad`.

    Dimension-native `(x, y)`, like a free `Interface`'s points: 2D (plane strain)
    only, with no 3D translation -- `Project.active_normal_loads` is gated the same
    way `active_interfaces` is. The line is embedded into the section the same way a
    free interface's is (`core/geometry/solid_model.py:_embed_beams`), and its condition is harvested
    directly off that embedding (`core/kratos/writer.py:_normal_load_conditions`) rather than
    by scanning the boundary at a fixed elevation the way `LineLoad` is, which is what
    lets it run down a vertical face.

    Two ways to size it, picked by `fluid_pressure_type`, matching Kratos
    GeoMechanics' own `ApplyNormalLoadTableProcess`:

    *   `"Hydrostatic"` derives the pressure from a water level at export time -- zero at
        the level, increasing with depth below it. The level is the load's own
        `reference_coordinate`, which a new load is given (`drafts.normal_load`); one
        saved without it reads `Project.water`. This is a staged excavation's
        `WaterLoad_StageN` arrangement.
    *   `"Uniform"` applies `pressure` everywhere along the line instead, for a load
        that is not water: a surcharge normal to a sloped face, say.
    """
    id: Ident
    name: str
    kind: Literal["normal"] = "normal"
    points: list[tuple[float, float]]
    fluid_pressure_type: Literal["Uniform", "Hydrostatic"] = "Uniform"
    """`"Uniform"` by default, so a load given a magnitude applies it. Hydrostatic is
    the water case and derives the pressure from `Project.water` instead, ignoring
    `pressure` -- the wrong thing to fall into without asking for it."""
    pressure: float = 0.0
    """A stress in the project's units, compression positive. Read only when `fluid_pressure_type` is
    `"Uniform"`; a hydrostatic load is derived from its water level instead."""
    reference_coordinate: float | None = None
    """The water level of a hydrostatic load, m, under the name Kratos'
    `ApplyNormalLoadTableProcess` gives it. `None`, which only a load saved before the
    level was copied in has, is the project's own (`Project.water`). Read only when
    `fluid_pressure_type` is `"Hydrostatic"`."""
    active: bool = True

    @model_validator(mode="before")
    @classmethod
    def _drop_indicator_thickness(cls, value: object) -> object:
        """A normal load used to carry a `thickness`, for a strip drawn along its line
        the way a line load's pad is drawn. The strip stood proud of the model -- a bar
        laid on top of the loaded face rather than a load applied to it -- and the
        arrows say the same thing better, so it is gone. Saved projects still carry the
        field, and `extra: forbid` would refuse them over a number nothing reads."""
        if isinstance(value, dict) and "thickness" in value:
            value = {k: v for k, v in value.items() if k != "thickness"}
        return value

    @model_validator(mode="after")
    def _usable_polyline(self) -> NormalLoad:
        if len(self.points) < 2:
            raise ValueError(f"normal load {self.id!r} needs at least two points")
        if not all(math.isfinite(v) for point in self.points for v in point):
            raise ValueError(f"normal load {self.id!r} has a non-finite coordinate")
        for first, second in zip(self.points, self.points[1:]):
            if first == second:
                raise ValueError(
                    f"normal load {self.id!r} repeats the point {first}; every "
                    "segment needs length"
                )
        if not math.isfinite(self.pressure):
            raise ValueError(f"normal load {self.id!r} has a non-finite pressure")
        if self.reference_coordinate is not None and not math.isfinite(
                self.reference_coordinate):
            raise ValueError(f"normal load {self.id!r} has a non-finite water level")
        return self


# ── 3D structures ───────────────────────────────────────────────────────────
#
# A 3D wall is not a 2D sheet pile one dimension up. In plan it is a panel: a footprint
# swept between two levels, carrying a thickness rather than an area and inertia per
# metre run, and meshed as shells. A bored pile or king post, on the other hand, really
# is a 1D member in space and keeps the sheet pile's profile library.
#
# Both live in `beams[]` beside the 2D `Beam`, discriminated by `kind`, exactly as
# `loads[]` already holds three kinds. Records stay dimension-native: a 2D pile keeps
# its `(x, y)` polyline and is untouched by any of this.
#
# No 3D element class is pinned by a reference deck here -- every reference deck is
# plane strain. See plan/structure-mode-implementation-plan.md and the element tables
# in core/kratos/writer.py, which name every unconfirmed choice in one place.


class PanelSection(KratosPropertySet):
    """A reusable wall property set, shared by every panel built with it
    (`YOUNG_MODULUS`, `POISSON_RATIO`, `DENSITY`, `THICKNESS`). The 3D counterpart of
    `BeamSection`: a shell is defined by a thickness, not an area and inertia."""

    @model_validator(mode="before")
    @classmethod
    def _old_shape(cls, value: object) -> object:
        """Built from the fields this had before 2026-10-10 (a script written against
        them, say): converted the way a saved project in that shape is (`core/model/migration.py`)."""
        if migration.is_old_record("panel_sections", value):
            return migration.CONVERTERS['panel_sections'](value)
        return value

    id: Ident
    name: str
    constitutive_law: str = Field(default="LinearElasticPlaneStress2DLaw", min_length=1)

    @classmethod
    def from_beam_section(cls, section: BeamSection, id: str, name: str) -> PanelSection:
        """The shell a pile's profile becomes when its wall is swept into the solid
        model. `CROSS_AREA` per metre run is exactly a thickness in metres -- the
        plane-strain reduction of a plate, read backwards -- and the rest carry over."""
        mapping = {"YOUNG_MODULUS": "YOUNG_MODULUS", "POISSON_RATIO": "POISSON_RATIO",
                   "DENSITY": "DENSITY", "CROSS_AREA": "THICKNESS"}
        variables = {mapping[k]: v for k, v in section.variables.items() if k in mapping}
        return cls(id=id, name=name, variables=_ordered_like(variables, mapping.values()))


def _ordered_like(variables: dict, order) -> dict:
    return {k: variables[k] for k in order if k in variables}


class Panel(Base):
    """One 3D sheet-pile wall: a plan footprint swept from `y_top` down to `y_toe`.

    The footprint is `(x, z)` in plan and the sweep is vertical, which is what a sheet
    pile wall is: the surface it leaves behind is fragmented into the soil volume so
    both share their nodes, the same conformity the 2D pile gets from `_embed_beams`.
    """
    id: Ident
    name: str
    kind: Literal["panel"] = "panel"
    section: Ident
    footprint: list[tuple[float, float]]   # plan (x, z), metres
    y_top: float
    y_toe: float
    active: bool = True
    derived_from: Ident | None = None
    """The structure in the other dimension this one is the translation of, if any.

    A sheet pile and a wall panel are one wall seen from two dimensions, and both
    records are kept so a plan footprint survives a trip through the section, which has
    no z to remember it by (`core/model/wall_translation.py`). Set on the *derived* record only."""

    @model_validator(mode="after")
    def _usable_sweep(self) -> Panel:
        if len(self.footprint) < 2:
            raise ValueError(f"panel {self.id!r} needs at least two points")
        if not all(math.isfinite(v) for point in self.footprint for v in point):
            raise ValueError(f"panel {self.id!r} has a non-finite coordinate")
        if not (math.isfinite(self.y_top) and math.isfinite(self.y_toe)):
            raise ValueError(f"panel {self.id!r} has a non-finite level")
        for first, second in zip(self.footprint, self.footprint[1:]):
            if first == second:
                raise ValueError(
                    f"panel {self.id!r} repeats the point {first}; every segment needs "
                    "a zero-length-free run"
                )
        if self.y_top <= self.y_toe:
            raise ValueError(f"panel {self.id!r} must have its top above its toe")
        return self

    def height(self) -> float:
        return self.y_top - self.y_toe


class Member(Base):
    """One 3D structural member: a bored pile, king post or strut, meshed as 1D beams.

    The 3D sibling of `Beam`, and it shares `beam_sections`: a member is the same
    profile a 2D pile is drawn with, standing in space rather than in a section.
    """
    id: Ident
    name: str
    kind: Literal["member"] = "member"
    section: Ident
    points: list[tuple[float, float, float]]   # world (x, y, z), metres
    active: bool = True
    derived_from: Ident | None = None
    """Never set on a member: it has no 2D counterpart. Present so every structure in
    `beams[]` answers the same question -- see `Panel.derived_from`."""

    @model_validator(mode="after")
    def _usable_polyline(self) -> Member:
        if len(self.points) < 2:
            raise ValueError(f"member {self.id!r} needs at least two points")
        if not all(math.isfinite(v) for point in self.points for v in point):
            raise ValueError(f"member {self.id!r} has a non-finite coordinate")
        for first, second in zip(self.points, self.points[1:]):
            if first == second:
                raise ValueError(
                    f"member {self.id!r} repeats the point {first}; every segment needs "
                    "a zero-length-free run"
                )
        return self


class SpaceAnchor(Base):
    """One 3D anchor: a two-node tie in space, from its head to its tail.

    The same formulation as the 2D `Anchor` -- a free head shared with the wall or member
    it is on, or a node of the soil mesh; a free tail a node of the soil mesh; a fixed end
    held by its own node group (`head_end`, `tail_end`) -- one dimension up. The tendon library is shared with the 2D anchors; `spacing` is a plane-strain
    smear and means nothing here, where every anchor is a discrete member.
    """
    id: Ident
    name: str
    kind: Literal["anchor3d"] = "anchor3d"
    section: Ident
    head: tuple[float, float, float]
    tail: tuple[float, float, float]
    prestress: float = 0.0
    head_end: AnchorEnd = "free"
    """As `Anchor.head_end`."""
    tail_end: AnchorEnd = "fixed"
    """As `Anchor.tail_end`."""
    active: bool = True

    @model_validator(mode="after")
    def _usable_line(self) -> SpaceAnchor:
        if not all(math.isfinite(v) for v in self.head + self.tail):
            raise ValueError(f"anchor {self.id!r} has a non-finite coordinate")
        if self.head == self.tail:
            raise ValueError(f"anchor {self.id!r} must have a non-zero length")
        if not math.isfinite(self.prestress):
            raise ValueError(f"anchor {self.id!r} has a non-finite prestress")
        return self


def point_on_polyline(point: tuple[float, ...],
                      points: Sequence[tuple[float, ...]], tol: float = 1e-6) -> bool:
    """Does `point` lie on any segment of `points`, within `tol` metres?

    Used to hold the anchor head onto a sheet pile. The head becomes a shared node in
    the mesh, so it has to be on the pile in the project first -- an anchor floating
    beside its wall would export a truss connected to nothing.

    Dimension-agnostic: the 2D anchors pass `(x, y)` pairs and the 3D ones pass either
    `(x, y, z)` triples, for a member, or the plan `(x, z)` of a panel footprint.
    """
    for start, end in zip(points, points[1:]):
        delta = [b - a for a, b in zip(start, end)]
        length_squared = sum(d * d for d in delta)
        if length_squared == 0:
            continue
        t = sum((p - a) * d for p, a, d in zip(point, start, delta)) / length_squared
        t = min(1.0, max(0.0, t))
        closest = [a + t * d for a, d in zip(start, delta)]
        if math.dist(point, closest) <= tol:
            return True
    return False


def point_on_panel(point: tuple[float, float, float], panel: Panel,
                   tol: float = 1e-6) -> bool:
    """Does `point` lie on the swept surface of `panel`, within `tol` metres?

    The sweep is vertical, so the test splits cleanly: the level has to be within the
    panel's own depth range, and the plan position has to be on its footprint.
    """
    x, y, z = point
    if not (panel.y_toe - tol <= y <= panel.y_top + tol):
        return False
    return point_on_polyline((x, z), panel.footprint, tol)


class Wells(Base):
    positions: list[tuple[float, float]]
    radius: float = Field(gt=0)
    top_y: float
    length: float = Field(gt=0)


WATER_SPECIFIC_WEIGHT_SI = soil_models.WATER_SPECIFIC_WEIGHT_SI
"""N/m3, the water a project that says nothing about it has."""


class Fluid(Base):
    """The water in every soil's pores: one for the whole project, as every soil holds
    the same water. The export writes it into each soil as `DENSITY_WATER` (the specific
    weight over g), `BULK_MODULUS_FLUID` and `DYNAMIC_VISCOSITY`. In the project's units;
    None is water's at 20 C (`soil_models.water`). Edited under Water in the material
    window, and in the Water properties window of the Flow conditions tab."""
    specific_weight: float | None = Field(default=None, gt=0)
    """The water's unit weight. None is water's 10 kN/m3 in whatever system the project
    uses (`Project.water_specific_weight`). Besides `DENSITY_WATER`, read by a
    `NormalLoad` in `"Hydrostatic"` mode (`core/kratos/parameters.py:_normal_load`) and
    by every `WaterPressureCondition` (`_water_pressure`). A document saved before
    2026-11-24 kept it on the water level (`migration.lift_water_weight`)."""
    bulk_modulus: float | None = Field(default=None, gt=0)
    dynamic_viscosity: float | None = Field(default=None, gt=0)


class WaterLevel(Base):
    y: float
    # The phreatic level is a reference plane, not a solid: it is drawn as a thin slab
    # overhanging the domain so the level reads against the model's outside faces
    # (js/viewport.js:201). It takes no part in the geometry booleans.
    margin: float = Field(default=3.0, ge=0)
    thickness: float = Field(default=0.06, gt=0)
    # The water's specific weight is not the level's: it is the water's
    # (`Fluid.specific_weight`), which a project with no water level has too.


# ── Boundary conditions ─────────────────────────────────────────────────────

FACES = ("bottom", "left", "right", "front", "back", "top")
"""The faces of the domain box a condition can name. Front and back exist in 3D only; a
2D section has no boundary along z."""

Face = Literal["bottom", "left", "right", "front", "back", "top"]

SECTION_FACES = ("bottom", "left", "right", "top")
"""The faces a 2D section has: front and back are not in its plane."""


def face_size_key(face: str) -> str:
    """The key a mesh size on the domain face `face` is kept under in
    `MeshSettings.body_sizes`: `face_bottom`, `face_left`, ... One key per face, whatever
    conditions are on it, as the deck writes one node part per face (`Bottom_Fixed`,
    `Left_Edge`, ... in `core/kratos/writer.py`), whether or not a condition is on it."""
    return f"face_{face}"

ConditionTarget = Literal["domain", "face", "part", "line", "point"]
"""What a condition acts on: the first of the two questions the GUI's condition dialog
asks. The second -- which face, which part, where -- is the field it names (`face`,
`part`, `points`). Two fields rather than one overloaded value, so the record holds the
dialog's two answers as they are and nothing has to guess what kind a value is."""

PressureType = Literal["Uniform", "Hydrostatic", "Phreatic_Multi_Line", "Head_Line"]
"""How a water pressure condition gives each node its pressure: Kratos'
`fluid_pressure_type`, under its own names (`WaterPressureCondition`) -- except
`"Head_Line"`, the head of the water in one soil, which Kratos is given as a
`"Phreatic_Multi_Line"` too."""

LINE_TYPES = ("Phreatic_Multi_Line", "Head_Line")
"""The pressure types of a water line: a polyline through points, hydrostatic below it.
On the whole soil or drawn on a line, a condition of one of these is a water line
(`Project.water_lines`): the phreatic line, or a head line a soil takes
(`Project.soil_water`)."""

LINE_TARGETS = ("domain", "line")
"""Where a water line is: on the whole soil, or drawn on a line, which is only where it
was drawn. On a face, a part or a point it is a boundary condition like any other."""

INTERPOLATE = "interpolate"
"""What `Project.soil_water` says for a soil whose water pressure is interpolated between
the pressures of the soils above and below it: Kratos' `Interpolate_Line`."""

DRY = "dry"
"""What `Project.soil_water` says for a dry soil: no water in its pores, its water
pressure held at zero in every stage it is dry (a fixed `Uniform` 0 on its nodes). In a
groundwater flow stage a dry soil next to a wet one is a region of atmospheric pressure,
which the water around it may drain into."""

PHREATIC = ""
"""What `Stage.soil_water` says for a soil that goes back to the phreatic line from that
stage on: the empty string, which no condition's id can be. `Project.soil_water` has no
need of it: a soil it does not name takes the phreatic line; a stage's missing entry
means "as the stage before"."""

SOIL_WATERS = (INTERPOLATE, DRY)
"""The waters a soil can take that are no water line (`Project.soil_water`)."""

RESERVED_IDS = (INTERPOLATE, DRY)
"""What a soil's water can say that is no water line's id, so no water line may be called
(`Project.water_lines`, which a soil's water names). No condition at all may be called
`INTERPOLATE`, as before a water line could be told from another condition; `DRY` came
later, and a condition called "dry" -- the Uniform 0 a dry model was told to add -- that
is no water line keeps its name."""

TARGET_ORDER = ("domain", "part", "face", "line", "point")
"""The order fixed conditions are written in, least specific first: where two act on
one node, Kratos keeps the value written last, so the more specific target wins."""

STAGED_CONDITIONS = ("displacement", "water_pressure", "seepage", "flux")
"""The boundary condition kinds a stage switches on and off (`Project.stageable_keys`)."""

STAGE_VALUES = {
    "water_pressure": ("value", "reference_coordinate", "x_coordinates", "y_coordinates",
                       "z_coordinates", "pressure_tension_cut_off"),
    "flux": ("value",),
    "displacement": ("fixed",),
    "point": ("components",),
    "line": ("components",),
    "surface": ("components",),
    "normal": ("pressure", "reference_coordinate"),
}
"""The fields of a boundary condition or a load a stage may give a value of its own
(`Stage.condition_values`), by kind: its numbers -- a water pressure's values, a flux, the
components a support holds, a load's force or pressure -- never what it is or where it
acts. A seepage face and an impermeable line have none: a stage switches them on or off."""


LOAD_NOUNS = {"point": "point load", "line": "line load", "surface": "surface load",
              "normal": "normal load"}


def valued_noun(record: Any) -> str:
    """What a record a stage gives values (`STAGE_VALUES`) is called in a message: "line
    load", "water pressure condition"."""
    return LOAD_NOUNS.get(record.kind) or f"{record.kind.replace('_', ' ')} condition"


class WaterPressureCondition(Base):
    """A water pressure the user prescribes: on the whole soil, on one soil part, on a
    face of the domain, along a drawn line, or at a point.

    Nothing else puts a water pressure in the deck: a project with no such record has no
    water pressure process at all, whatever its water level. Each record is complete in
    itself -- a hydrostatic one carries its own level -- so two of them can hold two
    water levels. The fields carry the names of Kratos' `ApplyScalarConstraintTableProcess`
    (GeoMechanicsApplication), so the record reads like the process it is written as
    (`core/kratos/parameters.py:_water_pressure`):

    *   `"Uniform"`: `value` at every node.
    *   `"Hydrostatic"`: zero at the horizontal level `reference_coordinate`, growing with
        depth below it.
    *   `"Phreatic_Multi_Line"`: hydrostatic below the phreatic line through
        (`x_coordinates[i]`, `y_coordinates[i]`, `z_coordinates[i]`). On the whole soil
        or drawn on a line it is a phreatic line (`Project.phreatic_lines`), one a stage.
    *   `"Head_Line"`: the same, through the points of a head line -- the head of the
        water in a soil, an aquifer's. Any number. Written to Kratos as a
        `Phreatic_Multi_Line`; no water stands on the ground for it.

    On the whole soil or drawn on a line, a phreatic or head line is a water line
    (`Project.water_lines`): the phreatic line is the water of every soil, and a head line
    of the soils that take it (`Project.soil_water`), wherever it was drawn.

    As start values (`is_fixed=False`), a water line is the soils' initial water
    pressure: the deck writes it in the stage it comes on, and a stage that keeps it on
    carries on from what the calculation before it made of the pressure, so a flow or a
    coupled stage can move the water inside the soil. Where a phreatic line stands above
    the ground, the deck fixes the pressure on the soil surface under its water, stage by
    stage (`core.kratos.writer._water_surface_loads`): the boundary a flow calculation
    needs. Fixed, a water line holds every node of its soils in every stage it is on.

    Above the level Kratos' formula gives suction, which is positive in its sign
    convention; `pressure_tension_cut_off` is the most it may reach, and the Kratos
    default 0 holds the pressure at zero there. `is_fixed=False` makes the record start
    values only -- an initial field the calculation then changes.

    The target is `on` and the one field it names:

    *   `"domain"`: every soil node.
    *   `"face"`: the face `face` of the domain. A face the model does not have (front
        and back in 2D) is left out with a warning, so switching dimension keeps the
        record.
    *   `"part"`: the soil part `part`, a key `Project.part_keys` lists -- a layer
        (`soil_<id>`, with every lift dug out of it), one of its bodies, or a custom part
        that has a material.
    *   `"line"`: the polyline `points` (two or more), and `"point"`: the one point in
        `points`. Both are drawn in the 2D section and embedded in its mesh the way a
        normal load's line is; a 3D export leaves them out with a warning.
    """
    id: Ident
    name: str
    kind: Literal["water_pressure"] = "water_pressure"
    on: ConditionTarget
    face: Face | None = None
    part: str | None = None
    points: list[tuple[float, float]] | None = None
    fluid_pressure_type: PressureType = "Hydrostatic"
    is_fixed: bool = True
    value: float = 0.0
    """A stress in the project's units, Kratos' sign (compression negative). Read only
    when `fluid_pressure_type` is `"Uniform"`."""
    reference_coordinate: float | None = None
    """The water level, m: the height where the pressure is zero. Required when
    `fluid_pressure_type` is `"Hydrostatic"`, and read only then."""
    x_coordinates: list[float] | None = None
    y_coordinates: list[float] | None = None
    z_coordinates: list[float] | None = None
    """The phreatic or head line, m, x increasing; `z_coordinates` may be left out, which
    is all zeros. Read only when `fluid_pressure_type` is `"Phreatic_Multi_Line"` or
    `"Head_Line"`; the line may start and end outside the domain."""
    pressure_tension_cut_off: float = Field(default=0.0, ge=0)
    """A stress in the project's units. Read by every type but `"Uniform"`."""
    active: bool = True

    @model_validator(mode="after")
    def _usable(self) -> WaterPressureCondition:
        noun = f"water pressure condition {self.id!r}"
        _check_target(self, noun)
        numbers = [self.value, self.pressure_tension_cut_off]
        if self.reference_coordinate is not None:
            numbers.append(self.reference_coordinate)
        if not all(math.isfinite(v) for v in numbers):
            raise ValueError(f"{noun} has a non-finite value")
        if self.fluid_pressure_type == "Hydrostatic" and self.reference_coordinate is None:
            raise ValueError(f"{noun} is Hydrostatic, which needs its water level "
                             "(reference_coordinate)")
        if (self.x_coordinates is None) != (self.y_coordinates is None):
            raise ValueError(f"{noun} needs both x_coordinates and y_coordinates, or "
                             "neither")
        if self.z_coordinates is not None and self.x_coordinates is None:
            raise ValueError(f"{noun} has z_coordinates but no x_coordinates and "
                             "y_coordinates")
        if self.x_coordinates is not None and self.y_coordinates is not None:
            xs, ys = self.x_coordinates, self.y_coordinates
            zs = self.z_coordinates if self.z_coordinates is not None else [0.0] * len(xs)
            if len(xs) != len(ys) or len(xs) != len(zs) or len(xs) < 2:
                raise ValueError(f"{noun}: the phreatic line needs two or more points, "
                                 "with as many x as y (and z) coordinates")
            if not all(math.isfinite(v) for v in xs + ys + zs):
                raise ValueError(f"{noun}: the phreatic line has a non-finite coordinate")
            if any(second <= first for first, second in zip(xs, xs[1:])):
                raise ValueError(f"{noun}: the x coordinates of the phreatic line must "
                                 "increase")
        elif self.fluid_pressure_type in LINE_TYPES:
            raise ValueError(f"{noun} is a {self.fluid_pressure_type}, which needs the "
                             "points of the line (x_coordinates and y_coordinates)")
        return self

def _check_target(record: WaterPressureCondition | DisplacementCondition | SeepageCondition
                  | FluxCondition | ImpermeableCondition, noun: str) -> None:
    """`on` and the one field it names, and none of the others: the target check both
    kinds of condition share."""
    named = {"face": record.face, "part": record.part, "points": record.points}
    wanted = {"face": "face", "part": "part", "line": "points",
              "point": "points"}.get(record.on)
    stray = sorted(field for field, value in named.items()
                   if value is not None and field != wanted)
    if stray:
        raise ValueError(f"{noun} is on {record.on!r}, which takes no "
                         + " or ".join(stray))
    if wanted is not None and not named[wanted]:
        raise ValueError(f"{noun} is on {record.on!r}, which needs {wanted}")
    if record.points is None:
        return
    if not all(math.isfinite(v) for point in record.points for v in point):
        raise ValueError(f"{noun} has a non-finite coordinate")
    if record.on == "point" and len(record.points) != 1:
        raise ValueError(f"{noun} is on a point, which is one point, not "
                         f"{len(record.points)}")
    if record.on == "line":
        if len(record.points) < 2:
            raise ValueError(f"{noun} is on a line, which needs at least two points")
        for first, second in zip(record.points, record.points[1:]):
            if first == second:
                raise ValueError(f"{noun} repeats the point {first}; every segment "
                                 "needs length")


FACE_NORMALS = {"bottom": 1, "top": 1, "left": 0, "right": 0, "front": 2, "back": 2}
"""The axis normal to each face (x 0, y 1, z 2): what a roller on it holds."""


class DisplacementCondition(Base):
    """Displacements the user holds at zero: on a face of the domain, on a soil part,
    along a drawn line, or at a point.

    `fixed` is the components held, x, y and z: all three for a fixed support, the one
    normal to a face for a roller (`FACE_NORMALS`). A 2D section has no z displacement,
    so its deck holds only x and y whatever the third says, and a face the section does
    not have (front and back) is left out without a word: the plane-strain section holds
    z everywhere already. Written as Kratos' `ApplyVectorConstraintTableProcess` on the
    target's node part (`core/kratos/parameters.py:_constraint`).

    The target is `on` and the field it names, as for a `WaterPressureCondition`, except
    that the whole soil (`"domain"`) is no target for a displacement: it would hold the
    model still.
    """
    id: Ident
    name: str
    kind: Literal["displacement"] = "displacement"
    on: ConditionTarget
    face: Face | None = None
    part: str | None = None
    points: list[tuple[float, float]] | None = None
    fixed: tuple[bool, bool, bool] = (True, True, True)
    active: bool = True

    @model_validator(mode="after")
    def _usable(self) -> DisplacementCondition:
        noun = f"displacement condition {self.id!r}"
        if self.on == "domain":
            raise ValueError(f"{noun} is on the whole soil, which would hold the whole "
                             "model still; put it on a face, a part, a line or a point")
        _check_target(self, noun)
        if not any(self.fixed):
            raise ValueError(f"{noun} holds no component; fix x, y or z, or remove it")
        return self


SeepageTarget = Literal["face", "line"]
"""Where a seepage face or a flux can be: a face of the domain, or a drawn line -- along
the soil's outer boundary for a seepage face, anywhere in the soil for a flux."""


class SeepageCondition(Base):
    """A seepage face: a stretch of the soil's outer boundary where the water may leave
    the soil but not enter it, such as the downstream slope of a dike above the tail
    water.

    In a groundwater flow calculation only. The deck writes a `GeoSeepageCondition2D2N`
    (`2D3N` in a quadratic mesh) on each mesh edge of the target, one
    `ApplySeepageBoundaryProcess` on them, and solves the stage with Kratos'
    `newton_raphson_with_seepage` strategy (`core/kratos/parameters.py`). The strategy
    decides node by node, while it iterates: a free node where the water pressure would
    be above the atmosphere (negative, in Kratos' sign) is fixed at zero, and the water
    flows out there; a fixed node through which water would flow in is freed again.
    Where the water pressure stays below the atmosphere the face is closed, as a
    boundary with no condition is.

    The target is `on` and the field it names, as for a `WaterPressureCondition`: the
    face `face`, or the polyline `points`, drawn in the 2D section. Every mesh edge of
    the target has to be on the soil's outer boundary, as Kratos requires; a line
    through the soil is refused at export. A seepage face is not switched by stages: it
    acts in every stage, as Kratos collects the seepage nodes once, from every seepage
    condition in the model. A deformation calculation leaves it out, with a warning.
    """
    id: Ident
    name: str
    kind: Literal["seepage"] = "seepage"
    on: SeepageTarget
    face: Face | None = None
    part: str | None = None
    points: list[tuple[float, float]] | None = None
    active: bool = True

    @model_validator(mode="after")
    def _usable(self) -> SeepageCondition:
        _check_target(self, f"seepage condition {self.id!r}")
        return self


class FluxCondition(Base):
    """A prescribed flux: water flowing into the soil through a line at a given rate --
    rain on the crest, a recharge, a leaking pipe or a drain, or a pumped outflow.

    `value` is a discharge per unit area of the line (a velocity), in the project's
    length over its time (`core.model.units`): positive flows into the soil, negative out
    of it. The deck writes a normal flux condition on each mesh edge of the target --
    `PwNormalFluxCondition2D2N` in a groundwater flow deck, `UPwNormalFluxCondition2D2N`
    in a coupled one (`2D3N` in a quadratic mesh) -- and sets Kratos' nodal
    `NORMAL_FLUID_FLUX` on them (`core/kratos/parameters.py:_normal_flux`).

    The target is `on` and the field it names, as for a `SeepageCondition`: the face
    `face`, or the polyline `points` drawn in the 2D section. Unlike a seepage face's, the
    line may run through the soil -- along a line between two soils, or across one:
    there it is a line source, and the water it lets in leaves it to both sides, `value`
    per unit area of the line in all (`core.kratos.writer._flux_conditions`). A 3D export
    leaves it out with a warning. A stage switches it on and off, and may give it a value
    of its own (`Stage.condition_values`).
    """
    id: Ident
    name: str
    kind: Literal["flux"] = "flux"
    on: SeepageTarget
    face: Face | None = None
    part: str | None = None
    points: list[tuple[float, float]] | None = None
    value: float = 0.0
    active: bool = True

    @model_validator(mode="after")
    def _usable(self) -> FluxCondition:
        noun = f"flux condition {self.id!r}"
        _check_target(self, noun)
        if not math.isfinite(self.value):
            raise ValueError(f"{noun} has a non-finite value")
        return self


class ImpermeableCondition(Base):
    """An impermeable line: a screen in the soil that no water flows through, such as a
    sealed sheet-pile screen or a clay cut-off. Water can only flow round it.

    In a groundwater flow calculation only. The deck cuts the mesh along the polyline
    `points`, drawn in the 2D section: each soil on either side of it gets nodes of its
    own there, so the water pressure may jump across the line and nothing flows over
    it (`core.kratos.writer._impermeable_cut`). Where the line stops inside the soil the
    two sides meet in one node again, and the water flows round its end. Along the soil's
    outer boundary a line cuts nothing: no water flows out there anyway. A coupled or
    deformation calculation leaves it out, with a warning: cut without a contact the
    soil would come apart. It acts in every stage, as the mesh it cuts is one for all of
    them; no stage switches it.
    """
    id: Ident
    name: str
    kind: Literal["impermeable"] = "impermeable"
    on: Literal["line"] = "line"
    face: None = None
    part: None = None
    points: list[tuple[float, float]] | None = None
    active: bool = True

    @model_validator(mode="after")
    def _usable(self) -> ImpermeableCondition:
        _check_target(self, f"impermeable condition {self.id!r}")
        return self


AnyCondition = (DisplacementCondition | WaterPressureCondition | SeepageCondition
                | FluxCondition | ImpermeableCondition)
"""Any one boundary condition, for a type annotation (`BoundaryCondition` is the same
union, told apart by `kind` when a project is read)."""


def standard_conditions() -> list[AnyCondition]:
    """The supports a model starts with: the bottom fixed, every side on rollers.

    What a new project has, what a project saved before the conditions existed opens
    with, and what `core.session.standard_conditions` puts back. Displacements only: no
    project gets a water pressure it did not ask for."""
    out: list[AnyCondition] = [DisplacementCondition(
        id="fixed_bottom", name="Fixed bottom", on="face", face="bottom")]
    for face in ("left", "right", "front", "back"):
        fixed = [False, False, False]
        fixed[FACE_NORMALS[face]] = True
        out.append(DisplacementCondition(
            id=f"roller_{face}", name=f"Roller {face}", on="face", face=face,
            fixed=(fixed[0], fixed[1], fixed[2])))
    return out


BoundaryCondition = Annotated[DisplacementCondition | WaterPressureCondition
                              | SeepageCondition | FluxCondition | ImpermeableCondition,
                              Field(discriminator="kind")]
"""One record of `Project.boundary_conditions`, told apart by its `kind`."""


CalculationType = Literal["mechanical", "flow"]
StressInitialisation = Literal["K0", "gravity", "none"]
TimeIntegration = Literal["static", "dynamic"]
ConvergenceCriterion = Literal["residual_criterion", "displacement_criterion",
                               "water_pressure_criterion"]

CONVERGENCE_CRITERIA: dict[str, tuple[str, ...]] = {
    calculation: tuple(name for name, _ in criteria)
    for calculation, criteria in solver.CRITERIA.items()}
"""The convergence criteria a stage of each calculation type can be solved on, its
default first: Kratos' names, which its `U_Pw` and `Pw` solvers read
(`core.kratos.parameters.CONVERGENCE_TOLERANCES`). Listed, with their labels, in
`core.model.solver.CRITERIA`, which the browser reads too.

The residual one is the default of a mechanical stage: every reference deck converges
on it. Kratos' displacement criterion measures the update of every degree of freedom,
the water pressure too: in a coupled soil whose water pressure builds up, it does not
converge where the residual one does. The water pressure one is the default of a flow
stage, which solves for the water pressure alone, as Kratos' own `Pw` solver has it
(`geomechanics_Pw_solver.py`). It can fail to settle with a seepage face, whose opening
and closing keeps the water pressure moving (a quadratic Muskat case C); such a stage
can be set to the residual one. A flow stage saved before the criterion could be chosen
was solved on the residual one, and keeps it (`migration.stage_calculation`). Kratos'
`displacement_and_water_pressure_criterion` is not offered: Kratos 10.4.4 cannot build
it (`geomechanics_U_Pw_solver.py` hands `MixedGenericCriteria` two criteria where it
takes variables)."""

ABSOLUTE_TOLERANCES: dict[str, float] = solver.ABSOLUTE_TOLERANCES
"""The default absolute tolerance of each convergence criterion (`Stage.absolute_tolerance`)."""


def followed_tolerance(tolerance: float, old: str, new: str) -> float:
    """The absolute tolerance of a stage whose criterion goes from `old` to `new`: the new
    criterion's default if it was the old one's, otherwise the stage's own."""
    if old in ABSOLUTE_TOLERANCES and new in ABSOLUTE_TOLERANCES \
            and tolerance == ABSOLUTE_TOLERANCES[old]:
        return ABSOLUTE_TOLERANCES[new]
    return tolerance


class Stage(Base):
    """One construction stage: what changes about the model, and how it is solved.

    The field names follow the stage panel the GUI already draws (js/data.js:559),
    because that is the UI this feeds and a second vocabulary would have to be
    translated twice.

    **A stage stores a diff, not a state.** `activate` and `deactivate` say what this
    stage changes about the model it inherits from `parent`; they do not describe the
    whole model. Two reasons, and both matter: the reference deck's `stage_preprocess`
    *is* that diff, so nothing has to be reconstructed on export; and storing absolute
    state would mean rewriting every later stage whenever a part is added to the model.
    Resolving diff to state is one function, in `core.model.stages`, which is the only place
    that walks the parent chain.

    `parent` makes a tree, and a tree can branch. Kratos cannot run one: its orchestrator
    runs a flat `execution_list`. Linearising the tree, and refusing one that cannot be
    linearised, is the export's job (`core.model.stages`) rather than this class's -- a branch
    is a legitimate thing to have half-built in the editor, and refusing it here would
    make it impossible to type.

    The water in a stage is its water pressure conditions and seepage faces, and its
    supports its displacement conditions: their ids are stageable keys
    (`Project.stageable_keys`), so a stage switches one on or off as it does a load -- a
    high level, then a low one.
    """
    id: Ident
    name: str
    parent: Ident | None = None
    """The stage this one starts from. `None` only for the first, which starts from the
    model as built."""

    calculation: CalculationType = "mechanical"
    """What the stage solves for. "mechanical" is the deformation of the soil and the
    water pressure in it (Kratos' `U_Pw` solver); "flow" is the flow of the water alone
    (the `Pw` solver). A flow stage needs water pressure elements, and the mesh is one
    for all the stages, so a project mixes it with no other type: the export refuses the
    mix (`core.model.stages.groundwater_flow`). A new type is a new value here, and its
    Kratos solver in `core.kratos.parameters.SOLVERS`."""
    stress_initialisation: StressInitialisation = "none"
    """How a mechanical stage sets up its initial stresses. "K0" derives them from the
    self weight and each soil's K0 (Kratos' `ApplyK0ProcedureProcess`); "gravity" solves
    for them under the self weight; "none" continues from the stage before. A flow stage
    has no stresses, so it has none."""
    time_integration: TimeIntegration = "static"
    """"static" solves for equilibrium; "dynamic" integrates in time -- inertia in a
    mechanical stage, a transient flow in a flow stage."""
    loading: Literal["Staged construction"] = "Staged construction"

    activate: list[Ident] = Field(default_factory=list)
    deactivate: list[Ident] = Field(default_factory=list)

    # The water of the stage, each a diff on the stage before as `activate` is: what it
    # says holds from this stage on, until a later stage says otherwise. Resolved by
    # `core.model.stages.water_in`, the one place that walks the chain for them.
    phreatic_line: Ident | None = None
    """The water line (`Project.water_lines`) that is the phreatic line from this stage on,
    or None for the one the stage before has. Every other water line on in the stage is
    a head line there, for the soils that take it. A stage that names none, and no stage
    before it does, has the phreatic line the model has on in it
    (`Project.phreatic_lines`)."""
    soil_water: dict[str, str] = Field(default_factory=dict)
    """The water a soil takes from this stage on, as `Project.soil_water` says it, over
    what the stage before gave it: a water line's id, `INTERPOLATE`, `DRY`, or `PHREATIC`
    for the phreatic line again. A soil it does not name keeps the water of the stage
    before."""
    soil_material: dict[str, Ident] = Field(default_factory=dict)
    """The material a soil is made of from this stage on, over what the stage before
    gave it: a soil part key (`Project.soil_part_keys`) to a material's id -- ground
    improved, or replaced, in that stage. A soil it does not name keeps the material of
    the stage before, and the first stage starts from the model as built's. A layer's or
    a soil surface's entry is that of every piece of it with no entry of its own, as in
    `soil_water`. Resolved by `core.model.stages.materials_in`; the deck gives each stage
    whose soils differ a materials file of its own (`core.kratos.writer`)."""
    structure_section: dict[Ident, Ident] = Field(default_factory=dict)
    """The material a structure is made of from this stage on, over what the stage
    before gave it: a sheet pile's, wall panel's, member's, anchor's or interface's id to
    a section of its own kind's library (`Project.section_library`) -- a sheet pile or a
    member a beam section, a wall panel a panel section, an anchor an anchor section, an
    interface an interface section. As a soil's material (`soil_material`): a structure
    it does not name keeps the material of the stage before, and the first stage starts
    from the model as built's. Resolved by `core.model.stages.sections_in`; the deck
    writes it into the materials file of the stage."""
    anchor_prestress: dict[Ident, float] = Field(default_factory=dict)
    """The prestress an anchor has from this stage on (`Anchor.prestress`, its
    `TRUSS_PRESTRESS_PK2`), over what the stage before gave it: an anchor's id to a
    stress -- an anchor tensioned, re-tensioned or released in that stage. An anchor it
    does not name keeps the prestress of the stage before, and the first stage starts
    from the anchor's own. Resolved by `core.model.stages.prestress_in`; the deck writes
    it into the materials file of the stage, as it does `structure_section`. The anchor
    is locked off at it: it starts the stage at that stress, whatever it carried before,
    as an anchor installed in the stage does (`core.kratos.writer._Deck.tensioned`)."""
    condition_values: dict[Ident, dict[str, Any]] = Field(default_factory=dict)
    """The values a boundary condition or a load has from this stage on, over the ones of
    the stage before: its id to some of its fields (`STAGE_VALUES`), so one water pressure
    can be 10 kPa in one stage and 25 kPa in a later one, a phreatic line can drop, a
    surcharge can grow, or a support can hold x alone from a stage on."""

    # The three the reference deck actually varies between its stages (see
    # plan sec 0.2). Their defaults are its initial stage's own values, so a stage that
    # says nothing solves the way that one does.
    reset_displacements: bool = False
    """Kratos' `reset_totals`: start this stage's displacements from zero. The reference
    turns it on when the wall is installed, so the wall's own deflection is measured
    from the ground it was built into rather than from the undisturbed state."""

    convergence_criterion: ConvergenceCriterion = "residual_criterion"
    """What Kratos measures to decide the stage has converged: one of
    `CONVERGENCE_CRITERIA` for its calculation type. A stage that names none -- one
    made without it -- has its type's default: the residual criterion for a mechanical
    stage, the water pressure one for a flow stage. A flow stage saved before it could
    be chosen has the residual one, which it was solved on."""
    max_iterations: int = Field(default=int(solver.STAGE_DEFAULTS["max_iterations"]), gt=0)
    tolerated_error: float = Field(default=solver.STAGE_DEFAULTS["tolerated_error"], gt=0)
    """The convergence criterion's relative tolerance: Kratos'
    `<quantity>_relative_tolerance` for each quantity it measures."""
    absolute_tolerance: float = Field(
        default=solver.ABSOLUTE_TOLERANCES["residual_criterion"], gt=0)
    """Its absolute tolerance, `<quantity>_absolute_tolerance`. A stage that names none
    has its criterion's default (`ABSOLUTE_TOLERANCES`): the reference decks' 1e-9 for
    the residual criterion, 1e-12 for the displacement one, 1e-8 for the water pressure.
    A stage solved in several steps can need more than 1e-9: it reaches equilibrium in
    the first, after which every step starts from a round-off residual of 1e-9 to 1e-8
    that 1e-9 cannot be met below, and Kratos runs out of cycles with the model already
    at rest (an interface model, a 3D excavation, 2026-11-04)."""

    start_time: float = Field(default=0.0, allow_inf_nan=False)
    """The time the calculation starts at, in the project's unit of time: the deck's
    `start_time` of the first stage. Read on the initial stage only -- every later
    stage starts where the one before it ended."""
    duration: float = Field(default=solver.STAGE_DEFAULTS["duration"], gt=0)
    """How long the stage lasts, in the project's unit of time (`core.model.units`): its
    deck's `end_time` minus its `start_time`. A static stage has no real clock, so the
    default is the one second every stage was before it could be set."""
    time_step: float = Field(default=solver.STAGE_DEFAULTS["time_step"], gt=0)
    """The solver's `time_step`, in the same unit: the stage is solved in
    `duration / time_step` steps. The default solves it in one."""

    solver_settings: dict[str, bool | int | float | str] = Field(default_factory=dict)
    """The expert solver settings this stage changed from their defaults, by name
    (`core.model.solver.SETTINGS`): the strategy, the linear solver, the time step
    control, the time scheme of a dynamic stage, the assembly. Every one it does not
    name has the default for its calculation type and time integration, so a stage
    that names none -- every stage saved before they could be set -- is solved as the
    defaults are: by Newton-Raphson with Sparse LU if it is mechanical. A setting that does not apply to
    the stage as it is now is kept, and neither shown nor written (`solver.resolve`)."""

    @field_validator("solver_settings")
    @classmethod
    def _known_solver_settings(cls, value: dict) -> dict:
        found = solver.problems(value)
        if found:
            raise ValueError("; ".join(found))
        return solver.normalised(value)

    @model_validator(mode="before")
    @classmethod
    def _old_calculation(cls, value: object) -> object:
        """A stage saved before 2026-11 names one of four calculations
        (`migration.stage_calculation`), and has a time interval in days
        (`migration.stage_time`) and no convergence criterion, which is then its
        calculation type's default. A stage that names no absolute tolerance has its
        criterion's (`ABSOLUTE_TOLERANCES`)."""
        if not isinstance(value, dict):
            return value
        value = migration.stage_time(migration.stage_calculation(value))
        if value.get("convergence_criterion") is None:
            calculation = value.get("calculation", "mechanical")
            if calculation in CONVERGENCE_CRITERIA:
                value = {**value,
                         "convergence_criterion": CONVERGENCE_CRITERIA[calculation][0]}
        if "absolute_tolerance" not in value \
                and value.get("convergence_criterion") in ABSOLUTE_TOLERANCES:
            value = {**value, "absolute_tolerance":
                     ABSOLUTE_TOLERANCES[value["convergence_criterion"]]}
        return value

    @model_validator(mode="after")
    def _step_fits(self) -> Stage:
        if self.time_step > self.duration:
            raise ValueError(
                f"stage {self.id!r} has a time step of {self.time_step:g}, longer than "
                f"its duration of {self.duration:g}: make the step at most the duration")
        return self

    @model_validator(mode="after")
    def _criterion_fits(self) -> Stage:
        allowed = CONVERGENCE_CRITERIA[self.calculation]
        if self.convergence_criterion not in allowed:
            raise ValueError(
                f"stage {self.id!r} is a {self.calculation} stage, which is not solved on "
                f"the {self.convergence_criterion}: use "
                f"{' or '.join(allowed)}")
        return self

    @model_validator(mode="after")
    def _stresses_are_mechanical(self) -> Stage:
        if self.calculation != "mechanical" and self.stress_initialisation != "none":
            raise ValueError(
                f"stage {self.id!r} is a {self.calculation} stage, which has no stresses "
                f"to initialise: set its stress initialisation to none, or make it a "
                "mechanical stage")
        return self

    @model_validator(mode="after")
    def _one_instruction_per_part(self) -> Stage:
        both = sorted(set(self.activate) & set(self.deactivate))
        if both:
            raise ValueError(
                f"stage {self.id!r} both activates and deactivates: {', '.join(both)}"
            )
        return self


Phase = Stage
"""Deprecated: the name Styx used before it took Kratos' word. Kept so old model
scripts and imports keep working."""


class MeshSettings(Base):
    element_size: float = Field(default=2.5, gt=0)
    order: Literal[1, 2] = 2
    algorithm_3d: Literal["delaunay", "frontal", "hxt"] = "delaunay"
    # Used when the project is 2D. Both are kept on the same settings object so
    # switching dimension does not discard the other dimension's choice.
    algorithm_2d: Literal["meshadapt", "auto", "delaunay", "frontal"] = "frontal"
    optimization: Literal["none", "gmsh", "netgen"] = "gmsh"
    smoothing: int = Field(default=10, ge=0, le=100)
    curvature_points: int = Field(default=16, ge=0, le=100)
    size_min_factor: float = Field(default=0.05, gt=0, le=1)
    second_order_linear: bool = True
    body_sizes: dict[Ident, PositiveSize] = Field(default_factory=dict)
    """A local mesh size per object, by its key (`Project.mesh_size_keys`): a layer or
    a soil body, a structure, an anchor, a soil line, a drawn condition, a load, a face
    of the model."""
    size_bands: dict[Ident, Annotated[float, Field(ge=0)]] = Field(default_factory=dict)
    """The distance, in metres, over which a size of `body_sizes` grows back to
    `element_size` away from its object. Without one, a size keeps to its object: a
    body's holds inside it, a line's on it, and the mesh round them grades as gmsh
    likes. A point's holds within one element of it."""
    refinements: list[BoxRefinement | CylinderRefinement] = Field(default_factory=list)
    """Local size fields, finer than `element_size`, in the region each one covers.

    On the settings rather than on the mesh *request*, where this used to live, because
    a refinement is part of what a model is: a deep excavation wants a fine mesh around
    its wall whoever opens it and whichever button they press. Left on the request, it
    had to be re-typed for every mesh and could not travel in a saved project at all."""

    @model_validator(mode="after")
    def _a_band_has_a_size(self) -> MeshSettings:
        alone = sorted(set(self.size_bands) - set(self.body_sizes))
        if alone:
            raise ValueError(f"a band needs a mesh size on the same object: {', '.join(alone)}")
        return self


class WaterUpdate(Base):
    """`PUT /api/project/water`: the project's water level, or `None` to remove it.
    Required rather than defaulted, so an empty body is an error instead of a quiet
    removal."""
    water: WaterLevel | None


class LayersUpdate(Base):
    layers: list[SoilLayer]
    materials: list[Material] | None = None
    # The plan extents, edited from the Selection explorer's Geometry rows. They ride
    # along so one request gets one validation of the resulting model.
    domain: Domain | None = None
    # The phreatic level, edited from the same explorer. One object for the whole project, exactly like `domain`, and carried
    # here rather than on an endpoint of its own for the same reason: the water level
    # is validated against the model it belongs to, not on its own.
    #
    # It is not merely cosmetic. Every hydrostatic normal load with no level of its own
    # is measured from `y` (`core.kratos.parameters._normal_load`).
    water: WaterLevel | None = None
    # Custom soil bodies, so reassigning one's material is validated against the
    # same library in the same request.
    custom_parts: list[CustomPart] | None = None


class MaterialsUpdate(Base):
    # May be empty, as a project's library may: a blank project has no materials, and
    # OK in its Soil materials window sends that empty library back. A material a layer
    # still uses is refused by the project's own validation, not here.
    materials: list[Material]
    fluid: Fluid | None = None
    """The water every soil holds, edited in the same window. None leaves it as it is."""


class StructuresUpdate(Base):
    """The atomic Structure-mode write contract; anchors still follow.

    `loads` is required -- it is the original contract, and every client that writes
    structures already sends it. The collections added since are optional, and omitting
    one means "leave it alone" rather than "empty it": a client editing a load must not
    silently delete the sheet piles it never mentioned. Sending `[]` explicitly is how
    a collection is cleared.
    """
    loads: list[PointLoad | LineLoad | SurfaceLoad]
    beam_sections: list[BeamSection] | None = None
    panel_sections: list[PanelSection] | None = None
    # The same unions the project holds: one endpoint writes a 2D sheet pile, a 3D wall
    # panel and a 3D member, because they are one collection and one tree node, and a
    # client editing in either dimension sends the whole list back.
    beams: list[Beam | Panel | Member] | None = None
    anchor_sections: list[AnchorSection] | None = None
    anchors: list[Anchor | SpaceAnchor] | None = None
    grout_sections: list[GroutSection] | None = None
    interface_sections: list[InterfaceSection] | None = None
    interfaces: list[Interface] | None = None
    normal_loads: list[NormalLoad] | None = None


class ConditionsUpdate(Base):
    """The boundary conditions, replaced as one list
    (`core.session.replace_conditions`). Left out, they stay as they are."""
    boundary_conditions: list[BoundaryCondition] | None = None
    gravity_acceleration: float | None = Field(default=None, gt=0)
    soil_water: dict[str, str] | None = None
    """The water each soil takes (`Project.soil_water`), as a whole. Edited in the same
    window as the conditions, whose lines it names."""
    stages: list[Stage] | None = None
    """The construction sequence, as a whole, with the conditions it switches: a
    phreatic line made in a later stage is off before it and the one it replaces off
    from it, which neither list says alone (`Project.phreatic_lines_together`). Checked
    as `replace_stages` checks it."""


class LinesUpdate(Base):
    """The lines, as one list: what the GUI's Line window sends."""
    lines: list[Line]


class BodyUpdate(Base):
    """A soil body's name and its material. A field left out stays as it is; `mat: null`
    goes back to the layer's material."""
    name: str | None = None
    mat: Ident | None = None


class StagesUpdate(Base):
    """The construction sequence, replaced wholesale.

    Its own endpoint rather than a ride-along on `StructuresUpdate`, because a stage is
    the one collection that is *about* the others: `activate`/`deactivate` name part
    keys, so the list can only be validated against a model that has already settled.
    Sent together with a structure edit, which of the two the keys should be checked
    against would depend on the order they were applied in.

    Required rather than optional, and `[]` is meaningful: it is how a project goes
    back to being unstaged, which must export exactly the deck it exported before
    staged construction existed (plan sec 7.18).
    """
    stages: list[Stage]

    @model_validator(mode="before")
    @classmethod
    def _stages_were_phases(cls, value: object) -> object:
        """A client written before the rename sends `phases`."""
        return migration.rename_phases(value) if isinstance(value, dict) else value


PhasesUpdate = StagesUpdate
"""Deprecated alias of `StagesUpdate`."""


class UnitsUpdate(Base):
    unit_system: Literal["SI", "kN"]


class DimensionUpdate(Base):
    dimension: Literal[2, 3]
    # Omitted going to 2D, the Project validator resolves it to the middle of the
    # domain. Omitted going to 3D it is simply inert.
    section_offset: float | None = None


class DomainUpdate(Base):
    """The model's extents on the axes given (`session.set_domain`, `kratos-cli domain`):
    `x` and `z` as (from, to), `y` as (bottom, top). An axis left out keeps its extent."""
    x: tuple[float, float] | None = None
    y: tuple[float, float] | None = None
    z: tuple[float, float] | None = None


class BoxRefinement(Base):
    kind: Literal["box"]
    size: float = Field(gt=0)
    thickness: float = Field(default=0.0, ge=0)
    """The width of the band outside the box over which the element size grows from
    `size` back to the model's own. Zero -- the default, and what every refinement
    written before this field carried -- steps straight from one to the other, which is
    what a refinement drawn as a box means. A band is what turns a box around a
    structure into a graded mesh: fine where the answer is read, coarse where it is
    not, and no sudden change in element size in between."""
    x_min: float
    x_max: float
    z_min: float
    z_max: float
    y_min: float
    y_max: float

    @model_validator(mode="after")
    def _ordered(self) -> BoxRefinement:
        if self.x_max <= self.x_min or self.z_max <= self.z_min or self.y_max <= self.y_min:
            raise ValueError("box refinement extents must be strictly increasing")
        return self


class CylinderRefinement(Base):
    kind: Literal["cylinder"]
    size: float = Field(gt=0)
    x: float
    y: float
    z: float
    axis_x: float
    axis_y: float
    axis_z: float
    radius: float = Field(gt=0)

    @model_validator(mode="after")
    def _axis_has_length(self) -> CylinderRefinement:
        if self.axis_x == self.axis_y == self.axis_z == 0:
            raise ValueError("cylinder refinement axis must have non-zero length")
        return self


class MeshRequest(MeshSettings):
    volume_keys: list[Ident] | None = Field(default=None, min_length=1)


class ExportRequest(MeshRequest):
    """A mesh request that also produces a Kratos deck.

    Export meshes the project itself rather than reusing whatever `POST /api/mesh` last
    produced: the gmsh worker keeps one model and clears it per request, so the only
    mesh an export can trust is the one it made.
    """
    include_materials: bool = True


# ── Project ─────────────────────────────────────────────────────────────────

class Deck(Base):
    """A Kratos deck that already exists on disk, standing in for the parametric model.

    Set by `core.kratos.external_deck.deck_project` for a case that is written as a deck rather than
    built from layers -- a dike analysis, say, with twenty stages, three material sets
    and phreatic multi-lines, none of which this schema can say. The deck is shown as
    its own mesh and calculated as the files it is; nothing is exported. Every other
    field of a project carrying one is the empty site `templates.blank_project` is, there
    because the schema requires it.
    """
    directory: str
    """Absolute. The files the parameters name are read from here."""
    parameters: str = "ProjectParameters.json"
    """The orchestrator file, by name inside `directory`. It names everything else."""
    parts: list[str] = Field(default_factory=list)
    """The deck's parts that some stage computes on or loads, in the order the stages
    first name them -- what this project's stages switch on and off (`stageable_keys`).
    Read off the deck when it is opened, so that validating a project never has to."""


FULL_BUILD_BLOCKS = ("excavation", "wall", "struts", "anchor_rows", "piles", "wells")
"""The `Project` fields the full build (`layered_soil` false) reads, and needs given."""


class Project(Base):
    name: str = "Deep excavation — Rotterdam Zuid"

    layered_soil: bool = True
    """Build the soil out of the layer stack and whatever the user drew, rather than
    also raising the seeded demo structures.

    `True` takes `solid_model._build_layered_soil`: one box per layer across the whole domain,
    plus the drawn beams, anchors, interfaces and custom parts, and no pit cut unless
    the excavation is staged. `False` takes the full path, which additionally raises the
    seeded 3D wall ring, strut frame and pile group and cuts the excavation void.

    Named `simple_example` until the stage editor made it user-visible, which was the
    wrong name twice over: it is not about examples, and the models that set it are not
    simple -- a staged model script sets it. The old spelling is still accepted on the
    way in (see `_reconcile_layered_soil`); nothing writes it any more.
    """

    dimension: Literal[2, 3] = 3
    """3 builds the solid model. 2 builds a planar section through it."""

    unit_system: Literal["SI", "kN"] = units.DEFAULT
    """The consistent set every value is in, and the deck and its results with it:
    "SI" (N, m, kg, s) or "kN" (kN, m, t, s). See `core/model/units.py`. Changed only through
    `PATCH /api/project/units`, which converts the values with it."""

    section_offset: float | None = None
    """Where the section is taken, as a world z. A 2D model is always the x-y plane,
    cut at a constant z. Resolved to the middle of the domain by the validator when the
    project is 2D and this is unset, so everything downstream -- geometry, mesh,
    viewport -- reads one authoritative number instead of each deriving its own."""

    domain: Domain
    materials: list[Material]
    layers: list[SoilLayer]
    excavation: Excavation | None = None
    """The demo pit of the full build, which needs it. A layered model has none."""
    lines: list[Line] = Field(default_factory=list)
    """The lines that split the soil, with the sheet piles (`split_soil`)."""
    bodies: list[SoilBody] = Field(default_factory=list)
    """The pieces those cut the layers into, with their names and materials. Kept in step
    with the layers and the lines each time a project is validated (`_split_the_soil`)."""
    # The seeded demo's own structures, which only the full build raises
    # (`solid_model._build_solids`). `None` in a model that has none of them; the full
    # build needs all of them, and the validator says so.
    wall: Wall | None = None
    struts: Struts | None = None
    anchor_rows: AnchorRows | None = None
    piles: Piles | None = None
    loads:list[PointLoad | LineLoad | SurfaceLoad] = Field(default_factory=list)
    beam_sections: list[BeamSection] = Field(default_factory=list)
    panel_sections: list[PanelSection] = Field(default_factory=list)
    # One collection per family, holding every kind of it: a 2D sheet pile, a 3D wall
    # panel and a 3D member are all "the piles" to the tree, the part-key namespace and
    # the structures patch, and keeping them in one list is what lets those stay as they
    # are. `loads[]` has held three kinds this way since it was written.
    beams: list[Beam | Panel | Member] = Field(default_factory=list)
    anchor_sections: list[AnchorSection] = Field(default_factory=list)
    anchors: list[Anchor | SpaceAnchor] = Field(default_factory=list)
    grout_sections: list[GroutSection] = Field(default_factory=list)
    """The grout bodies a grouted anchor may be made of (`Anchor.grout`)."""
    # Interfaces are their own collection rather than a flag on the beam: one sheet pile
    # can carry a different contact on each face, and a free interface has no beam at
    # all. `part_keys()` gives each one a key beside the structures, so the tree, the
    # viewport and the exporter name it the same way they name a pile.
    interface_sections: list[InterfaceSection] = Field(default_factory=list)
    interfaces: list[Interface] = Field(default_factory=list)
    interface_sides: Literal["screen"] = "screen"
    """How the document reads an interface's `side`: as the face on the screen. A
    document without it was saved before 2026-10-25 and read it walking the line; its
    one-side interfaces are converted when it loads (`migration.screen_sides`)."""
    drawn_phreatic_lines: Literal["whole_soil"] = "whole_soil"
    """How the document reads a phreatic line drawn on a line: as the water of the whole
    soil (`phreatic_lines`). A document without it was saved before 2026-11-18 and read
    it as a pressure on that line only; its phreatic lines drawn on a line are converted
    when it loads (`migration.drawn_water_lines`)."""
    # Its own collection, not folded into `loads[]`: a normal load is dimension-native
    # like a free interface (an arbitrary polyline, no 3D translation), not a
    # translated x/y vector like the three kinds `loads[]` already holds.
    normal_loads: list[NormalLoad] = Field(default_factory=list)
    wells: Wells | None = None
    water: WaterLevel | None = None
    """The phreatic level, or `None` for a model without one -- which is what a new
    project starts as. A model is not born with a water table at somebody else's depth;
    it has one when its author sets one. The level fixes no pressure by itself: it is
    the level a new hydrostatic `WaterPressureCondition` or `NormalLoad` is given
    (`core.model.drafts`), which the record then keeps as its own. Only a hydrostatic
    normal load saved without a level still reads it at export."""
    fluid: Fluid = Field(default_factory=Fluid)
    """The water in every soil's pores: its unit weight, bulk modulus and viscosity
    (`water_specific_weight`, `water_variables`)."""
    soil_water: dict[str, str] = Field(default_factory=dict)
    """The water each soil takes, for an aquifer under an aquitard: a soil part key
    (`soil_part_keys`: a layer, a body cut off one, or a custom soil part) to the id of a
    water line (`water_lines`) that acts as a head line for it, `INTERPOLATE`, or `DRY`.
    This is the model as built; a stage may give a soil another water from then on
    (`Stage.soil_water`, resolved by `core.model.stages.water_in`). An entry naming the
    phreatic line of a stage is the phreatic line there.

    A soil that is not in it takes the phreatic line its stage has on (`phreatic_lines`),
    which is the water of the whole soil wherever it was drawn. A head line acts only on the soils
    that take it. A soil takes its own entry, else its layer's (`water_of_bodies`). An
    interpolated soil gets the pressure of its boundary, which the soils around it set,
    interpolated down through it (Kratos' `ApplyConstantInterpolateLinePressureProcess`);
    2D only.

    An entry whose soil or line is gone goes with it, as a body's mesh size does."""
    boundary_conditions: list[BoundaryCondition] = Field(
        default_factory=standard_conditions)
    """The conditions the user prescribes on the model's boundaries and soil. The deck
    holds these and no others: a project with no water pressure condition fixes no water
    pressure, and one with no displacement condition holds nothing still. Left out --
    every project saved before the conditions existed, and a new one -- it is the
    standard supports (`standard_conditions`), which are what the export always wrote;
    given, even empty, it is exactly what it lists."""
    gravity_acceleration: float = Field(default=units.GRAVITY_SI, gt=0)
    """The gravitational acceleration g, in m/s2: both unit systems measure length in
    metres and time in seconds. The deck's self weight (`VOLUME_ACCELERATION`) is g, and
    the water's density is its specific weight over g (`water_variables`), so the water
    pressures stay those of `Fluid.specific_weight` whatever g is. Whether the self
    weight acts at all is the initial stage's (`core.model.stages.gravity`)."""
    mesh: MeshSettings = Field(default_factory=MeshSettings)
    custom_parts: list[CustomPart] = Field(default_factory=list)
    stages: list[Stage] = Field(default_factory=list)
    """The construction sequence, in creation order. Empty means an unstaged project --
    every project written before staged construction -- which exports exactly what it
    always did. That is the compatibility contract; see `test_export_golden.py`."""
    deck: Deck | None = None
    """A deck this project *is*, rather than one it exports. See `Deck`."""

    @model_validator(mode="before")
    @classmethod
    def _migrate_legacy_units(cls, value: object) -> object:
        """A project saved before the unit system existed, converted once into the
        current shape in SI, with the numbers the old exporter wrote (`core/model/migration.py`).
        A project saved before 2026-10 also calls its stages `phases`, and one saved
        before 2026-10-24 has boreholes (`migration.drop_boreholes`), and one saved
        before 2026-10-25 reads an interface's side walking its line
        (`migration.screen_sides`). One saved before 2026-11-02 has no `fluid`: its soils
        carry the water themselves (`migration.lift_water`). One saved before 2026-11-03
        switches gravity itself (`migration.drop_gravity`), and one saved before 2026-11
        has flow stages with no absolute tolerance (`migration.flow_tolerance`). One
        saved before 2026-11-18 sets a phreatic line drawn on a line on that line only
        (`migration.drawn_water_lines`), and one saved before 2026-11-24 keeps the
        water's specific weight on the water level (`migration.lift_water_weight`)."""
        return migration.upgraded(value)

    @model_serializer(mode="wrap")
    def _leave_out_absent_blocks(self, handler: SerializerFunctionWrapHandler) -> dict:
        """A model without a pit or the demo's structures says nothing about them: the
        saved file, the API's project and `model_dump` leave the `None` blocks out,
        so the GUI's Save and `kratos-cli save` write the same file."""
        data = handler(self)
        return {key: value for key, value in data.items()
                if (value is not None or key not in FULL_BUILD_BLOCKS)
                and (value or key not in ("lines", "bodies"))}

    @model_validator(mode="before")
    @classmethod
    def _drop_derived(cls, value: object) -> object:
        """Ignore fields the project publishes but does not accept.

        `soil_body_keys` and `soil_body_labels` are computed from the layers and the
        excavation, and go out with every project so the viewport knows which bodies
        exist and the Model explorer knows what to call them. A client that edits a
        project and PUTs it back sends the whole document, these fields included, and
        `extra: forbid` would refuse it over values the server itself produced.
        """
        derived = ("soil_body_keys", "soil_body_labels", "soil_body_materials",
                   "stageable_parts", "model_strategies", "flow_strategies")
        if not isinstance(value, dict) or not any(k in value for k in derived):
            return value
        return {k: v for k, v in value.items() if k not in derived}

    @model_validator(mode="before")
    @classmethod
    def _reconcile_layered_soil(cls, value: object) -> object:
        """Accept `simple_example`, the name `layered_soil` carried until sec 7.14.

        Every project file written before the rename spells it the old way, and a saved
        project is the one thing this application cannot re-derive -- so the old key is
        read for good rather than for a deprecation window. `extra: forbid` is what
        makes this a validator rather than a plain `alias`: the key has to be taken out
        of the payload, not merely mapped, or an old file is refused over the very field
        being migrated.

        Both present and disagreeing is refused. Which one the caller meant to edit is
        not knowable from the payload -- the same reasoning, and the same answer, as
        `Excavation._reconcile_floor_and_levels`.
        """
        if not isinstance(value, dict) or "simple_example" not in value:
            return value
        migrated = dict(value)
        legacy = migrated.pop("simple_example")
        current = migrated.get("layered_soil")
        if current is not None and bool(current) != bool(legacy):
            raise ValueError(
                f"layered_soil ({current}) and its old name simple_example ({legacy}) "
                f"disagree; send one of them"
            )
        migrated["layered_soil"] = legacy
        return migrated

    @model_validator(mode="before")
    @classmethod
    def _migrate_single_load(cls, value: object) -> object:
        """Accept old load records and remove the hidden out-of-plane 2D data."""
        if not isinstance(value, dict):
            return value
        migrated = dict(value)
        # `anchors` used to be the aggregate row block and is now the collection of
        # individual anchors. A saved project carries the block; move it across rather
        # than refusing to open.
        rows = migrated.get("anchors")
        if isinstance(rows, dict):
            migrated.setdefault("anchor_rows", rows)
            migrated["anchors"] = []
        if "load" in migrated and "loads" not in migrated:
            legacy = dict(migrated.pop("load"))
            magnitude = legacy.pop("magnitude")
            legacy.update({
                "id": "load",
                "name": "SurfaceLoad_1",
                "components": (0.0, -magnitude, 0.0),
                "distribution": "Uniform",
                "active": True,
            })
            migrated["loads"] = [legacy]

        normalised = []
        for raw in migrated.get("loads", []):
            if not isinstance(raw, dict):
                normalised.append(raw)
                continue
            load = dict(raw)
            components = load.get("components", ())
            if load.get("kind") == "point":
                load.pop("z", None)
                if len(components) == 3:
                    load["components"] = (components[0], components[1])
            elif (migrated.get("dimension") == 2
                  and load.get("name", "").startswith("LineLoad_")
                  and load.get("kind", "surface") == "surface"):
                load = {
                    "id": load["id"], "name": load["name"], "kind": "line",
                    "x0": load["x0"], "x1": load["x1"],
                    "y": migrated["domain"]["y_top"],
                    "thickness": load.get("thickness", 0.15),
                    "components": (components[0], components[1]),
                    "distribution": load.get("distribution", "Uniform"),
                    "active": load.get("active", True),
                }
            normalised.append(load)
        migrated["loads"] = normalised
        return migrated

    @model_validator(mode="after")
    def _water_for_hydrostatic_loads(self) -> Project:
        """A hydrostatic normal load with no level of its own takes `water`'s at export
        time. With no water level either there is nothing to derive it from, and quietly
        writing zero would be a wall with no water against it."""
        if self.water is None:
            for load in self.normal_loads:
                if (load.fluid_pressure_type == "Hydrostatic"
                        and load.reference_coordinate is None):
                    raise ValueError(
                        f"normal load {load.name!r} is hydrostatic, which needs a water "
                        "level to measure its pressure from; give it one, set the "
                        "project's, or make the load uniform"
                    )
        return self

    @model_validator(mode="after")
    def _soil_laws_follow_the_dimension(self) -> Project:
        """A soil model's law in the project's dimension: its counterpart when the
        project is the other dimension -- however the dimension came to change -- and
        its current name when it carries an old one (`GeoMohrCoulombWithTensionCutOff2D`,
        which Kratos still registers but will remove). Any other law is the user's, and
        is left exactly as typed."""
        for material in self.materials:
            material.constitutive_law = soil_models.law_in(material.constitutive_law,
                                                           self.dimension)
        return self

    def water_lines(self) -> list[WaterPressureCondition]:
        """The phreatic line and the head lines (`LINE_TYPES`) on the whole soil or drawn
        on a line (`LINE_TARGETS`), in the order of the list: the water the soils take.
        Where one was drawn is not where it acts (`on_the_whole_soil`, `soil_water`)."""
        return [c for c in self.boundary_conditions
                if isinstance(c, WaterPressureCondition) and c.on in LINE_TARGETS
                and c.fluid_pressure_type in LINE_TYPES]

    def phreatic_lines(self) -> list[WaterPressureCondition]:
        """The phreatic lines, the water of every soil that takes no other
        (`soil_water`). One a stage at most (`phreatic_lines_together`): a later stage
        may switch to another, a lower one for a pit pumped dry. A Phreatic_Multi_Line on
        a face, a part or a point is a boundary condition like any other, not one."""
        return [c for c in self.water_lines()
                if c.fluid_pressure_type == "Phreatic_Multi_Line"]

    def phreatic_lines_together(self) -> tuple[str | None, list[str]] | None:
        """Two phreatic lines that are on together, as (the stage's name, or None in a
        model with no stages, and their names), or None.

        Unstaged, every active line is on in the one stage there is. Staged, the first
        stage that has two on is named; a stage tree that does not linearise is the
        stages' own error to say, so it is let through here. A stage that names its
        phreatic line, or follows one that does (`Stage.phreatic_line`), has the one it
        names, and every other line is a head line there, so it has no two."""
        from core.model import stages        # which imports this module

        lines = [c for c in self.phreatic_lines() if c.active]
        if len(lines) < 2:
            return None
        if not self.stages:
            return None, [c.name for c in lines]
        try:
            order = stages.linearise(self)
        except stages.StageError:
            return None
        for stage in order:
            if any(each.phreatic_line is not None
                   for each in stages._chain_to(self, stage)):
                continue
            on = stages.active_parts(self, stage)
            both = [c.name for c in lines if c.id in on]
            if len(both) > 1:
                return stage.name, both
        return None

    def head_lines(self) -> list[WaterPressureCondition]:
        """The head lines a soil can take its water from (`soil_water`)."""
        return [c for c in self.water_lines() if c.fluid_pressure_type == "Head_Line"]

    def on_the_whole_soil(self, condition: WaterPressureCondition) -> bool:
        """Whether `condition` acts on the whole soil: a phreatic line, wherever it was
        drawn, and anything else on the whole soil but a head line, which acts only on
        the soils that take it (`soil_water`)."""
        if condition.on == "domain":
            return condition.fluid_pressure_type != "Head_Line"
        return any(condition is line for line in self.phreatic_lines())

    def water_of_bodies(self) -> dict[str, str]:
        """Each soil body that takes water of its own (`soil_water`), to the id of its line
        or `INTERPOLATE`: a body's own entry, else its layer's. The bodies are the keys
        `soil_bodies` and the custom soil parts have, which the deck writes."""
        bodies = [key for key, *_ in self.soil_bodies()]
        bodies += [part.key for part in self.custom_parts if part.mat is not None]
        out = {}
        for key in bodies:
            water = self.soil_water.get(key, self.soil_water.get(key.partition("__")[0]))
            if water is not None:
                out[key] = water
        return out

    @property
    def water_specific_weight(self) -> float:
        """The water's specific weight in the project's units: the project's own, or
        10 kN/m3 in its system -- a dry model's materials still describe water."""
        if self.fluid.specific_weight is not None:
            return self.fluid.specific_weight
        return units.from_si(WATER_SPECIFIC_WEIGHT_SI, units.SPECIFIC_WEIGHT,
                             self.unit_system)

    @property
    def water_variables(self) -> dict:
        """The water every soil is written with: `DENSITY_WATER`, `BULK_MODULUS_FLUID`
        and `DYNAMIC_VISCOSITY`, in the project's units (`soil_models.water`)."""
        return soil_models.water(self.unit_system, self.water_specific_weight,
                                 self.fluid.bulk_modulus, self.fluid.dynamic_viscosity,
                                 gravity=self.gravity_acceleration)

    @model_validator(mode="after")
    def _a_layered_model_has_no_pit(self) -> Project:
        """A saved layered project's pit, or one a script still passes, as lines and records
        that make the same bodies under the same keys (`migration.pit_as_lines`). A pit of
        one level dug nothing in a layered model, so it just goes."""
        pit = self.excavation
        if not self.layered_soil or pit is None:
            return self
        self.excavation = None
        if len(pit.levels) < 2:
            return self
        d = self.domain
        if self.dimension == 3 and (pit.z0 > d.z0 or pit.z1 < d.z1):
            raise ValueError(
                f"this model's pit spans z {pit.z0:g} to {pit.z1:g} of the domain's {d.z0:g} to "
                f"{d.z1:g}. Soil is split with lines now, and a line cuts across the whole "
                "domain: draw the pit as a solid, or make it as wide as the domain.")
        lines, bodies, outside = migration.pit_as_lines(
            pit.model_dump(), d.model_dump(),
            [(layer.id, layer.bottom, layer.top) for layer in self.layers])
        self.lines = [*self.lines, *[Line(**line) for line in lines]]
        self.bodies = [*self.bodies, *[SoilBody(**body) for body in bodies]]

        def named(keys: list[str]) -> list[str]:
            return [each for key in keys for each in outside.get(key, [key])]

        self.stages = [stage.model_copy(update={"activate": named(stage.activate),
                                                "deactivate": named(stage.deactivate)})
                       for stage in self.stages]
        return self

    @model_validator(mode="after")
    def _split_the_soil(self) -> Project:
        """Keep `bodies` in step with the pieces the layers are cut into, whichever edit
        changed them: a new piece gets a record, a piece that is gone loses its record, and
        a stage that named a whole layer now cut names each of its pieces, which is the
        same soil. The other collections are checked against the result."""
        _reject_duplicates([line.id for line in self.lines], "line")
        _reject_duplicates([body.key for body in self.bodies], "soil body")
        if self.lines and not self.layered_soil:
            raise ValueError("a project with layered_soil false takes no lines: its soil is "
                             "the seeded demo's")
        pieces = self.split_soil(removed=True)
        # A part keeps the material it was cut off with when its layer's changes: a record
        # that has none takes its layer's now, as a new piece does.
        pieces = [piece if piece.body is None or piece.body.mat is not None
                  else piece._replace(body=piece.body.model_copy(
                      update={"mat": piece.owner_mat}))
                  for piece in pieces]
        self.bodies = [piece.body for piece in pieces if piece.body is not None]
        # A removed piece keeps its record, but is in the model no more (`split_soil`).
        pieces = [piece for piece in pieces if piece.body is None or not piece.body.removed]
        owners = {piece.owner_key for piece in pieces}
        emptied = sorted({body.owner_key for body in self.bodies} - owners)
        if emptied:
            raise ValueError("every part of " + ", ".join(emptied) + " is removed: delete "
                             "the whole layer or soil surface instead")
        _reject_same_names(pieces, self.dimension)
        # The viewport keeps a line's drawing under its id, beside the parts', the
        # conditions' and the water level's.
        taken = sorted({line.id for line in self.lines}
                       & {*self._staged_parts_and_loads(), "excavation", "water",
                          *(condition.id for condition in self.boundary_conditions)})
        if taken:
            raise ValueError("line id collides with an existing model part key: "
                             + ", ".join(taken))
        known = {material.id for material in self.materials}
        for body in self.bodies:
            if body.mat is not None and body.mat not in known:
                raise ValueError(f"soil body {body.id!r} references unknown material "
                                 f"{body.mat!r}")
        cut: dict[str, list[str]] = {}
        for piece in pieces:
            if piece.body is not None:
                cut.setdefault(piece.owner_key, []).append(piece.key)

        def named(keys: list[str]) -> list[str]:
            return [each for key in keys for each in cut.get(key, [key])]

        if cut:
            self.stages = [stage.model_copy(update={"activate": named(stage.activate),
                                                    "deactivate": named(stage.deactivate)})
                           for stage in self.stages]
        return self

    @model_validator(mode="after")
    def _cross_references(self) -> Project:
        _reject_duplicates([m.id for m in self.materials], "material")
        _reject_duplicates([l.id for l in self.layers], "layer")
        _reject_duplicates([p.key for p in self.custom_parts], "custom_part")
        _reject_duplicates([load.id for load in self.loads], "load")
        _reject_duplicates([s.id for s in self.interface_sections], "interface_section")
        _reject_duplicates([i.id for i in self.interfaces], "interface")
        _reject_duplicates([n.id for n in self.normal_loads], "normal_load")
        _reject_duplicates([c.id for c in self.boundary_conditions], "boundary condition")
        # A condition on a line is a gmsh physical group of its own, named by its id, in
        # the namespace the parts' groups are in -- and a water pressure condition is a
        # key a stage names, in the namespace of the parts and loads.
        parts = set(self._staged_parts_and_loads()) | {"excavation", "water"}
        collisions = sorted(c.id for c in self.boundary_conditions if c.id in parts)
        if collisions:
            raise ValueError("boundary condition id collides with an existing model part "
                             "key: " + ", ".join(collisions))
        soil = self.soil_part_keys()
        for condition in self.boundary_conditions:
            if condition.on == "part" and condition.part not in soil:
                raise ValueError(
                    f"boundary condition {condition.id!r} is on part {condition.part!r}, "
                    "which is not a soil part of this project; the soil parts are "
                    + (", ".join(soil) or "none"))
        together = self.phreatic_lines_together()
        if together is not None:
            stage, names = together
            where = (f"in stage {stage!r}" if stage is not None
                     else "in this model, which has no stages")
            raise ValueError(
                "a stage has one phreatic line, and "
                + " and ".join(repr(name) for name in names) + f" are both on {where}: "
                "switch one off there, or make it a head line (Head_Line) and give it to "
                "its soils in Soil water")
        reserved = sorted({c.id for c in self.boundary_conditions if c.id == INTERPOLATE}
                          | {line.id for line in self.water_lines() if line.id in RESERVED_IDS})
        if reserved:
            raise ValueError(f"a {'water line' if reserved[0] == DRY else 'boundary condition'} "
                             f"cannot be called {reserved[0]!r}: a soil's water says that for "
                             + {INTERPOLATE: "interpolated", DRY: "a dry soil"}[reserved[0]])
        # What the soil or the line it named took with it goes too.
        lines = {line.id for line in self.water_lines()}
        self.soil_water = {key: water for key, water in self.soil_water.items()
                           if key in soil and (water in SOIL_WATERS or water in lines)}

        # Interfaces are the one collection whose references are checked here rather
        # than left to blow up in the exporter: an interface names a section *and* a
        # structure, and a pile deleted out from under one would otherwise mesh into
        # a contact against nothing.
        sections = {s.id for s in self.interface_sections}
        piles = {beam.id for beam in self.sheet_piles}
        for interface in self.interfaces:
            if interface.section not in sections:
                raise ValueError(
                    f"interface {interface.id!r} references unknown interface section "
                    f"{interface.section!r}"
                )
            if interface.structure is not None and interface.structure not in piles:
                raise ValueError(
                    f"interface {interface.id!r} follows {interface.structure!r}, which "
                    "is not a sheet pile in this project"
                )
        self._check_interface_lines()
        _reject_duplicates([s.id for s in self.beam_sections], "beam section")
        _reject_duplicates([s.id for s in self.panel_sections], "panel section")
        # One id namespace across all three pile kinds: they share a collection, a
        # part-key namespace and a tree node, so a panel named after a sheet pile is
        # the same collision two sheet piles would be.
        _reject_duplicates([beam.id for beam in self.beams], "beam")
        _reject_duplicates([s.id for s in self.anchor_sections], "anchor section")
        _reject_duplicates([a.id for a in self.anchors], "anchor")
        _reject_duplicates([s.id for s in self.grout_sections], "grout section")

        occupied = {
            "excavation", "wall", "struts", "anchors", "piles", "water", "wells",
        } | set(self.soil_body_keys) | {part.key for part in self.custom_parts}
        collisions = sorted(load.id for load in self.loads if load.id in occupied)
        if collisions:
            raise ValueError(
                "load id collides with an existing model part key: " + ", ".join(collisions)
            )
        # Beams share the one part-key namespace with the loads created before them, so
        # the check has to see both -- a sheet pile named after a load is as broken as
        # one named after the wall.
        occupied |= {load.id for load in self.loads}
        collisions = sorted(beam.id for beam in self.beams if beam.id in occupied)
        if collisions:
            raise ValueError(
                "beam id collides with an existing model part key: " + ", ".join(collisions)
            )
        occupied |= {beam.id for beam in self.beams}
        collisions = sorted(a.id for a in self.anchors if a.id in occupied)
        if collisions:
            raise ValueError(
                "anchor id collides with an existing model part key: " + ", ".join(collisions)
            )

        self._check_stages()
        self._check_stage_water()

        known = {m.id for m in self.materials}
        for layer in self.layers:
            if layer.mat not in known:
                raise ValueError(f"layer {layer.id} references unknown material {layer.mat!r}")
        for part in self.custom_parts:
            if part.mat is not None and part.mat not in known:
                raise ValueError(
                    f"custom part {part.key} references unknown material {part.mat!r}"
                )
        # A material a stage makes a soil of is in use as a layer's is: deleting it is
        # refused, naming the stage, rather than the stage quietly losing its soil.
        for each in self.stages:
            for soil_key, material in each.soil_material.items():
                if material not in known:
                    raise ValueError(
                        f"stage {each.id!r} makes soil {soil_key} of unknown material "
                        f"{material!r}")
        # Structures are placed against the *extent*, not the domain: a load or a pile
        # standing on a drawn embankment above `y_top` is on model geometry, and the
        # domain is only the layer block. See `Project.extent`.
        extent = self.extent()
        for load in self.loads:
            # A point load may also sit on the part of a pile above the ground, which
            # carries it down into the soil (`meshing.loaded_elements` puts it on the
            # pile's node there). Only a live pile: an inactive one is not meshed.
            if load.kind == "point" and not (
                extent.x0 <= load.x <= extent.x1
                and extent.y_bottom <= load.y <= extent.y_top
            ) and not any(
                point_on_polyline((load.x, load.y), beam.points, ATTACHMENT_TOLERANCE)
                for beam in self.sheet_piles if beam.active
            ):
                raise ValueError(
                    f"point load {load.id!r} lies outside the domain; above the ground "
                    "it has to be on a sheet pile"
                )
            if load.kind == "line" and not (
                extent.x0 <= load.x0 < load.x1 <= extent.x1
                and extent.y_bottom <= min(load.y, load.end_y)
                and max(load.y, load.end_y) <= extent.y_top
            ):
                raise ValueError(f"line load {load.id!r} lies outside the domain")

        tendons = {s.id for s in self.anchor_sections}
        for anchor in self.anchors:
            if anchor.section not in tendons:
                raise ValueError(
                    f"anchor {anchor.id} references unknown anchor section "
                    f"{anchor.section!r}"
                )
        for anchor in self.plane_anchors:
            # Its top is free, as a pile's is: a strut may hang from the part of a pile
            # above the ground, and its tail is a fixed point that no soil has to hold.
            for x, y in (anchor.head, anchor.tail):
                if not (extent.x0 <= x <= extent.x1 and extent.y_bottom <= y):
                    raise ValueError(
                        f"anchor {anchor.id!r} lies outside the domain at ({x}, {y})"
                    )
            # An end joined to the soil has to be where soil can be: a head that is on no
            # pile, and a free tail. Only checked while the anchor is active, as a
            # disabled anchor is not built.
            if anchor.active:
                for end, (x, y) in self.anchor_soil_ends(anchor):
                    if y > extent.y_top:
                        raise ValueError(
                            f"anchor {anchor.id!r} {end} at ({x}, {y}) is joined to the "
                            "soil but lies above it"
                        )
        self._check_grouted_anchors(extent)
        for anchor in self.space_anchors:
            for point in (anchor.head, anchor.tail):
                if not extent.contains(*point):
                    raise ValueError(
                        f"anchor {anchor.id!r} lies outside the domain at {point}"
                    )

        sections = {s.id for s in self.beam_sections}
        for beam in self.sheet_piles:
            if beam.section not in sections:
                raise ValueError(
                    f"beam {beam.id} references unknown beam section {beam.section!r}"
                )
            # A pile may stand out above the ground -- a load at its head is carried
            # down it into the soil, and `solid_model._embed_beams` keeps that part --
            # so its top is not held to the model. Its sides and toe are, and some of
            # it has to be in the ground, or nothing holds it.
            for x, y in beam.points:
                if not (extent.x0 <= x <= extent.x1 and extent.y_bottom <= y):
                    raise ValueError(
                        f"beam {beam.id!r} lies outside the domain at ({x}, {y})"
                    )
            if min(y for _, y in beam.points) >= extent.y_top:
                raise ValueError(
                    f"beam {beam.id!r} lies wholly above the ground; part of it has to "
                    "be in the soil"
                )
        # A member stands in the same profile library the sheet piles use; a panel has
        # its own, because a thickness is not an area and an inertia.
        for member in self.members:
            if member.section not in sections:
                raise ValueError(
                    f"beam {member.id} references unknown beam section {member.section!r}"
                )
            for point in member.points:
                if not extent.contains(*point):
                    raise ValueError(
                        f"member {member.id!r} lies outside the domain at {point}"
                    )
        wall_sections = {s.id for s in self.panel_sections}
        for panel in self.panels:
            if panel.section not in wall_sections:
                raise ValueError(
                    f"panel {panel.id} references unknown panel section {panel.section!r}"
                )
            for x, z in panel.footprint:
                for y in (panel.y_top, panel.y_toe):
                    if not extent.contains(x, y, z):
                        raise ValueError(
                            f"panel {panel.id!r} lies outside the domain at ({x}, {y}, {z})"
                        )
        self._check_stage_sections()
        validate_layer_stack(self.layers)

        if self.dimension == 2:
            low, high = self.section_bounds()
            if self.section_offset is None:
                # A section through a symmetric excavation belongs on its axis.
                object.__setattr__(self, "section_offset", (low + high) / 2)
            elif not (low < self.section_offset < high):
                # Strictly inside: a plane flush with a domain face grazes the outside
                # of the solid and cuts a zero-area or knife-edge face out of it.
                raise ValueError(
                    f"section_offset {self.section_offset} must lie strictly inside the "
                    f"domain along {self.section_normal()} ({low}, {high})"
                )
        # In 3D these are inert and deliberately unchecked: editing the domain while in
        # 3D must not fail on a stale section plane the user cannot even see.

        if not self.layered_soil:
            missing = [name for name in FULL_BUILD_BLOCKS if getattr(self, name) is None]
            if missing:
                raise ValueError(
                    "a project with layered_soil false builds the seeded demo pit, and "
                    f"needs {', '.join(missing)}")
            e = self.pit()
            if not self.domain.contains_plan(e.x0, e.x1, e.z0, e.z1):
                raise ValueError("excavation extends outside the domain in plan")
            if len(e.levels) > 1:
                raise ValueError("the full build cuts one void, down to one level; split a "
                                 "layered model's soil with lines to dig it in stages")
            if not self.domain.y_bottom < e.floor_y < self.domain.y_top:
                raise ValueError(
                    "every excavation level must lie inside the domain depth range")
        return self

    def section_normal(self) -> str:
        """The axis the section plane is normal to. Always z: 2D is the x-y plane."""
        return "z"

    def extent(self) -> Domain:
        """How far the model reaches: the domain grown to cover every custom part.

        `Domain` is the block the soil layers fill, and a drawn or imported part
        is not held to it -- an embankment stands above `y_top`. Anything asking "may a
        structure be here?" wants this, not the domain: a load on a custom layer above
        ground stands on model geometry, and refusing it as "outside the domain" is the
        bug this exists to fix. `solid_model.SECTION_PAD` measures the section the same way,
        from the built solids rather than the declared box.

        Parts with no recorded box contribute nothing, so an older project is unchanged.
        """
        boxes = [p.bbox for p in self.custom_parts if p.bbox is not None]
        if not boxes:
            return self.domain
        d = self.domain
        return Domain(
            x0=min([d.x0] + [b[0] for b in boxes]),
            y_bottom=min([d.y_bottom] + [b[1] for b in boxes]),
            z0=min([d.z0] + [b[2] for b in boxes]),
            x1=max([d.x1] + [b[3] for b in boxes]),
            y_top=max([d.y_top] + [b[4] for b in boxes]),
            z1=max([d.z1] + [b[5] for b in boxes]),
        )

    def ground_y(self) -> float:
        """The elevation a surface load lies on: the top of the model.

        A `SurfaceLoad` carries no level of its own -- it sits on the ground surface --
        and
        that used to be read as `domain.y_top`. But the domain is only the block the
        layers fill, so once a drawn embankment stands above it, `domain.y_top`
        is buried inside the fill rather than on top of it. `extent` knows where the
        model actually ends; everything that places or reads a surface load asks here,
        so the build, the exporter and `core/model/load_translation.py` agree on one answer.
        """
        return self.extent().y_top

    def elevation_of(self, load: PointLoad | LineLoad | SurfaceLoad) -> float:
        """Where a load lies, whichever kind it is.

        A point or line load carries its own y. A surface load may leave it unset,
        which means the top of the model -- the reading every such load had before the
        field existed.
        """
        if load.kind == "surface":
            return self.ground_y() if load.y is None else load.y
        return load.y

    def section_bounds(self) -> tuple[float, float]:
        """How far the section may travel: the domain's out-of-plane depth."""
        return (self.domain.z0, self.domain.z1)

    def cut_at(self) -> float:
        """Where the section plane sits, resolved even when nothing has resolved it.

        A 3D project never runs the validator that fills `section_offset` in (only
        dimension 2 does), yet the solid model still needs the plane: it is where a
        sheet pile, an anchor and a 2D load are built. Falling back to the mid-plane
        picks exactly what switching to 2D would pick, so a structure does not move
        when the mode changes.
        """
        low, high = self.section_bounds()
        return self.section_offset if self.section_offset is not None else (low + high) / 2

    def loads_for(self, dimension: int) -> list[PointLoad | LineLoad | SurfaceLoad]:
        """The loads this dimension builds, in `loads[]` order.

        A translated pair holds two records for one load, so exactly one of them is the
        model's or the load is applied twice. The section builds its own kinds; the
        solid model builds the surface loads, plus the 2D loads nothing was derived
        from -- a point load, or a line load below `y_top`, which have no surface form
        and are carried at the section plane instead (`solid_model._load_footprint_tools`).
        """
        if dimension == 2:
            # A pad whose footprint misses the section plane does not load the section;
            # its 2D half is kept, so moving the plane onto it brings it back.
            cut = self.cut_at()
            clear = {load.id: load.derived_from for load in self.loads
                     if load.kind == "surface"
                     and not load.z0 - 1e-9 <= cut <= load.z1 + 1e-9}
            off = set(clear.values()) | {load.id for load in self.loads
                                         if load.derived_from in clear}
            return [load for load in self.loads
                    if load.kind != "surface" and load.id not in off]
        # Both ends of every pair, so a 2D half is recognised whether it was the record
        # the user authored or the one translated from a surface load.
        paired = {id for load in self.loads if load.derived_from is not None
                  for id in (load.id, load.derived_from)}
        return [load for load in self.loads
                if load.kind == "surface" or load.id not in paired]

    def material(self, mat_id: str) -> Material:
        return next(m for m in self.materials if m.id == mat_id)

    def pit(self) -> Excavation:
        """The excavation, for the full build, which has one."""
        if self.excavation is None:
            raise ValueError("the project has no excavation")
        return self.excavation

    def beam_section(self, section_id: str) -> BeamSection:
        return next(s for s in self.beam_sections if s.id == section_id)

    def panel_section(self, section_id: str) -> PanelSection:
        return next(s for s in self.panel_sections if s.id == section_id)

    def anchor_section(self, section_id: str) -> AnchorSection:
        return next(s for s in self.anchor_sections if s.id == section_id)

    def interface_section(self, section_id: str) -> InterfaceSection:
        return next(s for s in self.interface_sections if s.id == section_id)

    def sectioned_structures(self) -> dict[str, Beam | Panel | Member | Anchor
                                           | SpaceAnchor | Interface]:
        """Every structure that is made of a section, by id: the sheet piles, wall
        panels and members, the anchors, and the interfaces -- what a stage may make of
        another material (`Stage.structure_section`)."""
        return {record.id: record
                for record in [*self.beams, *self.anchors, *self.interfaces]}

    def section_library(self, structure: Beam | Panel | Member | Anchor | SpaceAnchor
                        | Interface) -> tuple[str, Sequence[BeamSection | PanelSection
                                                          | AnchorSection
                                                          | InterfaceSection]]:
        """(its kind of section, as `section add` names it, the sections of that kind)
        `structure` may be made of: a sheet pile and a member the beam sections, a wall
        panel the panel sections, either kind of anchor the anchor sections, an interface
        the interface sections. A structure takes a material of its own kind only."""
        if isinstance(structure, Panel):
            return "panel", list(self.panel_sections)
        if isinstance(structure, (Beam, Member)):
            return "beam", list(self.beam_sections)
        if isinstance(structure, (Anchor, SpaceAnchor)):
            return "anchor", list(self.anchor_sections)
        return "interface", list(self.interface_sections)

    def _check_stage_sections(self) -> None:
        """The material each stage makes a structure of (`Stage.structure_section`) is a
        section of that structure's own kind, and the prestress it gives an anchor
        (`Stage.anchor_prestress`) a number. A structure that is gone takes its entries
        with it, as a soil takes its material; a section a stage uses is in use as a
        structure's is, so deleting it is refused, naming the stage."""
        structures = self.sectioned_structures()
        anchors = {anchor.id for anchor in self.anchors}
        for stage in self.stages:
            stage.structure_section = {key: section
                                       for key, section in stage.structure_section.items()
                                       if key in structures}
            # An anchor that is gone takes its prestress with it, as it takes its material.
            stage.anchor_prestress = {key: value
                                      for key, value in stage.anchor_prestress.items()
                                      if key in anchors}
            for key, value in stage.anchor_prestress.items():
                if not math.isfinite(value):
                    raise ValueError(f"stage {stage.id!r} gives anchor {key} a prestress "
                                     "that is not a number")
            for key, section in stage.structure_section.items():
                kind, library = self.section_library(structures[key])
                if section not in {each.id for each in library}:
                    raise ValueError(
                        f"stage {stage.id!r} makes {key} of {section!r}, which is no "
                        f"{kind} section")

    def interface_path(self, interface: Interface) -> list[tuple[float, float]]:
        """The polyline `interface` runs along: its own points, the whole of its pile,
        or the part of the pile between From and To. In the pile's own order, so the
        walking sides of the part are the pile's."""
        if interface.structure is None:
            return [(x, y) for x, y in interface.points or []]
        pile = next(b for b in self.sheet_piles if b.id == interface.structure)
        line = [(x, y) for x, y in pile.points]
        if interface.stretch is None:
            return line
        start, end = (polylines.nearest(line, point)[2] for point in interface.stretch)
        return polylines.between(line, start, end)

    def _check_interface_lines(self) -> None:
        """Each interface fits the line it runs along, and no two hold the same face.

        Called from `_cross_references`, once each interface's pile is known to exist.
        Also brings `side` to the words of its line (left and right on a steep line,
        below and above on a flat one) and saves a stretch that reaches from one end of
        the pile to the other as None, the whole pile, so the record keeps one form.
        """
        piles = {beam.id: beam for beam in self.sheet_piles}
        for interface in self.interfaces:
            if interface.stretch is not None:
                pile = piles[interface.structure or ""]
                line = [(x, y) for x, y in pile.points]
                for label, point in zip(("From", "To"), interface.stretch):
                    away = polylines.nearest(line, point)[1]
                    if away > STRETCH_TOLERANCE:
                        raise ValueError(
                            f"{interface.name}: {label} {_xy(point)} is {away:.3g} m from "
                            f"{pile.name}; From and To are points on the pile"
                        )
                if all(min(math.dist(point, end) for end in (line[0], line[-1]))
                       <= STRETCH_TOLERANCE for point in interface.stretch):
                    interface.stretch = None
            if interface.side != "both":
                first, second = polylines.faces(self.interface_path(interface))
                interface.side = (first if interface.side in ("left", "below")
                                  else second)
        self._no_double_contact(piles)
        self._no_free_line_along_a_pile()

    def _no_double_contact(self, piles: dict[str, Beam]) -> None:
        """Two interfaces may not hold the same face of one pile over the same length:
        the soil there would be split twice, with two contacts between one pair of
        faces. A switched-off interface holds nothing, so it may stand in for another
        until it is switched on."""
        held: list[tuple[Interface, set[str], float, float]] = []
        for interface in self.interfaces:
            if interface.structure is None or not interface.active:
                continue
            line = [(x, y) for x, y in piles[interface.structure].points]
            path = self.interface_path(interface)
            start, end = sorted(polylines.nearest(line, point)[2]
                                for point in (path[0], path[-1]))
            faces: set[str] = (set(polylines.faces(path)) if interface.side == "both"
                               else {interface.side})
            for other, other_faces, low, high in held:
                if other.structure != interface.structure:
                    continue
                common = sorted(faces & other_faces, key=FACE_ORDER.index)
                over = (max(start, low), min(end, high))
                if not common or over[1] - over[0] <= STRETCH_TOLERANCE:
                    continue
                part = polylines.between(line, *over)
                axis, index = ("y", 1) if polylines.is_steep(line) else ("x", 0)
                raise ValueError(
                    f"{interface.name} and {other.name} both hold the {common[0]} face of "
                    f"{piles[interface.structure].name} between {axis} {part[0][index]:g} "
                    f"and {axis} {part[-1][index]:g}"
                )
            held.append((interface, faces, start, end))

    def _no_free_line_along_a_pile(self) -> None:
        """A free line that runs along a live pile would split the soil from the soil
        there, with the pile still welded to one of them and no ties while it is not
        installed: an interface on the pile is what is meant."""
        for interface in self.interfaces:
            if interface.structure is not None:
                continue
            for pile in self.sheet_piles:
                if pile.active and _runs_along(interface.points or [], pile.points):
                    raise ValueError(
                        f"{interface.name} runs along {pile.name}. Put it on {pile.name} "
                        "instead (Along in the window, --structure on the command line) "
                        "and set From and To"
                    )

    @property
    def active_interfaces(self) -> list[Interface]:
        """The interfaces this model actually builds: 2D only, and only those whose
        structure is itself active. A contact against a switched-off pile is not a
        contact, and silently exporting one would weld the soil back together."""
        if self.dimension != 2:
            return []
        live = {beam.id for beam in self.sheet_piles if beam.active}
        return [i for i in self.interfaces
                if i.active and (i.structure is None or i.structure in live)]

    @property
    def active_normal_loads(self) -> list[NormalLoad]:
        """The normal loads this model actually builds: 2D only, like `active_interfaces`."""
        if self.dimension != 2:
            return []
        return [n for n in self.normal_loads if n.active]

    @property
    def drawn_conditions(self) -> list[AnyCondition]:
        """The active boundary conditions on a drawn line or point, which the section
        embeds: 2D only, like `active_normal_loads`."""
        if self.dimension != 2:
            return []
        return [c for c in self.boundary_conditions
                if c.active and c.on in ("line", "point")]

    # The kind-wise views of the two mixed collections. Every consumer wants one
    # dimension's worth at a time -- the 2D build, the 3D build, the exporter's element
    # tables -- and `isinstance` scattered through all of them would say much less about
    # why the split is there.
    @property
    def sheet_piles(self) -> list[Beam]:
        """The 2D sheet piles: in-plane polylines, built in a section only."""
        return [b for b in self.beams if isinstance(b, Beam)]

    @property
    def panels(self) -> list[Panel]:
        """The 3D walls: plan footprints swept between two levels, meshed as shells."""
        return [b for b in self.beams if isinstance(b, Panel)]

    @property
    def members(self) -> list[Member]:
        """The 3D 1D members: bored piles, king posts and struts."""
        return [b for b in self.beams if isinstance(b, Member)]

    @property
    def plane_anchors(self) -> list[Anchor]:
        return [a for a in self.anchors if isinstance(a, Anchor)]

    @property
    def space_anchors(self) -> list[SpaceAnchor]:
        return [a for a in self.anchors if isinstance(a, SpaceAnchor)]

    def grout_section(self, section_id: str) -> GroutSection:
        return next(s for s in self.grout_sections if s.id == section_id)

    def grout_interface(self, grout: GroutSection) -> InterfaceSection:
        """The interface material of `grout`'s contact with the soil: its own, or one of
        `grout.contact_law` that takes its numbers from the soil (`GroutSection.interface`)."""
        if grout.interface is not None:
            return next(s for s in self.interface_sections if s.id == grout.interface)
        return InterfaceSection(id=grout.id, name=f"{grout.name} skin",
                                constitutive_law=grout.contact_law)

    @property
    def grouted_anchors(self) -> list[Anchor]:
        """The active 2D anchors with a grouted tail: those with a grout body in the
        section (`solid_model._embed_beams`) and in the deck."""
        return [a for a in self.plane_anchors if a.active and a.grouted]

    def _check_grouted_anchors(self, extent) -> None:
        """A grouted anchor's grout material exists, and so does its contact; and an
        active one's grout body lies in the soil, which it is tied to along its length.
        A grout material in use is not deleted, nor the interface material it names."""
        grouts = {s.id: s for s in self.grout_sections}
        contacts = {s.id for s in self.interface_sections}
        for grout in self.grout_sections:
            if grout.interface is not None and grout.interface not in contacts:
                raise ValueError(
                    f"grout section {grout.id!r} references unknown interface section "
                    f"{grout.interface!r}")
        for anchor in self.plane_anchors:
            if anchor.grout is not None and anchor.grout not in grouts:
                if anchor.grouted:
                    raise ValueError(
                        f"anchor {anchor.id} references unknown grout section "
                        f"{anchor.grout!r}")
                # A grout kept for a tail that is not grouted now goes with its material.
                anchor.grout = None
            if not (anchor.active and anchor.grouted):
                continue
            for x, y in (anchor.grout_start, anchor.tail):
                if y > extent.y_top:
                    raise ValueError(
                        f"anchor {anchor.id!r} has a grout body that is above the soil at "
                        f"({x:g}, {y:g}); it is tied to the soil along its length")

    def anchor_on_structure(self, anchor: Anchor | SpaceAnchor) -> bool:
        """Whether the head of `anchor` is on a live structure, whose node it then
        shares: a sheet pile for a 2D anchor, a wall or a member for a 3D one. A head
        on none is a node of the soil mesh instead -- an anchor needs no structure. A
        fixed head shares no node, so it is on no structure wherever it is."""
        if anchor.head_end == "fixed":
            return False
        if isinstance(anchor, SpaceAnchor):
            return (any(point_on_panel(anchor.head, panel, ATTACHMENT_TOLERANCE)
                        for panel in self.panels if panel.active)
                    or any(point_on_polyline(anchor.head, member.points,
                                             ATTACHMENT_TOLERANCE)
                           for member in self.members if member.active))
        return any(point_on_polyline(anchor.head, beam.points, ATTACHMENT_TOLERANCE)
                   for beam in self.sheet_piles if beam.active)

    def anchor_soil_ends(self, anchor: Anchor | SpaceAnchor
                         ) -> list[tuple[str, tuple[float, ...]]]:
        """The ends of `anchor` that are nodes of the soil mesh, as ("head" | "tail",
        point): a free head when it is on no structure, the tail when it is free."""
        ends: list[tuple[str, tuple[float, ...]]] = []
        if anchor.head_end == "free" and not self.anchor_on_structure(anchor):

            ends.append(("head", anchor.head))
        if anchor.tail_end == "free":
            ends.append(("tail", anchor.tail))
        return ends

    def structures_for(self, dimension: int) -> list[Beam | Panel | Member]:
        """The structures this dimension builds, in `beams[]` order.

        A translated pair holds a sheet pile and a wall panel for one wall, so exactly
        one of them is the model's or the wall is built twice. The section builds its
        own kind; the solid model builds the panels and members, plus the piles nothing
        was translated from -- a raking or stepped pile has no panel form and is swept
        onto the section plane instead (`solid_model._section_sweeps`).
        """
        if dimension == 2:
            return [b for b in self.beams if isinstance(b, Beam)]
        paired = {i for b in self.beams if b.derived_from is not None
                  for i in (b.id, b.derived_from)}
        return [b for b in self.beams
                if isinstance(b, (Panel, Member)) or b.id not in paired]

    def structures_3d(self) -> list[Panel | Member]:
        """Everything a 3D model builds structure from, in `beams[]` order."""
        return [b for b in self.beams if isinstance(b, (Panel, Member))]

    def _check_stages(self) -> None:
        """The construction sequence is a tree of real stages over real parts.

        Structure only. Whether the tree can be flattened into the one sequence Kratos
        runs is the export's question, not this one -- a branch is a legitimate thing to
        have half-built in the editor, and refusing it here would make it impossible to
        type (see `Stage`).
        """
        if not self.stages:
            return
        _reject_duplicates([stage.id for stage in self.stages], "stage")

        ids = {stage.id for stage in self.stages}
        roots = [stage.id for stage in self.stages if stage.parent is None]
        if len(roots) != 1:
            raise ValueError(
                "a construction sequence needs exactly one root stage -- the one that "
                f"starts from the model as built -- but {len(roots)} have no parent"
            )
        for stage in self.stages:
            if stage.parent is not None and stage.parent not in ids:
                raise ValueError(
                    f"stage {stage.id!r} starts from nowhere: there is no stage "
                    f"{stage.parent!r}"
                )
            if stage.parent == stage.id:
                raise ValueError(f"stage {stage.id!r} starts from itself")

        # Every stage has to reach the root by following parents. Anything that does not
        # is in a cycle, which would make `core.model.stages` walk for ever.
        parents = {stage.id: stage.parent for stage in self.stages}
        for start in ids:
            seen: set[str] = set()
            at: str | None = start
            while at is not None:
                if at in seen:
                    raise ValueError(
                        f"stages form a cycle through {at!r}; every stage must lead "
                        "back to the one that starts from the model as built"
                    )
                seen.add(at)
                at = parents[at]

        # A stage may only name parts the model actually has. Caught here rather than at
        # export because a stage naming a deleted structure is a modelling mistake the
        # user can fix, and finding it only when Calculate is pressed would be late.
        parts = set(self.stageable_keys())
        for stage in self.stages:
            unknown = sorted({key for key in stage.activate + stage.deactivate
                              if key not in parts})
            if unknown:
                raise ValueError(
                    f"stage {stage.id!r} names no such part: {', '.join(unknown)}"
                )

    def _check_stage_water(self) -> None:
        """The water each stage gives (`Stage.phreatic_line`, `soil_water`,
        `condition_values`) names real lines, soils and conditions, and its values make
        records that hold. So does the material it makes a soil of (`soil_material`),
        whose soil is pruned here as the water's is; its material is checked with the
        layers'.

        What a deleted line, soil or condition took with it goes, as it does from
        `Project.soil_water`: a stage's phreatic line that is no water line any more is
        the stage before's again. A value a condition of its kind does not have, or one
        that makes it unusable -- a phreatic line whose x no longer increases -- is the
        user's to fix, and refused."""
        if not self.stages:
            return
        from core.model import stages        # which imports this module

        lines = {line.id for line in self.water_lines()}
        soil = set(self.soil_part_keys())
        conditions = self.valued_records()
        for stage in self.stages:
            if stage.phreatic_line is not None and stage.phreatic_line not in lines:
                stage.phreatic_line = None
            stage.soil_water = {key: water for key, water in stage.soil_water.items()
                                if key in soil and (water in SOIL_WATERS or water == PHREATIC
                                                    or water in lines)}
            # A soil a line no longer cuts off, or a deleted surface, takes its material
            # with it, as it takes its water.
            stage.soil_material = {key: mat for key, mat in stage.soil_material.items()
                                   if key in soil}
            kept: dict[str, dict[str, Any]] = {}
            for id, fields in stage.condition_values.items():
                condition = conditions.get(id)
                if condition is None:
                    continue
                allowed = STAGE_VALUES.get(condition.kind, ())
                stray = sorted(set(fields) - set(allowed))
                if stray:
                    raise ValueError(
                        f"stage {stage.id!r} gives {valued_noun(condition)} {id!r} a "
                        f"value of {', '.join(stray)}, which a stage cannot change"
                        + (f"; it can change {', '.join(allowed)}" if allowed
                           else "; switch it on or off instead"))
                if fields:
                    kept[id] = dict(fields)
            stage.condition_values = kept
        for stage in self.stages:
            values = stages.stage_values(self, stage)
            for id, fields in values.items():
                try:
                    stages.with_values(conditions[id], fields)
                except ValidationError as failure:
                    reason = "; ".join(error["msg"].removeprefix("Value error, ")
                                       for error in failure.errors())
                    raise ValueError(f"in stage {stage.id!r}: {reason}") from None

    @computed_field  # type: ignore[prop-decorator]
    @property
    def soil_body_keys(self) -> list[str]:
        """The part keys of `soil_bodies`, published with the project.

        Read by the viewport, which needs to know which soil bodies exist in order to
        show them and cannot work it out for itself: deriving the split in the
        browser would be a second implementation of `soil_bodies` to keep in step with
        this one. It is published, not accepted -- `_drop_derived` removes it on the way
        back in -- so a client that echoes the project it was given is not rejected for
        a field it did not invent.
        """
        return [key for key, *_ in self.soil_bodies()]

    @computed_field  # type: ignore[prop-decorator]
    @property
    def soil_body_labels(self) -> dict[str, str]:
        """What to call each soil body in front of a user, keyed by part key.

        A body that is the whole of its layer is just the layer's name. A piece of a cut
        layer or soil surface is called by the name the user gave it, as typed; a piece
        with the name it was given (`GIVEN_BODY_NAME`) says what it is a piece of, as
        `Soil_1 · Part 1`.

        Published beside `soil_body_keys` rather than derived in the browser, for the same
        reason: the split is this class's to describe.
        """
        def label(piece: SoilPiece) -> str:
            if piece.body is None:
                return piece.owner_name
            if GIVEN_BODY_NAME.fullmatch(piece.body.name):
                return f"{piece.owner_name} · {piece.body.name}"
            return piece.body.name

        return {piece.key: label(piece) for piece in self.split_soil()}

    @computed_field  # type: ignore[prop-decorator]
    @property
    def soil_body_materials(self) -> dict[str, str]:
        """The material of each soil body, keyed by part key: its own, or its layer's.

        Published beside `soil_body_labels`, for the Model explorer's rows."""
        return {piece.key: (piece.body.mat if piece.body and piece.body.mat
                            else piece.owner_mat)
                for piece in self.split_soil()}

    def _soil_cutters(self) -> tuple[regions.Polyline, ...]:
        """What cuts the layers: the lines and the sheet piles, a pile that is switched off
        too, so that switching it renames no soil. A wall or member of the solid model
        does not. Nothing cuts the full build."""
        if not self.layered_soil:
            return ()
        polylines = [line.points for line in self.lines]
        polylines += [pile.points for pile in self.sheet_piles]
        return tuple(tuple((float(x), float(y)) for x, y in points) for points in polylines)

    def _pieces_with(self, cutters: tuple[regions.Polyline, ...]
                     ) -> list[tuple[SoilLayer | CustomPart, tuple[regions.Piece, ...]]]:
        """The pieces of every layer, then of every drawn soil surface a line can cut
        (`CustomPart.section_outline`), that `cutters` make."""
        d = self.domain
        found: list[tuple[SoilLayer | CustomPart, tuple[regions.Piece, ...]]] = [
            (layer, regions.pieces(d.x0, d.x1, layer.bottom, layer.top, cutters))
            for layer in self.layers]
        if not self.layered_soil:
            return found
        for part in self.custom_parts:
            section = part.section_outline()
            if section is not None:
                found.append((part, regions.polygon_pieces(section[0], cutters)))
        return found

    def split_soil(self, removed: bool = False) -> list[SoilPiece]:
        """The pieces the layers and the drawn soil surfaces are cut into, each with its key
        and its record. A piece removed on its own (`SoilBody.removed`) is not in the model,
        so it is left out, unless `removed` asks for it too: `_split_the_soil` keeps its
        record.

        A layer in one piece is its own body, with the plain key `soil_<layer>`. A layer in
        several has no plain key any more: each piece is `soil_<layer>__<id>`. A drawn soil
        surface (a custom part) is the same, `<part>__<id>`, except that one in one piece is
        not listed here: it stays the custom part it is. A record holds the piece its
        `point` lies in, the first record of two in one piece being the one that stays. A
        piece with no record gets a new one, `part1`, `part2`, ... in the order of the
        pieces, so the same lines give the same keys.
        """
        out: list[SoilPiece] = []
        for owner, found in self._pieces_with(self._soil_cutters()):
            layer = owner if isinstance(owner, SoilLayer) else None
            part = owner if isinstance(owner, CustomPart) else None
            if len(found) == 1:
                if layer is not None:
                    out.append(SoilPiece(f"soil_{layer.id}", layer, found[0], None))
                continue
            section = part.section_outline() if part is not None else None
            z = (section[1], section[2]) if section is not None else None
            records = [body for body in self.bodies
                       if (body.layer == layer.id if layer is not None
                           else part is not None and body.part == part.key)]
            held: dict[int, SoilBody] = {}
            for body in records:
                at = next((index for index, piece in enumerate(found)
                           if index not in held and piece.contains(body.point)), None)
                if at is not None:
                    held[at] = body
            used = {body.id for body in records}
            taken = {_deck_word(body.name) for body in held.values()}
            number = 0
            for index, piece in enumerate(found):
                if index in held:
                    record = held[index]
                else:
                    number += 1
                    # A part renamed `Part 3` keeps the next new piece from being one too.
                    while f"part{number}" in used or _deck_word(f"Part {number}") in taken:
                        number += 1
                    record = SoilBody(id=f"part{number}", name=f"Part {number}",
                                      layer=layer.id if layer is not None else None,
                                      part=part.key if part is not None else None,
                                      point=piece.point, mat=owner.mat)
                if removed or not record.removed:
                    out.append(SoilPiece(record.key, layer, piece, record, part, z))
        return out

    def cut_parts(self) -> list[str]:
        """The keys of the custom parts lines cut into pieces: each piece is a soil body
        (`split_soil`), and the part's own key names no geometry any more."""
        return list(dict.fromkeys(piece.part.key for piece in self.split_soil()
                                  if piece.part is not None))

    def idle_lines(self) -> list[str]:
        """The ids of the lines that split no soil: without one, the layers and the drawn
        soil surfaces fall into as many pieces as with it."""
        def count(cutters: tuple[regions.Polyline, ...]) -> int:
            return sum(len(found) for _, found in self._pieces_with(cutters))

        cutters = self._soil_cutters()
        return [line.id for index, line in enumerate(self.lines)
                if count(cutters[:index] + cutters[index + 1:]) == count(cutters)]

    def soil_bodies(self) -> list[tuple[str, float, float]]:
        """Every soil body the layers and the drawn soil surfaces are split into, as
        `(part key, y_bottom, y_top)` (`split_soil`). Empty for a project with no ground in
        it yet, the site the server opens on, for which `part_keys` asks during validation.
        """
        return [(piece.key, piece.piece.bottom, piece.piece.top)
                for piece in self.split_soil()]

    def soil_part_keys(self) -> list[str]:
        """What a condition on a soil part may name: each layer, each body cut off a
        layer, and each custom part that has a material -- the soil a user can
        pick in the explorer, the viewport or the Mesh properties dialog."""
        keys = [f"soil_{layer.id}" for layer in self.layers]
        keys += [key for key, *_ in self.soil_bodies() if key not in keys]
        return keys + [part.key for part in self.custom_parts if part.mat is not None]

    def expand_body_keys(self, keys: list[str]) -> list[str]:
        """Turn a list that may name soil *layers* into one naming soil *bodies*.

        A cut layer is several bodies, and a key saved before the cut, or typed in a
        script, still names the layer, because that is what a user drew. (The Mesh
        properties dialog lists the pieces of a cut layer or soil surface, one row each:
        `frontend/js/mesh-settings.js`.) Naming a layer therefore has to mean every piece
        of it, or a size or a choice made for it would reach some of it and leave the rest
        out of the model.

        Anything that is not a soil layer passes through untouched, and a key that
        already names a body is kept as it stands, so this is safe to apply to any list
        and is a no-op on a project with nothing staged.
        """
        bodies: dict[str, list[str]] = {}
        for key, *_ in self.soil_bodies():
            bodies.setdefault(key.partition("__")[0], []).append(key)
        out: list[str] = []
        for key in keys:
            for expanded in bodies.get(key, [key]):
                if expanded not in out:
                    out.append(expanded)
        return out

    def mesh_size_keys(self) -> list[str]:
        """What a local mesh size can name (`MeshSettings.body_sizes`): every part, each
        layer (all its bodies), each soil line, each condition drawn on a line or at a
        point, each load (point, line or surface), and each face of the domain
        (`face_size_key`). Together these are every node part the deck writes: a
        condition on a face is on that face's part, one on a soil part is on that part,
        and one on the whole soil is on every soil body (`mesh_size_key_of`).

        Every load and every face whatever the dimension, so a size is kept when the
        model is switched to the other dimension and back; `listed_mesh_size_keys` is
        what this dimension shows."""
        keys = [*self.part_keys(), *(f"soil_{layer.id}" for layer in self.layers),
                *(line.id for line in self.lines),
                *(c.id for c in self.boundary_conditions if c.on in ("line", "point")),
                *(load.id for load in self.loads),
                *(face_size_key(face) for face in FACES)]
        return list(dict.fromkeys(keys))

    def listed_mesh_size_keys(self) -> list[str]:
        """The keys of `mesh_size_keys` this dimension lists, as the GUI's Mesh
        properties window lists them (`frontend/js/mesh-settings.js` sizableKeys): the
        loads this dimension builds, and the faces it has -- a 2D section has no front
        and back."""
        built = {load.id for load in self.loads_for(self.dimension)}
        faces = SECTION_FACES if self.dimension == 2 else FACES
        hidden = ({load.id for load in self.loads} - built) | {
            face_size_key(face) for face in FACES if face not in faces}
        return [key for key in self.mesh_size_keys() if key not in hidden]

    def mesh_size_key_of(self, key: str) -> str | None:
        """The key whose mesh size the object `key` has, or None for one that takes the
        global element size.

        Most objects have their own key. A boundary condition on a face has the face's
        (`face_size_key`): the face is the node part, and every condition on it shares
        it. One on a soil part has that part's. One on the whole soil has none: the
        whole soil is meshed at the global element size. A key that names no object is
        handed back as it is."""
        condition = next((c for c in self.boundary_conditions if c.id == key), None)
        if condition is None:
            return key
        if condition.on == "face" and condition.face is not None:
            return face_size_key(condition.face)
        if condition.on == "part":
            return condition.part
        if condition.on == "domain":
            return None
        return key

    def part_keys(self) -> list[str]:
        """The frontend's userData.key namespace, in render order."""
        # `soil_bodies` is the authority on what soil there is. Deriving both from it keeps
        # the namespace and the geometry from disagreeing about how many soil bodies a
        # project has.
        soils = [key for key, *_ in self.soil_bodies()]
        # A part cut into pieces is its pieces, which are soil bodies above. The stems
        # also hold the layers' `soil_<id>`, which no custom part key (`drawn_N`,
        # `imported_N`) can be.
        cut = {key.partition("__")[0] for key in soils}
        customs = [p.key for p in self.custom_parts if p.key not in cut]
        beams = ([beam.id for beam in self.beams] + [a.id for a in self.anchors]
                 + [i.id for i in self.interfaces])
        if self.layered_soil:
            # Normal loads travel with the structures rather than with `loads[]`: the
            # simple example draws no load pads, but it does draw what the user has
            # drawn in it, and a symbol missing from this list is never tessellated.
            return soils + beams + [n.id for n in self.normal_loads] + customs
        return soils + [
            "excavation", "wall", "struts", "anchors", "piles",
        ] + [load.id for load in self.loads] + [n.id for n in self.normal_loads] \
          + beams + (["water"] if self.water is not None else []) + ["wells"] + customs

    @property
    def phases(self) -> list[Stage]:
        """Deprecated alias of `stages`, the name before Styx took Kratos' word."""
        return self.stages

    def model_copy(self, *, update: Mapping[str, Any] | None = None,
                   deep: bool = False) -> Project:
        """`model_copy` skips validation, so an old `update={"phases": ...}` would be
        silently dropped; it is renamed here as on load."""
        if update and "phases" in update:
            update = migration.rename_phases(dict(update))
        return super().model_copy(update=update, deep=deep)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def stageable_parts(self) -> list[str]:
        """`stageable_keys`, published with the project.

        The browser resolves the stage tree too (`frontend/js/stages.js`), and resolving it
        starts from "everything is active" -- so it needs the same namespace the server
        starts from. It cannot derive it: the staging namespace is `part_keys` plus
        every load id, and a `layered_soil` project draws no load pads, so a load that
        a stage may legitimately name appears nowhere the viewport can see.

        Named `stageable_parts` rather than `stageable_keys` because a computed field
        may not share a name with a method on the same model.
        """
        return self.stageable_keys()

    @computed_field  # type: ignore[prop-decorator]
    @property
    def model_strategies(self) -> dict[str, str]:
        """The strategy each stage's model calls for, by stage id
        (`core.model.stages.model_strategy`): a flow stage's default, and the only one
        it can have with a seepage face.

        Published because the stage panel shows a stage's expert settings with their
        defaults (`frontend/js/stages.js`'s `solverRows`), and this default depends on
        the soil in the stage and the project's conditions, which is the server's to
        work out. Empty for a mechanical project."""
        from core.model import stages  # stages imports this module
        found = {stage.id: stages.model_strategy(self, stage) for stage in self.stages}
        return {id: strategy for id, strategy in found.items() if strategy is not None}

    def stageable_keys(self) -> list[str]:
        """What a stage may switch on and off, which is wider than what is drawn.

        `part_keys` is the *render* namespace, in draw order, and the simple example
        deliberately draws no load pads -- so a project built that way has line loads
        that appear nowhere in it. They are still real parts of the deck: the reference
        stages one, `Load`, which arrives with the wall and stays. A stage has to be
        able to name them, so the staging namespace is `part_keys` plus every load id.

        Everything drawn is stageable; not everything stageable is drawn. The two are
        kept as separate lists rather than by widening `part_keys`, which would change
        draw order: `part_keys` feeds tessellation, and a key appearing there makes the
        viewport look for geometry that a load pad in the simple example does not have.

        The boundary conditions are stageable too, last: a stage switches the water on
        and off as it does a load -- the pit pumped dry, a level that drops -- a support
        the same way, a prop of the model removed or added part way through, and a
        seepage face, where water may leave the soil in some flow stages and not others.
        """
        if self.deck is not None:
            # A deck's Styx stages are its Kratos stages, and they switch the deck's own parts.
            return list(self.deck.parts)
        keys = self._staged_parts_and_loads()
        seen = set(keys)
        for condition in self.boundary_conditions:
            if condition.kind in STAGED_CONDITIONS and condition.id not in seen:
                seen.add(condition.id)
                keys.append(condition.id)
        return keys

    def valued_records(self) -> dict[str, Any]:
        """Every record a stage may give values of its own (`Stage.condition_values`), by
        id: the boundary conditions, the loads and the normal loads."""
        records: dict[str, Any] = {c.id: c for c in self.boundary_conditions}
        for load in [*self.loads, *self.normal_loads]:
            records.setdefault(load.id, load)
        return records

    def _staged_parts_and_loads(self) -> list[str]:
        """`stageable_keys` without the conditions: the parts, then every load id."""
        keys = list(self.part_keys())
        seen = set(keys)
        for load in [l.id for l in self.loads] + [n.id for n in self.normal_loads]:
            if load not in seen:
                seen.add(load)
                keys.append(load)
        return keys


def _reject_duplicates(ids: list[str], what: str) -> None:
    seen = set()
    for i in ids:
        if i in seen:
            raise ValueError(f"duplicate {what} id {i!r}")
        seen.add(i)


def _deck_word(name: str) -> str:
    """A soil body's name as the deck writes it (`core.kratos.writer._sanitise`), in any
    case: two names with the same word name one sub-model part twice, as far as a user can
    tell. A name the deck does not take, one that starts with a digit, is its own word."""
    word = "_".join(re.findall(r"[^\W_]+", name)).casefold()
    return name.strip().casefold() if word[:1].isdigit() or not word else word


def numbered_name(name: str, taken: Iterable[str]) -> str:
    """`name`, or else `name_2`, `name_3`, ...: the first that no name in `taken` writes as
    the same word in the deck (`_deck_word`). The deck numbers two parts of one name in the
    same way (`core.kratos.writer._unique`), so the name a user sees is the deck's."""
    words = {_deck_word(other) for other in taken}
    candidate, number = name, 2
    while _deck_word(candidate) in words:
        candidate, number = f"{name}_{number}", number + 1
    return candidate


def _reject_same_names(pieces: list[SoilPiece], dimension: int) -> None:
    """Refuse two pieces of one layer, or of one drawn soil surface, with the same name:
    the explorer, the stages and the deck could not tell them apart. Pieces of two layers
    may share one, as `Top_Pit` and `Low_Pit`."""
    seen: dict[tuple[str, str], SoilPiece] = {}
    for piece in pieces:
        if piece.body is None:
            continue
        word = (piece.owner_key, _deck_word(piece.body.name))
        first = seen.setdefault(word, piece)
        if first is piece:
            continue
        assert first.body is not None
        names = (f"both called {piece.body.name!r}" if first.body.name == piece.body.name
                 else f"called {first.body.name!r} and {piece.body.name!r}, which differ "
                      f"only in case or punctuation")
        what = ("layer" if piece.layer is not None
                else "soil surface" if dimension == 2 else "soil volume")
        raise ValueError(f"{first.key} and {piece.key} in {what} {piece.owner_name!r} are "
                         f"{names}: give each part of a {what} a name of its own")
