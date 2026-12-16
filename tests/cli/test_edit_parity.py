"""One edit, made on the command line and made in the GUI, gives one project.

The two front ends save the same project file through `core.session`, but they do not
make an edit the same way. `kratos-cli anchor FILE remove strut` calls
`session.remove_structure`; the GUI's Delete works out the new list in JavaScript and
sends it (`PATCH /api/project/structures` -> `session.replace_structures`). What else
the Delete takes with it -- a record, a part out of the stages -- it asks the server
first (`GET /api/project/deletion` -> `session.deletion`), which the fixture holds too. A rule kept
in one path and not the other is a project one front end makes and the other refuses,
as the mesh size of a deleted body was.

Each case is one Delete the GUI offers, found in its code by
`test_every_delete_the_gui_offers_is_a_case`. This module holds the server half: the
command line, and the route given what the GUI sends, end on the same project, or both
refuse. `frontend/tests/test-edits.js` holds the browser half: the GUI, driven the way
the user drives it, sends exactly that request. The request is the one document both
are held to, `frontend/tests/fixtures/edits.js`, written from here:

    python tests/cli/test_edit_parity.py --write

The GUI offers no Delete of a section (`kratos-cli section remove`): a section is
removed on the command line only.
"""

from __future__ import annotations

import json
import pathlib
import re
import sys
from dataclasses import dataclass
from typing import Callable

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

import pytest   # noqa: E402
from fastapi.testclient import TestClient   # noqa: E402

from backend.main import app   # noqa: E402
from core import session   # noqa: E402
from core.model.schemas import Project   # noqa: E402
from tests.models import edits   # noqa: E402
from tests.models.excavation import excavation_project   # noqa: E402

FIXTURE = ROOT / "frontend" / "tests" / "fixtures" / "edits.js"
GUI = ROOT / "frontend" / "js"

HEADER = '''/* Generated fixture -- each Delete the GUI offers, with the request it sends.
   tests/cli/test_edit_parity.py checks that the command line, and the route given this
   request, end on the same project; frontend/tests/test-edits.js checks that the GUI
   sends exactly this request.
   Not hand-edited. `python tests/cli/test_edit_parity.py --write` rebuilds it. */
window.EDITS_FIXTURE =
'''

STRUCTURES = "/api/project/structures"

BOX = {"kind": "box", "origin": [0, -5, 0], "size": [2, 2, 2]}
BRICK = {"brep_path": "drawn.brep", "bbox": [0, -5, 0, 2, -3, 2]}
"""A drawn box, and what the gmsh worker would answer for it: no gmsh runs here."""


def _pit(*taken_out: str, staged: bool = False) -> Project:
    """The test pit with `edits.SIZED`, less the structures `taken_out` first."""
    project = excavation_project(staged=staged)
    for id in taken_out:
        project = session.remove_structure(project, id)
    return edits.sized(project)


def _with_a_spare_material() -> Project:
    """A material no layer uses, which is the only kind the GUI lets go."""
    project = _pit()
    spare = project.materials[0].model_copy(update={"id": "m_spare", "name": "Spare"})
    return project.model_copy(update={"materials": [*project.materials, spare]})


def _with_a_spare_tendon() -> Project:
    """A tendon no anchor or stage is made of, which is the only kind the Structural
    materials window lets go."""
    project = _pit()
    spare = project.anchor_sections[0].model_copy(update={"id": "t_spare",
                                                          "name": "Spare tendon"})
    return project.model_copy(update={"anchor_sections": [*project.anchor_sections, spare]})


def _with_a_drawn_box() -> Project:
    built, _ = session.with_created_part(excavation_project(staged=False), BOX, BRICK)
    return edits.sized(built)


def _switched_in_a_stage(project: Project, key: str) -> Project:
    """`project` with its stage `install_sheetpile` switching `key` off as well."""
    listed = [stage.model_copy(deep=True) for stage in project.stages]
    for stage in listed:
        if stage.id == "install_sheetpile":
            stage.deactivate.append(key)
    return project.model_copy(update={"stages": listed})


def _staged_with_a_drawn_box() -> Project:
    built, _ = session.with_created_part(excavation_project(staged=True), BOX, BRICK)
    return edits.sized(_switched_in_a_stage(built, "drawn_0"))


def _staged_with_a_short_pile() -> Project:
    """The staged pit with its pile ending above the middle layer's bottom: without that
    layer the top layer reaches below the toe, and the lowest lift joins the retained
    soil (the workshop's case)."""
    return session.update_structure(_pit(staged=True), "sheetpile",
                                    points=[(6.0, 0.0), (6.0, -8.0)])


def _staged_with_a_lower_phreatic_line() -> Project:
    """The staged pit with two water lines, the lower one the phreatic line from the
    second dig on (`Stage.phreatic_line`), as for a pit pumped dry."""
    from core.model import drafts

    project = _pit(staged=True)
    x0, x1 = project.domain.x0, project.domain.x1
    for id, y in (("high", -1.0), ("low", -6.0)):
        project = session.add_condition(project, drafts.water_line(
            project, [[x0, y], [x1, y]], id=id))
    return session.set_stage_phreatic(project, "dig_2", "low")


PROJECTS: dict[str, Callable[[], Project]] = {
    "pit": _pit,
    "pit without strut or contact": lambda: _pit("strut", "wall_contact"),
    "staged pit": lambda: _pit(staged=True),
    "pit with a spare material": _with_a_spare_material,
    "pit with a spare tendon": _with_a_spare_tendon,
    "pit with a drawn box": _with_a_drawn_box,
    "staged pit with a support a stage switches":
        lambda: _switched_in_a_stage(_pit(staged=True), "roller_front"),
    "staged pit with a drawn box a stage switches": _staged_with_a_drawn_box,
    "staged pit with a short pile": _staged_with_a_short_pile,
    "staged pit with a lower phreatic line": _staged_with_a_lower_phreatic_line,
}


def _structures(field: str, sections: str | None) -> Callable[[dict, str], dict]:
    """A Structure-mode Delete (`beams.js`, `anchors.js`, `interfaces.js`,
    `normal-loads.js` `remove`): the loads as they are, the list without the record,
    and its section library as it is."""
    def body(project: dict, id: str) -> dict:
        lists = {field: edits.without(project[field], id)}
        if sections:
            lists[sections] = project[sections]
        return edits.structures_sent(project, **lists)
    return body


def _loads(project: dict, id: str) -> dict:
    """`loads.js` `remove`."""
    return {"loads": edits.without(project["loads"], id)}


def _conditions(project: dict, id: str) -> dict:
    """`boundary-conditions.js` `remove`."""
    return {"boundary_conditions": edits.without(project["boundary_conditions"], id)}


def _lines(project: dict, id: str) -> dict:
    """`lines.js` `remove`."""
    return {"lines": edits.without(project["lines"], id)}


def _layers_from_the_tree(project: dict, id: str) -> dict:
    """The Model explorer's Delete on a layer (`SoilLayersDialog.removeById`, then
    `App.commitSelectionEdit`): the stack, with the domain, the water and the custom
    parts that are edited from the same panel."""
    return {"layers": edits.stack_without(project["layers"], id),
            "domain": project["domain"], "water": project["water"],
            "custom_parts": project["custom_parts"]}


def _stages(project: dict, id: str) -> dict:
    """`stages.js` `removed`, sent by the stage list's Delete: its children start from
    its parent."""
    gone = next(stage for stage in project["stages"] if stage["id"] == id)
    stages = json.loads(json.dumps(edits.without(project["stages"], id)))
    for stage in stages:
        if stage["parent"] == id:
            stage["parent"] = gone["parent"]
    return {"stages": stages}


def _deletion(project: dict, kind: str, key: str) -> dict:
    """What the server says the GUI's Delete takes with it, before it asks
    (`GET /api/project/deletion`, `session.deletion`)."""
    return session.deletion(Project.model_validate(project), kind, key)


def _key(kind: str, id: str) -> str:
    """The key the GUI deletes by: a layer's part key, `water` for the water level, else
    the record's id."""
    return f"soil_{id}" if kind == "layer" else "water" if kind == "water" else id


def _unstaged(body: Callable[[dict, str], dict], kind: str) -> Callable[[dict, str], dict]:
    """The same Delete, after OK in the window that asks (`patches.js` `deleteObject`):
    with the stages the server said, without what it takes away, as `--from-stages`
    takes it out of them."""
    def sent(project: dict, id: str) -> dict:
        return body(project, id) | {"stages": _deletion(project, kind, _key(kind, id))["stages"]}
    return sent


def _pile_and_its_interface(project: dict, id: str) -> dict:
    """`beams.js` `remove` of a pile an interface follows, after OK in the window that
    says the interface goes with it: the loads, the piles and the interfaces without
    them, and the section library as it is."""
    return edits.structures_sent(project, beams=edits.without(project["beams"], id),
                                 beam_sections=project["beam_sections"],
                                 interfaces=[i for i in project["interfaces"]
                                             if i["structure"] != id])


def _no_water(project: dict, id: str) -> dict:
    """`App.WaterCommand.remove`, which the Delete of the water level and `water off`
    send."""
    return {"water": None}


def _materials(project: dict, id: str) -> dict:
    """The Material sets window's Delete, then its OK: the library without it, and the
    water edited in the same window, as it was."""
    return {"materials": edits.without(project["materials"], id), "fluid": project["fluid"]}


def _structure_materials(project: dict, id: str) -> dict:
    """The Structural materials window's Delete, then its OK: the loads as they are, and
    the four libraries, the tendon's without it."""
    return edits.structures_sent(
        project, beam_sections=project["beam_sections"],
        panel_sections=project["panel_sections"],
        anchor_sections=edits.without(project["anchor_sections"], id),
        interface_sections=project["interface_sections"])


@dataclass(frozen=True)
class Case:
    title: str
    cli: tuple[str, ...]
    """The command, less the file: `("anchor", "remove", "strut")`."""
    offered: str
    """Where the GUI offers it, as `offered_deletes` finds it in the GUI's code."""
    call: str
    """What `test-edits.js` drives: `App.<call>`."""
    route: str
    body: Callable[[dict, str], dict] | None
    """What the GUI sends, from the project as JSON and the id; None for a DELETE."""
    project: str = "pit"
    """The key of `PROJECTS` the case starts from."""
    method: str = "PATCH"
    refused: bool = False
    kind: str | None = None
    """For `LivePatches.deleteObject`: the kind it deletes, whose `GET
    /api/project/deletion` answer the fixture holds for the GUI to read first."""

    @property
    def target(self) -> str:
        return self.cli[-1]

    def sent(self, project: Project) -> dict | None:
        if self.body is None:
            return None
        return self.body(project.model_dump(mode="json"), self.target)


CASES = [
    Case("an anchor", ("anchor", "remove", "strut"), "App.Anchors.remove",
         "Anchors.remove", STRUCTURES, _structures("anchors", "anchor_sections")),
    Case("an interface", ("interface", "remove", "wall_contact"), "App.Interfaces.remove",
         "Interfaces.remove", STRUCTURES, _structures("interfaces", "interface_sections")),
    Case("a sheet pile nothing hangs from", ("beam", "remove", "sheetpile"),
         "App.Beams.remove", "Beams.remove", STRUCTURES,
         _structures("beams", "beam_sections"), project="pit without strut or contact"),
    Case("a line load", ("load", "remove", "surcharge"), "App.Loads.remove",
         "Loads.remove", STRUCTURES, _loads),
    Case("a line", ("line", "remove", "floor_2"), "App.Lines.remove", "Lines.remove",
         "/api/project/lines", _lines),
    Case("a normal load", ("normal-load", "remove", "water_1"), "App.NormalLoads.remove",
         "NormalLoads.remove", STRUCTURES, _structures("normal_loads", None)),
    Case("a boundary condition", ("boundary", "remove", "roller_front"),
         "App.BoundaryConditions.remove", "BoundaryConditions.remove",
         "/api/project/conditions", _conditions),
    Case("a soil layer, in the soil layers window", ("layer", "remove", "L_mid"),
         "Delete button: deleteLayer", "Dialogs.soilLayers", "/api/project/layers",
         edits.layers_window_sent),
    Case("a soil layer, in the model tree", ("layer", "remove", "L_mid"),
         "App.SoilLayersDialog.removeById", "deleteLayerById", "/api/project/layers",
         _layers_from_the_tree),
    Case("a stage", ("stages", "remove", "dig_2"), "App.Stages.removed",
         "Explorer.mountPhases", "/api/project/stages", _stages, project="staged pit"),
    Case("a material set", ("material", "remove", "m_spare"), "App.MATERIALS.splice",
         "Dialogs.materials", "/api/project/materials", _materials,
         project="pit with a spare material"),
    Case("a structural material", ("section", "remove", "t_spare"), "Delete button: remove",
         "StructureMaterials.open", STRUCTURES, _structure_materials,
         project="pit with a spare tendon"),
    Case("a custom volume", ("volume", "remove", "drawn_0"),
         "DELETE /api/geometry/parts/", "LivePatches.deleteCustomPart",
         "/api/geometry/parts/drawn_0", None, project="pit with a drawn box",
         method="DELETE"),
    Case("every custom volume", ("volume", "clear"),
         "DELETE /api/project/custom_parts", "Command.run",
         "/api/project/custom_parts", None, project="pit with a drawn box", method="DELETE"),
    Case("one part of a cut soil layer", ("body", "remove", "soil_L_mid__pit"),
         "DELETE /api/project/bodies/", "LivePatches.deleteBody",
         "/api/project/bodies/soil_L_mid__pit", None, method="DELETE"),
    Case("one part of a cut soil layer a stage switches",
         ("body", "remove", "soil_L_top__lift3"),
         "DELETE /api/project/bodies/", "LivePatches.deleteBody",
         "/api/project/bodies/soil_L_top__lift3", None, project="staged pit",
         method="DELETE"),
    # A pile takes the interface that follows it with it, after the window that says
    # so; the anchor on it stays, as an anchor needs no structure.
    Case("a sheet pile, with the interface that follows it", ("beam", "remove", "sheetpile"),
         "App.Beams.remove", "LivePatches.deleteObject", STRUCTURES,
         _pile_and_its_interface, kind="beam"),
    Case("an anchor a stage switches on", ("anchor", "remove", "strut"),
         "App.Anchors.remove", "Anchors.remove", STRUCTURES,
         _structures("anchors", "anchor_sections"), project="staged pit", refused=True),
    # The Delete of a record a stage switches asks first, then takes it out of the
    # stages too, as `--from-stages` does.
    Case("an anchor a stage switches on, out of the stages too",
         ("anchor", "remove", "--from-stages", "strut"), "App.Anchors.remove",
         "LivePatches.deleteObject", STRUCTURES,
         _unstaged(_structures("anchors", "anchor_sections"), "anchor"),
         project="staged pit", kind="anchor"),
    Case("an interface a stage switches on, out of the stages too",
         ("interface", "remove", "--from-stages", "wall_contact"), "App.Interfaces.remove",
         "LivePatches.deleteObject", STRUCTURES,
         _unstaged(_structures("interfaces", "interface_sections"), "interface"),
         project="staged pit", kind="interface"),
    Case("a line load a stage switches on, out of the stages too",
         ("load", "remove", "--from-stages", "surcharge"), "App.Loads.remove",
         "LivePatches.deleteObject", STRUCTURES, _unstaged(_loads, "load"),
         project="staged pit", kind="load"),
    Case("a normal load stages switch, out of the stages too",
         ("normal-load", "remove", "--from-stages", "water_1"), "App.NormalLoads.remove",
         "LivePatches.deleteObject", STRUCTURES,
         _unstaged(_structures("normal_loads", None), "normal_load"),
         project="staged pit", kind="normal_load"),
    Case("a support a stage switches off, out of the stages too",
         ("boundary", "remove", "--from-stages", "roller_front"),
         "App.BoundaryConditions.remove", "LivePatches.deleteObject",
         "/api/project/conditions", _unstaged(_conditions, "condition"),
         project="staged pit with a support a stage switches", kind="condition"),
    Case("a soil layer stages switch parts of, in the model tree, out of the stages too",
         ("layer", "remove", "--from-stages", "L_top"), "App.SoilLayersDialog.removeById",
         "LivePatches.deleteObject", "/api/project/layers",
         _unstaged(_layers_from_the_tree, "layer"), project="staged pit", kind="layer"),
    Case("a custom volume a stage switches off, out of the stages too",
         ("volume", "remove", "--from-stages", "drawn_0"), "DELETE /api/geometry/parts/",
         "LivePatches.deleteObject", "/api/geometry/parts/drawn_0?from_stages=true", None,
         project="staged pit with a drawn box a stage switches", method="DELETE",
         kind="part"),
    # A Delete can also take away a soil part it does not name: the lift a line, a pile
    # or a layer cut off joins the soil next to it, so the stages lose it too.
    Case("a staged sheet pile, with its interface and the lifts it cut off",
         ("beam", "remove", "--from-stages", "sheetpile"), "App.Beams.remove",
         "LivePatches.deleteObject", STRUCTURES,
         _unstaged(_pile_and_its_interface, "beam"), project="staged pit", kind="beam"),
    Case("a line that cut off a lift a stage digs, out of the stages too",
         ("line", "remove", "--from-stages", "floor_2"), "App.Lines.remove",
         "LivePatches.deleteObject", "/api/project/lines", _unstaged(_lines, "line"),
         project="staged pit", kind="line"),
    # A water line a stage makes its phreatic line: the window lists that setting, which
    # goes with the line, and the GUI sends the conditions alone, as no stage switches it.
    Case("a water line a stage makes its phreatic line", ("boundary", "remove", "low"),
         "App.BoundaryConditions.remove", "LivePatches.deleteObject",
         "/api/project/conditions", _conditions,
         project="staged pit with a lower phreatic line", kind="condition"),
    # The water level: the Model explorer's row, the Delete key or the Selection
    # explorer's button. No stage switches it, so no window asks.
    Case("the water level", ("water", "off"), "App.WaterCommand.remove",
         "LivePatches.deleteObject", "/api/project/water", _no_water, method="PUT",
         kind="water"),
    Case("a soil layer whose removal joins a lift to the soil next to it",
         ("layer", "remove", "--from-stages", "L_mid"), "App.SoilLayersDialog.removeById",
         "LivePatches.deleteObject", "/api/project/layers",
         _unstaged(_layers_from_the_tree, "layer"), project="staged pit with a short pile",
         kind="layer"),
]


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
        c.post("/api/project/reset")


def _in_the_gui(client, case: Case, project: Project):
    assert client.put("/api/project", json=project.model_dump(mode="json")).status_code == 200
    return client.request(case.method, case.route, json=case.sent(project))


@pytest.mark.parametrize("case", CASES, ids=lambda case: case.title)
def test_the_command_line_and_the_gui_make_one_edit_alike(case, cli, client, tmp_path):
    project = PROJECTS[case.project]()
    path = session.save(project, tmp_path / "model.json")

    ran = cli(case.cli[0], path, *case.cli[1:])
    answer = _in_the_gui(client, case, project)

    if case.refused:
        assert (ran.code, answer.status_code) == (1, 422), (ran.err, answer.text)
        return
    assert (ran.code, answer.status_code) == (0, 200), (ran.err, answer.text)
    in_the_gui = Project.model_validate(answer.json()["project"])
    assert session.load(path).model_dump(mode="json") == in_the_gui.model_dump(mode="json")


@pytest.mark.parametrize("case", [c for c in CASES if not c.refused],
                         ids=lambda case: case.title)
def test_a_project_the_gui_edited_passes_the_command_lines_check(case, cli, client, tmp_path):
    edited = _in_the_gui(client, case, PROJECTS[case.project]()).json()["project"]
    path = tmp_path / "saved.json"
    path.write_text(json.dumps(edited, indent=2), encoding="utf-8")   # as the GUI saves

    ran = cli("check", path)

    assert ran.code == 0


# ── Every Delete the GUI offers ─────────────────────────────────────────────

OFFERS = (
    (r"App\.(\w+)\.(remove|removed|removeById)\b", r"App.\1.\2"),
    (r"deleteRequest\(\s*'([^']*)'", r"DELETE \1"),
    (r"App\.([A-Z_]+)\.splice\([^()]*,\s*1\)", r"App.\1.splice"),
    (r"\['Delete',\s*(\w+)\]", r"Delete button: \1"),
)
"""How the GUI takes a record out of the project: a module's `remove` (the Delete
buttons and the tree menu call these), a DELETE request, one record spliced out of a
project list, and a Delete button bound to a function of its window."""

FROZEN_DELETES_REPLACED = ("App.Dialogs.soilLayers = ", "App.Dialogs.materials = function",
                           "App.deleteLayerById = ")
"""`frontend/base` is the frozen mockup. Its layer, borehole and material windows and
its tree's layer Delete are replaced by these in `patches.js`, so only `frontend/js`
is read for a Delete."""


def offered_deletes() -> dict[str, list[str]]:
    """Each Delete found in the GUI's code, and the files it is in."""
    found: dict[str, list[str]] = {}
    for path in sorted(GUI.glob("*.js")):
        text = path.read_text(encoding="utf-8")
        for pattern, name in OFFERS:
            for match in re.finditer(pattern, text):
                found.setdefault(match.expand(name), []).append(path.name)
    return found


def test_every_delete_the_gui_offers_is_a_case():
    """A Delete with no case is one the two front ends can disagree on unseen."""
    found = offered_deletes()
    covered = {case.offered for case in CASES}

    assert len(found) >= 12, f"the scan found too little to be reading the GUI: {found}"
    assert sorted(set(found) - covered) == [], "a Delete the GUI offers has no case here"
    assert sorted(covered - set(found)) == [], "a case names a Delete the GUI no longer has"
    patches = (GUI / "patches.js").read_text(encoding="utf-8")
    assert [text for text in FROZEN_DELETES_REPLACED if text not in patches] == []


# ── The fixture ─────────────────────────────────────────────────────────────

def document() -> dict:
    projects = {name: PROJECTS[name]().model_dump(mode="json")
                for name in sorted({case.project for case in CASES})}
    cases = []
    for case in CASES:
        project = projects[case.project]
        cases.append({"title": case.title, "call": case.call, "target": case.target,
                      "method": case.method, "route": case.route, "project": case.project,
                      "body": case.body(project, case.target) if case.body else None,
                      "kind": case.kind,
                      "deletion": (_deletion(project, case.kind, _key(case.kind, case.target))
                                   if case.kind else None)})
    return {"projects": projects, "cases": cases}


def rendered() -> str:
    return HEADER + json.dumps(document(), indent=2, ensure_ascii=False) + ";\n"


def test_the_fixture_is_what_the_cases_say():
    assert FIXTURE.is_file(), "run `python tests/cli/test_edit_parity.py --write`"
    assert FIXTURE.read_text(encoding="utf-8") == rendered(), (
        "run `python tests/cli/test_edit_parity.py --write`")


if __name__ == "__main__" and "--write" in sys.argv:
    FIXTURE.write_text(rendered(), encoding="utf-8", newline="\n")
    print(f"wrote {FIXTURE}")
