/* ══════════════════════════════════════════════════════════════════
   anchors.js — Structure-mode anchors.

   An anchor is a two-node tie from a head to a tail, and needs no structure.
   What each end is joined to is the anchor's `head_end` and `tail_end`; both
   are free on a new anchor. A free head within SNAP_DISTANCE of a sheet pile
   is snapped onto it and shares the beam's node; a free head further away is a
   node of the soil mesh. A free tail is a node of the soil mesh, so the tie
   pulls on the soil there. A fixed end belongs to no element at all and is
   restrained by its own node group, the formulation Kratos' reference decks
   use for the tail, which idealises the grouted body as a fixed point; a fixed
   head is never snapped.

   The Create anchor tool and the Edit anchor… button open one window (`open`),
   as the sheet pile's do.

   In the solid model the same tie may hang from a wall panel or a member, in
   three dimensions: `kind: "anchor3d"`, head snapped onto the swept surface of a
   wall or the polyline of a member. The formulation is identical -- only the
   dimension of the points, and what the head may sit on, differ.
   ══════════════════════════════════════════════════════════════════ */

var App = window.App || {};

App.Anchors = (function () {

  /* How far the model reaches, which is not the same as the domain: a drawn
     or imported part may stand above `y_top`, and a structure placed on one is on
     model geometry. `App.Model.extentOf` mirrors the server's `Project.extent`; the
     fallback keeps this module usable in a page that has no App.Model. */
  function extent(project) {
    return (App.Model && App.Model.extentOf)
      ? App.Model.extentOf(project)
      : (project && project.domain);
  }


  /* A four-strand tendon at 2.5 m centres, a Kratos property set in the project's
     units (App.PropertySets). Its 900 kN working limit is a design value the deck
     cannot carry, stated in the project's force unit. A starting point the user edits. */
  function defaultSection() {
    return Object.assign({ name: 'Anchor tendon', spacing: 2.5,
                           tension_limit: App.Units.fromSI(900000, 'force'),
                           compression_limit: null },
                         App.PropertySets.defaults('anchor'));
  }

  var SNAP_DISTANCE = 1.0;   // metres from a pile within which a head is snapped onto it

  function copy(value) { return JSON.parse(JSON.stringify(value)); }

  function collection() { return App.ANCHORS || []; }

  function sections() {
    return App.ANCHOR_SECTIONS || (App.PROJECT && App.PROJECT.anchor_sections) || [];
  }

  function storedAnchors() {
    return (App.PROJECT && App.PROJECT.anchors) || collection();
  }

  function storedLoads() {
    return (App.PROJECT && App.PROJECT.loads) || [];
  }

  /* Whether a project's anchors are drawn in a section or in space, which decides
     both the shape of their points and what they may hang from. */
  function spatial(project) { return !!project && project.dimension !== 2; }

  /* The structures of this project's own dimension that an anchor may hang from: a
     sheet pile in a section, a wall or a member in the solid model. */
  function livePiles(project) {
    var wanted = spatial(project) ? ['panel', 'member'] : ['beam'];
    return ((project && project.beams) || []).filter(function (beam) {
      return beam.active !== false && wanted.indexOf(beam.kind || 'beam') >= 0;
    });
  }

  /* An anchor needs no structure, so any open project may have one. */
  function available(project) {
    return !!project;
  }

  /* The closest point on a polyline, in however many dimensions it is given. */
  function nearestOnPolyline(points, point) {
    var best = null;
    for (var i = 1; i < (points || []).length; i += 1) {
      var a = points[i - 1], b = points[i];
      var delta = a.map(function (value, axis) { return b[axis] - value; });
      var lengthSquared = delta.reduce(function (sum, d) { return sum + d * d; }, 0);
      if (!lengthSquared) continue;
      var t = a.reduce(function (sum, value, axis) {
        return sum + (point[axis] - value) * delta[axis];
      }, 0) / lengthSquared;
      t = Math.max(0, Math.min(1, t));
      var on = a.map(function (value, axis) { return value + t * delta[axis]; });
      var away = Math.sqrt(on.reduce(function (sum, value, axis) {
        return sum + (point[axis] - value) * (point[axis] - value);
      }, 0));
      if (!best || away < best.distance) best = { point: on, distance: away };
    }
    return best;
  }

  /* The closest point on a wall's swept surface. The sweep is vertical, so this
     splits: the plan position rides on the footprint, and the level is simply
     clamped between the wall's own two. */
  function nearestOnPanel(panel, point) {
    var plan = nearestOnPolyline(panel.footprint, [point[0], point[2]]);
    if (!plan) return null;
    var y = Math.max(panel.y_toe, Math.min(panel.y_top, point[1]));
    var on = [plan.point[0], y, plan.point[1]];
    return { point: on, distance: Math.hypot(plan.distance, point[1] - y) };
  }

  /* The closest point on any live structure, with how far away it was. Snapping is
     what turns a rough click into the shared node the export depends on. */
  function nearestOnPile(project, point) {
    var best = null;
    livePiles(project).forEach(function (beam) {
      var found = beam.kind === 'panel'
        ? nearestOnPanel(beam, point)
        : nearestOnPolyline(beam.points || [], point);
      if (found && (!best || found.distance < best.distance)) best = found;
    });
    return best;
  }

  function nextId(list, prefix) {
    var used = {};
    (list || []).forEach(function (item) { used[item.id] = true; });
    var number = 1;
    while (used[prefix + number]) number += 1;
    return prefix + number;
  }

  function unavailableMessage() {
    return 'Open or create a project first.';
  }

  /* A picked point in the dimension this project's anchors live in: `(x, z)` in a
     section, `(x, y, z)` in space. The drawing tools always hand over three
     numbers, so the section drops the one it has no room for. */
  function nativePoint(project, point) {
    return spatial(project)
      ? [point[0], point[1] === undefined ? 0 : point[1],
         point[2] === undefined ? 0 : point[2]]
      : [point[0], point[1]];
  }

  /* Whether a free anchor end may be at `point` (core/model/drafts.py `_inside`). A
     fixed end may be anywhere. */
  function insideDomain(project, point) {
    // The extent, not the domain: an anchor may be tied into a drawn embankment that
    // stands above `y_top`. Mirrors the server's `Project.extent`. In a section the top
    // is open: soil may still be added there.
    // By the point's own width: a 2D anchor kept in a 3D project is still checked as
    // drawn, in its section, as the server does.
    var d = extent(project);
    if (point.length === 2) {
      return point[0] >= d.x0 && point[0] <= d.x1 && point[1] >= d.y_bottom;
    }
    return point[0] >= d.x0 && point[0] <= d.x1
      && point[1] >= d.y_bottom && point[1] <= d.y_top
      && point[2] >= d.z0 && point[2] <= d.z1;
  }

  /* `tailEnd` and `headEnd` are what the ends are joined to (ANCHOR_ENDS); left out,
     an end is free inside the model and fixed outside it, as no soil can hold it there
     (`outsideNote` says so). */
  function draftFromPoints(project, points, tailEnd, headEnd) {
    if (!available(project)) throw new Error(unavailableMessage(project));
    if (!points || points.length !== 2) {
      throw new Error('An anchor needs a head and a tail.');
    }
    var ends = points.map(function (p) { return nativePoint(project, p); });
    if (!ends.every(function (p) { return p.every(Number.isFinite); })) {
      throw new Error('Every anchor coordinate must be a number.');
    }
    var head = snapHead(project, ends[0], headEnd).map(round);
    var tail = ends[1];
    var headAt = headEnd !== undefined ? headEnd
      : insideDomain(project, head) ? 'free' : 'fixed';
    var end = tailEnd !== undefined ? tailEnd
      : insideDomain(project, tail) ? 'free' : 'fixed';
    var problem = headProblem(project, head, headAt);
    if (problem) throw new Error(problem);
    if (head.every(function (value, axis) { return value === tail[axis]; })) {
      throw new Error('An anchor must have a non-zero length.');
    }
    problem = tailEndProblem(project, end, tail);
    if (problem) throw new Error(problem);
    var id = nextId(project.anchors || [], 'anchor_');
    var existing = (project.anchor_sections || [])[0];
    return {
      id: id,
      name: 'Anchor ' + id.slice('anchor_'.length),
      kind: spatial(project) ? 'anchor3d' : 'anchor',
      section: existing ? existing.id : 'tendon_1',
      head: head, tail: tail.map(round),
      // TRUSS_PRESTRESS_PK2, a stress in the project's units: none until it is typed.
      prestress: 0,
      // A free end is attached to the mesh; a fixed one is held in place.
      head_end: headAt,
      tail_end: end,
      active: true
    };
  }

  /* Millimetre precision: a snapped head that reads 11.999999999 in the property
     grid looks like a bug, and the server matches the pile to 1e-6 m. */
  function round(value) { return Math.round(value * 1e6) / 1e6; }

  /* A new anchor: 8 m back and 6 m down from its head, 10 m long at about 37 degrees
     (core/model/drafts.py `ANCHOR_RUN`, `ANCHOR_DROP`). */
  var ANCHOR_RUN = 8, ANCHOR_DROP = 6;

  /* The tail of a new anchor from `head` (core/model/drafts.py `_raked`): back and
     down into the longer side of the domain -- away from the pit, which is the shorter
     side about a wall -- on whole metres, kept inside it. */
  function raked(d, head) {
    var into = (d.x1 - head[0]) >= (head[0] - d.x0) ? 1 : -1;
    var tail = head.slice();
    tail[0] = Math.max(d.x0, Math.min(d.x1, Math.round(head[0] + into * ANCHOR_RUN)));
    tail[1] = Math.max(d.y_bottom, Math.min(d.y_top, Math.round(head[1] - ANCHOR_DROP)));
    return tail;
  }

  /* The coordinate-first path: raking back and down from the pile, the usual ground
     anchor, which the user then edits. With no structure the head is 2 m below the
     top of the soil in the middle of the domain. */
  function draft(project) {
    if (!available(project)) throw new Error(unavailableMessage(project));
    var d = project.domain;
    var pile = livePiles(project)[0];
    var head;
    if (!pile) {
      head = [(d.x0 + d.x1) / 2, Math.max(d.y_bottom, d.y_top - 2)];
      if (spatial(project)) head.push((d.z0 + d.z1) / 2);
    } else if (!spatial(project)) {
      var top = pile.points[0], toe = pile.points[pile.points.length - 1];
      head = [top[0], top[1] + (toe[1] - top[1]) * 0.25];
    } else {
      // In space the head sits a quarter of the way down the structure, at the middle
      // of a wall's run or of a member's length -- the same ground anchor, one
      // dimension up.
      head = pile.kind === 'panel' ? midOfPanel(pile) : midOfMember(pile);
    }
    return draftFromPoints(project, [head, raked(d, head)]);
  }

  /* A quarter of the way down the wall, halfway along its footprint. */
  function midOfPanel(panel) {
    var first = panel.footprint[0];
    var last = panel.footprint[panel.footprint.length - 1];
    return [(first[0] + last[0]) / 2,
            panel.y_top + (panel.y_toe - panel.y_top) * 0.25,
            (first[1] + last[1]) / 2];
  }

  function midOfMember(member) {
    var top = member.points[0];
    var toe = member.points[member.points.length - 1];
    return [top[0], top[1] + (toe[1] - top[1]) * 0.25, top[2]];
  }

  function sectionsFor(project, anchor) {
    var list = copy((project && project.anchor_sections) || []);
    if (!list.some(function (s) { return s.id === anchor.section; })) {
      list.push(Object.assign({ id: anchor.section }, defaultSection()));
    }
    return list;
  }

  function validate(anchor, project) {
    if (!anchor.name || !anchor.name.trim()) return 'Name cannot be empty.';
    if (!anchor.section) return 'An anchor needs a tendon.';
    var width = anchor.kind === 'anchor3d' ? 3 : 2;
    var ends = [anchor.head, anchor.tail];
    if (!ends.every(function (p) {
      return p && p.length === width && p.every(Number.isFinite);
    })) {
      return 'Every anchor coordinate must be a number.';
    }
    if (anchor.head.every(function (v, axis) { return v === anchor.tail[axis]; })) {
      return 'An anchor must have a non-zero length.';
    }
    if (!Number.isFinite(anchor.prestress)) return 'Prestress must be a number.';
    var target = project || App.PROJECT;
    if (!target) return null;
    return headProblem(target, anchor.head, anchor.head_end)
      || tailEndProblem(target, anchor.tail_end, anchor.tail);
  }

  /* Why an anchor cannot start at `head`, or null (core/model/drafts.py
     `head_problem`). A fixed head may be anywhere; a free one, which a head that does
     not say is, must be inside the model. On no structure it is a
     node of the soil mesh, but it may be drawn where there is no soil yet -- above the
     ground, or in a project with no soil at all -- as a free tail may: whether there
     is soil there is only known once the model is built, and the export says so if
     there is not. */
  function headProblem(project, head, headEnd) {
    if (headEnd !== undefined && ANCHOR_ENDS.indexOf(headEnd) < 0) {
      return 'The head end is free or fixed.';
    }
    return freeEndProblem(project, 'head', headEnd === undefined ? 'free' : headEnd, head);
  }

  /* Why the `end` of an anchor cannot be free at `point`, or null
     (core/model/drafts.py `_free_end_problem`). */
  function freeEndProblem(project, end, kind, point) {
    if (kind === 'fixed' || insideDomain(project, point)) return null;
    return 'A free ' + end + ' must stay inside the model domain. To put the ' + end
      + ' outside, make the ' + end + ' end fixed.';
  }

  /* What to say of a new anchor with a fixed end outside the model, where an end starts
     fixed, or null (core/model/drafts.py `anchor_outside_note`, word for word). */
  function outsideNote(project, anchor) {
    var names = ['head', 'tail'].filter(function (end) {
      return anchor[end + '_end'] === 'fixed' && !insideDomain(project, anchor[end]);
    });
    if (!names.length) return null;
    var one = names.length === 1;
    return 'The ' + names.join(' and ') + ' of anchor ' + anchor.id + (one ? ' is' : ' are')
      + ' outside the model, so ' + (one ? 'it is' : 'they are') + ' fixed (held in place).';
  }

  /* What an anchor end is joined to (core/model/schemas.py `AnchorEnd`). A new anchor
     has both ends free. A record that does not say has a free head and a fixed tail,
     as every anchor had before the choice existed. */
  var ANCHOR_ENDS = ['free', 'fixed'];
  var END_LABELS = { free: 'Free (attached to the mesh)', fixed: 'Fixed (held in place)' };

  /* Why `tailEnd` cannot be used with this tail, or null (core/model/drafts.py
     `tail_end_problem`). A fixed tail may be anywhere, and one that does not say is
     fixed. A free tail must be inside the model. It is a node of the soil mesh, but it may be drawn
     where there is no soil yet: whether there is soil there is only known once the
     model is built, and the export says so if there is not. */
  function tailEndProblem(project, tailEnd, tail) {
    if (tailEnd === undefined) return null;
    if (ANCHOR_ENDS.indexOf(tailEnd) < 0) return 'The tail end is free or fixed.';
    return freeEndProblem(project, 'tail', tailEnd, tail);
  }

  /* Whether the head of `anchor` is on a live structure of its own kind, whose node it
     then shares (core/model/schemas.py `Project.anchor_on_structure`). */
  function onStructure(project, anchor) {
    var wanted = anchor.kind === 'anchor3d' ? ['panel', 'member'] : ['beam'];
    return ((project && project.beams) || []).some(function (beam) {
      if (beam.active === false || wanted.indexOf(beam.kind || 'beam') < 0) return false;
      var found = beam.kind === 'panel' ? nearestOnPanel(beam, anchor.head)
                                        : nearestOnPolyline(beam.points || [], anchor.head);
      return !!found && found.distance <= 1e-6;
    });
  }

  /* Whether there is any soil yet: a layer, or a part that is soil, with a material
     or none yet (`Project.has_soil`, `CustomPart.soil`). */
  function hasSoil(project) {
    return ((project && project.layers) || []).length > 0
      || ((project && project.custom_parts) || []).some(function (part) {
        return !!(part.soil || part.mat);
      });
  }

  /* A warning, not a refusal, for an active anchor with a free end joined to the soil
     where there is no soil yet: in a project with no soil, or above the top of the
     model (core/model/drafts.py `anchor_soil_warning`, word for word). The anchor is
     saved all the same, since the soil may come later; the export refuses it if
     there is still no soil there. Null when there is nothing to say. */
  function soilWarning(project, anchor) {
    if (!project || !anchor || anchor.active === false) return null;
    var ends = [];
    if ((anchor.head_end || 'free') === 'free' && !onStructure(project, anchor)) {
      ends.push(['head', anchor.head]);
    }
    if (anchor.tail_end === 'free') ends.push(['tail', anchor.tail]);
    var soil = hasSoil(project);
    if (soil) {
      var top = extent(project).y_top;
      ends = ends.filter(function (end) { return end[1][1] > top; });
    }
    if (!ends.length) return null;
    var one = ends.length === 1;
    var names = ends.map(function (end) { return end[0]; }).join(' and ');
    var where = soil ? 'above the soil' : 'joined to the soil, but there is no soil yet';
    var fix = one && soil ? 'move the ' + names + ' down, or make the ' + names + ' end fixed'
      : one ? 'or make the ' + names + ' end fixed'
      : soil ? 'move them down, or make those ends fixed'
      : 'or make those ends fixed';
    return 'The free ' + names + ' of anchor ' + anchor.id + ' ' + (one ? 'is' : 'are')
      + ' ' + where + '. Before you calculate, add soil' + (soil ? ' there' : '') + ', '
      + fix + '.';
  }

  function validateSection(section) {
    if (!section.name || !section.name.trim()) return 'Tendon name cannot be empty.';
    if (!(section.spacing > 0)) return 'Tendon spacing must be greater than zero.';
    // DENSITY may be zero, as on the server: a tendon is often modelled massless.
    var problem = App.PropertySets.validate('anchor', section);
    if (problem) return problem;
    // Null is the honest value for a tendon, which takes no compression at all.
    var limits = ['tension_limit', 'compression_limit'];
    for (var j = 0; j < limits.length; j += 1) {
      var limit = section[limits[j]];
      if (limit !== null && limit !== undefined && !(limit > 0)) {
        return 'A ' + limits[j].replace('_', ' ') + ' must be greater than zero.';
      }
    }
    return null;
  }

  function patch(body, describe) {
    return App.Api.patch('/api/project/structures', body)
      .then(function (response) {
        App.Model.apply(response.project);
        return App.Viewport.refresh();
      })
      .then(function () {
        if (App.Explorer && App.state) App.Explorer.mountTree(App.state.mode);
        if (App.Command && App.Command.ok) App.Command.ok(describe);
        return true;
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
              App.Command.err('Could not save anchor: ' + error.message);
            }
            throw error;
          }, function () {
            if (App.Command && App.Command.err) {
              App.Command.err('Could not save anchor: ' + error.message);
            }
            throw error;
          });
      });
  }

  /* The piles are deliberately not resent: an omitted collection means "unchanged"
     to the structures endpoint, so an anchor edit cannot disturb the wall. */
  function save(anchor, tendons) {
    var problem = validate(anchor, App.PROJECT);
    if (problem) return Promise.reject(new Error(problem));
    var library = tendons || sectionsFor(App.PROJECT, anchor);
    for (var i = 0; i < library.length; i += 1) {
      var bad = validateSection(library[i]);
      if (bad) return Promise.reject(new Error(bad));
    }
    var anchors = copy(storedAnchors());
    var at = anchors.findIndex(function (item) { return item.id === anchor.id; });
    if (at < 0) anchors.push(copy(anchor)); else anchors[at] = copy(anchor);

    return patch({ loads: copy(storedLoads()), anchors: anchors,
                   anchor_sections: library },
                 'Saved anchor ' + anchor.name + '.')
      .then(function () {
        if (App.selectObject) App.selectObject(anchor.id, 'tree');
        var warning = soilWarning(App.PROJECT, anchor);
        if (warning && App.Command) App.Command.note(warning);
        return anchor;
      });
  }

  function remove(id) {
    var anchor = collection().filter(function (item) { return item.id === id; })[0];
    if (!anchor) return Promise.resolve(false);
    var anchors = copy(storedAnchors()).filter(function (item) { return item.id !== id; });
    if (App.state && App.state.selection === id && App.selectObject) App.selectObject(null);
    return patch({ loads: copy(storedLoads()), anchors: anchors,
                   anchor_sections: copy(sections()) },
                 'Deleted anchor ' + anchor.name + '.');
  }

  function sectionOf(anchor) {
    return sections().filter(function (s) { return s.id === anchor.section; })[0]
      || Object.assign({ id: anchor.section }, defaultSection());
  }

  function isAnchorKey(key) {
    return collection().some(function (anchor) { return anchor.id === key; });
  }

  /* Both work off the last coordinate being the level, which is true of a 2D
     `(x, z)` and of a 3D `(x, y, z)` alike: the rake of a tie is measured from the
     horizontal in either. */
  function length(anchor) {
    return Math.sqrt(anchor.head.reduce(function (sum, value, axis) {
      var d = anchor.tail[axis] - value;
      return sum + d * d;
    }, 0));
  }

  function inclination(anchor) {
    var last = anchor.head.length - 1;
    var drop = anchor.head[last] - anchor.tail[last];
    var run = Math.sqrt(anchor.head.slice(0, last).reduce(function (sum, value, axis) {
      var d = anchor.tail[axis] - value;
      return sum + d * d;
    }, 0));
    return Math.atan2(drop, run) * 180 / Math.PI;
  }

  function input(value) {
    return App.UI.el('input.mesh-setting-control', {
      type: 'number', step: '0.1', value: String(value)
    });
  }

  /* A text box for a Kratos variable, as in beams.js: it may be a flag, a list or a
     name as well as a number (App.PropertySets.parse). */
  function variableInput(value) {
    return App.UI.el('input.mesh-setting-control', {
      type: 'text', value: App.PropertySets.format(value)
    });
  }

  /* A typed head a little off the structure is moved onto it, as a picked one is
     (draftFromPoints); further away it is left where it is, for validate to refuse. A
     fixed head is held in place, so it is never moved. */
  function snapHead(project, head, headEnd) {
    if (headEnd === 'fixed') return head;
    var snapped = nearestOnPile(project, head);
    if (!snapped || snapped.distance > SNAP_DISTANCE) return head;
    return snapped.point.map(round);
  }

  /* The window the Create anchor tool and the Edit anchor… button open, as the sheet
     pile's does (beams.js `open`): a name, both ends and what each is joined to, the
     prestress, whether it is active, and the numbers of its tendon. Editing the tendon
     here edits the shared tendon, as the Selection explorer's own fields do. */
  /* In a tab that shows a stage, the window chooses the tendon -- the material -- the
     anchor is made of from that stage on, and its prestress there
     (App.Model.stagedMaterial); the tendon's numbers are changed in the Structural
     materials window, and its name, ends and Active are its own in every stage. */
  function open(source) {
    if (!App.Dialogs || !App.Dialogs.open) return;
    var anchor = copy(source);
    if (ANCHOR_ENDS.indexOf(anchor.head_end) < 0) anchor.head_end = 'free';
    if (ANCHOR_ENDS.indexOf(anchor.tail_end) < 0) anchor.tail_end = 'fixed';
    var original = copy(anchor);
    var editing = collection().some(function (item) { return item.id === anchor.id; });
    var library = sectionsFor(App.PROJECT, anchor);
    var staged = editing && App.Model && App.Model.stagedMaterial
      ? App.Model.stagedMaterial(anchor.id) : null;
    var section = copy(library.filter(function (s) { return s.id === anchor.section; })[0]
                       || library[0]);
    var axes = anchor.kind === 'anchor3d' ? ['x', 'y', 'z'] : ['x', 'y'];
    var el = App.UI.el, controls = {}, ends = { head: [], tail: [] }, sectionControls = {};
    var shell, message, note;

    /* The soil warning for what the window holds now, kept up to date as the ends and
       their kinds are edited: it says so before Save, and does not stop it. */
    function refreshNote() {
      var shown = Object.assign({}, anchor, {
        head_end: controls.head_end.value, tail_end: controls.tail_end.value,
        active: controls.active.checked
      });
      ['head', 'tail'].forEach(function (end) {
        shown[end] = ends[end].map(function (control) { return Number(control.value); });
      });
      shown.head = snapHead(App.PROJECT, shown.head, shown.head_end);
      note.textContent = soilWarning(App.PROJECT, shown) || '';
    }

    function submit() {
      anchor.name = controls.name.value.trim();
      ['head', 'tail'].forEach(function (end) {
        anchor[end] = ends[end].map(function (control) { return Number(control.value); });
      });
      anchor.head_end = controls.head_end.value;
      anchor.tail_end = controls.tail_end.value;
      anchor.head = snapHead(App.PROJECT, anchor.head, anchor.head_end);
      anchor.active = controls.active.checked;
      if (staged) return submitStaged();
      anchor.prestress = Number(controls.prestress.value);
      section.variables = section.variables || {};
      Object.keys(sectionControls).forEach(function (key) {
        if (key === 'spacing') { section.spacing = Number(sectionControls[key].value); return; }
        var value = App.PropertySets.parse(sectionControls[key].value);
        if (value === undefined) delete section.variables[key];
        else section.variables[key] = value;
      });
      var problem = validate(anchor, App.PROJECT) || validateSection(section);
      if (problem) { message.textContent = problem; return; }
      var tendons = library.map(function (s) { return s.id === section.id ? section : s; });
      return save(anchor, tendons).then(function () { shell.close(); }, function (error) {
        message.textContent = error.message;
      });
    }

    /* In a stage: the anchor itself where it changed, then the tendon and the
       prestress chosen as the stage's (App.commitStagedStructure). */
    function submitStaged() {
      var problem = validate(anchor, App.PROJECT);
      var prestress = Number(controls.prestress.value);
      if (!problem && !Number.isFinite(prestress)) problem = 'The prestress must be a number.';
      if (problem) { message.textContent = problem; return; }
      var moved = JSON.stringify(anchor) !== JSON.stringify(original);
      var edit = { structure: anchor.id, stageId: staged.stageId, stageName: staged.stageName };
      if (controls.material.value !== staged.section) edit.section = controls.material.value;
      if (prestress !== staged.prestress) edit.prestress = prestress;
      return (moved ? save(anchor, library) : Promise.resolve()).then(function () {
        if (!App.commitStagedStructure) return null;
        return App.commitStagedStructure(edit);
      }).then(function () { shell.close(); }, function (error) {
        message.textContent = error.message;
      });
    }

    shell = App.Dialogs.open({
      title: (editing ? 'Edit ' : 'Create ') + 'anchor'
        + (staged ? ' in ' + staged.stageName : ''),
      width: 560, height: anchor.kind === 'anchor3d' ? 900 : 850,
      buttons: [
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

        if (staged) {
          row('Stage', el('div', { text: staged.stageName }),
              "The prestress and the material are this anchor's from " + staged.stageName
              + ' on. Its name, ends and Active are its own in every stage.');
        }

        controls.name = el('input.mesh-setting-control', { type: 'text', value: anchor.name });
        row('Name', controls.name, 'Shown in the Model explorer and Kratos submodel part.');

        // Each end's coordinates, then what that end is joined to. A free head is
        // moved onto the nearest structure on Save (snapHead).
        var endHelp = {
          head: 'Free: a node of the structure within 1 m, or else of the soil. '
            + 'Fixed: held in place, also outside the model.',
          tail: 'Free: a node of the soil. Fixed: held in place, also outside the model.'
        };
        [['head', 'Head'], ['tail', 'Tail']].forEach(function (end) {
          anchor[end[0]].forEach(function (value, axis) {
            var control = input(value);
            ends[end[0]].push(control);
            row(end[1] + ' ' + axes[axis], control, 'World ' + axes[axis] + ' [m].');
          });
          var key = end[0] + '_end';
          controls[key] = el('select.mesh-setting-control');
          ANCHOR_ENDS.forEach(function (value) {
            controls[key].appendChild(el('option', { value: value, text: END_LABELS[value] }));
          });
          controls[key].value = anchor[key];
          row(end[1] + ' end', controls[key], endHelp[end[0]]);
        });
        // Under the ends it is about, so it is seen without scrolling.
        note = el('div.mesh-settings-note');
        row('', note, '');

        controls.prestress = input(staged && staged.prestress !== undefined
          ? staged.prestress : anchor.prestress);
        row('TRUSS_PRESTRESS_PK2', controls.prestress,
            '[' + App.Units.label('stress') + '] Positive in tension.'
            + (staged ? ' From ' + staged.stageName + ' on.' : ''));

        controls.active = el('input.mesh-setting-control', { type: 'checkbox' });
        controls.active.checked = anchor.active !== false;
        row('Active', controls.active,
            'Inactive anchors remain in the project but are not exported.');

        // In a stage: the tendon it is made of there, its numbers in the Structural
        // materials window.
        if (staged) {
          controls.material = el('select.mesh-setting-control');
          library.forEach(function (each) {
            controls.material.appendChild(el('option', { value: each.id,
                                                         text: each.name || each.id }));
          });
          controls.material.value = staged.section;
          row('Material', controls.material, 'From ' + staged.stageName + ' on. Its numbers '
              + 'are changed in Structures > Structural materials…, for everything made of it.');
          message = el('div.mesh-settings-message');
          row('', message, '');
          return;
        }

        // The tendon's Kratos variables, by Kratos' names and in the project's units.
        App.PropertySets.names('anchor', section,
                               App.PROJECT && App.PROJECT.dimension).forEach(function (key) {
          var control = variableInput((section.variables || {})[key]);
          sectionControls[key] = control;
          var unit = App.Units.variableLabel(key);
          row(key, control, unit ? '[' + unit + ']' : '');
        });
        if (anchor.kind !== 'anchor3d') {
          var spacing = input(section.spacing);
          sectionControls.spacing = spacing;
          row('Spacing', spacing,
              'Out-of-plane centres [m]; a 2D section smears the anchor over them.');
        }

        message = el('div.mesh-settings-message');
        row('', message, '');
        form.addEventListener('input', refreshNote);
        form.addEventListener('change', refreshNote);
        refreshNote();
      }
    });
    return shell;
  }

  function start() {
    if (!App.PROJECT) return;
    if (!available(App.PROJECT)) {
      if (App.Command) App.Command.note(unavailableMessage(App.PROJECT));
      return;
    }
    return open(draft(App.PROJECT));
  }

  /* The Create anchor tool in the 2D section: click the head, then the tail; "x y" in
     the command box places each too (App.DrawInput). A head within SNAP_DISTANCE of a
     sheet pile lands on it (`draftFromPoints`). The window opens on what was drawn. In
     the solid model there is no plane to click on, so the window opens straight away
     (`start`). */
  function draw() {
    var project = App.PROJECT;
    if (!project) return;
    if (!available(project)) {
      if (App.Command) App.Command.note(unavailableMessage(project));
      return;
    }
    if (spatial(project) || !App.DrawInput || !App.DrawInput.start) return start();
    App.DrawInput.start('load', {
      count: 2,
      // Where it was clicked, not on the ground as a line load's ends are.
      atPointer: true,
      noun: 'anchor (click the head, then the tail)',
      onComplete: function (points) {
        var anchor;
        try {
          anchor = draftFromPoints(App.PROJECT, points.map(function (p) {
            return [p[0], p[1]];
          }));
        } catch (error) {
          if (App.Command) App.Command.err(error.message);
          return null;
        }
        var note = outsideNote(App.PROJECT, anchor);
        if (note && App.Command) App.Command.note(note);
        return open(anchor);
      }
    });
  }

  function edit(id) {
    var anchor = collection().filter(function (item) { return item.id === id; })[0];
    if (!anchor) return;
    return open(anchor);
  }

  return {
    available: available, draft: draft, draftFromPoints: draftFromPoints,
    nearestOnPile: nearestOnPile, nearestOnPanel: nearestOnPanel,
    nearestOnPolyline: nearestOnPolyline, spatial: spatial, livePiles: livePiles,
    unavailableMessage: unavailableMessage,
    sectionsFor: sectionsFor, sectionOf: sectionOf,
    validate: validate, validateSection: validateSection, soilWarning: soilWarning,
    outsideNote: outsideNote,
    save: save, remove: remove, start: start, draw: draw, edit: edit, open: open,
    isAnchorKey: isAnchorKey, length: length, inclination: inclination,
    defaultSection: defaultSection, ANCHOR_ENDS: ANCHOR_ENDS, END_LABELS: END_LABELS

  };
})();
