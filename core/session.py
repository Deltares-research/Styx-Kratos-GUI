"""The edits a project can be given, whoever gives them.

Two front ends edit one model: the browser, through the HTTP routes (`backend/routes/`),
and the terminal, through the command line (`cli/`, plan/active/cli-plan.md). Every edit
is made here, once, so the two cannot come to different answers for the same change. A
route is this module plus the HTTP around it -- reading the store, writing it back, and
turning a refusal into a status code (`backend.routes.common.refusals`).

Each edit takes a `Project` and returns a new one; the project it was given is never
changed. An edit is validated as a whole project before it is returned (`_edited`), so a
change that would leave the model inconsistent is refused field by field (a pydantic
`ValidationError`) rather than made, and a body the edit takes away takes its mesh size
with it. The refusals that are not about one field are this
module's own: `EditRefused`, and `UnknownPart` and `DeckReadOnly` under it. A stage
sequence that cannot run is `core.model.stages.StageError`.

What is *not* here is anything slow. Building a solid or reading a CAD file is gmsh's
work, in the worker (`core.gmsh_worker`); the edit that adds the part takes what gmsh
answered (`with_created_part`, `with_imported_part`), so this module can be called from
an event loop and tested without gmsh.

The project file is here too (`load`, `save`): the same JSON the GUI's Save writes and
its Open reads, so a file goes from one front end to the other unchanged.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
import time
from collections import Counter
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from pydantic import TypeAdapter, ValidationError

from core import scripting
from core.kratos import materials
from core.model import drafts, migration, regions, soil_models, stages, units
from core.model.load_translation import translate as translate_loads, translate_stage_values
from core.model.schemas import (DRY, INTERPOLATE, PHREATIC, SOIL_WATERS, STAGE_VALUES, valued_noun, ConditionsUpdate, CustomPart, DimensionUpdate,
                                LayersUpdate,
                                Line, LinesUpdate,
                                MaterialsUpdate, MeshRequest, SoilPiece, StagesUpdate, Project,
                                StructuresUpdate,
                                UnitsUpdate, WaterLevel, WaterUpdate, followed_tolerance,
                                numbered_name,
                                point_on_polyline)
from core.model.wall_translation import translate as translate_walls


class ProjectFileError(Exception):
    """A project file that could not be read or written. The message names the file and
    is meant to be read by whoever gave it -- there is no stack trace on screen."""


class EditRefused(ValueError):
    """An edit that would leave the model in a state it must not be in, for a reason that
    is about the model rather than one field. The HTTP routes answer 422."""


class UnknownPart(EditRefused):
    """An edit names a custom part the project does not have. The HTTP routes answer 404."""


class DeckReadOnly(EditRefused):
    """An edit of something a Kratos deck owns (`core.kratos.external_deck`)."""


class PathError(EditRefused):
    """A field path (`value_at` and the edits beside it) that names nothing in the
    project. The message says what is there instead."""


# ── The project file ────────────────────────────────────────────────────────

def load(path: str | Path) -> Project:
    """The project in `path`: a `.json` project file, or a `.py` model script.

    A file is read through the schema, which also converts a project saved in an older
    shape (`core.model.migration`) -- the path the GUI's Open takes. A script is run the
    way `run <file.py>` runs it (`core.scripting`), so a script can stand in for a
    project file wherever the model is only read.
    """
    path = Path(path)
    if path.suffix.lower() == ".py":
        try:
            return scripting.load_project(path)
        except scripting.ScriptError as failure:
            raise ProjectFileError(str(failure)) from failure
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError as failure:
        raise ProjectFileError(f"no such file: {path}") from failure
    except OSError as failure:
        raise ProjectFileError(f"{path} could not be read: {failure}") from failure
    try:
        value = json.loads(text)
    except ValueError as failure:
        raise ProjectFileError(f"{path} is not valid JSON: {failure}") from failure
    if not isinstance(value, dict):
        raise ProjectFileError(f"{path} is not a project file -- expected the JSON the "
                               "GUI's Save writes.")
    # A drawn part's .brep is a path on the computer it was drawn on: built again from
    # its recipe here, so the file is the same model wherever it is opened.
    return scripting.with_solids(Project.model_validate(value), strict=False)


def migration_notes(path: str | Path) -> list[str]:
    """What opening the project file `path` changes in its deck (`migration.notes`):
    said before a command reads it, as the first save writes the new shape and the old
    values are gone. A file that is not a readable project says nothing here; `load`
    says why."""
    path = Path(path)
    if path.suffix.lower() != ".json":
        return []
    try:
        return migration.notes(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return []


def save(project: Project, path: str | Path) -> Path:
    """Write `project` to `path` as the GUI's Save does: indented JSON, UTF-8.

    Written beside the target and moved over it in one step, so a save that fails --
    a full disk, a value that will not serialise -- leaves the previous file as it was.
    Edits are made in place (plan D8), and losing the model to a failed write would
    make that a trap.
    """
    path = Path(path)
    if path.suffix.lower() != ".json":
        raise ProjectFileError(f"a project is saved as a .json file, not as {path.name}. "
                               "Give a path ending in .json.")
    return _write(path, dumps(project))


def dumps(project: Project) -> str:
    """The text of `project`'s file, as `save` writes it."""
    return json.dumps(project.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n"


def write_script(project: Project, path: str | Path, *, force: bool = False,
                 source: str | Path | None = None) -> Path:
    """Write `project` as a model script (`core.model.script_writer`): the Python file
    that builds it again, which `run`, `kratos-cli` and `python <file> --out deck/` take.

    `source` is the project file it came from, which the file names. A file that is
    there already is replaced only with `force`: a script may have been edited by hand.
    """
    from core.model import script_writer

    path = Path(path)
    if path.suffix.lower() != ".py":
        raise EditRefused(f"a model script is a .py file, not {path.name}. "
                          "Give a path ending in .py.")
    if path.exists() and not force:
        raise EditRefused(f"{path} is there already, and may have been edited by hand: "
                          "give --force to replace it.")
    return _write(path, script_writer.script(project, source=source, name=path.name,
                                             folder=path.parent))


def _write(path: Path, text: str) -> Path:
    """`text` into `path`, UTF-8: written beside it and moved over it in one step."""
    folder = path.parent if str(path.parent) else Path(".")
    handle, temporary = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="") as file:
            file.write(text)
        _replace(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise
    return path


REPLACE_TRIES = 20
REPLACE_WAIT = 0.05
"""How long a save waits for a file another program holds open: a second in all."""


def _replace(temporary: str, path: Path) -> None:
    """Move the written file over `path`, waiting out a program that has it open.

    Windows will not replace a file another program holds -- a virus scanner reading
    the file a command has just written, an indexer -- and says "Access is denied".
    The hold lasts milliseconds, and the next command's save is the one that meets it,
    so a save tries again for a moment before it gives up.
    """
    for attempt in range(REPLACE_TRIES):
        try:
            os.replace(temporary, path)
            return
        except PermissionError:
            if attempt == REPLACE_TRIES - 1:
                raise ProjectFileError(
                    f"{path} could not be written: another program holds it open. "
                    "Close it there, and try again.") from None
            time.sleep(REPLACE_WAIT)


# ── Every edit ──────────────────────────────────────────────────────────────

def _sizable_keys(project: Project) -> set[str]:
    """What a mesh size can name: the bodies, a cut layer's or soil surface's key, which
    names each of its pieces, and the lines and points of `Project.mesh_size_keys`."""
    return set(project.mesh_size_keys()) | {part.key for part in project.custom_parts}


def _edited(project: Project, payload: dict) -> Project:
    """`payload`, an edit of `project`, validated as a whole project.

    The one way an edit here makes its result, so a rule every edit keeps is kept once:
    a size belongs to its body, so an edit that takes a body away takes its size too --
    a layer removed or split, a line removed, a structure deleted -- whichever
    front end made the edit and however it was sent. A size for a body the model never
    had is kept: `unknown_mesh_keys` names it as the mistake it is. And a soil layer or
    a custom part the edit adds or renames gets a name no other one has
    (`_distinct_soil_names`). A deleted soil part stays deleted when what cut it off goes
    (`_keep_voids`).
    """
    _distinct_soil_names(project, payload)
    _keep_voids(project, payload)
    edited = Project.model_validate(payload)
    sizes = edited.mesh.body_sizes
    if not sizes:
        return edited
    orphans = set(sizes) - _sizable_keys(edited)
    lost = orphans & _sizable_keys(project) if orphans else set()
    if not lost:
        return edited
    kept = {key: size for key, size in sizes.items() if key not in lost}
    bands = {key: band for key, band in edited.mesh.size_bands.items() if key not in lost}
    return edited.model_copy(update={"mesh": edited.mesh.model_copy(
        update={"body_sizes": kept, "size_bands": bands})})


def _keep_voids(project: Project, payload: dict) -> None:
    """Give a deleted soil part (`SoilBody.removed`) an outline of its own in `payload`
    when the edit takes away the line or the sheet pile that cut it off: without one, its
    soil would come back, or the part it joins would go too.

    That is when the void has no piece any more, or when its layer or soil surface falls
    into fewer pieces and the void's has grown. A void that only moves along with its line
    or sheet pile keeps following it."""
    voids = {piece.key: piece for piece in project.split_soil(removed=True)
             if piece.body is not None and piece.body.removed and piece.body.outline is None}
    if not voids:
        return

    def read(field: str):
        kind: Any = Project.model_fields[field].annotation
        return TypeAdapter(kind).validate_python(payload[field])

    try:
        after = project.model_copy(update={
            field: read(field)
            for field in ("domain", "layers", "custom_parts", "lines", "beams")
            if field in payload})
    except ValidationError:
        return      # the edit is refused for it, with the whole project around it

    def counted(pieces: list[SoilPiece]) -> Counter[str]:
        return Counter(piece.key.partition("__")[0] for piece in pieces)

    before, now = project.split_soil(removed=True), after.split_soil(removed=True)
    were, are = counted(before), counted(now)
    at = {piece.key: piece.piece for piece in now}
    for key, void in voids.items():
        owner = key.partition("__")[0]
        if key in at and not (are[owner] < were[owner]
                              and at[key].area > void.piece.area + regions.SLIVER):
            continue
        for body, record in zip(project.bodies, payload["bodies"]):
            if body.key == key:
                record["outline"] = list(void.piece.outline)
                record["holes"] = [list(hole) for hole in void.piece.holes]


def _soil_names(payload: dict) -> list[tuple[str, dict, str]]:
    """Every soil layer and custom part in `payload`, in the deck's order, as
    `(the key it is known by, its record, the field that holds its name)`."""
    layers = [(f"soil_{record.get('id')}", record, "name")
              for record in payload.get("layers") or [] if isinstance(record, dict)]
    parts = [(str(record.get("key")), record, "label")
             for record in payload.get("custom_parts") or [] if isinstance(record, dict)]
    return [(key, record, field) for key, record, field in layers + parts
            if isinstance(record.get(field), str)]


def _distinct_soil_names(project: Project, payload: dict) -> None:
    """Give each soil layer and custom part the edit adds or renames a name that no other
    one has: a second `Embankment` becomes `Embankment_2`, which is also the name of its
    sub-model part in the deck (`schemas.numbered_name`), so the Model explorer, kratos-cli
    and ProjectParameters.json say the same. A name a record already had stays, so an edit
    never renames what it did not touch. `edit_notes` says which name was numbered."""
    had = {f"soil_{layer.id}": layer.name for layer in project.layers}
    had.update({part.key: part.label for part in project.custom_parts})
    records = _soil_names(payload)
    taken = [record[field] for key, record, field in records if had.get(key) == record[field]]
    for key, record, field in records:
        if had.get(key) != record[field]:
            record[field] = numbered_name(record[field], taken)
            taken.append(record[field])


def _numbered_names(before: Project, after: Project) -> list[str]:
    """The note on each soil layer or custom part an edit gave a number, because another
    one has its name (`_distinct_soil_names`)."""
    had = {f"soil_{layer.id}": layer.name for layer in before.layers}
    had.update({part.key: part.label for part in before.custom_parts})
    records = _soil_names(after.model_dump())
    notes = []
    for key, record, field in records:
        name = record[field]
        base, _, number = name.rpartition("_")
        if had.get(key) == name or not base or not number.isdigit() or int(number) < 2:
            continue
        others = [other[field_] for key_, other, field_ in records if key_ != key]
        if numbered_name(base, others) != name:
            continue
        what = ("soil layer" if key.startswith("soil_")
                else "part" if record.get("mat") is None
                else "soil surface" if after.dimension == 2 else "soil volume")
        notes.append(f"Named the {what} {name!r}, because {base!r} is already in use.")
    return notes


def _parts_take_their_layers_material(project: Project, payload: dict) -> None:
    """Every part of a layer the edit gives another material takes that material, a part
    given one of its own included: what the user changes is the soil of the whole layer.
    The same for every piece of a drawn soil surface (a custom part) given another material.

    Only the edits of a layer or of a custom part call this. An undo or an opened file sets
    the layers and the parts together, as they were, and each part keeps the material it
    was written with. A layer whose material is the one it had has not been given another,
    which matters because the soil layers window sends every layer on every change.
    """
    def changed(records: list | None, key: str, before: dict[str, str | None]) -> dict:
        return {record[key]: record.get("mat") for record in records or []
                if isinstance(record, dict) and record.get(key) in before
                and record.get("mat") is not None
                and record.get("mat") != before[record[key]]}

    layers = changed(payload.get("layers"), "id",
                     {layer.id: layer.mat for layer in project.layers})
    parts = changed(payload.get("custom_parts"), "key",
                    {part.key: part.mat for part in project.custom_parts})
    for body in payload.get("bodies") or []:
        if isinstance(body, dict) and body.get("layer") in layers:
            body["mat"] = layers[body["layer"]]
        elif isinstance(body, dict) and body.get("part") in parts:
            body["mat"] = parts[body["part"]]


def removed_sizes(before: Project, after: Project) -> list[str]:
    """The note on the mesh sizes an edit took away with their bodies (`_edited`), or none.

    A body can come back -- a level moved back, a layer split again -- but its size does
    not, so the user is told which sizes went and what they were. A size the user removed
    on purpose, or one for a body the model never had, is not named. kratos-cli prints
    the note after its answer and the GUI shows it in its Session log.
    """
    gone = set(before.mesh.body_sizes) - set(after.mesh.body_sizes)
    if gone:
        gone &= _sizable_keys(before) - _sizable_keys(after)
    if not gone:
        return []
    sizes = ", ".join(f"{key} ({before.mesh.body_sizes[key]:g})" for key in sorted(gone))
    if len(gone) == 1:
        return [f"Removed the mesh size of {sizes}: the edit took that body away. If it "
                "comes back, set its size again."]
    return [f"Removed the mesh sizes of {sizes}: the edit took those bodies away. If they "
            "come back, set their sizes again."]


# ── Soil, water, materials, structures ──────────────────────────────────────

def replace_layers(project: Project, update: LayersUpdate) -> Project:
    """The soil stack, and whatever of its context the update carries.

    The layer objects validate individually in the update; validating the project adds
    material references and stack continuity.
    """
    payload = project.model_dump()
    payload["layers"] = [layer.model_dump() for layer in update.layers]
    if update.materials is not None:
        payload["materials"] = [material.model_dump() for material in update.materials]
    if update.domain is not None:
        payload["domain"] = update.domain.model_dump()
    if update.water is not None:
        payload["water"] = update.water.model_dump()
    if update.custom_parts is not None:
        payload["custom_parts"] = [part.model_dump() for part in update.custom_parts]
    if update.stages is not None:
        _stages_of_a_deck_are_read_only(project)
        payload["stages"] = [stage.model_dump() for stage in update.stages]
    _domain_from_layers(payload)
    _parts_take_their_layers_material(project, payload)
    return _edited(project, payload)


def set_water(project: Project, update: WaterUpdate) -> Project:
    """The project's water level, or none with `water=None` -- the one water edit
    `replace_layers` cannot express, since there an omitted `water` means "leave it"."""
    payload = project.model_dump()
    payload["water"] = update.water.model_dump() if update.water is not None else None
    return _edited(project, payload)


def set_water_level(project: Project, level: float | None) -> Project:
    """What `water <level>` and `water off` do: move the level, or remove it.

    Everything else about an existing level -- its specific weight above all -- is the
    user's and is kept; a new level takes the schema's defaults. A level outside the
    model describes nothing, so it is refused outside the model's reach -- the layers
    and any drawn soil above them (`Project.extent`) -- as the GUI's `water` command
    refuses it (frontend/js/water-command.js).
    """
    if level is None:
        return set_water(project, WaterUpdate(water=None))
    reach = project.extent()
    if not reach.y_bottom < level < reach.y_top:
        raise EditRefused(f"The water level must lie between {reach.y_bottom:.2f} and "
                          f"{reach.y_top:.2f} m.")
    water = (project.water.model_copy(update={"y": level}) if project.water is not None
             else WaterLevel(y=level))
    return set_water(project, WaterUpdate(water=water))


def set_fluid(project: Project, *, specific_weight: float | None = None,
              bulk_modulus: float | None = None,
              dynamic_viscosity: float | None = None,
              unset: Sequence[str] = ()) -> Project:
    """The water in every soil's pores: its unit weight, bulk modulus and viscosity, in
    the project's units. `unset` names fields to give back to water's own
    (`soil_models.water`)."""
    payload = project.model_dump()
    fluid = payload["fluid"]
    for name in unset:
        if name not in fluid:
            raise EditRefused(f"the water has no {name}; it has: " + ", ".join(fluid))
        fluid[name] = None
    if specific_weight is not None:
        fluid["specific_weight"] = specific_weight
    if bulk_modulus is not None:
        fluid["bulk_modulus"] = bulk_modulus
    if dynamic_viscosity is not None:
        fluid["dynamic_viscosity"] = dynamic_viscosity
    return _edited(project, payload)


def replace_materials(project: Project, update: MaterialsUpdate) -> Project:
    """The material library. Validating the whole project is the point: it is what
    refuses a material a layer still points at."""
    payload = project.model_dump()
    payload["materials"] = [material.model_dump() for material in update.materials]
    if update.fluid is not None:
        payload["fluid"] = update.fluid.model_dump()
    return _edited(project, payload)


def replace_structures(project: Project, update: StructuresUpdate) -> Project:
    """Structure-mode objects as one validated transaction.

    One edit for every structure kind, so a sheet pile and the section it points at
    arrive together: made separately, the project would pass through a state where the
    beam references a section that does not exist yet. A kind the update omits is left
    as it is; `loads` is always replaced.
    """
    payload = project.model_dump()
    payload["loads"] = [load.model_dump() for load in update.loads]
    for kind in ("beam_sections", "panel_sections", "beams", "anchor_sections", "anchors",
                 "interface_sections", "interfaces", "normal_loads"):
        records = getattr(update, kind)
        if records is not None:
            payload[kind] = [record.model_dump() for record in records]
    if update.stages is not None:
        _stages_of_a_deck_are_read_only(project)
        payload["stages"] = [stage.model_dump() for stage in update.stages]
    return _edited(project, payload)


# ── Stages ──────────────────────────────────────────────────────────────────

def replace_stages(project: Project, update: StagesUpdate) -> Project:
    """The construction sequence.

    Two validations, and they are different things. The schema's own checks run first
    -- one root, no cycles, no part both activated and deactivated in one stage, every
    key a key the model has. Then the tree has to *linearise*: Kratos runs one flat
    `execution_list`, so two stages starting from the same parent have no order to run
    in, and that is `stages.StageError`, naming the stages that branch.

    `linearise` is deliberately not a schema validator: a branch is a legitimate thing
    to have half-built in an editor, and refusing it in `Project` would make it
    impossible to type. It is refused here, at the edit, rather than at export, because
    this is where whoever made it can still see what they did. So is a calculation type
    or a stress initialisation chosen anywhere but in the initial stage
    (`stages.check_settings`).
    """
    _stages_of_a_deck_are_read_only(project)
    payload = project.model_dump()
    payload["stages"] = [stage.model_dump() for stage in update.stages]
    edited = _edited(project, payload)
    stages.linearise(edited)
    stages.check_settings(edited)
    return edited


def _stages_of_a_deck_are_read_only(project: Project) -> None:
    """A deck's stages are its stages, read from it (`core.kratos.external_deck`); the
    deck is what is calculated, so an edit made here would change nothing that is."""
    if project.deck is not None:
        raise DeckReadOnly(
            f"The stages of {project.name} are the stages of its Kratos deck "
            f"({project.deck.parameters} in {project.deck.directory}), shown as they "
            f"are. Edit the deck to change them, then run its script again.")


# ── Dimension and units ─────────────────────────────────────────────────────

def set_dimension(project: Project, update: DimensionUpdate) -> tuple[Project, list[str]]:
    """Switch between the solid model and the plane-strain x-y section.

    Returns the project and the notes on what changed shape on the way, which are the
    caller's to show. An explicit `section_offset` replaces the stored one; omitted,
    going to 2D lets the `Project` validator resolve the midpoint.
    """
    payload = project.model_dump()
    payload["dimension"] = update.dimension
    payload["section_offset"] = update.section_offset
    notes: list[str] = []
    # A load is the one thing that changes shape with the dimension: a pressure over a
    # footprint in the solid model is a pressure per metre run in the cut. Translated
    # here, at the single point the mode changes, so the tree, the geometry and the
    # deck all see the same pair. See core/model/load_translation.py for what is and is not translatable.
    loads = translate_loads(project, update.dimension, notes, update.section_offset)
    payload["loads"] = [load.model_dump() for load in loads]
    # And the force each stage gives a load goes with it to its counterpart.
    payload["stages"] = translate_stage_values(project, loads, update.dimension)
    # A wall changes shape with the dimension the same way: a sheet pile in the section
    # is a panel swept between two levels in the solid model, which is what gives it a
    # plan footprint to edit. See core/model/wall_translation.py for what is and is not translatable.
    beams, panel_sections = translate_walls(project, update.dimension, notes)
    payload["beams"] = [beam.model_dump() for beam in beams]
    payload["panel_sections"] = [section.model_dump() for section in panel_sections]
    # A soil law is written for one dimension; the pairs this application knows go
    # across with the model, and any other is left as the user typed it, said out loud.
    payload["materials"] = materials.translate_laws(payload["materials"], update.dimension,
                                                    notes)
    return _edited(project, payload), notes


def set_units(project: Project, update: UnitsUpdate) -> tuple[Project, list[str]]:
    """Re-express the whole project in another unit system (`core/model/units.py`).

    The one place values are converted. A variable whose dimension is not known is kept
    as typed and named in the notes, for the user to convert.
    """
    payload, notes = units.convert_project(project.model_dump(mode="json"),
                                           update.unit_system)
    return _edited(project, payload), notes


# ── Custom parts ────────────────────────────────────────────────────────────

RECIPE_OPTIONS = ("label", "material", "replace", "insert_before")
"""The keys of a creation recipe that say what to do with the solid, not what it is."""


def check_recipe(project: Project, recipe: dict) -> None:
    """Refuse a creation recipe before gmsh is asked to build it.

    `replace` and `insert_before` name a part that has to exist; a solid exactly where
    another one already is cannot be meshed alongside it; a `material` has to be in the
    library. Each is the caller's to fix, so each is refused with its reason.
    """
    for option in ("insert_before", "replace"):
        key = recipe.get(option)
        if key is not None and not any(p.key == key for p in project.custom_parts):
            raise UnknownPart(f"no custom part with key {key!r}")
    replace = recipe.get("replace")
    shape = _shape(recipe)
    for existing in project.custom_parts:
        if existing.key == replace:
            continue  # its own former shape is not a clash
        if existing.recipe and _shape(existing.recipe) == shape:
            raise EditRefused(
                f"{existing.label!r} already occupies exactly this space. Two solids in "
                "the same place cannot both be meshed — move or resize this one.")
    material = recipe.get("material")
    if material is not None and not any(m.id == material for m in project.materials):
        raise EditRefused(f"Unknown material {material!r}")


def _shape(recipe: dict) -> dict:
    return {k: v for k, v in recipe.items() if k not in RECIPE_OPTIONS}


def with_created_part(project: Project, recipe: dict,
                      built: dict) -> tuple[Project, CustomPart]:
    """`project` with the solid gmsh built from `recipe`, and the part it became.

    `built` is what `core.gmsh_worker.create_job` answered: the .brep it wrote and the
    box the solid fills. `replace` rebuilds an existing part in place, keeping its key
    -- so its mesh size, tree position and any selection survive a change of shape;
    `insert_before` puts the new part ahead of another. A `material` turns the solid
    into soil: it takes that material's colour and is meshed as a soil body.
    """
    check_recipe(project, recipe)
    edited = project.model_copy(deep=True)
    replace = recipe.get("replace")
    insert_before = recipe.get("insert_before")
    if replace is not None:
        key = replace
    else:
        # A key must be unique for the life of the project: counting the existing
        # drawn_ parts would reuse a key after a delete.
        used = {p.key for p in edited.custom_parts}
        index = len(edited.custom_parts)
        while f"drawn_{index}" in used:
            index += 1
        key = f"drawn_{index}"

    material = recipe.get("material")
    part = CustomPart(
        key=key,
        label=recipe.get("label", key),
        source="gui",
        source_file=built["brep_path"],
        recipe=recipe,
        mat=material,
        color=edited.material(material).color if material is not None else "#888888",
        bbox=tuple(built["bbox"]),
    )
    if replace is not None:
        at = next(i for i, p in enumerate(edited.custom_parts) if p.key == replace)
        edited.custom_parts[at] = part
    elif insert_before is not None:
        at = next(i for i, p in enumerate(edited.custom_parts) if p.key == insert_before)
        edited.custom_parts.insert(at, part)
    else:
        edited.custom_parts.append(part)
    # Validated, so a line across the new outline cuts it into pieces at once.
    payload = edited.model_dump()
    _parts_take_their_layers_material(project, payload)
    result = _edited(project, payload)
    # As stored: a name in use has a number now (`_distinct_soil_names`).
    return result, next(p for p in result.custom_parts if p.key == key)


def with_imported_part(project: Project, filename: str | None, built: dict,
                       source: str | Path | None = None) -> tuple[Project, CustomPart]:
    """`project` with the solid read from a CAD file, and the part it became.

    `built` is what `core.gmsh_worker.import_job` answered. `source` is the file it was
    read from, when the caller knows it, kept so a model script can read it again. The
    key follows the highest import key in use, not the count: a deleted imported_0 must
    not let the next import take a key that imported_1 still holds.
    """
    edited = project.model_copy(deep=True)
    taken = [int(p.key.split("_", 1)[1]) for p in edited.custom_parts
             if p.key.startswith("imported_") and p.key.split("_", 1)[1].isdigit()]
    key = f"imported_{max(taken, default=-1) + 1}"
    part = CustomPart(
        key=key,
        # Numbered as a drawn part is when its name is in use (`_distinct_soil_names`).
        label=numbered_name(filename or key, [record[field] for _, record, field
                                              in _soil_names(project.model_dump())]),
        source="import",
        source_file=built["brep_path"],
        imported_from=str(Path(source).resolve()) if source is not None else None,
        # gmsh measured it while the part was open; kept so `Project.extent` can say
        # how far the model reaches without reopening every .brep.
        bbox=tuple(built["bbox"]),
    )
    edited.custom_parts.append(part)
    return edited, part


def _stage_losses(payload: dict) -> dict[str, list[str]]:
    """The parts each stage of `payload` switches that the model of `payload` does not
    have, by stage id: what a delete takes away from the stages. That is the part
    deleted, a record that goes with it, and also a piece of soil that is no piece any
    more -- with the lines or the layer that cut it gone, it joins the soil next to it.

    Worked out on the model without its stages, so a stage cannot stop it; {} when that
    model does not hold either, as the edit then fails for another reason."""
    try:
        model = Project.model_validate(payload | {"stages": []})
    except ValidationError:
        return {}
    keys = set(model.stageable_keys())
    losses = {stage["id"]: sorted({key for key in stage["activate"] + stage["deactivate"]
                                   if key not in keys})
              for stage in payload["stages"]}
    return {id: lost for id, lost in losses.items() if lost}


def _edited_out_of_stages(project: Project, payload: dict, from_stages: bool,
                          refusal: str) -> Project:
    """`_edited` for a delete. A part a stage still switches that the delete takes away
    (`_stage_losses`) is refused -- `refusal` says what cannot be deleted -- unless
    `from_stages` takes it out of those stages too.

    Refused unless asked, as which stages should lose a part is a modelling decision.
    Left to validation instead, the answer would be the "names no such part" of the
    stage, which does not say what to do."""
    try:
        return _edited(project, payload)
    except ValidationError:
        losses = _stage_losses(payload)
        if not losses:
            raise
    if not from_stages:
        listed = "; ".join(f"stage {id!r} names {', '.join(lost)}"
                           for id, lost in losses.items())
        raise EditRefused(f"{refusal} ({listed}); take it out of those stages first, or "
                          "delete it with --from-stages, which does that too")
    _stages_of_a_deck_are_read_only(project)
    for stage in payload["stages"]:
        lost = set(losses.get(stage["id"], ()))
        stage["activate"] = [key for key in stage["activate"] if key not in lost]
        stage["deactivate"] = [key for key in stage["deactivate"] if key not in lost]
    return _edited(project, payload)


def without_custom_parts(project: Project, keys: list[str], *,
                         from_stages: bool = False) -> Project:
    """`project` minus the custom parts `keys`, validated like any other edit.

    A part a stage still names is refused, or with `from_stages` taken out of those
    stages too (`_edited_out_of_stages`). A piece a line cut off the part goes with it,
    and so does a mesh size for the part -- it describes nothing else.
    """
    gone = set(keys)
    payload = project.model_dump()
    payload["custom_parts"] = [p for p in payload["custom_parts"] if p["key"] not in gone]
    return _edited_out_of_stages(project, payload, from_stages,
                                 "cannot delete a part that a stage still uses")


def without_custom_part(project: Project, key: str, *, from_stages: bool = False) -> Project:
    """`project` minus the one custom part `key`, which has to be there."""
    if not any(p.key == key for p in project.custom_parts):
        raise UnknownPart(f"no custom part with key {key!r}")
    return without_custom_parts(project, [key], from_stages=from_stages)


IntersectionPlan = list[tuple[dict, str]]
"""What intersecting two soil surfaces builds (`intersection_plan`): each piece's creation
recipe, and the key of the surface whose stages, water and mesh size a new piece takes."""


def _soil_surface(project: Project, key: str) -> tuple[CustomPart, tuple]:
    """The custom part `key`, which has to be a soil surface: an outline swept along z with
    a material (`CustomPart.section_outline`), and its section."""
    part = next((p for p in project.custom_parts if p.key == key), None)
    if part is None:
        raise UnknownPart(f"no custom part with key {key!r}")
    section = part.section_outline()
    if section is None:
        raise EditRefused(f"{part.label!r} is not a soil surface: only a drawn outline with "
                          "a material can be intersected")
    return part, section


def intersection_plan(project: Project, key: str, other: str) -> IntersectionPlan:
    """What intersecting the soil surface `key` with the soil surface `other` makes: the
    pieces of each outside the other, and the pieces where they overlap, which take `key`'s
    material. Viewport right-click > Intersect with, and `kratos-cli surface intersect`.

    Each surface keeps its key, its name and its material for its first piece of its own,
    so what names it -- a stage, its water, its mesh size -- still finds it; every other
    piece is a new part. Where one surface lies wholly inside the other, the overlap is the
    whole of the inner one and keeps the inner one's key. Refused for two surfaces that do
    not overlap, or that cover the same ground."""
    require_parametric(project, "drawn into")
    if key == other:
        raise EditRefused("a soil surface cannot be intersected with itself")
    first, (outline, z0, z1) = _soil_surface(project, key)
    second, (other_outline, w0, w1) = _soil_surface(project, other)
    if abs(z0 - w0) > 1e-9 or abs(z1 - w1) > 1e-9:
        raise EditRefused(f"{first.label!r} and {second.label!r} do not span the same "
                          "range along z, so they cannot be intersected in the section")
    a_only, both, b_only = regions.overlay(outline, other_outline)
    if not both:
        raise EditRefused(f"{first.label!r} and {second.label!r} do not overlap")
    if not a_only and not b_only:
        raise EditRefused(f"{first.label!r} and {second.label!r} cover the same ground")

    def recipe(piece: regions.Piece, label: str, material: str | None,
               replace: str | None) -> dict:
        made = {"kind": "polygon_extrude",
                "vertices": [[x, y, z0] for x, y in piece.outline],
                "extrusion": [0, 0, z1 - z0], "label": label, "material": material}
        return made | ({"replace": replace} if replace is not None else {})

    # Replacements first: a new piece built while its surface still has its old shape
    # could be refused as already occupying that space.
    kept: IntersectionPlan = []
    new: IntersectionPlan = []
    overlap = f"{first.label} & {second.label}"
    for found, part in ((a_only, first), (b_only, second)):
        for index, piece in enumerate(found):
            (kept if index == 0 else new).append(
                (recipe(piece, part.label, part.mat, part.key if index == 0 else None),
                 part.key))
    # The overlap is the whole of a surface with no piece of its own left: it stays that
    # surface, under its key.
    whole = first if not a_only else second if not b_only else None
    for index, piece in enumerate(both):
        replace = whole.key if whole is not None and index == 0 else None
        label = first.label if replace == first.key else overlap
        (kept if replace is not None else new).append(
            (recipe(piece, label, first.mat, replace), first.key))
    return kept + new


def with_intersection(project: Project, plan: IntersectionPlan,
                      built: Sequence[dict]) -> Project:
    """`project` with the pieces of `plan` (`intersection_plan`) in it, each built by gmsh
    into `built` (`core.gmsh_worker.create_job`, one per recipe, in order). A new piece is
    in every stage its surface is in, is made of what its surface is made of in each
    stage, and takes its surface's water and mesh size."""
    if len(plan) != len(built):
        raise ValueError("one built solid is needed for each piece of the plan")
    edited = project
    follows: dict[str, str] = {}
    for (recipe, source), solid in zip(plan, built):
        edited, part = with_created_part(edited, recipe, solid)
        if recipe.get("replace") is None:
            follows[part.key] = source
    if not follows:
        return edited
    payload = edited.model_dump()
    for stage in payload["stages"]:
        for field in ("activate", "deactivate"):
            stage[field] = stage[field] + [key for key, source in follows.items()
                                           if source in stage[field]]
        # And is made of what its surface is made of in each stage.
        stage["soil_material"].update({key: stage["soil_material"][source]
                                       for key, source in follows.items()
                                       if source in stage["soil_material"]})
    for table in (payload["soil_water"], payload["mesh"]["body_sizes"],
                  payload["mesh"]["size_bands"]):
        table.update({key: table[source] for key, source in follows.items()
                      if source in table})
    return _edited(edited, payload)


def edit_notes(before: Project, after: Project) -> list[str]:
    """What to tell the user about an edit besides that it was done: the mesh sizes it took
    away (`removed_sizes`), each soil name it gave a number (`_numbered_names`), and each
    line it made or moved that splits no soil. kratos-cli prints these after its answer
    and the GUI shows them in its Session log."""
    was = {line.id: line for line in before.lines}
    idle = after.idle_lines()
    return removed_sizes(before, after) + _numbered_names(before, after) + [
        f"Line {line.name!r} splits no soil: a line has to cross a soil layer or a soil "
        f"{'surface' if after.dimension == 2 else 'volume'} from one edge to another."
        for line in after.lines if line.id in idle and was.get(line.id) != line]


# ── Meshing ─────────────────────────────────────────────────────────────────

def unknown_mesh_keys(project: Project, settings: MeshRequest) -> list[str]:
    """The bodies `settings` names -- to mesh, or to size -- that this project does not
    have, sorted. Empty when every one is the project's own."""
    meshed = project.expand_body_keys(list(settings.volume_keys or []))
    sized = project.expand_body_keys(list(settings.body_sizes))
    return sorted((set(meshed) - set(project.part_keys()))
                  | (set(sized) - set(project.mesh_size_keys())))


def nothing_to_mesh(project: Project) -> str | None:
    """Why `project` would mesh to nothing, or None: a model with no soil body and no
    solid of its own has nothing for gmsh to fill, and its deck would hold no nodes.

    One rule for every way in -- `POST /api/calculate`, `kratos-cli check`, `mesh`,
    `export` and `calculate`, and the GUI's Calculate button, which applies the same
    test to the project it was sent (`App.Calculate.state`). Each adds its own hint on
    what to do about it, because the fix is a different command in each place.
    """
    if project.soil_bodies() or project.custom_parts:
        return None
    return "the model has nothing to mesh: no soil layer and no solid."


def require_parametric(project: Project, what: str) -> None:
    """Refuse to mesh or export a project that is a deck already (`core.kratos.external_deck`).

    Everything but its deck is the empty site the schema requires, so going ahead would
    mesh nothing and answer as though that were the model.
    """
    if project.deck is not None:
        raise DeckReadOnly(
            f"{project.name} is a Kratos deck ({project.deck.parameters} in "
            f"{project.deck.directory}), so it is not {what} here: its mesh is the "
            f"deck's own. Calculate runs it as it is.")


# ── Any field, by path ──────────────────────────────────────────────────────
#
# What the command line's `get`, `set`, `add` and `remove` reach every field with, so a
# field nobody wrote a command for is still one command away. A path is the project's
# JSON as the GUI saves it, walked by field name: `mesh.element_size`. A record in a list
# is picked in brackets by its `id` -- `key` for a custom part -- so the path still names
# the same record after the list is reordered: `layers[L2].mat`. A list without ids takes
# an index from 0, `mesh.refinements[0].size`, and a mapping takes its key either way:
# `materials[m1].variables[YOUNG_MODULUS]` or `materials[m1].variables.YOUNG_MODULUS`.

DEDICATED = {
    "dimension": ("dimension", "switching it translates the loads, walls and soil laws "
                               "with it"),
    "section_offset": ("dimension", "the section moves with the dimension"),
    "unit_system": ("units", "switching it converts every value in the project"),
    "deck": (None, "it is what a deck case opens with, and its files are what is "
                   "calculated"),
}
"""The fields with an edit of their own (`set_dimension`, `set_units`): set bare, the rest
of the model would be left in the old dimension or the old units. Each with the command
that makes the edit, and why."""

_TOKEN = re.compile(r"\[([^\[\]]*)\]|(?:^|\.)([^.\[\]]+)")


def value_at(project: Project, path: str) -> object:
    """The value at `path`, as the project's JSON has it; the whole project for ""."""
    payload = project.model_dump(mode="json")
    if not path:
        return payload
    parent, key, _, _ = _locate(payload, path)
    return parent[key]


def with_value(project: Project, path: str, value: object) -> Project:
    """`project` with `value` at `path`. A mapping takes a new key this way; a model's
    field it does not have is refused by the schema, by name."""
    payload = project.model_dump(mode="json")
    parent, key, _, tokens = _locate(payload, path, may_create=True)
    _refuse_dedicated(tokens)
    parent[key] = value
    return _validated_edit(project, payload, tokens)


def with_added(project: Project, path: str, value: object) -> Project:
    """`project` with `value` appended to the list at `path`."""
    payload = project.model_dump(mode="json")
    parent, key, where, tokens = _locate(payload, path)
    _refuse_dedicated(tokens)
    if not isinstance(parent[key], list):
        raise PathError(f"{where} is not a list, so nothing can be added to it; set it "
                        "instead.")
    parent[key].append(value)
    return _validated_edit(project, payload, tokens)


def without_value(project: Project, path: str) -> Project:
    """`project` without the record or the mapping key at `path`.

    A custom part goes the way `without_custom_part` takes it -- refused while a stage
    uses it, its mesh size with it -- rather than simply being dropped from the list.
    """
    payload = project.model_dump(mode="json")
    parent, key, _, tokens = _locate(payload, path)
    _refuse_dedicated(tokens)
    if tokens[0][1] == "custom_parts" and len(tokens) == 2:
        return without_custom_part(project, parent[key]["key"])
    del parent[key]
    return _validated_edit(project, payload, tokens)


def _validated_edit(project: Project, payload: dict, tokens: list[tuple[str, str]]) -> Project:
    """The edited payload as a project. An edit inside the stages is one of the stages,
    so it has to linearise as well, and a deck's are not edited at all. The height of the
    domain and of the layer stack is one edit, whichever of the two the path names."""
    if tokens[0][1] == "stages":
        return replace_stages(project, StagesUpdate(stages=payload["stages"]))
    if tokens[0][1] == "layers":
        _domain_from_layers(payload)
        _parts_take_their_layers_material(project, payload)
    elif tokens[0][1] == "domain":
        _layers_from_domain(payload)
    return _edited(project, payload)


def _refuse_dedicated(tokens: list[tuple[str, str]]) -> None:
    field = tokens[0][1]
    if field in DEDICATED:
        command, why = DEDICATED[field]
        instead = (f"Use the `{command}` command." if command
                   else "Open the deck instead.")
        raise EditRefused(f"`{field}` is not set by path: {why}. {instead}")


def _tokens(path: str) -> list[tuple[str, str]]:
    """`path` as `("field", name)` and `("select", id)` steps, in order."""
    tokens, at = [], 0
    while at < len(path):
        match = _TOKEN.match(path, at)
        if not match:
            raise PathError(f"{path!r} is not a path. Name fields with dots and pick a "
                            "record by its id in brackets, e.g. layers[L1].mat.")
        tokens.append(("select", match[1]) if match[1] is not None else ("field", match[2]))
        at = match.end()
    if not tokens:
        raise PathError("give a path, e.g. mesh.element_size")
    if tokens[0] == ("field", "phases"):
        # The field's name before it took Kratos' word; a script that still says it works.
        tokens[0] = ("field", "stages")
    return tokens


def _locate(payload: dict, path: str, *, may_create: bool = False):
    """The container the last step of `path` is in, the key or index it is under there,
    the path as text, and the steps. With `may_create`, the last step may be a key the
    mapping does not have yet."""
    tokens = _tokens(path)
    node, where = payload, ""
    for token in tokens[:-1]:
        key = _step(node, token, where)
        where = _joined(where, token)
        node = node[key]
    last = tokens[-1]
    if may_create and isinstance(node, dict) and last[1] not in node:
        key = last[1]
    else:
        key = _step(node, last, where)
    return node, key, _joined(where, last), tokens


def _step(node: object, token: tuple[str, str], where: str) -> str | int:
    kind, name = token
    if isinstance(node, dict):
        if name in node:
            return name
        raise PathError(f"{where or 'the project'} has no field {name!r}"
                        + _listing(list(node)))
    if isinstance(node, list):
        if kind == "field":
            example = _names(node)[0] if node else "id"
            raise PathError(f"{where} is a list: pick an entry by its id in brackets, "
                            f"e.g. {where}[{example}], or by its place from 0.")
        for index, item in enumerate(node):
            if isinstance(item, dict) and name in (item.get("id"), item.get("key")):
                return index
        if re.fullmatch(r"-?\d+", name) and -len(node) <= int(name) < len(node):
            return int(name) % len(node)
        raise PathError(f"{where} has no entry {name!r}"
                        + (_listing(_names(node)) if node else "; it is empty"))
    raise PathError(f"{where} is {json.dumps(node)}, which has no fields")


def _names(records: list) -> list[str]:
    return [str(item.get("id", item.get("key", index))) if isinstance(item, dict)
            else str(index) for index, item in enumerate(records)]


def _listing(names: list[str]) -> str:
    return "; it has: " + ", ".join(names) if names else ""


def _joined(where: str, token: tuple[str, str]) -> str:
    kind, name = token
    if kind == "select":
        return f"{where}[{name}]"
    return f"{where}.{name}" if where else name


# ── The ground: domain, layers, materials ──────────────────────────────────
#
# The edits the GUI's soil layers dialog makes in the browser
# (frontend/js/soil-layers-dialog.js), so the command line makes them the same way: a
# moved level moves its neighbour's, a deleted layer's neighbour closes the gap, and an
# edit that would cross a neighbour is refused rather than made.
#
# The domain's height is the layer stack's: its top is the top of the first layer (the
# ground level, NAP +1.7 m or 0 m as the user has it) and its bottom the bottom of the
# last. A layer edit moves the domain, and `domain --y` moves the stack. A project with
# no layers keeps the height its domain was given.

class UnknownRecord(EditRefused):
    """An edit names a layer or material the project does not have."""


def _domain_from_layers(payload: dict) -> None:
    """The domain's top and bottom, set to the layer stack's in `payload`."""
    layers = payload["layers"]
    if not layers:
        return
    top, bottom = layers[0]["top"], layers[-1]["bottom"]
    if not top > bottom:
        raise EditRefused(f"The layers have no height: the top of the first layer ({top:g}) "
                          f"must be above the bottom of the last ({bottom:g}).")
    payload["domain"]["y_top"], payload["domain"]["y_bottom"] = top, bottom


def _layers_from_domain(payload: dict) -> None:
    """The top of the first layer and the bottom of the last, moved to the domain's
    top and bottom in `payload`; refused when one would cross the layer's other face."""
    layers, domain = payload["layers"], payload["domain"]
    if not layers:
        return
    first, last = layers[0], layers[-1]
    if domain["y_top"] < first["bottom"]:
        raise EditRefused(f"The top {domain['y_top']:g} is below the bottom of the first "
                          f"layer, {first['id']} ({first['bottom']:g}).")
    if domain["y_bottom"] > last["top"]:
        raise EditRefused(f"The bottom {domain['y_bottom']:g} is above the top of the last "
                          f"layer, {last['id']} ({last['top']:g}).")
    first["top"], last["bottom"] = domain["y_top"], domain["y_bottom"]


def set_domain(project: Project, *, x: tuple[float, float] | None = None,
               y: tuple[float, float] | None = None,
               z: tuple[float, float] | None = None) -> tuple[Project, list[str]]:
    """The model's extents, on the axes given: `x` and `z` as (from, to), `y` as
    (bottom, top). A new `y` moves the top of the first layer and the bottom of the last
    with it. A section cut outside the new extents is moved to their middle, and the
    notes say so."""
    payload = project.model_dump()
    domain = payload["domain"]
    if x is not None:
        domain["x0"], domain["x1"] = x
    if y is not None:
        domain["y_bottom"], domain["y_top"] = y
        _layers_from_domain(payload)
    if z is not None:
        domain["z0"], domain["z1"] = z
    notes: list[str] = []
    offset = project.section_offset
    if offset is not None and not domain["z0"] < offset < domain["z1"]:
        payload["section_offset"] = None
        if project.dimension == 2:
            notes.append(f"The section at z = {offset:g} is outside the new domain, so it "
                         f"is cut through its middle, at z = "
                         f"{(domain['z0'] + domain['z1']) / 2:g}.")
    return _edited(project, payload), notes


def add_layer(project: Project, id: str, material: str, *, name: str | None = None,
              bottom: float | None = None, thickness: float | None = None) -> Project:
    """A layer under the stack (`drafts.layer`): from the last layer's bottom -- the
    ground, for the first -- down to `bottom`, or `thickness` below that."""
    _refuse_taken(id, [layer.id for layer in project.layers], "layer")
    new = drafts.layer(project, id, material, name=name, bottom=bottom, thickness=thickness)
    payload = project.model_dump()
    payload["layers"].append(new.model_dump())
    _domain_from_layers(payload)
    return _edited(project, payload)


def update_layer(project: Project, id: str, *, material: str | None = None,
                 name: str | None = None, top: float | None = None,
                 bottom: float | None = None) -> Project:
    """The layer `id` with a new material, name, top or bottom.

    A moved level moves the neighbour's with it: a top is the bottom of the layer above,
    a bottom the top of the layer below. A level that would cross a neighbour's other
    face is refused, as the soil layers dialog refuses it.
    """
    index = _index(project.layers, id, "layer")
    payload = project.model_dump()
    layers = payload["layers"]
    layer = layers[index]
    if material is not None:
        layer["mat"] = material
    if name is not None:
        layer["name"] = name
    if top is not None:
        if top < layer["bottom"]:
            raise EditRefused(f"{id}: the top must be at or above its bottom "
                              f"({layer['bottom']:g}).")
        if index > 0 and top > layers[index - 1]["top"]:
            raise EditRefused(f"{id}: the top cannot rise above the top of the layer "
                              f"above ({layers[index - 1]['top']:g}).")
        layer["top"] = top
        if index > 0:
            layers[index - 1]["bottom"] = top
    if bottom is not None:
        if bottom > layer["top"]:
            raise EditRefused(f"{id}: the bottom must be at or below its top "
                              f"({layer['top']:g}).")
        if index < len(layers) - 1 and bottom < layers[index + 1]["bottom"]:
            raise EditRefused(f"{id}: the bottom cannot drop below the bottom of the "
                              f"layer below ({layers[index + 1]['bottom']:g}).")
        layer["bottom"] = bottom
        if index < len(layers) - 1:
            layers[index + 1]["top"] = bottom
    _domain_from_layers(payload)
    _parts_take_their_layers_material(project, payload)
    return _edited(project, payload)


def split_layer(project: Project, id: str, new_id: str | None = None) -> Project:
    """The soil layers dialog's Insert: the layer `id` halved, the lower half a new layer
    of the same material."""
    index = _index(project.layers, id, "layer")
    taken = [layer.id for layer in project.layers]
    new_id = new_id if new_id is not None else drafts.free_id(taken, "L")
    _refuse_taken(new_id, taken, "layer")
    payload = project.model_dump()
    upper = payload["layers"][index]
    middle = (upper["top"] + upper["bottom"]) / 2
    lower = {"id": new_id, "name": new_id, "mat": upper["mat"], "top": middle,
             "bottom": upper["bottom"]}
    upper["bottom"] = middle
    payload["layers"].insert(index + 1, lower)
    return _edited(project, payload)


def remove_layer(project: Project, id: str, *, from_stages: bool = False) -> Project:
    """The project without layer `id`, the gap closed by the layer above -- or, for the
    top layer, by the one below -- as the soil layers dialog's Delete closes it.

    A layer a stage switches, or a part of it, is refused, or with `from_stages` taken
    out of those stages too (`_edited_out_of_stages`). So is a part of the layer that
    closes the gap, which the longer layer can join to the soil next to it."""
    index = _index(project.layers, id, "layer")
    payload = project.model_dump()
    layers = payload["layers"]
    removed = layers.pop(index)
    if index > 0:
        layers[index - 1]["bottom"] = removed["bottom"]
    elif layers:
        layers[0]["top"] = removed["top"]
    _domain_from_layers(payload)
    return _edited_out_of_stages(project, payload, from_stages,
                                 "cannot remove a layer a stage still uses")


def add_material(project: Project, material) -> Project:
    """`project` with the new soil `material` (`drafts.soil` makes one)."""
    _refuse_taken(material.id, [m.id for m in project.materials], "material")
    payload = project.model_dump()
    payload["materials"].append(material.model_dump())
    return _edited(project, payload)


def update_material(project: Project, id: str, *, name: str | None = None,
                    color: str | None = None, law: str | None = None,
                    model: str | None = None, variables: dict | None = None,
                    unset: Sequence[str] = (), notes: list[str] | None = None,
                    r_inter: float | None = None) -> Project:
    """The material `id` with the fields and variables given; `unset` names variables to
    leave out, so the export derives them where it can. `r_inter` is the factor an
    interface puts on this soil's strength.

    `model` makes it that soil model (`core/model/soil_models.py`): its law in the
    project's dimension. What the soil then lists and lacks gets the model's default, as
    the material window fills it (`soil_models.fill_choice`), and `notes` says which: a
    soil still being filled in by hand, as `material add` makes one, gets no number its
    law must have."""
    if model is not None and law is not None:
        raise EditRefused("give a soil model or a law, not both")
    if model is not None:
        try:
            law = soil_models.law(model, project.dimension)
        except ValueError as failure:
            raise EditRefused(str(failure)) from None
    payload = project.model_dump()
    record = payload["materials"][_index(project.materials, id, "material")]
    before_law, before = record["constitutive_law"], dict(record["variables"])
    for field, value in (("name", name), ("color", color), ("constitutive_law", law),
                         ("r_inter", r_inter)):
        if value is not None:
            record[field] = value
    if law is not None:
        # As the window's Soil model list: what the model does not read is left out.
        for variable in soil_models.unread(law, record["variables"]):
            del record["variables"][variable]
    record["variables"].update(variables or {})
    for variable in unset:
        if variable not in record["variables"]:
            raise EditRefused(f"{id} has no variable {variable}; it has: "
                              + ", ".join(record["variables"]))
        del record["variables"][variable]
    filled = soil_models.fill_choice(before_law, before, record["constitutive_law"],
                                     record["variables"], project.unit_system,
                                     flow=drafts.reads_flow(project), skip=tuple(unset))
    note = soil_models.filled_note(soil_models.model_of(record["constitutive_law"]), filled)
    if note and notes is not None:
        notes.append(note)
    undrained = soil_models.undrained_note((variables or {}).get("GEO_DRAINAGE_TYPE"))
    if undrained and notes is not None:
        notes.append(undrained)
    unused = soil_models.unused_flow_note(record["constitutive_law"],
                                          soil_models.project_drainage(record["variables"]),
                                          variables or {}, flow=drafts.reads_flow(project))
    if unused and notes is not None:
        notes.append(unused)
    return _edited(project, payload)


def remove_material(project: Project, id: str) -> Project:
    """The project without material `id`. A material a layer or a part still uses is
    refused by validation, naming it."""
    at = _index(project.materials, id, "material")
    payload = project.model_dump()
    del payload["materials"][at]
    return _edited(project, payload)


# ── Lines and the soil bodies they make ─────────────────────────────────────

def replace_lines(project: Project, update: LinesUpdate) -> Project:
    """The lines, as one list. The project's validation works out the bodies they make,
    and refuses an edit that takes away a body a stage or a condition still names."""
    payload = project.model_dump()
    payload["lines"] = [line.model_dump() for line in update.lines]
    if update.stages is not None:
        _stages_of_a_deck_are_read_only(project)
        payload["stages"] = [stage.model_dump() for stage in update.stages]
    return _edited(project, payload)


def add_line(project: Project, line: Line) -> Project:
    _refuse_taken(line.id, [each.id for each in project.lines], "line")
    return replace_lines(project, LinesUpdate(lines=[*project.lines, line]))


def update_line(project: Project, id: str, **fields) -> Project:
    """The line `id` with `fields` (`name`, `points`) changed."""
    at = _index(project.lines, id, "line")
    lines = list(project.lines)
    lines[at] = Line.model_validate(lines[at].model_dump() | fields)
    return replace_lines(project, LinesUpdate(lines=lines))


def remove_line(project: Project, id: str, *, from_stages: bool = False) -> Project:
    """The project without the line `id`. The soil bodies it cut join up again, so a body
    a stage switches is refused, or with `from_stages` taken out of those stages too
    (`_edited_out_of_stages`). A body deleted before stays deleted (`_keep_voids`)."""
    _index(project.lines, id, "line")
    payload = project.model_dump()
    payload["lines"] = [line for line in payload["lines"] if line["id"] != id]
    return _edited_out_of_stages(project, payload, from_stages,
                                 "cannot remove a line that cuts off a part a stage uses")


def update_body(project: Project, key: str, **fields) -> Project:
    """The soil body `key` with its `name` or its `material` changed; `material=None` gives
    it its layer's or soil surface's material as it is now. A body that is a whole layer
    is that layer's to change, and a whole soil surface is a custom part."""
    payload = project.model_dump()
    for record, body in zip(project.bodies, payload.get("bodies", [])):
        if record.key == key and not record.removed:
            if "name" in fields:
                body["name"] = fields["name"]
            if "material" in fields:
                body["mat"] = fields["material"]
            return _edited(project, payload)
    if any(f"soil_{layer.id}" == key for layer in project.layers):
        raise UnknownPart(f"{key} is a whole layer, not a part cut off by a line: change it "
                          "as a layer")
    if any(part.key == key for part in project.custom_parts):
        noun, command = (("soil surface", "surface set") if project.dimension == 2
                         else ("soil volume", "volume"))
        raise UnknownPart(f"{key} is a whole {noun}, not a part cut off by a line: change it "
                          f"with `{command}`")
    raise UnknownPart(f"no soil body with key {key!r}")


def remove_body(project: Project, key: str) -> Project:
    """The project without the soil body `key`, one piece a line or a sheet pile cut off:
    the soil there becomes a void, and the rest of its layer or soil surface stays
    (`SoilBody.removed`).

    The stages stop naming it, as it is no soil any more: a stage names it because it named
    its layer before the cut. A boundary condition on it is refused, not dropped, as the
    condition is the user's own choice. The last piece left is the whole layer or soil
    surface, which is deleted as that."""
    payload = project.model_dump()
    at = next((index for index, record in enumerate(project.bodies)
               if record.key == key and not record.removed), None)
    if at is None:
        return update_body(project, key)     # its refusal: a whole layer, or no such body
    owner = project.bodies[at].owner_key
    if [each for each, *_ in project.soil_bodies() if each.partition("__")[0] == owner] \
            == [key]:
        raise EditRefused(f"{key} is the last part of {owner}: delete the whole layer or "
                          "soil surface instead")
    users = sorted(condition.id for condition in project.boundary_conditions
                   if condition.on == "part" and condition.part == key)
    if users:
        raise EditRefused(f"cannot delete {key}: boundary condition {', '.join(users)} is "
                          "on it; delete that condition first")
    payload["bodies"][at]["removed"] = True
    for stage in payload["stages"]:
        stage["activate"] = [each for each in stage["activate"] if each != key]
        stage["deactivate"] = [each for each in stage["deactivate"] if each != key]
    return _edited(project, payload)


def assign_part_material(project: Project, key: str, material: str) -> Project:
    """The custom part `key` made soil of `material`: it takes the material's colour and
    is meshed as a soil body, as a part drawn with a material is."""
    if not any(p.key == key for p in project.custom_parts):
        raise UnknownPart(f"no custom part with key {key!r}")
    if not any(m.id == material for m in project.materials):
        raise EditRefused(f"Unknown material {material!r}")
    payload = project.model_dump()
    for part in payload["custom_parts"]:
        if part["key"] == key:
            part["mat"], part["color"] = material, project.material(material).color
    _parts_take_their_layers_material(project, payload)
    return _edited(project, payload)


def _index(records: list, id: str, what: str) -> int:
    for index, record in enumerate(records):
        if record.id == id:
            return index
    names = ", ".join(record.id for record in records) or "none"
    raise UnknownRecord(f"there is no {what} {id!r}; there are: {names}")


def _refuse_taken(id: str, taken: list[str], what: str) -> None:
    if id in taken:
        raise EditRefused(f"there is already a {what} {id!r}; give another id.")


# ── Structures, one at a time ───────────────────────────────────────────────
#
# What the Structure mode's tools save one record at a time through
# `PATCH /api/project/structures` (`replace_structures` above): a sheet pile, wall or
# member, an anchor, an interface, a normal load or a load, each with the section it is
# built with when the project has none by that id yet (`drafts.section_for`). The
# collections share one namespace with the soil bodies -- the keys a stage switches --
# so an id is refused that any part already has.

STRUCTURES = ("beams", "anchors", "interfaces", "normal_loads", "loads")
"""The project lists a structure is kept in."""

RESERVED = {"excavation", "wall", "struts", "anchors", "piles", "water", "wells"}
"""The keys of the demo's own pit furniture, which no structure may take
(`Project._cross_references`)."""


def _collection(record) -> str:
    kind = getattr(record, "kind", None)
    for field, kinds in (("beams", ("beam", "panel", "member")),
                         ("anchors", ("anchor", "anchor3d")), ("interfaces", ("interface",)),
                         ("normal_loads", ("normal",)),
                         ("loads", ("point", "line", "surface"))):
        if kind in kinds:
            return field
    raise EditRefused(f"{type(record).__name__} is not a structure")


def find_structure(project: Project, id: str):
    """The structure `id` -- sheet pile, wall, member, anchor, interface or load."""
    for field in STRUCTURES:
        for record in getattr(project, field):
            if record.id == id:
                return record
    names = [r.id for field in STRUCTURES for r in getattr(project, field)]
    raise UnknownRecord(f"there is no structure {id!r}; there are: "
                        + (", ".join(names) or "none"))


def add_structure(project: Project, record, section=None) -> Project:
    """`project` with the structure `record`, and with `section` -- the default one it
    brings, `drafts.section_for` -- added to its library."""
    taken = set(project.part_keys()) | set(project.stageable_keys())
    taken |= {r.id for field in STRUCTURES for r in getattr(project, field)} | RESERVED
    if record.id in taken:
        raise EditRefused(f"there is already a part {record.id!r}; give another id. A "
                          "stage names a part by its id, so no two parts share one.")
    payload = project.model_dump()
    if section is not None:
        kind = drafts.section_kind(record)
        if kind is None:
            raise EditRefused(f"{record.id!r} is built with no section")
        field = drafts.SECTION_FIELDS[kind]
        _refuse_taken(section.id, [s["id"] for s in payload[field]], "section")
        payload[field].append(section.model_dump())
    payload[_collection(record)].append(record.model_dump())
    return _edited(project, payload)


def update_structure(project: Project, id: str, **fields) -> Project:
    """The structure `id` with the fields given, by their schema names."""
    field = _collection(find_structure(project, id))
    payload = project.model_dump()
    record = next(r for r in payload[field] if r["id"] == id)
    record.update(fields)
    return _edited(project, payload)


def remove_structure(project: Project, id: str, *, from_stages: bool = False) -> Project:
    """The project without the structure `id`, and without its mesh size. What only it
    holds goes with it (`carried_by`): an interface that follows a pile, and a point load
    above the ground on it. An anchor on it stays, as an anchor needs no structure: its
    head is a node of the soil then.

    Refused while a stage names it or what goes with it, unless `from_stages` takes them
    out of those stages too -- which stages should lose a part is a modelling decision
    (`_edited_out_of_stages`). So is a pile whose soil pieces join up without it.
    """
    record = find_structure(project, id)
    payload = project.model_dump()
    field = _collection(record)
    payload[field] = [r for r in payload[field] if r["id"] != id]
    carried = {r.id for r in carried_by(project, id)}
    for each in ("interfaces", "loads"):
        payload[each] = [r for r in payload[each] if r["id"] not in carried]
    return _edited_out_of_stages(project, payload, from_stages,
                                 "cannot remove a structure a stage still uses")


def carried_by(project: Project, id: str) -> list:
    """What goes when the structure `id` goes, as only it holds it: for a pile, the
    interfaces that follow it and the point loads above the ground on it."""
    record = find_structure(project, id)
    if _collection(record) != "beams":
        return []
    return ([i for i in project.interfaces if i.structure == id]
            + [load for load in project.loads if _stands_on(load, record, project)])


def _stands_on(load, structure, project: Project) -> bool:
    """Whether `load` is a point load above the ground that only `structure` holds up:
    off the model, on the pile (the test `Project` holds it to)."""
    points = getattr(structure, "points", None)
    if load.kind != "point" or points is None or len(points[0]) != 2:
        return False
    extent = project.extent()
    inside = (extent.x0 <= load.x <= extent.x1
              and extent.y_bottom <= load.y <= extent.y_top)
    return not inside and point_on_polyline((load.x, load.y), points)


def find_section(project: Project, id: str, kind: str | None = None) -> tuple[str, object]:
    """The section `id` and its kind, which `kind` names when two libraries share the id."""
    kinds = [k for k, field in drafts.SECTION_FIELDS.items()
             if (kind is None or k == kind) and any(s.id == id for s in getattr(project, field))]
    if not kinds:
        where = f"{kind} section" if kind else "section"
        names = [s.id for k, field in drafts.SECTION_FIELDS.items()
                 if kind is None or k == kind for s in getattr(project, field)]
        raise UnknownRecord(f"there is no {where} {id!r}; there are: "
                            + (", ".join(names) or "none"))
    if len(kinds) > 1:
        raise EditRefused(f"{id} is both a {' and an '.join(kinds)} section; say which "
                          "with its kind")
    field = drafts.SECTION_FIELDS[kinds[0]]
    return kinds[0], next(s for s in getattr(project, field) if s.id == id)


def add_section(project: Project, kind: str, section) -> Project:
    """`project` with the new `kind` section `section` (`drafts.section` makes one)."""
    field = drafts.SECTION_FIELDS[kind]
    _refuse_taken(section.id, [s.id for s in getattr(project, field)], f"{kind} section")
    payload = project.model_dump()
    payload[field].append(section.model_dump())
    return _edited(project, payload)


def update_section(project: Project, id: str, *, kind: str | None = None,
                   variables: dict | None = None, unset: Sequence[str] = (),
                   notes: list[str] | None = None, **fields) -> Project:
    """The section `id` with the fields given by their schema names, the variables
    given, and without the variables `unset` names.

    An interface section given a Coulomb law, or a linear elastic soil, that has no
    strength to give gets one of its own, as the GUI's contact editor gives it
    (`own_strength_if_needed`); `notes` is told so."""
    field = drafts.SECTION_FIELDS[find_section(project, id, kind)[0]]
    payload = project.model_dump()
    record = next(s for s in payload[field] if s["id"] == id)
    record.update(fields)
    record["variables"].update(variables or {})
    for variable in unset:
        if variable not in record["variables"]:
            raise EditRefused(f"{id} has no variable {variable}; it has: "
                              + (", ".join(record["variables"]) or "none"))
        del record["variables"][variable]
    project = _edited(project, payload)
    if field == "interface_sections" and {"constitutive_law", "material"} & set(fields):
        project = own_strength_if_needed(project, id, notes)
    return project


def own_strength_if_needed(project: Project, id: str,
                           notes: list[str] | None = None) -> Project:
    """`project` with the interface section `id` given a strength of its own when it is
    a Coulomb contact against a linear elastic soil it names, which has none to give
    (`materials.no_strength`) -- the GUI's `ownStrengthIfNeeded`, said in its words
    into `notes`. Its two numbers are then the user's to set."""
    section = next(s for s in project.interface_sections if s.id == id)
    soil = next((m for m in project.materials if m.id == section.material), None)
    why = materials.no_strength(section, soil)
    if why is None:
        return project
    payload = project.model_dump()
    record = next(s for s in payload["interface_sections"] if s["id"] == id)
    record["variables"] = materials.own_strength(section, soil, project.unit_system)
    if notes is not None:
        notes.append(f"{why}: the contact has a strength of its own now. Set its "
                     "GEO_COHESION and GEO_FRICTION_ANGLE.")
    return _edited(project, payload)


def remove_section(project: Project, id: str, kind: str | None = None) -> Project:
    """The project without the section `id`, refused while a structure is built with it."""
    kind, _ = find_section(project, id, kind)
    users = [r.id for field in STRUCTURES for r in getattr(project, field)
             if drafts.section_kind(r) == kind and r.section == id]
    if users:
        raise EditRefused(f"the {kind} section {id} is used by {', '.join(users)}; give "
                          "them another section first")
    payload = project.model_dump()
    field = drafts.SECTION_FIELDS[kind]
    payload[field] = [s for s in payload[field] if s["id"] != id]
    return _edited(project, payload)


# ── Boundary conditions ─────────────────────────────────────────────────────
#
# What `kratos-cli boundary` and the GUI's boundary conditions dialog edit. A condition
# on a line or a point is a gmsh physical group named by its id, so an id is refused
# that any part or structure already has, as for a structure.

def _refuse_staged_conditions(project: Project, kept: set[str]) -> None:
    """Refuse to remove a water pressure condition a stage still switches: which stages
    should lose it is a modelling decision, as for a structure (`remove_structure`)."""
    gone = {c.id for c in project.boundary_conditions if c.id not in kept}
    users = [(stage.id, sorted(gone & set(stage.activate + stage.deactivate)))
             for stage in project.stages]
    users = [(stage, named) for stage, named in users if named]
    if users:
        listed = "; ".join(f"stage {stage!r} names {', '.join(named)}"
                           for stage, named in users)
        raise EditRefused(f"cannot remove a condition that a stage still switches "
                          f"({listed}); take it out of those stages first")


def replace_conditions(project: Project, update: ConditionsUpdate) -> Project:
    """The boundary conditions, as one list: what `PATCH /api/project/conditions`
    sends. Left out, they stay."""
    payload = project.model_dump()
    if update.stages is not None:
        _stages_of_a_deck_are_read_only(project)
        payload["stages"] = [stage.model_dump() for stage in update.stages]
    if update.boundary_conditions is not None:
        # Against the stages as they will be: the same request may take it out of them.
        staged = (project if update.stages is None
                  else project.model_copy(update={"stages": update.stages}))
        _refuse_staged_conditions(staged, {c.id for c in update.boundary_conditions})
        payload["boundary_conditions"] = [c.model_dump()
                                          for c in update.boundary_conditions]
    if update.gravity_acceleration is not None:
        payload["gravity_acceleration"] = update.gravity_acceleration
    if update.soil_water is not None:
        payload["soil_water"] = dict(update.soil_water)
    edited = _edited(project, payload)
    if update.stages is not None:
        stages.linearise(edited)
        stages.check_settings(edited)
    if update.soil_water is not None:
        # The entries this request asks for: one the project kept from before -- a soil
        # on a line since made the phreatic line -- is not asked for again.
        _refuse_unknown_soil_water(edited, {
            soil: water for soil, water in update.soil_water.items()
            if project.soil_water.get(soil) != water})
    return edited


def _refuse_unknown_soil_water(edited: Project, asked: dict[str, str],
                               back: bool = False) -> None:
    """Refuse a soil's water that names no soil or no water line: the project lets go of
    one whose soil or line an edit took away (`Project.soil_water`), but one asked for
    by name is a mistake to say. `back` allows `PHREATIC`, which a stage says for the
    phreatic line again (`Stage.soil_water`)."""
    soils = edited.soil_part_keys()
    lines = [line.id for line in edited.water_lines()]
    phreatic = {line.id for line in edited.phreatic_lines()}
    for soil, water in asked.items():
        if soil not in soils:
            raise EditRefused(f"{soil!r} is not a soil of this project; the soils are "
                              + (", ".join(soils) or "none"))
        if water in phreatic and not back:
            raise EditRefused(
                f"{water!r} is not a head line: it is the phreatic line, which a soil "
                "takes when it names none. A stage that makes another line its phreatic "
                "line may give the soil this one there (stages soil-water).")
        if water not in SOIL_WATERS and water not in lines and not (back
                                                                    and water == PHREATIC):
            raise EditRefused(
                f"{water!r} is not a head line: a soil takes the phreatic line, a water "
                "line as its head line (" + (", ".join(lines) or "there is none") + "), "
                f"{INTERPOLATE!r}, or {DRY!r}")


def make_phreatic(project: Project, line: str) -> Project:
    """`project` with the water line `line` its phreatic line as built -- every stage's
    that names none (`Stage.phreatic_line`) -- and every other water line a head line, for
    the soils that take it: the Flow conditions tab's "Make phreatic line"."""
    lines = {each.id for each in project.water_lines()}
    if line not in lines:
        raise EditRefused(f"{line!r} is not a water line: the water lines are "
                          + (", ".join(sorted(lines)) or "none")
                          + " -- a phreatic or head line on the whole soil or drawn")
    payload = project.model_dump()
    for record in payload["boundary_conditions"]:
        if record["id"] in lines:
            record["fluid_pressure_type"] = ("Phreatic_Multi_Line" if record["id"] == line
                                             else "Head_Line")
    return _edited(project, payload)


def set_stage_phreatic(project: Project, stage: str, line: str | None) -> Project:
    """The water line `line` the phreatic line from stage `stage` on (None: the stage
    before's), as the Staged construction tab's "Phreatic line from" sets it
    (`stages.set_phreatic_line`). Switched on there if it is off."""
    _index(project.stages, stage, "stage")
    if line is not None and line not in {each.id for each in project.water_lines()}:
        raise EditRefused(f"{line!r} is not a water line: a stage's phreatic line is one "
                          "of " + (", ".join(each.id for each in project.water_lines())
                                   or "none, as there is no water line yet"))
    return replace_stages(project, StagesUpdate(
        stages=stages.set_phreatic_line(project, stage, line)))


def set_stage_soil_water(project: Project, stage: str, soil: str,
                         water: str | None) -> Project:
    """The soil `soil` taking `water` from stage `stage` on: a water line's id,
    `INTERPOLATE`, `DRY` or `PHREATIC`; None, the stage before's water again
    (`stages.set_soil_water`)."""
    _index(project.stages, stage, "stage")
    if water is not None:
        _refuse_unknown_soil_water(project, {soil: water}, back=True)
    elif soil not in project.soil_part_keys():
        _refuse_unknown_soil_water(project, {soil: PHREATIC}, back=True)
    return replace_stages(project, StagesUpdate(
        stages=stages.set_soil_water(project, stage, soil, water)))


def set_stage_soil_material(project: Project, stage: str, soil: str,
                            material: str | None) -> Project:
    """The soil `soil` made of `material` from stage `stage` on; None, of the stage
    before's material again (`stages.set_soil_material`)."""
    _index(project.stages, stage, "stage")
    soils = project.soil_part_keys()
    if soil not in soils:
        raise EditRefused(f"{soil!r} is not a soil of this project; the soils are "
                          + (", ".join(soils) or "none"))
    if material is not None:
        _index(project.materials, material, "material")
    return replace_stages(project, StagesUpdate(
        stages=stages.set_soil_material(project, stage, soil, material)))


def set_stage_section(project: Project, stage: str, structure: str,
                      section: str | None) -> Project:
    """The structure `structure` -- a sheet pile, wall panel, member, anchor or
    interface -- made of the material `section` from stage `stage` on; None, of the
    stage before's material again (`stages.set_structure_section`). The material is a
    section of the structure's own kind."""
    _index(project.stages, stage, "stage")
    structures = project.sectioned_structures()
    if structure not in structures:
        raise EditRefused(f"{structure!r} is not a structure of this project; the "
                          "structures are " + (", ".join(structures) or "none"))
    if section is not None:
        kind, library = project.section_library(structures[structure])
        if section not in {each.id for each in library}:
            raise EditRefused(
                f"there is no {kind} section {section!r} for {structure}; the {kind} "
                "sections are " + (", ".join(each.id for each in library) or "none"))
    return replace_stages(project, StagesUpdate(
        stages=stages.set_structure_section(project, stage, structure, section)))


def set_stage_prestress(project: Project, stage: str, anchor: str,
                        prestress: float | None) -> Project:
    """The anchor `anchor` with the prestress `prestress` from stage `stage` on; None,
    the stage before's prestress again (`stages.set_anchor_prestress`)."""
    _index(project.stages, stage, "stage")
    anchors = [each.id for each in project.anchors]
    if anchor not in anchors:
        raise EditRefused(f"{anchor!r} is not an anchor of this project; the anchors are "
                          + (", ".join(anchors) or "none"))
    return replace_stages(project, StagesUpdate(
        stages=stages.set_anchor_prestress(project, stage, anchor, prestress)))


def set_stage_values(project: Project, stage: str, condition: str,
                     fields: dict | None) -> Project:
    """The boundary condition or load `condition` with the values `fields` from stage
    `stage` on, over the ones the stages before give it; None, the stage before's values
    again (`stages.set_values`). Only the values a stage may change (`STAGE_VALUES`)."""
    _index(project.stages, stage, "stage")
    records = project.valued_records()
    record = records.get(condition)
    if record is None:
        raise UnknownRecord(f"there is no boundary condition or load {condition!r}; there "
                            f"are: {', '.join(records) or 'none'}")
    allowed = STAGE_VALUES.get(record.kind, ())
    stray = sorted(set(fields or {}) - set(allowed))
    if not allowed or stray:
        raise EditRefused(
            f"a stage cannot change {', '.join(stray) or 'any value'} of "
            f"{valued_noun(record)} {condition!r}"
            + (f"; it can change {', '.join(allowed)}" if allowed
               else "; switch it on or off in the stage instead"))
    return replace_stages(project, StagesUpdate(
        stages=stages.set_values(project, stage, condition, fields)))


def set_soil_water(project: Project, soil: str, water: str | None) -> Project:
    """`project` with the soil `soil` taking its water from the head line `water`, or
    `INTERPOLATE`; None gives it the phreatic line again (`Project.soil_water`)."""
    payload = project.model_dump()
    chosen = dict(payload.get("soil_water") or {})
    if water is None:
        chosen.pop(soil, None)
    else:
        chosen[soil] = water
    return replace_conditions(project, ConditionsUpdate(soil_water=chosen))


def find_condition(project: Project, id: str):
    """The boundary condition `id`."""
    return project.boundary_conditions[
        _index(project.boundary_conditions, id, "boundary condition")]


def add_condition(project: Project, record) -> Project:
    """`project` with the boundary condition `record` (`drafts.water_pressure_condition`,
    `drafts.displacement_condition`)."""
    taken = set(project.part_keys()) | set(project.stageable_keys()) | RESERVED
    taken |= {r.id for field in STRUCTURES for r in getattr(project, field)}
    taken |= {c.id for c in project.boundary_conditions}
    if record.id in taken:
        raise EditRefused(f"there is already a part or a condition {record.id!r}; give "
                          "another id.")
    payload = project.model_dump()
    payload["boundary_conditions"].append(record.model_dump())
    return _edited(project, payload)


def update_condition(project: Project, id: str, **fields) -> Project:
    """The boundary condition `id` with the fields given, by their schema names.

    A new `on` drops what the old target named (`face`, `part`, `points`) unless it is
    given too, as the dialog does when its first question gets another answer."""
    find_condition(project, id)
    payload = project.model_dump()
    record = next(c for c in payload["boundary_conditions"] if c["id"] == id)
    if "on" in fields and fields["on"] != record["on"]:
        record.update({"face": None, "part": None, "points": None})
    record.update(fields)
    return _edited(project, payload)


def standard_conditions(project: Project) -> Project:
    """The standard supports put back: the bottom fixed, the sides on rollers
    (`schemas.standard_conditions`), in place of every displacement condition on a face.
    The water pressure conditions and the conditions on parts, lines and points stay, so
    the button and `kratos-cli boundary standard` undo only what they replace."""
    payload = project.model_dump()
    kept = [c for c in payload["boundary_conditions"]
            if not (c["kind"] == "displacement" and c["on"] == "face")]
    payload["boundary_conditions"] = kept
    standard = drafts.standard_conditions(_edited(project, payload))
    payload["boundary_conditions"] = [c.model_dump() for c in standard] + kept
    return _edited(project, payload)


def set_gravity_acceleration(project: Project, acceleration: float) -> Project:
    """`project` with the gravitational acceleration `acceleration`, in m/s2 (`kratos-cli
    gravity P 9.80665`, File > Project properties). Whether the self weight acts is the
    initial stage's stress initialisation (`core.model.stages.gravity`)."""
    payload = project.model_dump()
    payload["gravity_acceleration"] = acceleration
    return _edited(project, payload)


def remove_condition(project: Project, id: str, *, from_stages: bool = False) -> Project:
    """The project without the boundary condition `id`. One a stage switches is refused,
    or with `from_stages` taken out of those stages too (`_edited_out_of_stages`)."""
    find_condition(project, id)
    payload = project.model_dump()
    payload["boundary_conditions"] = [c for c in payload["boundary_conditions"]
                                      if c["id"] != id]
    return _edited_out_of_stages(project, payload, from_stages,
                                 "cannot remove a condition that a stage still switches")


# ── One Delete, and what it takes with it ─────────────────────────────────────
#
# The GUI's Delete asks before it takes a part out of the stages, or takes a record
# with it. What to ask is what the command line's own remove does with --from-stages,
# so the two cannot differ: `deletion` runs it and says what changed.

DELETE_KINDS = ("beam", "anchor", "interface", "normal_load", "load", "line", "condition",
                "layer", "part", "water")
"""What the GUI deletes, by the name its Model explorer gives the kind (`objectKind` in
frontend/js/patches.js). A layer goes by its part key, `soil_<id>`, and the water level,
of which a project has one at most, by the key `water`."""

CARRIED_NOUNS = {"interface": "interface", "point": "point load", "line": "line load",
                 "surface": "surface load"}


def remove_object(project: Project, kind: str, key: str, *,
                  from_stages: bool = False) -> Project:
    """The project without the object `key` of the kind `kind` (`DELETE_KINDS`), as the
    command line's `remove` of that kind makes it."""
    if kind in ("beam", "anchor", "interface", "normal_load", "load"):
        return remove_structure(project, key, from_stages=from_stages)
    if kind == "line":
        return remove_line(project, key, from_stages=from_stages)
    if kind == "condition":
        return remove_condition(project, key, from_stages=from_stages)
    if kind == "layer":
        return remove_layer(project, key.removeprefix("soil_"), from_stages=from_stages)
    if kind == "part":
        return without_custom_part(project, key, from_stages=from_stages)
    if kind == "water":
        # `water off`. No stage switches the water level, so there is nothing to take
        # out of the stages.
        if key != "water" or project.water is None:
            raise UnknownPart("this project has no water level")
        return set_water_level(project, None)
    raise EditRefused(f"cannot delete a {kind}; the kinds are: {', '.join(DELETE_KINDS)}")


def part_label(project: Project, key: str) -> str:
    """What the stages call the part `key` in front of a user: a soil body's label, or a
    structure's or a condition's name."""
    labels = project.soil_body_labels
    if key in labels:
        return labels[key]
    records = [r for field in STRUCTURES for r in getattr(project, field)]
    for record in records + list(project.boundary_conditions):
        if record.id == key:
            return record.name or key
    return key


def deletion(project: Project, kind: str, key: str) -> dict:
    """What the Delete of the object `key` takes with it, from the command line's own
    `remove --from-stages` (`remove_object`): a refusal is raised as that remove raises
    it.

    `stages` is the construction sequence after it, for the GUI to send with its Delete,
    and `losses`, `carried` and `settings` are what `removal` says. The GUI asks first
    when any of them is not empty.
    """
    after = remove_object(project, kind, key, from_stages=True)
    return {"stages": [stage.model_dump(mode="json") for stage in after.stages],
            **removal(project, after, key)}


def removal(before: Project, after: Project, key: str) -> dict:
    """What the remove of `key` that made `after` took with it: in `losses` the parts each
    stage no longer switches, with their labels, in `carried` the records that went too
    (`carried_by`), and in `settings` the settings that named what went
    (`lost_settings`)."""
    kept = {stage.id: set(stage.activate + stage.deactivate) for stage in after.stages}
    losses = []
    for stage in before.stages:
        lost = [k for k in dict.fromkeys(stage.activate + stage.deactivate)
                if k not in kept.get(stage.id, set())]
        if lost:
            losses.append({"id": stage.id, "name": stage.name or stage.id, "parts": lost,
                           "labels": [part_label(before, k) for k in lost]})
    left = {r.id for field in STRUCTURES for r in getattr(after, field)}
    carried = [{"id": r.id, "name": r.name or r.id, "noun": CARRIED_NOUNS.get(r.kind, r.kind)}
               for field in STRUCTURES for r in getattr(before, field)
               if r.id != key and r.id not in left]
    return {"losses": losses, "carried": carried, "settings": lost_settings(before, after)}


AS_BUILT = "the model as built"
"""Where `lost_settings` says a setting of the project itself was, not one of a stage."""


def lost_settings(before: Project, after: Project) -> list[dict]:
    """The settings `before` has that `after` lost with what a remove took away: a
    stage's phreatic line (`Stage.phreatic_line`), the water a soil takes in a stage or
    in the model as built (`Stage.soil_water`, `Project.soil_water`), the material a
    stage makes a soil or a structure of (`Stage.soil_material`,
    `Stage.structure_section`), an anchor's prestress in a stage
    (`Stage.anchor_prestress`), and a condition's or a load's values in a stage
    (`Stage.condition_values`). The project lets go of a setting whose line, soil,
    structure, condition or load is gone, so nothing refuses the remove for it; this
    says what went.

    One entry for each stage that lost some, `id` None and `name` `AS_BUILT` for the
    project's own, and in `said` each setting in the words the GUI's Delete window and
    the command line's answer both show."""
    kept = {stage.id: stage for stage in after.stages}
    entries = []

    def entry(id: str | None, name: str, said: list[str]) -> None:
        if said:
            entries.append({"id": id, "name": name, "said": said})

    def waters(was: dict[str, str], now: dict[str, str]) -> list[str]:
        return [f"the water of {part_label(before, soil)}"
                for soil, water in was.items() if now.get(soil) != water]

    entry(None, AS_BUILT, waters(before.soil_water, after.soil_water))
    for stage in before.stages:
        now = kept.get(stage.id)
        said = []
        if stage.phreatic_line is not None and (now is None
                                                or now.phreatic_line != stage.phreatic_line):
            said.append(f"the phreatic line {part_label(before, stage.phreatic_line)}")
        said += waters(stage.soil_water, now.soil_water if now else {})
        for field, noun in (("soil_material", "material"), ("structure_section", "material"),
                            ("anchor_prestress", "prestress"), ("condition_values", "values")):
            left = getattr(now, field) if now else {}
            said += [f"the {noun} of {part_label(before, key)}"
                     for key in getattr(stage, field) if key not in left]
        entry(stage.id, stage.name or stage.id, said)
    return entries


# ── Stages, one at a time ───────────────────────────────────────────────────
#
# The Stages toolbar's Add, Insert, Copy and Delete, the stage panel's fields and the
# Model explorer's checkbox in Staged construction mode, each made with the list
# transform the GUI makes (`stages.added` ... `stages.set_active`) and stored the way
# `PATCH /api/project/stages` stores a list (`replace_stages`).

def find_stage(project: Project, id: str):
    """The stage `id`."""
    return project.stages[_index(project.stages, id, "stage")]


def add_stage(project: Project, *, before: str | None = None, copy_of: str | None = None,
              id: str | None = None, **fields) -> tuple[Project, object]:
    """A new stage -- at the end of the sequence, `before` a stage (Insert), or after
    `copy_of` with its solver settings (Copy) -- with the id and the fields given.
    Returns the project and the stage."""
    for named in (before, copy_of):
        if named is not None:
            _index(project.stages, named, "stage")
    first = stages.initial(project)
    if before is not None and first is not None and before == first.id:
        raise EditRefused(f"{first.name!r} is the initial stage, and nothing goes before "
                          "it: add the stage after it instead.")
    if id is not None:
        _refuse_taken(id, [stage.id for stage in project.stages], "stage")
    if before is not None:
        listed = stages.inserted(project, before)
    elif copy_of is not None:
        listed = stages.copied(project, copy_of)
    else:
        listed = stages.added(project)
    fresh = next(stage.id for stage in listed
                 if stage.id not in {p.id for p in project.stages})
    payload = [stage.model_dump() for stage in listed]
    for stage in payload:
        if stage["id"] == fresh:
            _set_stage_fields(stage, fields)
            stage["id"] = id or fresh
        if id is not None and stage["parent"] == fresh:
            stage["parent"] = id
    edited = replace_stages(project, StagesUpdate.model_validate({"stages": payload}))
    return edited, next(stage for stage in edited.stages if stage.id == (id or fresh))


def update_stage(project: Project, id: str, **fields) -> Project:
    """The stage `id` with the fields given, by their schema names.

    The calculation type of the initial stage is every stage's, so it is set on all of
    them (`stages.edited`). On a later stage, and a stress initialisation on one, it is
    refused (`stages.check_settings`)."""
    _index(project.stages, id, "stage")
    first = stages.initial(project)
    listed = list(project.stages)
    if "calculation" in fields and first is not None and id == first.id:
        listed = stages.edited(project, id, "calculation", fields["calculation"])
    payload = [stage.model_dump() for stage in listed]
    _set_stage_fields(next(stage for stage in payload if stage["id"] == id), fields)
    return replace_stages(project, StagesUpdate.model_validate({"stages": payload}))


def _set_stage_fields(stage: dict, fields: dict) -> None:
    """`fields` set on the dumped `stage`. A new convergence criterion takes its default
    absolute tolerance along unless the stage, or `fields`, has its own
    (`schemas.followed_tolerance`)."""
    criterion = fields.get("convergence_criterion")
    if criterion is not None and "absolute_tolerance" not in fields:
        stage["absolute_tolerance"] = followed_tolerance(
            stage["absolute_tolerance"], stage["convergence_criterion"], criterion)
    stage.update(fields)


def remove_stage(project: Project, id: str) -> Project:
    """The project without stage `id`, its children starting from its parent. The
    initial stage is always there."""
    _index(project.stages, id, "stage")
    first = stages.initial(project)
    if first is not None and id == first.id:
        raise EditRefused(f"{first.name!r} is the initial stage, which is always there: "
                          "it chooses the calculation type and the stress initialisation "
                          "of the whole sequence.")
    return replace_stages(project, StagesUpdate(stages=stages.removed(project, id)))


def switch_parts(project: Project, id: str, keys: list[str], active: bool) -> Project:
    """The parts `keys` in the model (`active`) or out of it in stage `id` alone -- the
    other stages keep what they had -- as the Model explorer's checkbox switches them in
    Staged construction mode (`stages.set_active`)."""
    _index(project.stages, id, "stage")
    stageable = project.stageable_keys()
    for key in keys:
        if key not in stageable:
            raise EditRefused(_no_part(project, key, stageable))
    return replace_stages(project, StagesUpdate(
        stages=stages.set_active(project, id, list(keys), active)))


def part_names(project: Project) -> dict[str, str]:
    """What each part is called, keyed by its id: a layer's name for its soil, a drawn
    solid's label, and the name a structure, load or condition was given with --name."""
    names = dict(project.soil_body_labels)
    names.update((part.key, part.label) for part in project.custom_parts)
    for record in (*project.beams, *project.anchors, *project.interfaces,
                   *project.normal_loads, *project.loads, *project.boundary_conditions):
        names.setdefault(record.id, record.name)
    return names


def _no_part(project: Project, word: str, stageable: list[str]) -> str:
    """Why `word` is not a part a stage can switch. A stage takes a part's id, and the
    word most often typed instead is the name given with --name, so a part called
    `word` is named with the id to type."""
    named = [key for key, name in part_names(project).items()
             if key in stageable and name.casefold() == word.casefold()]
    if not named:
        return (f"there is no part {word!r} to switch; `kratos-cli parts` lists the parts "
                "a stage can switch")
    ids = " or ".join(named)
    return (f"there is no part {word!r} to switch: {word!r} is the name of the part with "
            f"id {ids}, and a stage switches a part by its id. Use {ids}.")
