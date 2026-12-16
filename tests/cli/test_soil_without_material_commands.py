"""kratos-cli with soil drawn before there is a material (issue #197), as the GUI's Soil
layers and Create soil surface… windows draw it: `layer add` and `surface add` without
`--material`, `volume add --soil`, and `check` and `export` refusing until every soil has
a material."""

from __future__ import annotations

import pytest

from core import session
from core.model import drafts


@pytest.fixture
def empty(cli, tmp_path):
    """A new 2D project with no material at all: the start of the issue's steps."""
    path = tmp_path / "site.json"
    assert cli("new", path).code == 0
    return path


def test_a_layer_and_a_surface_are_drawn_before_there_is_a_material(cli, empty):
    layer = cli("layer", empty, "add", "L1")
    surface = cli("surface", empty, "add", "--points", "2", "0", "8", "0", "5", "3",
                  "--label", "Bank")

    assert layer.code == surface.code == 0
    assert "added layer L1, with no material yet" in layer.out
    assert "added soil surface drawn_0 (Bank, no material yet)" in surface.out
    assert "L1  L1  no material yet: 0 .. -5" in cli("layer", empty, "list").out
    assert "drawn_0  Bank  ·  no material yet" in cli("surface", empty, "list").out
    project = session.load(empty)
    assert project.soil_without_material == ["L1", "Bank"]
    assert project.custom_parts[0].soil and project.custom_parts[0].mat is None


def test_soil_with_no_material_is_meshed_but_not_checked_or_exported(cli, empty, tmp_path):
    cli("layer", empty, "add", "L1")

    meshed = cli("mesh", empty)
    checked = cli("check", empty)
    exported = cli("export", empty, "--out", tmp_path / "deck")

    assert meshed.code == 0, meshed.err
    assert checked.code == exported.code == 1
    said = drafts.no_material(session.load(empty))
    assert said in checked.err and said in exported.err
    assert "`layer set`, `surface set` or `body set` with `--material`" in checked.err
    assert not (tmp_path / "deck").exists()


def test_a_material_given_later_makes_the_model_ready(cli, empty):
    cli("layer", empty, "add", "L1")
    cli("surface", empty, "add", "--points", "2", "0", "8", "0", "5", "3")
    cli("material", empty, "add", "sand")

    assert cli("layer", empty, "set", "L1", "--material", "sand").code == 0
    assert cli("surface", empty, "set", "drawn_0", "--material", "sand").code == 0

    assert session.load(empty).soil_without_material == []
    assert "no material" not in cli("check", empty).err


def test_a_volume_drawn_as_soil_has_no_material_yet_and_a_plain_one_is_display_only(
        cli, empty):
    cli("volume", empty, "add", "polygon", "--points", "2", "0", "8", "0", "5", "3",
        "--soil", "--label", "Fill")
    cli("volume", empty, "add", "polygon", "--points", "12", "0", "18", "0", "15", "3",
        "--label", "Shed")

    listed = cli("volume", empty, "list").out
    assert "Fill  soil, no material yet" in listed
    assert "Shed  display only" in listed
    assert session.load(empty).soil_without_material == ["Fill"]
