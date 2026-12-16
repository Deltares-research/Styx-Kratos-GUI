"""Kratos .mdpa export: node tables, element blocks, sub-model parts and materials."""

import json
from types import SimpleNamespace

import pytest

from core.model import schemas
from core.geometry import solid_model
from core.kratos import writer
KILO = 1000.0  # kN -> N: these tests write old-style projects, converted on load (core/model/migration.py)
from core.model.schemas import LineLoad, MeshRequest, PointLoad, Stage
from core.model.templates import seed_project
from tests import mdpa

# Kratos' own node ordering for the quadratic simplices, as (midside index -> corners).
# Asserting the midside node really is the midpoint of that edge is what catches a
# wrong permutation of gmsh's ordering, which differs for the tetrahedron.
MIDSIDES = {
    6: {3: (0, 1), 4: (1, 2), 5: (2, 0)},
    10: {4: (0, 1), 5: (1, 2), 6: (0, 2), 7: (0, 3), 8: (1, 3), 9: (2, 3)},
}


@pytest.fixture(scope="module")
def session():
    with solid_model.session():
        yield


@pytest.fixture(scope="module")
def solid(session):
    """The 3D model: quadratic tetrahedra."""
    project = seed_project()
    return writer.export_project(project, MeshRequest(element_size=6.0, order=2))


@pytest.fixture(scope="module")
def section(session):
    """A plane-strain elevation with its own dimension-native line load."""
    project = seed_project()
    project.dimension = 2
    project.section_offset = 20.0
    project.loads = [LineLoad(
        id="load_line", name="LineLoad_1", x0=1.0, x1=10.0,
        y=project.domain.y_top, thickness=0.25, components=(0.0, -20_000.0),
    )]
    return writer.export_project(project, MeshRequest(element_size=6.0, order=2))


def deck_of(export: dict) -> mdpa.Deck:
    return mdpa.parse(export["mdpa"])


def _stage_settings(export: dict) -> dict:
    """The lone stage's settings, found by position rather than by name -- the
    orchestrator can name its one stage however it likes."""
    doc = json.loads(export["project_parameters"])
    return next(iter(doc["stages"].values()))["stage_settings"]


def _load_process(export: dict, part_name: str) -> dict:
    processes = _stage_settings(export)["processes"]
    return next(p["Parameters"] for p in processes["loads_process_list"]
                if p["Parameters"]["model_part_name"] == f"PorousDomain.{part_name}")


# ── Shape of the deck ───────────────────────────────────────────────────────

def test_the_solid_model_is_written_as_quadratic_tetrahedra(solid):
    deck = deck_of(solid)
    assert deck.properties[0] == 0
    assert all(property_id > 0 for property_id in deck.properties[1:])
    assert deck.nodes
    assert {block.name for block in deck.elements} == {"SmallStrainUPwDiffOrderElement3D10N"}
    assert all(len(nodes) == 10 for block in deck.elements for nodes in block.entries.values())


def test_the_section_is_written_as_quadratic_triangles(section):
    deck = deck_of(section)
    assert {block.name for block in deck.elements} == {"SmallStrainUPwDiffOrderElement2D6N"}
    assert all(len(nodes) == 6 for block in deck.elements for nodes in block.entries.values())


def test_first_order_writes_linear_elements(session):
    export = writer.export_project(seed_project(), MeshRequest(element_size=8.0, order=1))
    deck = deck_of(export)
    assert {block.name for block in deck.elements} == {"UPwSmallStrainElement3D4N"}


def test_one_element_block_and_one_sub_model_part_per_soil_layer(solid):
    deck = deck_of(solid)
    # The seeded example is two stacked layers, named in templates.py.
    assert [part for part in deck.parts if part in ("Soil_1", "Soil_2")] == ["Soil_1", "Soil_2"]
    assert len(deck.elements) == 2


# ── Geometric correctness ───────────────────────────────────────────────────

def midside_failures(deck: mdpa.Deck) -> list[tuple[int, int]]:
    bad = []
    for block in deck.elements:
        for element_id, nodes in block.entries.items():
            edges = MIDSIDES.get(len(nodes))
            if edges is None:
                continue
            for index, (first, second) in edges.items():
                a, b = deck.nodes[nodes[first]], deck.nodes[nodes[second]]
                middle = deck.nodes[nodes[index]]
                if any(abs((a[k] + b[k]) / 2 - middle[k]) > 1e-6 for k in range(3)):
                    bad.append((element_id, index))
    return bad


def test_every_midside_node_of_a_tetrahedron_is_its_edge_midpoint(solid):
    """gmsh orders the last two midside nodes of a tet10 the other way round from
    Kratos. Without the permutation the deck parses fine and computes nonsense."""
    assert midside_failures(deck_of(solid)) == []


def test_every_midside_node_of_a_triangle_is_its_edge_midpoint(section):
    assert midside_failures(deck_of(section)) == []


def test_every_tetrahedron_has_positive_volume(solid):
    deck = deck_of(solid)
    for block in deck.elements:
        for element_id, nodes in block.entries.items():
            a, b, c, d = (deck.nodes[n] for n in nodes[:4])
            u = [b[i] - a[i] for i in range(3)]
            v = [c[i] - a[i] for i in range(3)]
            w = [d[i] - a[i] for i in range(3)]
            cross = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2],
                     u[0] * v[1] - u[1] * v[0])
            assert sum(cross[i] * w[i] for i in range(3)) > 0, element_id


def test_every_triangle_is_counter_clockwise(section):
    deck = deck_of(section)
    for block in deck.elements:
        for element_id, nodes in block.entries.items():
            (x1, y1, _), (x2, y2, _), (x3, y3, _) = (deck.nodes[n] for n in nodes[:3])
            assert (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1) > 0, element_id


def test_the_section_is_written_in_the_kratos_xy_plane(section):
    """The section already *is* the x-y plane at z = 0, which is exactly where Kratos
    plane strain reads it. Nothing is remapped -- the numbers pass straight through."""
    deck = deck_of(section)
    assert all(z == 0.0 for _, _, z in deck.nodes.values())
    domain = seed_project().domain
    xs = [x for x, _, _ in deck.nodes.values()]
    ys = [y for _, y, _ in deck.nodes.values()]
    assert min(xs) == pytest.approx(domain.x0) and max(xs) == pytest.approx(domain.x1)
    assert min(ys) == pytest.approx(domain.y_bottom) and max(ys) == pytest.approx(domain.y_top)


# ── Bookkeeping invariants ──────────────────────────────────────────────────

def test_node_ids_are_contiguous_from_one_and_every_node_is_used(solid):
    deck = deck_of(solid)
    assert sorted(deck.nodes) == list(range(1, len(deck.nodes) + 1))
    used = {n for block in deck.elements for nodes in block.entries.values() for n in nodes}
    used |= {n for block in deck.conditions for nodes in block.entries.values() for n in nodes}
    assert used == set(deck.nodes)


def test_elements_and_conditions_are_each_numbered_from_one(section):
    """Two id spaces, not one: Kratos keeps conditions in a container of their own, and
    a sub-model part's `Conditions` list is read against that container."""
    deck = deck_of(section)
    for ids in (deck.element_ids(), deck.condition_ids()):
        assert ids
        assert sorted(ids) == list(range(1, len(ids) + 1))


def test_a_load_part_lists_its_conditions_by_their_own_ids(section):
    deck = deck_of(section)
    part = deck.parts["LineLoad_1"]
    assert part.conditions == sorted(deck.condition_ids())
    assert part.nodes == sorted({n for block in deck.conditions
                                 for c in part.conditions
                                 for n in block.entries[c]})


def test_a_sub_model_part_lists_exactly_the_nodes_of_its_elements(solid):
    """The invariant every part of the GiD reference deck satisfies."""
    deck = deck_of(solid)
    for name, part in deck.parts.items():
        if not part.elements:
            continue
        expected = sorted({n for e in part.elements for n in deck.element(e)})
        assert part.nodes == expected, name
        assert part.elements == sorted(part.elements), name


def test_the_element_count_matches_the_reported_mesh_statistics(solid):
    assert len(deck_of(solid).element_ids()) == solid["stats"]["elements"]


# ── Boundary groups and loads ───────────────────────────────────────────────

def test_boundary_groups_lie_on_their_domain_plane(solid):
    deck = deck_of(solid)
    domain = seed_project().domain
    planes = {"Bottom_Fixed": (1, domain.y_bottom), "Top_Surface": (1, domain.y_top),
              "Left_Edge": (0, domain.x0), "Right_Edge": (0, domain.x1),
              "Front_Edge": (2, domain.z0), "Back_Edge": (2, domain.z1)}
    for name, (axis, value) in planes.items():
        assert name in deck.parts, name
        assert deck.parts[name].nodes
        for node in deck.parts[name].nodes:
            assert deck.nodes[node][axis] == pytest.approx(value), name


def test_the_3d_deck_is_written_y_up(solid):
    """The internal frame passes straight through the exporter: no swap back to a
    Z-up Kratos convention on the way out. The deck's vertical extent is the domain's
    depth on Y, its out-of-plane extent is the domain width on Z, and the two named
    horizontal faces sit where Y says they do."""
    deck = deck_of(solid)
    domain = seed_project().domain

    ys = [y for _, y, _ in deck.nodes.values()]
    zs = [z for _, _, z in deck.nodes.values()]
    assert min(ys) == pytest.approx(domain.y_bottom) and max(ys) == pytest.approx(domain.y_top)
    assert min(zs) == pytest.approx(domain.z0) and max(zs) == pytest.approx(domain.z1)

    assert all(deck.nodes[n][1] == pytest.approx(domain.y_bottom)
               for n in deck.parts["Bottom_Fixed"].nodes)
    assert all(deck.nodes[n][1] == pytest.approx(domain.y_top)
               for n in deck.parts["Top_Surface"].nodes)
    # ...and Front/Back are the out-of-plane pair, which is Z.
    assert all(deck.nodes[n][2] == pytest.approx(domain.z0)
               for n in deck.parts["Front_Edge"].nodes)
    assert all(deck.nodes[n][2] == pytest.approx(domain.z1)
               for n in deck.parts["Back_Edge"].nodes)


def test_the_section_has_no_out_of_plane_boundary_groups(section):
    deck = deck_of(section)
    assert "Front_Edge" not in deck.parts and "Back_Edge" not in deck.parts
    assert deck.parts["Bottom_Fixed"].nodes


def test_boundary_groups_follow_a_drawn_body_that_does_not_fill_the_domain():
    """A drawn soil is not held to the layer block. Read off `project.domain`, the
    faces it never reaches came out empty and the deck lost `Right_Edge` and
    `Bottom_Fixed` -- the bug this guards."""
    project = seed_project()  # domain x 0..25, y -25..0
    # A 5 x 3 block in the domain's top-left corner, one node per corner.
    world = {1: (0.0, 0.0, 0.0), 2: (5.0, 0.0, 0.0),
             3: (5.0, -3.0, 0.0), 4: (0.0, -3.0, 0.0)}
    node_id = {tag: tag for tag in world}
    boundaries = dict((name, nodes) for name, _, nodes in
                      writer._boundary_nodes(project, 2, world, node_id, set(world)))
    assert boundaries["Left_Edge"] == [1, 4]
    assert boundaries["Right_Edge"] == [2, 3]
    assert boundaries["Top_Surface"] == [1, 2]
    assert boundaries["Bottom_Fixed"] == [3, 4]


def test_a_structure_standing_proud_of_the_soil_does_not_become_the_top_surface():
    """The faces are measured from the soil body; a sheet pile above ground still joins
    whichever face it touches, but never defines one."""
    project = seed_project()
    world = {1: (0.0, 0.0, 0.0), 2: (5.0, 0.0, 0.0), 3: (5.0, -3.0, 0.0),
             4: (0.0, -3.0, 0.0), 5: (2.0, 2.0, 0.0), 6: (2.0, 0.0, 0.0)}
    node_id = {tag: tag for tag in world}
    boundaries = dict((name, nodes) for name, _, nodes in
                      writer._boundary_nodes(project, 2, world, node_id, {1, 2, 3, 4}))
    assert boundaries["Top_Surface"] == [1, 2, 6]


def test_the_2d_line_load_becomes_conditions_inside_its_interval(section):
    deck = deck_of(section)
    load = LineLoad(
        id="load_line", name="LineLoad_1", x0=1.0, x1=10.0,
        y=seed_project().domain.y_top, thickness=0.25, components=(0.0, -20_000.0),
    )
    assert deck.conditions and deck.conditions[0].name == "LineLoadDiffOrderCondition2D3N"
    part = deck.parts["LineLoad_1"]
    assert part.conditions == sorted(deck.condition_ids())
    assert not part.elements
    assert part.nodes == sorted({n for c in part.conditions
                                 for n in deck.conditions[0].entries[c]})
    top = seed_project().domain.y_top
    for nodes in deck.conditions[0].entries.values():
        # The boundary is split at the pad's ends, so a condition is wholly under it.
        corners = [deck.nodes[n] for n in nodes[:2]]
        assert all(load.x0 <= x <= load.x1 for x, _, _ in corners)
        assert all(y == pytest.approx(top) for _, y, _ in (deck.nodes[n] for n in nodes))


def test_load_conditions_keep_property_zero_like_a_gid_deck(section):
    """Every GiD-authored Kratos GeoMechanics deck writes 0 here: the load's magnitude
    is applied by a
    ProjectParameters.json process against the sub-model part, not read off a
    Properties block, so a condition never gets a property of its own."""
    deck = deck_of(section)
    load_part = deck.parts["LineLoad_1"]
    condition_properties = {
        block.properties[condition_id]
        for block in deck.conditions
        for condition_id in load_part.conditions
    }
    assert condition_properties == {0}
    assert deck.properties == [0]


def test_the_2d_line_load_value_reaches_the_process_file(section):
    """The .mdpa names the part and its conditions; the magnitude is a process against
    that part, which is the only place a Kratos GeoMechanics deck reads it from."""
    assert _load_process(section, "LineLoad_1")["value"] == [0.0, -20000.0, 0.0]


def test_line_load_has_no_material_parameters_entry(section):
    """LINE_LOAD is a condition/process value, never a constitutive material -- no
    real Kratos deck defines it in MaterialParameters.json."""
    entries = json.loads(section["materials"])["properties"]
    assert all(entry["model_part_name"] != "PorousDomain.LineLoad_1" for entry in entries)


def test_3d_surface_load_condition_keeps_property_zero(solid):
    deck = deck_of(solid)
    part = deck.parts["SurfaceLoad_1"]
    property_ids = {
        block.properties[condition_id]
        for block in deck.conditions
        for condition_id in part.conditions
    }
    assert property_ids == {0}


def test_the_3d_surface_load_value_reaches_the_process_file(solid):
    assert _load_process(solid, "SurfaceLoad_1")["value"] == [0.0, -20000.0, 0.0]


def test_surface_load_has_no_material_parameters_entry(solid):
    entries = json.loads(solid["materials"])["properties"]
    assert all(entry["model_part_name"] != "PorousDomain.SurfaceLoad_1" for entry in entries)


def test_a_2d_point_load_is_exported_as_a_3d_point_condition(session):
    """A point load has no surface form to be translated into (`core/model/load_translation.py`), so the
    solid model carries it at the section plane -- and a node is a node in either
    dimension, so the deck can apply it there. It still has no material entry: a load
    is a condition, not a property set."""
    project = seed_project()
    project.loads = [
        PointLoad(
            id="load_crane", name="Crane reaction", kind="point",
            x=5.0, y=0.0, thickness=0.25,
            components=(15_000.0, -120_000.0), active=True,
        )
    ]
    exported = writer.export_project(project, MeshRequest(element_size=6.0, order=1))
    deck = deck_of(exported)
    assert "Crane_reaction" in deck.parts
    assert _load_process(exported, "Crane_reaction")["value"] == [15000.0, -120000.0]
    assert all(item["model_part_name"] != "PorousDomain.Crane_reaction"
               for item in json.loads(exported["materials"])["properties"])


def test_point_load_coordinates_export_in_a_2d_section(session):
    project = seed_project()
    project.dimension = 2
    project.section_offset = 12.0
    project.loads = [PointLoad(
        id="load_jack", name="Jack", x=5.0, y=-4.0,
        components=(15_000.0, -120_000.0),
    )]
    exported = writer.export_project(project, MeshRequest(element_size=6.0, order=1))
    deck = deck_of(exported)

    assert any(block.name == "PointLoadCondition2D1N" for block in deck.conditions)
    assert _load_process(exported, "Jack")["value"] == [15000.0, -120000.0, 0.0]
    assert all(item["model_part_name"] != "PorousDomain.Jack"
               for item in json.loads(exported["materials"])["properties"])


def test_inactive_load_is_kept_in_the_project_but_not_exported(session):
    project = seed_project()
    project.loads[0].active = False
    exported = writer.export_project(project, MeshRequest(element_size=6.0, order=1))
    deck = deck_of(exported)

    assert deck.conditions == []
    assert "SurfaceLoad_1" not in deck.parts
    assert all(entry["model_part_name"] != "PorousDomain.SurfaceLoad_1"
               for entry in json.loads(exported["materials"])["properties"])


def test_a_saved_3d_surface_load_is_not_exported_in_2d(session):
    project = seed_project()
    project.dimension = 2
    project.section_offset = 20.0
    deck = deck_of(writer.export_project(project, MeshRequest(element_size=8.0, order=2)))
    assert deck.conditions == []
    assert "SurfaceLoad_1" not in deck.parts


# ── Materials ───────────────────────────────────────────────────────────────

def test_material_parameters_carries_one_entry_per_soil_body(solid):
    materials = json.loads(solid["materials"])["properties"]
    deck = deck_of(solid)
    names = [entry["model_part_name"] for entry in materials
             if "constitutive_law" in entry["Material"]]
    assert names == ["PorousDomain.Soil_1", "PorousDomain.Soil_2"]
    assert all(entry["model_part_name"].split(".", 1)[1] in deck.parts for entry in materials)
    ids = [entry["properties_id"] for entry in materials]
    assert len(set(ids)) == len(ids)


def test_material_variables_come_from_the_project_material(solid):
    entry = json.loads(solid["materials"])["properties"][0]
    project = seed_project()
    material = project.material(project.layers[0].mat)
    variables = entry["Material"]["Variables"]
    assert entry["Material"]["constitutive_law"]["name"]
    assert variables["YOUNG_MODULUS"] == material.variables["YOUNG_MODULUS"]
    assert variables["POISSON_RATIO"] == material.variables["POISSON_RATIO"]


def test_each_material_is_written_with_its_own_law(solid):
    """The law is the property set's, as typed: nothing is substituted any more."""
    project = seed_project()
    used = {project.material(layer.mat).constitutive_law for layer in project.layers}
    written = {e["Material"]["constitutive_law"]["name"]
               for e in json.loads(solid["materials"])["properties"]}
    assert written == used


def test_a_law_this_application_does_not_know_is_written_as_given(session):
    project = seed_project()
    for material in project.materials:
        material.constitutive_law = "SmallStrainUDSM3DLaw"
        material.variables["UDSM_NAME"] = "MohrCoulomb64.dll"
    exported = writer.export_project(project, MeshRequest(element_size=8.0, order=1))
    entries = json.loads(exported["materials"])["properties"]
    assert {e["Material"]["constitutive_law"]["name"] for e in entries} == {"SmallStrainUDSM3DLaw"}
    assert all(e["Material"]["Variables"]["UDSM_NAME"] == "MohrCoulomb64.dll" for e in entries)


# ── Load footprint conformance ──────────────────────────────────────────────

def test_2d_line_load_conditions_span_its_interval_exactly(section):
    """The FE boundary is split at the load ends, so no condition straddles an edge."""
    deck = deck_of(section)
    part = deck.parts["LineLoad_1"]
    xs = [deck.nodes[node][0] for node in part.nodes]

    assert min(xs) == pytest.approx(1.0)
    assert max(xs) == pytest.approx(10.0)
    for nodes in deck.conditions[0].entries.values():
        for node in nodes:
            assert 1.0 - 1e-6 <= deck.nodes[node][0] <= 10.0 + 1e-6


def test_2d_load_conditions_are_written_in_their_element_edge_order(section):
    """Kratos matches a 2D condition to its element by exact node-id sequence: its
    NeighbouringElementFinder rotates faces only, and reverse search is off. A condition
    holding the right nodes in any other order has no neighbour element, and the run
    stops in FindNeighbourElementsOfConditionsProcess before the first step."""
    deck = deck_of(section)
    edges = {tuple(nodes[index] for index in order)
             for block in deck.elements if block.name.startswith("SmallStrain")
             for nodes in block.entries.values()
             for order in writer.EDGES[len(nodes)]}

    rows = [tuple(nodes) for block in deck.conditions
            for nodes in block.entries.values()]
    assert rows
    assert all(row in edges for row in rows)


def test_3d_surface_load_conditions_cover_its_footprint_exactly(solid):
    deck = deck_of(solid)
    part = deck.parts["SurfaceLoad_1"]
    corners = [deck.nodes[node] for node in part.nodes]

    assert min(x for x, _, _ in corners) == pytest.approx(1.0)
    assert max(x for x, _, _ in corners) == pytest.approx(10.0)
    # The seeded pad overhangs the 25 m domain, and the overhang is not boundary.
    assert min(z for _, _, z in corners) == pytest.approx(14.0)
    assert max(z for _, _, z in corners) == pytest.approx(seed_project().domain.z1)
    for x, _, z in corners:
        assert 1.0 - 1e-6 <= x <= 10.0 + 1e-6
        assert 14.0 - 1e-6 <= z <= 26.0 + 1e-6


# ── ProjectParameters.json (partial) ────────────────────────────────────────
#
# The whole file sits under one orchestrator running one named stage -- the same shape
# a real multi-stage GeoMechanics deck uses, so a project that later grows staged
# construction of its own needs no reshaping here, only more entries in `stages`.
#
# solver_settings and problem_data stay empty until the project schema carries a
# solver type, time stepping and linear-solver choice -- see the "Later" plan note.
# The constraints/loads process shapes both use Kratos GeoMechanicsApplication's
# apply_vector_constraint_table_process / ApplyVectorConstraintTableProcess -- a load
# omits `is_fixed` and sits in loads_process_list instead of constraints_process_list.
# Confirmed against a real staged GeoMechanics benchmark deck (sheet-pile-wall
# excavation with a LINE_LOAD surcharge), not just inferred from Kratos source.

def test_the_deck_runs_as_one_stage_under_the_sequential_orchestrator(section):
    doc = json.loads(section["project_parameters"])
    assert doc["orchestrator"]["name"] == \
        "Orchestrators.KratosMultiphysics.SequentialOrchestrator"
    (stage_name,) = doc["orchestrator"]["settings"]["execution_list"]
    assert list(doc["stages"]) == [stage_name]
    assert doc["stages"][stage_name]["stage_settings"]["analysis_stage"] == \
        "Stages.KratosMultiphysics.GeoMechanicsApplication.GeoMechanicsAnalysis"


def test_the_stage_carries_an_analysis_it_can_be_run_with(section):
    """Both blocks used to be left `{}`, which made the deck readable and not runnable.
    They now hold a default analysis; what is in it is tests/test_kratos_solver.py."""
    settings = _stage_settings(section)
    assert settings["solver_settings"]["solver_type"]
    assert settings["problem_data"]["problem_name"]


def test_the_top_surface_is_never_constrained(section):
    """It is the free/loaded surface, not a fixed boundary."""
    names = [p["Parameters"]["model_part_name"]
             for p in _stage_settings(section)["processes"]["constraints_process_list"]]
    assert "PorousDomain.Top_Surface" not in names


def test_the_section_pins_the_bottom_and_rolls_the_sides(section):
    constraints = {p["Parameters"]["model_part_name"]: p["Parameters"]
                   for p in _stage_settings(section)["processes"]["constraints_process_list"]}

    bottom = constraints["PorousDomain.Bottom_Fixed"]
    assert bottom["variable_name"] == "DISPLACEMENT"
    # The 2D section is the x-y plane: Kratos X and Y are world x and y, Z unused.
    assert bottom["is_fixed"] == [True, True, False]
    assert bottom["is_fixed"] == bottom["active"]

    left = constraints["PorousDomain.Left_Edge"]
    assert left["is_fixed"] == [True, False, False], "a roller: only the normal axis"


def test_the_3d_model_pins_the_bottom_and_rolls_all_four_sides(solid):
    constraints = {p["Parameters"]["model_part_name"]: p["Parameters"]
                   for p in _stage_settings(solid)["processes"]["constraints_process_list"]}

    assert constraints["PorousDomain.Bottom_Fixed"]["is_fixed"] == [True, True, True]
    assert constraints["PorousDomain.Left_Edge"]["is_fixed"] == [True, False, False]
    assert constraints["PorousDomain.Right_Edge"]["is_fixed"] == [True, False, False]
    assert constraints["PorousDomain.Front_Edge"]["is_fixed"] == [False, False, True]
    assert constraints["PorousDomain.Back_Edge"]["is_fixed"] == [False, False, True]


def test_the_active_load_becomes_a_load_process(section):
    loads = {p["Parameters"]["model_part_name"]: p["Parameters"]
             for p in _stage_settings(section)["processes"]["loads_process_list"]}

    load = loads["PorousDomain.LineLoad_1"]
    assert load["variable_name"] == "LINE_LOAD"
    assert load["value"] == [0.0, -20000.0, 0.0]
    assert load["active"] == [True, True, False]
    assert load["table"] == [0, 0, 0]


def test_the_3d_surface_load_process_is_fully_active(solid):
    loads = {p["Parameters"]["model_part_name"]: p["Parameters"]
             for p in _stage_settings(solid)["processes"]["loads_process_list"]}
    load = loads["PorousDomain.SurfaceLoad_1"]
    assert load["value"] == [0.0, -20000.0, 0.0]
    assert load["active"] == [True, True, True]


def test_an_inactive_load_gets_no_process(session):
    project = seed_project()
    project.loads[0].active = False
    exported = writer.export_project(project, MeshRequest(element_size=6.0, order=1))
    # Gravity stays: it is a body load on the whole model, not one of the loads the
    # project draws, and switching a surcharge off does not make the ground weightless.
    assert [p["Parameters"]["variable_name"]
            for p in _stage_settings(exported)["processes"]["loads_process_list"]] ==         ["VOLUME_ACCELERATION"]


# ── Sheet piles as beam elements ────────────────────────────────────────────
#
# The classes, their connectivity order and the property id are the ones GiD-authored
# Kratos decks write: the linear beam and the quadratic one, both with property 0 and
# sharing every beam node with the soil mesh.

BEAM_SECTION = {"id": "az26", "name": "AZ 26-700", "E": 2.1e8, "nu": 0.3,
                "area": 0.0198, "inertia": 5.52e-4, "density": 7850.0, "spacing": 1.0}


def piled_project(order: int = 2, active: bool = True, dimension: int = 2):
    payload = seed_project().model_dump()
    payload.update(dimension=dimension, section_offset=20.0)
    payload["beam_sections"] = [BEAM_SECTION]
    payload["beams"] = [{"id": "sheetpile_1", "name": "Sheet pile 1", "section": "az26",
                         "points": [[12.0, 0.0], [12.0, -14.0]], "active": active}]
    from core.model.schemas import Project
    return Project.model_validate(payload)


@pytest.fixture(scope="module")
def piled(session):
    """A plane-strain section with one quadratic sheet pile."""
    return writer.export_project(piled_project(), MeshRequest(element_size=3.0, order=2))


def test_the_sheet_pile_is_written_as_the_quadratic_timoshenko_beam(piled):
    deck = deck_of(piled)
    names = {block.name for block in deck.elements}

    assert "LinearTimoshenkoCurvedBeamElement2D3N" in names
    assert "SmallStrainUPwDiffOrderElement2D6N" in names, "the soil is still there"


def test_a_point_load_on_a_pile_head_loads_the_pile(session):
    """The fragment keeps each pile's own drawn line beside the pieces it cut, and that
    line's end vertex is a node of its own at the pile head that no element holds. The
    nearest node to a load there was that one: the deck loaded nothing, and Kratos
    stopped at the stage the load arrived in."""
    project = piled_project().model_copy(update={"loads": [PointLoad(
        id="head", name="Head", x=12.0, y=0.0, components=(10_000.0, 0.0))]})
    deck = deck_of(writer.export_project(project, MeshRequest(element_size=3.0, order=2)))
    (block,) = [b for b in deck.conditions if b.name == "PointLoadCondition2D1N"]
    ((node,),) = block.entries.values()
    beams = [b for b in deck.elements if "Timoshenko" in b.name]
    assert any(node in nodes for b in beams for nodes in b.entries.values())


def test_a_first_order_deck_writes_the_two_node_beam(session):
    export = writer.export_project(piled_project(order=1),
                                   MeshRequest(element_size=3.0, order=1))
    names = {block.name for block in deck_of(export).elements}

    assert "LinearTimoshenkoBeamElement2D2N" in names


def test_the_beam_midside_node_is_the_midpoint_of_its_ends(piled):
    """The reference deck's own convention: connectivity is (end, end, midside)."""
    deck = deck_of(piled)
    block = next(b for b in deck.elements if b.name.endswith("Beam" "Element2D3N"))

    for nodes in block.entries.values():
        assert len(nodes) == 3
        first, second, mid = (deck.nodes[n] for n in nodes)
        expected = [(a + b) / 2 for a, b in zip(first, second)]
        assert list(mid) == pytest.approx(expected, abs=1e-6)


def test_beam_elements_keep_property_zero_like_the_reference_decks(piled):
    deck = deck_of(piled)
    block = next(b for b in deck.elements if "Beam" in b.name)

    assert set(block.properties.values()) == {0}


def test_the_sheet_pile_gets_its_own_sub_model_part(piled):
    deck = deck_of(piled)
    part = deck.parts["Sheet_pile_1"]
    block = next(b for b in deck.elements if "Beam" in b.name)

    assert set(part.elements) == set(block.entries)
    assert not part.conditions
    assert part.nodes == sorted({n for e in part.elements for n in block.entries[e]})


def test_a_sheet_pile_is_installed_in_its_own_stage(piled):
    """A pile does not exist before it is installed: the deck sequences it rather
    than having it present from the first stage like the soil around it."""
    doc = json.loads(piled["project_parameters"])
    execution_list = doc["orchestrator"]["settings"]["execution_list"]

    assert execution_list == ["1_Initial_stage", "2_Wall_installation"]
    assert list(doc["stages"]) == execution_list

    initial = doc["stages"]["1_Initial_stage"]["stage_preprocess"]["operations"]
    installation = doc["stages"]["2_Wall_installation"]["stage_preprocess"]["operations"]
    assert initial == [{
        "name": "Operations.KratosMultiphysics.GeoMechanicsApplication."
                "DeactivateModelPartOperation",
        "Parameters": {"model_part_name_list": ["PorousDomain.Sheet_pile_1"]},
    }]
    assert installation == [{
        "name": "Operations.KratosMultiphysics.GeoMechanicsApplication."
                "ActivateModelPartOperation",
        "Parameters": {"model_part_name_list": ["PorousDomain.Sheet_pile_1"]},
    }]


def test_both_pile_stages_carry_the_same_constraints_and_loads(piled):
    """Nothing in `Project` says a boundary condition starts partway through
    construction, so both stages repeat the same process lists unchanged."""
    doc = json.loads(piled["project_parameters"])
    stages = [stage["stage_settings"]["processes"] for stage in doc["stages"].values()]

    assert stages[0] == stages[1]
    assert stages[0]["constraints_process_list"]


def test_a_soil_only_deck_still_runs_as_a_single_stage(section):
    """No sheet pile, nothing to sequence: the plain single-stage shape is unchanged."""
    doc = json.loads(section["project_parameters"])
    assert doc["orchestrator"]["settings"]["execution_list"] == ["1_Stage"]
    assert list(doc["stages"]) == ["1_Stage"]
    assert "stage_preprocess" not in doc["stages"]["1_Stage"]


def test_every_beam_node_is_a_soil_node_in_the_written_deck(piled):
    """Conformity, asserted on the file rather than on the mesh in memory."""
    deck = deck_of(piled)
    beam = next(b for b in deck.elements if "Beam" in b.name)
    soil = [b for b in deck.elements if "Beam" not in b.name]

    beam_nodes = {n for nodes in beam.entries.values() for n in nodes}
    soil_nodes = {n for b in soil for nodes in b.entries.values() for n in nodes}
    assert beam_nodes <= soil_nodes


def test_the_beam_section_becomes_a_material_entry_mapped_to_its_part(piled):
    entries = json.loads(piled["materials"])["properties"]
    entry = next(e for e in entries
                 if e["model_part_name"] == "PorousDomain.Sheet_pile_1")
    variables = entry["Material"]["Variables"]

    assert entry["Material"]["constitutive_law"]["name"]
    assert variables["YOUNG_MODULUS"] == pytest.approx(2.1e8 * KILO)
    assert variables["POISSON_RATIO"] == pytest.approx(0.3)
    assert variables["CROSS_AREA"] == pytest.approx(0.0198)
    assert variables["I33"] == pytest.approx(5.52e-4)
    assert variables["DENSITY"] == pytest.approx(7850.0)
    # A Timoshenko beam shears as well as bends, and stops on the first element check
    # without a shear area to do it with.
    assert variables["AREA_EFFECTIVE_Y"] == pytest.approx(0.0198)


def test_the_beam_property_id_is_unique_and_non_zero_in_the_material_file(piled):
    """Property ids live in MaterialParameters.json, which binds them by part name --
    the .mdpa rows stay 0. They still have to be unique across soil and steel."""
    entries = json.loads(piled["materials"])["properties"]
    ids = [entry["properties_id"] for entry in entries]

    assert len(set(ids)) == len(ids)
    assert all(i > 0 for i in ids)


def test_an_inactive_sheet_pile_is_not_exported(session):
    export = writer.export_project(piled_project(active=False),
                                   MeshRequest(element_size=3.0, order=2))
    deck = deck_of(export)

    assert not any("Beam" in block.name for block in deck.elements)
    assert "Sheet_pile_1" not in deck.parts
    assert all(e["model_part_name"] != "PorousDomain.Sheet_pile_1"
               for e in json.loads(export["materials"])["properties"])


def test_a_sheet_pile_saved_in_a_3d_project_is_not_exported(session):
    export = writer.export_project(piled_project(dimension=3),
                                   MeshRequest(element_size=6.0, order=2))

    assert not any("Beam" in block.name for block in deck_of(export).elements)


# ── Anchors as two-node ties ────────────────────────────────────────────────
#
# Kratos' staged-excavation decks are the whole specification: one LinearTrussElement2D2N
# with property 0, its head node shared with the beam (it sits in two beam elements there),
# its tail node in no element at all and alone in a one-node support group.

TENDON = {"id": "strand", "name": "4-strand tendon", "E": 1.95e8, "area": 0.0006,
          "density": 7850.0, "spacing": 2.5, "tension_limit": 900.0,
          "compression_limit": None}


def anchored_project(order: int = 2, active: bool = True, dimension: int = 2):
    from core.model.schemas import Project
    payload = piled_project(dimension=dimension).model_dump()
    payload["anchor_sections"] = [TENDON]
    payload["anchors"] = [{"id": "anchor_1", "name": "Anchor 1", "kind": "anchor",
                           "section": "strand", "head": [12.0, -2.0],
                           "tail": [20.0, -8.0], "prestress": 250.0, "active": active}]
    return Project.model_validate(payload)


@pytest.fixture(scope="module")
def anchored(session):
    return writer.export_project(anchored_project(), MeshRequest(element_size=3.0, order=2))


def truss_of(deck):
    return next(b for b in deck.elements if b.name == "LinearTrussElement2D2N")


def test_the_anchor_is_written_as_a_single_two_node_truss(anchored):
    """Linear even in a quadratic deck, exactly as the reference has it beside its
    three-node beams."""
    deck = deck_of(anchored)
    block = truss_of(deck)

    assert len(block.entries) == 1
    assert all(len(nodes) == 2 for nodes in block.entries.values())
    assert set(block.properties.values()) == {0}


def test_the_truss_runs_from_the_head_to_the_tail_the_user_drew(anchored):
    deck = deck_of(anchored)
    head, tail = (deck.nodes[n] for n in next(iter(truss_of(deck).entries.values())))

    assert (head[0], head[1]) == pytest.approx((12.0, -2.0), abs=1e-6)
    assert (tail[0], tail[1]) == pytest.approx((20.0, -8.0), abs=1e-6)


def test_the_anchor_head_node_is_the_pile_node(anchored):
    """Shared, not merely coincident: the tie and the beam must be one structure."""
    deck = deck_of(anchored)
    head = next(iter(truss_of(deck).entries.values()))[0]
    beam = next(b for b in deck.elements if "Beam" in b.name)

    assert head in {n for nodes in beam.entries.values() for n in nodes}


def test_an_anchor_in_both_stages_carries_its_stress_into_wall_installation(anchored):
    """The anchor is not staged with its pile, so it is in the initial stage as well.
    Kratos resets the displacements at the start of every stage, so its stress is
    carried. It has a prestress, so its stress is measured with a prestress of zero:
    that process comes directly before the carry-over, and the deck ships its file."""
    from core.kratos import deck_files
    doc = json.loads(anchored["project_parameters"])
    listed = doc["stages"]["2_Wall_installation"]["stage_settings"]["processes"][
        "auxiliary_process_list"]
    assert [p["python_module"] for p in listed][:2] == [
        deck_files.CARRIED_STRESS_MODULE,
        "apply_final_stresses_of_previous_stage_to_initial_state"]
    assert [p["Parameters"]["model_part_name_list"] for p in listed[:2]] == \
        [["PorousDomain.Anchor_1"]] * 2
    assert listed[0]["Parameters"]["values"] == {
        "PorousDomain.Anchor_1": {"TRUSS_PRESTRESS_PK2": 0.0}}
    assert list(anchored["process_files"]) == [deck_files.CARRIED_STRESS_NAME]
    assert "auxiliary_process_list" not in \
        doc["stages"]["1_Initial_stage"]["stage_settings"]["processes"]


def test_the_anchor_tail_node_is_attached_to_nothing_else(anchored):
    deck = deck_of(anchored)
    tail = next(iter(truss_of(deck).entries.values()))[1]
    others = {n for block in deck.elements if block.name != "LinearTrussElement2D2N"
              for nodes in block.entries.values() for n in nodes}

    assert tail not in others


def test_the_anchor_gets_its_own_part_and_a_support_group_for_its_tail(anchored):
    deck = deck_of(anchored)
    block = truss_of(deck)
    part = deck.parts["Anchor_1"]
    support = deck.parts["Anchor_1_Support"]
    head, tail = next(iter(block.entries.values()))

    assert set(part.elements) == set(block.entries)
    assert part.nodes == sorted([head, tail])
    assert support.nodes == [tail], "the far end is held by a boundary condition"
    assert not support.elements and not support.conditions


def test_the_tail_support_is_fixed_in_the_process_file(anchored):
    constraints = {p["Parameters"]["model_part_name"]: p["Parameters"]
                   for p in _stage_settings(anchored)["processes"]["constraints_process_list"]}

    assert constraints["PorousDomain.Anchor_1_Support"]["is_fixed"] == [True, True, False]


def test_the_tendon_becomes_a_material_entry_with_its_prestress(anchored):
    entries = json.loads(anchored["materials"])["properties"]
    entry = next(e for e in entries if e["model_part_name"] == "PorousDomain.Anchor_1")
    variables = entry["Material"]["Variables"]

    assert entry["Material"]["constitutive_law"]["name"]
    assert variables["YOUNG_MODULUS"] == pytest.approx(1.95e8 * KILO)
    # Per metre run: a tendon every 2.5 m carries 1/2.5 of its steel in plane strain.
    assert variables["CROSS_AREA"] == pytest.approx(0.0006 / 2.5)
    # The anchor's prestress is its TRUSS_PRESTRESS_PK2, a stress: the smeared area
    # already makes the force per metre run, so the stress itself is not smeared.
    assert variables["TRUSS_PRESTRESS_PK2"] == 250.0


def test_the_soil_says_how_it_drains_in_the_name_kratos_still_reads(section):
    """`IGNORE_UNDRAINED`, which this used to write, is deprecated: Kratos converts it
    into GEO_DRAINAGE_TYPE and erases it. A staged deck reads its materials once per
    stage, so the second read met a property set holding both and stopped the run.

    The value follows the material's own drainage type -- the seed's two layers are a
    Drained sand over an Undrained (A) clay, so the deck carries both answers. Which
    type maps to which is `materials._drainage`, covered in
    `tests/test_kratos_units.py`.
    """
    entries = json.loads(section["materials"])["properties"]
    project = seed_project()
    by_part = {e["model_part_name"]: e["Material"]["Variables"] for e in entries}
    assert not any("IGNORE_UNDRAINED" in v for v in by_part.values())

    drainage = {by_part[f"PorousDomain.{layer.name}"]["GEO_DRAINAGE_TYPE"]
                for layer in project.layers}
    assert drainage == {"CONSTANT_PW_FIELD", "FULLY_COUPLED"}


def test_the_tendon_limits_are_left_out_and_said_out_loud(anchored):
    """Kratos defines no property for a tendon's tension or compression limit -- the
    names this used to write, MAX_TENSION_STRESS and MAX_COMPRESSION_STRESS, exist
    nowhere in its source -- and reading a material file naming one is a hard error
    before the first node is solved. So the limits stay out of the deck, and the export
    says they did rather than letting a capacity check be silently believed in."""
    entries = json.loads(anchored["materials"])["properties"]
    entry = next(e for e in entries if e["model_part_name"] == "PorousDomain.Anchor_1")

    assert "MAX_TENSION_STRESS" not in entry["Material"]["Variables"]
    assert "MAX_COMPRESSION_STRESS" not in entry["Material"]["Variables"]
    assert any("limit" in warning for warning in anchored["warnings"])


def test_every_material_property_id_stays_unique_with_soil_pile_and_anchor(anchored):
    entries = json.loads(anchored["materials"])["properties"]
    ids = [e["properties_id"] for e in entries]

    assert len(set(ids)) == len(ids) and all(i > 0 for i in ids)
    assert len(entries) >= 4, "two soil layers, a sheet pile and an anchor"


def test_an_inactive_anchor_is_not_exported(session):
    export = writer.export_project(anchored_project(active=False),
                                   MeshRequest(element_size=3.0, order=2))
    deck = deck_of(export)

    assert not any(b.name == "LinearTrussElement2D2N" for b in deck.elements)
    assert "Anchor_1" not in deck.parts and "Anchor_1_Support" not in deck.parts


def test_an_anchor_saved_in_a_3d_project_is_not_exported(session):
    export = writer.export_project(anchored_project(dimension=3),
                                   MeshRequest(element_size=6.0, order=2))

    assert not any(b.name == "LinearTrussElement2D2N" for b in deck_of(export).elements)


# ── Staged excavation: bodies, their edges and their materials ──────────────
#
# A staged deck keeps the excavated soil so each lift can be deactivated in its own
# stage (plan/outdated/staged-construction-plan.md sec A1). Three things follow from that, and
# none of them is true of an unstaged deck: every lift is its own sub-model part, every
# lift carries its layer's material, and the domain edge a lift touches is segmented so
# the lift's own edge constraint can leave the deck with it.


def staged_project(dimension: int = 2):
    """A staged excavation: three layers, three lifts, pit against the left edge."""
    from core.model.schemas import Project
    p = seed_project().model_dump() | {"dimension": dimension}
    if dimension == 2:
        p["section_offset"] = 20.0
    p["domain"] |= {"y_top": 0.0, "y_bottom": -60.0}
    p["layers"] = [
        {"id": "L1", "name": "Upper_Sand", "mat": p["materials"][0]["id"],
         "top": 0.0, "bottom": -8.0},
        {"id": "L2", "name": "Middle_Clay", "mat": p["materials"][0]["id"],
         "top": -8.0, "bottom": -12.0},
        {"id": "L3", "name": "Deep_Sand", "mat": p["materials"][1]["id"],
         "top": -12.0, "bottom": -60.0},
    ]
    p["excavation"] = {"x0": 0.0, "x1": 5.0, "z0": p["domain"]["z0"],
                         "z1": p["domain"]["z1"], "levels": [-2.0, -5.0, -8.0]}
    p["stages"] = [{"id": "first", "name": "First stage"},
                   *({"id": f"dig_{n}", "name": f"Dig {n}",
                      "parent": f"dig_{n - 1}" if n > 1 else "first",
                      "deactivate": [f"soil_L1__lift{n}"]} for n in (1, 2, 3))]
    return Project.model_validate(p)


@pytest.fixture(scope="module")
def staged(session):
    return writer.export_project(staged_project(), MeshRequest(element_size=4.0, order=2))


def test_every_staged_body_is_its_own_sub_model_part(staged):
    """One lift, one part: what a stage's Deactivate operation names."""
    deck = deck_of(staged)
    names = {writer._part_names(staged_project())[key]
             for key, *_ in staged_project().soil_bodies()}
    for name in names:
        assert name in deck.parts, f"{name} is missing from the deck"
        assert deck.parts[name].elements, f"{name} carries no elements"


def test_a_lift_is_named_after_the_layer_it_is_dug_out_of(staged):
    names = writer._part_names(staged_project())
    assert names["soil_L1__lift1"] == "Upper_Sand_lift_1"
    assert names["soil_L2__pit"] == "Middle_Clay_below_the_pit"
    assert names["soil_L1__outside"] == "Upper_Sand_outside_the_pit"


def test_every_staged_body_carries_its_layer_material(staged):
    """A lift is still the layer it was dug out of, so it cannot lose its material on
    the way through the split."""
    entries = json.loads(staged["materials"])["properties"]
    named = {e["model_part_name"].split(".")[-1] for e in entries}
    names = writer._part_names(staged_project())
    for key, *_ in staged_project().soil_bodies():
        assert names[key] in named, f"{names[key]} has no material"


def test_the_edge_a_lift_touches_is_segmented_per_lift(staged):
    """The reference deck's Excavated_Soil_N_Left_Edge: as a lift is dug away its own
    stretch of the domain edge goes with it, so the constraint can leave too."""
    deck = deck_of(staged)
    for lift in ("Upper_Sand_lift_1", "Upper_Sand_lift_2", "Upper_Sand_lift_3"):
        assert f"{lift}_Left_Edge" in deck.parts, f"{lift} has no edge segment"
        assert deck.parts[f"{lift}_Left_Edge"].nodes


def test_an_edge_segment_holds_only_that_lift_s_nodes(staged):
    """A segment spans its own lift and no more, or deactivating one lift would free
    the ground above or below it."""
    deck = deck_of(staged)
    for lift, top, bottom in (("Upper_Sand_lift_1", 0.0, -2.0),
                              ("Upper_Sand_lift_2", -2.0, -5.0),
                              ("Upper_Sand_lift_3", -5.0, -8.0)):
        ys = [deck.nodes[n][1] for n in deck.parts[f"{lift}_Left_Edge"].nodes]
        assert min(ys) == pytest.approx(bottom, abs=1e-6), lift
        assert max(ys) == pytest.approx(top, abs=1e-6), lift


def test_the_permanent_edge_keeps_the_ground_below_the_pit(staged):
    """`Left_Edge` shrinks to what is never dug, and keeps the seam node it shares with
    the last lift -- the soil below it still has to be held."""
    deck = deck_of(staged)
    ys = [deck.nodes[n][1] for n in deck.parts["Left_Edge"].nodes]
    assert max(ys) == pytest.approx(-8.0, abs=1e-6), "it must reach up to the final floor"
    assert min(ys) == pytest.approx(-60.0, abs=1e-6)


def test_an_edge_no_lift_touches_is_left_whole(staged):
    """Only the edge the excavation reaches is segmented. Nothing is ever deactivated
    on the far side or the bottom, so splitting those would buy nothing."""
    deck = deck_of(staged)
    assert "Right_Edge" in deck.parts and "Bottom_Fixed" in deck.parts
    assert not any(name.endswith("_Right_Edge") for name in deck.parts)
    assert not any(name.endswith("_Bottom_Fixed") for name in deck.parts)


def test_each_edge_segment_is_constrained_like_the_edge_it_came_from(staged):
    """A roller on the x axis, the same as the whole edge was."""
    constraints = _stage_settings(staged)["processes"]["constraints_process_list"]
    fixities = {p["Parameters"]["model_part_name"].split(".")[-1]:
                p["Parameters"]["is_fixed"] for p in constraints
                if "is_fixed" in p["Parameters"]}
    for name in ("Left_Edge", "Upper_Sand_lift_1_Left_Edge"):
        assert fixities[name] == [True, False, False], name


def test_an_unstaged_deck_keeps_one_whole_edge(section):
    """The gate again: nothing about an unstaged project changes."""
    deck = deck_of(section)
    assert "Left_Edge" in deck.parts
    assert not any(name.endswith("_Left_Edge") for name in deck.parts)


# ── The anchor's far end (the reference's Strut_Support) ────────────────────

def test_the_anchor_support_is_its_own_named_part(anchored):
    """One node, in no element but the truss: what the reference calls Strut_Support
    and pins from the stage the anchor arrives in."""
    deck = deck_of(anchored)
    part = deck.parts["Anchor_1_Support"]

    assert len(part.nodes) == 1
    assert not part.elements and not part.conditions
    truss_nodes = set(next(iter(truss_of(deck).entries.values())))
    assert part.nodes[0] in truss_nodes, "the support must be an end of the tie"


def test_the_anchor_support_is_pinned(anchored):
    constraints = _stage_settings(anchored)["processes"]["constraints_process_list"]
    pinned = next(p["Parameters"] for p in constraints
                  if p["Parameters"]["model_part_name"].endswith("Anchor_1_Support"))
    assert pinned["is_fixed"] == [True, True, False]
    assert pinned["value"] == [0.0, 0.0, 0.0]


def test_a_fixed_tail_outside_the_model_is_a_held_node_there(session):
    """No soil has to hold a fixed end, so it may be beside the model: one node at the
    place it was drawn, pinned, and in no face of the domain."""
    project = anchored_project()
    outside = (project.domain.x1 + 7.0, 3.0)
    anchor = project.anchors[0].model_copy(update={"tail_end": "fixed", "tail": outside})
    deck = deck_of(writer.export_project(project.model_copy(update={"anchors": [anchor]}),
                                         MeshRequest(element_size=3.0, order=2)))
    _, tail = next(iter(truss_of(deck).entries.values()))

    assert deck.nodes[tail][:2] == pytest.approx(outside, abs=1e-6)
    assert deck.parts["Anchor_1_Support"].nodes == [tail]
    assert tail not in deck.parts["Right_Edge"].nodes


# ── A free tail: a node of the soil mesh ────────────────────────────────────

def free_anchored_project(tail=(20.0, -8.0)):
    project = anchored_project()
    anchor = project.anchors[0].model_copy(update={"tail_end": "free", "tail": tail})
    return project.model_copy(update={"anchors": [anchor]})


@pytest.fixture(scope="module")
def free_anchored(session):
    return writer.export_project(free_anchored_project(),
                                 MeshRequest(element_size=3.0, order=2))


def test_a_free_anchor_tail_is_a_node_of_the_soil_mesh(free_anchored):
    deck = deck_of(free_anchored)
    head, tail = next(iter(truss_of(deck).entries.values()))
    soil = {n for block in deck.elements if block.name not in
            ("LinearTrussElement2D2N",) and "Beam" not in block.name
            for nodes in block.entries.values() for n in nodes}

    assert deck.nodes[tail][:2] == pytest.approx((20.0, -8.0), abs=1e-6)
    assert tail in soil, "the tie pulls on the soil at its tail"


def test_a_free_anchor_tail_has_no_support(free_anchored):
    deck = deck_of(free_anchored)
    constraints = _stage_settings(free_anchored)["processes"]["constraints_process_list"]

    assert "Anchor_1_Support" not in deck.parts
    assert not any(p["Parameters"]["model_part_name"].endswith("_Support")
                   for p in constraints)


def test_a_free_anchor_tail_outside_the_soil_is_refused(session):
    """In a section a tail may sit above the ground; a free one has no soil there."""
    with pytest.raises(writer.ExportError, match="free tail that is not in the soil"):
        writer.export_project(free_anchored_project(tail=(20.0, 1.0)),
                              MeshRequest(element_size=3.0, order=1))


# ── An anchor with no structure: both ends in the soil ──────────────────────

@pytest.mark.parametrize("tail_end", ["free", "fixed"])
def test_an_anchor_needs_no_sheet_pile(session, tail_end):
    from core.model.schemas import Project
    payload = seed_project().model_dump()
    payload.update(dimension=2, section_offset=20.0)
    payload["anchor_sections"] = [TENDON]
    payload["anchors"] = [{"id": "anchor_1", "name": "Anchor 1", "kind": "anchor",
                           "section": "strand", "head": [10.0, -2.0],
                           "tail": [18.0, -8.0], "tail_end": tail_end}]
    deck = deck_of(writer.export_project(Project.model_validate(payload),
                                         MeshRequest(element_size=3.0, order=1)))
    block = truss_of(deck)
    head, tail = next(iter(block.entries.values()))
    soil = {n for other in deck.elements if other is not block
            for nodes in other.entries.values() for n in nodes}

    assert deck.nodes[head][:2] == pytest.approx((10.0, -2.0), abs=1e-6)
    assert head in soil, "a head on no structure is a node of the soil mesh"
    assert (tail in soil) == (tail_end == "free")
    assert ("Anchor_1_Support" in deck.parts) == (tail_end == "fixed")


# ── A fixed head: its own pinned node, on the pile or in the air ────────────

@pytest.mark.parametrize("head", [(12.0, -2.0), (16.0, 1.0)])
def test_a_fixed_anchor_head_is_its_own_pinned_node(session, head):
    """A fixed head is in no other element, even where it sits on the pile, and its own
    node group holds it together with a fixed tail."""
    project = anchored_project(order=1)
    anchor = project.anchors[0].model_copy(update={"head_end": "fixed", "head": head})
    deck = deck_of(writer.export_project(project.model_copy(update={"anchors": [anchor]}),
                                         MeshRequest(element_size=3.0, order=1)))
    block = truss_of(deck)
    head_node, tail_node = next(iter(block.entries.values()))
    others = {n for other in deck.elements if other is not block
              for nodes in other.entries.values() for n in nodes}

    assert deck.nodes[head_node][:2] == pytest.approx(head, abs=1e-6)
    assert head_node not in others, "a fixed head shares no node with the pile or soil"
    assert set(deck.parts["Anchor_1_Support"].nodes) == {head_node, tail_node}



# -- Gravity -----------------------------------------------------------------
# `VOLUME_ACCELERATION` on the computational model part, which is what gives the
# continuum elements their self weight. Every reference deck in the repo carries it in
# every stage, and this exporter carried it in none until Milestone C's task 19 compared
# the two decks process by process (plan sec 7.1).


def _gravity_processes(export: dict) -> list[dict]:
    doc = json.loads(export["project_parameters"])
    return [[p for p in stage["stage_settings"]["processes"]["loads_process_list"]
             if p["Parameters"]["variable_name"] == "VOLUME_ACCELERATION"]
            for stage in doc["stages"].values()]


def test_every_stage_of_every_deck_has_weight(section, solid, piled):
    """Not a staging question and not an option: a deck without it solves a weightless
    model, which is never what anyone meant. One per stage, in all three shapes this
    exporter writes -- a 2D section, a 3D solid, and the two-stage sheet-pile deck."""
    for export in (section, solid, piled):
        found = _gravity_processes(export)
        assert found and all(len(stage) == 1 for stage in found), export["deck_name"]


def test_gravity_acts_on_the_whole_computational_model_part(section):
    """Not on the bodies one by one. The computational model part is what the solver
    assembles out of the active bodies, so a body deactivated in a stage drops out of it
    without gravity having to be restated -- which is why the reference never varies
    this process between stages."""
    (process,) = _gravity_processes(section)[0]
    assert process["Parameters"]["model_part_name"] ==         "PorousDomain.porous_computational_model_part"


def test_gravity_points_down_the_vertical_axis_only(section):
    (process,) = _gravity_processes(section)[0]
    parameters = process["Parameters"]
    assert parameters["active"] == [False, True, False]
    assert parameters["value"] == [0.0, -9.81, 0.0]
    assert parameters["table"] == [0, 0, 0]


def test_gravity_in_a_3d_deck_still_points_down_y(solid):
    """Y is up in both dimensions here -- the same axis 1 the constraint and normal-load
    processes already write as `gravity_direction`."""
    (process,) = _gravity_processes(solid)[0]
    assert process["Parameters"]["active"] == [False, True, False]
    assert process["Parameters"]["value"] == [0.0, -9.81, 0.0]


def test_gravity_is_the_same_number_in_every_unit_system():
    """The deck's gravity is written once, whatever the project's units: every system on
    offer measures length in metres and time in seconds."""
    from core.model import units
    from core.kratos import parameters
    assert all(parameters.GRAVITY == units.gravity(name) for name in units.SYSTEMS)


def test_gravity_is_applied_before_the_loads_that_sit_on_the_model(piled):
    """The reference's own order. Kratos does not care, and a reader does."""
    doc = json.loads(piled["project_parameters"])
    for stage in doc["stages"].values():
        loads = stage["stage_settings"]["processes"]["loads_process_list"]
        assert loads[0]["Parameters"]["variable_name"] == "VOLUME_ACCELERATION"


# -- The pore-pressure field -------------------------------------------------
# `WATER_PRESSURE`, hydrostatic about `Project.water`, fixed over the whole porous
# domain: the seed project's water pressure condition on the whole soil
# (`WaterPressureCondition`, on="domain"), which every reference deck carries in every
# stage. On the whole soil it is not filtered by the stages and does not vary between
# stages. A project without such a condition fixes no water pressure at all
# (tests/test_kratos_water_pressure.py).


def _pressure_processes(export: dict) -> list[list[dict]]:
    doc = json.loads(export["project_parameters"])
    return [[p for p in stage["stage_settings"]["processes"]["constraints_process_list"]
             if p["python_module"] == "apply_scalar_constraint_table_process"]
            for stage in doc["stages"].values()]


def test_every_stage_carries_the_condition_on_the_whole_soil(section, solid, piled):
    for export in (section, solid, piled):
        found = _pressure_processes(export)
        assert found and all(len(stage) == 1 for stage in found), export["deck_name"]


def test_the_pore_pressure_field_covers_the_whole_porous_domain(section):
    """`PorousDomain` itself, not the computational model part gravity uses: the water
    table is a property of the ground, present whether or not a body is active in a
    given stage."""
    (process,) = _pressure_processes(section)[0]
    assert process["Parameters"]["model_part_name"] == "PorousDomain"
    assert process["process_name"] == "ApplyScalarConstraintTableProcess"


def test_the_pore_pressure_is_the_condition_s_level_and_the_project_s_water(session):
    """The level is the condition's own, so moving the project's leaves it; the water's
    weight is the project's one value, the same a hydrostatic `NormalLoad` reads."""
    project = seed_project()
    project.water.y = -4.25
    project.fluid.specific_weight = 9_900.0
    exported = writer.export_project(project, MeshRequest(element_size=6.0, order=1))
    (process,) = _pressure_processes(exported)[0]
    parameters = process["Parameters"]
    assert parameters["reference_coordinate"] == -1.5
    assert parameters["specific_weight"] == 9900.0
    assert parameters["gravity_direction"] == 1
    assert parameters["is_fixed"] is True
    # A scalar variable, so one table rather than one per axis. Kratos rejects a list
    # here, which is the kind of thing only a reference deck tells you.
    assert parameters["table"] == 0


def test_each_water_process_keeps_its_own_level_and_shares_the_water(session):
    """A condition carries its level; a hydrostatic `NormalLoad` saved without one (the
    test model's) still reads the project's. Both weigh the same water."""
    from tests.models import excavation
    payload = excavation.excavation_project(staged=False).model_dump()
    for load in payload["normal_loads"]:
        load["reference_coordinate"] = None
    project = schemas.Project.model_validate(payload)
    project.water.y = -2.75
    exported = writer.export_project(project, MeshRequest(element_size=6.0, order=1))
    doc = json.loads(exported["project_parameters"])
    stage = next(iter(doc["stages"].values()))["stage_settings"]["processes"]
    conditions = [p["Parameters"] for p in stage["constraints_process_list"]
                  if p["Parameters"].get("fluid_pressure_type") == "Hydrostatic"]
    loads = [p["Parameters"] for p in stage["loads_process_list"]
             if p["Parameters"].get("fluid_pressure_type") == "Hydrostatic"]
    assert conditions and loads
    assert {p["reference_coordinate"] for p in conditions} == {excavation.WATER_Y}
    assert {p["reference_coordinate"] for p in loads} == {-2.75}
    assert len({p["specific_weight"] for p in conditions + loads}) == 1


STEEL = {"YOUNG_MODULUS": 2.1e11, "POISSON_RATIO": 0.3, "DENSITY": 7850.0,
         "CROSS_AREA": 0.02, "I33": 5.5e-4}


def test_a_section_without_a_shear_area_takes_the_whole_one(session):
    """What every project written before the field carried, and still the default."""
    from core.kratos import materials
    section = schemas.BeamSection(id="s", name="S", variables=dict(STEEL))
    assert "AREA_EFFECTIVE_Y" not in section.variables
    variables = materials._beam_variables(section, 2)
    assert variables["AREA_EFFECTIVE_Y"] == variables["CROSS_AREA"]


def test_a_section_may_say_how_much_of_it_carries_shear(session):
    """Less than the whole section for a rolled profile, which shears in its web; far
    more than it for a model that means shear deformation to be negligible."""
    from core.kratos import materials
    section = schemas.BeamSection(id="s", name="S",
                                  variables=STEEL | {"AREA_EFFECTIVE_Y": 0.008})
    variables = materials._beam_variables(section, 2)
    assert variables["AREA_EFFECTIVE_Y"] == pytest.approx(0.008)
    assert variables["CROSS_AREA"] == pytest.approx(0.02)


def test_a_shear_area_is_smeared_over_spacing_like_the_rest(session):
    """A row of piles at 2.5 m centres contributes two-fifths of its shear area to the
    metre run, the same way it does its area and its inertia."""
    from core.kratos import materials
    section = schemas.BeamSection(id="s", name="S", spacing=2.5,
                                  variables=STEEL | {"AREA_EFFECTIVE_Y": 0.008})
    variables = materials._beam_variables(section, 2)
    assert variables["AREA_EFFECTIVE_Y"] == pytest.approx(0.008 / 2.5)


def test_structural_materials_refuse_missing_required_properties():
    from core.kratos import materials
    prop = SimpleNamespace(
        constitutive_law=materials.BEAM_LAW,
        variables={},
        number=lambda _name: None,
    )

    with pytest.raises(materials.MaterialError, match="YOUNG_MODULUS.*I33"):
        materials._check(prop, "section 'missing'")


def test_kratos_coordinate_conversion_refuses_nodes_off_the_section_plane():
    world = {1: (1.0, 2.0, 0.0), 2: (3.0, 4.0, 1e-3)}

    with pytest.raises(ValueError, match="1 node\\(s\\).*off the z = 0 plane"):
        writer._kratos_coordinates(world, 2)

    assert writer._kratos_coordinates({1: (1.0, 2.0, 0.0)}, 2) == {
        1: (1.0, 2.0, 0.0),
    }


def test_drawn_order_is_consistent_across_a_bent_polyline():
    world = {
        1: (2.0, 0.0, 0.0), 2: (0.0, 0.0, 0.0),
        3: (2.0, 2.0, 0.0), 4: (2.0, 1.0, 0.0),
    }

    assert writer._drawn_order([[1, 2], [3, 4]], [(0.0, 0.0), (2.0, 0.0),
                                                  (2.0, 2.0)], world) == [
        [2, 1], [4, 3],
    ]


def test_number_conditions_uses_its_own_ids_and_deduplicates_part_nodes():
    numbered, parts = writer._number_conditions(
        [("load", "LineLoadCondition2D2N", [[8, 3], [3, 5]])],
        {"load": "Load"},
        {3: 30, 5: 50, 8: 80},
    )

    assert numbered == [("LineLoadCondition2D2N", [(1, 0, [80, 30]),
                                                     (2, 0, [30, 50])])]
    assert parts == [("Load", [30, 50, 80], [], [1, 2])]


def _staged(*stages_: Stage) -> SimpleNamespace:
    return SimpleNamespace(stages=list(stages_), stageable_keys=lambda: ["water"])


def test_seepage_iteration_warning_counts_unique_face_nodes():
    face = [("water", "LineSeepageCondition2D2N", [[1, 2], [2, 3]])]
    warning = writer._seepage_iterations(
        _staged(Stage(id="short", name="Short step", max_iterations=2)), face)

    assert len(warning) == 1
    assert "allows 2 iterations" in warning[0]
    assert "faces have 3 nodes" in warning[0]
    assert writer._seepage_iterations(
        _staged(Stage(id="long", name="Long step", max_iterations=3)), face) == []
    # A stage with the face switched off has no nodes to open.
    assert writer._seepage_iterations(
        _staged(Stage(id="dry", name="Dry step", max_iterations=2,
                      deactivate=["water"])), face) == []


@pytest.mark.parametrize("dimension, row, coordinates, expected", [
    (2, [1, 3, 2],
     {1: (0, 0, 0), 2: (1, 0, 0), 3: (0, 1, 0)}, [1, 2, 3]),
    (2, [1, 3, 2, 6, 5, 4],
     {1: (0, 0, 0), 2: (1, 0, 0), 3: (0, 1, 0)},
     [1, 2, 3, 4, 5, 6]),
    (3, [2, 1, 3, 4],
     {1: (0, 0, 0), 2: (1, 0, 0), 3: (0, 1, 0), 4: (0, 0, 1)},
     [1, 2, 3, 4]),
])
def test_writer_repairs_negative_jacobians_without_losing_midside_order(
        dimension, row, coordinates, expected):
    original = list(row)

    fixed = writer._oriented([row], coordinates, dimension)

    assert fixed == [expected]
    assert writer._signed_measure(
        [coordinates[tag] for tag in fixed[0][:dimension + 1]], dimension) > 0
    assert row == original
    assert writer._oriented(fixed, coordinates, dimension) == fixed


@pytest.mark.parametrize("missing", ["head", "tail"])
def test_anchor_export_refuses_a_missing_endpoint_mesh_node(session, monkeypatch, missing):
    from tests.models.excavation import excavation_project

    project = excavation_project(staged=False)
    anchor = project.plane_anchors[0]
    anchor = anchor.model_copy(update={"name": "Test anchor"})
    project = project.model_copy(update={"anchors": [anchor]})
    head = (*anchor.head, 0.0)
    tail = (*anchor.tail, 0.0)
    # Gmsh meshes the anchor's display line, so this missing-endpoint guard can only
    # be reached with a stubbed, inconsistent mesh.
    world = ({1: head} if missing == "tail"
             else {1: (head[0], head[1] + 1.0, 0.0), 2: tail})
    harvests = 0

    def harvest(_entities, dimension, _kinds, **_kwargs):
        nonlocal harvests
        if dimension != 1:
            return []
        harvests += 1
        return ([(project.beams[0].id, "Beam", [[1]])] if harvests == 2 else [])

    monkeypatch.setattr(writer.meshing, "mesh_project",
                        lambda *_args, **_kwargs: SimpleNamespace(log=[]))
    monkeypatch.setattr(writer, "_world_coordinates", lambda: world)
    monkeypatch.setattr(writer, "_harvest", harvest)

    with pytest.raises(writer.ExportError, match=f"Test anchor.*no mesh node at its {missing}"):
        writer.export_project(project, MeshRequest(element_size=6.0, order=1))


def test_anchor_node_lookup_never_selects_a_coincident_nonstructural_node():
    project = seed_project()
    world = {1: (1, 2, 0), 2: (1, 2, 0)}

    assert writer._node_at((1, 2), project, world, {2}) == 2
    assert writer._node_at((1, 2), project, world, set()) is None


def test_panel_lookup_selects_the_named_panel():
    from core.model.schemas import Panel
    from core.model.templates import blank_project

    panel = Panel(id="panel", name="Panel", section="shell",
                  footprint=[(0, 0), (1, 0)], y_top=0, y_toe=-2)
    project = blank_project().model_copy(update={"beams": [panel]})

    assert writer._panel_of(project, "panel") is panel


def test_export_names_collapse_repeated_separators_and_refuse_numeric_prefixes():
    assert writer._sanitise("  Wall / contact___A  ") == "Wall_contact_A"
    assert writer._sanitise("123 wall") == ""


# ── A line load on a sloping line ───────────────────────────────────────────

def _sloping_section(**load) -> dict:
    """A section split by a line from (0, -2) down to (24, -9), with a line load along
    it. The slope is 7/24, so a height on it, rounded to 4 decimals as the GUI shows the
    soil's lines, is not on it to the micrometre."""
    p = seed_project().model_dump()
    p.update(dimension=2, section_offset=20.0)
    p["lines"] = [{"id": "slope", "name": "Slope", "points": [[0, -2], [24, -9]]}]
    p["loads"] = [{"id": "load_slope", "name": "LineLoad_1", "kind": "line",
                   "thickness": 0.25, "components": (0.0, -10_000.0), **load}]
    return writer.export_project(schemas.Project.model_validate(p),
                                 MeshRequest(element_size=3.0, order=1))


def test_a_line_load_on_a_sloping_line_loads_the_edges_along_it(session):
    load = LineLoad(id="load_slope", name="LineLoad_1", x0=6.0, x1=18.0,
                    y=round(-2 - 7 * 6 / 24, 4), y1=round(-2 - 7 * 18 / 24, 4),
                    components=(0.0, -10_000.0))
    deck = deck_of(_sloping_section(x0=load.x0, x1=load.x1, y=load.y, y1=load.y1))
    part = deck.parts["LineLoad_1"]
    assert part.conditions
    points = [deck.nodes[node] for node in part.nodes]
    assert all(load.distance_to(x, y) <= solid_model.ONTO_SOIL for x, y, _ in points)
    xs = [x for x, _, _ in points]
    assert min(xs) == pytest.approx(6.0, abs=1e-3)
    assert max(xs) == pytest.approx(18.0, abs=1e-3)
    # Every edge between its ends, and no more: their lengths add up to the line's.
    rows = [nodes for block in deck.conditions for condition, nodes in block.entries.items()
            if condition in set(part.conditions)]
    length = sum(((deck.nodes[a][0] - deck.nodes[b][0]) ** 2
                  + (deck.nodes[a][1] - deck.nodes[b][1]) ** 2) ** 0.5 for a, b, *_ in rows)
    assert length == pytest.approx(12.0 * 25 / 24, abs=1e-2)


def test_a_sloping_line_load_has_no_surface_load_in_3d():
    project = seed_project()
    project.dimension = 2
    project.loads = [LineLoad(id="load_slope", name="LineLoad_1", x0=6.0, x1=18.0,
                              y=0.0, y1=-1.0, components=(0.0, -10_000.0))]
    assert not project.loads[0].level
    from core.model import load_translation
    assert not load_translation._translatable(project.loads[0], project)
