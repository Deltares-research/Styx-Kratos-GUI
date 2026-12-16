"""`boundary`: the conditions the user prescribes on the model's boundaries and soil.

A condition is a record of `Project.boundary_conditions`, and the deck holds these and no
others: a project with no water pressure condition fixes no water pressure, whatever its
water level, and one with no displacement condition holds nothing still. Each record is
what the GUI's boundary conditions dialog makes -- its target (`--domain`, `--face`,
`--part`, `--line`, `--point`: the dialog's first question, and which one) and what it
prescribes there: displacements held at zero (`--fixed`, `--roller`, `--fix`,
`core.model.drafts.displacement_condition`), a water pressure (`--water-pressure`,
`core.model.drafts.water_pressure_condition`), or a seepage face, where water may leave
the soil in a groundwater flow calculation (`--seepage`, on a face or a line,
`core.model.drafts.seepage_condition`), a flux of water into the soil (`--flux`, on a
face or a line, `core.model.drafts.flux_condition`), or an impermeable line no water flows
through (`--impermeable`, on a line, `core.model.drafts.impermeable_condition`). `boundary water-line` draws a water
line on the whole soil -- the phreatic line if there is none yet, else a head line -- and
`boundary phreatic` makes one the phreatic line. `boundary standard` puts back the
supports a new project starts with. Whether the bodies have their self weight is the
initial stage's stress initialisation (`kratos-cli stages`), not a condition.

A hydrostatic water pressure given no `--reference-coordinate` is given the project's
water level, which the record then keeps as its own; the command says which level it
took. With no water level either it is refused, and the refusal names the dry options.
"""

from __future__ import annotations

import argparse

from cli.terminal.files import add_project, add_writing, read, written
from cli.terminal.output import Answer, CommandError
from cli.terminal.words import (NAME_HELP, action, coordinates, edited, existing,
                                from_stages, given, id_help, named_ids, noun, unstaged)
from core import session
from core.kratos import condition_checks
from core.model import drafts, stages
from core.model.schemas import DRY, FACES, INTERPOLATE, LINE_TYPES, Project

PRESSURE_TYPES = ("Uniform", "Hydrostatic", "Phreatic_Multi_Line", "Head_Line")
"""`--water-pressure`: Kratos' `fluid_pressure_type`, under its own names, and
`Head_Line`, which Kratos is given as a `Phreatic_Multi_Line` (`schemas.PressureType`)."""

DEFAULT_WATER = "default"
"""`boundary soil-water P SOIL default`: the soil takes the phreatic line again."""

WATER_OPTIONS = {"reference_coordinate": "--reference-coordinate", "value": "--value",
                 "phreatic_line": "--phreatic-line",
                 "pressure_tension_cut_off": "--pressure-tension-cut-off"}
"""The options only a water pressure takes."""

EDGE_TARGETS = "--face FACE or --line X Y X Y ..., along the soil's outer boundary"
"""Where a seepage face can be."""

FLUX_TARGETS = "--face FACE or --line X Y X Y ..., anywhere in the soil"
"""Where a flux can be: its line may run through the soil too (`schemas.FluxCondition`)."""


def register(commands, common: argparse.ArgumentParser) -> None:
    actions = noun(commands, common, "boundary",
                   "list, add, change or remove the boundary conditions")
    action(actions, common, "list", list_conditions, writes=False)
    add = action(actions, common, "add", add_condition,
                 help="a support (--fixed, --roller, --fix) on a face, a soil part, a "
                      "drawn line or a point, a water pressure (--water-pressure) there "
                      "or on the whole soil, a seepage face (--seepage) or a flux "
                      "(--flux) on a face or a line, or an impermeable line "
                      "(--impermeable) on a line")
    add.add_argument("id", nargs="?", help=id_help("the first free one"))
    _fields(add)
    change = action(actions, common, "set", update_condition,
                    help="change the fields given; a new target replaces the old one")
    existing(change, "boundary condition", "boundary")
    _fields(change)
    switch = change.add_mutually_exclusive_group()
    switch.add_argument("--active", dest="active", action="store_const", const=True,
                        help="export it")
    switch.add_argument("--inactive", dest="active", action="store_const", const=False,
                        help="keep it in the project, but do not export it")
    remove = action(actions, common, "remove", remove_condition)
    existing(remove, "boundary condition", "boundary")
    from_stages(remove)
    action(actions, common, "standard", standard_conditions,
           help="the standard supports, the bottom fixed and the sides on rollers, in "
                "place of the supports on the faces")
    drawn = action(actions, common, "water-line", add_water_line,
                   help="a water line on the whole soil, through its points: the phreatic "
                        "line if the project has no water line yet, else a head line")
    drawn.add_argument("points", nargs="+", metavar="N",
                       help="its points, x y x y ..., or @file")
    drawn.add_argument("--id", help=id_help("the first free one"))
    drawn.add_argument("--name", help=NAME_HELP)
    phreatic = action(actions, common, "phreatic", make_phreatic,
                      help="make a water line the phreatic line, and every other one a "
                           "head line; a stage may name another (stages water)")
    existing(phreatic, "water line", "boundary")
    soil = action(actions, common, "soil-water", soil_water,
                  help="the water each soil takes: the phreatic line, a head line, "
                       "interpolated between the soils above and below it, or dry")
    soil.add_argument("soil", nargs="?", metavar="SOIL",
                      help="a soil, as `parts` lists it: a layer soil_<id> with all its "
                           "pieces, one body, or a custom part with a material")
    soil.add_argument("water", nargs="?", metavar="WATER",
                      help=f"the id of a water line, {INTERPOLATE}, {DRY}, or "
                           f"{DEFAULT_WATER} for the phreatic line")

    gravity = commands.add_parser("gravity", parents=[common],
                                  help="show whether the self weight acts, or set g",
                                  description="Whether the self weight acts, and the "
                                              "gravitational acceleration g: 9.81 m/s2 in "
                                              "a new project. A number sets g, in m/s2, as "
                                              "File > Project properties does in the GUI. "
                                              "There is no switch: the initial stage's "
                                              "stress initialisation decides whether the "
                                              "self weight acts (kratos-cli stages P set "
                                              "initial --stress-initialisation ...).")
    add_project(gravity)
    gravity.add_argument("acceleration", nargs="?", type=_acceleration, metavar="G",
                         help="the gravitational acceleration g, in m/s2")
    add_writing(gravity)
    gravity.set_defaults(handler=set_gravity)


def _fields(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--name", help=NAME_HELP)
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--domain", action="store_true",
                        help="the whole soil (water pressure only)")
    target.add_argument("--face", choices=FACES,
                        help="a face of the model; front and back exist in 3D only")
    target.add_argument("--part", metavar="KEY",
                        help="a soil part, as `parts` lists it: a layer soil_<id> with all "
                             "its pieces, one body, or a custom part with a material")
    target.add_argument("--line", nargs="+", metavar="N",
                        help="a drawn line in the 2D section, x y x y ..., or @file")
    target.add_argument("--point", nargs="+", metavar="N",
                        help="a point in the 2D section, x y")
    parser.add_argument("--seepage", action="store_true",
                        help="a seepage face, where water may leave the soil in a "
                             "groundwater flow calculation: on a face, or a line along the "
                             "soil's outer boundary")
    parser.add_argument("--flux", type=float, metavar="RATE",
                        help="a prescribed flux: water flowing into the soil per unit area "
                             "of boundary, in the project's length over its time (negative: "
                             "out); on a face, or a line anywhere in the soil")
    parser.add_argument("--impermeable", action="store_true",
                        help="an impermeable line, which no water flows through in a "
                             "groundwater flow calculation: on a line in the soil")
    parser.add_argument("--water-pressure", choices=PRESSURE_TYPES, metavar="TYPE",
                        help="Uniform (--value), Hydrostatic (--reference-coordinate), "
                             "Phreatic_Multi_Line (--phreatic-line; one a stage) or "
                             "Head_Line (--phreatic-line), the head of the water in the "
                             "soils that take it (soil-water)")
    parser.add_argument("--reference-coordinate", type=float, metavar="Y",
                        help="Hydrostatic: the level where the pressure is zero, in metres "
                             "(default: the project's water level)")
    parser.add_argument("--value", type=float, metavar="STRESS",
                        help="Uniform: the pressure, in the project's units, Kratos' sign "
                             "(compression negative)")
    parser.add_argument("--phreatic-line", nargs="+", metavar="N",
                        help="Phreatic_Multi_Line, Head_Line: its points x y x y ..., x "
                             "increasing")
    parser.add_argument("--pressure-tension-cut-off", type=float, metavar="STRESS",
                        help="Hydrostatic, Phreatic_Multi_Line, Head_Line: the most "
                             "suction above the "
                             "level (default 0: no suction)")
    held = parser.add_mutually_exclusive_group()
    held.add_argument("--fixed", dest="is_fixed", action="store_const", const=True,
                      help="a support: x, y and z held. A water pressure: held at these "
                           "values (its default)")
    held.add_argument("--roller", action="store_true",
                      help="a support holding the component normal to its face, or to a "
                           "vertical (x) or horizontal (y) line")
    held.add_argument("--fix", nargs="+", choices=("x", "y", "z"), metavar="AXIS",
                      help="a support holding these components: x, y, z")
    held.add_argument("--initial", dest="is_fixed", action="store_const", const=False,
                      help="a water pressure: start values only, which the calculation "
                           "then changes")


# ── list, add, set, remove ──────────────────────────────────────────────────

def listed_lines(project: Project) -> list[str]:
    """The conditions, one line each, as `boundary list` prints them and the GUI's
    command box says them (`App.BoundaryConditions.command`): a 2D model's front and
    back supports are left out, with a note that they are, and a groundwater flow
    project's supports are noted as left out of its deck."""
    records = condition_checks.listed(project)
    lines = [line(record) for record in records] or ["No boundary conditions yet."]
    if len(records) < len(project.boundary_conditions):
        lines.append(condition_checks.SECTION_NOTE)
    if any(condition_checks.unused_in_flow(project, record) for record in records):
        lines.append(condition_checks.FLOW_NOTE)
    return lines


def list_conditions(args: argparse.Namespace) -> Answer:
    project = read(args)
    records = condition_checks.listed(project)
    return Answer(data=[record.model_dump(mode="json") for record in records],
                  lines=listed_lines(project))


@named_ids()
def add_condition(args: argparse.Namespace) -> Answer:
    project = read(args)
    support = args.roller or args.fix is not None
    if args.seepage:
        return _add_seepage(args, project)
    if args.flux is not None:
        return _add_flux(args, project)
    if args.impermeable:
        return _add_impermeable(args, project)
    if args.water_pressure is None and not support and args.is_fixed is not True:
        raise CommandError("say what the condition prescribes: --fixed, --roller or "
                           "--fix AXIS ... for a support, --water-pressure "
                           + "|".join(PRESSURE_TYPES) + ", --seepage, --flux RATE, or "
                           "--impermeable")
    target = _target(args)
    if target is None:
        raise CommandError("say where it acts: --domain, --face FACE, --part KEY, "
                           "--line X Y X Y ... or --point X Y")
    if args.water_pressure is None:
        _only_water(args, "a support")
        support_record = drafts.displacement_condition(
            project, target.pop("on"), id=args.id, name=args.name, roller=args.roller,
            fixed=_components(args.fix), **target)
        return edited(args, session.add_condition(project, support_record),
                      f"added {line(support_record)}")
    if support:
        raise CommandError("--roller and --fix are a support's; a water pressure is "
                           "--fixed or --initial")
    if args.water_pressure in LINE_TYPES and args.phreatic_line is None:
        raise CommandError(f"a {args.water_pressure} needs its points: --phreatic-line "
                           "X Y X Y ...")
    record = drafts.water_pressure_condition(
        project, target.pop("on"), id=args.id, name=args.name,
        fluid_pressure_type=args.water_pressure,
        is_fixed=True if args.is_fixed is None else args.is_fixed,
        value=args.value if args.value is not None else 0.0,
        reference_coordinate=args.reference_coordinate,
        pressure_tension_cut_off=(args.pressure_tension_cut_off
                                  if args.pressure_tension_cut_off is not None else 0.0),
        **_phreatic(args), **target)
    project = session.add_condition(project, record)
    answer = edited(args, project, f"added {line(record)}")
    if (record.fluid_pressure_type == "Hydrostatic"
            and args.reference_coordinate is None):
        answer.lines.append(f"its level is the project's water level, "
                            f"{record.reference_coordinate:g} m; it keeps it if the water "
                            "level changes")
    return answer


def _add_seepage(args: argparse.Namespace, project: Project) -> Answer:
    """`add --seepage`: a seepage face on a face or a line, and nothing else."""
    _only_seepage(args)
    target = _target(args)
    if target is None or target["on"] not in ("face", "line"):
        raise CommandError(f"a seepage face is on {EDGE_TARGETS}")
    record = drafts.seepage_condition(project, target.pop("on"), id=args.id,
                                      name=args.name, **target)
    return edited(args, session.add_condition(project, record), f"added {line(record)}")


def _add_flux(args: argparse.Namespace, project: Project) -> Answer:
    """`add --flux RATE`: a prescribed flux on a face or a line, and nothing else."""
    _only_flux(args)
    target = _target(args)
    if target is None or target["on"] not in ("face", "line"):
        raise CommandError(f"a flux is on {FLUX_TARGETS}")
    record = drafts.flux_condition(project, target.pop("on"), id=args.id, name=args.name,
                                   value=args.flux, **target)
    return edited(args, session.add_condition(project, record), f"added {line(record)}")


def _add_impermeable(args: argparse.Namespace, project: Project) -> Answer:
    """`add --impermeable`: an impermeable line, on a line and nothing else."""
    _only_impermeable(args)
    target = _target(args)
    if target is None or target["on"] != "line":
        raise CommandError("an impermeable line is on --line X Y X Y ..., in the soil")
    try:
        record = drafts.impermeable_condition(project, target["points"], id=args.id,
                                              name=args.name)
    except drafts.DraftError as failure:
        raise CommandError(str(failure)) from None
    return edited(args, session.add_condition(project, record), f"added {line(record)}")


def _only_impermeable(args: argparse.Namespace) -> None:
    """Refuse what an impermeable line does not take: what a support, a water pressure,
    a seepage face or a flux prescribes."""
    others = _others(args, ("--seepage", args.seepage or None), ("--flux", args.flux))
    if others:
        raise CommandError(f"{', '.join(others)} do not belong to an impermeable line: it "
                           "prescribes nothing but that no water flows through it")


def _others(args: argparse.Namespace, *also: tuple[str, object]) -> list[str]:
    """The options given of what a support or a water pressure prescribes, and `also`."""
    return [option for option, given_value in (
        ("--water-pressure", args.water_pressure), ("--roller", args.roller or None),
        ("--fix", args.fix), ("--fixed or --initial", args.is_fixed),
        *((option, getattr(args, field)) for field, option in WATER_OPTIONS.items()),
        *also)
        if given_value is not None]


def _only_seepage(args: argparse.Namespace) -> None:
    """Refuse what a seepage face does not take: what a support, a water pressure or a
    flux prescribes."""
    others = _others(args, ("--flux", args.flux),
                     ("--impermeable", args.impermeable or None))
    if others:
        raise CommandError(f"{', '.join(others)} do not belong to a seepage face: it "
                           "prescribes nothing but where water may leave the soil")


def _only_flux(args: argparse.Namespace) -> None:
    """Refuse what a flux does not take: what a support or a water pressure prescribes,
    and a seepage face."""
    others = _others(args, ("--seepage", args.seepage or None),
                     ("--impermeable", args.impermeable or None))
    if others:
        raise CommandError(f"{', '.join(others)} do not belong to a flux: it prescribes "
                           "the rate water flows into the soil (--flux), and nothing else")


def add_water_line(args: argparse.Namespace) -> Answer:
    project = read(args)
    points = coordinates(args.points, 2, "points")
    try:
        record = drafts.water_line(project, points, id=args.id, name=args.name)
    except drafts.DraftError as failure:
        raise CommandError(str(failure)) from None
    project = session.add_condition(project, record)
    role = ("the phreatic line" if record.fluid_pressure_type == "Phreatic_Multi_Line"
            else "a head line, for the soils that take it (soil-water)")
    return edited(args, project, f"added {line(record)}: {role}")


def make_phreatic(args: argparse.Namespace) -> Answer:
    project = session.make_phreatic(read(args), args.id)
    answer = edited(args, project, f"{args.id} is the phreatic line; every other water "
                                   "line is a head line")
    answer.lines += [line(record) for record in project.water_lines()]
    return answer


def update_condition(args: argparse.Namespace) -> Answer:
    project = read(args)
    record = session.find_condition(project, args.id)
    if record.kind == "impermeable":
        _only_impermeable(args)
        fields = given(args, "name", "active")
        target = _target(args)
        if target is not None:
            if target["on"] != "line":
                raise CommandError("an impermeable line is on --line X Y X Y ...")
            fields["points"] = target["points"]
        project = session.update_condition(project, args.id, **fields)
        return edited(args, project,
                      f"changed {line(session.find_condition(project, args.id))}")
    if record.kind in ("seepage", "flux"):
        noun = "seepage face" if record.kind == "seepage" else "flux"
        (_only_seepage if record.kind == "seepage" else _only_flux)(args)
        fields = given(args, "name", "active")
        if args.flux is not None:
            fields["value"] = args.flux
        target = _target(args)
        if target is not None:
            if target["on"] not in ("face", "line"):
                raise CommandError(f"a {noun} is on --face FACE or --line X Y X Y ...")
            fields.update(target)
        project = session.update_condition(project, args.id, **fields)
        return edited(args, project,
                      f"changed {line(session.find_condition(project, args.id))}")
    if args.seepage or args.flux is not None or args.impermeable:
        raise CommandError(f"{args.id} is a {record.kind.replace('_', ' ')} condition; "
                           "remove it and add a "
                           + ("seepage face" if args.seepage else "flux"
                              if args.flux is not None else "impermeable line")
                           + " instead")
    if record.kind == "displacement":
        return _update_support(args, project, record)
    if args.roller or args.fix is not None:
        raise CommandError(f"{args.id} is a water pressure; --roller and --fix are a "
                           "support's")
    fields = given(args, "name", "active", "is_fixed", "value", "reference_coordinate",
                   "pressure_tension_cut_off")
    if args.water_pressure is not None:
        fields["fluid_pressure_type"] = args.water_pressure
    fields.update(_phreatic(args))
    target = _target(args)
    if target is not None:
        fields.update(target)
    if (fields.get("fluid_pressure_type") == "Hydrostatic"
            and record.reference_coordinate is None and "reference_coordinate" not in fields):
        # As a new record is given it (`drafts.water_pressure_condition`).
        if project.water is None:
            raise CommandError("a Hydrostatic water pressure needs the level where its "
                               "pressure is zero: give --reference-coordinate Y")
        fields["reference_coordinate"] = project.water.y
    project = session.update_condition(project, args.id, **fields)
    return edited(args, project, f"changed {line(session.find_condition(project, args.id))}")


def _update_support(args: argparse.Namespace, project: Project, record) -> Answer:
    """`set` on a displacement condition: its target, and the components it holds."""
    if args.water_pressure is not None or args.is_fixed is False:
        raise CommandError(f"{args.id} is a support; --water-pressure and --initial are a "
                           "water pressure's")
    _only_water(args, "a support")
    fields = given(args, "name", "active")
    target = _target(args)
    if target is not None:
        fields.update(target)
    if args.is_fixed:
        fields["fixed"] = (True, True, True)
    elif args.fix is not None:
        fields["fixed"] = _components(args.fix)
    elif args.roller:
        moved = {"on": record.on, "face": record.face, "part": record.part,
                 "points": record.points}
        if target is not None:
            moved = {"face": None, "part": None, "points": None, **target}
        fields["fixed"] = drafts.displacement_condition(
            project, moved.pop("on"), roller=True, **moved).fixed
    project = session.update_condition(project, args.id, **fields)
    return edited(args, project, f"changed {line(session.find_condition(project, args.id))}")


def standard_conditions(args: argparse.Namespace) -> Answer:
    project = session.standard_conditions(read(args))
    answer = edited(args, project, "the standard supports: the bottom fixed, the sides on "
                                   "rollers")
    answer.lines += listed_lines(project)
    return answer


def soil_water_lines(project: Project) -> list[str]:
    """Each soil and the water it takes, as `boundary soil-water` prints it."""
    phreatic = [line.name for line in project.phreatic_lines()]
    default = ("the phreatic line its stage has on (" + ", ".join(phreatic) + ")"
               if len(phreatic) > 1 else f"the phreatic line {phreatic[0]}" if phreatic
               else "the phreatic line (there is none)")
    lines = {line.id: line for line in project.water_lines()}

    def said(water: str | None) -> str:
        if water is None:
            return default
        if water == INTERPOLATE:
            return "interpolated between the soils above and below it"
        if water == DRY:
            return "dry: its water pressure held at zero"
        return f"the head line {lines[water].name} ({water})"

    return [f"{soil}  {said(project.soil_water.get(soil))}"
            for soil in project.soil_part_keys()] or ["This model has no soil yet."]


def soil_water(args: argparse.Namespace) -> Answer:
    project = read(args)
    if args.soil is None:
        return Answer(data=dict(project.soil_water), lines=soil_water_lines(project))
    if args.water is None:
        raise CommandError("give the soil's water: the id of a water line, "
                           f"{INTERPOLATE}, {DRY}, or {DEFAULT_WATER} for the phreatic "
                           "line")
    water = None if args.water == DEFAULT_WATER else args.water
    project = session.set_soil_water(project, args.soil, water)
    answer = edited(args, project, f"soil {args.soil} takes "
                    + ("the phreatic line" if water is None else
                       "interpolated water" if water == INTERPOLATE else
                       "no water: it is dry" if water == DRY else
                       f"its water from {water}"))
    answer.lines += soil_water_lines(project)
    return answer


def _acceleration(text: str) -> float:
    """g in m/s2. `on` and `off` are refused with what decides the self weight now."""
    word = text.strip().lower()
    if word in ("on", "off"):
        raise argparse.ArgumentTypeError(
            "gravity has no switch: the initial stage's stress initialisation decides "
            "whether the self weight acts (stages P set initial --stress-initialisation "
            "k0|gravity|none). Give a number to set g, in m/s2")
    try:
        value = float(word)
    except ValueError:
        raise argparse.ArgumentTypeError(f"{text!r} is not a number (g in m/s2)") from None
    if not value > 0:
        raise argparse.ArgumentTypeError(f"g must be above 0 m/s2, not {text}")
    return value


def set_gravity(args: argparse.Namespace) -> Answer:
    project = read(args)
    if args.acceleration is None:
        return Answer(data=_gravity_data(project), lines=[_gravity_line(project)])
    project = session.set_gravity_acceleration(project, args.acceleration)
    target, where = written(args, project)
    return Answer(data={"file": str(target) if target else None, **_gravity_data(project)},
                  lines=[f"{_gravity_line(project)} {where}"])


def _gravity_data(project: Project) -> dict:
    return {"gravity": stages.gravity(project),
            "gravity_acceleration": project.gravity_acceleration}


def _gravity_line(project: Project) -> str:
    """As the GUI's command box says it (`frontend/js/boundary-conditions.js`
    `gravityLine`)."""
    g = f"g = {project.gravity_acceleration:g} m/s²"
    return (f"The self weight acts on every body, with {g}." if stages.gravity(project)
            else f"The self weight is off: the initial stage initialises no stresses ({g} "
                 "when it acts).")


def remove_condition(args: argparse.Namespace) -> Answer:
    project = read(args)
    record = session.find_condition(project, args.id)
    after = session.remove_condition(project, args.id, from_stages=args.from_stages)
    return edited(args, after,
                  f"removed {record.kind.replace('_', ' ')} condition {args.id}"
                  + unstaged(project, after, args.id))


def _target(args: argparse.Namespace) -> dict | None:
    """`on` and the field it names, from the one target option given, or None."""
    if args.domain:
        return {"on": "domain"}
    if args.face is not None:
        return {"on": "face", "face": args.face}
    if args.part is not None:
        return {"on": "part", "part": args.part}
    if args.line is not None:
        return {"on": "line", "points": coordinates(args.line, 2, "--line")}
    if args.point is not None:
        points = coordinates(args.point, 2, "--point")
        if len(points) != 1:
            raise CommandError("--point takes one point, x y")
        return {"on": "point", "points": points}
    return None


def _only_water(args: argparse.Namespace, what: str) -> None:
    """Refuse the water pressure's options on `what`."""
    given_options = [option for field, option in WATER_OPTIONS.items()
                     if getattr(args, field) is not None]
    if given_options:
        raise CommandError(f"{', '.join(given_options)} belong to a water pressure, not to "
                           f"{what}")


def _components(axes: list[str] | None) -> tuple[bool, bool, bool] | None:
    """`--fix x y` as the record's `fixed`."""
    if axes is None:
        return None
    return ("x" in axes, "y" in axes, "z" in axes)


def _phreatic(args: argparse.Namespace) -> dict:
    """`--phreatic-line` as the record's coordinate lists."""
    if args.phreatic_line is None:
        return {}
    points = coordinates(args.phreatic_line, 2, "--phreatic-line")
    return {"x_coordinates": [x for x, _ in points], "y_coordinates": [y for _, y in points]}


# ── Saying what a condition is ──────────────────────────────────────────────

def target(record) -> str:
    """Where `record` acts, in words."""
    if record.on == "domain":
        return "the whole soil"
    if record.on == "face":
        return f"the {record.face} face"
    if record.on == "part":
        return f"part {record.part}"
    where = " -> ".join(_xy(point) for point in record.points or [])
    return f"{record.on} {where}"


def prescribed(record) -> str:
    """What `record` prescribes, in words."""
    if record.kind == "displacement":
        held = [axis for axis, fixed in zip("xyz", record.fixed) if fixed]
        return "fixed in " + " ".join(held)
    if record.kind == "seepage":
        return "water may leave the soil here"
    if record.kind == "impermeable":
        return "no water flows through it"
    if record.kind == "flux":
        return (f"{record.value:g} into the soil" if record.value >= 0
                else f"{-record.value:g} out of the soil")
    if record.fluid_pressure_type == "Uniform":
        what = f"{record.value:g} uniform"
    elif record.fluid_pressure_type == "Hydrostatic":
        what = f"hydrostatic about {record.reference_coordinate:g} m"
    else:
        what = ("head line " if record.fluid_pressure_type == "Head_Line"
                else "phreatic line ") + " -> ".join(
            _xy(point) for point in zip(record.x_coordinates or [],
                                        record.y_coordinates or []))
    if record.fluid_pressure_type != "Uniform" and record.pressure_tension_cut_off:
        what += f", cut-off {record.pressure_tension_cut_off:g}"
    return what + (", fixed" if record.is_fixed else ", initial")


def line(record) -> str:
    """One condition, in a line of text."""
    return (f"{record.id}  {record.name}  {record.kind.replace('_', ' ')} on "
            f"{target(record)}; {prescribed(record)}"
            + ("" if record.active else "  (inactive)"))


def _xy(values) -> str:
    return "(" + ", ".join(f"{value:g}" for value in values) + ")"


def summary(project: Project) -> list[dict]:
    """The conditions as `show` lists them: id, kind and where."""
    return [{"id": c.id, "kind": c.kind, "on": target(c), "active": c.active}
            for c in condition_checks.listed(project)]
