"""A UDSM soil, chosen in the Material set window, exported and calculated through the
real page, and a library of the user's own added from it. Only on Windows: the library that comes with Styx is a .dll with no .so
beside it, so elsewhere the window offers no UDSM model (tests/test_udsm.py)."""

from __future__ import annotations

import sys

import pytest

from tests.e2e.test_flows import LONG, calculate, run_model, stored

pytestmark = pytest.mark.skipif(sys.platform != "win32",
                                reason="the UDSM library that comes with Styx is Windows only")

LIBRARY = "MohrCoulomb64.dll"


def test_a_udsm_soil_is_chosen_in_its_window_exported_and_calculated(app_page, live_server):
    url = live_server["url"] + "/api/project"
    run_model(app_page)

    app_page.evaluate("App.Dialogs.materials()")
    app_page.locator("#modal-layer .dialog").last \
        .locator('[data-action="material-properties"]').first.click()
    app_page.locator('[data-field="soil-model"]').select_option("udsm")
    chosen = app_page.locator('[data-field="udsm-model"]')
    assert chosen.input_value() == "MohrCoulomb64:1"
    modulus = app_page.locator('.material-variables [data-udsm-parameter="E"]')
    assert float(modulus.input_value()) > 0, "the model's known start value"
    app_page.locator("#modal-layer .dialog").last.get_by_role("button", name="Close").click()
    app_page.locator("#modal-layer .dialog").last.get_by_role("button", name="OK").click()

    project = stored(app_page, url, lambda p: "UDSM" in p["materials"][0]["constitutive_law"])
    soil = project["materials"][0]
    assert soil["constitutive_law"] == "SmallStrainUDSM2DPlaneStrainLaw"
    assert soil["variables"]["UDSM_NAME"] == LIBRARY
    assert soil["variables"]["UDSM_NUMBER"] == 1
    assert len(soil["variables"]["UMAT_PARAMETERS"]) == 8

    # Export: the deck's ZIP holds the library, under the path its UDSM_NAME says.
    app_page.evaluate("""() => {
        window.showSaveFilePicker = undefined;
        window.__zipped = null;
        const create = App.Zip.create;
        App.Zip.create = (entries, when) => {
            window.__zipped = entries.map(f => [f.name, f.text.length]);
            return create(entries, when);
        };
        App.Export.save = () => Promise.resolve();
        return App.Export.run();
    }""")
    app_page.wait_for_function("window.__zipped !== null", timeout=LONG)
    zipped = dict(app_page.evaluate("window.__zipped"))
    assert zipped.get(f"udsm/{LIBRARY}", 0) > 100_000, "the library's own bytes"
    assert "MaterialParameters.json" in zipped

    calculate(app_page)
    assert app_page.errors == []


def test_a_udsm_library_of_one_s_own_is_added_and_its_parameters_are_shown(
        app_page, live_server, monkeypatch, tmp_path):
    """The real library under a name of the user's own, added from the soil window: the
    server reads it and keeps it, and the window shows its parameters, to be typed. (The
    deck takes it from where it is kept: tests/test_udsm.py.)"""
    from core.model import udsm
    monkeypatch.setenv(udsm.OWN_ENV, str(tmp_path / "own"))
    mine = tmp_path / "MyMohrCoulomb.dll"
    mine.write_bytes((udsm.FOLDER / LIBRARY).read_bytes())
    url = live_server["url"] + "/api/project"
    run_model(app_page)

    app_page.evaluate("App.Dialogs.materials()")
    app_page.locator("#modal-layer .dialog").last \
        .locator('[data-action="material-properties"]').first.click()
    app_page.locator('[data-field="soil-model"]').select_option("udsm")
    app_page.locator('[data-field="udsm-library"]').set_input_files(str(mine))
    chosen = app_page.locator('[data-field="udsm-model"]')
    app_page.wait_for_function(
        "document.querySelector('[data-field=\"udsm-model\"]').value === 'MyMohrCoulomb:1'",
        timeout=LONG)
    assert "added by you" in chosen.locator("option:checked").inner_text()
    parameters = app_page.locator(".material-variables [data-udsm-parameter]")
    assert parameters.count() == 8
    assert app_page.locator('.material-variables [data-udsm-parameter="E"]').input_value() == "0"
    assert (tmp_path / "own" / "MyMohrCoulomb.dll").exists()
    modulus = app_page.locator('.material-variables [data-udsm-parameter="E"]')
    modulus.fill("20000")
    modulus.press("Enter")
    app_page.locator("#modal-layer .dialog").last.get_by_role("button", name="Close").click()
    app_page.locator("#modal-layer .dialog").last.get_by_role("button", name="OK").click()

    project = stored(app_page, url, lambda p: "UDSM" in p["materials"][0]["constitutive_law"])
    soil = project["materials"][0]["variables"]
    assert (soil["UDSM_NAME"], soil["UDSM_NUMBER"]) == ("MyMohrCoulomb.dll", 1)
    assert soil["UMAT_PARAMETERS"][0] > 0 and len(soil["UMAT_PARAMETERS"]) == 8

    assert app_page.errors == []
