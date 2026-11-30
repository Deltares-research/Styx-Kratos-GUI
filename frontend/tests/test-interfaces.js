/* Structure-mode interfaces.

   An interface is the zero-thickness contact between a structure and the ground: the
   band where the two slide and can open, instead of being welded together the way a
   bare sheet pile is. It follows either a pile -- the arrangement
   Kratos' reference decks contain -- or its own line through the soil, and `side` says
   which of the two soils is unglued from it. Plane strain only; see the INTERFACES
   table in core/kratos/writer.py. */

(function () {
  function pile(extra) {
    return Object.assign({ id: 'beam_1', name: 'Sheet pile 1', kind: 'beam',
                           section: 'az26', points: [[12, 0], [12, -14]],
                           active: true }, extra || {});
  }

  function section(extra) {
    return Object.assign({
      dimension: 2, section_offset: 20,
      domain: { x0: 0, x1: 50, z0: 0, z1: 40, y_top: 0, y_bottom: -25 },
      materials: [{ id: 'mat_sand', name: 'Sand' }],
      loads: [], beams: [pile()], beam_sections: [],
      interfaces: [], interface_sections: []
    }, extra || {});
  }

  function solid(extra) {
    return Object.assign(section(), { dimension: 3 }, extra || {});
  }

  // A Kratos property set like every other (core/model/schemas.py InterfaceSection):
  // no stiffness of its own, so the soil each stretch runs against supplies it.
  var CONTACT = { id: 'interfacesection_1', name: 'Interface', material: 'mat_sand',
                  r_inter: 0.7, virtual_thickness: 0.01, permeability: 'Neutral',
                  constitutive_law: 'GeoIncrementalLinearElasticInterfaceLaw',
                  variables: {}, tables: {} };

  /* ── Where an interface can be made ─────────────────────────────────── */

  test('interfaces are authored in the 2D section and nowhere else', function () {
    T.eq(App.Interfaces.available(section()), true);
    T.eq(App.Interfaces.available(solid()), false);
    T.ok(App.Interfaces.unavailableMessage(solid()));
  });

  test('drafting in the solid model refuses with a reason', function () {
    var error = null;
    try { App.Interfaces.draft(solid()); } catch (e) { error = e; }
    T.ok(error, 'a 3D interface is not a thing this exporter can write');
  });

  /* ── Drafting ───────────────────────────────────────────────────────── */

  test('an interface drafts onto the first live sheet pile, on both sides', function () {
    var record = App.Interfaces.draft(section());
    T.eq(record.structure, 'beam_1');
    T.eq(record.points, null);
    T.eq(record.side, 'both');
    T.eq(record.active, true);
    T.eq(record.id, 'interface_1');
    T.eq(record.kind, 'interface');
  });

  test('a switched-off pile is not offered to hang an interface on', function () {
    var project = section({ beams: [pile({ active: false })] });
    T.eq(App.Interfaces.livePiles(project).length, 0);
    var record = App.Interfaces.draft(project);
    T.eq(record.structure, null, 'a free line instead of a contact against nothing');
  });

  test('with no pile at all the draft is a free line detaching one side', function () {
    var record = App.Interfaces.draft(section({ beams: [] }));
    T.eq(record.structure, null);
    T.eq(record.points.length, 2);
    T.eq(record.side, 'left', 'something has to keep the original nodes');
  });

  test('drafting onto a named pile refuses a pile that is not live', function () {
    var error = null;
    try {
      App.Interfaces.draft(section({ beams: [pile({ active: false })] }), 'beam_1');
    } catch (e) { error = e; }
    T.ok(error);
  });

  test('the default contact takes the soil each stretch runs against', function () {
    var project = section();
    var record = App.Interfaces.draft(project);
    var library = App.Interfaces.sectionsFor(project, record);
    T.eq(library.length, 1);
    T.eq(library[0].id, record.section);
    T.eq(library[0].material, null, 'not the first soil in the list, which may be elsewhere');
    T.eq(library[0].r_inter, null, 'each soil’s own Rinter, as a model script has it');
    T.eq(library[0].virtual_thickness, 1, 'stiffnesses of G and 10 G, as the reference deck');
  });

  /* ── Validation ─────────────────────────────────────────────────────── */

  test('an interface follows a pile or its own points, never both or neither', function () {
    var project = section();
    var ok = { id: 'interface_1', name: 'Wall contact', section: 'interfacesection_1',
               structure: 'beam_1', points: null, side: 'both', active: true };
    T.eq(App.Interfaces.validate(ok, project), null);
    T.ok(App.Interfaces.validate(
      Object.assign({}, ok, { points: [[8, 0], [8, -10]] }), project));
    T.ok(App.Interfaces.validate(
      Object.assign({}, ok, { structure: null }), project));
    T.ok(App.Interfaces.validate(Object.assign({}, ok, { name: '  ' }), project));
    T.ok(App.Interfaces.validate(Object.assign({}, ok, { structure: 'beam_9' }), project));
  });

  test('a free interface has to detach one side, not both', function () {
    var project = section({ beams: [] });
    var free = { id: 'interface_1', name: 'Cut', section: 'interfacesection_1',
                 structure: null, points: [[8, 0], [8, -10]], side: 'left',
                 active: true };
    T.eq(App.Interfaces.validate(free, project), null);
    T.ok(App.Interfaces.validate(Object.assign({}, free, { side: 'both' }), project),
         'with no structure in the middle there is nothing to detach from');
    T.ok(App.Interfaces.validate(
      Object.assign({}, free, { points: [[8, 0]] }), project));
    T.ok(App.Interfaces.validate(
      Object.assign({}, free, { points: [[8, 0], [8, 0]] }), project));
    T.ok(App.Interfaces.validate(
      Object.assign({}, free, { points: [[8, 0], [NaN, -1]] }), project));
  });

  test('contact validation refuses an unusable property set', function () {
    T.eq(App.Interfaces.validateSection(CONTACT), null);
    T.ok(App.Interfaces.validateSection(Object.assign({}, CONTACT, { r_inter: 0 })));
    T.ok(App.Interfaces.validateSection(Object.assign({}, CONTACT, { r_inter: 1.2 })));
    T.ok(App.Interfaces.validateSection(
      Object.assign({}, CONTACT, { virtual_thickness: 0 })));
    T.ok(App.Interfaces.validateSection(Object.assign({}, CONTACT, { name: '' })));
    T.ok(App.Interfaces.validateSection(
      Object.assign({}, CONTACT, { variables: { INTERFACE_NORMAL_STIFFNESS: -1 } })));
    T.ok(App.Interfaces.validateSection(Object.assign({}, CONTACT, { constitutive_law: '' })));
  });

  test('a contact with no Rinter of its own takes each soil’s', function () {
    /* core/model/schemas.py InterfaceSection.r_inter: None is the default rule -- each
       stretch of contact takes the Rinter of the soil it runs against. */
    T.eq(App.Interfaces.validateSection(Object.assign({}, CONTACT, { r_inter: null })), null);
  });

  test('a contact with no soil of its own derives from the soil it runs against', function () {
    /* The server's rule (InterfaceSection): no material and no stiffnesses is the
       ordinary case -- the test model's own contact is one -- not an error. It used to be refused
       here after the server had stopped refusing it, so any edit of such a contact
       in the property grid failed. */
    var loose = Object.assign({}, CONTACT, { material: null });
    T.eq(App.Interfaces.validateSection(loose), null);
    T.eq(App.Interfaces.validateSection(Object.assign({}, loose, { variables: {
      INTERFACE_NORMAL_STIFFNESS: 1e9, INTERFACE_SHEAR_STIFFNESS: 4e8 } })), null);
  });

  /* ── The line it runs along ─────────────────────────────────────────── */

  test('an interface on a pile reports the pile own polyline and length', function () {
    var project = section();
    var record = App.Interfaces.draft(project);
    T.eq(App.Interfaces.pathOf(record, project), [[12, 0], [12, -14]]);
    T.near(App.Interfaces.length(record, project), 14, 1e-9);
  });

  test('an interface on a part of a pile reports that part', function () {
    var project = section();
    var record = App.Interfaces.draft(project, 'beam_1', [[12, -9], [12.2, -3]]);
    T.eq(record.stretch, [[12, -9], [12, -3]], 'moved onto the pile');
    T.eq(App.Interfaces.pathOf(record, project), [[12, -3], [12, -9]],
         'in the pile\u2019s own order');
    T.near(App.Interfaces.length(record, project), 6, 1e-9);
  });

  test('a free interface reports its own polyline and length', function () {
    var record = { structure: null, points: [[8, 0], [8, -3], [12, -3]] };
    T.eq(App.Interfaces.pathOf(record, section()), record.points);
    T.near(App.Interfaces.length(record, section()), 7, 1e-9);
  });

  /* ── Persistence ────────────────────────────────────────────────────── */

  test('saving an interface writes both collections in one structures patch', function () {
    var sent = null;
    var saved = { Api: App.Api, PROJECT: App.PROJECT, INTERFACES: App.INTERFACES,
                  Model: App.Model, Viewport: App.Viewport, Command: App.Command,
                  Explorer: App.Explorer, selectObject: App.selectObject };
    App.PROJECT = section();
    App.INTERFACES = [];
    App.Api = { patch: function (path, body) {
      sent = { path: path, body: body };
      return Promise.resolve({ project: section() });
    } };
    App.Model = { apply: function () {}, load: function () { return Promise.resolve(); } };
    App.Viewport = { refresh: function () { return Promise.resolve(); } };
    App.Command = { ok: function () {}, err: function () {}, note: function () {} };
    App.Explorer = null;
    App.selectObject = null;

    var record = App.Interfaces.draft(App.PROJECT);
    return App.Interfaces.save(record, App.Interfaces.sectionsFor(App.PROJECT, record))
      .then(function () {
        T.eq(sent.path, '/api/project/structures');
        T.eq(sent.body.interfaces.length, 1);
        T.eq(sent.body.interface_sections.length, 1);
        T.ok('loads' in sent.body, 'the required loads collection travels with it');
        T.eq('beams' in sent.body, false,
             'a collection this write does not mention is left alone by the server');
      })
      .then(function () { Object.assign(App, saved); },
            function (e) { Object.assign(App, saved); throw e; });
  });

  test('deleting an interface leaves the contact library and the loads alone', function () {
    var sent = null;
    var saved = { Api: App.Api, PROJECT: App.PROJECT, INTERFACES: App.INTERFACES,
                  INTERFACE_SECTIONS: App.INTERFACE_SECTIONS,
                  Model: App.Model, Viewport: App.Viewport, Command: App.Command,
                  Explorer: App.Explorer, state: App.state };
    var project = section({
      interfaces: [{ id: 'interface_1', name: 'Wall contact',
                     section: 'interfacesection_1', structure: 'beam_1',
                     points: null, side: 'both', active: true }],
      interface_sections: [CONTACT]
    });
    App.PROJECT = project;
    App.INTERFACES = project.interfaces.slice();
    App.INTERFACE_SECTIONS = project.interface_sections.slice();
    App.Api = { patch: function (path, body) {
      sent = body;
      return Promise.resolve({ project: section() });
    } };
    App.Model = { apply: function () {}, load: function () { return Promise.resolve(); } };
    App.Viewport = { refresh: function () { return Promise.resolve(); } };
    App.Command = { ok: function () {}, err: function () {}, note: function () {} };
    App.Explorer = null;
    App.state = { selection: null };

    return App.Interfaces.remove('interface_1')
      .then(function (done) {
        T.eq(done, true);
        T.eq(sent.interfaces, []);
        T.eq(sent.interface_sections.length, 1,
             'a reusable contact outlives the interface using it');
      })
      .then(function () { Object.assign(App, saved); },
            function (e) { Object.assign(App, saved); throw e; });
  });

  test('an invalid interface is refused before any request is made', function () {
    var saved = { Api: App.Api, PROJECT: App.PROJECT, INTERFACES: App.INTERFACES };
    var called = false;
    App.PROJECT = section();
    App.INTERFACES = [];
    App.Api = { patch: function () { called = true; return Promise.resolve({}); } };
    var bad = { id: 'interface_1', name: '', section: 'interfacesection_1',
                structure: 'beam_1', points: null, side: 'both', active: true };
    return T.rejects(function () { return App.Interfaces.save(bad, [CONTACT]); })
      .then(function () {
        T.eq(called, false);
        Object.assign(App, saved);
      }, function (e) { Object.assign(App, saved); throw e; });
  });
  /* ── Drawn on the model ────────────────────────────────────────────── */

  function refused(fn) {
    try { fn(); } catch (error) { return error.message; }
    return null;
  }

  // A boundary between two soils: a layer bottom at y = -6 from x = 20 to x = 50,
  // in two pieces as the build gives it.
  var SOIL_EDGES = [{ a: [20, -6], b: [35, -6] }, { a: [35, -6], b: [50, -6] }];

  test('drawn down a pile, the interface is the positive one: the face left of the '
       + 'way it was drawn, which going down is the right face', function () {
    var made = App.Interfaces.fromDrawing(section(), [[12, 0], [12, -14]], []);
    T.eq(made.record.structure, 'beam_1');
    T.eq(made.record.points, null);
    T.eq(made.record.stretch, null, 'top to toe is the whole pile');
    T.eq(made.record.side, 'right');
    T.eq(made.sign, 'positive');
    T.eq(made.record.id, 'interface_1');
    T.eq(made.record.section, 'interfacesection_1');
  });

  test('drawn up the same pile, it is the negative one: the left face', function () {
    var made = App.Interfaces.fromDrawing(section(), [[12, -14], [12, 0]], []);
    T.eq(made.record.structure, 'beam_1');
    T.eq(made.record.side, 'left');
    T.eq(made.record.stretch, null);
  });

  test('both ways on one pile are two interfaces the project takes together', function () {
    var project = section();
    var down = App.Interfaces.fromDrawing(project, [[12, 0], [12, -14]], []).record;
    project.interfaces = [down];
    var up = App.Interfaces.fromDrawing(project, [[12, -14], [12, 0]], []).record;
    T.eq(up.id, 'interface_2');
    T.eq([down.side, up.side], ['right', 'left']);
    T.eq(App.Interfaces.validate(up, project), null);
    // The same way twice holds the same face twice, which the project refuses.
    var again = App.Interfaces.fromDrawing(project, [[12, -2], [12, -8]], []).record;
    T.ok(/both hold the right face/.test(App.Interfaces.validate(again, project)));
  });

  test('drawn on part of a pile, it holds that part, From and To as clicked', function () {
    var made = App.Interfaces.fromDrawing(section(), [[12, -9], [12, -3]], []);
    T.eq(made.record.stretch, [[12, -9], [12, -3]]);
    T.eq(made.record.side, 'left', 'drawn upward: the left face');
    T.eq(App.Interfaces.validate(made.record, section()), null);
  });

  test('along a line, it follows the line between the clicks, bends and all', function () {
    var project = section({ lines: [{ id: 'line_1', name: 'Floor',
                                      points: [[20, -4], [30, -4], [40, -8]] }] });
    var made = App.Interfaces.fromDrawing(project, [[25, -4], [35, -6]], []);
    T.eq(made.record.structure, null);
    T.eq(made.record.points, [[25, -4], [30, -4], [35, -6]]);
    // Drawn toward +x along a flat line: the face left of it is above.
    T.eq(made.record.side, 'above');
    T.eq(App.Interfaces.validate(made.record, project), null);
    var back = App.Interfaces.fromDrawing(project, [[35, -6], [25, -4]], []);
    T.eq(back.record.points, [[35, -6], [30, -4], [25, -4]]);
    T.eq(back.record.side, 'below');
  });

  test('along a boundary between two soils, it is a line of its own', function () {
    var made = App.Interfaces.fromDrawing(section(), [[22, -6], [48, -6]], SOIL_EDGES);
    T.eq(made.record.structure, null);
    T.eq(made.record.points, [[22, -6], [48, -6]]);
    T.eq(made.record.side, 'above');
    made = App.Interfaces.fromDrawing(section(), [[48, -6], [22, -6]], SOIL_EDGES);
    T.eq(made.record.side, 'below');
  });

  test('a drawing that leaves the lines of the model is refused', function () {
    // From the boundary between the soils straight up through the soil.
    var why = refused(function () {
      App.Interfaces.fromDrawing(section(), [[22, -6], [22, -1]], SOIL_EDGES);
    });
    T.ok(/along a line the model has/.test(why || ''), why);
    // Two points on the boundary, but a stretch between them cuts across a gap in it.
    why = refused(function () {
      App.Interfaces.fromDrawing(section(), [[22, -6], [48, -6]],
                                 [{ a: [20, -6], b: [30, -6] }, { a: [40, -6], b: [50, -6] }]);
    });
    T.ok(why, 'a gap between two lines is not a line');
  });

  test('a drawing partly along a pile is refused with what to do instead', function () {
    var edges = [{ a: [12, 0], b: [12, -14] }, { a: [12, -6], b: [30, -6] }];
    var why = refused(function () {
      App.Interfaces.fromDrawing(section(), [[12, -2], [12, -6], [30, -6]], edges);
    });
    T.ok(/runs along Sheet pile 1/.test(why || ''), why);
  });

  test('two clicks on one point make no interface', function () {
    var why = refused(function () {
      App.Interfaces.fromDrawing(section(), [[12, -3], [12, -3]], []);
    });
    T.ok(/two points/.test(why || ''), why);
  });

  test('drawn again from the window, it keeps its name and contact', function () {
    var base = { id: 'interface_7', name: 'Wall contact', kind: 'interface',
                 section: 'interfacesection_3', structure: null,
                 points: [[1, 1], [2, 2]], side: 'left', stretch: null, active: false };
    var made = App.Interfaces.fromDrawing(section(), [[12, 0], [12, -14]], [], base);
    T.eq([made.record.id, made.record.name, made.record.section, made.record.active],
         ['interface_7', 'Wall contact', 'interfacesection_3', false]);
    T.eq([made.record.structure, made.record.points], ['beam_1', null]);
  });

  test('drawing is a 2D thing, as every interface is', function () {
    T.ok(refused(function () {
      App.Interfaces.fromDrawing(solid(), [[12, 0], [12, -14]], []);
    }));
  });

  test('the edges an interface may be drawn on: the live piles and the lines', function () {
    var project = section({ lines: [{ id: 'line_1', name: 'L', points: [[0, -5], [50, -5]] }],
                            beams: [pile(), pile({ id: 'beam_2', active: false,
                                                   points: [[30, 0], [30, -5]] })] });
    var edges = App.Interfaces.drawEdges(project, null);
    T.eq(edges.map(function (e) { return [e.a, e.b]; }),
         [[[12, 0], [12, -14]], [[0, -5], [50, -5]]]);
  });

  test('the note names the face, and the face the other way would give', function () {
    var made = App.Interfaces.fromDrawing(section(), [[12, 0], [12, -14]], []);
    var note = App.Interfaces.drawnNote(made, section());
    T.ok(/Drawn downward: the positive interface, on the right face of Sheet pile 1/
      .test(note), note);
    T.ok(/negative one, on the left face/.test(note), note);
    T.eq(App.Interfaces.otherFace('below'), 'above');
  });
})();
