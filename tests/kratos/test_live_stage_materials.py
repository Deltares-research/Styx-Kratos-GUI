"""A stage that makes a structure of another material, run in Kratos. Opt-in:
`pytest --run-kratos`.

Kratos measures the stress it carries into a stage with the properties that stage has
just read, so a wall, an anchor or an interface made stiffer would carry a larger force
than it ended the stage before with. The deck measures it with the stiffness of the
stage before instead (core/kratos/carried_stress.py).

The test is a null stage: the staged excavation up to the first lift, which bends the
wall (for the strut, up to the second), and then one stage that changes only a material.
If the stresses are carried as they were, that stage moves by round-off only and the
wall's moment stays what it was. Without the process, a wall made twice as stiff moved
the model 0.36 mm and raised its moment by 11 %, and an interface made twice as stiff
moved it 5.6 mm.
"""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path

import pytest

from core.analysis import calculation
from core.geometry import solid_model
from core.kratos import deck_files, writer
from core.model.schemas import Project, Stage
from core.results import catalog, members
from tests.models import excavation
from tests.results_run import require_kratos

pytestmark = pytest.mark.kratos

SOLVED = {"max_iterations": 150, "tolerated_error": 1e-9}
"""Tight, so that a null stage of a linear elastic model moves by round-off only."""

STILL = 1e-9
"""Metres: how far a null stage may move and still count as not moving at all."""


@pytest.fixture(scope="module", autouse=True)
def runs_root(tmp_path_factory):
    require_kratos()
    previous = os.environ.get(calculation.RUNS_ENV)
    os.environ[calculation.RUNS_ENV] = str(tmp_path_factory.mktemp("stage-material-runs"))
    catalog.forget_cache()
    yield
    if previous is None:
        os.environ.pop(calculation.RUNS_ENV, None)
    else:
        os.environ[calculation.RUNS_ENV] = previous
    catalog.forget_cache()


def copied(library: list[dict], id: str, **changes) -> str:
    """Add to `library` a copy of the entry `id` with `changes` -- to one of its
    variables where a change names one, to its own field otherwise -- and return the
    copy's id."""
    entry = copy.deepcopy(next(e for e in library if e["id"] == id))
    entry["id"], entry["name"] = f"{id}_changed", f"{entry['name']} (changed)"
    for name, value in changes.items():
        if name in entry.get("variables", {}):
            entry["variables"][name] = value
        else:
            entry[name] = value
    library.append(entry)
    return entry["id"]


def wall(data: dict) -> dict:
    pile = data["beam_sections"][0]
    return {"structure_section": {"sheetpile": copied(
        data["beam_sections"], pile["id"],
        YOUNG_MODULUS=2 * pile["variables"]["YOUNG_MODULUS"])}}


def strut(data: dict) -> dict:
    tendon = data["anchor_sections"][0]
    return {"structure_section": {"strut": copied(
        data["anchor_sections"], tendon["id"],
        YOUNG_MODULUS=2 * tendon["variables"]["YOUNG_MODULUS"])}}


def contact(data: dict) -> dict:
    """Half the virtual thickness: twice the stiffness it takes from its soil."""
    section = data["interface_sections"][0]
    return {"structure_section": {"wall_contact": copied(
        data["interface_sections"], section["id"],
        virtual_thickness=section["virtual_thickness"] / 2)}}


def soil(data: dict) -> dict:
    """Every soil twice as stiff, and the interfaces with it, as they take their
    stiffness from it. The Biot coefficient is given: Kratos would derive it from the
    stiffness, and a stage that changes it moves the model for that reason alone."""
    for material in data["materials"]:
        material["variables"]["BIOT_COEFFICIENT"] = 1.0
    made = {m["id"]: copied(data["materials"], m["id"],
                             YOUNG_MODULUS=2 * m["variables"]["YOUNG_MODULUS"])
            for m in list(data["materials"])}
    return {"soil_material": {f"soil_{layer['id']}": made[layer["mat"]]
                              for layer in data["layers"]}}


def biot(again: bool):
    """Every soil of a Biot coefficient of 0.5, made in the stage of a copy of itself:
    one with 0.5 `again`, or else one that leaves the coefficient to Kratos."""
    def make(data: dict) -> dict:
        made = {}
        for material in list(data["materials"]):
            material["variables"]["BIOT_COEFFICIENT"] = 0.5
            made[material["id"]] = copied(data["materials"], material["id"])
            if not again:
                del data["materials"][-1]["variables"]["BIOT_COEFFICIENT"]
        return {"soil_material": {f"soil_{layer['id']}": made[layer["mat"]]
                                  for layer in data["layers"]}}
    return make


CHANGES = {"wall": ("dig_1", wall), "strut": ("dig_2", strut),
           "contact": ("dig_1", contact), "soil": ("dig_1", soil),
           "biot_again": ("dig_1", biot(again=True)),
           "biot_left_out": ("dig_1", biot(again=False))}
"""What the null stage changes, and the stage it comes after."""

STILL_CHANGES = ("wall", "strut", "contact", "soil")
"""The changes that leave the model as it was: they change a stiffness, and nothing
loads the model in the stage."""


def null_stage(change: str) -> Project:
    """The staged excavation up to the stage `CHANGES` names, then a stage that makes
    only the change."""
    after, make = CHANGES[change]
    data = excavation.excavation_project(staged=True).model_dump()
    ids = [stage["id"] for stage in data["stages"]]
    data["stages"] = data["stages"][: ids.index(after) + 1]
    for stage in data["stages"]:
        stage.update(SOLVED)
    data["stages"].append(Stage(id="change", name="Change", parent=after, **SOLVED,
                                **make(data)).model_dump())
    return Project.model_validate(data)


def export_of(change: str) -> dict:
    with solid_model.session():
        return writer.export_project(null_stage(change))


def without_the_process(export: dict) -> dict:
    """The same deck as Kratos would run it if the exporter measured the carried stress
    with the stage's own properties."""
    doc = json.loads(export["project_parameters"])
    for stage in doc["stages"].values():
        processes = stage["stage_settings"]["processes"]
        if "auxiliary_process_list" in processes:
            processes["auxiliary_process_list"] = [
                p for p in processes["auxiliary_process_list"]
                if p["python_module"] != deck_files.CARRIED_STRESS_MODULE]
    return dict(export, project_parameters=json.dumps(doc, indent=4), process_files={})


def outcome_of(export: dict) -> tuple[float, float, float]:
    """The largest displacement of the last stage, in metres, and the wall's largest
    moment at the end of the stage before it and of it."""
    outcome = calculation.run(export)
    assert outcome["ok"], (outcome["stage"], (outcome["error"] or "")[-600:])
    directory = Path(outcome["directory"])
    names = list(json.loads(export["project_parameters"])["stages"])
    moved = max(max(abs(c) for c in u) for u in
                catalog.stage_results(directory.name, len(names))
                .field("DISPLACEMENT").values.values())

    def moment(stage: str) -> float:
        wall = members.read_output(
            (directory / f"{stage}__output_wall.json").read_text(encoding="utf-8"))
        return max((v["BENDING_MOMENT"] for v in wall.values() if "BENDING_MOMENT" in v),
                   key=abs)
    return moved, moment(names[-2]), moment(names[-1])


@pytest.mark.parametrize("change", STILL_CHANGES)
def test_a_stage_that_changes_only_a_material_moves_nothing(change):
    export = export_of(change)
    assert deck_files.CARRIED_STRESS_NAME in export["process_files"]
    moved, before, after = outcome_of(export)
    assert moved < STILL, f"{change}: the null stage moved {moved:.3g} m"
    assert after == pytest.approx(before, rel=1e-6), change


def test_kratos_still_measures_the_carried_stress_with_the_new_material():
    """The canary. Kratos without the process carries a stiffer wall's stress measured
    with its new stiffness, so the null stage moves and the moment jumps.

    When this fails, Kratos stores the stress each element ended the stage with, and
    the process has to go: delete what `core/kratos/carried_stress.py` lists under
    "Removing the rest", and this test with it.
    """
    moved, before, after = outcome_of(without_the_process(export_of("wall")))
    assert moved > 1e-5, moved
    assert abs(after) > 1.05 * abs(before), (before, after)


def test_a_material_that_leaves_a_variable_out_does_not_keep_the_one_before_s():
    """Kratos writes a materials file into the property sets of its ids, and never
    clears one: with the ids of the model's, a soil made of a material without a Biot
    coefficient kept the 0.5 of the one before. The stage's file numbers its property
    sets apart (`core.kratos.writer._first_ids`), so the soil takes the coefficient
    Kratos derives (about 1), and the water under the excavation bears on it anew:
    the stage moves. The same material with 0.5 again stays still."""
    moved, _, _ = outcome_of(export_of("biot_left_out"))
    assert moved > 1e-5, moved
    still, before, after = outcome_of(export_of("biot_again"))
    assert still < STILL, still
    assert after == pytest.approx(before, rel=1e-6)
