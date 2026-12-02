"""The material a stage makes a soil of, run in Kratos. Opt-in: `pytest --run-kratos`.

A stage that makes a soil of another material (`Stage.soil_material`) reads a materials
file of its own (`MaterialParameters_stage_<n>.json`), which Kratos reads when the stage
starts. The check needs no closed-form answer: a section of loose sand, loaded in its
second stage, settles in that stage exactly as one built of dense sand when the second
stage makes it dense sand -- and not as the loose sand it was built of. With no stress
initialisation there is no self weight, so the first stage moves nothing and the second
stage's settlement is the load's alone.

Not yet run: written 2026-12-01 on a machine without Kratos.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from core.analysis import calculation
from core.geometry import solid_model
from core.kratos import deck_files, writer
from core.model.schemas import Project
from core.results import catalog
from tests.results_run import require_kratos
from tests.test_kratos_soil_water import MESH, layered

pytestmark = pytest.mark.kratos

LOOSE, DENSE = "m2", "m5"
SURCHARGE = {"id": "surcharge", "name": "Surcharge", "kind": "line", "x0": 5.0, "x1": 20.0,
             "y": 0.0, "components": [0.0, -50_000.0]}


@pytest.fixture(scope="module", autouse=True)
def runs_root(tmp_path_factory):
    require_kratos()
    previous = os.environ.get(calculation.RUNS_ENV)
    os.environ[calculation.RUNS_ENV] = str(tmp_path_factory.mktemp("soil-material-runs"))
    catalog.forget_cache()
    yield
    if previous is None:
        os.environ.pop(calculation.RUNS_ENV, None)
    else:
        os.environ[calculation.RUNS_ENV] = previous
    catalog.forget_cache()


def loaded(built: str, second: dict | None = None) -> Project:
    """`layered`'s section, every layer of `built`, with no water and no self weight: the
    surcharge off in the first stage and on in the second, which has `second` too."""
    p = layered(()).model_dump()
    for layer in p["layers"]:
        layer["mat"] = built
    p["loads"] = [dict(SURCHARGE)]
    p["stages"] = [
        {"id": "s1", "name": "First", "stress_initialisation": "none",
         "deactivate": ["surcharge"]},
        {"id": "s2", "name": "Loaded", "parent": "s1", "activate": ["surcharge"],
         **(second or {})}]
    return Project.model_validate(p)


def settlement(project: Project) -> float:
    """The largest vertical displacement of the second stage."""
    with solid_model.session():
        deck = writer.export_project(project, MESH)
    outcome = calculation.run(deck)
    stage = catalog.stage_results(Path(outcome["directory"]).name, 2)
    u = stage.field("TOTAL_DISPLACEMENT") or stage.field("DISPLACEMENT")
    return max(abs(value[1]) for value in u.values.values())


def test_a_stage_that_makes_the_soil_dense_settles_as_dense_soil():
    every = {"soil_material": {f"soil_{layer}": DENSE for layer in ("L1", "L2", "L3")}}
    switched = loaded(LOOSE, every)
    with solid_model.session():
        deck = writer.export_project(switched, MESH)
    assert deck_files.stage_materials_names(2)[0] in deck["stage_materials"]

    loose, dense, made_dense = (settlement(loaded(LOOSE)), settlement(loaded(DENSE)),
                                settlement(switched))
    assert loose > 0.0 and dense > 0.0
    assert dense < 0.8 * loose, "dense sand is stiffer than loose"
    assert made_dense == pytest.approx(dense, rel=1e-6)
