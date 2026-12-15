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

   A 2D anchor's tail may also be grouted (`tail_end: "grouted"`): its last
   `grout_length` metres are a grout body of a grout material (`grout`, the
   Structural materials window's Grout tab), tied to the soil along its length
   by a line interface; the rest, from the head, is the free length. The
   prestress is the free length's. In the viewport the grout body is drawn as a
   thick stretch of the tie (App.StructureGlyphs). The grout's contact with the soil
   is derived from the soil or is an interface material, which the anchor window
   shows the numbers of and can make one of (New interface material…), saved with the
   anchor.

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

  /* A 150 mm grout body, its contact elastic and derived from the soil it runs through
     (core/model/drafts.py SECTION_DEFAULTS_SI["grout"]). */
  function defaultGroutSection() {
    return Object.assign({ name: 'Grout body', diameter: 0.15, interface: null,
                           contact_law: GROUT_ELASTIC },
                         App.PropertySets.defaults('grout'));
  }

  function groutSections() {
    return App.GROUT_SECTIONS || (App.PROJECT && App.PROJECT.grout_sections) || [];
  }

  /* The grout library to save with `anchor`: `library`, or the project's, with a
     default grout added under the id a grouted anchor names when there is none by it. */
  function groutsFor(project, anchor, library) {
    var list = copy(library || (project && project.grout_sections) || groutSections());
    if (anchor.tail_end === 'grouted' && anchor.grout
        && !list.some(function (g) { return g.id === anchor.grout; })) {
      list.push(Object.assign({ id: anchor.grout }, defaultGroutSection()));
    }
    return list;
  }

  /* A new grouted tail's grout length: a third of the anchor, on whole metres, at least
     one metre and leaving one metre free where the anchor is long enough for both. */
  function defaultGroutLength(anchor) {
    var whole = length(anchor);
    var third = Math.max(1, Math.round(whole / 3));
    return third < whole - GROUT_FREE_MINIMUM ? third : Math.round(whole * 500) / 1000;
  }

  /* Makes `anchor` grouted, with a grout and a grout length if it has none yet. */
  function groutTail(anchor, project) {
    anchor.tail_end = 'grouted';
    if (!anchor.grout) {
      var first = ((project && project.grout_sections) || groutSections())[0];
      anchor.grout = first ? first.id : 'grout_1';
    }
    if (!(anchor.grout_length > 0)) anchor.grout_length = defaultGroutLength(anchor);
    return anchor;
  }

  /* The Grout choice of the anchor window that makes a new grout material. */
  var NEW_GROUT = '\u0000new grout';

  /* The first `stem`N not in `list`, as the Structural materials window names one. */
  function freeId(list, stem) {
    var n = 1;
    while (list.some(function (each) { return each.id === stem + n; })) n += 1;
    return stem + n;
  }

  function freeGroutId(list) { return freeId(list, 'grout_'); }

  /* The Grout contact choice of the anchor window that makes a new interface material,
     for a contact with numbers of its own. */
  var NEW_INTERFACE = '\u0000new interface';

  /* The project's interface materials, which a grout's contact may be one of. */
  function interfaceSections() {
    return (App.PROJECT && App.PROJECT.interface_sections) || [];
  }

  /* A new interface material, not in `list`, for the contact of the grout material
     `grout`: the default contact, which derives what it leaves out from the soil the
     body runs through. */
  function newGroutInterface(list, grout) {
    var made = Object.assign({ id: freeId(list, 'interfacesection_') },
                             App.Interfaces.defaultSection());
    made.name = (grout && grout.name ? grout.name : 'Grout') + ' contact';
    return made;
  }

  /* Metres: the shortest free length a grouted anchor keeps (core/model/schemas.py
     `GROUT_FREE_MINIMUM`). */
  var GROUT_FREE_MINIMUM = 0.01;

  /* Where the grout body of `anchor` begins: `grout_length` back from the tail. */
  function groutStart(anchor) {
    var fraction = anchor.grout_length / length(anchor);
    return anchor.tail.map(function (value, axis) {
      return value + (anchor.head[axis] - value) * fraction;
    });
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

  /* Whether the head of `anchor` is on a live structure of its own kind -- a sheet
     pile for a 2D anchor, a wall or a member for a 3D one -- whose node it then
     shares (core/model/schemas.py `Project.anchor_on_structure`). */
  function onStructure(project, anchor) {
    var wanted = anchor.kind === 'anchor3d' ? ['panel', 'member'] : ['beam'];
    return ((project && project.beams) || []).some(function (beam) {
      if (beam.active === false || wanted.indexOf(beam.kind || 'beam') < 0) return false;
      var found = beam.kind === 'panel' ? nearestOnPanel(beam, anchor.head)
                                        : nearestOnPolyline(beam.points || [], anchor.head);
      return !!found && found.distance <= 1e-6;
    });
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

  function insideDomain(project, point) {
    // The extent, not the domain: an anchor may be tied into a drawn embankment that
    // stands above `y_top`. Mirrors the server's `Project.extent`. In a section the top
    // is free: a strut from the part of a pile above the ground ends at a fixed point
    // in the air.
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
     an end is free. */
  function draftFromPoints(project, points, tailEnd, headEnd) {
    var end = tailEnd === undefined ? 'free' : tailEnd;
    var headAt = headEnd === undefined ? 'free' : headEnd;
    if (!available(project)) throw new Error(unavailableMessage(project));
    if (!points || points.length !== 2) {
      throw new Error('An anchor needs a head and a tail.');
    }
    var ends = points.map(function (p) { return nativePoint(project, p); });
    if (!ends.every(function (p) { return p.every(Number.isFinite); })) {
      throw new Error('Every anchor coordinate must be a number.');
    }
    var head = snapHead(project, ends[0], headAt).map(round);
    var tail = ends[1];
    if (!insideDomain(project, head) || !insideDomain(project, tail)) {
      throw new Error('The anchor must stay inside the model domain.');
    }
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
  function figures(value) { return String(Number(value.toPrecision(4))); }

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
    if (!insideDomain(target, anchor.head) || !insideDomain(target, anchor.tail)) {
      return 'The anchor must stay inside the model domain.';
    }
    var headEnd = anchor.head_end === undefined ? 'free' : anchor.head_end;
    if (ANCHOR_ENDS.indexOf(headEnd) < 0) return 'The head end is free or fixed.';
    if (anchor.tail_end === 'grouted') {
      var grouted = groutProblem(target, anchor);
      if (grouted) return grouted;
    }
    // A free head on no structure is a node of the soil mesh (headProblem).
    if (headEnd === 'free' && !onStructure(target, anchor)
        && anchor.head[1] > extent(target).y_top) {
      return HEAD_IN_AIR;
    }
    return tailEndProblem(target, anchor.tail_end, anchor.tail);
  }

  var HEAD_IN_AIR = 'An anchor head on no structure must be in the soil. Move the head '
    + 'down, onto a structure, or make the head end fixed.';

  /* Why an anchor cannot start at `head`, or null (core/model/drafts.py
     `head_problem`). A free head on no structure is a node of the soil mesh, so it has
     to be where soil can be, as a free tail does. A fixed head is held in place and may
     be anywhere in the model. */
  function headProblem(project, head, headEnd) {
    if (headEnd !== undefined && ANCHOR_ENDS.indexOf(headEnd) < 0) {
      return 'The head end is free or fixed.';
    }
    if (!project || headEnd === 'fixed') return null;
    var on = nearestOnPile(project, head);
    if (on && on.distance <= 1e-6) return null;
    if (head[1] > extent(project).y_top) return HEAD_IN_AIR;
    return null;
  }

  /* What an anchor end is joined to (core/model/schemas.py `AnchorEnd`). A new anchor
     has both ends free. A record that does not say has a free head and a fixed tail,
     as every anchor had before the choice existed. */
  var ANCHOR_ENDS = ['free', 'fixed'];
  /* A 2D anchor's tail may also be grouted (core/model/schemas.py `TailEnd`). */
  var TAIL_ENDS = ['free', 'fixed', 'grouted'];
  var END_LABELS = { free: 'Free (attached to the mesh)', fixed: 'Fixed (held in place)',
                     grouted: 'Grouted (a grout body tied to the soil)' };

  /* The choices for the `key` end of `anchor`: a 2D anchor's tail may be grouted. */
  function endsFor(anchor, key) {
    return key === 'tail_end' && anchor.kind !== 'anchor3d' ? TAIL_ENDS : ANCHOR_ENDS;
  }

  /* Why `tailEnd` cannot be used with this tail, or null (core/model/drafts.py
     `tail_end_problem`). A free tail is a node of the soil mesh, so it has to be where
     soil can be; in a section the top is otherwise open, for a fixed strut end in the
     air. Whether there really is soil there is only known once the model is built, and
     the export says so if there is not. */
  function tailEndProblem(project, tailEnd, tail) {
    if (tailEnd === undefined || tailEnd === 'grouted') return null;
    if (ANCHOR_ENDS.indexOf(tailEnd) < 0) return 'The tail end is free, fixed or grouted.';
    if (tailEnd === 'free' && project && tail[1] > extent(project).y_top) {
      return 'A free anchor tail must be in the soil. Move the tail down, '
        + 'or make the tail end fixed.';
    }
    return null;
  }

  /* Why a grouted `anchor` cannot be, or null (core/model/schemas.py `Anchor`,
     `Project._check_grouted_anchors`). */
  function groutProblem(project, anchor) {
    if (anchor.kind === 'anchor3d') return 'Only an anchor in a 2D section can be grouted.';
    if (!anchor.grout) return 'A grouted anchor needs a grout material.';
    var grout = anchor.grout_length;
    if (!Number.isFinite(grout) || !(grout > 0)) {
      return 'The grout length must be a number greater than zero.';
    }
    var whole = length(anchor);
    if (!(grout < whole - GROUT_FREE_MINIMUM)) {
      return 'The grout length must leave a free length: the anchor is '
        + (Math.round(whole * 1000) / 1000) + ' m long.';
    }
    var top = project ? extent(project).y_top : Infinity;
    if (groutStart(anchor)[1] > top || anchor.tail[1] > top) {
      return 'A grout body must be in the soil: it is tied to the soil along its length.';
    }
    return null;
  }

  /* Square metres and metres: a grout body's section and its skin per metre of its
     length, per anchor, both of its diameter (core/model/schemas.py `GroutSection`). */
  function groutArea(section) {
    var d = Number(section && section.diameter) || 0;
    return Math.PI * d * d / 4;
  }

  function groutPerimeter(section) {
    return Math.PI * (Number(section && section.diameter) || 0);
  }

  /* What the export writes for a grout body in a 2D section: its area and perimeter
     over the tendon's out-of-plane `spacing`, per metre of wall
     (core/kratos/writer.py `_grout_truss`, `_grout_contact`). */
  function groutSmeared(section, spacing) {
    return { area: groutArea(section) / spacing, perimeter: groutPerimeter(section) / spacing };
  }

  /* The laws of a grout body's contact derived from the soil (core/model/schemas.py
     `GroutSection.contact_law`), as App.Interfaces names them: elastic, or Coulomb, which
     slips at the soil's strength reduced by its Rinter. The second Coulomb name is the
     one Kratos builds before 2026-10 register. */
  var GROUT_ELASTIC = 'GeoIncrementalLinearElasticInterfaceLaw';
  var GROUT_COULOMB = 'GeoInterfaceCoulombLawPlaneStrain';
  var GROUT_COULOMBS = [GROUT_COULOMB, 'GeoInterfaceCoulombWithTensionCutOff'];

  /* The Contact choice of a Coulomb contact derived from the soil; '' is an elastic one,
     and any other the id of an interface material. */
  var COULOMB_CONTACT = '\u0000coulomb';

  /* The contacts a grout body is offered: one derived from the soil, elastic or
     Coulomb, or one of the interface materials `interfaces`. */
  function groutContacts(interfaces) {
    return [{ value: '', text: 'Elastic, from the soil' },
            { value: COULOMB_CONTACT, text: 'Coulomb, from the soil' }].concat(
      (interfaces || []).map(function (each) {
        return { value: each.id, text: each.name || each.id };
      }));
  }

  /* The Contact choice `section` has (`groutContacts`). */
  function groutContact(section) {
    if (section.interface) return section.interface;
    return GROUT_COULOMBS.indexOf(section.contact_law) >= 0 ? COULOMB_CONTACT : '';
  }

  /* `section` with the Contact choice `value`. An interface material keeps the law
     chosen before it, which it does not read. */
  function setGroutContact(section, value) {
    if (value && value !== COULOMB_CONTACT) {
      section.interface = value;
      return;
    }
    section.interface = null;
    section.contact_law = value === COULOMB_CONTACT ? GROUT_COULOMB : GROUT_ELASTIC;
  }

  /* What `section`'s contact is, in words, of the interface materials `interfaces`. */
  function groutContactName(section, interfaces) {
    var value = groutContact(section);
    var chosen = groutContacts(interfaces).filter(function (each) {
      return each.value === value;
    })[0];
    return chosen ? chosen.text : section.interface;
  }

  /* What the Contact choice of a grout material says it is. */
  var GROUT_CONTACT_HELP = 'How the grout body is tied to the soil: derived from the soil '
    + 'around it, elastic or Coulomb (slipping at the soil\'s strength reduced by its '
    + 'Rinter; a linear elastic soil has none to give), or an interface material.';

  /* Why a grout material cannot be saved, or null. */
  function validateGroutSection(section) {
    if (!section.name || !section.name.trim()) return 'Grout name cannot be empty.';
    if (!(section.diameter > 0)) return 'The grout diameter must be greater than zero.';
    if (section.variables && 'CROSS_AREA' in section.variables) {
      return 'A grout body\'s cross area is that of its diameter: set the diameter.';
    }
    return App.PropertySets.validate('grout', section);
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
  /* `contacts`, when given, is the interface library to save with it: the anchor
     window's, with an interface material made there for the grout's contact. */
  function save(anchor, tendons, grouts, contacts) {
    var problem = validate(anchor, App.PROJECT);
    if (problem) return Promise.reject(new Error(problem));
    var library = tendons || sectionsFor(App.PROJECT, anchor);
    for (var i = 0; i < library.length; i += 1) {
      var bad = validateSection(library[i]);
      if (bad) return Promise.reject(new Error(bad));
    }
    var groutLibrary = groutsFor(App.PROJECT, anchor, grouts);
    for (var g = 0; g < groutLibrary.length; g += 1) {
      var wrong = validateGroutSection(groutLibrary[g]);
      if (wrong) return Promise.reject(new Error(wrong));
    }
    for (var c = 0; contacts && c < contacts.length; c += 1) {
      var off = App.Interfaces ? App.Interfaces.validateSection(contacts[c]) : null;
      if (off) return Promise.reject(new Error(off));
    }
    var anchors = copy(storedAnchors());
    var at = anchors.findIndex(function (item) { return item.id === anchor.id; });
    if (at < 0) anchors.push(copy(anchor)); else anchors[at] = copy(anchor);

    var body = { loads: copy(storedLoads()), anchors: anchors,
                 anchor_sections: library, grout_sections: groutLibrary };
    if (contacts) body.interface_sections = copy(contacts);
    return patch(body, 'Saved anchor ' + anchor.name + '.')
      .then(function () {
        if (App.selectObject) App.selectObject(anchor.id, 'tree');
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

  /* The grout material of a grouted `anchor`, or a default one by its id. */
  function groutOf(anchor) {
    return groutSections().filter(function (g) { return g.id === anchor.grout; })[0]
      || Object.assign({ id: anchor.grout || 'grout_1' }, defaultGroutSection());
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
    if (endsFor(anchor, 'tail_end').indexOf(anchor.tail_end) < 0) anchor.tail_end = 'fixed';
    var original = copy(anchor);
    var editing = collection().some(function (item) { return item.id === anchor.id; });
    var library = sectionsFor(App.PROJECT, anchor);
    var staged = editing && App.Model && App.Model.stagedMaterial
      ? App.Model.stagedMaterial(anchor.id) : null;
    var section = copy(library.filter(function (s) { return s.id === anchor.section; })[0]
                       || library[0]);
    var axes = anchor.kind === 'anchor3d' ? ['x', 'y', 'z'] : ['x', 'y'];
    var el = App.UI.el, controls = {}, ends = { head: [], tail: [] }, sectionControls = {};
    var shell, message;
    // The grout library as this window edits it, the grout whose numbers are shown,
    // their controls, and the grouts New grout material… made here.
    var grout = { library: [], shown: null, controls: {}, variables: {}, made: [] };
    // The interface library as this window edits it, for a grout's contact, the
    // interface materials New interface material… made here, and where the numbers of
    // the one chosen are shown.
    var contact = { library: copy(interfaceSections()), made: [], label: null, grid: null };

    function groutNamed(id) {
      return grout.library.filter(function (each) { return each.id === id; })[0];
    }

    function contactNamed(id) {
      return contact.library.filter(function (each) { return each.id === id; })[0];
    }

    /* Whether this window can make and show an interface material: it borrows the
       Structural materials window's rows. */
    function contactsEditable() {
      return !!(App.Interfaces && App.Model && App.Model.materialRows
                && App.StructureMaterials && App.StructureMaterials.gridRow);
    }

    /* The Grout contact choices, the one chosen kept: derived from the soil, an
       interface material, or a new one. */
    function contactOptions() {
      var select = grout.controls.interface, was = select.value;
      select.textContent = '';
      var choices = groutContacts(contact.library);
      if (contactsEditable()) {
        choices.push({ value: NEW_INTERFACE, text: 'New interface material…' });
      }
      choices.forEach(function (each) {
        select.appendChild(el('option', { value: each.value, text: each.text }));
      });
      select.value = was;
    }

    /* The numbers of the interface material the grout's contact is, edited here as in
       the Structural materials window; nothing when the contact is derived from the
       soil. A choice that changes which rows there are shows them again. */
    function showContact() {
      if (!contact.grid) return;
      var section = contactNamed(grout.controls.interface.value);
      contact.label.hidden = contact.grid.hidden = !section;
      App.UI.clear(contact.grid);
      if (!section) return;
      var name = el('input.cell-input', { value: section.name || '' });
      name.addEventListener('change', function () {
        var text = name.value.trim();
        if (!text) { sayContact('An interface material needs a name.', true); }
        else { section.name = text; contactOptions(); }
        showContact();
      });
      contact.grid.appendChild(el('div.pgrid-row', null, [
        el('div.pgrid-key', { text: 'Name' }),
        el('div.pgrid-val.editable.field', null, [name])]));
      App.Model.materialRows('interface', section).forEach(function (row) {
        contact.grid.appendChild(App.StructureMaterials.gridRow(row, showContact, sayContact));
      });
    }

    function sayContact(problem) {
      if (message) message.textContent = problem || '';
    }

    /* The interface library to save with `grouts`, or undefined when this window left
       it as it was: as edited here, less the interface materials made here that no
       grout kept. */
    function contactsToSave(grouts) {
      var kept = contact.library.filter(function (each) {
        return contact.made.indexOf(each.id) < 0
          || grouts.some(function (g) { return g.interface === each.id; });
      });
      return JSON.stringify(kept) === JSON.stringify(interfaceSections()) ? undefined : kept;
    }

    function showGrout(section) {
      if (!section || !grout.controls.name) return;
      grout.controls.name.value = section.name || '';
      grout.controls.diameter.value = String(section.diameter);
      Object.keys(grout.variables).forEach(function (key) {
        grout.variables[key].value = App.PropertySets.format((section.variables || {})[key]);
      });
      grout.controls.interface.value = groutContact(section);
      showContact();
      showGroutFigures();
    }

    /* The grout body's area and perimeter, of the diameter as typed, and what the
       export writes of them: over the tendon's spacing as typed, per metre of wall. */
    function showGroutFigures() {
      if (!grout.controls.area) return;
      var typed = { diameter: Number(grout.controls.diameter.value) };
      var known = typed.diameter > 0;
      grout.controls.area.textContent = known ? figures(groutArea(typed)) + ' m²' : '—';
      grout.controls.perimeter.textContent =
        known ? figures(groutPerimeter(typed)) + ' m' : '—';
      var spacing = sectionControls.spacing ? Number(sectionControls.spacing.value)
        : section && section.spacing;
      var smeared = known && spacing > 0 ? groutSmeared(typed, spacing) : null;
      grout.controls.smeared.textContent = smeared
        ? figures(smeared.area) + ' m²/m and ' + figures(smeared.perimeter) + ' m/m, '
          + 'over a spacing of ' + figures(spacing) + ' m'
        : '—';
    }

    function readGrout(section) {
      if (!section || !grout.controls.name) return;
      section.name = grout.controls.name.value.trim();
      section.diameter = Number(grout.controls.diameter.value);
      section.variables = section.variables || {};
      Object.keys(grout.variables).forEach(function (key) {
        var value = App.PropertySets.parse(grout.variables[key].value);
        if (value === undefined) delete section.variables[key];
        else section.variables[key] = value;
      });
      setGroutContact(section, grout.controls.interface.value);
    }

    /* The grout library to save: as edited here, less the grouts made here that the
       anchor did not keep. */
    function groutsToSave() {
      readGrout(grout.shown);
      return grout.library.filter(function (each) {
        return grout.made.indexOf(each.id) < 0 || each.id === anchor.grout;
      });
    }

    function submit() {
      anchor.name = controls.name.value.trim();
      ['head', 'tail'].forEach(function (end) {
        anchor[end] = ends[end].map(function (control) { return Number(control.value); });
      });
      anchor.head_end = controls.head_end.value;
      anchor.tail_end = controls.tail_end.value;
      if (anchor.tail_end === 'grouted') {
        anchor.grout = controls.grout.value;
        anchor.grout_length = Number(controls.grout_length.value);
      }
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
      var grouts = anchor.tail_end === 'grouted' ? groutsToSave() : undefined;
      var contacts = grouts ? contactsToSave(grouts) : undefined;
      var chosen = grouts ? contactNamed((groutNamed(anchor.grout) || {}).interface) : null;
      var problem = validate(anchor, App.PROJECT) || validateSection(section)
        || (grouts ? validateGroutSection(groutNamed(anchor.grout)) : null)
        || (chosen && App.Interfaces ? App.Interfaces.validateSection(chosen) : null);
      if (problem) { message.textContent = problem; return; }
      var tendons = library.map(function (s) { return s.id === section.id ? section : s; });
      return save(anchor, tendons, grouts, contacts).then(function () {
        shell.close();
      }, function (error) {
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
      width: 560, height: anchor.kind === 'anchor3d' ? 900 : 1250,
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
            + 'Fixed: held in place.',
          tail: 'Free: a node of the soil. Fixed: held in place.'
        };
        [['head', 'Head'], ['tail', 'Tail']].forEach(function (end) {
          anchor[end[0]].forEach(function (value, axis) {
            var control = input(value);
            ends[end[0]].push(control);
            row(end[1] + ' ' + axes[axis], control, 'World ' + axes[axis] + ' [m].');
          });
          var key = end[0] + '_end';
          controls[key] = el('select.mesh-setting-control');
          endsFor(anchor, key).forEach(function (value) {
            controls[key].appendChild(el('option', { value: value, text: END_LABELS[value] }));
          });
          controls[key].value = anchor[key];
          row(end[1] + ' end', controls[key], endHelp[end[0]]);
        });
        if (anchor.kind !== 'anchor3d') groutRows();

        /* A grouted tail's grout body: its length, back from the tail, and its
           material, shown while the tail end is Grouted. */
        function groutRows() {
          var shown = copy(anchor);
          if (shown.tail_end !== 'grouted') groutTail(shown, App.PROJECT);
          var rows = [];
          function groutRow(label, control, help) {
            var at = form.children.length;
            row(label, control, help);
            rows.push.apply(rows, Array.prototype.slice.call(form.children, at));
          }
          // A block across the whole form, shown and hidden with the rows.
          function groutBlock(node) {
            form.appendChild(node);
            rows.push(node);
          }
          controls.grout_length = input(shown.grout_length);
          groutRow('Grout length', controls.grout_length,
                   '[m] Along the anchor from the tail: the grout body, tied to the soil. '
                   + 'The rest, from the head, is the free length.');
          controls.grout = el('select.mesh-setting-control');
          grout.library = groutsFor(App.PROJECT, shown);
          function options() {
            controls.grout.textContent = '';
            grout.library.forEach(function (each) {
              controls.grout.appendChild(el('option', { value: each.id,
                                                        text: each.name || each.id }));
            });
            if (!staged) {
              controls.grout.appendChild(el('option', { value: NEW_GROUT,
                                                        text: 'New grout material…' }));
            }
          }
          options();
          controls.grout.value = shown.grout;
          groutRow('Grout', controls.grout, staged
            ? 'The grout body\'s material. Its numbers are changed in Structures > '
              + 'Structural materials… (Grout).'
            : 'The grout body\'s material, shared by every anchor made of it: its '
              + 'numbers below change it for all of them. New grout material… makes '
              + 'one for this anchor alone.');
          // In a stage the material's numbers are the Structural materials window's,
          // as the tendon's are.
          if (!staged) groutMaterialRows(groutRow, options, groutBlock);
          function sync() {
            rows.forEach(function (node) {
              node.style.display = controls.tail_end.value === 'grouted' ? '' : 'none';
            });
          }
          controls.tail_end.addEventListener('change', sync);
          sync();
        }

        /* The numbers of the grout chosen: its name, diameter, Kratos variables and
           its contact with the soil, filled in here as the tendon's are. Choosing
           another grout keeps what was typed for this one and shows that one's. A
           contact that is an interface material shows that material's numbers under
           it; New interface material… makes one. */
        function groutMaterialRows(groutRow, options, groutBlock) {
          grout.controls.name = el('input.mesh-setting-control', { type: 'text' });
          groutRow('Grout name', grout.controls.name, 'The grout material\'s name.');
          grout.controls.diameter = input(0);
          grout.controls.diameter.addEventListener('input', showGroutFigures);
          groutRow('Grout diameter', grout.controls.diameter,
                   '[m] The grout body\'s; its area and its perimeter, the skin that '
                   + 'bonds to the soil, are of it.');
          grout.controls.area = el('div');
          groutRow('Grout CROSS_AREA', grout.controls.area,
                   'Of the diameter, per anchor. A stiffer or softer body is a '
                   + 'YOUNG_MODULUS.');
          grout.controls.perimeter = el('div');
          groutRow('Grout perimeter', grout.controls.perimeter,
                   'Of the diameter, per anchor: the skin that bonds to the soil.');
          grout.controls.smeared = el('div');
          groutRow('Per m of wall', grout.controls.smeared,
                   'What the export writes: the area and the perimeter over the tendon\'s '
                   + 'spacing, as a 2D section smears the anchor.');
          App.PropertySets.names('grout', groutNamed(controls.grout.value), 2)
            .forEach(function (key) {
              var control = variableInput(undefined);
              grout.variables[key] = control;
              var unit = App.Units.variableLabel(key);
              groutRow('Grout ' + key, control, unit ? '[' + unit + ']' : '');
            });
          grout.controls.interface = el('select.mesh-setting-control');
          contactOptions();
          groutRow('Grout contact', grout.controls.interface, GROUT_CONTACT_HELP
            + (contactsEditable()
              ? ' New interface material… makes one with numbers of its own, set below; '
                + 'those of an interface material are shared by everything made of it.'
              : ''));
          if (contactsEditable()) {
            // A label, and the material's rows in the control and help columns.
            contact.label = el('label.mesh-setting-label',
                               { text: 'Interface material', style: 'align-self: start' });
            contact.grid = el('div.pgrid.grout-contact', { style: 'grid-column: 2 / -1' });
            groutBlock(contact.label);
            groutBlock(contact.grid);
          }
          grout.controls.interface.addEventListener('change', function () {
            if (grout.controls.interface.value === NEW_INTERFACE) {
              var made = newGroutInterface(contact.library,
                                           { name: grout.controls.name.value.trim() });
              contact.library.push(made);
              contact.made.push(made.id);
              contactOptions();
              grout.controls.interface.value = made.id;
            }
            sayContact(null);
            showContact();
          });
          grout.shown = groutNamed(controls.grout.value);
          showGrout(grout.shown);
          controls.grout.addEventListener('change', function () {
            readGrout(grout.shown);
            if (controls.grout.value === NEW_GROUT) {
              var made = Object.assign({ id: freeGroutId(grout.library) },
                                       defaultGroutSection());
              made.name = 'Grout body ' + made.id.replace(/^grout_/, '');
              grout.library.push(made);
              grout.made.push(made.id);
              options();
              controls.grout.value = made.id;
            }
            grout.shown = groutNamed(controls.grout.value);
            showGrout(grout.shown);
          });
        }

        controls.prestress = input(staged && staged.prestress !== undefined
          ? staged.prestress : anchor.prestress);
        row('TRUSS_PRESTRESS_PK2', controls.prestress,
            '[' + App.Units.label('stress') + '] Positive in tension; of the free length '
            + 'of a grouted anchor.'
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
          spacing.addEventListener('input', showGroutFigures);
          row('Spacing', spacing,
              'Out-of-plane centres [m]; a 2D section smears the anchor over them.');
        }

        message = el('div.mesh-settings-message');
        row('', message, '');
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
    validate: validate, validateSection: validateSection,
    save: save, remove: remove, start: start, draw: draw, edit: edit, open: open,
    isAnchorKey: isAnchorKey, length: length, inclination: inclination,
    defaultSection: defaultSection, ANCHOR_ENDS: ANCHOR_ENDS, END_LABELS: END_LABELS,
    TAIL_ENDS: TAIL_ENDS, endsFor: endsFor,
    defaultGroutSection: defaultGroutSection, validateGroutSection: validateGroutSection,
    groutOf: groutOf, groutsFor: groutsFor, groutTail: groutTail, groutStart: groutStart,
    groutProblem: groutProblem, groutArea: groutArea, groutPerimeter: groutPerimeter,
    groutSmeared: groutSmeared, groutContacts: groutContacts, groutContact: groutContact,
    setGroutContact: setGroutContact, groutContactName: groutContactName,
    GROUT_CONTACT_HELP: GROUT_CONTACT_HELP

  };
})();
