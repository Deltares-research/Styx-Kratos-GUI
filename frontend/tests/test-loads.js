/* Structure-mode load authoring: one project contract for 2D lines and 3D pads. */

(function () {
  var SECTION = {
    dimension: 2, section_offset: 20,
    domain: { x0: 0, x1: 50, z0: 0, z1: 40, y_top: 0, y_bottom: -25 },
    loads: []
  };
  var SOLID = {
    dimension: 3,
    domain: { x0: 0, x1: 50, z0: 0, z1: 40, y_top: 0, y_bottom: -25 },
    loads: []
  };

  test('2D load capture creates a dimension-native line with no hidden z values', function () {
    var load = App.Loads.draftFromPoints(SECTION, [[9, 0, 20], [2, 0, 20]]);
    T.eq(load.kind, 'line');
    T.eq([load.x0, load.x1, load.y], [2, 9, 0]);
    T.eq(load.components, [0, 0], 'no force until one is given');
    T.eq('z' in load || 'z0' in load || 'z1' in load, false);
    T.eq(load.name, 'LineLoad_1');
  });

  test('a new point or line load has a force of nought', function () {
    var kn = Object.assign({}, SECTION, { unit_system: 'kN' });
    T.eq(App.Loads.draftFromPoints(kn, [[9, 0, 20], [2, 0, 20]]).components, [0, 0]);
    var load = App.Loads.draftPoint(SECTION, [8.5, -3]);
    T.eq(load.components, [0, 0]);
    T.eq(App.Loads.validate(load), null);
    load.components[1] = null;
    T.eq(App.Loads.validate(load), 'Enter the force: every load component needs a value.',
         'a box cleared by hand is refused, not read as nought');
  });

  test('a line load may slope: y at x0, y1 at x1', function () {
    var load = App.Loads.draftFromPoints(SECTION, [[2, 0, 20], [9, 0, 20]]);
    T.eq(App.Loads.endY(load), 0, 'level when y1 is unset');
    load.y1 = -3;
    T.eq(App.Loads.endY(load), -3);
    T.eq(App.Loads.validate(load), null);
    load.y1 = NaN;
    T.ok(/finite y/.test(App.Loads.validate(load)));
  });

  test('3D load capture becomes the rectangle drawn on the ground surface', function () {
    var load = App.Loads.draftFromPoints(SOLID, [[12, 25, 0], [3, 7, 0]]);
    T.eq([load.x0, load.x1, load.z0, load.z1], [3, 12, 7, 25]);
    T.eq(load.name, 'SurfaceLoad_1');
  });

  test('a 2D point load draft accepts x and y with no hidden z value', function () {
    var load = App.Loads.draftPoint(SECTION, [8.5, -3]);
    T.eq(load.kind, 'point');
    T.eq([load.x, load.y], [8.5, -3]);
    T.eq('z' in load, false);
    T.eq(load.name, 'PointLoad_1');
  });

  test('a surface-load coordinate draft starts inside the project domain', function () {
    var load = App.Loads.draftSurface(SOLID);
    T.eq(load.kind, 'surface');
    T.ok(load.x0 >= SOLID.domain.x0 && load.x1 <= SOLID.domain.x1);
    T.ok(load.z0 >= SOLID.domain.z0 && load.z1 <= SOLID.domain.z1);
  });

  test('load kinds are constrained by model dimension', function () {
    T.eq(App.Loads.available('point', SECTION), true);
    T.eq(App.Loads.available('line', SECTION), true);
    T.eq(App.Loads.available('surface', SECTION), false);
    T.eq(App.Loads.available('point', SOLID), false);
    T.eq(App.Loads.available('line', SOLID), false);
    T.eq(App.Loads.available('surface', SOLID), true);
  });

  test('an unavailable load kind is refused before opening its editor', function () {
    var saved = { project: App.PROJECT, dialogs: App.Dialogs, command: App.Command };
    var opened = 0, notes = [];
    App.PROJECT = SECTION;
    App.Dialogs = { open: function () { opened += 1; } };
    App.Command = { note: function (message) { notes.push(message); } };
    App.Loads.start('surface');
    App.PROJECT = saved.project; App.Dialogs = saved.dialogs; App.Command = saved.command;
    T.eq(opened, 0);
    T.ok(/3D/.test(notes[0] || ''));
  });

  test('load creation opens the coordinate editor without requiring canvas picks', function () {
    var saved = { project: App.PROJECT, dialogs: App.Dialogs, draw: App.DrawInput };
    var titles = [], buttonLabels = [], drawStarts = 0;
    App.PROJECT = SECTION;
    App.Dialogs = { open: function (options) {
      titles.push(options.title);
      buttonLabels.push(options.buttons.map(function (button) { return button.label; }));
      return { close: function () {} };
    } };
    App.DrawInput = { start: function () { drawStarts += 1; } };
    App.Loads.start('point');
    App.Loads.start('line');
    App.PROJECT = SOLID;
    App.Loads.start('surface');
    App.PROJECT = saved.project; App.Dialogs = saved.dialogs; App.DrawInput = saved.draw;
    T.eq(titles, ['Create point load', 'Create line load', 'Create surface load']);
    T.eq(buttonLabels[0], ['Pick on model…', 'Save', 'Cancel']);
    T.eq(drawStarts, 0);
  });

  test('2D loads are available in the section and surface loads are not', function () {
    T.eq(App.Loads.available('line', SECTION), true);
    T.eq(App.Loads.available('point', SECTION), true);
    T.eq(App.Loads.available('surface', SECTION), false);
    T.eq(App.Loads.available('surface', SOLID), true);
    T.eq(App.Loads.available('line', SOLID), false);
  });

  /* ── The surface-load editor's elevation field ────────────────────
     A pad is placed by x/z in plan and y in elevation, and y is what says which face
     it loads. The dialog offered only the plan extents, so a pad could be read out of
     the Selection explorer at y = 5 with no way to move it from the form it was
     authored in. y is optional server-side (SurfaceLoad.y): null means "the top of
     the model", so the field has to round-trip blank as blank -- Number('') is 0,
     which would silently drop the pad to datum. */

  function openDialog(load) {
    var saved = { PROJECT: App.PROJECT, Dialogs: App.Dialogs, LOADS: App.LOADS };
    var captured = null;
    App.PROJECT = SOLID;
    App.LOADS = [];
    App.Dialogs = { open: function (options) {
      captured = options;
      captured.form = document.createElement('div');
      options.build(captured.form);
      return { close: function () { captured.closed = true; } };
    } };
    try { App.Loads.open(load); } finally { Object.assign(App, saved); }
    return captured;
  }

  function fieldNamed(dialog, label) {
    var kids = Array.prototype.slice.call(dialog.form.firstChild.children);
    for (var i = 0; i < kids.length; i += 1) {
      if (kids[i].textContent === label && kids[i].tagName === 'LABEL') return kids[i + 1];
    }
    return null;
  }

  var PAD = { id: 'surfaceload_1', name: 'SurfaceLoad_1', kind: 'surface',
              x0: 8, x1: 12, z0: 0, z1: 20, thickness: 0.15,
              components: [0, -20, 0], distribution: 'Uniform', active: true };

  test('the surface-load editor offers the elevation the pad lies at', function () {
    var field = fieldNamed(openDialog(Object.assign({}, PAD, { y: 5 })), 'y');
    T.ok(field, 'the form gives no way to move the pad in elevation');
    T.eq(field.value, '5');
  });

  test('the editor reads x, then y, then z, like the Selection explorer does', function () {
    var dialog = openDialog(Object.assign({}, PAD, { y: 5 }));
    var labels = Array.prototype.slice.call(dialog.form.firstChild.children)
      .filter(function (node) { return node.tagName === 'LABEL'; })
      .map(function (node) { return node.textContent; });
    T.eq(labels.slice(1, 6), ['x min', 'x max', 'y', 'z min', 'z max']);
  });

  test('a pad with no elevation opens with the field blank', function () {
    var field = fieldNamed(openDialog(Object.assign({}, PAD, { y: null })), 'y');
    T.ok(field, 'the row should be there either way');
    T.eq(field.value, '', 'a blank field reads as "the top of the model"');
  });

  test('saving an untouched blank elevation keeps it blank, not zero', function () {
    var sent = null;
    var saved = { Api: App.Api, PROJECT: App.PROJECT, Dialogs: App.Dialogs,
                  LOADS: App.LOADS, Model: App.Model, Viewport: App.Viewport,
                  Command: App.Command, Explorer: App.Explorer,
                  selectObject: App.selectObject };
    App.Api = { patch: function (path, body) {
      sent = body;
      return Promise.resolve({ project: SOLID });
    } };
    App.Model = { apply: function () {}, load: function () { return Promise.resolve(); } };
    App.Viewport = { refresh: function () { return Promise.resolve(); } };
    App.Command = { ok: function () {}, err: function () {}, note: function () {} };
    App.Explorer = null; App.selectObject = null;

    var dialog;
    function restore() { Object.assign(App, saved); }
    return Promise.resolve().then(function () {
      dialog = openDialog(Object.assign({}, PAD, { y: null }));
      dialog.buttons.filter(function (b) { return b.label === 'Save'; })[0].onClick();
      return new Promise(function (resolve) { setTimeout(resolve, 0); });
    }).then(function () {
      T.ok(sent, 'the save never reached the server');
      T.eq(sent.loads[0].y, null, 'a blank field must not become a pad at y = 0');
      T.eq(dialog.closed, true, 'the save finishes before mocks are restored');
    }).then(restore, function (error) { restore(); throw error; });
  });

  test('an edited elevation is what gets saved', function () {
    var sent = null;
    var saved = { Api: App.Api, PROJECT: App.PROJECT, Dialogs: App.Dialogs,
                  LOADS: App.LOADS, Model: App.Model, Viewport: App.Viewport,
                  Command: App.Command, Explorer: App.Explorer,
                  selectObject: App.selectObject };
    App.Api = { patch: function (path, body) {
      sent = body;
      return Promise.resolve({ project: SOLID });
    } };
    App.Model = { apply: function () {}, load: function () { return Promise.resolve(); } };
    App.Viewport = { refresh: function () { return Promise.resolve(); } };
    App.Command = { ok: function () {}, err: function () {}, note: function () {} };
    App.Explorer = null; App.selectObject = null;

    var dialog;
    function restore() { Object.assign(App, saved); }
    return Promise.resolve().then(function () {
      dialog = openDialog(Object.assign({}, PAD, { y: 5 }));
      var field = fieldNamed(dialog, 'y');
      T.ok(field, 'the form has no elevation field to edit');
      field.value = '2.5';
      dialog.buttons.filter(function (b) { return b.label === 'Save'; })[0].onClick();
      return new Promise(function (resolve) { setTimeout(resolve, 0); });
    }).then(function () {
      T.eq(sent.loads[0].y, 2.5);
      T.eq(dialog.closed, true, 'the save finishes before mocks are restored');
    }).then(restore, function (error) { restore(); throw error; });
  });

  test('load capture refuses a zero-width line or surface', function () {
    var error = null;
    try { App.Loads.draftFromPoints(SECTION, [[4, 0, 20], [4, 0, 20]]); }
    catch (caught) { error = caught; }
    T.ok(error && /width/.test(error.message));
  });

  test('saving a load patches structures, adopts the project, refreshes and selects it', function () {
    var saved = {
      loads: App.LOADS, project: App.PROJECT, api: App.Api, model: App.Model,
      viewport: App.Viewport, explorer: App.Explorer, select: App.selectObject
    };
    var calls = [], selected = null;
    var load = App.Loads.draftFromPoints(SECTION, [[2, 20, 0], [9, 20, 0]]);
    App.LOADS = [];
    App.PROJECT = SECTION;
    App.Api = { patch: function (path, body) {
      calls.push([path, body]);
      return Promise.resolve({ project: Object.assign({}, SECTION, { loads: body.loads }) });
    } };
    App.Model = { apply: function (project) { calls.push(['apply', project]); App.PROJECT = project; } };
    App.Viewport = { refresh: function () { calls.push(['refresh']); return Promise.resolve(); } };
    App.Explorer = { mountTree: function () { calls.push(['tree']); } };
    App.state = App.state || {}; App.state.mode = 'structures';
    App.selectObject = function (key) { selected = key; };

    return App.Loads.save(load).then(function () {
      T.eq(calls[0][0], '/api/project/structures');
      T.eq(calls[0][1].loads[0].id, 'load_1');
      T.ok(calls.some(function (call) { return call[0] === 'refresh'; }));
      T.eq(selected, 'load_1');
    }).then(restore, function (error) { restore(); throw error; });

    function restore() {
      App.LOADS = saved.loads; App.PROJECT = saved.project; App.Api = saved.api;
      App.Model = saved.model; App.Viewport = saved.viewport; App.Explorer = saved.explorer;
      App.selectObject = saved.select;
    }
  });

  test('saving a 2D load preserves an incompatible saved 3D surface load', function () {
    var saved = {
      loads: App.LOADS, project: App.PROJECT, api: App.Api, model: App.Model,
      viewport: App.Viewport, explorer: App.Explorer, select: App.selectObject
    };
    var surface = App.Loads.draftFromPoints(SOLID, [[12, 25, 0], [3, 7, 0]]);
    var project = Object.assign({}, SECTION, { loads: [surface] });
    var line = App.Loads.draftFromPoints(project, [[2, 20, 0], [9, 20, 0]]);
    var submitted = null;
    App.LOADS = [];
    App.PROJECT = project;
    App.Api = { patch: function (_, body) {
      submitted = body.loads;
      return Promise.resolve({ project: Object.assign({}, project, { loads: body.loads }) });
    } };
    App.Model = { apply: function (response) { App.PROJECT = response; } };
    App.Viewport = { refresh: function () { return Promise.resolve(); } };
    App.Explorer = { mountTree: function () {} };
    App.selectObject = function () {};

    return App.Loads.save(line).then(function () {
      T.eq(submitted.map(function (load) { return load.kind; }), ['surface', 'line']);
      restore();
    }, function (error) { restore(); throw error; });

    function restore() {
      App.LOADS = saved.loads; App.PROJECT = saved.project; App.Api = saved.api;
      App.Model = saved.model; App.Viewport = saved.viewport; App.Explorer = saved.explorer;
      App.selectObject = saved.select;
    }
  });

  test('a refused load edit reloads the stored project before reporting failure', function () {
    var saved = {
      loads: App.LOADS, project: App.PROJECT, api: App.Api, model: App.Model,
      viewport: App.Viewport, command: App.Command
    };
    var calls = [];
    var load = App.Loads.draftFromPoints(SECTION, [[2, 20, 0], [9, 20, 0]]);
    App.LOADS = [load]; App.PROJECT = SECTION;
    App.Api = { patch: function () { return Promise.reject(new Error('rejected')); } };
    App.Model = { load: function () { calls.push('load'); return Promise.resolve(); } };
    App.Viewport = { refresh: function () { calls.push('refresh'); return Promise.resolve(); } };
    App.Command = { err: function () {} };

    return App.Loads.save(load).then(function () {
      restore(); throw new Error('save should reject');
    }, function () {
      restore();
      T.eq(calls, ['load', 'refresh']);
    });

    function restore() {
      App.LOADS = saved.loads; App.PROJECT = saved.project; App.Api = saved.api;
      App.Model = saved.model; App.Viewport = saved.viewport; App.Command = saved.command;
    }
  });

  test('a refused load delete says why in the log, and rejects', function () {
    var saved = { loads: App.LOADS, project: App.PROJECT, api: App.Api, command: App.Command };
    var said = [];
    var load = App.Loads.draftFromPoints(SECTION, [[2, 20, 0], [9, 20, 0]]);
    App.LOADS = [load]; App.PROJECT = Object.assign({}, SECTION, { loads: [load] });
    App.Api = { patch: function () { return Promise.reject(new Error('in use')); } };
    App.Command = { err: function (text) { said.push(text); } };

    return App.Loads.remove(load.id).then(function () {
      restore(); throw new Error('remove should reject');
    }, function () {
      restore();
      T.eq(said, ['Could not delete load ' + load.name + ': in use']);
    });

    function restore() {
      App.LOADS = saved.loads; App.PROJECT = saved.project; App.Api = saved.api;
      App.Command = saved.command;
    }
  });

  test('the load draw mode returns two coordinates without creating generic geometry', function () {
    var savedViewport = App.Viewport, savedFetch = window.fetch;
    var canvas = document.createElement('canvas'), captured = null, fetched = false;
    App.Viewport = {
      getCanvas: function () { return canvas; }, getScene: function () { return { add: function () {}, remove: function () {} }; },
      getCamera: function () { return {}; }, resize: function () {}
    };
    window.fetch = function () { fetched = true; return Promise.reject(new Error('unexpected fetch')); };
    App.DrawInput.start('load', { onComplete: function (points) { captured = points; } });
    App.DrawInput.handleCommand('2 20 0');
    App.DrawInput.handleCommand('9 20 0');
    T.eq(captured, [[2, 20, 0], [9, 20, 0]]);
    T.eq(fetched, false);
    App.Viewport = savedViewport; window.fetch = savedFetch;
  });

  test('optional point-load picking completes after one coordinate', function () {
    var savedViewport = App.Viewport;
    var canvas = document.createElement('canvas'), captured = null;
    App.Viewport = {
      getCanvas: function () { return canvas; },
      getScene: function () { return { add: function () {}, remove: function () {} }; },
      getCamera: function () { return {}; }, resize: function () {}
    };
    App.DrawInput.start('load', {
      count: 1, onComplete: function (points) { captured = points; }
    });
    App.DrawInput.handleCommand('8 12 -3');
    App.Viewport = savedViewport;
    T.eq(captured, [[8, 12, -3]]);
  });

  function railTool(action) {
    return (App.RAILS.structures || []).filter(function (item) {
      return item && item.action === action;
    })[0];
  }

  function loadRows() {
    return railTool('loads').flyout.filter(function (item) { return item !== '-'; });
  }

  test('the Structures rail has one Loads button with every load in its menu', function () {
    var keys = (App.RAILS.structures || []).map(function (tool) {
      return tool === '-' ? '-' : (tool.action || tool.icon);
    });
    T.eq(keys.filter(function (key) { return key === 'loads'; }).length, 1,
         'one button, however many times the patch runs');
    ['createPointLoad', 'createLineLoad', 'createNormalLoad', 'createLoad'].forEach(
      function (action) { T.eq(keys.indexOf(action), -1, action + ' has no button of its own'); });
    var tool = railTool('loads');
    T.eq(tool.hoverFlyout, true, 'its menu opens on hover');
    [tool].concat(loadRows()).forEach(function (item) {
      T.ok(App.ICONS[item.icon], (item.label || item.tip) + ' needs an icon in App.ICONS');
    });
    T.ok(App.ICONS.pointload !== App.ICONS.load && App.ICONS.normalload !== App.ICONS.load
         && App.ICONS.pointload !== App.ICONS.normalload, 'three icons, told apart');
  });

  test('the Loads menu draws each load; there is no "by coordinates" entry', function () {
    // A drawn load's window opens on what was drawn, where its coordinates can be typed.
    T.eq(railTool('loads').flyout.map(function (item) { return item === '-' ? '-' : item.action; }),
         ['createPointLoad', 'createLineLoad', 'createNormalLoad', '-', 'createSurfaceLoad']);
  });

  test('the Loads menu enables the section\'s loads in 2D, and only surface in 3D', function () {
    function disabled() {
      var out = {};
      loadRows().forEach(function (item) { out[item.label] = !!item.disabled; });
      return out;
    }
    App.LivePatches.syncDimensionAvailability(true);
    T.eq(disabled(), { 'Draw point load': false, 'Draw line load (2D section)': false,
                       'Draw normal load': false, 'Surface load (3D)': true });
    App.LivePatches.syncDimensionAvailability(false);
    T.eq(disabled(), { 'Draw point load': true, 'Draw line load (2D section)': true,
                       'Draw normal load': true, 'Surface load (3D)': false });
    App.LivePatches.syncDimensionAvailability(true);
  });

  test('hovering the Loads button opens its menu; leaving both closes it', function () {
    var savedState = App.state;
    var savedRun = App.runAction;
    var ran = [];
    App.state = Object.assign({}, savedState, { mode: 'structures', modelMode: '2d' });
    function mouse(target, type) {
      target.dispatchEvent(new MouseEvent(type, { bubbles: false, cancelable: true }));
    }
    function menus() { return document.querySelectorAll('#menu-layer .menu'); }
    function wait(ms) { return new Promise(function (done) { setTimeout(done, ms); }); }
    if (!document.getElementById('menu-layer')) {
      var layer = document.createElement('div');
      layer.id = 'menu-layer';
      document.body.appendChild(layer);
    }
    App.Toolbars.mountRail('structures');
    var button = document.querySelector('#toolrail .rail-btn[data-action="loads"]');
    return Promise.resolve().then(function () {
      T.ok(button, 'a Loads button on the rail');
      T.eq(menus().length, 0);
      mouse(button, 'mouseenter');
      T.eq(menus().length, 1, 'open on hover, no click');
      var labels = Array.prototype.map.call(menus()[0].querySelectorAll('.menu-item'),
        function (row) { return row.textContent; });
      T.ok(labels.some(function (l) { return /Draw point load/.test(l); }));
      T.ok(labels.some(function (l) { return /Draw normal load/.test(l); }));
      // Over the gap into the menu: it stays.
      mouse(button, 'mouseleave');
      mouse(menus()[0], 'mouseenter');
      return wait(400);
    }).then(function () {
      T.eq(menus().length, 1, 'kept open while the pointer is on the menu');
      button.click();
      T.eq(menus().length, 1, 'a click on the button keeps the one menu');
      App.runAction = function (item) { ran.push(item.action); };
      menus()[0].querySelector('.menu-item').click();
      T.eq(ran, ['createPointLoad']);
      T.eq(menus().length, 0, 'a pick closes it');
      T.ok(button.classList.contains('active'));
      App.runAction = savedRun;
      mouse(button, 'mouseenter');
      T.eq(menus().length, 1);
      mouse(button, 'mouseleave');
      return wait(400);
    }).then(function () {
      T.eq(menus().length, 0, 'closed once the pointer has left');
    }).then(function () {
      App.UI.closePopups(0);
      App.state = savedState;
      App.runAction = savedRun;
      App.UI.clear(document.getElementById('toolrail'));
    }, function (err) {
      App.UI.closePopups(0);
      App.state = savedState;
      App.runAction = savedRun;
      App.UI.clear(document.getElementById('toolrail'));
      throw err;
    });
  });

  /* The boundary condition button works as the Loads button does: the condition is
     picked from a menu that opens on hover, and a click opens that menu rather than a
     window. */
  test('hovering the boundary condition button opens its menu, as the Loads one', function () {
    var savedState = App.state;
    var savedRun = App.runAction;
    var ran = [];
    App.state = Object.assign({}, savedState, { mode: 'structures', modelMode: '2d' });
    function mouse(target, type) {
      target.dispatchEvent(new MouseEvent(type, { bubbles: false, cancelable: true }));
    }
    function menus() { return document.querySelectorAll('#menu-layer .menu'); }
    function wait(ms) { return new Promise(function (done) { setTimeout(done, ms); }); }
    function restore() {
      App.UI.closePopups(0);
      App.state = savedState;
      App.runAction = savedRun;
      App.UI.clear(document.getElementById('toolrail'));
    }
    if (!document.getElementById('menu-layer')) {
      var layer = document.createElement('div');
      layer.id = 'menu-layer';
      document.body.appendChild(layer);
    }
    T.eq(railTool('createBoundaryCondition').hoverFlyout, true, 'its menu opens on hover');
    App.Toolbars.mountRail('structures');
    var button = document.querySelector(
      '#toolrail .rail-btn[data-action="createBoundaryCondition"]');
    return Promise.resolve().then(function () {
      T.ok(button, 'a boundary condition button on the rail');
      T.eq(menus().length, 0);
      mouse(button, 'mouseenter');
      T.eq(menus().length, 1, 'open on hover, no click');
      var labels = Array.prototype.map.call(menus()[0].querySelectorAll('.menu-item'),
        function (row) { return row.textContent; });
      T.ok(labels.some(function (l) { return /Line prescribed displacement/.test(l); }));
      T.ok(labels.some(function (l) { return /Point prescribed displacement/.test(l); }));
      App.runAction = function (item) { ran.push(item.action); };
      button.click();
      T.eq(ran, [], 'a click on the button opens no window of its own');
      T.eq(menus().length, 1, 'a click keeps the one menu');
      var rows = menus()[0].querySelectorAll('.menu-item');
      Array.prototype.filter.call(rows, function (row) {
        return /Line prescribed displacement/.test(row.textContent);
      })[0].click();
      T.eq(ran, ['createSupportLine']);
      T.eq(menus().length, 0, 'a pick closes it');
      App.runAction = savedRun;
      mouse(button, 'mouseenter');
      mouse(button, 'mouseleave');
      return wait(400);
    }).then(function () {
      T.eq(menus().length, 0, 'closed once the pointer has left');
      restore();
    }, function (err) { restore(); throw err; });
  });

  test('the load tools draw in 2D; the surface load opens its window in 3D', function () {
    // The test page loads no js/app.js: a frozen App.runAction for the overlay to wrap,
    // as test-toolbar.js's `withInstall` gives it.
    var saved = { Loads: App.Loads, NormalLoads: App.NormalLoads, PROJECT: App.PROJECT,
                  state: App.state, runAction: App.runAction, Command: App.Command };
    App.runAction = function () {};
    App.Command = { note: function () {}, ok: function () {}, err: function () {},
                    write: function () {}, run: function () {} };
    App.LivePatches.install();
    var calls = [];
    App.Loads = {
      draw: function (kind) { calls.push(['draw', kind]); },
      start: function (kind) { calls.push(['start', kind]); }
    };
    App.NormalLoads = {
      draw: function () { calls.push(['normal draw']); },
      start: function () { calls.push(['normal start']); }
    };
    try {
      App.PROJECT = Object.assign({}, SECTION);
      App.state = Object.assign({}, saved.state, { modelMode: '2d' });
      ['createPointLoad', 'createLineLoad', 'createNormalLoad'].forEach(function (action) {
        App.runAction({ action: action });
      });
      T.eq(calls, [['draw', 'point'], ['draw', 'line'], ['normal draw']]);
      calls.length = 0;
      App.PROJECT = Object.assign({}, SOLID);
      App.state = Object.assign({}, saved.state, { modelMode: '3d' });
      App.runAction({ action: 'createLineLoad' });
      App.runAction({ action: 'createSurfaceLoad' });
      T.eq(calls, [['start', 'surface'], ['start', 'surface']]);
    } finally {
      Object.assign(App, saved);
      App.LivePatches.resetForTests();
    }
  });

  test('the Structures menu creates each load, beside each other', function () {
    var menu = (App.MENUS || []).filter(function (item) { return item.label === 'Structures'; })[0];
    var actions = (menu.items || []).map(function (entry) { return entry && entry.action; });
    var at = actions.indexOf('createPointLoad');
    T.ok(at >= 0);
    T.eq(actions.slice(at, at + 3), ['createPointLoad', 'createLineLoad', 'createNormalLoad']);
    T.eq(actions.indexOf('createLoad'), -1);
    (menu.items || []).slice(at, at + 3).forEach(function (item) { T.eq(item.sub, false); });
  });

  test('named loads are visible in the Structures and Staged modes', function () {
    var groups = App.Viewport.computeModeGroups(
      ['soil_L1'], [], false, ['load_wind', 'load_surcharge']
    );
    ['structures', 'staged'].forEach(function (mode) {
      T.ok(groups[mode].indexOf('load_wind') >= 0);
      T.ok(groups[mode].indexOf('load_surcharge') >= 0);
    });
  });

  test('a point load uses one standard force arrow ending at its coordinate', function () {
    var load = App.Loads.draftPoint(SECTION, [8, -3]);
    load.components = [0, -100];
    var spec = App.Viewport.loadGlyphSpec(load, SECTION);
    T.eq(spec.anchors, [[8, -3, 20]]);
    T.eq(spec.direction, [0, -1, 0]);
    T.eq(spec.kind, 'point');
  });

  test('a 2D line load is indicated by repeated arrows along the loaded interval', function () {
    var load = App.Loads.draftFromPoints(SECTION, [[4, 0, 20], [14, 0, 20]]);
    var spec = App.Viewport.loadGlyphSpec(load, SECTION);
    T.eq(spec.kind, 'line');
    T.eq(spec.anchors.length, 5);
    T.eq(spec.anchors[0], [4, 0, 20]);
    T.eq(spec.anchors[4], [14, 0, 20]);
  });

  test('a 2D line load joins the tails of its arrows with a straight line', function () {
    /* The usual symbol: the line stands where the arrows start, off the loaded face,
       and stays straight when the load pushes at an angle. */
    var load = App.Loads.draftFromPoints(SECTION, [[4, 0, 20], [14, 0, 20]]);
    load.components = [3, -4];
    var spec = App.Viewport.loadGlyphSpec(load, SECTION);
    T.eq(spec.tails.length, 1);
    var line = spec.tails[0];
    T.eq(line.length, 2);
    [[0, 0], [1, 4]].forEach(function (pair) {
      var anchor = spec.anchors[pair[1]];
      T.near(line[pair[0]][0], anchor[0] - 0.6 * spec.length, 1e-9);
      T.near(line[pair[0]][1], anchor[1] + 0.8 * spec.length, 1e-9);
    });
  });

  test('a 3D surface load is indicated by an arrow grid over its footprint', function () {
    var load = App.Loads.draftFromPoints(SOLID, [[3, 7, 0], [12, 25, 0]]);
    var spec = App.Viewport.loadGlyphSpec(load, SOLID);
    T.eq(spec.kind, 'surface');
    T.eq(spec.anchors.length, 9);
    T.ok(spec.anchors.every(function (point) {
      return point[0] >= 3 && point[0] <= 12 && point[2] >= 7 && point[2] <= 25 && point[1] === 0;
    }));
  });

  test('load glyphs carry the load key so their arrowheads select the load', function () {
    var load = App.Loads.draftPoint(SECTION, [8, -3]);
    var group = App.Viewport.loadGlyphGroup(load, SECTION);
    var selectable = [];
    group.traverse(function (object) {
      if (object.isMesh && object.userData.key === load.id) selectable.push(object);
    });
    T.ok(selectable.length >= 1);
  });

  /* ── Sized against the model ──────────────────────────────────────
     The arrow used to have a 0.75 m floor, so on a 0.1 x 1 m column it was three
     quarters as tall as the model it was drawn on. Nothing about a load symbol has
     a length in metres of its own: it is a fraction of what is on screen. */

  var COLUMN = {
    dimension: 2, section_offset: 0.5,
    domain: { x0: 0, x1: 0.1, z0: 0, z1: 1, y_top: 0, y_bottom: -1 },
    loads: []
  };

  test('the arrow is a fraction of the model, however small the model is', function () {
    var load = App.Loads.draftPoint(COLUMN, [0.05, 0]);
    var length = App.Viewport.loadGlyphSpec(load, COLUMN).length;
    T.ok(length > 0 && length < 0.2,
         'an arrow on a 1 m column must not be 0.75 m long: ' + length);
    T.near(length / 1, App.Viewport.loadGlyphSpec(
      App.Loads.draftPoint(SECTION, [8, -3]), SECTION).length / 50, 1e-9,
      'the same fraction of the model at either scale');
  });

  test('the arrow keeps the size it had on the demo domain', function () {
    var load = App.Loads.draftPoint(SECTION, [8, -3]);
    T.near(App.Viewport.loadGlyphSpec(load, SECTION).length, 4, 1e-9);
  });

  /* The domain is what was declared, not what is on screen: a 0.1 x 1 m column
     drawn inside the default 20 m block is still a 1 m model, and the arrow has to
     be a fraction of the column. The viewport's own frame is what it frames. */

  test('the span is taken from the framed model when there is one', function () {
    var wide = Object.assign({}, COLUMN, {
      domain: { x0: -10, x1: 10, z0: 0, z1: 20, y_top: 10, y_bottom: -10 }
    });
    T.near(App.Viewport.modelSpan(wide, [0.1, 1, 1]), 1, 1e-9,
           'the column, not the 20 m block it was drawn in');
    T.near(App.Viewport.modelSpan(wide, null), 20, 1e-9,
           'with nothing framed yet, the domain is all there is to go on');
  });

  test('a 2D section is sized by what is on screen, not the out-of-plane thickness', function () {
    // 40 m of thickness behind the section is edge-on: it cannot make the arrow
    // drawn on a 1 m column 3 m long. Out of plane is z, so that is size[2].
    T.near(App.Viewport.modelSpan(COLUMN, [0.1, 1, 40]), 1, 1e-9);
    T.near(App.Viewport.modelSpan({ dimension: 3, domain: COLUMN.domain }, [0.1, 1, 40]),
           40, 1e-9, 'in 3D every axis is on screen');
  });

  test('the arrowhead and the point marker scale with the shaft', function () {
    var load = App.Loads.draftPoint(COLUMN, [0.05, 0]);
    var spec = App.Viewport.loadGlyphSpec(load, COLUMN);
    var group = App.Viewport.loadGlyphGroup(load, COLUMN);
    var sizes = [];
    group.traverse(function (object) {
      if (object.geometry && object.geometry.parameters
          && object.geometry.parameters.radius !== undefined) {
        sizes.push(object.geometry.parameters.radius);
      }
    });
    T.ok(sizes.length > 0, 'the cone head and the sphere marker are both radii');
    T.ok(sizes.every(function (r) { return r < spec.length; }),
         'nothing on the glyph is wider than the glyph is long: ' + sizes.join(', '));
  });
  /* ── Standing on a drawn layer ────────────────────────────────────
     `Domain` is the block the layers fill; an embankment drawn on top of it
     reaches above `y_top`. A load placed there is on model geometry, and refusing it
     as "outside the model domain" is the bug App.Model.extentOf fixes -- it mirrors
     the server's `Project.extent`. */

  var EMBANKMENT = { key: 'drawn_1', label: 'Embankment', source: 'gui',
                     bbox: [0, 0, 0, 50, 4, 40] };

  test('a point load on a drawn layer above ground is accepted', function () {
    var project = Object.assign({}, SECTION, { custom_parts: [EMBANKMENT] });
    var load = App.Loads.draftPoint(project, [10, 2]);
    T.eq(load.y, 2);
  });

  test('a point load above everything in the model is still refused', function () {
    var project = Object.assign({}, SECTION, { custom_parts: [EMBANKMENT] });
    var error = null;
    try { App.Loads.draftPoint(project, [10, 9]); } catch (e) { error = e; }
    T.ok(error, 'the check is relaxed, not removed');
  });

  test('with no drawn parts the domain is still the limit', function () {
    var error = null;
    try { App.Loads.draftPoint(SECTION, [10, 2]); } catch (e) { error = e; }
    T.ok(error, 'nothing sticks out, so y_top still applies');
  });

  test('a line load drawn over a raised layer sits on top of it', function () {
    /* Its level has to match the server's `Project.ground_y` or the switch to 3D
       will not translate it into a surface load -- the regression this pins down. */
    var project = Object.assign({}, SECTION, { custom_parts: [EMBANKMENT] });
    var load = App.Loads.draftFromPoints(project, [[9, 0, 20], [2, 0, 20]]);
    T.eq(load.y, 4);
  });

  test('a 3D surface load records the elevation it was drawn at', function () {
    /* The server places the pad from this (`Project.elevation_of`); leaving it out
       makes it fall back to a bounding box padded by 1e-7. */
    var project = Object.assign({}, SOLID, { custom_parts: [EMBANKMENT] });
    var load = App.Loads.draftFromPoints(project, [[12, 25, 0], [3, 7, 0]]);
    T.eq(load.y, 4);
  });

  /* ── Where the arrows are drawn ───────────────────────────────────
     The glyph is the load, as far as the user is concerned. Its 3D branch anchored
     every arrow at `domain.y_top` -- the top of the *layer* block -- so a load put
     on an embankment in 2D jumped down onto the layer soil on the switch to 3D,
     while the 2D branch had used `load.y` all along. Mirrors the server's
     `Project.elevation_of`. */

  var RAISED_SOLID = { dimension: 3,
    domain: { x0: 0, x1: 50, z0: 0, z1: 40, y_top: 0, y_bottom: -25 },
    custom_parts: [EMBANKMENT], loads: [] };

  function surfaceLoad(y) {
    return { id: 'load_1', name: 'SurfaceLoad_1', kind: 'surface',
             x0: 4, x1: 16, z0: 5, z1: 10, y: y, thickness: 0.15,
             components: [0, -20, 0], distribution: 'Uniform', active: true };
  }

  test('a 3D surface load draws its arrows at its own elevation', function () {
    var spec = App.Viewport.loadGlyphSpec(surfaceLoad(4), RAISED_SOLID);
    T.ok(spec.anchors.length, 'the glyph has anchors');
    T.eq(spec.anchors.every(function (a) { return a[1] === 4; }), true,
         'every arrow sits on the embankment, not on the layer soil: '
         + JSON.stringify(spec.anchors.map(function (a) { return a[1]; })));
  });

  test('a surface load with no elevation falls back to the top of the model', function () {
    var spec = App.Viewport.loadGlyphSpec(surfaceLoad(null), RAISED_SOLID);
    T.eq(spec.anchors.every(function (a) { return a[1] === 4; }), true,
         'older records still mean the model top, which the embankment raised');
  });

  test('with nothing drawn the model top is still the domain top', function () {
    var plain = Object.assign({}, RAISED_SOLID, { custom_parts: [] });
    var spec = App.Viewport.loadGlyphSpec(surfaceLoad(null), plain);
    T.eq(spec.anchors.every(function (a) { return a[1] === 0; }), true);
  });

  test('the surface load outline joins the tails of the arrows on its pad', function () {
    /* The pad outline had its own copy of `domain.y_top`, so fixing only the arrows
       would have left the rectangle behind on the layer soil. It is drawn through the
       arrows' tails: one arrow length above the pad, for a load pushing down. */
    var length = App.Viewport.loadGlyphSpec(surfaceLoad(4), RAISED_SOLID).length;
    var group = App.Viewport.loadGlyphGroup(surfaceLoad(4), RAISED_SOLID);
    var outline = null;
    group.traverse(function (object) {
      if (object.geometry && object.geometry.attributes
          && object.type === 'Line' && object.userData.noPick) outline = object;
    });
    T.ok(outline, 'the pad has an outline');
    var xyz = outline.geometry.attributes.position.array;
    var levels = [];
    for (var i = 1; i < xyz.length; i += 3) levels.push(xyz[i]);
    T.eq(levels.every(function (v) { return Math.abs(v - (4 + length)) < 1e-6; }), true,
         'outline levels: ' + JSON.stringify(levels));
  });

})();
