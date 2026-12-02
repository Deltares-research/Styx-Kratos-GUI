"""The CROW GUI tutorial (`docs/gui_tutorials/CROW_case.md`): the excavation wall with
Mohr-Coulomb soils, built from an empty project through the GUI's windows.

It builds the model of `tests/models/crow.py`, and takes every number a reader types from
there, so the two cannot drift apart. `tests/e2e/test_gui_tutorials.py` holds the deck it
gives to that model's deck.

The soil bodies the two lines cut out of the top layers are numbered by the GUI (Part 1,
Part 2, ...). The step that renames them names each one by its number, as a reader sees it
in the Model explorer.
"""

from __future__ import annotations

from tests.e2e.tutorials.harness import (LONG, TOOL, Step, Tour,
                                         field, fill, menu, mode, project, rail, rail_tool,
                                         rename,
                                         tool, tree_row, tree_rows, type_command,
                                         window, window_fits)
from tests.models import crow

MODEL = crow.project(crow.MOHR_COULOMB)
PAGE = "CROW_case.md"


def _by_id(items, key):
    return next(item for item in items if item.id == key)


# ── 1. The project ─────────────────────────────────────────────────────────

def new_project(tour: Tour) -> None:
    page = tour.page
    tool(tour, "newProject")
    window(page).locator("input[name=name]").fill(MODEL.name)
    tour.picture(mark=TOOL.format("newProject"))
    window(page).get_by_role("button", name="OK").click()
    tour.until(f"App.PROJECT.name === {MODEL.name!r}")
    # A new project is a 2D section already: no need to press 2D.
    tour.until("App.PROJECT.dimension === 2 && App.state.modelMode === '2d'")
    # The size of the soil block is a project property.
    tour.settle()
    page.locator("#menubar").get_by_text("File", exact=True).click()
    page.locator(".menu-item", has_text="Project properties…").click()
    d = MODEL.domain
    window(page).locator("input[name=x1]").fill(f"{d.x1:g}")
    window(page).locator("input[name=y0]").fill(f"{d.y_bottom:g}")
    tour.picture("properties", mark=[field(page, "x max"), field(page, "y min")])
    window(page).get_by_role("button", name="OK").click()
    tour.until(f"App.PROJECT.domain.x1 === {d.x1} && App.PROJECT.domain.y_bottom === {d.y_bottom}")


def project_is_new(tour: Tour) -> None:
    got = project(tour)
    assert got["name"] == MODEL.name and got["dimension"] == 2
    assert got["gravity_acceleration"] == MODEL.gravity_acceleration
    d = got["domain"]
    assert (d["x0"], d["x1"], d["y_bottom"], d["y_top"]) == \
        (MODEL.domain.x0, MODEL.domain.x1, MODEL.domain.y_bottom, MODEL.domain.y_top)


# ── 2. The soils ───────────────────────────────────────────────────────────

def _put_variable(tour: Tour, props, variable: str, value) -> None:
    """One variable of the soil: in its own field, or in the Add row for one the window
    does not list."""
    control = props.locator(f'[data-variable="{variable}"]')
    if control.count():
        control = control.first
        kind = control.evaluate("e => e.tagName + ':' + (e.type || '')")
        if kind.startswith("SELECT"):
            control.select_option(str(value))
        elif kind.endswith("checkbox"):
            control.set_checked(bool(value))
        else:
            fill(control, repr(value))
    else:
        props.locator('[data-field="new-variable"]').fill(variable)
        props.locator('[data-field="new-value"]').fill(
            "false" if value is False else value if isinstance(value, str) else repr(value))
        props.locator('[data-action="add-variable"]').click()
    tour.settle()


def soils(tour: Tour) -> None:
    page = tour.page
    mode(tour, "soil")
    rail(tour, "materials")
    window(page).locator('[data-action="create-soil"]').wait_for()
    tour.picture(mark=[rail_tool("materials"),
                       window(page).locator('[data-action="create-soil"]')])
    for soil in MODEL.materials:
        # Create soil opens the new soil's properties at once.
        window(page).locator('[data-action="create-soil"]').click()
        props = window(page)
        props.locator('[data-field="name"]').wait_for()
        fill(props.locator('[data-field="name"]'), soil.name)
        props.locator('[data-field="color"]').fill(soil.color)
        props.locator('[data-field="soil-model"]').select_option(label=crow.MOHR_COULOMB)
        tour.settle()
        for variable, value in soil.variables.items():
            _put_variable(tour, props, variable, value)
        fill(props.locator('[data-field="rInter"]'), repr(soil.r_inter))
        tour.settle()
        # The first soil from the top of its window and at its strength; the second
        # only from the top, as the page says to do the same.
        tour.picture(soil.id, of=props)
        if soil is MODEL.materials[0]:
            tour.picture(f"{soil.id}_strength", of=props, mark=[
                props.locator('[data-variable="GEO_COHESION"]'),
                props.locator('[data-variable="GEO_FRICTION_ANGLE"]'),
                props.locator('[data-variable="GEO_DILATANCY_ANGLE"]'),
                props.locator('[data-variable="K0_NC"]'),
                props.locator('[data-field="rInter"]')])
        props.get_by_role("button", name="Close").click()
    window(page).get_by_role("button", name="OK").click()
    tour.until(f"App.PROJECT.materials.length === {len(MODEL.materials)}")


def two_soils(tour: Tour) -> None:
    got = {m["name"]: m for m in project(tour)["materials"]}
    for soil in MODEL.materials:
        assert got[soil.name]["constitutive_law"] == soil.constitutive_law
        assert got[soil.name]["variables"] == soil.variables, soil.name
        assert abs(got[soil.name]["r_inter"] - soil.r_inter) < 1e-12


# ── 3. The layers ──────────────────────────────────────────────────────────

def layers(tour: Tour) -> None:
    page = tour.page
    rail(tour, "soilLayers")
    dialog = window(page)
    for _ in MODEL.layers:
        dialog.locator(".lay-toolbar button", has_text="Add").first.click()
    rows = dialog.locator(".lay-table tbody tr")
    rows.nth(len(MODEL.layers) - 1).wait_for()
    soil_names = {m.id: m.name for m in MODEL.materials}
    for index, layer in enumerate(MODEL.layers):
        row = rows.nth(index)
        fill(row.locator("input").nth(0), layer.name)
        row.locator("select").select_option(label=soil_names[layer.mat])
        fill(row.locator("input").nth(2), f"{layer.bottom:g}")
    tour.picture(mark=rail_tool("soilLayers"))
    dialog.locator(".dlg-foot .btn-primary").click()
    tour.until(f"App.PROJECT.layers.length === {len(MODEL.layers)}")
    tour.settle()


def three_layers(tour: Tour) -> None:
    got = project(tour)
    assert [(lay["name"], lay["top"], lay["bottom"]) for lay in got["layers"]] == \
        [(lay.name, lay.top, lay.bottom) for lay in MODEL.layers]
    assert (got["domain"]["x0"], got["domain"]["x1"]) == (MODEL.domain.x0, MODEL.domain.x1)


# ── 4. The water ───────────────────────────────────────────────────────────

WATER = _by_id(MODEL.boundary_conditions, "pore_pressure")


def water(tour: Tour) -> None:
    page = tour.page
    mode(tour, "flow")
    menu(tour, "Flow conditions", "New flow condition…")
    field(page, "Name").fill(WATER.name)
    field(page, "Condition").select_option("Water pressure")
    field(page, "Where").select_option(label="Whole soil")
    field(page, "Type").select_option(WATER.fluid_pressure_type)
    field(page, "Reference level").fill(f"{WATER.reference_coordinate:g}")
    window_fits(tour)
    tour.picture()
    window(page).get_by_role("button", name="Save").click()
    tour.until(f"App.PROJECT.boundary_conditions.some(b => b.name === {WATER.name!r})")


def water_condition(tour: Tour) -> None:
    (got,) = [b for b in project(tour)["boundary_conditions"] if b["name"] == WATER.name]
    assert got["on"] == "domain"
    assert got["reference_coordinate"] == WATER.reference_coordinate


# ── 5. The wall ────────────────────────────────────────────────────────────

WALL = MODEL.beams[0]
WALL_SECTION = _by_id(MODEL.beam_sections, WALL.section)


def wall(tour: Tour) -> None:
    page = tour.page
    mode(tour, "structures")
    # Drawn: each point typed in the command box, then Enter in the empty box. The
    # window opens on the drawn points.
    rail(tour, "createSheetPile")
    for x, y in WALL.points:
        type_command(tour, f"{x:g} {y:g}")
    type_command(tour, "")
    field(page, "Name").wait_for()
    for label, value in [("Name", WALL.name), *WALL_SECTION.variables.items(),
                         ("Spacing", WALL_SECTION.spacing)]:
        field(page, label).fill(repr(value) if isinstance(value, float) else str(value))
    window_fits(tour)
    tour.picture(mark=rail_tool("createSheetPile"))
    window(page).get_by_role("button", name="Save").click()
    tour.until("(App.PROJECT.beams || []).length === 1")


def one_wall(tour: Tour) -> None:
    got = project(tour)
    (beam,) = got["beams"]
    assert [tuple(p) for p in beam["points"]] == [tuple(p) for p in WALL.points]
    (section,) = got["beam_sections"]
    assert section["variables"] == WALL_SECTION.variables


# ── 6. The lines, and the soil bodies they make ────────────────────────────

def lines(tour: Tour) -> None:
    page = tour.page
    # Each drawn: each point typed in the command box, then Enter in the empty box.
    for index, line in enumerate(MODEL.lines, start=1):
        rail(tour, "drawLine")
        for x, y in line.points:
            type_command(tour, f"{x:g} {y:g}")
        if index == 1:
            tour.picture("drawn", mark=[rail_tool("drawLine"), "#cmd-entry"])
        type_command(tour, "")
        field(page, "Name").wait_for()
        field(page, "Name").fill(line.name)
        if index == 1:
            tour.picture("drawn_window", of=window(page))
        window(page).get_by_role("button", name="Save").click()
        tour.until(f"(App.PROJECT.lines || []).length === {index}")


BODY_NAMES = [
    # (the label the GUI gives the body, the name the model gives it)
    ("Soil_Top · Part 3", "lift 1"),
    ("Soil_Top · Part 1", "lift 2"),
    ("Soil_Top · Part 4", "lift 3"),
    ("Soil_Top · Part 2", "retained"),
    ("Soil_Middle · Part 1", "below the pit"),
    ("Soil_Middle · Part 2", "retained"),
]


def name_the_bodies(tour: Tour) -> None:
    tree_row(tour.page, BODY_NAMES[0][0]).wait_for()
    page = tour.page
    tour.picture("before", mark=[tree_row(page, label) for label, _ in BODY_NAMES])
    for index, (label, name) in enumerate(BODY_NAMES):
        rename(tour, label, name, picture="rename" if index == 0 else "")
    # A renamed part is shown by its name alone; both parts called `retained` are marked.
    tour.picture("after", mark=[tree_rows(page, name)
                                for name in dict.fromkeys(name for _, name in BODY_NAMES)])


def bodies_named(tour: Tour) -> None:
    """The names only: the deck at the end shows each name is on the right piece."""
    got = project(tour)
    layer = {lay["id"]: lay["name"] for lay in got["layers"]}
    want_layer = {lay.id: lay.name for lay in MODEL.layers}
    assert sorted((layer[b["layer"]], b["name"]) for b in got["bodies"]) == \
        sorted((want_layer[b.layer], b.name) for b in MODEL.bodies)


# ── 7. The strut ───────────────────────────────────────────────────────────

STRUT = MODEL.anchors[0]
STRUT_SECTION = _by_id(MODEL.anchor_sections, STRUT.section)


def strut(tour: Tour) -> None:
    page = tour.page
    # Drawn: the head typed in the command box, then the tail. The window opens on the
    # drawn strut once its tail is placed.
    rail(tour, "createAnchor")
    for x, y in (STRUT.head, STRUT.tail):
        type_command(tour, f"{x:g} {y:g}")
    field(page, "Name").wait_for()
    typed = [("Name", STRUT.name),
             *STRUT_SECTION.variables.items(), ("Spacing", STRUT_SECTION.spacing)]
    for label, value in typed:
        field(page, label).fill(value if isinstance(value, str) else f"{value:g}")
    # The strut's head is a node of the wall; its far end is a fixed support, not a node
    # of the soil.
    assert field(page, "Head end").input_value() == STRUT.head_end == "free"
    field(page, "Tail end").select_option(STRUT.tail_end)
    window_fits(tour)
    tour.picture(mark=rail_tool("createAnchor"))
    window(page).get_by_role("button", name="Save").click()
    tour.until("(App.PROJECT.anchors || []).length === 1")
    tour.settle()
    # A tendon's numbers are its material's, changed in the Structural materials window:
    # in the stage on screen the Selection explorer only shows them.
    page.locator("#grid-selection button", has_text="Structural materials").click()
    materials = window(page)
    materials.locator("button", has_text="No tension limit").click()
    tour.picture("limits", of=materials,
                 mark=materials.locator(".pgrid-row").filter(has_text="Tension limit"))
    materials.get_by_role("button", name="OK").click()
    tour.until("(App.PROJECT.anchor_sections || [])"
               ".every(s => s.tension_limit === null || s.tension_limit === undefined)")
    tour.settle()


def one_strut(tour: Tour) -> None:
    got = project(tour)
    (anchor,) = got["anchors"]
    assert anchor["name"] == STRUT.name
    assert tuple(anchor["head"]) == STRUT.head and tuple(anchor["tail"]) == STRUT.tail
    assert anchor["head_end"] == STRUT.head_end == "free"
    assert anchor["tail_end"] == STRUT.tail_end == "fixed"

    (section,) = got["anchor_sections"]
    assert section["variables"] == STRUT_SECTION.variables
    assert section.get("tension_limit") is STRUT_SECTION.tension_limit is None
    assert section.get("compression_limit") is STRUT_SECTION.compression_limit is None


# ── 8. The interface ───────────────────────────────────────────────────────

CONTACT = MODEL.interfaces[0]
CONTACT_SECTION = _by_id(MODEL.interface_sections, CONTACT.section)


def interface(tour: Tour) -> None:
    page = tour.page
    # Drawn down the wall: its top, then its toe, typed in the command box, then Enter in
    # the empty box. Drawn down, it is the positive interface; Side makes it both.
    rail(tour, "interface")
    for x, y in WALL.points:
        type_command(tour, f"{x:g} {y:g}")
    type_command(tour, "")
    field(page, "Name").wait_for()
    field(page, "Name").fill(CONTACT.name)
    field(page, "Side").select_option("both")
    window_fits(tour)
    tour.picture("window", mark=rail_tool("interface"))
    window(page).get_by_role("button", name="Save").click()
    tour.until("(App.PROJECT.interfaces || []).length === 1")
    tour.settle()
    # A new contact already has the CROW values: the stiffness from the soil, each soil's
    # own R_inter and a virtual thickness of 1 m. Only the law is chosen, in the
    # Structural materials window, where a contact's numbers change.
    page.locator("#grid-selection button", has_text="Structural materials").click()
    materials = window(page)

    def row(label: str):
        return materials.locator(".pgrid-row").filter(
            has=page.locator(f"xpath=./*[1][starts-with(normalize-space(), '{label}')]")).first

    row("Law").locator("select").first.select_option(label="Coulomb")
    tour.picture("contact", of=materials,
                 mark=[row("Law"), row("Stiffness"), row("R_inter"),
                       row("Virtual thickness")])
    materials.get_by_role("button", name="OK").click()
    tour.until("(App.PROJECT.interface_sections || [])"
               f".every(s => s.constitutive_law === '{CONTACT_SECTION.constitutive_law}')")
    tour.settle()


def one_interface(tour: Tour) -> None:
    got = project(tour)
    (section,) = got["interface_sections"]
    assert section["constitutive_law"] == CONTACT_SECTION.constitutive_law
    assert section["virtual_thickness"] == CONTACT_SECTION.virtual_thickness
    assert section.get("r_inter") is None and section.get("material") is None
    # Both stiffnesses left to the export, which derives G / t and 10 G / t.
    assert "INTERFACE_NORMAL_STIFFNESS" not in section["variables"]
    assert "INTERFACE_SHEAR_STIFFNESS" not in section["variables"]


# ── 9. The loads ───────────────────────────────────────────────────────────

SURCHARGE = MODEL.loads[0]


def loads(tour: Tour) -> None:
    page = tour.page
    # Drawn: each end typed in the command box. The window opens on the drawn load once
    # its second end is placed.
    rail(tour, "loads", "Draw line load (2D section)")
    type_command(tour, f"{SURCHARGE.x0:g} {SURCHARGE.y:g}")
    type_command(tour, f"{SURCHARGE.x1:g} {SURCHARGE.y:g}")
    field(page, "Name").wait_for()
    for label, value in [("Name", SURCHARGE.name),
                         ("qx", SURCHARGE.components[0]), ("qy", SURCHARGE.components[1])]:
        field(page, label).fill(value if isinstance(value, str) else f"{value:g}")
    window_fits(tour)
    tour.picture("surcharge", mark=rail_tool("loads"))
    window(page).get_by_role("button", name="Save").click()
    tour.until("(App.PROJECT.loads || []).length === 1")
    for index, load in enumerate(MODEL.normal_loads, start=1):
        # Drawn too: each point typed, then Enter in the empty box.
        rail(tour, "loads", "Draw normal load")
        for x, y in load.points:
            type_command(tour, f"{x:g} {y:g}")
        type_command(tour, "")
        field(page, "Name").wait_for()
        field(page, "Name").fill(load.name)
        field(page, "Type").select_option(load.fluid_pressure_type)
        field(page, "Reference level").fill(f"{load.reference_coordinate:g}")
        window_fits(tour)
        if index == 1:
            tour.picture("water", mark=[rail_tool("loads"), field(page, "Reference level")])
        window(page).get_by_role("button", name="Save").click()
        tour.until(f"(App.PROJECT.normal_loads || []).length === {index}")


def all_loads(tour: Tour) -> None:
    got = project(tour)
    (load,) = got["loads"]
    assert (load["x0"], load["x1"], tuple(load["components"])) == \
        (SURCHARGE.x0, SURCHARGE.x1, SURCHARGE.components)
    assert [[tuple(p) for p in n["points"]] for n in got["normal_loads"]] == \
        [[tuple(p) for p in n.points] for n in MODEL.normal_loads]


# ── 10. The mesh ───────────────────────────────────────────────────────────

def mesh(tour: Tour) -> None:
    page = tour.page
    mode(tour, "mesh")
    dialog = page.locator("#mesh-settings-dialog")
    if not dialog.count():
        rail(tour, "meshSettings")
    dialog.wait_for()
    dialog.locator("[name=element_size]").fill(f"{MODEL.mesh.element_size:g}")
    wall_row = dialog.locator("label.mesh-body-row").filter(has_text=WALL.name)
    wall_row.locator(".mesh-structure-size").fill(f"{MODEL.mesh.body_sizes['sheetpile']:g}")
    wall_row.locator(".mesh-structure-band").fill(f"{MODEL.mesh.size_bands['sheetpile']:g}")
    tour.picture("window", mark=wall_row)
    dialog.get_by_role("button", name="Apply and generate").click()
    tour.until("App.Viewport.hasMesh && App.Viewport.hasMesh()", timeout=LONG)
    tour.picture("mesh")


def meshed(tour: Tour) -> None:
    got = project(tour)["mesh"]
    assert got["element_size"] == MODEL.mesh.element_size
    assert got["order"] == MODEL.mesh.order
    assert list(got["body_sizes"].values()) == [MODEL.mesh.body_sizes["sheetpile"]]
    assert list(got["size_bands"].values()) == [MODEL.mesh.size_bands["sheetpile"]]


# ── 11. The stages ─────────────────────────────────────────────────────────

INITIAL_OFF = [WALL.name, STRUT.name, CONTACT.name, SURCHARGE.name,
               *(load.name for load in MODEL.normal_loads)]

WATER_1, WATER_2, WATER_3 = (load.name for load in MODEL.normal_loads)

SWITCHES = [
    # (what the stage switches on, what it switches off), by Model explorer label
    ([], []),
    ([WALL.name, CONTACT.name, SURCHARGE.name], []),
    ([WATER_1], ["lift 1"]),
    ([STRUT.name], []),
    ([WATER_2], ["lift 2", WATER_1]),
    ([WATER_3], ["lift 3", WATER_2]),
]
"""For each stage after the initial one: the null step switches nothing."""

STRESS_INITIALISATION = {"K0": "K0 procedure", "gravity": "Gravity loading", "none": "None"}


STAGE_LIST = "#stage-picker"
"""The stage list beside the mode tabs: the stage Soil, Structures and Flow conditions show."""


def _choose_stage(tour: Tour, name: str) -> None:
    """Choose the stage `name` in the stage list beside the mode tabs."""
    stage = next(s for s in project(tour)["stages"] if s["name"] == name)
    tour.page.locator(STAGE_LIST).click()
    tour.page.locator(f".stage-picker-option[data-value={stage['id']!r}]").click()
    tour.until(f"App.state.phase === {stage['id']!r}")
    tour.settle()


def _switch_in(tour: Tour, name: str, on: list[str], off: list[str]) -> None:
    """In the Structures tab, with stage `name` chosen, switch the rows `on` and `off`."""
    mode(tour, "structures")
    _choose_stage(tour, name)
    for label in on:
        _switch(tour, label, True)
    for label in off:
        _switch(tour, label, False)


def _switch(tour: Tour, label: str, on: bool) -> None:
    """The check box of a Model explorer row: is the object there in the chosen stage."""
    eye = tree_row(tour.page, label).locator(".tree-eye")
    if ("off" not in (eye.get_attribute("class") or "")) != on:
        eye.click()
        tour.settle()


def _pick_stage(tour: Tour, name: str) -> None:
    tour.page.locator(".phase-list .phase-row").filter(has_text=name).first.click()
    tour.settle()


def _stage_row(dialog, label: str):
    """The row of the Stages window whose key is exactly `label`."""
    return dialog.locator(".pgrid-row").filter(
        has=dialog.page.locator(".pgrid-key", has_text=label))


def _type_in_stage(tour: Tour, dialog, label: str, text: str) -> None:
    box = _stage_row(dialog, label).locator("input").first
    box.fill(text)
    box.press("Enter")
    tour.settle()


def _open_stages(tour: Tour):
    tour.page.locator(".stage-toolbar button", has_text="Stages…").click()
    dialog = window(tour.page)
    _stage_row(dialog, "Name").locator("input").first.wait_for()
    return dialog


def stages(tour: Tour) -> None:
    page = tour.page
    mode(tour, "staged")
    add = page.locator('.stage-toolbar .tbtn[data-action="addStage"]')
    first = MODEL.stages[0]
    # A new project has its initial stage already, with gravity loading.
    assert [stage["name"] for stage in project(tour)["stages"]] == [first.name]
    _pick_stage(tour, first.name)
    dialog = _open_stages(tour)
    stresses = _stage_row(dialog, "Stress initialisation").locator("select")
    stresses.select_option(label=STRESS_INITIALISATION[first.stress_initialisation])
    tour.settle()
    tour.picture("window", of=dialog, mark=_stage_row(dialog, "Stress initialisation"))
    dialog.get_by_role("button", name="Close").click()
    _switch_in(tour, first.name, [], INITIAL_OFF)
    tour.picture("initial", mark=[STAGE_LIST, *(tree_row(page, label) for label in INITIAL_OFF)])
    for number, (stage, (on, off)) in enumerate(zip(MODEL.stages[1:], SWITCHES), start=2):
        mode(tour, "staged")
        add.click()
        tour.until(f"App.PROJECT.stages.length === {number}")
        tour.settle()
        dialog = _open_stages(tour)
        _type_in_stage(tour, dialog, "Name", stage.name)
        _type_in_stage(tour, dialog, "Max iterations", str(stage.max_iterations))
        _type_in_stage(tour, dialog, "Tolerated error", f"{stage.tolerated_error:g}")
        reset = _stage_row(dialog, "Reset displacements to zero").locator(
            "input[type=checkbox]")
        if reset.is_checked() != stage.reset_displacements:
            reset.click()
            tour.settle()
        if stage.reset_displacements:
            tour.picture("reset", of=dialog, mark=_stage_row(dialog, "Reset displacements to zero"))
        dialog.get_by_role("button", name="Close").click()
        _switch_in(tour, stage.name, on, off)
    tour.picture("last", mark=[STAGE_LIST, *(tree_row(page, label) for label in on + off)])


def seven_stages(tour: Tour) -> None:
    got = project(tour)["stages"]
    assert [(s["name"], s["calculation"], s["stress_initialisation"],
             s["reset_displacements"], s["max_iterations"], s["tolerated_error"])
            for s in got] == \
        [(s.name, s.calculation, s.stress_initialisation, s.reset_displacements,
          s.max_iterations, s.tolerated_error) for s in MODEL.stages]


# ── 12. Calculate, and the moment in the wall ──────────────────────────────

def calculate(tour: Tour) -> None:
    tool(tour, "calculate")
    tour.until("App.Results && App.Results.current() && App.state.mode === 'results'",
               timeout=600_000)
    tour.settle()
    rail(tour, "plotResults")
    tour.page.locator("#modal-layer .dialog").last.wait_for()
    tour.settle()
    tour.picture("plot", mark=rail_tool("plotResults"))
    # The plot window, then the Convergence window that Calculate opened under it.
    for _ in range(2):
        window(tour.page).locator(".dlg-foot").get_by_role("button", name="Close").click()
        tour.settle()
    tour.page.locator("#modal-layer .dialog").first.wait_for(state="detached")


# ── 13. Contour plots of the last stage ────────────────────────────────────

LAST_STAGE = len(MODEL.stages)
CONTOURS = (("sxx", "horizontal"), ("syy", "vertical"), ("u", "displacement"))
"""The fields the page shows on the mesh, and the name of each screenshot."""


def contours(tour: Tour) -> None:
    panel = tour.page.locator("#panel-results")
    stage = panel.locator('select[data-res="stage"]')
    stage.select_option(str(LAST_STAGE))
    tour.until(f"App.Results.stage() === {LAST_STAGE}", timeout=LONG)
    for name, part in CONTOURS:
        # The panel is drawn again after each change: find the list each time.
        panel.locator('select[data-res="field"]').select_option(name)
        tour.until(f"App.Results.field() && App.Results.field().field === {name!r}",
                   timeout=LONG)
        tour.settle()
        tour.picture(part, mark=[panel.locator('select[data-res="stage"]'),
                                 panel.locator('select[data-res="field"]')])


STEPS = [
    Step("01_project", "Start a new project", new_project, project_is_new),
    Step("02_soils", "Make the two soils", soils, two_soils),
    Step("03_layers", "Add the soil layers", layers, three_layers),
    Step("04_water", "Give the soil its water pressure", water, water_condition),
    Step("05_wall", "Add the sheet pile wall", wall, one_wall),
    Step("06_lines", "Draw the floors of the first two lifts", lines),
    Step("07_bodies", "Name the soil bodies", name_the_bodies, bodies_named),
    Step("08_strut", "Add the strut", strut, one_strut),
    Step("09_interface", "Add the interface along the wall", interface, one_interface),
    Step("10_loads", "Add the surcharge and the water loads", loads, all_loads),
    Step("11_mesh", "Make the mesh", mesh, meshed),
    Step("12_stages", "Set up the seven stages", stages, seven_stages),
    Step("13_results", "Calculate and look at the wall", calculate),
    Step("14_contours", "Look at the stresses and the displacements", contours),
]
