"""Lines and sheet piles split the soil layers into bodies (`Project.soil_bodies`)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from core import scripting, session
from core.geometry import solid_model
from core.kratos import condition_checks, writer
from core.model import drafts, script_writer, stages
from core.model.schemas import (Beam, BeamSection, CustomPart, DimensionUpdate, Domain,
                                LayersUpdate, Line, Material, Project, SoilBody, SoilLayer,
                                Stage, StructuresUpdate)

DOMAIN = Domain(x0=0.0, x1=20.0, z0=0.0, z1=10.0, y_top=0.0, y_bottom=-12.0)

PIT_SIDE = Line(id="pit_side", name="Pit side", points=[(5.0, 0.0), (5.0, -4.0)])
FLOOR = Line(id="floor", name="Floor", points=[(0.0, -2.0), (5.0, -2.0)])


def material(id: str) -> Material:
    return Material(id=id, name=f"Soil {id}", constitutive_law="GeoLinearElasticPlaneStrain2DLaw",
                    variables={"YOUNG_MODULUS": 1e6, "POISSON_RATIO": 0.3, "DENSITY_SOLID": 2000.0,
                               "POROSITY": 0.0, "PERMEABILITY_XX": 1e-5, "PERMEABILITY_YY": 1e-5,
                               "PERMEABILITY_XY": 0.0, "BULK_MODULUS_SOLID": 1e10},
                    color="#c4a86a")


def model(**fields) -> Project:
    return Project(**{
        "name": "Lines", "dimension": 2, "domain": DOMAIN,
        "materials": [material("sand"), material("grout")],
        "layers": [SoilLayer(id="top", name="Top", mat="sand", top=0.0, bottom=-4.0),
                   SoilLayer(id="low", name="Low", mat="sand", top=-4.0, bottom=-12.0)],
        **fields})


def wall(points=((5.0, 0.0), (5.0, -6.0)), **fields) -> dict:
    return {"beam_sections": [BeamSection(id="s", name="S", variables={
        "YOUNG_MODULUS": 2e11, "POISSON_RATIO": 0.0, "DENSITY": 7850.0, "CROSS_AREA": 0.01,
        "I33": 1e-4, "AREA_EFFECTIVE_Y": 0.01})],
            "beams": [Beam(id="pile", name="Pile", section="s", points=list(points), **fields)]}


def edited(project: Project, **fields) -> Project:
    """The project after an edit, as every edit makes one: dumped, changed and validated."""
    payload = project.model_dump()
    payload.update(fields)
    return Project.model_validate(payload)


# ── Which bodies ─────────────────────────────────────────────────────────────────


def test_a_model_without_lines_keeps_one_body_per_layer():
    project = model()
    assert project.soil_body_keys == ["soil_top", "soil_low"]
    assert project.bodies == []
    assert "lines" not in project.model_dump() and "bodies" not in project.model_dump()


def test_a_line_across_a_layer_gives_every_piece_a_new_key_and_name():
    project = model(lines=[PIT_SIDE])
    assert project.soil_body_keys == ["soil_top__part1", "soil_top__part2", "soil_low"]
    assert project.soil_body_labels == {"soil_top__part1": "Top · Part 1",
                                        "soil_top__part2": "Top · Part 2",
                                        "soil_low": "Low"}
    assert [(b.layer, b.id, b.name) for b in project.bodies] == [
        ("top", "part1", "Part 1"), ("top", "part2", "Part 2")]
    assert "soil_top" not in project.part_keys()
    assert "soil_top" in project.soil_part_keys()     # the whole layer, for a condition


def test_a_line_crossing_two_layers_cuts_both():
    line = Line(id="l", name="L", points=[(5.0, 0.0), (5.0, -12.0)])
    assert model(lines=[line]).soil_body_keys == [
        "soil_top__part1", "soil_top__part2", "soil_low__part1", "soil_low__part2"]


def test_a_line_that_stops_in_the_soil_cuts_nothing():
    project = model(lines=[Line(id="l", name="L", points=[(5.0, 0.0), (5.0, -3.0)])])
    assert project.soil_body_keys == ["soil_top", "soil_low"]
    assert project.idle_lines() == ["l"]


def test_a_line_that_cuts_is_not_idle():
    assert model(lines=[PIT_SIDE]).idle_lines() == []


def test_a_sheet_pile_cuts_the_layer_it_crosses_and_not_the_one_it_ends_in():
    assert model(**wall()).soil_body_keys == ["soil_top__part1", "soil_top__part2", "soil_low"]


def test_a_sheet_pile_that_is_switched_off_still_cuts_so_keys_stay():
    assert model(**wall(active=False)).soil_body_keys == model(**wall()).soil_body_keys


def test_a_pile_and_two_lines_make_the_three_lifts_of_a_pit():
    project = model(**wall(), lines=[
        Line(id="floor_1", name="F1", points=[(0.0, -1.0), (5.0, -1.0)]),
        Line(id="floor_2", name="F2", points=[(0.0, -2.0), (5.0, -2.0)])])
    assert len([k for k in project.soil_body_keys if k.startswith("soil_top__")]) == 4
    assert "soil_low" in project.soil_body_keys


# ── Keys stay when lines change ──────────────────────────────────────────────────


def test_another_line_leaves_the_keys_there_are():
    before = model(lines=[PIT_SIDE])
    points = {b.id: tuple(b.point) for b in before.bodies}
    after = edited(before, lines=[PIT_SIDE.model_dump(), FLOOR.model_dump()])
    assert set(before.soil_body_keys) < set(after.soil_body_keys)
    assert len(after.soil_body_keys) == len(before.soil_body_keys) + 1
    for body in after.bodies:
        if body.id in points:
            assert tuple(body.point) == points[body.id]


def test_a_renamed_body_keeps_its_name_when_another_line_comes():
    before = model(lines=[PIT_SIDE])
    named = [{**b.model_dump(), "name": "Pit" if b.id == "part1" else b.name}
             for b in before.bodies]
    after = edited(before, bodies=named, lines=[PIT_SIDE.model_dump(), FLOOR.model_dump()])
    assert "Pit" in after.soil_body_labels.values()


def test_a_save_and_a_load_give_the_same_bodies():
    project = model(lines=[PIT_SIDE, FLOOR])
    again = Project.model_validate(project.model_dump(mode="json"))
    assert again.soil_body_keys == project.soil_body_keys
    assert again.bodies == project.bodies


def test_a_stage_naming_a_layer_names_each_of_its_pieces_when_it_is_cut():
    stage = Stage(id="s", name="S", deactivate=["soil_top"])
    project = edited(model(stages=[stage]), lines=[PIT_SIDE.model_dump()])
    assert project.stages[0].deactivate == ["soil_top__part1", "soil_top__part2"]
    assert stage.deactivate == ["soil_top"]


def test_removing_the_last_cut_gives_the_layer_its_key_back():
    project = edited(model(lines=[PIT_SIDE]), lines=[])
    assert project.soil_body_keys == ["soil_top", "soil_low"]
    assert project.bodies == []


def test_removing_a_line_a_stage_needs_is_refused_and_names_the_part():
    project = model(lines=[PIT_SIDE], stages=[
        Stage(id="s", name="S", deactivate=["soil_top__part1"])])
    with pytest.raises(ValidationError, match="soil_top__part1"):
        edited(project, lines=[])


def test_two_pieces_that_merge_keep_the_first_record():
    project = model(lines=[PIT_SIDE, FLOOR])
    assert len(project.bodies) == 3
    merged = edited(project, lines=[PIT_SIDE.model_dump()])
    assert len(merged.bodies) == 2


def test_a_record_can_name_a_body_in_a_script():
    project = model(lines=[PIT_SIDE], bodies=[
        SoilBody(id="pit", name="The pit", layer="top", point=(2.5, -2.0))])
    assert "soil_top__pit" in project.soil_body_keys
    assert project.soil_body_labels["soil_top__pit"] == "The pit"
    assert len(project.soil_body_keys) == 3


def test_a_body_id_with_the_key_separator_is_refused():
    with pytest.raises(ValidationError, match="__"):
        SoilBody(id="a__b", name="A", layer="top", point=(1.0, -1.0))


def test_two_bodies_of_one_layer_cannot_have_one_id():
    """They would have one key, so a stage or the deck could not tell them apart."""
    with pytest.raises(ValidationError, match="soil_top__same"):
        model(lines=[PIT_SIDE],
              bodies=[SoilBody(id="same", name="Left", layer="top", point=(2.0, -1.0)),
                      SoilBody(id="same", name="Right", layer="top", point=(10.0, -1.0))])


def test_bodies_of_two_layers_can_have_one_id():
    project = model(lines=[Line(id="side", name="Side", points=[(5.0, 0.0), (5.0, -12.0)])],
                    bodies=[SoilBody(id="pit", name="Pit", layer="top", point=(2.0, -1.0)),
                            SoilBody(id="pit", name="Pit", layer="low", point=(2.0, -5.0))])
    assert {"soil_top__pit", "soil_low__pit"} <= set(project.soil_body_keys)


@pytest.mark.parametrize("name", ["", "   "])
def test_a_line_and_a_body_cannot_have_an_empty_name(name):
    """The GUI refuses it in its window; the command line and the API say the same."""
    project = model(lines=[PIT_SIDE])
    with pytest.raises(ValidationError, match="cannot be empty"):
        session.update_line(project, "pit_side", name=name)
    with pytest.raises(ValidationError, match="cannot be empty"):
        session.update_body(project, "soil_top__part1", name=name)


@pytest.mark.parametrize("id", ["water", "excavation", "fixed_bottom"])
def test_a_line_cannot_take_the_id_of_something_the_viewport_draws(id):
    """The viewport keeps a line's drawing under its id, beside the water level and the
    conditions, so hiding one would hide the other."""
    with pytest.raises(ValidationError, match="line id collides"):
        model(lines=[Line(id=id, name="A line", points=[(5.0, 0.0), (5.0, -4.0)])])


def test_a_line_needs_two_different_points():
    with pytest.raises(ValidationError, match="two points"):
        Line(id="l", name="L", points=[(0.0, 0.0)])
    with pytest.raises(ValidationError, match="repeats"):
        Line(id="l", name="L", points=[(0.0, 0.0), (0.0, 0.0)])


def test_a_duplicate_line_id_is_refused():
    with pytest.raises(ValidationError, match="duplicate"):
        model(lines=[PIT_SIDE, PIT_SIDE])


# ── A body's material ────────────────────────────────────────────────────────────


def test_a_body_takes_its_layers_material_until_it_is_given_one():
    project = model(lines=[PIT_SIDE])
    assert project.soil_body_materials == {"soil_top__part1": "sand", "soil_top__part2": "sand",
                                           "soil_low": "sand"}
    assert [body.mat for body in project.bodies] == ["sand", "sand"]


def test_a_project_read_as_it_is_keeps_every_parts_own_material():
    """An undo or an opened file sets the layers and the parts together, as they were;
    only an edit of a layer passes its material on to its parts."""
    project = model(lines=[PIT_SIDE])
    layers = [layer.model_dump() | {"mat": "grout"} for layer in project.layers]
    changed = edited(project, layers=layers)
    assert changed.soil_body_materials == {"soil_top__part1": "sand",
                                           "soil_top__part2": "sand",
                                           "soil_low": "grout"}


def three_soils(**fields) -> Project:
    """The pit side cuts the top layer in two; its first part is grout of its own."""
    project = model(materials=[material("sand"), material("grout"), material("clay")],
                    lines=[PIT_SIDE], **fields)
    return session.update_body(project, "soil_top__part1", material="grout")


ALL_CLAY = {"soil_top__part1": "clay", "soil_top__part2": "clay", "soil_low": "sand"}


def test_a_layer_given_another_material_in_the_soil_layers_window_gives_it_to_all_its_parts():
    project = three_soils()
    layers = [layer.model_copy(update={"mat": "clay"}) if layer.id == "top" else layer
              for layer in project.layers]
    changed = session.replace_layers(project, LayersUpdate(layers=layers))
    assert changed.soil_body_materials == ALL_CLAY
    assert [body.mat for body in changed.bodies] == ["clay", "clay"]


def test_a_layer_given_another_material_by_its_command_gives_it_to_all_its_parts():
    changed = session.update_layer(three_soils(), "top", material="clay")
    assert changed.soil_body_materials == ALL_CLAY


def test_a_layer_given_another_material_by_its_path_gives_it_to_all_its_parts():
    changed = session.with_value(three_soils(), "layers[top].mat", "clay")
    assert changed.soil_body_materials == ALL_CLAY


def test_a_layer_edit_that_keeps_the_material_leaves_its_parts_own():
    """The Soil layers window sends every layer on every change, so a layer whose material
    is the same as before has not been given one."""
    project = three_soils()
    for changed in (session.replace_layers(project, LayersUpdate(layers=project.layers)),
                    session.update_layer(project, "top", name="Upper"),
                    session.update_layer(project, "top", material="sand")):
        assert changed.soil_body_materials["soil_top__part1"] == "grout"


def test_a_record_written_without_a_material_takes_its_layers_when_it_is_read():
    project = model(lines=[PIT_SIDE], bodies=[
        SoilBody(id="pit", name="The pit", layer="top", point=(2.5, -2.0))])
    assert next(body for body in project.bodies if body.id == "pit").mat == "sand"


def test_a_body_can_have_its_own_material():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", material="grout")
    assert project.soil_body_materials["soil_top__part1"] == "grout"
    assert project.soil_body_materials["soil_top__part2"] == "sand"
    back = session.update_body(project, "soil_top__part1", material=None)
    assert back.soil_body_materials["soil_top__part1"] == "sand"
    assert back.bodies[0].mat == "sand"


def test_a_body_with_an_unknown_material_is_refused():
    with pytest.raises(ValidationError, match="nothing"):
        model(lines=[PIT_SIDE], bodies=[
            SoilBody(id="pit", name="P", layer="top", point=(2.5, -2.0), mat="nothing")])


def test_a_material_a_body_uses_cannot_be_removed():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", material="grout")
    with pytest.raises(ValidationError, match="grout"):
        session.remove_material(project, "grout")


def coupled_soils() -> list[Material]:
    grout = material("grout")
    grout.variables["GEO_DRAINAGE_TYPE"] = "FULLY_COUPLED"
    return [material("sand"), grout]


def test_the_water_warning_reads_the_material_of_a_part():
    project = session.update_body(model(lines=[PIT_SIDE], materials=coupled_soils()),
                                  "soil_top__part1", material="grout")
    assert any("Soil grout" in warning for warning in condition_checks.warnings(project))


def test_the_water_warning_leaves_out_a_layers_material_no_part_has_any_more():
    project = model(lines=[PIT_SIDE], materials=coupled_soils(),
                    layers=[SoilLayer(id="top", name="Top", mat="grout", top=0.0, bottom=-4.0),
                            SoilLayer(id="low", name="Low", mat="sand", top=-4.0, bottom=-12.0)])
    assert any("Soil grout" in warning for warning in condition_checks.warnings(project))
    for key in ("soil_top__part1", "soil_top__part2"):
        project = session.update_body(project, key, material="sand")
    assert not any("Soil grout" in warning for warning in condition_checks.warnings(project))


def test_a_flow_calculation_is_refused_when_a_part_has_no_permeability():
    grout = material("grout")
    del grout.variables["PERMEABILITY_XX"]
    project = model(lines=[PIT_SIDE], materials=[material("sand"), grout],
                    stages=[Stage(id="flow", name="Flow", calculation=stages.FLOW)])
    assert "Soil grout" not in (condition_checks.flow_refusal(project) or "")
    refusal = condition_checks.flow_refusal(
        session.update_body(project, "soil_top__part1", material="grout"))
    assert "Soil grout" in refusal and "PERMEABILITY_XX" in refusal


# ── The edits ────────────────────────────────────────────────────────────────────


def test_a_new_line_starts_as_the_gui_starts_one():
    line = drafts.line(model(), [(0.0, -2.0), (20.0, -2.0)])
    assert (line.id, line.name) == ("line_1", "Line 1")
    assert drafts.line(model(lines=[line])).id == "line_2"


def test_a_line_can_be_added_changed_and_removed():
    project = session.add_line(model(), PIT_SIDE)
    assert len(project.soil_body_keys) == 3
    project = session.update_line(project, "pit_side", name="The side",
                                  points=[(6.0, 0.0), (6.0, -4.0)])
    assert project.lines[0].name == "The side"
    assert session.remove_line(project, "pit_side").soil_body_keys == ["soil_top", "soil_low"]


def test_an_edit_on_a_line_there_is_not_is_refused():
    with pytest.raises(session.UnknownRecord):
        session.remove_line(model(), "nothing")
    with pytest.raises(session.EditRefused, match="pit_side"):
        session.add_line(model(lines=[PIT_SIDE]), PIT_SIDE)


def test_a_line_that_splits_nothing_gets_a_note():
    idle = Line(id="idle", name="Idle", points=[(5.0, 0.0), (5.0, -3.0)])
    project = session.add_line(model(), idle)
    assert session.edit_notes(model(), project) == [
        "Line 'Idle' splits no soil: a line has to cross a soil layer or a soil surface "
        "from one edge to another."]
    assert session.edit_notes(project, project) == []


def test_a_body_can_be_renamed():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", name="Pit")
    assert project.soil_body_labels["soil_top__part1"] == "Pit"


def test_a_body_that_is_not_there_cannot_be_edited():
    with pytest.raises(session.UnknownPart):
        session.update_body(model(), "soil_top__part1", name="Pit")


def test_two_parts_of_one_layer_cannot_share_a_name():
    with pytest.raises(ValidationError, match=(
            r"soil_top__part1 and soil_top__part2 in layer 'Top' are both called 'Part 2': "
            r"give each part of a layer a name of its own")):
        session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", name="Part 2")


def test_names_that_differ_only_in_case_or_punctuation_are_the_same_name():
    """`part-2` and `Part 2` are both `Top_Part_2` in the deck, as far as a user can tell."""
    with pytest.raises(ValidationError, match=(
            r"soil_top__part1 and soil_top__part2 in layer 'Top' are called 'part-2' and "
            r"'Part 2', which differ only in case or punctuation")):
        session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", name="part-2")


def test_parts_of_two_layers_can_share_a_name():
    through = Line(id="through", name="Through", points=[(5.0, 0.0), (5.0, -12.0)])
    project = session.update_body(model(lines=[through]), "soil_top__part1", name="Pit")
    project = session.update_body(project, "soil_low__part1", name="Pit")
    mdpa = deck_of(project)["mdpa"].splitlines()
    assert "Begin SubModelPart Top_Pit" in mdpa and "Begin SubModelPart Low_Pit" in mdpa


def test_a_new_part_is_not_given_a_name_another_part_has():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part2", name="Part 3")
    shelf = Line(id="shelf", name="Shelf", points=[(0.0, -1.0), (5.0, -1.0)])
    project = session.add_line(project, shelf)
    assert project.soil_body_labels == {"soil_top__part4": "Top · Part 4",
                                        "soil_top__part1": "Top · Part 1",
                                        "soil_top__part2": "Top · Part 3",
                                        "soil_low": "Low"}


# ── The deck ─────────────────────────────────────────────────────────────────────


def deck_of(project: Project) -> dict:
    return writer.export_project(project)


def test_each_body_is_a_sub_model_part_named_after_its_layer_and_name():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", name="The pit")
    mdpa = deck_of(project)["mdpa"]
    assert "Begin SubModelPart Top_The_pit" in mdpa
    assert "Begin SubModelPart Top_Part_2" in mdpa
    assert "Begin SubModelPart Low" in mdpa
    assert "Begin SubModelPart Top\n" not in mdpa


def test_a_body_writes_its_own_material():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", material="grout",
                                  name="Grouted")
    deck = deck_of(project)
    assert "Top_Grouted" in deck["materials"]
    assert "Top_Part_2" in deck["materials"]


def test_a_body_with_its_own_material_is_drawn_in_its_colour():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", material="grout")
    assert project.material(project.soil_body_materials["soil_top__part1"]).id == "grout"


# ── The geometry ─────────────────────────────────────────────────────────────────


def test_each_piece_is_its_own_face_with_its_own_area():
    project = model(lines=[PIT_SIDE, FLOOR])
    with solid_model.session():
        built = solid_model.build_geometry(project)
    assert built.dim == 2
    areas = {key: built.mass[key] for key in project.soil_body_keys}
    assert sum(areas.values()) == pytest.approx(20.0 * 12.0)
    assert sorted(round(area) for key, area in areas.items() if key != "soil_low") == [10, 10, 60]


def test_a_solid_model_has_the_same_bodies_swept_across_the_domain():
    project = model(lines=[PIT_SIDE, FLOOR], dimension=3)
    with solid_model.session():
        built = solid_model.build_geometry(project)
    assert built.dim == 3
    assert {key: bool(built.volumes[key]) for key in project.soil_body_keys} == {
        key: True for key in project.soil_body_keys}
    assert sum(built.mass[key] for key in project.soil_body_keys) == pytest.approx(
        20.0 * 12.0 * 10.0)


def test_switching_the_dimension_keeps_every_body_key_and_name():
    project = model(**wall(), lines=[FLOOR])
    solid, _ = session.set_dimension(project, DimensionUpdate(dimension=3))
    assert solid.soil_body_labels == project.soil_body_labels
    section, _ = session.set_dimension(solid, DimensionUpdate(dimension=2))
    assert section.soil_body_labels == project.soil_body_labels


def test_a_closed_line_inside_a_layer_is_a_lens_with_soil_around_it():
    lens = Line(id="lens", name="Lens", points=[(2.0, -5.0), (4.0, -5.0), (4.0, -7.0), (2.0, -7.0),
                                                (2.0, -5.0)])
    project = model(lines=[lens])
    with solid_model.session():
        built = solid_model.build_geometry(project)
    areas = sorted(built.mass[key] for key in project.soil_body_keys if key != "soil_top")
    assert areas == [pytest.approx(4.0), pytest.approx(156.0)]


def test_a_mesh_size_on_a_layer_stays_when_a_line_cuts_it():
    sized = edited(model(), mesh={"element_size": 2.0, "body_sizes": {"soil_top": 0.5}})
    assert session.add_line(sized, PIT_SIDE).mesh.body_sizes == {"soil_top": 0.5}


def test_a_mesh_size_on_a_cut_layer_goes_with_the_layer():
    sized = edited(model(), mesh={"element_size": 2.0, "body_sizes": {"soil_top": 0.5}})
    cut = session.add_line(sized, PIT_SIDE)

    gone = session.remove_layer(cut, "top")

    assert gone.mesh.body_sizes == {}
    assert session.removed_sizes(cut, gone) == [
        "Removed the mesh size of soil_top (0.5): the edit took that body away. If it comes "
        "back, set its size again."]


# ── The stages and the deck together ─────────────────────────────────────────────


def staged() -> Project:
    project = model(lines=[PIT_SIDE, FLOOR])
    lift = next(key for key, _, top in project.soil_bodies() if top == 0.0
                and project.split_soil()[0].key == key)
    return edited(project, stages=[
        Stage(id="first", name="First").model_dump(),
        Stage(id="dig", name="Dig", parent="first", deactivate=[lift]).model_dump()])


def test_a_body_a_stage_switches_off_takes_its_stretch_of_the_edge_with_it():
    project = staged()
    lift = project.stages[1].deactivate[0]
    name = writer._part_names(project)[lift]
    assert f"Begin SubModelPart {name}_Left_Edge" in deck_of(project)["mdpa"]


def test_a_body_no_stage_switches_off_leaves_the_edge_whole():
    project = model(lines=[PIT_SIDE, FLOOR])
    assert "Left_Edge" in deck_of(project)["mdpa"]
    assert "Part_1_Left_Edge" not in deck_of(project)["mdpa"]


# ── A model script ───────────────────────────────────────────────────────────────


def test_a_model_script_writes_the_lines_and_the_bodies(tmp_path):
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", name="The pit")
    path = tmp_path / "model.py"
    path.write_text(script_writer.script(project, folder=tmp_path), encoding="utf-8")
    again = scripting.load_project(path)
    assert again.soil_body_labels == project.soil_body_labels
    assert again.lines == project.lines


# ── Drawn soil surfaces (issue #125) ─────────────────────────────────────────────

SQUARE = [(0.0, 0.0), (3.0, 0.0), (3.0, 3.0), (0.0, 3.0)]
ACROSS = Line(id="across", name="Across", points=[(1.0, 3.0), (1.0, 0.0)])


def surface(project: Project, outline=SQUARE, key="drawn_0", mat="sand", **fields) -> CustomPart:
    """A soil surface as Create soil surface… draws one: the outline swept along z across
    the domain (`drafts.section_prism`)."""
    recipe = drafts.section_prism(project, outline)
    return CustomPart(key=key, label=fields.pop("label", "Surface"), source="gui", recipe=recipe,
                      mat=mat, **fields)


def on_a_surface(**fields) -> Project:
    """The steps of the issue: a new project with only a drawn soil surface in it."""
    empty = Project(name="Surface", dimension=2, domain=Domain(
        x0=0.0, x1=3.0, z0=0.0, z1=1.0, y_top=3.0, y_bottom=0.0),
        materials=[material("sand"), material("grout")], layers=[])
    return edited(empty, custom_parts=[surface(empty).model_dump()], **fields)


def test_a_line_across_a_drawn_soil_surface_splits_it():
    project = on_a_surface(lines=[ACROSS.model_dump()])
    assert project.soil_body_keys == ["drawn_0__part1", "drawn_0__part2"]
    assert project.soil_body_labels == {"drawn_0__part1": "Surface · Part 1",
                                        "drawn_0__part2": "Surface · Part 2"}
    assert [(body.part, body.layer, body.id, body.mat) for body in project.bodies] == [
        ("drawn_0", None, "part1", "sand"), ("drawn_0", None, "part2", "sand")]
    assert project.cut_parts() == ["drawn_0"]
    assert "drawn_0" not in project.part_keys()
    assert "drawn_0" in project.soil_part_keys()      # the whole surface, for a condition
    assert project.idle_lines() == []


def test_a_surface_no_line_crosses_stays_one_custom_part():
    stops = Line(id="stops", name="Stops", points=[(1.0, 3.0), (1.0, 1.0)])
    project = on_a_surface(lines=[stops.model_dump()])
    assert project.soil_body_keys == [] and project.bodies == []
    assert "drawn_0" in project.part_keys()
    assert project.idle_lines() == ["stops"]
    assert session.edit_notes(on_a_surface(), project) == [
        "Line 'Stops' splits no soil: a line has to cross a soil layer or a soil surface "
        "from one edge to another."]


def test_a_part_with_no_material_or_another_shape_is_not_split():
    project = on_a_surface()
    plain = surface(project, key="drawn_1", mat=None)
    tube = CustomPart(key="drawn_2", label="Tube", source="gui", mat="sand", recipe={
        "kind": "cylinder", "center": [1.0, 1.0, 0.0], "axis": [0.0, 0.0, 1.0], "radius": 0.5})
    assert plain.section_outline() is None and tube.section_outline() is None
    assert surface(project).section_outline() == (tuple(SQUARE), 0.0, 1.0)


def test_a_soil_box_has_a_rectangle_for_its_outline():
    box = CustomPart(key="drawn_0", label="Box", source="gui", mat="sand", recipe={
        "kind": "box", "origin": [2.0, 1.0, 0.0], "size": [-2.0, 2.0, 5.0]})
    assert box.section_outline() == (((0.0, 1.0), (2.0, 1.0), (2.0, 3.0), (0.0, 3.0)), 0.0, 5.0)


def test_a_stage_that_names_the_surface_names_each_piece_once_a_line_cuts_it():
    project = on_a_surface(stages=[Stage(id="first", name="First").model_dump(),
                                   Stage(id="dig", name="Dig", parent="first",
                                         deactivate=["drawn_0"]).model_dump()])
    cut = session.add_line(project, ACROSS)
    assert cut.stages[1].deactivate == ["drawn_0__part1", "drawn_0__part2"]


def test_a_piece_of_a_surface_can_be_renamed_and_given_its_own_material():
    project = session.update_body(on_a_surface(lines=[ACROSS.model_dump()]), "drawn_0__part1",
                                  name="Core", material="grout")
    assert project.soil_body_labels["drawn_0__part1"] == "Core"
    assert project.soil_body_materials == {"drawn_0__part1": "grout", "drawn_0__part2": "sand"}
    with pytest.raises(session.UnknownPart,
                       match="drawn_0 is a whole soil surface, .*with `surface set`"):
        session.update_body(project, "drawn_0", name="Whole")


def test_a_whole_soil_volume_is_changed_with_volume():
    project = on_a_surface(lines=[ACROSS.model_dump()], dimension=3)
    with pytest.raises(session.UnknownPart,
                       match="drawn_0 is a whole soil volume, .*with `volume`"):
        session.update_body(project, "drawn_0", name="Whole")


def test_two_pieces_of_a_surface_cannot_share_a_name():
    project = on_a_surface(lines=[ACROSS.model_dump()])
    with pytest.raises(ValueError, match=(
            "in soil surface 'Surface' are both called 'Part 2': give each part of a soil "
            "surface a name of its own")):
        session.update_body(project, "drawn_0__part1", name="Part 2")


def test_a_new_material_for_the_surface_goes_to_every_piece():
    project = session.update_body(on_a_surface(lines=[ACROSS.model_dump()]), "drawn_0__part1",
                                  material="grout")
    changed = session.assign_part_material(project, "drawn_0", "grout")
    assert set(changed.soil_body_materials.values()) == {"grout"}
    back = session.assign_part_material(changed, "drawn_0", "sand")
    assert set(back.soil_body_materials.values()) == {"sand"}


def test_a_surface_cannot_be_deleted_while_a_stage_uses_a_piece_of_it():
    project = on_a_surface(lines=[ACROSS.model_dump()])
    staged = edited(project, stages=[Stage(id="first", name="First").model_dump(),
                                     Stage(id="dig", name="Dig", parent="first",
                                           deactivate=["drawn_0__part1"]).model_dump()])
    with pytest.raises(session.EditRefused, match="drawn_0__part1"):
        session.without_custom_part(staged, "drawn_0")
    gone = session.without_custom_part(project, "drawn_0")
    assert gone.bodies == [] and gone.soil_body_keys == []


def test_a_mesh_size_on_the_surface_stays_and_sizes_every_piece():
    sized = on_a_surface(mesh={"element_size": 1.0, "body_sizes": {"drawn_0": 0.25}})
    cut = session.add_line(sized, ACROSS)
    assert cut.mesh.body_sizes == {"drawn_0": 0.25}
    assert cut.expand_body_keys(["drawn_0"]) == ["drawn_0__part1", "drawn_0__part2"]


def test_each_piece_of_a_surface_is_a_sub_model_part_with_its_material():
    project = session.update_body(on_a_surface(lines=[ACROSS.model_dump()]), "drawn_0__part2",
                                  material="grout")
    deck = deck_of(project)
    assert "Begin SubModelPart Surface_Part_1" in deck["mdpa"]
    assert "Begin SubModelPart Surface_Part_2" in deck["mdpa"]
    assert "Begin SubModelPart Surface\n" not in deck["mdpa"]
    assert "Surface_Part_1" in deck["materials"] and "Surface_Part_2" in deck["materials"]


def test_each_piece_of_a_surface_is_its_own_face():
    project = on_a_surface(lines=[ACROSS.model_dump()])
    with solid_model.session():
        built = solid_model.build_geometry(project)
    assert built.dim == 2
    assert built.mass["drawn_0__part1"] == pytest.approx(3.0)
    assert built.mass["drawn_0__part2"] == pytest.approx(6.0)
    assert not built.volumes.get("drawn_0")


def test_a_solid_model_sweeps_each_piece_across_the_surface():
    project = on_a_surface(lines=[ACROSS.model_dump()], dimension=3)
    with solid_model.session():
        built = solid_model.build_geometry(project)
    assert built.dim == 3
    assert built.mass["drawn_0__part1"] == pytest.approx(3.0)
    assert built.mass["drawn_0__part2"] == pytest.approx(6.0)


def test_a_surface_on_the_layers_is_split_beside_them():
    """An embankment on the ground: the line cuts the layer and the surface, each into its
    own pieces."""
    ground = model()
    bank = surface(ground, outline=[(2.0, 0.0), (8.0, 0.0), (6.0, 2.0), (4.0, 2.0)])
    line = Line(id="l", name="L", points=[(5.0, 3.0), (5.0, -4.0)])
    project = edited(ground, custom_parts=[bank.model_dump()], lines=[line.model_dump()])
    assert project.soil_body_keys == ["soil_top__part1", "soil_top__part2", "soil_low",
                                      "drawn_0__part1", "drawn_0__part2"]


def test_a_saved_surface_and_its_pieces_read_back_the_same(tmp_path):
    project = session.update_body(on_a_surface(lines=[ACROSS.model_dump()]), "drawn_0__part1",
                                  name="Core")
    saved = project.model_dump(mode="json")
    assert "layer" not in saved["bodies"][0]
    again = Project.model_validate(saved)
    assert again.soil_body_labels == project.soil_body_labels


def test_a_record_needs_a_layer_or_a_part():
    with pytest.raises(ValidationError, match="either a layer or a part"):
        SoilBody(id="p", name="P", point=(0.0, 0.0))
    with pytest.raises(ValidationError, match="either a layer or a part"):
        SoilBody(id="p", name="P", layer="top", part="drawn_0", point=(0.0, 0.0))


# ── Soil names in the explorer are the deck's (PR #133 review) ───────────────────


def test_a_second_layer_of_one_name_is_numbered_as_the_deck_numbers_it():
    project = session.add_layer(model(layers=[]), "a", "sand", name="Embankment", bottom=-4.0)
    project = session.add_layer(project, "b", "sand", name="Embankment", bottom=-8.0)
    assert [layer.name for layer in project.layers] == ["Embankment", "Embankment_2"]
    names = writer._part_names(project)
    assert (names["soil_a"], names["soil_b"]) == ("Embankment", "Embankment_2")


def test_a_layer_renamed_in_the_soil_layers_window_to_a_name_in_use_is_numbered():
    """The window sends every layer: the one that kept its name keeps it, whatever its
    place in the stack."""
    before = model()
    layers = [layer.model_copy(update={"name": "Low"}) if layer.id == "top" else layer
              for layer in before.layers]
    project = session.replace_layers(before, LayersUpdate(layers=layers))
    assert [layer.name for layer in project.layers] == ["Low_2", "Low"]
    assert session.edit_notes(before, project) == [
        "Named the soil layer 'Low_2', because 'Low' is already in use."]


def test_a_soil_surface_of_a_name_in_use_is_numbered_in_any_case():
    project = on_a_surface()
    second = surface(project, outline=[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0)], key="drawn_1",
                     label="surface")
    payload = project.model_dump()
    payload["custom_parts"].append(second.model_dump())
    again = session.replace_layers(project, LayersUpdate(
        layers=project.layers, custom_parts=[CustomPart.model_validate(part)
                                             for part in payload["custom_parts"]]))
    assert [part.label for part in again.custom_parts] == ["Surface", "surface_2"]
    assert session.edit_notes(project, again) == [
        "Named the soil surface 'surface_2', because 'surface' is already in use."]


def test_an_edit_leaves_the_names_it_did_not_touch():
    """A file written before this rule may hold two layers of one name; an edit elsewhere
    renames neither, and the deck still tells them apart."""
    twins = model(layers=[SoilLayer(id="top", name="Sand", mat="sand", top=0.0, bottom=-4.0),
                          SoilLayer(id="low", name="Sand", mat="sand", top=-4.0, bottom=-12.0)])
    project = session.add_line(twins, PIT_SIDE)
    assert [layer.name for layer in project.layers] == ["Sand", "Sand"]
    assert session.edit_notes(twins, project) == []


def test_a_name_typed_with_a_number_of_its_own_gets_no_note():
    before = model()
    project = session.update_layer(before, "low", name="Top_3")
    assert project.layers[1].name == "Top_3"
    assert session.edit_notes(before, project) == []


# ── One part deleted on its own ──────────────────────────────────────────────────


def test_one_part_of_a_cut_layer_can_be_deleted_and_leaves_a_void():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    assert project.soil_body_keys == ["soil_top__part2", "soil_low"]
    assert "soil_top__part1" not in project.part_keys()
    assert [(body.id, body.removed) for body in project.bodies] == [
        ("part1", True), ("part2", False)]
    with solid_model.session():
        built = solid_model.build_geometry(project)
    assert sum(built.mass[key] for key in project.soil_body_keys) == pytest.approx(
        20.0 * 12.0 - 5.0 * 4.0)
    assert "Top_Part_1" not in deck_of(project)["mdpa"]


def test_a_deleted_part_stays_deleted_after_a_save_and_another_line():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    again = Project.model_validate(project.model_dump(mode="json"))
    assert again.soil_body_keys == project.soil_body_keys
    deeper = Line(id="deep", name="Deep", points=[(12.0, 0.0), (12.0, -4.0)])
    after = session.add_line(again, deeper)
    assert "soil_top__part1" not in after.soil_body_keys
    assert len([key for key in after.soil_body_keys if key.startswith("soil_top__")]) == 2


def test_a_file_without_a_deleted_part_does_not_say_removed():
    assert all("removed" not in body for body in model(lines=[PIT_SIDE]).model_dump()["bodies"])


def test_deleting_a_part_takes_it_out_of_the_stages():
    project = edited(model(stages=[Stage(id="s", name="S", deactivate=["soil_top"])]),
                     lines=[PIT_SIDE.model_dump()])
    project = session.remove_body(project, "soil_top__part2")
    assert project.stages[0].deactivate == ["soil_top__part1"]


def test_the_last_part_of_a_layer_cannot_be_deleted_on_its_own():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    with pytest.raises(session.EditRefused, match="last part of soil_top"):
        session.remove_body(project, "soil_top__part2")


def test_a_deleted_part_or_a_whole_layer_is_not_a_part_to_delete():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    with pytest.raises(session.UnknownPart, match="no soil body"):
        session.remove_body(project, "soil_top__part1")
    with pytest.raises(session.UnknownPart, match="whole layer"):
        session.remove_body(project, "soil_low")


def test_one_part_of_a_cut_soil_surface_can_be_deleted():
    project = session.remove_body(on_a_surface(lines=[ACROSS.model_dump()]), "drawn_0__part1")
    assert project.soil_body_keys == ["drawn_0__part2"]
    assert project.cut_parts() == ["drawn_0"]
    assert "drawn_0" not in project.part_keys()


def soil_area(project: Project) -> dict[str, float]:
    return {piece.key: piece.piece.area for piece in project.split_soil()}


def dike_with_a_pile() -> Project:
    """A triangle of soil with a sheet pile under its top, over its whole height."""
    recipe = {"kind": "polygon_extrude", "extrusion": [0.0, 0.0, 1.0],
              "vertices": [[0.0, 0.0, 0.0], [18.0, 0.0, 0.0], [14.0, 6.0, 0.0]]}
    domain = Domain(x0=0.0, x1=18.0, z0=0.0, z1=1.0, y_top=6.0, y_bottom=0.0)
    part = CustomPart(key="drawn_0", label="Dike", source="gui", mat="sand", recipe=recipe)
    return Project(name="Dike", dimension=2, domain=domain, materials=[material("sand")],
                   layers=[], custom_parts=[part], **wall(points=((14.0, 6.0), (14.0, 0.0))))


@pytest.mark.parametrize("remove", [
    lambda project: session.remove_structure(project, "pile"),
    lambda project: session.remove_object(project, "beam", "pile"),
    lambda project: session.replace_structures(project, StructuresUpdate(loads=[], beams=[])),
])
def test_a_deleted_part_stays_deleted_when_the_sheet_pile_beside_it_goes(remove):
    before = session.remove_body(dike_with_a_pile(), "drawn_0__part2")
    assert soil_area(before) == {"drawn_0__part1": pytest.approx(42.0)}
    project = remove(before)
    assert project.beams == []
    assert soil_area(project) == {"drawn_0__part1": pytest.approx(42.0)}
    again = Project.model_validate(project.model_dump(mode="json"))
    assert again == project
    with solid_model.session():
        built = solid_model.build_geometry(again)
    assert built.mass["drawn_0__part1"] == pytest.approx(42.0)


def test_a_deleted_part_of_a_layer_stays_deleted_when_its_line_goes():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    project = session.remove_line(project, "pit_side")
    assert soil_area(project) == {"soil_top__part2": pytest.approx(60.0),
                                  "soil_low": pytest.approx(160.0)}


def test_a_stage_keeps_the_part_that_stays_when_the_line_beside_a_deleted_one_goes():
    project = edited(model(stages=[Stage(id="s", name="S", deactivate=["soil_top"])]),
                     lines=[PIT_SIDE.model_dump()])
    project = session.remove_body(project, "soil_top__part1")
    assert session.deletion(project, "line", "pit_side")["losses"] == []
    project = session.remove_line(project, "pit_side")
    assert project.stages[0].deactivate == ["soil_top__part2"]


def test_deleting_a_line_beside_a_deleted_part_does_not_take_the_next_part_too():
    """Three parts, the left one deleted: without its line it must not join the middle."""
    other = Line(id="other", name="Other", points=[(12.0, 0.0), (12.0, -4.0)])
    project = session.remove_body(model(lines=[PIT_SIDE, other]), "soil_top__part1")
    project = session.remove_line(project, "pit_side")
    assert sum(soil_area(project).values()) == pytest.approx(15.0 * 4.0 + 160.0)
    assert len(project.soil_body_keys) == 3
    project = session.remove_line(project, "other")
    assert sum(soil_area(project).values()) == pytest.approx(15.0 * 4.0 + 160.0)
    assert len(project.soil_body_keys) == 2


def test_two_deleted_parts_stay_deleted_when_the_line_between_them_goes():
    other = Line(id="other", name="Other", points=[(12.0, 0.0), (12.0, -4.0)])
    project = model(lines=[PIT_SIDE, other])
    for key in ("soil_top__part1", "soil_top__part2"):
        project = session.remove_body(project, key)
    for line in ("pit_side", "other"):
        project = session.remove_line(project, line)
        assert soil_area(project)["soil_top__part3"] == pytest.approx(8.0 * 4.0)
        assert len(project.soil_body_keys) == 2


def test_a_deleted_part_around_another_keeps_the_soil_inside_it():
    ring = Line(id="ring", name="Ring", points=[(4.0, -1.0), (8.0, -1.0), (8.0, -3.0),
                                                (4.0, -3.0), (4.0, -1.0)])
    edge = Line(id="edge", name="Edge", points=[(12.0, 0.0), (12.0, -4.0)])
    project = model(lines=[ring, edge])
    around = next(piece.key for piece in project.split_soil() if piece.piece.holes)
    project = session.remove_body(project, around)
    for line in ("edge", "ring"):
        project = session.remove_line(project, line)
        areas = sorted(soil_area(project).values())
        assert areas == [pytest.approx(8.0), pytest.approx(32.0), pytest.approx(160.0)]


def test_a_line_through_a_deleted_part_brings_no_soil_back():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    project = session.remove_line(project, "pit_side")
    project = session.add_line(project, FLOOR)
    assert soil_area(project)["soil_top__part2"] == pytest.approx(60.0)
    assert project.idle_lines() == ["floor"]


def test_a_deleted_part_follows_its_line_and_stays_when_the_line_no_longer_cuts():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    moved = session.update_line(project, "pit_side", points=[(7.0, 0.0), (7.0, -4.0)])
    assert soil_area(moved)["soil_top__part2"] == pytest.approx(13.0 * 4.0)
    short = session.update_line(moved, "pit_side", points=[(7.0, 0.0), (7.0, -2.0)])
    assert soil_area(short)["soil_top__part2"] == pytest.approx(13.0 * 4.0)


def test_the_last_part_beside_a_deleted_one_goes_with_its_layer():
    project = session.remove_body(model(lines=[PIT_SIDE]), "soil_top__part1")
    project = session.remove_line(project, "pit_side")
    with pytest.raises(session.EditRefused, match="delete the whole layer"):
        session.remove_body(project, "soil_top__part2")
    assert session.remove_layer(project, "top").bodies == []


def test_a_part_that_is_not_deleted_takes_no_outline():
    with pytest.raises(ValidationError, match="only a removed one takes"):
        SoilBody(id="p", name="P", layer="top", point=(1.0, -1.0),
                 outline=[(0.0, 0.0), (5.0, 0.0), (5.0, -4.0)])


def test_a_part_with_its_given_name_says_its_layer_and_a_renamed_one_its_name_alone():
    project = session.update_body(model(lines=[PIT_SIDE]), "soil_top__part1", name="Clay")
    project = session.update_layer(project, "top", name="Sand")
    assert project.soil_body_labels == {"soil_top__part1": "Clay",
                                        "soil_top__part2": "Sand · Part 2",
                                        "soil_low": "Low"}
