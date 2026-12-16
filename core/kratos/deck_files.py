"""The files a Kratos deck is made of, by name, and the one way to write them.

Here, in the deck's layer, rather than in `core.analysis.calculation`: calculate writes a deck
and runs it, but `core.kratos.external_deck` stages an existing deck under the same names,
`core.kratos.parameters` writes the materials names into the parameters, and a module of
the deck may not reach up into the run. `calculation` imports these, so
`calculation.PARAMETERS_NAME` is the same object.
"""

from __future__ import annotations

from pathlib import Path

PARAMETERS_NAME = "ProjectParameters.json"
"""The parameters file: the name the runner is started with
(`core.analysis.calculation.COMMAND`), and the one `core.results.catalog` reads a run's stages from."""

MATERIALS_NAME = "MaterialParameters.json"
"""The materials file every stage reads, named in the parameters'
`material_import_settings` (`core.kratos.parameters`)."""

INITIAL_MATERIALS_NAME = "initial_materials.json"
"""What `1_Initial_stage` reads instead: the same file plus the two K0 variables
`apply_k0_procedure_process` needs, which only that stage runs. Written only when the
deck has a stage that reads it. The reference deck pairs its own two files exactly this
way (plan sec C4)."""

def stage_materials_names(position: int) -> tuple[str, str]:
    """The materials files of a stage whose soils or structures are made of other
    materials than the model as built's, or whose anchors have another prestress
    (`Stage.soil_material`, `Stage.structure_section`, `Stage.anchor_prestress`): the
    one it reads, and the one it reads
    instead with the K0 variables in it, if it runs the K0 procedure (as
    `INITIAL_MATERIALS_NAME` is to `MATERIALS_NAME`). `position` is the first stage, by
    its number in the sequence from 1, that is made of these materials; every later stage
    made of the same reads the same file."""
    return (f"MaterialParameters_stage_{position}.json",
            f"initial_materials_stage_{position}.json")


UNITS_NAME = "kratos_gui_units.json"
"""Beside the deck: the unit system its numbers are in, so its results are labelled in it
(`core.results.catalog.run_unit_system`). Kratos never reads it."""

CARRIED_STRESS_NAME = "kratos_gui_carried_stress.py"
"""A process of the deck's own, shipped only in a deck with a stage that carries the
stress of a structure it makes of another material, or of a prestressed anchor. It gives
the structure's properties, while Kratos measures the stress to carry, the values that
stress has to be measured with: see `core/kratos/carried_stress.py`, which is copied here
unchanged. Kratos imports it by its module name (`CARRIED_STRESS_MODULE`) from the deck's
directory, which is the directory the deck runs in."""

CARRIED_STRESS_MODULE = Path(CARRIED_STRESS_NAME).stem

CARRIED_STRESS_SOURCE = Path(__file__).with_name("carried_stress.py")
"""The file the deck's copy is made from. It is read as text and never imported: it
imports Kratos, which the server does not have."""

FLOW_ELEMENTS_NAME = "kratos_gui_flow_elements.py"
"""A process of the deck's own, shipped only in a groundwater flow deck with a stage
whose time integration needs other water pressure elements than the .mdpa has: a
dynamic stage needs the transient class, and a static stage after it the steady class
again. See `core/kratos/flow_elements_process.py`, which is copied here unchanged.
Kratos imports it by its module name (`FLOW_ELEMENTS_MODULE`) from the deck's
directory."""

FLOW_ELEMENTS_MODULE = Path(FLOW_ELEMENTS_NAME).stem

FLOW_ELEMENTS_SOURCE = Path(__file__).with_name("flow_elements_process.py")
"""The file the deck's copy is made from. Read as text and never imported, like
`CARRIED_STRESS_SOURCE`."""

FREE_VARIABLE_NAME = "kratos_gui_free_variable.py"
"""A process of the deck's own, shipped only in a deck with a stage that frees the nodes
of an interpolated soil the stage before had: it frees a variable on a part's nodes and
leaves their values, which no process of Kratos does. See
`core/kratos/free_variable_process.py`, which is copied here unchanged. Kratos imports it
by its module name (`FREE_VARIABLE_MODULE`) from the deck's directory."""

FREE_VARIABLE_MODULE = Path(FREE_VARIABLE_NAME).stem

FREE_VARIABLE_SOURCE = Path(__file__).with_name("free_variable_process.py")
"""The file the deck's copy is made from. Read as text and never imported, like
`CARRIED_STRESS_SOURCE`."""


def write_text(path: Path, text: str) -> None:
    r"""Write `text` to `path` exactly as it is.

    `newline=""` is the whole of it, and it is not a style choice. `core.kratos.writer` renders
    the deck with CRLF endings on purpose -- `writer.LINE_END` -- so that what the
    exporter produces stays byte-comparable with the GiD-authored reference decks it is
    checked against. Writing that in Python's default text mode on Windows translates
    the "\n" of every one of those pairs a second time, and each line goes to disk as
    "\r\r\n".

    Kratos never complained, so seven real runs went green over a deck in that state.
    What did complain was this project: `core.kratos.mdpa_reader` reads a file like that as
    blank-line-separated and used to fail outright on the first one, which meant the
    postprocessor could not open the .mdpa sitting beside the results it was reading.
    """
    with open(path, "w", encoding="utf-8", newline="") as handle:
        handle.write(text)
