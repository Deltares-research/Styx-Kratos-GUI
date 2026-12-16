/* Dimension-native Structure-mode loads. 2D records contain x/z only; the active
   section supplies the display plane. 3D surface records contain x/y extents.

   In the 2D section a point load and a line load are drawn on the model (`draw`), on
   a line it already has (js/model-lines.js): each click is moved onto the nearest
   line, and with snapping on along it to a corner or a round coordinate. A point load
   may be on a sheet pile as well. A line load is straight -- from `(x0, y)` to
   `(x1, y1)`, level when `y1` is unset, applied to the soil's edges along it
   (core/geometry/meshing.py `loaded_elements`) -- so it runs along a straight
   stretch of a line: the ground, the floor of a pit, a layer boundary, a slope. Its
   force is a fixed x/y vector; a pressure square to the line, or one on a vertical
   face, is a normal load (js/normal-loads.js). The window opens on the drawn load,
   whose coordinates can still be typed there; `start` opens it with nothing drawn
   (the surface load, and the tool outside the section). */

var App = window.App || {};

App.Loads = (function () {

  var SNAP_DISTANCE = 1.0;   // metres a point load above the ground may be off a pile

  /* How far the model reaches, which is not the same as the domain: a drawn
     or imported part may stand above `y_top`, and a structure placed on one is on
     model geometry. `App.Model.extentOf` mirrors the server's `Project.extent`; the
     fallback keeps this module usable in a page that has no App.Model. */
  function extent(project) {
    return (App.Model && App.Model.extentOf)
      ? App.Model.extentOf(project)
      : (project && project.domain);
  }

  function copy(value) { return JSON.parse(JSON.stringify(value)); }

  function collection() { return App.LOADS || []; }

  function compatible(load, project) {
    return !!load && !!project && (project.dimension === 2
      ? load.kind === 'point' || load.kind === 'line'
      : load.kind === 'surface');
  }

  function storedCollection() {
    return (App.PROJECT && App.PROJECT.loads) || collection();
  }

  function nextNumber(project) {
    var used = {};
    ((project && project.loads) || collection()).forEach(function (load) { used[load.id] = true; });
    var number = 1;
    while (used['load_' + number]) number += 1;
    return number;
  }

  function draftFromPoints(project, points) {
    if (!project || !project.domain || !points || points.length !== 2) {
      throw new Error('A load needs exactly two picked corners.');
    }
    var a = points[0], b = points[1], d = project.domain;
    var x0, x1, z0, z1;
    if (project.dimension === 2) {
      x0 = Math.min(a[0], b[0]); x1 = Math.max(a[0], b[0]);
      if (!(x1 > x0)) throw new Error('The load must have a non-zero width.');
      var span = extent(project);
      if (x0 < span.x0 || x1 > span.x1) {
        throw new Error('The load interval must stay inside the model domain.');
      }
      var lineNumber = nextNumber(project);
      return {
        id: 'load_' + lineNumber, name: 'LineLoad_' + lineNumber, kind: 'line',
        // The top of the model, not of the layer block: a load drawn on a raised
        // embankment belongs on it, and one left at `domain.y_top` would sit buried
        // inside the fill and would not translate to a surface load (core/
        // loads.py compares against `Project.ground_y`).
        x0: x0, x1: x1, y: span.y_top, thickness: 0.15,
        // No force until one is given (core/model/drafts.py NO_LOAD).
        components: [0, 0],
        distribution: 'Uniform', active: true
      };
    } else {
      x0 = Math.min(a[0], b[0]); x1 = Math.max(a[0], b[0]);
      z0 = Math.min(a[1], b[1]); z1 = Math.max(a[1], b[1]);
    }
    if (!(x1 > x0) || !(z1 > z0)) throw new Error('The load must have a non-zero width.');
    if (x0 < d.x0 || x1 > d.x1 || z0 < d.z0 || z1 > d.z1) {
      throw new Error('The load footprint must stay inside the model domain.');
    }
    var number = nextNumber(project);
    return {
      id: 'load_' + number,
      name: (project.dimension === 2 ? 'LineLoad_' : 'SurfaceLoad_') + number,
      kind: 'surface',
      // The elevation is carried, not rederived: the server places the pad from it
      // (`Project.elevation_of`), and rederiving from a gmsh bounding box is padded
      // by 1e-7 and lands just above the face it should imprint.
      x0: x0, x1: x1, z0: z0, z1: z1, y: extent(project).y_top,
      thickness: 0.15,
      // 20 kN/m2 down, in the project's units.
      components: [0, -App.Units.fromSI(20000, 'stress', App.Units.system(project)), 0],
      distribution: 'Uniform', active: true
    };
  }

  function draftPoint(project, coordinate) {
    if (!project || project.dimension !== 2 || !project.domain || !coordinate ||
        coordinate.length !== 2 || !coordinate.every(Number.isFinite)) {
      throw new Error('A 2D point load needs one finite x-y coordinate.');
    }
    var span = extent(project);
    if (coordinate[0] < span.x0 || coordinate[0] > span.x1 ||
        coordinate[1] < span.y_bottom || coordinate[1] > span.y_top) {
      // Outside the model it may still be on a pile standing out above the ground,
      // snapped onto it the way an anchor head is (core/model/drafts.py: point_load).
      var snapped = App.Anchors && App.Anchors.nearestOnPile(project, coordinate);
      if (!snapped || snapped.distance > SNAP_DISTANCE) {
        throw new Error('The point-load coordinate must stay inside the model domain, or be on a sheet pile.');
      }
      coordinate = snapped.point.map(function (value) { return Math.round(value * 1e6) / 1e6; });
    }
    var number = nextNumber(project);
    return {
      id: 'load_' + number, name: 'PointLoad_' + number, kind: 'point',
      x: coordinate[0], y: coordinate[1], thickness: 0.25,
      // No force until one is given (core/model/drafts.py NO_LOAD).
      components: [0, 0],
      distribution: 'Uniform', active: true
    };
  }

  function draftSurface(project) {
    if (!project || project.dimension !== 3 || !project.domain) {
      throw new Error('A surface load needs a 3D model domain.');
    }
    var d = project.domain;
    var dx = d.x1 - d.x0, dz = d.z1 - d.z0;
    return draftFromPoints(project, [
      [d.x0 + dx * 0.4, d.z0 + dz * 0.4],
      [d.x0 + dx * 0.6, d.z0 + dz * 0.6]
    ]);
  }

  /* A line load's elevation at x1: y1, or y when it is level. */
  function endY(load) {
    return load.y1 === null || load.y1 === undefined ? load.y : load.y1;
  }

  function validate(load) {
    if (!load.name || !load.name.trim()) return 'Name cannot be empty.';
    if (load.kind === 'point') {
      if (![load.x, load.y].every(Number.isFinite)) {
        return 'Every point-load coordinate must be a number.';
      }
    } else if (load.kind === 'line') {
      if (!(load.x1 > load.x0) || !Number.isFinite(load.y) || !Number.isFinite(endY(load))) {
        return 'The line load must have a non-zero width and finite y coordinates.';
      }
    } else if (!(load.x1 > load.x0) || !(load.z1 > load.z0)) {
      return 'The load must have a non-zero width.';
    }
    if (!(load.thickness > 0)) return 'Indicator thickness must be greater than zero.';
    if (!load.components.every(function (value) { return Number.isFinite(value); })) {
      return load.components.some(function (value) { return value === null; })
        ? 'Enter the force: every load component needs a value.'
        : 'Every load component must be a number.';
    }
    return null;
  }

  function available(kind, project) {
    if (!project) return false;
    return project.dimension === 2
      ? kind === 'point' || kind === 'line'
      : kind === 'surface';
  }

  function save(load) {
    var problem = validate(load);
    if (problem) return Promise.reject(new Error(problem));
    var loads = copy(storedCollection());
    var at = loads.findIndex(function (item) { return item.id === load.id; });
    if (at < 0) loads.push(copy(load)); else loads[at] = copy(load);

    return App.Api.patch('/api/project/structures', { loads: loads })
      .then(function (response) {
        App.Model.apply(response.project);
        return App.Viewport.refresh();
      })
      .then(function () {
        if (App.Explorer && App.state) App.Explorer.mountTree(App.state.mode);
        if (App.selectObject) App.selectObject(load.id, 'tree');
        if (App.Command && App.Command.ok) App.Command.ok('Saved load ' + load.name + '.');
        return load;
      })
      .catch(function (error) {
        var rollback = App.Model && App.Model.load ? App.Model.load() : Promise.resolve();
        return rollback
          .then(function () {
            return App.Viewport && App.Viewport.refresh ? App.Viewport.refresh() : null;
          })
          .then(function () {
            if (App.Explorer && App.state) App.Explorer.mountTree(App.state.mode);
            if (App.Command && App.Command.err) {
              App.Command.err('Could not save load: ' + error.message);
            }
            throw error;
          }, function () {
            if (App.Command && App.Command.err) {
              App.Command.err('Could not save load: ' + error.message);
            }
            throw error;
          });
      });
  }

  /* `stages`, when given, goes in the same request: the stages without what the Delete
     takes away (`session.deletion`), so it is taken out of the stages that switch it. */
  function remove(id, stages) {
    var load = collection().filter(function (item) { return item.id === id; })[0];
    if (!load) return Promise.resolve(false);
    var loads = copy(storedCollection()).filter(function (item) { return item.id !== id; });
    var body = { loads: loads };
    if (stages) body.stages = stages;
    return App.Api.patch('/api/project/structures', body)
      .then(function (response) {
        App.Model.apply(response.project);
        if (App.state && App.state.selection === id && App.selectObject) App.selectObject(null);
        return App.Viewport.refresh();
      })
      .then(function () {
        if (App.Explorer && App.state) App.Explorer.mountTree(App.state.mode);
        if (App.Command && App.Command.ok) App.Command.ok('Deleted load ' + load.name + '.');
        return true;
      }, function (error) {
        // Nothing changed on the server, so the model on screen is still right.
        if (App.Command && App.Command.err) {
          App.Command.err('Could not delete load ' + load.name + ': ' + error.message);
        }
        throw error;
      });
  }

  function start(kind) {
    if (!App.PROJECT) return;
    kind = kind || (App.PROJECT.dimension === 2 ? 'line' : 'surface');
    if (!available(kind, App.PROJECT)) {
      if (App.Command) App.Command.note(
        kind === 'surface'
          ? 'Surface loads are available only in 3D mode.'
          : 'Point and line loads are available only in 2D mode.'
      );
      return;
    }
    var d = App.PROJECT.domain;
    try {
      // A 2D record is dimension-native `(x, y)`: the section's own two axes, which
      // are the world's X and Y.
      open(kind === 'point' ? draftPoint(App.PROJECT, [
        (d.x0 + d.x1) / 2, d.y_top
      ]) : (kind === 'line' ? draftFromPoints(App.PROJECT, [
        [d.x0 + (d.x1 - d.x0) * 0.4, d.y_top],
        [d.x0 + (d.x1 - d.x0) * 0.6, d.y_top]
      ]) : draftSurface(App.PROJECT)), kind);
    } catch (error) {
      if (App.Command && App.Command.err) App.Command.err(error.message);
    }
  }

  /* The lines a load of `kind` is drawn on (App.ModelLines.edges): the soil's and the
     drawn lines, and for a point load the sheet piles as well. */
  function drawEdges(project, kind, sections) {
    if (!App.ModelLines) return [];
    return App.ModelLines.edges(project, { piles: kind === 'point' }, sections);
  }

  /* The line load between the two drawn ends `points` (each already on a line of
     `edges`): straight from one to the other, level or sloping, and along a straight
     stretch of `edges` all the way. Throws with what to do when it is not. */
  function draftOnLine(project, points, edges) {
    var ends = App.ModelLines.drawn(points);
    if (ends.length !== 2) {
      throw new Error('A line load is drawn with two clicks on one straight line: its two '
                      + 'ends.');
    }
    ends.sort(function (a, b) { return a[0] - b[0]; });
    if (Math.abs(ends[1][0] - ends[0][0]) <= App.ModelLines.ON_LINE) {
      throw new Error('A line load cannot run straight down a vertical line. Draw a load '
                      + 'on a vertical face as a normal load.');
    }
    if ((edges || []).length && !App.ModelLines.follows(edges, ends)) {
      throw new Error('A line load runs along a straight line of the model -- the ground, '
                      + 'the floor of a pit, a layer boundary, a slope -- and between these '
                      + 'two ends there is none.');
    }
    var record = draftFromPoints(project, ends);
    record.y = ends[0][1];
    if (Math.abs(ends[1][1] - ends[0][1]) > App.ModelLines.ON_LINE) record.y1 = ends[1][1];
    return record;
  }

  /* The fields of `base` a drawing keeps: what the load is, not where. */
  function keep(made, base) {
    if (!base || base.kind !== made.kind) return made;
    ['id', 'name', 'thickness', 'components', 'distribution', 'active'].forEach(function (key) {
      if (base[key] !== undefined) made[key] = copy(base[key]);
    });
    return made;
  }

  /* The Create point load and Create line load tools in the 2D section: click a point
     on a line of the model, or a line load's two ends on a straight line; "x y" in the
     command box places one too (App.DrawInput), moved onto a line as a click is. The
     window opens on what was drawn. `base`, when given, is the load the window was
     editing: its name and its force are kept. In the solid model there is no plane to
     click on, and the window opens straight away. True when the drawing started. */
  function draw(kind, base) {
    var project = App.PROJECT;
    if (!project) return false;
    kind = kind || (project.dimension === 2 ? 'line' : 'surface');
    if (project.dimension !== 2 || kind === 'surface' || !App.DrawInput
        || !App.DrawInput.start || !App.ModelLines) {
      start(kind);
      return false;
    }
    var edges = drawEdges(project, kind);
    if (!edges.length) {
      if (App.Command && App.Command.err) {
        App.Command.err('There is no line to draw a load on: the model has no soil built '
                        + 'and no line. Give the load its coordinates in its window '
                        + 'instead.');
      }
      return false;
    }
    App.DrawInput.start('load', {
      count: kind === 'point' ? 1 : 2,
      pointLoad: kind === 'point',
      snapPoint: App.ModelLines.snapper(edges, { straight: kind === 'line' }),
      noun: kind === 'point' ? 'point load on a line of the model'
        : 'line load on a straight line of the model (click its two ends)',
      onComplete: function (points) {
        var made;
        try {
          made = kind === 'point'
            ? draftPoint(App.PROJECT, App.ModelLines.drawn(points)[0])
            : draftOnLine(App.PROJECT, points, edges);
        } catch (error) {
          if (App.Command && App.Command.err) App.Command.err(error.message);
          return null;
        }
        return open(keep(made, base), kind);
      }
    });
    return true;
  }

  /* The window's Pick on model…: draw it again, keeping its name and its force. A
     surface load's footprint is two corners clicked on the ground in plan. */
  function pick(kind, base) {
    if (kind !== 'surface') return draw(kind, base);
    if (!App.DrawInput || !App.DrawInput.start) return false;
    App.DrawInput.start('load', {
      count: 2,
      onComplete: function (points) {
        try {
          open(keep(draftFromPoints(App.PROJECT, points), base), kind);
        } catch (error) {
          if (App.Command && App.Command.err) App.Command.err(error.message);
        }
      }
    });
    return true;
  }

  /* A number field; blank for a value not yet given (null). */
  function input(value, step) {
    return App.UI.el('input.mesh-setting-control', {
      type: 'number', step: step || '0.1',
      value: value === null || value === undefined ? '' : String(value)
    });
  }

  /* A field's number, or null when it is left blank: Number('') is 0, which would
     quietly stand in for a value nobody gave. */
  function read(control) {
    var raw = control.value.trim();
    return raw === '' ? null : Number(raw);
  }

  /* The load window. With `stageId`, the load's force in that stage
     (`Stage.condition_values`): only its components can be edited, and Save gives the
     stage that force over the one the stage before gives it, as `kratos-cli stages
     value` does; "As the stage before" takes it back. */
  function open(source, authoringKind, stageId) {
    if (!App.Dialogs || !App.Dialogs.open) return;
    var S = App.Stages;
    var staged = stageId != null && !!S && !!source
      && !!S.valuedRecord(App.PROJECT, source.id) && !!(S.STAGE_VALUES || {})[source.kind];
    var load = copy(staged ? S.valuesIn(App.PROJECT, stageId, source) : source);
    var displayKind = authoringKind || (load.kind === 'point' ? 'point'
      : (App.PROJECT.dimension === 2 ? 'line' : 'surface'));
    var el = App.UI.el, controls = {};
    var shell;

    function submitInStage() {
      var components = load.components.map(function (_, axis) {
        return read(controls['q' + axis]);
      });
      var problem = validate(Object.assign({}, source, { components: components }));
      if (problem) {
        message.textContent = problem;
        return null;
      }
      return saveInStage(source, stageId, { components: components })
        .then(function () { shell.close(); }, function (error) {
          message.textContent = error.message;
        });
    }

    function submit() {
      if (staged) return submitInStage();
      load.name = controls.name.value.trim();
      ['x0', 'x1', 'z0', 'z1', 'thickness'].forEach(function (key) {
        if (controls[key]) load[key] = Number(controls[key].value);
      });
      ['x', 'y', 'y1'].forEach(function (key) {
        if (!controls[key]) return;
        /* A surface load's y is optional: blank means "the top of the model", which
           the server resolves against ground_y (SurfaceLoad.y). Number('') is 0, so
           reading it like the others would quietly drop the pad to datum. A point or
           line load left blank becomes null too, and validate() refuses it there. A
           line load's y at x max left blank is level, at y. */
        load[key] = read(controls[key]);
      });
      if (load.kind === 'line') {
        // Typed right to left: the ends swap, each keeping its own height.
        if (load.x1 < load.x0) {
          var end = endY(load), first = load.x0;
          load.x0 = load.x1; load.x1 = first;
          load.y1 = load.y; load.y = end;
        }
        if (load.y1 === load.y) load.y1 = null;
      }
      // A force left blank is not a force of nought: validate() asks for it.
      load.components.forEach(function (_, axis) {
        load.components[axis] = read(controls['q' + axis]);
      });
      load.active = controls.active.checked;
      var problem = validate(load);
      if (problem) {
        message.textContent = problem;
        return null;
      }
      // Returned, so a caller can wait for the write, as the normal load's window does.
      return save(load).then(function () { shell.close(); }, function (error) {
        message.textContent = error.message;
      });
    }

    shell = App.Dialogs.open({
      title: staged ? source.name + ' in ' + stageName(App.PROJECT, stageId)
        : (source.id && collection().some(function (item) { return item.id === source.id; }))
        ? 'Edit ' + displayKind + ' load'
        : 'Create ' + displayKind + ' load',
      width: 590, height: App.PROJECT.dimension === 2 ? 600 : 720,
      buttons: staged ? [
        { label: 'As the stage before', onClick: function () {
          return saveInStage(source, stageId, null);
        } },
        { label: 'Save', primary: true, keepOpen: true, onClick: submit },
        { label: 'Cancel' }
      ] : [
        // Open until the drawing starts: with no line to draw on, the window stays.
        { label: 'Pick on model…', keepOpen: true, onClick: function () {
          if (pick(load.kind, load)) shell.close();
        } },
        { label: 'Save', primary: true, keepOpen: true, onClick: submit },
        { label: 'Cancel' }
      ],
      build: function (body) {
        body.classList.add('mesh-settings-body');
        var form = el('div.mesh-settings-form');
        body.appendChild(form);
        function row(label, control, help) {
          form.appendChild(el('label.mesh-setting-label', { text: label }));
          form.appendChild(control);
          form.appendChild(el('div.mesh-setting-help', { text: help || '' }));
        }
        controls.name = el('input.mesh-setting-control', { type: 'text', value: load.name });
        row('Name', controls.name, 'Shown in the Model explorer and Kratos submodel part.');

        if (load.kind === 'point') {
          controls.x = input(load.x); controls.y = input(load.y);
          row('x', controls.x, 'World x coordinate [m].');
          row('y', controls.y, 'World y coordinate, the elevation [m].');
        } else if (load.kind === 'line') {
          controls.x0 = input(load.x0); controls.x1 = input(load.x1);
          controls.y = input(load.y); controls.y1 = input(endY(load));
          row('x min', controls.x0, 'Start of the loaded line [m].');
          row('x max', controls.x1, 'End of the loaded line [m].');
          row('y', controls.y, 'Elevation at x min [m].');
          row('y at x max', controls.y1,
              'Elevation at x max [m]: the same as y for a level load, else the line slopes.');
        } else {
          controls.x0 = input(load.x0); controls.x1 = input(load.x1);
          controls.z0 = input(load.z0); controls.z1 = input(load.z1);
          row('x min', controls.x0, 'Start of the loaded footprint.');
          row('x max', controls.x1, 'End of the loaded footprint.');
          controls.y = input(Number.isFinite(load.y) ? load.y : '');
          row('y', controls.y, 'Elevation of the pad [m]. Blank puts it on top of the model.');
          row('z min', controls.z0, 'Front edge of the surface load.');
          row('z max', controls.z1, 'Back edge of the surface load.');
        }
        controls.thickness = input(load.thickness, '0.01');
        row('Indicator thickness', controls.thickness, 'Display only; it does not enter the FE mesh.');

        controls.q0 = input(load.components[0]);
        controls.q1 = input(load.components[1]);
        if (load.kind === 'surface') controls.q2 = input(load.components[2]);
        var unit = App.Units.label({ point: 'force', line: 'line force' }[load.kind] || 'stress');
        var per = load.kind === 'line' ? ', per metre along the line' : '';
        row('qx', controls.q0, 'World x component [' + unit + ']' + per + '.');
        row('qy', controls.q1, 'World y component [' + unit + ']' + per
            + '; downward is negative.');
        if (load.kind === 'surface') {
          row('qz', controls.q2, 'World z component [' + unit + '].');
        }

        controls.active = el('input.mesh-setting-control', { type: 'checkbox' });
        controls.active.checked = load.active !== false;
        row('Active', controls.active, 'Inactive loads remain in the project but are not exported.');
        message = el('div.mesh-settings-message');
        row('', message, '');
        if (staged) {
          // A stage changes the force, never what the load is or where it acts.
          Object.keys(controls).forEach(function (key) {
            if (!/^q\d$/.test(key)) controls[key].disabled = true;
          });
          message.textContent = 'The force from ' + stageName(App.PROJECT, stageId)
            + ' on; the stages after it keep theirs.';
        }
      }
    });
    var message;
  }

  function stageName(project, stageId) {
    return (((project && project.stages) || []).filter(function (stage) {
      return stage.id === stageId;
    })[0] || {}).name || stageId;
  }

  /* `record`'s values `fields` from stage `stageId` on, over what the stage before gives
     it (`App.Stages.editedValues`); null `fields` takes the stage before's again. Sent
     as every stage edit is (`App.saveStages`, patches.js). */
  function saveInStage(record, stageId, fields) {
    var project = App.PROJECT;
    var list = fields == null ? App.Stages.setValues(project, stageId, record.id, null)
      : App.Stages.editedValues(project, stageId, record, fields);
    var note = record.name + (fields == null ? ' has the values of the stage before in '
                                              : ' has its values in ')
      + stageName(project, stageId) + '.';
    if (App.saveStages) return App.saveStages(list, note);
    return App.Api.patch('/api/project/stages', { stages: list }).then(function (response) {
      App.Model.apply(response.project);
      if (App.Command && App.Command.ok) App.Command.ok(note);
      return App.Viewport && App.Viewport.refresh ? App.Viewport.refresh() : null;
    });
  }

  function edit(id) {
    var load = collection().filter(function (item) { return item.id === id; })[0];
    if (load) open(load);
  }

  /* The window on load `id`'s force in stage `stageId`. */
  function editInStage(id, stageId) {
    var load = storedCollection().filter(function (item) { return item.id === id; })[0];
    if (load) open(load, undefined, stageId);
  }

  function isLoadKey(key) {
    return collection().some(function (load) { return load.id === key; });
  }

  return {
    draftFromPoints: draftFromPoints, draftPoint: draftPoint, draftSurface: draftSurface,
    validate: validate, available: available, compatible: compatible, endY: endY,
    start: start, draw: draw, pick: pick, open: open, edit: edit, save: save,
    editInStage: editInStage, saveInStage: saveInStage,
    remove: remove, drawEdges: drawEdges, draftOnLine: draftOnLine,
    isLoadKey: isLoadKey
  };
})();
