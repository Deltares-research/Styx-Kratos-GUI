"""Frees a variable on the nodes of a part, and leaves the values they have.

This file is not imported by this application. The exporter copies it, unchanged, into
every deck that needs it, as `kratos_gui_free_variable.py`
(`core.kratos.deck_files.FREE_VARIABLE_NAME`). Kratos then runs it as a user-defined
process, with the Python that Kratos is installed for. So it imports Kratos and nothing
from this application, and the server never imports it.

Why a stage needs it
--------------------
A fixed water pressure process of Kratos fixes its nodes and has no
`ExecuteFinalize`, so they stay fixed after its stage, until another process frees
them. Every one of Kratos' water pressure processes that frees a node also sets its
value. For a Hydrostatic or a Phreatic condition that is harmless: written again with
`is_fixed` false in the stage that switches it off, it sets the values it fixed, which
the nodes still have (`core.kratos.parameters._freed`).

An interpolated soil (`Interpolate_Line`) is the exception. Its process works in the
first step's `ExecuteInitializeSolutionStep`, after every other process of the stage has
set its values, and reads its pressures off the soils around it. Written again with
`is_fixed` false, it would overwrite the start values the stage gives that soil, and
free the nodes it shares with a neighbour whose fixed pressure the stage has just set.
Left alone, the soil's nodes stayed fixed at the interpolated pressure in a stage that
gave the soil no water of its own -- in a coupled soil or a flow, a head held inside the
model that no stage has on.

What this process does
----------------------
`ExecuteInitialize` frees `variable_name` on every node of `model_part_name`, and sets
nothing. The exporter writes it in the stage's `constraints_process_list` before every
water pressure of the stage (`core.kratos.parameters._freed_soils`), and Kratos runs the
`ExecuteInitialize` of every process in list order, so a pressure the stage fixes on any
of those nodes still fixes them, and one it gives as start values still sets them. The interpolated soils the stage does have work later, in the first
step, and fix their own nodes again.
"""

import KratosMultiphysics as Kratos


def Factory(settings, model):
    if not isinstance(settings, Kratos.Parameters):
        raise TypeError("expected input shall be a Parameters object, encapsulating a json string")
    return FreeScalarVariable(model, settings["Parameters"])


class FreeScalarVariable(Kratos.Process):
    """Frees `variable_name` on the nodes of `model_part_name` in `ExecuteInitialize`,
    keeping their values. See the module docstring."""

    def __init__(self, model, parameters):
        super().__init__()
        parameters.ValidateAndAssignDefaults(Kratos.Parameters("""{
            "model_part_name": "",
            "variable_name": ""
        }"""))
        self._model_part = model[parameters["model_part_name"].GetString()]
        self._variable = Kratos.KratosGlobals.GetVariable(
            parameters["variable_name"].GetString())

    def ExecuteInitialize(self):
        Kratos.VariableUtils().ApplyFixity(self._variable, False, self._model_part.Nodes)
