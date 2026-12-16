"""The material a stage makes a soil of (`Stage.soil_material`).

A stage can improve or replace ground: from that stage on, a soil -- a layer with every
piece of it, one piece, or a drawn surface -- is made of another material, over what the
stage before gives it, as a stage gives a soil its water (`Stage.soil_water`).
`core.model.stages.materials_in` resolves it, and the deck gives each stage made of other
materials than the model as built a materials file of its own, which Kratos reads when
the stage starts; a project whose stages change no material writes the deck it always
did.
"""

from __future__ import annotations

import json

import pytest

from core import session
from core.analysis import calculation
from core.geometry import solid_model
from core.kratos import deck_files, writer
from core.model import stages
from core.model.schemas import Project, StagesUpdate
from core.session import EditRefused
from tests.test_kratos_soil_water import MESH, layered

SAND, CLAY, GROUT = "m2", "m4", "m5"
CUT = {"id": "cut", "name": "Cut", "points": [[10.0, 0.0], [10.0, -5.0]]}


@pytest.fixture(scope="module")
def gmsh_session():
    with solid_model.session():
        yield


def staged(*later: dict, lines=(), **first) -> Project:
    """`layered` -- sand over clay over an aquifer, all of `SAND` -- with no water, in
    stages: "First", then one stage after another for each of `later`, each the fields
    that stage has."""
    p = layered(()).model_dump()
    p["lines"] = [dict(line) for line in lines]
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


def young(document: str, part: str) -> float:
    """The Young's modulus a materials file gives the deck part `part`."""
    entry = next(e for e in json.loads(document)["properties"]
                 if e["model_part_name"] == f"PorousDomain.{part}")
    return entry["Material"]["Variables"]["YOUNG_MODULUS"]


def file_of(export: dict, name: str) -> str:
    if name == deck_files.MATERIALS_NAME:
        return export["materials"]
    if name == deck_files.INITIAL_MATERIALS_NAME:
        return export["initial_materials"]
    return export["stage_materials"][name]


# ── The material of a stage ──────────────────────────────────────────────────

def test_a_soil_is_made_of_the_material_a_stage_gives_it_from_then_on():
    project = staged({"soil_material": {"soil_L2": GROUT}}, {})
    assert stages.materials_in(project, None)["soil_L2"] == SAND
    assert stages.materials_in(project, "s1")["soil_L2"] == SAND
    assert stages.materials_in(project, "s2")["soil_L2"] == GROUT
    assert stages.materials_in(project, "s3")["soil_L2"] == GROUT
    assert stages.materials_in(project, "s3")["soil_L1"] == SAND


def test_a_piece_s_own_material_wins_over_its_layer_s():
    """The line cuts the sand into `part1` (left) and `part2` (right)."""
    project = staged({"soil_material": {"soil_L1": CLAY}},
                     {"soil_material": {"soil_L1__part2": GROUT}}, lines=[CUT])
    # A layer's entry is every piece's that has none of its own ...
    assert stages.materials_in(project, "s2")["soil_L1__part1"] == CLAY
    assert stages.materials_in(project, "s2")["soil_L1__part2"] == CLAY
    # ... and a piece's own wins over it, whichever stage gave which.
    assert stages.materials_in(project, "s3")["soil_L1__part1"] == CLAY
    assert stages.materials_in(project, "s3")["soil_L1__part2"] == GROUT
    later = staged({"soil_material": {"soil_L1__part2": GROUT}},
                   {"soil_material": {"soil_L1": CLAY}}, lines=[CUT])
    assert stages.materials_in(later, "s3")["soil_L1__part2"] == GROUT


def test_a_stage_makes_a_soil_of_a_material_the_project_has():
    with pytest.raises(ValueError, match="stage 's2' makes soil soil_L2 of unknown "
                                         "material 'nothing'"):
        staged({"soil_material": {"soil_L2": "nothing"}})


def test_a_material_a_stage_uses_cannot_be_removed():
    project = staged({"soil_material": {"soil_L2": GROUT}})
    with pytest.raises(ValueError, match="unknown material 'm5'"):
        session.remove_material(project, GROUT)


def test_the_material_of_a_soil_that_is_gone_goes_with_it():
    payload = staged({"soil_material": {"soil_L3": GROUT}}).model_dump()
    payload["layers"] = payload["layers"][:2]
    payload["layers"][1]["bottom"] = -25
    assert Project.model_validate(payload).stages[1].soil_material == {}


def test_a_stage_edit_of_a_soil_s_material_is_that_stage_s_alone():
    """The stage after keeps the material it had: as a soil's water, an edit is a diff."""
    project = staged({}, {})
    listed = stages.set_soil_material(project, "s2", "soil_L2", GROUT)
    project = project.model_copy(update={"stages": listed})
    assert stages.materials_in(project, "s2")["soil_L2"] == GROUT
    assert stages.materials_in(project, "s3")["soil_L2"] == SAND
    assert project.stages[2].soil_material == {"soil_L2": SAND}


def test_the_material_of_the_stage_before_is_no_entry_of_the_stage_s_own():
    project = staged({"soil_material": {"soil_L2": GROUT}})
    listed = stages.set_soil_material(project, "s2", "soil_L2", SAND)
    assert listed[1].soil_material == {}
    listed = stages.set_soil_material(project, "s2", "soil_L2", None)
    assert listed[1].soil_material == {}


def test_the_session_sets_a_soil_s_material_in_a_stage_and_refuses_what_is_not_there():
    project = staged({})
    edited = session.set_stage_soil_material(project, "s2", "soil_L1", GROUT)
    assert edited.stages[1].soil_material == {"soil_L1": GROUT}
    with pytest.raises(EditRefused, match="'soil_L9' is not a soil"):
        session.set_stage_soil_material(project, "s2", "soil_L9", GROUT)
    with pytest.raises(EditRefused, match="there is no material 'nothing'"):
        session.set_stage_soil_material(project, "s2", "soil_L1", "nothing")
    with pytest.raises(EditRefused, match="there is no stage 's9'"):
        session.set_stage_soil_material(project, "s9", "soil_L1", GROUT)
    back = session.set_stage_soil_material(edited, "s2", "soil_L1", None)
    assert back.stages[1].soil_material == {}


def test_the_stages_list_keeps_its_materials_through_the_session():
    project = staged({})
    listed = stages.set_soil_material(project, "s2", "soil_L3", GROUT)
    edited = session.replace_stages(project, StagesUpdate(stages=listed))
    assert edited.stages[1].soil_material == {"soil_L3": GROUT}


# ── The deck ─────────────────────────────────────────────────────────────────

def test_a_stage_made_of_another_material_reads_a_file_of_its_own(gmsh_session):
    project = staged({"soil_material": {"soil_L2": GROUT}}, {},
                     {"soil_material": {"soil_L2": SAND}})
    export = writer.export_project(project, MESH)
    first, grouted = deck_files.MATERIALS_NAME, deck_files.stage_materials_names(2)[0]
    assert read_by_stage(export) == {"1_First": first, "2_Stage_2": grouted,
                                     "3_Stage_3": grouted, "4_Stage_4": first}
    assert list(export["stage_materials"]) == [grouted]
    grout, sand = project.material(GROUT), project.material(SAND)
    assert young(file_of(export, first), "Clay") == sand.variables["YOUNG_MODULUS"]
    assert young(file_of(export, grouted), "Clay") == grout.variables["YOUNG_MODULUS"]
    # The other soils are what they were.
    assert young(file_of(export, grouted), "Sand") == sand.variables["YOUNG_MODULUS"]


def test_the_file_of_a_stage_lists_the_parts_the_model_s_does_in_their_order(
        gmsh_session):
    """Kratos binds a material to a part by name: each stage's file has the same
    entries in the same order, with other numbers -- and ids of its own, so Kratos makes
    its property sets anew rather than writing into the model's, and a variable the
    stage's material leaves out is not kept from the material before."""
    project = staged({"soil_material": {"soil_L2": GROUT}})
    export = writer.export_project(project, MESH)
    own = json.loads(export["materials"])["properties"]
    staged_file = json.loads(export["stage_materials"][
        deck_files.stage_materials_names(2)[0]])["properties"]
    assert [e["model_part_name"] for e in own] == [e["model_part_name"] for e in staged_file]
    assert [e["properties_id"] for e in own] == list(range(1, len(own) + 1))
    assert [e["properties_id"] for e in staged_file] == [
        len(own) + e["properties_id"] for e in own]


def test_a_k0_stage_made_of_another_material_reads_its_own_k0_file(gmsh_session):
    project = staged({}, stress_initialisation="K0", soil_material={"soil_L1": GROUT})
    export = writer.export_project(project, MESH)
    plain, k0 = deck_files.stage_materials_names(1)
    assert read_by_stage(export) == {"1_First": k0, "2_Stage_2": plain}
    assert export["initial_materials"] is None
    assert set(export["stage_materials"]) == {plain, k0}
    assert "K0_NC" in json.loads(export["stage_materials"][k0])["properties"][0][
        "Material"]["Variables"]
    assert young(export["stage_materials"][k0], "Sand") == project.material(
        GROUT).variables["YOUNG_MODULUS"]


def test_each_stage_s_files_number_their_property_sets_apart(gmsh_session):
    """Kratos writes a file into the property sets of its ids and never clears one, so a
    file of ids of its own holds what it says and nothing of the material before. The
    K0 file shares its ids with its stage's other file, as the model's two do: they
    differ only by the K0 variables, which nothing but the K0 procedure reads. A stage
    that goes back to the model's materials reads the model's file, and its ids."""
    original = stages.materials_in(staged(), None)["soil_L2"]
    project = staged({"soil_material": {"soil_L2": GROUT}},
                     {"soil_material": {"soil_L2": original}},
                     {"soil_material": {"soil_L1": GROUT}},
                     stress_initialisation="K0")
    export = writer.export_project(project, MESH)
    second, fourth = (deck_files.stage_materials_names(n)[0] for n in (2, 4))
    assert read_by_stage(export) == {
        "1_First": deck_files.INITIAL_MATERIALS_NAME, "2_Stage_2": second,
        "3_Stage_3": deck_files.MATERIALS_NAME, "4_Stage_4": fourth}

    def ids(document: str) -> list[int]:
        return [entry["properties_id"] for entry in json.loads(document)["properties"]]
    count = len(ids(export["materials"]))
    assert ids(export["materials"]) == ids(export["initial_materials"]) == \
        list(range(1, count + 1))
    assert ids(export["stage_materials"][second]) == list(range(count + 1, 2 * count + 1))
    assert ids(export["stage_materials"][fourth]) == \
        list(range(2 * count + 1, 3 * count + 1))


def test_a_deck_whose_stages_change_no_material_is_the_one_it_was(gmsh_session):
    project = staged({}, stress_initialisation="K0")
    export = writer.export_project(project, MESH)
    assert read_by_stage(export) == {"1_First": deck_files.INITIAL_MATERIALS_NAME,
                                     "2_Stage_2": deck_files.MATERIALS_NAME}
    assert export["stage_materials"] == {}
    assert export["initial_materials"] is not None


def test_a_deck_written_to_disk_has_each_stage_s_materials(gmsh_session, tmp_path):
    project = staged({"soil_material": {"soil_L2": GROUT}})
    export = writer.export_project(project, MESH)
    written = calculation.write_deck(export, tmp_path)
    name = deck_files.stage_materials_names(2)[0]
    assert name in written
    assert (tmp_path / name).read_text(encoding="utf-8") == export["stage_materials"][name]


# ── A hardening soil across stages ──────────────────────────────────────────

def hardening(slope: float, *later: dict, **first) -> Project:
    """`staged`, with `GROUT` a Mohr-Coulomb soil whose cohesion grows by `slope` with
    its equivalent plastic strain (linear Coulomb hardening)."""
    payload = staged(*later, **first).model_dump()
    grout = next(m for m in payload["materials"] if m["id"] == GROUT)
    grout["constitutive_law"] = "GeoMohrCoulombLawPlaneStrain"
    grout["variables"].update({
        "GEO_DILATANCY_ANGLE": 0.0, "GEO_COULOMB_HARDENING_TYPE": "Linear",
        "GEO_COHESION_FUNCTION_COEFFICIENTS": slope,
        "GEO_FRICTION_ANGLE_FUNCTION_COEFFICIENTS": 0.0,
        "GEO_DILATANCY_ANGLE_FUNCTION_COEFFICIENTS": 0.0})
    return Project.model_validate(payload)


def test_a_soil_that_hardens_in_more_than_one_stage_is_warned_about():
    """Kratos keeps the hardening inside the law, which it makes anew at the start of
    every stage (`writer._hardening_across_stages`)."""
    made = {"soil_material": {"soil_L2": GROUT}}
    warned = writer._hardening_across_stages(hardening(1.0e6, made))
    assert len(warned) == 1 and warned[0].startswith("'Sand, dense' hardens (linear"), warned
    assert writer._hardening_across_stages(hardening(0.0, made)) == [], \
        "a slope of 0 hardens nothing"
    assert writer._hardening_across_stages(hardening(1.0e6, {})) == [], \
        "no stage uses it"
    assert writer._hardening_across_stages(hardening(1.0e6, soil_material={
        "soil_L2": GROUT})) == [], "one stage starts no other"


def test_the_export_warns_about_a_soil_that_hardens_across_stages(gmsh_session):
    export = writer.export_project(
        hardening(1.0e6, {"soil_material": {"soil_L2": GROUT}}), MESH)
    assert any("Kratos keeps a soil's hardening" in w for w in export["warnings"])
