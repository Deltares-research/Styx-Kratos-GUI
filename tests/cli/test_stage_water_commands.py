"""The water of the Flow conditions tab and of each stage, in the terminal.

`boundary water-line` draws a water line on the whole soil -- the phreatic line first,
head lines after it -- and `boundary phreatic` makes one the phreatic line; `boundary add
--flux` puts a flux on a face or a line, and `boundary soil-water ... dry` makes a soil
dry. `stages water`, `stages soil-water` and `stages value` give one stage its phreatic
line, a soil's water and a condition's value, as the Staged construction tab does: each
the stage's alone, as `stages activate` is.
"""

from __future__ import annotations

import pytest

from core import session
from core.model import stages
from core.model.schemas import Project


@pytest.fixture
def staged(cli, site):
    """The demo section with no water, in two stages."""
    payload = session.load(site).model_dump()
    payload.update(water=None, boundary_conditions=[
        c for c in payload["boundary_conditions"] if c["kind"] == "displacement"],
        stages=[{"id": "initial", "name": "Initial stage"},
                {"id": "later", "name": "Later", "parent": "initial"},
                {"id": "last", "name": "Last", "parent": "later"}])
    return session.save(Project.model_validate(payload), site)


def lines_of(path) -> list:
    return session.load(path).water_lines()


def test_the_first_water_line_is_the_phreatic_line_and_the_next_a_head_line(cli, staged):
    ran = cli("boundary", staged, "water-line", "25", "-1", "0", "-1")
    assert ran.code == 0, ran.err
    assert "the phreatic line" in ran.out
    ran = cli("boundary", staged, "water-line", "0", "1", "25", "3", "--id", "aquifer")
    assert ran.code == 0, ran.err
    assert "a head line" in ran.out
    first, second = lines_of(staged)
    assert (first.fluid_pressure_type, first.on, first.x_coordinates) == (
        "Phreatic_Multi_Line", "domain", [0.0, 25.0])
    assert (second.id, second.fluid_pressure_type) == ("aquifer", "Head_Line")


def test_a_water_line_has_one_level_at_each_x(cli, staged):
    ran = cli("boundary", staged, "water-line", "5", "-1", "5", "-3")
    assert ran.code == 1
    assert "different x coordinates" in ran.err


def test_any_water_line_can_be_made_the_phreatic_line(cli, staged):
    cli("boundary", staged, "water-line", "0", "-1", "25", "-1", "--id", "first")
    cli("boundary", staged, "water-line", "0", "1", "25", "3", "--id", "second")
    ran = cli("boundary", staged, "phreatic", "second")
    assert ran.code == 0, ran.err
    assert {line.id: line.fluid_pressure_type for line in lines_of(staged)} == {
        "first": "Head_Line", "second": "Phreatic_Multi_Line"}
    ran = cli("boundary", staged, "phreatic", "fixed_bottom")
    assert ran.code == 1 and "not a water line" in ran.err


def test_a_soil_can_be_dry(cli, staged):
    ran = cli("boundary", staged, "soil-water", "soil_L1", "dry")
    assert ran.code == 0, ran.err
    assert "soil_L1  dry" in ran.out
    assert session.load(staged).soil_water == {"soil_L1": "dry"}


def test_a_flux_is_added_on_a_face_and_listed(cli, staged):
    ran = cli("boundary", staged, "add", "rain", "--face", "top", "--flux", "2e-6")
    assert ran.code == 0, ran.err
    assert "flux on the top face; 2e-06 into the soil" in ran.out
    assert cli("boundary", staged, "set", "rain", "--flux", "-1e-6").code == 0
    [rain] = [c for c in session.load(staged).boundary_conditions if c.id == "rain"]
    assert (rain.kind, rain.value) == ("flux", -1e-6)


@pytest.mark.parametrize("argv, said", [
    (["--part", "soil_L1"], "a flux is on --face FACE or --line"),
    (["--face", "top", "--water-pressure", "Uniform"], "do not belong to a flux"),
    (["--face", "top", "--seepage"], "do not belong to a seepage face"),
])
def test_a_flux_is_on_a_face_or_a_line_and_nothing_else(cli, staged, argv, said):
    ran = cli("boundary", staged, "add", "--flux", "1e-6", *argv)
    assert ran.code == 1
    assert said in ran.err


def test_a_stage_names_its_phreatic_line_and_the_stages_after_keep_theirs(cli, staged):
    cli("boundary", staged, "water-line", "0", "-1", "25", "-1", "--id", "high")
    cli("boundary", staged, "water-line", "0", "-4", "25", "-4", "--id", "low")
    ran = cli("stages", staged, "water", "later", "--phreatic-line", "low")
    assert ran.code == 0, ran.err
    assert "phreatic line: low (low) *" in ran.out
    assert "head lines: high (high)" in ran.out
    project = session.load(staged)
    assert [stages.water_in(project, stage).phreatic.id
            for stage in ("initial", "later", "last")] == ["high", "low", "high"]
    assert cli("stages", staged, "water", "later", "--phreatic-line", "inherit").code == 0
    assert session.load(staged).stages[1].phreatic_line is None


def test_removing_a_water_line_says_which_stage_settings_went_with_it(cli, staged):
    """The words of the GUI's Delete window (`session.lost_settings`), at the end of the
    answer: here the phreatic line of the stage that named the line."""
    cli("boundary", staged, "water-line", "0", "-1", "25", "-1", "--id", "high")
    cli("boundary", staged, "water-line", "0", "-4", "25", "-4", "--id", "low")
    assert cli("stages", staged, "water", "later", "--phreatic-line", "low").code == 0
    project = session.load(staged)
    settings = session.deletion(project, "condition", "low")["settings"]

    ran = cli("boundary", staged, "remove", "low")

    assert ran.code == 0, ran.err
    assert [lost["id"] for lost in settings] == ["later"]
    assert f"; stage later loses {settings[0]['said'][0]}" in ran.out
    assert settings[0]["said"] == ["the phreatic line low"]
    assert session.load(staged).stages[1].phreatic_line is None


def test_a_stage_gives_a_soil_its_water(cli, staged):
    cli("boundary", staged, "water-line", "0", "-1", "25", "-1")
    ran = cli("stages", staged, "soil-water", "later", "soil_L1", "dry")
    assert ran.code == 0, ran.err
    assert "soil soil_L1: dry *" in ran.out
    project = session.load(staged)
    assert stages.water_in(project, "later").soil_water == {"soil_L1": "dry"}
    assert stages.water_in(project, "last").soil_water == {}
    assert cli("stages", staged, "soil-water", "later", "soil_L1", "inherit").code == 0
    assert session.load(staged).stages[1].soil_water == {}


def test_a_stage_makes_a_soil_of_another_material(cli, staged):
    """As a soil's water: from that stage, and the stage after keeps what it had."""
    built = session.load(staged).layers[0].mat
    ran = cli("stages", staged, "soil-material", "later", "soil_L1", "m5")
    assert ran.code == 0, ran.err
    assert "soil soil_L1 is made of m5 from stage later" in ran.out
    assert "soil soil_L1: Sand, dense (m5) *" in ran.out
    project = session.load(staged)
    assert [stages.materials_in(project, stage)["soil_L1"]
            for stage in ("initial", "later", "last")] == [built, "m5", built]
    shown = cli("stages", staged, "show", "later")
    assert "soil soil_L1: Sand, dense (m5) *" in shown.out
    assert cli("stages", staged, "soil-material", "later", "soil_L1", "inherit").code == 0
    assert session.load(staged).stages[1].soil_material == {}
    refused = cli("stages", staged, "soil-material", "later", "soil_L1", "nothing")
    assert refused.code == 1 and "there is no material 'nothing'" in refused.err


def test_a_stage_makes_a_structure_of_another_material(cli, staged):
    """As a soil's material: from that stage, and the stage after keeps what it had."""
    assert cli("beam", staged, "add", "front", "--points", "10", "0", "10", "-8").code == 0
    assert cli("section", staged, "add", "beam", "rusted", "--name", "Rusted",
               "YOUNG_MODULUS=1.6e8").code == 0
    ran = cli("stages", staged, "section", "later", "front", "rusted")
    assert ran.code == 0, ran.err
    assert "front is made of rusted from stage later" in ran.out
    assert "front: Rusted (rusted) *" in ran.out
    project = session.load(staged)
    assert [stages.sections_in(project, stage)["front"]
            for stage in ("initial", "later", "last")] == [
        "beamsection_1", "rusted", "beamsection_1"]
    shown = cli("stages", staged, "show", "later")
    assert "front: Rusted (rusted) *" in shown.out
    assert cli("stages", staged, "section", "later", "front", "inherit").code == 0
    assert session.load(staged).stages[1].structure_section == {}
    refused = cli("stages", staged, "section", "later", "front", "nothing")
    assert refused.code == 1 and "there is no beam section 'nothing'" in refused.err


def test_a_stage_gives_an_anchor_its_prestress(cli, staged):
    """As a structure's material: from that stage, and the stage after keeps its own."""
    assert cli("anchor", staged, "add", "tie").code == 0
    ran = cli("stages", staged, "prestress", "later", "tie", "250")
    assert ran.code == 0, ran.err
    assert "anchor tie has a prestress of 250 from stage later" in ran.out
    assert "anchor tie prestress: 250" in ran.out and ran.out.rstrip().endswith("*")
    project = session.load(staged)
    assert [stages.prestress_in(project, stage)["tie"]
            for stage in ("initial", "later", "last")] == [0.0, 250.0, 0.0]
    assert project.anchors[0].prestress == 0.0
    assert "anchor tie prestress: 250" in cli("stages", staged, "show", "later").out
    assert cli("stages", staged, "prestress", "later", "tie", "inherit").code == 0
    assert session.load(staged).stages[1].anchor_prestress == {}
    refused = cli("stages", staged, "prestress", "later", "tie", "lots")
    assert refused.code == 1 and "'lots' is not a prestress" in refused.err
    refused = cli("stages", staged, "prestress", "later", "nothing", "1")
    assert refused.code == 1 and "'nothing' is not an anchor" in refused.err


def test_a_stage_gives_a_condition_its_value(cli, staged):
    cli("boundary", staged, "add", "clay", "--part", "soil_L2", "--water-pressure",
        "Uniform", "--value", "-10")
    ran = cli("stages", staged, "value", "later", "clay", "--value", "-25")
    assert ran.code == 0, ran.err
    assert "clay: value = -25.0 *" in ran.out
    project = session.load(staged)
    assert [stages.water_in(project, stage).conditions["clay"].value
            for stage in ("initial", "later", "last")] == [-10.0, -25.0, -10.0]
    assert cli("stages", staged, "value", "later", "clay", "--inherit").code == 0
    assert session.load(staged).stages[1].condition_values == {}


@pytest.mark.parametrize("argv, said", [
    (["clay"], "give a value, or --inherit"),
    (["clay", "--value", "1", "--inherit"], "give no value with it"),
    (["fixed_bottom", "--value", "1"], "it can change fixed"),
    (["clay", "--reference-coordinate", "1"], "cannot change reference_coordinate"),
])
def test_a_stage_value_must_be_one_the_condition_has(cli, staged, argv, said):
    """`clay` is a flux here, which has a value and no level."""
    cli("boundary", staged, "add", "clay", "--face", "top", "--flux", "1e-6")
    ran = cli("stages", staged, "value", "later", *argv)
    assert ran.code == 1
    assert said in ran.err


def test_a_stage_gives_a_support_the_components_it_holds(cli, staged):
    ran = cli("stages", staged, "value", "later", "roller_left", "--fix", "x", "y")
    assert ran.code == 0, ran.err
    assert "roller_left: fixed = [True, True, False] *" in ran.out
    project = session.load(staged)
    assert [stages.water_in(project, stage).conditions["roller_left"].fixed
            for stage in ("initial", "later", "last")] == [
        (True, False, False), (True, True, False), (True, False, False)]


def test_a_stage_gives_a_load_its_force(cli, staged):
    """`last` is pinned to the force it had: an edit is its stage's alone."""
    added = cli("load", staged, "add", "line", "surcharge", "--x", "5", "10", "--y", "0",
                "--components", "0", "-10")
    assert added.code == 0, added.err
    ran = cli("stages", staged, "value", "later", "surcharge", "--components", "0", "-25")
    assert ran.code == 0, ran.err
    assert "surcharge: components = [0.0, -25.0] *" in ran.out
    project = session.load(staged)
    assert [stages.loads_in(project, stage)["surcharge"].components
            for stage in ("initial", "later", "last")] == [(0.0, -10.0), (0.0, -25.0),
                                                           (0.0, -10.0)]
    ran = cli("stages", staged, "value", "later", "surcharge", "--pressure", "1")
    assert ran.code == 1
    assert "cannot change pressure of line load 'surcharge'" in ran.err
