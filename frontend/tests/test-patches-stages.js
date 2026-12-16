/* The Stages window and the docked stage list (frontend/js/patches.js).

   Both are DOM built through the real App.UI / App.Dialogs, opened the way the app opens
   them (`App.runAction({action: 'stages'})`, and `mountLiveStages` behind the dock), on
   the recorded test model -- seven stages, parts switched off and on along the way.
   What reaches the server is recorded as the PATCH it would be. */

(function () {

  /* Everything App.Model.apply and LivePatches.install write, put back afterwards so
     the suites that run later see the page as it was. */
  var GLOBALS = ['Api', 'Command', 'Viewport', 'Model', 'PROJECT', 'state', 'runAction',
                 'selectObject', 'setMode', 'LAYERS', 'MATERIALS', 'LOADS',
                 'BEAMS', 'BEAM_SECTIONS', 'PANEL_SECTIONS', 'ANCHORS', 'ANCHOR_SECTIONS',
                 'INTERFACES', 'INTERFACE_SECTIONS', 'NORMAL_LOADS',
                 'viewportContextMenu', 'Menu'];

  function rig(project) {
    var saved = { props: App.OBJECT_PROPS, trees: {} };
    GLOBALS.forEach(function (k) { saved[k] = App[k]; });
    Object.keys(App.TREES || {}).forEach(function (m) { saved.trees[m] = App.TREES[m]; });
    var ctx = { patches: [], posts: [], lines: [], applied: 0, selected: [] };
    var layer = document.createElement('div');
    layer.id = 'modal-layer';
    var dock = document.createElement('div');
    dock.id = 'list-phases';
    document.body.appendChild(layer);
    document.body.appendChild(dock);
    App.OBJECT_PROPS = Object.assign({}, App.OBJECT_PROPS);
    App.state = { mode: 'staged', stage: null };
    App.Model.apply(JSON.parse(JSON.stringify(project)));
    var applyModel = App.Model.apply;
    App.Model = Object.assign({}, App.Model, {
      apply: function (p) { ctx.applied += 1; return applyModel(p); },
      load: function () { return Promise.resolve(); }
    });
    App.Api = {
      patch: function (path, body) {
        ctx.patches.push({ path: path, body: body });
        var next = JSON.parse(JSON.stringify(App.PROJECT));
        next.stages = body.stages;
        // A structures patch carries the structures and their libraries, not the stages.
        if (path === '/api/project/structures') {
          next.stages = App.PROJECT.stages;
          ['beams', 'anchors', 'interfaces', 'beam_sections', 'panel_sections',
           'anchor_sections', 'interface_sections'].forEach(function (key) {
            if (body[key]) next[key] = JSON.parse(JSON.stringify(body[key]));
          });
        }
        return Promise.resolve({ project: next });
      },
      post: function (path, body) {
        ctx.posts.push({ path: path, body: body });
        var next = JSON.parse(JSON.stringify(project));
        return Promise.resolve({ project: next });
      }
    };
    App.Command = { ok: function (t) { ctx.lines.push('ok:' + t); },
                    err: function (t) { ctx.lines.push('err:' + t); },
                    note: function (t) { ctx.lines.push('note:' + t); }, write: function () {},
                    run: function () {} };
    App.Viewport = Object.assign({}, App.Viewport, {
      refresh: function () { return Promise.resolve(); },
      applyStageVisibility: function () { ctx.visibility = (ctx.visibility || 0) + 1; }
    });
    // The shell's own functions, which install() wraps -- js/app.js is not on this page.
    App.runAction = function () {};
    App.selectObject = function (key) { ctx.selected.push(key); };
    App.setMode = function (mode) { App.state.mode = mode; };
    // The shell's viewport menu (js/app.js), reduced to what it hands App.Menu: a
    // title row and one of its own.
    App.Menu = { openAt: function (items, x, y, onPick) {
      ctx.menu = { items: items, pick: onPick };
    } };
    App.viewportContextMenu = function (event, key) {
      App.Menu.openAt([{ title: key }, { label: 'Zoom to fit', action: 'zoomFit' }],
                      0, 0, function () {});
    };
    App.LivePatches.resetForTests();
    App.LivePatches.install();
    ctx.layer = layer;
    ctx.dock = dock;
    ctx.restore = function () {
      layer.remove();
      dock.remove();
      App.LivePatches.resetForTests();
      Object.keys(saved).forEach(function (k) {
        if (k !== 'props' && k !== 'trees') App[k] = saved[k];
      });
      App.OBJECT_PROPS = saved.props;
      Object.keys(saved.trees).forEach(function (m) { App.TREES[m] = saved.trees[m]; });
      App.Model.rebuildDerived();
    };
    return ctx;
  }

  function model() { return window.VIEWPORT_PAYLOADS.project; }

  function windowRows(ctx) {
    return Array.prototype.slice.call(ctx.layer.querySelectorAll('.stages-overview .phase-row'));
  }

  function done(ctx, promise) {
    return Promise.resolve(promise).then(function () { ctx.restore(); },
                                         function (e) { ctx.restore(); throw e; });
  }

  test('stages window: one row per stage, with the properties and the log of the selected one', function () {
    var ctx = rig(model());
    try {
      App.runAction({ action: 'stages' });
      var rows = windowRows(ctx);
      T.eq(rows.length, model().stages.length);
      var right = ctx.layer.querySelector('.stages-overview > div:nth-child(2)');
      T.ok(/Staged construction/.test(right.textContent), 'what the stage changes is listed');
      T.ok(/Log info for last calculation/.test(
        ctx.layer.querySelector('.stages-overview-log').textContent));
    } finally { ctx.restore(); }
  });

  test('stages window: clicking a stage selects it, and the viewport follows', function () {
    var ctx = rig(model());
    try {
      App.runAction({ action: 'stages' });
      var last = windowRows(ctx)[model().stages.length - 1];
      last.click();
      T.eq(App.state.phase, model().stages[model().stages.length - 1].id);
      T.ok(ctx.visibility > 0, 'the viewport was asked to redraw the stage');
      T.ok(windowRows(ctx)[model().stages.length - 1].classList.contains('selected'));
    } finally { ctx.restore(); }
  });

  test('stages window: a part switched off can be switched back on from the list', function () {
    var ctx = rig(model());
    App.runAction({ action: 'stages' });
    windowRows(ctx)[model().stages.length - 1].click();
    var button = Array.prototype.filter.call(ctx.layer.querySelectorAll('button'), function (b) {
      return b.textContent === 'Switch on';
    })[0];
    T.ok(button, 'the last stage has dug something away');
    button.click();
    return done(ctx, Promise.resolve().then(function () {
      T.eq(ctx.patches.length, 1);
      T.eq(ctx.patches[0].path, '/api/project/stages');
      T.ok(ctx.lines.some(function (l) { return /switched on in/.test(l); }), ctx.lines.join(' | '));
    }));
  });

  test("stages window: renaming a stage writes the sequence with the new name", function () {
    var ctx = rig(model());
    App.runAction({ action: 'stages' });
    var input = ctx.layer.querySelector('.stages-overview .pgrid input.cell-input');
    T.ok(input, 'the name is editable');
    input.value = 'Renamed stage';
    input.dispatchEvent(new Event('change'));
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1);
      T.ok(ctx.patches[0].body.stages.some(function (p) { return p.name === 'Renamed stage'; }));
    }));
  });

  /* The selects of the selected stage -- calculation type, stress initialisation (a
     mechanical stage only), time integration and, for a mechanical stage, the
     convergence criterion -- and its Reset displacements box. */
  function stageControls(ctx) {
    var grid = ctx.layer.querySelector('.stages-overview .pgrid');
    var selects = grid.querySelectorAll('select');
    return { select: selects[0], selects: selects,
             reset: grid.querySelector('input.pgrid-check') };
  }

  function values(select) {
    return Array.prototype.map.call(select.options, function (o) { return o.value; });
  }

  test('stages window: a stage chooses its calculation type, stress initialisation, ' +
       'time integration and convergence criterion', function () {
    var ctx = rig(model());
    try {
      App.runAction({ action: 'stages' });
      var selects = stageControls(ctx).selects;
      T.eq(selects.length, 4);
      T.eq(values(selects[0]), ['mechanical', 'flow']);
      T.eq(values(selects[1]), ['K0', 'gravity', 'none']);
      T.eq(values(selects[2]), ['static', 'dynamic']);
      T.eq(values(selects[3]), ['residual_criterion', 'displacement_criterion']);
      T.eq(selects[1].value, model().stages[0].stress_initialisation);
    } finally { ctx.restore(); }
  });

  /* Gravity has no switch of its own: the initial stage's stress initialisation is it,
     and the row under it says which (`core.model.stages.gravity`). */
  test('stages window: the initial stage says whether its stresses bring gravity',
       function () {
    function gravityRow(stresses) {
      var project = JSON.parse(JSON.stringify(model()));
      project.stages[0].stress_initialisation = stresses;
      var ctx = rig(project);
      try {
        App.runAction({ action: 'stages' });
        var rows = ctx.layer.querySelectorAll('.stages-overview .pgrid .pgrid-row');
        var row = Array.prototype.filter.call(rows, function (r) {
          var key = r.querySelector('.pgrid-key');
          return key && key.textContent === 'Gravity';
        })[0];
        return row ? row.querySelector('.pgrid-val').textContent : null;
      } finally { ctx.restore(); }
    }
    T.eq(gravityRow('K0'), 'On: every body has its self weight');
    T.eq(gravityRow('gravity'), 'On: every body has its self weight');
    T.eq(gravityRow('none'), 'Off: no body has a self weight');
  });

  test('stages window: a later stage shows the calculation type and has no stress ' +
       'initialisation', function () {
    var ctx = rig(model());
    try {
      App.state.phase = model().stages[2].id;
      App.runAction({ action: 'stages' });
      var grid = ctx.layer.querySelector('.stages-overview .pgrid');
      T.eq(grid.querySelectorAll('select').length, 2,
           'only time integration and the convergence criterion to choose');
      T.ok(/from the initial stage/.test(grid.textContent));
      T.ok(!/Stress initialisation/.test(grid.textContent));
    } finally { ctx.restore(); }
  });

  test('stages window: flow is a calculation type of the initial stage, and choosing it ' +
       'is one PATCH that makes every stage a flow stage', function () {
    var ctx = rig(model());
    App.runAction({ action: 'stages' });
    var select = stageControls(ctx).select;
    T.ok(values(select).indexOf('flow') >= 0, 'the select offers flow');
    T.ok(!stageControls(ctx).reset.disabled, 'a mechanical stage can reset displacements');
    select.value = 'flow';
    select.dispatchEvent(new Event('change'));
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1);
      T.ok(ctx.patches[0].body.stages.every(function (stage) {
        return stage.calculation === 'flow' && stage.stress_initialisation === 'none' &&
          stage.convergence_criterion === 'water_pressure_criterion';
      }), 'not every stage became a flow stage');
    }));
  });

  test('stages window: choosing dynamic time integration is one PATCH', function () {
    var ctx = rig(model());
    App.runAction({ action: 'stages' });
    var select = stageControls(ctx).selects[2];
    select.value = 'dynamic';
    select.dispatchEvent(new Event('change'));
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1);
      T.eq(ctx.patches[0].body.stages[0].time_integration, 'dynamic');
    }));
  });

  test('stages window: choosing a convergence criterion is one PATCH', function () {
    var ctx = rig(model());
    App.runAction({ action: 'stages' });
    var select = stageControls(ctx).selects[3];
    select.value = 'displacement_criterion';
    select.dispatchEvent(new Event('change'));
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1);
      T.eq(ctx.patches[0].body.stages[0].convergence_criterion, 'displacement_criterion');
    }));
  });

  test('stages window: a flow stage converges on the water pressure or the residual',
       function () {
    var flow = JSON.parse(JSON.stringify(model()));
    flow.stages.forEach(function (stage) {
      stage.calculation = 'flow';
      stage.stress_initialisation = 'none';
      stage.convergence_criterion = 'residual_criterion';
    });
    var ctx = rig(flow);
    try {
      App.runAction({ action: 'stages' });
      var grid = ctx.layer.querySelector('.stages-overview .pgrid');
      var selects = stageControls(ctx).selects;
      T.eq(selects.length, 3, 'calculation type, time integration, convergence criterion');
      T.eq(values(selects[2]), ['water_pressure_criterion', 'residual_criterion']);
      T.eq(selects[2].value, 'residual_criterion');
      T.ok(/Absolute tolerance/.test(grid.textContent));
    } finally { ctx.restore(); }
  });

  test('stages window: a flow stage has no stress initialisation and greys out Reset ' +
       'displacements', function () {
    var flow = JSON.parse(JSON.stringify(model()));
    flow.stages.forEach(function (stage) {
      stage.calculation = 'flow';
      stage.stress_initialisation = 'none';
      stage.reset_displacements = true;
    });
    var ctx = rig(flow);
    try {
      App.runAction({ action: 'stages' });
      T.eq(stageControls(ctx).selects.length, 3,
           'no stress initialisation row: calculation type, time integration, ' +
           'convergence criterion');
      var reset = stageControls(ctx).reset;
      T.ok(reset.disabled, 'the box cannot be changed');
      T.ok(/no displacements/.test(reset.title), 'its tooltip says why');
      reset.click();
      T.eq(ctx.patches.length, 0, 'nothing is sent');
    } finally { ctx.restore(); }
  });

  test('stages window: a project with no stages says how to make them', function () {
    var bare = JSON.parse(JSON.stringify(model()));
    bare.stages = [];
    var ctx = rig(bare);
    try {
      App.runAction({ action: 'stages' });
      T.ok(/no stages yet/.test(ctx.layer.textContent));
    } finally { ctx.restore(); }
  });

  /* The dock is `App.Explorer.mountPhases`, which patches.js replaces on install with
     its own -- the frozen one lists js/data.js's mockup stages. */

  test('stage list: the dock lists every stage, and a click selects one', function () {
    var ctx = rig(model());
    try {
      App.Explorer.mountPhases();
      var rows = ctx.dock.querySelectorAll('.phase-row');
      T.eq(rows.length, model().stages.length);
      rows[2].click();
      T.eq(App.state.phase, model().stages[2].id);
      T.ok(ctx.dock.querySelectorAll('.phase-row')[2].classList.contains('selected'),
           'redrawn with the new selection');
    } finally { ctx.restore(); }
  });

  test('stage list: the toolbar adds and deletes stages through one PATCH each', function () {
    var ctx = rig(model());
    App.state.phase = model().stages[1].id;
    App.Explorer.mountPhases();
    var buttons = ctx.dock.querySelectorAll('.stage-toolbar button.tbtn');
    T.eq(buttons.length, 4, 'add, insert, duplicate, delete');
    T.eq(Array.prototype.map.call(buttons, function (b) { return b.getAttribute('data-action'); }),
         ['addStage', 'insertStage', 'duplicateStage', 'deleteStage']);
    T.eq(buttons[0].getAttribute('aria-label'), 'Add stage');
    buttons[0].click();
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches[0].body.stages.length, model().stages.length + 1, 'one added');
      App.state.phase = model().stages[1].id;
      App.Explorer.mountPhases();
      ctx.dock.querySelectorAll('.stage-toolbar button.tbtn')[3].click();
      return new Promise(function (r) { setTimeout(r, 20); });
    }).then(function () {
      T.eq(ctx.patches.length, 2);
      T.ok(ctx.patches[1].body.stages.every(function (p) { return p.id !== model().stages[1].id; }),
           'the selected stage is gone');
    }));
  });

  test('stage list: a stage that is added, inserted or duplicated is selected', function () {
    var ctx = rig(model());
    var before = model().stages.map(function (stage) { return stage.id; });
    function fresh() {
      var last = ctx.patches[ctx.patches.length - 1].body.stages;
      return last.filter(function (stage) { return before.indexOf(stage.id) < 0; })
        .map(function (stage) { return stage.id; });
    }
    function press(index) {
      App.state.phase = model().stages[1].id;
      App.Explorer.mountPhases();
      ctx.dock.querySelectorAll('.stage-toolbar button.tbtn')[index].click();
      return new Promise(function (r) { setTimeout(r, 20); });
    }
    return done(ctx, [0, 1, 2].reduce(function (chain, index) {
      return chain.then(function () { return press(index); }).then(function () {
        T.eq(fresh().length, 1, 'one new stage');
        T.eq(App.state.phase, fresh()[0], 'button ' + index + ' selects the stage it made');
        App.Model.apply(JSON.parse(JSON.stringify(model())));
      });
    }, Promise.resolve()));
  });

  function windowButtons(ctx) {
    return ctx.layer.querySelectorAll('.dialog > .stage-toolbar button.tbtn');
  }

  function later() { return new Promise(function (r) { setTimeout(r, 20); }); }

  test('stages window: it has the panel\'s add, insert, duplicate and delete buttons',
       function () {
    var ctx = rig(model());
    try {
      App.runAction({ action: 'stages' });
      T.eq(Array.prototype.map.call(windowButtons(ctx), function (b) {
        return b.getAttribute('data-action'); }),
        ['addStage', 'insertStage', 'duplicateStage', 'deleteStage']);
      T.ok(Array.prototype.every.call(windowButtons(ctx), function (b) { return !b.disabled; }));
    } finally { ctx.restore(); }
  });

  test('stages window: a stage added there is listed and shown without closing it',
       function () {
    var ctx = rig(model());
    App.state.phase = model().stages[1].id;
    App.runAction({ action: 'stages' });
    windowButtons(ctx)[0].click();
    return done(ctx, later().then(function () {
      T.eq(ctx.patches.length, 1, 'one PATCH');
      var rows = windowRows(ctx);
      T.eq(rows.length, model().stages.length + 1, 'the window lists the new stage');
      var made = ctx.patches[0].body.stages[ctx.patches[0].body.stages.length - 1];
      T.eq(App.state.phase, made.id, 'and selects it');
      T.ok(rows[rows.length - 1].classList.contains('selected'));
      T.ok(ctx.layer.querySelector('.stages-overview'), 'the window is still open');
    }));
  });

  test('stages window: duplicate and delete act on the stage selected in the window',
       function () {
    var ctx = rig(model());
    App.runAction({ action: 'stages' });
    windowRows(ctx)[2].click();
    var gone = model().stages[2].id;
    windowButtons(ctx)[3].click();
    return done(ctx, later().then(function () {
      T.ok(ctx.patches[0].body.stages.every(function (stage) { return stage.id !== gone; }),
           'the stage selected in the window is deleted');
      T.eq(windowRows(ctx).length, model().stages.length - 1);
      windowButtons(ctx)[2].click();
      return later();
    }).then(function () {
      T.eq(ctx.patches[1].body.stages.length, model().stages.length, 'one duplicated');
    }));
  });

  test('stages window: a project with no stages gets its first one from the window',
       function () {
    var bare = JSON.parse(JSON.stringify(model()));
    bare.stages = [];
    var ctx = rig(bare);
    App.runAction({ action: 'stages' });
    T.eq(Array.prototype.map.call(windowButtons(ctx), function (b) { return b.disabled; }),
         [false, true, true, true], 'only Add stage, with nothing selected');
    windowButtons(ctx)[0].click();
    return done(ctx, later().then(function () {
      T.eq(windowRows(ctx).length, 1, 'the initial stage is listed');
    }));
  });

  test('stages window: a deck\'s stages have no buttons', function () {
    var ctx = rig(model());
    try {
      App.PROJECT.deck = { parameters: 'ProjectParameters_stage1.json' };
      App.runAction({ action: 'stages' });
      T.eq(windowButtons(ctx).length, 0);
    } finally { ctx.restore(); }
  });

  test("stage list: the dock's Stages… button opens the window", function () {
    var ctx = rig(model());
    try {
      App.Explorer.mountPhases();
      var open = Array.prototype.filter.call(ctx.dock.querySelectorAll('button'), function (b) {
        return b.textContent === 'Stages…'; })[0];
      open.click();
      T.eq(windowRows(ctx).length, model().stages.length);
    } finally { ctx.restore(); }
  });

  test('stage list: with no stages there are no defaults to create, only Add stage',
       function () {
    var bare = JSON.parse(JSON.stringify(model()));
    bare.stages = [];
    var ctx = rig(bare);
    try {
      App.Explorer.mountPhases();
      T.ok(!Array.prototype.some.call(ctx.dock.querySelectorAll('button'), function (b) {
        return /default/i.test(b.textContent);
      }), 'no button to create default stages');
      T.ok(/Add stage/.test(ctx.dock.textContent), 'the hint says how to start');
    } finally { ctx.restore(); }
  });

  test('staged mode: clicking a part only selects it', function () {
    var ctx = rig(model());
    var stage = model().stages[model().stages.length - 1];
    App.state.phase = stage.id;
    var key = App.Stages.stageableKeys(App.PROJECT)[0];
    App.selectObject(key, 'viewport');
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.selected, [key], 'selected');
      T.eq(ctx.patches.length, 0, 'a click is not an edit of the stage');
    }));
  });

  function menuRow(ctx, action) {
    return (ctx.menu.items || []).filter(function (item) {
      return item && item.action === action;
    })[0];
  }

  test('staged mode: the right-click menu activates and deactivates in this stage alone',
       function () {
    var ctx = rig(model());
    var list = App.Stages.order(App.PROJECT);
    var stage = list[list.length - 2], after = list[list.length - 1];
    App.state.phase = stage.id;
    var key = App.Stages.activeParts(App.PROJECT, stage.id)[0];
    var stillAfter = App.Stages.activeParts(App.PROJECT, after.id).indexOf(key) >= 0;

    App.viewportContextMenu({ clientX: 0, clientY: 0 }, key);
    T.ok(ctx.menu.items[0].title, 'the title row stays first');
    T.ok(menuRow(ctx, 'stageActivate').disabled, 'already active: Activate is greyed');
    var off = menuRow(ctx, 'stageDeactivate');
    T.ok(off && !off.disabled, 'Deactivate is offered');
    T.ok(off.label.indexOf(stage.name) >= 0, off.label);
    ctx.menu.pick(off);
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1, 'one PATCH of the sequence');
      var sent = { stageable_parts: App.PROJECT.stageable_parts,
                   stages: ctx.patches[0].body.stages };
      T.ok(App.Stages.activeParts(sent, stage.id).indexOf(key) < 0, 'off in this stage');
      T.eq(App.Stages.activeParts(sent, after.id).indexOf(key) >= 0, stillAfter,
           'the next stage keeps what it had');
      T.ok(ctx.lines.some(function (l) { return /deactivated in/.test(l); }),
           ctx.lines.join(' | '));
    }));
  });

  test('the viewport menu switches a part in the stage in Soil, Structures and Flow ' +
       'conditions', function () {
    var ctx = rig(model());
    try {
      ['soil', 'structures', 'flow'].forEach(function (mode) {
        App.state.mode = mode;
        ctx.menu = null;
        App.viewportContextMenu({ clientX: 0, clientY: 0 },
                                App.Stages.stageableKeys(App.PROJECT)[0]);
        T.ok(menuRow(ctx, 'stageActivate') && menuRow(ctx, 'stageDeactivate'), mode);
      });
    } finally { ctx.restore(); }
  });

  test('in Mesh and Results the viewport menu has no stage rows', function () {
    /* One mesh serves every stage; Results shows a run, not the project's stages. */
    var ctx = rig(model());
    try {
      ['mesh', 'results'].forEach(function (mode) {
        App.state.mode = mode;
        ctx.menu = null;
        App.viewportContextMenu({ clientX: 0, clientY: 0 },
                                App.Stages.stageableKeys(App.PROJECT)[0]);
        T.ok(!menuRow(ctx, 'stageActivate') && !menuRow(ctx, 'stageDeactivate'), mode);
      });
    } finally { ctx.restore(); }
  });

  /* ── The Selection explorer, in the stage on screen ────────────────────
     A load, a normal load and a support are shown with the values the stage chosen
     beside the tabs gives them -- what their "Values in <stage>…" window edits -- and
     an edit of one of those values there is that stage's own. */

  /* The rig, with the docked Selection explorer and Model explorer on the page, the
     recorded model's surcharge given a force of its own in Second excavation, and a
     support and a normal load given values in First excavation. */
  function gridRig() {
    var project = JSON.parse(JSON.stringify(model()));
    project.boundary_conditions = [{
      id: 'roller', name: 'Roller', kind: 'displacement', on: 'face', face: 'left',
      fixed: [true, false, false], active: true, part: null, points: null
    }];
    project.stages.forEach(function (stage) {
      if (stage.id === 'dig_1') {
        stage.condition_values = { roller: { fixed: [true, true, false] },
                                   water_1: { pressure: -123 } };
      }
      if (stage.id === 'dig_2') {
        stage.condition_values = { surcharge: { components: [0, -30000] } };
      }
    });
    var ctx = rig(project);
    ['grid-selection', 'tree-model'].forEach(function (id) {
      var node = document.createElement('div');
      node.id = id;
      document.body.appendChild(node);
      ctx[id] = node;
    });
    var restore = ctx.restore;
    ctx.restore = function () {
      ctx['grid-selection'].remove();
      ctx['tree-model'].remove();
      restore();
    };
    return ctx;
  }

  /* `key` shown in the Selection explorer in tab `mode` with stage `phase` chosen. */
  function showIn(key, mode, phase) {
    App.state.mode = mode;
    App.state.phase = phase;
    App.state.selection = key;
    App.Explorer.mountSelection(key);
  }

  function gridRow(key, group, label) {
    return ((App.OBJECT_PROPS[key].groups[group]) || []).filter(function (row) {
      return row[0] === label;
    })[0];
  }

  /* What the docked grid shows on the row `label`: its field's value, or its text. */
  function shown(ctx, label) {
    var row = Array.prototype.slice.call(ctx['grid-selection'].querySelectorAll('.pgrid-row'))
      .filter(function (each) { return each.querySelector('.pgrid-key').textContent === label; })[0];
    if (!row) return null;
    var input = row.querySelector('input, select');
    return input ? input.value : row.querySelector('.pgrid-val').textContent;
  }

  test('selection explorer: a load shows the force it has in the stage on screen', function () {
    var ctx = gridRig();
    try {
      showIn('surcharge', 'structures', 'dig_2');
      T.eq(shown(ctx, 'qy'), '-30000.000', 'the force Second excavation gives it');
      T.ok(gridRow('surcharge', 'General', 'Stage'), 'the stage is named, with its window');
      showIn('surcharge', 'structures', 'dig_3');
      T.eq(shown(ctx, 'qy'), '-30000.000', 'and the stages after it');
      showIn('surcharge', 'structures', 'dig_1');
      T.eq(shown(ctx, 'qy'), '-10000.000', 'the stages before it have the force as built');
      showIn('surcharge', 'mesh', 'dig_2');
      T.eq(shown(ctx, 'qy'), '-10000.000', 'the Mesh tab shows the model as built');
      T.eq(gridRow('surcharge', 'General', 'Stage'), undefined);
    } finally { ctx.restore(); }
  });

  test('selection explorer: a support and a normal load show their values in the stage',
       function () {
    var ctx = gridRig();
    try {
      showIn('roller', 'flow', 'dig_1');
      T.eq(shown(ctx, 'Fixed y'), 'yes', 'First excavation holds it in y');
      showIn('roller', 'flow', 'initial');
      T.eq(shown(ctx, 'Fixed y'), 'no');
      showIn('water_1', 'structures', 'dig_1');
      T.eq(Number(shown(ctx, 'Pressure')), -123);
      showIn('water_1', 'mesh', 'dig_1');
      T.ok(Number(shown(ctx, 'Pressure')) !== -123, 'as built in the Mesh tab');
    } finally { ctx.restore(); }
  });

  test('selection explorer: choosing another stage shows the values of that one', function () {
    var ctx = gridRig();
    try {
      showIn('surcharge', 'structures', 'dig_1');
      T.eq(shown(ctx, 'qy'), '-10000.000');
      App.LivePatches.selectStage('dig_2');
      T.eq(shown(ctx, 'qy'), '-30000.000');
    } finally { ctx.restore(); }
  });

  test('selection explorer: Edit of a condition or load in a stage opens its values in ' +
       'that stage', function () {
    var ctx = gridRig();
    var modules = ['BoundaryConditions', 'Loads', 'NormalLoads'];
    var saved = { LivePatches: App.LivePatches };
    var reached = [];
    App.LivePatches = Object.assign({}, App.LivePatches, {
      openStageValues: function (key, stageId) { reached.push(['stage', key, stageId]); }
    });
    modules.forEach(function (module) {
      saved[module] = App[module];
      App[module] = Object.assign({}, App[module], {
        edit: function (key) { reached.push(['built', key]); }
      });
    });
    try {
      ['roller', 'surcharge', 'water_1'].forEach(function (key) {
        reached.length = 0;
        showIn(key, 'structures', 'dig_1');
        gridRow(key, 'General', 'Edit')[4].run();
        T.eq(reached, [['stage', key, 'dig_1']], key + ': the values of First excavation');
        reached.length = 0;
        showIn(key, 'mesh', 'dig_1');
        gridRow(key, 'General', 'Edit')[4].run();
        T.eq(reached, [['built', key]], key + ': the Mesh tab edits it as built');
      });
    } finally {
      Object.keys(saved).forEach(function (module) { App[module] = saved[module]; });
      ctx.restore();
    }
  });

  test("selection explorer: an edit of a load's force in a stage is that stage's own, as " +
       'its "Values in" window saves it', function () {
    var ctx = gridRig();
    showIn('surcharge', 'structures', 'dig_1');
    T.eq(gridRow('surcharge', 'Components', 'qy')[4].set(-20000), null);
    return done(ctx, App.commitSelectionEdit('surcharge').then(function () {
      T.eq(ctx.patches.map(function (each) { return each.path; }), ['/api/project/stages'],
           'the stages are written, not the load');
      var stages = {};
      ctx.patches[0].body.stages.forEach(function (stage) { stages[stage.id] = stage; });
      T.eq(stages.dig_1.condition_values.surcharge, { components: [0, -20000] });
      // The edit is First excavation's alone, as every edit of a stage is.
      T.eq(stages.install_strut.condition_values.surcharge, { components: [0, -10000] });
      T.eq(App.PROJECT.loads[0].components, [0, -10000], 'the load as built is the same');
      T.eq(shown(ctx, 'qy'), '-20000.000', 'the grid shows what was saved');
      T.ok(ctx.lines.some(function (line) {
        return /has its values in First excavation\./.test(line);
      }), ctx.lines.join('\n'));
    }));
  });

  test("selection explorer: in a stage, a load's place is still the load's own", function () {
    var ctx = gridRig();
    showIn('surcharge', 'structures', 'dig_2');
    T.eq(gridRow('surcharge', 'Geometry', 'x max')[4].set(7), null);
    return done(ctx, App.commitSelectionEdit('surcharge').then(function () {
      T.eq(ctx.patches.map(function (each) { return each.path; }),
           ['/api/project/structures']);
      var load = ctx.patches[0].body.loads[0];
      T.eq(load.x1, 7);
      T.eq(load.components, [0, -10000], 'not the force the stage gives it');
    }));
  });

  test("selection explorer: a stage's values saved from the right-click window are shown",
       function () {
    var ctx = gridRig();
    showIn('surcharge', 'structures', 'dig_1');
    var load = App.Stages.valuedRecord(App.PROJECT, 'surcharge');
    return done(ctx, App.saveStages(
      App.Stages.editedValues(App.PROJECT, 'dig_1', load, { components: [0, -5000] }),
      'saved').then(function () {
      T.eq(shown(ctx, 'qy'), '-5000.000');
    }));
  });

  /* ── A soil's material in the stage on screen ──────────────────────────
     A stage may make a soil of another material (`Stage.soil_material`): the Material
     row of a soil shows the material of the stage on screen, choosing another there
     makes the soil of it from that stage on, and the Model explorer's row names it. */

  /* gridRig, with the middle layer -- soft clay as built -- made of dense sand from
     First excavation. */
  function soilRig() {
    var ctx = gridRig();
    App.PROJECT.stages.forEach(function (stage) {
      if (stage.id === 'dig_1') stage.soil_material = { soil_L_mid: 'm_lower' };
    });
    App.Model.rebuildDerived();
    return ctx;
  }

  function treeText(ctx) {
    App.Explorer.mountTree(App.state.mode);
    return ctx['tree-model'].textContent;
  }

  test('selection explorer: a soil shows the material the stage on screen makes it of',
       function () {
    var ctx = soilRig();
    try {
      showIn('soil_L_mid', 'soil', 'dig_1');
      T.eq(shown(ctx, 'Material'), 'm_lower', 'dense sand from First excavation');
      T.eq(gridRow('soil_L_mid', 'General', 'Stage')[1], 'First excavation');
      showIn('soil_L_mid', 'soil', 'dig_3');
      T.eq(shown(ctx, 'Material'), 'm_lower', 'and in the stages after it');
      showIn('soil_L_mid', 'soil', 'install_sheetpile');
      T.eq(shown(ctx, 'Material'), 'm_upper', 'soft clay in the stages before it');
      showIn('soil_L_mid', 'mesh', 'dig_1');
      T.eq(shown(ctx, 'Material'), 'm_upper', 'the Mesh tab shows the soil as built');
      T.eq(gridRow('soil_L_mid', 'General', 'Stage'), undefined);
    } finally { ctx.restore(); }
  });

  test("selection explorer: a material chosen in a stage is the soil's from that stage on",
       function () {
    var ctx = soilRig();
    showIn('soil_L_top', 'soil', 'install_strut');
    T.eq(gridRow('soil_L_top', 'General', 'Material')[4].set('m_lower'), null);
    return done(ctx, App.commitSelectionEdit('soil_L_top').then(function () {
      T.eq(ctx.patches.map(function (each) { return each.path; }), ['/api/project/stages'],
           'the stages are written, not the layers');
      var stages = {};
      ctx.patches[0].body.stages.forEach(function (stage) { stages[stage.id] = stage; });
      T.eq(stages.install_strut.soil_material, { soil_L_top: 'm_lower' });
      // The edit is Strut installation's alone, as every edit of a stage is.
      T.eq(stages.dig_2.soil_material, { soil_L_top: 'm_upper' });
      T.eq(App.LAYERS[0].mat, 'm_upper', 'the layer as built is the same');
      T.eq(shown(ctx, 'Material'), 'm_lower', 'the grid shows what was saved');
      T.ok(ctx.lines.some(function (line) {
        return /Soil_Top is made of Dense sand from Strut installation\./.test(line);
      }), ctx.lines.join('\n'));
    }));
  });

  test('selection explorer: the material the stage before gives is no change of the stage',
       function () {
    var ctx = soilRig();
    showIn('soil_L_mid', 'soil', 'dig_1');
    gridRow('soil_L_mid', 'General', 'Material')[4].set('m_upper');
    return done(ctx, App.commitSelectionEdit('soil_L_mid').then(function () {
      var dig1 = ctx.patches[0].body.stages.filter(function (s) { return s.id === 'dig_1'; })[0];
      T.eq(dig1.soil_material, {}, 'soft clay is what the stage before gives it');
    }));
  });

  test("selection explorer: in a stage, a layer's level is still the layer's own",
       function () {
    var ctx = soilRig();
    showIn('soil_L_mid', 'soil', 'dig_1');
    // Nothing chosen on the Material row: the commit is the layers', as built.
    T.eq(App.Model.stagedSoilEdit('soil_L_mid'), null);
    T.eq(App.LAYERS[1].mat, 'm_upper');
    ctx.restore();
  });

  test('selection explorer: the first material of a soil is its own, also in a stage',
       function () {
    var ctx = soilRig();
    App.LAYERS[0].mat = null;
    App.PROJECT.layers[0].mat = null;
    if (App.PROJECT.soil_body_materials) App.PROJECT.soil_body_materials.soil_L_top = null;
    App.Model.rebuildDerived();
    showIn('soil_L_top', 'soil', 'dig_1');
    var row = gridRow('soil_L_top', 'General', 'Material');
    T.eq(row[1], 'No material yet');
    T.eq(gridRow('soil_L_top', 'General', 'Stage'), undefined, 'not a change of the stage');
    row[4].set('m_lower');
    T.eq(App.Model.stagedSoilEdit('soil_L_top'), null);
    T.eq(App.LAYERS[0].mat, 'm_lower', 'the layer as built has it, as Calculate asks for');
    ctx.restore();
  });

  test('model explorer: a soil row names the material of the stage on screen', function () {
    var ctx = soilRig();
    try {
      App.state.mode = 'soil';
      App.LivePatches.selectStage('dig_1');
      T.ok(/Soil_Middle\s+·\s+Dense sand/.test(treeText(ctx)), treeText(ctx));
      App.LivePatches.selectStage('initial');
      T.ok(/Soil_Middle\s+·\s+Soft clay/.test(treeText(ctx)), treeText(ctx));
      App.state.phase = 'dig_1';
      App.state.mode = 'mesh';
      T.ok(/Soil_Middle\s+·\s+Soft clay/.test(treeText(ctx)), 'as built in the Mesh tab');
    } finally { ctx.restore(); }
  });

  /* ── A structure's material ────────────────────────────────────────────
     A structure is made of a material of its own kind, as a soil is, and a stage can
     make it of another (`Stage.structure_section`): its Material row chooses the
     stage's in a tab that shows one, its numbers are shown there read-only, and the
     Structural materials window is where they change. */

  /* gridRig, with a second sheet pile material -- rusted, on wider centres -- that the
     sheet pile is made of from First excavation, a second tendon and a second contact. */
  function materialRig() {
    var ctx = gridRig();
    function add(list, global, id, name, changes) {
      var made = Object.assign(JSON.parse(JSON.stringify(App.PROJECT[list][0])),
                               { id: id, name: name }, changes);
      App.PROJECT[list].push(made);
      App[global].push(JSON.parse(JSON.stringify(made)));
    }
    add('beam_sections', 'BEAM_SECTIONS', 'rusted', 'Rusted sheet pile', { spacing: 2 });
    add('anchor_sections', 'ANCHOR_SECTIONS', 'strong', 'Strong tendon', {});
    add('interface_sections', 'INTERFACE_SECTIONS', 'soft', 'Soft contact',
        { virtual_thickness: 4 });
    App.PROJECT.stages.forEach(function (stage) {
      if (stage.id === 'dig_1') stage.structure_section = { sheetpile: 'rusted' };
    });
    App.Model.rebuildDerived();
    return ctx;
  }

  function stageOf(ctx, id) {
    var bodies = ctx.patches.filter(function (each) { return each.path === '/api/project/stages'; });
    return bodies[bodies.length - 1].body.stages.filter(function (s) { return s.id === id; })[0];
  }

  function paths(ctx) { return ctx.patches.map(function (each) { return each.path; }); }

  test('selection explorer: a structure shows the material the stage on screen makes it of',
       function () {
    var ctx = materialRig();
    try {
      showIn('sheetpile', 'structures', 'dig_1');
      T.eq(gridRow('sheetpile', 'General', 'Material')[4].get(), 'rusted',
           'rusted from First excavation');
      T.eq(gridRow('sheetpile', 'General', 'Stage')[1], 'First excavation');
      var spacing = gridRow('sheetpile', 'Section', 'Spacing');
      T.eq(spacing[1], '2', "that material's numbers");
      T.eq(spacing[3], true, 'read-only: they change in the Structural materials window');
      T.ok(gridRow('sheetpile', 'Section', 'Materials'), 'with a button to it');
      showIn('sheetpile', 'structures', 'dig_3');
      T.eq(gridRow('sheetpile', 'General', 'Material')[4].get(), 'rusted', 'and after it');
      showIn('sheetpile', 'structures', 'install_sheetpile');
      T.eq(gridRow('sheetpile', 'General', 'Material')[4].get(), 'sheetpile', 'its own before');
      T.eq(gridRow('sheetpile', 'Section', 'Spacing')[1], '1');
      showIn('sheetpile', 'mesh', 'dig_1');
      T.eq(gridRow('sheetpile', 'General', 'Stage'), undefined,
           'the Mesh tab shows the structure as built');
      T.eq(gridRow('sheetpile', 'General', 'Material')[4].get(), 'sheetpile');
      T.ok(gridRow('sheetpile', 'Section', 'Spacing')[4], 'its numbers edited in place there');
    } finally { ctx.restore(); }
  });

  test("selection explorer: a material chosen in a stage is the structure's from that stage on",
       function () {
    var ctx = materialRig();
    showIn('sheetpile', 'structures', 'install_strut');
    T.eq(gridRow('sheetpile', 'General', 'Material')[4].set('sheetpile'), null);
    return done(ctx, App.commitSelectionEdit('sheetpile').then(function () {
      T.eq(paths(ctx), ['/api/project/stages'], 'the stages are written, not the structures');
      T.eq(stageOf(ctx, 'install_strut').structure_section, { sheetpile: 'sheetpile' });
      // The edit is Strut installation's alone, as every edit of a stage is.
      T.eq(stageOf(ctx, 'dig_2').structure_section, { sheetpile: 'rusted' });
      T.eq(App.BEAMS[0].section, 'sheetpile', 'the sheet pile as built is the same');
      T.ok(ctx.lines.some(function (line) {
        return /is made of Sheet pile from Strut installation\./.test(line);
      }), ctx.lines.join('\n'));
    }));
  });

  test('selection explorer: the material the stage before gives is no change of the stage',
       function () {
    var ctx = materialRig();
    App.PROJECT.stages.forEach(function (stage) {
      if (stage.id === 'dig_2') stage.structure_section = { sheetpile: 'sheetpile' };
    });
    App.Model.rebuildDerived();
    showIn('sheetpile', 'structures', 'dig_2');
    gridRow('sheetpile', 'General', 'Material')[4].set('rusted');
    return done(ctx, App.commitSelectionEdit('sheetpile').then(function () {
      T.eq(stageOf(ctx, 'dig_2').structure_section, {}, 'First excavation gives it rusted');
    }));
  });

  test("selection explorer: with no stage shown, the material chosen is the structure's own",
       function () {
    var ctx = materialRig();
    showIn('sheetpile', 'mesh', 'dig_1');
    T.eq(gridRow('sheetpile', 'General', 'Material')[4].set('rusted'), null);
    return done(ctx, App.commitSelectionEdit('sheetpile').then(function () {
      T.eq(paths(ctx), ['/api/project/structures']);
      T.eq(ctx.patches[0].body.beams[0].section, 'rusted');
    }));
  });

  /* The Edit windows and the Structural materials window opened in `ctx`, each
     `{options, form, closed}`: App.Dialogs stood in for, so a window is built into a
     form the test can fill. */
  function dialogsOf(ctx) {
    var opened = [], was = App.Dialogs, restore = ctx.restore;
    App.Dialogs = {
      draggable: was && was.draggable,
      open: function (options) {
        var dialog = { options: options, form: document.createElement('div'), closed: false };
        opened.push(dialog);
        options.build(dialog.form);
        return { close: function () { dialog.closed = true; } };
      }
    };
    ctx.restore = function () { App.Dialogs = was; restore(); };
    return opened;
  }

  function dialogField(dialog, label) {
    var labels = dialog.form.querySelectorAll('label.mesh-setting-label');
    for (var i = 0; i < labels.length; i += 1) {
      if (labels[i].textContent === label) return labels[i].nextElementSibling;
    }
    return null;
  }

  function pressed(dialog, label) {
    return Promise.resolve(dialog.options.buttons.filter(function (each) {
      return each.label === label;
    })[0].onClick());
  }

  test('edit window: in a stage, a sheet pile chooses its material there, no numbers',
       function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    showIn('sheetpile', 'structures', 'install_strut');
    App.Beams.edit('sheetpile');
    var dialog = opened[0];
    T.ok(/in Strut installation$/.test(dialog.options.title), dialog.options.title);
    T.eq(dialogField(dialog, 'YOUNG_MODULUS'), null, 'numbers are the material window\'s');
    var material = dialogField(dialog, 'Material');
    T.eq(material.value, 'rusted', 'what First excavation made it of');
    material.value = 'sheetpile';
    return done(ctx, pressed(dialog, 'Save').then(function () {
      T.ok(dialog.closed);
      T.eq(paths(ctx), ['/api/project/stages'], 'the sheet pile itself did not change');
      T.eq(stageOf(ctx, 'install_strut').structure_section, { sheetpile: 'sheetpile' });
    }));
  });

  test('edit window: in a stage, an anchor chooses its tendon there', function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    showIn('strut', 'structures', 'dig_1');
    App.Anchors.edit('strut');
    var dialog = opened[0];
    T.eq(dialogField(dialog, 'YOUNG_MODULUS'), null);
    dialogField(dialog, 'Material').value = 'strong';
    return done(ctx, pressed(dialog, 'Save').then(function () {
      T.eq(paths(ctx), ['/api/project/stages']);
      T.eq(stageOf(ctx, 'dig_1').structure_section.strut, 'strong');
      T.eq(App.ANCHORS[0].section, 'strand', 'the anchor as built keeps its own');
    }));
  });

  test('edit window: in a stage, an interface chooses its contact there', function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    showIn('wall_contact', 'structures', 'dig_1');
    App.Interfaces.edit('wall_contact');
    var dialog = opened[0];
    var select = dialogField(dialog, 'Contact');
    T.ok(!/New contact/.test(select.textContent), 'a new contact is made in the window');
    select.value = 'soft';
    return done(ctx, pressed(dialog, 'Save').then(function () {
      T.eq(stageOf(ctx, 'dig_1').structure_section.wall_contact, 'soft');
      T.eq(App.INTERFACES[0].section, 'contact', 'the interface keeps its own contact');
    }));
  });

  test("selection explorer: in a stage, an anchor's prestress is its own there", function () {
    var ctx = materialRig();
    var own = App.ANCHORS[0].prestress;
    showIn('strut', 'structures', 'dig_1');
    var row = gridRow('strut', 'General', 'TRUSS_PRESTRESS_PK2');
    T.eq(row[4].get(), own, 'the stage before gives it the anchor\'s own');
    T.eq(row[4].set(250), null);
    return done(ctx, App.commitSelectionEdit('strut').then(function () {
      T.eq(paths(ctx), ['/api/project/stages'], 'the anchor itself is not written');
      T.eq(stageOf(ctx, 'dig_1').anchor_prestress, { strut: 250 });
      var after = {};
      after.strut = own;
      T.eq(stageOf(ctx, 'install_strut').anchor_prestress, after,
           'the stage after keeps its prestress');
      T.eq(App.ANCHORS[0].prestress, own);
      T.ok(ctx.lines.some(function (line) {
        return /has a prestress of 250 .* from First excavation\./.test(line);
      }), ctx.lines.join('\n'));
    }));
  });

  test("edit window: in a stage, an anchor's prestress and tendon are its own there",
       function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    showIn('strut', 'structures', 'dig_1');
    App.Anchors.edit('strut');
    var dialog = opened[0];
    dialogField(dialog, 'TRUSS_PRESTRESS_PK2').value = '300';
    dialogField(dialog, 'Material').value = 'strong';
    return done(ctx, pressed(dialog, 'Save').then(function () {
      T.eq(paths(ctx), ['/api/project/stages'], 'one write, of the stages');
      var stage = stageOf(ctx, 'dig_1');
      T.eq(stage.anchor_prestress, { strut: 300 });
      T.eq(stage.structure_section.strut, 'strong');
    }));
  });

  /* ── The Structural materials window ──────────────────────────────────── */

  function materialNames(dialog) {
    return Array.prototype.map.call(dialog.form.querySelectorAll('tr[data-material]'),
                                    function (row) { return row.textContent; });
  }

  function windowButton(dialog, action) {
    return dialog.form.querySelector('button[data-action="' + action + '"]');
  }

  test('structural materials: a list per kind, the numbers of the one selected', function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    try {
      App.StructureMaterials.open('beam', 'rusted');
      var dialog = opened[0];
      T.eq(materialNames(dialog), ['Sheet pile', 'Rusted sheet pile']);
      var kinds = Array.prototype.map.call(dialog.form.querySelectorAll('button[data-kind]'),
                                           function (b) { return b.getAttribute('data-kind'); });
      T.eq(kinds, ['beam', 'anchor', 'interface'], 'a 2D section has no walls');
      T.ok(/Spacing/.test(dialog.form.textContent), 'the numbers of the beam material');
      dialog.form.querySelector('button[data-kind="anchor"]').click();
      T.eq(materialNames(dialog), App.ANCHOR_SECTIONS.map(function (each) {
        return each.name;
      }), 'the tendons');
      T.ok(materialNames(dialog).indexOf('Strong tendon') >= 0);
    } finally { ctx.restore(); }
  });

  test('structural materials: Add, a number changed, and OK saves the libraries', function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    App.StructureMaterials.open('beam');
    var dialog = opened[0];
    windowButton(dialog, 'add').click();
    T.eq(materialNames(dialog).length, 3);
    var spacing = Array.prototype.filter.call(dialog.form.querySelectorAll('.pgrid-row'),
      function (row) { return /^Spacing/.test(row.querySelector('.pgrid-key').textContent); })[0];
    var input = spacing.querySelector('input');
    input.value = '3';
    input.dispatchEvent(new Event('change'));
    return done(ctx, pressed(dialog, 'OK').then(function () {
      T.ok(dialog.closed);
      T.eq(paths(ctx), ['/api/project/structures']);
      var library = ctx.patches[0].body.beam_sections;
      T.eq(library.length, 3);
      T.eq(library[2].id, 'beamsection_1');
      T.eq(library[2].spacing, 3);
      T.eq(App.PROJECT.beam_sections.length, 3, 'applied');
    }));
  });

  test('structural materials: a material a structure or a stage is made of is not deleted',
       function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    try {
      App.StructureMaterials.open('beam', 'rusted');
      var dialog = opened[0];
      windowButton(dialog, 'delete').click();
      T.eq(materialNames(dialog).length, 2, 'kept');
      T.ok(/stage First excavation/.test(dialog.form.textContent), dialog.form.textContent);
      App.StructureMaterials.open('beam', 'sheetpile');
      windowButton(opened[1], 'delete').click();
      var said = opened[1].form.querySelector('.lay-hint').textContent;
      T.ok(said.indexOf(App.BEAMS[0].name) >= 0, 'names the structure made of it: ' + said);
      T.eq(materialNames(opened[1]).length, 2);
      T.eq(ctx.patches, [], 'nothing saved before OK');
    } finally { ctx.restore(); }
  });

  function windowRow(dialog, label) {
    return Array.prototype.filter.call(dialog.form.querySelectorAll('.pgrid-row'),
      function (row) {
        return row.querySelector('.pgrid-key').textContent.indexOf(label) === 0;
      })[0] || null;
  }

  test('structural materials: picked from the list, renamed, duplicated, a tendon\'s limit ' +
       'taken away and a contact\'s law chosen, all saved by OK', function () {
    var ctx = materialRig();
    App.ANCHOR_SECTIONS.forEach(function (each) {
      if (each.id === 'strong') each.tension_limit = 900000;
    });
    var opened = dialogsOf(ctx);
    App.StructureMaterials.open('anchor');
    var dialog = opened[0];
    dialog.form.querySelector('tr[data-material="strong"]').click();
    T.ok(dialog.form.querySelector('tr.sel[data-material="strong"]'), 'picked in the list');
    var name = dialog.form.querySelector('input[data-field="name"]');
    name.value = '  ';
    name.dispatchEvent(new Event('change'));
    T.eq(name.value, 'Strong tendon', 'a material keeps a name');
    T.ok(/needs a name/.test(dialog.form.textContent));
    name = dialog.form.querySelector('input[data-field="name"]');
    name.value = 'Stronger tendon';
    name.dispatchEvent(new Event('change'));
    windowRow(dialog, 'Limit').querySelector('button').click();
    T.eq(windowRow(dialog, 'Limit'), null, 'no limit, so nothing to take away');
    T.eq(windowRow(dialog, 'Tension limit').querySelector('input').value, '');
    windowButton(dialog, 'duplicate').click();
    T.ok(materialNames(dialog).indexOf('Stronger tendon (copy)') >= 0, materialNames(dialog));
    dialog.form.querySelector('button[data-kind="interface"]').click();
    var law = windowRow(dialog, 'Law').querySelector('select');
    T.ok(law.options.length >= 2, 'the laws offered');
    law.value = App.Interfaces.COULOMB_LAW;
    law.dispatchEvent(new Event('change'));
    T.eq(windowRow(dialog, 'Law').querySelector('select').value, App.Interfaces.COULOMB_LAW);
    return done(ctx, pressed(dialog, 'OK').then(function () {
      var body = ctx.patches[0].body;
      var strong = body.anchor_sections.filter(function (s) { return s.id === 'strong'; })[0];
      T.eq(strong.name, 'Stronger tendon');
      T.eq(strong.tension_limit, null);
      T.eq(body.anchor_sections.length, App.PROJECT.anchor_sections.length);
      T.ok(body.anchor_sections.some(function (s) { return s.name === 'Stronger tendon (copy)'; }));
      T.eq(body.interface_sections[0].constitutive_law, App.Interfaces.COULOMB_LAW);
    }));
  });

  test('structural materials: a save the server refuses keeps the window open and says why',
       function () {
    var ctx = materialRig();
    var opened = dialogsOf(ctx);
    App.Api.patch = function () { return Promise.reject(new Error('refused: no reason')); };
    App.StructureMaterials.open('beam');
    var dialog = opened[0];
    return done(ctx, pressed(dialog, 'OK').then(function () {
      T.ok(!dialog.closed, 'still open');
      var hint = dialog.form.querySelector('.lay-hint');
      T.eq(hint.textContent, 'refused: no reason');
      T.ok(hint.classList.contains('invalid'));
    }));
  });

  /* ── The expert solver settings ──────────────────────────────────────── */

  function expert(ctx) {
    return ctx.layer.querySelector('.stages-overview .pgrid-expert');
  }

  function expertRow(ctx, label) {
    var rows = expert(ctx).querySelectorAll('.pgrid-row');
    return Array.prototype.filter.call(rows, function (r) {
      return r.querySelector('.pgrid-key').textContent === label;
    })[0] || null;
  }

  test('stages window: the expert settings start closed, and open on a click', function () {
    var ctx = rig(model());
    try {
      App.runAction({ action: 'stages' });
      var section = expert(ctx);
      T.ok(section, 'the grid has an expert settings section');
      T.ok(!section.querySelector('.pgrid-row'), 'closed, it holds no rows');
      section.querySelector('.pgrid-toggle').click();
      T.ok(App.state.stageExpert, 'it stays open for the session');
      T.eq(expertRow(ctx, 'Strategy').querySelector('select').value, 'newton_raphson');
      var linear = expertRow(ctx, 'Linear solver').querySelector('select');
      T.ok(linear, 'Newton-Raphson offers the linear solver');
      T.eq(linear.value, 'LinearSolversApplication.sparse_lu');
      T.ok(!expertRow(ctx, 'Newmark beta'), 'a static stage has no time scheme');
    } finally { ctx.restore(); }
  });

  test('stages window: a dynamic stage shows its Rayleigh damping among its own ' +
       'settings, not the expert ones', function () {
    var dynamic = JSON.parse(JSON.stringify(model()));
    dynamic.stages.forEach(function (stage) {
      stage.calculation = 'mechanical';
      stage.time_integration = 'dynamic';
    });
    var ctx = rig(dynamic);
    App.state.stageExpert = true;
    try {
      App.runAction({ action: 'stages' });
      var grid = ctx.layer.querySelector('.stages-overview .pgrid');
      var groups = Array.prototype.map.call(grid.querySelectorAll(':scope > .pgrid-group'),
                                            function (g) { return g.textContent; });
      T.ok(groups.indexOf('Damping') === 1, 'right after General: ' + groups.join(', '));
      T.ok(!expertRow(ctx, 'Rayleigh mass damping'), 'not an expert setting');
      T.ok(expertRow(ctx, 'Newmark beta'), 'the Newmark coefficients still are');
    } finally { ctx.restore(); }
  });

  test('stages window: choosing a strategy is one PATCH of the stage\'s own expert ' +
       'settings', function () {
    var ctx = rig(model());
    App.state.stageExpert = true;
    App.runAction({ action: 'stages' });
    var select = expertRow(ctx, 'Strategy').querySelector('select');
    select.value = 'quasi_newton';
    select.dispatchEvent(new Event('change'));
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1, 'one PATCH of the sequence');
      var first = ctx.patches[0].body.stages[0];
      T.eq(first.solver_settings, { strategy_type: 'quasi_newton' });
      var linear = expertRow(ctx, 'Linear solver');
      T.ok(!linear.querySelector('select'),
           'the dialog redraws, and the quasi-Newton strategy fixes the linear solver');
      T.ok(/Sparse LU/.test(linear.textContent), linear.textContent);
    }));
  });

  test('stages window: a changed expert setting says so, and its button puts the ' +
       'default back', function () {
    var changed = JSON.parse(JSON.stringify(model()));
    changed.stages[0].solver_settings = { min_iterations: 3 };
    var ctx = rig(changed);
    App.state.stageExpert = true;
    App.runAction({ action: 'stages' });
    T.ok(/1 changed/.test(expert(ctx).querySelector('.pgrid-toggle').textContent));
    var row = expertRow(ctx, 'Min iterations');
    T.ok(row.querySelector('.pgrid-key.changed'), 'marked as changed');
    row.querySelector('button.pgrid-reset').click();
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches[0].body.stages[0].solver_settings, {});
    }));
  });

  /* ── The stage list beside the mode tabs ─────────────────────────────── */

  function picker() { return document.getElementById('stage-picker'); }

  /* The list opens as a popup in #menu-layer, which this page does not have until a
     suite makes it (ui.js keeps the first it finds). */
  function menuLayer() {
    var layer = document.getElementById('menu-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'menu-layer';
      document.body.appendChild(layer);
    }
    return layer;
  }

  /* Open the list and answer its rows. */
  function openList() {
    App.UI.closePopups(0);
    menuLayer();
    picker().click();
    return document.querySelector('#menu-layer .stage-picker-menu');
  }

  function listRows() {
    var menu = openList();
    return menu ? Array.prototype.slice.call(menu.querySelectorAll('.stage-picker-option')) : [];
  }

  /* Choose `value` from the list, as a click on its row. */
  function choose(value) {
    openList().querySelector('.stage-picker-option[data-value="' + value + '"]').click();
  }

  /* Right click the row of stage `id` in the open list; answers the menu it opens. */
  function rightClick(id) {
    var row = openList().querySelector('.stage-picker-option[data-value="' + id + '"]');
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
                                                      clientX: 10, clientY: 10 }));
    return document.querySelector('#menu-layer .stage-picker-row-menu');
  }

  /* The tab bar as the app draws it, with the stage list put in by install(). */
  function mountTabs() {
    App.Toolbars.mountModes();
    return document.getElementById('modetabs');
  }

  test('stage list: to the right of the Calculation group, one row per stage', function () {
    var ctx = rig(model());
    try {
      var bar = mountTabs();
      var select = picker();
      T.ok(select, 'the stage list is in the tab bar');
      var group = select.closest('.mode-group');
      var before = group.previousElementSibling.previousElementSibling;
      T.ok(before.querySelector('.mode-tab[data-mode="staged"]'),
           'it follows the Calculation group');
      T.ok(!group.nextElementSibling, 'it is the last group in the bar');
      T.eq(listRows().length, model().stages.length);
      T.ok(document.querySelector('#menu-layer .stage-picker-menu .stage-picker-add'),
           'the open list ends in "+ New stage"');
      T.eq(select.value, App.Stages.selectedId(App.PROJECT, App.state.phase));
      App.Toolbars.mountModes();
      T.eq(bar.querySelectorAll('#stage-picker').length, 1, 'drawn once per mount');
    } finally { App.UI.closePopups(0); ctx.restore(); }
  });

  test('stage list: the staged tab is called Calculation settings', function () {
    var ctx = rig(model());
    try {
      var bar = mountTabs();
      T.eq(bar.querySelector('.mode-tab[data-mode="staged"]').textContent.trim(),
           'Calculation settings');
    } finally { ctx.restore(); }
  });

  test('stage list: choosing a stage selects it for every tab, and the viewport follows', function () {
    var ctx = rig(model());
    try {
      mountTabs();
      App.setMode('soil');
      var last = model().stages[model().stages.length - 1];
      choose(last.id);
      T.ok(!document.querySelector('#menu-layer .stage-picker-menu'), 'the list closes');
      T.eq(App.state.phase, last.id);
      T.ok(ctx.visibility > 0, 'the viewport was asked to redraw the stage');
      T.ok(ctx.lines.indexOf('note:Current stage: ' + last.name) >= 0);
      T.ok(picker().textContent.indexOf(last.name) >= 0, 'the closed list names it');
      App.setMode('structures');
      T.eq(picker().value, last.id, 'the next tab shows the same stage');
    } finally { App.UI.closePopups(0); ctx.restore(); }
  });

  test('stage list: "+ New stage" adds a stage after the last and chooses it', function () {
    var ctx = rig(model());
    var stagesBefore = model().stages.length;
    mountTabs();
    App.setMode('structures');
    openList().querySelector('button.stage-picker-add').click();
    T.ok(!document.querySelector('#menu-layer .stage-picker-menu'), 'the list closes');
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1, 'one PATCH of the sequence');
      var stages = ctx.patches[0].body.stages;
      T.eq(stages.length, stagesBefore + 1);
      var made = stages[stages.length - 1];
      T.eq(App.state.phase, made.id, 'the new stage is the one chosen');
      T.eq(picker().value, made.id, 'and the list shows it');
      T.ok(ctx.lines.indexOf('ok:Stage added.') >= 0, ctx.lines.join(' | '));
      T.ok(ctx.visibility > 0, 'the viewport draws the new stage');
    }));
  });

  test('stage list: a right click on a stage deletes it', function () {
    var ctx = rig(model());
    var order = App.Stages.order(App.PROJECT);
    var doomed = order[2];
    mountTabs();
    App.setMode('soil');
    var menu = rightClick(doomed.id);
    T.ok(menu, 'a right click opens a menu');
    T.ok(document.querySelector('#menu-layer .stage-picker-menu'), 'over the list, still open');
    var item = menu.querySelector('.menu-item');
    T.ok(/Delete stage/.test(item.textContent), item.textContent);
    item.click();
    T.ok(!document.querySelector('#menu-layer .menu'), 'both close');
    return done(ctx, new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      T.eq(ctx.patches.length, 1, 'one PATCH of the sequence');
      var ids = ctx.patches[0].body.stages.map(function (s) { return s.id; });
      T.eq(ids.length, order.length - 1);
      T.ok(ids.indexOf(doomed.id) < 0, 'without the stage');
      T.ok(ctx.lines.indexOf('ok:Stage "' + doomed.name + '" deleted.') >= 0,
           ctx.lines.join(' | '));
    }));
  });

  test('stage list: the initial stage cannot be deleted, and Results deletes nothing', function () {
    var ctx = rig(model());
    var results = App.Results;
    try {
      mountTabs();
      App.setMode('flow');
      var initial = App.Stages.order(App.PROJECT)[0];
      var item = rightClick(initial.id).querySelector('.menu-item');
      T.ok(item.classList.contains('disabled'), 'greyed');
      item.click();
      T.eq(ctx.patches.length, 0, 'and does nothing');
      App.Results = Object.assign({}, results, {
        state: function () {
          return { run: 'run_1', stage: 1, stages: [
            { index: 1, stage: 'Initial stage', results: true },
            { index: 2, stage: 'Dig', results: true }] };
        },
        projectStage: function () { return null; },
        handleCommand: function () { return null; }
      });
      App.setMode('results');
      T.ok(!rightClick('2'), 'no menu on a stage of the run');
      T.ok(!document.querySelector('#menu-layer .stage-picker-add'), 'and no "+ New stage"');
    } finally { App.Results = results; App.UI.closePopups(0); ctx.restore(); }
  });

  test('stage list: a stage chosen in the stages panel is chosen in the list too', function () {
    var ctx = rig(model());
    try {
      mountTabs();
      App.setMode('staged');
      App.Explorer.mountPhases();
      var rows = ctx.dock.querySelectorAll('.phase-row');
      rows[rows.length - 1].click();
      T.eq(picker().value, App.state.phase);
    } finally { ctx.restore(); }
  });

  test('stage list: greyed in the Mesh tab, where one mesh serves every stage', function () {
    var ctx = rig(model());
    try {
      mountTabs();
      App.setMode('mesh');
      T.ok(picker().disabled);
      T.ok(/mesh/i.test(picker().title));
      App.setMode('flow');
      T.ok(!picker().disabled, 'back in a model tab it can be used again');
    } finally { ctx.restore(); }
  });

  test('stage list: in Results it chooses the stage of the run', function () {
    var ctx = rig(model());
    var results = App.Results;
    var typed = [];
    App.Results = Object.assign({}, results, {
      state: function () {
        return { run: 'run_1', stage: 1, stages: [
          { index: 1, stage: 'Initial stage', results: true },
          { index: 2, stage: 'Dig', results: true }] };
      },
      projectStage: function () { return null; },
      handleCommand: function (text) { typed.push(text); return null; }
    });
    try {
      mountTabs();
      App.setMode('results');
      T.eq(listRows().length, 2);
      T.eq(picker().value, '1');
      choose('2');
      T.eq(typed, ['results stage 2']);
    } finally { App.Results = results; App.UI.closePopups(0); ctx.restore(); }
  });

  test('stage list: Results opens on the stage chosen in the other tabs', function () {
    var ctx = rig(model());
    var results = App.Results;
    var order = App.Stages.order(App.PROJECT);
    var typed = [];
    App.Results = Object.assign({}, results, {
      state: function () {
        return { run: 'run_1', stage: order.length, stages: order.map(function (s, i) {
          return { index: i + 1, stage: s.name, results: true };
        }) };
      },
      // The run is of this project, and shows its last stage.
      projectStage: function () { return { stage: order[order.length - 1].id }; },
      handleCommand: function (text) { typed.push(text); return null; }
    });
    try {
      mountTabs();
      App.state.phase = order[1].id;
      App.setMode('soil');
      App.setMode('results');
      T.eq(typed, ['results stage 2']);
      typed = [];
      App.setMode('results');
      T.eq(typed, [], 'staying in Results does not choose again');
    } finally { App.Results = results; ctx.restore(); }
  });

  /* ── Calculation settings: the Stages explorer alone ────────────────── */

  function dockRig() {
    var dock = document.createElement('div');
    dock.id = 'dock';
    ['panel-model', 'split-dock1', 'panel-selection', 'split-dock2', 'panel-phases']
      .forEach(function (id) {
        var node = document.createElement('section');
        node.id = id;
        if (/^panel/.test(id)) node.className = 'dock-panel';
        dock.appendChild(node);
      });
    document.body.appendChild(dock);
    return dock;
  }

  test('calculation settings: the Stages explorer is the whole dock', function () {
    var ctx = rig(model());
    var dock = dockRig();
    try {
      App.setMode('staged');
      T.ok(dock.classList.contains('stages-only'));
      ['panel-model', 'split-dock1', 'panel-selection', 'split-dock2'].forEach(function (id) {
        T.ok(document.getElementById(id).hidden, id + ' is still shown');
      });
      T.ok(!document.getElementById('panel-phases').hidden);
      App.setMode('soil');
      T.ok(!dock.classList.contains('stages-only'));
      ['panel-model', 'split-dock1', 'panel-selection'].forEach(function (id) {
        T.ok(!document.getElementById(id).hidden, id + ' did not come back');
      });
    } finally { dock.remove(); ctx.restore(); }
  });

})();
