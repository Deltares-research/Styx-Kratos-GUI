"""What a new record starts as, the way the GUI starts it.

The GUI's dialogs fill in a new layer, soil, soil volume or structure before the user
types anything: the soil dialog's Add puts a 5 m layer under the stack, a new soil is a loose drained sand, the material library
offers twelve presets, a 2D soil volume is an outline swept across the model, and a new
sheet pile, wall, member, anchor, interface or load is put where the Structure mode's
tools put one, with the section they give it. The
command line adds the same records without those dialogs, so the same starting points
live here, in Python. The numbers are copied from `frontend/js/property-sets.js` and
`frontend/js/material-library.js` and the Structure mode's modules, and
`tests/test_draft_parity.py` holds the two to one document so they cannot drift.

Nothing here edits a project; `core.session` does that with what these return.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Any

from core.model import polylines, soil_models, units
from core.model.schemas import (Anchor, AnchorSection, BeamSection, Beam, Interface,
                                InterfaceSection, Line, LineLoad, Material, Member, NormalLoad,
                                Panel,
                                PanelSection, PointLoad, Project, SoilLayer, SpaceAnchor,
                                SeepageCondition, SurfaceLoad, WaterPressureCondition,
                                FluxCondition, ImpermeableCondition)
from core.model.schemas import (FACE_NORMALS, ConditionTarget, DisplacementCondition, Face,
                                PressureType, standard_conditions as standard_set)

SOIL_LAWS = dict(soil_models.MODELS[soil_models.LINEAR_ELASTIC].laws)
"""The law a new soil starts with, by the project's dimension (`App.PropertySets.lawFor`)."""

SOIL_DEFAULTS_SI = soil_models.defaults_si(soil_models.LINEAR_ELASTIC)
"""A complete soil: a loose drained sand, in SI (`App.PropertySets.KINDS.soil.defaults`),
the linear elastic model's defaults (`core/model/soil_models.py`). Porosity 0, as in
Kratos' reference, so the soil weighs DENSITY_SOLID g -- 17 kN/m3 -- above and below the
water alike. What the GUI gives a layer that has no soil to be of; a soil the user
creates starts blank (`soil`)."""

NO_MATERIAL = "no material yet"
"""What a layer or a soil surface with no material is said to have, in the lists of
kratos-cli and the GUI's windows and explorers (`App.NO_MATERIAL`)."""

LAYER_THICKNESS = 5.0
"""How thick the soil dialog's Add makes a new layer, in metres."""

PER_M_PER_DAY = soil_models.PERMEABILITY_SI
"""The intrinsic permeability, m2, of a soil that conducts water at 1 m/day."""

LIBRARY_POISSON_RATIO = 0.3
"""Every library soil's Poisson's ratio: a guess, so one value for all."""

COUPLED_UP_TO = 0.1
"""m/day: a library soil this permeable or less is `FULLY_COUPLED`, with an impermeable
interface; a more permeable one is mechanical only, with a neutral interface."""


def _library_soil(id: str, name: str, color: str, weight: float, young: float,
                  cohesion: float, friction: float, conductivity: float) -> dict[str, Any]:
    """A Mohr-Coulomb library soil from its engineering numbers: unit weight in kN/m3,
    E and c' in Pa, phi' in degrees, the conductivity k in m/day. Porosity 0, so the
    soil weighs `weight` above and below the water alike. Its drainage type, R_inter and
    interface permeability follow from k (`COUPLED_UP_TO`)."""
    coupled = conductivity <= COUPLED_UP_TO
    return {"id": id, "model": soil_models.MOHR_COULOMB, "name": name, "color": color,
            "r_inter": 0.5 if coupled else 0.67,
            "interface_permeability": "Impermeable" if coupled else "Neutral",
            "variables": {"GEO_DRAINAGE_TYPE": "FULLY_COUPLED" if coupled else "CONSTANT_PW_FIELD",
                          "YOUNG_MODULUS": young, "POISSON_RATIO": LIBRARY_POISSON_RATIO,
                          "DENSITY_SOLID": weight * 1000 / 9.81,
                          "PERMEABILITY_XX": conductivity * PER_M_PER_DAY, "POROSITY": 0.0,
                          "GEO_COHESION": cohesion, "GEO_FRICTION_ANGLE": friction}}


LIBRARY: list[dict[str, Any]] = [
    #             id                     name                    colour     γ   E       c'    φ'  k
    _library_soil("embankment",          "Embankment",           "#c9b27c", 18, 1.4e7, 7000, 30, 0.01),
    _library_soil("clay_shallow",        "Clay, shallow",        "#8fa86b", 15, 2.9e6, 5000, 18, 0.01),
    _library_soil("clay_deep",           "Clay, deep",           "#6f8f5a", 16, 1.4e7, 7000, 18, 0.01),
    _library_soil("organic_clay",        "Organic clay",         "#7f8a6a", 14, 1.4e6, 5000, 15, 0.01),
    _library_soil("peat_shallow",        "Peat, shallow",        "#8b6a4f", 11, 2.9e5, 5000, 15, 0.01),
    _library_soil("peat_deep",           "Peat, deep",           "#6e5240", 11, 2.9e5, 5000, 15, 0.01),
    _library_soil("clay_with_silt",      "Clay with silt",       "#a3b48a", 18, 1.4e7, 5000, 23, 0.1),
    _library_soil("sand_with_clay",      "Sand with clay",       "#c2b06a", 18, 1.4e7, 3000, 28, 1.0),
    _library_soil("sand",                "Sand",                 "#e3cf8b", 20, 3.0e7, 1000, 30, 30),
    _library_soil("sand_permeable",      "Sand, permeable",      "#d6a84e", 19, 3.0e7, 1000, 30, 45),
    _library_soil("sand_less_permeable", "Sand, less permeable", "#bfb48e", 20, 3.0e7, 1000, 30, 15),
    {"id": "bedrock", "model": soil_models.LINEAR_ELASTIC, "name": "Bedrock", "color": "#8d8d99",
     "r_inter": 1.0, "interface_permeability": "Impermeable",
     "variables": {"GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD", "YOUNG_MODULUS": 2.0e9,
                   "POISSON_RATIO": LIBRARY_POISSON_RATIO, "DENSITY_SOLID": 24 * 1000 / 9.81,
                   "PERMEABILITY_XX": 0.0, "POROSITY": 0.0}},
]
"""The material library's soils (`App.MaterialLibrary`), in SI: the default soils of
D-Stability and D-Settlement (Deltares D-GEO Suite, `SoilFactory.cs` in each), made into
Kratos property sets. Values have two significant digits.

* Names and unit weights are D-Stability's (D-Settlement's for the two sands only it
  has), with no unit weight under 11 kN/m3: less leaves too little effective stress
  below the water for a run to converge. Their new and old embankments are one
  Embankment here, with the old one's weight, on which the two programs agree.
* k is D-Settlement's.
* E of the clays, the peats, the embankment and sand with clay is the oedometer modulus
  of D-Settlement's compression ratio CR at 100 kPa, M = ln(10) 100 kPa / CR, as a
  Young's modulus: E = M (1 + nu)(1 - 2 nu) / (1 - nu). The sands, which D-Settlement
  makes all but incompressible, take 30 MPa.
* c' and phi' of the embankment and of Sand are D-Stability's, but Sand's cohesion is
  1 kPa: with none, the yield surface has its apex at zero stress and the ground surface
  keeps a run from converging. D-Stability gives the clays and peats an undrained
  strength only, so their drained c' and phi' are ours, the cohesion generous enough to
  keep a model standing.

Each soil is a Mohr-Coulomb one but Bedrock, which has no strength. Added as the other
model (`soil`'s `model`, the material window's Model list), a soil drops what that model
does not read -- a linear elastic soil has no strength -- and takes that model's
defaults for what it lacks."""


class DraftError(ValueError):
    """A new record that cannot be started as asked -- a preset that is not there."""


def preset(preset_id: str) -> dict:
    """The library preset `preset_id`, as a copy."""
    return _library_preset(preset_id)


def _library_preset(preset_id: str) -> dict:
    for entry in LIBRARY:
        if entry["id"] == preset_id:
            return {**entry, "variables": dict(entry["variables"])}
    raise DraftError(f"there is no library preset {preset_id!r}; there are: "
                     + ", ".join(entry["id"] for entry in LIBRARY))


def soil(project: Project, id: str, *, name: str | None = None, preset: str | None = None,
         color: str | None = None, law: str | None = None,
         model: str | None = None) -> tuple[Material, list[str]]:
    """A new soil for `project`: the blank soil the material window's **Create soil**
    makes (`soil_models.blank_si`), or the library preset `preset`, with the law of the
    project's dimension and its variables in the project's units, and a colour no soil
    of `project` has (`soil_models.fresh_color`): the preset's own while it is free.

    `model` (`core/model/soil_models.py`) makes it that soil model instead of linear
    elastic: its law, and what choosing it in the window fills in (`fill_choice`) -- for
    a blank soil, nothing the law must have, which stays the user's to type; for a
    preset, its defaults for what the preset lacks. `law` names any other law, written
    as typed.

    Returns the material and what the unit conversion and the model had to say about it.
    """
    if model is not None and law is not None:
        raise DraftError("give a soil model or a law, not both")
    if model is not None and model not in soil_models.MODELS:
        raise DraftError(f"there is no soil model {model!r}; there are: "
                         + ", ".join(soil_models.MODELS))
    start = _library_preset(preset) if preset is not None else None
    if start is not None and model is None and law is None:
        model = start["model"]
    chosen = soil_models.law(model, project.dimension) if model is not None else (
        law or SOIL_LAWS[project.dimension])
    filled: list[str] = []
    if start is not None:
        variables_si = {name: value for name, value in start["variables"].items()
                        if name not in soil_models.unread(chosen, start["variables"])}
        if model is not None:
            # What the model lists that the preset does not give, it fills. Said: only
            # what the preset's own model would not have filled in -- a bedrock made
            # Mohr-Coulomb its strength -- so the preset's own model says nothing.
            filled = soil_models.fill(None, {}, chosen, variables_si, "SI",
                                      flow=reads_flow(project))
            own = soil_models.fill(None, {}, soil_models.law(start["model"], project.dimension),
                                   dict(start["variables"]), "SI", flow=reads_flow(project))
            filled = [name for name in filled if name not in own]
    else:
        # Created as the window creates it, then made `model` as the window's list does.
        blank_law = soil_models.law(soil_models.LINEAR_ELASTIC, project.dimension)
        variables_si = soil_models.blank_si()
        if model is not None and model != soil_models.LINEAR_ELASTIC:
            filled = soil_models.fill_choice(blank_law, soil_models.blank_si(), chosen,
                                             variables_si, "SI", flow=reads_flow(project))
    variables, notes = units.convert_variables(variables_si, "SI", project.unit_system)
    note = soil_models.filled_note(model, filled) if model is not None else None
    if note:
        notes.append(note)
    material = Material(
        id=id,
        name=name if name is not None else (start["name"] if start else id),
        color=color if color is not None else soil_models.fresh_color(
            [m.color for m in project.materials], start["color"] if start else None),
        constitutive_law=chosen,
        variables=variables,
        **({"r_inter": start["r_inter"],
            "interface_permeability": start["interface_permeability"]} if start else {}),
    )
    return material, notes


def reads_flow(project: Project) -> bool:
    """Whether every soil's flow parameters are read: the project is a groundwater flow
    calculation. A mix of flow and deformation stages, which the export refuses, is not
    one."""
    from core.model import stages
    try:
        return stages.groundwater_flow(project)
    except stages.StageError:
        return False


def layer(project: Project, id: str, material: str | None, *, name: str | None = None,
          bottom: float | None = None, thickness: float | None = None) -> SoilLayer:
    """A new layer under the stack: its top is the last layer's bottom -- the top of the
    domain for the first -- and its bottom is `bottom`, or `thickness` below its top
    (5 m, as the soil dialog's Add makes it). With no `material`, it has none yet."""
    top = project.layers[-1].bottom if project.layers else project.domain.y_top
    if bottom is None:
        bottom = top - (LAYER_THICKNESS if thickness is None else thickness)
    return SoilLayer(id=id, name=name if name is not None else id, mat=material,
                     top=top, bottom=bottom)


def section_prism(project: Project, points: Sequence[tuple[float, ...]]) -> dict:
    """The recipe for a 2D soil volume: the outline `points`, in the section's x-y plane,
    swept along z across the whole domain (`soil-volume-dialog.js` `prismFor`).

    A plane-strain body runs forever out of plane; sweeping it across the domain is the
    honest encoding of that -- every section plane cuts it, and in 3D it spans the model
    rather than being a slab of some arbitrary thickness.
    """
    z0, z1 = project.domain.z0, project.domain.z1
    return {"kind": "polygon_extrude",
            "vertices": [[x, y, z0] for x, y in points],
            "extrusion": [0, 0, z1 - z0]}


def free_id(taken: list[str], prefix: str) -> str:
    """`prefix` and the first number from 1 that no id in `taken` has."""
    number = 1
    while f"{prefix}{number}" in taken:
        number += 1
    return f"{prefix}{number}"


# ── Structures ──────────────────────────────────────────────────────────────
#
# What the Structure mode's tools start a new one as: `beams.js` (sheet piles, walls,
# members), `anchors.js`, `interfaces.js`, `loads.js` and `normal-loads.js`, each its
# `draft` and the default section its `sectionsFor` adds. The arithmetic is written as
# the JavaScript writes it, operation for operation, so the two give the same numbers
# and not merely close ones; `tests/test_draft_parity.py` runs both on the same projects.

SECTION_DEFAULTS_SI: dict[str, dict[str, Any]] = {
    "beam": {"name": "Sheet pile section", "spacing": 1.0,
             "constitutive_law": "TimoshenkoBeamElasticConstitutiveLaw",
             # An AZ 26-700 sheet pile, per metre run.
             "variables": {"YOUNG_MODULUS": 2.1e11, "POISSON_RATIO": 0.3,
                           "DENSITY": 7850.0, "CROSS_AREA": 0.0198, "I33": 5.52e-4}},
    "panel": {"name": "Wall section", "constitutive_law": "LinearElasticPlaneStress2DLaw",
              "variables": {"YOUNG_MODULUS": 2.1e11, "POISSON_RATIO": 0.3,
                            "DENSITY": 7850.0, "THICKNESS": 0.4}},
    "anchor": {"name": "Anchor tendon", "spacing": 2.5, "tension_limit": 900000.0,
               "compression_limit": None, "constitutive_law": "TrussConstitutiveLaw",
               # A four-strand tendon, per anchor.
               "variables": {"YOUNG_MODULUS": 1.95e11, "CROSS_AREA": 0.0006,
                             "DENSITY": 7850.0}},
    # No r_inter: each stretch takes the Rinter of the soil it runs against. A virtual
    # thickness of 1 m: the derived stiffnesses are G and 10 G, as in the reference deck.
    # Both are what `InterfaceSection` itself defaults to, so a contact drawn in the GUI
    # or made by `section add` is the one a model script writes.
    "interface": {"name": "Interface", "r_inter": None, "virtual_thickness": 1.0,
                  "permeability": "Neutral",
                  "constitutive_law": "GeoIncrementalLinearElasticInterfaceLaw",
                  "variables": {}},
}
"""A new section of each kind, in SI (`App.Beams.defaultSection`, `defaultPanelSection`,
`App.Anchors.defaultSection`, `App.Interfaces.defaultSection`). The tendon's working
limit is a force and is stated in the project's force unit; a new interface section
takes the soil each stretch runs against."""

SECTION_KINDS = {"beam": BeamSection, "panel": PanelSection, "anchor": AnchorSection,
                 "interface": InterfaceSection}
SECTION_FIELDS = {"beam": "beam_sections", "panel": "panel_sections",
                  "anchor": "anchor_sections", "interface": "interface_sections"}
"""The project list each kind of section is kept in."""

FIRST_SECTION = {"beam": "beamsection_1", "panel": "panelsection_1", "anchor": "tendon_1"}
"""The id a structure's section takes when the project has none of its kind yet; an
interface's is the first free `interfacesection_<n>`."""

SNAP_DISTANCE = 1.0
"""How far, in metres, an anchor head may be off the structure it is snapped onto."""

ANCHOR_RUN = 8.0
ANCHOR_DROP = 6.0
"""A new anchor: 8 m back and 6 m down from its head, 10 m long at about 37 degrees --
the usual ground anchor -- with its tail on whole metres."""

LOAD_SI = 20000.0
"""A new surface load: 20 kN/m2 down, in SI. A new point or line load has no force
until one is given (`NO_LOAD`)."""

NO_LOAD = (0.0, 0.0)
"""A new point or line load's force: nought, for the user to give (`App.Loads`)."""


def section(project: Project, kind: str, id: str, *, name: str | None = None):
    """A new section of `kind` (beam, panel, anchor or interface) for `project`, with its
    variables in the project's units."""
    if kind not in SECTION_DEFAULTS_SI:
        raise DraftError(f"there is no section kind {kind!r}; there are: "
                         + ", ".join(SECTION_DEFAULTS_SI))
    start = SECTION_DEFAULTS_SI[kind]
    variables, _ = units.convert_variables(start["variables"], "SI", project.unit_system)
    fields = {key: value for key, value in start.items() if key != "variables"}
    if kind == "anchor":
        fields["tension_limit"] = units.from_si(start["tension_limit"], units.FORCE,
                                                project.unit_system)
    if kind == "interface":
        # Each stretch takes the soil it runs against, reduced by r_inter: the first
        # soil in the list may be nowhere near the interface.
        fields["material"] = None
    if name is not None:
        fields["name"] = name
    return SECTION_KINDS[kind](id=id, **fields, variables=variables, tables={})


def section_kind(record) -> str | None:
    """The kind of section `record` is built with, or None for one that has none."""
    if isinstance(record, Panel):
        return "panel"
    if isinstance(record, (Beam, Member)):
        return "beam"
    if isinstance(record, (Anchor, SpaceAnchor)):
        return "anchor"
    if isinstance(record, Interface):
        return "interface"
    return None


def section_for(project: Project, record):
    """The default section `record` needs saved with it, when its project has no section
    by that id -- what each tool's `sectionsFor` adds -- or None when it has one."""
    kind = section_kind(record)
    if kind is None:
        return None
    if any(s.id == record.section for s in getattr(project, SECTION_FIELDS[kind])):
        return None
    return section(project, kind, record.section)


def _first_section(project: Project, kind: str) -> str:
    library = getattr(project, SECTION_FIELDS[kind])
    if library:
        return library[0].id
    if kind == "interface":
        return free_id([s.id for s in library], "interfacesection_")
    return FIRST_SECTION[kind]


def _named(id: str | None, taken: list[str], prefix: str, noun: str) -> tuple[str, str]:
    """An id and the name that goes with it: `Sheet pile 3` for the free `beam_3`, and
    the id itself for one that was given."""
    if id is not None:
        return id, id
    new = free_id(taken, prefix)
    return new, f"{noun} {new[len(prefix):]}"


def _middle(project: Project) -> list[tuple[float, float]]:
    """Down the middle of the section to half its depth: where each tool puts a new line
    for the user to move."""
    d = project.domain
    x = d.x0 + (d.x1 - d.x0) * 0.5
    return [(x, d.y_top), (x, d.y_top - (d.y_top - d.y_bottom) * 0.5)]


def _centre(project: Project) -> tuple[float, float]:
    """The middle of the section: where a new point goes for the user to move."""
    d = project.domain
    return (d.x0 + (d.x1 - d.x0) * 0.5, d.y_bottom + (d.y_top - d.y_bottom) * 0.5)


def _finite(points, message: str) -> None:
    if not all(math.isfinite(value) for point in points for value in point):
        raise DraftError(message)


def _no_repeats(points, noun: str) -> None:
    for first, second in zip(points, points[1:]):
        if tuple(first) == tuple(second):
            raise DraftError(f"A {noun} cannot repeat the same point twice.")


def unavailable(project: Project, kind: str) -> str:
    """Why a structure of `kind` cannot be made in `project` (`App.Beams.unavailableMessage`)."""
    if kind == "beam":
        return ("Sheet piles are created in the 2D x-y section." if project.dimension == 2
                else "A sheet pile is a 2D section object; switch to 2D, or create a wall "
                     "instead.")
    if kind == "panel":
        return "Wall panels are created in the 3D model; switch to 3D, or create a sheet pile."
    return "Members are created in the 3D model; switch to 3D, or create a sheet pile."


def sheet_pile(project: Project, points=None, *, id: str | None = None,
               name: str | None = None, section: str | None = None) -> Beam:
    """A new 2D sheet pile along `points`, or down the middle of the section to half its
    depth (`App.Beams.draft`, `draftFromPoints`)."""
    if project.dimension != 2:
        raise DraftError(unavailable(project, "beam"))
    points = _middle(project) if points is None else points
    if len(points) < 2:
        raise DraftError("A sheet pile needs at least two points.")
    span = project.extent()
    flat = [(p[0], p[1]) for p in points]
    # Only the top is free: a pile may stand out above the ground (`Project`'s check).
    for x, y in flat:
        _finite([(x, y)], "Every pile coordinate must be a number.")
        if x < span.x0 or x > span.x1 or y < span.y_bottom:
            raise DraftError("The sheet pile must stay inside the model domain.")
    _no_repeats(flat, "sheet pile")
    if min(y for _, y in flat) >= span.y_top:
        raise DraftError("A sheet pile may stand out above the ground, but part of it "
                         "has to be in the soil.")
    id, default_name = _named(id, [b.id for b in project.beams], "beam_", "Sheet pile")
    return Beam(id=id, name=name or default_name, kind="beam",
                section=section or _first_section(project, "beam"), points=flat,
                active=True)


def wall(project: Project, footprint=None, *, id: str | None = None,
         name: str | None = None, section: str | None = None, top: float | None = None,
         toe: float | None = None) -> Panel:
    """A new 3D wall: a plan footprint swept from the ground to half the depth, by
    default across the middle of the site a quarter in from either edge
    (`App.Beams.draftPanel`)."""
    if project.dimension == 2:
        raise DraftError(unavailable(project, "panel"))
    d = project.domain
    if footprint is None:
        x = d.x0 + (d.x1 - d.x0) * 0.5
        footprint = [(x, d.z0 + (d.z1 - d.z0) * 0.25), (x, d.z1 - (d.z1 - d.z0) * 0.25)]
    plan = [(p[0], p[1]) for p in footprint]
    if len(plan) < 2:
        raise DraftError("A wall needs at least two points.")
    for x, z in plan:
        _finite([(x, z)], "Every wall coordinate must be a number.")
        if x < d.x0 or x > d.x1 or z < d.z0 or z > d.z1:
            raise DraftError("The wall must stay inside the model domain.")
    id, default_name = _named(id, [b.id for b in project.beams], "panel_", "Wall")
    return Panel(id=id, name=name or default_name, kind="panel",
                 section=section or _first_section(project, "panel"), footprint=plan,
                 y_top=d.y_top if top is None else top,
                 y_toe=d.y_top - (d.y_top - d.y_bottom) * 0.5 if toe is None else toe,
                 active=True)


def member(project: Project, points=None, *, id: str | None = None,
           name: str | None = None, section: str | None = None) -> Member:
    """A new 3D member along `points`, or standing vertical in the middle of the site
    from the ground to half the depth (`App.Beams.draftMember`)."""
    if project.dimension == 2:
        raise DraftError(unavailable(project, "member"))
    d = project.domain
    if points is None:
        x = d.x0 + (d.x1 - d.x0) * 0.5
        z = d.z0 + (d.z1 - d.z0) * 0.5
        points = [(x, d.y_top, z), (x, d.y_top - (d.y_top - d.y_bottom) * 0.5, z)]
    space = [(p[0], p[1], p[2]) for p in points]
    if len(space) < 2:
        raise DraftError("A member needs at least two points.")
    span = project.extent()
    for x, y, z in space:
        _finite([(x, y, z)], "Every member coordinate must be a number.")
        if (x < span.x0 or x > span.x1 or y < span.y_bottom or y > span.y_top
                or z < span.z0 or z > span.z1):
            raise DraftError("The member must stay inside the model domain.")
    id, default_name = _named(id, [b.id for b in project.beams], "member_", "Member")
    return Member(id=id, name=name or default_name, kind="member",
                  section=section or _first_section(project, "beam"), points=space,
                  active=True)


# Anchors

def live_piles(project: Project) -> list:
    """What an anchor may hang from in `project`: a live sheet pile in a section, a live
    wall or member in the solid model (`App.Anchors.livePiles`)."""
    kinds = ("beam",) if project.dimension == 2 else ("panel", "member")
    return [b for b in project.beams if b.active and b.kind in kinds]


def _nearest_on_polyline(points, point) -> tuple[list[float], float] | None:
    best = None
    for a, b in zip(points, points[1:]):
        delta = [b[axis] - a[axis] for axis in range(len(a))]
        length_squared = 0.0
        for d in delta:
            length_squared = length_squared + d * d
        if not length_squared:
            continue
        t = 0.0
        for axis in range(len(a)):
            t = t + (point[axis] - a[axis]) * delta[axis]
        t = max(0.0, min(1.0, t / length_squared))
        on = [a[axis] + t * delta[axis] for axis in range(len(a))]
        away = 0.0
        for axis in range(len(a)):
            away = away + (point[axis] - on[axis]) * (point[axis] - on[axis])
        away = math.sqrt(away)
        if best is None or away < best[1]:
            best = (on, away)
    return best


def _nearest_on_panel(panel: Panel, point) -> tuple[list[float], float] | None:
    plan = _nearest_on_polyline(panel.footprint, (point[0], point[2]))
    if plan is None:
        return None
    y = max(panel.y_toe, min(panel.y_top, point[1]))
    return [plan[0][0], y, plan[0][1]], math.hypot(plan[1], point[1] - y)


def nearest_on_pile(project: Project, point) -> tuple[list[float], float] | None:
    """The closest point on any structure an anchor may hang from, and how far away it
    is (`App.Anchors.nearestOnPile`)."""
    best = None
    for beam in live_piles(project):
        found = (_nearest_on_panel(beam, point) if isinstance(beam, Panel)
                 else _nearest_on_polyline(beam.points, point))
        if found is not None and (best is None or found[1] < best[1]):
            best = found
    return best


def _round(value: float) -> float:
    """To the micrometre, as JavaScript's `Math.round(value * 1e6) / 1e6`: halves
    upwards, not to even."""
    return math.floor(value * 1e6 + 0.5) / 1e6


def anchor_head(project: Project, point, head_end: str = "free") -> tuple[float, ...]:
    """`point` snapped onto the nearest structure an anchor may hang from when that is
    no more than `SNAP_DISTANCE` away, so the head becomes a node of that structure.
    Further away it stays where it is, and the head is a node of the soil mesh: an
    anchor needs no structure. A fixed head is held in place, so it is never snapped."""
    snapped = None if head_end == "fixed" else nearest_on_pile(project, point)
    if snapped is None or snapped[1] > SNAP_DISTANCE:
        return tuple(_round(value) for value in point)
    return tuple(_round(value) for value in snapped[0])


def _inside(project: Project, point) -> bool:
    """Whether a free anchor end may be here: inside the model's extent, with a
    section's top open (`Project`'s check): soil may still be added there. A fixed end
    may be anywhere."""
    span = project.extent()
    return (span.x0 <= point[0] <= span.x1 and span.y_bottom <= point[1]
            and (len(point) == 2
                 or (point[1] <= span.y_top and span.z0 <= point[2] <= span.z1)))


def _raked(project: Project, head) -> list[float]:
    """The tail of a new anchor from `head`: back and down into the longer side of the
    domain, on whole metres, kept inside it."""
    d = project.domain
    into = 1 if (d.x1 - head[0]) >= (head[0] - d.x0) else -1
    tail = [math.floor(head[0] + into * ANCHOR_RUN + 0.5),
            math.floor(head[1] - ANCHOR_DROP + 0.5), *head[2:]]
    tail[0] = max(d.x0, min(d.x1, tail[0]))
    tail[1] = max(d.y_bottom, min(d.y_top, tail[1]))
    return tail


def _default_head(project: Project) -> list[float]:
    """A quarter of the way down the first structure an anchor may hang from -- halfway
    along a wall's footprint. With no structure, 2 m below the top of the soil in the
    middle of the domain."""
    if not live_piles(project):
        d = project.domain
        middle = [(d.x0 + d.x1) / 2, max(d.y_bottom, d.y_top - 2.0)]
        return middle if project.dimension == 2 else [*middle, (d.z0 + d.z1) / 2]
    pile = live_piles(project)[0]
    if isinstance(pile, Panel):
        first, last = pile.footprint[0], pile.footprint[-1]
        return [(first[0] + last[0]) / 2, pile.y_top + (pile.y_toe - pile.y_top) * 0.25,
                (first[1] + last[1]) / 2]
    top, toe = pile.points[0], pile.points[-1]
    return [top[0], top[1] + (toe[1] - top[1]) * 0.25, *top[2:]]


def anchor(project: Project, head=None, tail=None, *, id: str | None = None,
           name: str | None = None, section: str | None = None,
           prestress: float = 0.0, head_end: str | None = None,
           tail_end: str | None = None):
    """A new anchor from `head` to `tail` (`App.Anchors.draft`, `draftFromPoints`). A
    head near a structure is snapped onto it; one further away is a node of the soil
    mesh. Without a head it hangs a quarter of the way down the first structure, or sits
    in the middle of the soil when there is none; without a tail it rakes back and down
    from its head. An end is free -- attached to the mesh -- unless `head_end` or
    `tail_end` is "fixed": then it is held in place, and a fixed head is not snapped.
    With neither said, an end outside the model is fixed, as no soil can hold it there
    (`anchor_outside_note` says so)."""
    width = 2 if project.dimension == 2 else 3
    head = _default_head(project) if head is None else list(head)
    tail = _raked(project, head) if tail is None else list(tail)
    if len(head) != width or len(tail) != width:
        raise DraftError(f"An anchor's head and tail are {width} coordinates each here.")
    _finite([head, tail], "Every anchor coordinate must be a number.")
    snapped = anchor_head(project, head, head_end or "free")
    if head_end is None:
        head_end = "free" if _inside(project, snapped) else "fixed"
    if tail_end is None:
        tail_end = "free" if _inside(project, tail) else "fixed"
    problem = head_problem(project, snapped, head_end)
    if problem:
        raise DraftError(problem)
    if all(value == tail[axis] for axis, value in enumerate(snapped)):
        raise DraftError("An anchor must have a non-zero length.")
    problem = tail_end_problem(project, tail_end, tail)
    if problem:
        raise DraftError(problem)
    id, default_name = _named(id, [a.id for a in project.anchors], "anchor_", "Anchor")
    # Any: the one call below builds either, so its kind and coordinates are the
    # width's own -- which mypy cannot follow through the conditional.
    record: Any = SpaceAnchor if width == 3 else Anchor
    return record(id=id, name=name or default_name,
                  kind="anchor3d" if width == 3 else "anchor",
                  section=section or _first_section(project, "anchor"),
                  head=snapped, tail=tuple(_round(value) for value in tail),
                  prestress=prestress, head_end=head_end, tail_end=tail_end,
                  active=True)


ANCHOR_ENDS = ("free", "fixed")
"""What an anchor end is joined to (`schemas.AnchorEnd`)."""


def head_problem(project: Project, head, head_end: str = "free") -> str | None:
    """Why an anchor cannot start at `head`, or None (`App.Anchors.headProblem`).

    A fixed head is held in place, so it may be anywhere. A free one must be inside the
    model (`_inside`). On no structure it is a node of the soil
    mesh, but it may be drawn where there is no soil yet -- above the ground, or in a
    project with no soil at all -- as a free tail may (`tail_end_problem`): whether
    there is soil there is only known once the model is built, and the export says so
    if there is not (`core.kratos.writer._anchor_ties`)."""
    if head_end not in ANCHOR_ENDS:
        return "The head end is free or fixed."
    return _free_end_problem(project, "head", head_end, head)


def _free_end_problem(project: Project, end: str, kind: str, point) -> str | None:
    """Why the `end` ("head" or "tail") of an anchor cannot be free at `point`, or None
    (`App.Anchors.freeEndProblem`)."""
    if kind == "fixed" or _inside(project, point):
        return None
    return (f"A free {end} must stay inside the model domain. To put the {end} outside, "
            f"make the {end} end fixed.")


def anchor_outside_note(project: Project, anchor) -> str | None:
    """What to say of a new anchor with a fixed end outside the model, where an end
    starts fixed, or None. Said after `anchor add`, and by the GUI when the anchor is
    drawn (`App.Anchors.outsideNote`)."""
    names = [end for end, kind, point in (("head", anchor.head_end, anchor.head),
                                          ("tail", anchor.tail_end, anchor.tail))
             if kind == "fixed" and not _inside(project, point)]
    if not names:
        return None
    one = len(names) == 1
    return (f"The {' and '.join(names)} of anchor {anchor.id} {'is' if one else 'are'} "
            f"outside the model, so {'it is' if one else 'they are'} fixed (held in place).")


def tail_end_problem(project: Project, tail_end: str, tail) -> str | None:
    """Why `tail_end` cannot be used with this tail, or None (`App.Anchors.validate`).

    A fixed tail is held in place, so it may be anywhere. A free one must be inside the
    model (`_inside`). It is a node of the soil mesh, but it may be drawn where there is
    no soil yet: whether there is soil at the tail is only known once the model is built,
    and the export says so if there is not (`core.kratos.writer._anchor_ties`)."""
    if tail_end not in ANCHOR_ENDS:
        return "The tail end is free or fixed."
    return _free_end_problem(project, "tail", tail_end, tail)


def anchor_soil_warning(project: Project, anchor) -> str | None:
    """A warning, not a refusal, for an active anchor with a free end that is joined to
    the soil (`Project.anchor_soil_ends`) where there is no soil yet: in a project with
    no soil at all, or above the top of the model. The anchor is kept, since the soil may
    come later; the export refuses it if there is still no soil there
    (`core.kratos.writer._anchor_ties`). Said after `anchor add` and `anchor set`, by
    `kratos-cli check`, and by the GUI when an anchor is saved
    (`App.Anchors.soilWarning`)."""
    if anchor.active is False:
        return None
    ends = project.anchor_soil_ends(anchor)
    soil = project.has_soil()
    if soil:
        top = project.extent().y_top
        ends = [(end, point) for end, point in ends if point[1] > top]
    if not ends:
        return None
    one = len(ends) == 1
    names = " and ".join(end for end, _ in ends)
    where = "above the soil" if soil else "joined to the soil, but there is no soil yet"
    fix = (f"move the {names} down, or make the {names} end fixed" if one and soil
           else f"or make the {names} end fixed" if one
           else "move them down, or make those ends fixed" if soil
           else "or make those ends fixed")
    return (f"The free {names} of anchor {anchor.id} {'is' if one else 'are'} {where}. "
            f"Before you calculate, add soil{' there' if soil else ''}, {fix}.")


def no_material(project: Project) -> str | None:
    """Why `project` cannot be exported or calculated yet, or None: soil that has no
    material (`Project.soil_without_material`). A layer or a soil surface may be drawn
    before there is a material, and is meshed and shown in grey, but Kratos needs the
    properties of every soil.

    One rule for every way in, as `core.session.nothing_to_mesh` is: the export
    (`core.kratos.writer`), `POST /api/export/mdpa` and `/api/calculate`, `kratos-cli
    check`, `export` and `calculate`, and the GUI's Calculate button, which reads the
    same published list (`App.Calculate.state`). Each adds its own hint on how to give a
    material."""
    names = project.soil_without_material
    if not names:
        return None
    listed = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
    return (f"{listed} {'has' if len(names) == 1 else 'have'} no material yet: every soil "
            "needs one before the model is exported or calculated.")


# Interfaces and normal loads -- plane strain only

STRETCH_SNAP = 0.5
"""How far, in metres, a typed From or To may be off the pile: it is moved onto the
pile, and refused further away (`App.Interfaces.snap`)."""


def stretch_point(pile: Beam, point, label: str) -> tuple[float, float]:
    """`point` moved onto `pile`, to the micrometre, refused when it is more than
    `STRETCH_SNAP` away. `label` is From or To, which the refusal names."""
    _finite([point], f"{label} must be two numbers.")
    on, away, _ = polylines.nearest(pile.points, point)
    if away > STRETCH_SNAP:
        raise DraftError(f"{label} is {away:.1f} m from {pile.name}; From and To are "
                         "points on the pile.")
    return (_round(on[0]), _round(on[1]))


def stretch(pile: Beam, start, end) -> tuple[tuple[float, float], tuple[float, float]] | None:
    """From and To on `pile`, snapped (`stretch_point`); None when they are the pile's
    two ends, which is the whole pile."""
    points = (stretch_point(pile, start, "From"), stretch_point(pile, end, "To"))
    if points[0] == points[1]:
        raise DraftError(f"From and To are the same point on {pile.name}; the part of "
                         "the pile needs length.")
    ends = {tuple(pile.points[0]), tuple(pile.points[-1])}
    return None if set(points) == ends else points


def interface(project: Project, structure: str | None = None, points=None, *,
              side: str | None = None, id: str | None = None, name: str | None = None,
              section: str | None = None, stretch_from=None,
              stretch_to=None) -> Interface:
    """A new interface: along the sheet pile `structure`, or the first live one, on both
    sides -- the whole pile, or the part from `stretch_from` to `stretch_to`, snapped
    onto it; or, with `points` or no pile to follow, a free line -- down the middle of
    the section by default -- that detaches the soil on the left of the screen
    (`App.Interfaces.draft`)."""
    if project.dimension != 2:
        raise DraftError("An interface is a plane-strain object; switch to 2D to create one.")
    piles = [b for b in project.beams if b.active and b.kind == "beam"]
    pile = None
    if points is None:
        pile = next((b for b in piles if b.id == structure), None) if structure else (
            piles[0] if piles else None)
        if structure and pile is None:
            raise DraftError("An interface can only follow a live sheet pile.")
    part = None
    if stretch_from is not None or stretch_to is not None:
        if not isinstance(pile, Beam):
            raise DraftError("From and To are points on a sheet pile; an interface on its "
                             "own points runs its whole line.")
        part = stretch(pile, stretch_from if stretch_from is not None else pile.points[0],
                       stretch_to if stretch_to is not None else pile.points[-1])
    id, default_name = _named(id, [i.id for i in project.interfaces], "interface_",
                              "Interface")
    # `side` rides in the fields as a plain string: the record checks it is one of
    # its five.
    fields: dict[str, Any] = dict(id=id, name=name or default_name, kind="interface",
                                  section=section or _first_section(project, "interface"),
                                  active=True)
    if pile is not None:
        fields["side"] = side or "both"
        return Interface(**fields, structure=pile.id, points=None, stretch=part)
    fields["side"] = side or "left"
    line = _middle(project) if points is None else [(p[0], p[1]) for p in points]
    return Interface(**fields, structure=None, points=line, stretch=None)


def normal_load(project: Project, points=None, *, id: str | None = None,
                name: str | None = None, hydrostatic: bool = False,
                pressure: float = 0.0,
                reference_coordinate: float | None = None) -> NormalLoad:
    """A new normal load along `points`, or down the middle of the section: a uniform
    pressure, zero until it is given (`App.NormalLoads.draft`). Hydrostatic only when
    asked -- it derives the pressure from a water level and ignores the number: its own
    `reference_coordinate` when given, else the project's, copied into the record as a
    water pressure condition's is (`water_pressure_condition`)."""
    if project.dimension != 2:
        raise DraftError("A normal load is a plane-strain object; switch to 2D to create "
                         "one.")
    id, default_name = _named(id, [n.id for n in project.normal_loads], "normalload_",
                              "Normal load")
    line = _middle(project) if points is None else [(p[0], p[1]) for p in points]
    if hydrostatic and reference_coordinate is None and project.water is not None:
        reference_coordinate = project.water.y
    # Passed only when given, so a record that names no level reads as the GUI's draft
    # does, field for field (`tests/test_draft_parity.py` compares the fields set).
    level = {} if reference_coordinate is None else {
        "reference_coordinate": reference_coordinate}
    return NormalLoad(id=id, name=name or default_name, kind="normal", points=line,
                      fluid_pressure_type="Hydrostatic" if hydrostatic else "Uniform",
                      pressure=pressure, active=True, **level)


def line(project: Project, points=None, *, id: str | None = None,
         name: str | None = None) -> Line:
    """A new line along `points`, or across the middle of the section
    (`App.Lines.draft`). It is drawn in the 2D section; a solid model has it swept."""
    if project.dimension != 2:
        raise DraftError("A line is drawn in the 2D section; switch to 2D to create one.")
    id, default_name = _named(id, [each.id for each in project.lines], "line_", "Line")
    d = project.domain
    middle = (d.y_top + d.y_bottom) / 2
    drawn = ([(d.x0, middle), (d.x1, middle)] if points is None
             else [(p[0], p[1]) for p in points])
    return Line(id=id, name=name or default_name, points=drawn)


# Boundary conditions

def displacement_condition(
        project: Project, on: ConditionTarget, *, face: Face | None = None,
        part: str | None = None, points=None, fixed: Sequence[bool] | None = None,
        roller: bool = False, id: str | None = None,
        name: str | None = None) -> DisplacementCondition:
    """A new displacement condition on `on`: `"face"` with `face`, `"part"` with
    `part`, or `"line"` / `"point"` with `points` (down the middle of the section, or at
    its centre, when none are given). Fixed in x, y and z unless `fixed` says which.

    `roller=True` holds only the component normal to the target: a face's own normal
    (`schemas.FACE_NORMALS`), x for a vertical line and y for a horizontal one. Any other
    target has no one normal, and says so."""
    if on == "domain":
        raise DraftError("A displacement condition on the whole soil would hold the whole "
                         "model still; put it on a face, a part, a line or a point.")
    if on in ("line", "point") and project.dimension != 2:
        raise DraftError(f"A displacement {on} is drawn in the 2D section; switch to 2D "
                         "to create one, or put the condition on a face or a part.")
    drawn = None
    if on == "line":
        drawn = _middle(project) if points is None else [(p[0], p[1]) for p in points]
    elif on == "point":
        drawn = [_centre(project)] if points is None else [(p[0], p[1]) for p in points]
    if roller:
        held = [False, False, False]
        held[_normal(on, face, drawn)] = True
        fixed = held
    elif fixed is None:
        fixed = (True, True, True)
    if len(fixed) != 3:
        raise DraftError("A displacement condition holds x, y and z: give three values.")
    taken = [c.id for c in project.boundary_conditions]
    id, default_name = _named(id, taken, "displacement_", "Displacement")
    # Every field given, `kind` too, so the record reads as the GUI's draft does, field
    # for field (`tests/test_draft_parity.py` compares the fields set).
    return DisplacementCondition(
        id=id, name=name or default_name, kind="displacement", on=on, face=face,
        part=part, points=drawn, fixed=(bool(fixed[0]), bool(fixed[1]), bool(fixed[2])),
        active=True)


def _normal(on: str, face: str | None, points) -> int:
    """The axis a roller on this target holds."""
    if on == "face" and face in FACE_NORMALS:
        return FACE_NORMALS[face]
    if on == "line" and points:
        if all(abs(x - points[0][0]) < 1e-9 for x, _ in points):
            return 0
        if all(abs(y - points[0][1]) < 1e-9 for _, y in points):
            return 1
        raise DraftError("A roller holds the component normal to its line, and a sloping "
                         "line has no x or y normal; give the components it fixes.")
    raise DraftError(f"A roller on a {on} has no normal to hold; give the components it "
                     "fixes.")


def standard_conditions(
        project: Project) -> list[DisplacementCondition | WaterPressureCondition]:
    """The standard supports -- the bottom fixed, every side on rollers -- with ids no
    other condition of `project` has (`schemas.standard_conditions`)."""
    taken = [c.id for c in project.boundary_conditions]
    out: list[DisplacementCondition | WaterPressureCondition] = []
    for record in standard_set():
        id = record.id
        if id in taken:
            id, _ = _named(None, taken, f"{record.id}_", "")
        taken.append(id)
        out.append(DisplacementCondition(**{**record.model_dump(), "id": id}))
    return out


def water_pressure_condition(
        project: Project, on: ConditionTarget, *, face: Face | None = None,
        part: str | None = None, points=None, id: str | None = None,
        name: str | None = None, fluid_pressure_type: PressureType = "Hydrostatic",
        is_fixed: bool = True,
        value: float = 0.0, reference_coordinate: float | None = None,
        x_coordinates: Sequence[float] | None = None,
        y_coordinates: Sequence[float] | None = None,
        z_coordinates: Sequence[float] | None = None,
        pressure_tension_cut_off: float = 0.0) -> WaterPressureCondition:
    """A new water pressure condition on `on`: `"domain"` for the whole soil, `"face"`
    with `face`, `"part"` with `part`, or `"line"` / `"point"` with `points` (down the
    middle of the section, or at its centre, when none are given).

    A hydrostatic condition with no `reference_coordinate` takes the project's water
    level, copied into the record, so the record says what it is measured from; with no
    water level either, there is no level to give it. A line or a point is drawn in the
    2D section and nowhere else, as a normal load is."""
    if on in ("line", "point") and project.dimension != 2:
        raise DraftError(f"A water pressure {on} is drawn in the 2D section; switch to 2D "
                         "to create one, or put the condition on the whole soil, a face "
                         "or a part.")
    if fluid_pressure_type == "Hydrostatic" and reference_coordinate is None:
        if project.water is None:
            raise DraftError("A hydrostatic water pressure needs the level where its "
                             "pressure is zero: give its reference_coordinate. For a dry "
                             "model, add no water pressure condition, or a Uniform one "
                             "with value 0.")
        reference_coordinate = project.water.y
    taken = [c.id for c in project.boundary_conditions]
    id, default_name = _named(id, taken, "waterpressure_", "Water pressure")
    drawn = None
    if on == "line":
        drawn = _middle(project) if points is None else [(p[0], p[1]) for p in points]
    elif on == "point":
        drawn = [_centre(project)] if points is None else [(p[0], p[1]) for p in points]
    return WaterPressureCondition(
        id=id, name=name or default_name, kind="water_pressure", on=on, face=face,
        part=part, points=drawn,
        fluid_pressure_type=fluid_pressure_type, is_fixed=is_fixed, value=value,
        reference_coordinate=reference_coordinate,
        x_coordinates=None if x_coordinates is None else list(x_coordinates),
        y_coordinates=None if y_coordinates is None else list(y_coordinates),
        z_coordinates=None if z_coordinates is None else list(z_coordinates),
        pressure_tension_cut_off=pressure_tension_cut_off, active=True)


def seepage_condition(project: Project, on: ConditionTarget, *, face: Face | None = None,
                      points=None, id: str | None = None,
                      name: str | None = None) -> SeepageCondition:
    """A new seepage face on `on`: `"face"` with `face`, or `"line"` with `points` (down
    the right side of the section to half its depth when none are given: a seepage face
    is on the soil's outer boundary, so the middle of the section is no place for one)."""
    if on not in ("face", "line"):
        raise DraftError("A seepage face is on a face of the model, or on a line along the "
                         "soil's outer boundary.")
    if on == "line" and project.dimension != 2:
        raise DraftError("A seepage line is drawn in the 2D section; switch to 2D to "
                         "create one, or put the seepage face on a face.")
    drawn = None
    if on == "line":
        drawn = _right_side(project) if points is None else [(p[0], p[1]) for p in points]
    taken = [c.id for c in project.boundary_conditions]
    id, default_name = _named(id, taken, "seepage_", "Seepage face")
    return SeepageCondition(id=id, name=name or default_name, kind="seepage",
                            on="face" if on == "face" else "line", face=face, part=None,
                            points=drawn, active=True)


def flux_condition(project: Project, on: ConditionTarget, *, face: Face | None = None,
                   points=None, id: str | None = None, name: str | None = None,
                   value: float = 0.0) -> FluxCondition:
    """A new prescribed flux on `on`: `"face"` with `face`, or `"line"` with `points`
    (down the right side of the section to half its depth when none are given, as a
    seepage line's), of `value` -- water flowing into the soil per unit area, in the
    project's length over its time; negative flows out. Its line may run anywhere in the
    soil, not only along its outer boundary (`schemas.FluxCondition`)."""
    if on not in ("face", "line"):
        raise DraftError("A prescribed flux is on a face of the model, or on a line in "
                         "the soil.")
    if on == "line" and project.dimension != 2:
        raise DraftError("A flux line is drawn in the 2D section; switch to 2D to create "
                         "one, or put the flux on a face.")
    drawn = None
    if on == "line":
        drawn = _right_side(project) if points is None else [(p[0], p[1]) for p in points]
    taken = [c.id for c in project.boundary_conditions]
    id, default_name = _named(id, taken, "flux_", "Flux")
    return FluxCondition(id=id, name=name or default_name, kind="flux",
                         on="face" if on == "face" else "line", face=face, part=None,
                         points=drawn, value=value, active=True)


def impermeable_condition(project: Project, points=None, *, id: str | None = None,
                          name: str | None = None) -> ImpermeableCondition:
    """A new impermeable line through `points` (down the middle of the section to half
    its depth when none are given: a screen is in the soil, not along its edge), which
    no water flows through in a groundwater flow calculation."""
    if project.dimension != 2:
        raise DraftError("An impermeable line is drawn in the 2D section; switch to 2D to "
                         "create one.")
    drawn = (_middle(project) if points is None
             else [(float(p[0]), float(p[1])) for p in points])
    taken = [c.id for c in project.boundary_conditions]
    id, default_name = _named(id, taken, "impermeable_", "Impermeable line")
    return ImpermeableCondition(id=id, name=name or default_name, kind="impermeable",
                                on="line", face=None, part=None, points=drawn,
                                active=True)


def water_line(project: Project, points, *, id: str | None = None,
               name: str | None = None) -> WaterPressureCondition:
    """A new water line through `points` on the whole soil (`Project.water_lines`): the
    phreatic line if the project has no water line yet, else a head line, for the soils
    that take it -- the Flow conditions tab's "Draw water line". Its points are sorted by
    x, as Kratos reads a phreatic line, and the line is not embedded in the mesh: it
    says where the water stands, which can be anywhere, outside the soil too.

    In a groundwater flow project (`stages.groundwater_flow`) it is start values, the
    soils' initial pressure that the flow then changes -- where the phreatic line stands
    above the ground the deck fixes the wet surface under it -- as a fixed line on the
    whole soil would leave no water free to flow. Otherwise it is fixed, as a new water
    pressure is (`water_pressure_condition`)."""
    drawn = sorted(((float(p[0]), float(p[1])) for p in points), key=lambda p: p[0])
    if len(drawn) < 2:
        raise DraftError("A water line needs two points or more.")
    if any(b[0] <= a[0] for a, b in zip(drawn, drawn[1:])):
        raise DraftError("A water line has one level at each x: give its points different "
                         "x coordinates.")
    phreatic = not project.water_lines()
    taken = [c.id for c in project.boundary_conditions]
    id, default_name = _named(id, taken, "waterline_",
                              "Phreatic line" if phreatic else "Head line")
    return WaterPressureCondition(
        id=id, name=name or default_name, kind="water_pressure", on="domain",
        fluid_pressure_type="Phreatic_Multi_Line" if phreatic else "Head_Line",
        is_fixed=not _flow(project), x_coordinates=[p[0] for p in drawn],
        y_coordinates=[p[1] for p in drawn], active=True)


def _flow(project: Project) -> bool:
    """Whether `project` is a groundwater flow calculation; a tree that does not
    linearise is not one yet."""
    from core.model import stages        # which imports what this module does

    try:
        return stages.groundwater_flow(project)
    except stages.StageError:
        return False


def _right_side(project: Project) -> list[tuple[float, float]]:
    """Down the right side of the section to half its depth: where a new seepage line
    goes for the user to move."""
    d = project.domain
    return [(d.x1, d.y_top), (d.x1, d.y_top - (d.y_top - d.y_bottom) * 0.5)]


# Loads

def _load_id(project: Project, id: str | None, prefix: str) -> tuple[str, str]:
    """`load_<n>` and `<Kind>Load_<n>` with the same number, as `loads.js` numbers them."""
    if id is not None:
        return id, id
    number = 1
    while f"load_{number}" in {load.id for load in project.loads}:
        number += 1
    return f"load_{number}", f"{prefix}_{number}"


def point_load(project: Project, at=None, *, id: str | None = None,
               name: str | None = None, components=None) -> PointLoad:
    """A new 2D point load at `at`, or on the ground in the middle of the section
    (`App.Loads.draftPoint`)."""
    d = project.domain
    at = ((d.x0 + d.x1) / 2, d.y_top) if at is None else at
    if project.dimension != 2 or len(at) != 2 or not all(map(math.isfinite, at)):
        raise DraftError("A 2D point load needs one finite x-y coordinate.")
    span = project.extent()
    if at[0] < span.x0 or at[0] > span.x1 or at[1] < span.y_bottom or at[1] > span.y_top:
        # Outside the model it may still be on a pile standing out above the ground,
        # snapped onto it the way an anchor head is.
        snapped = nearest_on_pile(project, at)
        if snapped is None or snapped[1] > SNAP_DISTANCE:
            raise DraftError("The point-load coordinate must stay inside the model "
                             "domain, or be on a sheet pile.")
        at = tuple(_round(value) for value in snapped[0])
    id, default_name = _load_id(project, id, "PointLoad")
    return PointLoad(id=id, name=name or default_name, kind="point", x=at[0], y=at[1],
                     thickness=0.25,
                     components=components or NO_LOAD,
                     distribution="Uniform", active=True)


def line_load(project: Project, x=None, *, y: float | None = None,
              y1: float | None = None, id: str | None = None,
              name: str | None = None, components=None) -> LineLoad:
    """A new 2D line load over `x` (from, to) -- the middle fifth of the section by
    default -- on the top of the model (`App.Loads.draftFromPoints`), or at `y`. With
    `y1` it slopes, from `y` at the first `x` to `y1` at the second."""
    if project.dimension != 2:
        raise DraftError("Point and line loads are available only in 2D mode.")
    d = project.domain
    if x is None:
        x = (d.x0 + (d.x1 - d.x0) * 0.4, d.x0 + (d.x1 - d.x0) * 0.6)
    span = project.extent()
    y = span.y_top if y is None else y
    end_y = y if y1 is None else y1
    if x[1] < x[0]:
        x, (y, end_y) = (x[1], x[0]), (end_y, y)
    x0, x1 = x
    if not x1 > x0:
        raise DraftError("The load must have a non-zero width.")
    if x0 < span.x0 or x1 > span.x1:
        raise DraftError("The load interval must stay inside the model domain.")
    id, default_name = _load_id(project, id, "LineLoad")
    load = LineLoad(id=id, name=name or default_name, kind="line", x0=x0, x1=x1,
                    y=y, thickness=0.15,
                    components=components or NO_LOAD,
                    distribution="Uniform", active=True)
    # A level load leaves `y1` unset, as `App.Loads.draftFromPoints` does: the draft
    # parity fixture compares the two field for field (tests/test_draft_parity.py).
    if end_y != y:
        load.y1 = end_y
    return load


def surface_load(project: Project, x=None, z=None, *, id: str | None = None,
                 name: str | None = None, components=None) -> SurfaceLoad:
    """A new 3D surface load over the footprint `x` by `z` (each from, to) -- the middle
    fifth of the site each way by default -- on the top of the model
    (`App.Loads.draftSurface`)."""
    if project.dimension != 3:
        raise DraftError("A surface load needs a 3D model domain.")
    d = project.domain
    dx, dz = d.x1 - d.x0, d.z1 - d.z0
    if x is None:
        x = (d.x0 + dx * 0.4, d.x0 + dx * 0.6)
    if z is None:
        z = (d.z0 + dz * 0.4, d.z0 + dz * 0.6)
    x0, x1 = min(x[0], x[1]), max(x[0], x[1])
    z0, z1 = min(z[0], z[1]), max(z[0], z[1])
    if not (x1 > x0 and z1 > z0):
        raise DraftError("The load must have a non-zero width.")
    if x0 < d.x0 or x1 > d.x1 or z0 < d.z0 or z1 > d.z1:
        raise DraftError("The load footprint must stay inside the model domain.")
    id, default_name = _load_id(project, id, "SurfaceLoad")
    return SurfaceLoad(id=id, name=name or default_name, kind="surface", x0=x0, x1=x1,
                       z0=z0, z1=z1, y=project.extent().y_top, thickness=0.15,
                       components=components or (0, -units.from_si(
                           LOAD_SI, units.STRESS, project.unit_system), 0),
                       distribution="Uniform", active=True)
