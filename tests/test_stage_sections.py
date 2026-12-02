"""The material a stage makes a structure of (`Stage.structure_section`).

A structure is assigned a material as a soil is: a section of its own kind's library --
a sheet pile or a member a beam section, a wall panel a panel section, an anchor an
anchor section, an interface an interface section. A stage can make it of another one
from that stage on -- a wall that corrodes, an anchor re-tensioned, a contact that
softens -- over what the stage before gives it, as a stage makes a soil of another
material (`Stage.soil_material`). `core.model.stages.sections_in` resolves it, and the
deck writes the stage's materials into a materials file of its own, which Kratos reads
when the stage starts; a project whose stages change no material writes the deck it
always did.
"""

from __future__ import annotations

import json

import pytest

from core import session
from core.geometry import solid_model
from core.kratos import deck_files, writer
from core.model import stages
from core.model.drafts import SECTION_DEFAULTS_SI
from core.model.schemas import Project, StagesUpdate, UnitsUpdate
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
    stage has. Each kind's library has a second material for a stage to use."""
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


# ── The material of a stage ──────────────────────────────────────────────────

def test_a_structure_is_made_of_the_material_a_stage_gives_it_from_then_on():
    project = staged({"structure_section": {"pile": RUSTED, "tie": STRONG,
                                            "skin": SOFT}}, {})
    built = stages.sections_in(project, None)
    assert built == {"pile": STEEL, "tie": TENDON, "skin": CONTACT}
    assert stages.sections_in(project, "s1") == built
    assert stages.sections_in(project, "s2") == {"pile": RUSTED, "tie": STRONG,
                                                 "skin": SOFT}
    assert stages.sections_in(project, "s3") == stages.sections_in(project, "s2")
    assert stages.structures_in(project, "s2")["pile"] == project.beam_section(RUSTED)


def test_a_structure_takes_a_material_of_its_own_kind_only():
    with pytest.raises(ValueError, match="stage 's2' makes pile of 'nothing', which is no "
                                         "beam section"):
        staged({"structure_section": {"pile": "nothing"}})
    # A tendon is no material of a sheet pile, though the project has it.
    with pytest.raises(ValueError, match="makes pile of 'tendon', which is no beam section"):
        staged({"structure_section": {"pile": TENDON}})
    with pytest.raises(ValueError, match="makes skin of 'rusted', which is no interface "
                                         "section"):
        staged({"structure_section": {"skin": RUSTED}})


def test_a_material_a_stage_uses_cannot_be_removed():
    payload = staged({"structure_section": {"pile": RUSTED}}).model_dump()
    payload["beam_sections"] = payload["beam_sections"][:1]
    with pytest.raises(ValueError, match="makes pile of 'rusted'"):
        Project.model_validate(payload)


def test_the_material_of_a_structure_that_is_gone_goes_with_it():
    payload = staged({"structure_section": {"tie": STRONG, "pile": RUSTED}}).model_dump()
    payload["anchors"] = []
    assert Project.model_validate(payload).stages[1].structure_section == {"pile": RUSTED}


def test_a_stage_edit_of_a_structure_s_material_is_that_stage_s_alone():
    """The stage after keeps the material it had: as a soil's, an edit is a diff."""
    project = staged({}, {})
    listed = stages.set_structure_section(project, "s2", "pile", RUSTED)
    project = project.model_copy(update={"stages": listed})
    assert stages.sections_in(project, "s2")["pile"] == RUSTED
    assert stages.sections_in(project, "s3")["pile"] == STEEL
    assert project.stages[2].structure_section == {"pile": STEEL}


def test_the_material_of_the_stage_before_is_no_entry_of_the_stage_s_own():
    project = staged({"structure_section": {"tie": STRONG}})
    listed = stages.set_structure_section(project, "s2", "tie", TENDON)
    assert listed[1].structure_section == {}
    listed = stages.set_structure_section(project, "s2", "tie", None)
    assert listed[1].structure_section == {}


def test_the_session_sets_a_structure_s_material_and_refuses_what_is_not_there():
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


def test_the_stages_list_keeps_its_materials_through_the_session():
    project = staged({})
    listed = stages.set_structure_section(project, "s2", "pile", RUSTED)
    edited = session.replace_stages(project, StagesUpdate(stages=listed))
    assert edited.stages[1].structure_section == {"pile": RUSTED}


# ── The deck ─────────────────────────────────────────────────────────────────

def test_a_stage_made_of_another_material_reads_a_file_of_its_own(gmsh_session):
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


def test_a_stage_s_contact_reads_its_own_material(gmsh_session):
    """The soft contact's thickness is four times the other's: its stiffnesses, derived
    from the soil, a quarter."""
    project = staged({"structure_section": {"skin": SOFT}})
    export = writer.export_project(project, MESH)
    changed = deck_files.stage_materials_names(2)[0]
    own = variables(export["materials"], "Skin")
    soft = variables(export["stage_materials"][changed], "Skin")
    assert soft["INTERFACE_SHEAR_STIFFNESS"] == pytest.approx(
        own["INTERFACE_SHEAR_STIFFNESS"] / 4)


# ── The stress a structure of another material carries ──────────────────────
#
# Kratos measures the stress it carries into a stage with the properties that stage has
# just read: a structure made stiffer would carry more than it ended with, and move. Its
# stress is measured with the stiffness of the stage before
# (`writer._measured_with`, core/kratos/carried_stress.py).

def measured(export: dict, stage: str) -> dict | None:
    """What the carried stresses of `stage` are measured with, by part, or None when
    they are measured with the stage's own values."""
    doc = json.loads(export["project_parameters"])
    listed = doc["stages"][stage]["stage_settings"]["processes"].get(
        "auxiliary_process_list", [])
    modules = [p["python_module"] for p in listed]
    if deck_files.CARRIED_STRESS_MODULE not in modules:
        return None
    index = modules.index(deck_files.CARRIED_STRESS_MODULE)
    assert modules[index + 1] == "apply_final_stresses_of_previous_stage_to_initial_state"
    return {name.partition(".")[2]: values
            for name, values in listed[index]["Parameters"]["values"].items()}


def test_a_structure_made_of_another_material_is_measured_with_the_one_before(
        gmsh_session):
    project = staged({"structure_section": {"pile": RUSTED, "tie": STRONG}}, {},
                     {"structure_section": {"pile": STEEL, "tie": TENDON}})
    export = writer.export_project(project, MESH)
    assert measured(export, "1_First") is None, "the first stage carries nothing"
    assert measured(export, "2_Stage_2") == {"Pile": {"YOUNG_MODULUS": STEEL_E},
                                             "Tie": {"YOUNG_MODULUS": TENDON_E}}
    assert measured(export, "3_Stage_3") is None, "the material of the stage before"
    assert measured(export, "4_Stage_4") == {"Pile": {"YOUNG_MODULUS": RUSTED_E},
                                             "Tie": {"YOUNG_MODULUS": STRONG_E}}
    assert export["process_files"] == {
        deck_files.CARRIED_STRESS_NAME:
            deck_files.CARRIED_STRESS_SOURCE.read_text(encoding="utf-8")}


def test_a_contact_of_another_material_is_measured_with_its_stiffness_before(
        gmsh_session):
    project = staged({"structure_section": {"skin": SOFT}})
    export = writer.export_project(project, MESH)
    own = {part: variables(export["materials"], part)
           for part in measured(export, "2_Stage_2")}
    assert own, "every face of the contact is carried"
    assert measured(export, "2_Stage_2") == {
        part: {"INTERFACE_NORMAL_STIFFNESS": v["INTERFACE_NORMAL_STIFFNESS"],
               "INTERFACE_SHEAR_STIFFNESS": v["INTERFACE_SHEAR_STIFFNESS"]}
        for part, v in own.items()}
    assert all(part.startswith("Skin") for part in own)


def test_a_contact_whose_soil_changes_is_measured_with_its_stiffness_before(
        gmsh_session):
    """A contact without a stiffness of its own takes it from the soil it runs against:
    a stage that makes that soil stiffer makes the contact stiffer too. The soil itself
    keeps its own stress, and is not measured."""
    grout = layered(()).materials[-1].id
    export = writer.export_project(staged({"soil_material": {"soil_L2": grout}}), MESH)
    against = measured(export, "2_Stage_2")
    assert against and all(part.startswith("Skin_Clay") for part in against), against
    changed = deck_files.stage_materials_names(2)[0]
    for part, values in against.items():
        assert values["INTERFACE_SHEAR_STIFFNESS"] == \
            variables(export["materials"], part)["INTERFACE_SHEAR_STIFFNESS"]
        assert values["INTERFACE_SHEAR_STIFFNESS"] != \
            variables(export["stage_materials"][changed], part)["INTERFACE_SHEAR_STIFFNESS"]


def test_a_stage_that_changes_no_stiffness_is_measured_with_its_own(gmsh_session):
    export = writer.export_project(staged({}, {}), MESH)
    assert [measured(export, stage) for stage in ("1_First", "2_Stage_2", "3_Stage_3")] \
        == [None] * 3
    assert export["process_files"] == {}


def test_the_file_of_a_stage_lists_the_parts_the_model_s_does_in_their_order(
        gmsh_session):
    """Kratos binds a property set to a part by name: each stage's file has the same
    entries in the same order, with other numbers -- and ids of its own, so Kratos makes
    its property sets anew rather than writing into the model's, and a variable the
    stage's material leaves out is not kept from the material before."""
    project = staged({"structure_section": {"pile": RUSTED, "skin": SOFT}})
    export = writer.export_project(project, MESH)
    own = json.loads(export["materials"])["properties"]
    staged_file = json.loads(export["stage_materials"][
        deck_files.stage_materials_names(2)[0]])["properties"]
    assert [e["model_part_name"] for e in own] == [e["model_part_name"] for e in staged_file]
    assert [e["properties_id"] for e in own] == list(range(1, len(own) + 1))
    assert [e["properties_id"] for e in staged_file] == [
        len(own) + e["properties_id"] for e in own]


def test_a_stage_that_changes_a_soil_and_a_structure_reads_one_file(gmsh_session):
    grout = layered(()).materials[-1].id
    project = staged({"structure_section": {"pile": RUSTED},
                      "soil_material": {"soil_L2": grout}})
    export = writer.export_project(project, MESH)
    assert list(export["stage_materials"]) == [deck_files.stage_materials_names(2)[0]]


def test_a_stage_whose_tendon_is_prestressed_measures_it_without_its_prestress(
        gmsh_session):
    payload = staged({"structure_section": {"tie": STRONG}}, {}).model_dump()
    payload["anchor_sections"][1]["variables"]["TRUSS_PRESTRESS_PK2"] = 1.0e8
    export = writer.export_project(Project.model_validate(payload), MESH)
    assert deck_files.CARRIED_STRESS_NAME in export["process_files"], (
        "a tendon a stage prestresses is measured without its prestress")
    assert measured(export, "3_Stage_3") == {"Tie": {"TRUSS_PRESTRESS_PK2": 0.0}}
    plain = writer.export_project(staged({}), MESH)
    assert deck_files.CARRIED_STRESS_NAME not in plain["process_files"]


def test_a_deck_whose_stages_change_no_material_is_the_one_it_was(gmsh_session):
    project = staged({}, stress_initialisation="K0")
    export = writer.export_project(project, MESH)
    assert read_by_stage(export) == {"1_First": deck_files.INITIAL_MATERIALS_NAME,
                                     "2_Stage_2": deck_files.MATERIALS_NAME}
    assert export["stage_materials"] == {}


# ── The prestress of an anchor in a stage ────────────────────────────────────

def test_an_anchor_has_the_prestress_a_stage_gives_it_from_then_on():
    payload = staged({"anchor_prestress": {"tie": 3.0e7}}, {}).model_dump()
    payload["anchors"][0]["prestress"] = 1.0e7
    project = Project.model_validate(payload)
    assert stages.prestress_in(project, None) == {"tie": 1.0e7}
    assert stages.prestress_in(project, "s1") == {"tie": 1.0e7}
    assert stages.prestress_in(project, "s2") == {"tie": 3.0e7}
    assert stages.prestress_in(project, "s3") == {"tie": 3.0e7}
    assert project.anchors[0].prestress == 1.0e7, "the anchor's own stays as it is"


def test_a_stage_edit_of_a_prestress_is_that_stage_s_alone():
    project = staged({}, {})
    listed = stages.set_anchor_prestress(project, "s2", "tie", 2.0e7)
    project = project.model_copy(update={"stages": listed})
    assert stages.prestress_in(project, "s2")["tie"] == 2.0e7
    assert stages.prestress_in(project, "s3")["tie"] == 0.0
    assert project.stages[2].anchor_prestress == {"tie": 0.0}
    # The prestress the stage before gives is no entry of the stage's own.
    assert stages.set_anchor_prestress(project, "s2", "tie", 0.0)[1].anchor_prestress == {}
    assert stages.set_anchor_prestress(project, "s2", "tie", None)[1].anchor_prestress == {}


def test_the_prestress_of_an_anchor_that_is_gone_goes_with_it():
    payload = staged({"anchor_prestress": {"tie": 2.0e7}}).model_dump()
    payload["anchors"] = []
    assert Project.model_validate(payload).stages[1].anchor_prestress == {}


def test_the_session_sets_a_prestress_and_refuses_what_is_not_there():
    project = staged({})
    edited = session.set_stage_prestress(project, "s2", "tie", 2.0e7)
    assert edited.stages[1].anchor_prestress == {"tie": 2.0e7}
    with pytest.raises(EditRefused, match="'pile' is not an anchor"):
        session.set_stage_prestress(project, "s2", "pile", 2.0e7)
    assert session.set_stage_prestress(edited, "s2", "tie", None).stages[1].anchor_prestress == {}


def test_a_stage_s_prestress_converts_with_the_project_s_units():
    project = staged({"anchor_prestress": {"tie": 2.0e7}})
    converted, _ = session.set_units(project, UnitsUpdate(unit_system="kN"))
    assert converted.stages[1].anchor_prestress["tie"] == pytest.approx(2.0e4)


def carried(export: dict, stage: str) -> list[str]:
    """The deck parts whose stress `stage` carries from the stage before."""
    doc = json.loads(export["project_parameters"])
    listed = doc["stages"][stage]["stage_settings"]["processes"].get(
        "auxiliary_process_list", [])
    return [name.partition(".")[2] for p in listed
            if p["python_module"] == "apply_final_stresses_of_previous_stage_to_initial_state"
            for name in p["Parameters"]["model_part_name_list"]]


def test_a_stage_with_another_prestress_writes_it_in_its_own_file(gmsh_session):
    payload = staged({"anchor_prestress": {"tie": 3.0e7}},
                     {"anchor_prestress": {"tie": 0.0}}).model_dump()
    payload["anchors"][0]["prestress"] = 1.0e7
    export = writer.export_project(Project.model_validate(payload), MESH)
    first, changed = deck_files.MATERIALS_NAME, deck_files.stage_materials_names(2)[0]
    assert read_by_stage(export) == {"1_First": first, "2_Stage_2": changed,
                                     "3_Stage_3": deck_files.stage_materials_names(3)[0]}
    assert variables(export["materials"], "Tie")["TRUSS_PRESTRESS_PK2"] == 1.0e7
    assert variables(export["stage_materials"][changed], "Tie")["TRUSS_PRESTRESS_PK2"] == 3.0e7


# ── An anchor tensioned in a stage ───────────────────────────────────────────
#
# A stage that gives an anchor another prestress tensions, re-tensions or releases it,
# and locks it off at the new prestress: the anchor starts the stage at that, as one
# installed in the stage does. Carried, Kratos would add the new prestress to the stress
# the anchor ended the stage before with (`_Deck.tensioned`).

def test_an_anchor_a_stage_gives_another_prestress_is_not_carried_into_it(gmsh_session):
    payload = staged({"anchor_prestress": {"tie": 3.0e7}}, {},
                     {"anchor_prestress": {"tie": 0.0}}).model_dump()
    payload["anchors"][0]["prestress"] = 1.0e7
    export = writer.export_project(Project.model_validate(payload), MESH)
    tie = [[part for part in carried(export, stage) if part.startswith("Tie")]
           for stage in ("2_Stage_2", "3_Stage_3", "4_Stage_4")]
    assert tie == [[], ["Tie"], []], "re-tensioned, kept, released"
    assert [part for part in carried(export, "2_Stage_2") if part.startswith("Pile")], \
        "the rest is carried as ever"
    # Carried in the stage that keeps it, and measured there without its prestress.
    assert measured(export, "3_Stage_3") == {"Tie": {"TRUSS_PRESTRESS_PK2": 0.0}}


def test_an_anchor_first_tensioned_in_a_stage_starts_it_at_its_prestress(gmsh_session):
    export = writer.export_project(staged({"anchor_prestress": {"tie": 3.0e7}}), MESH)
    assert "Tie" not in carried(export, "2_Stage_2")
    assert measured(export, "2_Stage_2") is None
    assert deck_files.CARRIED_STRESS_NAME not in export["process_files"]


def test_a_tendon_of_another_prestress_tensions_the_anchor_too(gmsh_session):
    """The prestress is the one the anchor is written with: its own, or else its
    tendon's (`materials.anchor_prestress`)."""
    payload = staged({"structure_section": {"tie": STRONG}}, {}).model_dump()
    payload["anchor_sections"][1]["variables"]["TRUSS_PRESTRESS_PK2"] = 1.0e8
    export = writer.export_project(Project.model_validate(payload), MESH)
    assert "Tie" not in carried(export, "2_Stage_2")
    assert "Tie" in carried(export, "3_Stage_3")


def test_a_stage_that_keeps_the_prestress_carries_the_anchor(gmsh_session):
    """Another stiffness alone is no new prestress: measured with the one before."""
    export = writer.export_project(staged({"structure_section": {"tie": STRONG}}), MESH)
    assert "Tie" in carried(export, "2_Stage_2")
    assert measured(export, "2_Stage_2") == {"Tie": {"YOUNG_MODULUS": TENDON_E}}


# ── An anchor carried onto another area ─────────────────────────────────────
#
# Kratos carries an anchor's stress, not its force: on another area the same stress is
# another force, which the deck cannot scale, and so says (`writer._carried_anchor_areas`).

THICK = "thick"


def with_thick_tendon(*later: dict) -> Project:
    """`staged`, with a tendon of twice the steel of `TENDON` for a stage to use."""
    payload = staged().model_dump()
    area = SECTION_DEFAULTS_SI["anchor"]["variables"]["CROSS_AREA"]
    payload["anchor_sections"].append(section("anchor", THICK, "Thick tendon",
                                              CROSS_AREA=2 * area))
    for number, fields in enumerate(later, start=2):
        payload["stages"].append({"id": f"s{number}", "name": f"Stage {number}",
                                  "parent": f"s{number - 1}", **fields})
    return Project.model_validate(payload)


def area_warnings(export: dict) -> list[str]:
    return [w for w in export["warnings"] if "times the steel it had" in w]


def test_an_anchor_carried_onto_another_area_is_warned_about(gmsh_session):
    export = writer.export_project(
        with_thick_tendon({"structure_section": {"tie": THICK}}, {}), MESH)
    warned = area_warnings(export)
    assert len(warned) == 1, warned
    assert "stage 'Stage 2' gives anchor 'Tie' 2 times the steel" in warned[0]


def test_an_anchor_re_tensioned_onto_another_area_is_not_carried_or_warned_about(
        gmsh_session):
    export = writer.export_project(with_thick_tendon(
        {"structure_section": {"tie": THICK}, "anchor_prestress": {"tie": 2.0e7}}), MESH)
    assert "Tie" not in carried(export, "2_Stage_2")
    assert area_warnings(export) == []


def test_an_anchor_of_another_stiffness_alone_is_not_warned_about(gmsh_session):
    export = writer.export_project(staged({"structure_section": {"tie": STRONG}}), MESH)
    assert area_warnings(export) == []
