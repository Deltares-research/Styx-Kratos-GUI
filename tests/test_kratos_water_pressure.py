"""Water pressure conditions: the user's, and no other, in the exported deck.

A `WaterPressureCondition` (core/model/schemas.py) prescribes `WATER_PRESSURE` on the whole
soil, a soil part, a face of the domain, a drawn line or a point, as Kratos'
`ApplyScalarConstraintTableProcess` with the fields named as that process names them
(core/kratos/parameters.py:_water_pressure). A project without one fixes no water pressure
at all, whatever its water level, and each condition carries its own level: the project's
is only the default a new one is given.

The three process shapes are each held to the working Kratos deck they were copied from:
the staged excavation reference for a hydrostatic pressure on the whole soil, Kratos'
`tests/Muskat` for one on a boundary part with a tension cut-off and for a phreatic
multi-line, and `tests/seepage_tests` for a uniform one.
"""

from __future__ import annotations

import json

import pytest

from core import session
from core.geometry import solid_model
from core.kratos import deck_files, parameters, writer
from core.model import drafts, script_writer, units
from core.model.schemas import MeshRequest, Project, Stage
from core.model.templates import blank_project, seed_project
from tests import mdpa
from tests.models import muskat as muskat_model

MESH = MeshRequest(element_size=3.0, order=1)


@pytest.fixture(scope="module")
def gmsh_session():
    with solid_model.session():
        yield


def section(conditions: list[dict], water: float | None = -3.5, **changes) -> Project:
    """The seed's ground as a 2D section, with exactly `conditions`."""
    payload = seed_project().model_dump()
    payload.update({"dimension": 2, "section_offset": 20.0,
                    "boundary_conditions": conditions, **changes})
    payload["water"] = None if water is None else {"y": water}
    payload["fluid"] = {**payload["fluid"], "specific_weight": 10_000.0}
    return Project.model_validate(payload)


def condition(id: str = "wp", on: str = "domain", **fields) -> dict:
    """A hydrostatic record about -3.5 m unless `fields` say otherwise."""
    if fields.get("fluid_pressure_type", "Hydrostatic") == "Hydrostatic":
        fields.setdefault("reference_coordinate", -3.5)
    return {"id": id, "name": id, "kind": "water_pressure", "on": on, **fields}


def face(id: str, name: str, **fields) -> dict:
    return condition(id, on="face", face=name, **fields)


def stage_processes(export: dict, stage: str = "1_Stage") -> list[dict]:
    doc = json.loads(export["project_parameters"])
    return doc["stages"][stage]["stage_settings"]["processes"]["constraints_process_list"]


def water_processes(export: dict, stage: str = "1_Stage") -> list[dict]:
    return [p["Parameters"] for p in stage_processes(export, stage)
            if p["Parameters"].get("variable_name") == "WATER_PRESSURE"]


# ── The schema ──────────────────────────────────────────────────────────────

def test_a_project_saved_before_the_conditions_existed_has_none():
    payload = seed_project().model_dump()
    del payload["boundary_conditions"]
    assert not any(c.kind == "water_pressure"
                   for c in Project.model_validate(payload).boundary_conditions)


def test_a_new_project_has_no_water_pressure_condition():
    assert not any(c.kind == "water_pressure" for c in blank_project().boundary_conditions)


@pytest.mark.parametrize("fields, message", [
    (dict(on="line"), "which needs points"),
    (dict(on="line", points=[[0, 0]]), "needs at least two points"),
    (dict(on="point", points=[[0, 0], [1, 0]]), "which is one point, not 2"),
    (dict(on="face"), "which needs face"),
    (dict(on="face", face="up"), "Input should be"),
    (dict(on="part"), "which needs part"),
    (dict(on="part", part="soil_nowhere"),
     "not a soil part of this project; the soil parts are soil_L1, soil_L2"),
    (dict(face="left"), "on 'domain', which takes no face"),
    (dict(on="face", face="left", points=[[0, 0], [0, -1]]), "which takes no points"),
    (dict(on="line", points=[[1, 0], [1, 0], [1, -2]]), "repeats the point"),
    (dict(reference_coordinate=None), "needs its water level"),
    (dict(fluid_pressure_type="Phreatic_Multi_Line"), "needs the points of the line"),
    (dict(x_coordinates=[0.0, 1.0]), "both x_coordinates and y_coordinates"),
    (dict(z_coordinates=[0.0, 0.0]), "z_coordinates but no x_coordinates"),
    (dict(fluid_pressure_type="Phreatic_Multi_Line", x_coordinates=[0.0, 1.0],
          y_coordinates=[1.0]), "as many x as y"),
    (dict(fluid_pressure_type="Phreatic_Multi_Line", x_coordinates=[0.0, 1.0],
          y_coordinates=[1.0, 1.0], z_coordinates=[0.0]), "and z"),
    (dict(fluid_pressure_type="Phreatic_Multi_Line", x_coordinates=[1.0, 0.0],
          y_coordinates=[1.0, 1.0]), "must increase"),
    (dict(pressure_tension_cut_off=-1.0), "greater than or equal to 0"),
])
def test_an_unusable_condition_is_refused(fields, message):
    with pytest.raises(ValueError, match=message):
        section([condition(**fields)])


def test_two_conditions_cannot_share_an_id():
    with pytest.raises(ValueError, match="duplicate boundary condition id"):
        section([condition("a"), face("a", "left")])


def test_a_condition_cannot_take_a_part_s_id():
    taken = seed_project().part_keys()[0]
    with pytest.raises(ValueError, match="collides with an existing model part key"):
        section([condition(taken)])


def test_a_hydrostatic_normal_load_with_its_own_level_needs_no_project_water():
    load = {"id": "n1", "name": "n1", "kind": "normal",
            "points": [[8.0, 0.0], [8.0, -5.0]], "fluid_pressure_type": "Hydrostatic",
            "reference_coordinate": -2.0}
    assert section([], water=None, normal_loads=[load]).normal_loads[0] \
        .reference_coordinate == -2.0
    with pytest.raises(ValueError, match="needs a water level"):
        section([], water=None, normal_loads=[{**load, "reference_coordinate": None}])


def test_the_stresses_convert_with_the_units():
    project = section([condition(fluid_pressure_type="Uniform", value=-20_000.0,
                                 pressure_tension_cut_off=1e5)])
    converted, _ = units.convert_project(project.model_dump(), "kN")
    record = converted["boundary_conditions"][0]
    assert record["value"] == pytest.approx(-20.0)
    assert record["pressure_tension_cut_off"] == pytest.approx(100.0)


# ── Drafts, session and script ───────────────────────────────────────────────

def test_a_draft_is_hydrostatic_and_fixed_and_copies_the_water_level_in():
    record = drafts.water_pressure_condition(section([]), "domain")
    assert (record.id, record.name) == ("waterpressure_1", "Water pressure 1")
    assert (record.fluid_pressure_type, record.is_fixed, record.reference_coordinate) \
        == ("Hydrostatic", True, -3.5)
    assert drafts.water_pressure_condition(
        section([]), "domain", reference_coordinate=-1.0).reference_coordinate == -1.0


def test_a_hydrostatic_draft_with_no_level_anywhere_is_refused():
    with pytest.raises(drafts.DraftError, match="needs the level where its pressure is zero"):
        drafts.water_pressure_condition(section([], water=None), "domain")
    uniform = drafts.water_pressure_condition(section([], water=None), "domain",
                                              fluid_pressure_type="Uniform")
    assert uniform.reference_coordinate is None


def test_drafted_lines_and_points_start_in_the_section_and_only_in_2d():
    project = section([])
    assert len(drafts.water_pressure_condition(project, "line").points) == 2
    assert drafts.water_pressure_condition(project, "point").points == [(12.5, -12.5)]
    for on in ("line", "point"):
        with pytest.raises(drafts.DraftError, match="2D section"):
            drafts.water_pressure_condition(section([], dimension=3), on)


def test_a_drafted_hydrostatic_normal_load_stores_the_level_it_uses():
    assert drafts.normal_load(section([]), hydrostatic=True).reference_coordinate == -3.5
    assert drafts.normal_load(section([])).reference_coordinate is None


def test_the_session_adds_changes_and_removes_a_condition():
    project = session.add_condition(section([]), drafts.water_pressure_condition(
        section([]), "face", face="left", reference_coordinate=-1.0))
    project = session.update_condition(project, "waterpressure_1",
                                     pressure_tension_cut_off=1e5)
    assert session.find_condition(project, "waterpressure_1").pressure_tension_cut_off == 1e5
    assert session.remove_condition(project, "waterpressure_1").boundary_conditions == []


def test_a_new_target_drops_what_the_old_one_named():
    project = section([face("wp", "left")])
    moved = session.find_condition(
        session.update_condition(project, "wp", on="part", part="soil_L2"), "wp")
    assert (moved.on, moved.face, moved.part) == ("part", None, "soil_L2")


def test_the_session_refuses_an_id_a_part_has():
    project = section([])
    record = drafts.water_pressure_condition(project, "domain", id=project.part_keys()[0])
    with pytest.raises(session.EditRefused, match="already a part"):
        session.add_condition(project, record)


def test_a_model_script_writes_the_conditions_out():
    project = section([face("wp", "right", reference_coordinate=-1.0,
                            pressure_tension_cut_off=1e5)])
    text = script_writer.script(project)
    assert "WaterPressureCondition(" in text and "The boundary conditions" in text


# ── The deck ────────────────────────────────────────────────────────────────

def test_without_a_condition_the_deck_fixes_no_water_pressure(gmsh_session):
    export = writer.export_project(section([]), MESH)
    assert water_processes(export) == []
    assert any("fixes no pressure by itself" in w for w in export["warnings"])


def test_a_hydrostatic_condition_on_the_whole_soil_is_the_reference_process(gmsh_session):
    export = writer.export_project(section([condition()]), MESH)
    assert water_processes(export) == [{
        "model_part_name": "PorousDomain", "variable_name": "WATER_PRESSURE",
        "is_fixed": True, "table": 0, "fluid_pressure_type": "Hydrostatic",
        "gravity_direction": 1, "reference_coordinate": -3.5, "specific_weight": 10_000.0,
    }]
    assert not any("fixes no pressure" in w for w in export["warnings"])


def test_a_condition_s_level_is_its_own_not_the_project_s(gmsh_session):
    export = writer.export_project(
        section([condition(reference_coordinate=-8.0)], water=-2.0), MESH)
    assert water_processes(export)[0]["reference_coordinate"] == -8.0
    dry = writer.export_project(section([condition()], water=None), MESH)
    assert water_processes(dry)[0]["reference_coordinate"] == -3.5


@pytest.fixture(scope="module")
def every_target(gmsh_session):
    """Every shape at once, listed most specific first: a pressure at a point, a uniform
    one along a drawn line, a head on a face, one on a soil part, a start value on the
    whole soil, and a face this section does not have."""
    return writer.export_project(section([
        condition("well", on="point", fluid_pressure_type="Uniform", value=-90_000.0,
                  points=[[10.0, -12.0]]),
        condition("ditch", on="line", fluid_pressure_type="Uniform", value=-5_000.0,
                  points=[[20.0, -2.0], [20.0, -8.0]]),
        face("left_head", "left", reference_coordinate=-1.0,
             pressure_tension_cut_off=1e5),
        condition("deep", on="part", part="soil_L2", reference_coordinate=-6.0),
        condition("initial", fluid_pressure_type="Phreatic_Multi_Line", is_fixed=False,
                  x_coordinates=[-1.0, 20.0, 51.0], y_coordinates=[-1.0, -2.0, -6.0]),
        face("front_head", "front"),
    ]), MESH)


def test_start_values_come_first_then_the_least_specific_target(every_target):
    """Kratos keeps the value written last on a node, so the point wins over the line,
    the line over the face, the face over the part."""
    names = writer._part_names(section([]))
    assert [(p["is_fixed"], p["model_part_name"])
            for p in water_processes(every_target)] == [
        (False, "PorousDomain"), (True, f"PorousDomain.{names['soil_L2']}"),
        (True, "PorousDomain.Left_Edge"), (True, "PorousDomain.ditch"),
        (True, "PorousDomain.well")]


def test_a_pressure_on_a_part_is_measured_from_its_own_level(every_target):
    deep = water_processes(every_target)[1]
    assert (deep["fluid_pressure_type"], deep["reference_coordinate"]) == ("Hydrostatic", -6.0)


def test_a_head_on_a_face_names_the_face_part_and_its_cut_off(every_target):
    head = water_processes(every_target)[2]
    assert head["model_part_name"] == "PorousDomain.Left_Edge"
    assert (head["reference_coordinate"], head["pressure_tension_cut_off"]) == (-1.0, 1e5)


def test_a_phreatic_multi_line_is_the_muskat_deck_s_process(every_target):
    initial = water_processes(every_target)[0]
    assert initial == {
        "model_part_name": "PorousDomain", "variable_name": "WATER_PRESSURE",
        "is_fixed": False, "table": [0, 0, 0], "fluid_pressure_type": "Phreatic_Multi_Line",
        "gravity_direction": 1, "out_of_plane_direction": 2,
        "x_coordinates": [-1.0, 20.0, 51.0], "y_coordinates": [-1.0, -2.0, -6.0],
        "z_coordinates": [0.0, 0.0, 0.0], "specific_weight": 10_000.0,
    }


def test_a_uniform_pressure_on_a_line_holds_the_nodes_on_that_line(every_target):
    uniform = water_processes(every_target)[3]
    assert uniform == {"model_part_name": "PorousDomain.ditch",
                       "variable_name": "WATER_PRESSURE", "is_fixed": True,
                       "value": -5_000.0, "table": 0}
    deck = mdpa.parse(every_target["mdpa"])
    nodes = deck.parts["ditch"].nodes
    assert len(nodes) >= 3
    assert all(abs(deck.nodes[n][0] - 20.0) < 1e-6 and -8.0 - 1e-6 <= deck.nodes[n][1]
               <= -2.0 + 1e-6 for n in nodes)


def test_a_pressure_at_a_point_holds_the_one_node_there(every_target):
    assert water_processes(every_target)[4]["value"] == -90_000.0
    deck = mdpa.parse(every_target["mdpa"])
    [node] = deck.parts["well"].nodes
    assert deck.nodes[node][:2] == pytest.approx((10.0, -12.0))


def test_a_point_drawn_a_hair_off_the_ground_holds_the_node_on_the_ground(gmsh_session):
    """The GUI snaps a point onto the ground as its rounded sections show it, so it can be
    micrometres above the real surface: it is put on the surface, not left in the air."""
    export = writer.export_project(section([
        condition("well", on="point", fluid_pressure_type="Uniform", value=-1.0,
                  points=[[10.0, 3e-5]]),
    ]), MESH)
    deck = mdpa.parse(export["mdpa"])
    [node] = deck.parts["well"].nodes
    assert deck.nodes[node][:2] == pytest.approx((10.0, 0.0), abs=1e-9)


def test_a_point_well_above_the_ground_still_has_no_mesh(gmsh_session):
    with pytest.raises(writer.ExportError, match="has no mesh at its point"):
        writer.export_project(section([
            condition("well", on="point", fluid_pressure_type="Uniform", value=-1.0,
                      points=[[10.0, 0.5]]),
        ]), MESH)


def test_a_face_the_section_does_not_have_is_left_out_with_a_warning(every_target):
    assert len(water_processes(every_target)) == 5
    assert any("'front_head' is on the front face" in w
               for w in every_target["warnings"])


def test_targets_of_different_kinds_overlap_without_a_warning(every_target):
    assert not any("shared node" in w for w in every_target["warnings"])


def test_two_fixed_conditions_of_one_kind_on_shared_nodes_are_warned_about(gmsh_session):
    """Two layers meet along a line of nodes; on those the later record wins."""
    export = writer.export_project(section([
        condition("upper", on="part", part="soil_L1", reference_coordinate=-1.0),
        condition("lower", on="part", part="soil_L2", reference_coordinate=-6.0),
    ]), MESH)
    assert any("'upper' and 'lower' both fix the pressure" in w
               and "keeps 'lower''s value" in w for w in export["warnings"])


def test_a_phreatic_line_s_own_z_coordinates_are_written(gmsh_session):
    export = writer.export_project(section([condition(
        fluid_pressure_type="Phreatic_Multi_Line", x_coordinates=[0.0, 25.0],
        y_coordinates=[-1.0, -2.0], z_coordinates=[5.0, 5.0])]), MESH)
    assert water_processes(export)[0]["z_coordinates"] == [5.0, 5.0]


def test_a_point_is_left_out_of_a_3d_deck(gmsh_session):
    export = writer.export_project(section([
        condition("well", on="point", fluid_pressure_type="Uniform",
                  points=[[10.0, -12.0]]),
    ], dimension=3), MeshRequest(element_size=8.0, order=1))
    assert water_processes(export) == []
    assert any("'well' is on a point, which is drawn in the 2D section" in w
               for w in export["warnings"])


def test_an_inactive_condition_is_not_written(gmsh_session):
    export = writer.export_project(section([condition(active=False)]), MESH)
    assert water_processes(export) == []


def _staged(conditions: list[dict]) -> tuple[dict, list[str]]:
    from tests.models import excavation
    payload = excavation.excavation_project().model_dump()
    payload["boundary_conditions"] = conditions
    export = writer.export_project(Project.model_validate(payload),
                                   MeshRequest(element_size=4.0, order=1))
    doc = json.loads(export["project_parameters"])
    return export, doc["orchestrator"]["settings"]["execution_list"]


def test_a_head_on_a_face_goes_with_each_lift_that_reaches_it(gmsh_session):
    """The excavation splits the left face into one segment per lift; each segment's
    pressure leaves the deck in the stage its lift is dug out in."""
    export, order = _staged([face("wp", "left", reference_coordinate=-1.5)])
    named = {stage: {p["model_part_name"] for p in water_processes(export, stage)}
             for stage in (order[0], order[-1])}
    assert "PorousDomain.Left_Edge" in named[order[0]]
    assert "PorousDomain.Left_Edge" in named[order[-1]]
    lifts = named[order[0]] - named[order[-1]]
    assert lifts and all(name.endswith("_Left_Edge") for name in lifts)


def test_a_pressure_on_a_staged_layer_goes_with_each_of_its_lifts(gmsh_session):
    """A layer is every body dug out of it: the retained side stays, and each lift
    leaves with its own stage."""
    export, order = _staged([condition("top", on="part", part="soil_L_top",
                                       reference_coordinate=-1.5)])
    first = {p["model_part_name"] for p in water_processes(export, order[0])}
    last = {p["model_part_name"] for p in water_processes(export, order[-1])}
    assert len(first) == 4 and len(last) == 1 and last < first


def test_a_coupled_soil_with_no_condition_is_warned_about(gmsh_session):
    project = section([])
    payload = project.model_dump()
    for material in payload["materials"]:
        material["variables"]["GEO_DRAINAGE_TYPE"] = "FULLY_COUPLED"
    export = writer.export_project(Project.model_validate(payload), MESH)
    assert any("couples it to the deformation" in w for w in export["warnings"])


def test_a_normal_load_s_own_level_is_the_one_its_process_reads(gmsh_session):
    load = {"id": "n1", "name": "River", "kind": "normal",
            "points": [[8.0, 0.0], [8.0, -5.0]], "fluid_pressure_type": "Hydrostatic",
            "reference_coordinate": -2.0}
    export = writer.export_project(section([], normal_loads=[load]), MESH)
    doc = json.loads(export["project_parameters"])
    loads = doc["stages"]["1_Stage"]["stage_settings"]["processes"]["loads_process_list"]
    process = next(p for p in loads if p["process_name"] == "ApplyNormalLoadTableProcess")
    assert process["Parameters"]["reference_coordinate"] == -2.0


def test_the_water_pressure_entry_is_what_the_process_is_written_from():
    entry = parameters.WaterPressure(
        part="Right_Edge", fluid_pressure_type="Hydrostatic", is_fixed=True, value=0.0,
        reference_coordinate=1.6, x_coordinates=(), y_coordinates=(), z_coordinates=(),
        pressure_tension_cut_off=1e5, specific_weight=1e4)
    assert parameters._water_pressure(entry)["Parameters"] == {
        "model_part_name": "PorousDomain.Right_Edge", "variable_name": "WATER_PRESSURE",
        "is_fixed": True, "table": 0, "fluid_pressure_type": "Hydrostatic",
        "gravity_direction": 1, "reference_coordinate": 1.6, "specific_weight": 1e4,
        "pressure_tension_cut_off": 1e5,
    }


# ── Water conditions per stage ──────────────────────────────────────────────

def _sequenced(conditions: list[dict], stages: list[dict], **changes) -> Project:
    return section(conditions, stages=stages, **changes)


HIGH_THEN_LOW = [
    {"id": "p1", "name": "High water", "deactivate": ["low"]},
    {"id": "p2", "name": "Low water", "parent": "p1", "activate": ["low"],
     "deactivate": ["high"]},
    {"id": "p3", "name": "Dry", "parent": "p2", "deactivate": ["low"]},
]


def test_a_water_condition_and_a_support_are_keys_a_stage_switches():
    project = section([condition("pore"), {"id": "fix", "name": "fix",
                                           "kind": "displacement", "on": "face",
                                           "face": "bottom", "fixed": [True, True, True]}])
    assert "pore" in project.stageable_keys()
    assert "pore" in project.stageable_parts
    assert "fix" in project.stageable_keys()


def test_each_stage_writes_the_water_conditions_its_stage_has_on(gmsh_session):
    export = writer.export_project(_sequenced(
        [condition("high", reference_coordinate=0.0),
         condition("low", reference_coordinate=-5.0)], HIGH_THEN_LOW), MESH)
    levels = [[p["reference_coordinate"] for p in water_processes(export, stage)
               if p["is_fixed"]]
              for stage in ("1_High_water", "2_Low_water", "3_Dry")]
    assert levels == [[0.0], [-5.0], []]


def test_a_fixed_condition_a_stage_switches_off_is_freed_in_that_stage(gmsh_session):
    """Kratos' Hydrostatic process has no `ExecuteFinalize`, so it would hold its nodes
    in the stages after its own. The stage that switches it off writes it again, not
    fixed: that frees the nodes at the values they have (`parameters._freed`). Not
    where the stage fixes the whole soil anyway, as the low water does the high's."""
    export = writer.export_project(_sequenced(
        [condition("high", reference_coordinate=0.0),
         condition("low", reference_coordinate=-5.0)], HIGH_THEN_LOW), MESH)
    written = [[(p["reference_coordinate"], p["is_fixed"])
                for p in water_processes(export, stage)]
               for stage in ("1_High_water", "2_Low_water", "3_Dry")]
    assert written == [[(0.0, True)], [(-5.0, True)], [(-5.0, False)]]
    fixed, freed = water_processes(export, "2_Low_water")[0], \
        water_processes(export, "3_Dry")[0]
    assert freed == {**fixed, "is_fixed": False}


def _pressure(part: str | None, key: str, fluid_pressure_type: str = "Hydrostatic",
              is_fixed: bool = True) -> parameters.WaterPressure:
    return parameters.WaterPressure(
        part=part, fluid_pressure_type=fluid_pressure_type, is_fixed=is_fixed, value=0.0,
        reference_coordinate=0.0, x_coordinates=(), y_coordinates=(), z_coordinates=(),
        pressure_tension_cut_off=0.0, specific_weight=1e4, condition=key)


def _second_stage_water(pressures: list[parameters.WaterPressure], first: set[str],
                        second: set[str], active: frozenset[str] | None = None
                        ) -> list[tuple[str, bool | str]]:
    """(part, is_fixed) of each water pressure process of the second of two stages,
    the first having the keys `first` on and the second `second`; "freed" for the deck's
    own process that frees a part's nodes and sets nothing."""
    stages = [parameters.Stage(name="1_First", conditions=frozenset(first)),
              parameters.Stage(name="2_Second", conditions=frozenset(second),
                               active=active)]
    doc = json.loads(parameters.project_parameters([], [], stages,
                                                   water_pressures=pressures))
    listed = doc["stages"]["2_Second"]["stage_settings"]["processes"]
    return [(p["Parameters"]["model_part_name"],
             "freed" if p["python_module"] == deck_files.FREE_VARIABLE_MODULE
             else p["Parameters"]["is_fixed"])
            for p in listed["constraints_process_list"]
            if p["Parameters"].get("variable_name") == "WATER_PRESSURE"]


DRAIN = _pressure("Left", "drain")
"""A fixed pressure the second stage of `_second_stage_water` switches on."""


@pytest.mark.parametrize("river, first, second, active, expected", [
    (_pressure("Right", "river"), {"river"}, {"drain"}, None,
     [("PorousDomain.Right", False), ("PorousDomain.Left", True)]),
    (_pressure("Right", "river", "Phreatic_Multi_Line"), {"river"}, {"drain"}, None,
     [("PorousDomain.Right", False), ("PorousDomain.Left", True)]),
    # Kratos frees a Uniform one's nodes when its stage ends.
    (_pressure("Right", "river", "Uniform"), {"river"}, {"drain"}, None,
     [("PorousDomain.Left", True)]),
    # Start values hold nothing.
    (_pressure("Right", "river", is_fixed=False), {"river"}, {"drain"}, None,
     [("PorousDomain.Left", True)]),
    # The part is gone from the stage: nothing names it there.
    (_pressure("Right", "river"), {"river"}, {"drain"}, frozenset({"Left"}),
     [("PorousDomain.Left", True)]),
    # Written again, it would act after the stage's own pressures: the deck's own
    # process frees its nodes, and sets nothing (`parameters._freed_soils`).
    (_pressure("Right", "interpolated", parameters.INTERPOLATE_LINE),
     {"interpolated", "drain"}, {"drain"}, None,
     [("PorousDomain.Right", "freed"), ("PorousDomain.Left", True)]),
    # A fixed pressure on the same part fixes its nodes again anyway.
    (_pressure("Left", "interpolated", parameters.INTERPOLATE_LINE),
     {"interpolated", "drain"}, {"drain"}, None,
     [("PorousDomain.Left", True)]),
], ids=["hydrostatic", "phreatic", "uniform", "start values", "part gone", "interpolated",
        "interpolated, fixed again"])
def test_which_pressure_a_stage_that_switches_it_off_frees(river, first, second, active,
                                                           expected):
    assert _second_stage_water([river, DRAIN], first, second, active) == expected


def test_the_start_values_a_stage_writes_are_its_own_new_ones():
    """A water line's start values in the stage it comes on, or comes on with other
    values (another key); any other start value in every stage it is on in; never a
    fixed pressure, nor the writer's own, which have no condition."""
    from dataclasses import replace
    line = replace(_pressure(None, "line", is_fixed=False), initial=True, name="Line")
    lowered = replace(line, condition="line#1")
    face = replace(_pressure("Left", "face", is_fixed=False), name="Face")
    river = replace(_pressure("Right", "river"), name="River")
    dried = _pressure("Dried", "", is_fixed=False)
    stages = [parameters.Stage(name=f"{number}_S", conditions=frozenset(on))
              for number, on in enumerate([{"line", "face", "river"},
                                           {"line", "face", "river"},
                                           {"line#1", "face"}], start=1)]
    written = parameters.start_values_written([line, lowered, face, river, dried], stages)
    assert [[p.name for p in each] for each in written] == [
        ["Line", "Face"], ["Face"], ["Line", "Face"]]


def test_start_values_a_coupled_stage_writes_again_are_warned_about():
    """They set the water pressure back to their own values, and the excess pore
    pressure of the stages before is lost (`condition_checks.start_values_again`). Not
    in the first stage, where the water starts, and not in a drained soil, whose
    pressure only a lowered line changes."""
    from core.kratos import condition_checks
    project = _sequenced([condition("high", reference_coordinate=0.0, is_fixed=False),
                          condition("low", reference_coordinate=-5.0, is_fixed=False)],
                         HIGH_THEN_LOW)
    written = [["High"], ["Low"], ["Low"]]
    drained = project.model_dump()
    for material in drained["materials"]:
        material["variables"]["GEO_DRAINAGE_TYPE"] = "CONSTANT_PW_FIELD"
    assert condition_checks.start_values_again(Project.model_validate(drained),
                                               written) == []
    warned = condition_checks.start_values_again(_coupled(project), written)
    assert len(warned) == 1, warned
    assert warned[0].startswith("'Low' gives start values, which the deck writes again "
                                "in stage 'Low water', 'Dry'")


def test_start_values_a_dynamic_flow_stage_writes_again_are_warned_about():
    """A static flow stage is solved to its steady state wherever it starts."""
    from core.kratos import condition_checks
    stages = [Stage(id="flow", name="Flow", calculation="flow"),
              Stage(id="lower", name="Lower", parent="flow", calculation="flow",
                    time_integration="dynamic", duration=50.0, time_step=5.0),
              Stage(id="hold", name="Hold", parent="lower", calculation="flow")]
    project = muskat_model.muskat(stages=stages)
    warned = condition_checks.start_values_again(project, [["Head"]] * 3)
    assert len(warned) == 1 and "stage 'Lower'" in warned[0] and "the flow" in warned[0]


def test_a_pressure_fixed_again_where_it_was_is_not_freed_first():
    """A new value on the same part, or a fixed pressure on the whole soil, fixes the
    nodes again anyway."""
    river, lower = _pressure("Right", "river"), _pressure("Right", "river#2")
    assert _second_stage_water([river, lower, DRAIN], {"river"}, {"river#2", "drain"}) \
        == [("PorousDomain.Right", True), ("PorousDomain.Left", True)]
    soil = _pressure(None, "soil")
    assert _second_stage_water([river, soil], {"river"}, {"soil"}) \
        == [("PorousDomain", True)]


def test_two_conditions_no_stage_has_on_together_are_not_warned_about(gmsh_session):
    export = writer.export_project(_sequenced(
        [condition("high", reference_coordinate=0.0),
         condition("low", reference_coordinate=-5.0)], HIGH_THEN_LOW), MESH)
    assert not any("both fix the pressure" in w for w in export["warnings"])


def test_a_condition_a_stage_switches_is_removed_from_the_stages_too():
    project = _sequenced([condition("high", reference_coordinate=0.0),
                       condition("low", reference_coordinate=-5.0)], HIGH_THEN_LOW)
    assert any("low" in s.activate + s.deactivate for s in project.stages)

    def staged(edited):
        return {key for s in edited.stages for key in s.activate + s.deactivate}

    removed = session.remove_condition(project, "low")
    assert [c.id for c in removed.boundary_conditions] == ["high"]
    assert "low" not in staged(removed)
    from core.model.schemas import ConditionsUpdate
    replaced = session.replace_conditions(project, ConditionsUpdate(
        boundary_conditions=[project.boundary_conditions[0]]))
    assert removed.model_dump() == replaced.model_dump()


def _coupled(project: Project) -> Project:
    payload = project.model_dump()
    for material in payload["materials"]:
        material["variables"]["GEO_DRAINAGE_TYPE"] = "FULLY_COUPLED"
    return Project.model_validate(payload)


def test_a_soil_a_stage_makes_coupled_is_warned_about_as_one_built_coupled():
    """The checks read the soil of each stage (`stages.materials_in`). The seed's ground
    is loose sand (drained) in the first stage; a second stage that makes it stiff clay
    (coupled), with nothing fixing its water, is warned about -- and the same stage
    with the ground left drained is not."""
    from core.kratos import condition_checks
    built = section([])
    drained = {key: "m2" for key in built.soil_body_materials}
    coupled = {key: "m4" for key in built.soil_body_materials}

    def warned(second: dict) -> list[str]:
        project = _sequenced(
            [condition("high", fluid_pressure_type="Uniform", value=0.0)],
            [{"id": "p1", "name": "Wet", "soil_material": drained},
             {"id": "p2", "name": "Dry", "parent": "p1", "deactivate": ["high"],
              **second}])
        return [w for w in condition_checks.warnings(project) if "is free there" in w]
    assert not warned({})
    free = warned({"soil_material": coupled})
    assert len(free) == 1 and "stage 'Dry'" in free[0] and "'Clay, stiff'" in free[0], free


def test_a_soil_a_stage_makes_without_permeability_is_refused_in_flow():
    from core.kratos import condition_checks
    built = muskat_model.muskat()
    tight = built.materials[0].model_copy(update={
        "id": "tight", "name": "tight",
        "variables": {k: v for k, v in built.materials[0].variables.items()
                      if k != "PERMEABILITY_XX"}})
    project = muskat_model.muskat(
        materials=[*built.materials, tight],
        stages=[Stage(id="first", name="First", calculation="flow"),
                Stage(id="made", name="Made tight", parent="first", calculation="flow",
                      soil_material={"soil_soil": "tight"})])
    assert "'tight' has no PERMEABILITY_XX" in (condition_checks.flow_refusal(project) or "")
    assert condition_checks.flow_refusal(built) is None


@pytest.mark.parametrize("high, low", [
    ({"reference_coordinate": 0.0}, {"reference_coordinate": -5.0}),
    ({"fluid_pressure_type": "Uniform", "value": 0.0},
     {"fluid_pressure_type": "Uniform", "value": -50.0}),
], ids=["hydrostatic", "uniform"])
def test_a_stage_that_leaves_a_coupled_soil_s_water_free_is_warned_about(high, low):
    """A condition a stage switches off holds nothing there, whatever its type: Kratos
    frees a Uniform one's nodes when its stage ends, and the deck a Hydrostatic one's in
    the stage that switches it off (tests/kratos/test_live_conditions.py)."""
    from core.kratos import condition_checks
    project = _coupled(_sequenced([condition("high", **high), condition("low", **low)],
                                  HIGH_THEN_LOW))
    free = [w for w in condition_checks.warnings(project) if "is free there" in w]
    assert len(free) == 1 and "stage 'Dry'" in free[0], free
