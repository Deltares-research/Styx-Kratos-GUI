"""The user flows every user takes, through the real page (plan sec 6.3).

Each starts from a reset project, drives the page through what a user touches -- the
command box, the toolbar, the windows, the keyboard -- and asserts on what the page
then shows, and on what the server then holds. Opt-in: `--run-e2e`.
"""

from __future__ import annotations

import time
from pathlib import Path

import pytest

from tests import test_soil_lines as soil_lines
from tests.e2e.conftest import command, log_text

LONG = 120_000
MODEL_NAME = "Staged excavation"


def wait_meshed(page):
    page.wait_for_function("App.Viewport.hasMesh && App.Viewport.hasMesh()", timeout=LONG)


def stored(page, url: str, check) -> dict:
    """The project the server holds, read again until `check(project)` is true or LONG
    has passed. A window can show its change in the page before its request reaches the
    server, so one read straight after the page changes can still find the old project."""
    deadline = time.monotonic() + LONG / 1000
    while True:
        project = page.request.get(url).json()
        if check(project) or time.monotonic() > deadline:
            return project
        page.wait_for_timeout(100)


def run_model(page):
    """Open the test model the way a user opens a model script."""
    command(page, "run tests/models/excavation.py")
    page.wait_for_function(f"App.PROJECT && App.PROJECT.name === '{MODEL_NAME}'",
                           timeout=LONG)
    wait_meshed(page)


def deck_case(directory: Path) -> Path:
    """A two-stage Kratos deck and the script that opens it (`tests/test_deck.py`'s
    stand-in for a real deck case), written into `directory`. Returns the script."""
    import json

    from tests.test_deck import MDPA, PARAMETERS

    deck = directory / "deck_case"
    deck.mkdir()
    (deck / "dike.mdpa").write_text(MDPA, encoding="utf-8")
    (deck / "dike.json").write_text(json.dumps(PARAMETERS, indent=2), encoding="utf-8")
    (deck / "materials_a.json").write_text('{"properties": []}', encoding="utf-8")
    (deck / "materials_b.json").write_text('{"properties": [1]}', encoding="utf-8")
    script = directory / "deck_case.py"
    script.write_text("from core.kratos.external_deck import deck_project\n\n\n"
                      "def dike_project():\n"
                      f"    return deck_project({deck.as_posix()!r}, 'dike.json', name='Dike')\n",
                      encoding="utf-8")
    return script


def calculate(page):
    page.locator('#maintoolbar .tbtn[data-action="calculate"]').click()
    page.wait_for_function("App.Results && App.Results.current() && App.state.mode === 'results'"
                           " && App.Results.stage()", timeout=LONG)


def test_the_page_boots_cleanly_with_the_live_layer_installed(app_page):
    assert app_page.errors == []
    command(app_page, "results")
    assert "Unknown command" not in log_text(app_page)
    assert "results runs" in log_text(app_page), "the live interpreter answered"


def test_a_model_runs_from_its_script_to_results_and_downloads(app_page):
    run_model(app_page)
    calculate(app_page)
    # Results mode never opens the chooser by itself; the rail's Choose results does.
    window = app_page.locator(".dlg-results")
    assert window.count() == 0
    app_page.evaluate("App.runAction({ action: 'chooseResults' })")
    window.wait_for(state="visible")
    stage = window.locator('select[data-res="stage"]')
    stage.select_option("1")
    app_page.wait_for_function("App.Results.stage() === 1", timeout=LONG)
    # With a save window, Download run opens it, and nothing here can press it
    # (tests/e2e/test_pictures.py answers it). With none, the run comes as a download.
    app_page.evaluate("window.showSaveFilePicker = undefined")
    with app_page.expect_download() as download:
        window.get_by_role("button", name="Download run").click()
    assert download.value.suggested_filename.endswith(".zip")
    assert app_page.errors == []


def test_rapid_stage_switching_with_deformation_ends_on_the_last_stage(app_page):
    """Finding F7 in the real page: replies arriving out of order must not leave a
    stage drawn under another's label."""
    run_model(app_page)
    calculate(app_page)
    command(app_page, "results deform 10")
    app_page.evaluate("() => { App.Command.run('results stage 2');"
                      " App.Command.run('results stage 5');"
                      " App.Command.run('results stage 3'); }")
    app_page.wait_for_function("App.Results.stage() === 3", timeout=LONG)
    app_page.wait_for_timeout(1500)
    assert app_page.evaluate("App.Results.stage()") == 3
    legend = app_page.locator("#vp-legend .vp-legend-foot")
    assert legend.inner_text().strip() == "stage 3"
    assert app_page.errors == []


def test_a_part_a_stage_uses_cannot_be_deleted_and_editing_goes_on(app_page):
    """Finding F3 in the real page."""
    run_model(app_page)
    key = app_page.evaluate("""async () => {
        const r = await fetch('/api/geometry/create', {method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({kind: 'box', origin: [30, -4, 15], size: [2, 2, 2],
                                label: 'Block'})});
        return (await r.json()).parts[0].key; }""")
    app_page.evaluate(f"""async () => {{
        const stages = App.PROJECT.stages.slice();
        stages[stages.length - 1] = Object.assign({{}}, stages[stages.length - 1],
          {{deactivate: (stages[stages.length - 1].deactivate || []).concat(['{key}'])}});
        await App.Api.patch('/api/project/stages', {{stages: stages}});
        await App.Model.load(); }}""")
    command(app_page, "cleargeometry")
    app_page.wait_for_function("document.querySelector('#cmd-log').innerText"
                               ".includes('still uses')", timeout=LONG)
    project = app_page.request.get(app_page.url + "api/project").json()
    assert key in [p["key"] for p in project["custom_parts"]]
    patched = app_page.request.patch(app_page.url + "api/project/layers",
                                     data={"layers": project["layers"]})
    assert patched.status == 200, "the project is still editable"


def test_switching_to_3d_and_undoing_restores_the_project(app_page):
    run_model(app_page)
    before = app_page.request.get(app_page.url + "api/project").json()
    app_page.locator('#maintoolbar .tbtn[data-action="viewMode3D"]').click()
    app_page.wait_for_function("App.PROJECT.dimension === 3", timeout=LONG)
    app_page.locator("#viewport canvas#scene").click(position={"x": 5, "y": 5})
    app_page.keyboard.press("Control+z")
    app_page.wait_for_function("App.PROJECT.dimension === 2", timeout=LONG)
    after = app_page.request.get(app_page.url + "api/project").json()
    for key in ("beams", "loads", "anchors", "interfaces", "layers", "stages"):
        assert after[key] == before[key], key


def test_a_reload_keeps_the_open_project(app_page):
    run_model(app_page)
    app_page.reload()
    app_page.wait_for_function("window.App && App.PROJECT", timeout=LONG)
    assert app_page.evaluate("App.PROJECT.name") == MODEL_NAME


@pytest.mark.xfail(strict=True, reason=(
    "known gap (session notes 2026-10-09): reloading the browser loses a deck's mesh "
    "preview until `run` is typed again"))
def test_a_reload_keeps_a_deck_preview(app_page, tmp_path):
    command(app_page, f"run {deck_case(tmp_path).as_posix()}")
    app_page.wait_for_function("App.Viewport.hasImportedMesh()", timeout=LONG)
    app_page.reload()
    app_page.wait_for_function("window.App && App.PROJECT", timeout=LONG)
    app_page.wait_for_function("App.Viewport.hasImportedMesh()", timeout=10_000)


def test_a_deck_case_opens_with_its_own_mesh_and_parts(app_page, tmp_path):
    from tests.test_deck import PARAMETERS

    command(app_page, f"run {deck_case(tmp_path).as_posix()}")
    app_page.wait_for_function("App.Viewport.hasImportedMesh()", timeout=LONG)
    assert app_page.evaluate("App.state.mode") == "mesh"
    assert app_page.locator("#tree-model").get_by_text("Imported mesh").count() >= 1
    stages = PARAMETERS["orchestrator"]["settings"]["execution_list"]
    assert app_page.evaluate("App.PROJECT.stages.length") == len(stages)


def test_a_model_built_by_hand_from_a_new_project_meshes(app_page):
    """New project from the toolbar, a soil layer added in the soil-layers dialog, then
    meshed from the command line -- no script anywhere."""
    app_page.locator('#maintoolbar .tbtn[data-action="newProject"]').click()
    confirm = app_page.locator("#modal-layer .dialog").filter(has_text="New project")
    confirm.get_by_role("button", name="OK").click()
    app_page.wait_for_function("App.PROJECT && App.PROJECT.layers.length === 0", timeout=LONG)

    command(app_page, "soillayers")
    dialog = app_page.locator("#modal-layer .dialog").filter(has_text="soil layers").first
    dialog.wait_for(state="visible")
    dialog.locator(".lay-toolbar button", has_text="Add").first.click()
    # The window edits a copy of the stack: the new layer is a row until OK.
    dialog.locator(".lay-table-wrap tbody tr").first.wait_for(state="visible")
    dialog.locator(".dlg-foot .btn-primary").click()
    app_page.wait_for_function("App.PROJECT.layers.length === 1", timeout=LONG)

    command(app_page, "mesh")
    wait_meshed(app_page)
    project = app_page.request.get(app_page.url + "api/project").json()
    assert len(project["layers"]) == 1 and len(project["materials"]) >= 1
    assert app_page.errors == []


# ── Kratos property sets and the project's unit system ──────────────────────
# A soil is what Kratos reads, in the project's units (plan/outdated/kratos-native-inputs-plan.md):
# the Material sets window edits exactly that and saves it, and `units` converts the
# whole project, with the status bar saying which system it is in.

def test_a_soil_is_edited_as_kratos_reads_it_and_saved(app_page, live_server):
    run_model(app_page)
    app_page.evaluate("App.Dialogs.materials()")
    window = app_page.locator("#modal-layer .dialog").last
    window.locator('[data-action="material-properties"]').first.click()
    modulus = app_page.locator('.material-variables [data-variable="YOUNG_MODULUS"]')
    assert modulus.input_value() == "2e6", "the test model's own 2e6 Pa, as typed"
    modulus.fill("2500000")
    modulus.press("Enter")
    app_page.locator("#modal-layer .dialog").last.get_by_role("button", name="Close").click()
    app_page.locator("#modal-layer .dialog").last.get_by_role("button", name="OK").click()
    app_page.wait_for_function(
        "App.PROJECT.materials[0].variables.YOUNG_MODULUS === 2500000", timeout=LONG)
    stored = app_page.request.get(live_server["url"] + "/api/project").json()
    assert stored["materials"][0]["variables"]["YOUNG_MODULUS"] == 2500000
    assert app_page.errors == []


def test_the_units_command_converts_the_project_and_the_status_bar_follows(app_page, live_server):
    run_model(app_page)
    assert "SI" in app_page.locator("#sb-units").inner_text()
    command(app_page, "units kN")
    app_page.wait_for_function("App.PROJECT.unit_system === 'kN'", timeout=LONG)
    assert "kN" in app_page.locator("#sb-units").inner_text()
    stored = app_page.request.get(live_server["url"] + "/api/project").json()
    assert stored["unit_system"] == "kN"
    assert stored["materials"][0]["variables"]["YOUNG_MODULUS"] == pytest.approx(2000.0)
    assert stored["loads"][0]["components"][1] == pytest.approx(-10.0)
    command(app_page, "units")
    assert "kN, m, t, s" in log_text(app_page)
    assert app_page.errors == []


def test_the_boundary_conditions_are_set_in_their_window_and_by_command(app_page, live_server):
    """The standard supports a new project has, and the dialog's whole-soil row given a
    dry pore pressure: each one write the server stores."""
    url = live_server["url"] + "/api/project"
    command(app_page, "boundary list")
    app_page.wait_for_function("document.querySelector('#cmd-log').innerText"
                               ".indexOf('fixed_bottom') >= 0", timeout=LONG)

    app_page.evaluate("App.runAction({action: 'boundaryConditions'})")
    # The window's Soil water grid is a bc-grid too: take the Whole soil row of the
    # conditions grid by its name, not as the last row of every grid.
    soil = app_page.locator(".boundary-conditions table.bc-grid:not(.bc-soil-water) tr").filter(
        has=app_page.locator("td:first-child", has_text="Whole soil"))
    soil.locator("select.bc-water").select_option("Uniform")
    soil.locator("input.bc-number").fill("0")
    app_page.get_by_role("button", name="Save").click()

    # The new project already has a hydrostatic pore pressure on the whole soil, so wait
    # for the server to hold the uniform one.
    def water(project):
        return [(c["on"], c["fluid_pressure_type"], c["value"])
                for c in project["boundary_conditions"] if c["kind"] == "water_pressure"]

    project = stored(app_page, url, lambda p: water(p) == [("domain", "Uniform", 0.0)])
    assert water(project) == [("domain", "Uniform", 0.0)]
    assert sum(c["kind"] == "displacement" for c in project["boundary_conditions"]) == 5

    assert app_page.errors == []


def test_a_line_drawn_in_the_section_splits_the_soil(app_page, live_server):
    """The Create line tool: two clicks, Enter, the exact points typed in its window, Save.
    The layer it crosses is two soil parts then, each with its own row, and the Delete
    joins them again."""
    url = live_server["url"] + "/api/project"
    answer = app_page.request.put(url, data=soil_lines.model().model_dump_json(),
                                  headers={"Content-Type": "application/json"})
    assert answer.status == 200
    app_page.evaluate("App.Viewport.refresh()")
    app_page.wait_for_function("(App.PROJECT.soil_body_keys || []).length === 2", timeout=LONG)

    app_page.evaluate("App.setMode('structures'); App.runAction({action: 'drawLine'})")
    box = app_page.locator("canvas").first.bounding_box()
    for across in (0.4, 0.6):
        app_page.mouse.click(box["x"] + box["width"] * across, box["y"] + box["height"] / 2)
    app_page.keyboard.press("Enter")

    rows = app_page.locator(".dialog .line-point")
    rows.first.wait_for(state="visible")
    for row, (x, y) in zip((rows.nth(0), rows.nth(1)), ((5, 0), (5, -4))):
        row.locator("input").nth(0).fill(str(x))
        row.locator("input").nth(1).fill(str(y))
    app_page.locator(".dialog button", has_text="Save").click()

    app_page.wait_for_function("(App.PROJECT.soil_body_keys || []).length === 3", timeout=LONG)
    stored = app_page.request.get(url).json()
    assert stored["soil_body_keys"] == ["soil_top__part1", "soil_top__part2", "soil_low"]
    assert stored["lines"][0]["points"] == [[5.0, 0.0], [5.0, -4.0]]
    tree = app_page.locator("#tree-model")
    tree.get_by_text("Top · Part 2").wait_for(state="visible")
    tree.get_by_text("Line 1").wait_for(state="visible")

    app_page.evaluate("App.Lines.remove('line_1')")
    app_page.wait_for_function("(App.PROJECT.soil_body_keys || []).length === 2", timeout=LONG)
    assert app_page.errors == []


def test_an_interface_is_drawn_along_a_line_and_its_direction_picks_the_face(
        app_page, live_server):
    """The Create interface tool: each typed point is moved onto a line of the model --
    here the built boundary between two layers, and a sheet pile -- and the way it is
    drawn picks the face: the face left of the drawing direction is the positive one."""
    url = live_server["url"] + "/api/project"
    project = soil_lines.model(**soil_lines.wall(points=((14.0, 0.0), (14.0, -8.0))))
    answer = app_page.request.put(url, data=project.model_dump_json(),
                                  headers={"Content-Type": "application/json"})
    assert answer.status == 200
    app_page.evaluate("App.Viewport.refresh()")
    app_page.wait_for_function("App.Viewport.builtSections() && App.PROJECT.beams.length",
                               timeout=LONG)
    app_page.evaluate("App.setMode('structures')")

    def draw(points):
        app_page.evaluate("App.runAction({action: 'interface'})")
        for x, y in points:
            command(app_page, f"{x:g} {y:g}")
        command(app_page, "")
        app_page.locator(".dialog .mesh-settings-message").wait_for(state="visible")
        return app_page.locator(".dialog .mesh-settings-message").inner_text()

    # Along the boundary between Top and Low, toward +x; the first point is typed 0.3 m
    # off it, and lands on it.
    note = draw([(2, -3.7), (8, -4)])
    assert "Drawn to the right: the positive interface, on the face above" in note
    app_page.locator(".dialog button", has_text="Save").click()
    held = stored(app_page, url, lambda p: len(p.get("interfaces") or []) == 1)
    (free,) = held["interfaces"]
    assert free["structure"] is None and free["side"] == "above"
    assert free["points"] == [[2.0, -4.0], [8.0, -4.0]]

    # Up the pile from its toe: the negative-going way, so its left face.
    note = draw([(14, -8), (14, 0)])
    assert "Drawn upward" in note and "left face of Pile" in note
    app_page.locator(".dialog button", has_text="Save").click()
    held = stored(app_page, url, lambda p: len(p.get("interfaces") or []) == 2)
    on_pile = held["interfaces"][1]
    assert on_pile["structure"] == "pile" and on_pile["side"] == "left"
    assert on_pile["stretch"] is None

    # The ground surface is the outer boundary, with soil on one side only: a point
    # typed on it lands on the nearest line inside the soil instead.
    app_page.evaluate("App.runAction({action: 'interface'})")
    command(app_page, "3 0")
    assert "Placed vertex at 3, -4" in log_text(app_page)
    app_page.keyboard.press("Escape")
    assert app_page.errors == []


def test_loads_are_drawn_on_the_lines_of_the_model(app_page, live_server):
    """The three load tools: each typed point is moved onto a line of the model. A point
    load lands on the boundary between two layers, a line load's second end is held on
    the line of its first, and a normal load that cuts across the soil is refused."""
    url = live_server["url"] + "/api/project"
    project = soil_lines.model(**soil_lines.wall(points=((14.0, 0.0), (14.0, -8.0))))
    answer = app_page.request.put(url, data=project.model_dump_json(),
                                  headers={"Content-Type": "application/json"})
    assert answer.status == 200
    app_page.evaluate("App.Viewport.refresh()")
    app_page.wait_for_function("App.Viewport.builtSections() && App.PROJECT.beams.length",
                               timeout=LONG)
    app_page.evaluate("App.setMode('structures')")

    def value(label):
        app_page.locator(".dialog").last.wait_for(state="visible")
        return app_page.evaluate("""(label) => {
            const dialogs = document.querySelectorAll('.dialog');
            const labels = dialogs[dialogs.length - 1].querySelectorAll('label.mesh-setting-label');
            const found = Array.from(labels).find((node) => node.textContent === label);
            return found ? found.nextElementSibling.value : null;
        }""", label)

    # Point load: typed 0.3 m above the boundary between Top and Low, it lands on it.
    app_page.evaluate("App.runAction({action: 'createPointLoad'})")
    command(app_page, "5 -3.7")
    assert (value("x"), value("y")) == ("5", "-4")
    assert (value("qx"), value("qy")) == ("0", "0"), "no force until one is given"
    app_page.locator(".dialog").last.locator(
        "xpath=.//label[normalize-space()='qy']/following-sibling::*[1]").fill("-50")
    app_page.locator(".dialog button", has_text="Save").click()
    held = stored(app_page, url, lambda p: len(p.get("loads") or []) == 1)
    assert (held["loads"][0]["x"], held["loads"][0]["y"]) == (5.0, -4.0)
    assert held["loads"][0]["components"] == [0.0, -50.0]

    # Line load: the first end lands on the ground; the second, typed nearer the
    # boundary between the layers, stays on the ground with the first.
    app_page.evaluate("App.runAction({action: 'createLineLoad'})")
    command(app_page, "2 -0.5")
    command(app_page, "8 -3.5")
    assert (value("x min"), value("x max"), value("y")) == ("2", "8", "0")
    app_page.locator(".dialog button", has_text="Save").click()
    held = stored(app_page, url, lambda p: len(p.get("loads") or []) == 2)
    line = held["loads"][1]
    assert (line["kind"], line["x0"], line["x1"], line["y"]) == ("line", 2.0, 8.0, 0.0)

    # Normal load: straight down from the ground to the boundary cuts across Top, and is
    # refused; along the boundary it is made.
    app_page.evaluate("App.runAction({action: 'createNormalLoad'})")
    for typed in ("3 0", "3 -4", ""):
        command(app_page, typed)
    assert "cuts across the soil" in log_text(app_page)
    app_page.evaluate("App.runAction({action: 'createNormalLoad'})")
    for typed in ("3 -3.8", "9 -4.2", ""):
        command(app_page, typed)
    rows = app_page.locator(".dialog .line-point")
    rows.first.wait_for(state="visible")
    assert [[rows.nth(i).locator("input").nth(k).input_value() for k in (0, 1)]
            for i in range(rows.count())] == [["3", "-4"], ["9", "-4"]]
    app_page.evaluate("""() => {
        const dialogs = document.querySelectorAll('.dialog');
        const labels = dialogs[dialogs.length - 1].querySelectorAll('label.mesh-setting-label');
        Array.from(labels).find((node) => node.textContent === 'Pressure')
          .nextElementSibling.value = '10';
    }""")
    app_page.locator(".dialog button", has_text="Save").click()
    held = stored(app_page, url, lambda p: len(p.get("normal_loads") or []) == 1)
    assert held["normal_loads"][0]["points"] == [[3.0, -4.0], [9.0, -4.0]]
    assert app_page.errors == []


def test_a_soil_surface_drawn_in_the_section_opens_its_window_on_the_corners(
        app_page, live_server):
    """Soil > Create soil surface… in 2D: three clicks and Enter draw the outline, and the
    soil-surface window opens with those corners in its table. Create builds the body
    from them."""
    url = live_server["url"] + "/api/project"
    answer = app_page.request.put(url, data=soil_lines.model().model_dump_json(),
                                  headers={"Content-Type": "application/json"})
    assert answer.status == 200
    app_page.evaluate("App.Viewport.refresh()")
    app_page.wait_for_function("(App.PROJECT.soil_body_keys || []).length === 2", timeout=LONG)

    app_page.evaluate("App.setMode('soil')")
    tool = app_page.locator('#toolrail .rail-btn[data-action="createSoilVolume"]')
    assert tool.get_attribute("aria-label") == "Create soil surface…"
    tool.click()
    box = app_page.locator("canvas").first.bounding_box()
    for across, down in ((0.4, 0.4), (0.6, 0.4), (0.5, 0.6)):
        app_page.mouse.click(box["x"] + box["width"] * across, box["y"] + box["height"] * down)
    app_page.keyboard.press("Enter")

    window = app_page.locator("#soil-volume-dialog")
    window.wait_for(state="visible")
    assert window.locator(".dlg-title").inner_text() == "Create soil surface"
    rows = window.locator(".soil-volume-row")
    assert rows.count() == 3
    corners = [[float(rows.nth(i).locator("input").nth(a).input_value()) for a in (0, 1)]
               for i in range(3)]
    assert len({tuple(c) for c in corners}) == 3, corners
    window.get_by_role("button", name="Create").click()
    window.wait_for(state="detached", timeout=LONG)

    stored_project = stored(app_page, url, lambda p: p.get("custom_parts"))
    part = stored_project["custom_parts"][0]
    assert part["label"] == "Soil surface"
    assert [v[:2] for v in part["recipe"]["vertices"]] == corners
    assert app_page.errors == []


def test_two_overlapping_soil_surfaces_are_intersected_from_the_viewport_menu(
        app_page, live_server):
    """Right-click a soil surface, Intersect with > the one it overlaps: the overlap becomes
    a soil surface of its own, of the material of the one right-clicked."""
    url = live_server["url"]
    answer = app_page.request.put(url + "/api/project",
                                  data=soil_lines.model().model_dump_json(),
                                  headers={"Content-Type": "application/json"})
    assert answer.status == 200
    for x0, material, label in ((2.0, "sand", "Bank"), (6.0, "grout", "Grout")):
        made = app_page.request.post(url + "/api/geometry/create", data={
            "kind": "polygon_extrude", "label": label, "material": material,
            "vertices": [[x0, -6, 0], [x0 + 6, -6, 0], [x0 + 6, -2, 0], [x0, -2, 0]],
            "extrusion": [0, 0, 10]})
        assert made.status == 200, made.text()
    app_page.evaluate("App.Model.load().then(function () { return App.Viewport.refresh(); })")
    app_page.wait_for_function("(App.PROJECT.custom_parts || []).length === 2", timeout=LONG)

    app_page.evaluate("App.viewportContextMenu({ clientX: 300, clientY: 300, "
                      "preventDefault: function () {} }, 'drawn_0')")
    app_page.locator(".menu .menu-item", has_text="Intersect with").hover()
    app_page.locator(".menu .menu-item", has_text="Grout").click()

    project = stored(app_page, url + "/api/project",
                     lambda p: len(p.get("custom_parts") or []) == 3)
    assert [(p["label"], p["mat"]) for p in project["custom_parts"]] == [
        ("Bank", "sand"), ("Grout", "grout"), ("Bank & Grout", "sand")]
    app_page.wait_for_function("(App.PROJECT.custom_parts || []).length === 3", timeout=LONG)
    assert app_page.errors == []


def open_project(page, url: str, project) -> None:
    """`project` on the server and in the page, with no step to undo yet."""
    answer = page.request.put(url + "/api/project", data=project.model_dump_json(),
                              headers={"Content-Type": "application/json"})
    assert answer.status == 200
    page.evaluate("App.Viewport.refresh()")
    page.wait_for_function("keys => JSON.stringify(App.PROJECT.soil_body_keys || [])"
                           " === JSON.stringify(keys)", arg=project.soil_body_keys, timeout=LONG)
    page.evaluate("App.History.reset()")


def tree_row(page, label: str):
    """The Model explorer's row whose text starts with `label`."""
    return page.locator("#tree-model .tree-row").filter(
        has=page.locator(".tree-label", has_text=label)).first


def tree_label(page, label: str) -> str:
    return tree_row(page, label).locator(".tree-label").inner_text()


def wait_tree_label(page, text: str) -> None:
    """The Model explorer is built again once the viewport has redrawn the change."""
    page.locator("#tree-model .tree-label", has_text=text).first.wait_for(state="visible")


def panel_button(page, text: str):
    return page.locator("#grid-selection button", has_text=text)


def rename_body(page, row: str, name: str) -> None:
    """Select the body's row and rename it with the button in its panel. The window starts
    with the name the row shows."""
    tree_row(page, row).click()
    panel_button(page, "Rename…").click()
    window = page.locator("#modal-layer .name-dialog-window")
    assert window.locator("input[name=name]").input_value() == row
    window.locator("input[name=name]").fill(name)
    window.get_by_role("button", name="OK").click()
    window.wait_for(state="detached")


def press(page, keys: str) -> None:
    """A shortcut, with the focus on the model rather than in a box."""
    page.locator("#viewport canvas#scene").click(position={"x": 5, "y": 5})
    page.keyboard.press(keys)


def test_a_soil_part_is_renamed_in_its_panel(app_page, live_server):
    """The row, the label the project publishes and the deck's part all take the new name;
    the key stays, so the stages that name it still do."""
    url = live_server["url"]
    open_project(app_page, url, soil_lines.model(lines=[soil_lines.PIT_SIDE]))
    keys = app_page.evaluate("App.PROJECT.soil_body_keys")

    rename_body(app_page, "Top · Part 1", "Pit")

    app_page.wait_for_function(
        "App.PROJECT.soil_body_labels.soil_top__part1 === 'Pit'", timeout=LONG)
    tree_row(app_page, "Pit").wait_for(state="visible")
    app_page.wait_for_function(
        "document.querySelector('#grid-selection .pgrid-header').innerText.trim() === 'Pit'",
        timeout=LONG)
    stored = app_page.request.get(url + "/api/project").json()
    assert stored["soil_body_keys"] == keys
    assert stored["soil_body_labels"]["soil_top__part1"] == "Pit"
    mdpa = app_page.request.post(url + "/api/export/mdpa", data={}).json()["mdpa"]
    assert "Begin SubModelPart Top_Pit" in mdpa.splitlines()
    assert "Top_Part_1" not in mdpa
    assert app_page.errors == []


def test_a_soil_layer_is_renamed_from_the_model_explorer_menu(app_page, live_server):
    """Right-click, Rename…: the app's Rename window, not the browser's prompt."""
    url = live_server["url"]
    layer = app_page.evaluate("App.LAYERS[0]")
    key = "soil_" + layer["id"]
    row = app_page.locator(f'#tree-model .tree-row[data-obj="{key}"]')
    row.click(button="right")
    app_page.locator(".menu .menu-item", has_text="Rename…").click()
    window = app_page.locator("#modal-layer .name-dialog-window")
    assert window.locator("input[name=name]").input_value() == layer["name"]
    window.locator("input[name=name]").fill("Clay top")
    window.get_by_role("button", name="OK").click()
    window.wait_for(state="detached")

    # The page renames the layer first and then sends the change to the server.
    app_page.wait_for_function("App.LAYERS[0].name === 'Clay top'", timeout=LONG)
    project = stored(app_page, url + "/api/project",
                     lambda p: p["layers"][0]["name"] == "Clay top")
    assert project["layers"][0]["name"] == "Clay top"
    assert app_page.errors == []


def test_a_soil_part_takes_its_own_material_and_gives_it_back(app_page, live_server):
    url = live_server["url"]
    open_project(app_page, url, soil_lines.model(lines=[soil_lines.PIT_SIDE]))
    tree_row(app_page, "Top · Part 1").click()
    material = app_page.locator("#grid-selection .pgrid-row", has_text="Material")
    assert material.locator("option").all_inner_texts() == [
        m["name"] for m in app_page.evaluate("App.MATERIALS")]
    assert material.locator("select").input_value() == "sand"

    material.locator("select").select_option("grout")

    app_page.wait_for_function(
        "App.PROJECT.soil_body_materials.soil_top__part1 === 'grout'", timeout=LONG)
    wait_tree_label(app_page, "Soil grout")
    assert tree_label(app_page, "Top · Part 1").endswith("Soil grout")
    assert tree_label(app_page, "Top · Part 2").endswith("Soil sand")
    stored = app_page.request.get(url + "/api/project").json()
    assert stored["soil_body_materials"]["soil_top__part1"] == "grout"

    material.locator("select").select_option("sand")

    app_page.wait_for_function(
        "App.PROJECT.soil_body_materials.soil_top__part1 === 'sand'", timeout=LONG)
    app_page.locator("#tree-model .tree-label", has_text="Soil grout").wait_for(
        state="detached")
    assert tree_label(app_page, "Top · Part 1").endswith("Soil sand")
    stored = app_page.request.get(url + "/api/project").json()
    assert [body["mat"] for body in stored["bodies"]] == ["sand", "sand"]
    assert app_page.errors == []


def soil_span(page, key: str) -> list[float]:
    """Where the viewport draws a soil part, from left to right."""
    return page.evaluate("""key => {
        const box = App.Viewport.boundsOf(App.Viewport.getScene().getObjectByName(key));
        return [Math.round(box.min.x * 100) / 100, Math.round(box.max.x * 100) / 100]; }""",
                         key)


def test_a_line_opened_from_its_row_is_moved_and_the_parts_follow(app_page, live_server):
    url = live_server["url"]
    open_project(app_page, url, soil_lines.model(lines=[soil_lines.PIT_SIDE]))
    keys = app_page.evaluate("App.PROJECT.soil_body_keys")
    assert soil_span(app_page, "soil_top__part1") == [0, 5]
    assert soil_span(app_page, "soil_top__part2") == [5, 20]

    tree_row(app_page, "Pit side").click()
    panel_button(app_page, "Edit line…").click()
    top = app_page.locator(".dialog .line-point").first
    top.locator("input").nth(0).fill("8")
    app_page.locator(".dialog button", has_text="Save").click()

    app_page.wait_for_function("App.PROJECT.lines[0].points[0][0] === 8", timeout=LONG)
    app_page.wait_for_function("!document.querySelector('.dialog .line-point')", timeout=LONG)
    stored = app_page.request.get(url + "/api/project").json()
    assert stored["lines"][0]["points"] == [[8.0, 0.0], [5.0, -4.0]]
    assert stored["soil_body_keys"] == keys
    assert soil_span(app_page, "soil_top__part1") == [0, 8]
    assert soil_span(app_page, "soil_top__part2") == [5, 20]
    assert app_page.errors == []


def test_a_saved_line_and_a_renamed_part_are_undone_and_redone(app_page, live_server):
    url = live_server["url"]
    open_project(app_page, url, soil_lines.model())
    app_page.evaluate("App.setMode('structures');"
                      " App.Lines.typed()")
    rows = app_page.locator(".dialog .line-point")
    rows.first.wait_for(state="visible")
    for row, (x, y) in zip((rows.nth(0), rows.nth(1)), ((5, 0), (5, -4))):
        row.locator("input").nth(0).fill(str(x))
        row.locator("input").nth(1).fill(str(y))
    app_page.locator(".dialog button", has_text="Save").click()
    app_page.wait_for_function("App.PROJECT.soil_body_keys.length === 3", timeout=LONG)
    keys = app_page.evaluate("App.PROJECT.soil_body_keys")

    press(app_page, "Control+z")
    app_page.wait_for_function("App.PROJECT.soil_body_keys.length === 2", timeout=LONG)
    stored = app_page.request.get(url + "/api/project").json()
    assert stored.get("lines", []) == [] and stored["soil_body_keys"] == ["soil_top", "soil_low"]
    tree_row(app_page, "Line 1").wait_for(state="detached")

    press(app_page, "Control+y")
    app_page.wait_for_function("App.PROJECT.soil_body_keys.length === 3", timeout=LONG)
    assert app_page.request.get(url + "/api/project").json()["soil_body_keys"] == keys
    tree_row(app_page, "Line 1").wait_for(state="visible")

    rename_body(app_page, "Top · Part 1", "Pit")
    app_page.wait_for_function(
        "App.PROJECT.soil_body_labels.soil_top__part1 === 'Pit'", timeout=LONG)

    press(app_page, "Control+z")
    app_page.wait_for_function(
        "App.PROJECT.soil_body_labels.soil_top__part1 === 'Top · Part 1'", timeout=LONG)
    tree_row(app_page, "Top · Part 1").wait_for(state="visible")

    press(app_page, "Control+y")
    app_page.wait_for_function(
        "App.PROJECT.soil_body_labels.soil_top__part1 === 'Pit'", timeout=LONG)
    stored = app_page.request.get(url + "/api/project").json()
    assert stored["soil_body_keys"] == keys
    assert stored["soil_body_labels"]["soil_top__part1"] == "Pit"
    assert app_page.errors == []


def test_the_delete_of_a_line_a_stage_needs_asks_first(app_page, live_server, tmp_path):
    """The window names the stage. Cancel keeps everything, and OK makes the project that
    `kratos-cli line remove --from-stages` makes; without the flag that command refuses."""
    from cli.terminal.main import main
    from core import session
    from core.model.schemas import Stage

    url = live_server["url"]
    project = soil_lines.model(lines=[soil_lines.PIT_SIDE], stages=[
        Stage(id="dig", name="Dig", deactivate=["soil_top__part1"])])
    open_project(app_page, url, project)
    before = app_page.request.get(url + "/api/project").json()
    window = app_page.locator("#modal-layer .dialog")

    tree_row(app_page, "Pit side").click()
    panel_button(app_page, "Delete line").click()
    window.wait_for(state="visible")
    assert "Dig: " in window.inner_text(), "the stage that loses a part is named"
    window.get_by_role("button", name="Cancel").click()
    window.wait_for(state="detached")
    assert app_page.request.get(url + "/api/project").json() == before

    # The same from the keyboard, and then OK.
    tree_row(app_page, "Pit side").click()
    app_page.keyboard.press("Delete")
    window.wait_for(state="visible")
    window.get_by_role("button", name="OK").click()
    after = stored(app_page, url + "/api/project", lambda p: not p.get("lines"))

    path = session.save(project, tmp_path / "pit.json")
    assert main(["line", str(path), "remove", "pit_side"]) == 1
    assert main(["line", str(path), "remove", "pit_side", "--from-stages"]) == 0
    by_cli = session.load(path)
    assert not after.get("lines") and not by_cli.lines
    assert [stage["deactivate"] for stage in after["stages"]] == [[]]
    assert [stage.deactivate for stage in by_cli.stages] == [[]]
    assert after["soil_body_keys"] == list(by_cli.soil_body_keys)
    app_page.wait_for_function("document.querySelector('#cmd-log').innerText"
                               ".includes('Deleted line Pit side.')", timeout=LONG)
    assert app_page.errors == []
