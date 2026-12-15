/* ══════════════════════════════════════════════════════════════════
   structure-materials.js — the Structural materials window.

   A structure is made of a material as a soil is: a property set of its own kind's
   library (core/model/schemas.py `Project.section_library`) -- a sheet pile or a member
   a beam material (`beam_sections`), a wall panel a wall material (`panel_sections`),
   an anchor a tendon (`anchor_sections`), an interface a contact
   (`interface_sections`), and a grouted anchor's grout body a grout (`grout_sections`).
   A structure takes a material of its own kind only, and a
   stage can make it of another one from that stage on (`Stage.structure_section`), as
   it does a soil.

   This window is where those materials are made and their numbers changed: a list per
   kind, Add, Duplicate and Delete, and the numbers of the one selected, edited with the
   same rows the Selection explorer shows of a structure (App.Model.materialRows). A
   number changed here is the material's, for every structure and stage made of it. It
   works on copies, and OK saves the four libraries in one PATCH of
   /api/project/structures; Cancel leaves them as they were. A material that a
   structure or a stage is made of is not deleted: the window says which first.
   ══════════════════════════════════════════════════════════════════ */

App.StructureMaterials = (function () {
  'use strict';

  /* The kinds, each with its project list, its working copy on App, what it is for, the
     dimensions it belongs to, and the stem of a new one's id. */
  var KINDS = [
    { kind: 'beam', list: 'beam_sections', global: 'BEAM_SECTIONS', label: 'Beam',
      help: 'Sheet piles and members', dimensions: [2, 3], stem: 'beamsection_' },
    { kind: 'panel', list: 'panel_sections', global: 'PANEL_SECTIONS', label: 'Wall',
      help: 'Wall panels', dimensions: [3], stem: 'panelsection_' },
    { kind: 'anchor', list: 'anchor_sections', global: 'ANCHOR_SECTIONS', label: 'Anchor',
      help: 'Anchors and struts', dimensions: [2, 3], stem: 'tendon_' },
    { kind: 'interface', list: 'interface_sections', global: 'INTERFACE_SECTIONS',
      label: 'Interface', help: 'Interfaces', dimensions: [2], stem: 'interfacesection_' },
    { kind: 'grout', list: 'grout_sections', global: 'GROUT_SECTIONS', label: 'Grout',
      help: 'The grout bodies of grouted anchors', dimensions: [2], stem: 'grout_' }
  ];

  /* The structure kinds that are made of each kind of material (App.Stages.sectionListOf). */
  var MADE_OF = { beam: ['beam', 'member'], panel: ['panel'],
                  anchor: ['anchor', 'anchor3d'], interface: ['interface'] };

  function el() { return App.UI.el.apply(null, arguments); }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }

  function spec(kind) {
    return KINDS.filter(function (each) { return each.kind === kind; })[0];
  }

  /* The kinds this project is offered: those of its dimension, and any it has materials
     of already. */
  function kindsFor(project, libraries) {
    var dimension = project && project.dimension === 3 ? 3 : 2;
    return KINDS.filter(function (each) {
      return each.dimensions.indexOf(dimension) >= 0 || libraries[each.kind].length;
    });
  }

  /* A new material of `kind`: the default a new structure brings. */
  function fresh(kind) {
    if (kind === 'panel') return App.Beams.defaultPanelSection();
    if (kind === 'beam') return App.Beams.defaultSection();
    if (kind === 'anchor') return App.Anchors.defaultSection();
    if (kind === 'grout') return App.Anchors.defaultGroutSection();
    return App.Interfaces.defaultSection();
  }

  function freeId(list, stem) {
    var taken = {};
    list.forEach(function (each) { taken[each.id] = true; });
    var n = 1;
    while (taken[stem + n]) n += 1;
    return stem + n;
  }

  /* What is made of the material `id` of `kind`: the structures, by name, and the stages
     that make a structure of it, by name. The server refuses to delete it while either
     is. */
  function usersOf(project, kind, id) {
    var structures = [], stages = [];
    // A grout is what the grout body of a grouted anchor is made of, which no stage
    // changes; an interface material, also what a grout's contact is made of.
    if (kind === 'grout') {
      ((project && project.anchors) || []).forEach(function (anchor) {
        if (anchor.tail_end === 'grouted' && anchor.grout === id) structures.push(anchor.name);
      });
      return { structures: structures, stages: stages };
    }
    if (kind === 'interface') {
      ((project && project.grout_sections) || []).forEach(function (grout) {
        if (grout.interface === id) structures.push('grout ' + (grout.name || grout.id));
      });
    }
    var kinds = MADE_OF[kind];
    var names = {};
    ['beams', 'anchors', 'interfaces'].forEach(function (list) {
      ((project && project[list]) || []).forEach(function (record) {
        if (kinds.indexOf(record.kind || 'beam') < 0) return;
        names[record.id] = record.name;
        if (record.section === id) structures.push(record.name);
      });
    });
    ((project && project.stages) || []).forEach(function (stage) {
      var made = stage.structure_section || {};
      if (Object.keys(made).some(function (key) { return names[key] && made[key] === id; })) {
        stages.push(stage.name);
      }
    });
    return { structures: structures, stages: stages };
  }

  /* `text` as the number a number row takes: blank is none. */
  function parsed(text) {
    var trimmed = String(text).trim().replace(',', '.');
    if (!trimmed) return null;
    return Number(trimmed);
  }

  /* One row of the property grid -- [label, shown, unit, read-only, editor] -- as the
     window shows it: its editor's control, which runs `changed` after an edit. The
     anchor window shows a grout's interface material with it too (App.Anchors.open). */
  function gridRow(row, changed, say) {
    var label = row[0], editor = row[4];
    var key = el('div.pgrid-key', { text: label + (row[2] ? ' [' + row[2] + ']' : '') });
    if (row[3] || !editor) {
      return el('div.pgrid-row', null, [key, el('div.pgrid-val.readonly', {
        text: row[1] === undefined || row[1] === null ? '' : String(row[1]) })]);
    }
    var control;
    if (editor.kind === 'button') {
      control = el('button.btn.btn-sm', { type: 'button', text: editor.text || label });
      control.addEventListener('click', function () { editor.run(); changed(); });
    } else if (editor.kind === 'select') {
      control = el('select');
      (typeof editor.options === 'function' ? editor.options() : editor.options || [])
        .forEach(function (option) {
          control.appendChild(el('option', { value: option.value, text: option.text }));
        });
      control.value = editor.get ? (editor.get() == null ? '' : editor.get()) : row[1];
      control.addEventListener('change', function () {
        var problem = editor.set(control.value);
        if (problem) say(problem, true);
        changed();
      });
    } else {
      var value = editor.get ? editor.get() : row[1];
      control = el('input.cell-input' + (editor.kind === 'number' ? '.cell-num' : ''),
                   { value: value === null || value === undefined ? '' : String(value) });
      control.addEventListener('change', function () {
        var given = editor.kind === 'number' ? parsed(control.value) : control.value;
        if (editor.kind === 'number' && given !== null && !isFinite(given)) {
          say(label + ' must be a number.', true);
          changed();
          return;
        }
        var problem = editor.set(given);
        if (problem) say(problem, true);
        else say(null);
        changed();
      });
    }
    return el('div.pgrid-row', null, [key, el('div.pgrid-val.editable.field', null, [control])]);
  }

  /* The window, on the materials of `kind` with `id` selected; both optional. */
  function open(kind, id) {
    if (!App.Dialogs || !App.Dialogs.open) return null;
    var project = App.PROJECT || {};
    var libraries = {};
    KINDS.forEach(function (each) {
      libraries[each.kind] = copy(App[each.global] || project[each.list] || []);
    });
    var offered = kindsFor(project, libraries);
    var shown = spec(kind) && offered.indexOf(spec(kind)) >= 0 ? kind : offered[0].kind;
    var selected = id || null;
    var tabs, list, grid, hint, shell;

    function materials() { return libraries[shown]; }
    function current() {
      return materials().filter(function (each) { return each.id === selected; })[0] || null;
    }

    function say(message, invalid) {
      if (!hint) return;
      hint.textContent = message || (spec(shown).help + ' are made of these. A number '
        + 'changed here is the material\'s, for every structure and stage made of it.');
      hint.classList.toggle('invalid', !!invalid);
    }

    function render() {
      if (!current()) selected = materials().length ? materials()[0].id : null;
      App.UI.clear(tabs);
      offered.forEach(function (each) {
        var tab = el('button.btn.btn-sm' + (each.kind === shown ? '.btn-primary' : ''), {
          type: 'button', text: each.label, 'data-kind': each.kind, title: each.help });
        tab.addEventListener('click', function () {
          shown = each.kind;
          selected = null;
          say(null);
          render();
        });
        tabs.appendChild(tab);
      });
      App.UI.clear(list);
      materials().forEach(function (each) {
        var row = el('tr' + (each.id === selected ? '.sel' : ''), { 'data-material': each.id },
                     [el('td', { text: each.name || each.id })]);
        row.addEventListener('click', function () { selected = each.id; say(null); render(); });
        list.appendChild(row);
      });
      App.UI.clear(grid);
      var material = current();
      if (!material) {
        grid.appendChild(el('div.lay-hint', { text: 'No ' + spec(shown).label.toLowerCase()
          + ' materials yet: Add makes one.' }));
        return;
      }
      var name = el('input.cell-input', { value: material.name || '', 'data-field': 'name' });
      name.addEventListener('change', function () {
        var text = name.value.trim();
        if (!text) { say('A material needs a name.', true); name.value = material.name; return; }
        material.name = text;
        render();
      });
      grid.appendChild(el('div.pgrid-row', null, [el('div.pgrid-key', { text: 'Name' }),
        el('div.pgrid-val.editable.field', null, [name])]));
      App.Model.materialRows(shown, material).forEach(function (row) {
        grid.appendChild(gridRow(row, render, say));
      });
    }

    function add(from) {
      var made = from ? copy(from) : fresh(shown);
      made.id = freeId(materials(), spec(shown).stem);
      made.name = from ? (from.name || from.id) + ' (copy)'
        : 'New ' + spec(shown).label.toLowerCase() + ' material';
      materials().push(made);
      selected = made.id;
      say((from ? 'Duplicated ' + (from.name || from.id) : 'Added ' + made.name) + '.');
      render();
    }

    function remove() {
      var material = current();
      if (!material) return;
      var users = usersOf(project, shown, material.id);
      if (users.structures.length || users.stages.length) {
        say('"' + (material.name || material.id) + '" is what '
            + users.structures.concat(users.stages.map(function (name) {
              return 'stage ' + name;
            })).join(', ') + ' is made of. Give those another material first.', true);
        return;
      }
      var at = materials().indexOf(material);
      materials().splice(at, 1);
      selected = null;
      say('Deleted ' + (material.name || material.id) + '.');
      render();
    }

    function submit() {
      var body = { loads: copy(project.loads || []) };
      KINDS.forEach(function (each) { body[each.list] = copy(libraries[each.kind]); });
      return App.Api.patch('/api/project/structures', body).then(function (response) {
        App.Model.apply(response.project);
        if (App.Command && App.Command.ok) App.Command.ok('Saved the structural materials.');
        shell.close();
        return App.Viewport && App.Viewport.refresh ? App.Viewport.refresh() : null;
      }).then(function () {
        if (App.Explorer && App.state) {
          App.Explorer.mountTree(App.state.mode);
          if (App.state.selection) App.Explorer.mountSelection(App.state.selection);
        }
      }, function (error) {
        say(error.message, true);
      });
    }

    shell = App.Dialogs.open({
      title: 'Structural materials', width: 820, height: 620,
      buttons: [{ label: 'OK', primary: true, keepOpen: true, onClick: submit },
                { label: 'Cancel' }],
      build: function (root) {
        var wrap = el('div.dlg-simple.structure-materials');
        wrap.appendChild(el('h3', { text: 'Structural materials — ' + App.Units.title() }));
        tabs = el('div.lay-toolbar');
        wrap.appendChild(tabs);
        var tools = el('div.lay-toolbar');
        [['Add', function () { add(null); }],
         ['Duplicate', function () { if (current()) add(current()); }],
         ['Delete', remove]].forEach(function (button) {
          tools.appendChild(el('button.btn.btn-sm', { type: 'button', text: button[0],
                                                      'data-action': button[0].toLowerCase(),
                                                      onclick: button[1] }));
        });
        wrap.appendChild(tools);
        var table = el('table.mat-table.selectable');
        table.appendChild(el('thead', null, el('tr', null, [el('th', { text: 'Material' })])));
        list = el('tbody');
        table.appendChild(list);
        grid = el('div.pgrid');
        wrap.appendChild(el('div', { style: 'display:flex;gap:12px;align-items:flex-start' },
          [el('div', { style: 'flex:0 0 220px' }, [table]),
           el('div', { style: 'flex:1 1 auto;min-width:0' }, [grid])]));
        hint = el('div.lay-hint', { style: 'border-top:0;background:none;padding:6px 0' });
        wrap.appendChild(hint);
        root.appendChild(wrap);
        render();
        say(null);
      }
    });
    return shell;
  }

  return { open: open, KINDS: KINDS, usersOf: usersOf, gridRow: gridRow, freeId: freeId };
})();
