/* Browser authoring paths: real form controls, with only server and viewport effects recorded. */
(function () {
  function project(dimension) {
    return {
      name: 'Authoring test', dimension: dimension || 2, unit_system: 'SI',
      domain: { x0: 0, x1: 50, z0: 0, z1: 40, y_top: 0, y_bottom: -25 },
      layers: [{ id: 'L1', name: 'Upper', top: 0, bottom: -10, mat: 'soil' },
               { id: 'L2', name: 'Lower', top: -10, bottom: -25, mat: 'soil' }],
      custom_parts: [], loads: [], beams: [], beam_sections: [], panel_sections: [],
      anchors: [], anchor_sections: [], normal_loads: [], boundary_conditions: [],
      mesh: { element_size: 2.5, algorithm_2d: 'meshadapt', algorithm_3d: 'hxt' }
    };
  }

  function drain() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  function withEnvironment(initial, body) {
    var keys = ['PROJECT', 'LOADS', 'BEAMS', 'BEAM_SECTIONS', 'PANEL_SECTIONS', 'ANCHORS',
                'ANCHOR_SECTIONS', 'NORMAL_LOADS', 'MATERIALS',
                'Api', 'Model', 'Viewport', 'Explorer', 'Command', 'Dialogs', 'DrawInput',
                'state', 'selectObject', 'runAction', 'matById'];
    var saved = {};
    keys.forEach(function (key) { saved[key] = App[key]; });
    var layer = document.getElementById('modal-layer'), owned = !layer;
    if (!layer) {
      layer = document.createElement('div'); layer.id = 'modal-layer';
      document.body.appendChild(layer);
    }
    var originalChildren = Array.prototype.slice.call(layer.children);
    var ctx = { dialogs: [], requests: [], selected: [], logs: [], actions: [],
                applied: [], refreshed: 0, loaded: 0, drawn: null, failure: null };
    function apply(value) {
      App.PROJECT = value;
      App.LOADS = value.loads; App.BEAMS = value.beams;
      App.BEAM_SECTIONS = value.beam_sections; App.PANEL_SECTIONS = value.panel_sections;
      App.ANCHORS = value.anchors; App.ANCHOR_SECTIONS = value.anchor_sections;
      App.NORMAL_LOADS = value.normal_loads;
    }
    apply(initial);
    App.MATERIALS = [{ id: 'soil', name: 'Test soil' }];
    App.matById = function (id) {
      T.eq(id, 'soil'); return App.MATERIALS[0];
    };
    App.state = { mode: 'structures', selection: null };
    App.selectObject = function (id) { ctx.selected.push(id); App.state.selection = id; };
    App.runAction = function (spec) { ctx.actions.push(spec.action); };
    App.Command = {
      ok: function (text) { ctx.logs.push(['ok', text]); },
      note: function (text) { ctx.logs.push(['note', text]); },
      err: function (text) { ctx.logs.push(['err', text]); }
    };
    App.Model = {
      apply: function (value) { ctx.applied.push(value); apply(value); },
      load: function () { ctx.loaded += 1; return Promise.resolve(); }
    };
    App.Viewport = {
      refresh: function () { ctx.refreshed += 1; return Promise.resolve(); },
      isVisible: function () { return true; }, hasMesh: function () { return false; }
    };
    App.Explorer = { mountTree: function () {}, mountSelection: function () {} };
    function request(method, path, value) {
      ctx.requests.push({ method: method, path: path,
                          body: JSON.parse(JSON.stringify(value)) });
      if (ctx.failure) return Promise.reject(ctx.failure);
      var next = method === 'PUT' ? value : Object.assign({}, App.PROJECT, value);
      return Promise.resolve(method === 'PATCH' ? { project: next } : next);
    }
    App.Api = {
      patch: function (path, value) { return request('PATCH', path, value); },
      put: function (path, value) { return request('PUT', path, value); },
      post: function (path, value) { return request('POST', path, value); }
    };
    App.Dialogs = {
      draggable: saved.Dialogs.draggable,
      open: function (options) {
        var dialog = { options: options, form: document.createElement('div'), closed: false };
        ctx.dialogs.push(dialog);
        options.build(dialog.form);
        return { close: function () { dialog.closed = true; } };
      }
    };
    App.DrawInput = { start: function (mode, options) { ctx.drawn = { mode: mode, options: options }; } };
    function restore() {
      ['mesh-settings-dialog', 'soil-volume-dialog'].forEach(function (id) {
        var dialog = document.getElementById(id);
        if (dialog) dialog.querySelector('.dlg-x').click();
      });
      Array.prototype.slice.call(layer.children).forEach(function (node) {
        if (originalChildren.indexOf(node) < 0) node.remove();
      });
      if (owned) layer.remove();
      keys.forEach(function (key) { App[key] = saved[key]; });
    }
    return Promise.resolve().then(function () { return body(ctx); })
      .then(function () { restore(); }, function (error) { restore(); throw error; });
  }

  function latest(ctx) { return ctx.dialogs[ctx.dialogs.length - 1]; }
  function field(dialog, label) {
    var labels = dialog.form.querySelectorAll('label.mesh-setting-label');
    for (var i = 0; i < labels.length; i++) {
      if (labels[i].textContent === label) return labels[i].nextElementSibling;
    }
    throw new Error('No field named ' + label);
  }
  function button(dialog, label) {
    var spec = dialog.options.buttons.filter(function (item) { return item.label === label; })[0];
    T.ok(spec, 'No button named ' + label);
    return spec.onClick();
  }
  function change(control, value) {
    control.value = value; control.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function realButton(dialog, text) {
    var found = Array.prototype.filter.call(dialog.querySelectorAll('button'), function (node) {
      return node.textContent === text;
    })[0];
    T.ok(found, 'No button named ' + text); return found;
  }

  test('mesh dialog meshes every layer and validates sizes before saving and generating', function () {
    return withEnvironment(project(), function (ctx) {
      App.MeshSettings.open();
      App.MeshSettings.open();
      T.eq(document.querySelectorAll('#mesh-settings-dialog').length, 1);
      var dialog = document.getElementById('mesh-settings-dialog');
      T.eq(dialog.querySelectorAll('.mesh-body-table input[type=checkbox]').length, 0,
           'no layer can be left out of the mesh');
      T.eq(dialog.querySelectorAll('.mesh-body-size').length, 2, 'one size per layer');
      var size = dialog.querySelector('.mesh-body-size');
      size.value = '0';
      size.dispatchEvent(new Event('input', { bubbles: true }));
      realButton(dialog, 'Apply').click();
      T.ok(/greater than zero/.test(dialog.querySelector('.mesh-settings-message').textContent));
      T.eq(ctx.requests.length, 0);
      size.value = '1.25';
      size.dispatchEvent(new Event('input', { bubbles: true }));
      dialog.querySelector('[name=algorithm_2d]').value = 'delaunay';
      realButton(dialog, 'Apply and generate').click();
      return drain().then(function () {
        T.eq(ctx.requests.length, 1);
        T.eq(ctx.requests[0].path, '/api/project');
        T.eq(ctx.requests[0].body.mesh.algorithm_3d, 'hxt', 'the hidden algorithm is preserved');
        T.eq(ctx.requests[0].body.mesh.algorithm_2d, 'delaunay');
        T.eq(ctx.requests[0].body.mesh.body_sizes.soil_L1, 1.25);
        T.eq(ctx.requests[0].body.mesh.volume_keys, undefined, 'the window names no bodies');
        T.eq(ctx.actions, ['generateMesh']);
        T.eq(ctx.applied.length, 1);
        T.ok(!document.getElementById('mesh-settings-dialog'));
      });
    });
  });

  test("mesh dialog sizes a sheet pile and keeps the model's refinement boxes", function () {
    var initial = project();
    initial.beams = [{ id: 'sheetpile', name: 'SheetPileWall', section: 'sp',
                       points: [[5, 0], [5, -13]] }];
    var box = { kind: 'box', size: 0.75, thickness: 45, x_min: -1, x_max: 8,
                y_min: -16, y_max: 1, z_min: -1, z_max: 41 };
    initial.mesh.refinements = [box];
    return withEnvironment(initial, function (ctx) {
      App.MeshSettings.open();
      var dialog = document.getElementById('mesh-settings-dialog');
      var pile = dialog.querySelector('.mesh-structure-size[data-structure-key="sheetpile"]');
      T.ok(pile, 'the sheet pile has a size field');
      T.eq(pile.value, '', 'no size of its own yet: it takes the mesh around it');
      pile.value = '0.5';
      dialog.querySelector('.mesh-structure-band[data-structure-key="sheetpile"]').value = '10';
      T.ok(!/box/i.test(dialog.textContent), 'the window has no refinement boxes');
      realButton(dialog, 'Apply').click();
      return drain().then(function () {
        var mesh = ctx.requests[0].body.mesh;
        T.eq(mesh.body_sizes.sheetpile, 0.5);
        T.eq(mesh.size_bands, { sheetpile: 10 });
        T.eq(mesh.refinements, [box], 'a box made in a script or with add is kept');
      });
    });
  });

  test("refine, coarsen and reset change the selected object's mesh size", function () {
    var initial = project();
    initial.beams = [{ id: 'sheetpile', name: 'Wall', section: 'sp', points: [[5, 0], [5, -13]] }];
    return withEnvironment(initial, function (ctx) {
      function sizes() { return ctx.requests[ctx.requests.length - 1].body.mesh; }
      return App.MeshSettings.changeSelected(0.5).then(function () {
        T.eq(ctx.requests.length, 0, 'nothing selected: nothing to refine');
        T.ok(/Select a layer/.test(ctx.logs[0][1]));
        App.state.selection = 'sheetpile';
        return App.MeshSettings.changeSelected(0.5);
      }).then(function () {
        T.eq(sizes().body_sizes, { sheetpile: 1.25 }, 'half the global size it took');
        return App.MeshSettings.changeSelected(2);
      }).then(function () {
        T.eq(sizes().body_sizes, { sheetpile: 2.5 }, 'twice its own');
        return App.MeshSettings.changeSelected(null);
      }).then(function () {
        T.eq(sizes().body_sizes, {}, 'reset: the global size again');
        T.ok(/Wall takes the global mesh size again/.test(ctx.logs[ctx.logs.length - 1][1]));
        T.eq(ctx.selected, ['sheetpile', 'sheetpile', 'sheetpile'],
          'the Selection explorer is drawn again, so its Mesh size row shows the new size');
        T.eq(ctx.actions, [], 'no mesh on screen: none is made');
      });
    });
  });

  test('refine sizes an anchor, a line load and, for a condition on a face, the face', function () {
    var initial = project();
    initial.anchors = [{ id: 'strut', name: 'Strut', section: 'a', head: [5, -1], tail: [0, -1] }];
    initial.loads = [{ id: 'surcharge', name: 'Surcharge', kind: 'line', x0: 5, x1: 20, y: 0,
                       components: [0, -10] }];
    initial.boundary_conditions = [{ id: 'fixed_bottom', name: 'Fixed bottom',
                                     kind: 'displacement', on: 'face', face: 'bottom' }];
    return withEnvironment(initial, function (ctx) {
      function sizes() { return ctx.requests[ctx.requests.length - 1].body.mesh.body_sizes; }
      App.state.selection = 'strut';
      return App.MeshSettings.changeSelected(0.5).then(function () {
        T.eq(sizes(), { strut: 1.25 });
        App.state.selection = 'surcharge';
        return App.MeshSettings.changeSelected(0.5);
      }).then(function () {
        T.eq(sizes(), { strut: 1.25, surcharge: 1.25 });
        App.state.selection = 'fixed_bottom';
        return App.MeshSettings.changeSelected(0.5);
      }).then(function () {
        T.eq(sizes(), { strut: 1.25, surcharge: 1.25, face_bottom: 1.25 },
             'the size of the face the condition is on');
        T.ok(/Bottom face  ·  Fixed bottom: 1.25 m/.test(ctx.logs[ctx.logs.length - 1][1]),
             ctx.logs[ctx.logs.length - 1][1]);
        T.eq(ctx.selected[ctx.selected.length - 1], 'fixed_bottom',
             'the condition is drawn again, so its Mesh group shows the new size');
      });
    });
  });

  test('refine says that a condition on the whole soil takes the global size', function () {
    var initial = project();
    initial.boundary_conditions = [{ id: 'pore', name: 'Pore pressure', kind: 'water_pressure',
                                     on: 'domain' }];
    return withEnvironment(initial, function (ctx) {
      App.state.selection = 'pore';
      return App.MeshSettings.changeSelected(0.5).then(function () {
        T.eq(ctx.requests.length, 0);
        T.ok(/^Pore pressure acts on the whole soil/.test(ctx.logs[0][1]), ctx.logs[0][1]);
      });
    });
  });

  test('refine in Mesh mode makes the shown mesh again and keeps the selection', function () {
    var initial = project();
    initial.beams = [{ id: 'sheetpile', name: 'Wall', section: 'sp', points: [[5, 0], [5, -13]] }];
    return withEnvironment(initial, function (ctx) {
      App.state.mode = 'mesh';
      App.state.selection = 'sheetpile';
      App.Viewport.hasMesh = function () { return true; };
      var asked = [];
      App.runAction = function (spec) { asked.push(spec); };
      return App.MeshSettings.changeSelected(0.5).then(function () {
        T.eq(asked, [{ action: 'generateMesh', keepSelection: true }]);
        T.eq(App.state.selection, 'sheetpile');
      });
    });
  });

  test('mesh dialog keeps failed saves editable and allows a retry without generation', function () {
    return withEnvironment(project(3), function (ctx) {
      ctx.failure = new Error('Mesh settings refused');
      App.MeshSettings.open();
      var dialog = document.getElementById('mesh-settings-dialog');
      realButton(dialog, 'Apply').click();
      return drain().then(function () {
        T.eq(dialog.querySelector('.mesh-settings-message').textContent, 'Mesh settings refused');
        T.ok(!realButton(dialog, 'Apply').disabled);
        T.ok(!realButton(dialog, 'Apply and generate').disabled);
        T.eq(ctx.applied.length, 0);
        ctx.failure = null;
        realButton(dialog, 'Apply').click();
        return drain();
      }).then(function () {
        T.eq(ctx.applied.length, 1);
        T.eq(ctx.actions, []);
        T.ok(!document.getElementById('mesh-settings-dialog'));
      });
    });
  });

  test('mesh dialog opens from the mode tab and closes with Cancel or Escape', function () {
    return withEnvironment(project(), function () {
      var tab = document.createElement('button');
      tab.className = 'mode-tab'; tab.dataset.mode = 'mesh';
      document.body.appendChild(tab);
      try {
        tab.click();
        var dialog = document.getElementById('mesh-settings-dialog');
        T.ok(dialog);
        realButton(dialog, 'Cancel').click();
        T.ok(!document.getElementById('mesh-settings-dialog'));
        App.MeshSettings.open();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        T.ok(!document.getElementById('mesh-settings-dialog'));
      } finally { tab.remove(); }
    });
  });

  test('soil volume validation distinguishes malformed, flat and non-planar geometry', function () {
    var validate = App.SoilVolumeDialog.validate;
    var triangle = [[0, 0, 0], [4, 0, 0], [0, 3, 0]];
    T.eq(validate(triangle, [0, 0, 2]), null);
    T.ok(/three corners/.test(validate(triangle.slice(0, 2), [0, 0, 2])));
    T.ok(/Corner 2.*not a number/.test(validate([[0, 0, 0], [NaN, 0, 0], [0, 3, 0]], [0, 0, 2])));
    T.ok(/three numbers/.test(validate(triangle, [0, 0, NaN])));
    T.ok(/straight line/.test(validate([[0, 0, 0], [1, 0, 0], [2, 0, 0]], [0, 0, 2])));
    T.ok(/coplanar/.test(validate(triangle.concat([[1, 1, 1]]), [0, 0, 2])));
    T.ok(/no volume/.test(validate(triangle, [2, 0, 0])));
    T.near(App.SoilVolumeDialog.volumeOf(triangle, [0, 0, 2]), 12, 1e-9);
  });

  test('soil volume form edits corners and extrusion and saves the requested replacement', function () {
    return withEnvironment(project(3), function (ctx) {
      var part = { key: 'fill', label: 'Fill', mat: 'soil', recipe: {
        kind: 'polygon_extrude', vertices: [[0, 0, 0], [4, 0, 0], [0, 3, 0]], extrusion: [0, 0, 2]
      } };
      var saved = 0;
      App.SoilVolumeDialog.open(part, { insertBefore: 'soil_L2', onSaved: function () { saved += 1; } });
      var dialog = document.getElementById('soil-volume-dialog');
      T.ok(/volume 12.0/.test(dialog.querySelector('.soil-volume-summary').textContent));
      realButton(dialog, 'Add corner').click();
      T.eq(dialog.querySelectorAll('.soil-volume-row').length, 4);
      dialog.querySelector('.soil-volume-row:last-child button').click();
      T.eq(dialog.querySelectorAll('.soil-volume-row').length, 3);
      var coord = dialog.querySelector('.soil-volume-row:nth-child(2) input');
      change(coord, '6');
      var enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
      coord.dispatchEvent(enter);
      T.ok(enter.defaultPrevented);
      var ext = dialog.querySelectorAll('.soil-volume-extrusion input');
      change(ext[2], '3');
      ext[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
      T.ok(/volume 27.0/.test(dialog.querySelector('.soil-volume-summary').textContent));
      realButton(dialog, 'Save').click();
      return drain().then(function () {
        T.eq(ctx.requests[0].path, '/api/geometry/create');
        T.eq(ctx.requests[0].body, { kind: 'polygon_extrude', label: 'Fill', material: 'soil',
          vertices: [[0, 0, 0], [6, 0, 0], [0, 3, 0]], extrusion: [0, 0, 3],
          replace: 'fill', insert_before: 'soil_L2' });
        T.eq([ctx.loaded, ctx.refreshed, saved], [1, 1, 1]);
        T.ok(!document.getElementById('soil-volume-dialog'));
      });
    });
  });

  test('a new soil volume starts as an embankment drawn in x-y and extruded along z', function () {
    // Workshop feedback S1: y points up in Styx, and z is the out-of-plane axis, so the
    // example cross-section stands in the x-y plane and the 30 m length runs along z.
    return withEnvironment(project(3), function (ctx) {
      App.SoilVolumeDialog.open();
      var dialog = document.getElementById('soil-volume-dialog');
      var ext = Array.prototype.map.call(dialog.querySelectorAll('.soil-volume-extrusion input'),
                                         function (input) { return Number(input.value); });
      T.eq(ext, [0, 0, 30]);
      T.ok(/volume 810.0/.test(dialog.querySelector('.soil-volume-summary').textContent));
      realButton(dialog, 'Create').click();
      return drain().then(function () {
        T.eq(ctx.requests[0].body.vertices, [[0, 0, 0], [3, 3, 0], [9, 3, 0], [12, 0, 0]]);
        T.eq(ctx.requests[0].body.extrusion, [0, 0, 30]);
      });
    });
  });

  test('soil volume form shows a failed save and can retry the same shape', function () {
    return withEnvironment(project(3), function (ctx) {
      ctx.failure = new Error('Geometry could not be built');
      App.SoilVolumeDialog.open();
      var dialog = document.getElementById('soil-volume-dialog');
      realButton(dialog, 'Create').click();
      return drain().then(function () {
        T.eq(dialog.querySelector('.mesh-settings-message').textContent, ctx.failure.message);
        T.ok(!realButton(dialog, 'Create').disabled);
        T.ok(!realButton(dialog, 'Cancel').disabled);
        T.eq(ctx.loaded, 0);
        ctx.failure = null;
        realButton(dialog, 'Create').click();
        return drain();
      }).then(function () {
        T.eq(ctx.requests.length, 2);
        T.eq(ctx.loaded, 1);
        T.ok(!document.getElementById('soil-volume-dialog'));
      });
    });
  });

  ['beam', 'panel', 'member'].forEach(function (kind) {
    test('structure editor saves edited coordinates and section properties for ' + kind, function () {
      return withEnvironment(project(kind === 'beam' ? 2 : 3), function (ctx) {
        App.Beams.start(kind);
        var dialog = latest(ctx);
        T.ok(/^Create /.test(dialog.options.title));
        field(dialog, 'Name').value = 'Edited structure';
        field(dialog, 'YOUNG_MODULUS').value = '200000000000';
        field(dialog, 'x1').value = '10';
        if (kind !== 'panel') field(dialog, 'Spacing').value = '2';
        button(dialog, 'Save');
        return drain().then(function () {
          T.ok(dialog.closed);
          var body = ctx.requests[0].body;
          T.eq(body.beams[0].name, 'Edited structure');
          T.eq((kind === 'panel' ? body.beams[0].footprint : body.beams[0].points)[0][0], 10);
          var library = kind === 'panel' ? body.panel_sections : body.beam_sections;
          T.eq(library[0].variables.YOUNG_MODULUS, 200000000000);
          if (kind !== 'panel') T.eq(library[0].spacing, 2);
          App.Beams.edit(body.beams[0].id);
          T.ok(/^Edit /.test(latest(ctx).options.title));
          if (kind === 'panel') {
            App.PANEL_SECTIONS = null;
            T.eq(App.Beams.sectionOf(body.beams[0]).id, library[0].id);
          }
        });
      });
    });
  });

  test('structure editor validates before saving and leaves a rejected save open', function () {
    return withEnvironment(project(), function (ctx) {
      App.Beams.start();
      var dialog = latest(ctx);
      field(dialog, 'Name').value = '';
      button(dialog, 'Save');
      T.ok(/Name cannot be empty/.test(dialog.form.textContent));
      T.eq(ctx.requests, []);
      field(dialog, 'Name').value = 'Pile';
      ctx.failure = new Error('Structure refused');
      button(dialog, 'Save');
      return drain().then(function () {
        T.ok(!dialog.closed);
        T.ok(/Structure refused/.test(dialog.form.textContent));
        T.eq(ctx.loaded, 1, 'a failed patch reloads the server model');
      });
    });
  });

  function anchoredProject(dimension) {
    var initial = project(dimension);
    initial.beams = dimension === 3
      ? [{ id: 'wall', kind: 'panel', footprint: [[12, 4], [12, 20]], y_top: 0, y_toe: -20,
           active: true }]
      : [{ id: 'pile', kind: 'beam', points: [[12, 0], [12, -20]], active: true }];
    return initial;
  }

  /* Drawn in the section: the clicks, then the window on what was drawn. */
  function drawing(ctx) {
    App.DrawInput = { start: function (mode, options) {
      ctx.drawn = { mode: mode, options: options };
    } };
  }

  test('sheet pile draw: the clicked points open the window, saved only on Save', function () {
    return withEnvironment(project(2), function (ctx) {
      drawing(ctx);
      App.Beams.draw();
      T.eq(ctx.drawn.mode, 'line');
      // A double click on the last point is one point.
      ctx.drawn.options.onComplete([[10, 2, 0], [10, -12, 0], [10, -12, 0]]);
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Create sheet pile');
      T.eq([field(dialog, 'x1').value, field(dialog, 'y1').value,
            field(dialog, 'x2').value, field(dialog, 'y2').value], ['10', '2', '10', '-12']);
      T.ok(!/x3/.test(dialog.form.textContent), 'the repeated point is dropped');
      T.eq(ctx.requests, []);
      button(dialog, 'Save');
      return drain().then(function () {
        T.eq(ctx.requests[0].body.beams[0].points, [[10, 2], [10, -12]]);
      });
    });
  });

  test('sheet pile draw: a pile wholly above the ground is refused in the log', function () {
    return withEnvironment(project(2), function (ctx) {
      drawing(ctx);
      App.Beams.draw();
      var before = ctx.dialogs.length;
      ctx.drawn.options.onComplete([[10, 2, 0], [12, 4, 0]]);
      T.eq(ctx.dialogs.length, before, 'no window');
      T.ok(ctx.logs.some(function (l) { return l[0] === 'err' && /in the soil/.test(l[1]); }));
    });
  });

  test('sheet pile draw: in the solid model the tool says why not', function () {
    return withEnvironment(project(3), function (ctx) {
      drawing(ctx);
      App.Beams.draw();
      T.ok(!ctx.drawn);
      T.ok(ctx.logs.some(function (l) { return l[0] === 'note' && /2D/.test(l[1]); }));
    });
  });

  test('anchor draw: head then tail, the head landing on the pile within 1 m', function () {
    return withEnvironment(anchoredProject(2), function (ctx) {
      drawing(ctx);
      App.Anchors.draw();
      T.eq(ctx.drawn.mode, 'load');
      T.eq([ctx.drawn.options.count, ctx.drawn.options.atPointer], [2, true]);
      ctx.drawn.options.onComplete([[12.4, -3, 0], [20, -8, 0]]);
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Create anchor');
      T.eq([field(dialog, 'Head x').value, field(dialog, 'Head y').value,
            field(dialog, 'Tail x').value, field(dialog, 'Tail y').value],
           ['12', '-3', '20', '-8']);
      T.eq(ctx.requests, []);
    });
  });

  test('anchor draw: a drawing of no length is refused in the log', function () {
    return withEnvironment(anchoredProject(2), function (ctx) {
      drawing(ctx);
      App.Anchors.draw();
      var before = ctx.dialogs.length;
      ctx.drawn.options.onComplete([[20, -8, 0], [20, -8, 0]]);
      T.eq(ctx.dialogs.length, before);
      T.ok(ctx.logs.some(function (l) { return l[0] === 'err' && /length/.test(l[1]); }));
    });
  });

  test('anchor draw: in the solid model the window opens, with nothing to click on', function () {
    return withEnvironment(anchoredProject(3), function (ctx) {
      drawing(ctx);
      App.Anchors.draw();
      T.ok(!ctx.drawn);
      T.eq(latest(ctx).options.title, 'Create anchor');
    });
  });

  test('anchor start opens the anchor window and saves nothing until Save', function () {
    return withEnvironment(anchoredProject(2), function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Create anchor');
      T.eq(ctx.requests, [], 'opening the window must not save the draft');
      T.eq(field(dialog, 'Head x').value, '12');
      T.eq(field(dialog, 'Tail end').value, 'free', 'a new anchor is joined to the soil');
      T.eq(field(dialog, 'Head end').value, 'free', 'a new head is attached to the mesh');
      T.eq(field(dialog, 'Tail x').value, '20', 'the drafted tail is on whole metres');
      T.eq(field(dialog, 'Tail y').value, '-11');
      T.ok(/attached to the mesh/.test(field(dialog, 'Head end').textContent));
      field(dialog, 'Name').value = 'Ground anchor';
      field(dialog, 'Head x').value = '12.4';      // within a metre: moved onto the pile
      field(dialog, 'Head y').value = '-3';
      field(dialog, 'Tail x').value = '20';
      field(dialog, 'Tail y').value = '-9';
      field(dialog, 'TRUSS_PRESTRESS_PK2').value = '150';
      field(dialog, 'YOUNG_MODULUS').value = '195000000000';
      field(dialog, 'Spacing').value = '3';
      button(dialog, 'Save');
      return drain().then(function () {
        T.ok(dialog.closed);
        var body = ctx.requests[0].body;
        var saved = body.anchors[0];
        T.eq(saved.name, 'Ground anchor');
        T.eq(saved.head, [12, -3]);
        T.eq(saved.tail, [20, -9]);
        T.eq(saved.tail_end, 'free');
        T.eq(saved.head_end, 'free');
        T.eq(saved.prestress, 150);
        T.eq(body.anchor_sections[0].variables.YOUNG_MODULUS, 195000000000);
        T.eq(body.anchor_sections[0].spacing, 3);
        T.eq(body.beams, undefined, 'an anchor edit does not replace the piles');
        T.eq(ctx.selected, [saved.id]);
      });
    });
  });

  test('the anchor window makes a tail fixed, and Edit opens the saved anchor', function () {
    return withEnvironment(anchoredProject(2), function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      change(field(dialog, 'Tail end'), 'fixed');
      button(dialog, 'Save');
      return drain().then(function () {
        var saved = ctx.requests[0].body.anchors[0];
        T.eq(saved.tail_end, 'fixed');
        App.Anchors.edit(saved.id);
        var again = latest(ctx);
        T.eq(again.options.title, 'Edit anchor');
        T.eq(field(again, 'Tail end').value, 'fixed');
        T.eq(App.Anchors.edit('missing'), undefined);
      });
    });
  });

  test('the anchor window makes a head fixed, which is not snapped and may be in the air',
    function () {
      return withEnvironment(anchoredProject(2), function (ctx) {
        App.Anchors.start();
        var dialog = latest(ctx);
        change(field(dialog, 'Head end'), 'fixed');
        field(dialog, 'Head x').value = '12.4';    // within a metre, but held in place
        field(dialog, 'Head y').value = '1';
        button(dialog, 'Save');
        return drain().then(function () {
          T.ok(dialog.closed);
          var saved = ctx.requests[0].body.anchors[0];
          T.eq(saved.head_end, 'fixed');
          T.eq(saved.head, [12.4, 1]);
          App.Anchors.edit(saved.id);
          T.eq(field(latest(ctx), 'Head end').value, 'fixed');
        });
      });
    });

  test('the anchor window refuses a free tail or a soil head in the air', function () {

    return withEnvironment(anchoredProject(2), function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      field(dialog, 'Tail y').value = '2';
      button(dialog, 'Save');
      T.ok(/free anchor tail must be in the soil/.test(dialog.form.textContent));
      T.eq(ctx.requests, []);
      change(field(dialog, 'Tail end'), 'fixed');
      field(dialog, 'Head x').value = '20';
      field(dialog, 'Head y').value = '1';
      button(dialog, 'Save');
      T.ok(/head on no structure must be in the soil/.test(dialog.form.textContent));
      T.eq(ctx.requests, []);
      T.ok(!dialog.closed);
    });
  });

  test('the anchor window makes an anchor with no sheet pile', function () {
    return withEnvironment(project(2), function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Create anchor');
      T.eq(field(dialog, 'Head x').value, '25');
      T.eq(field(dialog, 'Head y').value, '-2');
      button(dialog, 'Save');
      return drain().then(function () {
        T.ok(dialog.closed);
        var saved = ctx.requests[0].body.anchors[0];
        T.eq(saved.head, [25, -2]);
        T.eq(saved.tail_end, 'free');
      });
    });
  });

  test('the anchor window fills in a grouted tail\'s grout as it creates the anchor',
       function () {
    return withEnvironment(anchoredProject(2), function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      T.eq(field(dialog, 'Grout diameter').style.display, 'none',
           'hidden while the tail is free');
      change(field(dialog, 'Tail end'), 'grouted');
      T.eq(field(dialog, 'Grout diameter').style.display, '');
      T.eq(field(dialog, 'Grout').value, 'grout_1', 'a default grout for the first one');
      T.eq(field(dialog, 'Grout diameter').value, '0.15');
      T.eq(field(dialog, 'Grout contact').value, '', 'elastic, from the soil');
      T.eq(Array.prototype.slice.call(field(dialog, 'Grout contact').options, 0, 2)
             .map(function (option) { return option.text; }),
           ['Elastic, from the soil', 'Coulomb, from the soil']);
      T.eq(field(dialog, 'Grout CROSS_AREA').textContent, '0.01767 m²', 'of the diameter');
      T.eq(field(dialog, 'Grout perimeter').textContent, '0.4712 m');
      T.ok(/^0.007069 m²\/m and 0.1885 m\/m, over a spacing of 2.5 m/
             .test(field(dialog, 'Per m of wall').textContent));
      var diameter = field(dialog, 'Grout diameter');
      diameter.value = '0.3';
      diameter.dispatchEvent(new Event('input', { bubbles: true }));
      T.eq(field(dialog, 'Grout CROSS_AREA').textContent, '0.07069 m²',
           'the area follows the diameter as it is typed');
      T.eq(field(dialog, 'Grout perimeter').textContent, '0.9425 m');
      var spacing = field(dialog, 'Spacing');
      spacing.value = '5';
      spacing.dispatchEvent(new Event('input', { bubbles: true }));
      T.ok(/^0.01414 m²\/m and 0.1885 m\/m, over a spacing of 5 m/
             .test(field(dialog, 'Per m of wall').textContent), 'and the spacing');
      spacing.value = '2.5';
      field(dialog, 'Grout length').value = '4';
      field(dialog, 'Grout name').value = 'Bulb';
      field(dialog, 'Grout diameter').value = '0.2';
      field(dialog, 'Grout YOUNG_MODULUS').value = '25000000000';
      change(field(dialog, 'Grout contact'), '\u0000coulomb');
      button(dialog, 'Save');
      return drain().then(function () {
        T.ok(dialog.closed, dialog.form.textContent);
        var body = ctx.requests[0].body;
        T.eq([body.anchors[0].tail_end, body.anchors[0].grout, body.anchors[0].grout_length],
             ['grouted', 'grout_1', 4]);
        var grout = body.grout_sections[0];
        T.eq([body.grout_sections.length, grout.name, grout.diameter,
              grout.variables.YOUNG_MODULUS, grout.interface],
             [1, 'Bulb', 0.2, 25000000000, null]);
        T.eq(grout.contact_law, 'GeoInterfaceCoulombLawPlaneStrain', 'Coulomb, from the soil');
        T.ok(!('CROSS_AREA' in grout.variables), 'left to the diameter');
      });
    });
  });

  test('the anchor window makes a new grout material, the shared one left as it was',
       function () {
    var initial = anchoredProject(2);
    initial.grout_sections = [{ id: 'grout_1', name: 'Shared grout', diameter: 0.15,
                                interface: null, constitutive_law: 'TrussConstitutiveLaw',
                                variables: { YOUNG_MODULUS: 3e10, DENSITY: 0 }, tables: {} }];
    return withEnvironment(initial, function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      change(field(dialog, 'Tail end'), 'grouted');
      T.eq(field(dialog, 'Grout name').value, 'Shared grout');
      field(dialog, 'Grout diameter').value = '0.5';   // typed, then another grout chosen
      change(field(dialog, 'Grout'), field(dialog, 'Grout').lastChild.value);
      T.eq(field(dialog, 'Grout').value, 'grout_2');
      T.eq(field(dialog, 'Grout diameter').value, '0.15', 'the new grout\'s own');
      field(dialog, 'Grout diameter').value = '0.3';
      change(field(dialog, 'Grout'), 'grout_1');
      T.eq(field(dialog, 'Grout diameter').value, '0.5', 'what was typed for it is kept');
      field(dialog, 'Grout diameter').value = '0.15';
      change(field(dialog, 'Grout'), 'grout_2');
      T.eq(field(dialog, 'Grout diameter').value, '0.3');
      button(dialog, 'Save');
      return drain().then(function () {
        T.ok(dialog.closed, dialog.form.textContent);
        var body = ctx.requests[0].body;
        T.eq(body.anchors[0].grout, 'grout_2');
        T.eq(body.grout_sections.map(function (g) { return [g.id, g.diameter]; }),
             [['grout_1', 0.15], ['grout_2', 0.3]]);
      });
    });
  });

  test('a grout made in the anchor window and not kept is not saved', function () {
    return withEnvironment(anchoredProject(2), function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      change(field(dialog, 'Tail end'), 'grouted');
      change(field(dialog, 'Grout'), field(dialog, 'Grout').lastChild.value);
      change(field(dialog, 'Grout'), 'grout_1');
      button(dialog, 'Save');
      return drain().then(function () {
        T.eq(ctx.requests[0].body.grout_sections.map(function (g) { return g.id; }),
             ['grout_1']);
      });
    });
  });

  test('the anchor window makes an interface material for a grout\'s contact', function () {
    var real = App.Model;
    var initial = anchoredProject(2);
    initial.interface_sections = [Object.assign({ id: 'interfacesection_1' },
                                                App.Interfaces.defaultSection(),
                                                { name: 'Wall contact' })];
    return withEnvironment(initial, function (ctx) {
      App.Model.materialRows = real.materialRows;
      App.Anchors.start();
      var dialog = latest(ctx);
      change(field(dialog, 'Tail end'), 'grouted');
      var contact = field(dialog, 'Grout contact');
      var holder = field(dialog, 'Interface material');
      T.ok(holder.hidden, 'no numbers of its own for a contact derived from the soil');
      T.eq(Array.prototype.map.call(contact.options, function (o) { return o.text; }),
           ['Elastic, from the soil', 'Coulomb, from the soil', 'Wall contact',
            'New interface material…']);
      change(contact, contact.lastChild.value);
      T.eq(contact.value, 'interfacesection_2');
      T.eq(contact.selectedOptions[0].text, 'Grout body contact');
      T.ok(!holder.hidden, 'its numbers are shown');
      change(holder.querySelector('select'), App.Interfaces.COULOMB_LAW);
      T.ok(/Strength/.test(holder.textContent), 'the rows follow the law');
      var name = holder.querySelector('input');
      name.value = 'Bulb skin';
      name.dispatchEvent(new Event('change', { bubbles: true }));
      T.eq(contact.selectedOptions[0].text, 'Bulb skin');
      button(dialog, 'Save');
      return drain().then(function () {
        T.ok(dialog.closed, dialog.form.textContent);
        var body = ctx.requests[0].body;
        T.eq(body.grout_sections[0].interface, 'interfacesection_2');
        T.eq(body.interface_sections.map(function (s) { return [s.id, s.name]; }),
             [['interfacesection_1', 'Wall contact'], ['interfacesection_2', 'Bulb skin']]);
        T.eq(body.interface_sections[1].constitutive_law, App.Interfaces.COULOMB_LAW);
      });
    });
  });

  test('an interface material made in the anchor window and not kept is not saved',
       function () {
    var real = App.Model;
    return withEnvironment(anchoredProject(2), function (ctx) {
      App.Model.materialRows = real.materialRows;
      App.Anchors.start();
      var dialog = latest(ctx);
      change(field(dialog, 'Tail end'), 'grouted');
      var contact = field(dialog, 'Grout contact');
      change(contact, contact.lastChild.value);
      change(contact, '');
      T.ok(field(dialog, 'Interface material').hidden);
      button(dialog, 'Save');
      return drain().then(function () {
        var body = ctx.requests[0].body;
        T.eq(body.grout_sections[0].interface, null);
        T.ok(!('interface_sections' in body), 'the interface library is left as it was');
      });
    });
  });

  test('the 3D anchor window has a z for each end and no spacing', function () {
    return withEnvironment(anchoredProject(3), function (ctx) {
      App.Anchors.start();
      var dialog = latest(ctx);
      T.ok(field(dialog, 'Head z'));
      T.ok(field(dialog, 'Tail z'));
      var threw = false;
      try { field(dialog, 'Spacing'); } catch (e) { threw = true; }
      T.ok(threw, 'a 3D anchor is not smeared');
      button(dialog, 'Save');
      return drain().then(function () {
        var saved = ctx.requests[0].body.anchors[0];
        T.eq(saved.kind, 'anchor3d');
        T.eq(saved.tail_end, 'free');
      });
    });
  });

  test('load editor picks a new point and deletion preserves the other loads', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.Loads.start('point');
      button(latest(ctx), 'Pick on model\u2026');
      T.ok(ctx.dialogs[0].closed, 'the window closes while the point is drawn');
      T.eq(ctx.drawn.mode, 'load');
      T.eq(ctx.drawn.options.count, 1);
      T.ok(ctx.drawn.options.pointLoad);
      ctx.drawn.options.onComplete([[8, -10, 0]]);
      var dialog = latest(ctx);
      T.eq(field(dialog, 'x').value, '8');
      T.eq(field(dialog, 'y').value, '-10');
      T.eq([field(dialog, 'qx').value, field(dialog, 'qy').value], ['0', '0'],
           'no force until one is given');
      change(field(dialog, 'qy'), '-20');
      button(dialog, 'Save');
      return drain().then(function () {
        T.ok(dialog.closed);
        var point = ctx.requests[0].body.loads[0];
        var other = Object.assign({}, point, { id: 'other', name: 'Other load' });
        App.PROJECT.loads.push(other);
        App.LOADS = App.PROJECT.loads;
        App.Loads.edit(point.id);
        T.eq(latest(ctx).options.title, 'Edit point load');
        App.state.selection = point.id;
        return App.Loads.remove(point.id);
      }).then(function (removed) {
        T.eq(removed, true);
        T.eq(ctx.requests[1].body.loads.map(function (load) { return load.id; }), ['other']);
        T.eq(App.state.selection, null);
        return App.Loads.remove('missing');
      }).then(function (removed) {
        T.eq(removed, false);
        T.eq(ctx.requests.length, 2);
      });
    });
  });

  function pointRows(dialog) {
    return Array.prototype.map.call(dialog.form.querySelectorAll('.line-point'), function (row) {
      return Array.prototype.map.call(row.querySelectorAll('input'), function (input) {
        return input.value;
      });
    });
  }

  test('normal-load picker draws a polyline of any length and reopens the editor', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.NormalLoads.start();
      button(latest(ctx), 'Pick on model…');
      T.eq(ctx.drawn.mode, 'line');
      // Down the left side, then along the line between the two layers.
      ctx.drawn.options.onComplete([[0, 0, 0], [0, -10, 0], [20, -10, 0]]);
      var dialog = latest(ctx);
      T.eq(pointRows(dialog), [['0', '0'], ['0', '-10'], ['20', '-10']]);
      field(dialog, 'Pressure').value = '120';
      return button(dialog, 'Save').then(function () {
        T.ok(dialog.closed);
        T.eq(ctx.requests[0].body.normal_loads[0].points, [[0, 0], [0, -10], [20, -10]]);
      });
    });
  });

  test('the normal-load window adds and removes points, as the Line window does', function () {
    return withEnvironment(project(), function (ctx) {
      App.NormalLoads.start();
      var dialog = latest(ctx);
      var start = pointRows(dialog);
      T.eq(start.length, 2);
      realButton(dialog.form, 'Add point').click();
      var rows = pointRows(dialog);
      T.eq(rows.length, 3);
      T.eq(rows[2], [String(Number(start[1][0]) + 1), start[1][1]]);
      dialog.form.querySelectorAll('.line-point')[2].querySelector('input').value = '30';
      field(dialog, 'Pressure').value = '10';
      return button(dialog, 'Save').then(function () {
        var points = ctx.requests[0].body.normal_loads[0].points;
        T.eq(points.length, 3);
        T.eq(points[2][0], 30);
      });
    });
  });

  test('a hydrostatic normal load is saved without a pressure, which it does not read', function () {
    return withEnvironment(project(), function (ctx) {
      App.NormalLoads.start();
      var dialog = latest(ctx);
      change(field(dialog, 'Type'), 'Hydrostatic');
      T.ok(field(dialog, 'Pressure').disabled, 'nothing to type: the level sets the pressure');
      field(dialog, 'Reference level').value = '-1.5';
      return button(dialog, 'Save').then(function () {
        T.ok(dialog.closed);
        var saved = ctx.requests[0].body.normal_loads[0];
        T.eq(saved.fluid_pressure_type, 'Hydrostatic');
        T.eq(saved.reference_coordinate, -1.5);
        T.eq(saved.pressure, 0);
      });
    });
  });

  test('a uniform normal load starts at nought and still asks for a pressure cleared by hand', function () {
    return withEnvironment(project(), function (ctx) {
      App.NormalLoads.start();
      var dialog = latest(ctx);
      T.eq(field(dialog, 'Pressure').disabled, false);
      T.eq(field(dialog, 'Pressure').value, '0');
      field(dialog, 'Pressure').value = '';
      T.eq(button(dialog, 'Save'), null);
      T.ok(/pressure/.test(dialog.form.textContent));
      T.eq(ctx.requests.length, 0);
    });
  });

  test('boundary editor saves supports, picks section lines and deletes only the selected condition', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.BoundaryConditions.openRecord();
      var dialog = latest(ctx);
      field(dialog, 'Name').value = 'Bottom support';
      return button(dialog, 'Save').then(function () {
        T.ok(dialog.closed);
        var support = ctx.requests[0].body.boundary_conditions[0];
        App.BoundaryConditions.edit(support.id);
        dialog = latest(ctx);
        T.eq(dialog.options.title, 'Edit boundary condition');
        change(field(dialog, 'Where'), 'line');
        button(dialog, 'Pick on model\u2026');
        T.ok(dialog.closed);
        T.eq(ctx.drawn.mode, 'line');
        T.ok(ctx.drawn.options.atPointer);
        ctx.drawn.options.onComplete([[0, -3, 0], [0, -15, 0]]);
        dialog = latest(ctx);
        T.eq(field(dialog, 'Points').value, '0 -3, 0 -15');
        return button(dialog, 'Save');
      }).then(function () {
        T.eq(ctx.requests[1].body.boundary_conditions[0].points, [[0, -3], [0, -15]]);
        var id = App.PROJECT.boundary_conditions[0].id;
        App.state.selection = id;
        return App.BoundaryConditions.remove(id);
      }).then(function () {
        T.eq(ctx.requests[2].body.boundary_conditions, []);
        T.eq(App.state.selection, null);
        return App.BoundaryConditions.applyStandard();
      }).then(function () {
        T.ok(ctx.requests[3].body.boundary_conditions.length > 0);
      });
    });
  });

  test('a new condition switched to water pressure or seepage gets that kind of id and name', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.openRecord();
      var dialog = latest(ctx);
      change(field(dialog, 'Condition'), 'water_pressure');
      change(field(dialog, 'Where'), 'domain');
      field(dialog, 'Reference level').value = '-1';
      return button(dialog, 'Save').then(function () {
        var water = ctx.requests[0].body.boundary_conditions[0];
        T.eq([water.id, water.name], ['waterpressure_1', 'Water pressure 1']);
        App.BoundaryConditions.openRecord();
        dialog = latest(ctx);
        field(dialog, 'Name').value = 'Polder face';
        change(field(dialog, 'Condition'), 'seepage');
        change(field(dialog, 'Where'), 'face');
        return button(dialog, 'Save');
      }).then(function () {
        var seepage = ctx.requests[1].body.boundary_conditions[1];
        T.eq([seepage.id, seepage.name], ['seepage_1', 'Polder face'], 'a typed name is kept');
      });
    });
  });

  test('boundary drawing opens a water condition at the picked point', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.BoundaryConditions.draw('water_pressure', 'point');
      T.eq(ctx.drawn.mode, 'load');
      T.ok(ctx.drawn.options.atPointer);
      ctx.drawn.options.onComplete([[8, -10, 0]]);
      var dialog = latest(ctx);
      T.eq(field(dialog, 'Points').value, '8 -10');
      T.eq(field(dialog, 'Type').value, 'Uniform');
      return button(dialog, 'Save').then(function () {
        T.eq(ctx.requests[0].body.boundary_conditions[0].points, [[8, -10]]);
      });
    });
  });

  test('normal-load save refusal reloads the model and leaves the form open for retry', function () {
    return withEnvironment(project(), function (ctx) {
      App.NormalLoads.start();
      var dialog = latest(ctx);
      field(dialog, 'Pressure').value = '120';
      ctx.failure = new Error('Normal load refused');
      return button(dialog, 'Save').then(function () {
        T.eq(ctx.loaded, 1);
        T.eq(ctx.refreshed, 1);
        T.eq(dialog.closed, false);
        T.ok(/Normal load refused/.test(dialog.form.textContent));
        T.ok(ctx.logs.some(function (line) {
          return line[0] === 'err' && /Normal load refused/.test(line[1]);
        }));
        ctx.failure = null;
        return button(dialog, 'Save');
      }).then(function () {
        var saved = App.PROJECT.normal_loads[0];
        T.ok(dialog.closed);
        App.NormalLoads.edit(saved.id);
        T.eq(latest(ctx).options.title, 'Edit normal load');
        return App.NormalLoads.remove(saved.id);
      }).then(function () {
        T.eq(App.PROJECT.normal_loads, []);
      });
    });
  });

  ['Beams', 'Anchors', 'NormalLoads', 'Loads'].forEach(function (owner) {
    ['stored', 'reload', 'refresh'].forEach(function (failureAt) {
      test(owner + ': rollback preserves the original save refusal (' + failureAt + ')', function () {
        var initial = project();
        initial.beams = [{ id: 'pile', name: 'Pile', kind: 'beam', section: 'beamsection_1',
          points: [[12, 0], [12, -20]], active: true }];
        initial.beam_sections = App.Beams.sectionsFor(initial, initial.beams[0]);
        return withEnvironment(initial, function (ctx) {
          var record = owner === 'Beams' ? App.Beams.draft(initial)
            : owner === 'Anchors' ? App.Anchors.draft(initial)
            : owner === 'NormalLoads' ? App.NormalLoads.draft(initial)
            : App.Loads.draftPoint(initial, [5, 0]);
          if (owner === 'NormalLoads') record.pressure = 120;
          if (owner === 'Loads') record.components = [0, -20];
          var library = owner === 'Beams' ? App.Beams.sectionsFor(initial, record)
            : owner === 'Anchors' ? App.Anchors.sectionsFor(initial, record) : undefined;
          ctx.failure = new Error('Original structure refusal');
          var rollbackError = new Error('Rollback connection lost');
          App.Model.load = function () {
            ctx.loaded += 1;
            return failureAt === 'reload' ? Promise.reject(rollbackError) : Promise.resolve();
          };
          App.Viewport.refresh = function () {
            ctx.refreshed += 1;
            return failureAt === 'stored' ? Promise.resolve() : Promise.reject(rollbackError);
          };
          return T.rejects(function () { return App[owner].save(record, library); }).then(function (error) {
            T.eq(error, ctx.failure, 'the rollback failure does not hide the original refusal');
            T.eq(ctx.loaded, 1);
            T.eq(ctx.refreshed, failureAt === 'reload' ? 0 : 1);
            T.eq(ctx.applied, []);
            T.eq(ctx.selected, []);
            T.ok(ctx.logs.some(function (line) {
              return line[0] === 'err' && /Original structure refusal/.test(line[1]);
            }), 'a rejected write is explicitly reported');
            T.ok(!ctx.logs.some(function (line) { return line[0] === 'ok'; }));
          });
        });
      });
    });
  });

  test('the load form preserves a refused draft and retries it without a second selection', function () {
    return withEnvironment(project(), function (ctx) {
      App.Loads.open(App.Loads.draftPoint(App.PROJECT, [5, 0]));
      var dialog = latest(ctx);
      change(field(dialog, 'Name'), 'Crane point load');
      change(field(dialog, 'qy'), '-20');
      ctx.failure = new Error('Load save refused');
      button(dialog, 'Save');
      return drain().then(function () {
        T.eq(dialog.closed, false);
        T.eq(dialog.form.querySelector('.mesh-settings-message').textContent, 'Load save refused');
        T.eq(App.PROJECT.loads, []);
        T.eq(ctx.selected, []);
        T.eq(field(dialog, 'Name').value, 'Crane point load');
        ctx.failure = null;
        button(dialog, 'Save');
        return drain();
      }).then(function () {
        T.eq(dialog.closed, true);
        T.eq(App.PROJECT.loads.length, 1);
        T.eq(App.PROJECT.loads[0].name, 'Crane point load');
        T.eq(ctx.selected, [App.PROJECT.loads[0].id]);
        T.eq(ctx.requests.length, 2);
      });
    });
  });

  test('saving a normal load adds then replaces a copied record without dropping ordinary loads', function () {
    var initial = project();
    initial.loads = [App.Loads.draftFromPoints(initial, [[0, 0], [5, 0]])];
    return withEnvironment(initial, function (ctx) {
      var record = App.NormalLoads.draft(initial);
      record.pressure = 120;
      return App.NormalLoads.save(record).then(function (saved) {
        T.eq(saved, record);
        T.eq(ctx.requests[0].path, '/api/project/structures');
        T.eq(ctx.requests[0].body.loads, initial.loads);
        T.eq(App.NORMAL_LOADS.length, 1);
        T.eq(App.NORMAL_LOADS[0], record);
        T.ok(App.NORMAL_LOADS[0] !== record, 'the saved project does not alias the draft');
        T.eq(ctx.selected, [record.id]);
        record.pressure = 250;
        T.eq(App.NORMAL_LOADS[0].pressure, 120);
        return App.NormalLoads.save(record);
      }).then(function () {
        T.eq(App.NORMAL_LOADS.length, 1, 'editing replaces rather than duplicates');
        T.eq(App.NORMAL_LOADS[0].pressure, 250);
        T.eq(App.LOADS, initial.loads);
        T.eq(ctx.refreshed, 2);
      });
    });
  });

  test('anchor drafts reuse a stored tendon without duplicating or mutating the library', function () {
    var initial = project();
    initial.beams = [{ id: 'pile', name: 'Pile', kind: 'beam',
      points: [[12, 0], [12, -20]], active: true }];
    var first = App.Anchors.draft(initial);
    initial.anchor_sections = App.Anchors.sectionsFor(initial, first);
    var before = JSON.stringify(initial.anchor_sections);
    var next = App.Anchors.draft(initial), library = App.Anchors.sectionsFor(initial, next);
    T.eq(next.section, initial.anchor_sections[0].id);
    T.eq(library.length, 1);
    library[0].name = 'Draft-only tendon';
    T.eq(JSON.stringify(initial.anchor_sections), before);
  });

  test('soil volume Escape and Cancel discard edits without sending geometry', function () {
    return withEnvironment(project(3), function (ctx) {
      App.SoilVolumeDialog.open();
      var dialog = document.getElementById('soil-volume-dialog');
      change(dialog.querySelector('.soil-volume-row input'), '7');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      T.ok(document.getElementById('soil-volume-dialog'), 'other keys do not dismiss the form');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      T.eq(document.getElementById('soil-volume-dialog'), null);
      App.SoilVolumeDialog.open();
      realButton(document.getElementById('soil-volume-dialog'), 'Cancel').click();
      T.eq(document.getElementById('soil-volume-dialog'), null);
      T.eq(ctx.requests, []);
    });
  });

  test('removing all volume corners shows validation instead of crashing and adding corners recovers', function () {
    return withEnvironment(project(3), function (ctx) {
      App.SoilVolumeDialog.open();
      var dialog = document.getElementById('soil-volume-dialog');
      while (dialog.querySelectorAll('.soil-volume-row').length) {
        dialog.querySelector('.soil-volume-row button').click();
      }
      T.ok(/three corners/.test(dialog.querySelector('.soil-volume-summary').textContent));
      T.ok(realButton(dialog, 'Create').disabled);
      realButton(dialog, 'Add corner').click();
      var values = Array.prototype.map.call(dialog.querySelectorAll('.soil-volume-row input'),
        function (control) { return control.value; });
      T.eq(values, ['0', '0', '0']);
      realButton(dialog, 'Add corner').click();
      realButton(dialog, 'Add corner').click();
      var rows = dialog.querySelectorAll('.soil-volume-row');
      change(rows[1].querySelectorAll('input')[0], '4');
      change(rows[2].querySelectorAll('input')[1], '3');   // in x-y, across the z extrusion
      T.ok(!realButton(dialog, 'Create').disabled, 'a repaired polygon can be submitted');
      T.ok(/volume/.test(dialog.querySelector('.soil-volume-summary').textContent));
      T.eq(ctx.requests, [], 'validation never writes geometry');
    });
  });

  test('boundary roller aligns with a picked line and rejects a line with no normal', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.openRecord();
      var dialog = latest(ctx);
      change(field(dialog, 'Where'), 'line');
      field(dialog, 'Points').value = '0 -2, 0 -12';
      realButton(dialog.form, 'Roller').click();
      var boxes = field(dialog, 'Fixed').querySelectorAll('input');
      T.eq(Array.prototype.map.call(boxes, function (box) { return box.checked; }), [true, false, false]);
      field(dialog, 'Points').value = '0 0, 5 -5';
      realButton(dialog.form, 'Roller').click();
      T.ok(dialog.form.querySelector('.mesh-settings-message').textContent);
      T.eq(ctx.requests, []);
      field(dialog, 'Points').value = '0 -2, 0 -12';
      realButton(dialog.form, 'Roller').click();
      T.eq(dialog.form.querySelector('.mesh-settings-message').textContent, '');
      return button(dialog, 'Save').then(function () {
        T.eq(ctx.requests[0].body.boundary_conditions[0].fixed, [true, false, false]);
      });
    });
  });

  test('phreatic condition edits validate the polyline, report failed saves and preserve the original', function () {
    return withEnvironment(project(), function (ctx) {
      var record = App.BoundaryConditions.draftWaterPressure(App.PROJECT, 'domain', {
        fluid_pressure_type: 'Phreatic_Multi_Line',
        x_coordinates: [0, 50], y_coordinates: [-2, -4]
      });
      App.PROJECT.boundary_conditions = [record];
      App.BoundaryConditions.edit(record.id);
      var dialog = latest(ctx), before = JSON.stringify(record);
      T.eq(field(dialog, 'Phreatic line').value, '0 -2, 50 -4');
      T.ok(/\(0, -2\) -> \(50, -4\)/.test(App.BoundaryConditions.line(record)));
      field(dialog, 'Phreatic line').value = '0 -3';
      T.eq(button(dialog, 'Save'), null);
      T.ok(/two points/.test(dialog.form.querySelector('.mesh-settings-message').textContent));
      T.eq(ctx.requests, []);
      field(dialog, 'Phreatic line').value = '0 -3, 25 -4, 50 -6';
      field(dialog, 'Initial only').checked = true;
      ctx.failure = new Error('Phreatic save refused');
      return button(dialog, 'Save').then(function () {
        T.eq(dialog.closed, false);
        T.eq(JSON.stringify(record), before, 'failed form edits do not mutate the stored record');
        T.ok(/Phreatic save refused/.test(dialog.form.querySelector('.mesh-settings-message').textContent));
        ctx.failure = null;
        return button(dialog, 'Save');
      }).then(function () {
        var saved = ctx.requests[1].body.boundary_conditions[0];
        T.eq(saved.x_coordinates, [0, 25, 50]);
        T.eq(saved.y_coordinates, [-3, -4, -6]);
        T.eq(saved.is_fixed, false);
        T.eq(saved.id, record.id);
        T.ok(dialog.closed);
      });
    });
  });

  test('a phreatic line on a drawn line takes its points until one is typed', function () {
    // The lines the condition is drawn on: no soil is built here.
    var drawn = project();
    drawn.lines = [{ id: 'line_1', name: 'Line 1', points: [[50, -4], [25, -3], [0, -2]] },
                   { id: 'line_2', name: 'Line 2', points: [[0, -6], [50, -7]] }];
    return withEnvironment(drawn, function (ctx) {
      App.BoundaryConditions.draw('water_pressure', 'line');
      ctx.drawn.options.onComplete([[50, -4, 0], [25, -3, 0], [0, -2, 0]]);
      var dialog = latest(ctx);
      T.eq(field(dialog, 'Phreatic line').value, '', 'a new line has no phreatic line');
      change(field(dialog, 'Type'), 'Phreatic_Multi_Line');
      T.eq(field(dialog, 'Phreatic line').value, '0 -2, 25 -3, 50 -4',
           'filled in from the drawn points, x increasing');
      change(field(dialog, 'Points'), '0 -1, 50 -5');
      T.eq(field(dialog, 'Phreatic line').value, '0 -1, 50 -5', 'it follows the points');
      button(dialog, 'Pick on model…');
      ctx.drawn.options.onComplete([[0, -6, 0], [50, -7, 0]]);
      dialog = latest(ctx);
      T.eq(field(dialog, 'Type').value, 'Phreatic_Multi_Line', 'picking keeps the type');
      T.eq(field(dialog, 'Phreatic line').value, '0 -6, 50 -7', 'and follows the new line');
      field(dialog, 'Phreatic line').value = '0 -2, 50 -2';
      change(field(dialog, 'Points'), '0 -8, 50 -9');
      T.eq(field(dialog, 'Phreatic line').value, '0 -2, 50 -2', 'a typed line is kept');
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.boundary_conditions[0];
        T.eq(saved.points, [[0, -8], [50, -9]]);
        T.eq([saved.x_coordinates, saved.y_coordinates], [[0, 50], [-2, -2]]);
      });
    });
  });

  function aquiferProject() {
    var p = project();
    p.boundary_conditions = [
      App.BoundaryConditions.draftWaterPressure(p, 'domain', {
        id: 'pl', name: 'Phreatic', fluid_pressure_type: 'Phreatic_Multi_Line',
        x_coordinates: [0, 50], y_coordinates: [-1, -1] }),
      App.BoundaryConditions.draftWaterPressure(p, 'line', {
        id: 'head', name: 'Head', fluid_pressure_type: 'Head_Line',
        points: [[0, 1], [50, 3]], x_coordinates: [0, 50], y_coordinates: [1, 3] })];
    p.soil_water = { soil_L2: 'head' };
    return p;
  }

  test('each soil takes its water in the boundary conditions window', function () {
    return withEnvironment(aquiferProject(), function (ctx) {
      App.BoundaryConditions.open();
      var dialog = latest(ctx);
      var selects = dialog.form.querySelectorAll('select.bc-soil-water-choice');
      T.eq(selects.length, 2, 'a row for each soil');
      T.eq(selects[0].getAttribute('aria-label'), 'Water of Upper');
      T.eq([selects[0].value, selects[1].value], ['', 'head']);
      T.eq(Array.prototype.map.call(selects[0].options, function (o) { return o.value; }),
           ['', 'head', 'interpolate', 'dry']);
      change(selects[0], 'interpolate');
      return button(dialog, 'Save').then(function () {
        var body = ctx.requests[0].body;
        T.eq(body.soil_water, { soil_L1: 'interpolate', soil_L2: 'head' });
        T.eq(body.boundary_conditions.map(function (c) { return c.id; }), ['pl', 'head']);
      });
    });
  });

  test('a soil whose line the grid takes away takes the whole soil water', function () {
    return withEnvironment(aquiferProject(), function (ctx) {
      App.BoundaryConditions.open();
      var dialog = latest(ctx);
      realButton(dialog.form.querySelector('.bc-other'), 'Delete').click();
      return drain().then(function () {
        T.eq(ctx.requests[0].body.boundary_conditions.map(function (c) { return c.id; }),
             ['pl']);
        App.PROJECT.soil_water = {};
        App.BoundaryConditions.open();
        var again = latest(ctx);
        T.eq(again.form.querySelectorAll('select.bc-soil-water-choice')[1].value, '');
      });
    });
  });

  test('the record dialog refuses a second phreatic line, saying what to do', function () {
    return withEnvironment(aquiferProject(), function (ctx) {
      App.BoundaryConditions.openRecord(App.BoundaryConditions.find('head'));
      var dialog = latest(ctx);
      change(field(dialog, 'Type'), 'Phreatic_Multi_Line');
      field(dialog, 'Phreatic line').value = '0 -3, 50 -3';
      var result = button(dialog, 'Save');
      T.eq(result, null);
      T.eq(ctx.requests.length, 0);
      T.ok(/one phreatic line, Phreatic\. Switch Head off, or make it a head line/.test(
        dialog.form.querySelector('.mesh-settings-message').textContent));
    });
  });

  test('a head line drawn on a line takes its points, as a phreatic line does', function () {
    var drawn = project();
    drawn.lines = [{ id: 'line_1', name: 'Line 1', points: [[0, 0], [50, 2]] }];
    return withEnvironment(drawn, function (ctx) {
      App.BoundaryConditions.draw('water_pressure', 'line');
      ctx.drawn.options.onComplete([[50, 2, 0], [0, 0, 0]]);
      var dialog = latest(ctx);
      change(field(dialog, 'Type'), 'Head_Line');
      T.eq(field(dialog, 'Head line').value, '0 0, 50 2', 'its row says head line');
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.boundary_conditions[0];
        T.eq([saved.fluid_pressure_type, saved.x_coordinates, saved.y_coordinates],
             ['Head_Line', [0, 50], [0, 2]]);
      });
    });
  });

  test('boundary grid lists, edits and deletes a condition on an individually drawn point', function () {
    return withEnvironment(project(), function (ctx) {
      var record = App.BoundaryConditions.draftWaterPressure(App.PROJECT, 'point', {
        points: [[8, -4]], fluid_pressure_type: 'Uniform', value: -10
      });
      App.PROJECT.boundary_conditions = [record];
      App.BoundaryConditions.open();
      var dialog = latest(ctx);
      T.ok(dialog.form.querySelector('.bc-other').textContent.indexOf(record.name) >= 0);
      realButton(dialog.form.querySelector('.bc-other'), 'Edit\u2026').click();
      T.ok(dialog.closed);
      T.eq(field(latest(ctx), 'Points').value, '8 -4');
      App.BoundaryConditions.open();
      dialog = latest(ctx);
      realButton(dialog.form.querySelector('.bc-other'), 'Delete').click();
      return drain().then(function () {
        T.ok(dialog.closed);
        T.eq(ctx.requests[0].body.boundary_conditions, []);
      });
    });
  });

  test('boundary grid applies standard supports, clears them, and saves changed water', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.open();
      var dialog = latest(ctx);
      button(dialog, 'Standard conditions');
      var supports = dialog.form.querySelectorAll('.bc-support');
      T.ok(Array.prototype.some.call(supports, function (control) { return control.value === 'fixed'; }));
      button(dialog, 'Clear');
      supports.forEach(function (control) { T.eq(control.value, 'free'); });
      var water = dialog.form.querySelector('.bc-water');
      change(water, 'Uniform');
      var number = dialog.form.querySelector('.bc-number');
      T.eq(number.disabled, false);
      number.value = '-125';
      ctx.failure = new Error('Boundary grid refused');
      return button(dialog, 'Save').then(function () {
        T.eq(dialog.closed, false);
        T.ok(/Boundary grid refused/.test(dialog.form.textContent));
        ctx.failure = null;
        return button(dialog, 'Save');
      }).then(function () {
        T.ok(dialog.closed);
        var sent = ctx.requests[1].body;
        T.ok(sent.boundary_conditions.some(function (record) { return record.value === -125; }));
        App.BoundaryConditions.open();
        dialog = latest(ctx);
        dialog.form.querySelector('.bc-grid button').click();
        T.ok(dialog.closed);
        T.eq(latest(ctx).options.title, 'Edit boundary condition');
        App.BoundaryConditions.open();
        dialog = latest(ctx);
        button(dialog, 'Add condition\u2026');
        T.ok(dialog.closed);
        T.eq(latest(ctx).options.title, 'Create boundary condition');
      });
    });
  });

  /* A support on the bottom, a hydrostatic pressure on the left face with no level of
     its own (the project has no water level), and one condition of each group on a
     line: the grid of either window used to send them all back. */
  function mixedConditions() {
    var p = project();
    var BC = App.BoundaryConditions;
    var support = BC.draftDisplacement(p, 'face', { face: 'bottom', fixed: [true, true, true] });
    p.boundary_conditions = [support];
    var water = BC.draftWaterPressure(p, 'face', { face: 'left',
                                                   fluid_pressure_type: 'Hydrostatic',
                                                   reference_coordinate: -2 });
    water.reference_coordinate = null;
    p.boundary_conditions.push(water);
    p.boundary_conditions.push(BC.draftDisplacement(p, 'line', { points: [[10, 0], [10, -5]] }));
    p.boundary_conditions.push(BC.draftSeepage(p, 'line', { points: [[50, 0], [50, -5]] }));
    return p;
  }

  function headings(dialog) {
    return Array.prototype.map.call(dialog.form.querySelectorAll('.bc-grid th'),
                                    function (th) { return th.textContent; });
  }

  function values(select) {
    return Array.prototype.map.call(select.options, function (o) { return o.value; });
  }

  function cells(tr, count) {
    return Array.prototype.slice.call(tr.querySelectorAll('td'), 0, count)
      .map(function (td) { return td.textContent; });
  }

  /* mixedConditions, with a roller on the left face, a support on the front face (kept
     for the solid model) and one on a sloping line that holds y only. */
  function supportConditions() {
    var p = mixedConditions();
    var BC = App.BoundaryConditions;
    p.boundary_conditions.push(BC.draftDisplacement(p, 'face', { face: 'left',
                                                                 fixed: [true, false, false] }));
    p.boundary_conditions.push(BC.draftDisplacement(p, 'face', { face: 'front',
                                                                 fixed: [false, false, true] }));
    p.boundary_conditions.push(BC.draftDisplacement(p, 'line', {
      points: [[0, 0], [5, -5]], fixed: [false, true, false] }));
    return p;
  }

  test('the mechanical window is a table of the supports the model has', function () {
    return withEnvironment(supportConditions(), function (ctx) {
      var before = JSON.parse(JSON.stringify(App.PROJECT.boundary_conditions));
      App.BoundaryConditions.open('mechanical');
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Mechanical boundary conditions');
      T.eq(headings(dialog), ['Name', 'Where', 'Support', 'Fixed in', 'Active', '']);
      T.eq(dialog.form.querySelectorAll('select').length, 0, 'no face rows to fill in');
      var rows = dialog.form.querySelectorAll('.bc-grid tr');
      T.eq(Array.prototype.slice.call(rows, 1).map(function (tr) { return cells(tr, 4); }), [
        [before[0].name, 'Bottom face', 'Fixed', 'x, y'],
        [before[2].name, 'Line (10, 0) → (10, -5)', 'Fixed', 'x, y'],
        [before[4].name, 'Left face', 'Roller', 'x'],
        [before[6].name, 'Line (0, 0) → (5, -5)', 'Custom', 'y']
      ], 'no water condition, no front support; z is not held in a 2D section');
      T.ok(dialog.form.textContent.indexOf('kept for the solid model') >= 0,
           'a note says where the front support went');
      T.eq(dialog.options.buttons.map(function (b) { return b.label; }),
           ['Standard conditions', 'Add condition…', 'Close']);
      realButton(rows[3], 'Edit…').click();
      T.ok(dialog.closed);
      T.eq(field(latest(ctx), 'Name').value, before[4].name);
      App.BoundaryConditions.open('mechanical');
      button(latest(ctx), 'Add condition…');
      var condition = field(latest(ctx), 'Condition');
      T.eq(values(condition), ['displacement']);
      T.ok(condition.disabled);
      App.BoundaryConditions.open('mechanical');
      dialog = latest(ctx);
      return Promise.resolve(button(dialog, 'Standard conditions')).then(function () {
        T.ok(dialog.closed);
        var sent = ctx.requests[0].body.boundary_conditions;
        T.ok(sent.some(function (r) { return r.id === before[1].id; }), 'the water stays');
        T.eq(latest(ctx).options.title, 'Mechanical boundary conditions',
             'the window opens again on the standard supports');
        T.ok(latest(ctx).form.textContent.indexOf('Roller') >= 0);
      });
    });
  });

  test('the mechanical table names each support in 3D by the components it holds', function () {
    var p = project(3);
    var BC = App.BoundaryConditions;
    p.boundary_conditions = [
      BC.draftDisplacement(p, 'face', { face: 'bottom', fixed: [true, true, false] })];
    p.boundary_conditions.push(BC.draftDisplacement(p, 'face', { face: 'front',
                                                                 fixed: [false, false, true] }));
    p.boundary_conditions.push(BC.draftDisplacement(p, 'part', { part: 'soil_L1' }));
    T.eq(BC.mechanicalRows(p).map(function (row) { return [row.where, row.support, row.fixed]; }), [
      ['Bottom face', 'Custom', 'x, y'],
      ['Front face', 'Roller', 'z'],
      ['Part soil_L1', 'Fixed', 'x, y, z']
    ]);
  });

  test('the mechanical window of a model with no supports says how to add them', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.open('mechanical');
      var dialog = latest(ctx);
      T.eq(dialog.form.querySelectorAll('.bc-grid').length, 0);
      T.ok(/no supports yet/.test(dialog.form.textContent));
    });
  });

  test('the flow window is a table of the flow conditions the model has', function () {
    return withEnvironment(mixedConditions(), function (ctx) {
      var before = JSON.parse(JSON.stringify(App.PROJECT.boundary_conditions));
      App.BoundaryConditions.open('flow');
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Flow boundary conditions');
      T.eq(headings(dialog), ['Name', 'Condition', 'Where', 'Type', 'Level / value',
                              'Tension cut-off', 'Initial only', 'Active', '']);
      T.eq(dialog.form.querySelectorAll('select').length, 0, 'no face rows to fill in');
      var rows = dialog.form.querySelectorAll('.bc-grid tr');
      T.eq(rows.length, 3, 'a heading and the two flow conditions; no support');
      function cells(tr) {
        return Array.prototype.slice.call(tr.querySelectorAll('td'), 0, 7)
          .map(function (td) { return td.textContent; });
      }
      T.eq(cells(rows[1]), [before[1].name, 'Water pressure', 'Left face', 'Hydrostatic',
                            'the water level', '0 Pa', 'No']);
      T.eq(cells(rows[2]), [before[3].name, 'Seepage face', 'Line (50, 0) → (50, -5)',
                            '—', '—', '—', '—']);
      T.eq(dialog.options.buttons.map(function (b) { return b.label; }),
           ['Add condition…', 'Close']);
      var active = rows[2].querySelector('.bc-active');
      T.ok(active.checked);
      active.checked = false;
      active.dispatchEvent(new Event('change', { bubbles: true }));
      return drain().then(function () {
        var sent = ctx.requests[0].body.boundary_conditions;
        T.eq(sent[3].active, false, 'the check box switches the condition off');
        T.eq(sent.slice(0, 3), before.slice(0, 3), 'and leaves the others');
        realButton(rows[1], 'Edit…').click();
        T.ok(dialog.closed);
        T.eq(latest(ctx).options.title, 'Edit boundary condition');
        T.eq(field(latest(ctx), 'Name').value, before[1].name);
        App.BoundaryConditions.open('flow');
        dialog = latest(ctx);
        realButton(dialog.form.querySelectorAll('.bc-grid tr')[1], 'Delete').click();
        return drain();
      }).then(function () {
        var sent = ctx.requests[ctx.requests.length - 1].body.boundary_conditions;
        T.eq(sent.map(function (r) { return r.id; }), [before[0].id, before[2].id, before[3].id]);
        button(latest(ctx), 'Add condition…');
        T.eq(values(field(latest(ctx), 'Condition')),
             ['water_pressure', 'seepage', 'flux', 'impermeable']);
      });
    });
  });

  test('the flow table says each kind of water pressure in words and units', function () {
    var p = project();
    p.water = { y: -1 };
    var BC = App.BoundaryConditions;
    p.boundary_conditions = [
      BC.draftWaterPressure(p, 'domain', { reference_coordinate: -1.5,
                                           pressure_tension_cut_off: 100000 })];
    p.boundary_conditions.push(BC.draftWaterPressure(p, 'point', {
      points: [[8, -4]], fluid_pressure_type: 'Uniform', value: -125, is_fixed: false }));
    p.boundary_conditions.push(BC.draftWaterPressure(p, 'part', {
      part: 'soil_L1', fluid_pressure_type: 'Phreatic_Multi_Line',
      x_coordinates: [0, 50], y_coordinates: [-2, -4] }));
    p.boundary_conditions.push(BC.draftSeepage(p, 'face', { face: 'front' }));
    var rows = BC.flowRows(p).map(function (row) {
      return [row.where, row.type, row.value, row.cutoff, row.initial];
    });
    T.eq(rows, [
      ['Whole soil', 'Hydrostatic', 'y = -1.5 m', '100000 Pa', 'No'],
      ['Point (8, -4)', 'Uniform', '-125 Pa', '—', 'Yes'],
      ['Part soil_L1', 'Phreatic line', '(0, -2) → (50, -4)', '0 Pa', 'No'],
      ['Front face (solid model only)', '—', '—', '—', '—']
    ]);
  });

  test('the flow window of a model with no flow conditions says how to add one', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.open('flow');
      var dialog = latest(ctx);
      T.eq(dialog.form.querySelectorAll('.bc-grid').length, 0);
      T.ok(/no flow conditions yet/.test(dialog.form.textContent));
    });
  });

  test('a new flow condition offers each flow kind, on the whole soil', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.openRecord(null, 'flow');
      var dialog = latest(ctx);
      var condition = field(dialog, 'Condition');
      T.eq(values(condition), ['water_pressure', 'seepage', 'flux', 'impermeable']);
      T.eq(condition.disabled, false);
      T.eq(field(dialog, 'Where').value, 'domain');
      T.eq(field(dialog, 'Name').value, 'Water pressure 1');
      change(field(dialog, 'Type'), 'Hydrostatic');
      field(dialog, 'Reference level').value = '-1.5';
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.boundary_conditions[0];
        T.eq([saved.kind, saved.on, saved.fluid_pressure_type, saved.reference_coordinate],
             ['water_pressure', 'domain', 'Hydrostatic', -1.5]);
        App.BoundaryConditions.edit(saved.id);
        T.eq(values(field(latest(ctx), 'Condition')),
             ['water_pressure', 'seepage', 'flux', 'impermeable'],
             'a water condition is edited among the flow kinds');
      });
    });
  });

  /* ── The Flow conditions rail's tools, and the water of a stage ───────── */

  test('the first water line drawn is the phreatic line, the next a head line', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.drawWaterLine();
      T.eq(ctx.drawn.mode, 'line');
      return ctx.drawn.options.onComplete([[50, -2, 0], [0, -1, 0]]).then(function () {
        var first = ctx.requests[0].body.boundary_conditions[0];
        T.eq([first.fluid_pressure_type, first.on, first.x_coordinates],
             ['Phreatic_Multi_Line', 'domain', [0, 50]]);
        App.BoundaryConditions.drawWaterLine();
        return ctx.drawn.options.onComplete([[0, 1, 0], [50, 3, 0]]);
      }).then(function () {
        var lines = ctx.requests[1].body.boundary_conditions;
        T.eq(lines.map(function (c) { return c.fluid_pressure_type; }),
             ['Phreatic_Multi_Line', 'Head_Line']);
      });
    });
  });

  test('a flow boundary line becomes the condition chosen for it', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.openFlowBoundary('line', [[50, 0], [50, -10]]);
      var dialog = latest(ctx);
      var condition = field(dialog, 'Condition');
      T.eq(values(condition), ['seepage', 'flux', 'impermeable', 'Hydrostatic', 'Uniform']);
      change(condition, 'flux');
      field(dialog, 'Flux').value = '0.000002';
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.boundary_conditions[0];
        T.eq([saved.kind, saved.on, saved.points, saved.value],
             ['flux', 'line', [[50, 0], [50, -10]], 2e-6]);
      });
    });
  });

  test('a flow boundary point is a water pressure there', function () {
    return withEnvironment(project(), function (ctx) {
      App.BoundaryConditions.openFlowBoundary('point', [[50, -4]]);
      var dialog = latest(ctx);
      T.eq(values(field(dialog, 'Condition')), ['Hydrostatic', 'Uniform']);
      field(dialog, 'Level').value = '-3';
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.boundary_conditions[0];
        T.eq([saved.on, saved.fluid_pressure_type, saved.reference_coordinate],
             ['point', 'Hydrostatic', -3]);
      });
    });
  });

  test('any water line is made the phreatic line, the others head lines', function () {
    return withEnvironment(aquiferProject(), function (ctx) {
      return App.BoundaryConditions.makePhreatic('head').then(function () {
        T.eq(ctx.requests[0].body.boundary_conditions.map(function (c) {
          return [c.id, c.fluid_pressure_type];
        }), [['pl', 'Head_Line'], ['head', 'Phreatic_Multi_Line']]);
      });
    });
  });

  /* The two layers of `project()` as the build sends their sections. */
  function layerSections() {
    function rect(key, y0, y1) {
      return { key: key, positions: [0, y0, 0, 50, y0, 0, 50, y1, 0, 0, y1, 0],
               indices: [0, 1, 2, 0, 2, 3] };
    }
    return [rect('soil_L1', -10, 0), rect('soil_L2', -25, -10)];
  }

  test('a flow boundary is drawn with each point moved onto the soil\'s boundary', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.BoundaryConditions.drawFlowBoundary();
      T.eq(ctx.drawn.mode, 'line');
      T.eq(ctx.drawn.options.minPoints, 1, 'one point is enough');
      var snap = ctx.drawn.options.snapPoint;
      T.eq(snap([49.5, -4]), [50, -4], 'near the right side: onto it');
      T.eq(snap([25, -4]), [25, 0], 'in the middle of the soil: onto the nearest line');
      T.eq(snap([25, -8]), [25, -10], 'or onto the line between the two layers');
      T.eq(snap([49.5, -4.3], 1), [50, -4], 'with snapping on: on to the grid along it');
      T.eq(snap([49, -9.6], 3), [50, -10], 'or to where the two layers meet on it');
      ctx.drawn.options.onComplete([[50, 0, 0], [50, -6, 0]]);
      T.eq(values(field(latest(ctx), 'Condition'))[0], 'seepage', 'two points: a line');
      App.BoundaryConditions.drawFlowBoundary();
      ctx.drawn.options.onComplete([[50, -3, 0]]);
      T.eq(values(field(latest(ctx), 'Condition')), ['Hydrostatic', 'Uniform'],
           'one point: a condition at that point');
      App.BoundaryConditions.drawFlowBoundary();
      ctx.drawn.options.onComplete([[50, -3, 0], [50, -3, 0]]);
      T.eq(values(field(latest(ctx), 'Condition')), ['Hydrostatic', 'Uniform'],
           'two clicks on one spot: still a point');
    });
  });

  /* ── Loads and supports drawn on the lines of the model ─────────────── */

  test('a point load is drawn on a line of the model, a sheet pile among them', function () {
    var withPile = project();
    withPile.beams = [{ id: 'pile_1', name: 'Pile 1', kind: 'beam',
                        points: [[20, 3], [20, -15]] }];
    return withEnvironment(withPile, function (ctx) {
      App.Viewport.builtSections = layerSections;
      T.eq(App.Loads.draw('point'), true);
      T.eq(ctx.drawn.mode, 'load');
      T.ok(ctx.drawn.options.pointLoad);
      var snap = ctx.drawn.options.snapPoint;
      T.eq(snap([30, -3]), [30, 0], 'primary: onto the nearest line, the ground');
      T.eq(snap([30, -8]), [30, -10], 'or the line between the two layers');
      T.eq(snap([20.4, 2]), [20, 2], 'or the sheet pile standing above the ground');
      T.eq(snap([30.3, -3], 1), [30, 0], 'secondary: on along the line to the grid');
      T.eq(snap([49.4, -0.3], 3), [50, 0], 'or to a corner within the snapping distance');
      T.eq(snap([48.7, -0.3], 2), [48, 0], 'whichever of them is nearest');
      ctx.drawn.options.onComplete([[20, 2, 0]]);
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Create point load');
      T.eq([field(dialog, 'x').value, field(dialog, 'y').value], ['20', '2']);
    });
  });

  test('a line load is drawn on a straight line, its second end on along the line of its first', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.Loads.draw('line');
      T.eq(ctx.drawn.mode, 'load');
      T.eq(ctx.drawn.options.count, 2);
      var snap = ctx.drawn.options.snapPoint;
      T.eq(snap([10, -3]), [10, 0], 'the first end: onto the nearest line');
      T.eq(snap([30, -8]), [30, -10], 'with nothing placed, the layer boundary is nearest');
      T.eq(snap([30, -8], null, [[10, 0, 0]]), [30, 0],
           'but the second end stays on the line the first is on');
      T.eq(snap([49.6, -8], null, [[10, 0, 0]]), [49.6, 0],
           'not on the side of the model, which turns away from it');
      ctx.drawn.options.onComplete([[30, -10, 0], [10, -10, 0]]);
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Create line load');
      T.eq([field(dialog, 'x min').value, field(dialog, 'x max').value, field(dialog, 'y').value,
            field(dialog, 'y at x max').value],
           ['10', '30', '-10', '-10'], 'on the layer boundary, at its height');
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.loads[0];
        T.eq([saved.kind, saved.x0, saved.x1, saved.y, saved.y1],
             ['line', 10, 30, -10, null], 'level: no y1');
      });
    });
  });

  test('a line load is drawn up a sloping line, from its left end to its right', function () {
    var sloped = project();
    sloped.lines = [{ id: 'slope', name: 'Slope', points: [[10, -2], [30, -6]] }];
    return withEnvironment(sloped, function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.Loads.draw('line');
      var snap = ctx.drawn.options.snapPoint;
      T.eq(snap([28, -1]), [28, 0], 'the first end: the ground is nearest');
      T.eq(snap([28, -1], null, [[15, -3, 0]]), [27.115385, -5.423077],
           'the second: on along the slope the first is on');
      ctx.drawn.options.onComplete([[25, -5, 0], [15, -3, 0]]);
      var dialog = latest(ctx);
      T.eq([field(dialog, 'x min').value, field(dialog, 'x max').value, field(dialog, 'y').value,
            field(dialog, 'y at x max').value], ['15', '25', '-3', '-5'],
           'drawn right to left: each end keeps its height');
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.loads[0];
        T.eq([saved.x0, saved.y, saved.x1, saved.y1], [15, -3, 25, -5]);
      });
    });
  });

  test('a line load typed right to left in its window keeps the height of each end', function () {
    return withEnvironment(project(), function (ctx) {
      App.Loads.start('line');
      var dialog = latest(ctx);
      change(field(dialog, 'x min'), '30');
      change(field(dialog, 'x max'), '10');
      change(field(dialog, 'y'), '-1');
      change(field(dialog, 'y at x max'), '-4');
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.loads[0];
        T.eq([saved.x0, saved.y, saved.x1, saved.y1], [10, -4, 30, -1]);
      });
    });
  });

  test('a line load down a vertical line, or off its line, is refused in the log', function () {
    var gapped = project();
    gapped.lines = [{ id: 'line_1', name: 'Line 1', points: [[0, -5], [10, -5]] },
                    { id: 'line_2', name: 'Line 2', points: [[20, -5], [30, -5]] }];
    return withEnvironment(gapped, function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.Loads.draw('line');
      var dialogs = ctx.dialogs.length;
      ctx.drawn.options.onComplete([[0, -2, 0], [0, -6, 0]]);
      T.ok(/vertical/.test(ctx.logs[ctx.logs.length - 1][1]), 'the side of the model');
      ctx.drawn.options.onComplete([[10, 0, 0], [0, -5, 0]]);
      T.ok(/there is none/.test(ctx.logs[ctx.logs.length - 1][1]), 'across the soil');
      ctx.drawn.options.onComplete([[5, -5, 0], [25, -5, 0]]);
      T.ok(/there is none/.test(ctx.logs[ctx.logs.length - 1][1]),
           'no line between the two lines it was drawn on');
      T.eq(ctx.dialogs.length, dialogs, 'no window for either');
      ctx.drawn.options.onComplete([[2, -5, 0], [8, -5, 0]]);
      T.eq([field(latest(ctx), 'x min').value, field(latest(ctx), 'x max').value,
            field(latest(ctx), 'y').value], ['2', '8', '-5'], 'along a drawn line');
    });
  });

  test('a load is not drawn on a model with no line, and its window stays open', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = function () { return null; };
      T.eq(App.Loads.draw('line'), false);
      T.eq(ctx.drawn, null);
      T.ok(/no line to draw a load on/.test(ctx.logs[ctx.logs.length - 1][1]));
      App.Loads.start('line');
      button(latest(ctx), 'Pick on model…');
      T.eq(latest(ctx).closed, false, 'nothing to draw on: the window is still there');
      App.NormalLoads.start();
      button(latest(ctx), 'Pick on model…');
      T.eq(latest(ctx).closed, false);
      T.ok(/no line to draw a normal load on/.test(ctx.logs[ctx.logs.length - 1][1]));
    });
  });

  test('picking a load again keeps its name and its force', function () {
    var loaded = project();
    loaded.loads = [{ id: 'load_7', name: 'Surcharge', kind: 'line', x0: 5, x1: 10, y: 0,
                      thickness: 0.15, components: [1, -5], distribution: 'Uniform',
                      active: true }];
    return withEnvironment(loaded, function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.Loads.edit('load_7');
      button(latest(ctx), 'Pick on model…');
      ctx.drawn.options.onComplete([[20, 0, 0], [40, 0, 0]]);
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Edit line load');
      T.eq([field(dialog, 'Name').value, field(dialog, 'qx').value, field(dialog, 'qy').value,
            field(dialog, 'x min').value, field(dialog, 'x max').value],
           ['Surcharge', '1', '-5', '20', '40']);
    });
  });

  test('a normal load is drawn along the lines of the model, never across the soil', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      T.eq(App.NormalLoads.draw(), true);
      T.eq(ctx.drawn.mode, 'line');
      var snap = ctx.drawn.options.snapPoint;
      T.eq(snap([0.4, -6]), [0, -6], 'onto the side of the model');
      T.eq(snap([0.4, -6.4], 1), [0, -6], 'and on along it to the grid');
      ctx.drawn.options.onComplete([[25, 0, 0], [25, -10, 0]]);
      T.ok(/cuts across the soil/.test(ctx.logs[ctx.logs.length - 1][1]));
      ctx.drawn.options.onComplete([[50, 0, 0], [50, -10, 0], [30, -10, 0], [30, -10, 0]]);
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Create normal load');
      T.eq(pointRows(dialog), [['50', '0'], ['50', '-10'], ['30', '-10']],
           'down the right side and along the layer boundary; a double click is one point');
    });
  });

  test('a support is drawn on the lines of the model and on a sheet pile', function () {
    var withPile = project();
    withPile.beams = [{ id: 'pile_1', name: 'Pile 1', kind: 'beam',
                        points: [[20, 0], [20, -15]] }];
    return withEnvironment(withPile, function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.BoundaryConditions.draw('displacement', 'point');
      T.eq(ctx.drawn.options.snapPoint([20.4, -3]), [20, -3], 'a support holds a pile');
      App.BoundaryConditions.draw('water_pressure', 'point');
      T.eq(ctx.drawn.options.snapPoint([20.4, -3]), [20.4, 0],
           'a water pressure is on the soil\'s lines, not on a pile');
      App.BoundaryConditions.draw('displacement', 'line');
      var dialogs = ctx.dialogs.length;
      ctx.drawn.options.onComplete([[10, 0, 0], [10, -10, 0]]);
      T.eq(ctx.dialogs.length, dialogs);
      T.ok(/cuts across the soil/.test(ctx.logs[ctx.logs.length - 1][1]));
      ctx.drawn.options.onComplete([[0, -25, 0], [50, -25, 0]]);
      T.eq(field(latest(ctx), 'Points').value, '0 -25, 50 -25');
    });
  });

  test('a support is not drawn on a model with no line, and its window stays open', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = function () { return null; };
      App.BoundaryConditions.draw('displacement', 'line');
      T.eq(ctx.drawn, null);
      T.ok(/no line to draw a boundary condition on/.test(ctx.logs[ctx.logs.length - 1][1]));
      App.BoundaryConditions.openRecord();
      var dialog = latest(ctx);
      change(field(dialog, 'Where'), 'line');
      button(dialog, 'Pick on model…');
      T.eq(dialog.closed, false);
      T.eq(ctx.drawn, null);
      T.ok(/no line to draw/.test(dialog.form.textContent));
    });
  });

  test('a flow boundary is not drawn on a model with no soil built', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = function () { return null; };
      App.BoundaryConditions.drawFlowBoundary();
      T.eq(ctx.drawn, null);
      T.ok(ctx.logs.some(function (log) {
        return log[0] === 'err' && /no soil to draw/.test(log[1]);
      }));
    });
  });

  test('a flow boundary line inside the soil is a flux, a screen or a pressure', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      var inner = ['flux', 'impermeable', 'Hydrostatic', 'Uniform'];
      App.BoundaryConditions.openFlowBoundary('line', [[0, -10], [50, -10]]);
      T.eq(values(field(latest(ctx), 'Condition')), inner,
           'the line between the two layers: no seepage face there');
      App.BoundaryConditions.openFlowBoundary('line', [[10, -4], [40, -4]]);
      T.eq(values(field(latest(ctx), 'Condition')), inner,
           'a line straight across a soil: the same');
      App.BoundaryConditions.openFlowBoundary('line', [[50, 0], [50, -25]]);
      T.eq(values(field(latest(ctx), 'Condition')),
           ['seepage', 'flux', 'impermeable', 'Hydrostatic', 'Uniform'],
           'the right side: any of them');
    });
  });

  test('a flow boundary line saved as impermeable is an impermeable line', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.BoundaryConditions.openFlowBoundary('line', [[25, 0], [25, -15]]);
      var dialog = latest(ctx);
      change(field(dialog, 'Condition'), 'impermeable');
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.boundary_conditions.filter(function (c) {
          return c.kind === 'impermeable';
        });
        T.eq(saved.length, 1);
        T.eq([saved[0].on, saved[0].points], ['line', [[25, 0], [25, -15]]]);
      });
    });
  });

  test('a flow boundary and a water line are drawn in the 2D section only', function () {
    return withEnvironment(project(3), function (ctx) {
      App.BoundaryConditions.drawFlowBoundary();
      App.BoundaryConditions.drawWaterLine();
      App.BoundaryConditions.pickSoilPressure();
      T.eq(ctx.drawn, null);
      T.ok(ctx.logs.some(function (log) { return /switch to 2D/.test(log[1]); }));
    });
  });

  test('a soil picked on the model gets a uniform pressure of its own', function () {
    return withEnvironment(project(), function (ctx) {
      App.Viewport.builtSections = layerSections;
      App.BoundaryConditions.pickSoilPressure();
      ctx.drawn.options.onComplete([[25, -40, 0]]);
      T.ok(ctx.logs.some(function (log) { return log[0] === 'err'; }), 'no soil there');
      ctx.drawn.options.onComplete([[25, -15, 0]]);
      var dialog = latest(ctx);
      T.eq(field(dialog, 'Part').value, 'soil_L2');
      T.eq(field(dialog, 'Type').value, 'Uniform');
      // The soil and the type are known: only the name, value, Initial only and Active.
      var shown = Array.prototype.filter.call(
        dialog.form.querySelectorAll('label.mesh-setting-label'),
        function (label) { return label.style.display !== 'none' && label.textContent; }
      ).map(function (label) { return label.textContent; });
      T.eq(shown, ['Name', 'Value', 'Initial only', 'Active']);
      T.ok(!dialog.options.buttons.some(function (item) {
        return item.label === 'Pick on model…';
      }), 'the soil is already picked');
      field(dialog, 'Value').value = '-20000';
      return button(dialog, 'Save').then(function () {
        var saved = ctx.requests[0].body.boundary_conditions[0];
        T.eq([saved.on, saved.part, saved.fluid_pressure_type, saved.value],
             ['part', 'soil_L2', 'Uniform', -20000]);
        App.BoundaryConditions.openSoilPressure('soil_L2');
        T.eq(field(latest(ctx), 'Name').value, saved.name, 'the soil\'s own pressure again');
      });
    });
  });

  test('a stage names its phreatic line, and gives a soil its water', function () {
    var p = aquiferProject();
    p.stageable_parts = ['soil_L1', 'soil_L2', 'pl', 'head'];
    p.stages = [{ id: 's1', name: 'First', parent: null },
                { id: 's2', name: 'Second', parent: 's1' }];
    return withEnvironment(p, function (ctx) {
      return App.BoundaryConditions.setStagePhreatic('s2', 'head').then(function () {
        T.eq(ctx.requests[0].body.stages[1].phreatic_line, 'head');
        return App.BoundaryConditions.setStageSoilWater('s2', 'soil_L1', 'dry');
      }).then(function () {
        T.eq(ctx.requests[1].body.stages[1].soil_water, { soil_L1: 'dry' });
        return App.BoundaryConditions.setStageSoilWater('s2', 'soil_L1', null);
      }).then(function () {
        T.eq(ctx.requests[2].body.stages[1].soil_water, {});
        return App.BoundaryConditions.setStagePhreatic('s2', null);
      }).then(function () {
        T.eq(ctx.requests[3].body.stages[1].phreatic_line, null);
        return App.BoundaryConditions.setSoilWater('soil_L1', 'dry');
      }).then(function () {
        T.eq(ctx.requests[4].body.soil_water, { soil_L2: 'head', soil_L1: 'dry' });
      });
    });
  });

  test('a condition\'s values in a stage are the stage\'s own', function () {
    var p = project();
    p.boundary_conditions = [App.BoundaryConditions.draftWaterPressure(p, 'part', {
      id: 'clay', name: 'Clay', part: 'soil_L2', fluid_pressure_type: 'Uniform', value: -10 })];
    p.stageable_parts = ['soil_L1', 'soil_L2', 'clay'];
    p.stages = [{ id: 's1', name: 'First', parent: null },
                { id: 's2', name: 'Second', parent: 's1' }];
    return withEnvironment(p, function (ctx) {
      App.BoundaryConditions.openRecord(App.PROJECT.boundary_conditions[0], 'flow', 's2');
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Clay in Second');
      T.eq(field(dialog, 'Where').disabled, true, 'a stage changes values, not where');
      field(dialog, 'Value').value = '-25';
      return button(dialog, 'Save').then(function () {
        var sent = ctx.requests[0];
        T.eq(sent.path, '/api/project/stages');
        T.eq(sent.body.stages[1].condition_values, { clay: { value: -25 } });
        T.eq(sent.body.stages[0].condition_values || {}, {});
      });
    });
  });

  function stagedLoads() {
    var p = project();
    p.loads = [{ id: 'surcharge', name: 'Surcharge', kind: 'line', x0: 5, x1: 10, y: 0,
                 thickness: 0.15, components: [0, -10], distribution: 'Uniform',
                 active: true }];
    p.normal_loads = [{ id: 'push', name: 'Push', kind: 'normal',
                        points: [[15, 0], [20, 0]], fluid_pressure_type: 'Uniform',
                        pressure: 5, active: true }];
    p.boundary_conditions = [App.BoundaryConditions.draftDisplacement(p, 'face', {
      id: 'roller_left', name: 'Left', face: 'left', fixed: [true, false, false] })];
    p.stageable_parts = ['soil_L1', 'soil_L2', 'surcharge', 'push', 'roller_left'];
    p.stages = [{ id: 's1', name: 'First', parent: null },
                { id: 's2', name: 'Second', parent: 's1' },
                { id: 's3', name: 'Third', parent: 's2' }];
    return p;
  }

  test("a load's force in a stage is the stage's own, and the stage after keeps its own",
       function () {
    return withEnvironment(stagedLoads(), function (ctx) {
      App.Loads.editInStage('surcharge', 's2');
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Surcharge in Second');
      T.eq(field(dialog, 'x min').disabled, true, 'a stage changes the force, not where');
      T.eq(field(dialog, 'Name').disabled, true);
      T.eq(field(dialog, 'qy').disabled, false);
      T.eq(field(dialog, 'qy').value, '-10', 'the force of the stage before');
      field(dialog, 'qy').value = '-25';
      return button(dialog, 'Save').then(function () {
        var sent = ctx.requests[0];
        T.eq(sent.path, '/api/project/stages');
        T.eq(sent.body.stages[1].condition_values, { surcharge: { components: [0, -25] } });
        T.eq(sent.body.stages[2].condition_values,
             { surcharge: { components: [0, -10] } }, 'Third keeps the force it had');
        T.ok(dialog.closed);
        // Opened again, the window shows the stage's force; As the stage before takes it.
        App.Loads.editInStage('surcharge', 's2');
        T.eq(field(latest(ctx), 'qy').value, '-25');
        return button(latest(ctx), 'As the stage before');
      }).then(function () {
        T.eq(ctx.requests[1].body.stages[1].condition_values, {});
      });
    });
  });

  test("a normal load's pressure in a stage is the stage's own", function () {
    return withEnvironment(stagedLoads(), function (ctx) {
      App.NormalLoads.editInStage('push', 's2');
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Push in Second');
      T.eq(field(dialog, 'Type').disabled, true);
      field(dialog, 'Pressure').value = '8';
      return button(dialog, 'Save').then(function () {
        T.eq(ctx.requests[0].body.stages[1].condition_values, { push: { pressure: 8 } });
      });
    });
  });

  test('a support holds in a stage what the stage ticks', function () {
    return withEnvironment(stagedLoads(), function (ctx) {
      App.BoundaryConditions.openRecord(App.PROJECT.boundary_conditions[0], 'mechanical',
                                        's2');
      var dialog = latest(ctx);
      T.eq(dialog.options.title, 'Left in Second');
      T.eq(field(dialog, 'Where').disabled, true);
      var boxes = field(dialog, 'Fixed').querySelectorAll('input[type=checkbox]');
      T.eq(boxes[1].disabled, false, 'what a support holds is its value in a stage');
      boxes[1].checked = true;
      return button(dialog, 'Save').then(function () {
        T.eq(ctx.requests[0].body.stages[1].condition_values,
             { roller_left: { fixed: [true, true, false] } });
      });
    });
  });
})();
