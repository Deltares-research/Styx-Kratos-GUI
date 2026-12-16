"""`core.model.drafts`: what a new record starts as, the way the GUI starts it.

The command line adds layers, materials and soil volumes without the GUI's
dialogs, so what those dialogs fill in for a new one has to exist in Python as well. The
numbers are the GUI's own -- `frontend/js/property-sets.js` and `material-library.js` --
and `tests/test_draft_parity.py` holds the two to one document.
"""

from __future__ import annotations


import pytest

from core import session
from core.model import drafts, soil_models, units
from core.model.schemas import (SOIL_LAW_PAIRS, Anchor, AnchorSection, Beam, BeamSection,
                                DimensionUpdate, Interface, InterfaceSection, LineLoad,
                                Material, Member, NormalLoad, Panel, PanelSection, PointLoad,
                                SpaceAnchor, SurfaceLoad)
from core.model.templates import blank_project, seed_project
from tests.models.excavation import excavation_project


def test_a_new_soil_takes_the_linear_elastic_law_of_the_dimension():
    for dimension in (2, 3):
        law = drafts.SOIL_LAWS[dimension]
        assert SOIL_LAW_PAIRS[law][0] == dimension


def test_a_new_soil_is_the_blank_one_the_gui_s_create_soil_makes():
    """`App.MaterialSets.blankSoil`: drained, saturated below the phreatic level, its
    stiffness and weight left for the user to type."""
    project = blank_project()

    material, notes = drafts.soil(project, "sand")

    assert isinstance(material, Material)
    assert material.constitutive_law == drafts.SOIL_LAWS[2]
    assert material.variables == soil_models.blank_si()
    assert (material.id, material.name, material.color) == (
        "sand", "sand", soil_models.PALETTE[0])
    assert notes == []


def test_every_soil_added_takes_a_colour_no_other_soil_has():
    """#107, as the material window does it (`App.SoilModels.freshColor`): a preset its
    own colour while it is free, and every soil after another free one."""
    project = blank_project()
    colours = []
    for id, preset in (("a", None), ("b", None), ("c", "clay_shallow"), ("d", "clay_shallow"),
                        ("e", "sand")):
        material, _ = drafts.soil(project, id, preset=preset)
        project = session.add_material(project, material)
        colours.append(material.color)

    # The palette's first two; shallow clay's own is the second, so taken; Sand's own,
    # free.
    assert colours == ["#d8c48a", "#8fa86b", "#6f8fa8", "#c4785a", "#e3cf8b"]
    given, _ = drafts.soil(project, "f", color="#123456")
    assert given.color == "#123456"


def test_a_preset_in_a_kn_project_is_stated_in_kn():
    project = blank_project().model_copy(update={"unit_system": "kN"})

    material, _ = drafts.soil(project, "sand", preset="sand")

    expected, _ = units.convert_variables(drafts.preset("sand")["variables"], "SI", "kN")
    assert {name: material.variables[name] for name in expected} == expected
    assert material.variables["YOUNG_MODULUS"] == pytest.approx(
        drafts.preset("sand")["variables"]["YOUNG_MODULUS"] / 1000)


def test_a_soil_can_start_from_a_library_preset():
    material, _ = drafts.soil(blank_project(), "clay", preset="clay_shallow")

    preset = drafts.preset("clay_shallow")
    assert material.name == preset["name"]
    assert material.color == preset["color"]
    assert {name: material.variables[name] for name in preset["variables"]} ==         preset["variables"]
    assert material.constitutive_law == soil_models.law(preset["model"], 2)
    assert all(name in material.variables for name in
               soil_models.required(material.constitutive_law, material.variables)), \
        "ready to run"
    assert (material.r_inter, material.interface_permeability) == (0.5, "Impermeable")


def test_an_unknown_preset_says_which_there_are():
    with pytest.raises(drafts.DraftError, match="embankment, clay_shallow, .*, bedrock"):
        drafts.soil(blank_project(), "clay", preset="m9")


def test_the_library_is_the_d_geo_suite_soils_in_si():
    assert [p["name"] for p in drafts.LIBRARY] == [
        "Embankment", "Clay, shallow", "Clay, deep", "Organic clay",
        "Peat, shallow", "Peat, deep", "Clay with silt", "Sand with clay", "Sand",
        "Sand, permeable", "Sand, less permeable", "Bedrock"]
    assert drafts.preset("bedrock")["variables"]["YOUNG_MODULUS"] == 2.0e9
    sand = drafts.preset("sand")["variables"]
    assert sand["DENSITY_SOLID"] * 9.81 == pytest.approx(20_000)
    assert (sand["YOUNG_MODULUS"], sand["GEO_COHESION"], sand["GEO_FRICTION_ANGLE"]) == \
        (3.0e7, 1000, 30)
    assert sand["PERMEABILITY_XX"] == pytest.approx(30 * drafts.PER_M_PER_DAY)


def test_every_library_soil_can_carry_a_model_and_has_what_it_needs():
    """One Poisson's ratio, no unit weight under 11 kN/m3, and a drainage type and
    interface that follow from k."""
    for entry in drafts.LIBRARY:
        variables = entry["variables"]
        assert variables["POISSON_RATIO"] == drafts.LIBRARY_POISSON_RATIO
        assert variables["DENSITY_SOLID"] * 9.81 >= 11_000 - 1e-9, entry["name"]
        if entry["model"] == soil_models.MOHR_COULOMB:
            coupled = variables["PERMEABILITY_XX"] <= drafts.COUPLED_UP_TO * drafts.PER_M_PER_DAY * (1 + 1e-12)
            assert variables["GEO_DRAINAGE_TYPE"] == (
                "FULLY_COUPLED" if coupled else "CONSTANT_PW_FIELD"), entry["name"]
            assert entry["interface_permeability"] == (
                "Impermeable" if coupled else "Neutral"), entry["name"]
            assert variables["GEO_COHESION"] >= 1000, entry["name"]
        for model in soil_models.MODELS:
            material, _ = drafts.soil(blank_project(), "x", preset=entry["id"], model=model)
            assert material.constitutive_law == soil_models.law(model, 2)
            assert soil_models.missing(material.constitutive_law, material.variables) == [], \
                f"{entry['name']} as {model}"


def test_a_new_layer_goes_below_the_last_one():
    project = seed_project()

    layer = drafts.layer(project, "L3", "m1", thickness=5.0)

    assert layer.top == project.layers[-1].bottom
    assert layer.bottom == layer.top - 5.0
    assert layer.name == "L3"


def test_the_first_layer_starts_at_the_top_of_the_domain():
    project = blank_project()

    layer = drafts.layer(project, "L1", "m1", bottom=-6.0)

    assert (layer.top, layer.bottom) == (project.domain.y_top, -6.0)


def test_the_first_layer_of_a_raised_domain_starts_at_its_top():
    project = blank_project()
    project = project.model_copy(update={"domain": project.domain.model_copy(
        update={"y_top": 10.0, "y_bottom": 0.0})})

    layer = drafts.layer(project, "L1", "m1")

    assert (layer.top, layer.bottom) == (10.0, 5.0)


def test_a_section_outline_is_swept_across_the_whole_model():
    """`soil-volume-dialog.js` `prismFor`: a 2D body is an outline in the x-y plane,
    swept along z across the domain, so every section plane cuts it."""
    project = blank_project()
    domain = project.domain

    recipe = drafts.section_prism(project, [(0, 0), (3, 2), (6, 0)])

    assert recipe["kind"] == "polygon_extrude"
    assert recipe["vertices"] == [[0, 0, domain.z0], [3, 2, domain.z0], [6, 0, domain.z0]]
    assert recipe["extrusion"] == [0, 0, domain.z1 - domain.z0]


def test_a_free_id_is_the_first_number_not_taken():
    assert drafts.free_id(["L1", "L2", "L4"], "L") == "L3"
    assert drafts.free_id([], "L") == "L1"


# ── Structures: what beams.js, anchors.js, interfaces.js, loads.js and
#    normal-loads.js start a new one as ─────────────────────────────────────────

def _plane_strain():
    project, _ = session.set_dimension(seed_project(), DimensionUpdate(dimension=2))
    return project


def test_a_new_beam_section_is_an_az26_profile_per_metre_run():
    section = drafts.section(blank_project(), "beam", "az26")

    assert isinstance(section, BeamSection)
    assert (section.id, section.name, section.spacing) == ("az26", "Sheet pile section", 1.0)
    assert section.constitutive_law == "TimoshenkoBeamElasticConstitutiveLaw"
    assert section.variables == drafts.SECTION_DEFAULTS_SI["beam"]["variables"]


def test_a_new_tendon_states_its_working_limit_in_the_project_s_force_unit():
    project = blank_project().model_copy(update={"unit_system": "kN"})

    tendon = drafts.section(project, "anchor", "tendon")

    assert isinstance(tendon, AnchorSection)
    assert (tendon.spacing, tendon.tension_limit, tendon.compression_limit) == (2.5, 900.0, None)
    assert tendon.variables["DENSITY"] == pytest.approx(7.85)


def test_a_new_interface_section_takes_the_soil_each_stretch_runs_against():
    project = seed_project()

    contact = drafts.section(project, "interface", "contact")

    assert isinstance(contact, InterfaceSection)
    assert contact.material is None
    # Each soil's own Rinter, and stiffnesses of G and 10 G: the contact a model
    # script gets from `InterfaceSection` alone.
    assert (contact.r_inter, contact.virtual_thickness) == (None, 1.0)
    written = InterfaceSection(id="contact", name="Interface")
    assert (contact.r_inter, contact.virtual_thickness) == \
        (written.r_inter, written.virtual_thickness)


def test_a_new_wall_section_is_a_shell_of_forty_centimetres():
    section = drafts.section(blank_project(), "panel", "wall")

    assert isinstance(section, PanelSection)
    assert section.variables["THICKNESS"] == 0.4


def test_a_section_kind_that_is_not_there_says_which_there_are():
    with pytest.raises(drafts.DraftError, match="beam, panel, anchor, interface"):
        drafts.section(blank_project(), "strut", "s1")


def test_a_new_sheet_pile_runs_down_the_middle_to_half_the_depth():
    project = _plane_strain()
    d = project.domain

    pile = drafts.sheet_pile(project)

    assert isinstance(pile, Beam)
    assert pile.points == [(12.5, d.y_top), (12.5, -12.5)]
    assert (pile.id, pile.name, pile.section) == ("beam_1", "Sheet pile 1", "beamsection_1")


def test_a_sheet_pile_takes_the_first_profile_there_is():
    project = excavation_project(staged=False)

    pile = drafts.sheet_pile(project, [(20, 0), (20, -6)])

    assert (pile.section, pile.id) == ("sheetpile", "beam_1")


def test_a_sheet_pile_outside_the_model_or_in_3d_is_refused():
    with pytest.raises(drafts.DraftError, match="inside the model domain"):
        drafts.sheet_pile(_plane_strain(), [(12, 0), (12, -40)])
    with pytest.raises(drafts.DraftError, match="2D section object"):
        drafts.sheet_pile(seed_project())
    with pytest.raises(drafts.DraftError, match="same point twice"):
        drafts.sheet_pile(_plane_strain(), [(12, 0), (12, 0)])
    with pytest.raises(drafts.DraftError, match="part of it has to be in the soil"):
        drafts.sheet_pile(_plane_strain(), [(12, 5), (12, 0)])


def test_a_sheet_pile_may_stand_out_above_the_ground():
    pile = drafts.sheet_pile(_plane_strain(), [(12, 5), (12, -7.5)])

    assert pile.points == [(12, 5), (12, -7.5)]


def test_a_point_load_above_the_ground_snaps_onto_a_pile_or_is_refused():
    project = _plane_strain()
    pile = drafts.sheet_pile(project, [(12, 5), (12, -7.5)])
    project = project.model_copy(update={
        "beams": [pile], "beam_sections": [drafts.section_for(project, pile)]})

    load = drafts.point_load(project, (12.4, 4.8))

    assert (load.x, load.y) == (12, 4.8)
    with pytest.raises(drafts.DraftError, match="or be on a sheet pile"):
        drafts.point_load(project, (20, 5))


def test_a_strut_may_hang_from_a_pile_above_the_ground():
    project = _plane_strain()
    pile = drafts.sheet_pile(project, [(12, 5), (12, -7.5)])
    project = project.model_copy(update={
        "beams": [pile], "beam_sections": [drafts.section_for(project, pile)]})

    strut = drafts.anchor(project, (12.3, 4), (16, 4), tail_end="fixed")

    assert (strut.head, strut.tail, strut.tail_end) == ((12, 4), (16, 4), "fixed")
    with pytest.raises(drafts.DraftError, match="make the tail end fixed"):
        drafts.anchor(project, (12, 4), (16, -40), tail_end="free")
    # A free tail is a node of the soil mesh, but it may be drawn where there is no soil
    # yet; the export says so if there is still none there.
    tie = drafts.anchor(project, (12.3, 4), (16, 4))
    assert (tie.tail, tie.tail_end) == ((16, 4), "free")


def test_an_anchor_end_outside_the_model_starts_fixed_and_says_so():
    project = _plane_strain()
    outside = project.domain.x0 - 4

    tie = drafts.anchor(project, (5, 3), (outside, 1))
    both = drafts.anchor(project, (outside, 3), (outside, 1))

    assert (tie.head_end, tie.tail_end, tie.tail) == ("free", "fixed", (outside, 1))
    assert drafts.anchor_outside_note(project, tie) == (
        "The tail of anchor anchor_1 is outside the model, so it is fixed (held in place).")
    assert (both.head_end, both.tail_end) == ("fixed", "fixed")
    assert "head and tail" in (drafts.anchor_outside_note(project, both) or "")
    assert drafts.anchor_outside_note(project, drafts.anchor(project, (5, 3), (9, 1))) is None
    with pytest.raises(drafts.DraftError, match="A free head must stay inside"):
        drafts.anchor(project, (outside, 3), (5, 1), head_end="free")


def test_a_new_anchor_has_a_free_tail_unless_told_otherwise():
    project = _plane_strain()
    pile = drafts.sheet_pile(project, [(12, 0), (12, -14)])
    project = project.model_copy(update={
        "beams": [pile], "beam_sections": [drafts.section_for(project, pile)]})

    assert drafts.anchor(project).tail_end == "free"
    assert drafts.anchor(project, tail_end="fixed").tail_end == "fixed"
    with pytest.raises(drafts.DraftError, match="free or fixed"):
        drafts.anchor(project, tail_end="loose")


def test_an_anchor_saved_without_a_tail_end_keeps_its_fixed_tail():
    """A project saved before the choice existed gives the same results as before."""
    from core.model.schemas import Anchor

    old = Anchor.model_validate({"id": "a", "name": "A", "section": "s",
                                 "head": [0, 0], "tail": [1, -1]})

    assert old.tail_end == "fixed"


def test_a_drawn_part_that_is_soil_is_soil_for_the_anchor_warning():
    """A project whose only soil is a drawn part is not the empty site: an anchor in it
    is not warned about, with the part's material or with none yet (issue #197). A part
    that is plain geometry is no soil."""
    from core.model.schemas import CustomPart

    blank = blank_project()
    tie = drafts.anchor(blank, (5, -2), (10, -5), tail_end="free")
    fill = CustomPart(key="fill", label="Fill", source="gui", mat="clay")
    unmade = CustomPart(key="fill", label="Fill", source="gui", soil=True)
    plain = CustomPart(key="fill", label="Fill", source="gui")
    drawn, waiting, shape = (blank.model_copy(update={"custom_parts": [part]})
                             for part in (fill, unmade, plain))

    assert drawn.has_soil() and waiting.has_soil() and not shape.has_soil()
    assert drafts.anchor_soil_warning(drawn, tie) is None
    assert drafts.anchor_soil_warning(waiting, tie) is None
    assert "no soil yet" in drafts.anchor_soil_warning(shape, tie)


def test_a_new_wall_is_swept_from_the_ground_to_half_the_depth():
    project = seed_project()

    wall = drafts.wall(project)

    assert isinstance(wall, Panel)
    assert wall.footprint == [(12.5, 6.25), (12.5, 18.75)]
    assert (wall.y_top, wall.y_toe) == (0.0, -12.5)
    assert (wall.id, wall.name, wall.section) == ("panel_1", "Wall 1", "panelsection_1")


def test_a_new_member_stands_vertical_in_the_middle_of_the_site():
    member = drafts.member(seed_project())

    assert isinstance(member, Member)
    assert member.points == [(12.5, 0.0, 12.5), (12.5, -12.5, 12.5)]
    assert (member.id, member.section) == ("member_1", "beamsection_1")


def test_a_new_anchor_rakes_back_from_a_quarter_down_the_pile():
    """anchors.js `draft`: 8 m back and 6 m down, into the longer side of the domain, with
    the tail on whole metres."""
    project = excavation_project(staged=False)

    anchor = drafts.anchor(project)

    assert isinstance(anchor, Anchor)
    assert anchor.head == (6.0, -3.0)
    assert anchor.tail == (14.0, -9.0)
    assert (anchor.id, anchor.section) == ("anchor_1", "strand")


def test_an_anchor_head_near_a_pile_is_snapped_onto_it():
    anchor = drafts.anchor(excavation_project(staged=False), head=(6.4, -2.0),
                           tail=(20.0, -8.0))

    assert anchor.head == (6.0, -2.0)
    assert anchor.tail == (20.0, -8.0)


def test_an_anchor_head_given_alone_takes_the_usual_rake():
    anchor = drafts.anchor(excavation_project(staged=False), head=(6.0, -2.0))

    assert anchor.tail == (14.0, -8.0)


def test_a_new_anchor_tail_is_on_whole_metres_below_a_head_that_is_not():
    anchor = drafts.anchor(excavation_project(staged=False), head=(6.0, -2.75))

    assert anchor.tail == (14.0, -9.0)


def test_a_fixed_anchor_head_is_not_snapped_and_may_be_in_the_air():
    project = excavation_project(staged=False)
    top = project.extent().y_top

    near = drafts.anchor(project, head=(6.4, -2.0), tail=(20.0, -8.0), head_end="fixed")
    high = drafts.anchor(project, head=(20.0, top + 1.0), tail=(25.0, -8.0),
                         head_end="fixed")

    assert (near.head, near.head_end) == ((6.4, -2.0), "fixed")
    assert not project.anchor_on_structure(near)
    assert high.head == (20.0, top + 1.0)
    with pytest.raises(drafts.DraftError, match="head end is free or fixed"):
        drafts.anchor(project, head_end="loose")


def test_an_anchor_saved_without_a_head_end_keeps_its_free_head():
    old = Anchor.model_validate({"id": "a", "name": "A", "section": "s",
                                 "head": [6.0, -2.0], "tail": [14.0, -8.0]})

    assert (old.head_end, old.tail_end) == ("free", "fixed")



def test_an_anchor_head_far_from_any_pile_stays_in_the_soil():
    """An anchor needs no structure: a head further than a metre from a pile is a node
    of the soil mesh, where it was put."""
    project = excavation_project(staged=False)

    anchor = drafts.anchor(project, head=(10.0, -2.0), tail=(20, -8))

    assert anchor.head == (10.0, -2.0)
    assert not project.anchor_on_structure(anchor)


def test_an_anchor_with_no_pile_starts_in_the_middle_of_the_soil():
    project = _plane_strain()
    d = project.domain

    anchor = drafts.anchor(project)

    assert anchor.head == ((d.x0 + d.x1) / 2, d.y_top - 2.0)
    assert anchor.tail[1] < anchor.head[1], "it rakes down"
    assert anchor.tail_end == "free"


def test_an_anchor_head_on_no_structure_may_be_where_there_is_no_soil_yet():
    project = _plane_strain()
    top = project.extent().y_top

    anchor = drafts.anchor(project, head=(20.0, top + 1.0), tail=(25.0, top + 2.0))

    assert anchor.head == (20.0, top + 1.0)
    assert (anchor.head_end, anchor.tail_end) == ("free", "free")


def test_a_3d_anchor_hangs_from_a_wall():
    project = seed_project()
    wall = drafts.wall(project)
    project = project.model_copy(update={"beams": [wall],
                                         "panel_sections": [drafts.section(project, "panel",
                                                                           wall.section)]})

    anchor = drafts.anchor(project)

    assert isinstance(anchor, SpaceAnchor)
    assert anchor.head == (12.5, -3.125, 12.5)


def test_a_new_interface_follows_the_first_live_pile_on_both_sides():
    interface = drafts.interface(excavation_project(staged=False))

    assert isinstance(interface, Interface)
    assert (interface.structure, interface.points, interface.side) == ("sheetpile", None, "both")
    assert (interface.id, interface.section) == ("interface_1", "contact")


def test_with_no_pile_a_new_interface_is_a_free_line_detaching_its_left():
    interface = drafts.interface(_plane_strain())

    assert interface.structure is None
    assert interface.points == [(12.5, 0.0), (12.5, -12.5)]
    assert (interface.side, interface.section) == ("left", "interfacesection_1")


def test_a_new_normal_load_is_a_uniform_zero_pressure_down_the_middle():
    load = drafts.normal_load(_plane_strain())

    assert isinstance(load, NormalLoad)
    assert load.points == [(12.5, 0.0), (12.5, -12.5)]
    assert (load.fluid_pressure_type, load.pressure) == ("Uniform", 0.0)
    assert (load.id, load.name) == ("normalload_1", "Normal load 1")


def test_new_point_and_line_loads_are_nought_and_surface_loads_twenty_kilonewtons_down():
    project = _plane_strain()

    point = drafts.point_load(project, (5.0, 0.0))
    line = drafts.line_load(project, (2.0, 8.0))
    surface = drafts.surface_load(seed_project().model_copy(update={"unit_system": "kN"}))

    assert isinstance(point, PointLoad) and point.components == (0, 0)
    assert isinstance(line, LineLoad) and (line.x0, line.x1, line.y) == (2.0, 8.0, 0.0)
    assert line.components == (0, 0)
    assert isinstance(surface, SurfaceLoad) and surface.components == (0, -20.0, 0)
    assert (point.id, line.id) == ("load_1", "load_1")
    assert (point.name, line.name) == ("PointLoad_1", "LineLoad_1")


def test_a_load_of_the_other_dimension_is_refused():
    with pytest.raises(drafts.DraftError, match="2D point load"):
        drafts.point_load(seed_project(), (5.0, 0.0))
    with pytest.raises(drafts.DraftError, match="3D model domain"):
        drafts.surface_load(_plane_strain())


def test_a_structure_brings_its_default_section_when_its_library_lacks_it():
    project = _plane_strain()
    pile = drafts.sheet_pile(project)

    section = drafts.section_for(project, pile)

    assert isinstance(section, BeamSection) and section.id == "beamsection_1"
    assert drafts.section_for(excavation_project(staged=False),
                              drafts.sheet_pile(excavation_project(staged=False))) is None


def test_a_load_draft_uses_the_first_available_number_without_reusing_an_existing_id():
    project = blank_project()
    first = drafts.point_load(project, id="load_1")
    third = drafts.point_load(project, id="load_3")
    project = project.model_copy(update={"dimension": 2, "loads": [first, third]})

    made = drafts.point_load(project)

    assert made.id == "load_2"
    assert made.name == "PointLoad_2"
    assert [load.id for load in project.loads] == ["load_1", "load_3"]


@pytest.mark.parametrize("kind, coordinates, dimension", [
    ("sheet_pile", [(5, 0)], 2),
    ("wall", [(5, 0)], 3),
    ("member", [(5, 0, 0)], 3),
])
def test_a_structure_draft_needs_a_line_not_a_single_click(kind, coordinates, dimension):
    project = blank_project().model_copy(update={"dimension": dimension})

    with pytest.raises(drafts.DraftError, match="at least two points"):
        getattr(drafts, kind)(project, coordinates)


@pytest.mark.parametrize("kind", ["wall", "member"])
def test_a_spatial_structure_draft_explains_how_to_leave_2d(kind):
    with pytest.raises(drafts.DraftError, match="switch to 3D"):
        getattr(drafts, kind)(blank_project())


@pytest.mark.parametrize("kind, coordinates", [
    ("wall", [(10, 0), (10, 11)]),
    ("member", [(10, 0, 0), (10, -5, 11)]),
])
def test_a_spatial_structure_cannot_extend_outside_the_site(kind, coordinates):
    project = blank_project().model_copy(update={"dimension": 3})

    with pytest.raises(drafts.DraftError, match="inside the model domain"):
        getattr(drafts, kind)(project, coordinates)


def test_an_anchor_needs_coordinates_in_the_projects_dimension():
    project = excavation_project(staged=False)

    with pytest.raises(drafts.DraftError, match="2 coordinates each"):
        drafts.anchor(project, head=(6, -2, 0), tail=(8, -4, 0))


def test_an_anchor_cannot_collapse_when_its_head_snaps_onto_the_wall():
    project = excavation_project(staged=False)

    with pytest.raises(drafts.DraftError, match="non-zero length"):
        drafts.anchor(project, head=(6.2, -2), tail=(6, -2))


def test_an_anchor_in_an_empty_3d_site_is_drawn_in_space():
    project = seed_project()
    d = project.domain

    anchor = drafts.anchor(project)

    assert anchor.kind == "anchor3d"
    assert anchor.head == ((d.x0 + d.x1) / 2, d.y_top - 2.0, (d.z0 + d.z1) / 2)


def test_an_interface_cannot_follow_a_pile_that_was_switched_off():
    project = excavation_project(staged=False)
    project = project.model_copy(update={
        "beams": [project.beams[0].model_copy(update={"active": False})],
    })

    with pytest.raises(drafts.DraftError, match="only follow a live sheet pile"):
        drafts.interface(project, structure="sheetpile")


def test_an_interface_on_its_own_line_cannot_take_a_pile_stretch():
    with pytest.raises(drafts.DraftError, match="own points runs its whole line"):
        drafts.interface(blank_project(), points=[(5, 0), (5, -5)],
                         stretch_from=(5, -1))


@pytest.mark.parametrize("kind", ["normal_load", "interface"])
def test_plane_strain_contact_and_pressure_drafts_are_refused_in_3d(kind):
    with pytest.raises(drafts.DraftError, match="plane-strain object"):
        getattr(drafts, kind)(seed_project())


def test_a_displacement_draft_names_all_three_components():
    with pytest.raises(drafts.DraftError, match="give three values"):
        drafts.displacement_condition(blank_project(), "face", face="bottom",
                                      fixed=(True, False))


def test_a_point_support_starts_at_the_centre_of_the_section():
    condition = drafts.displacement_condition(blank_project(), "point")

    assert condition.points == [(10, -7.5)]
    assert condition.fixed == (True, True, True)


@pytest.mark.parametrize("interval, message", [
    ((5, 5), "non-zero width"),
    ((-1, 5), "inside the model domain"),
])
def test_a_line_load_draft_refuses_an_unusable_interval(interval, message):
    with pytest.raises(drafts.DraftError, match=message):
        drafts.line_load(blank_project(), interval)


def test_a_line_load_draft_in_3d_explains_the_dimension_mismatch():
    with pytest.raises(drafts.DraftError, match="only in 2D"):
        drafts.line_load(seed_project())


@pytest.mark.parametrize("x, z, message", [
    ((2, 2), (2, 5), "non-zero width"),
    ((2, 5), (2, 2), "non-zero width"),
    ((-1, 5), (2, 5), "inside the model domain"),
    ((2, 5), (2, 30), "inside the model domain"),
])
def test_a_surface_load_draft_refuses_an_unusable_footprint(x, z, message):
    with pytest.raises(drafts.DraftError, match=message):
        drafts.surface_load(seed_project(), x, z)


def test_a_named_load_keeps_its_id_and_an_untyped_line_load_gets_a_usable_span():
    project = blank_project()

    point = drafts.point_load(project, id="crane")
    line = drafts.line_load(project)

    assert (point.id, point.name) == ("crane", "crane")
    assert (line.x0, line.x1, line.y) == (8, 12, 0)
