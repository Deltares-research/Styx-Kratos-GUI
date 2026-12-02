"""The values a stage gives a load or a support (`Stage.condition_values`).

As a stage gives a water pressure or a flux a value of its own (tests/test_stage_water.py),
it gives a point, line or surface load its components, a normal load its pressure and
water level, and a support the components it holds -- from that stage on, over what the
stage before gives. `core.model.stages.loads_in` and `water_in` resolve them, and the
deck writes each value as a process of its own in the stages that have it, while a load
every stage gives the same force is written as it always was.
"""

from __future__ import annotations

import json

import pytest

from core import session
from core.geometry import solid_model
from core.kratos import writer
from core.model import stages
from core.model.load_translation import translate, translate_stage_values
from core.model.schemas import Project, StagesUpdate, UnitsUpdate
from core.session import EditRefused
from tests.test_kratos_soil_water import MESH, layered

SURCHARGE = {"id": "surcharge", "name": "Surcharge", "kind": "line", "x0": 5.0, "x1": 10.0,
             "y": 0.0, "components": [0.0, -10_000.0]}
PUSH = {"id": "push", "name": "Push", "kind": "normal", "points": [[15.0, 0.0], [20.0, 0.0]],
        "pressure": 5_000.0}


@pytest.fixture(scope="module")
def gmsh_session():
    with solid_model.session():
        yield


def staged(*later: dict, loads=(SURCHARGE,), normal_loads=(PUSH,), **first) -> Project:
    """`layered` with a line load and a normal load, no water, in stages: "First", then
    one stage after another for each of `later`, each the fields that stage has."""
    p = layered(()).model_dump()
    p["loads"] = [dict(load) for load in loads]
    p["normal_loads"] = [dict(load) for load in normal_loads]
    p["stages"] = [{"id": "s1", "name": "First", **first}]
    for number, fields in enumerate(later, start=2):
        p["stages"].append({"id": f"s{number}", "name": f"Stage {number}",
                            "parent": f"s{number - 1}", **fields})
    return Project.model_validate(p)


def processes(export: dict, stage: str, kind: str) -> list[dict]:
    doc = json.loads(export["project_parameters"])
    return [p["Parameters"] for p in
            doc["stages"][stage]["stage_settings"]["processes"][kind]]


def line_loads(export: dict, stage: str) -> list[list[float]]:
    return [p["value"] for p in processes(export, stage, "loads_process_list")
            if p.get("variable_name") == "LINE_LOAD"]


def normal_loads(export: dict, stage: str) -> list[float]:
    return [p["value"][0] for p in processes(export, stage, "loads_process_list")
            if p.get("variable_name") == "NORMAL_CONTACT_STRESS"]


def held(export: dict, stage: str, part: str) -> list[list[bool]]:
    return [p["is_fixed"] for p in processes(export, stage, "constraints_process_list")
            if p.get("variable_name") == "DISPLACEMENT"
            and p["model_part_name"] == f"PorousDomain.{part}"]


# ── The values of a stage ────────────────────────────────────────────────────

def test_a_load_has_the_force_a_stage_gives_it_from_then_on():
    project = staged({"condition_values": {"surcharge": {"components": [0.0, -25_000.0]}}},
                     {})
    assert stages.loads_in(project, "s1")["surcharge"].components == (0.0, -10_000.0)
    for stage in ("s2", "s3"):
        assert stages.loads_in(project, stage)["surcharge"].components == (0.0, -25_000.0)
    assert stages.loads_in(project, None)["surcharge"].components == (0.0, -10_000.0)


def test_a_normal_load_and_a_support_have_the_values_a_stage_gives_them():
    project = staged({"condition_values": {"push": {"pressure": 8_000.0},
                                           "roller_left": {"fixed": [True, True, False]}}})
    assert stages.loads_in(project, "s2")["push"].pressure == 8_000.0
    assert stages.water_in(project, "s2").conditions["roller_left"].fixed == (True, True,
                                                                              False)
    assert stages.water_in(project, "s1").conditions["roller_left"].fixed == (True, False,
                                                                              False)


def test_a_stage_changes_a_load_s_force_never_where_it_acts():
    with pytest.raises(ValueError, match="line load 'surcharge' a value of x0"):
        staged({"condition_values": {"surcharge": {"x0": 1.0}}})
    with pytest.raises(ValueError, match="normal load 'push' a value of points"):
        staged({"condition_values": {"push": {"points": [[0.0, 0.0], [1.0, 0.0]]}}})


def test_a_load_a_stage_gives_a_force_that_is_no_force_is_refused():
    with pytest.raises(ValueError, match="in stage 's2'"):
        staged({"condition_values": {"surcharge": {"components": [1.0]}}})


def test_the_values_of_a_deleted_load_go_with_it():
    project = staged({"condition_values": {"surcharge": {"components": [0.0, -1.0]}}},
                     loads=())
    assert project.stages[1].condition_values == {}


def test_a_stage_edit_of_a_load_is_that_stage_s_alone():
    """The stage after keeps the force it had: as a water value, an edit is a diff."""
    project = staged({}, {})
    listed = stages.set_values(project, "s2", "surcharge", {"components": [0.0, -30_000.0]})
    project = project.model_copy(update={"stages": listed})
    assert stages.loads_in(project, "s2")["surcharge"].components == (0.0, -30_000.0)
    assert stages.loads_in(project, "s3")["surcharge"].components == (0.0, -10_000.0)


def test_the_session_sets_a_load_s_value_in_a_stage_and_refuses_another_field():
    project = staged({})
    edited = session.set_stage_values(project, "s2", "surcharge",
                                      {"components": [0.0, -20_000.0]})
    assert edited.stages[1].condition_values == {
        "surcharge": {"components": [0.0, -20_000.0]}}
    with pytest.raises(EditRefused, match="cannot change x0 of line load 'surcharge'"):
        session.set_stage_values(project, "s2", "surcharge", {"x0": 1.0})
    back = session.set_stage_values(edited, "s2", "surcharge", None)
    assert back.stages[1].condition_values == {}


def test_a_stage_s_values_convert_with_the_project_s_units():
    project = staged({"condition_values": {"surcharge": {"components": [0.0, -20_000.0]},
                                           "push": {"pressure": 8_000.0}}})
    converted, _ = session.set_units(project, UnitsUpdate(unit_system="kN"))
    assert converted.stages[1].condition_values == {
        "surcharge": {"components": [0.0, -20.0]}, "push": {"pressure": 8.0}}


def test_a_line_load_s_stage_force_goes_to_its_surface_load_in_3d():
    project = staged({"condition_values": {"surcharge": {"components": [1.0, -20_000.0]}}},
                     normal_loads=())
    loads = translate(project, 3)
    surface = next(load for load in loads if load.derived_from == "surcharge")
    stages_3d = translate_stage_values(project, loads, 3)
    assert stages_3d[1]["condition_values"][surface.id] == {
        "components": [1.0, -20_000.0, 0.0]}


# ── The deck ─────────────────────────────────────────────────────────────────

def test_a_load_s_stage_force_is_written_in_that_stage(gmsh_session):
    project = staged({"condition_values": {"surcharge": {"components": [0.0, -25_000.0]},
                                           "push": {"pressure": 8_000.0}}})
    export = writer.export_project(project, MESH)
    assert line_loads(export, "1_First") == [[0.0, -10_000.0, 0.0]]
    assert line_loads(export, "2_Stage_2") == [[0.0, -25_000.0, 0.0]]
    assert normal_loads(export, "1_First") == [5_000.0]
    assert normal_loads(export, "2_Stage_2") == [8_000.0]


def test_a_load_every_stage_gives_the_one_force_is_written_as_it_was(gmsh_session):
    export = writer.export_project(staged({}), MESH)
    assert line_loads(export, "1_First") == line_loads(export, "2_Stage_2") == [
        [0.0, -10_000.0, 0.0]]


def test_a_load_a_stage_switches_off_is_not_written_whatever_its_force(gmsh_session):
    project = staged({"condition_values": {"surcharge": {"components": [0.0, -25_000.0]}}},
                     {"deactivate": ["surcharge"]})
    export = writer.export_project(project, MESH)
    assert line_loads(export, "2_Stage_2") == [[0.0, -25_000.0, 0.0]]
    assert line_loads(export, "3_Stage_3") == []


def test_a_support_holds_what_its_stage_gives_it(gmsh_session):
    project = staged({"condition_values": {"roller_left": {"fixed": [True, True, False]}}})
    export = writer.export_project(project, MESH)
    assert held(export, "1_First", "Left_Edge") == [[True, False, False]]
    assert held(export, "2_Stage_2", "Left_Edge") == [[True, True, False]]
    assert held(export, "2_Stage_2", "Right_Edge") == [[True, False, False]]


def test_a_support_a_stage_switches_off_is_not_held_there(gmsh_session):
    project = staged({"deactivate": ["roller_left"]})
    export = writer.export_project(project, MESH)
    assert held(export, "1_First", "Left_Edge") == [[True, False, False]]
    assert held(export, "2_Stage_2", "Left_Edge") == []


def test_the_stages_list_keeps_its_values_through_the_session(gmsh_session):
    project = staged({})
    listed = stages.set_values(project, "s2", "roller_left", {"fixed": [True, True, True]})
    edited = session.replace_stages(project, StagesUpdate(stages=listed))
    assert edited.stages[1].condition_values == {"roller_left": {"fixed": [True, True,
                                                                           True]}}
