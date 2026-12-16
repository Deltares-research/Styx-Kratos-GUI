/* ══════════════════════════════════════════════════════════════════
   viewport.js (live) — the three.js scene, drawing server geometry.

   Same public surface as the frozen js/viewport.js, so js/app.js,
   js/explorer.js, js/toolbars.js and js/menubar.js load unchanged and keep
   talking to it exactly as before. What changed is where the shapes come from:
   nothing here invents a box or a cylinder. The model is built by OpenCASCADE
   in the Python worker and arrives as buffers.

   Coordinates are X across, Y up and Z out of plane, metres, y = 0 at the
   ground datum. A 2D model is the x-y plane at z = 0; a 3D model extrudes it
   along Z. The frozen js/orbit.js is hard-wired to a Z-up world, so
   frontend/js/orbit.js overrides it -- see frontend/index.html.
   ══════════════════════════════════════════════════════════════════ */

var App = window.App || {};

App.Viewport = (function () {

  var renderer, scene, camPersp, camOrtho, cam, orbit, canvas, host;
  var triadGroup;
  var triadRenderer, triadScene, triadCam, triadCanvas;

  /* Which way is up, for every camera in this module -- the scene's and the triad
     widget's alike. The model is Y-up, and the 2D section looks along -z; a camera
     still standing on +z (the frozen mockup's convention) would have its up vector
     parallel to that view direction, which leaves lookAt() with a degenerate basis
     and renders nothing at all. See frontend/js/orbit.js, which stands the scene camera
     up on the same axis. */
  var WORLD_UP = [0, 1, 0];
  var raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  var groups = {}, boxHelper = null;
  var importedMeshGroup = null;  // a foreign .mdpa's mesh: outside `groups`, so
                                  // rebuildGroups()/refresh() never touches it
  var importedEyes = {};             // section.key -> false when its eye is off
  var importedSectionParts = {};     // section.key -> the deck part it draws
  var importedSectionGroups = {};    // section.key -> its own THREE.Group, for the
  var importedSectionBBoxes = {};    // checklist's per-part toggle/frame buttons
  /* section.key -> the payload section itself, kept for its `node_ids` and `elements`:
     the deck's own numbering, so the ID overlay can label an imported mesh without
     re-reading the file. */
  var importedSectionLabels = {};
  /* The generated mesh's Kratos numbering, from POST /api/mesh/labels: {nodes, elements},
     each a table of [id, x, y, z]. Null until the labels are asked for -- it costs a full
     export pass -- and back to null whenever a new mesh replaces the one it numbered. */
  var generatedLabels = null;
  var hovered = null, selected = null, selectedKeys = [];
  var visible = {};              // key -> bool, driven by the Model explorer
  var modeGroups = {};
  var fadedKeys = {};            // mode -> keys drawn there for context, faded
  var showGrid = true, gridGroup, boundsGroup, referenceGrid;
  var activeView = 'iso';
  /* The section, not the solid model: the server opens on a plane-strain project
     (core/model/templates.py blank_project), so starting in 3D would only mean drawing a
     view the first /api/geometry answer immediately takes away. */
  var DEFAULT_VIEW_MODE = 'elevation';
  var DEFAULT_DIMENSION = 2;
  var dimension = DEFAULT_DIMENSION;   // 3 = the full solid model, 2 = a planar section

  var needsRender = true, meshBuilt = false;

  var frame = null;              // camera framing derived from the server bbox
  var home = null;               // the frame grown to take in loads, piles and the like
  var soilKeys = [];
  var structureKeys = [];        // sheet piles, anchors and interfaces: faded, not hidden
  var groupKeys = {};            // Model-explorer group row -> the part keys under it

  /* A group row stands for a family of parts: hiding it hides all of them, and
     selecting it highlights all of them. `soil` has always worked this way; the
     rest are named with a prefix no build-payload section key uses. */
  function keysFor(key) {
    if (groupKeys[key]) return groupKeys[key].slice();
    return key ? [key] : [];
  }

  /* Pure, for the same reason computeModeGroups is: this is the map the Model
     explorer's checkboxes are wired through. */
  function computeGroupKeys(soils, customs, loads, beams, anchors, contacts,
                            normalLoads, supportConditions, waterConditions, lines) {
    return {
      soil: (soils || []).slice(),
      'group:lines': (lines || []).slice(),
      'group:custom': (customs || []).slice(),
      'group:loads': (loads || []).slice(),
      'group:sheetpiles': (beams || []).slice(),
      'group:anchors': (anchors || []).slice(),
      // Every interface: one on a line of its own comes from the build under its own
      // key, and one along a pile is drawn beside it under its own key as well.
      'group:interfaces': (contacts || []).slice(),
      // Its own row rather than a share of 'group:loads': the Model explorer lists
      // normal loads separately, and an eye has to toggle what its own row names.
      'group:normal_loads': (normalLoads || []).slice(),
      // The Model explorer lists the supports and the water conditions apart.
      'group:conditions_mechanical': (supportConditions || []).slice(),
      'group:conditions_water': (waterConditions || []).slice()
    };
  }

  function note(text) { if (App.Command) App.Command.note(text); }
  function fail(err) {
    if (App.Command && App.Command.err) App.Command.err(err.message);
    else note('Error: ' + err.message);
  }

  /* ══════════════════════════════════════════════════════════════
     Materials

     One material per drawn section rather than one per colour. The frozen code
     shares a MeshLambertMaterial between parts (js/viewport.js:325-349) and
     setEmissive mutates it in place while traversing, which only works because
     the two demo layers happen to use different materials. With N server
     volumes, hovering one would tint every part that shares its colour.
     ══════════════════════════════════════════════════════════════ */

  var TRANSPARENT = { water: 0.34 };

  function materialFor(section) {
    var opacity = TRANSPARENT[section.key];
    var m = new THREE.MeshLambertMaterial({
      color: new THREE.Color(section.color),
      transparent: opacity !== undefined,
      opacity: opacity === undefined ? 1 : opacity,
      depthWrite: opacity === undefined
    });
    m.userData = { base: m.emissive.clone() };
    return m;
  }

  function edgeMaterial(section) {
    return new THREE.LineBasicMaterial({
      color: new THREE.Color(section.color).multiplyScalar(0.45),
      transparent: true, opacity: 0.5
    });
  }

  /* A structure glyph is coloured by its emissive alone (glyphMaterial), so the
     usual highlight -- swapping the emissive for a dark blue -- would turn a steel
     pile and a purple interface the same navy as the selection box. It is tinted
     toward the selection blue instead, more for a selection than for a hover. */
  var GLYPH_HIGHLIGHT = new THREE.Color(0x2f7fe0);
  var GLYPH_TINT = { 0x1f3b70: 0.6, 0x2a3550: 0.35 };

  /* A boundary condition and the water level are lines, lit by nothing, so they have
     no emissive to swap: their own colour is tinted toward the selection blue, and
     put back from what it was first. */
  function lineHighlighted(key) { return key === 'water' || conditionIds.indexOf(key) >= 0; }

  function tintLines(g, amount) {
    g.traverse(function (o) {
      if (!(o.isLine || o.isMesh) || !o.material || !o.material.color) return;
      var data = o.material.userData;
      if (!data.lineBase) data.lineBase = o.material.color.clone();
      o.material.color.copy(data.lineBase);
      if (amount) o.material.color.lerp(GLYPH_HIGHLIGHT, amount);
    });
    needsRender = true;
  }

  function setEmissive(key, hex) {
    var g = groups[key];
    if (!g) return;
    if (lineHighlighted(key)) return tintLines(g, GLYPH_TINT[hex] || 0.5);
    g.traverse(function (o) {
      if (!(o.material && o.material.emissive && o.material.userData)) return;
      if (o.material.userData.glyph) {
        o.material.emissive.copy(o.material.userData.base)
          .lerp(GLYPH_HIGHLIGHT, GLYPH_TINT[hex] || 0.5);
      } else {
        o.material.emissive.setHex(hex);
      }
    });
    needsRender = true;
  }

  function restoreEmissive(key) {
    var g = groups[key];
    if (!g) return;
    if (lineHighlighted(key)) return tintLines(g, 0);
    g.traverse(function (o) {
      if (o.material && o.material.emissive && o.material.userData && o.material.userData.base) {
        o.material.emissive.copy(o.material.userData.base);
      }
    });
    needsRender = true;
  }

  /* ══════════════════════════════════════════════════════════════
     Building groups from a payload
     ══════════════════════════════════════════════════════════════ */

  function sectionMesh(section) {
    var mesh = new THREE.Mesh(App.Buffers.geometry(section), materialFor(section));
    mesh.userData.key = section.key;
    return mesh;
  }

  function sectionEdges(section, flat) {
    flat = flat || section.edges;
    if (!flat.length) return null;
    var lines = new THREE.LineSegments(App.Buffers.edges({ edges: flat }),
                                       edgeMaterial(section));
    lines.userData.noPick = true;
    return lines;
  }

  /* ── Sheet piles, anchors and interfaces ──────────────────────────────────

     Drawn as triangles a fixed number of pixels wide (frontend/js/structure-glyphs.js
     says why and how), so each one is rebuilt whenever the camera moves: `glyphs`
     lists them for syncGlyphs, which animate() runs before every frame. */
  var glyphs = [];

  /* Lit by nothing: the colour is the emissive, over a black base, so a band reads
     the same at any angle -- and the same in the software renderer, which adds the
     emissive to its own shading. Drawn over the soil and the mesh it lies in. */
  function glyphMaterial(style) {
    var m = new THREE.MeshLambertMaterial({
      color: 0x000000, emissive: new THREE.Color(style.color),
      side: THREE.DoubleSide, depthTest: false, depthWrite: false
    });
    m.userData = { base: m.emissive.clone(), glyph: true };
    return m;
  }

  function glyphMesh(key, paths, style) {
    var mesh = new THREE.Mesh(new THREE.BufferGeometry(), glyphMaterial(style));
    mesh.userData.key = key;
    mesh.renderOrder = style.order;
    var glyph = { mesh: mesh, paths: paths, style: style, signature: null };
    glyphs.push(glyph);
    shapeGlyph(glyph, viewForGlyphs());
    return mesh;
  }

  /* What the camera shows, in the terms structure-glyphs.js takes. Before the first
     frame there is no camera to ask; a zero pixel size gives a band of no width
     along the part's own line, which is still what the home view should measure. */
  function viewForGlyphs() {
    if (!cam || !host || !host.clientHeight) {
      return { toCamera: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0],
               camera: null, height: 0 };
    }
    cam.updateMatrixWorld();
    var e = cam.matrixWorld.elements;
    return {
      right: [e[0], e[1], e[2]], up: [e[4], e[5], e[6]], toCamera: [e[8], e[9], e[10]],
      camera: { ortho: !!cam.isOrthographicCamera, top: cam.top, bottom: cam.bottom,
                zoom: cam.zoom, fov: cam.fov, position: cam.position.toArray() },
      height: host.clientHeight
    };
  }

  function shapeGlyph(glyph, view) {
    var G = App.StructureGlyphs;
    var px = view.camera
      ? G.pixelSize(view.camera, G.centreOf(glyph.paths), view.height) : 0;
    var signature = [px].concat(view.toCamera, view.up).map(function (v) {
      return v.toPrecision(6);
    }).join(',');
    if (signature === glyph.signature) return;
    glyph.signature = signature;
    glyph.px = px;
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(
      G.triangles(glyph.paths, glyph.style,
                  { toCamera: view.toCamera, right: view.right, up: view.up, px: px }), 3));
    // Lit black, but lit all the same: with no normals the shader's lighting term is
    // NaN, and NaN plus the emissive is drawn black.
    geometry.computeVertexNormals();
    glyph.mesh.geometry.dispose();
    glyph.mesh.geometry = geometry;
  }

  function syncGlyphs() {
    if (!glyphs.length) return;
    var view = viewForGlyphs();
    glyphs.forEach(function (glyph) { shapeGlyph(glyph, view); });
  }

  /* Where a section is drawn as a structure glyph rather than as its own buffers: a
     sheet pile, an anchor or an interface that came as a bare line. A part with
     triangles -- a 3D wall panel, a 3D interface swept into a surface -- keeps them. */
  function sectionGlyph(section) {
    var G = App.StructureGlyphs;
    if (!G || (section.indices && section.indices.length) || !section.edges.length) return null;
    var kind = G.kindOf(section.key, App.PROJECT);
    if (!kind) return null;
    var paths = G.edgePaths(section.edges);
    if (kind === 'interface' && dimension === 2 && App.Interfaces) {
      // From the record rather than the edges, so the dashes run on across its bends.
      var record = (App.PROJECT.interfaces || []).filter(function (item) {
        return item.id === section.key;
      })[0];
      var own = G.interfacePaths(record, App.Interfaces.pathOf(record, App.PROJECT),
                                 null, section.edges[2]);
      if (own.length) paths = own;
    }
    return glyphMesh(section.key, paths, G.STYLES[kind]);
  }

  /* An interface along a sheet pile has no geometry of its own -- it is the pile's
     line, split after meshing -- so the build sends no section for it. It is drawn
     here from the record, beside the pile, under its own key: the Model explorer's
     eye and selection then work on it like on any other part. Plane strain only,
     which is all an interface along a pile is (frontend/js/interfaces.js).

     `depth` is each drawn pile's z, from its section: the section plane. */
  function addPileInterfaces(depth) {
    var G = App.StructureGlyphs;
    if (!G || !App.Interfaces || dimension !== 2 || !App.PROJECT) return;
    (App.PROJECT.interfaces || []).forEach(function (record) {
      if (!record.structure || record.active === false || groups[record.id]) return;
      // An inactive pile is not built, so there is nothing for it to run along.
      if (!(record.structure in depth)) return;
      var path = App.Interfaces.pathOf(record, App.PROJECT);
      var paths = G.interfacePaths(record, path, App.Interfaces.faces(path),
                                   depth[record.structure]);
      if (!paths.length) return;
      var g = groups[record.id] = new THREE.Group();
      g.name = record.id;
      g.add(glyphMesh(record.id, paths, G.STYLES.interface));
      scene.add(g);
    });
  }

  /* A structure the build left out has no section, so it is drawn here from its
     record instead. Two kinds are left out:

     *   one whose Active box is off: the server does not build it. It is drawn faded
         (`structureOpacity`), so the user can still see where it is and pick it to
         switch it back on. An interface along a pile that is off goes with the pile.
     *   one with no soil around it, such as a pile or a wall drawn before any layer:
         it is only part of the model once there is soil for it to stand in
         (core/geometry/solid_model.py `_embed_beams`, `_embed_3d_structures`). It is
         drawn as it is, so what was just added does not seem to vanish. An interface
         along such a pile goes with it.

     Each is drawn as the build would draw it. A 2D section lies at z = 0. In the solid
     model a wall is its footprint swept from its top down to its toe, a member is its
     own polyline, and a sheet pile or an anchor drawn in the section sits on the cut
     (`sectionOffset`), the pile swept over its profile's spacing
     (core/geometry/solid_model.py `_section_sweeps`). The solid model builds no
     interface, so there is none to draw there. */
  var inactiveKeys = {};

  /* The colour core/geometry/tessellation.py gives a wall face (`PART_COLORS["beam"]`). */
  var WALL_COLOR = '#8c8f96';

  /* A sheet between two polylines of the same length, as a section the build could
     have sent: both windings, as a wall face has, and its outline as edges. */
  function sheetSection(key, top, bottom) {
    var positions = [], indices = [], edges = [], n = top.length;
    top.concat(bottom).forEach(function (p) { positions.push(p[0], p[1], p[2]); });
    function edge(a, b) { edges.push(a[0], a[1], a[2], b[0], b[1], b[2]); }
    for (var i = 0; i + 1 < n; i += 1) {
      var a = i, b = i + 1, c = n + i + 1, d = n + i;
      indices.push(a, b, c, a, c, d, a, c, b, a, d, c);
      edge(top[i], top[i + 1]);
      edge(bottom[i], bottom[i + 1]);
    }
    edge(top[0], bottom[0]);
    edge(top[n - 1], bottom[n - 1]);
    return { key: key, color: WALL_COLOR, positions: positions, indices: indices,
             edges: edges };
  }

  function addUnbuiltStructures() {
    inactiveKeys = {};
    var G = App.StructureGlyphs, project = App.PROJECT;
    if (!G || !project) return;
    var solid = dimension !== 2;
    var cut = solid ? sectionOffset(project) : 0;
    function at(p) { return p.length > 2 ? [p[0], p[1], p[2]] : [p[0], p[1], cut]; }
    function draw(id, make, inactive) {
      if (groups[id]) return;
      var children = make();
      if (!children.length) return;
      var g = groups[id] = new THREE.Group();
      g.name = id;
      children.forEach(function (child) { g.add(child); });
      scene.add(g);
      if (inactive) inactiveKeys[id] = true;
    }
    function line(id, paths, style, inactive) {
      if (!paths.length) return;
      draw(id, function () { return [glyphMesh(id, paths, style)]; }, inactive);
    }
    function sheet(id, top, bottom, inactive) {
      if (top.length < 2) return;
      draw(id, function () {
        var section = sheetSection(id, top, bottom);
        return [sectionMesh(section), sectionEdges(section)];
      }, inactive);
    }
    var spacing = {};
    (App.BEAM_SECTIONS || []).forEach(function (s) { spacing[s.id] = s.spacing; });
    var off = {};
    (App.BEAMS || []).forEach(function (beam) {
      if (beam.active === false) off[beam.id] = true;
      if (beam.kind === 'panel') {
        var footprint = beam.footprint || [];
        sheet(beam.id,
              footprint.map(function (p) { return [p[0], beam.y_top, p[1]]; }),
              footprint.map(function (p) { return [p[0], beam.y_toe, p[1]]; }), off[beam.id]);
      } else if (solid && beam.kind !== 'member') {
        var half = (spacing[beam.section] || 1) / 2;
        var points = beam.points || [];
        sheet(beam.id,
              points.map(function (p) { return [p[0], p[1], cut - half]; }),
              points.map(function (p) { return [p[0], p[1], cut + half]; }), off[beam.id]);
      } else if ((beam.points || []).length >= 2) {
        line(beam.id, [{ points: beam.points.map(at) }], G.STYLES.pile, off[beam.id]);
      }
    });
    (App.ANCHORS || []).forEach(function (anchor) {
      if (!anchor.head || !anchor.tail) return;
      line(anchor.id, [{ points: [at(anchor.head), at(anchor.tail)] }], G.STYLES.anchor,
           anchor.active === false);
    });
    if (solid || !App.Interfaces) return;
    (App.INTERFACES || []).forEach(function (record) {
      if (groups[record.id]) return;
      var path = App.Interfaces.pathOf(record, project);
      var faces = record.structure ? App.Interfaces.faces(path) : null;
      line(record.id, G.interfacePaths(record, path, faces, 0), G.STYLES.interface,
           record.active === false || !!(record.structure && off[record.structure]));
    });
  }

  /* How opaque a sheet pile, anchor or interface is drawn. Faded to half behind the
     Soil and Flow conditions tabs, where it is there to be read against rather than
     worked on; and to half of that again when it is switched off -- its own Active
     box, or the stage selected in Staged construction. Pure, so it is testable. */
  var MODE_OPACITY = { soil: 0.5, flow: 0.5 };
  var INACTIVE_OPACITY = 0.5;

  function structureOpacity(mode, off) {
    var opacity = MODE_OPACITY[mode] === undefined ? 1 : MODE_OPACITY[mode];
    return off ? opacity * INACTIVE_OPACITY : opacity;
  }

  /* Every material in `group` at `opacity` times its own. The first call keeps what
     each material was made with, so fading back to 1 restores it exactly. */
  function fadeGroup(group, opacity) {
    group.traverse(function (o) {
      var m = o.material;
      if (!m || Array.isArray(m)) return;
      var base = m.userData.unfaded;
      if (!base) {
        base = m.userData.unfaded = { opacity: m.opacity, transparent: m.transparent,
                                      depthWrite: m.depthWrite };
      }
      var transparent = base.transparent || opacity < 1;
      if (m.transparent !== transparent) m.needsUpdate = true;
      m.transparent = transparent;
      m.opacity = base.opacity * opacity;
      m.depthWrite = opacity < 1 ? false : base.depthWrite;
    });
  }

  /* The soil's edges that a line puts there, where it splits a layer: each piece draws
     one along the line. They are drawn with the line, so hiding the line in the Model
     explorer hides all of it, not only its dashes over the seam. An edge on a layer's
     outline, or on the outline of a drawn soil surface, stays the soil's, as it is there
     with or without the line. In 3D an edge across the model at one of the line's points
     goes with it too, unless it is the domain's side. Pure, so it is testable without a
     renderer.

     Returns `edges`, each section's flat LineSegments pairs less the seams, and
     `seams`, one `{line, section, edges}` per line and section that has one. */
  function lineSeams(sections, project) {
    var edges = {}, seams = [];
    var lines = (project && project.layered_soil && project.lines) || [];
    var layers = {};
    ((project && project.layers) || []).forEach(function (layer) {
      layers['soil_' + layer.id] = layer;
    });
    // A piece of a drawn soil surface is `<part>__<id>`, and its outline is the part's.
    ((project && project.custom_parts) || []).forEach(function (part) {
      var outline = partOutline(part);
      if (outline) layers[part.key] = { outline: outline };
    });
    var d = project && project.domain;
    // The edges come rounded to 4 decimals (core/geometry/tessellation.py DECIMALS).
    var tol = 1e-3;

    function near(a, b) { return Math.abs(a - b) <= tol; }

    function onPolyline(x, y, points) {
      for (var i = 0; i + 1 < points.length; i++) {
        var ax = points[i][0], ay = points[i][1];
        var dx = points[i + 1][0] - ax, dy = points[i + 1][1] - ay;
        var length2 = dx * dx + dy * dy;
        var t = length2 ? ((x - ax) * dx + (y - ay) * dy) / length2 : 0;
        t = Math.max(0, Math.min(1, t));
        var ex = ax + t * dx - x, ey = ay + t * dy - y;
        if (ex * ex + ey * ey <= tol * tol) return true;
      }
      return false;
    }

    function onOutline(s, layer) {
      if (layer.outline) {
        return [[s[0], s[1]], [s[3], s[4]], [(s[0] + s[3]) / 2, (s[1] + s[4]) / 2]]
          .every(function (p) { return onPolyline(p[0], p[1], layer.outline); });
      }
      var across = near(s[0], s[3]) && near(s[1], s[4]);
      var sides = [[0, d.x0], [0, d.x1]];
      if (!across) sides.push([1, layer.top], [1, layer.bottom]);
      return sides.some(function (side) {
        return near(s[side[0]], side[1]) && near(s[3 + side[0]], side[1]);
      });
    }

    function lineOf(s, layer) {
      if (onOutline(s, layer)) return null;
      var mx = (s[0] + s[3]) / 2, my = (s[1] + s[4]) / 2;
      for (var i = 0; i < lines.length; i++) {
        var points = lines[i].points || [];
        if (onPolyline(s[0], s[1], points) && onPolyline(s[3], s[4], points) &&
            onPolyline(mx, my, points)) return lines[i].id;
      }
      return null;
    }

    sections.forEach(function (section) {
      var layer = layers[section.key.split('__')[0]];
      if (!lines.length || !layer || !d) { edges[section.key] = section.edges; return; }
      var kept = [], byLine = {};
      for (var i = 0; i + 5 < section.edges.length; i += 6) {
        var s = section.edges.slice(i, i + 6);
        var line = lineOf(s, layer);
        if (line === null) kept.push.apply(kept, s);
        else (byLine[line] = byLine[line] || []).push.apply(byLine[line], s);
      }
      edges[section.key] = kept.length === section.edges.length ? section.edges : kept;
      lines.forEach(function (record) {
        if (byLine[record.id]) {
          seams.push({ line: record.id, section: section, edges: byLine[record.id] });
        }
      });
    });
    return { edges: edges, seams: seams };
  }

  /* The closed outline, in the section, of a drawn part that is a polygon swept along z
     or a box. Which parts a line can cut is the server's rule
     (core/model/schemas.py `CustomPart.section_outline`): only a cut part has pieces
     (`<part>__<id>` in `soil_body_keys`) that look its outline up here. */
  function partOutline(part) {
    var recipe = part && part.recipe;
    var points = null;
    if (recipe && recipe.kind === 'polygon_extrude' && recipe.vertices) {
      points = recipe.vertices.map(function (v) { return [v[0], v[1]]; });
    } else if (recipe && recipe.kind === 'box' && recipe.origin && recipe.size) {
      var x0 = recipe.origin[0], y0 = recipe.origin[1];
      var x1 = x0 + recipe.size[0], y1 = y0 + recipe.size[1];
      points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    }
    return points && points.length > 2 ? points.concat([points[0]]) : null;
  }

  /* Frees GPU memory before a group is replaced. The frozen code never does
     this (js/viewport.js:611-614); with a real backend the model is rebuilt on
     every edit, so leaking a buffer per rebuild adds up quickly. */
  function disposeGroup(group) {
    if (!group) return;
    group.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      // A badge's letter is a texture of its own (labelInterfaceFaces).
      if (o.material && o.material.map) o.material.map.dispose();
      if (o.material) o.material.dispose();
    });
    // The triad has its own scene, so remove from whichever one adopted the group.
    if (group.parent) group.parent.remove(group);
    else if (scene) scene.remove(group);
  }

  /* Conventional load symbols: the arrow tip is the application point and the shaft
     extends opposite to the force vector. Keeping this as a pure specification makes
     the 2D/3D placement rules testable without a renderer. */
  /* Where a load lies, whichever kind it is. Mirrors `Project.elevation_of` on the
     server: a point or line load carries its own y, and a surface load may leave it
     unset, which means the top of the model -- the reading every such load had before
     the field existed, and which a drawn embankment raises above `domain.y_top`. */
  function loadElevation(load, project) {
    if (load.kind !== 'surface') return load.y;
    if (load.y !== null && load.y !== undefined) return load.y;
    var span = (App.Model && App.Model.extentOf)
      ? App.Model.extentOf(project) : project.domain;
    return span.y_top;
  }

  /* The extent a symbol is sized against: what is drawn, not what is declared.
     `project.domain` is the block the layers fill and stays tens of metres
     wide around a 0.1 x 1 m column, so `size` -- the bounding box the viewport is
     framing -- is preferred whenever there is one. In 2D only the two axes on
     screen count: the third is edge-on to the camera. */
  function modelSpan(project, size) {
    var d = project.domain;
    var x = size ? size[0] : d.x1 - d.x0;
    var y = size ? size[1] : d.y_top - d.y_bottom;
    var z = size ? size[2] : d.z1 - d.z0;
    if (project.dimension !== 2) return Math.max(x, y, z);
    // In 2D only the section's own axes count; z is edge-on to the camera.
    return Math.max(x, y);
  }

  function loadGlyphSpec(load, project) {
    var vector = project.dimension === 2
      ? [load.components[0], load.components[1], 0]
      : (load.components || [0, 0, 0]);
    var magnitude = Math.sqrt(vector[0] * vector[0] + vector[1] * vector[1] +
                              vector[2] * vector[2]);
    var direction = magnitude > 0
      ? vector.map(function (component) { return component / magnitude; })
      : [0, -1, 0];
    var span = modelSpan(project, frame && frame.size);
    var spec = {
      kind: load.kind === 'point' ? 'point' : (project.dimension === 2 ? 'line' : 'surface'),
      direction: direction,
      // Purely proportional. A floor in metres made the arrow on a 0.1 x 1 m column
      // three quarters as tall as the column itself.
      length: span > 0 ? span * 0.08 : 1,
      anchors: [], active: load.active !== false, zero: magnitude === 0
    };
    spec.tails = [];
    if (load.kind === 'point') {
      spec.anchors.push([load.x, load.y, sectionOffset(project)]);
      return spec;
    }
    function samples(first, last, count) {
      var values = [];
      for (var i = 0; i < count; i++) values.push(first + (last - first) * i / (count - 1));
      return values;
    }
    if (project.dimension === 2) {
      var offset = sectionOffset(project);
      // Along the line, from its left end to its right: level unless `y1` says.
      var endY = load.y1 === null || load.y1 === undefined ? load.y : load.y1;
      var ys = samples(load.y, endY, 5);
      samples(load.x0, load.x1, 5).forEach(function (x, i) {
        spec.anchors.push([x, ys[i], offset]);
      });
      spec.tails.push(tailsOf(spec, [spec.anchors[0], spec.anchors[4]]));
      return spec;
    }
    // The load's own elevation, not `d.y_top`: the domain is only the layer block,
    // so a pad on a drawn embankment was being dragged down onto the layer soil the
    // moment the model switched to 3D. Mirrors the server's `Project.elevation_of`,
    // including what an unset level means -- see `loadElevation`.
    var y = loadElevation(load, project);
    samples(load.x0, load.x1, 3).forEach(function (x) {
      samples(load.z0, load.z1, 3).forEach(function (z) {
        spec.anchors.push([x, y, z]);
      });
    });
    spec.tails.push(tailsOf(spec, [
      [load.x0, y, load.z0], [load.x1, y, load.z0], [load.x1, y, load.z1],
      [load.x0, y, load.z1], [load.x0, y, load.z0]]));
    return spec;
  }

  /* The usual symbol of a distributed load: one straight line through the tails of
     its arrows, so it reads as a load spread over the line and stands off the face
     it presses on. `points` are on the loaded face; the line is where the arrows
     start. A load of nought has no arrows, so its line stays on the face and still
     shows where it is. */
  function tailsOf(spec, points) {
    var back = spec.zero ? 0 : spec.length;
    return points.map(function (point) {
      return [point[0] - spec.direction[0] * back, point[1] - spec.direction[1] * back,
              point[2] - spec.direction[2] * back];
    });
  }

  /* A normal load pushes perpendicular to its own line, so unlike the three vector
     kinds there is no single direction for the whole symbol: each segment carries its
     own. Pure, for the same reason `loadGlyphSpec` is.

     Walking the line in the order its points are stored, a positive pressure pushes to
     the right of the walking direction -- so a line drawn left to right along the top
     of the ground pushes down into it, which is the reading anyone expects. A negative
     pressure flips the arrows. The deck presses the same way: the exporter writes each
     segment against the drawn line, because Kratos presses to the left of a
     condition's own node order (core/kratos/writer.py, `_normal_load_conditions`), and
     warns where the arrows point out of the soil.

     The arrows show the size of the load along its line. A uniform load has arrows of
     one length. A hydrostatic one is nought at its water level and grows with depth
     below it, so its arrows grow from nought at the level to the full length at the
     deepest point, and the line through their tails is slanted: the triangle or
     trapezoid of a water pressure. Above the level there is no load and nothing is
     drawn. A hydrostatic load that is dry all along draws its line alone, so it still
     shows where it is. */
  function normalLoadGlyphSpec(load, project) {
    var points = load.points || [];
    var span = modelSpan(project, frame && frame.size);
    var length = span > 0 ? span * 0.08 : 1;
    var sign = load.pressure < 0 ? -1 : 1;
    var offset = sectionOffset(project);
    var spec = { arrows: [], tails: [], length: length, active: load.active !== false };

    var hydrostatic = load.fluid_pressure_type === 'Hydrostatic';
    var level = hydrostatic ? normalLoadLevel(load, project) : null;
    var deepest = 0;
    if (hydrostatic && level !== null) {
      points.forEach(function (q) { deepest = Math.max(deepest, level - q[1]); });
    }
    if (hydrostatic && !(deepest > 0)) {
      spec.tails.push(points.map(function (q) { return [q[0], q[1], offset]; }));
      return spec;
    }
    function size(y) {
      return hydrostatic ? length * Math.max(0, level - y) / deepest : length;
    }

    // No line along the loaded face: it reads as a bar laid on top of the model. The
    // line is through the tails of the arrows instead, one straight line per segment,
    // so a load on a slope or down a wall reads as a spread load too.
    var previous = null, tails = null;
    for (var i = 1; i < points.length; i += 1) {
      var start = points[i - 1], end = points[i];
      var dx = end[0] - start[0], dy = end[1] - start[1];
      var len = Math.sqrt(dx * dx + dy * dy);
      if (!len) continue;
      var direction = [sign * dy / len, -sign * dx / len, 0];
      // The part of the segment under the water, as fractions of it: all of it for a
      // uniform load.
      var from = 0, to = 1;
      if (hydrostatic) {
        var wetStart = start[1] < level, wetEnd = end[1] < level;
        if (!wetStart && !wetEnd) { previous = null; continue; }
        var crossing = dy ? (level - start[1]) / dy : 0;
        if (!wetStart) from = crossing;
        if (!wetEnd) to = crossing;
      }
      // A vertex shared with a segment in line with this one has one arrow; at a bend
      // each segment has its own, so both tail lines end on one.
      var straight = from === 0 && previous && Math.abs(previous[0] - direction[0]) < 1e-9
                     && Math.abs(previous[1] - direction[1]) < 1e-9;
      // Three to a uniform segment. A hydrostatic one has them closer, about a third
      // of the full length apart, so the growth with depth reads.
      var steps = hydrostatic
        ? Math.max(2, Math.ceil(len * (to - from) / (length / 3))) : 2;
      for (var step = straight ? 1 : 0; step <= steps; step += 1) {
        var t = from + (to - from) * step / steps;
        var tip = [start[0] + dx * t, start[1] + dy * t, offset];
        var arrowLength = size(tip[1]);
        // The arrow at the water level has no length, and three.js cannot draw one.
        if (arrowLength > length * 1e-6) {
          spec.arrows.push({ tip: tip, direction: direction, length: arrowLength });
        }
      }
      var first = [start[0] + dx * from, start[1] + dy * from];
      var last = [start[0] + dx * to, start[1] + dy * to];
      var endTail = tailPoint(last, direction, size(last[1]), offset);
      if (straight) tails.push(endTail);
      else {
        spec.tails.push(tails = [tailPoint(first, direction, size(first[1]), offset),
                                 endTail]);
      }
      previous = to === 1 ? direction : null;
    }

    return spec;
  }

  function tailPoint(point, direction, length, offset) {
    return [point[0] - direction[0] * length, point[1] - direction[1] * length, offset];
  }

  /* The water level of a hydrostatic load: its own, or the project's for a load saved
     before it had one (schemas.NormalLoad.reference_coordinate). */
  function normalLoadLevel(load, project) {
    if (typeof load.reference_coordinate === 'number') return load.reference_coordinate;
    var water = project && project.water;
    return water && typeof water.y === 'number' ? water.y : null;
  }

  function normalLoadGlyphGroup(load, project) {
    var spec = normalLoadGlyphSpec(load, project);
    var group = new THREE.Group();
    group.name = load.id + '-load-symbols';
    // A normal load's own blue, dark enough to hold its own against the section it is
    // drawn over, and not the red the three vector load kinds share -- this one is a
    // pressure on a face, usually water. Darker than the water slab's #2f8fd8 so the
    // two are still told apart where both are on screen.
    var color = spec.active ? 0x1f6fb0 : 0x777777;

    function mark(object) {
      object.traverse(function (child) {
        child.userData.key = load.id;
        child.userData.loadGlyph = true;
        if (child.material) {
          child.material.depthTest = false;
          child.material.transparent = true;
          child.material.opacity = spec.active ? 1 : 0.45;
        }
        child.renderOrder = 18;
      });
    }

    spec.arrows.forEach(function (entry) {
      var direction = new THREE.Vector3(
        entry.direction[0], entry.direction[1], entry.direction[2]);
      var tip = new THREE.Vector3(entry.tip[0], entry.tip[1], entry.tip[2]);
      // The head keeps the size of a full arrow's, and a short arrow is all head.
      var head = Math.min(spec.length * 0.16, entry.length);
      var arrow = new THREE.ArrowHelper(
        direction, tip.clone().addScaledVector(direction, -entry.length),
        entry.length, color, head, spec.length * 0.09 * head / (spec.length * 0.16));
      mark(arrow);
      group.add(arrow);
    });

    spec.tails.forEach(function (points) {
      var line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points.map(function (point) {
          return new THREE.Vector3(point[0], point[1], point[2]);
        })),
        new THREE.LineBasicMaterial({ color: color }));
      mark(line);
      line.userData.noPick = true;
      group.add(line);
    });

    return group;
  }

  function loadGlyphGroup(load, project) {
    var spec = loadGlyphSpec(load, project);
    var group = new THREE.Group();
    group.name = load.id + '-load-symbols';
    var color = spec.active ? 0xd4342d : 0x777777;

    spec.anchors.forEach(function (anchor) {
      var tip = new THREE.Vector3(anchor[0], anchor[1], anchor[2]);
      var direction = new THREE.Vector3(
        spec.direction[0], spec.direction[1], spec.direction[2]);
      var origin = tip.clone().addScaledVector(direction, -spec.length);
      if (!spec.zero) {
        var arrow = new THREE.ArrowHelper(
          direction, origin, spec.length, color,
          spec.length * 0.16, spec.length * 0.09);
        arrow.traverse(function (object) {
          object.userData.key = load.id;
          object.userData.loadGlyph = true;
          if (object.material) {
            object.material.depthTest = false;
            object.material.transparent = true;
            object.material.opacity = spec.active ? 1 : 0.45;
          }
          object.renderOrder = 18;
        });
        group.add(arrow);
      }
    });

    var markerRadius = spec.length * 0.045;
    if (spec.kind === 'point') {
      var marker = new THREE.Mesh(
        new THREE.SphereGeometry(markerRadius, 10, 6),
        new THREE.MeshBasicMaterial({ color: color, depthTest: false }));
      marker.position.set(spec.anchors[0][0], spec.anchors[0][1], spec.anchors[0][2]);
      marker.userData.key = load.id;
      marker.userData.loadGlyph = true;
      marker.renderOrder = 19;
      group.add(marker);
    }
    // Through the tails of the arrows (`tailsOf`), at the elevation the arrows use.
    spec.tails.forEach(function (points) {
      var outline = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points.map(function (point) {
          return new THREE.Vector3(point[0], point[1], point[2]);
        })),
        new THREE.LineBasicMaterial({ color: color, depthTest: false,
                                      transparent: true,
                                      opacity: spec.active ? 1 : 0.45 }));
      outline.userData.noPick = true;
      outline.userData.key = load.id;
      outline.userData.loadGlyph = true;
      outline.renderOrder = 18;
      group.add(outline);
    });
    return group;
  }

  /* ── The boundary conditions ─────────────────────────────────────────────
     Each condition drawn from its own record, client side, like the water line.

     2D: a fixed support on a face or a line (x and y held) is hatched ground on the
     edge itself, drawn without a break from its start to its end. A roller on a face
     or a line (one of them held) is a row of the point's roller symbol along it,
     pointing along the one it holds. A support at a point is one symbol: a triangle on
     hatched ground, or a triangle on two wheels for a roller. A water pressure is its
     own level or phreatic line, dashed, with no words beside it (a uniform one: its
     target outlined); on a line, the pressure diagram with its deepest value. 3D: the
     face outline in the condition's colour, and a level as the outline of its plane.

     Pure, for the same reason `loadGlyphSpec` is: the arithmetic is the half a test
     can reach. `lines` are polylines of [x, y, z]; `strips` are the straight pieces of
     a fixed face or line support, from, to and the side they stand out to; `symbols`
     are where a single symbol stands, the outward direction it points from, and
     whether it is a roller. */
  var SUPPORT_COLOR = 0x2e7d32;
  var WATER_COLOR = 0x1f6fb0;
  // A water pressure on a line or a face of its own: indigo, apart from the phreatic
  // line's blue and the water on the ground's light blue, and from the head lines'.
  var CONDITION_PRESSURE_COLOR = '#3949ab';
  // A prescribed flux: cyan, the water moving rather than standing.
  var FLUX_COLOR = '#0097a7';
  // An impermeable line: dark slate, a screen rather than water.
  var IMPERMEABLE_COLOR = '#37474f';
  var SYMBOL_SPACING = 4;          // between two symbols on a face, in symbol sizes
  var NODE_RING = 0.6;             // a point condition's ring radius, in symbol sizes

  /* Where the symbols stand on a line of [x, y] points: at each corner, and evenly
     between, about `spacing` apart. A line with no length (a face the soil only touches
     at a corner) has the one symbol. */
  function alongLine(points, spacing) {
    if (!points.length) return [];
    var out = [[points[0][0], points[0][1]]];
    for (var i = 1; i < points.length; i += 1) {
      var a = points[i - 1], b = points[i];
      var length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-9) continue;
      var count = Math.max(1, Math.min(24, Math.round(length / spacing)));
      for (var step = 1; step <= count; step += 1) {
        var t = step / count;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  }

  /* Where a roller points: out of the face when the face's normal is the component it
     holds, else along that component, toward -x or -y. */
  function rollerOutward(held, face) {
    var faceOut = face && OUTWARD[face];
    if (faceOut && faceOut[held] !== 0) return faceOut;
    return held === 0 ? [-1, 0] : [0, -1];
  }

  /* A fixed face or line support as strips, one per straight piece of `points`
     ([x, y]), each standing out on the side of `outward`; a piece along `outward`
     stands out to -x (or -y) instead. A line with no length (a face the soil only
     touches at a corner) is the one symbol. */
  function supportStrips(points, outward, z) {
    var out = { strips: [], symbols: [] };
    for (var i = 1; i < points.length; i += 1) {
      var a = points[i - 1], b = points[i];
      var length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-9) continue;
      var dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      var normal = [dir[1], -dir[0]];
      var side = normal[0] * outward[0] + normal[1] * outward[1];
      if (Math.abs(side) < 1e-9) side = normal[0] !== 0 ? -normal[0] : -normal[1];
      if (side < 0) normal = [-normal[0], -normal[1]];
      out.strips.push({ from: [a[0], a[1], z], to: [b[0], b[1], z],
                        outward: [normal[0] + 0, normal[1] + 0] });
    }
    if (!out.strips.length && points.length) {
      out.symbols.push({ at: [points[0][0], points[0][1], z], outward: outward,
                         roller: false });
    }
    return out;
  }

  /* The faces of the soil as the build drew it. The export finds a face on the meshed
     soil (core/kratos/writer.py `_boundary_nodes`), not on `project.domain`: a layer
     stack shallower than the domain, or a drawn body beyond it, moves the face. This
     takes the same rule to the drawn sections -- the soil's lowest and highest plane
     on each axis, across the soil points that lie on it. Null with no soil drawn.

     Pure: `sections` are the build payload's, `keys` the soil bodies among them. */
  function soilFaceOutlines(sections, keys, project) {
    var wanted = {};
    (keys || []).forEach(function (key) { wanted[key] = true; });
    var points = [];
    (sections || []).forEach(function (section) {
      if (!wanted[section.key]) return;
      var p = section.positions || [];
      for (var i = 0; i + 2 < p.length; i += 3) points.push([p[i], p[i + 1], p[i + 2]]);
    });
    if (!points.length) return null;
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    points.forEach(function (q) {
      for (var k = 0; k < 3; k += 1) {
        lo[k] = Math.min(lo[k], q[k]);
        hi[k] = Math.max(hi[k], q[k]);
      }
    });
    var tol = 1e-6 * Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1);
    // The span along `other` of the soil points on the plane `axis` = `value`.
    function range(axis, value, other) {
      var a = Infinity, b = -Infinity;
      points.forEach(function (q) {
        if (Math.abs(q[axis] - value) > tol) return;
        a = Math.min(a, q[other]);
        b = Math.max(b, q[other]);
      });
      return [a, b];
    }
    if (project.dimension === 2) {
      var z = sectionOffset(project);
      var bottom = range(1, lo[1], 0), top = range(1, hi[1], 0);
      var left = range(0, lo[0], 1), right = range(0, hi[0], 1);
      return {
        bottom: [[bottom[0], lo[1], z], [bottom[1], lo[1], z]],
        top: [[top[0], hi[1], z], [top[1], hi[1], z]],
        left: [[lo[0], left[0], z], [lo[0], left[1], z]],
        right: [[hi[0], right[0], z], [hi[0], right[1], z]]
      };
    }
    function rectangle(axis, value) {
      var u = axis === 0 ? 1 : 0, v = axis === 2 ? 1 : 2;
      var ru = range(axis, value, u), rv = range(axis, value, v);
      return [[ru[0], rv[0]], [ru[1], rv[0]], [ru[1], rv[1]], [ru[0], rv[1]], [ru[0], rv[0]]]
        .map(function (c) {
          var q = [0, 0, 0];
          q[axis] = value; q[u] = c[0]; q[v] = c[1];
          return q;
        });
    }
    return {
      bottom: rectangle(1, lo[1]), top: rectangle(1, hi[1]),
      left: rectangle(0, lo[0]), right: rectangle(0, hi[0]),
      front: rectangle(2, lo[2]), back: rectangle(2, hi[2])
    };
  }

  /* A face of the model: the soil's own when it was measured (none when there is no
     soil, `outlines` empty), else the domain's. */
  function faceOutline(project, face, outlines) {
    if (outlines) return outlines[face] || null;
    var d = project.domain;
    if (project.dimension === 2) {
      var z = sectionOffset(project);
      return {
        bottom: [[d.x0, d.y_bottom, z], [d.x1, d.y_bottom, z]],
        top: [[d.x0, d.y_top, z], [d.x1, d.y_top, z]],
        left: [[d.x0, d.y_bottom, z], [d.x0, d.y_top, z]],
        right: [[d.x1, d.y_bottom, z], [d.x1, d.y_top, z]]
      }[face] || null;
    }
    var yb = d.y_bottom, yt = d.y_top;
    return {
      bottom: [[d.x0, yb, d.z0], [d.x1, yb, d.z0], [d.x1, yb, d.z1], [d.x0, yb, d.z1], [d.x0, yb, d.z0]],
      top: [[d.x0, yt, d.z0], [d.x1, yt, d.z0], [d.x1, yt, d.z1], [d.x0, yt, d.z1], [d.x0, yt, d.z0]],
      left: [[d.x0, yb, d.z0], [d.x0, yt, d.z0], [d.x0, yt, d.z1], [d.x0, yb, d.z1], [d.x0, yb, d.z0]],
      right: [[d.x1, yb, d.z0], [d.x1, yt, d.z0], [d.x1, yt, d.z1], [d.x1, yb, d.z1], [d.x1, yb, d.z0]],
      front: [[d.x0, yb, d.z0], [d.x1, yb, d.z0], [d.x1, yt, d.z0], [d.x0, yt, d.z0], [d.x0, yb, d.z0]],
      back: [[d.x0, yb, d.z1], [d.x1, yb, d.z1], [d.x1, yt, d.z1], [d.x0, yt, d.z1], [d.x0, yb, d.z1]]
    }[face] || null;
  }

  var OUTWARD = { bottom: [0, -1], top: [0, 1], left: [-1, 0], right: [1, 0] };

  /* The point a fraction `t` of the way along the polyline `path` of [x, y, z], by
     length; null for a path with none. */
  function alongPath(path, t) {
    var total = 0, k;
    for (k = 1; k < path.length; k += 1) {
      total += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
    }
    if (!(total > 0)) return null;
    var left = total * t;
    for (k = 1; k < path.length; k += 1) {
      var a = path[k - 1], b = path[k];
      var length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (left <= length && length > 0) {
        var f = left / length;
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2]];
      }
      left -= length;
    }
    return path[path.length - 1].slice();
  }

  /* `water`, when given, is the water of the stage on screen (`App.Stages.waterIn`): a
     water line the stage has on is drawn as that stage has it -- its phreatic line, or
     a head line, with the values the stage gives it -- whatever its record is typed. */
  function conditionGlyphSpec(record, project, outlines, water) {
    var staged = water && water.conditions && water.conditions[record.id];
    if (staged) record = staged;
    var spec = { kind: record.kind, lines: [], strips: [], symbols: [], dashed: false,
                 active: record.active !== false };
    var d = project.domain;
    var two = project.dimension === 2;
    var z = two ? sectionOffset(project) : (d.z0 + d.z1) / 2;
    var span = modelSpan(project, frame && frame.size);
    spec.size = span > 0 ? span * 0.022 : 0.5;
    if (!two && (record.on === 'line' || record.on === 'point')) return spec;

    if (record.kind === 'displacement') {
      if (record.on === 'face' && !two) {
        var box = faceOutline(project, record.face, outlines);
        if (box) spec.lines.push(box);
        return spec;
      }
      // The section holds z by itself: a 2D symbol says what is held in x and y.
      var heldX = !!record.fixed[0], heldY = !!record.fixed[1];
      if (!heldX && !heldY) return spec;
      var roller = heldX !== heldY;
      var face = record.on === 'face' ? record.face : null;
      var outward = roller ? rollerOutward(heldX ? 0 : 1, face)
        : (face ? OUTWARD[face] : [0, -1]);
      var path = null;
      if (record.on === 'face') {
        var outline = faceOutline(project, record.face, outlines);
        if (!outline) return spec;
        path = [outline[0], outline[1]];
      } else if (record.on === 'line') {
        path = record.points || [];
        spec.lines.push(path.map(function (p) { return [p[0], p[1], z]; }));
      }
      if (path && roller) {
        // A row of triangles on two wheels, tips on the face or line, pointing along
        // the component it holds.
        alongLine(path, SYMBOL_SPACING * spec.size).forEach(function (at) {
          spec.symbols.push({ at: [at[0], at[1], z], outward: outward, roller: true });
        });
      } else if (path) {
        var drawn = supportStrips(path, outward, z);
        spec.strips = drawn.strips;
        spec.symbols = drawn.symbols;
      } else if (record.on === 'point') {
        var p = (record.points || [[0, 0]])[0];
        spec.symbols.push({ at: [p[0], p[1], z], outward: outward, roller: roller });
      }
      return spec;
    }

    // An impermeable line: a screen, its line hatched on both sides, in no water's
    // colour -- no water passes it.
    if (record.kind === 'impermeable') {
      spec.color = IMPERMEABLE_COLOR;
      var screen = (record.points || []).map(function (q) { return [q[0], q[1], z]; });
      if (screen.length > 1) spec.lines.push(screen);
      for (var s2 = 0; two && s2 + 1 < screen.length; s2 += 1) {
        var from = screen[s2], to = screen[s2 + 1];
        var run = Math.hypot(to[0] - from[0], to[1] - from[1]);
        if (!(run > 0)) continue;
        var n = [(to[1] - from[1]) / run, -(to[0] - from[0]) / run];
        spec.strips.push({ from: from, to: to, outward: n },
                         { from: from, to: to, outward: [-n[0], -n[1]] });
      }
      return spec;
    }

    // A seepage face: its edge or line, with arrows out of the soil. A flux the same,
    // its arrows into the soil where water flows in and out where it flows out. A flux
    // on a line inside the soil has soil on both sides: its arrows leave the line to
    // both where water flows in, and come to it from both where it flows out.
    if (record.kind === 'seepage' || record.kind === 'flux') {
      var into = record.kind === 'flux' && !(record.value < 0);
      var both = record.kind === 'flux' && record.on === 'line' && two
        && App.BoundaryConditions && App.BoundaryConditions.insideSoil
        && App.BoundaryConditions.insideSoil(project, record.points || []);
      if (record.kind === 'flux') spec.color = FLUX_COLOR;
      var path = record.on === 'face'
        ? faceOutline(project, record.face, outlines)
        : (record.points || []).map(function (q) { return [q[0], q[1], z]; });
      if (!path || path.length < 2 || !two) {
        if (path) spec.lines.push(path);
        return spec;
      }
      spec.lines.push(path);
      var centre = [(d.x0 + d.x1) / 2, (d.y_bottom + d.y_top) / 2];
      for (var k = 0; k + 1 < path.length; k += 1) {
        var a = path[k], b = path[k + 1];
        var length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!(length > 0)) continue;
        var normalOut = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
        var middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if ((middle[0] - centre[0]) * normalOut[0] + (middle[1] - centre[1]) * normalOut[1] < 0) {
          normalOut = [-normalOut[0], -normalOut[1]];
        }
        if (both) {
          // An arrow is drawn from 0.15 to 1 symbol size off its point, along `outward`:
          // one standing that far off the line, pointing back, ends at the line.
          var off = into ? 0 : 1.15 * spec.size;
          alongLine([a, b], SYMBOL_SPACING * spec.size).forEach(function (at) {
            [normalOut, [-normalOut[0], -normalOut[1]]].forEach(function (n) {
              spec.symbols.push({ at: [at[0] + n[0] * off, at[1] + n[1] * off, z],
                                  outward: into ? n : [-n[0], -n[1]], arrow: true });
            });
          });
          continue;
        }
        if (into) normalOut = [-normalOut[0], -normalOut[1]];
        alongLine([a, b], SYMBOL_SPACING * spec.size).forEach(function (at) {
          spec.symbols.push({ at: [at[0], at[1], z], outward: normalOut, arrow: true });
        });
      }
      return spec;
    }

    // A water pressure: its level or line, dashed. The symbol carries no words: the
    // name and the value are in the Model explorer.
    spec.dashed = true;
    var type = record.fluid_pressure_type;
    if (type === 'Hydrostatic' && typeof record.reference_coordinate === 'number') {
      var y = record.reference_coordinate;
      spec.lines.push(two ? [[d.x0, y, z], [d.x1, y, z]]
        : [[d.x0, y, d.z0], [d.x1, y, d.z0], [d.x1, y, d.z1], [d.x0, y, d.z1], [d.x0, y, d.z0]]);
      // On a line or a face (2D), the pressure is on that line only: the line, solid,
      // and the pressure along it, as a diagram that grows with the depth below the
      // level, with the deepest pressure beside it.
      var target = !two ? null
        : record.on === 'face' ? faceOutline(project, record.face, outlines)
        : record.on === 'line'
          ? (record.points || []).map(function (q) { return [q[0], q[1], z]; })
          : null;
      if (target && target.length > 1 && App.SurfaceWater && App.SurfaceWater.along) {
        spec.color = CONDITION_PRESSURE_COLOR;
        var pieces = App.SurfaceWater.along(record, target,
                                            [(d.x0 + d.x1) / 2, (d.y_bottom + d.y_top) / 2]);
        var reach = spec.size * 1.6;
        var diagram = App.SurfaceWater.glyph(pieces, reach, reach * 1.4);
        spec.diagram = { path: target, pieces: pieces, glyph: diagram,
                         text: diagram.deepestAt
                           ? App.SurfaceWater.pressureText(project, diagram.deepest) : null };
      }
    } else if ((type === 'Phreatic_Multi_Line' || type === 'Head_Line')
               && record.x_coordinates) {
      var zs = record.z_coordinates;
      var waterPath = record.x_coordinates.map(function (x, k) {
        return [x, record.y_coordinates[k], two ? z : (zs ? zs[k] : z)];
      });
      spec.lines.push(waterPath);
      // A water line the soils take (`App.BoundaryConditions.waterLines`): in the colour
      // its soils are filled with in Flow conditions. The phreatic line solid, with the
      // water-table mark (an inverted triangle) where it starts; a head line dashed, so
      // the two never read as one another.
      var BC = App.BoundaryConditions;
      var list = project.boundary_conditions || [];
      // In a stage, its own phreatic line (`Stage.phreatic_line`); head lines keep the
      // colour of their place in the list either way.
      var phreaticId = staged ? (water.phreatic ? water.phreatic.id : null) : undefined;
      var color = BC && BC.waterLineColor ? BC.waterLineColor(record, list, phreaticId) : null;
      if (color) {
        spec.color = color;
        if (type === 'Phreatic_Multi_Line') {
          spec.waterLine = 'phreatic';
          spec.dashed = false;
          var mark = alongPath(waterPath, 0.15);
          if (two && mark) spec.symbols.push({ at: mark, outward: [0, 1], waterTable: true });
        } else {
          spec.waterLine = 'head';
        }
      }
    } else if (type === 'Uniform') {
      var where = record.on === 'face' ? faceOutline(project, record.face, outlines)
        : record.on === 'line'
          ? (record.points || []).map(function (q) { return [q[0], q[1], z]; })
          : null;
      if (where) spec.lines.push(where);
    }
    // On a point: the node the pressure is held at, marked where it is (a dot in a
    // ring), in the colour of a pressure of its own, so it can be seen and picked.
    if (record.on === 'point' && record.points && record.points.length) {
      var node = record.points[0];
      spec.color = CONDITION_PRESSURE_COLOR;
      spec.symbols.push({ at: [node[0], node[1], z], outward: [0, 1], node: true });
    }
    return spec;
  }

  function conditionGlyphGroup(record, project, outlines, water) {
    var spec = conditionGlyphSpec(record, project, outlines, water);
    var group = new THREE.Group();
    group.name = record.id + '-condition';
    var color = !spec.active ? 0x777777
      : record.kind === 'displacement' ? SUPPORT_COLOR
      : spec.color ? new THREE.Color(spec.color).getHex() : WATER_COLOR;

    spec.lines.forEach(function (points) {
      if (points.length < 1) return;
      var vectors = points.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); });
      if (vectors.length === 1) {
        var dot = new THREE.Mesh(new THREE.SphereGeometry(spec.size * 0.25, 10, 8),
                                 new THREE.MeshBasicMaterial({ color: color }));
        dot.position.copy(vectors[0]);
        group.add(dot);
        return;
      }
      var material = spec.dashed
        ? new THREE.LineDashedMaterial({ color: color, dashSize: spec.size,
                                         gapSize: spec.size * 0.6 })
        : new THREE.LineBasicMaterial({ color: color });
      var line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(vectors), material);
      if (spec.dashed) line.computeLineDistances();
      group.add(line);
    });

    var s = spec.size;
    function stroke(points, segments) {
      var geometry = new THREE.BufferGeometry().setFromPoints(points);
      var material = new THREE.LineBasicMaterial({ color: color });
      group.add(segments ? new THREE.LineSegments(geometry, material)
                         : new THREE.Line(geometry, material));
    }
    // A point `along` the side direction and `out` along `o`, from `at`.
    function frame(at, side, o) {
      return function (along, out) {
        return new THREE.Vector3(at[0] + side[0] * along + o[0] * out,
                                 at[1] + side[1] * along + o[1] * out, at[2]);
      };
    }
    /* Ground from `from` to `to` at `out`: its line and parallel slashes beyond it,
       evenly spaced and leaning back, so none sticks out past either end. */
    function hatchedGround(p, from, to, out) {
      var count = Math.max(1, Math.round((to - from) / (0.3 * s)));
      var step = (to - from) / count;
      var pairs = [p(from, out), p(to, out)];
      for (var k = 1; k <= count; k += 1) {
        var u = from + step * k;
        pairs.push(p(u, out), p(u - step, out + 0.35 * s));
      }
      stroke(pairs, true);
    }
    function wheel(p, along, out, radius) {
      var ring = [];
      for (var k = 0; k <= 16; k += 1) {
        var angle = (k / 16) * Math.PI * 2;
        ring.push(p(along + Math.cos(angle) * radius, out + Math.sin(angle) * radius));
      }
      stroke(ring);
    }

    spec.strips.forEach(function (strip) {
      var a = strip.from, b = strip.to;
      var length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(length > 0)) return;
      var p = frame(a, [(b[0] - a[0]) / length, (b[1] - a[1]) / length], strip.outward);
      // Hatched ground on the edge itself, end to end.
      hatchedGround(p, 0, length, 0);
    });

    spec.symbols.forEach(function (symbol) {
      var o = symbol.outward;
      var p = frame(symbol.at, [-o[1], o[0]], o);
      if (symbol.waterTable) {
        // The water table: an inverted triangle standing on the line, and two short
        // strokes under it.
        stroke([p(0, 0), p(-0.5 * s, 0.85 * s), p(0.5 * s, 0.85 * s), p(0, 0)]);
        stroke([p(-0.4 * s, -0.25 * s), p(0.4 * s, -0.25 * s),
                p(-0.22 * s, -0.5 * s), p(0.22 * s, -0.5 * s)], true);
        return;
      }
      if (symbol.node) {
        // A node held at a water pressure: a filled dot in a ring. The whole ring picks
        // it (`pickRadius`, read by `screenTargets`), not only its centre.
        var disc = new THREE.Mesh(new THREE.CircleGeometry(0.28 * s, 20),
                                  new THREE.MeshBasicMaterial({ color: color }));
        disc.position.set(symbol.at[0], symbol.at[1], symbol.at[2]);
        disc.userData.pickRadius = NODE_RING * s;
        group.add(disc);
        var ring = [];
        for (var k = 0; k <= 24; k += 1) {
          var angle = (k / 24) * Math.PI * 2;
          ring.push(p(Math.cos(angle) * NODE_RING * s, Math.sin(angle) * NODE_RING * s));
        }
        stroke(ring);
        return;
      }
      if (symbol.arrow) {
        // Water leaving the soil: a short arrow pointing out of it.
        stroke([p(0, 0.15 * s), p(0, 1.0 * s), p(-0.25 * s, 0.7 * s), p(0, 1.0 * s),
                p(0.25 * s, 0.7 * s)]);
        return;
      }
      // A triangle with its tip on the point.
      stroke([p(0, 0), p(-0.5 * s, 0.8 * s), p(0.5 * s, 0.8 * s), p(0, 0)]);
      if (symbol.roller) {
        // On two wheels, on hatched ground.
        wheel(p, -0.25 * s, 0.94 * s, 0.14 * s);
        wheel(p, 0.25 * s, 0.94 * s, 0.14 * s);
        hatchedGround(p, -0.7 * s, 0.7 * s, 1.08 * s);
      } else {
        // On hatched ground.
        hatchedGround(p, -0.7 * s, 0.7 * s, 0.8 * s);
      }
    });

    // A pressure on a line of its own: the line, thick where the water presses on it,
    // and the diagram of the pressure filled and hatched, without heads -- a condition
    // the soil is held to, not a load.
    var diagramFill = null;
    if (spec.diagram) {
      var zd = spec.diagram.path[0][2];
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(
        spec.diagram.path.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); })),
        new THREE.LineBasicMaterial({ color: color })));
      spec.diagram.pieces.forEach(function (piece) {
        group.add(pressureBand(piece, spec.size * 0.3, zd, color));
      });
      var tails = spec.diagram.glyph.tails;
      if (tails.length === spec.diagram.pieces.length && tails.length) {
        diagramFill = quadsMesh(spec.diagram.pieces.map(function (piece, i) {
          return [piece.a, piece.b, tails[i][1], tails[i][0]];
        }), zd, color);
        group.add(diagramFill);
      }
      addPressureDiagram(group, spec.diagram.glyph, zd, color);
      // Written past the end of the deepest tick.
      var deep = spec.diagram.glyph.deepestAt;
      var away = spec.diagram.glyph.deepestInward;
      if (spec.diagram.text && deep && away) {
        var off = spec.size * 1.6 + spec.size * 1.2;
        var label = makeLabel(spec.diagram.text, deep[0] - away[0] * off,
                              deep[1] - away[1] * off, zd, spec.size * 0.7);
        // Not over a result: the contours and the legend say what is there (`syncGlyphLabels`).
        label.userData.glyphLabel = true;
        label.visible = !(App.state && App.state.mode === 'results');
        group.add(label);
      }
    }
    group.traverse(function (child) {
      child.userData.key = record.id;
      if (child.material) {
        child.material.depthTest = false;
        child.material.transparent = true;
        child.material.opacity = (spec.active ? 1 : 0.45) * (child === diagramFill ? 0.3 : 1);
        if (child === diagramFill) child.material.depthWrite = false;
      }
      child.renderOrder = child === diagramFill ? 17 : 18;
    });
    return group;
  }

  function addConditionGlyphs(sections) {
    var soil = soilKeysOf(App.PROJECT, App.LAYERS).concat(
      ((App.PROJECT && App.PROJECT.custom_parts) || []).filter(function (part) {
        return part.soil || part.mat;   // CustomPart.soil
      }).map(function (part) { return part.key; }));
    // No soil, no face: the export has none either, and a support drawn round an
    // empty site would hold nothing.
    conditionOutlines = App.PROJECT ? soilFaceOutlines(sections, soil, App.PROJECT) || {} : null;
    drawConditionGlyphs(App.state && App.state.mode);
  }

  /* The face outlines of the last build, and what the condition glyphs were last drawn
     for (`glyphWaterKey`): a stage selected or a result opened redraws them only when
     its water differs. */
  var conditionOutlines = null;
  var drawnGlyphWater = null;

  /* The water of the stage `mode` shows, or null for the model as built: the stage
     chosen beside the tabs in Structures, Flow conditions and Calculation settings, the
     stage of the result in Results. Its conditions carry the values the stage gives
     them: the components a support holds there, a water line's points.

     `supports` asks for the stage the supports are drawn in instead: the stage chosen
     beside the tabs in every tab that draws them (Soil, Structures, Mesh, Calculation
     settings), so a support edited in a stage shows what it holds there in each of
     them. The water conditions keep the tabs above. */
  function glyphWater(mode, supports) {
    var S = App.Stages, project = App.PROJECT;
    if (!S || !S.waterIn || !S.chainTo || !project || !(project.stages || []).length) {
      return null;
    }
    var staged = supports ? mode !== 'results'
      : (mode === 'staged' || mode === 'flow' || mode === 'structures');
    var stage = staged
      ? viewedStage(App.state && App.state.phase)
      : mode === 'results' ? (resultsStage() || {}).stage : null;
    if (stage == null || !S.chainTo(project, stage).length) return null;
    return S.waterIn(project, stage);
  }

  function glyphWaterKey(water) {
    return water ? JSON.stringify([water.phreatic ? water.phreatic.id : null,
                                   water.conditions]) : '';
  }

  function glyphKey(mode) {
    return glyphWaterKey(glyphWater(mode)) + '|' + glyphWaterKey(glyphWater(mode, true));
  }

  /* Each condition's glyph, as the stage `mode` shows has it (`glyphWater`): a
     support as the stage chosen beside the tabs has it, a water condition as before. */
  function drawConditionGlyphs(mode) {
    var water = glyphWater(mode);
    var supportWater = glyphWater(mode, true);
    drawnGlyphWater = glyphKey(mode);
    ((App.PROJECT && App.PROJECT.boundary_conditions) || []).forEach(function (record) {
      var group = groups[record.id];
      if (!group) {
        group = groups[record.id] = new THREE.Group();
        group.name = record.id;
        scene.add(group);
      }
      group.children.slice().forEach(function (child) {
        if (child.name !== record.id + '-condition') return;
        group.remove(child);
        disposeGroup(child);
      });
      group.add(conditionGlyphGroup(record, App.PROJECT, conditionOutlines,
                                    record.kind === 'displacement' ? supportWater : water));
    });
  }

  /* On a change of tab or stage: the glyphs redrawn when the water they show is no
     longer the water on screen -- a stage with a phreatic line of its own. */
  function syncConditionGlyphs(mode) {
    if (!scene || !App.PROJECT || conditionOutlines === null) return;
    if (glyphKey(mode) === drawnGlyphWater) return;
    drawConditionGlyphs(mode);
  }

  /* The keys of the conditions, supports and water pressures apart. Both are in every
     mode but Results, and drawn until the user hides them by Hide in the Model
     explorer's menu; one hidden is drawn again while it is selected
     (`revealConditions`). Their check box there is "active", not the eye
     (addConditionChecks in frontend/js/patches.js). */
  function conditionKeysOf(project) {
    var supports = [], water = [];
    ((project && project.boundary_conditions) || []).forEach(function (record) {
      (record.kind === 'displacement' ? supports : water).push(record.id);
    });
    return { supports: supports, water: water };
  }

  /* ── The water line ──────────────────────────────────────────────────────
     The phreatic level, drawn by the client rather than tessellated by the server.

     A `layered_soil` project has no water geometry at all -- `Project.part_keys`
     omits "water" on that path, so the thin slab the full build raises is never
     meshed and the level cannot be seen. That is the path the blank project and
     a staged model script both take, so the level being invisible is the normal
     case rather than an edge one, and a deck whose every pore pressure is stated
     about a number nobody can see is the thing worth fixing (plan sec 7.2).

     Pure, and separated from the THREE objects below for the same reason
     `loadGlyphSpec` is: this is the half with the arithmetic, and it is the half a
     test can reach. */
  function waterLineSpec(project) {
    var d = project && project.domain;
    var w = project && project.water;
    if (!d || !w || typeof w.y !== 'number') return null;
    if (typeof d.x0 !== 'number' || typeof d.x1 !== 'number') return null;

    // The same overhang the slab has, and for the same reason WaterLevel's own
    // comment gives: the level has to read against the model's outside faces rather
    // than stopping flush with them.
    var m = typeof w.margin === 'number' ? w.margin : 0;
    var x0 = d.x0 - m, x1 = d.x1 + m, y = w.y;

    if (project.dimension === 2) {
      var z = sectionOffset(project);
      return { y: y, points: [[x0, y, z], [x1, y, z]] };
    }
    // A single line in 3D would be an arbitrary chord through the model. The level is
    // a plane there, so the outline of that plane is the honest drawing of it.
    var z0 = d.z0 - m, z1 = d.z1 + m;
    return { y: y, points: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1],
                            [x0, y, z0]] };
  }

  function addWaterLine() {
    var spec = waterLineSpec(App.PROJECT);
    if (!spec) return;
    var group = groups.water;
    if (!group) {
      group = groups.water = new THREE.Group();
      group.name = 'water';
      scene.add(group);
    }
    var line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(spec.points.map(function (point) {
        return new THREE.Vector3(point[0], point[1], point[2]);
      })),
      // The slab's own blue (#2f8fd8), so the drawn level and a tessellated one read
      // as the same object in a project that has both. depthTest off because the
      // level is a reference plane, not a solid: it is meant to be legible through
      // the ground it passes behind.
      new THREE.LineBasicMaterial({ color: 0x2f8fd8, depthTest: false }));
    // Picked on screen, a few pixels either side of it (`linesUnderPointer`); a click
    // farther into the soil still picks the soil.
    line.userData.key = 'water';
    line.renderOrder = 17;
    group.add(line);
  }

  /* A line that splits the soil, where it is drawn: the polyline in the section, at
     z = 0 as the section is. A solid model has it swept across the domain, so both ends
     of the sweep. */
  function linePaths(record, project) {
    var at = project.dimension === 2 ? [0] : [project.domain.z0, project.domain.z1];
    return at.map(function (z) {
      return (record.points || []).map(function (point) { return [point[0], point[1], z]; });
    });
  }

  /* Dashed, and drawn over the soil: a line can lie inside a body, where it splits nothing
     and has no seam to show it. Never a pick target, as the water level is not: it would
     steal clicks meant for the soil. The explorer's row selects it. */
  function addLineGlyphs() {
    var project = App.PROJECT;
    if (!project) return;
    var d = project.domain;
    var dash = Math.max(d.x1 - d.x0, d.y_top - d.y_bottom) / 120;
    (project.lines || []).forEach(function (record) {
      var group = groups[record.id];
      if (!group) {
        group = groups[record.id] = new THREE.Group();
        group.name = record.id;
        scene.add(group);
      }
      linePaths(record, project).forEach(function (path) {
        var line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(path.map(function (point) {
            return new THREE.Vector3(point[0], point[1], point[2]);
          })),
          new THREE.LineDashedMaterial({ color: 0x7b1fa2, dashSize: dash, gapSize: dash / 2,
                                         depthTest: false }));
        line.computeLineDistances();
        line.userData.noPick = true;
        line.renderOrder = 16;
        group.add(line);
      });
    });
  }

  /* The keys of the groups holding load symbols, which are picked on screen
     (`screenTargets`). */
  var loadGlyphIds = [];
  var drawnLoadValues = null;

  /* The stage whose loads `mode` shows, each with the force the stage gives it
     (`Stage.condition_values`): the stage chosen beside the tabs in Structures and
     Calculation settings, where a load's values in a stage are edited. Null for the
     loads as built. */
  function loadStage(mode) {
    var S = App.Stages, project = App.PROJECT;
    if (!S || !S.valuesIn || !S.chainTo || !project || !(project.stages || []).length) {
      return null;
    }
    if (mode !== 'structures' && mode !== 'staged') return null;
    var stage = viewedStage(App.state && App.state.phase);
    return stage != null && S.chainTo(project, stage).length ? stage : null;
  }

  function loadValuesKey(mode) {
    var stage = loadStage(mode);
    return stage == null ? '' : JSON.stringify(App.Stages.stageValues(App.PROJECT, stage));
  }

  /* On a change of tab or stage: the load arrows redrawn when the forces they show are
     no longer the ones on screen. */
  function syncLoadGlyphs(mode) {
    if (!scene || !App.PROJECT) return;
    if (loadValuesKey(mode) === drawnLoadValues) return;
    loadGlyphIds.forEach(function (id) {
      var group = groups[id];
      if (!group) return;
      group.children.slice().forEach(function (child) {
        if (child.name !== id + '-load-symbols') return;
        group.remove(child);
        disposeGroup(child);
      });
    });
    addLoadGlyphs();
  }

  function addLoadGlyphs() {
    loadGlyphIds = [];
    var mode = App.state && App.state.mode;
    var stage = loadStage(mode);
    drawnLoadValues = loadValuesKey(mode);
    function inStage(load) {
      return stage == null ? load : App.Stages.valuesIn(App.PROJECT, stage, load);
    }
    function groupFor(id) {
      var group = groups[id];
      if (!group) {
        group = groups[id] = new THREE.Group();
        group.name = id;
        scene.add(group);
      }
      if (loadGlyphIds.indexOf(id) < 0) loadGlyphIds.push(id);
      return group;
    }
    ((App.PROJECT && App.PROJECT.loads) || []).forEach(function (load) {
      if (App.Loads && !App.Loads.compatible(load, App.PROJECT)) return;
      groupFor(load.id).add(loadGlyphGroup(inStage(load), App.PROJECT));
    });
    // Plane strain only, like the record itself: in 3D there is no line on screen for
    // an arrow to stand on.
    if (!App.PROJECT || App.PROJECT.dimension !== 2) return;
    (App.PROJECT.normal_loads || []).forEach(function (load) {
      if (load.active === false) return;
      groupFor(load.id).add(normalLoadGlyphGroup(inStage(load), App.PROJECT));
    });
  }

  /* ── The water on the ground, in Flow conditions and Staged construction ──
     Where the phreatic line stands above the soil, the export puts the water's pressure
     on the wet soil surface under it: fixed there (writer.py `_wet_surface`), and in a
     mechanical stage as a normal load too (`_water_surface_loads`). Found by
     `App.SurfaceWater` on the build's sections -- for the stage on screen in Staged
     construction, for the model as built in Flow conditions -- and drawn as the open
     water itself, a pale see-through fill up to the phreatic line, with arrows into
     the soil hanging from that line (on an upright face, longer under deeper water),
     and the pressure where it is deepest.
     Lighter than the phreatic line, and filled where the lines are not, so the water,
     its line and a water pressure condition on a line (indigo, `CONDITION_PRESSURE_COLOR`)
     do not read as one another. Not a part, so not in `groups`: no eye, no pick, no
     ghost -- it is rebuilt on every mode pass (`setMode`), in those two tabs only. */
  var builtSections = null;
  var surfaceWaterGroup = null;
  var SURFACE_WATER_COLOR = 0x0288d1;
  var SURFACE_WATER_FILL = 0x4fc3f7;

  /* The sections of the last build, or null: what the Model explorer reads the water
     on the ground off (model.js `surfaceWaterStages`). */
  function sectionsBuilt() { return builtSections; }

  function refreshSurfaceWaterRows() {
    if (!App.Model || !App.Model.surfaceWaterStages) return;
    var before = JSON.stringify(App.Model.surfaceWaterStages.last || {});
    var now = JSON.stringify(App.Model.surfaceWaterStages());
    if (now === before || !App.Model.rebuildDerived) return;
    App.Model.rebuildDerived();
    if (App.Explorer && App.Explorer.mountTree && App.state) {
      App.Explorer.mountTree(App.state.mode);
    }
  }

  function syncSurfaceWater(mode) {
    if (surfaceWaterGroup) { disposeGroup(surfaceWaterGroup); surfaceWaterGroup = null; }
    var project = App.PROJECT;
    if ((mode !== 'staged' && mode !== 'flow') || !scene || !App.SurfaceWater
        || !builtSections || !project || project.dimension !== 2 || project.deck) return;
    // Both tabs follow the stage chosen beside the tabs: this is that stage's water,
    // its phreatic line and the values it gives the lines (App.Stages.waterView).
    if (App.Stages && App.Stages.waterView) {
      project = App.Stages.waterView(project, viewedStage(App.state && App.state.phase));
    }
    var pieces = App.SurfaceWater.pieces(project, builtSections, stageHidden());
    if (!pieces.length) return;
    var span = modelSpan(project, frame && frame.size);
    var length = span > 0 ? span * 0.035 : 0.5;
    // The arrows in the open water hang from the phreatic line down to the ground.
    var spec = App.SurfaceWater.glyph(pieces, length, length * 1.4,
                                      App.SurfaceWater.linesOf(project));
    var z = sectionOffset(project);
    var group = surfaceWaterGroup = new THREE.Group();
    group.name = 'surface-water';

    // The open water on the ground, up to its line.
    var body = App.SurfaceWater.waterBody(pieces);
    var fill = body.length ? quadsMesh(body, z, SURFACE_WATER_FILL) : null;
    if (fill) group.add(fill);
    // Written in the soil, clear of the water line and its mark.
    var text = spec.deepestAt && App.SurfaceWater.pressureText(project, spec.deepest);
    if (text) {
      var into = spec.deepestInward || [0, -1];
      group.add(makeLabel(text, spec.deepestAt[0] + into[0] * length * 0.7,
                          spec.deepestAt[1] + into[1] * length * 0.7, z, length * 0.55));
    }

    spec.arrows.forEach(function (entry) {
      var direction = new THREE.Vector3(entry.direction[0], entry.direction[1], 0);
      var tip = new THREE.Vector3(entry.tip[0], entry.tip[1], z);
      var head = Math.min(length * 0.22, entry.length * 0.6);
      group.add(new THREE.ArrowHelper(direction,
                                      tip.clone().addScaledVector(direction, -entry.length),
                                      entry.length, SURFACE_WATER_COLOR, head, head * 0.6));
    });
    // The arrows across a face, joined through their tails: the pressure's outline.
    spec.across.forEach(function (points) {
      group.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points.map(function (p) {
          return new THREE.Vector3(p[0], p[1], z);
        })),
        new THREE.LineBasicMaterial({ color: SURFACE_WATER_COLOR })));
    });
    group.traverse(function (child) {
      child.userData.noPick = true;
      if (child.material) {
        child.material.depthTest = false;
        child.material.depthWrite = false;
        child.material.transparent = true;
        child.material.opacity = child === fill ? 0.22 : 0.7;
      }
      child.renderOrder = child === fill ? 15 : 16;
    });
    scene.add(group);
  }

  /* One mesh of quads of [x, y] corners, at `z`: a fill under the lines. */
  function quadsMesh(quads, z, color) {
    var positions = [];
    quads.forEach(function (q) {
      [0, 1, 2, 0, 2, 3].forEach(function (i) { positions.push(q[i][0], q[i][1], z); });
    });
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: color, side: THREE.DoubleSide }));
  }

  /* A band `width` wide along a piece of a pressure diagram (`App.SurfaceWater`), on
     the side its `inward` points to: the stretch the pressure is on. */
  function pressureBand(piece, width, z, color) {
    var n = piece.inward, a = piece.a, b = piece.b;
    var corners = [[a[0], a[1]], [b[0], b[1]],
                   [b[0] + n[0] * width, b[1] + n[1] * width],
                   [a[0] + n[0] * width, a[1] + n[1] * width]];
    var positions = [];
    [0, 1, 2, 0, 2, 3].forEach(function (i) {
      positions.push(corners[i][0], corners[i][1], z);
    });
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: color, side: THREE.DoubleSide }));
  }

  /* A pressure diagram's ticks and outline (`App.SurfaceWater.glyph`), in `group`: from
     the line out to the outline, without heads, as a water pressure condition has no
     direction. */
  function addPressureDiagram(group, spec, z, color) {
    var ticks = [];
    spec.arrows.forEach(function (entry) {
      var tip = entry.tip, n = entry.direction;
      ticks.push(new THREE.Vector3(tip[0], tip[1], z),
                 new THREE.Vector3(tip[0] - n[0] * entry.length,
                                   tip[1] - n[1] * entry.length, z));
    });
    if (ticks.length) {
      group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks),
                                       new THREE.LineBasicMaterial({ color: color })));
    }
    spec.tails.forEach(function (points) {
      group.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points.map(function (p) {
          return new THREE.Vector3(p[0], p[1], z);
        })),
        new THREE.LineBasicMaterial({ color: color })));
    });
  }

  function buildGroups(payload) {
    Object.keys(groups).forEach(function (k) { disposeGroup(groups[k]); });
    groups = {};
    glyphs = [];
    builtSections = payload.sections;
    // The Model explorer's water on the ground is read off these sections: a build
    // that changes it shows there (model.js `surfaceWaterStages`).
    refreshSurfaceWaterRows();

    var cut = lineSeams(payload.sections, App.PROJECT);
    var lineDepth = {};
    payload.sections.forEach(function (section) {
      var g = groups[section.key];
      if (!g) {
        g = groups[section.key] = new THREE.Group();
        g.name = section.key;
        scene.add(g);
      }
      var glyph = sectionGlyph(section);
      if (glyph) {
        g.add(glyph);
        lineDepth[section.key] = section.edges[2];
        return;
      }
      g.add(sectionMesh(section));
      var edges = sectionEdges(section, cut.edges[section.key]);
      if (edges) g.add(edges);
    });

    addPileInterfaces(lineDepth);
    addUnbuiltStructures();
    addLoadGlyphs();
    addConditionGlyphs(payload.sections);
    addLineGlyphs();
    cut.seams.forEach(function (seam) {
      if (groups[seam.line]) groups[seam.line].add(sectionEdges(seam.section, seam.edges));
    });

    // Before the visibility sweep below, so the group it creates is given its
    // `visible` entry like every other one.
    addWaterLine();

    groups.mesh = groups.mesh || new THREE.Group();     // filled by generateMesh
    groups.mesh.name = 'mesh';
    if (!groups.mesh.parent) scene.add(groups.mesh);

    Object.keys(groups).forEach(function (k) {
      groups[k].visible = false;
      if (!(k in visible)) visible[k] = shownByDefault(k);
    });
  }

  /* Pure so it is directly testable: setMode() only shows a key present in
     modeGroups[mode], so a custom part left out here is created (buildGroups gives
     every section its own THREE.Group) and then invisible forever, in every mode,
     no matter what the eye toggle says. */
  function computeModeGroups(soilKeys, customKeys, layeredSoil, loadKeys, memberKeys,
                             normalLoadKeys, conditionKeys, contactKeys, lineKeys) {
    return modeLayout.apply(null, arguments).groups;
  }

  /* The keys Soil and Flow conditions draw for context rather than as their subject,
     as `{soil: [...], flow: [...]}`: every part is on screen in those two tabs, and
     what the tab is not about is faded the way a sheet pile is there
     (`structureOpacity`). Same arguments as computeModeGroups; pure, so testable. */
  function computeFadedKeys(soilKeys, customKeys, layeredSoil, loadKeys, memberKeys,
                            normalLoadKeys, conditionKeys, contactKeys, lineKeys) {
    return modeLayout.apply(null, arguments).faded;
  }

  function modeLayout(soilKeys, customKeys, layeredSoil, loadKeys, memberKeys,
                      normalLoadKeys, conditionKeys, contactKeys, lineKeys) {
    customKeys = customKeys || [];
    // The boundary conditions' symbols, each in the tabs it belongs to: the supports
    // in Soil, Structures and Mesh, the flow conditions (water pressures, seepage
    // faces) in Flow conditions, both in Staged construction. A row's Hide in the
    // explorer still hides one, and selecting a row still shows it in any tab.
    var supports = (conditionKeys && conditionKeys.supports) || [];
    var flowConditions = (conditionKeys && conditionKeys.water) || [];
    var conditions = supports.concat(flowConditions);
    loadKeys = loadKeys || [];
    // Sheet piles and anchors are sections of their own (core/geometry/tessellation.py
    // :112-126), so their keys need to be listed in the modes that show structures.
    memberKeys = memberKeys || [];
    // Free interfaces also have their own drawable sections; keep their visibility
    // separate from members even though they are shown in the same modes.
    contactKeys = contactKeys || [];
    // And a normal load is a section of its own too -- the strip the build draws
    // along its line -- so it needs naming here for the same reason, in the modes a
    // load belongs to.
    loadKeys = loadKeys.concat(normalLoadKeys || []);
    // Results draws its own contoured mesh (frontend/js/results-view.js); over it go
    // the loads and the water, so the user sees where the load is and where the water
    // stands. Not the supports: they would hide the edges of the contour.
    var results = loadKeys.concat(['water'], (conditionKeys && conditionKeys.water) || []);
    // Soil and Flow conditions draw every part (not the generated mesh, which is the
    // Mesh tab's): their own subject solid, the rest faded (`computeFadedKeys`) so the
    // soil and the water are read against where everything else stands.
    var soilFaded, flowFaded;
    if (layeredSoil) {
      // The lines go with the soil they split, in every mode that shows it.
      var visibleKeys = soilKeys.concat(customKeys, lineKeys || []);
      soilFaded = loadKeys.concat(memberKeys, contactKeys, ['water']);
      flowFaded = loadKeys.concat(memberKeys, contactKeys);
      // "water" in the same modes the full build shows it in -- the level is what
      // Flow conditions mode is for, and a staged excavation is read against it. Left
      // out of structures/mesh so those keep reading as they did.
      return {
        groups: {
          soil: visibleKeys.concat(supports, soilFaded),
          structures: visibleKeys.concat(loadKeys, memberKeys, contactKeys, supports),
          // The loads solid, not faded: the mesh is read against where it is loaded.
          mesh: visibleKeys.concat(['mesh'], loadKeys, memberKeys, contactKeys, supports),
          flow: visibleKeys.concat(['water'], flowConditions, flowFaded),
          // Loads too: Staged construction is where a load is switched on and
          // off, so it has to be on screen there (`stageHidden` still hides one
          // the selected stage has switched off).
          staged: visibleKeys.concat(loadKeys, memberKeys, contactKeys, ['water'], conditions),
          results: results
        },
        faded: { soil: soilFaded, flow: flowFaded }
      };
    }
    soilFaded = ['water', 'wells', 'wall', 'struts', 'anchors', 'piles']
      .concat(customKeys, loadKeys, memberKeys, contactKeys);
    flowFaded = ['struts', 'anchors', 'piles'].concat(loadKeys, memberKeys, contactKeys);
    return {
      groups: {
        soil:       soilKeys.concat(supports, soilFaded),
        structures: soilKeys.concat(['wall', 'struts', 'anchors', 'piles'],
                                    loadKeys, memberKeys, contactKeys, customKeys, supports),
        mesh:       ['mesh', 'wall'].concat(loadKeys, memberKeys, contactKeys, customKeys,
                                            supports),
        flow:       soilKeys.concat(['water', 'wells', 'wall'], customKeys, flowConditions,
                                    flowFaded),
        staged:     ['excavation', 'wall', 'struts', 'anchors', 'water']
                      .concat(loadKeys, memberKeys, contactKeys, customKeys, conditions),
        results:    results
      },
      faded: { soil: soilFaded, flow: flowFaded }
    };
  }

  /* Which soil bodies there are to show.

     Not one per layer: a staged excavation splits the soil inside the pit into the
     lifts it is dug in, so three layers can be eight bodies (core/model/schemas.py,
     `Project.soil_bodies`). Deriving that split here would be a second implementation
     of it to keep in step, so the project publishes the answer and this reads it.

     Naming one key per layer is what used to leave every body inside the pit out of
     `modeGroups` -- built by buildGroups, then invisible in every mode, which is the
     whole excavated side of the model missing. The fallback is for a project that
     carries no such list: an older server, or the frozen mockup's own data. */
  function soilKeysOf(project, layers) {
    var published = project && project.soil_body_keys;
    if (Array.isArray(published) && published.length) return published.slice();
    return (layers || []).map(function (l) { return 'soil_' + l.id; });
  }

  function rebuildModeGroups() {
    soilKeys = soilKeysOf(App.PROJECT, App.LAYERS);
    // A part a line cut is drawn as its pieces, which are soil keys (`<part>__<id>`).
    var customKeys = ((App.PROJECT && App.PROJECT.custom_parts) || [])
      .map(function (p) { return p.key; })
      .filter(function (key) {
        return !soilKeys.some(function (soil) { return soil.split('__')[0] === key; });
      });
    var loadKeys = ((App.PROJECT && App.PROJECT.loads) || []).filter(function (load) {
      return !App.Loads || App.Loads.compatible(load, App.PROJECT);
    }).map(function (load) { return load.id; });
    // App.BEAMS/App.ANCHORS are already filtered to the project's dimension by
    // frontend/js/model.js -- a 3D project keeps its piles saved but draws none.
    var beamKeys = (App.BEAMS || []).map(function (beam) { return beam.id; });
    var anchorKeys = (App.ANCHORS || []).map(function (anchor) { return anchor.id; });
    // normal loads are 2D-only and aren’t drawn for 3D projects.
    var normalLoadKeys = (App.PROJECT && App.PROJECT.dimension === 2)
      ? (App.NORMAL_LOADS || []).map(function (item) { return item.id; })
      : [];
    var conditionKeys = conditionKeysOf(App.PROJECT);
    conditionIds = conditionKeys.supports.concat(conditionKeys.water);
    waterIds = conditionKeys.water.slice();
    // Every interface, the ones along a pile too: those are drawn beside the pile
    // under their own key (addPileInterfaces).
    var contactKeys = (App.INTERFACES || []).map(function (item) { return item.id; });
    var lineKeys = ((App.PROJECT && App.PROJECT.lines) || []).map(function (line) {
      return line.id;
    });
    structureKeys = beamKeys.concat(anchorKeys, contactKeys);
    var layout = modeLayout(
      soilKeys, customKeys, !!(App.PROJECT && App.PROJECT.layered_soil), loadKeys,
      beamKeys.concat(anchorKeys), normalLoadKeys, conditionKeys, contactKeys, lineKeys);
    modeGroups = layout.groups;
    fadedKeys = layout.faded;
    groupKeys = computeGroupKeys(soilKeys, customKeys, loadKeys, beamKeys, anchorKeys,
                                 contactKeys, normalLoadKeys,
                                 conditionKeys.supports, conditionKeys.water, lineKeys);
  }

  /* ══════════════════════════════════════════════════════════════
     Grid and bounds, sized to the model rather than to constants
     ══════════════════════════════════════════════════════════════ */

  /* The 3D grid is a plane the model stands on, so it is sized to the model, and so is
     its cell. The 2D grid's cell follows the zoom instead (sectionGridCell). */
  function modelGridSpan(frame) { return Math.max(frame.size[0], frame.size[1]) * 1.6; }

  /* 1, 2 or 5 times a power of ten, as the rulers step (js/ruler.js), so a grid line
     falls on a ruler tick. Mantissa and exponent apart, so 0.1 * 2 never drifts. */
  var NICE = [1, 2, 5];

  function niceParts(value) {
    var exp = Math.floor(Math.log10(value) + 1e-9);
    return { mantissa: value / Math.pow(10, exp), exp: exp };
  }

  function niceValue(index, exp) {
    var e = exp + Math.floor(index / NICE.length);
    var m = NICE[((index % NICE.length) + NICE.length) % NICE.length];
    return e < 0 ? m / Math.pow(10, -e) : m * Math.pow(10, e);
  }

  /* The largest 1-2-5 step that is not more than `value`. */
  function niceAtMost(value) {
    var p = niceParts(value);
    var i = p.mantissa >= 5 - 1e-9 ? 2 : p.mantissa >= 2 - 1e-9 ? 1 : 0;
    return niceValue(i, p.exp);
  }

  /* The next 1-2-5 step up from `step` that is a whole multiple of `base`. */
  function coarserNice(step, base) {
    var p = niceParts(step);
    var i = p.mantissa >= 5 - 1e-9 ? 2 : p.mantissa >= 2 - 1e-9 ? 1 : 0;
    for (var k = 1; k < 40; k++) {
      var next = niceValue(i + k, p.exp);
      var ratio = next / base;
      if (Math.abs(ratio - Math.round(ratio)) < 1e-6) return next;
    }
    return step * 10;
  }

  /* At least eight cells across the model, and none wider than 2 m on a large one. */
  var MAX_MODEL_CELL = 2;

  function gridCell(frame) {
    var span = modelGridSpan(frame);
    if (!(span > 0) || !isFinite(span)) return 1;
    return niceAtMost(Math.min(span / 8, MAX_MODEL_CELL));
  }

  /* The model-sized grid: whole cells, an even count so the centre is a line, and one
     cell more than the span so snapping the centre to the lattice leaves no gap. */
  function modelGridDivisions(frame) {
    var divisions = Math.ceil(modelGridSpan(frame) / gridCell(frame) - 1e-9) + 1;
    return divisions % 2 ? divisions + 1 : divisions;
  }

  function snapToCell(value, cell) { return Math.round(value / cell) * cell; }

  /* Beyond this the lines are closer than a pixel and cost more than they show. */
  var MAX_GRID_DIVISIONS = 240;
  var GRID_MARGIN = 1.3;                   // covered beyond the view, so a pan is free
  var gridSpec = null;                     // what the 2D grid currently covers

  /* The square of grid that covers the rectangle now on screen.

     Square because the camera can be looking down any of the three plane normals and
     the screen axes then map to different world axes; covering `max(halfW, halfH)`
     costs one extra row of lines and removes the mapping entirely. The centre snaps to
     the cell, so panning slides the view over a fixed lattice instead of dragging the
     lines along with it. */
  function sectionGridSpec(cell, center, halfW, halfH) {
    var c = cell > 0 ? cell : 1;
    var needed = Math.max(halfW, halfH) * GRID_MARGIN * 2;
    while (needed / c > MAX_GRID_DIVISIONS) c = coarserNice(c, cell > 0 ? cell : 1);
    var divisions = Math.ceil(needed / c);
    if (divisions % 2) divisions += 1;      // symmetric about the centre
    return {
      cell: c, divisions: divisions, span: divisions * c,
      u: Math.round(center[0] / c) * c, v: Math.round(center[1] / c) * c,
      center: [center[0], center[1]], halfW: halfW, halfH: halfH
    };
  }

  /* The 2D cell follows the zoom: the rulers' labelled step for the same visible width
     (js/ruler.js), so every grid line is a numbered tick and zooming walks 1, 2, 5, 10.
     `fallback` is for a view with no size yet. */
  function sectionGridCell(halfW, widthPx, fallback) {
    if (!(halfW > 0) || !(widthPx > 0) || !App.Ruler) return fallback > 0 ? fallback : 1;
    return App.Ruler.niceStep(2 * halfW / widthPx * App.Ruler.MIN_SPACING);
  }

  /* Rebuilt only when the view has actually left what is drawn, or needs a different
     cell: at GRID_MARGIN a drag crosses that boundary rarely, and the geometry is a
     few hundred vertices when it does. */
  function sectionGridNeedsRebuild(current, next) {
    if (!current || current.cell !== next.cell) return true;
    var reach = current.span / 2;
    return Math.abs(next.center[0] - current.u) + next.halfW > reach
        || Math.abs(next.center[1] - current.v) + next.halfH > reach;
  }

  function makeReferenceGrid(span, divisions) {
    if (referenceGrid) {
      gridGroup.remove(referenceGrid);
      referenceGrid.geometry.dispose();
      referenceGrid.material.dispose();
    }
    referenceGrid = new THREE.GridHelper(span, divisions, 0x8fa0b5, 0xb2bdcc);
    referenceGrid.material.transparent = true;
    referenceGrid.material.opacity = 0.55;
    referenceGrid.userData.noPick = true;
    gridGroup.add(referenceGrid);
  }

  /* The in-plane coordinates the camera is centred on: the section is the x-y
     plane, so those are its own two axes. */
  function sectionCenter() {
    return [orbit.target.x, orbit.target.y];
  }

  function visibleHalfExtent() {
    var zoom = cam.zoom || 1;
    return { halfW: (cam.right - cam.left) / 2 / zoom,
             halfH: (cam.top - cam.bottom) / 2 / zoom };
  }

  /* In 2D the grid is not a footprint under the model, it is the paper the section is
     drawn on: it has to reach the edges of the viewport at any pan or zoom, or it
     reads as the edge of the model. Called from the render tick, after the camera has
     been applied, because that is when the visible rectangle is known. */
  function syncSectionGrid() {
    if (dimension !== 2 || !showGrid || !frame || !gridGroup || !cam.isOrthographicCamera) return;
    var view = visibleHalfExtent();
    var cell = sectionGridCell(view.halfW, host && host.clientWidth, gridCell(frame));
    var next = sectionGridSpec(cell, sectionCenter(), view.halfW, view.halfH);
    if (!sectionGridNeedsRebuild(gridSpec, next)) return;
    gridSpec = next;
    makeReferenceGrid(next.span, next.divisions);
    orientReferenceGrid(activeView, frameBBox(), [next.u, next.v]);
  }

  /* The rulers read the same visible rectangle the 2D grid does, so the numbers on
     the edges and the lines under the model can never disagree. Off in 3D: there is no
     one plane for a screen-edge coordinate to be measured in. */
  function syncRulers() {
    if (!App.Ruler) return;
    var on = dimension === 2 && !!cam && !!cam.isOrthographicCamera && !!frame;
    var view = on ? visibleHalfExtent() : { halfW: 0, halfH: 0 };
    App.Ruler.sync({
      active: on,
      center: on ? sectionCenter() : [0, 0],
      halfW: view.halfW, halfH: view.halfH
    });
  }

  /* The extents the frame was built from. gridReference() needs them to place the 3D
     grid under a front or side view, and passing null there is a crash, not a default. */
  function frameBBox() {
    return [frame.center[0] - frame.size[0] / 2, frame.center[1] - frame.size[1] / 2,
            frame.center[2] - frame.size[2] / 2, frame.center[0] + frame.size[0] / 2,
            frame.center[1] + frame.size[1] / 2, frame.center[2] + frame.size[2] / 2];
  }

  /* Back to the model-sized grid: what 3D wants, and what 2D starts from. */
  function resetReferenceGrid() {
    if (!frame || !gridGroup) return;
    var divisions = modelGridDivisions(frame);
    gridSpec = null;
    makeReferenceGrid(divisions * gridCell(frame), divisions);
    orientReferenceGrid(activeView, frameBBox());
  }

  function rebuildFrame(bbox) {
    frame = home = App.Buffers.bounds(bbox);

    disposeGroup(gridGroup);
    disposeGroup(boundsGroup);

    var divisions = modelGridDivisions(frame);

    gridGroup = new THREE.Group();
    gridSpec = null;                       // the 2D grid is re-derived from the camera
    makeReferenceGrid(divisions * gridCell(frame), divisions);
    orientReferenceGrid(activeView, bbox);

    boundsGroup = new THREE.Group();
    var box = new THREE.Box3(new THREE.Vector3(bbox[0], bbox[1], bbox[2]),
                             new THREE.Vector3(bbox[3], bbox[4], bbox[5]));
    var helper = new THREE.Box3Helper(box, 0x4a5568);
    helper.material.transparent = true;
    helper.material.opacity = 0.5;
    helper.userData.noPick = true;
    boundsGroup.add(helper);
    // No axis labels on the box: they sit in world space, so they drift away from the
    // model as it is orbited, and they name axes the triad already names in a corner
    // that does not move.

    gridGroup.visible = boundsGroup.visible = showGrid;
    scene.add(gridGroup);
    scene.add(boundsGroup);
    applyRadiusLimits();
  }

  /* `bbox` grown to take in `box`, a [min, max] pair of points. In 2D the depth is
     kept: it is edge-on to the camera, and a load glyph drawn at the section offset
     would otherwise stretch it. Pure, so it is testable. */
  function growBBox(bbox, box, section) {
    var out = bbox.slice();
    for (var i = 0; i < 3; i++) {
      if (section && i === 2) continue;
      out[i] = Math.min(out[i], box[0][i]);
      out[i + 3] = Math.max(out[i + 3], box[1][i]);
    }
    return out;
  }

  /* The view the camera comes home to: the soil, and everything drawn around it in
     any mode -- a load's arrows above the ground, a pile above it, the water level's
     overhang. The soil box alone left a surcharge's arrows under the top ruler. Every
     mode's parts are counted, shown or not, so the home view is the same on every
     tab. `frame` itself stays the soil box: the grid and the glyph sizes are read
     from it, and the glyphs are what this measures. */
  function rebuildHome(bbox) {
    var drawn = {};
    Object.keys(modeGroups).forEach(function (mode) {
      modeGroups[mode].forEach(function (key) { drawn[key] = true; });
    });
    var grown = bbox.slice();
    Object.keys(drawn).forEach(function (key) {
      if (!groups[key]) return;
      // The group is hidden until setMode() runs; what it holds is measured anyway.
      groups[key].children.forEach(function (child) {
        var box = boundsOf(child);
        if (box.isEmpty()) return;
        grown = growBBox(grown, [box.min.toArray(), box.max.toArray()], dimension === 2);
      });
    });
    home = App.Buffers.bounds(grown);
    applyRadiusLimits();
  }

  /* Canvas-texture text label facing the camera. */
  function makeLabel(text, x, y, z, scale) {
    var c = document.createElement('canvas');
    var font = 'bold 40px Segoe UI, Arial, sans-serif';
    var ctx = c.getContext('2d');
    ctx.font = font;
    // Wide enough for the text: a water line's label carries its name as well as its
    // level. 256 px (four heights) at the least, as every label was before.
    var width = Math.max(256, Math.ceil(ctx.measureText(text).width) + 16);
    c.width = width; c.height = 64;
    ctx.font = font;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(255,255,255,.92)';
    ctx.strokeText(text, width / 2, 34);
    ctx.fillStyle = '#1d2430';
    ctx.fillText(text, width / 2, 34);
    var tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(4 * (width / 256) * (scale || 1), 1 * (scale || 1), 1);
    sp.position.set(x, y, z);
    sp.userData.noPick = true;
    sp.userData.pictureText = { text: text, fraction: 40 / 64, color: 0x1d2430, halo: true,
                                bold: true };
    sp.renderOrder = 10;
    return sp;
  }

  /* ══════════════════════════════════════════════════════════════
     Loading
     ══════════════════════════════════════════════════════════════ */

  function overlay(label) {
    var el = document.getElementById('vp-loading');
    var bar = el.querySelector('.vp-progress i');
    var text = el.querySelector('.vp-loading-label');
    return {
      show: function (msg, pct) {
        el.hidden = false;
        text.textContent = msg;
        bar.style.width = (pct || 0) + '%';
      },
      hide: function () { el.hidden = true; }
    };
  }

  var STALL_MS = 8000;             // how long to wait before saying so

  /* Fetch the project, then its geometry, and rebuild the scene.

     Both steps are logged, and a stall is announced. Before this, a request that
     never came back left a blank viewport, a command log that simply stopped after
     the boot banner, and no way to tell a hung fetch from a modelling bug. */
  function refresh() {
    // No renderer means no scene to build into, and every caller of refresh() is an
    // action that also has non-visual work to do -- the project, the model tree, the
    // property grid. Do that half rather than throwing out of the middle of it.
    if (!renderer) {
      return App.Model.load().then(function () {
        rebuildModeGroups();
        if (App.setMode) App.setMode(App.state.mode || 'soil');
      });
    }

    var ui = overlay();
    ui.show('Building model geometry…', 35);

    var stalled = setTimeout(function () {
      note('Still waiting for the model server after ' + (STALL_MS / 1000)
           + ' s. Is it still running? (Server status is in the bottom-left.)');
    }, STALL_MS);

    return App.Model.load()
      .then(function () {
        rebuildModeGroups();
        return App.Api.get('/api/geometry');
      })
      .then(function (payload) {
        clearTimeout(stalled);
        // Adopt the project's own dimension before anything is framed: a 2D project
        // reloaded from the server must not come up under a free 3D orbit.
        var mode = viewModeOf(App.PROJECT);
        dimension = mode === 'solid' ? 3 : 2;
        App.state.viewMode = mode;
        App.state.dimension = dimension;
        if (App.LivePatches && App.LivePatches.syncViewMode) {
          App.LivePatches.syncViewMode(mode);
        }

        fillTriad();
        // Framed before the groups are built: the load glyphs are sized against the
        // frame, and would otherwise carry the previous model's scale for a frame.
        rebuildFrame(payload.bbox);
        buildGroups(payload);
        rebuildHome(payload.bbox);
        // An edit the mesher never sees (a stage, a material, the name) leaves the mesh
        // as it was, so it is drawn again and the Mesh tab still shows it. Any other
        // edit drops it: a mesh of the old model would be a wrong picture of this one.
        var keepMesh = meshBuilt && meshShown !== null && meshShown.key === currentMeshKey();
        meshBuilt = false;
        // The geometry moved, so the mesh that was numbered is gone with it.
        generatedLabels = null;
        forgetNodeParts();
        if (keepMesh) drawMesh(meshShown.result);
        else meshShown = null;
        refreshLabels();

        var triangles = payload.sections.reduce(function (n, s) {
          return n + s.indices.length / 3;
        }, 0);
        note('Model geometry rebuilt: ' + payload.sections.length + ' volumes, '
             + triangles.toLocaleString('en-GB') + ' display triangles.');

        ui.hide();
        // A kept mesh is numbered again, after this overlay: see generateMesh.
        if (keepMesh && App.MeshLabels && App.MeshLabels.anyActive()) renumberLabels();
        // Re-mounts the tree and the property grid against the new layer list.
        App.setMode(App.state.mode);
        setProjection(dimension === 2 ? false : App.state.projection !== false);
        setView('iso');
      })
      .catch(function (err) {
        clearTimeout(stalled);
        ui.hide();
        fail(err);
        throw err;
      });
  }

  /* ══════════════════════════════════════════════════════════════
     Scene assembly
     ══════════════════════════════════════════════════════════════ */

  var lastRendererError = null;

  var SOFTWARE_HELP =
    'No WebGL context — drawing the model on the CPU instead. It looks close but not '
    + 'identical (flat shading, no depth buffer, no axis labels) and it is slower, '
    + 'most noticeably with a fine mesh. Hardware acceleration is usually the fix: '
    + 'Settings → System → "Use graphics acceleration when available", and '
    + 'chrome://gpu says why it was refused.';

  var WEBGL_HELP =
    'The 3D viewport could not start: this browser gave no WebGL context. '
    + 'Chrome no longer falls back to software rendering, so this is usually hardware '
    + 'acceleration being off — turn it on under Settings → System → "Use graphics '
    + 'acceleration when available", then restart the browser. chrome://gpu shows why '
    + 'it was refused. Everything else in the app still works.';

  /* Attempted, not predicted. A support probe asks a throwaway canvas whether WebGL
     works and can disagree with the real construction in either direction -- and it
     leaves a third live context behind on a machine that may already be short of
     them. Constructing the renderer for real cannot be wrong about the renderer.

     A refusal falls back to the CPU renderer rather than to nothing. Both arguments
     are injectable so the fallback is testable without a broken browser. */
  function makeRenderer(build, fallback) {
    // The thrown Error says only "Error creating WebGL context". The *reason* --
    // blocklisted driver, GPU process gone, out of contexts -- arrives on this
    // event as a status message, and is the only thing that tells the two apart.
    var reason = null;
    function onCreationError(ev) { if (ev && ev.statusMessage) reason = ev.statusMessage; }
    if (canvas && canvas.addEventListener) {
      canvas.addEventListener('webglcontextcreationerror', onCreationError, false);
    }
    try {
      return (build || function () {
        return new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
      })();
    } catch (err) {
      lastRendererError = [err && err.message ? String(err.message) : String(err), reason]
        .filter(Boolean).join(' — ');
      return (fallback || function () {
        return App.CanvasRenderer && canvas ? new App.CanvasRenderer(canvas) : null;
      })();
    } finally {
      if (canvas && canvas.removeEventListener) {
        canvas.removeEventListener('webglcontextcreationerror', onCreationError, false);
      }
    }
  }

  /* Says so in the viewport itself as well as the command log: the viewport is where
     the user is looking when they notice nothing is there. */
  function reportNoViewport(message) {
    if (App.Command && App.Command.err) App.Command.err(message);
    var panel = document.getElementById('vp-no-webgl');
    if (!panel && host) {
      panel = document.createElement('div');
      panel.id = 'vp-no-webgl';
      panel.className = 'vp-no-webgl';
      host.appendChild(panel);
    }
    if (panel) panel.textContent = message;
  }

  function init() {
    canvas = document.getElementById('scene');
    host = document.getElementById('viewport');

    renderer = makeRenderer();
    if (renderer && renderer.isSoftware) {
      // A note, not the blocking panel: there is a model to look at now, and a panel
      // over the middle of the viewport would be the thing hiding it.
      if (App.Command && App.Command.note) {
        App.Command.note(SOFTWARE_HELP + (lastRendererError ? ' (' + lastRendererError + ')' : ''));
      }
    }
    if (!renderer) {
      // Return, do not throw. init() is called from the middle of js/app.js boot(),
      // so throwing here also loses the splitters, the mode setup and the model tree
      // -- an empty application window instead of one missing panel.
      reportNoViewport(WEBGL_HELP + (lastRendererError ? ' (' + lastRendererError + ')' : ''));
      // The explorer, the material and soil-layer dialogs and the mesh settings all
      // read App.PROJECT. Load it anyway: everything except the picture still works.
      refresh().catch(fail);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    scene = new THREE.Scene();

    /* Scaled so that a face looking straight up +z -- every face of a 2D section, the
       top of a 3D model -- receives exactly 1 and so shows its material's own colour,
       the one the Model explorer's swatch shows. r149's Lambert multiplies the colour by
       the sum of the light terms (picture-draw.js `shade`), and the 0.95/0.72/0.24 these
       used to be summed to ~1.59 there: every soil was drawn half again too light,
       clamped toward white. Side faces of a 3D model still fall off below 1, which is
       the shading that shows its shape. */
    var hemiDir = new THREE.Vector3(0, 0, 1);
    var keyDir = new THREE.Vector3(-40, -60, 90);
    var fillDir = new THREE.Vector3(70, 40, 30);
    var faceOn = 0.95 + 0.72 * keyDir.clone().normalize().z + 0.24 * fillDir.clone().normalize().z;
    var hemi = new THREE.HemisphereLight(0xffffff, 0x94a1b2, 0.95 / faceOn);
    hemi.position.copy(hemiDir);
    scene.add(hemi);
    var dir = new THREE.DirectionalLight(0xffffff, 0.72 / faceOn);
    dir.position.copy(keyDir);
    scene.add(dir);
    var dir2 = new THREE.DirectionalLight(0xffffff, 0.24 / faceOn);
    dir2.position.copy(fillDir);
    scene.add(dir2);

    rebuildModeGroups();
    rebuildFrame([0, 0, -25, 50, 40, 0]);      // provisional, until the server answers

    camPersp = new THREE.PerspectiveCamera(App.Buffers.FOV_DEG, 1, 0.5, 3000);
    camOrtho = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
    // A section is drawn in parallel projection from the first frame, not from the
    // frame after the project arrives.
    cam = dimension === 2 ? camOrtho : camPersp;

    // Before the controller exists: at the target, listeners run in the order they
    // were registered, and this one has to see the mousedown first to rewrite it.
    canvas.addEventListener('mousedown', function (event) {
      forcePanIfNeeded(event, effectiveNavMode());
    });

    var opening = cameraAngles(activeView, dimension);
    orbit = new App.Orbit(canvas, {
      tx: frame.center[0], ty: frame.center[1], tz: frame.center[2],
      radius: frame.homeRadius, theta: opening.theta, phi: opening.phi,
      minRadius: radiusLimits(frame, dimension).min,
      maxRadius: radiusLimits(frame, dimension).max,
      orthoBase: ORTHO_BASE
    });
    orbit.onChange = function () {
      var fixed = clampAngles(orbit, dimension);
      if (fixed.changed) { orbit.theta = fixed.theta; orbit.phi = fixed.phi; }
      needsRender = true;
    };

    // A second WebGL context, and only a decoration: a browser that refuses it can
    // still draw the model.
    try {
      buildTriad();
    } catch (err) {
      note('Axis triad unavailable (' + err.message + '); the viewport is unaffected.');
      triadRenderer = null;
    }
    bindPointer();

    // The edge rulers live in the viewport's DOM, not in the scene: they measure the
    // screen, so they are painted in screen pixels rather than projected like geometry.
    if (App.Ruler) App.Ruler.install(host);
    // Same arrangement, same reason: node numbers are screen furniture over the scene,
    // not objects in it.
    if (App.MeshLabels) App.MeshLabels.install(host);

    if (window.ResizeObserver) new ResizeObserver(resize).observe(host);
    window.addEventListener('resize', resize);
    resize();
    animate();

    refresh().catch(function () { /* already reported to the command log */ });
  }

  /* What a saved picture needs of the view on screen (picture.js). The camera is brought
     up to date, as a frame would do: the picture must not lag behind the last orbit. */
  function pictureView() {
    if (!scene || !cam || !host) return null;
    orbit.apply(cam);
    syncSectionGrid();
    scene.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    var section = dimension === 2 && !!cam.isOrthographicCamera && !!frame;
    var extent = section ? visibleHalfExtent() : null;
    var shown = triadAxes(dimension);
    return {
      scene: scene, camera: cam, width: host.clientWidth, height: host.clientHeight,
      section: dimension === 2,
      // Furniture of the moment, not of the model.
      leaveOut: boxHelper ? [boxHelper] : [],
      grid: [gridGroup, boundsGroup],
      gridOn: !!showGrid,
      rulers: section ? { center: sectionCenter(), halfW: extent.halfW, halfH: extent.halfH } : null,
      axes: AXES.filter(function (axis) { return shown.indexOf(axis.name) >= 0; })
    };
  }

  /* ── Axis triad (its own tiny renderer) ─────────────────────── */

  /* All three in 3D; in 2D only the two the section is drawn in, which are x and
     y. The camera cannot be turned towards z, so an arrow for it would point at
     nothing. */
  var AXES = [
    { name: 'x', dir: [1, 0, 0], color: 0xd23b3b },
    { name: 'y', dir: [0, 1, 0], color: 0x2f9e44 },
    { name: 'z', dir: [0, 0, 1], color: 0x2b6cd4 }
  ];

  function triadAxes(dim) {
    if (dim !== 2) return AXES.map(function (a) { return a.name; });
    return ['x', 'y'];
  }

  function buildTriad() {
    triadCanvas = document.getElementById('triad');
    triadRenderer = makeRenderer(
      function () {
        return new THREE.WebGLRenderer({ canvas: triadCanvas, antialias: true, alpha: true });
      },
      function () {
        return App.CanvasRenderer ? new App.CanvasRenderer(triadCanvas) : null;
      });
    if (!triadRenderer) return;
    triadRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    triadRenderer.setSize(86, 86, false);
    triadScene = new THREE.Scene();
    triadCam = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, -10, 10);

    fillTriad();
  }

  /* Rebuilt rather than hidden, so switching mode cannot leave a stale arrow behind. */
  function fillTriad() {
    if (!triadScene) return;
    disposeGroup(triadGroup);
    triadGroup = new THREE.Group();

    var shown = triadAxes(dimension);
    AXES.forEach(function (a) {
      if (shown.indexOf(a.name) < 0) return;
      var dir = new THREE.Vector3(a.dir[0], a.dir[1], a.dir[2]);
      triadGroup.add(new THREE.ArrowHelper(dir, new THREE.Vector3(0, 0, 0),
                                           1.05, a.color, 0.3, 0.18));
      triadGroup.add(makeLabel(a.name, dir.x * 1.34, dir.y * 1.34, dir.z * 1.34, 0.42));
    });
    triadScene.add(triadGroup);
    needsRender = true;
  }

  /* ── Pointer: hover, pick, context menu, coordinate readout ─── */
  function pickables() {
    var list = [];
    Object.keys(groups).forEach(function (k) {
      if (!groups[k].visible) return;
      groups[k].traverse(function (o) { if (o.isMesh && !o.userData.noPick) list.push(o); });
    });
    return list;
  }

  function pickAt(ev) {
    var r = canvas.getBoundingClientRect();
    pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointer, cam);
    var hits = raycaster.intersectObjects(pickables(), false);
    var glyph = App.StructureGlyphs && App.StructureGlyphs.nearest(
      screenTargets({ x: ev.clientX - r.left, y: ev.clientY - r.top }));
    if (glyph) {
      return { object: glyph.mesh,
               point: hits.length ? hits[0].point
                 : raycaster.ray.intersectPlane(pickPlane(dimension), new THREE.Vector3()) };
    }
    return hits.length ? hits[0] : null;
  }

  /* What is picked on screen rather than by the ray, each with its distance in
     pixels from `click`, for App.StructureGlyphs.nearest to choose from:

     • a sheet pile, anchor or interface: its band is a few pixels wide, and an
       interface's is dashes with gaps the ray falls through;
     • a boundary condition and the water level: drawn as one-pixel lines, which the
       ray (meshes only, `pickables`) does not see at all;
     • a load: its arrows and the line through their tails, one-pixel lines too, which
       left only the arrowheads to the ray -- too small to right-click.

     Anything within a few pixels counts. All of them are drawn over the soil, so one
     in reach beats the soil or mesh under it, as it does on screen; of two in reach,
     the nearer, then the one drawn on top. */
  function screenTargets(click) {
    var G = App.StructureGlyphs;
    if (!G || !cam) return [];
    function shown(object) {
      for (var o = object; o && o !== scene; o = o.parent) if (!o.visible) return false;
      return !object.userData.noPick;
    }
    function toScreen(p) { return projectToScreen(p[0], p[1], p[2]); }
    var targets = glyphs.filter(function (glyph) {
      return glyph.mesh.parent && shown(glyph.mesh);
    }).map(function (glyph) {
      return { mesh: glyph.mesh, order: glyph.style.order,
               distance: G.screenDistance(glyph.paths, glyph.style, glyph.px || 0,
                                          toScreen, click) };
    });
    conditionIds.concat(['water']).forEach(function (key) {
      var group = groups[key];
      if (!group || !shown(group)) return;
      group.traverse(function (part) {
        // Its lines, and the dot a condition at a point is drawn as.
        if (!(part.isLine || part.isMesh) || !part.userData.key || !shown(part)) return;
        var distance = G.screenDistance(linePaths3(part), LINE_PICK_STYLE, 0, toScreen, click);
        if (part.userData.pickRadius) {
          distance = Math.max(0, distance - screenRadius(part, part.userData.pickRadius));
        }
        targets.push({ mesh: part, order: part.renderOrder, distance: distance });
      });
    });
    // The line through the tails is not picked by the ray (`noPick`), but it is the
    // longest stretch of a load on screen, so here it counts.
    loadGlyphIds.forEach(function (key) {
      var group = groups[key];
      if (!group || !shown(group)) return;
      group.traverse(function (part) {
        if (!(part.isLine || part.isMesh) || !part.userData.loadGlyph
            || !part.userData.key || !visibleUpTo(part)) return;
        targets.push({ mesh: part, order: part.renderOrder,
                       distance: G.screenDistance(linePaths3(part), LINE_PICK_STYLE, 0,
                                                  toScreen, click) });
      });
    });
    return targets;
  }

  function visibleUpTo(object) {
    for (var o = object; o && o !== scene; o = o.parent) if (!o.visible) return false;
    return true;
  }

  var LINE_PICK_STYLE = { width: 1 };

  /* How many pixels `radius` (model units) round `mesh`'s centre is on screen. */
  function screenRadius(mesh, radius) {
    mesh.updateMatrixWorld();
    var c = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
    var a = projectToScreen(c.x, c.y, c.z), b = projectToScreen(c.x + radius, c.y, c.z);
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  }

  /* A THREE.Line's points as structure-glyphs.js paths, in world coordinates: one
     polyline, or for LineSegments one path per pair. A mesh -- a point condition's
     dot -- is its centre (`pickRadius` widens it, in `screenTargets`). */
  function linePaths3(line) {
    line.updateMatrixWorld();
    var v = new THREE.Vector3(), points = [];
    if (line.isMesh) {
      v.setFromMatrixPosition(line.matrixWorld);
      return [{ points: [[v.x, v.y, v.z], [v.x, v.y, v.z]] }];
    }
    var position = line.geometry.attributes.position;
    if (!position) return [];
    for (var i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(line.matrixWorld);
      points.push([v.x, v.y, v.z]);
    }
    if (!line.isLineSegments) return points.length > 1 ? [{ points: points }] : [];
    var paths = [];
    for (var j = 0; j + 1 < points.length; j += 2) paths.push({ points: [points[j], points[j + 1]] });
    return paths;
  }

  var groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  var scratch = new THREE.Vector3();



  /* The plane the coordinate readout is taken off. In 2D it has to be the section
     itself: the camera looks straight down that plane's normal, so a ray cast at
     the z = 0 ground runs almost parallel to it and lands 1e14 m away. */
  /* The 2D section is the x-y plane, cut at `offset` along z but drawn at z = 0
     (build._section moves it there), so that is where a pointer lands. */
  function pickPlane(dim) {
    if (dim !== 2) return groundPlane;
    return new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  }

  function bindPointer() {
    canvas.addEventListener('mousemove', function (ev) {
      var hit = pickAt(ev);
      var key = hit ? hit.object.userData.key : null;

      if (key !== hovered) {
        if (hovered && selectedKeys.indexOf(hovered) < 0) restoreEmissive(hovered);
        hovered = key;
        if (hovered && selectedKeys.indexOf(hovered) < 0) setEmissive(hovered, 0x2a3550);
        canvas.style.cursor = hovered ? 'pointer' : '';
      }

      var p = hit ? hit.point : raycaster.ray.intersectPlane(
        pickPlane(dimension), scratch);
      if (p) App.setCoords(p.x, p.y, p.z);
      hoverImportedNode(ev);
    });

    canvas.addEventListener('mouseleave', function () {
      if (hovered && selectedKeys.indexOf(hovered) < 0) restoreEmissive(hovered);
      hovered = null;
    });

    canvas.addEventListener('click', function (ev) {
      if (ev.detail === 0) return;
      if (pickImportedNode(ev)) return;
      var hit = pickAt(ev);
      App.selectObject(hit ? hit.object.userData.key : null, 'viewport');
    });

    canvas.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
      var hit = pickAt(ev);
      App.viewportContextMenu(ev, hit ? hit.object.userData.key : null);
    });
  }

  /* The box around what a group draws. Not `Box3.setFromObject`, which counts hidden
     children as well: the mesh group holds the coloured-part overlays, hidden until
     switched on, and the water level's line among them overhangs the model by its
     margin -- so selecting the mesh drew a box 3 m wider than the mesh on each side.
     Invisible subtrees are skipped, and so is anything marked `noBounds` (the overlay
     itself, which is a view of the mesh rather than part of it). */
  function boundsOf(object) {
    var box = new THREE.Box3();
    object.updateMatrixWorld(true);
    (function walk(o) {
      if (!o.visible || (o.userData && o.userData.noBounds)) return;
      if (o.geometry) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        if (!o.geometry.boundingBox.isEmpty()) {
          box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
        }
      }
      o.children.forEach(walk);
    })(object);
    return box;
  }

  /* ── Selection ──────────────────────────────────────────────── */

  /* A boundary condition whose eye is off is drawn while it is selected, so picking
     "Roller left" in the explorer shows its rollers. The next selection or mode change
     takes it away again. */
  var conditionIds = [];
  var waterIds = [];
  var revealed = [];

  /* Whether the selected stage takes `key` off the screen. A structure or interface
     the stage has switched off stays, faded (`syncStructureFade`): it is what the
     user is stepping through the stages to see come and go. Any other part stays as
     a ghost in the tabs that follow the stage (`stageGhosts`). */
  function stageGone(key, hidden, ghosts) {
    return !!hidden[key] && structureKeys.indexOf(key) < 0 && !(ghosts && ghosts[key]);
  }

  function syncStructureFade(mode, hidden) {
    structureKeys.forEach(function (key) {
      if (groups[key]) fadeGroup(groups[key], structureOpacity(mode, inactiveKeys[key] || hidden[key]));
    });
  }

  /* Whether the eye lets `key` be drawn in `mode`. In Calculation settings (mode id
     "staged") there is no Model explorer, so no eye to turn a boundary condition back
     on with: the stage is what is read there, the conditions the selected stage has on
     drawn, the others ghosted (`stageGhosts`). In Soil, Structures and Flow conditions
     the eye still counts -- the viewport menu's Hide and Show all set it -- and the
     stage ghosts what it switched off. Results reads the stage on screen the same way
     for the water, the only conditions it draws. */
  function eyeOpen(key, mode) {
    if (mode === 'staged' && conditionIds.indexOf(key) >= 0) return true;
    if (mode === 'results' && waterIds.indexOf(key) >= 0) return true;
    return visible[key] !== false;
  }

  function shownByMode(key) {
    var mode = App.state && App.state.mode;
    return modeKeys(mode).indexOf(key) >= 0
           && eyeOpen(key, mode) && !stageGone(key, stageHidden(), stageGhosts());
  }

  function hideRevealed() {
    revealed.forEach(function (k) { if (groups[k]) groups[k].visible = shownByMode(k); });
    revealed = [];
  }

  function revealConditions(keys) {
    keys.forEach(function (k) {
      if (conditionIds.indexOf(k) < 0 || !groups[k] || groups[k].visible) return;
      if (stageHidden()[k]) return;
      if (App.state && App.state.mode === 'results') return;
      groups[k].visible = true;
      revealed.push(k);
    });
  }

  function selectedKey() {
    return selected;
  }

  /* The tabs that draw the model, each with its own parts. Results draws a result. */
  function modelTabs() {
    return Object.keys(modeGroups).filter(function (mode) { return mode !== 'results'; });
  }

  function select(key) {
    if (!scene) return;
    selectedKeys.forEach(function (k) { restoreEmissive(k); });
    hideRevealed();
    revealConditions(keysFor(key));
    var keys =keysFor(key).filter(function (k) { return groups[k] && groups[k].visible; });
    selectedKeys = keys;
    selected = keys.length ? key : null;

    if (boxHelper) { scene.remove(boxHelper); boxHelper.geometry.dispose(); boxHelper = null; }
    if (!keys.length) { needsRender = true; return; }

    var box = new THREE.Box3();
    keys.forEach(function (k) {
      setEmissive(k, 0x1f3b70);
      box.union(boundsOf(groups[k]));
    });
    if (!box.isEmpty()) {
      boxHelper = new THREE.Box3Helper(box, 0x2f7fe0);
      boxHelper.material.depthTest = false;
      boxHelper.renderOrder = 20;
      boxHelper.userData.noPick = true;
      scene.add(boxHelper);
    }
    needsRender = true;
  }

  /* ── Mode / visibility ──────────────────────────────────────── */

  /* Parts the selected stage has switched off, as `{key: true}`.

     A third gate on top of the two that already exist -- the mode the user is in, and
     the eye toggle on the row -- rather than a new mechanism: a group is drawn when
     all three agree. Which is why this is a lookup rebuilt on demand rather than
     something written into `visible`: the eye is the user's own state and must
     survive stepping through the stages, so a stage may not overwrite it.

     `App.Stages` owns the rule (frontend/js/stages.js), and is held to the server's
     answers by `tests/test_stage_parity.py`. Empty whenever it cannot say. */
  function stageHidden() {
    if (!App.Stages || !App.Stages.hiddenKeys) return {};
    var hidden = {};
    var mode = App.state && App.state.mode;
    var stage = viewedStage(App.state && App.state.phase);
    if (mode === 'results') {
      // The project's stage the result on screen is of, read as Staged construction
      // reads its own; and what the export left out (the check box off) was never in
      // the run, so it is not drawn over its result either.
      var shown = resultsStage();
      stage = shown && shown.stage;
      mode = 'staged';
      var project = App.PROJECT || {};
      [].concat(project.loads || [], project.normal_loads || [],
                project.boundary_conditions || []).forEach(function (record) {
        if (record.active === false) hidden[record.id] = true;
      });
    }
    App.Stages.hiddenKeys(App.PROJECT, stage, mode)
      .forEach(function (key) { hidden[key] = true; });
    return hidden;
  }

  /* The stage the stages panel shows as selected: `App.state.phase`, or the first
     stage when that id is not in the project (stages.js selectedId). */
  function viewedStage(phase) {
    return App.Stages && App.Stages.selectedId
      ? App.Stages.selectedId(App.PROJECT, phase) : phase;
  }

  /* Whether `mode` shows the model as it is in the stage chosen beside the tabs
     (stages.js `followsStage`). */
  function followsStage(mode) {
    return !!(App.Stages && App.Stages.followsStage && App.Stages.followsStage(mode));
  }

  /* The parts the selected stage has switched off that are still drawn, as ghosts:
     in every tab that follows the stage (Soil, Structures, Flow conditions,
     Calculation settings), so that a part taken out of a stage can still be drawn
     against, and right-clicked to put it back (patches.js, the viewport menu's
     Activate). The boundary conditions too -- a support or a water pressure a stage
     has switched off is switched back on the same way. Not Results, which draws only
     what was in the run; not Mesh, which hides nothing. */
  function stageGhosts() {
    if (!App.state || !followsStage(App.state.mode)) return {};
    var ghosts = {};
    Object.keys(stageHidden()).forEach(function (key) { ghosts[key] = true; });
    return ghosts;
  }

  /* How much of its own opacity a ghost keeps. A condition or a load is drawn in thin
     lines, which at a soil body's ghost would be gone altogether, so it keeps more. */
  var GHOST_OPACITY = 0.15;
  var LINE_GHOST_OPACITY = 0.35;

  function ghostMaterial(material, on, factor) {
    if (!material) return;
    var data = material.userData || (material.userData = {});
    if (on && !data.ghostBase) {
      data.ghostBase = { transparent: material.transparent, opacity: material.opacity,
                         depthWrite: material.depthWrite };
      material.transparent = true;
      material.opacity = data.ghostBase.opacity * (factor || GHOST_OPACITY);
      material.depthWrite = false;
      material.needsUpdate = true;
    } else if (!on && data.ghostBase) {
      material.transparent = data.ghostBase.transparent;
      material.opacity = data.ghostBase.opacity;
      material.depthWrite = data.ghostBase.depthWrite;
      delete data.ghostBase;
      material.needsUpdate = true;
    }
  }

  /* A structure is left out: it fades its own way (`syncStructureFade`), and two
     fades on one material would each restore the other's opacity as its own. */
  function applyGhosts(ghosts) {
    Object.keys(groups).forEach(function (key) {
      if (structureKeys.indexOf(key) >= 0) return;
      var on = !!ghosts[key];
      var factor = conditionIds.indexOf(key) >= 0 || loadGlyphIds.indexOf(key) >= 0
        ? LINE_GHOST_OPACITY : GHOST_OPACITY;
      groups[key].traverse(function (o) {
        [].concat(o.material || []).forEach(function (m) { ghostMaterial(m, on, factor); });
      });
    });
  }

  function resultsStage() {
    return App.Results && App.Results.projectStage
      ? App.Results.projectStage(App.PROJECT) : null;
  }

  /* The keys `mode` draws. In Results, none when `results loads off` took them away,
     and none when the run on screen is not of the open project: its loads and water
     would be drawn over a result they had no part in. */
  function modeKeys(mode) {
    if (mode === 'results') {
      var options = App.Results && App.Results.options && App.Results.options();
      if ((options && options.loads === false) || !resultsStage()) return [];
    }
    return modeGroups[mode] || [];
  }

  /* Redraw after the selected stage changes. The mode pass is the whole of it --
     nothing about the geometry changes when a stage is selected, only which of it
     is in the model at that moment. */
  function applyStageVisibility() {
    setMode(App.state && App.state.mode);
  }

  /* The parts Soil and Flow conditions draw for context (`computeFadedKeys`), faded
     as a structure is there. A structure is left out: `syncStructureFade` has it.

     Run in two halves around `applyGhosts`, because a ghost and this fade would each
     restore the other's opacity as its own: they never meet on one material at once
     (a ghost is Staged construction's, this fade Soil and Flow's), so the fade is
     taken off before a ghost may go on, and put on after the ghosts are off. */
  var contextFaded = [];

  function clearContextFade() {
    contextFaded.forEach(function (k) { if (groups[k]) fadeGroup(groups[k], 1); });
    contextFaded = [];
  }

  /* A ghost wins over this fade: Soil and Flow conditions follow the stage, so a part
     can be both context and switched off there, and the two must not meet on one
     material. The ghost is the fainter of the two, so it is the one drawn. */
  function applyContextFade(mode, ghosts) {
    var opacity = structureOpacity(mode, false);
    contextFaded = (fadedKeys[mode] || []).filter(function (k) {
      return groups[k] && structureKeys.indexOf(k) < 0 && !(ghosts && ghosts[k]);
    });
    contextFaded.forEach(function (k) { fadeGroup(groups[k], opacity); });
  }

  function setMode(mode) {
    var wanted = modeKeys(mode);
    // Before anything sets the glyphs' visibility, fade or highlight: a stage with a
    // phreatic line of its own has them drawn anew, and one that gives a load a force
    // of its own has its arrows.
    syncConditionGlyphs(mode);
    syncLoadGlyphs(mode);
    var hidden = stageHidden();
    var ghosts = stageGhosts();
    revealed = [];
    Object.keys(groups).forEach(function (k) {
      groups[k].visible = wanted.indexOf(k) >= 0 && eyeOpen(k, mode)
                          && !stageGone(k, hidden, ghosts);
    });
    clearContextFade();
    applyGhosts(ghosts);
    applyContextFade(mode, ghosts);
    syncStructureFade(mode, hidden);
    if (mode === 'mesh' && !meshBuilt && groups.mesh) groups.mesh.visible = false;
    if (selected && conditionIds.indexOf(selected) >= 0) select(selected);
    else if (selected && !selectedKeys.every(function (k) { return groups[k] && groups[k].visible; })) select(null);
    // A stage may have switched a part off, and a coloured part follows that.
    syncPartColors();
    applySoilWaterColors(mode);
    applyImportedVisibility(mode);
    syncSurfaceWater(mode);
    syncGlyphLabels(mode);
    // The numbers follow what this tab draws: gone where the mesh is not, back where
    // it is. Only a change of tab asks the server for a missing numbering: a redraw
    // in the same tab comes from generateMesh or a rebuild, which ask for it
    // themselves once their own progress overlay is down.
    var tabChanged = mode !== labelledMode;
    labelledMode = mode;
    if (labelsOn()) {
      if (tabChanged) renumberLabels();
      else refreshLabels();
    }
    needsRender = true;
  }

  /* The tab the labels were last gathered for (setMode). */
  var labelledMode = null;

  /* The text a condition's glyph carries (its level, its value) is drawn in every tab
     but Results, where it would sit over the contours as a box of text. */
  function syncGlyphLabels(mode) {
    conditionIds.forEach(function (key) {
      if (!groups[key]) return;
      groups[key].traverse(function (child) {
        if (child.userData.glyphLabel) child.visible = mode !== 'results';
      });
    });
  }

  /* ── The water of each soil, in Flow conditions ─────────────────────────
     Each soil is filled with a tint of the water line it takes
     (`App.BoundaryConditions.soilWaterColors`): the phreatic line's blue, a head line's
     own colour, the interpolated amber. Only in that tab; every other tab (Calculation
     settings included), and a
     project with no water line, keeps the soils in their own colours. The legend over
     the viewport says which colour is which. */
  function soilWaterKeys() {
    return soilKeys.concat(((App.PROJECT && App.PROJECT.custom_parts) || [])
      .filter(function (part) {
        return (part.soil || part.mat) && soilKeys.indexOf(part.key) < 0;   // CustomPart.soil
      })
      .map(function (part) { return part.key; }));
  }

  /* The colour of each soil a tab's stage makes of another material than the model as
     built (`Stage.soil_material`, stages.js `materialsIn`), by its key: the soil is
     drawn in it there. Empty in a tab that shows no stage. */
  function stageMaterialColors(mode) {
    var S = App.Stages, project = App.PROJECT;
    if (!followsStage(mode) || !S.materialsIn || !project || project.deck
        || !(project.stages || []).length) return {};
    var stage = viewedStage(App.state && App.state.phase);
    if (stage == null) return {};
    var built = S.materialsIn(project, null), made = S.materialsIn(project, stage);
    var out = {};
    Object.keys(made).forEach(function (key) {
      if (made[key] !== built[key]) out[key] = App.matById(made[key]).color;
    });
    return out;
  }

  function applySoilWaterColors(mode) {
    var BC = App.BoundaryConditions;
    var keys = soilWaterKeys();
    // Flow conditions shows the water of the stage chosen beside the tabs, which a stage
    // may change (`Stage.soil_water`, `Stage.phreatic_line`). Calculation settings keeps
    // the soils in their material colours, as Structures does.
    var stage = mode === 'flow' ? viewedStage(App.state && App.state.phase) : null;
    var colors = mode === 'flow'
      && App.PROJECT && !App.PROJECT.deck && BC
      && BC.soilWaterColors ? BC.soilWaterColors(App.PROJECT, keys, stage) : null;
    var made = stageMaterialColors(mode);
    keys.forEach(function (key) {
      var g = groups[key];
      if (!g) return;
      var entry = colors && colors[key];
      // The water's colour where Flow conditions gives one, else the colour of the
      // material the stage on screen makes the soil of, where that is another.
      var fill = entry ? entry.fill : made[key] || null;
      var hatch = entry && entry.pattern === 'hatch' ? entry.color : null;
      g.children.forEach(function (o) {
        var m = o.isMesh && o.material;
        if (!m || Array.isArray(m) || !m.color || (m.userData && m.userData.glyph)) return;
        if (!m.userData.soilBase) m.userData.soilBase = m.color.clone();
        if (fill) m.color.set(fill); else m.color.copy(m.userData.soilBase);
        setSoilHatch(m, hatch);
      });
    });
    syncWaterLegend(colors ? BC.waterLegend(App.PROJECT, keys, stage) : []);
  }

  /* A soil with a uniform pressure of its own is hatched: diagonal stripes of `color`
     over its fill, a fixed number of pixels apart at any zoom, so it never reads as a
     plain water tint. Drawn by the shader (the soil meshes carry no texture
     coordinates); the CPU renderer has no shader and shows the fill alone. `color`
     null takes the stripes off. */
  var HATCH_SPACING = 9;     // px between two stripes
  var HATCH_WIDTH = 2.5;     // px, each stripe

  function hatchFragment(shader, uniform) {
    var ratio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    var spacing = (HATCH_SPACING * ratio * Math.SQRT2).toFixed(2);
    var half = (HATCH_WIDTH * ratio * Math.SQRT2 / 2).toFixed(2);
    shader.uniforms.soilHatchColor = uniform;
    shader.fragmentShader = 'uniform vec3 soilHatchColor;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n'
      + '  float soilHatchAt = abs(mod(gl_FragCoord.x + gl_FragCoord.y, ' + spacing + ')'
      + ' - ' + spacing + ' * 0.5);\n'
      + '  diffuseColor.rgb = mix(soilHatchColor, diffuseColor.rgb,'
      + ' smoothstep(' + half + ', ' + half + ' + 1.0, soilHatchAt));\n');
  }

  function setSoilHatch(m, color) {
    var on = !!color;
    if (on) {
      if (!m.userData.soilHatch) m.userData.soilHatch = { value: new THREE.Color() };
      m.userData.soilHatch.value.set(color);
    }
    if (on === !!m.userData.soilHatched) return;
    m.userData.soilHatched = on;
    if (on) {
      var uniform = m.userData.soilHatch;
      m.onBeforeCompile = function (shader) { hatchFragment(shader, uniform); };
      m.customProgramCacheKey = function () { return 'soil-hatch'; };
    } else {
      delete m.onBeforeCompile;
      delete m.customProgramCacheKey;
    }
    m.needsUpdate = true;
  }

  var waterLegendHost = null;

  function syncWaterLegend(rows) {
    if (!rows.length) {
      if (waterLegendHost) waterLegendHost.hidden = true;
      return;
    }
    var parent = typeof document === 'undefined' ? null : document.getElementById('viewport');
    if (!parent) return;
    if (!waterLegendHost) {
      waterLegendHost = document.createElement('div');
      waterLegendHost.id = 'vp-water-legend';
      waterLegendHost.className = 'vp-hud vp-water-legend';
    }
    if (waterLegendHost.parentNode !== parent) parent.appendChild(waterLegendHost);
    waterLegendHost.hidden = false;
    waterLegendHost.textContent = '';
    var title = document.createElement('div');
    title.className = 'vp-water-legend-title';
    title.textContent = 'Soil water';
    waterLegendHost.appendChild(title);
    rows.forEach(function (row) {
      var item = document.createElement('div');
      item.className = 'vp-water-legend-row';
      var swatch = document.createElement('i');
      swatch.className = 'vp-water-legend-swatch';
      swatch.style.background = row.pattern === 'hatch'
        ? 'repeating-linear-gradient(45deg, ' + row.color + ' 0 2px, ' + row.fill
          + ' 2px 6px)'
        : row.fill;
      swatch.style.borderColor = row.color;
      if (row.line) {
        var stroke = document.createElement('b');
        stroke.className = 'vp-water-legend-line ' + row.line;
        stroke.style.borderTopColor = row.color;
        swatch.appendChild(stroke);
      }
      var text = document.createElement('span');
      text.textContent = row.label;
      text.title = row.label;
      item.appendChild(swatch);
      item.appendChild(text);
      waterLegendHost.appendChild(item);
    });
  }

  /* An imported deck's sections, drawn or not. Outside `groups`, so the pass above
     never reaches them; this is their pass. Three things decide, and App.Deck (tested
     headlessly) is the one that combines them: the part's eye, the stage selected on
     the Staged construction tab -- a deck case's stages are its stages -- and Results,
     which draws its own contoured copy of the mesh, so the grey one steps aside. */
  function applyImportedVisibility(mode) {
    if (!importedMeshGroup) return;
    importedMeshGroup.visible = mode !== 'results';
    var active = App.Deck
      ? App.Deck.activeForView(App.PROJECT, viewedStage(App.state && App.state.phase), mode)
      : null;
    Object.keys(importedSectionGroups).forEach(function (key) {
      importedSectionGroups[key].visible = App.Deck
        ? App.Deck.sectionShown(importedSectionParts[key], importedEyes[key], active)
        : importedEyes[key] !== false;
    });
    importedPickable = null;
    refreshLabels();
    needsRender = true;
  }

  /* The eye of an imported part: true or false, or undefined for a key with no
     imported section -- which is how App.ResultsView tells a deck part from anything
     else. */
  function importedEye(key) {
    return importedSectionGroups[key] ? importedEyes[key] !== false : undefined;
  }

  function setVisible(key, on) {
    if (groupKeys[key]) {
      groupKeys[key].forEach(function (k) { setVisible(k, on); });
      return;
    }
    // An imported .mdpa part: outside `groups`, so its eye is kept on its own and
    // `applyImportedVisibility` combines it with the selected stage. In Results the
    // same eye shows and hides that part's contour.
    if (importedSectionGroups[key]) {
      importedEyes[key] = on;
      applyImportedVisibility(App.state && App.state.mode);
      if (!on && selectedKeys.indexOf(key) >= 0) select(null);
      if (App.ResultsView && App.ResultsView.syncVisibility) App.ResultsView.syncVisibility();
      return;
    }
    if (!(key in groups)) return;
    visible[key] = on;
    var wanted = modeKeys(App.state.mode);
    // The stage gate applies here too, or turning an eye back on would draw a part
    // the selected stage has not built yet.
    groups[key].visible = on && wanted.indexOf(key) >= 0
                          && !stageGone(key, stageHidden(), stageGhosts());
    if (key === 'mesh' && !meshBuilt && groups.mesh) groups.mesh.visible = false;
    if (!on && selectedKeys.indexOf(key) >= 0) select(null);
    // A hidden mesh has nothing to number: the labels follow the eye, or they float
    // over a part that is no longer there.
    if (key === 'mesh') refreshLabels();
    // A coloured part follows its own eye: hidden, it is not drawn coloured either.
    syncPartColors();
    needsRender = true;
  }

  /* An empty group reads as visible: an unchecked box on a row with nothing under
     it would only be a puzzle. */
  function isVisible(key) {
    if (groupKeys[key]) {
      return groupKeys[key].every(function (k) { return isVisible(k); });
    }
    if (importedSectionGroups[key]) return importedEyes[key] !== false;
    if (!(key in visible)) return shownByDefault(key);
    return visible[key] !== false;
  }

  /* Every part is drawn until its eye is turned off, the boundary conditions too: the
     supports and water pressures are what the model is held and loaded by, and are
     picked in the viewport like any other part. */
  function shownByDefault() { return true; }

  /* When another project is opened. The standard conditions of every project have the
     same ids, so an eye turned off in the last one would otherwise hide the new one's. */
  function forgetConditionEyes() {
    Object.keys(visible).forEach(function (key) {
      if (conditionIds.indexOf(key) >= 0) delete visible[key];
    });
    revealed = [];
  }

  /* ── ID labels (nodes, elements) ────────────────────────────── */

  /* The overlay is painted in screen pixels (frontend/js/mesh-labels.js), so it needs the
     camera's own answer for where a world point lands. Kept here because the camera is
     here, and handed over as a function so that module stays free of three.js. */
  var labelPoint = new THREE.Vector3();
  function projectToScreen(x, y, z) {
    labelPoint.set(x, y, z).project(cam);
    // Past the far plane, or behind a perspective camera -- where project() mirrors the
    // point through the origin and would draw a number on the wrong side of the screen.
    if (labelPoint.z > 1) return null;
    return {
      x: (labelPoint.x * 0.5 + 0.5) * host.clientWidth,
      y: (-labelPoint.y * 0.5 + 0.5) * host.clientHeight,
      depth: labelPoint.z
    };
  }

  /* Everything currently on screen that has a number, for one kind of label. An
     imported deck brings its own numbering with it, section by section, so a part the
     eye is closed on is not labelled; a generated mesh's has to be asked for, so it only
     joins in once `generatedLabels` has arrived, and only while that mesh is drawn --
     Structures and the other tabs that draw the geometry show no numbers for a mesh
     they do not show. Results numbers the result mesh it draws (App.ResultsView). */
  function labelledPoints(kind) {
    var list = [];
    if (!App.MeshLabels) return list;
    if (App.state && App.state.mode === 'results') {
      return App.ResultsView && App.ResultsView.labelPoints
        ? App.ResultsView.labelPoints(kind) : list;
    }
    if (importedMeshGroup && importedMeshGroup.visible) {
      var sections = Object.keys(importedSectionLabels)
        .filter(function (key) {
          var group = importedSectionGroups[key];
          return group && group.visible;
        })
        .map(function (key) { return importedSectionLabels[key]; });
      list = list.concat(kind === 'elements'
        ? App.MeshLabels.elementsFromSections(sections)
        : App.MeshLabels.nodesFromSections(sections));
    }
    if (generatedLabels && meshDrawn()) {
      list = list.concat(App.MeshLabels.pointsFromTable(generatedLabels[kind]));
    }
    return list;
  }

  /* The generated mesh is on screen: built, its eye open, and drawn by this tab. */
  function meshDrawn() {
    return meshBuilt && visible.mesh !== false && !!groups.mesh && groups.mesh.visible;
  }

  /* Re-gather without re-asking the server: called whenever what is drawn changes. Only
     the kinds that are on are gathered, so nothing pays for a label it is not showing. */
  function refreshLabels() {
    if (!App.MeshLabels) return;
    App.MeshLabels.KINDS.forEach(function (kind) {
      if (!App.MeshLabels.isActive(kind)) return;
      App.MeshLabels.setPoints(kind, labelledPoints(kind));
    });
    needsRender = true;
  }

  /* Whether the server has to be asked before a kind can be drawn. Only a generated mesh
     needs asking, and only once: the numbering costs a full export pass, and nothing but
     a new mesh can change it. */
  function needsNumbering() {
    return meshDrawn() && !generatedLabels;
  }

  /* Fetch both tables at once. They come out of one export pass on the server, so asking
     for them separately would mean meshing the project twice to learn what it already
     said -- which is also why turning the second kind on afterwards is free. */
  function fetchLabels() {
    var ui = overlay();
    ui.show('Numbering mesh nodes and elements…', 40);
    return App.Api.post('/api/mesh/labels', meshSettings()).then(function (result) {
      generatedLabels = { nodes: result.nodes || [], elements: result.elements || [] };
      ui.hide();
      return generatedLabels;
    }).catch(function (err) {
      ui.hide();
      throw err;
    });
  }

  /* Turn one kind of label on or off. `done` is called with how many entities are
     labelled (null when switched off, or when the numbering failed and has already been
     reported), which is what the caller writes to the command log.

     The two kinds are independent: switching one off leaves the other drawn. */
  function setLabels(kind, on, done) {
    if (!App.MeshLabels) { if (done) done(null); return; }
    if (!on) {
      App.MeshLabels.setActive(kind, false);
      App.MeshLabels.setPoints(kind, []);
      if (!App.MeshLabels.anyActive()) App.MeshLabels.hide();
      needsRender = true;
      if (done) done(null);
      return;
    }

    App.MeshLabels.setActive(kind, true);
    if (!needsNumbering()) {
      refreshLabels();
      if (done) done(App.MeshLabels.count(kind));
      return;
    }

    fetchLabels().then(function () {
      refreshLabels();
      if (done) done(App.MeshLabels.count(kind));
    }).catch(function (err) {
      // Off again rather than left on and empty: a label layer showing nothing looks
      // like a mesh with no nodes in it.
      App.MeshLabels.setActive(kind, false);
      if (!App.MeshLabels.anyActive()) App.MeshLabels.hide();
      fail(err);
      if (done) done(null);
    });
  }

  /* A fresh mesh with the labels still on: re-ask for the numbering it invalidated. */
  function renumberLabels() {
    if (!App.MeshLabels || !App.MeshLabels.anyActive() || !needsNumbering()) {
      refreshLabels();
      return;
    }
    fetchLabels().then(refreshLabels).catch(function (err) {
      App.MeshLabels.KINDS.forEach(function (kind) { App.MeshLabels.setActive(kind, false); });
      App.MeshLabels.hide();
      fail(err);
    });
  }

  function labelsOn(kind) {
    return !!(App.MeshLabels && (kind ? App.MeshLabels.isActive(kind)
                                      : App.MeshLabels.anyActive()));
  }

  /* Painted from the render tick with the camera that drew the frame, the same way the
     rulers are: a label that lagged a frame behind would slide off its node on every
     orbit. */
  function syncLabels() {
    if (!App.MeshLabels || !host) return;
    App.MeshLabels.sync({
      active: labelsOn(),
      width: host.clientWidth, height: host.clientHeight,
      project: projectToScreen
    });
  }

  /* ── Mesh generation ────────────────────────────────────────── */

  /* What the mesher is asked for. Its own function because two endpoints take it: the
     mesh itself, and the node numbering the ID labels are drawn from -- and a numbering
     taken from different settings than the mesh on screen would be numbers for a mesh
     nobody is looking at. */
  /* The refinement boxes a mesh is built with: the model's own
     (`MeshSettings.refinements`). A model script or `kratos-cli add` can give a model a
     box, and it has to mesh that way from the Generate-mesh button and from Export
     alike, not only from a script. Refine mesh and its twins change local sizes
     (`body_sizes`), never a box. */
  function meshRefinements() {
    var mesh = App.PROJECT && App.PROJECT.mesh;
    return (mesh && mesh.refinements) ? mesh.refinements.slice() : [];
  }

  function meshSettings() {
    return Object.assign({}, App.PROJECT ? App.PROJECT.mesh : {
      element_size: 2.5, order: 2, algorithm_3d: 'delaunay', optimization: 'gmsh',
      smoothing: 10, curvature_points: 16, size_min_factor: 0.05,
      second_order_linear: true
    }, {
      // No `volume_keys`: the whole model is meshed, whatever is selected or hidden.
      refinements: meshRefinements()
    });
  }

  /* The mesh on screen, as the server sent it, with the key of what it was made from
     (`App.MeshSettings.meshKey`). refresh() draws it again when the key still fits. */
  var meshShown = null;
  /* The key of the mesh the last calculation made on the server, or null. */
  var calculatedKey = null;

  function currentMeshKey() {
    if (!App.MeshSettings || !App.MeshSettings.meshKey) return null;
    return App.MeshSettings.meshKey(App.PROJECT, meshSettings());
  }

  /* A calculation meshes the model on the server. Its key is kept so the Mesh tab can
     show that mesh later without asking for settings (js/calculate.js). */
  function rememberCalculatedMesh(key) { calculatedKey = key || null; }

  /* True when there is no mesh on screen, but the last calculation made one for the
     model as it is now. */
  function calculatedMeshFits() {
    return !meshBuilt && calculatedKey !== null && calculatedKey === currentMeshKey();
  }

  function generateMesh(done) {
    var ui = overlay();
    ui.show('Meshing with gmsh…', 20);

    var settings = meshSettings();
    var key = currentMeshKey();
    App.Api.post('/api/mesh', settings).then(function (result) {
      ui.show('Uploading mesh…', 90);
      drawMesh(result);
      meshShown = { key: key, result: result };
      (result.log || []).filter(function (line) { return /warning|error/i.test(line); })
        .slice(-5).forEach(function (line) {
          if (/error/i.test(line) && App.Command.err) App.Command.err(line);
          else note(line);
        });
      ui.hide();
      // Last, and only if the numbers are on screen: re-numbering means a second trip
      // to the server with its own progress overlay, which must not start under this
      // one's.
      if (App.MeshLabels && App.MeshLabels.anyActive()) renumberLabels();
      if (done) done(result.stats);
    }).catch(function (err) {
      ui.hide();
      fail(err);
      if (done) done();
    });
  }

  /* Put a mesh from `POST /api/mesh` on screen, in place of the one there was. */
  function drawMesh(result) {
    disposeGroup(groups.mesh);
    groups.mesh = new THREE.Group();
    groups.mesh.name = 'mesh';
    result.sections.forEach(function (section) {
      var mesh = new THREE.Mesh(App.Buffers.geometry(section), new THREE.MeshLambertMaterial({
        color: 0xd9dee6, transparent: true, opacity: 0.95, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
      }));
      mesh.material.userData = { base: mesh.material.emissive.clone() };
      mesh.userData.key = 'mesh';
      groups.mesh.add(mesh);

      var wire = new THREE.LineSegments(
        new THREE.WireframeGeometry(mesh.geometry),
        new THREE.LineBasicMaterial({ color: 0x37474f, transparent: true, opacity: 0.75 })
      );
      wire.userData.noPick = true;
      groups.mesh.add(wire);
    });
    buildPartColors(result.parts || []);
    scene.add(groups.mesh);
    if (!(('mesh') in visible)) visible.mesh = true;

    meshBuilt = true;
    // Different mesh, different nodes: whatever was numbered before is now numbering
    // a mesh that no longer exists.
    generatedLabels = null;
    forgetNodeParts();
    App.MESH_STATS = result.stats;
    if (App.Model && App.Model.setMeshStats) App.Model.setMeshStats(result.stats);
    setMode(App.state.mode);
    // The Model explorer's colour toggles are only drawn for parts that have mesh
    // elements, so the tree is mounted again now that there are some.
    if (App.Explorer && App.Explorer.mountTree) App.Explorer.mountTree(App.state.mode);
    needsRender = true;
  }

  function hasMesh() { return meshBuilt; }

  /* Mesh > Clear mesh: the generated mesh goes, and the model is drawn as it is before
     a mesh is made. Everything that belongs to that mesh goes with it: the coloured
     parts, the node and element numbers, and the node -> parts index. The settings and
     the local sizes stay in the project, so Generate mesh makes the same mesh again.
     False when there was no mesh to clear. */
  function clearMesh() {
    // A mesh cleared on purpose stays cleared: the Mesh tab must not bring back the
    // calculation's one.
    meshShown = null;
    calculatedKey = null;
    if (!meshBuilt) return false;
    disposeGroup(groups.mesh);
    groups.mesh = new THREE.Group();
    groups.mesh.name = 'mesh';
    scene.add(groups.mesh);
    meshBuilt = false;
    meshPartKeys = [];
    meshPartGroups = {};
    generatedLabels = null;
    forgetNodeParts();
    refreshLabels();
    App.MESH_STATS = null;
    setMode(App.state.mode);
    // The Model explorer's colour toggles are drawn only for parts with mesh elements.
    if (App.Explorer && App.Explorer.mountTree) App.Explorer.mountTree(App.state.mode);
    needsRender = true;
    return true;
  }

  /* ── Which SubModelParts a node is in ──────────────────────────────────
     The node -> parts index of the deck this project exports (`/api/mesh/node-parts`,
     built by `App.NodeParts`), fetched the first time it is asked for and kept until
     the mesh changes -- it costs an export pass, like the labels. `nodePartsLoaded` is
     the no-fetch read the hover uses, so moving the pointer never starts one. */
  var nodePartsIndex = null;
  var nodeMarker = null;

  function nodeParts() {
    // An imported deck on screen is the deck being asked about.
    if (importedNodeIndex) return Promise.resolve(importedNodeIndex);
    if (nodePartsIndex) return Promise.resolve(nodePartsIndex);
    if (!meshBuilt) {
      return Promise.reject(new Error('There is no mesh yet. Generate one (mesh, or F9) '
        + 'first: node numbers come from the deck, and the deck is made from the mesh.'));
    }
    var ui = overlay();
    ui.show('Reading SubModelParts off the deck…', 40);
    return App.Api.post('/api/mesh/node-parts', meshSettings()).then(function (result) {
      nodePartsIndex = App.NodeParts.build(result);
      ui.hide();
      return nodePartsIndex;
    }).catch(function (err) {
      ui.hide();
      throw err;
    });
  }

  function nodePartsLoaded() { return nodePartsIndex; }

  function forgetNodeParts() {
    nodePartsIndex = null;
    clearNodeMark();
  }

  /* A dot on each of `points` ([x, y, z]): the node `node <id>` reported, and the
     nodes at its position. Drawn over everything, since a node inside the soil is the
     usual case. One marking at a time. */
  function markNodes(points) {
    clearNodeMark();
    if (!scene || !points.length) return;
    var geometry = new THREE.BufferGeometry().setFromPoints(points.map(function (p) {
      return new THREE.Vector3(p[0], p[1], p[2]);
    }));
    nodeMarker = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xe6194b, size: 11, sizeAttenuation: false, depthTest: false
    }));
    nodeMarker.renderOrder = 30;
    nodeMarker.userData.noPick = true;
    scene.add(nodeMarker);
    needsRender = true;
  }

  function clearNodeMark() {
    if (!nodeMarker) return;
    disposeGroup(nodeMarker);
    nodeMarker = null;
    needsRender = true;
  }

  /* ── Parts in a colour of their own ────────────────────────────────────
     The grey mesh is one sheet. `result.parts` is the same mesh cut along part keys
     (core/geometry/meshing.py `_part_sections`), and each part is built here once, hidden,
     inside the mesh group -- so it lives and dies with the mesh, and is only ever on
     screen where the mesh is (Mesh mode, mesh eye on). `App.PartColors` decides which
     are switched on; `syncPartColors` shows exactly those that are also shown by their
     own eye and built by the selected stage.

     A body is a tinted fill over the grey, with its own wireframe on top. A structure
     is its segments plus a dot on every node: a one-pixel line in a dense mesh is easy
     to lose, and the dots are the part's nodes, which is what it is being looked at
     for. */
  var meshPartKeys = [];
  var meshPartGroups = {};

  function buildPartColors(parts) {
    meshPartGroups = {};
    meshPartKeys = parts.map(function (section) { return section.key; });
    // The server sends them in `Project.part_keys` order, so a part keeps its colour
    // across a re-mesh that adds a structure after it.
    var palette = App.PartColors ? App.PartColors.colors(meshPartKeys) : {};
    var holder = new THREE.Group();
    holder.name = 'meshParts';
    // A view of the mesh, not part of it: never in a selection box (`boundsOf`).
    holder.userData.noBounds = true;
    parts.forEach(function (section) {
      var colour = new THREE.Color(palette[section.key] || '#e6194b');
      var group = new THREE.Group();
      group.name = 'meshPart:' + section.key;
      group.visible = false;
      if (section.indices.length) {
        var fill = new THREE.Mesh(App.Buffers.geometry(section), new THREE.MeshBasicMaterial({
          color: colour, transparent: true, opacity: 0.8, side: THREE.DoubleSide,
          // In front of the grey mesh (which sits at +1), behind the lines (at 0).
          polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 0.5
        }));
        fill.userData.noPick = true;
        group.add(fill);
        if (section.edges.length) {
          var wire = new THREE.LineSegments(App.Buffers.edges(section),
            new THREE.LineBasicMaterial({ color: 0x263238 }));
          wire.userData.noPick = true;
          group.add(wire);
        }
      } else if (section.edges.length) {
        var lines = new THREE.LineSegments(App.Buffers.edges(section),
          new THREE.LineBasicMaterial({ color: colour, depthTest: false }));
        lines.renderOrder = 10;
        lines.userData.noPick = true;
        group.add(lines);
        var dots = new THREE.Points(App.Buffers.edges(section), new THREE.PointsMaterial({
          color: colour, size: 6, sizeAttenuation: false, depthTest: false
        }));
        dots.renderOrder = 11;
        dots.userData.noPick = true;
        group.add(dots);
      }
      meshPartGroups[section.key] = group;
      holder.add(group);
    });
    labelInterfaceFaces(parts, palette);
    groups.mesh.add(holder);
    if (App.PartColors) App.PartColors.on.keep(meshPartKeys);
    syncPartColors();
  }

  /* An interface's two faces lie on one line, drawn a hair apart toward their own
     sides (meshing.py `_interface_sections`). A round L or R badge in the face's colour
     says which is which. With both faces present the badge goes a little further out
     than its line, away from the other face; a lone face is labelled where it is. */
  function labelInterfaceFaces(parts, palette) {
    if (!App.PartColors || typeof document === 'undefined') return;
    var middles = {};
    parts.forEach(function (section) {
      if (!App.PartColors.sideOf(section.key) || !section.edges.length) return;
      var segments = section.edges.length / 6;
      var at = Math.floor(segments / 2) * 6;
      var e = section.edges;
      middles[section.key] = new THREE.Vector3((e[at] + e[at + 3]) / 2,
                                               (e[at + 1] + e[at + 4]) / 2,
                                               (e[at + 2] + e[at + 5]) / 2);
    });
    Object.keys(middles).forEach(function (key) {
      var side = App.PartColors.sideOf(key);
      var other = App.PartColors.baseOf(key) + ':' + (side === 'L' ? 'R' : 'L');
      var at = middles[key].clone();
      if (middles[other]) at.add(middles[key].clone().sub(middles[other]).multiplyScalar(2));
      var badge = letterBadge(side, palette[key] || '#e6194b');
      badge.position.copy(at);
      meshPartGroups[key].add(badge);
    });
  }

  function letterBadge(letter, colour) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, 2 * Math.PI);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = colour;
    ctx.stroke();
    ctx.fillStyle = colour;
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 32, 34);
    var sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas), depthTest: false, sizeAttenuation: false
    }));
    // A fixed size on screen, whatever the zoom: about 3.5% of the viewport's height.
    sprite.scale.set(0.035, 0.035, 1);
    sprite.renderOrder = 12;
    sprite.userData.noPick = true;
    sprite.userData.pictureText = { text: letter, fraction: 34 / 64, color: colour, ring: colour,
                                    bold: true, fixed: true };
    return sprite;
  }

  function syncPartColors() {
    if (!App.PartColors) return;
    var hidden = stageHidden();
    var drawn = App.PartColors.drawn(meshPartKeys, App.PartColors.on, function (key) {
      return isVisible(key) && !hidden[key];
    });
    Object.keys(meshPartGroups || {}).forEach(function (key) {
      meshPartGroups[key].visible = drawn.indexOf(key) >= 0;
    });
    needsRender = true;
  }

  function partColor(key) {
    return App.PartColors ? App.PartColors.colors(meshPartKeys)[key] : null;
  }

  function coloredPartKeys() { return meshBuilt ? meshPartKeys.slice() : []; }

  /* A previewed .mdpa: drawn straight into the scene, not into `groups`, because it is
     not part of the project -- a project refresh() must not touch it. Its own parts
     are still reachable by key from the Model explorer's "Imported mesh" node
     (`setVisible`/`isVisible` above check `importedSectionGroups` too), which is what
     lets `App.Model.setImportedParts` build that node without this module knowing
     anything about trees. */
  function clearImportedMesh() {
    disposeGroup(importedMeshGroup);
    importedMeshGroup = null;
    importedNodeIndex = null;
    importedPickable = null;
    forgetPickedNode();
    importedSectionGroups = {};
    importedEyes = {};
    importedSectionParts = {};
    importedSectionBBoxes = {};
    importedSectionLabels = {};
    delete groupKeys['group:imported'];
    needsRender = true;
  }

  /* Double-sided, unlike a project part: a 2D deck is a single sheet of elements with
     whatever winding the file happens to carry, so a front-face-only material leaves
     half of it -- or all of it, seen from behind -- missing. The wireframe is the
     point of looking at an imported deck at all: it is a mesh, so its elements show. */
  function importedSectionMesh(section) {
    var mesh = new THREE.Mesh(App.Buffers.geometry(section), new THREE.MeshLambertMaterial({
      color: new THREE.Color(section.color), side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }));
    mesh.userData.noPick = true;
    return mesh;
  }

  function importedSectionWireframe(mesh) {
    var wire = new THREE.LineSegments(
      new THREE.WireframeGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({ color: 0x37474f, transparent: true, opacity: 0.75 })
    );
    wire.userData.noPick = true;
    return wire;
  }

  /* A deck's beams and trusses are meshed along the soil's own element edges, so their
     line work is exactly coplanar with the wireframe drawn over it -- at equal depth the
     later line loses, and a sheet pile disappears into the mesh it is embedded in. Hence
     no depth test, and drawn last, the way the load glyphs already are.

     `transparent` at full opacity is not a contradiction: the wireframe over them is
     transparent, and three.js draws that whole pass after every opaque object whatever
     its renderOrder -- so an opaque pile is painted over by the mesh it sits in. Sharing
     the pass puts renderOrder back in charge. */
  var IMPORTED_LINE_ORDER = 18, INTERFACE_LINE_ORDER = 19;

  /* A zero-thickness contact is drawn along exactly the line of the structure it holds
     -- the same nodes, the same pixels -- so at equal render order the two fight and
     whichever was added last wins, at random from the reader's point of view. The
     contact goes on top, because it is the one with nothing else to be seen by: a sheet
     pile still reads as a sheet pile under it, and the interface is what the reader
     turned on to look for. Each still has its own eye in the Model explorer. */
  function importedLineOrder(section) {
    return section && section.kind === 'interface'
      ? INTERFACE_LINE_ORDER : IMPORTED_LINE_ORDER;
  }

  function importedSectionLines(section) {
    var lines = new THREE.LineSegments(App.Buffers.edges(section),
      new THREE.LineBasicMaterial({ color: new THREE.Color(section.color),
                                    depthTest: false,
                                    transparent: true, opacity: 1 }));
    lines.userData.noPick = true;
    lines.renderOrder = importedLineOrder(section);
    return lines;
  }

  function showImportedMesh(model) {
    if (!scene) return;
    clearImportedMesh();
    importedMeshGroup = new THREE.Group();
    importedMeshGroup.name = 'importedMesh';
    (model.sections || []).forEach(function (section) {
      var group = new THREE.Group();
      group.name = section.key;
      if (section.indices && section.indices.length) {
        var mesh = importedSectionMesh(section);
        group.add(mesh);
        group.add(importedSectionWireframe(mesh));
      }
      if (section.edges && section.edges.length) {
        group.add(importedSectionLines(section));
      }
      importedMeshGroup.add(group);
      importedSectionGroups[section.key] = group;
      importedSectionParts[section.key] = section.part || null;
      if (section.bbox) importedSectionBBoxes[section.key] = section.bbox;
      if (section.node_ids || section.elements) importedSectionLabels[section.key] = section;
    });
    if (model.node_parts && App.NodeParts) {
      importedNodeIndex = App.NodeParts.build(model.node_parts);
      Object.keys(importedSectionGroups).forEach(function (key) {
        var dots = importedNodeDots(importedSectionLabels[key]);
        if (dots) importedSectionGroups[key].add(dots);
      });
    }
    scene.add(importedMeshGroup);
    applyImportedVisibility(App.state && App.state.mode);

    if (orbit && model.bbox) {
      var bounds = App.Buffers.bounds(model.bbox);
      orbit.animateTo({ tx: bounds.center[0], ty: bounds.center[1], tz: bounds.center[2],
                        radius: bounds.homeRadius });
    }
  }

  function hasImportedMesh() { return !!importedMeshGroup; }

  /* ── Picking a node of an imported deck ────────────────────────────────
     The first part of the Imported mesh feature, after Node_ViZ and Deltares'
     visualize_mdpa_project.py: the nodes are drawn, a click on one selects it, and the
     Selection explorer says which SubModelParts it is in -- and which parts hold every
     other node at its position, which is how the two sides of an interface are told
     apart. The hover says the same in one line in the status bar.

     Picked on screen (`App.NodeParts.pickOnScreen`): a node is "clicked" when it is
     within PICK_PX pixels of the pointer, at any zoom and in 2D and 3D alike. A click
     further from every node is an ordinary click. Only the nodes of the parts that are
     shown can be picked. */
  var PICK_PX = 8;
  /* Overlapping nodes -- an interface split leaves two or three at one point -- are
     fanned around it on screen, FAN_PX out, each on a leader line, so each can be
     clicked (Node_ViZ's way). The angles are the node labels' own (mesh-labels.js
     `fanOffsets`), so a dot sits under its own number; FAN_PX is shorter than the
     labels' 24 so the number stays clear of the dot. A point fans only when the next
     position is at least FAN_ROOM_PX away on screen: zoomed out it stays one dot. */
  var FAN_PX = 14;
  var FAN_ROOM_PX = 3 * FAN_PX;
  var nodeFanCanvas = null;
  var importedNodeIndex = null;
  var importedPickable = null;     // {id: true} for the shown parts, rebuilt on demand
  var pickedNode = null;

  /* Each part's own nodes as dots, inside that part's group, so hiding the part hides
     them and they are drawn only where the part is. */
  function importedNodeDots(section) {
    if (!section || !section.node_ids || !importedNodeIndex) return null;
    var points = [];
    section.node_ids.forEach(function (id) {
      var c = importedNodeIndex.coords[id];
      if (c) points.push(new THREE.Vector3(c[0], c[1], c[2]));
    });
    if (!points.length) return null;
    var dots = new THREE.Points(new THREE.BufferGeometry().setFromPoints(points),
      new THREE.PointsMaterial({ color: 0x263238, size: 4, sizeAttenuation: false }));
    dots.renderOrder = 5;
    dots.userData.noPick = true;
    return dots;
  }

  function pickableNodes() {
    if (importedPickable) return importedPickable;
    importedPickable = {};
    Object.keys(importedSectionGroups).forEach(function (key) {
      if (!importedSectionGroups[key].visible) return;
      var section = importedSectionLabels[key];
      ((section && section.node_ids) || []).forEach(function (id) {
        importedPickable[id] = true;
      });
    });
    return importedPickable;
  }

  function projectNode(xyz) { return projectToScreen(xyz[0], xyz[1], xyz[2]); }

  function fanOffsets(count) {
    return App.MeshLabels ? App.MeshLabels.fanOffsets(count, FAN_PX) : null;
  }

  function nodeUnderPointer(ev) {
    if (!importedNodeIndex || !importedMeshGroup || !importedMeshGroup.visible) return null;
    var r = canvas.getBoundingClientRect();
    var click = { x: ev.clientX - r.left, y: ev.clientY - r.top };
    return App.NodeParts.pickOnScreen(importedNodeIndex, projectNode, click, PICK_PX,
                                      pickableNodes(), fanOffsets, FAN_ROOM_PX);
  }

  /* The fans, painted over the frame just drawn with its camera -- the offsets are
     pixels, so they have to be worked out again whenever the view moves. The picked
     node is red, the rest dark, each on a leader line back to the shared point. */
  function paintNodeFans() {
    var shown = importedNodeIndex && importedMeshGroup && importedMeshGroup.visible
                && App.NodeParts && host;
    if (!shown) {
      if (nodeFanCanvas) nodeFanCanvas.hidden = true;
      return;
    }
    if (!nodeFanCanvas) {
      nodeFanCanvas = document.createElement('canvas');
      nodeFanCanvas.className = 'vp-node-fans';
      host.appendChild(nodeFanCanvas);
    }
    var ratio = window.devicePixelRatio || 1;
    var width = host.clientWidth, height = host.clientHeight;
    if (nodeFanCanvas.width !== Math.round(width * ratio)
        || nodeFanCanvas.height !== Math.round(height * ratio)) {
      nodeFanCanvas.width = Math.round(width * ratio);
      nodeFanCanvas.height = Math.round(height * ratio);
    }
    nodeFanCanvas.hidden = false;
    var ctx = nodeFanCanvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    var fanned = App.NodeParts.screenTargets(importedNodeIndex, projectNode, fanOffsets,
                                             pickableNodes(), FAN_ROOM_PX)
      .filter(function (target) {
        return target.fanned && target.ax > -FAN_PX && target.ax < width + FAN_PX
               && target.ay > -FAN_PX && target.ay < height + FAN_PX;
      });
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(38, 50, 56, 0.7)';
    fanned.forEach(function (target) {
      ctx.beginPath();
      ctx.moveTo(target.ax, target.ay);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
    });
    fanned.forEach(function (target) {
      ctx.beginPath();
      ctx.arc(target.x, target.y, 4, 0, 2 * Math.PI);
      ctx.fillStyle = target.id === pickedNode ? '#e6194b' : '#263238';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    });
  }

  function pickImportedNode(ev) {
    var id = nodeUnderPointer(ev);
    if (id === null) {
      forgetPickedNode();
      return false;
    }
    showNode(id);
    return true;
  }

  function hoverImportedNode(ev) {
    if (!importedNodeIndex) return;
    var id = nodeUnderPointer(ev);
    if (id === null) {
      canvas.style.cursor = hovered ? 'pointer' : '';
      return;
    }
    canvas.style.cursor = 'pointer';
    var hint = document.getElementById('sb-hint');
    if (hint) hint.textContent = App.NodeParts.hint(importedNodeIndex, id);
  }

  /* Select node `id` of the imported deck: mark it and the nodes at its position, and
     put what it is in into the Selection explorer. Also what `node <id>` does while an
     imported deck is shown. */
  function showNode(id) {
    if (!importedNodeIndex || !App.NodeParts.partsOf(importedNodeIndex, id)) return false;
    pickedNode = id;
    needsRender = true;
    select(null);
    markNodes(App.NodeParts.samePosition(importedNodeIndex, id).map(function (other) {
      return importedNodeIndex.coords[other];
    }));
    App.OBJECT_PROPS = App.OBJECT_PROPS || {};
    App.OBJECT_PROPS['node:' + id] = App.NodeParts.selectionProps(importedNodeIndex, id);
    if (App.Explorer && App.Explorer.mountSelection) App.Explorer.mountSelection('node:' + id);
    if (App.Command && App.Command.note) {
      App.Command.note(App.NodeParts.hint(importedNodeIndex, id));
    }
    return true;
  }

  function forgetPickedNode() {
    if (pickedNode === null) return;
    if (App.OBJECT_PROPS) delete App.OBJECT_PROPS['node:' + pickedNode];
    pickedNode = null;
    needsRender = true;
    clearNodeMark();
  }

  function importedNodes() { return importedNodeIndex; }

  /* Drops one section entirely -- what "Accept" does with a part the checklist left
     unchecked: not merely hidden, gone, the same as if it had never been drawn. */
  function removeImportedSection(key) {
    importedPickable = null;
    disposeGroup(importedSectionGroups[key]);
    delete importedSectionGroups[key];
    delete importedEyes[key];
    delete importedSectionParts[key];
    delete importedSectionBBoxes[key];
    delete importedSectionLabels[key];
    refreshLabels();
  }

  /* "Imported mesh" in the Model explorer is one group row standing for whichever
     parts were accepted, the same way `computeGroupKeys`'s 'group:custom' etc. stand
     for a family of real project parts -- except there is no project-geometry payload
     to derive this family from, so the accepted list sets it directly. */
  function setImportedGroupKeys(keys) {
    groupKeys['group:imported'] = (keys || []).slice();
  }

  /* The checklist's per-row frame button: the bbox travels with the section (computed
     server-side, local to just that part's own nodes -- see mdpa_reader._section_dict),
     so this needs no client-side geometry walk to find it. */
  function frameImportedSection(key) {
    var bbox = importedSectionBBoxes[key];
    if (!orbit || !bbox) return;
    var bounds = App.Buffers.bounds(bbox);
    orbit.animateTo({ tx: bounds.center[0], ty: bounds.center[1], tz: bounds.center[2],
                      radius: Math.max(bounds.homeRadius, 0.5) });
  }

  /* ── Camera presets ─────────────────────────────────────────── */
  /* Angles on the Y-up basis frontend/js/orbit.js uses: phi is polar from +Y, and
     position = target + r*(sin phi*cos theta, cos phi, sin phi*sin theta).

     `top` looks along the up vector, which is the one direction lookAt() cannot
     resolve -- a degenerate basis renders nothing at all, with no error. It keeps
     the frozen mockup's 0.035 rad tilt for exactly that reason. Nothing else needs
     one: the 2D section looks along -z, which is square to +y. */
  var VIEWS = {
    iso:   { theta: Math.PI * 0.25,  phi: Math.PI * 0.33 },
    front: { theta: Math.PI / 2,     phi: Math.PI / 2 },   // along -z, the section view
    side:  { theta: 0,               phi: Math.PI / 2 },   // along -x
    top:   { theta: Math.PI / 2,     phi: 0.035 }          // (nearly) down the up vector
  };

  /* The one camera a 2D model has: square on to the x-y plane, looking along -z
     with +y up. A true, untilted view -- there is no degenerate direction to dodge
     now that the controller stands the camera up on Y. */
  var SECTION_VIEW = { theta: VIEWS.front.theta, phi: VIEWS.front.phi };

  /* js/orbit.js:40 sets camera.zoom = ORTHO_BASE / radius on an orthographic camera,
     and the frozen resize() pairs that with a fixed half-height of 30. Both numbers
     were chosen for the 3D demo seen through the perspective camera; a flat section
     viewed through them sits at a fraction of the viewport. ORTHO_MARGIN is the
     breathing room around a fitted section: enough that the support symbols under the
     bottom face stay clear of the rulers drawn over the viewport's edges, with room
     to spare so nothing at the edge of the model is missed. */
  var ORTHO_BASE = 46;
  var ORTHO_HALF_HEIGHT = 30;
  var ORTHO_MARGIN = 1.3;

  /* How far the wheel may dolly, as multiples of the fitted view rather than as
     metres. The frozen pair (8, and 6x the demo frame's 116) is a floor above the
     home radius of anything smaller than a few metres, which left the wheel dead
     and the zoom readout stuck. 0.08 is that same 8 on the demo domain. */
  var MIN_RADIUS_FRACTION = 0.08;
  var MAX_RADIUS_FACTOR = 6;

  /* A 2D section is seen through the orthographic camera, whose near plane sits far
     behind the model, so nothing clips however close it gets -- and an imported deck
     crowds dozens of nodes into the last few centimetres beside a sheet pile, which
     12.5x of a 70 m section still showed as one smear. 0.0002 is 5000x: about a
     centimetre across the viewport on that section. 3D keeps the floor above, which
     keeps the perspective camera's near plane (0.5) out of the model. */
  var MIN_RADIUS_FRACTION_2D = 0.0002;

  function radiusLimits(frame, dim) {
    var home = (frame && frame.homeRadius) || ORTHO_HALF_HEIGHT;
    var fraction = (dim === undefined ? dimension : dim) === 2
      ? MIN_RADIUS_FRACTION_2D : MIN_RADIUS_FRACTION;
    return { min: home * fraction, max: home * MAX_RADIUS_FACTOR };
  }

  function applyRadiusLimits() {
    if (!orbit || !home) return;
    var limits = radiusLimits(home, dimension);
    orbit.minRadius = limits.min;
    orbit.maxRadius = limits.max;
    orbit.radius = Math.max(limits.min, Math.min(limits.max, orbit.radius));
  }

  /* The frustum half-height that fits a section at the home radius.

     Visible half-height is s / zoom, i.e. s * radius / ORTHO_BASE, so solving for a
     fit at frame.homeRadius gives a frustum that then dollies correctly with the
     wheel. Width is checked too: a tall, narrow viewport has to widen the frustum
     rather than clip the section's ends. */
  function orthoHalfHeight(frame, aspect) {
    if (!frame) return ORTHO_HALF_HEIGHT;
    // The section's own two axes: x across and y up.
    var span = [frame.size[0], frame.size[1]];
    var needed = Math.max(span[1] / 2, (span[0] / 2) / Math.max(aspect, 1e-4)) * ORTHO_MARGIN;
    return needed * ORTHO_BASE / frame.homeRadius;
  }

  /* Where the section sits along its normal, which is always z. Explicit when the
     project carries an offset; otherwise the middle of the domain's out-of-plane
     depth, which is where a section through a symmetric excavation belongs. */
  function sectionOffset(project) {
    if (project && typeof project.section_offset === 'number') return project.section_offset;
    var d = project && project.domain;
    if (!d) return 0;
    return (d.z0 + d.z1) / 2;
  }

  function cameraAngles(name, dim) {
    if (dim === 2) return { theta: SECTION_VIEW.theta, phi: SECTION_VIEW.phi };
    return VIEWS[name] || VIEWS.iso;
  }

  /* js/orbit.js mutates theta/phi directly on a left-drag (js/orbit.js:96-99) and
     has no locked mode. Rather than fork the frozen controller, the section angles
     are restored from its onChange, which fires after every drag step. Pan and
     dolly leave the angles alone, so both keep working in 2D. */
  function clampAngles(state, dim) {
    if (dim !== 2) return { theta: state.theta, phi: state.phi, changed: false };
    var v = cameraAngles(null, 2);
    return {
      theta: v.theta, phi: v.phi,
      changed: Math.abs(state.theta - v.theta) > 1e-9
            || Math.abs(state.phi - v.phi) > 1e-9
    };
  }

  /* Which plane the reference grid lies in, and where it sits along that plane's
     own normal. In 2D the grid *is* the section, so no view preset can move it: the
     x-y plane at z = 0, where `build._section` put the geometry.

     In 3D each preset backs the grid onto the far face of the model box: the front
     view gets the x-y plane at the near z, the side view the y-z plane at the far x,
     and the top view the x-z plane at the model's floor. */
  function gridReference(name, bbox, section) {
    if (section) return { plane: 'xy', offset: 0 };
    if (name === 'front') return { plane: 'xy', offset: bbox[2] };
    if (name === 'side') return { plane: 'yz', offset: bbox[3] };
    return { plane: 'xz', offset: bbox[1] };
  }

  /* `center` is the in-plane point the grid is drawn around -- the model in 3D, the
     camera's own centre in 2D, where the grid follows the view.

     THREE.GridHelper is built in the x-z plane, so the horizontal grid needs no
     rotation and the two vertical ones are stood up out of it. */
  function orientReferenceGrid(name, bbox, center) {
    if (!referenceGrid) return;
    var ref = gridReference(name, bbox, dimension === 2);
    var c = center || (ref.plane === 'xz' ? [frame.center[0], frame.center[2]]
                     : ref.plane === 'xy' ? [frame.center[0], frame.center[1]]
                                          : [frame.center[1], frame.center[2]]);
    if (!center) {
      // On the lattice the 2D grid and the rulers use, not wherever the model's middle is.
      var cell = gridCell(frame);
      c = [snapToCell(c[0], cell), snapToCell(c[1], cell)];
    }
    referenceGrid.rotation.set(0, 0, 0);
    if (ref.plane === 'xz') {
      referenceGrid.position.set(c[0], ref.offset, c[1]);
    } else if (ref.plane === 'xy') {
      referenceGrid.rotation.x = Math.PI / 2;
      referenceGrid.position.set(c[0], c[1], ref.offset - 0.02);
    } else {
      referenceGrid.rotation.z = Math.PI / 2;
      referenceGrid.position.set(ref.offset, c[0], c[1]);
    }
  }

  function setView(name) {
    activeView = VIEWS[name] ? name : 'iso';
    if (!orbit || !home) return;           // no WebGL: nothing to aim
    var v = cameraAngles(name, dimension);
    orientReferenceGrid(activeView, frameBBox());
    orbit.animateTo({ theta: v.theta, phi: v.phi, radius: home.homeRadius,
                      tx: home.center[0], ty: home.center[1], tz: targetZ() });
    needsRender = true;
  }

  /* In 2D the orbit target sits on the section plane -- z = 0, where the geometry
     is -- so panning slides along it instead of drifting the camera off to one side
     of the model. */
  function targetZ() {
    return dimension === 2 ? 0 : home.center[2];
  }

  function zoomFit() {
    if (!orbit || !home) return;
    orbit.animateTo({ tx: home.center[0], ty: home.center[1], tz: targetZ(),
                      radius: home.homeRadius });
    needsRender = true;
  }

  function dolly(dir) { if (orbit) orbit.dolly(dir); }

  /* Whether the camera is still easing to a view: a picture taken now shows it on the way. */
  function cameraMoving() {
    return !!orbit && orbit.tick();
  }

  /* ── Navigation mode: the toolbar's pan / rotate pair ───────────────────────

     js/orbit.js is frozen and has one rule for what a left-drag means
     (js/orbit.js:86): pan if the middle button or Shift is down, orbit otherwise.
     Rather than fork the controller, the toolbar's choice is expressed in that same
     vocabulary -- a mousedown listener registered *before* the controller's marks
     the event as shifted, and orbit.js then does the panning itself. One rule, one
     implementation, and middle-drag and Shift+drag keep working untouched. */
  var navMode = 'rotate';

  function setNavMode(mode) {
    navMode = mode === 'pan' ? 'pan' : 'rotate';
    return navMode;
  }

  function getNavMode() { return navMode; }

  /* There is nothing to orbit in a plane-strain section: js/orbit.js would move the
     angles and clampAngles() would put them straight back. Panning is the only
     navigation a locked camera has, so 2D uses it whatever the toolbar last said. */
  function effectiveNavMode(dim) {
    return (dim === undefined ? dimension : dim) === 2 ? 'pan' : navMode;
  }

  /* Returns whether this drag was converted. Event properties live on the prototype
     as getters, so an own property shadows them for the listeners that run next. */
  function forcePanIfNeeded(event, mode) {
    if (mode !== 'pan' || event.button !== 0 || event.shiftKey) return false;
    try {
      Object.defineProperty(event, 'shiftKey', { value: true, configurable: true });
    } catch (err) {
      return false;
    }
    return event.shiftKey === true;
  }

  function setProjection(persp) {
    if (!camPersp) return;
    cam = persp ? camPersp : camOrtho;
    resize();
    needsRender = true;
  }

  /* In 2D the camera is pinned square on to the x-y section plane and cannot be
     rotated off it, and the reference grid becomes that plane. */
  function setViewMode(mode) {
    dimension = mode === 'solid' ? 3 : 2;
    // A section drawn in perspective is not a section: parallel lines in the plane
    // have to stay parallel for anything measured off it to mean something.
    setProjection(dimension === 2 ? false : App.state.projection !== false);
    // 3D goes back to a grid the size of the model; 2D re-derives one from the camera
    // on the next tick.
    resetReferenceGrid();
    fillTriad();                   // the axes shown depend on the mode
    applyRadiusLimits();           // so does how close the wheel may get
    resize();                      // the frustum depends on the mode
    setView(activeView);
    needsRender = true;
  }

  function is2D() { return dimension === 2; }

  /* The view mode a loaded project is in, defaulting to the section the app opens on.
     There is one 2D view now -- the x-y section -- so the dimension decides it
     outright. */
  function viewModeOf(project) {
    return (project && project.dimension === 3) ? 'solid' : DEFAULT_VIEW_MODE;
  }

  function setGrid(on) {
    showGrid = on;
    if (!gridGroup) return;
    gridGroup.visible = on;
    boundsGroup.visible = on;
    needsRender = true;
  }

  /* ── Render loop ────────────────────────────────────────────── */
  function resize() {
    if (!host || !renderer) return;
    var w = host.clientWidth, h = host.clientHeight;
    if (w < 2 || h < 2) return;
    renderer.setSize(w, h, false);
    camPersp.aspect = w / h;
    camPersp.updateProjectionMatrix();
    var a = w / h;
    var s = dimension === 2 ? orthoHalfHeight(home, a) : ORTHO_HALF_HEIGHT;
    camOrtho.left = -s * a; camOrtho.right = s * a;
    camOrtho.top = s; camOrtho.bottom = -s;
    camOrtho.updateProjectionMatrix();
    needsRender = true;
  }

  function animate() {
    if (!renderer) return;                 // no context: nothing to drive
    requestAnimationFrame(animate);
    if (orbit.tick()) needsRender = true;
    if (!needsRender) return;
    needsRender = false;
    drawFrame();
  }

  function drawFrame() {
    orbit.apply(cam);
    syncGlyphs();                          // pixel-sized, so sized for this camera
    syncSectionGrid();                     // needs the camera the frame is drawn with
    syncRulers();                          // same: the visible rectangle is known here
    renderer.render(scene, cam);
    syncLabels();                          // over the frame just drawn, with its camera
    paintNodeFans();                       // likewise: the fans are in pixels

    if (triadRenderer) {
      triadCam.position.copy(cam.position).sub(orbit.target).normalize().multiplyScalar(4);
      triadCam.up.set(WORLD_UP[0], WORLD_UP[1], WORLD_UP[2]);
      triadCam.lookAt(0, 0, 0);
      triadRenderer.render(triadScene, triadCam);
    }

    App.setZoom(Math.round(home.homeRadius / orbit.radius * 100));
  }

  /* The view's two canvases as pictures, each {canvas, url} with url a PNG data URL, for
     a picture of the whole window (feedback-dialog.js). A WebGL canvas keeps its pixels
     only until the frame is on screen, so a frame is drawn now and read at once. */
  function canvasPictures() {
    if (!renderer || !scene || !cam) return [];
    drawFrame();
    return [canvas, triadRenderer ? triadCanvas : null].filter(Boolean).map(function (c) {
      try {
        return { canvas: c, url: c.toDataURL('image/png') };
      } catch (err) {
        return null;                       // a canvas that cannot be read: left as it is
      }
    }).filter(Boolean);
  }

  return {
    init: init, setMode: setMode, setVisible: setVisible, isVisible: isVisible,
    builtSections: sectionsBuilt,
    select: select, selectedKey: selectedKey, modelTabs: modelTabs,
    setView: setView, zoomFit: zoomFit, dolly: dolly, cameraMoving: cameraMoving,
    setProjection: setProjection, setGrid: setGrid, syncRulers: syncRulers,
    setViewMode: setViewMode, is2D: is2D,
    setNavMode: setNavMode, getNavMode: getNavMode,
    effectiveNavMode: effectiveNavMode, forcePanIfNeeded: forcePanIfNeeded,
    orthoHalfHeight: orthoHalfHeight, ORTHO_BASE: ORTHO_BASE,
    radiusLimits: radiusLimits, pickPlane: pickPlane, modelSpan: modelSpan,
    sectionGridSpec: sectionGridSpec, sectionGridNeedsRebuild: sectionGridNeedsRebuild,
    gridCell: gridCell, sectionGridCell: sectionGridCell,
    MAX_GRID_DIVISIONS: MAX_GRID_DIVISIONS,
    makeRenderer: makeRenderer, WEBGL_HELP: WEBGL_HELP,
    SOFTWARE_HELP: SOFTWARE_HELP,
    sectionOffset: sectionOffset, viewModeOf: viewModeOf,
    DEFAULT_VIEW_MODE: DEFAULT_VIEW_MODE, DEFAULT_DIMENSION: DEFAULT_DIMENSION,
    cameraAngles: cameraAngles, clampAngles: clampAngles, triadAxes: triadAxes,
    WORLD_UP: WORLD_UP,
    generateMesh: generateMesh, meshRefinements: meshRefinements,
    hasMesh: hasMesh, resize: resize,
    meshSettings: meshSettings, meshKey: currentMeshKey,
    rememberCalculatedMesh: rememberCalculatedMesh, calculatedMeshFits: calculatedMeshFits,
    setLabels: setLabels, labelsOn: labelsOn,
    refreshLabels: refreshLabels, syncLabels: syncLabels,
    projectToScreen: projectToScreen,
    showImportedMesh: showImportedMesh, clearImportedMesh: clearImportedMesh,
    clearMesh: clearMesh,
    syncPartColors: syncPartColors, coloredPartKeys: coloredPartKeys, partColor: partColor,
    boundsOf: boundsOf, growBBox: growBBox,
    nodeParts: nodeParts, nodePartsLoaded: nodePartsLoaded, markNodes: markNodes,
    showNode: showNode, importedNodes: importedNodes,
    clearNodeMark: clearNodeMark,
    hasImportedMesh: hasImportedMesh, removeImportedSection: removeImportedSection,
    importedEye: importedEye,
    setImportedGroupKeys: setImportedGroupKeys, importedLineOrder: importedLineOrder,
    frameImportedSection: frameImportedSection,
    // js/viewport.js rebuilds its soil boxes from App.LAYERS client-side. Here the soil
    // geometry is the server's, tessellated by /api/geometry, so there is nothing to
    // rebuild locally: a committed change reaches the scene through refresh() instead.
    // Kept because the frozen callers (js/app.js, js/command.js) call it
    // unconditionally, and refresh() would re-fetch the project and discard the
    // client-side edit they just made.
    rebuildSoil: function () {},
    refresh: refresh, gridReference: gridReference, computeModeGroups: computeModeGroups,
    computeFadedKeys: computeFadedKeys,
    structureOpacity: structureOpacity,
    lineSeams: lineSeams,
    soilKeysOf: soilKeysOf,
    computeGroupKeys: computeGroupKeys,
    loadGlyphSpec: loadGlyphSpec, loadGlyphGroup: loadGlyphGroup,
    waterLineSpec: waterLineSpec,
    conditionGlyphSpec: conditionGlyphSpec, conditionKeysOf: conditionKeysOf,
    alongPath: alongPath,
    soilFaceOutlines: soilFaceOutlines, forgetConditionEyes: forgetConditionEyes,
    applyStageVisibility: applyStageVisibility, stageGhosts: stageGhosts,
    normalLoadGlyphSpec: normalLoadGlyphSpec,
    getScene: function() { return scene; },
    pictureView: pictureView,
    canvasPictures: canvasPictures,
    getCamera: function() { return cam; },
    getCanvas: function() { return canvas; },
    // Ask for one frame. The loop is gated on `needsRender`, so anything that adds to
    // the scene from outside this module -- `App.ResultsView` draws a whole contoured
    // mesh into it -- otherwise changes nothing until the camera happens to move.
    requestRender: function () { needsRender = true; },
    getOrbit: function () { return orbit; }
  };
})();
