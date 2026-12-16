"""Soil drawn before there is a material (issue #197): a layer or a soil surface with no
material yet is still soil. It is drawn grey and meshed, and the export and Calculate
refuse it, by name, until it has a material (`drafts.no_material`)."""

from __future__ import annotations

import pytest

from core import session
from core.kratos import writer
from core.model import drafts, stages
from core.model.schemas import DimensionUpdate, NO_MATERIAL_COLOR, CustomPart, Project
from core.model.templates import blank_project, seed_project


def section() -> Project:
    project, _ = session.set_dimension(seed_project(), DimensionUpdate(dimension=2))
    return project


def without_material(project: Project, *ids: str) -> Project:
    """`project` with the layers `ids` (every layer when none is named) left without a
    material, through the validation a saved file goes through."""
    payload = project.model_dump()
    for layer in payload["layers"]:
        if not ids or layer["id"] in ids:
            layer["mat"] = None
    return Project.model_validate(payload)


def test_a_layer_may_have_no_material_and_is_still_soil():
    project = without_material(section(), "L1")

    assert project.layers[0].mat is None
    assert project.has_soil()
    assert project.soil_body_materials["soil_L1"] is None
    assert project.soil_without_material == [project.layers[0].name]


def test_a_new_layer_with_no_material_has_none_yet():
    project = session.add_layer(blank_project(), "L1", None)

    assert project.layers[0].mat is None
    assert project.soil_without_material == ["L1"]


def test_every_soil_with_a_material_names_none():
    assert section().soil_without_material == []
    assert drafts.no_material(section()) is None


@pytest.mark.parametrize("names, said", [
    (["Sand"], "Sand has no material yet"),
    (["Sand", "Clay"], "Sand and Clay have no material yet"),
    (["Sand", "Clay", "Peat"], "Sand, Clay and Peat have no material yet"),
])
def test_the_refusal_names_each_soil(monkeypatch, names, said):
    monkeypatch.setattr(Project, "soil_without_material", property(lambda self: names))

    assert drafts.no_material(section()) == (
        f"{said}: every soil needs one before the model is exported or calculated.")


def test_a_part_with_a_material_is_soil_also_in_a_file_from_before_the_flag():
    old = CustomPart(key="drawn_0", label="Bank", source="gui", mat="m1")
    plain = CustomPart(key="drawn_1", label="Box", source="gui")
    drawn = CustomPart(key="drawn_2", label="Fill", source="gui", soil=True)

    assert (old.soil, plain.soil, drawn.soil) == (True, False, True)


def test_a_soil_surface_with_no_material_is_named_and_a_plain_solid_is_not():
    recipe = {"kind": "polygon_extrude", "vertices": [[2, 0, -10], [8, 0, -10], [5, 3, -10]],
              "extrusion": [0, 0, 20]}
    surface = CustomPart(key="drawn_0", label="Bank", source="gui", soil=True, recipe=recipe)
    solid = CustomPart(key="drawn_1", label="Shed", source="gui", recipe=recipe)
    project = section().model_copy(update={"custom_parts": [surface, solid]})

    assert project.soil_without_material == ["Bank"]
    assert "drawn_0" in project.soil_part_keys() and "drawn_1" not in project.soil_part_keys()
    assert surface.section_outline() is not None and solid.section_outline() is None


def test_a_soil_recipe_with_no_material_makes_grey_soil():
    recipe = {"kind": "polygon_extrude", "vertices": [[2, 0, -10], [8, 0, -10], [5, 3, -10]],
              "extrusion": [0, 0, 20], "label": "Bank", "material": None, "soil": True}
    built = {"brep_path": "bank.brep", "bbox": [2, 0, -10, 8, 3, 10]}

    project, part = session.with_created_part(section(), recipe, built)

    assert (part.soil, part.mat, part.color) == (True, None, NO_MATERIAL_COLOR)
    assert project.soil_without_material == ["Bank"]


def test_giving_the_layer_a_material_gives_it_to_its_cut_bodies():
    project = without_material(section())
    project = session.add_line(project, drafts.line(project))
    assert len(project.soil_body_materials) > len(project.layers), "the line cuts the layers"
    assert all(material is None for material in project.soil_body_materials.values())

    for layer in project.layers:
        project = session.update_layer(project, layer.id, material=project.materials[0].id)

    assert project.soil_without_material == []


def test_a_stage_lists_soil_with_no_material_and_may_make_it_of_one():
    project = without_material(section(), "L1")
    project = project.model_copy(update={"custom_parts": [
        CustomPart(key="drawn_0", label="Bank", source="gui", soil=True),
        CustomPart(key="drawn_1", label="Shed", source="gui")]})
    made = project.materials[0].id
    project = project.model_copy(update={"stages": stages.added(project)})
    stage = project.stages[-1].id

    built = stages.materials_in(project, None)
    assert built["soil_L1"] is None and built["drawn_0"] is None
    assert "drawn_1" not in built, "a plain solid is no soil"

    project = session.set_stage_soil_material(project, stage, "drawn_0", made)

    assert stages.materials_in(project, stage)["drawn_0"] == made
    assert "Bank" in project.soil_without_material, "the soil as built still has none"


def test_the_export_refuses_soil_with_no_material_before_meshing():
    project = without_material(section(), "L1")

    with pytest.raises(writer.ExportError) as refused:
        writer.export_project(project)

    assert str(refused.value) == drafts.no_material(project)


def test_the_server_refuses_export_and_calculate_in_the_same_words(monkeypatch):
    from fastapi.testclient import TestClient

    from backend.main import app
    from core.analysis import calculation

    def never(*_):
        raise AssertionError("Kratos must not be started for soil with no material")

    monkeypatch.setattr(calculation, "run", never)
    with TestClient(app) as client:
        client.post("/api/project/reset")
        try:
            project = client.get("/api/project").json()
            layers = [{**layer, "mat": None} for layer in project["layers"]]
            assert client.patch("/api/project/layers",
                                json={"layers": layers}).status_code == 200
            exported = client.post("/api/export/mdpa", json={"element_size": 8.0})
            calculated = client.post("/api/calculate", json={"element_size": 8.0})
            published = client.get("/api/project").json()["soil_without_material"]
        finally:
            client.post("/api/project/reset")

    assert exported.status_code == calculated.status_code == 422
    assert exported.json()["detail"] == calculated.json()["detail"]
    assert exported.json()["detail"].startswith(" and ".join(published) + " have no material")
