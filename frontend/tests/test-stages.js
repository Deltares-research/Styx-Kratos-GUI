/* ══════════════════════════════════════════════════════════════════
   test-stages.js — the stage model in the browser.

   Two halves, and the first matters more than it looks.

   `App.Stages.activeParts` is a second implementation of
   `core/model/stages.py:active_parts`. It exists because the viewport has to grey out
   what a stage switched off on every click, and cannot ask the server each time. Two
   implementations of one rule drift, so both are held to one generated document --
   `fixtures/stage-cases.js`, owned by `tests/test_stage_parity.py`, which
   rebuilds it from the real Python and fails if what is on disk is not what the
   server computes. The cases in it are the ones a careless chain walk gets wrong: a
   part switched off and later back on, an instruction that changes nothing, and a
   stage that says nothing at all.

   The second half is the editing: what the toolbar's four buttons do to a list, and
   what the panel shows for a stage. Those are pure list transforms here; the PATCH
   that follows them is `patches.js`' business.
   ══════════════════════════════════════════════════════════════════ */

(function () {

  var FIXTURE = window.STAGE_FIXTURE;

  function project() {
    return JSON.parse(JSON.stringify(FIXTURE.project));
  }

  /* ── Parity with the server ──────────────────────────────────────────── */

  test('the fixture is loaded at all', function () {
    T.ok(FIXTURE, 'fixtures/stage-cases.js did not load -- is it in index.html?');
    T.ok(FIXTURE.project.stages.length > 0);
  });

  test('App.Phases is the same module as App.Stages', function () {
    T.ok(App.Phases === App.Stages, 'the old name is an alias');
  });

  test('reads project.stages', function () {
    var p = { stages: [{ id: 's1', name: 'Initial', parent: null, deactivate: ['wall'] }],
              stageable_parts: ['wall', 'soil_1'] };
    T.eq(App.Stages.activeParts(p, 's1'), ['soil_1']);
  });

  test('older projects derive unique stageable keys from both activation lists', function () {
    var p = { stages: [
      { id: 'initial', parent: null, activate: ['wall', 'soil'], deactivate: ['load'] },
      { id: 'dig', parent: 'initial', activate: ['load'], deactivate: ['soil', 'soil'] }
    ] };
    T.eq(App.Stages.stageableKeys(p), ['load', 'soil', 'wall']);
    T.eq(App.Stages.activeParts(p, 'initial'), ['soil', 'wall']);
    T.eq(App.Stages.activeParts(p, 'dig'), ['load', 'wall']);
    T.eq(p.stages[1].deactivate, ['soil', 'soil'], 'reading does not rewrite the saved stages');
  });

  test('activeParts agrees with the server for every stage in the fixture',
       function () {
    var p = project();
    Object.keys(FIXTURE.active_parts).forEach(function (id) {
      T.eq(App.Stages.activeParts(p, id).slice().sort(),
           FIXTURE.active_parts[id].slice().sort(),
           'stage ' + id + ' disagrees with core/model/stages.py');
    });
  });

  /* The water of each stage, held to core/model/stages.py's `water_in`: its phreatic
     line, the water of its soils, and the values it gives its conditions. */
  Object.keys(FIXTURE.water_in || {}).forEach(function (id) {
    test('waterIn(' + id + ') agrees with the server', function () {
      var p = project();
      var stage = id === 'as_built' ? null : id;
      var water = App.Stages.waterIn(p, stage);
      var expected = FIXTURE.water_in[id];
      T.eq(water.phreatic ? water.phreatic.id : null, expected.phreatic, 'phreatic line');
      T.eq(water.soil_water, expected.soil_water, 'soil water');
      T.eq(App.Stages.stageValues(p, stage), expected.values, 'values');
    });
  });

  /* The material of each soil in each stage, held to core/model/stages.py's
     `materials_in`. */
  Object.keys(FIXTURE.materials_in || {}).forEach(function (id) {
    test('materialsIn(' + id + ') agrees with the server', function () {
      T.eq(App.Stages.materialsIn(project(), id === 'as_built' ? null : id),
           FIXTURE.materials_in[id]);
    });
  });

  test('the fixture has a stage that makes a soil of another material', function () {
    var made = FIXTURE.materials_in || {};
    T.ok(made.prop && made.as_built && made.prop.soil_L2 !== made.as_built.soil_L2);
  });

  /* The material of each structure in each stage, held to core/model/stages.py's
     `sections_in`. */
  Object.keys(FIXTURE.sections_in || {}).forEach(function (id) {
    test('sectionsIn(' + id + ') agrees with the server', function () {
      T.eq(App.Stages.sectionsIn(project(), id === 'as_built' ? null : id),
           FIXTURE.sections_in[id]);
    });
  });

  /* The prestress of each anchor in each stage, held to core/model/stages.py's
     `prestress_in`. */
  Object.keys(FIXTURE.prestress_in || {}).forEach(function (id) {
    test('prestressIn(' + id + ') agrees with the server', function () {
      T.eq(App.Stages.prestressIn(project(), id === 'as_built' ? null : id),
           FIXTURE.prestress_in[id]);
    });
  });

  test('the fixture has a stage that makes a structure of another material', function () {
    var made = FIXTURE.sections_in || {};
    T.ok(made.prop && made.as_built && made.prop.pile !== made.as_built.pile);
    T.ok(made.dig_2 && made.dig_2.tie !== made.as_built.tie);
  });

  test('a stage that names its phreatic line types every other line a head line',
       function () {
    var water = App.Stages.waterIn(project(), 'dig_1');
    T.eq(water.phreatic.fluid_pressure_type, 'Phreatic_Multi_Line');
    T.eq(water.conditions.high.fluid_pressure_type, 'Head_Line');
  });

  /* The editing, held to core/model/stages.py's twins: the command line adds, inserts,
     deletes, copies and switches parts the way the toolbar and the explorer do. */
  (FIXTURE.edits || []).forEach(function (edit) {
    test('App.Stages.' + edit.call + '(' + JSON.stringify(edit.args).slice(1, -1)
         + ') agrees with the command line', function () {
      var args = [project()].concat(JSON.parse(JSON.stringify(edit.args)));
      T.eq(App.Stages[edit.call].apply(null, args), edit.result);
    });
  });

  /* The expert solver settings, held to core/model/solver.py's `resolve` by the
     fixture tests/test_solver_parity.py writes. */
  var SOLVER = window.SOLVER_FIXTURE;

  test('the expert settings catalogue and its fixture are loaded', function () {
    T.ok((App.SOLVER_SETTINGS || []).length > 0,
         'js/solver-settings.js did not load -- is it in index.html?');
    T.ok(SOLVER && SOLVER.cases.length > 0,
         'fixtures/solver-cases.js did not load -- is it in index.html?');
  });

  ((SOLVER && SOLVER.cases) || []).forEach(function (each) {
    test('resolveSolver(' + each.calculation + ', ' + each.time_integration + ', ' +
         JSON.stringify(each.overrides) + ', ' + each.model_strategy +
         ') agrees with the server', function () {
      T.eq(App.Stages.resolveSolver(each.calculation, each.time_integration,
                                    each.overrides, each.model_strategy), each.rows);
    });
  });

  function solverValue(rows, key) {
    var row = rows.filter(function (each) { return each.key === key; })[0];
    return row ? row.value : undefined;
  }

  test('a mechanical stage is solved by Newton-Raphson with a scaled Sparse LU',
       function () {
    var rows = App.Stages.solverRows({}, { calculation: 'mechanical',
                                           time_integration: 'static' });
    T.eq(solverValue(rows, 'strategy_type'), 'newton_raphson');
    T.eq(solverValue(rows, 'number_cycles'), 1);
    T.eq(solverValue(rows, 'linear_solver_scaling'), true);
    var linear = rows.filter(function (row) { return row.key === 'linear_solver_type'; })[0];
    T.eq(linear.value, 'LinearSolversApplication.sparse_lu');
    T.eq(linear.locked, null);
  });

  test('the quasi-Newton strategy fixes its Sparse LU', function () {
    var rows = App.Stages.solverRows({}, {
      calculation: 'mechanical', time_integration: 'static',
      solver_settings: { strategy_type: 'quasi_newton' } });
    var linear = rows.filter(function (row) { return row.key === 'linear_solver_type'; })[0];
    T.eq(linear.value, 'LinearSolversApplication.sparse_lu');
    T.ok(linear.locked, 'the quasi-Newton strategy fixes its linear solver');
  });

  test('another strategy lets the linear solver be chosen', function () {
    var rows = App.Stages.solverRows({}, {
      calculation: 'mechanical', time_integration: 'static',
      solver_settings: { strategy_type: 'newton_raphson', linear_solver_type: 'amgcl' } });
    var linear = rows.filter(function (row) { return row.key === 'linear_solver_type'; })[0];
    T.eq(linear.locked, null);
    T.eq(linear.value, 'amgcl');
    T.eq(solverValue(rows, 'linear_solver_smoother_type'), 'ilu0',
         'an AMGCL solver has its own settings');
    T.eq(solverValue(rows, 'quasi_newton_type'), undefined,
         'and the quasi-Newton ones are gone');
  });

  test('a flow stage takes its default strategy from the server', function () {
    var p = { model_strategies: { only: 'newton_raphson_with_seepage' } };
    var rows = App.Stages.solverRows(p, { id: 'only', calculation: 'flow',
                                          time_integration: 'static' });
    var strategy = rows[0];
    T.eq(strategy.value, 'newton_raphson_with_seepage');
    T.ok(strategy.locked, 'a seepage face fixes it');
    T.eq(App.Stages.solverLabel('strategy_type', strategy.value),
         'Newton-Raphson with seepage');
  });

  test('only a dynamic stage has a time scheme', function () {
    var still = App.Stages.solverRows({}, { calculation: 'mechanical',
                                            time_integration: 'static' });
    var moving = App.Stages.solverRows({}, { calculation: 'mechanical',
                                             time_integration: 'dynamic' });
    T.eq(solverValue(still, 'newmark_beta'), undefined);
    T.eq(solverValue(moving, 'newmark_beta'), 0.25);
  });

  test('the linear strategy has nothing to converge', function () {
    T.ok(App.Stages.iterates(App.Stages.solverRows({}, { calculation: 'mechanical' })));
    T.ok(!App.Stages.iterates(App.Stages.solverRows({}, {
      calculation: 'mechanical', solver_settings: { strategy_type: 'linear' } })));
  });

  test('a part switched off and later back on is on', function () {
    /* The case that separates walking the chain from reading the last instruction:
       `soil_L1__outside` is deactivated at dig_1 and activated again at dig_2. */
    var p = project();
    T.ok(App.Stages.activeParts(p, 'dig_1').indexOf('soil_L1__outside') < 0);
    T.ok(App.Stages.activeParts(p, 'dig_2').indexOf('soil_L1__outside') >= 0);
  });

  test('an instruction that changes nothing changes nothing', function () {
    var p = project();
    T.eq(App.Stages.activeParts(p, 'settle').slice().sort(),
         App.Stages.activeParts(p, 'dig_2').slice().sort());
  });

  test('everything is active before any stage switches something off', function () {
    /* The mesh carries every part; the first stage's job is to switch off what has
       not been built yet. Same starting point as the server's. */
    var p = project();
    p.stages = [{ id: 'only', name: 'Only', parent: null,
                  activate: [], deactivate: [] }];
    T.eq(App.Stages.activeParts(p, 'only').slice().sort(),
         FIXTURE.stageable_keys.slice().sort());
  });

  test('a stage nobody has heard of has no active set rather than throwing',
       function () {
    T.eq(App.Stages.activeParts(project(), 'no_such_stage'), null);
  });

  /* ── The execution order ─────────────────────────────────────────────── */

  test('the order is the chain, and matches the server', function () {
    T.eq(App.Stages.order(project()).map(function (ph) { return ph.id; }),
         FIXTURE.order);
  });

  test('a branch has no order, and says which stages branch', function () {
    var p = project();
    p.stages = [
      { id: 'root', name: 'Root', parent: null },
      { id: 'a', name: 'A', parent: 'root' },
      { id: 'b', name: 'B', parent: 'root' }
    ];
    T.eq(App.Stages.order(p), null);
    var problem = App.Stages.branchProblem(p);
    T.ok(problem, 'a branching tree reported no problem');
    T.ok(problem.indexOf('a') >= 0 && problem.indexOf('b') >= 0,
         'the message does not name the stages that branch: ' + problem);
  });

  test('a chain has no branch problem', function () {
    T.eq(App.Stages.branchProblem(project()), null);
  });

  /* ── The panel rows ──────────────────────────────────────────────────── */

  test('every stage becomes one row, in execution order', function () {
    var rows = App.Stages.rows(project());
    T.eq(rows.map(function (r) { return r.id; }), FIXTURE.order);
  });

  test('a row carries what the frozen panel draws', function () {
    var row = App.Stages.rows(project())[0];
    /* js/explorer.js:286-291 reads exactly these four off each row, and the dot's
       class is one of three the stylesheet defines (css/components.css:222-224). */
    T.eq(row.id, 'initial');
    T.eq(row.name, 'Initial stage');
    T.eq(row.kind, 'Mechanical, K0');
    T.ok(['initial', 'done', 'pending'].indexOf(row.state) >= 0, row.state);
    T.eq(typeof row.depth, 'number');
  });

  /* Each stage is indented under the one it starts from. In a chain -- which is
     the only shape Kratos can run -- that is a staircase, which is what the frozen
     mockup's hardcoded rows show too. */
  test('depth follows the parent chain', function () {
    var depths = App.Stages.rows(project()).map(function (r) { return r.depth; });
    T.eq(depths, [0, 1, 2, 3, 4, 5, 6]);
  });

  test('the first stage is drawn as the initial one', function () {
    T.eq(App.Stages.rows(project())[0].state, 'initial');
  });

  test('stages that have not been run are pending', function () {
    App.Stages.rows(project()).slice(1).forEach(function (row) {
      T.eq(row.state, 'pending', row.id + ' is not pending before a run');
    });
  });

  /* The run log names the stage it reached (core/analysis/calculation.py's `failed_stage`),
     so the dots can say how far it got rather than all staying grey. */
  test('a finished run marks the stages that completed', function () {
    var rows = App.Stages.rows(project(), { completed: 3 });
    T.eq(rows[0].state, 'initial');
    T.eq(rows[1].state, 'done');
    T.eq(rows[2].state, 'done');
    T.eq(rows[3].state, 'pending');
  });

  /* ── Editing the list ────────────────────────────────────────────────── */

  test('add puts a new stage at the end of the chain', function () {
    var p = project();
    var list = App.Stages.added(p);
    T.eq(list.length, p.stages.length + 1);
    T.eq(list[list.length - 1].parent, 'settle',
         'the new stage does not start from the last one');
    T.eq(list[list.length - 1].calculation, 'mechanical');
    T.eq(list[list.length - 1].stress_initialisation, 'none');
    T.eq(list[list.length - 1].time_integration, 'static');
  });

  /* ── The three choices of a stage ────────────────────────────────────── */

  test('a row says what a stage solves for, and how', function () {
    var kind = App.Stages.kindOf;
    T.eq(kind({ calculation: 'mechanical', stress_initialisation: 'none' }), 'Mechanical');
    T.eq(kind({ calculation: 'mechanical', stress_initialisation: 'gravity' }),
         'Mechanical, gravity');
    T.eq(kind({ calculation: 'flow', time_integration: 'dynamic' }), 'Flow, dynamic');
  });

  test('the calculation types are mechanical and flow', function () {
    T.eq(App.Stages.CALCULATION_TYPES.map(function (o) { return o[0]; }),
         ['mechanical', 'flow']);
    T.eq(App.Stages.STRESS_INITIALISATIONS.map(function (o) { return o[0]; }),
         ['K0', 'gravity', 'none']);
    T.eq(App.Stages.TIME_INTEGRATIONS.map(function (o) { return o[0]; }),
         ['static', 'dynamic']);
  });

  /* The calculation type and the stress initialisation are the initial stage's
     (`core.model.stages.edited`); the parity fixture holds the rest of it. */
  test('a flow sequence is chosen in the initial stage, and has no stresses', function () {
    var list = App.Stages.edited(project(), 'initial', 'calculation', 'flow');
    T.ok(list.every(function (stage) { return stage.calculation === 'flow'; }),
         'not every stage became a flow stage');
    T.ok(list.every(function (stage) { return stage.stress_initialisation === 'none'; }));
    T.eq(App.Stages.edited(project(), 'dig_1', 'calculation', 'flow'), project().stages,
         'a later stage changed the calculation type');
    T.eq(App.Stages.edited(project(), 'dig_1', 'stress_initialisation', 'K0'),
         project().stages, 'a later stage got a stress initialisation');
  });

  test('trying flow and going back to mechanical keeps the self weight', function () {
    var p = project();
    p.stages = App.Stages.edited(p, 'initial', 'calculation', 'flow');
    var back = App.Stages.edited(p, 'initial', 'calculation', 'mechanical');
    T.eq(back.map(function (stage) { return stage.stress_initialisation; }),
         back.map(function (stage) {
           return stage.id === 'initial' ? 'gravity' : 'none';
         }));
  });

  test('a later stage with a stress initialisation can go back to none', function () {
    var p = project();
    p.stages[1].stress_initialisation = 'K0';
    var list = App.Stages.edited(p, p.stages[1].id, 'stress_initialisation', 'none');
    T.eq(list[1].stress_initialisation, 'none');
  });

  test('a project with no stages gets the initial stage first', function () {
    var list = App.Stages.added({ stageable_parts: [], stages: [] });
    T.eq(list.length, 1);
    T.eq([list[0].id, list[0].name, list[0].parent, list[0].stress_initialisation],
         ['initial', 'Initial stage', null, 'gravity']);
  });

  test('the initial stage is neither deleted nor preceded', function () {
    T.eq(App.Stages.removed(project(), 'initial'), project().stages);
    T.eq(App.Stages.inserted(project(), 'initial'), project().stages);
    T.ok(App.Stages.isInitial(project(), 'initial'));
    T.ok(!App.Stages.isInitial(project(), 'dig_1'));
  });

  test('add gives the new stage an id nothing else has', function () {
    var p = project();
    var list = App.Stages.added(p);
    var ids = list.map(function (ph) { return ph.id; });
    T.eq(ids.length, new Set(ids).size, 'duplicate stage id: ' + ids.join(', '));
  });

  // Issue #135: after the two default stages, Add made `Stage 3` with the id `stage_1`.
  test('add gives the new stage the same number in its name and its id', function () {
    var p = project();
    p.stages = [
      { id: 'initial', name: 'Initial stage', parent: null },
      { id: 'null_step', name: 'Null step', parent: 'initial' }
    ];
    var made = App.Stages.added(p)[2];
    T.eq([made.id, made.name], ['stage_3', 'Stage 3']);

    p.stages.push({ id: 'dig', name: 'Stage 4', parent: 'null_step' });
    made = App.Stages.added(p)[3];
    T.eq([made.id, made.name], ['stage_5', 'Stage 5'], 'a number whose name is taken is skipped');
  });

  test('add on an empty project makes a root', function () {
    var p = project();
    p.stages = [];
    var list = App.Stages.added(p);
    T.eq(list.length, 1);
    T.eq(list[0].parent, null);
  });

  /* Insert is the button that puts a stage *between* the selected one and its
     parent, which means re-parenting the selected one onto the newcomer. Getting that
     wrong makes a branch, which the server then refuses. */
  test('insert splices a stage in above the selected one', function () {
    var p = project();
    var was = p.stages.map(function (ph) { return ph.id; });
    var list = App.Stages.inserted(p, 'dig_1');

    var fresh = list.filter(function (ph) { return was.indexOf(ph.id) < 0; });
    T.eq(fresh.length, 1, 'insert did not add exactly one stage');

    var byId = {};
    list.forEach(function (ph) { byId[ph.id] = ph; });
    T.eq(fresh[0].parent, 'build_wall', 'the new stage did not take dig_1s parent');
    T.eq(byId['dig_1'].parent, fresh[0].id, 'dig_1 was not re-parented onto it');
  });

  test('inserting never leaves a branch behind', function () {
    var p = project();
    p.stages = App.Stages.inserted(p, 'prop');
    T.eq(App.Stages.branchProblem(p), null);
    T.eq(App.Stages.order(p).length, 8);
  });

  test('delete removes the stage and heals the chain', function () {
    var p = project();
    var list = App.Stages.removed(p, 'prop');
    T.eq(list.length, p.stages.length - 1);
    var byId = {};
    list.forEach(function (ph) { byId[ph.id] = ph; });
    T.ok(!byId['prop'], 'prop survived the delete');
    /* Its child has to adopt its parent, or the chain is cut in two and every stage
       after it becomes unreachable. */
    T.eq(byId['dig_2'].parent, 'dig_1');
    p.stages = list;
    T.eq(App.Stages.branchProblem(p), null);
    T.eq(App.Stages.order(p).length, 6);
  });

  test('the only stage is the initial stage, and is not deleted either', function () {
    var p = project();
    p.stages = [{ id: 'only', name: 'Only', parent: null }];
    T.eq(App.Stages.removed(p, 'only'), p.stages);
  });

  /* What a copy is *for* is repeating a dig: same solver settings, same shape, new
     parts. Copying the instructions too would switch the same bodies off twice, which
     Kratos tolerates and a reader does not. */
  test('copy repeats the settings but not the instructions', function () {
    var p = project();
    var was = p.stages.map(function (ph) { return ph.id; });
    var list = App.Stages.copied(p, 'build_wall');
    var made = list.filter(function (ph) { return was.indexOf(ph.id) < 0; })[0];
    T.ok(made, 'copy added no stage');
    T.eq(made.calculation, 'mechanical');
    T.eq(made.stress_initialisation, 'none');
    T.eq(made.reset_displacements, true, 'the solver settings were not carried over');
    T.eq(made.activate, []);
    T.eq(made.deactivate, []);
    T.ok(made.id !== 'build_wall');
  });

  test('a copy is spliced in after its original, not appended', function () {
    var p = project();
    var was = p.stages.map(function (ph) { return ph.id; });
    var list = App.Stages.copied(p, 'build_wall');
    var byId = {};
    list.forEach(function (ph) { byId[ph.id] = ph; });
    var made = list.filter(function (ph) { return was.indexOf(ph.id) < 0; })[0];
    T.eq(made.parent, 'build_wall');
    T.eq(byId['dig_1'].parent, made.id, 'dig_1 was not re-parented onto the copy');
    p.stages = list;
    T.eq(App.Stages.branchProblem(p), null);
  });

  /* ── Toggling a part in a stage (the viewport's edit) ────────────────── */

  test('toggling an active part deactivates it in that stage', function () {
    var p = project();
    var list = App.Stages.toggled(p, 'prop', 'soil_L2__pit');
    var stage = list.filter(function (ph) { return ph.id === 'prop'; })[0];
    T.ok(stage.deactivate.indexOf('soil_L2__pit') >= 0);
    T.ok(stage.activate.indexOf('soil_L2__pit') < 0, 'the part is in both lists');
  });

  test('toggling an inactive part activates it', function () {
    var p = project();
    // Off since `initial`, and untouched since -- so at `prop` it is genuinely off.
    T.ok(App.Stages.activeParts(p, 'prop').indexOf('soil_L1__lift2') < 0,
         'the fixture no longer has this part switched off at prop');

    var list = App.Stages.toggled(p, 'prop', 'soil_L1__lift2');
    var stage = list.filter(function (ph) { return ph.id === 'prop'; })[0];
    T.ok(stage.activate.indexOf('soil_L1__lift2') >= 0);
    T.ok(stage.deactivate.indexOf('soil_L1__lift2') < 0);
  });

  test('toggling twice returns the stage to where it started', function () {
    var p = project();
    var before = JSON.stringify(p.stages.filter(function (ph) {
      return ph.id === 'prop';
    })[0]);
    p.stages = App.Stages.toggled(p, 'prop', 'soil_L2__pit');
    p.stages = App.Stages.toggled(p, 'prop', 'soil_L2__pit');
    var after = JSON.stringify(p.stages.filter(function (ph) {
      return ph.id === 'prop';
    })[0]);
    T.eq(after, before, 'a part toggled twice left an instruction behind');
  });

  test('toggling never puts a part in both lists of one stage', function () {
    /* `Stage._one_instruction_per_part` refuses that outright, so a toggle that
       produced it would be rejected by the server with the edit already on screen. */
    var p = project();
    ['soil_L2__pit', 'pile', 'tie', 'soil_L1__lift3'].forEach(function (key) {
      p.stages = App.Stages.toggled(p, 'dig_2', key);
      var stage = p.stages.filter(function (ph) { return ph.id === 'dig_2'; })[0];
      T.eq((stage.activate || []).filter(function (k) {
        return (stage.deactivate || []).indexOf(k) >= 0;
      }), [], 'both lists name ' + key);
    });
  });

  /* ── Inherited vs owned, which is what the viewport greys differently ── */

  test('a part switched off by an ancestor is inherited, not owned', function () {
    var p = project();
    /* `soil_L1__lift3` is switched off in `initial` and never mentioned again. */
    T.eq(App.Stages.ownership(p, 'prop', 'soil_L1__lift3'), 'inherited');
    T.eq(App.Stages.ownership(p, 'initial', 'soil_L1__lift3'), 'own');
  });

  test('a part nothing has touched is neither', function () {
    T.eq(App.Stages.ownership(project(), 'prop', 'soil_L3'), null);
  });

  test('a part re-activated in this stage is owned by it', function () {
    T.eq(App.Stages.ownership(project(), 'dig_2', 'soil_L1__outside'), 'own');
  });

  /* ── What the viewport hides ─────────────────────────────────────────── */

  test('the Mesh tab shows every part, whatever the stage', function () {
    /* Kratos cannot change the mesh between stages: a part a stage switches off is
       still meshed, so the Mesh tab draws the whole model in every stage. */
    T.eq(App.Stages.hiddenKeys(project(), 'dig_2', 'mesh'), []);
    T.ok(!App.Stages.followsStage('mesh'));
    T.ok(!App.Stages.followsStage('results'), 'Results reads the stage of its run');
    T.ok(!App.Stages.followsStage(undefined));
  });

  test('every model tab shows the stage chosen beside the tabs', function () {
    /* Soil, Structures and Flow conditions show the model as it is in the selected
       stage, and so does Calculation settings (mode id "staged"). */
    ['soil', 'structures', 'flow', 'staged'].forEach(function (mode) {
      T.ok(App.Stages.followsStage(mode), mode + ' does not follow the stage');
      var hidden = App.Stages.hiddenKeys(project(), 'prop', mode);
      T.ok(hidden.indexOf('soil_L1__lift2') >= 0, mode + ': an inactive lift is shown as active');
      T.ok(hidden.indexOf('soil_L2__pit') < 0, mode + ': an active body is shown as inactive');
    });
  });

  /* ── The stage list beside the mode tabs ─────────────────────────────── */

  test('the stage list offers the stages in the order they run', function () {
    var p = project();
    var order = App.Stages.order(p);
    var picker = App.Stages.picker(p, 'soil', order[1].id, null);
    T.eq(picker.options.map(function (o) { return o.value; }),
         order.map(function (stage) { return stage.id; }));
    T.eq(picker.options[0].label, '1  ' + order[0].name, 'numbered as they run');
    T.eq(picker.value, order[1].id);
    T.eq(picker.label, '2  ' + order[1].name, 'the closed list shows the stage chosen');
    T.ok(!picker.disabled);
  });

  test('the stage list adds and deletes stages in every tab that follows the stage', function () {
    var p = project();
    App.Stages.STAGE_MODES.forEach(function (mode) {
      var picker = App.Stages.picker(p, mode, 'prop', null);
      T.ok(picker.add && picker.edit, mode);
    });
    var mesh = App.Stages.picker(p, 'mesh', 'prop', null);
    T.ok(!mesh.add && !mesh.edit, 'not in the Mesh tab, where the list is greyed');
  });

  test('the stage list falls back to the first stage, as the stage panel does', function () {
    var p = project();
    T.eq(App.Stages.picker(p, 'structures', 'no_such_stage', null).value,
         App.Stages.order(p)[0].id);
  });

  test('the stage list is greyed in the Mesh tab: one mesh serves every stage', function () {
    var p = project();
    var picker = App.Stages.picker(p, 'mesh', 'prop', null);
    T.ok(picker.disabled);
    T.eq(picker.value, 'prop', 'it still says which stage the other tabs show');
    T.ok(/mesh/i.test(picker.title), 'the tooltip says why');
  });

  test('a project with no stages offers only to add the initial stage', function () {
    var p = project();
    p.stages = [];
    var picker = App.Stages.picker(p, 'soil', null, null);
    T.ok(!picker.disabled, 'open, for "+ New stage"');
    T.ok(picker.add, 'which adds the initial stage');
    T.eq(picker.options, []);
    T.eq(picker.label, 'No stages');
    T.eq(picker.value, '');
    T.ok(/New stage/.test(picker.title), 'the tooltip says how to add one');
    T.ok(App.Stages.picker(p, 'mesh', null, null).disabled, 'greyed in the Mesh tab');
  });

  test('in Results the stage list is the open run\'s stages', function () {
    /* A run may be of an older version of the project, so it offers what the run
       wrote rather than the project's stages; a stage with no results is greyed. */
    var results = { run: 'run_1', stage: 2, stages: [
      { index: 1, stage: 'Initial stage', results: true },
      { index: 2, stage: 'Dig', results: true },
      { index: 3, stage: 'Prop', results: false }
    ] };
    var picker = App.Stages.picker(project(), 'results', 'prop', results);
    T.eq(picker.options.map(function (o) { return o.value; }), ['1', '2', '3']);
    T.eq(picker.options[1].label, '2  Dig');
    T.eq(picker.options.map(function (o) { return !!o.disabled; }), [false, false, true]);
    T.eq(picker.value, '2');
    T.ok(!picker.disabled);
    T.ok(!picker.add && !picker.edit, 'the run\'s stages are not the project\'s to change');
  });

  test('in Results with no run open the stage list is greyed', function () {
    var picker = App.Stages.picker(project(), 'results', 'prop', { run: null, stages: [] });
    T.ok(picker.disabled);
    T.ok(/calculat/i.test(picker.title));
  });

  test('a part is named as the Model explorer names it, not by its key', function () {
    /* The Stages window lists the parts a stage switches; `beam_1` and
       `normalload_2` tell the reader nothing the Model explorer would. */
    var p = {
      soil_body_labels: { soil_L1__lift1: 'Soil_Top · lift 1' },
      beams: [{ id: 'beam_1', name: 'SheetPileWall' }],
      normal_loads: [{ id: 'normalload_2', name: 'WaterLoad_Stage2' }],
      stages: [{ id: 'beam_1', name: 'A stage that shares the id' }]
    };
    T.eq(App.Stages.partLabel(p, 'soil_L1__lift1'), 'Soil_Top · lift 1');
    T.eq(App.Stages.partLabel(p, 'beam_1'), 'SheetPileWall', 'a stage is not a part');
    T.eq(App.Stages.partLabel(p, 'normalload_2'), 'WaterLoad_Stage2');
    T.eq(App.Stages.partLabel(p, 'gone'), 'gone', 'a key with no part is shown as it is');
    T.eq(App.Stages.partLabel(null, 'beam_1'), 'beam_1');
  });

  test('the hidden set is exactly the complement of the active one', function () {
    var p = project();
    Object.keys(FIXTURE.active_parts).forEach(function (id) {
      var active = App.Stages.activeParts(p, id);
      var hidden = App.Stages.hiddenKeys(p, id, 'staged');
      T.eq(active.concat(hidden).sort(),
           App.Stages.stageableKeys(p).slice().sort(),
           'stage ' + id + ' neither shows nor hides every part');
      T.eq(active.filter(function (k) { return hidden.indexOf(k) >= 0; }), [],
           'stage ' + id + ' both shows and hides a part');
    });
  });

  test('a project with no stages hides nothing, in any mode', function () {
    /* The compatibility case: an unstaged project is one model, all of it, and
       no tab may start hiding parts of it. */
    var p = project();
    p.stages = [];
    ['soil', 'structures', 'flow', 'staged'].forEach(function (mode) {
      T.eq(App.Stages.hiddenKeys(p, null, mode), []);
    });
  });

  /* ── The Model explorer's checkbox, in Staged construction mode ─────────
     Ticked means "in the model in the selected stage". Each stage is free to switch
     any part on or off: a part an earlier stage took out is not stuck out, because the
     checkbox is there in every stage to put it back. And a switch is per stage: the
     stages are stored as diffs, but switching a part in one stage gives the stage
     after it whatever instruction keeps it as it was, so no other stage changes. */

  function stageOf(list, id) {
    return list.filter(function (ph) { return ph.id === id; })[0];
  }

  function activeAt(p, id, key) {
    return App.Stages.activeParts(p, id).indexOf(key) >= 0;
  }

  test('setActive switches a part off in the selected stage', function () {
    var p = project();
    p.stages = App.Stages.setActive(p, 'prop', ['soil_L2__pit'], false);
    T.ok(!activeAt(p, 'prop', 'soil_L2__pit'));
  });

  test('a part switched off earlier can be switched back on in a later stage', function () {
    var p = project();
    T.ok(!activeAt(p, 'prop', 'soil_L1__lift2'), 'the fixture has it on at prop');
    p.stages = App.Stages.setActive(p, 'prop', ['soil_L1__lift2'], true);
    T.ok(activeAt(p, 'prop', 'soil_L1__lift2'));
    // ...and only from there: the stages before it are untouched.
    var chain = App.Stages.chainTo(p, 'prop').map(function (ph) { return ph.id; });
    chain.slice(0, -1).forEach(function (id) {
      T.eq(activeAt(p, id, 'soil_L1__lift2'), activeAt(project(), id, 'soil_L1__lift2'),
           id + ' changed');
    });
  });

  test('switching a part in one stage changes no stage before it', function () {
    var before = project();
    var p = project();
    p.stages = App.Stages.setActive(p, 'dig_2', ['soil_L2__pit'], false);
    App.Stages.chainTo(p, 'dig_2').slice(0, -1).forEach(function (ph) {
      T.eq(JSON.stringify(stageOf(p.stages, ph.id)),
           JSON.stringify(stageOf(before.stages, ph.id)), ph.id + ' was edited');
    });
  });

  test('setting a part to the state it already has adds no instruction', function () {
    var p = project();
    var before = JSON.stringify(stageOf(p.stages, 'prop'));
    p.stages = App.Stages.setActive(p, 'prop', ['soil_L2__pit'], true);
    T.eq(JSON.stringify(stageOf(p.stages, 'prop')), before);
  });

  test('switching back what this stage changed drops its instruction', function () {
    var p = project();
    var before = JSON.stringify(stageOf(p.stages, 'prop'));
    p.stages = App.Stages.setActive(p, 'prop', ['soil_L2__pit'], false);
    p.stages = App.Stages.setActive(p, 'prop', ['soil_L2__pit'], true);
    T.eq(JSON.stringify(stageOf(p.stages, 'prop')), before);
  });

  test('a group row sets every part under it at once', function () {
    var p = project();
    var keys = ['soil_L2__pit', 'soil_L1__lift2'];
    p.stages = App.Stages.setActive(p, 'prop', keys, true);
    keys.forEach(function (key) { T.ok(activeAt(p, 'prop', key), key); });
    p.stages = App.Stages.setActive(p, 'prop', keys, false);
    keys.forEach(function (key) { T.ok(!activeAt(p, 'prop', key), key); });
  });

  test('switching a part in one stage leaves the stages after it as they were', function () {
    var before = project();
    var p = project();
    var ids = p.stages.map(function (ph) { return ph.id; });
    ['soil_L2__pit', 'pile', 'tie', 'soil_L1__lift2'].forEach(function (key) {
      [true, false].forEach(function (wanted) {
        p = project();
        p.stages = App.Stages.setActive(p, 'build_wall', [key], wanted);
        T.eq(activeAt(p, 'build_wall', key), wanted, key + ' in build_wall');
        ids.filter(function (id) { return id !== 'build_wall'; }).forEach(function (id) {
          T.eq(activeAt(p, id, key), activeAt(before, id, key),
               key + ' changed in ' + id + ' when build_wall was switched');
        });
      });
    });
  });

  test('switching a part off in the first stage does not switch it off in the second',
       function () {
    var p = { stageable_parts: ['soil_1', 'soil_2'], stages: [
      { id: 's1', name: 'Stage 1', parent: null, activate: [], deactivate: [] },
      { id: 's2', name: 'Stage 2', parent: 's1', activate: [], deactivate: [] }
    ] };
    p.stages = App.Stages.setActive(p, 's1', ['soil_1'], false);
    T.eq(App.Stages.activeParts(p, 's1'), ['soil_2']);
    T.eq(App.Stages.activeParts(p, 's2'), ['soil_1', 'soil_2']);
    T.eq(stageOf(p.stages, 's2').activate, ['soil_1'], 'stage 2 keeps it with an instruction');
    // ...and switching it back on in stage 1 leaves stage 2 with nothing to say.
    p.stages = App.Stages.setActive(p, 's1', ['soil_1'], true);
    T.eq(stageOf(p.stages, 's1').deactivate, []);
    T.eq(stageOf(p.stages, 's2').activate, []);
  });

  test('setActive never puts a part in both lists of one stage', function () {
    var p = project();
    ['soil_L2__pit', 'pile', 'tie', 'soil_L1__lift3'].forEach(function (key) {
      p.stages = App.Stages.setActive(p, 'dig_2', [key], false);
      p.stages = App.Stages.setActive(p, 'dig_2', [key], true);
      var stage = stageOf(p.stages, 'dig_2');
      T.eq((stage.activate || []).filter(function (k) {
        return (stage.deactivate || []).indexOf(k) >= 0;
      }), [], 'both lists name ' + key);
    });
  });

  test('the checkbox state: on, off, or mixed for a group', function () {
    var p = project();
    T.eq(App.Stages.stateIn(p, 'prop', ['soil_L2__pit']), 'on');
    T.eq(App.Stages.stateIn(p, 'prop', ['soil_L1__lift2']), 'off');
    T.eq(App.Stages.stateIn(p, 'prop', ['soil_L2__pit', 'soil_L1__lift2']), 'mixed');
  });

  test('no selected stage hides nothing', function () {
    T.eq(App.Stages.hiddenKeys(project(), null, 'staged'), []);
    T.eq(App.Stages.hiddenKeys(project(), 'no_such_stage', 'staged'), []);
  });

  test('the selected stage falls back to the first when the remembered one is gone', function () {
    /* The panel highlights the first stage on a project just opened (App.state.phase
       still holds the boot default), so the viewport must hide what that stage hides --
       not nothing until the user clicks another stage and back. */
    var p = project();
    T.eq(App.Stages.selectedId(p, 'prop'), 'prop');
    T.eq(App.Stages.selectedId(p, 'no_such_stage'), p.stages[0].id);
    T.eq(App.Stages.selectedId(p, null), p.stages[0].id);
    var empty = project();
    empty.stages = [];
    T.eq(App.Stages.selectedId(empty, 'prop'), null);
  });

  /* ── The Stages overview ───────────────────────────────────────────────
     The "Stages" window: every stage on one line with how long it lasts and
     the time reached at its end, and -- beside it -- what the last calculation made
     of it. The window is DOM (patches.js `stagesDialog`); what it says is here. */

  function dike() {
    function stage(id, name, parent, stresses, seconds) {
      return { id: id, name: name, parent: parent, calculation: 'mechanical',
               stress_initialisation: stresses, time_integration: 'static',
               activate: [], deactivate: [], duration: seconds, time_step: seconds };
    }
    return { stageable_parts: [], stages: [
      stage('1_Initial_stage', 'Initial stage', null, 'K0', 1),
      stage('2_Null_step', 'Null step', '1_Initial_stage', 'none', 1),
      stage('3_Slag_1', 'Slag 1', '2_Null_step', 'none', 17),
      stage('4_Slag_2', 'Slag 2', '3_Slag_1', 'none', 22),
      stage('5_Kraan', 'Kraan load', '4_Slag_2', 'none', 0.5)
    ] };
  }

  test('the overview lists every stage, numbered, in run order', function () {
    var rows = App.Stages.overview(dike(), null);
    T.eq(rows.map(function (r) { return r.number; }), [1, 2, 3, 4, 5]);
    T.eq(rows.map(function (r) { return r.id; }),
         ['1_Initial_stage', '2_Null_step', '3_Slag_1', '4_Slag_2', '5_Kraan']);
    T.eq(rows[0].kind, 'Mechanical, K0');
  });

  test('T is the time reached at the end of a stage, summed along its chain', function () {
    var rows = App.Stages.overview(dike(), null);
    T.eq(rows.map(function (r) { return r.total; }), [1, 2, 19, 41, 41.5]);
    T.eq(rows[3].duration, 22);
  });

  test('a row lists its name, duration, T, and its id', function () {
    var rows = App.Stages.overview(dike(), null);
    T.eq(rows[3].label, 'Slag 2 - 22 s, T = 41 s [4_Slag_2]');
    T.eq(rows[4].label, 'Kraan load - 0.5 s, T = 41.5 s [5_Kraan]');
    T.eq(rows[0].label, 'Initial stage - 1 s, T = 1 s [1_Initial_stage]');
    T.eq(rows[3].heading, 'Slag 2 - 22 s, T = 41 s', 'the line without its id');
  });

  test('a stage that names no duration lasts the default second', function () {
    var p = dike();
    delete p.stages[0].duration;
    var rows = App.Stages.overview(p, null);
    T.eq(rows[0].duration, 1);
    T.eq(rows[4].total, 41.5);
  });

  test('a stage made here has the duration and time step the server gives one', function () {
    var list = App.Stages.added(dike());
    var made = list[list.length - 1];
    T.eq([made.duration, made.time_step], [1, 1]);
  });

  test('a copy keeps the duration and time step of the original', function () {
    var list = App.Stages.copied(dike(), '4_Slag_2');
    var made = list.filter(function (stage) { return stage.name === 'Slag 2 (copy)'; })[0];
    T.eq([made.duration, made.time_step], [22, 22]);
  });

  test('before any calculation every stage says so', function () {
    App.Stages.overview(dike(), null).forEach(function (row) {
      T.eq(row.log, 'Not calculated');
    });
  });

  test('a finished run marks every stage OK', function () {
    App.Stages.overview(dike(), { completed: 5 }).forEach(function (row) {
      T.eq(row.log, 'OK');
      T.eq(row.state, row.number === 1 ? 'initial' : 'done');
    });
  });

  test('a failed run names the stage it stopped in, and nothing after it ran', function () {
    var rows = App.Stages.overview(dike(), { completed: 2, failed: true });
    T.eq(rows.map(function (r) { return r.log; }),
         ['OK', 'OK', 'Failed', 'Not calculated', 'Not calculated']);
    T.eq(rows[2].state, 'failed');
  });

  test('a run the user stopped says so in the stage it stopped in', function () {
    var rows = App.Stages.overview(dike(), { completed: 3, stopped: true });
    T.eq(rows.map(function (r) { return r.log; }),
         ['OK', 'OK', 'OK', 'Stopped by the user', 'Not calculated']);
    T.eq(rows[3].state, 'stopped');
  });

  /* ── The values a stage gives a load or a condition ──────────────────── */

  test('a load, a support and a water pressure each take values in a stage', function () {
    var S = App.Stages;
    var p = project();
    T.eq(S.valuedRecord(p, 'load').kind, 'surface');
    T.eq(S.valuedRecord(p, 'roller_left').kind, 'displacement');
    T.eq(S.valuedRecord(p, 'clay').kind, 'water_pressure');
    T.eq(S.valuedRecord(p, 'pile'), null, 'a structure has no values a stage gives');
    T.eq(S.STAGE_VALUES.line, ['components']);
    T.eq(S.STAGE_VALUES.displacement, ['fixed']);
    T.eq(S.STAGE_VALUES.normal, ['pressure', 'reference_coordinate']);
    T.eq(S.STAGE_VALUES.seepage, undefined, 'a seepage face is switched, not valued');
  });

  test('a load has the force of its stage, and of the stages before it', function () {
    var S = App.Stages;
    var p = project();
    var load = S.valuedRecord(p, 'load');
    // `prop` gives it a force of its own, which `dig_2` and `settle` carry on.
    T.eq(S.valuesIn(p, 'dig_1', load).components, [0, -20000, 0]);
    T.eq(S.valuesIn(p, 'prop', load).components, [0, -30000, 0]);
    T.eq(S.valuesIn(p, 'settle', load).components, [0, -30000, 0]);
    T.eq(S.valuesIn(p, null, load), load, 'the model as built has its own');
    T.eq([S.hasValuesIn(p, 'dig_1', load), S.hasValuesIn(p, 'prop', load),
          S.hasValuesIn(p, 'settle', load)], [false, true, true]);
  });

  test('a stage keeps only the values that differ from the stage before', function () {
    var S = App.Stages;
    var p = project();
    var load = S.valuedRecord(p, 'load');
    var list = S.editedValues(p, 'dig_2', load, { components: [0, -40000, 0] });
    var dig2 = list.filter(function (stage) { return stage.id === 'dig_2'; })[0];
    T.eq(dig2.condition_values.load, { components: [0, -40000, 0] });
    list = S.editedValues(p, 'dig_2', load, { components: [0, -30000, 0] });
    dig2 = list.filter(function (stage) { return stage.id === 'dig_2'; })[0];
    T.eq(dig2.condition_values.load, undefined, 'the force of prop is no force of its own');
    // A field a stage does not change is not given, whatever is sent.
    list = S.editedValues(p, 'dig_1', S.valuedRecord(p, 'roller_left'),
                          { fixed: [true, true, false], name: 'Renamed' });
    var dig1 = list.filter(function (stage) { return stage.id === 'dig_1'; })[0];
    T.eq(dig1.condition_values.roller_left, { fixed: [true, true, false] });
  });
})();
