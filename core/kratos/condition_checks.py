"""What the export says about a model's boundary conditions before it meshes anything.

The warnings of plan/done/boundary-conditions-plan.md sec 2.3 that the project alone
answers: a model nothing holds still, a water level nothing reads, a coupled soil with
nothing to fix its water pressure, a condition on a face or a drawn line this dimension
does not have. The export (`core.kratos.writer`) adds them to its own, and
`kratos-cli check` prints them without meshing, so both say the same thing in the same
words.

A seepage face (`SeepageCondition`) and an impermeable line (`ImpermeableCondition`)
belong to a groundwater flow calculation; a deformation deck leaves them out and says so.

A groundwater flow project (`core.model.stages.groundwater_flow`) has warnings of its own
instead of the ones about deformation -- the structures and loads it leaves out (the
supports it leaves out silently), a soil fixed everywhere -- and the refusals of
`flow_refusal`, which both say before meshing too.

The ones that need the mesh -- two conditions sharing nodes, a part with no soil in this
dimension, a line with no mesh at it -- stay with the export.

No gmsh here: `check` loads this module, and a command that never meshes should not pay
for loading the mesher.
"""

from __future__ import annotations

from collections.abc import Collection, Sequence

from core.model import stages
from core.model.schemas import (DRY, INTERPOLATE, SECTION_FACES, DisplacementCondition,
                                ImpermeableCondition, Material, Stage, Project,
                                SeepageCondition, WaterPressureCondition)


def warnings(project: Project) -> list[str]:
    """The project's boundary condition warnings, in the order the export says them."""
    out: list[str] = []
    for condition in project.boundary_conditions:
        if condition.active and not held_by_section(project, condition):
            left_out = _left_out(project, condition)
            if left_out:
                out.append(left_out)
    if _flow(project):
        out += _left_out_of_flow(project)
        out += _water_fixed_everywhere(project)
        out += _unused_water_level(project)
        return out
    out += _seepage_outside_flow(project)
    out += _impermeable_outside_flow(project)
    out += _rigid_body(project)
    out += _unpinned_water(project)
    out += _free_water_in_stages(project)
    out += _unused_water_level(project)
    out += _soil_water(project)
    out += _surface_water_in_3d(project)
    return out


SECTION_NOTE = ("The front and back supports are kept for the solid model; the 2D "
                "section holds z by itself.")
"""Said under a 2D list that leaves them out, in the CLI and in the GUI's command box
alike."""

FLOW_NOTE = ("A groundwater flow calculation leaves the supports out: it solves the "
             "water pressure alone.")
"""Said under the list of a groundwater flow project with supports, in the CLI and in the
GUI's command box alike; the Model explorer marks each support "(unused in flow)"."""


def listed(project: Project) -> list:
    """The conditions a list shows the user: all but the ones `held_by_section`."""
    return [c for c in project.boundary_conditions if not held_by_section(project, c)]


def unused_in_flow(project: Project, condition) -> bool:
    """Whether the export leaves the support `condition` out because the project is a
    groundwater flow calculation (`App.BoundaryConditions.unusedInFlow`)."""
    return isinstance(condition, DisplacementCondition) and _flow(project)


def written(project: Project, condition) -> bool:
    """Whether the export writes `condition` in this dimension at all."""
    return condition.active and _left_out(project, condition) is None


def noun(condition) -> str:
    """`condition`, as a warning names it."""
    kind = {"water_pressure": "water pressure", "seepage": "seepage",
            "flux": "flux", "impermeable": "impermeable"}.get(condition.kind,
                                                              "displacement")
    return f"{kind} condition {condition.name!r}"


def _left_out(project: Project, condition) -> str | None:
    """Why the export leaves `condition` out in this dimension, or None."""
    if condition.on in ("line", "point") and project.dimension != 2:
        return (f"{noun(condition)} is on a {condition.on}, which is drawn in the 2D "
                "section; this 3D deck leaves it out.")
    if condition.kind == "flux" and project.dimension != 2:
        return (f"{noun(condition)} is left out: a prescribed flux is written on the edges "
                "of a 2D section only, and this deck is 3D.")
    if condition.on == "face" and project.dimension == 2 \
            and condition.face not in SECTION_FACES:
        return (f"{noun(condition)} is on the {condition.face} face, which this 2D model "
                "does not have; it is left out.")
    return None


def held_by_section(project: Project, condition) -> bool:
    """A displacement support on the front or back face of a 2D model: left out, and
    nothing to say about it, because the plane-strain section holds z everywhere. Every
    project starts with rollers there (`schemas.standard_conditions`), for the solid
    model. Not listed either, by the CLI or the GUI (`listed`; its twin is
    `App.BoundaryConditions.heldBySection`)."""
    return (isinstance(condition, DisplacementCondition) and project.dimension == 2
            and condition.on == "face" and condition.face not in SECTION_FACES)


def _seepage_outside_flow(project: Project) -> list[str]:
    """A seepage face in a deformation project: the deck has no seepage strategy to open
    and close it, so it is left out."""
    faces = [c for c in project.boundary_conditions
             if isinstance(c, SeepageCondition) and written(project, c)]
    return [f"{noun(c)} is left out: a seepage face belongs to a groundwater flow "
            "calculation, and this project's stages are not flow stages."
            for c in faces]


def _impermeable_outside_flow(project: Project) -> list[str]:
    """An impermeable line in a deformation or coupled project: the deck cuts the mesh
    along it only where nothing but the water flows, as the soil cut without a contact
    would come apart. Left out, and said."""
    lines = [c for c in project.boundary_conditions
             if isinstance(c, ImpermeableCondition) and written(project, c)]
    return [f"{noun(c)} is left out: an impermeable line belongs to a groundwater flow "
            "calculation, and this project's stages are not flow stages." for c in lines]


def _rigid_body(project: Project) -> list[str]:
    """Nothing holds the model: no displacement condition and no anchor with a fixed
    end, which is a support of its own. A free end is a node of the mesh and holds
    nothing. Kratos cannot solve a body that is free to move."""
    held = any(isinstance(c, DisplacementCondition) and written(project, c)
               for c in project.boundary_conditions)
    anchors = (project.plane_anchors if project.dimension == 2
               else project.plane_anchors + project.space_anchors)
    if held or any(anchor.active and "fixed" in (anchor.head_end, anchor.tail_end)
                   for anchor in anchors):

        return []
    return [
        "no displacement condition holds the model, so it can move as a rigid body and "
        "Kratos will not solve it. Add one: the standard conditions are the bottom "
        "fixed and the sides on rollers."]


def _water_pressures(project: Project) -> list[WaterPressureCondition]:
    return [c for c in project.boundary_conditions
            if isinstance(c, WaterPressureCondition) and written(project, c)]


def _unpinned_water(project: Project) -> list[str]:
    """A mechanical-only soil's water pressure stays as it starts (`CONSTANT_PW_FIELD`,
    what `core.kratos.materials` fills in): it needs nothing
    to fix it, and a dry model of such soil runs, giving the results it gave when the
    export still fixed zero everywhere. One
    that couples it is the one to say something about: Kratos solves it, but with the
    pressure free the self weight raises one of its own -- about 1.5 MPa and 8 m of
    settlement in a 40 m block that settles 0.65 m dry
    (tests/kratos/test_live_conditions.py)."""
    if _water_pressures(project):
        return []
    coupled = _coupled_soils(project)
    if not coupled:
        return []
    return [
        "no water pressure condition is set, so nothing fixes the water pressure, and "
        f"{', '.join(repr(name) for name in coupled)} couples it to the deformation "
        "(GEO_DRAINAGE_TYPE): the self weight then builds up water pressures the model "
        "does not have, and the displacements with them. Add a water pressure condition "
        "(for a dry model: Uniform, value 0, on the whole soil)."]


def _soil_materials(project: Project, stage: Stage | None = None) -> list[Material]:
    """The materials the soil uses: each soil body's and the custom parts', in `stage`
    -- its soil in the model then -- or in any stage for None. A stage may make a soil
    of another material (`Stage.soil_material`, `stages.materials_in`); a project with
    no stages, or whose stages do not linearise, has the materials it is built of."""
    soils = ({*project.soil_body_materials}
             | {part.key for part in project.custom_parts if part.mat is not None})
    if stage is not None:
        soils &= stages.active_parts(project, stage)
        states: list[Stage | None] = [stage]
    else:
        try:
            states = [*stages.linearise(project)] or [None]
        except stages.StageError:
            states = [None]
    used = {material for state in states
            for key, material in stages.materials_in(project, state).items()
            if key in soils}
    return [m for m in project.materials if m.id in used]


def _coupled_soils(project: Project, stage: Stage | None = None) -> list[str]:
    """The names of the soil materials in use -- in `stage`, or in any for None
    (`_soil_materials`) -- that couple the water pressure to the deformation
    (`GEO_DRAINAGE_TYPE` other than `CONSTANT_PW_FIELD`)."""
    return [m.name for m in _soil_materials(project, stage)
            if m.variables.get("GEO_DRAINAGE_TYPE", "CONSTANT_PW_FIELD") != "CONSTANT_PW_FIELD"]


def _free_water_in_stages(project: Project) -> list[str]:
    """A stage in which nothing holds the water pressure of a coupled soil.

    A condition a stage switches off holds nothing in it, whatever its type: Kratos
    frees a Uniform condition's nodes when its stage ends, and the deck frees a
    Hydrostatic or Phreatic one's in the stage that switches it off
    (`parameters._freed`; tests/kratos/test_live_conditions.py). So a stage is unheld
    when no fixed condition is on in it -- and no phreatic line stands above its ground,
    as the deck fixes the wet surface under it then. Unstaged projects are
    `_unpinned_water`'s."""
    pressures = _water_pressures(project)
    if not project.stages or not pressures:
        return []
    try:
        order = stages.linearise(project)
    except stages.StageError:
        return []
    out: list[str] = []
    for stage in order:
        # The soil of the stage: one a stage makes coupled is as much in want of a
        # fixed pressure as one built coupled.
        coupled = _coupled_soils(project, stage)
        if coupled and not _fixed_in(project, stage) and not _wetting(project, stage):
            out.append(
                f"in stage {stage.name!r} no fixed water pressure condition is on, so "
                f"the water pressure of {', '.join(repr(name) for name in coupled)} is "
                "free there, and the self weight builds up pressures the model does not "
                "have. Switch a water pressure condition on in that stage.")
    return out


def _unused_water_level(project: Project) -> list[str]:
    """The project has a water level and nothing in the deck reads it: since the level
    fixes no pressure by itself, a model with no water pressure condition is a model
    whose author may expect pore pressures it will not get."""
    if project.water is None:
        return []
    loads = any(load.fluid_pressure_type == "Hydrostatic"
                and load.reference_coordinate is None
                for load in project.active_normal_loads)
    if _water_pressures(project) or loads:
        return []
    return [
        f"the water level ({project.water.y:g} m) fixes no pressure by itself, and no "
        "water pressure condition or normal load uses it. Add a water pressure condition "
        "if the soil should be under water."]


# ── Groundwater flow ────────────────────────────────────────────────────────

def _flow(project: Project) -> bool:
    """Whether the project is a groundwater flow calculation. A mix of flow and
    mechanical stages is not one: `flow_refusal` says why it cannot be exported."""
    try:
        return stages.groundwater_flow(project)
    except stages.StageError:
        return False


def flow_refusal(project: Project) -> str | None:
    """Why the export refuses this groundwater flow project, or None. None too for a
    project that is not one, except a mix of flow and mechanical stages."""
    try:
        if not stages.groundwater_flow(project):
            return None
    except stages.StageError as failure:
        return str(failure)
    if project.dimension != 2:
        return ("a groundwater flow calculation is 2D only for now: switch the model to "
                "the 2D section.")
    missing = [m.name for m in _soil_materials(project)
               if m.number("PERMEABILITY_XX") is None]
    if missing:
        return (f"{', '.join(repr(name) for name in missing)} has no PERMEABILITY_XX, "
                "and a groundwater flow calculation cannot run without it: give the "
                "soil its intrinsic permeability (m²).")
    unheld = _unheld_flow_stage(project)
    if unheld is not None:
        return (f"in stage {unheld.name!r} no fixed water pressure condition is on, so "
                "the water pressure has no single solution. Switch on a fixed water "
                "pressure condition where the head is known, on a face or a line, or a "
                "phreatic line above the ground, whose wet surface the deck fixes.")
    return None


def start_values_again(project: Project, written: Sequence[Collection[str]]) -> list[str]:
    """The start values a stage after the first writes where they set back what the
    stages before made of the water pressure: a stage with a soil that couples it to the
    deformation, or a dynamic groundwater flow stage.

    `written` is, by stage in execution order, the names of the conditions and water
    lines whose start values the deck writes there
    (`parameters.start_values_written`): a water line's where it comes on, or comes on
    with other values; any other start value in every stage it is on in. Each sets the
    pressure of the soil it covers to its own values and frees it, so the excess pore
    pressure the stages before built up is gone. For a drained soil that is the only way
    a lowered line changes its pressure, and what is wanted; a static flow stage is
    solved to its steady state from wherever it starts. One warning per condition, with
    its stages. Unstaged projects write theirs once."""
    try:
        order = stages.linearise(project) if project.stages else []
    except stages.StageError:
        return []
    by_name: dict[str, list[tuple[str, str]]] = {}
    for stage, names in list(zip(order, written))[1:]:
        if stage.calculation == stages.FLOW:
            if stage.time_integration != "dynamic":
                continue
            what = "the flow"
        else:
            coupled = _coupled_soils(project, stage)
            if not coupled:
                continue
            what = ", ".join(repr(name) for name in coupled)
        for name in dict.fromkeys(names):
            by_name.setdefault(name, []).append((stage.name, what))
    out = []
    for name, where in by_name.items():
        listed = ", ".join(repr(stage) for stage, _ in where)
        what = ", ".join(dict.fromkeys(each for _, each in where))
        out.append(
            f"{name!r} gives start values, which the deck writes again in stage "
            f"{listed}: that sets the water pressure under it back to those values, "
            f"and what the stages before made of it in {what} is lost. To change the "
            "water and let the soil follow it, fix the new level on the boundary "
            "instead; start values belong to the stage the water starts in.")
    return out


def _unheld_flow_stage(project: Project) -> Stage | None:
    """The first stage in which nothing fixes the water pressure, or None. The same
    rule as `_free_water_in_stages`: a condition holds the stages that have it on, and
    a phreatic line above the ground fixes the wet surface under it in the stages it
    is on."""
    try:
        order = stages.linearise(project)
    except stages.StageError:
        return None
    for stage in order:
        if not _fixed_in(project, stage) and not _wetting(project, stage):
            return stage
    return None


def _fixed_in(project: Project, stage: Stage) -> list[WaterPressureCondition]:
    """The fixed water pressures `stage` has on, with the values it gives them, and a
    fixed zero for each soil that is dry in it (`schemas.DRY`), as the deck writes one."""
    water = stages.water_in(project, stage)
    now = [c for c in water.conditions.values()
           if isinstance(c, WaterPressureCondition) and c.is_fixed and written(project, c)]
    if DRY in water.soil_water.values():
        now.append(WaterPressureCondition(id="dry_soil", name="dry soil", on="domain",
                                          fluid_pressure_type="Uniform", value=0.0))
    return now


def _left_out_of_flow(project: Project) -> list[str]:
    """What a groundwater flow deck does not write: its elements carry the water
    pressure alone, so nothing that acts on a displacement has anything to act on.

    The displacement conditions are left out without a word: every new project has the
    standard supports, nobody expects a support to change the flow, and a boundary with
    no water pressure condition lets no water through, as a fixed one would suggest."""
    dim = project.dimension
    anchors: list = (project.plane_anchors if dim == 2
                     else [*project.plane_anchors, *project.space_anchors])
    kinds: tuple[tuple[str, list], ...] = (
        ("structures", [b for b in project.structures_for(dim) if b.active]),
        ("anchors", [a for a in anchors if a.active]),
        ("interfaces", project.active_interfaces),
        ("loads", [load for load in project.loads_for(dim) if load.active]),
        ("normal loads", project.active_normal_loads),
    )
    return [f"a groundwater flow calculation writes the soil alone: the {kind} "
            f"{_names(records)} are left out."
            for kind, records in kinds if records]


def _water_fixed_everywhere(project: Project) -> list[str]:
    """A fixed condition on the whole soil leaves no node free, so no water flows."""
    return [f"{noun(c)} fixes the water pressure at every node of the soil, so no water "
            "can flow. Fix it on the faces or lines where the head is known instead, and "
            "give the soil a start value (not fixed) if it needs one."
            for c in _water_pressures(project)
            if c.is_fixed and project.on_the_whole_soil(c)]


TOLERANCE = 1e-6
"""m: how far above the ground water has to stand to stand on it (`above_ground`)."""


def water_level(condition: WaterPressureCondition, x: float) -> float:
    """The height of `condition`'s water at `x`: its level, or its phreatic line, held
    level past either end -- as Kratos' phreatic line holds it."""
    if condition.fluid_pressure_type == "Hydrostatic":
        return float(condition.reference_coordinate or 0.0)
    xs, ys = condition.x_coordinates or [], condition.y_coordinates or []
    if x <= xs[0]:
        return ys[0]
    for (x1, y1), (x2, y2) in zip(zip(xs, ys), zip(xs[1:], ys[1:])):
        if x <= x2:
            return y1 + (y2 - y1) * (x - x1) / (x2 - x1)
    return ys[-1]


def above_ground(project: Project, condition: WaterPressureCondition,
                 gone: Collection[str] = ()) -> bool:
    """Whether `condition`'s phreatic line stands above the ground somewhere, read off the
    project without its mesh: above the top of the layers, or above the floor of a soil
    body in `gone`, one dug out. The writer finds the wet surface itself on the mesh
    (`core.kratos.writer._water_surface_loads`); this is what a check says before it."""
    if condition.fluid_pressure_type != "Phreatic_Multi_Line" or not condition.x_coordinates:
        return False
    domain = project.domain
    floors = [domain.y_top] + [bottom for key, bottom, _ in project.soil_bodies()
                               if key in gone]
    xs = [domain.x0, domain.x1] + [x for x in condition.x_coordinates
                                   if domain.x0 < x < domain.x1]
    return max(water_level(condition, x) for x in xs) > min(floors) + TOLERANCE


def _dug(project: Project, stage: Stage | None = None) -> set[str]:
    """The soil bodies `stage` has dug out, or, without one, that any stage digs out."""
    bodies = {key for key, *_ in project.soil_bodies()}
    if stage is not None:
        return bodies - stages.active_parts(project, stage)
    return bodies & set(project.expand_body_keys(
        [key for each in project.stages for key in each.deactivate]))


def _surface_water_in_3d(project: Project) -> list[str]:
    """The water on the ground -- its weight, and the fixed pressure on the wet surface --
    is worked out in a 2D section only, while the pore pressure under it counts the water
    above in 3D too. Said, as the ground under it may heave without the load."""
    if project.dimension != 3:
        return []
    dug = _dug(project)
    return [f"{noun(c)} stands above the ground, and this 3D deck does not put that water "
            "on the ground: it adds no load for its weight and fixes no pressure on the wet "
            "surface, which only a 2D section does. The pore pressure under it still counts "
            "the water above, so the ground there may heave. Use the 2D section for a model "
            "under open water."
            for c in _water_pressures(project) if above_ground(project, c, dug)]


def _wetting(project: Project, stage: Stage) -> bool:
    """Whether the phreatic line `stage` has on stands above its ground, which makes the
    deck fix the pressure on the wet surface (`core.kratos.writer._wet_surface`)."""
    line = stages.water_in(project, stage).phreatic
    return (line is not None and written(project, line) and not line.is_fixed
            and above_ground(project, line, _dug(project, stage)))


def _soil_water(project: Project) -> list[str]:
    """A head line acts only on the soils that take it, so one that none takes -- in the
    model as built or in any stage -- and that no stage makes its phreatic line acts
    nowhere; an interpolated soil in a 3D model takes the phreatic line, as Kratos
    interpolates in a vertical section only."""
    taken = set(project.water_of_bodies().values())
    for stage in project.stages:
        taken |= set(stage.soil_water.values())
        if stage.phreatic_line is not None:
            taken.add(stage.phreatic_line)
    out = [f"{noun(c)} is a head line, which acts only on the soils that take it, and no "
           "soil does: give it to a soil in Soil water, or remove it."
           for c in project.head_lines() if written(project, c) and c.id not in taken]
    if project.dimension != 2 and INTERPOLATE in taken:
        interpolated = sorted({key for key, water in project.soil_water.items()
                               if water == INTERPOLATE}
                              | {key for stage in project.stages
                                 for key, water in stage.soil_water.items()
                                 if water == INTERPOLATE})
        out.append("the water of " + ", ".join(interpolated) + " is interpolated, which "
                   "Kratos does in a 2D section only; this 3D deck gives them the "
                   "phreatic line.")
    return out


def _names(records: list) -> str:
    return ", ".join(repr(record.name) for record in records)
