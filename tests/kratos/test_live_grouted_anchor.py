"""A grouted anchor in a staged excavation, run: its grout body and the contact that ties
it to the soil carry their stresses from stage to stage. Opt-in: `pytest --run-kratos`,
with a Kratos that has `GEO_CONTACT_SURFACE_PERIMETER` (KratosMultiphysics PR 14950).

The test is the null stage, as for the prestress (tests/kratos/test_live_prestress.py):
a stage that changes nothing. Carried correctly, nothing moves in it. In this model the
null stage after the anchor's installation and the one after the second lift moved by
round-off, about 1e-14 m, with and without a prestress on the free length.

So does the stage that installs an anchor with no prestress: nothing pulls on it. That
holds only because the contact carries no pore pressure (`writer._grout_contact`). With
the soil's Biot coefficient it pressed the water onto the truss's side alone, and the
installation moved the grout body 8 mm across itself.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

from core.analysis import calculation
from core.geometry import solid_model
from core.kratos import writer
from core.model.schemas import Project, Stage
from core.results import catalog
from tests.models import excavation
from tests.results_run import require_kratos

pytestmark = pytest.mark.kratos

PRESTRESS = 5.0e7
"""Pa on the free length: 50 kN per metre of wall on its 1e-3 m2."""

SOLVED = {"max_iterations": 150, "tolerated_error": 1e-6}

STILL = 1e-9
"""Metres: how far a null stage may move and still count as not moving at all."""

INSTALLED, NULL_STAGES = 5, (6, 8)
"""The stage that installs the anchor, then the null stage after it and the one after
the second lift."""


HAS_PERIMETER = ("import sys, KratosMultiphysics as K, KratosMultiphysics.GeoMechanicsApplication; "
                 "sys.exit(0 if K.KratosGlobals.HasVariable('GEO_CONTACT_SURFACE_PERIMETER') "
                 "else 3)")


def require_grout() -> None:
    """Skip on a Kratos older than the grouted anchor, which cannot read the deck
    (`calculation.NO_GROUT_KRATOS`)."""
    python, environment = calculation.interpreter()
    probe = subprocess.run([python, "-c", HAS_PERIMETER], env=environment,
                           capture_output=True, text=True, timeout=120)
    if probe.returncode == 3:
        pytest.skip("this Kratos has no GEO_CONTACT_SURFACE_PERIMETER (KratosMultiphysics "
                    "PR 14950)")


@pytest.fixture(scope="module", autouse=True)
def runs_root(tmp_path_factory):
    require_kratos()
    require_grout()
    previous = os.environ.get(calculation.RUNS_ENV)
    os.environ[calculation.RUNS_ENV] = str(tmp_path_factory.mktemp("grouted-runs"))
    catalog.forget_cache()
    yield
    if previous is None:
        os.environ.pop(calculation.RUNS_ENV, None)
    else:
        os.environ[calculation.RUNS_ENV] = previous
    catalog.forget_cache()


def grouted(prestress: float = 0.0) -> Project:
    """The staged excavation up to the second lift with a grouted anchor, and a null
    stage after the anchor's installation and after the second lift."""
    data = excavation.grouted_anchor_project(staged=True).model_dump()
    data["anchors"][0]["prestress"] = prestress
    stages = [s for s in data["stages"] if s["id"] != "dig_3"]
    for stage in stages:
        if stage["calculation"] == "Plastic":
            stage.update(SOLVED)
    after_anchor = Stage(id="null_after_anchor", name="Null after anchor",
                         parent="install_strut", **SOLVED).model_dump()
    after_dig = Stage(id="null_after_dig2", name="Null after second lift",
                      parent="dig_2", **SOLVED).model_dump()
    index = [s["id"] for s in stages].index("dig_2")
    stages[index]["parent"] = "null_after_anchor"
    stages[index:index] = [after_anchor]
    stages.append(after_dig)
    data["stages"] = stages
    return Project.model_validate(data)


def moved(project: Project) -> dict[int, float]:
    """The largest displacement of the installation and of each null stage, in metres."""
    with solid_model.session():
        export = writer.export_project(project)
    outcome = calculation.run(export)
    assert outcome["ok"], (outcome["stage"], (outcome["error"] or "")[-600:])
    run_id = Path(outcome["directory"]).name
    return {stage: max(max(abs(c) for c in u) for u in
                       catalog.stage_results(run_id, stage).field("DISPLACEMENT")
                       .values.values())
            for stage in (INSTALLED, *NULL_STAGES)}


def test_a_grouted_anchor_carries_its_stresses_into_the_next_stage():
    movement = moved(grouted())
    assert all(movement[stage] < STILL for stage in NULL_STAGES), movement


def test_installing_an_anchor_with_no_prestress_moves_nothing():
    assert moved(grouted())[INSTALLED] < STILL


def test_a_prestressed_grouted_anchor_is_prestressed_once():
    movement = moved(grouted(PRESTRESS))
    assert movement[INSTALLED] > 1e-4, "the prestress pulls the wall"
    assert all(movement[stage] < STILL for stage in NULL_STAGES), movement


def test_the_pore_water_would_push_a_grout_body_with_the_soil_s_biot_coefficient(
        monkeypatch):
    """Why the contact is written with a Biot coefficient of zero
    (`writer._grout_contact`): with the soil's, installing the anchor moves it."""
    own = writer._grout_contact

    def with_the_soil_s(project, anchor_id, tendon):
        contact = own(project, anchor_id, tendon)
        variables = dict(contact.variables)
        del variables["BIOT_COEFFICIENT"]
        return contact.model_copy(update={"variables": variables})

    monkeypatch.setattr(writer, "_grout_contact", with_the_soil_s)
    assert moved(grouted())[INSTALLED] > 1e-3
