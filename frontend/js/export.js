/* ══════════════════════════════════════════════════════════════════
   export.js — File ▸ Export model…, writing a Kratos MultiPhysics deck.

   The server meshes and renders; this asks for it, then hands the browser the deck,
   its materials, and the partial ProjectParameters.json (solver_settings still empty
   until the project carries a solver choice). That is the whole module, and it is the
   app's first download path — nothing here ever fetched a file before, only uploaded
   one.

   Two deliberate differences from generating a mesh in the viewport:

   *   the export covers every meshable body, not the visible ones. Hiding a
       layer to see behind it must not quietly leave it out of the analysis;
       the mesh-settings dialog's body selection, being an explicit choice, is
       still honoured.
   *   it never reuses the mesh on screen. The gmsh worker keeps one model and
       clears it per request, so the only mesh an export can trust is the one
       the export itself made — which is also why it can take a while.
   ══════════════════════════════════════════════════════════════════ */

var App = window.App || {};

App.Export = (function () {

  var inFlight = false;
  // The file the user named for this export, if the browser offered to ask.
  var target = null;

  function log(kind, line) {
    if (App.Command && App.Command[kind]) App.Command[kind](line);
  }

  function integer(value) {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  /* The mesh settings the deck is built with: the project's own, plus its refinement
     boxes. It names no bodies (`volume_keys`), so the server meshes the whole model. */
  function meshRequest() {
    var project = App.PROJECT || {};
    var settings = Object.assign({}, project.mesh || {}, {
      /* The same rule the viewport meshes by (`App.Viewport.meshRefinements`), so the
         deck is built from the mesh the user is looking at rather than a flatter one. */
      refinements: App.Viewport.meshRefinements()
    });
    return settings;
  }

  /* A file name a person recognises: the project's, reduced to something every
     filesystem accepts. */
  function baseName(project) {
    var name = ((project && project.name) || 'model')
      .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return name || 'model';
  }

  function save(filename, text, mime) {
    return App.Download.write(target, filename, text, mime || 'text/plain');
  }

  /* The deck's files, named as they are inside the archive. More for a staged deck:
     its K0 stage reads a materials file of its own, as does a stage that makes a soil
     of another material. */
  function files(result, deckName) {
    var written = [{ name: deckName, text: result.mdpa }];
    if (result.materials) {
      written.push({ name: 'MaterialParameters.json', text: result.materials });
    }
    if (result.initial_materials) {
      written.push({ name: 'initial_materials.json', text: result.initial_materials });
    }
    /* And one for each stage made of other soils than the model as built
       (`Stage.soil_material`), under the name its parameters read it by. */
    Object.keys(result.stage_materials || {}).sort().forEach(function (name) {
      written.push({ name: name, text: result.stage_materials[name] });
    });
    if (result.project_parameters) {
      written.push({ name: 'ProjectParameters.json', text: result.project_parameters });
    }
    /* Python processes of the deck's own, which Kratos imports from the directory the
       deck runs in: what a carried stress is measured with, for a deck that carries a
       structure a stage makes of another material, or a prestressed anchor
       (core/kratos/carried_stress.py), the flow element switch, and the free variable
       (core/kratos/free_variable_process.py). */
    Object.keys(result.process_files || {}).sort().forEach(function (name) {
      written.push({ name: name, text: result.process_files[name] });
    });
    // Which unit system every number above is in. Kratos never reads it; opened again
    // as a deck case, it is what labels the results (core/results/catalog.py).
    if (result.unit_system) {
      written.push({ name: 'kratos_gui_units.json',
                     text: JSON.stringify({ unit_system: result.unit_system }) });
    }
    return written;
  }

  /* The UDSM libraries the soils use, as the deck's `udsm/` folder: their bytes, from
     the server (GET /api/udsm/files/<name>), by the path the deck's UDSM_NAME says. */
  function libraries(result) {
    var names = Object.keys(result.library_files || {}).sort();
    return Promise.all(names.map(function (name) {
      return App.Export.fetchLibrary(name.split('/').pop()).then(function (bytes) {
        return { name: name, text: bytes };
      });
    }));
  }

  function fetchLibrary(file) {
    return fetch('/api/udsm/files/' + encodeURIComponent(file)).then(function (response) {
      if (!response.ok) throw new Error('the UDSM library ' + file + ' cannot be read');
      return response.arrayBuffer();
    }).then(function (buffer) { return new Uint8Array(buffer); });
  }

  function run(done) {
    if (inFlight) {
      log('note', 'An export is already running.');
      return;
    }
    inFlight = true;

    var archive = baseName(App.PROJECT) + '.zip';
    // Asked for first, before anything is awaited: a browser only offers the save
    // window while the click that opened the menu still counts as a gesture, and the
    // mesh takes far too long for the answer to still be one. One window, so one
    // file -- which is why the deck is zipped rather than written loose.
    return App.Download.pickFile(archive, 'application/zip').then(function (handle) {
      if (handle === App.Download.CANCELLED) {
        inFlight = false;
        log('note', 'Export cancelled.');
        if (done) done();
        return;
      }
      target = handle;
      log('note', 'Meshing and writing the Kratos deck…');

      return App.Api.post('/api/export/mdpa', meshRequest()).then(function (result) {
        // The server's name for the deck, not this module's: ProjectParameters.json
        // already names the .mdpa in `model_import_settings.input_filename`, and a file
        // named anything else is an archive Kratos cannot run once it is unpacked.
        // Both rules agree today; only one of them is in the file.
        var deck = (result.deck_name || baseName(App.PROJECT)) + '.mdpa';
        // Through the module object, so a test can record what would be written
        // instead of making the browser save a file.
        return libraries(result).then(function (binary) {
          return App.Export.save(archive, App.Zip.create(files(result, deck).concat(binary)),
                                 'application/zip');
        }).then(function () {
          inFlight = false;
          target = null;
          (result.notes || []).concat(result.warnings || []).forEach(function (line) {
            log('note', line);
          });
          log('ok', 'Exported ' + archive + ': ' + integer(result.stats.elements)
                    + ' elements, ' + integer(result.stats.nodes) + ' nodes.');
          if (done) done(result);
          return result;
        });
      });
    }).catch(function (err) {
      inFlight = false;
      target = null;
      log('err', 'Export failed: ' + err.message);
      if (done) done();
    });
  }

  return { run: run, meshRequest: meshRequest, baseName: baseName, save: save,
           files: files, libraries: libraries, fetchLibrary: fetchLibrary };
})();
