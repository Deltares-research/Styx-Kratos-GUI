"""A grouted ground anchor: a free length from the head, then a grout body tied to the soil.

The deck is written as GeoMechanics' own `tests/grouted_anchor` deck (Kratos PR 14950)
writes it: the free length a truss from the head to the grout body; the grout body a
truss on nodes of its own along edges of the soil mesh; and a line interface per edge,
the soil's nodes first and the truss's second, both from the tail towards the head,
whose `GEO_CONTACT_SURFACE_PERIMETER` is the body's skin. What it takes to run is in
tests/kratos/test_live_grouted_anchor.py.
"""

from __future__ import annotations

import json
import math

import pytest
from pydantic import ValidationError

from core.analysis import calculation
from core.geometry import solid_model
from core.kratos import writer
from core.model.schemas import Anchor, GroutSection, InterfaceSection, Project
from tests import mdpa
from tests.models import excavation

SPACING = 2.0
"""m: the anchor tendon's spacing in the test model, which the grout is smeared over."""


def anchor(**fields) -> Anchor:
    record = {"id": "a", "name": "A", "section": "t", "head": (0.0, -2.0),
              "tail": (8.0, -8.0), "tail_end": "grouted", "grout": "g",
              "grout_length": 4.0} | fields
    return Anchor(**record)


# ── The record ───────────────────────────────────────────────────────────────

def test_the_grout_body_starts_its_length_back_from_the_tail():
    assert anchor(grout_length=5.0).grout_start == pytest.approx((4.0, -5.0))


@pytest.mark.parametrize("fields", [{"grout": None}, {"grout_length": 0.0},
                                    {"grout_length": 10.0}, {"grout_length": 12.0}])
def test_a_grouted_tail_needs_a_grout_and_a_free_length(fields):
    with pytest.raises(ValidationError):
        anchor(**fields)


def test_a_tail_that_is_not_grouted_keeps_its_grout_unread():
    kept = anchor(tail_end="free", grout_length=0.0)
    assert kept.grout == "g" and not kept.grouted


def model(**changes) -> dict:
    data = excavation.grouted_anchor_project(staged=False).model_dump()
    for key, value in changes.items():
        data[key] = value
    return data


def test_the_grout_must_exist():
    data = model(grout_sections=[])
    with pytest.raises(ValidationError, match="unknown grout section"):
        Project.model_validate(data)


def test_a_grout_names_an_interface_material_that_exists():
    data = model()
    data["grout_sections"][0]["interface"] = "nowhere"
    with pytest.raises(ValidationError, match="unknown interface section"):
        Project.model_validate(data)


def test_a_grout_body_above_the_soil_is_refused():
    data = model()
    data["anchors"][0].update(head_end="fixed", head=(6.0, 3.0), tail=(18.0, 1.0),
                              grout_length=3.0)
    with pytest.raises(ValidationError, match="grout body that is above the soil"):
        Project.model_validate(data)


def test_a_grout_without_an_interface_material_has_an_elastic_contact_from_the_soil():
    project = excavation.grouted_anchor_project(staged=False)
    contact = project.grout_interface(project.grout_sections[0])
    assert contact.constitutive_law == "GeoIncrementalLinearElasticInterfaceLaw"
    assert contact.material is None and not contact.variables


def test_a_grout_may_have_a_coulomb_contact_from_the_soil():
    data = model()
    data["grout_sections"][0]["contact_law"] = "GeoInterfaceCoulombLawPlaneStrain"
    project = Project.model_validate(data)
    contact = project.grout_interface(project.grout_sections[0])
    assert contact.constitutive_law == "GeoInterfaceCoulombLawPlaneStrain"
    assert contact.material is None and not contact.variables


# ── The deck ─────────────────────────────────────────────────────────────────

def export(project: Project) -> dict:
    with solid_model.session():
        return writer.export_project(project)


@pytest.fixture(scope="module")
def staged() -> dict:
    return export(excavation.grouted_anchor_project(staged=True))


@pytest.fixture(scope="module")
def deck(staged) -> mdpa.Deck:
    return mdpa.parse(staged["mdpa"])


def rows(deck: mdpa.Deck, part: str) -> list[list[int]]:
    return [deck.element(element) for element in deck.parts[part].elements]


def grout_contacts(deck: mdpa.Deck) -> list[str]:
    return [name for name in deck.parts if name.startswith("Anchor_Grout_")]


def test_the_grout_body_and_its_contact_are_parts_of_their_own(deck):
    assert "Anchor_Grout" in deck.parts
    # Through the top layer into the middle one: a contact per soil body, as a wall's.
    assert grout_contacts(deck) == ["Anchor_Grout_Soil_Top_retained",
                                    "Anchor_Grout_Soil_Middle_retained"]


def classes(deck: mdpa.Deck, part: str) -> set[str]:
    ids = set(deck.parts[part].elements)
    return {block.name for block in deck.elements if ids & set(block.entries)}


def test_a_quadratic_mesh_writes_the_reference_deck_s_classes(deck):
    assert classes(deck, "Anchor") == {"LinearTrussElement2D2N"}
    assert classes(deck, "Anchor_Grout") == {"LinearTrussElement2D3N"}
    for part in grout_contacts(deck):
        assert classes(deck, part) == {
            "Geo_UPwLineInterfacePlaneStrainDiffOrderElement3Plus3N"}


def test_the_grout_body_runs_from_where_the_grout_begins_to_the_tail(deck):
    body = rows(deck, "Anchor_Grout")
    start = excavation.grouted_anchor_project().anchors[0].grout_start
    assert deck.nodes[body[0][0]][:2] == pytest.approx(start, abs=1e-9)
    assert deck.nodes[body[-1][1]][:2] == pytest.approx(excavation.GROUTED_TAIL, abs=1e-9)
    # End to end, head to tail.
    assert all(a[1] == b[0] for a, b in zip(body, body[1:]))


def test_the_grout_body_is_on_nodes_no_soil_element_has(deck):
    soil = {node for name, part in deck.parts.items() if name.startswith("Soil_")
            for element in part.elements for node in deck.element(element)}
    truss = {node for row in rows(deck, "Anchor_Grout") for node in row}
    assert not truss & soil


def test_the_free_length_ends_on_the_grout_body(deck):
    [[head, end]] = rows(deck, "Anchor")
    assert end == rows(deck, "Anchor_Grout")[0][0]
    assert deck.nodes[head][:2] == pytest.approx((excavation.WALL_X, excavation.STRUT_Y))
    assert "Anchor_Support" not in deck.parts, "a grouted tail is held by nothing"


def test_each_contact_ties_a_soil_edge_to_the_grout_body_beside_it(deck):
    soil = {node for name, part in deck.parts.items() if name.startswith("Soil_")
            for element in part.elements for node in deck.element(element)}
    truss_rows = {frozenset(row[:2]) for row in rows(deck, "Anchor_Grout")}
    for part in grout_contacts(deck):
        for row in rows(deck, part):
            ground, grout = row[:3], row[3:]
            assert set(ground) <= soil
            assert frozenset(grout[:2]) in truss_rows
            # Coincident, node for node: a zero-thickness contact.
            for a, b in zip(ground, grout):
                assert deck.nodes[a] == pytest.approx(deck.nodes[b])


def test_each_contact_runs_from_the_tail_towards_the_head(deck):
    """The reference deck's order, which sets the direction of the contact's normal."""
    tail = excavation.GROUTED_TAIL
    for part in grout_contacts(deck):
        for row in rows(deck, part):
            first, second = deck.nodes[row[0]], deck.nodes[row[1]]
            assert math.dist(first[:2], tail) < math.dist(second[:2], tail)


def materials_of(staged: dict) -> dict[str, dict]:
    return {entry["model_part_name"].removeprefix("PorousDomain."): entry["Material"]
            for entry in json.loads(staged["materials"])["properties"]}


def test_the_grout_body_is_a_truss_of_its_diameter_smeared_over_the_spacing(staged):
    body = materials_of(staged)["Anchor_Grout"]
    assert body["constitutive_law"]["name"] == "TrussConstitutiveLaw"
    variables = body["Variables"]
    assert variables["YOUNG_MODULUS"] == 3.0e10
    assert variables["CROSS_AREA"] == pytest.approx(math.pi * 0.15 ** 2 / 4 / SPACING)
    assert variables["TRUSS_PRESTRESS_PK2"] == 0.0


def test_the_contact_has_the_body_s_skin_and_no_pore_pressure(staged):
    for part in ("Anchor_Grout_Soil_Top_retained", "Anchor_Grout_Soil_Middle_retained"):
        variables = materials_of(staged)[part]["Variables"]
        assert variables["GEO_CONTACT_SURFACE_PERIMETER"] == pytest.approx(
            math.pi * 0.15 / SPACING)
        assert variables["BIOT_COEFFICIENT"] == 0.0
        # Derived from the soil it runs through, as a wall's contact is.
        assert variables["INTERFACE_SHEAR_STIFFNESS"] > 0


def test_the_prestress_is_the_free_length_s():
    data = excavation.grouted_anchor_project().model_dump()
    data["anchors"][0]["prestress"] = 5.0e7
    written = materials_of(export(Project.model_validate(data)))
    assert written["Anchor"]["Variables"]["TRUSS_PRESTRESS_PK2"] == 5.0e7
    assert written["Anchor_Grout"]["Variables"]["TRUSS_PRESTRESS_PK2"] == 0.0


def test_an_interface_material_of_its_own_is_used_for_the_contact():
    data = excavation.grouted_anchor_project(staged=False).model_dump()
    data["interface_sections"].append(InterfaceSection(
        id="skin", name="Skin", variables={"INTERFACE_NORMAL_STIFFNESS": 1.0e8,
                                           "INTERFACE_SHEAR_STIFFNESS": 2.0e7}).model_dump())
    data["grout_sections"][0]["interface"] = "skin"
    written = materials_of(export(Project.model_validate(data)))
    assert written["Anchor_Grout_Soil_Top_retained"]["Variables"][
        "INTERFACE_SHEAR_STIFFNESS"] == 2.0e7


def grouted_mohr_coulomb() -> dict:
    """The grouted anchor in the Mohr-Coulomb model, whose soils have a strength."""
    data = excavation.mohr_coulomb_project(staged=False).model_dump(mode="json")
    data["grout_sections"] = [GroutSection(
        id="grout", name="Grout body", diameter=0.15, contact_law=COULOMB,
        variables={"YOUNG_MODULUS": 3.0e10, "DENSITY": 0.0}).model_dump(mode="json")]
    data["anchors"][0].update(name="Anchor", tail=excavation.GROUTED_TAIL,
                              tail_end="grouted", grout="grout",
                              grout_length=excavation.GROUT_LENGTH)
    return data


COULOMB = "GeoInterfaceCoulombLawPlaneStrain"


def test_a_coulomb_contact_from_the_soil_slips_at_the_soil_s_reduced_strength():
    written = materials_of(export(Project.model_validate(grouted_mohr_coulomb())))
    contact = written["Anchor_Grout_Soil_Top_retained"]
    assert contact["constitutive_law"]["name"] == COULOMB
    cohesion, phi, r_inter = excavation.STRENGTHS["m_upper"]
    assert contact["Variables"]["GEO_COHESION"] == pytest.approx(cohesion * r_inter)
    assert contact["Variables"]["GEO_FRICTION_ANGLE"] == pytest.approx(math.degrees(
        math.atan(math.tan(math.radians(phi)) * r_inter)))
    assert contact["Variables"]["GEO_CONTACT_SURFACE_PERIMETER"] == pytest.approx(
        math.pi * 0.15 / SPACING)


def test_a_coulomb_contact_through_a_linear_elastic_soil_is_refused():
    data = model()
    data["grout_sections"][0]["contact_law"] = COULOMB
    with pytest.raises(writer.ExportError, match="Grout body.*Coulomb contact.*linear "
                                                 "elastic.*make its contact elastic"):
        export(Project.model_validate(data))


def test_an_interface_material_s_own_law_is_the_contact_s():
    """`contact_law` is the derived contact's: an interface material has its own."""
    data = model()
    data["interface_sections"].append(InterfaceSection(id="skin", name="Skin").model_dump())
    data["grout_sections"][0].update(interface="skin", contact_law=COULOMB)
    project = Project.model_validate(data)
    contact = project.grout_interface(project.grout_sections[0])
    assert contact.constitutive_law == "GeoIncrementalLinearElasticInterfaceLaw"


def test_a_grout_s_contact_law_is_an_interface_law():
    with pytest.raises(ValidationError, match="contact law"):
        GroutSection(id="g", name="g", contact_law="GeoMohrCoulombLawPlaneStrain")


# ── The stages ───────────────────────────────────────────────────────────────

PARTS = ["Anchor", "Anchor_Grout", "Anchor_Grout_Soil_Top_retained",
         "Anchor_Grout_Soil_Middle_retained"]


def stages_of(staged: dict) -> dict:
    return json.loads(staged["project_parameters"])["stages"]


def operation(stage: dict, kind: str) -> list[str]:
    for op in stage.get("stage_preprocess", {}).get("operations", []):
        if op["name"].endswith(f"{kind}ModelPartOperation"):
            return [n.removeprefix("PorousDomain.")
                    for n in op["Parameters"]["model_part_name_list"]]
    return []


def auxiliary(stage: dict, process: str) -> list[str]:
    for p in stage["stage_settings"]["processes"].get("auxiliary_process_list", []):
        if p["process_name"] == process:
            return [n.removeprefix("PorousDomain.")
                    for n in p["Parameters"]["model_part_name_list"]]
    return []


def test_the_grout_body_is_installed_and_removed_with_its_anchor(staged):
    stages = stages_of(staged)
    assert set(PARTS) <= set(operation(stages["1_Initial_stage"], "Deactivate"))
    assert set(PARTS) <= set(operation(stages["5_Strut_installation"], "Activate"))


def test_the_grout_body_carries_its_stress_from_the_stage_after_its_installation(staged):
    stages = stages_of(staged)
    carried = "ApplyFinalStressesOfPreviousStageToInitialState"
    assert not set(PARTS) & set(auxiliary(stages["5_Strut_installation"], carried))
    for name in ("6_Second_excavation", "7_Third_excavation"):
        assert set(PARTS) <= set(auxiliary(stages[name], carried))


def test_the_grout_contact_is_not_given_the_soil_s_stress(staged):
    """One-sided: nothing on the truss's side would hold a traction taken from the soil."""
    for stage in stages_of(staged).values():
        assert not set(PARTS) & set(auxiliary(stage, "FindNeighboursOfInterfacesProcess"))


def test_digging_the_soil_round_the_grout_away_takes_its_contact_with_it():
    data = excavation.grouted_anchor_project().model_dump()
    data["stages"][-1]["deactivate"].append("soil_L_mid__retained")
    stages = stages_of(export(Project.model_validate(data)))
    removed = operation(stages["7_Third_excavation"], "Deactivate")
    assert "Anchor_Grout_Soil_Middle_retained" in removed
    assert "Anchor_Grout_Soil_Top_retained" not in removed


# ── Other meshes and models ──────────────────────────────────────────────────

def test_a_linear_mesh_writes_the_linear_classes():
    data = excavation.grouted_anchor_project(staged=False).model_dump()
    data["mesh"]["order"] = 1
    linear = mdpa.parse(export(Project.model_validate(data))["mdpa"])
    assert classes(linear, "Anchor_Grout") == {"LinearTrussElement2D2N"}
    assert classes(linear, "Anchor_Grout_Soil_Top_retained") == {
        "Geo_ULineInterfacePlaneStrainElement2Plus2N"}


def test_an_inactive_grouted_anchor_writes_no_grout_body():
    data = excavation.grouted_anchor_project(staged=False).model_dump()
    data["anchors"][0]["active"] = False
    deck = mdpa.parse(export(Project.model_validate(data))["mdpa"])
    assert not any(name.startswith("Anchor") for name in deck.parts)


def test_a_grout_section_round_trips_through_the_project():
    project = excavation.grouted_anchor_project(staged=False)
    again = Project.model_validate(project.model_dump(mode="json"))
    assert again.grout_sections == [GroutSection(
        id="grout", name="Grout body", diameter=0.15,
        variables={"YOUNG_MODULUS": 3.0e10, "DENSITY": 0.0})]


def test_a_grout_takes_its_area_from_its_diameter_alone():
    """Area and perimeter are both of the diameter, so the two the deck writes cannot
    disagree: a typed CROSS_AREA is refused."""
    with pytest.raises(ValidationError, match="area is that of its diameter"):
        GroutSection(id="g", name="g", diameter=0.15,
                     variables={"YOUNG_MODULUS": 3e10, "CROSS_AREA": 0.1})
    grout = GroutSection(id="g", name="g", diameter=0.3, variables={})
    assert (grout.area, grout.perimeter) == pytest.approx((math.pi * 0.09 / 4, math.pi * 0.3))


def test_a_kratos_without_the_grouted_interface_is_explained():
    """A Kratos older than pull request 14950 stops reading the deck at the perimeter;
    the run says why and what to do, not a C++ stack."""
    output = ("Error: Value type for \"GEO_CONTACT_SURFACE_PERIMETER\" not defined\n"
              "in kratos/includes/kratos_components.h:42\n")

    assert calculation._explain(output).startswith("This Kratos is older than the grouted")
    explained = calculation._explain(output, stage=(5, 8, "5_Strut_installation"))
    assert explained.startswith("5_Strut_installation (stage 5 of 8) failed:\n")
    assert "free or fixed" in explained
