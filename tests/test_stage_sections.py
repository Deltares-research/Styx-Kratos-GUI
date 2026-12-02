"""The section a stage makes a structure of (`Stage.structure_section`).

A stage can change what a structure is made of: from that stage on, a sheet pile, a wall
panel, a member, an anchor or an interface reads another section of its own library,
over what the stage before gives it -- a wall that corrodes, an anchor re-tensioned, a
contact that softens -- as a stage makes a soil of another material
(`Stage.soil_material`). `core.model.stages.sections_in` resolves it, and the deck writes
it into the materials file of the stage, which Kratos reads when the stage starts; a
project whose stages change no section writes the deck it always did.
"""

from __future__ import annotations

import json

import pytest

from core import session
from core.geometry import solid_model
from core.kratos import deck_files, writer
from core.model import stages
from core.model.drafts import SECTION_DEFAULTS_SI
from core.model.schemas import Project, StagesUpdate
from core.session import EditRefused
from tests.test_kratos_soil_water import MESH, layered


def section(kind: str, id: str, name: str, **variables) -> dict:
    """A section of `kind` as the GUI makes one, with `variables` over its own."""
    start = SECTION_DEFAULTS_SI[kind]
    return {**start, "id": id, "name": name, "tables": {},
            "variables": {**start["variables"], **variables}}


STEEL, RUSTED = "steel", "rusted"
TENDON, STRONG = "tendon", "strong"
CONTACT, SOFT = "contact", "soft"
STEEL_E, RUSTED_E = 2.1e11, 1.6e11
TENDON_E, STRONG_E = 1.95e11, 2.4e11


@pytest.fixture(scope="module")
def gmsh_session():
    with solid_model.session():
        yield


def staged(*later: dict, **first) -> Project:
    """`layered` -- sand over clay over an aquifer -- with no water, a sheet pile down
    the middle with an anchor on its head and a contact on both its faces, in stages:
    "First", then one stage after another for each of `later`, each the fields that
    stage has. Each structure's library has a second section for a stage to use."""
    p = layered(()).model_dump()
    p["beam_sections"] = [section("beam", STEEL, "Steel"),
                          section("beam", RUSTED, "Rusted steel", YOUNG_MODULUS=RUSTED_E)]
    p["anchor_sections"] = [section("anchor", TENDON, "Tendon"),
                            section("anchor", STRONG, "Strong tendon",
                                    YOUNG_MODULUS=STRONG_E)]
    p["interface_sections"] = [
        {**section("interface", CONTACT, "Contact"), "material": None},
        {**section("interface", SOFT, "Soft contact"), "material": None,
         "virtual_thickness": 4.0}]
    p["beams"] = [{"id": "pile", "name": "Pile", "section": STEEL,
                   "points": [[12.5, 0.0], [12.5, -12.0]]}]
    p["anchors"] = [{"id": "tie", "name": "Tie", "section": TENDON,
                     "head": [12.5, -1.0], "tail": [20.0, -6.0]}]
    p["interfaces"] = [{"id": "skin", "name": "Skin", "section": CONTACT,
                        "structure": "pile", "side": "both"}]
    p["stages"] = [{"id": "s1", "name": "First", **first}]
    for number, fields in enumerate(later, start=2):
        p["stages"].append({"id": f"s{number}", "name": f"Stage {number}",
                            "parent": f"s{number - 1}", **fields})
    return Project.model_validate(p)


def read_by_stage(export: dict) -> dict[str, str]:
    """The materials file each Kratos stage reads, by stage name."""
    doc = json.loads(export["project_parameters"])
    return {name: body["stage_settings"]["solver_settings"]["material_import_settings"]
            ["materials_filename"] for name, body in doc["stages"].items()}


def variables(document: str, part: str) -> dict:
    """The variables a materials file gives the deck part whose name starts `part`."""
    entry = next(e for e in json.loads(document)["properties"]
                 if e["model_part_name"].startswith(f"PorousDomain.{part}"))
    return entry["Material"]["Variables"]


# ── The section of a stage ───────────────────────────────────────────────────

def test_a_structure_is_made_of_the_section_a_stage_gives_it_from_then_on():
    project = staged({"structure_section": {"pile": RUSTED, "tie": STRONG,
                                            "skin": SOFT}}, {})
    built = stages.sections_in(project, None)
    assert built == {"pile": STEEL, "tie": TENDON, "skin": CONTACT}
    assert stages.sections_in(project, "s1") == built
    assert stages.sections_in(project, "s2") == {"pile": RUSTED, "tie": STRONG,
                                                 "skin": SOFT}
    assert stages.sections_in(project, "s3") == stages.sections_in(project, "s2")


def test_a_stage_makes_a_structure_of_a_section_of_its_own_library():
    with pytest.raises(ValueError, match="stage 's2' makes pile of unknown beam section "
                                         "'nothing'"):
        staged({"structure_section": {"pile": "nothing"}})
    # A tendon is no section of a sheet pile, though the project has it.
    with pytest.raises(ValueError, match="makes pile of unknown beam section 'tendon'"):
        staged({"structure_section": {"pile": TENDON}})
    with pytest.raises(ValueError, match="makes skin of unknown interface section"):
        staged({"structure_section": {"skin": RUSTED}})


def test_a_section_a_stage_uses_cannot_be_removed():
    payload = staged({"structure_section": {"pile": RUSTED}}).model_dump()
    payload["beam_sections"] = payload["beam_sections"][:1]
    with pytest.raises(ValueError, match="unknown beam section 'rusted'"):
        Project.model_validate(payload)


def test_the_section_of_a_structure_that_is_gone_goes_with_it():
    payload = staged({"structure_section": {"tie": STRONG, "pile": RUSTED}}).model_dump()
    payload["anchors"] = []
    assert Project.model_validate(payload).stages[1].structure_section == {"pile": RUSTED}


def test_a_stage_edit_of_a_structure_s_section_is_that_stage_s_alone():
    """The stage after keeps the section it had: as a soil's material, an edit is a
    diff."""
    project = staged({}, {})
    listed = stages.set_structure_section(project, "s2", "pile", RUSTED)
    project = project.model_copy(update={"stages": listed})
    assert stages.sections_in(project, "s2")["pile"] == RUSTED
    assert stages.sections_in(project, "s3")["pile"] == STEEL
    assert project.stages[2].structure_section == {"pile": STEEL}


def test_the_section_of_the_stage_before_is_no_entry_of_the_stage_s_own():
    project = staged({"structure_section": {"tie": STRONG}})
    listed = stages.set_structure_section(project, "s2", "tie", TENDON)
    assert listed[1].structure_section == {}
    listed = stages.set_structure_section(project, "s2", "tie", None)
    assert listed[1].structure_section == {}


def test_the_session_sets_a_structure_s_section_and_refuses_what_is_not_there():
    project = staged({})
    edited = session.set_stage_section(project, "s2", "skin", SOFT)
    assert edited.stages[1].structure_section == {"skin": SOFT}
    with pytest.raises(EditRefused, match="'wall' is not a structure"):
        session.set_stage_section(project, "s2", "wall", SOFT)
    with pytest.raises(EditRefused, match="there is no anchor section 'steel' for tie; "
                                          "the anchor sections are tendon, strong"):
        session.set_stage_section(project, "s2", "tie", STEEL)
    with pytest.raises(EditRefused, match="there is no stage 's9'"):
        session.set_stage_section(project, "s9", "skin", SOFT)
    back = session.set_stage_section(edited, "s2", "skin", None)
    assert back.stages[1].structure_section == {}


def test_the_stages_list_keeps_its_sections_through_the_session():
    project = staged({})
    listed = stages.set_structure_section(project, "s2", "pile", RUSTED)
    edited = session.replace_stages(project, StagesUpdate(stages=listed))
    assert edited.stages[1].structure_section == {"pile": RUSTED}


# ── The deck ─────────────────────────────────────────────────────────────────

def test_a_stage_made_of_another_section_reads_a_file_of_its_own(gmsh_session):
    project = staged({"structure_section": {"pile": RUSTED, "tie": STRONG}}, {},
                     {"structure_section": {"pile": STEEL, "tie": TENDON}})
    export = writer.export_project(project, MESH)
    first, changed = deck_files.MATERIALS_NAME, deck_files.stage_materials_names(2)[0]
    assert read_by_stage(export) == {"1_First": first, "2_Stage_2": changed,
                                     "3_Stage_3": changed, "4_Stage_4": first}
    assert list(export["stage_materials"]) == [changed]
    assert variables(export["materials"], "Pile")["YOUNG_MODULUS"] == STEEL_E
    assert variables(export["stage_materials"][changed], "Pile")["YOUNG_MODULUS"] == RUSTED_E
    assert variables(export["materials"], "Tie")["YOUNG_MODULUS"] == TENDON_E
    assert variables(export["stage_materials"][changed], "Tie")["YOUNG_MODULUS"] == STRONG_E


def test_a_stage_s_contact_reads_its_own_section(gmsh_session):
    """The soft contact's thickness is four times the other's: its stiffnesses, derived
    from the soil, a quarter."""
    project = staged({"structure_section": {"skin": SOFT}})
    export = writer.export_project(project, MESH)
    changed = deck_files.stage_materials_names(2)[0]
    own = variables(export["materials"], "Skin")
    soft = variables(export["stage_materials"][changed], "Skin")
    assert soft["INTERFACE_SHEAR_STIFFNESS"] == pytest.approx(
        own["INTERFACE_SHEAR_STIFFNESS"] / 4)


def test_the_file_of_a_stage_lists_the_parts_the_model_s_does_in_their_order(
        gmsh_session):
    """Kratos binds a property set to a part by name, and the .mdpa's elements to it by
    id: each stage's file has the same entries, with the same ids, other numbers."""
    project = staged({"structure_section": {"pile": RUSTED, "skin": SOFT}})
    export = writer.export_project(project, MESH)
    own = json.loads(export["materials"])["properties"]
    staged_file = json.loads(export["stage_materials"][
        deck_files.stage_materials_names(2)[0]])["properties"]
    assert [(e["model_part_name"], e["properties_id"]) for e in own] == [
        (e["model_part_name"], e["properties_id"]) for e in staged_file]


def test_a_stage_that_changes_a_soil_and_a_structure_reads_one_file(gmsh_session):
    grout = layered(()).materials[-1].id
    project = staged({"structure_section": {"pile": RUSTED},
                      "soil_material": {"soil_L2": grout}})
    export = writer.export_project(project, MESH)
    assert list(export["stage_materials"]) == [deck_files.stage_materials_names(2)[0]]


def test_a_stage_whose_tendon_is_prestressed_runs_the_prestress_workaround(gmsh_session):
    payload = staged({"structure_section": {"tie": STRONG}}).model_dump()
    payload["anchor_sections"][1]["variables"]["TRUSS_PRESTRESS_PK2"] = 1.0e8
    project = Project.model_validate(payload)
    export = writer.export_project(project, MESH)
    assert deck_files.PRESTRESS_WORKAROUND_NAME in export["process_files"], (
        "a tendon a stage prestresses needs the workaround")
    plain = writer.export_project(staged({}), MESH)
    assert deck_files.PRESTRESS_WORKAROUND_NAME not in plain["process_files"]


def test_a_deck_whose_stages_change_no_section_is_the_one_it_was(gmsh_session):
    project = staged({}, stress_initialisation="K0")
    export = writer.export_project(project, MESH)
    assert read_by_stage(export) == {"1_First": deck_files.INITIAL_MATERIALS_NAME,
                                     "2_Stage_2": deck_files.MATERIALS_NAME}
    assert export["stage_materials"] == {}
