"""`section`, `beam`, `wall`, `member`, `anchor`, `interface`, `load`, `normal-load`: the
structures of a model and the sections they are built with.

Each new structure starts where the GUI's Structure mode puts one (`core.model.drafts`):
a sheet pile down the middle of the section, an anchor raking back from a quarter of the
way down the pile, an interface on the first pile, a point or line load of nought, and
a surface load of 20 kN/m2 down. The first of a kind brings the GUI's default section
with it, and `section set` changes that section's numbers -- Kratos' variables, `NAME=VALUE` in the project's units, as a material's are.

What is a sheet pile in a section is a wall or a member in the solid model, so `beam`
works in 2D and `wall` and `member` in 3D. An anchor needs no structure: a head within a
metre of one is snapped onto it, because it becomes one of that structure's nodes, and a
head further away is a node of the soil mesh. Its tail is free, a node of the soil mesh,
unless `--tail-end fixed` makes it a pinned support. A strut is an anchor with a fixed
tail end: its head on the wall.
"""

from __future__ import annotations

import argparse

from cli.terminal.files import read
from cli.terminal.output import Answer, CommandError
from cli.terminal.words import (NAME_HELP, action, assignments, coordinates, edited, existing,
                                given, id_and_name, id_help, named_ids, noun)
from core import session
from core.model import drafts
from core.model.schemas import Project

KINDS = tuple(drafts.SECTION_DEFAULTS_SI)

SECTION_OPTIONS = {
    "spacing": ("beam", "anchor"), "tension_limit": ("anchor",),
    "compression_limit": ("anchor",), "material": ("interface",), "r_inter": ("interface",),
    "virtual_thickness": ("interface",), "permeability": ("interface",),
    "diameter": ("grout",), "interface": ("grout",), "contact_law": ("grout",),
}
"""The section fields only some kinds have, and which."""

CONTACT_LAWS = {"elastic": "GeoIncrementalLinearElasticInterfaceLaw",
                "coulomb": "GeoInterfaceCoulombLawPlaneStrain"}
"""`--contact-law`'s words, for the laws a grout's derived contact takes
(`GroutSection.contact_law`); a law's own name is taken as it is."""

NOUNS = {"beam": "sheet pile", "panel": "wall", "member": "member", "anchor": "anchor",
         "anchor3d": "anchor", "interface": "interface", "normal": "normal load",
         "point": "point load", "line": "line load", "surface": "surface load"}


def register(commands, common: argparse.ArgumentParser) -> None:
    _register_sections(commands, common)
    _register_beams(commands, common)
    _register_anchors(commands, common)
    _register_interfaces(commands, common)
    _register_loads(commands, common)


# ── section ─────────────────────────────────────────────────────────────────

def _register_sections(commands, common) -> None:
    sections = noun(commands, common, "section",
                    "list, add, change or remove the sections structures are built with")
    action(sections, common, "list", list_sections, writes=False)
    add = action(sections, common, "add", add_section, variables=True,
                 help="a section: the GUI's default of its kind, then NAME=VALUE variables "
                      "of its own")
    add.add_argument("kind", choices=KINDS,
                     help="beam (sheet piles and members), panel (walls), anchor, interface, "
                          "grout (the grout body of a grouted anchor tail, 2D)")
    add.add_argument("id", nargs="?", help=id_help())
    _section_fields(add)
    add.epilog = SECTION_VARIABLES
    change = action(sections, common, "set", update_section, variables=True,
                    help="change NAME=VALUE variables and the fields given")
    change.epilog = SECTION_VARIABLES
    existing(change, "section")
    change.add_argument("--kind", choices=KINDS, help="when two kinds share the id")
    _section_fields(change)
    change.add_argument("--unset", action="append", default=[], metavar="NAME",
                        help="leave this variable out, for the export to derive")
    remove = action(sections, common, "remove", remove_section)
    existing(remove, "section")
    remove.add_argument("--kind", choices=KINDS, help="when two kinds share the id")


SECTION_VARIABLES = (
    "Variables are NAME=VALUE words anywhere on the line: Kratos' names, in the project's "
    "units. An interface section takes INTERFACE_NORMAL_STIFFNESS and "
    "INTERFACE_SHEAR_STIFFNESS, stiffness per area; left out, the export derives them from "
    "the soil each stretch of the interface runs against (shear = G / virtual thickness, "
    "normal = 10 x shear). A Coulomb law (--law GeoInterfaceCoulombLawPlaneStrain) also "
    "reads GEO_COHESION and GEO_FRICTION_ANGLE, derived from the soil with --r-inter when "
    "left out, and the soil's GEO_ENABLE_TENSION_CUT_OFF; a linear elastic soil has no "
    "strength to give, so against one they have to be set. A Coulomb section given, by "
    "--law or --material, a linear elastic soil gets the Mohr-Coulomb defaults as its own, "
    "as the GUI gives them; set them after. Either law takes the soil's RETENTION_LAW, "
    "saturations and BIOT_COEFFICIENT when left out.")
"""What `section add` and `section set` say about their NAME=VALUE words."""


def _section_fields(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--name", help=NAME_HELP)
    parser.add_argument("--law", help="the Kratos constitutive law")
    parser.add_argument("--spacing", help="beam, anchor: out-of-plane centres, in metres")
    parser.add_argument("--tension-limit", help="anchor: the working limit, a force, or none")
    parser.add_argument("--compression-limit", help="anchor: a force, or none (a tendon)")
    parser.add_argument("--material",
                        help="interface: take the stiffness and strength from this material "
                             "along the whole interface (default, none: from the soil on "
                             "each side, stretch by stretch)")
    parser.add_argument("--r-inter",
                        help="interface: the factor on the soil's cohesion and tan(phi), 0 "
                             "to 1, or none for each soil's own (default: none); only a "
                             "Coulomb law reads the strength, the default elastic law reads "
                             "the stiffnesses only")
    parser.add_argument("--virtual-thickness",
                        help="interface: in metres (default: 1); a derived stiffness is the "
                             "soil's shear modulus over it")
    parser.add_argument("--permeability", choices=("Neutral", "Drain", "Impermeable"),
                        help="interface")
    parser.add_argument("--diameter",
                        help="grout: the grout body's diameter, in metres; its area and "
                             "perimeter are of it")
    parser.add_argument("--interface",
                        help="grout: the interface section its contact with the soil is "
                             "built with, or none (default: one derived from the soil "
                             "around it, of --contact-law)")
    parser.add_argument("--contact-law",
                        help="grout: the law of the contact derived from the soil when it "
                             "has no --interface: elastic (default), its stiffness the "
                             "soil's, or coulomb, which slips at the soil's strength reduced "
                             "by its Rinter; a linear elastic soil has none to give")


def list_sections(args: argparse.Namespace) -> Answer:
    project = read(args)
    rows, lines = [], []
    for kind, field in drafts.SECTION_FIELDS.items():
        for section in getattr(project, field):
            rows.append({"kind": kind, **section.model_dump(mode="json")})
            line = (f"{kind}  {section.id}  {section.name}  {section.constitutive_law}, "
                    f"{len(section.variables)} variables")
            if kind == "interface":
                line += "; " + _interface_stiffness(section)
            lines.append(line)
    return Answer(data=rows, lines=lines or ["No sections yet."])


def _interface_stiffness(section) -> str:
    """The two stiffnesses as typed, or that the export derives them -- the GUI's two
    stiffness rows say the same."""
    typed = [(label, section.number(name)) for label, name in
             (("normal", "INTERFACE_NORMAL_STIFFNESS"), ("shear", "INTERFACE_SHEAR_STIFFNESS"))]
    return ", ".join(f"{label} stiffness {value:g}" if value is not None
                     else f"{label} stiffness derived from the soil"
                     for label, value in typed)


@named_ids(required=True)
def add_section(args: argparse.Namespace) -> Answer:
    project = read(args)
    section = drafts.section(project, args.kind, args.id, name=args.name)
    project = session.add_section(project, args.kind, section)
    fields = _section_values(args, args.kind)
    variables = assignments(args.variables)
    notes: list[str] = []
    if fields or variables:
        project = session.update_section(project, args.id, kind=args.kind,
                                         variables=variables, notes=notes, **fields)
    answer = edited(args, project, f"added {args.kind} section ({id_and_name(section)})")
    answer.lines += notes
    return answer


def update_section(args: argparse.Namespace) -> Answer:
    project = read(args)
    kind, _ = session.find_section(project, args.id, args.kind)
    fields = _section_values(args, kind)
    if args.name is not None:
        fields["name"] = args.name
    notes: list[str] = []
    project = session.update_section(project, args.id, kind=kind,
                                     variables=assignments(args.variables),
                                     unset=args.unset, notes=notes, **fields)
    answer = edited(args, project, f"changed {kind} section {args.id}")
    answer.lines += notes
    return answer


def remove_section(args: argparse.Namespace) -> Answer:
    project = read(args)
    kind, _ = session.find_section(project, args.id, args.kind)
    return edited(args, session.remove_section(project, args.id, kind),
                  f"removed {kind} section {args.id}")


def _section_values(args: argparse.Namespace, kind: str) -> dict:
    """The section fields the command line gave, by their schema names, refused for a
    kind that does not have them. `none` clears an optional one."""
    out = {}
    if args.law is not None:
        out["constitutive_law"] = args.law
    for field, kinds in SECTION_OPTIONS.items():
        word = getattr(args, field)
        if word is None:
            continue
        option = "--" + field.replace("_", "-")
        if kind not in kinds:
            raise CommandError(f"{option} is not a field of a {kind} section; it is a "
                               f"field of a {' or '.join(kinds)} section.")
        if field in ("material", "permeability", "interface"):
            out[field] = None if word.lower() == "none" else word
        elif field == "contact_law":
            out[field] = CONTACT_LAWS.get(word.lower(), word)
        else:
            out[field] = _number(word, option)
    return out


def _number(word: str, option: str) -> float | None:
    if word.lower() == "none":
        return None
    try:
        return float(word)
    except ValueError:
        raise CommandError(f"{option} takes a number, or none") from None


# ── beam, wall, member ──────────────────────────────────────────────────────

def _register_beams(commands, common) -> None:
    for name, kind, help in (
            ("beam", "beam", "sheet piles, in a 2D section"),
            ("wall", "panel", "walls, in the solid model: a plan footprint swept down"),
            ("member", "member", "piles, king posts and struts in the solid model")):
        actions = noun(commands, common, name, f"list, add, change or remove {help}")
        listed = action(actions, common, "list", list_structures, writes=False)
        listed.set_defaults(kinds=(kind,))
        add = action(actions, common, "add", add_structure,
                     help=f"a {NOUNS[kind]}; with no geometry, where the GUI puts a new one")
        add.add_argument("id", nargs="?", help=id_help("the first free one"))
        _beam_fields(add, kind)
        add.set_defaults(kinds=(kind,))
        change = action(actions, common, "set", update_structure)
        existing(change, name)
        _beam_fields(change, kind)
        _active(change)
        change.set_defaults(kinds=(kind,))
        remove = action(actions, common, "remove", remove_structure)
        existing(remove, name)
        remove.set_defaults(kinds=(kind,))


def _beam_fields(parser: argparse.ArgumentParser, kind: str) -> None:
    parser.add_argument("--name", help=NAME_HELP)
    parser.add_argument("--section", help="the section it is built with (default: the "
                                          "first there is, or the GUI's default)")
    if kind == "panel":
        parser.add_argument("--footprint", nargs="+", metavar="N",
                            help="its plan outline, x z ... , or @file")
        parser.add_argument("--top", type=float, help="the level it hangs from")
        parser.add_argument("--toe", type=float, help="the level of its toe")
    else:
        parser.add_argument("--points", nargs="+", metavar="N",
                            help=("x y ..." if kind == "beam" else "x y z ...")
                            + " as plain numbers, or @file")


def _active(parser: argparse.ArgumentParser) -> None:
    switch = parser.add_mutually_exclusive_group()
    switch.add_argument("--active", dest="active", action="store_const", const=True,
                        help="export it")
    switch.add_argument("--inactive", dest="active", action="store_const", const=False,
                        help="keep it in the project, but do not export it")


# ── anchor ──────────────────────────────────────────────────────────────────

def _register_anchors(commands, common) -> None:
    actions = noun(commands, common, "anchor",
                   "list, add, change or remove anchors and struts")
    listed = action(actions, common, "list", list_structures, writes=False)
    listed.set_defaults(kinds=("anchor", "anchor3d"))
    add = action(actions, common, "add", add_structure,
                 help="an anchor: the head snapped onto a structure within 1 m, else "
                      "in the soil; the tail 10 m back and down at 35 degrees unless "
                      "given, and free unless --tail-end fixed")
    add.add_argument("id", nargs="?", help=id_help("the first free one"))
    _anchor_fields(add)
    add.set_defaults(kinds=("anchor", "anchor3d"))
    change = action(actions, common, "set", update_structure)
    existing(change, "anchor")
    _anchor_fields(change)
    _active(change)
    change.set_defaults(kinds=("anchor", "anchor3d"))
    remove = action(actions, common, "remove", remove_structure)
    existing(remove, "anchor")
    remove.set_defaults(kinds=("anchor", "anchor3d"))


def _anchor_fields(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--name", help=NAME_HELP)
    parser.add_argument("--section", help="its tendon (default: the first there is)")
    parser.add_argument("--head", nargs="+", metavar="N",
                        help="x y in 2D, x y z in 3D: on a pile, a wall or a member "
                             "(snapped within 1 m), or in the soil")
    parser.add_argument("--tail", nargs="+", metavar="N", help="the far end")
    parser.add_argument("--head-end", choices=drafts.ANCHOR_ENDS,
                        help="free: the head is attached to the mesh, a node of the "
                             "structure it is on or of the soil (a new anchor's); fixed: "
                             "the head is held in place, joined to nothing and not snapped")
    parser.add_argument("--tail-end", choices=drafts.TAIL_ENDS,
                        help="free: the tail is attached to the mesh, a node of the soil "
                             "(a new anchor's); fixed: the tail is held in place and "
                             "joined to nothing; grouted (2D): the last --grout-length "
                             "metres are a grout body bonded to the soil")
    parser.add_argument("--grout",
                        help="a grouted tail's grout section (default: the first there is, "
                             "or a new default one)")
    parser.add_argument("--grout-length", type=float, metavar="M",
                        help="a grouted tail's bonded length, in metres from the tail "
                             "(default: a third of the anchor)")
    parser.add_argument("--prestress", type=float,
                        help="TRUSS_PRESTRESS_PK2, a stress, positive in tension")


# ── interface ───────────────────────────────────────────────────────────────

def _register_interfaces(commands, common) -> None:
    actions = noun(commands, common, "interface",
                   "list, add, change or remove interfaces (2D only)")
    listed = action(actions, common, "list", list_structures, writes=False)
    listed.set_defaults(kinds=("interface",))
    add = action(actions, common, "add", add_structure,
                 help="an interface on a sheet pile (default: the first), or a free line "
                      "with --points")
    add.add_argument("id", nargs="?", help=id_help("the first free one"))
    _interface_fields(add)
    add.set_defaults(kinds=("interface",))
    change = action(actions, common, "set", update_structure)
    existing(change, "interface")
    _interface_fields(change, whole=True)
    _active(change)
    change.set_defaults(kinds=("interface",))
    remove = action(actions, common, "remove", remove_structure)
    existing(remove, "interface")
    remove.set_defaults(kinds=("interface",))


def _interface_fields(parser: argparse.ArgumentParser, whole: bool = False) -> None:
    parser.add_argument("--name", help=NAME_HELP)
    parser.add_argument("--section", help="its contact properties (default: the first)")
    place = parser.add_mutually_exclusive_group()
    place.add_argument("--structure", help="the sheet pile it follows")
    place.add_argument("--points", nargs="+", metavar="N",
                       help="a free line x y ..., splitting soil from soil")
    parser.add_argument("--from", dest="stretch_from", nargs=2, type=float,
                      metavar=("X", "Y"),
                      help="on a sheet pile: where the interface starts (default: the "
                           "pile's first point); moved onto the pile, at most "
                           f"{drafts.STRETCH_SNAP:g} m away")
    parser.add_argument("--to", dest="stretch_to", nargs=2, type=float,
                        metavar=("X", "Y"),
                        help="on a sheet pile: where the interface ends (default: the "
                             "pile's last point)")
    if whole:
        parser.add_argument("--whole-pile", action="store_true",
                          help="hold the whole pile again, not the part between From "
                               "and To")
    parser.add_argument("--side", choices=("both", "left", "right", "below", "above"),
                        help="which soil is detached, as on the screen: left (-x) or "
                             "right (+x) of a steep line, below or above a flat one")


# ── load, normal-load ───────────────────────────────────────────────────────

def _register_loads(commands, common) -> None:
    actions = noun(commands, common, "load", "list, add, change or remove loads")
    listed = action(actions, common, "list", list_structures, writes=False)
    listed.set_defaults(kinds=("point", "line", "surface"))
    add = action(actions, common, "add", add_structure,
                 help="a load, of nought unless --components says otherwise for a "
                      "point or a line (2D), 20 kN/m2 down for a surface (3D)")
    add.add_argument("load_kind", choices=("point", "line", "surface"),
                     help="the kind of load: point or line in 2D, surface in 3D")
    add.add_argument("id", nargs="?", help=id_help("the first free load_<n>"))
    _load_fields(add)
    add.set_defaults(kinds=("point", "line", "surface"))
    change = action(actions, common, "set", update_structure)
    existing(change, "load")
    _load_fields(change)
    _active(change)
    change.set_defaults(kinds=("point", "line", "surface"))
    remove = action(actions, common, "remove", remove_structure)
    existing(remove, "load")
    remove.set_defaults(kinds=("point", "line", "surface"))

    actions = noun(commands, common, "normal-load",
                   "list, add, change or remove pressures normal to a line (2D only)")
    listed = action(actions, common, "list", list_structures, writes=False)
    listed.set_defaults(kinds=("normal",))
    add = action(actions, common, "add", add_structure,
                 help="a pressure normal to a line: uniform, or hydrostatic from the water")
    add.add_argument("id", nargs="?", help=id_help("the first free one"))
    _normal_load_fields(add)
    add.set_defaults(kinds=("normal",))
    change = action(actions, common, "set", update_structure)
    existing(change, "normal load", "normal-load")
    _normal_load_fields(change)
    _active(change)
    change.set_defaults(kinds=("normal",))
    remove = action(actions, common, "remove", remove_structure)
    existing(remove, "normal load", "normal-load")
    remove.set_defaults(kinds=("normal",))


def _load_fields(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--name", help=NAME_HELP)
    parser.add_argument("--at", type=float, nargs=2, metavar=("X", "Y"), help="point")
    parser.add_argument("--x", type=float, nargs=2, metavar=("FROM", "TO"),
                        help="line, surface")
    parser.add_argument("--z", type=float, nargs=2, metavar=("FROM", "TO"), help="surface")
    parser.add_argument("--y", type=float,
                        help="line, surface: its level (default: the top of the model); "
                             "a sloping line: its level at the first --x")
    parser.add_argument("--y1", type=float,
                        help="line: its level at the second --x, for a load on a "
                             "sloping line (default: level)")
    parser.add_argument("--components", type=float, nargs="+", metavar="F",
                        help="x y in 2D, x y z in 3D, in the project's units: N or kN for "
                             "a point, N/m or kN/m for a line, Pa or kPa for a surface; "
                             "down is negative")


def _normal_load_fields(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--name", help=NAME_HELP)
    parser.add_argument("--points", nargs="+", metavar="N",
                        help="the line, x y ...; it presses on the soil on the right of "
                             "the line as drawn, where its arrows point in the GUI")
    kind = parser.add_mutually_exclusive_group()
    kind.add_argument("--hydrostatic", dest="hydrostatic", action="store_const", const=True,
                      help="from the water level down, as the water pressure on a face")
    kind.add_argument("--uniform", dest="hydrostatic", action="store_const", const=False,
                      help="--pressure everywhere along the line")
    parser.add_argument("--pressure", type=float,
                        help="a stress, compression positive, for a uniform load")
    parser.add_argument("--reference-coordinate", type=float, metavar="Y",
                        help="a hydrostatic load's water level, in metres (default: the "
                             "project's, copied into the load)")


# ── list, add, set, remove ──────────────────────────────────────────────────

def _records(project: Project, kinds: tuple[str, ...]) -> list:
    if "point" in kinds:
        # The loads of this dimension, as the GUI's tree lists them: a pad kept from the
        # solid model is not a load of the section, nor its line one of the solid model.
        kinds = ("point", "line") if project.dimension == 2 else ("surface",)
    return [record for field in session.STRUCTURES for record in getattr(project, field)
            if record.kind in kinds]


def list_structures(args: argparse.Namespace) -> Answer:
    project = read(args)
    records = _records(project, args.kinds)
    return Answer(data=[record.model_dump(mode="json") for record in records],
                  lines=[_line(record) for record in records]
                  or [f"No {NOUNS[args.kinds[0]]}s yet."])


@named_ids()
def add_structure(args: argparse.Namespace) -> Answer:
    project = read(args)
    record = _drafted(project, args)
    section = drafts.section_for(project, record)
    kind = drafts.section_kind(record)
    if section is not None and kind is not None and getattr(args, "section", None) is not None:
        library = getattr(project, drafts.SECTION_FIELDS[kind])
        raise CommandError(
            f"there is no {kind} section {args.section!r}; there are: "
            + (", ".join(s.id for s in library) or "none")
            + f". Add one first: kratos-cli section {args.project} add {kind} {args.section}")
    grout = _new_grout(project, record, args)
    if grout is not None:
        project = session.add_section(project, "grout", grout)
    project = session.add_structure(project, record, section)
    answer = edited(args, project, f"added {NOUNS[record.kind]} ({id_and_name(record)})")
    if grout is not None:
        answer.lines.append(f"with a new grout section ({id_and_name(grout)})")
    if section is not None:
        answer.lines.append(
            f"with a new {drafts.section_kind(record)} section ({id_and_name(section)}); "
            f"change it with `kratos-cli section {args.project} set "
            f"{section.id} NAME=VALUE ...`")
    return answer


def _new_grout(project: Project, record, args: argparse.Namespace):
    """The default grout section a new grouted anchor brings, when the project has none
    yet -- as the GUI's anchor tool adds one (`App.Anchors.groutsFor`) -- or None."""
    if record.kind != "anchor" or not record.grouted:
        return None
    if _has_grout(project, record.grout):
        return None
    if args.grout is not None:
        raise CommandError(
            f"there is no grout section {args.grout!r}; there are: "
            + (", ".join(s.id for s in project.grout_sections) or "none")
            + f". Add one first: kratos-cli section {args.project} add grout {args.grout}")
    return drafts.section(project, "grout", record.grout)


def _has_grout(project: Project, id: str | None) -> bool:
    return any(s.id == id for s in project.grout_sections)


def _grout_fields(project: Project, record, fields: dict, args: argparse.Namespace) -> None:
    """A grout and a grout length for an anchor `anchor set` makes or keeps grouted:
    the ones given, else its own, else the first grout section and a third of it."""
    if "grout" not in fields and record.grout is None:
        if not project.grout_sections:
            raise CommandError(
                f"there is no grout section yet. Add one first: kratos-cli section "
                f"{args.project} add grout")
        fields["grout"] = project.grout_sections[0].id
    grout = fields.get("grout", record.grout)
    if not _has_grout(project, grout):
        raise CommandError(f"there is no grout section {grout!r}; there are: "
                           + (", ".join(s.id for s in project.grout_sections) or "none"))
    head, tail = fields.get("head", record.head), fields.get("tail", record.tail)
    if "grout_length" not in fields and not record.grout_length > 0:
        fields["grout_length"] = drafts.default_grout_length(head, tail)
    problem = drafts.grout_problem(head, tail, fields.get("grout_length", record.grout_length))
    if problem:
        raise CommandError(problem)


def update_structure(args: argparse.Namespace) -> Answer:
    project = read(args)
    record = _own(project, args.id, args.kinds)
    fields = _fields(project, record, args)
    return edited(args, session.update_structure(project, args.id, **fields),
                  f"changed {NOUNS[record.kind]} {args.id}")


def remove_structure(args: argparse.Namespace) -> Answer:
    project = read(args)
    record = _own(project, args.id, args.kinds)
    return edited(args, session.remove_structure(project, args.id),
                  f"removed {NOUNS[record.kind]} {args.id}")


def _own(project: Project, id: str, kinds: tuple[str, ...]):
    """The structure `id`, which has to be of this command's kinds."""
    record = session.find_structure(project, id)
    if record.kind not in kinds:
        command = {"beam": "beam", "panel": "wall", "member": "member", "anchor": "anchor",
                   "anchor3d": "anchor", "interface": "interface",
                   "normal": "normal-load"}.get(record.kind, "load")
        noun = NOUNS[record.kind]
        article = "an" if noun[0] in "aeiou" else "a"
        raise CommandError(f"{id} is {article} {noun}; use `kratos-cli {command}`")
    return record


def _drafted(project: Project, args: argparse.Namespace):
    """The new structure the command line describes, started as the GUI starts one."""
    kind = args.kinds[0]
    named = {"id": args.id, "name": args.name}
    if kind == "beam":
        return drafts.sheet_pile(project, _points(args.points, 2), section=args.section,
                                 **named)
    if kind == "panel":
        return drafts.wall(project, _points(args.footprint, 2, "--footprint"),
                           section=args.section, top=args.top, toe=args.toe, **named)
    if kind == "member":
        return drafts.member(project, _points(args.points, 3), section=args.section,
                             **named)
    if kind == "anchor":
        width = _width(project)
        return drafts.anchor(project, _point(args.head, width, "--head"),
                             _point(args.tail, width, "--tail"), section=args.section,
                             prestress=args.prestress or 0.0,
                             head_end=args.head_end or "free",
                             tail_end=args.tail_end or "free", grout=args.grout,
                             grout_length=args.grout_length, **named)
    if kind == "interface":
        return drafts.interface(project, args.structure, _points(args.points, 2),
                                side=args.side, section=args.section,
                                stretch_from=args.stretch_from,
                                stretch_to=args.stretch_to, **named)
    if kind == "normal":
        return drafts.normal_load(project, _points(args.points, 2),
                                  hydrostatic=bool(args.hydrostatic),
                                  pressure=args.pressure or 0.0,
                                  reference_coordinate=args.reference_coordinate, **named)
    components = _components(project, args.components)
    if args.load_kind == "point":
        return drafts.point_load(project, args.at, components=components, **named)
    if args.load_kind == "line":
        return drafts.line_load(project, args.x, y=args.y, y1=args.y1,
                                 components=components, **named)
    return drafts.surface_load(project, args.x, args.z, components=components, **named)


def _fields(project: Project, record, args: argparse.Namespace) -> dict:
    """The fields of `record` the command line changes, by their schema names."""
    fields = given(args, "name", "active")
    if getattr(args, "section", None) is not None:
        fields["section"] = args.section
    kind = record.kind
    if kind in ("beam", "member") and args.points is not None:
        fields["points"] = coordinates(args.points, 2 if kind == "beam" else 3)
    if kind == "panel":
        if args.footprint is not None:
            fields["footprint"] = coordinates(args.footprint, 2, "--footprint")
        fields.update({name: value for name, value in
                       (("y_top", args.top), ("y_toe", args.toe)) if value is not None})
    if kind in ("anchor", "anchor3d"):
        width = 2 if kind == "anchor" else 3
        fields.update(given(args, "prestress", "head_end", "tail_end", "grout",
                            "grout_length"))
        head_end = fields.get("head_end", record.head_end)
        if args.head is not None:
            fields["head"] = drafts.anchor_head(project, _point(args.head, width, "--head"),
                                                head_end)
        if args.tail is not None:
            fields["tail"] = _point(args.tail, width, "--tail")
        tail_end = fields.get("tail_end", record.tail_end)
        problem = (drafts.head_problem(project, fields.get("head", record.head), head_end)
                   or drafts.tail_end_problem(project, tail_end,
                                              fields.get("tail", record.tail)))
        if problem:
            raise CommandError(problem)
        if tail_end == "grouted":
            _grout_fields(project, record, fields, args)
    if kind == "interface":
        if args.structure is not None:
            fields.update(structure=args.structure, points=None, stretch=None)
        if args.points is not None:
            fields.update(structure=None, points=coordinates(args.points, 2),
                          stretch=None)
        part = args.stretch_from is not None or args.stretch_to is not None
        if args.whole_pile and part:
            raise CommandError("--whole-pile holds the whole pile; leave out --from and "
                               "--to, or leave out --whole-pile")
        if args.whole_pile:
            fields["stretch"] = None
        if part:
            fields["stretch"] = _stretch(project, record, args)
        fields.update(given(args, "side"))
    if kind == "normal":
        if args.points is not None:
            fields["points"] = coordinates(args.points, 2)
        if args.hydrostatic is not None:
            fields["fluid_pressure_type"] = "Hydrostatic" if args.hydrostatic else "Uniform"
        fields.update(given(args, "pressure", "reference_coordinate"))
        # A load made hydrostatic takes the project's level as a new one does
        # (`drafts.normal_load`), so it says what it is measured from.
        if (args.hydrostatic and record.reference_coordinate is None
                and "reference_coordinate" not in fields and project.water is not None):
            fields["reference_coordinate"] = project.water.y
    if kind in ("point", "line", "surface"):
        if args.at is not None:
            fields["x"], fields["y"] = args.at
        if args.x is not None:
            fields["x0"], fields["x1"] = sorted(args.x)
            if kind == "line" and args.x[1] < args.x[0]:
                # The levels go with the ends they were given for.
                y, y1 = (record.y if args.y is None else args.y,
                         record.end_y if args.y1 is None else args.y1)
                args.y, args.y1 = y1, y
        if args.z is not None:
            fields["z0"], fields["z1"] = sorted(args.z)
        if args.y is not None and kind != "point":
            fields["y"] = args.y
        if getattr(args, "y1", None) is not None and kind == "line":
            fields["y1"] = args.y1
        if args.components is not None:
            fields["components"] = _components(project, args.components,
                                               3 if kind == "surface" else 2)
    return fields


def _stretch(project: Project, record, args: argparse.Namespace):
    """From and To of `interface set`, snapped onto the pile: the one not given stays
    where it was, or at the pile's end."""
    structure = args.structure or record.structure
    pile = next((b for b in project.sheet_piles if b.id == structure), None)
    if pile is None:
        raise CommandError("--from and --to are points on a sheet pile; this interface "
                           "follows its own points. Give --structure too.")
    now = (record.stretch if record.structure == pile.id and record.stretch
           else (pile.points[0], pile.points[-1]))
    return drafts.stretch(pile, args.stretch_from or now[0], args.stretch_to or now[1])


def _width(project: Project) -> int:
    return 2 if project.dimension == 2 else 3


def _points(words: list[str] | None, size: int, option: str = "--points"):
    return None if words is None else coordinates(words, size, option)


def _point(words: list[str] | None, size: int, option: str):
    if words is None:
        return None
    points = coordinates(words, size, option)
    if len(points) != 1:
        raise CommandError(f"{option} takes one point, {size} numbers")
    return points[0]


def _components(project: Project, values: list[float] | None, size: int | None = None):
    if values is None:
        return None
    size = size or _width(project)
    if len(values) != size:
        raise CommandError(f"--components takes {size} numbers here: "
                           + ("x y" if size == 2 else "x y z"))
    return tuple(values)


def _line(record) -> str:
    """One structure, in a line of text."""
    kind = record.kind
    where = ""
    if kind in ("beam", "member", "normal") or (kind == "interface" and record.points):
        where = " -> ".join(_xy(point) for point in record.points)
    elif kind == "panel":
        where = (" -> ".join(_xy(point) for point in record.footprint)
                 + f", {record.y_top:g} .. {record.y_toe:g}")
    elif kind in ("anchor", "anchor3d"):
        where = (f"{_xy(record.head)} -> {_xy(record.tail)}, head {record.head_end}, "
                 f"tail {record.tail_end}")
        if kind == "anchor" and record.grouted:
            where += f" ({record.grout}, {record.grout_length:g} m)"

    elif kind == "interface":
        where = f"along {record.structure}"
        if record.stretch is not None:
            where += f" from {_xy(record.stretch[0])} to {_xy(record.stretch[1])}"
        where += f", {record.side}"
    elif kind == "point":
        where = f"at {_xy((record.x, record.y))}"
    elif kind == "line":
        where = (f"x {record.x0:g} .. {record.x1:g} at y {record.y:g}" if record.level
                 else f"{_xy((record.x0, record.y))} -> {_xy((record.x1, record.end_y))}")
    elif kind == "surface":
        where = f"x {record.x0:g} .. {record.x1:g}, z {record.z0:g} .. {record.z1:g}"
    if kind in ("point", "line", "surface"):
        where += "; " + _xy(record.components)
    if kind == "normal":
        where += (f"; {record.pressure:g} uniform" if record.fluid_pressure_type == "Uniform"
                  else "; hydrostatic about the water level"
                  if record.reference_coordinate is None
                  else f"; hydrostatic about {record.reference_coordinate:g} m")
    section = f"  section {record.section}" if hasattr(record, "section") else ""
    side = f", {record.side}" if kind == "interface" and record.points else ""
    return (f"{record.id}  {record.name}  {where}{side}{section}"
            + ("" if record.active else "  (inactive)"))


def _xy(values) -> str:
    return "(" + ", ".join(f"{value:g}" for value in values) + ")"
