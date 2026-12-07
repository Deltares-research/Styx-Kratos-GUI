# Stage transitions: carrying stresses and pore pressures over

A review of what happens between two stages: does the next stage start from the stresses
and pore pressures the previous one ended with? The focus is on stages that change a
soil's or a structure's material (`Stage.soil_material`, `Stage.structure_section`,
`Stage.anchor_prestress`), and on stages that switch loads and boundary conditions on, off
or to other values (`activate`/`deactivate`, `Stage.condition_values`).

Reviewed on 2026-12-02, on branch `stage_per_tab_plus_draw` at `21f677c`. Kratos 10.4.2
(`master-0a9625f6bc`), with its C++ source read at that same commit.

## Summary

Most transitions are correct. Soil effective stresses and nodal pore pressures carry over,
including when a soil's material changes. Loads and supports switch on, off and to new
values as the stages say.

One real bug: **a stage that changes the material of a structure starts out of
equilibrium.** That covers a wall (beam), an anchor (truss) or an interface. The model
then moves, and the structure's force jumps, in a stage that changes nothing else. Interfaces
take their stiffness from the soil next to them unless their section gives one. So in a
default model, **a soil material change triggers the same jump through its interfaces.**
A fix in the style of the existing prestress workaround removes the jump; it has been
prototyped and run (below), and is now in the exporter.

There are three smaller problems with material changes, and one small side effect
(sections 2–5). Four more behaviours were checked (sections 6–9). Three of them are wrong.
The fourth is right for drained soils but misleading in a coupled calculation.

## How it was checked

1. **Reading the code path.** The exporter (`core/kratos/writer.py`,
   `core/kratos/parameters.py`, `core/kratos/materials.py`, `core/model/stages.py`) was
   read, and so was Kratos' own code for a stage start. That includes `geomechanics_analysis.py`,
   `geomechanics_solver.py`, `ReadMaterialsUtility`, `UPwBaseElement`,
   `UPwInterfaceElement`, the Timoshenko beam and truss elements and laws, and
   `ApplyFinalStressesOfPreviousStageToInitialState`. It also covers the constraint and
   water pressure processes.
2. **Null stages run in Kratos.** These use the staged excavation of
   [tests/models/excavation.py](../../tests/models/excavation.py), whose soil is linear
   elastic. Each run goes up to the first excavation, which bends the wall (for the strut,
   the second). Then comes one stage that changes *only* a material. Every stage is solved
   to `tolerated_error` 1e-9 in at most 150 iterations. If stresses carry over correctly,
   the change stage moves by round-off only. This is the same test
   [test_live_prestress.py](../../tests/kratos/test_live_prestress.py) uses. The result
   read is the largest `DISPLACEMENT` of the change stage, plus the wall's largest
   `|BENDING_MOMENT|` at the end of the stage before and of the change stage. The change
   stage is built like this:

   ```python
   data = excavation.excavation_project(staged=True).model_dump()
   data["stages"] = data["stages"][: ids.index("dig_1") + 1]   # up to the first lift
   data["beam_sections"].append(<a copy of the pile section with YOUNG_MODULUS x 2>)
   data["stages"].append(Stage(id="change", name="Change", parent="dig_1",
                               max_iterations=150, tolerated_error=1e-9,
                               structure_section={"sheetpile": "<the copy>"}).model_dump())
   ```

3. **Existing live tests.** `test_live_soil_material.py`, `test_live_prestress.py` and
   `test_live_conditions.py` all pass with this Kratos (13 tests). That includes the
   soil-material test, whose docstring said it had not been run (now updated).

## 1. A structure's material change knocks the stage out of equilibrium

### Evidence

The wall moment is in N·m per metre of wall.

| The stage changes only… | Largest displacement | Wall moment, before → after | With the fix |
|---|---|---|---|
| nothing (control) | 2.5e-13 m | 36 877 → 36 877 | – |
| the wall's `YOUNG_MODULUS` ×2 | **0.36 mm** | 36 877 → **40 893** (+11%) | 2.4e-13 m, 36 877 → 36 877 |
| the strut's `YOUNG_MODULUS` ×2 (after the second lift) | **0.10 mm** | 63 557 → 63 639 | 8.0e-14 m, 63 557 → 63 557 |
| the interface stiffness ×2 (half its virtual thickness) | **5.6 mm** | 36 877 → 37 324 | 2.4e-13 m |
| every soil's `YOUNG_MODULUS` ×2; the interfaces follow their soil | **5.1 mm** | 36 877 → 37 784 | 1.3e-13 m [^biot] |
| every soil's `YOUNG_MODULUS` ×2, interface stiffness given, Biot given | 1.5e-13 m | 28 599 → 28 599 | – |

[^biot]: Run with `BIOT_COEFFICIENT` given (see problem 5).

The last row isolates the soil itself: its stresses carry over exactly. The movement in the
row above it comes through the interfaces, whose derived stiffness doubles with the soil's.

### Cause

At the start of a stage, Kratos runs these steps, in this order:

1. `PrepareModelPart` reads the stage's materials file (`ReadMaterialsUtility`). Each
   part has the same `properties_id` in every file, so the new values are written **into
   the same `Properties` object** the elements already hold.
2. Each process runs its `ExecuteInitialize`. Here
   `ApplyFinalStressesOfPreviousStageToInitialState` measures the stress to carry over: it
   evaluates each element's `PK2_STRESS_VECTOR`, or an interface's
   `GEO_EFFECTIVE_TRACTION_VECTOR`, from the current displacement. The constitutive law it
   uses is still the old one, but it reads the **new** properties.
3. The solver initialises its elements, which clone their laws again from the new properties.
4. Each process runs its `ExecuteBeforeSolutionLoop`. Here the carry-over gives each new
   law the stress it measured in step 2, as its initial state.
5. `DISPLACEMENT` is reset to zero.

Step 2 evaluates the stress again instead of reading it back, so the result depends on
the new material:

- **Beam** (`TimoshenkoBeamElasticConstitutiveLaw`) and **truss** (`TrussConstitutiveLaw`)
  are total laws: `N = EA·ε + N₀`, `M = EI·κ + M₀`, where ε and κ are the previous stage's
  increment. Re-evaluated with the new EA and EI, the carried force is not the force the
  stage ended with.
- **Interface** (`UPwInterfaceElement` with `GeoIncrementalLinearElasticInterfaceLaw`):
  the law is incremental, but the element never calls `FinalizeMaterialResponse`. It has
  no `FinalizeSolutionStep`. So within a stage, its traction is `t₀ + K·δ` measured from the
  stage start, and it carries over like a total law.
- **Soil** (`UPwSmallStrainElement` / `SmallStrainUPwDiffOrderElement`) is not affected.
  The element keeps its stress (`mStressVector`) through `Initialize`, and the newly cloned
  incremental law starts from it.

### Fix

The exporter already shipped a user process for the same window, the prestress
workaround (now part of `carried_stress.py`). It hides
`TRUSS_PRESTRESS_PK2` between `ExecuteInitialize` and `ExecuteBeforeSolutionLoop`. The fix
generalises it: during that window, give the changed parts' properties **the previous
stage's stiffness values**, so the measured stress is the one the stage ended with. The
process sits directly before Kratos' process in the `auxiliary_process_list`.

The variables swapped in the prototype run were `YOUNG_MODULUS`, `POISSON_RATIO`,
`CROSS_AREA`, `I33`, `AREA_EFFECTIVE_Y`, `INTERFACE_NORMAL_STIFFNESS` and
`INTERFACE_SHEAR_STIFFNESS`. It was given a part's previous values only where they differ
from the new ones:

```python
import KratosMultiphysics as Kratos


def Factory(settings, model):
    return CarryWithPreviousSection(model, settings["Parameters"])


class CarryWithPreviousSection(Kratos.Process):
    """Parameters: "model_part_name_list" (Kratos requires it) and "previous":
    {part name: {variable name: the previous stage's value}}."""

    def __init__(self, model, parameters):
        super().__init__()
        self._model = model
        self._previous = {part: {name: value.GetDouble() for name, value in values.items()}
                          for part, values in parameters["previous"].items()}
        self._swapped = []

    def ExecuteInitialize(self):
        seen = set()
        for part, values in self._previous.items():
            for element in self._model[part].Elements:
                properties = element.Properties
                if properties.Id in seen:
                    continue
                seen.add(properties.Id)
                for name, old in values.items():
                    variable = Kratos.KratosGlobals.GetVariable(name)
                    self._swapped.append((properties, variable, properties.GetValue(variable)))
                    properties.SetValue(variable, old)

    def ExecuteBeforeSolutionLoop(self):
        for properties, variable, new in self._swapped:
            properties.SetValue(variable, new)
        self._swapped = []
```

**Status: fixed.** What went in:

- **Merged with the prestress workaround**, as
  [carried_stress.py](../../core/kratos/carried_stress.py) (shipped as
  `kratos_gui_carried_stress.py`, process `MeasureCarriedStress`). It takes one map,
  `values`: by part, by variable, the value to measure the stress with. A prestressed
  anchor gets `TRUSS_PRESTRESS_PK2: 0`. Its docstring says what to remove when: the
  prestress part once `test_kratos_still_counts_the_prestress_twice` fails, the rest once
  `test_kratos_still_measures_the_carried_stress_with_the_new_material` fails.
- **Written for the carried parts whose stiffness changed between two stages.**
  `_measured_with` in [writer.py](../../core/kratos/writer.py) compares the materials
  files the two stages read, so an interface whose soil changes is caught too. It gives
  only the stiffness variables (`MEASURED_WITH`), and only where both files have them and
  they differ.
- **The strengths are not swapped.** They do not need to be: the Coulomb interface law
  keeps a copy of its properties (`CoulombYieldSurface::mMaterialProperties`, made in
  `InitializeMaterial`), so the old law measures with the old strengths anyway. The
  stage's own values are back before Kratos' process calls `InitializeMaterial` on each
  new law in its `ExecuteBeforeSolutionLoop`, so the new law keeps the new strengths.
- **The retention variables are never swapped.**
- **The null stages are live tests**:
  [test_live_stage_materials.py](../../tests/kratos/test_live_stage_materials.py), with a
  canary that runs the wall case without the process.

### What the fix does not cover

- **An anchor of another area.** A truss carries a *stress*, so the same stress on a new
  area is a new force (×A_new/A_old). The strut with twice its area moves 0.10 mm with or
  without the fix. Carrying the force would mean scaling the carried stress, which the
  Python interface cannot do (it has no `InitialState`). Until then, an export warning would do.
  **Warned about:** `_carried_anchor_areas` in [writer.py](../../core/kratos/writer.py)
  names each anchor a stage carries onto another area of steel per metre. That is a
  tendon of another `CROSS_AREA`, or in 2D another spacing. The warning gives the factor
  and suggests re-tensioning the anchor in that stage (section 8), which starts it at its
  new prestress on its new area.
- **A wall of another area.** Its self weight changes with it (`DENSITY`·`CROSS_AREA`).
  That is a real load change, not a carry-over error. With the fix the moment carries over
  (36 877 → 36 847), and the stage moves 1.2 mm under the added weight.

## 2. A new material inherits values its file leaves out

Kratos' `ReadMaterialsUtility` writes into the existing `Properties` and never clears it.
Each part has the same `properties_id` in every stage's file (`len(properties) + 1` in
[materials.py](../../core/kratos/materials.py)). So **a variable the old material had and
the new one leaves out keeps its old value.**

This was confirmed in Kratos. One file was read with `RETENTION_LAW = VanGenuchtenLaw`,
`BIOT_COEFFICIENT = 0.5` and `GEO_ENABLE_TENSION_CUT_OFF = true`, then a second one that
names none of them. All three kept their values.

Values this can affect:

- **For soils:** `RETENTION_LAW` and its saturation and Van Genuchten parameters (the
  export writes `RETENTION_LAW` only when the material has it), an explicit
  `BIOT_COEFFICIENT`, the tension cut-off and the hardening parameters.
- **For interfaces:** the retention variables they copy from their soil.

The anchor prestress is always written, so it cannot go stale.

**Fix:** give a stage file's property sets new ids, so Kratos creates clean `Properties`.
Or write every value a material leaves out, such as `RETENTION_LAW: SaturatedLaw`.

**Status: fixed**, the first way. Each stage's own file numbers its property sets from
`count × place + 1`, where `place` is the file's place among the stage files
(`_first_ids` in [writer.py](../../core/kratos/writer.py)). A stage's K0 file shares the
ids of its other file, as the model's two files do: they differ only by the K0
variables. The model's own files keep ids 1 to `count`, so a deck without stage
materials is unchanged. Deck rule 17 (`tests/pipeline/deck_invariants.py`) holds every
exported deck to it. A live test runs a soil with a Biot coefficient of 0.5, made in a
stage of the same material without one: with the model's ids the stage kept 0.5 and did
not move; with ids of its own Kratos derives the coefficient, and the stage moves 0.17 m
(`test_a_material_that_leaves_a_variable_out_does_not_keep_the_one_before_s`).

## 3. The flow strategy ignores the stage's materials

`model_strategy` in [stages.py](../../core/model/stages.py) chooses a flow stage's default
strategy from the layers' own materials. It ignores `Stage.soil_material`, and also a soil
body's own material (`Project.soil_body_materials`).

This was confirmed on the saturated Muskat column of
[tests/models/muskat.py](../../tests/models/muskat.py) with a stage that makes the soil
`VanGenuchtenLaw`. The stage gets `linear`, so the deck solves a non-linear
problem in a single linear step.

**Fix:** read `materials_in(project, stage)`.

**Status: fixed.** `model_strategy` reads `materials_in(project, stage)`, which also
covers a soil body's own material. Test:
`test_a_flow_stage_s_strategy_follows_the_soil_the_stage_makes`.

## 4. The water warnings ignore the stage's materials

`_soil_materials` in [condition_checks.py](../../core/kratos/condition_checks.py) reads the
materials as built only. It feeds `_unpinned_water`, `_free_water_in_stages` and the flow
refusal for a missing `PERMEABILITY_XX`. So a stage that makes a soil `FULLY_COUPLED`, with
nothing holding its water, is not warned about.

**Status: fixed.** `_soil_materials` takes a stage: the materials of the soil active in
it, or of every stage for none. `_free_water_in_stages` asks for each stage's coupled
soils, so it warns where a stage makes the soil coupled, and no longer where the soil
coupled as built is drained in that stage. `_unpinned_water` and the flow refusal read
the materials of every stage. Tests:
`test_a_soil_a_stage_makes_coupled_is_warned_about_as_one_built_coupled` and
`test_a_soil_a_stage_makes_without_permeability_is_refused_in_flow`.

## 5. A soil's stiffness change moves the Biot term slightly

The export leaves a coupled soil's Biot coefficient to Kratos (`left_to_kratos`). Kratos
derives it from the soil's stiffness: `1 − K_skeleton / K_solid`. A stage that changes the
stiffness therefore changes `α·p` while the effective stress stays as it was. In the test
above that moved the model by 0.24 mm. With the Biot coefficient given, it moved 1.5e-13 m.
This is small, but it is worth knowing.

## 6. A fixed water condition a stage switches off keeps holding its nodes

**Verdict: wrong for coupled soils and for flow; harmless for drained soils.**

Kratos' fixed Hydrostatic, Phreatic and Interpolate water pressure processes have no
`ExecuteFinalize`. A stage that switches one off therefore keeps its nodes fixed at the
last values. A Uniform condition, a load and a support are freed when their stage ends.

- **Coupled soils and flow:** the stage says the condition is off, but Kratos still holds
  those nodes at the old pressure. A river level or a drain that a stage removes keeps
  acting.
- **Inconsistent:** whether "off" means off depends on the condition's type.
- **Drained soils (`CONSTANT_PW_FIELD`, the default):** harmless. Their pressure stays as it
  was whether the nodes are fixed or free, so switching the water off never dried them.
  Only new values do, such as a lower water line or a Uniform 0.
- **Deliberate so far:**
  [test_live_conditions.py](../../tests/kratos/test_live_conditions.py) pins the current
  behaviour (`test_a_stage_switches_the_water_and_a_hydrostatic_condition_s_values_stay`).
  The flow refusal and `_free_water_in_stages` count a condition switched off earlier as
  still holding the water. It is only warned about when nothing at all holds a coupled
  soil's water.

**Fix:** in the stage that switches such a condition off, write the same process with
`is_fixed: false`. That frees its nodes at the values they already have. The writer already
does this for the wet soil surface (`dried` in `_wet_surface`). The test, the flow refusal
and `_free_water_in_stages` then need revisiting.

**Status: fixed**, for Hydrostatic and Phreatic conditions. `_freed` in
[parameters.py](../../core/kratos/parameters.py) rewrites each fixed condition that was on
in the stage before and is off in this one, with `is_fixed: false`, ahead of the stage's
other pressures. Kratos' process then frees the nodes and sets the values they already
have. A drained soil keeps its pressure, and a pressure the stage fixes on the same nodes
still fixes them. The rewrite is skipped in three cases: a fixed pressure of the stage is
on the same part, a fixed pressure is on the whole soil (either fixes the nodes again), or
the part is gone from the stage. `_free_water_in_stages` and the flow refusal no longer
count a condition switched off earlier as holding the water.

Tests:

- `test_which_pressure_a_stage_that_switches_it_off_frees` covers the deck.
- `test_a_head_a_stage_switches_off_no_longer_holds_its_face` runs in Kratos: a flow
  stage with only the left head on is that head's hydrostatic to within 0.05 Pa. Its
  canary runs the same deck without `_freed`, and the old flow goes on (14 kPa off).
- `test_a_hydrostatic_condition_switched_off_leaves_a_coupled_soil_s_water_free` also
  runs in Kratos. With every condition off, the coupled soil's pressure is free (−465 to
  −65 kPa, where it was held at −350 to 0 kPa). A drained soil keeps its values node for
  node. These replace `test_a_stage_switches_the_water_and_a_hydrostatic_condition_s_values_stay`.

**An interpolated soil** (`Interpolate_Line`, which the writer fixes) needs a process of
the deck's own. Kratos' process sets and fixes its nodes in the first step's
`ExecuteInitializeSolutionStep`, after every other process of the stage. Written again
without fixing, it would do two things wrong. It would overwrite the start values the
stage gives that soil. It would also free the boundary nodes that soil shares with a
neighbour whose fixed pressure the stage has just set.

Every Kratos water pressure process that frees a node also sets its value. So the deck
ships [free_variable_process.py](../../core/kratos/free_variable_process.py) as
`kratos_gui_free_variable.py`, which frees `WATER_PRESSURE` on a part's nodes in
`ExecuteInitialize` and sets nothing. `_freed_soils` writes it for each interpolated soil
the stage switches off, by the same rule as `_freed`, before the stage's other pressures.
A pressure the stage gives that soil then sets or fixes its nodes as it would any
other's. A soil given none (the phreatic line already on, or no water) is free at the
pressure it has.

In Kratos ([test_live_soil_water.py](../../tests/kratos/test_live_soil_water.py)), a flow
stage takes the clay off interpolated and gives it the phreatic line, already on as start
values, while the aquifer's head drops to a flat +2 m. It is hydrostatic about +2 m at
every node (0.5 Pa). Without the process the clay stays fixed at its interpolated
pressure, and the stage is 30 kPa off.

## 7. A start-value water line resets the soil's pore pressure

**Verdict: correct for drained soils; a trap for coupled ones.**

A water line that is not fixed gives start values. These are written in every stage that
switches the line on, or gives it new values (`WaterPressure.initial`, `_Variants`).

- **Drained soils:** that is the only way a lowered water line changes their pressure, and
  it is what is wanted.
- **Coupled soils:** it resets the pore pressure of the whole soil to hydrostatic about the
  new line, and the excess pore pressure from earlier stages is lost. Usually the intent
  is "the water level outside drops and the soil consolidates towards it". That is
  modelled with fixed heads on the boundary, not with new start values.

**Fix:** a warning when start values are written in a coupled or flow stage after the
first, saying that the pore pressure is reset there.

**Status: warned about.** `parameters.start_values_written` lists, by stage, the start
values the deck writes there. It uses the same rule as `project_parameters` (`_water_on`,
`_written`):

- A water line's start values are written where it comes on, or comes on with other
  values.
- Any other condition that is not fixed is written in every stage it is on in. So in a
  coupled soil it resets the pressure in each of those stages.

`condition_checks.start_values_again` warns once per condition, naming its stages after
the first. It does so for a stage with a coupled soil, or a dynamic flow stage. A static
flow stage is solved to its steady state wherever it starts, so it is left out.

## 8. Re-tensioning an anchor adds to its stress

**Verdict: wrong, against what `Stage.anchor_prestress` promises.**

Its docstring says "an anchor tensioned, re-tensioned or released in that stage", which
means locked off at the new force. Kratos adds the prestress to the stress the law
computes, and that includes the stress the anchor picked up since it was installed.

- **Re-tensioning:** a stage's prestress P gives a force of `A·(σ_elastic + P)`, not `A·P`.
- **Releasing:** the force drops by `A·P_old`, but the picked-up `A·σ_elastic` stays. The
  anchor does not go slack.

**Fix:** in a stage that changes an anchor's prestress, leave that anchor out of the
carry-over list (`final_stresses` in `_sequenced_stages`). It then starts that stage at
exactly `A·P_new`, as it does in the stage that installs it. A release (P = 0) starts it at
zero force.

**Status: fixed.** `_tensioned` in [writer.py](../../core/kratos/writer.py) lists, for
each stage, the anchors whose written prestress differs from the stage before's
(`_Deck.tensioned`). That prestress is the one `materials.anchor_prestress` writes: the
stage's `anchor_prestress`, or a tendon of another prestress. `_sequenced_stages` leaves
those anchors out of that stage's carry-over. They are therefore also left out of the
measure process, which only measures what is carried. An anchor that a stage only makes
stiffer is still carried and measured with the stiffness of the stage before.

A release starts at zero force only if the anchor's tendon has no prestress of its own.
`materials.anchor_prestress` reads a prestress of 0 as "the tendon's". That was already
so and is not changed here.

In Kratos ([test_live_prestress.py](../../tests/kratos/test_live_prestress.py)), the strut
carries −35.4 MPa after the second lift. A stage that re-tensions it to that stress is a
null stage: 1.9e-10 m, where the stress is read to six digits off the support reaction.
Carried as before, the same stage moved 0.47 mm: Kratos added the new prestress to the
stress the strut carried. Re-tensioning it to +35.4 MPa instead moves it 0.39 mm.

## 9. Mohr-Coulomb hardening starts again each stage

**Verdict: wrong, but it is Kratos' doing.** This comes from reading the source; no run has
checked it yet.

The equivalent plastic strain (kappa) of `GeoMohrCoulombLaw*` lives inside the law and is
not a state variable. The element clones the law again at every stage start, so kappa goes
back to zero and the soil forgets its hardening. With `GEO_COULOMB_HARDENING_TYPE` linear,
a stress that sat on the hardened yield surface ends up outside the reset one. A stage can
then yield and move for no physical reason. Without hardening, kappa changes nothing.

**Fix:** none in the exporter. Until Kratos carries kappa, warn when a project with more
than one stage uses linear hardening. A null stage like the ones in section 1, on a
hardening soil, would confirm the effect.

**Status: warned about.** The source confirms the reset. Kappa is
`CoulombYieldSurface::mKappa`, inside the law. `UPwBaseElement::Initialize` clones the law
from the properties at every stage start. It gives back only `STATE_VARIABLES`, which this
law does not have.

`_hardening_across_stages` in [writer.py](../../core/kratos/writer.py) warns when a
project with more than one stage uses a Mohr-Coulomb soil with linear hardening and a
slope above 0. The warning states the reset, not a movement.

Null stages on the staged excavation, with Mohr-Coulomb soils, did not show the effect
plainly. Each ran up to the first lift, then a stage that changed nothing, solved to 1e-6:

| Cohesion slope | Null stage |
|---|---|
| none | moved 70 µm (the plastic soil's own floor at that tolerance) |
| 1e6 Pa | moved 0.5 µm |
| 2e5 Pa | did not converge |
| 5e6 Pa | the wall installation did not converge |

A cleaner test would need a model that yields uniformly, such as a block under a
surcharge.

## Verified correct

- **Soil effective stress** carries over, including through a soil material change
  (1.5e-13 m null stage). Its law is cloned again, so a new material takes effect from the
  carried stress.
- **Nodal pore pressures** carry over. Kratos resets only `DISPLACEMENT` and `ROTATION` at
  a stage start, after the carry-over has run.
- **A load switched off** has no process in the stage, so its part is not in
  `processes_sub_model_part_list`. Its conditions are then left out of the computational
  model part. A load with a new value is a process of its own (`<id>#<n>`) that sets the
  new value.
- **A support** is freed when its stage ends and fixed again if the next stage has it on.
  A support switched on later holds the stage displacement from zero.
- **A re-activated soil body** (backfill) starts unstressed: `DeactivateModelPartOperation`
  resets its law.
- **The prestress workaround** counts the prestress once (`test_live_prestress.py`).

## Suggested order of work

1. The structure carry-over fix (section 1), with the null stages as live tests. **Done.**
2. Clean property sets for each stage file (section 2). **Done.**
3. `model_strategy` and the water warnings read `materials_in` (sections 3 and 4).
   **Done.**
4. Free a fixed water condition in the stage that switches it off, and revisit the test
   and checks that rely on the current behaviour (section 6). **Done**, an interpolated
   soil with a process of the deck's own.
5. Leave an anchor out of the carry-over in the stage that changes its prestress
   (section 8). **Done.**
6. Warnings for an anchor's area change (section 1), start values written in a coupled
   sequence (section 7) and linear hardening across stages (section 9). **Done.**
