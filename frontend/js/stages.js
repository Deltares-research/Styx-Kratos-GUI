/* ══════════════════════════════════════════════════════════════════
   stages.js — the construction sequence, in the browser.

   The frozen panel (js/explorer.js:281) already draws a stage list, state dots and a
   property grid; it draws them from `App.PHASES`, seven hardcoded rows in
   js/data.js:559 that describe a project nobody has open. This module is what the
   panel reads instead, and what the toolbar above it acts on.

   ── Why the stage model exists twice ──────────────────────────────────────

   `activeParts` below is a second implementation of `core/model/stages.py`'s function
   of the same name. That is a deliberate duplication and worth being uneasy about.
   The reason is the viewport: staged mode has to grey out the parts a stage switched
   off, on every click, while the user is dragging a selection around -- and a round
   trip per click is not a thing anyone would keep. The server stays the authority
   (it is what exports the deck), and the two are held to one generated document,
   `frontend/tests/fixtures/stage-cases.js`, by `tests/test_stage_parity.py`. If
   the rule changes, that test fails before the drift can reach anybody.

   ── A stage stores a diff, not a state ────────────────────────────────────

   `activate` and `deactivate` say what a stage *changes* about the model it inherits
   from its parent. Resolving the diff to a state means walking the parent chain from
   the root -- which is why `activeParts` is not "read the last instruction", and why
   the fixture deliberately contains a part switched off and later switched back on.

   ── What is not here ──────────────────────────────────────────────────────

   Nothing in this file talks to the server. Every function returns a *new* stage
   list and mutates nothing, so a rejected PATCH leaves no half-edit on screen;
   sending them is `patches.js`' business. And the linearisation rule is mirrored
   rather than reimplemented: a branch is refused with the same reasoning and nearly
   the same words as `stages.StageError`, because the user reads one of them.
   ══════════════════════════════════════════════════════════════════ */

var App = window.App || {};

App.Stages = (function () {

  function stagesOf(project) {
    return (project && project.stages) || [];
  }

  function index(project) {
    var byId = {};
    stagesOf(project).forEach(function (stage) { byId[stage.id] = stage; });
    return byId;
  }

  function copy(value) { return JSON.parse(JSON.stringify(value)); }

  var FLOW = 'flow';

  /* The choices of a stage (`schemas.Stage`), as [value, label]: what the stage
     solves for, how a mechanical one initialises its stresses, and whether it solves
     statically or in time. A new calculation type is a new row here and in the
     schema. */
  var CALCULATION_TYPES = [['mechanical', 'Mechanical (U-Pw)'], [FLOW, 'Flow (Pw)']];
  var STRESS_INITIALISATIONS = [['K0', 'K0 procedure'], ['gravity', 'Gravity loading'],
                                ['none', 'None']];
  var TIME_INTEGRATIONS = [['static', 'Static'], ['dynamic', 'Dynamic']];

  /* The rest is the server's, generated into js/solver-settings.js
     (`core.model.solver.CRITERIA`, `ABSOLUTE_TOLERANCES`, `STAGE_DEFAULTS`): the
     convergence criteria of each calculation type as [value, label], its default
     first; the default absolute tolerance of each criterion; and the stage's other
     defaults. */
  var STAGE_SETTINGS = App.STAGE_SETTINGS;
  var CONVERGENCE_CRITERIA = STAGE_SETTINGS.criteria;
  var ABSOLUTE_TOLERANCES = STAGE_SETTINGS.absolute_tolerances;
  var DEFAULTS = STAGE_SETTINGS.defaults;

  /* The convergence criteria a stage of `calculation` can have. */
  function criteriaOf(calculation) {
    return CONVERGENCE_CRITERIA[calculation || 'mechanical'] || [];
  }

  /* `stage` solved on `criterion`: its absolute tolerance follows the default unless
     it has its own (`schemas.followed_tolerance`). */
  function setCriterion(stage, criterion) {
    var old = ABSOLUTE_TOLERANCES[stage.convergence_criterion ||
                                  (criteriaOf(stage.calculation)[0] || [])[0]];
    var tolerance = stage.absolute_tolerance == null ? old : stage.absolute_tolerance;
    if (old != null && ABSOLUTE_TOLERANCES[criterion] != null && tolerance === old) {
      stage.absolute_tolerance = ABSOLUTE_TOLERANCES[criterion];
    }
    stage.convergence_criterion = criterion;
  }

  /* Whether the project is a groundwater flow calculation: it has stages, and every one
     is a flow stage (`core.model.stages.groundwater_flow`). A mix of flow and
     mechanical stages is not one; the export refuses it. */
  function groundwaterFlow(project) {
    var list = stagesOf(project);
    return list.length > 0 && list.every(function (stage) {
      return stage.calculation === FLOW;
    });
  }

  /* What the stage list says a stage is: "Mechanical, K0", "Flow, dynamic". */
  function kindOf(stage) {
    var calculation = stage.calculation || 'mechanical';
    var words = [calculation.charAt(0).toUpperCase() + calculation.slice(1)];
    var stresses = stage.stress_initialisation || 'none';
    if (calculation === 'mechanical' && stresses !== 'none') words.push(stresses);
    if (stage.time_integration === 'dynamic') words.push('dynamic');
    return words.join(', ');
  }

  /* The initial stage: the one that starts from the model as built
     (`core.model.stages.initial`). It chooses the calculation type and the stress
     initialisation of the whole sequence. */
  function initialOf(project) {
    return stagesOf(project).filter(function (stage) { return stage.parent == null; })[0]
      || null;
  }

  function isInitial(project, id) {
    var first = initialOf(project);
    return !!first && first.id === id;
  }

  /* Both lists are optional on the wire -- pydantic defaults them and a stage that
     says nothing carries neither -- so every reader goes through here. */
  function listOf(stage, field) { return (stage && stage[field]) || []; }

  /* ── Resolving the tree ──────────────────────────────────────────────── */

  /* The stages from the root down to `id`, inclusive.

     Follows parents rather than the execution order, so it resolves a half-built
     branch too -- the editor needs that, because a branch is a legitimate thing to
     have on screen even though it is not a thing Kratos can run. Guarded against a
     cycle: the server's schema forbids one, but this runs on whatever is in the
     browser, including a list mid-edit. */
  function chainTo(project, id) {
    var byId = index(project);
    var chain = [];
    var seen = {};
    var at = byId[id];
    while (at && !seen[at.id]) {
      seen[at.id] = true;
      chain.push(at);
      at = at.parent == null ? null : byId[at.parent];
    }
    return chain.reverse();
  }

  /* Which parts are in the model during `id`, as a sorted array.

     Everything starts active: the mesh carries every part, and the first stage's job
     is to switch off what has not been built yet -- which is what Kratos'
     staged-excavation reference's stage 1 does. Mirrors core/model/stages.py:active_parts exactly,
     including that a part in both of one stage's lists is impossible (the schema
     refuses it), so the order within a stage does not matter.

     `null` for a stage that does not exist, rather than an empty set: "nothing is
     active" and "there is no such stage" are different answers, and a viewport
     handed the first would hide the whole model. */
  function activeParts(project, id) {
    if (!index(project)[id]) return null;
    var active = {};
    stageableKeys(project).forEach(function (key) { active[key] = true; });
    chainTo(project, id).forEach(function (stage) {
      listOf(stage, 'deactivate').forEach(function (key) { delete active[key]; });
      listOf(stage, 'activate').forEach(function (key) { active[key] = true; });
    });
    return Object.keys(active).sort();
  }

  /* What a stage may name.

     The server publishes it as `stageable_keys` and it is wider than what is drawn:
     a project that draws no load pads still has line loads, and the reference stages
     one. Falls back to the union of what the stages themselves mention, so the module
     still resolves a fixture or a project the server has not answered for yet. */
  function stageableKeys(project) {
    // `stageable_parts` is the project's own, published by the server for exactly
    // this (schemas.Project). The name differs from the server's method because a
    // pydantic computed field may not share a name with a method beside it.
    if (project && project.stageable_parts) return project.stageable_parts.slice();
    var seen = {};
    stagesOf(project).forEach(function (stage) {
      listOf(stage, 'activate').concat(listOf(stage, 'deactivate'))
        .forEach(function (key) { seen[key] = true; });
    });
    return Object.keys(seen).sort();
  }

  /* Depth first in creation order, or `null` if the tree branches.

     Kratos' SequentialOrchestrator takes one flat execution_list, so a tree with two
     children under one parent has no execution order at all. Same rule and same shape
     as `stages.linearise`; the difference is that this one returns null instead of
     raising, because the editor draws a branching tree rather than refusing to. */
  function order(project) {
    var all = stagesOf(project);
    if (!all.length) return [];
    if (branchProblem(project)) return null;

    // Roots kept apart rather than filed under a sentinel key: a stage id is any
    // string the user can type, so there is no key that is safe to reserve.
    var children = {};
    var roots = [];
    all.forEach(function (stage) {
      if (stage.parent == null) { roots.push(stage); return; }
      (children[stage.parent] = children[stage.parent] || []).push(stage);
    });

    var out = [];
    var stack = roots.slice().reverse();
    var seen = {};
    while (stack.length) {
      var stage = stack.pop();
      if (seen[stage.id]) continue;      // a cycle typed mid-edit
      seen[stage.id] = true;
      out.push(stage);
      stack = stack.concat((children[stage.id] || []).slice().reverse());
    }
    return out.length === all.length ? out : null;
  }

  /* The message for a tree that cannot be run, or null.

     Deliberately close to `stages.StageError`'s wording: the user may meet either,
     depending on whether they hit the toolbar or Calculate, and two different
     sentences about one problem read like two problems. */
  function branchProblem(project) {
    var all = stagesOf(project);
    var byParent = {};
    var roots = [];
    all.forEach(function (stage) {
      if (stage.parent == null) { roots.push(stage); return; }
      (byParent[stage.parent] = byParent[stage.parent] || []).push(stage);
    });

    if (all.length && roots.length !== 1) {
      return 'A construction sequence needs exactly one stage to start from, ' +
             'and this one has ' + roots.length + '.';
    }
    var branched = Object.keys(byParent).filter(function (parent) {
      return byParent[parent].length > 1;
    });
    if (!branched.length) return null;

    var names = byParent[branched[0]].map(function (stage) {
      return '"' + stage.name + '"';
    });
    return 'Stages ' + names.join(' and ') + ' both start from the same stage, so ' +
           'there is no single order to run them in. Kratos runs one sequence of ' +
           'stages: give each of them a different stage to start from, or delete ' +
           'all but one.';
  }

  /* ── The panel rows ──────────────────────────────────────────────────── */

  /* One row per stage, shaped for js/explorer.js:286-291 -- it reads `depth`, `state`,
     `name` and `kind` off each, and nothing else.

     `run` is what the last calculation reported, `{completed: n}`: the run log names
     the stage it reached (core/analysis/calculation.py's `failed_stage`), so the dots can
     say how far it got instead of all staying grey. Omitted, nothing has been run and
     every stage after the first is pending. */
  function rows(project, run) {
    var sequence = order(project) || stagesOf(project);
    var completed = (run && run.completed) || 0;
    return sequence.map(function (stage, position) {
      return {
        id: stage.id,
        name: stage.name,
        kind: kindOf(stage),
        // The three the stylesheet defines (css/components.css:222-224).
        state: position === 0 ? 'initial'
             : (position < completed ? 'done' : 'pending'),
        // Each stage is indented under the one it starts from. For a chain -- the
        // only shape that runs -- that is a staircase, which is what the frozen
        // mockup's own hardcoded rows show.
        depth: chainTo(project, stage.id).length - 1
      };
    });
  }

  /* The Stages overview (patches.js `stagesDialog`): `rows`, plus what the stage list
     puts on each line -- the stage's duration, the time T reached at its end (summed
     along its chain), its id -- and what the last calculation made of it. Times are in
     the project's unit of time (App.Units, seconds in every system).

     `run` is `{completed, failed}`: how many stages the last run got through, and
     whether it stopped short. A failed run failed in the stage after the last one it
     completed. `{completed, stopped}` is a run the user stopped in that stage. */
  function timeUnit() {
    return (App.Units && App.Units.label('time')) || 's';
  }

  function rounded(value) { return Math.round(value * 1000) / 1000; }

  function durationOf(stage) {
    var value = Number(stage.duration);
    return isFinite(value) && value > 0 ? value : DEFAULTS.duration;
  }

  /* When stage `id` starts: the initial stage's start time (0 unless it was set), plus
     the durations of the stages before it along its chain -- the deck's `start_time`
     for that stage (core/kratos/writer.py `_sequenced_stages`). */
  function startOf(project, id) {
    var chain = chainTo(project, id);
    var first = chain.length ? Number(chain[0].start_time) : 0;
    var start = isFinite(first) ? first : 0;
    chain.slice(0, -1).forEach(function (each) { start += durationOf(each); });
    return rounded(start);
  }

  function overview(project, run) {
    var byId = index(project);
    var completed = (run && run.completed) || 0;
    return rows(project, run).map(function (row, position) {
      var stage = byId[row.id] || {};
      var total = rounded(startOf(project, row.id) + durationOf(stage));
      var duration = rounded(durationOf(stage));
      var unit = timeUnit();
      var failedHere = !!(run && run.failed) && position === completed;
      var stoppedHere = !!(run && run.stopped) && position === completed;
      // `heading` is the line without its id: the Stages window draws the `[id]`
      // after it in a lighter colour, so the name reads first.
      var heading = row.name + ' - ' + duration + ' ' + unit + ', T = ' + total + ' ' + unit;
      return {
        number: position + 1, id: row.id, name: row.name, kind: row.kind,
        depth: row.depth, duration: duration, total: total, unit: unit,
        state: failedHere ? 'failed' : stoppedHere ? 'stopped' : row.state,
        heading: heading,
        label: heading + ' [' + row.id + ']',
        log: position < completed ? 'OK' : failedHere ? 'Failed'
           : stoppedHere ? 'Stopped by the user' : 'Not calculated'
      };
    });
  }

  /* ── Editing: every one of these returns a new list ──────────────────── */

  /* The number N of a new stage: its place in the list (one more than the stages
     there are), raised until both the id `stage_N` and the name `Stage N` are free.
     The id and the name of a new stage then carry the same number (`Stage 3`,
     `stage_3`), not two that count different things (issue #135). */
  function freshNumber(project) {
    var list = stagesOf(project);
    var ids = {};
    var names = {};
    list.forEach(function (stage) { ids[stage.id] = true; names[stage.name] = true; });
    var n = list.length + 1;
    while (ids['stage_' + n] || names['Stage ' + n]) n += 1;
    return n;
  }

  function blank(project, id, name, parent) {
    return {
      id: id, name: name, parent: parent == null ? null : parent,
      // The server's own defaults -- the numbers generated into js/solver-settings.js,
      // the rest restated -- so that a stage made here and one made by `Stage()` are
      // the same stage. A mismatch would show up as a field changing by itself the
      // first time the project was reloaded.
      calculation: 'mechanical', stress_initialisation: 'none',
      time_integration: 'static', loading: 'Staged construction',
      activate: [], deactivate: [],
      reset_displacements: false,
      convergence_criterion: CONVERGENCE_CRITERIA.mechanical[0][0],
      max_iterations: DEFAULTS.max_iterations, tolerated_error: DEFAULTS.tolerated_error,
      absolute_tolerance: ABSOLUTE_TOLERANCES[CONVERGENCE_CRITERIA.mechanical[0][0]],
      start_time: 0, duration: DEFAULTS.duration, time_step: DEFAULTS.time_step,
      solver_settings: {},
      // The water it gives (`schemas.Stage.phreatic_line` ...): none of its own. Nor
      // a soil or a structure made of another material, or an anchor of another
      // prestress (`schemas.Stage.soil_material`, `structure_section`,
      // `anchor_prestress`).
      phreatic_line: null, soil_water: {}, condition_values: {}, soil_material: {},
      structure_section: {}, anchor_prestress: {}
    };
  }

  function lastOf(project) {
    var sequence = order(project) || stagesOf(project);
    return sequence.length ? sequence[sequence.length - 1] : null;
  }

  /* Add: a new stage at the end of the sequence. */
  /* The stage a new project starts with (`stages.initial_stage`). */
  function initialStage() {
    var made = blank(null, 'initial', 'Initial stage', null);
    made.stress_initialisation = 'gravity';
    return made;
  }

  /* A blank stage after the initial one: its calculation type, no stress
     initialisation (`stages._later`). */
  function later(project, id, name, parent) {
    var made = blank(project, id, name, parent);
    var first = initialOf(project);
    if (first) made.calculation = first.calculation || 'mechanical';
    setCriterion(made, criteriaOf(made.calculation)[0][0]);
    return made;
  }

  function added(project) {
    var list = copy(stagesOf(project));
    var tail = lastOf(project);
    if (!tail) return [initialStage()];
    var n = freshNumber(project);
    list.push(later(project, 'stage_' + n, 'Stage ' + n, tail.id));
    return list;
  }

  /* Insert: a new stage *between* `id` and the stage it starts from.

     Re-parenting the selected stage onto the newcomer is the whole of the operation
     and the easy half to forget: without it the two are siblings, the tree branches,
     and the server refuses the save with a message about something the user did not
     knowingly do. */
  function inserted(project, id) {
    var byId = index(project);
    var target = byId[id];
    // Nothing goes before the initial stage.
    if (!target || target.parent == null) return copy(stagesOf(project));

    var made = later(project, 'stage_' + freshNumber(project), 'New stage', target.parent);
    var list = copy(stagesOf(project));
    list.forEach(function (stage) {
      if (stage.id === id) stage.parent = made.id;
    });
    var at = list.map(function (stage) { return stage.id; }).indexOf(id);
    list.splice(at, 0, made);
    return list;
  }

  /* Delete: remove the stage and heal the chain.

     Its children adopt its parent. Without that the chain is cut in two and every
     stage after the deleted one is unreachable from the root -- which the server
     reports as "stages unreachable from the first one", naming stages the user never
     touched. The initial stage is not deleted: it is always there. */
  function removed(project, id) {
    var byId = index(project);
    var target = byId[id];
    // The initial stage is always there.
    if (!target || target.parent == null) return copy(stagesOf(project));

    var inherited = target.parent == null ? null : target.parent;
    return copy(stagesOf(project))
      .filter(function (stage) { return stage.id !== id; })
      .map(function (stage) {
        if (stage.parent === id) stage.parent = inherited;
        return stage;
      });
  }

  /* One field of stage `id` set to `value`, as the property grid sets it
     (`stages.edited`). The calculation type is the initial stage's: set there, every
     stage gets it, a stage that is not mechanical goes back to no stress
     initialisation, and a stage of another type goes to the new type's default
     convergence criterion and expert settings. An initial stage that goes back to
     mechanical with no stress initialisation is initialised by gravity loading again,
     as a new project's is, so that trying flow does not lose the self weight. Set on a
     later stage, the calculation type changes nothing; nor does a stress initialisation
     on a later stage, but for none, which an old project's later K0 procedure has to be
     able to go back to (`stages.check_settings`). A stage whose criterion
     changes keeps its absolute tolerance unless it was the old criterion's default,
     which becomes the new one's. */
  function edited(project, id, field, value) {
    var list = copy(stagesOf(project));
    var target = list.filter(function (stage) { return stage.id === id; })[0];
    if (!target) return list;
    var first = isInitial(project, id);
    if (field === 'calculation') {
      if (!first) return list;
      list.forEach(function (stage) {
        var allowed = criteriaOf(value);
        if (allowed.length && (stage.calculation || 'mechanical') !== value) {
          setCriterion(stage, allowed[0][0]);
          stage.solver_settings = {};
        }
        var was = stage.calculation || 'mechanical';
        stage.calculation = value;
        if (value !== 'mechanical') {
          stage.stress_initialisation = 'none';
        } else if (was !== 'mechanical' && stage.id === id &&
                   (stage.stress_initialisation || 'none') === 'none') {
          stage.stress_initialisation = initialStage().stress_initialisation;
        }
      });
      return list;
    }
    if (field === 'stress_initialisation' && !first && value !== 'none') return list;
    if (field === 'convergence_criterion') {
      setCriterion(target, value);
      return list;
    }
    target[field] = value;
    return list;
  }

  /* Copy: the same solver settings, spliced in after the original.

     Not the instructions. What a copy is *for* is repeating a step -- another dig,
     another prop -- with the same numerical treatment and different parts; carrying
     `activate`/`deactivate` across would switch the same bodies twice. Kratos
     tolerates that and a reader does not, which is the same reasoning
     `stages.transitions` uses when it drops no-ops from the deck. */
  function copied(project, id) {
    var byId = index(project);
    var original = byId[id];
    if (!original) return copy(stagesOf(project));

    var made = blank(project, 'stage_' + freshNumber(project),
                     original.name + ' (copy)', original.id);
    made.calculation = original.calculation || 'mechanical';
    made.time_integration = original.time_integration || 'static';
    made.reset_displacements = !!original.reset_displacements;
    made.convergence_criterion = original.convergence_criterion ||
      criteriaOf(made.calculation)[0][0];
    if (original.max_iterations != null) made.max_iterations = original.max_iterations;
    if (original.tolerated_error != null) made.tolerated_error = original.tolerated_error;
    if (original.absolute_tolerance != null) {
      made.absolute_tolerance = original.absolute_tolerance;
    }
    if (original.duration != null) made.duration = original.duration;
    if (original.time_step != null) made.time_step = original.time_step;
    made.solver_settings = copy(original.solver_settings || {});

    var list = copy(stagesOf(project));
    list.forEach(function (stage) {
      if (stage.parent === id) stage.parent = made.id;
    });
    var at = list.map(function (stage) { return stage.id; }).indexOf(id);
    list.splice(at + 1, 0, made);
    return list;
  }

  /* ── Expert solver settings ──────────────────────────────────────────── */

  /* The catalogue `core.model.solver` publishes as js/solver-settings.js: every
     expert setting, its default, when it applies and when it is fixed. */
  function catalogue() { return App.SOLVER_SETTINGS || []; }

  function holds(when, context) {
    return Object.keys(when || {}).every(function (name) {
      return when[name].indexOf(context[name]) >= 0;
    });
  }

  function rule(rules, context) {
    for (var i = 0; i < rules.length; i++) {
      var each = rules[i];
      if (holds(each.when, context) &&
          (each.from === undefined || context[each.from] != null)) return each;
    }
    return null;
  }

  function ruleValue(each, context) {
    return each.from !== undefined ? context[each.from] : each.value;
  }

  /* The expert settings that apply to a stage of `calculation` and `timeIntegration`
     with `overrides` (its own `solver_settings`), in order: `{key, value, default,
     overridden, locked}`, `locked` being the reason a value is fixed, or null.
     `modelStrategy` is the strategy a flow stage's model calls for. The same steps as
     `core.model.solver.resolve`, held to its answers by tests/test_solver_parity.py. */
  function resolveSolver(calculation, timeIntegration, overrides, modelStrategy) {
    overrides = overrides || {};
    var context = { calculation: calculation, time_integration: timeIntegration,
                    model_strategy: modelStrategy == null ? null : modelStrategy };
    var out = [];
    catalogue().forEach(function (setting) {
      if (!holds(setting.when, context)) return;
      var key = setting.key;
      var lock = rule(setting.locked || [], context);
      var defaulted = ruleValue(lock || rule(setting['default'], context) ||
                                { value: null }, context);
      var overridden = !lock && Object.prototype.hasOwnProperty.call(overrides, key);
      var value = overridden ? overrides[key] : defaulted;
      context[key] = value;
      out.push({ key: key, value: value, 'default': defaulted, overridden: overridden,
                 locked: lock ? lock.reason : null });
    });
    return out;
  }

  /* Stage `stage`'s expert settings, as `resolveSolver` gives them. The flow
     strategy is the server's (`schemas.Project.model_strategies`), which works it out
     from the soil in the stage and the project's conditions. */
  function solverRows(project, stage) {
    var strategies = (project && project.model_strategies) || {};
    return resolveSolver(stage.calculation || 'mechanical',
                         stage.time_integration || 'static',
                         stage.solver_settings, strategies[stage.id]);
  }

  /* The catalogue entry of expert setting `key`. */
  function solverSetting(key) {
    return catalogue().filter(function (setting) { return setting.key === key; })[0]
      || null;
  }

  /* What to call a setting's value: its option's label, or a fixed value's own. */
  function solverLabel(key, value) {
    var setting = solverSetting(key) || {};
    var found = (setting.options || []).filter(function (option) {
      return option[0] === value;
    })[0];
    if (found) return found[1];
    var fixed = (setting.locked || []).filter(function (lock) {
      return lock.value === value && lock.label;
    })[0];
    if (fixed) return fixed.label;
    if (setting.kind === 'check') return value ? 'Yes' : 'No';
    return value == null ? '' : String(value);
  }

  /* Whether the strategy `rows` resolve iterates: all but the linear one, which
     solves once and has no convergence criterion, iterations or tolerances. */
  function iterates(rows) {
    var strategy = rows.filter(function (row) { return row.key === 'strategy_type'; })[0];
    return !strategy || strategy.value !== 'linear';
  }

  /* One expert setting of stage `id` set to `value`, or back to its default with
     `value` null (`stages.edited_solver`). */
  function editedSolver(project, id, key, value) {
    var list = copy(stagesOf(project));
    var target = list.filter(function (stage) { return stage.id === id; })[0];
    if (!target) return list;
    var settings = {};
    Object.keys(target.solver_settings || {}).forEach(function (name) {
      if (name !== key) settings[name] = target.solver_settings[name];
    });
    if (value != null) settings[key] = value;
    target.solver_settings = settings;
    return list;
  }

  /* ── Toggling one part in one stage: the viewport's edit ─────────────── */

  /* Who decided a part's state in `id`: 'own' if this stage says so, 'inherited' if
     an ancestor did and this one has not overridden it, null if nothing has mentioned
     it at all.

     The viewport draws the three differently -- an inherited change is greyed --
     so the user can see what they own and what they merely received. */
  function ownership(project, id, key) {
    var chain = chainTo(project, id);
    if (!chain.length) return null;
    var here = chain[chain.length - 1];
    if (listOf(here, 'activate').indexOf(key) >= 0) return 'own';
    if (listOf(here, 'deactivate').indexOf(key) >= 0) return 'own';
    var inherited = chain.slice(0, -1).some(function (stage) {
      return listOf(stage, 'activate').indexOf(key) >= 0 ||
             listOf(stage, 'deactivate').indexOf(key) >= 0;
    });
    return inherited ? 'inherited' : null;
  }

  /* Switch `key` to the opposite of whatever it is in `id`.

     Written as "make this stage say the opposite of what it inherits", not as "append
     an instruction". The difference shows when the state already matches what the
     parent gives: the instruction is then redundant, and this drops it rather than
     leaving it behind -- so toggling twice returns the stage to exactly where it
     started instead of accumulating a no-op that the deck would have to filter out
     later.

     A part never ends up in both lists: `Stage._one_instruction_per_part` refuses
     that outright, so producing it here would mean the server rejecting an edit that
     is already on screen. */
  function toggled(project, id, key) {
    var current = (activeParts(project, id) || []).indexOf(key) >= 0;
    return setActive(project, id, [key], !current);
  }

  /* Make each of `keys` be `wanted` (in the model, or not) in stage `id` -- and in
     stage `id` only. What the Model explorer's checkbox and the viewport's
     Activate / Deactivate do in Staged construction mode, for one part or for a group
     row's every part.

     Per stage: no other stage's state changes. The stages before it are not edited at
     all; the stages that start from it are given whatever instruction keeps them as
     they were -- so switching the bottom lift off in stage 1 does not also take it out
     of stage 2, which the user had left on. (Stored as a diff, a child that merely
     inherited would otherwise follow its parent.) Grandchildren need nothing: their
     parent's state is unchanged.

     Each key ends up with the smallest instruction that gives the wanted state: none
     at all when the parent already gives it (which is also how switching back drops an
     instruction rather than stacking a second one), and never both lists for one part,
     which the server refuses (`Stage._one_instruction_per_part`).

     A stage made afterwards (Add, Insert, Copy) says nothing of its own, so it starts
     with the state of the stage it starts from. */
  function setActive(project, id, keys, wanted) {
    var byId = index(project);
    if (!byId[id]) return copy(stagesOf(project));

    // Whether `key` is in the model at the end of `chain`, before the edit.
    function activeAlong(chain, key) {
      var active = true;      // everything starts in the model
      chain.forEach(function (stage) {
        if (listOf(stage, 'deactivate').indexOf(key) >= 0) active = false;
        if (listOf(stage, 'activate').indexOf(key) >= 0) active = true;
      });
      return active;
    }
    var before = chainTo(project, id).slice(0, -1);
    // The stages that start from this one, and the chain each had before the edit:
    // their state then is the state they keep.
    var children = {};
    stagesOf(project).forEach(function (stage) {
      if (stage.parent === id && stage.id !== id) children[stage.id] = chainTo(project, stage.id);
    });

    function restate(stage, key, want, given) {
      stage.activate = listOf(stage, 'activate').filter(function (k) { return k !== key; });
      stage.deactivate = listOf(stage, 'deactivate').filter(function (k) { return k !== key; });
      // Only state an instruction the parent does not already give.
      if (want !== given) (want ? stage.activate : stage.deactivate).push(key);
    }

    return copy(stagesOf(project)).map(function (stage) {
      if (stage.id === id) {
        keys.forEach(function (key) {
          restate(stage, key, wanted, activeAlong(before, key));
        });
      } else if (children[stage.id]) {
        keys.forEach(function (key) {
          restate(stage, key, activeAlong(children[stage.id], key), wanted);
        });
      }
      return stage;
    });
  }

  /* ── The water of a stage: the twin of core/model/stages.py ─────────────── */

  var LINE_TYPES = ['Phreatic_Multi_Line', 'Head_Line'];
  var LINE_TARGETS = ['domain', 'line'];
  var STAGED_CONDITIONS = ['displacement', 'water_pressure', 'seepage', 'flux'];
  var INTERPOLATE = 'interpolate';
  var DRY = 'dry';
  /* What a stage's soil water says for the phreatic line again (`schemas.PHREATIC`). */
  var PHREATIC = '';

  function isWaterLine(record) {
    return !!record && record.kind === 'water_pressure' && LINE_TARGETS.indexOf(record.on) >= 0
      && LINE_TYPES.indexOf(record.fluid_pressure_type) >= 0;
  }

  /* `schemas.STAGE_VALUES`: the fields of a boundary condition or a load a stage may
     give a value of its own, by kind -- its numbers, never what it is or where it acts. */
  var STAGE_VALUES = {
    water_pressure: ['value', 'reference_coordinate', 'x_coordinates', 'y_coordinates',
                     'z_coordinates', 'pressure_tension_cut_off'],
    flux: ['value'],
    displacement: ['fixed'],
    point: ['components'],
    line: ['components'],
    surface: ['components'],
    normal: ['pressure', 'reference_coordinate']
  };

  /* `Project.valued_records`: the boundary condition, load or normal load `id`, or null. */
  function valuedRecord(project, id) {
    var lists = [(project && project.boundary_conditions) || [],
                 (project && project.loads) || [], (project && project.normal_loads) || []];
    for (var i = 0; i < lists.length; i += 1) {
      var found = lists[i].filter(function (record) { return record.id === id; })[0];
      if (found) return found;
    }
    return null;
  }

  /* `stages.stage_values`: each condition's values in stage `id` (null: the model as
     built) that are not its own, the later stages' over the earlier, field by field. */
  function stageValues(project, id) {
    var values = {};
    (id == null ? [] : chainTo(project, id)).forEach(function (stage) {
      var given = stage.condition_values || {};
      Object.keys(given).forEach(function (condition) {
        values[condition] = Object.assign({}, values[condition] || {}, given[condition]);
      });
    });
    return values;
  }

  /* `stages.water_in`: the water of stage `id`, or of the model as built for null --
     `{phreatic, soil_water, conditions}`. `phreatic` is the phreatic line, typed
     Phreatic_Multi_Line whatever its record says; every other water line on in the
     stage is typed Head_Line among `conditions`, which is every condition on in the
     stage with the values the stage gives it. `soil_water` is each soil that takes a
     water of its own: a head line's id, interpolate or dry. */
  function waterIn(project, id) {
    var chain = id == null ? [] : chainTo(project, id);
    var on = chain.length ? activeParts(project, id) : null;
    var values = stageValues(project, id);
    var named = null;
    var chosen = Object.assign({}, (project && project.soil_water) || {});
    chain.forEach(function (stage) {
      if (stage.phreatic_line != null) named = stage.phreatic_line;
      Object.assign(chosen, stage.soil_water || {});
    });
    var records = (project && project.boundary_conditions) || [];
    var conditions = {};
    records.forEach(function (record) {
      if (record.active === false) return;
      if (on && STAGED_CONDITIONS.indexOf(record.kind) >= 0 && on.indexOf(record.id) < 0) {
        return;
      }
      conditions[record.id] = Object.assign({}, record, values[record.id] || {});
    });
    var lines = records.filter(isWaterLine).filter(function (record) {
      return conditions[record.id];
    }).map(function (record) { return conditions[record.id]; });
    var phreaticId = null;
    if (named != null) {
      phreaticId = lines.some(function (line) { return line.id === named; }) ? named : null;
    } else {
      var typed = lines.filter(function (line) {
        return line.fluid_pressure_type === 'Phreatic_Multi_Line';
      })[0];
      phreaticId = typed ? typed.id : null;
    }
    lines.forEach(function (line) {
      var role = line.id === phreaticId ? 'Phreatic_Multi_Line' : 'Head_Line';
      if (line.fluid_pressure_type !== role) {
        conditions[line.id] = Object.assign({}, line, { fluid_pressure_type: role });
      }
    });
    var heads = lines.filter(function (line) { return line.id !== phreaticId; })
      .map(function (line) { return line.id; });
    var soilWater = {};
    Object.keys(chosen).forEach(function (key) {
      var water = chosen[key];
      if (water === INTERPOLATE || water === DRY || heads.indexOf(water) >= 0) {
        soilWater[key] = water;
      }
    });
    return { phreatic: phreaticId ? conditions[phreaticId] : null, soil_water: soilWater,
             conditions: conditions };
  }

  /* `project` as stage `id` has its water: each condition the stage has on with the
     values the stage gives it, its phreatic line typed Phreatic_Multi_Line and every
     other water line Head_Line, and the soils' water the stage gives them. What draws
     the water of a stage (surface-water.js) reads it as it reads the model as built. */
  function waterView(project, id) {
    if (!project || id == null || !index(project)[id]) return project;
    var water = waterIn(project, id);
    return Object.assign({}, project, {
      boundary_conditions: (project.boundary_conditions || []).map(function (record) {
        return water.conditions[record.id] || record;
      }),
      soil_water: water.soil_water
    });
  }

  /* `stages._children_kept`: `list` with each stage that starts from `id` given, by
     `pin(stage, was)`, what it read (`read(project, stageId)`) before the edit, where
     the edit changed it -- each water edit is its stage's alone, as setActive is. */
  function childrenKept(project, id, list, read, pin) {
    var was = {};
    stagesOf(project).forEach(function (stage) {
      if (stage.parent === id && stage.id !== id) was[stage.id] = read(project, stage.id);
    });
    var after = Object.assign({}, project, { stages: list });
    list.forEach(function (stage) {
      if (Object.prototype.hasOwnProperty.call(was, stage.id)
          && JSON.stringify(read(after, stage.id)) !== JSON.stringify(was[stage.id])) {
        pin(stage, was[stage.id]);
      }
    });
    return list;
  }

  /* `stages.set_phreatic_line`: the water line `line` the phreatic line from stage
     `id` (null: the stage before's again), switched on there if it is off. */
  function setPhreaticLine(project, id, line) {
    var list = line != null && (activeParts(project, id) || []).indexOf(line) < 0
      ? setActive(project, id, [line], true) : copy(stagesOf(project));
    list.forEach(function (stage) {
      if (stage.id === id) stage.phreatic_line = line == null ? null : line;
    });
    return childrenKept(project, id, list, function (p, stage) {
      var found = waterIn(p, stage).phreatic;
      return found ? found.id : null;
    }, function (stage, was) {
      if (was != null) stage.phreatic_line = was;
    });
  }

  /* `stages.set_soil_water`: the soil `soil` takes `water` from stage `id` -- a water
     line's id, interpolate, dry, or PHREATIC; null, the stage before's again. */
  function setSoilWater(project, id, soil, water) {
    var list = copy(stagesOf(project));
    list.forEach(function (stage) {
      if (stage.id !== id) return;
      stage.soil_water = Object.assign({}, stage.soil_water || {});
      if (water == null) delete stage.soil_water[soil];
      else stage.soil_water[soil] = water;
    });
    return childrenKept(project, id, list, function (p, stage) {
      var taken = waterIn(p, stage).soil_water[soil];
      return taken === undefined ? PHREATIC : taken;
    }, function (stage, was) {
      var pinned = {};
      pinned[soil] = was;
      stage.soil_water = Object.assign({}, stage.soil_water || {}, pinned);
    });
  }

  /* ── The material of a soil in a stage ───────────────────────────────── */

  /* `stages.materials_in`: the material of every soil in stage `id`, or of the model as
     built for null -- each layer (`soil_<id>`), each piece a line cut off a layer or a
     surface, and each custom part that is soil -- to a material's id, or to null for
     soil with no material yet. Its own as built with the stages' `soil_material` over it, in order; a piece's own entry wins
     over its layer's or surface's, which stands for every piece without one. */
  function materialsIn(project, id) {
    var own = {};
    ((project && project.layers) || []).forEach(function (layer) {
      own['soil_' + layer.id] = layer.mat;
    });
    Object.assign(own, (project && project.soil_body_materials) || {});
    ((project && project.custom_parts) || []).forEach(function (part) {
      if (part.soil || part.mat) own[part.key] = part.mat || null;   // CustomPart.soil
    });
    var chosen = {};
    (id == null ? [] : chainTo(project, id)).forEach(function (stage) {
      Object.assign(chosen, stage.soil_material || {});
    });
    var has = Object.prototype.hasOwnProperty;
    var out = {};
    Object.keys(own).forEach(function (key) {
      var stem = key.split('__')[0];
      out[key] = has.call(chosen, key) ? chosen[key]
        : has.call(chosen, stem) ? chosen[stem] : own[key];
    });
    return out;
  }

  /* `stages.set_soil_material`: the soil `soil` made of `material` from stage `id`;
     null, of the stage before's again. The material the stage before gives it is no
     entry of the stage's own. Each edit is its stage's alone, as a soil's water is. */
  function setSoilMaterial(project, id, soil, material) {
    var list = copy(stagesOf(project));
    var stage = index(project)[id];
    var inherited = materialsIn(project, stage ? stage.parent : null)[soil];
    list.forEach(function (each) {
      if (each.id !== id) return;
      each.soil_material = Object.assign({}, each.soil_material || {});
      if (material == null || material === inherited) delete each.soil_material[soil];
      else each.soil_material[soil] = material;
    });
    return childrenKept(project, id, list, function (p, each) {
      var made = materialsIn(p, each)[soil];
      return made === undefined ? null : made;
    }, function (each, was) {
      if (was == null) return;
      var pinned = {};
      pinned[soil] = was;
      each.soil_material = Object.assign({}, each.soil_material || {}, pinned);
    });
  }

  /* ── The material of a structure in a stage ────────────────────────── */

  /* The structures that are made of a material (`Project.sectioned_structures`): the
     sheet piles, wall panels and members, the anchors and the interfaces, by id. */
  function sectionedStructures(project) {
    var out = {};
    ['beams', 'anchors', 'interfaces'].forEach(function (list) {
      ((project && project[list]) || []).forEach(function (record) { out[record.id] = record; });
    });
    return out;
  }

  /* The project list of the materials a structure of `kind` takes
     (`Project.section_library`): a sheet pile and a member the beam sections, a wall
     panel the panel sections, an anchor the anchor sections, an interface the interface
     sections. */
  var SECTION_LISTS = { beam: 'beam_sections', member: 'beam_sections',
                        panel: 'panel_sections', anchor: 'anchor_sections',
                        anchor3d: 'anchor_sections', interface: 'interface_sections' };

  function sectionListOf(record) {
    return SECTION_LISTS[(record && record.kind) || 'beam'] || 'beam_sections';
  }

  /* `stages.sections_in`: the material of every structure in stage `id`, or of the
     model as built for null, by the structure's id. Its own `section` with the stages'
     `structure_section` over it, in order. */
  function sectionsIn(project, id) {
    var chosen = {};
    (id == null ? [] : chainTo(project, id)).forEach(function (stage) {
      Object.assign(chosen, stage.structure_section || {});
    });
    var has = Object.prototype.hasOwnProperty;
    var structures = sectionedStructures(project);
    var out = {};
    Object.keys(structures).forEach(function (key) {
      out[key] = has.call(chosen, key) ? chosen[key] : structures[key].section;
    });
    return out;
  }

  /* `stages.set_structure_section`: the structure `structure` made of `section` from
     stage `id`; null, of the stage before's again. The material the stage before gives
     it is no entry of the stage's own, and the stages after keep theirs. */
  function setStructureSection(project, id, structure, section) {
    var list = copy(stagesOf(project));
    var stage = index(project)[id];
    var inherited = sectionsIn(project, stage ? stage.parent : null)[structure];
    list.forEach(function (each) {
      if (each.id !== id) return;
      each.structure_section = Object.assign({}, each.structure_section || {});
      if (section == null || section === inherited) delete each.structure_section[structure];
      else each.structure_section[structure] = section;
    });
    return childrenKept(project, id, list, function (p, each) {
      var made = sectionsIn(p, each)[structure];
      return made === undefined ? null : made;
    }, function (each, was) {
      if (was == null) return;
      var pinned = {};
      pinned[structure] = was;
      each.structure_section = Object.assign({}, each.structure_section || {}, pinned);
    });
  }

  /* `stages.prestress_in`: the prestress of every anchor in stage `id`, or of the
     model as built for null, by id: its own with the stages' `anchor_prestress` over
     it, in order. */
  function prestressIn(project, id) {
    var chosen = {};
    (id == null ? [] : chainTo(project, id)).forEach(function (stage) {
      Object.assign(chosen, stage.anchor_prestress || {});
    });
    var has = Object.prototype.hasOwnProperty;
    var out = {};
    ((project && project.anchors) || []).forEach(function (anchor) {
      out[anchor.id] = has.call(chosen, anchor.id) ? chosen[anchor.id] : (anchor.prestress || 0);
    });
    return out;
  }

  /* `stages.set_anchor_prestress`: the anchor `anchor` with the prestress `prestress`
     from stage `id`; null, the stage before's again. The prestress the stage before
     gives it is no entry of the stage's own, and the stages after keep theirs. */
  function setAnchorPrestress(project, id, anchor, prestress) {
    var list = copy(stagesOf(project));
    var stage = index(project)[id];
    var inherited = prestressIn(project, stage ? stage.parent : null)[anchor];
    list.forEach(function (each) {
      if (each.id !== id) return;
      each.anchor_prestress = Object.assign({}, each.anchor_prestress || {});
      if (prestress == null || prestress === inherited) delete each.anchor_prestress[anchor];
      else each.anchor_prestress[anchor] = prestress;
    });
    return childrenKept(project, id, list, function (p, each) {
      var given = prestressIn(p, each)[anchor];
      return given === undefined ? null : given;
    }, function (each, was) {
      if (was == null) return;
      var pinned = {};
      pinned[anchor] = was;
      each.anchor_prestress = Object.assign({}, each.anchor_prestress || {}, pinned);
    });
  }

  /* `stages.set_values`: the condition or load `condition` with the values `fields`
     from stage `id`, over the ones it gives already; null, the stage before's values
     again. */
  function setValues(project, id, condition, fields) {
    var list = copy(stagesOf(project));
    var record = valuedRecord(project, condition) || {};
    var mine = (index(project)[id] || {}).condition_values || {};
    var touched = fields != null ? Object.keys(fields) : Object.keys(mine[condition] || {});
    list.forEach(function (stage) {
      if (stage.id !== id) return;
      var values = Object.assign({}, stage.condition_values || {});
      if (fields == null) delete values[condition];
      else values[condition] = Object.assign({}, values[condition] || {}, fields);
      stage.condition_values = values;
    });
    return childrenKept(project, id, list, function (p, stage) {
      var given = stageValues(p, stage)[condition] || {};
      var out = {};
      touched.forEach(function (field) {
        out[field] = Object.prototype.hasOwnProperty.call(given, field) ? given[field]
          : record[field] === undefined ? null : record[field];
      });
      return out;
    }, function (stage, was) {
      var values = Object.assign({}, stage.condition_values || {});
      values[condition] = Object.assign({}, was, values[condition] || {});
      stage.condition_values = values;
    });
  }

  /* The stages once stage `stageId` gives `record` -- a boundary condition or a load --
     the values in `fields`, only those a stage may change (`STAGE_VALUES`), over what the
     stage before gives it: replacing what the stage gave it before. A field the same as
     the stage before's is not the stage's own, so a stage left with none says nothing of
     the record. What every window that edits a record in a stage saves. */
  function editedValues(project, stageId, record, fields) {
    var parent = chainTo(project, stageId).slice(-2, -1)[0] || null;
    var inherited = Object.assign({}, record,
                                  parent ? stageValues(project, parent.id)[record.id] || {}
                                         : {});
    var changed = {};
    (STAGE_VALUES[record.kind] || []).forEach(function (field) {
      if (fields[field] === undefined) return;
      if (JSON.stringify(fields[field]) !== JSON.stringify(inherited[field] === undefined
                                                            ? null : inherited[field])) {
        changed[field] = fields[field];
      }
    });
    var cleared = Object.assign({}, project, { stages: setValues(project, stageId, record.id,
                                                                 null) });
    return Object.keys(changed).length
      ? setValues(cleared, stageId, record.id, changed) : cleared.stages;
  }

  /* `record` -- a boundary condition or a load -- as it is in stage `stageId`: with the
     values that stage and the ones before it give it. Itself for null, or a record no
     stage gives a value. */
  function valuesIn(project, stageId, record) {
    if (!record || stageId == null || !index(project)[stageId]) return record;
    var given = stageValues(project, stageId)[record.id];
    return given ? Object.assign({}, record, given) : record;
  }

  /* Whether stage `stageId` gives `record` a value of its own, or one the stages before
     it gave: what its row in the menus marks. */
  function hasValuesIn(project, stageId, record) {
    return !!record && stageId != null && !!stageValues(project, stageId)[record.id];
  }

  /* 'on', 'off' or -- for a group row whose parts differ -- 'mixed', in stage `id`. */
  function stateIn(project, id, keys) {
    var active = activeParts(project, id) || [];
    var on = keys.filter(function (key) { return active.indexOf(key) >= 0; }).length;
    return !on ? 'off' : on === keys.length ? 'on' : 'mixed';
  }

  /* ── The tabs that show one stage ────────────────────────────────────── */

  /* The tabs that show the model as it is in the stage chosen in the list beside the
     mode tabs: Soil, Structures and Flow conditions, where a part is switched on and
     off in that stage, and Calculation settings (mode id "staged"), where the stage
     is set up. Not Mesh: Kratos cannot change the mesh between stages, so a part a
     stage switches off is still meshed, and the Mesh tab shows every part in every
     stage. Not Results either, which shows the stage of the run on screen. */
  var STAGE_MODES = ['soil', 'structures', 'flow', 'staged'];

  function followsStage(mode) {
    return STAGE_MODES.indexOf(mode) >= 0;
  }

  /* The list beside the mode tabs, as `{options: [{value, label, disabled}], value,
     disabled, title}`. One list for every tab, so the stage chosen in one is the
     stage the next one shows.

     In a model tab it offers the project's stages in the order they run, the one
     the stages panel has selected (`selectedId`) chosen. In the Mesh tab it is
     greyed: one mesh serves every stage. In Results it offers the stages of the open
     run, read from `results` (App.Results.state()): a run can be of an older version
     of the project, so its own stages are what it can show, and a stage that wrote
     nothing is greyed, as in the Results explorer.

     `label` is what the closed list shows. In a model tab the stages are the
     project's own, so the open list can change them: `add` puts a "+ New stage"
     button under it (`added`), `edit` lets a right click on a stage delete it
     (`removed`). Neither in Results, whose stages are the run's, nor in the Mesh tab. */
  var PICKER_TITLES = {
    model: 'The stage this tab shows. A part switched off in it is drawn faded; ' +
           'its check box in the Model explorer switches it in this stage only.',
    mesh: 'The mesh is the same in every stage: Kratos cannot change the mesh ' +
          'between stages, so a part a stage switches off is still meshed.',
    none: 'This project has no stages. "+ New stage" in this list adds the initial stage.',
    results: 'The stage whose results are shown.',
    noRun: 'No calculation is open. Calculate, or open a run in the Results menu.'
  };

  function picker(project, mode, phase, results) {
    var model;
    if (mode === 'results') {
      var runStages = (results && results.run && results.stages) || [];
      model = {
        options: runStages.map(function (each) {
          return { value: String(each.index), label: each.index + '  ' + each.stage,
                   disabled: !each.results };
        }),
        value: results && results.stage != null ? String(results.stage) : '',
        disabled: !runStages.length,
        title: runStages.length ? PICKER_TITLES.results : PICKER_TITLES.noRun,
        add: false, edit: false, empty: 'No results'
      };
    } else {
      var sequence = order(project) || stagesOf(project);
      var mesh = mode === 'mesh';
      model = {
        options: sequence.map(function (stage, position) {
          return { value: stage.id, label: (position + 1) + '  ' + stage.name };
        }),
        value: sequence.length ? selectedId(project, phase) : '',
        disabled: mesh,
        title: mesh ? PICKER_TITLES.mesh
          : sequence.length ? PICKER_TITLES.model : PICKER_TITLES.none,
        add: !mesh, edit: !mesh, empty: 'No stages'
      };
    }
    var shown = model.options.filter(function (o) { return o.value === model.value; })[0];
    model.label = shown ? shown.label : model.empty;
    delete model.empty;
    return model;
  }

  /* Which part keys the viewport should not draw as active, given the selected stage.

     In the tabs that follow the stage (`followsStage`) only. The viewport draws them
     faded rather than not at all (viewport.js `stageGhosts`), so a part a stage
     switched off can still be picked, edited, and switched back on -- in Soil and
     Structures the user may be drawing against it. The Mesh tab hides nothing, for
     the reason `STAGE_MODES` gives.

     Empty for an unstaged project, which is the compatibility case: one model, all of
     it, exported exactly as it always was. Empty too when no stage is selected or the
     selected one has gone -- "hide nothing" is the safe answer to "I do not know",
     because the opposite hides the whole model. */
  /* The stage on screen: `wanted` when the project has it, else the first stage, else
     null. The stages panel highlights the first stage when the remembered one is not in
     the project (a fresh boot, a project just opened), so the viewport has to read the
     selection the same way -- or the panel shows the initial stage while the viewport
     ghosts nothing until the user clicks away and back. */
  function selectedId(project, wanted) {
    var list = stagesOf(project);
    if (!list.length) return null;
    var found = list.filter(function (stage) { return stage.id === wanted; })[0];
    return (found || list[0]).id;
  }

  function hiddenKeys(project, stageId, mode) {
    if (!followsStage(mode)) return [];
    var active = activeParts(project, stageId);
    if (!active) return [];
    return stageableKeys(project).filter(function (key) {
      return active.indexOf(key) < 0;
    });
  }

  /* The name a reader knows a stageable part by, as the Model explorer shows it: a
     soil body's label ("Soil_Top · lift 1"), or the name of the object with that id
     (a wall, a load, an interface ...). A key that names nothing is shown as it is. */
  function partLabel(project, key) {
    if (!project) return key;
    var bodies = project.soil_body_labels || {};
    if (bodies[key]) return bodies[key];
    var fields = Object.keys(project).filter(function (field) {
      return field !== 'stages' && Array.isArray(project[field]);
    });
    for (var i = 0; i < fields.length; i += 1) {
      var match = project[fields[i]].filter(function (item) {
        return item && typeof item === 'object' && item.id === key && item.name;
      })[0];
      if (match) return match.name;
    }
    return key;
  }

  return {
    FLOW: FLOW, CALCULATION_TYPES: CALCULATION_TYPES,
    STRESS_INITIALISATIONS: STRESS_INITIALISATIONS, TIME_INTEGRATIONS: TIME_INTEGRATIONS,
    CONVERGENCE_CRITERIA: CONVERGENCE_CRITERIA, criteriaOf: criteriaOf,
    ABSOLUTE_TOLERANCES: ABSOLUTE_TOLERANCES,
    groundwaterFlow: groundwaterFlow, kindOf: kindOf, edited: edited,
    initialOf: initialOf, isInitial: isInitial,
    chainTo: chainTo, activeParts: activeParts, stageableKeys: stageableKeys,
    hiddenKeys: hiddenKeys, partLabel: partLabel, selectedId: selectedId,
    STAGE_MODES: STAGE_MODES, followsStage: followsStage, picker: picker,
    order: order, branchProblem: branchProblem, rows: rows, overview: overview,
    startOf: startOf,
    added: added, inserted: inserted, removed: removed, copied: copied,
    ownership: ownership, toggled: toggled, setActive: setActive, stateIn: stateIn,
    PHREATIC: PHREATIC, DRY: DRY, INTERPOLATE: INTERPOLATE,
    waterIn: waterIn, waterView: waterView, stageValues: stageValues,
    setPhreaticLine: setPhreaticLine,
    setSoilWater: setSoilWater, setValues: setValues,
    materialsIn: materialsIn, setSoilMaterial: setSoilMaterial,
    sectionsIn: sectionsIn, setStructureSection: setStructureSection,
    sectionListOf: sectionListOf,
    prestressIn: prestressIn, setAnchorPrestress: setAnchorPrestress,
    STAGE_VALUES: STAGE_VALUES, valuedRecord: valuedRecord, editedValues: editedValues,
    valuesIn: valuesIn, hasValuesIn: hasValuesIn,
    resolveSolver: resolveSolver, solverRows: solverRows, solverSetting: solverSetting,
    solverLabel: solverLabel, iterates: iterates, editedSolver: editedSolver
  };
})();

/* Deprecated: the name before Styx took Kratos' word. */
App.Phases = App.Stages;
