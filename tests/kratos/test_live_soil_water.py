"""Each soil's water, run in Kratos. Opt-in: `pytest --run-kratos`.

What running it found, 2026-11-17, Kratos 10.4.4: sand over clay over an aquifer, the
phreatic line at -1 and the aquifer's head line sloping from +1 to +3, both drawn on
lines as the GUI draws them. The sand is hydrostatic below the phreatic line, the aquifer
below its head line, and the clay between them -- interpolated (`Interpolate_Line`) -- is
linear from the sand's pressure at its top to the aquifer's at its bottom, at every node,
the domain's sides included.

(2026-12-02) A flow stage that takes the clay off interpolated and gives it the phreatic
line already on -- start values, not written again -- leaves nothing on the clay's
nodes. The deck frees them with a process of its own, which sets nothing
(`core/kratos/free_variable_process.py`): with the aquifer's head lowered to a flat +2 m
and nothing else fixed, the stage is hydrostatic about +2 m at every node (0.5 Pa).
Without it the clay stays fixed at its interpolated pressure, and the stage is 30 kPa off.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from core.analysis import calculation
from core.geometry import solid_model
from core.kratos import deck_files, writer
from core.model.schemas import PHREATIC as BACK, MeshRequest, Project
from core.results import catalog
from tests import mdpa
from tests.results_run import require_kratos
from core.model.schemas import INTERPOLATE
from tests.test_kratos_soil_water import HEAD, PHREATIC, drawn, layered

pytestmark = pytest.mark.kratos

GAMMA = 10_000.0


@pytest.fixture(scope="module", autouse=True)
def runs_root(tmp_path_factory):
    require_kratos()
    previous = os.environ.get(calculation.RUNS_ENV)
    os.environ[calculation.RUNS_ENV] = str(tmp_path_factory.mktemp("soil-water-runs"))
    catalog.forget_cache()
    yield
    if previous is None:
        os.environ.pop(calculation.RUNS_ENV, None)
    else:
        os.environ[calculation.RUNS_ENV] = previous
    catalog.forget_cache()


def expected(x: float, y: float) -> float:
    """The pressure at (`x`, `y`), Kratos' sign: compression negative."""
    head = 1.0 + 2.0 * x / 25.0
    sand_bottom = -GAMMA * (-1.0 + 5.0)
    aquifer_top = -GAMMA * (head + 10.0)
    if y >= -5.0:
        return -GAMMA * max(-1.0 - y, 0.0)
    if y <= -10.0:
        return -GAMMA * (head - y)
    return sand_bottom + (aquifer_top - sand_bottom) * (-5.0 - y) / 5.0


def test_the_clay_is_interpolated_between_the_sand_and_the_aquifer():
    with solid_model.session():
        project = layered((drawn(PHREATIC), drawn(HEAD)),
                          soil_water={"soil_L3": "head", "soil_L2": INTERPOLATE})
        deck = writer.export_project(project, MeshRequest(element_size=1.5, order=1))
    outcome = calculation.run(deck)
    assert outcome["ok"], (outcome["stage"], (outcome["error"] or "")[-600:])

    nodes = mdpa.parse(deck["mdpa"]).nodes
    field = catalog.stage_results(Path(outcome["directory"]).name, 1).field(
        "WATER_PRESSURE")
    pressures = {node: value[0] if isinstance(value, list) else value
                 for node, value in field.values.items()}
    clay = [node for node in pressures if -10.0 < nodes[node][1] < -5.0]
    assert clay
    for node, pressure in pressures.items():
        x, y = nodes[node][:2]
        assert pressure == pytest.approx(expected(x, y), abs=1.0), nodes[node]


def interpolated_then_freed() -> dict:
    """Two groundwater flow stages of sand over clay over an aquifer, the phreatic line
    start values only: the clay interpolated between the sand and the aquifer, then
    given the phreatic line again -- already on, so not written again -- while the
    aquifer's head drops to a flat +2 m."""
    p = layered((dict(PHREATIC, is_fixed=False), HEAD),
                soil_water={"soil_L3": "head", "soil_L2": INTERPOLATE}).model_dump()
    p["stages"] = [{"id": "s1", "name": "Interpolated", "calculation": "flow"},
                   {"id": "s2", "name": "Freed", "parent": "s1", "calculation": "flow",
                    "soil_water": {"soil_L2": BACK},
                    "condition_values": {"head": {"y_coordinates": [2.0, 2.0]}}}]
    with solid_model.session():
        return writer.export_project(Project.model_validate(p),
                                     MeshRequest(element_size=1.5, order=1))


def without_the_freeing(deck: dict) -> dict:
    """The same deck without the process that frees the clay's nodes."""
    doc = json.loads(deck["project_parameters"])
    for stage in doc["stages"].values():
        processes = stage["stage_settings"]["processes"]
        processes["constraints_process_list"] = [
            p for p in processes["constraints_process_list"]
            if p.get("python_module") != deck_files.FREE_VARIABLE_MODULE]
    return dict(deck, project_parameters=json.dumps(doc, indent=4), process_files={})


def worst_off_hydrostatic(deck: dict, stage: int, level: float) -> float:
    """Run the deck, and give the largest difference of `stage`'s water pressure from
    the hydrostatic one about `level`, Pa."""
    outcome = calculation.run(deck)
    assert outcome["ok"], (outcome["stage"], (outcome["error"] or "")[-600:])
    nodes = mdpa.parse(deck["mdpa"]).nodes
    field = catalog.stage_results(Path(outcome["directory"]).name, stage).field(
        "WATER_PRESSURE")
    return max(abs((value[0] if isinstance(value, list) else value)
                   + GAMMA * (level - nodes[node][1]))
               for node, value in field.values.items())


def test_an_interpolated_soil_given_no_water_of_its_own_is_freed():
    """In the second stage nothing fixes the sand or the clay, so the water stands at
    the aquifer's head everywhere. The canary runs the deck without the process that
    frees the clay: Kratos still holds it at its interpolated pressure. When that fails,
    Kratos frees an interpolated soil's nodes itself after its stage."""
    deck = interpolated_then_freed()
    assert list(deck["process_files"]) == [deck_files.FREE_VARIABLE_NAME]
    assert worst_off_hydrostatic(deck, 2, 2.0) <= 1.0
    assert worst_off_hydrostatic(without_the_freeing(deck), 2, 2.0) > 1e4
