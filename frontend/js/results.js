/* ══════════════════════════════════════════════════════════════════
   results.js — reaching what a calculation left behind.

   `calculate.js` prints a directory and forgets it. This is the other half: the run
   directories on the machine, listed, opened and downloaded from the command box,
   without anyone having to go and find a folder.

   ── The command line is the feature ──────────────────────────────────────

       results                 what is open
       results runs            every run on this machine, newest first
       results open <id|n>     make one current; a bare number indexes the last listing
       results stage <n|+|->   choose a construction stage, or step through them
       results fields          what this stage can show
       results field <name> [elements|nodes]   draw it
       results location elements|nodes   integration-point fields per element or nodal
       results arrows [on|off|<field>]   a vector as arrows over the shading
       results at <node id>    every field at one node
       results bands <n> | smooth | map <name> | deform <f|auto|off> [total|stage]
       results mesh [on|off]   the element outlines over the shading
       results loads [on|off]  the loads and the water level over the shading
       results zeroline [on|off]  the zero water pressure line, after a coupled stage
       results range auto | <min> <max>
       results csv             the field on screen, as a file
       results convergence     how the solver converged (convergence-plot.js)
       results log [save]      what Kratos wrote while it ran (calculation-log.js)
       results files | get <file> | zip     the run directory itself

   The Results menu and the Results explorer are two more ways in, and neither is a
   second implementation: both build the same strings and hand them to
   `handleCommand`. Anything they can do is therefore covered by this module's tests,
   and a new entry in either is a line of data rather than a line of logic.

   ── Why there is no DOM in here ──────────────────────────────────────────

   There is no Node on this machine, so the only JavaScript that gets executed
   automatically is what `frontend/tests/run_headless.py` can run under quickjs — and that
   has no `document`, no `window.location` and no `fetch`. Everything here is
   therefore parsing, formatting and decisions, reaching the outside world through
   three things a test replaces: `App.Api`, `App.Command`, and `App.Results.download`,
   which is called through the module object for exactly that reason.

   The one consequence to remember: nothing in this file may touch `document`. A
   feature that needs it belongs in `patches.js`, where the browser suite can reach it.

   ── Declining is part of the contract ────────────────────────────────────

   `handleCommand` returns `false` for anything that is not ours, and `patches.js`
   falls through to the next interpreter and finally to the frozen one. A module that
   answered everything would take `mesh`, `run` and `export` away from their owners
   without any of them noticing.
   ══════════════════════════════════════════════════════════════════ */

var App = window.App || {};

App.Results = (function () {

  var ROOT = '/api/results/runs';

  var listed = [];      // the last `results runs`, so `results open 2` means something
  var openRun = null;   // the full record of the run that is current, or null

  /* What is on screen. `mesh` and `catalogue` belong to the stage, `field` to the
     quantity, and `options` to how it is drawn -- which is why an option change
     redraws without going near the server, and a stage change keeps the field. */
  var view = {
    stage: null, mesh: null, catalogue: null, field: null, location: 'nodes',
    displacement: null, pressure: null, vectors: null
  };

  /* How a result is drawn until somebody says otherwise.

     Rainbow and banded rather than a smooth perceptual ramp: banded contours
     are what values get read off, and that is worth more here than the gradient being
     easier on the eye. 32 bands is fine enough to read as a contour and coarse enough
     that the steps mean something. All three are changeable per run, and `results map
     viridis` / `results smooth` are a keystroke away. The loads and the water level
     are drawn over the shading, so a result is read against where the load is and
     where the water stands.

     `zeroLine` is the zero water pressure line over a *mechanical* (coupled) stage,
     off until asked for: there the pore pressure is one result among many. After a
     flow stage the line is the point of the calculation -- where the phreatic surface
     ended up -- and is drawn whatever this says (`zeroLineShown`). */
  var DEFAULTS = { map: 'rainbow', bands: 32, deform: 0, deformBy: 'total',
                   reversed: false, mesh: false, loads: true, zeroLine: false,
                   min: null, max: null, location: 'elements', arrows: null };

  /* `deformBy` is what a deformed mesh is moved by: the `total` displacement -- the
     shape of the model at this stage -- or the `stage` displacement, what this stage
     alone moved (core/results/fields.py `DEFORM_SOURCES`). */

  /* `location` is where a field computed at the integration points -- a stress, the
     hydraulic head -- is drawn: per element, as the solver computed it, or averaged
     to the nodes for a smooth contour. One choice for all of them, kept across fields
     and stages, so switching from σxx to σyy does not switch back. A nodal field is
     drawn per node whatever it says.

     `arrows` is the vector drawn as arrows over the shading: null for none, or the
     name of a vector's magnitude (`flux`) to draw that one whatever is shaded -- the
     flux over the head, say. `results arrows on` picks one (`defaultVector`). */

  /* The field the zero pressure line is traced on: Kratos' WATER_PRESSURE, per node
     (core/results/fields.py). */
  var PRESSURE_FIELD = 'pw';

  /* The field to draw when a stage is opened and nothing has been asked for, most
     wanted first. Vertical stage displacement is what settles after an excavation
     step, so it is what gets looked at. By *name*, not by position: a stage that did
     not write DISPLACEMENT falls through to whatever it did write rather than to
     nothing. */
  var PREFERRED_FIELDS = ['duy', 'uy', 'u'];

  /* After a mechanical stage, the size of the total displacement, |u|, comes first:
     how far the model has moved, in every direction, is the first thing to read off
     a deformation calculation. */
  var MECHANICAL_FIELDS = ['u', 'duy', 'uy'];

  /* A fresh copy of the defaults. `min`/`max` null means "follow the field". A typed
     range is kept across a change of stage on purpose: a range that re-fits itself
     every stage makes every stage look identical, which is the opposite of what
     stepping through them is for. */
  function defaults() {
    var out = {};
    Object.keys(DEFAULTS).forEach(function (key) { out[key] = DEFAULTS[key]; });
    return out;
  }

  var options = defaults();

  function log(kind, line) {
    if (App.Command && App.Command[kind]) App.Command[kind](line);
  }

  function echo(text) {
    if (App.Command && App.Command.write) App.Command.write('echo', '> ' + text);
  }

  /* ── Formatting ───────────────────────────────────────────────────────── */

  /* Readable rather than exact. Nobody reading a run listing wants 6234567, and the
     one question the number answers -- is this run big -- is answered better by two
     significant figures than by seven. */
  function size(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  }

  /* The stamp the server sends is ISO-ish because that is what sorts; a person reads
     a space. Anything that is not the expected shape is passed through untouched --
     a run directory from a future version of the exporter is still worth listing. */
  function when(stamp) {
    var text = String(stamp || '');
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)
      ? text.replace('T', ' ') : text;
  }

  function pad(text, width) {
    var out = String(text);
    while (out.length < width) out += ' ';
    return out;
  }

  /* `nouns` for the words whose plural is not an added s, such as "series". */
  function plural(count, noun, nouns) {
    return count + ' ' + (count === 1 ? noun : (nouns || noun + 's'));
  }

  function runLine(run, index) {
    return ' ' + pad(index + 1, 3) + pad(run.deck, 26) + '  ' + when(run.started)
           + '   ' + pad(plural(run.results, 'stage'), 10)
           + pad(size(run.bytes), 10) + run.id;
  }

  /* ── Where a file is ──────────────────────────────────────────────────── */

  function base() {
    return (App.Api && App.Api.base) || '';
  }

  /* `encodeURIComponent`, not a raw join: a stage name comes from a stage name the
     user typed, so an output file can legitimately carry a space or an ampersand. The
     server takes the decoded name and refuses anything with a separator in it. */
  function fileUrl(runId, name) {
    return base() + ROOT + '/' + encodeURIComponent(runId)
           + '/files/' + encodeURIComponent(name);
  }

  function archiveUrl(runId) {
    return base() + ROOT + '/' + encodeURIComponent(runId) + '/archive';
  }

  /* The only thing here that needs a page, and so the only thing replaced in the
     headless suite. A link rather than a fetch-and-blob: the server already sends
     Content-Disposition, and pulling six megabytes into memory to hand them straight
     back would be the same bytes twice for no gain. */
  function download(url, name) {
    var link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  /* ── State ────────────────────────────────────────────────────────────── */

  function current() {
    return openRun ? openRun.id : null;
  }

  /* Drop everything: no run open, nothing on screen, every display option back to its
     default. What `patches.js` calls when a different project is opened, because a
     run's results belong to the document that produced them.

     It notifies, like every other change: the panel and the menu are drawn from this
     module's state, and without it they would go on offering the stages of a run that
     is no longer open. */
  function forget() {
    ticket += 1;
    listed = [];
    openRun = null;
    pending = Promise.resolve();
    view = { stage: null, mesh: null, catalogue: null, field: null,
             location: 'nodes', displacement: null, pressure: null,
             vectors: null };
    options = defaults();
    if (App.ResultsPlot) App.ResultsPlot.forget();
    changed();
  }

  function stage() { return view.stage; }
  function location() { return view.location; }
  function field() { return view.field; }

  /* Everything the Results panel draws itself from. One accessor rather than six, so
     the panel is a view of this module's state and not a second copy of it. */
  function state() {
    return {
      run: openRun && openRun.id,
      stages: stagesOf(),
      stage: view.stage,
      catalogue: view.catalogue,
      field: view.field,
      location: view.location,
      calculation: stageCalculation(),
      pressure: !!offered(PRESSURE_FIELD),
      // Where integration-point fields are drawn, and whether the field on screen is
      // one -- the only kind the choice applies to.
      integration: options.location,
      integrationField: !!(view.field && offered(view.field.field)
                           && offered(view.field.field).entry.locations.length > 1),
      vectors: vectorFields(),
      arrows: options.arrows,
      arrowsOf: arrowsSource(),
      // The factor the mesh on screen is deformed by, 0 when it is not: what an
      // automatic scale worked out, for the panel and the menu to say.
      deformScale: view.scale || 0,
      // Where and why the open run ended inside a stage, as one sentence, or null for a
      // run that finished (`endedIn`). The Results panel shows it above the controls.
      ended: openRun && openRun.failed_at
        ? endedIn(openRun.failed_at, openRun.stopped, openRun.stages) : null,
      // The warning over the model while the stage on screen is the one the run ended
      // in (`partialWarning`), or null.
      warning: shownStage() && shownStage().partial ? partialWarning(shownStage()) : null
    };
  }

  function shownStage() {
    return stagesOf().filter(function (s) { return s.index === view.stage; })[0] || null;
  }

  /* What a stage list says of the stage a run ended in and of the stages after it, by
     its `status` (core/results/catalog.py `stage_list`), or '' for any other stage. The
     same words as `kratos-cli results stages` (cli/commands/results.py `stage_state`). */
  var WHY = { stopped: 'stopped', not_converged: 'not converged' };

  function stageState(stage) {
    if (!stage) return '';
    if (stage.status === 'not_run') return 'not run';
    if (stage.status !== 'failed' && stage.status !== 'stopped') return '';
    return (WHY[stage.reason] || 'failed') + ', '
         + (stage.results ? 'not final' : 'no results');
  }

  /* Where and why a run ended inside a stage (`failed_at`, with its `reason`), and what
     of it can be read. Said the same way by `kratos-cli results show`
     (cli/commands/results.py `ended_in`). */
  function endedIn(failed, stopped, stages) {
    var index = failed.index;
    var where = 'stage ' + index + ' of ' + failed.of + ' (' + tidy(failed.name) + ')';
    var why = stopped || failed.reason === 'stopped' ? 'was stopped by the user in ' + where
            : failed.reason === 'not_converged'
              ? 'failed in ' + where + ': it did not converge'
              : 'failed in ' + where;
    var first = index - 1;
    var done = first < 1 ? ''
             : first === 1 ? ' Stage 1 is complete.'
             : first === 2 ? ' Stages 1 and 2 are complete.'
             : ' Stages 1 to ' + first + ' are complete.';
    var row = (stages || []).filter(function (s) { return s.index === index; })[0];
    var own = row && row.results
      ? ' Stage ' + index + ' shows the last results Kratos wrote, which are not final.'
      : ' Stage ' + index + ' wrote no results: Kratos saves results only after a step '
        + 'converges.';
    return 'The calculation ' + why + '.' + done + own;
  }

  /* The warning over a stage a run ended in, while its results are on screen: they are
     the last step Kratos wrote, not the stage's final result. Said the same way by
     `kratos-cli results field` (cli/commands/results.py `partial_warning`). */
  function partialWarning(stage) {
    var what = stage.reason === 'stopped' ? 'was stopped by the user'
             : stage.reason === 'not_converged' ? 'did not converge' : 'failed';
    var known = typeof stage.last_time === 'number' && typeof stage.end_time === 'number';
    var when = known ? ' (time ' + shortNumber(stage.last_time) + '; the stage ends at '
                       + shortNumber(stage.end_time) + ')' : '';
    return 'Stage ' + stage.index + ' (' + stage.stage + ') ' + what + '. These are the '
         + 'last results Kratos wrote' + when + ', not the final results of this stage.';
  }

  /* A time as Python's `:g` writes it: six significant digits, no trailing zeros. */
  function shortNumber(value) {
    return String(Number(value.toPrecision(6)));
  }

  /* "flow", "mechanical", or null, for the stage on screen: what the run's deck says
     it solved (core/results/catalog.py `_calculations_from_deck`). */
  function stageCalculation() {
    var found = stagesOf().filter(function (s) { return s.index === view.stage; })[0];
    return (found && found.calculation) || null;
  }

  /* Whether the zero water pressure line is on screen: always after a flow stage, after
     any other only when `results zeroline on` asked for it -- and only when the stage
     wrote a water pressure to trace it on. */
  function zeroLineShown() {
    if (!view.stage || !offered(PRESSURE_FIELD)) return false;
    return stageCalculation() === 'flow' || !!options.zeroLine;
  }

  /* The phreatic lines the stage on screen has on, as polylines [[x, y], ...]: where the
     zero pressure line goes on outside the soil (`ResultsRender.outside`). A section
     only, and only for a run of the open project (`projectStage`) -- another project's
     water says nothing about this result. The conditions are the ones
     `App.SurfaceWater` puts water on the ground with, for the same stage. */
  function phreaticLines() {
    var project = App.PROJECT;
    if (!project || project.dimension !== 2 || !App.SurfaceWater
        || !App.SurfaceWater.waters) return [];
    var shown = projectStage(project);
    if (!shown) return [];
    var hidden = {};
    if (App.Stages && App.Stages.hiddenKeys) {
      App.Stages.hiddenKeys(project, shown.stage, 'staged')
        .forEach(function (key) { hidden[key] = true; });
    }
    // The stage's own phreatic line (`Stage.phreatic_line`) and the values it gives the
    // lines, as Calculation settings draws them: every other water line on is a head line.
    var water = App.Stages && App.Stages.waterView
      ? App.Stages.waterView(project, shown.stage) : project;
    return App.SurfaceWater.waters(water, hidden).map(function (record) {
      return record.x_coordinates.map(function (x, k) {
        return [x, record.y_coordinates[k]];
      });
    });
  }

  /* What the viewport implements. Replaced wholesale in the headless suite, which is
     why it is reached through the module object: everything that decides *what* is
     drawn is testable here, and only the three.js that draws it is not. */
  function draw(payload) {
    if (App.ResultsView && App.ResultsView.draw) App.ResultsView.draw(payload);
  }

  /* Everything the viewport needs, in one object, with the range resolved.

     Synchronous on purpose: every display option redraws through here, and a redraw
     that awaited something would make stepping the band count feel like the network.
     The one thing it may have to fetch -- the displacement vectors a deformed mesh
     needs -- is fetched by `withDisplacement` *before* this is called, and cached per
     stage, so by the time anything gets here everything is in hand. */
  function present() {
    if (!view.mesh || !view.field) return;
    var displacement = view.displacement && view.displacement.stage === view.stage
      && view.displacement.of === options.deformBy ? view.displacement : null;
    var pressure = zeroLineShown() && view.pressure && view.pressure.stage === view.stage
      ? view.pressure.field : null;
    var source = arrowsSource();
    var vectors = source && view.vectors && view.vectors.stage === view.stage
      && view.vectors.name === source ? view.vectors.answer : null;
    var range = {
      min: options.min === null ? view.field.min : options.min,
      max: options.max === null ? view.field.max : options.max
    };
    // The panel names the scale it is drawn at; an automatic one is only known now,
    // with the displacement in hand, so the panel hears again when it moved.
    var scale = App.ResultsRender
      ? App.ResultsRender.deformScale(options.deform, displacement, view.mesh.bbox) : 0;
    var rescaled = scale !== (view.scale || 0);
    view.scale = scale;
    App.Results.draw({
      run: openRun && openRun.id,
      stage: view.stage,
      mesh: view.mesh,
      field: view.field,
      displacement: displacement,
      pressure: pressure,
      phreatic: pressure ? phreaticLines() : [],
      vectors: vectors,
      options: {
        map: options.map, bands: options.bands, deform: options.deform,
        reversed: options.reversed, mesh: options.mesh,
        min: range.min, max: range.max
      }
    });
    if (rescaled) changed();
  }

  /* The displacement vectors for the open stage -- the total or the stage's own, as
     `deformBy` says -- fetched once and kept.

     Only when something actually wants them: an undeformed contour is the common case
     and there is no reason to pull 4 000 vectors for it. */
  function withDisplacement() {
    if (!options.deform || !openRun || !view.stage) return Promise.resolve();
    var of = options.deformBy === 'stage' ? 'stage' : 'total';
    if (view.displacement && view.displacement.stage === view.stage
        && view.displacement.of === of) {
      return Promise.resolve();
    }
    // Tagged with the stage and kind it was asked *for*, and kept only if those are
    // still the ones shown: by the time it arrives the user may have stepped on.
    var run = openRun, stage = view.stage;
    function keep(answer) {
      if (openRun === run && view.stage === stage && options.deformBy === of) {
        view.displacement = answer;
      }
    }
    var path = ROOT + '/' + encodeURIComponent(run.id)
             + '/stages/' + stage + '/displacement?of=' + of;
    return App.Api.get(path).then(function (answer) {
      answer.stage = stage;
      answer.of = of;
      keep(answer);
    }).catch(function () {
      // A stage with no displacement in it is not an error; it just cannot be
      // deformed, and `results-view` treats an empty one as a factor of zero.
      keep({ stage: stage, of: of, ids: [], values: [] });
    });
  }

  /* The water pressure per node the zero pressure line is traced on, fetched once per
     stage and kept -- and not fetched at all when the line is not wanted. The field on
     screen is used as it is when it is that very field. */
  function withPressure() {
    if (!zeroLineShown() || !openRun) return Promise.resolve();
    if (view.pressure && view.pressure.stage === view.stage) return Promise.resolve();
    var run = openRun, stage = view.stage;
    function keep(field) {
      if (openRun === run && view.stage === stage) {
        view.pressure = { stage: stage, field: field };
      }
    }
    if (view.field && view.field.field === PRESSURE_FIELD && view.location === 'nodes') {
      keep(view.field);
      return Promise.resolve();
    }
    var path = ROOT + '/' + encodeURIComponent(run.id) + '/stages/' + stage
             + '/field/' + PRESSURE_FIELD + '?location=nodes';
    return App.Api.get(path).then(keep).catch(function () {
      // No line rather than an error: the contour itself is still worth showing.
      keep(null);
    });
  }

  /* The vectors the arrows are drawn with, fetched once per stage and vector, and not
     at all while no arrows are wanted. */
  function withVectors() {
    var name = arrowsSource();
    if (!name || !openRun || !view.stage) return Promise.resolve();
    if (view.vectors && view.vectors.stage === view.stage && view.vectors.name === name) {
      return Promise.resolve();
    }
    var run = openRun, stage = view.stage;
    function keep(answer) {
      if (openRun === run && view.stage === stage) {
        view.vectors = { stage: stage, name: name, answer: answer };
      }
    }
    var path = ROOT + '/' + encodeURIComponent(run.id) + '/stages/' + stage
             + '/vectors/' + encodeURIComponent(name);
    return App.Api.get(path).then(keep).catch(function () {
      // No arrows rather than an error: the contour is still worth showing.
      keep(null);
    });
  }

  /* Fetch what is missing, then draw. Everything that changes the picture goes
     through this rather than calling `present` directly. */
  function redraw() {
    return Promise.all([withDisplacement(), withPressure(), withVectors()]).then(present);
  }

  /* The run that just finished, adopted and *read*.

     `POST /api/calculate` names the run but does not describe it, so this reads it as
     well. The id alone is not enough and was the bug: a run recorded by name only is
     "open" with no stages in it, which draws an empty stage list, reports every field
     as absent, and can only be recovered by typing `results open <the id already on
     screen>`. Pressing Calculate has to leave something that can be looked at.

     The id is set synchronously so `current()` is right immediately; the reading is a
     promise, and `ready()` is how a caller waits for it.

     `directory` is the fallback for a server too old to send `run`, split on both
     separators because the two platforms spell it differently and the browser cannot
     tell which wrote it. */
  function remember(result) {
    var id = result && (result.run || tail(result.directory));
    if (!id) return Promise.resolve();
    openRun = { id: id };
    changed();
    pending = openById(id, true);
    return pending;
  }

  /* ── Telling the panel ────────────────────────────────────────────────── */

  var listeners = [];
  var pending = Promise.resolve();

  /* Which request is the latest. Opening a run, choosing a stage and choosing a field
     each take a new ticket; a reply that comes back holding an older one is for
     something the user has already moved on from, and is dropped. Without it, two
     quick `results stage +` left the slower reply on screen labelled as the newer. */
  var ticket = 0;

  /* Subscribe to "something on screen changed". The Results panel is DOM and lives in
     `patches.js`, so it cannot be updated from here directly -- and it must not keep
     its own copy of this state, or the two drift. It redraws itself from `state()`
     whenever this fires. */
  function onChange(listener) {
    if (typeof listener === 'function') listeners.push(listener);
  }

  function changed() {
    listeners.forEach(function (listener) {
      try { listener(); } catch (error) { /* a broken panel must not stop the model */ }
    });
  }

  /* Whatever asynchronous work is outstanding. For tests, and for a caller that wants
     to act once the run it just started is readable. */
  function ready() {
    return pending;
  }

  function tail(path) {
    if (!path) return null;
    var parts = String(path).split(/[\\/]/).filter(function (p) { return p; });
    return parts.length ? parts[parts.length - 1] : null;
  }

  /* ── The verbs ────────────────────────────────────────────────────────── */

  var USAGE = [
    'results runs            every run on this machine, newest first',
    'results open <id|n>     open one; a bare number indexes the last listing',
    'results stage <n|name>  choose a construction stage; + and - step through them',
    'results fields          what this stage can show',
    'results field <name> [elements|nodes]   draw it, e.g. `results field p`',
    'results location elements|nodes   integration-point fields (stresses, head) per',
    '                        element, or averaged to the nodes',
    'results arrows [on|off|<field>]   a vector as arrows over the shading,',
    '                        e.g. `results arrows flux`',
    'results at <node id>    every field at one node',
    'results deform <f|auto|off> [total|stage]   the mesh deformed by the total or by',
    '                        this stage\'s own displacement, e.g. `results deform stage 50`',
    'results bands <n> / smooth / range auto|<min> <max>',
    'results map <name>      rainbow, turbo, viridis, plasma, inferno, diverging,',
    '                        spectral, blues or greyscale',
    'results reverse         flip the colour ramp end for end',
    'results mesh [on|off]   draw the element outlines over the shading',
    'results loads [on|off]  draw the loads and the water level over the shading',
    'results zeroline [on|off]   the zero water pressure line over a coupled stage',
    '                        (always drawn after a flow stage)',
    'results csv            the field on screen, as a file',
    'results plot [member] [quantity]   M, Q, N, ux, tn, ts along the wall, per stage;',
    '                        `results plot members` lists them, `plot csv`/`svg` saves',
    'results convergence     how the solver converged, iteration by iteration;',
    '                        `convergence csv`/`svg`/`png`/`pdf` saves it',
    'results log [save]      what Kratos wrote while it ran; `log save` saves it',
    'results files / get <file> / zip     the run directory itself'
  ];

  function usage() {
    USAGE.forEach(function (line) { log('note', '  ' + line); });
  }

  function listRuns() {
    return App.Api.get(ROOT).then(function (answer) {
      listed = answer.runs || [];
      if (!listed.length) {
        log('note', 'No runs yet in ' + answer.root
                    + ' — press Calculate (F9) and one will appear there.');
        return listed;
      }
      log('ok', plural(listed.length, 'run') + ' in ' + answer.root + ':');
      listed.forEach(function (run, index) { log('note', runLine(run, index)); });
      log('note', 'Open one with `results open <number>`.');
      return listed;
    }).catch(fail);
  }

  /* An id, or a position in the last listing. The number is the convenience -- nobody
     is going to retype `Staged_excavation_2026-09-22_00-49` -- and it is resolved
     here rather than sent, so the server has one kind of id and not two. */
  function resolve(token) {
    if (!/^\d+$/.test(token)) return token;
    var position = parseInt(token, 10);
    if (!listed.length) {
      log('err', 'Nothing has been listed yet, so there is no run ' + position
                 + '. Run `results runs` first, or give the run id.');
      return null;
    }
    if (position < 1 || position > listed.length) {
      log('err', 'There is no run ' + position + ' — the listing has '
                 + plural(listed.length, 'run') + '.');
      return null;
    }
    return listed[position - 1].id;
  }

  function openById(token, quiet) {
    if (!token) {
      log('err', 'Usage: results open <run id, or a number from `results runs`>');
      return Promise.resolve();
    }
    var id = resolve(token);
    if (!id) return Promise.resolve();

    var mine = ++ticket;
    return App.Api.get(ROOT + '/' + encodeURIComponent(id)).then(function (run) {
      if (mine !== ticket) return run;
      // Only now: a failed open must leave whatever was open still open, because the
      // alternative is losing a run you had in front of you to a typo.
      openRun = run;
      view = { stage: null, mesh: null, catalogue: null, field: null,
               location: 'nodes', displacement: null, pressure: null,
               vectors: null };
      if (!quiet) report(run);
      else log('ok', run.id + ' is open — ' + plural(run.stages.length, 'stage')
                     + '. Results mode shows it; `results fields` lists what it has.');
      // Where the run ended, in red, also after a stop: what is on screen is not the
      // whole sequence, and the user has to see that.
      if (quiet && run.failed_at) {
        log('err', endedIn(run.failed_at, run.stopped, run.stages));
      }
      changed();
      // Straight to the end of the construction sequence, which is what someone
      // opening a run is nearly always after. Quietly -- `report` has just said what
      // the run is, and a second paragraph about the stage would bury it.
      var last = lastReadable();
      return last === null ? run : useStage(last, true).then(function () { return run; });
    }).catch(fail);
  }

  function report(run) {
    log('ok', run.id + ' — ' + run.deck + ', ' + when(run.started) + ', '
              + plural(run.stages.length, 'stage') + ', ' + plural(run.files.length, 'file')
              + ', ' + size(run.bytes) + '.');
    run.stages.forEach(function (stage) {
      var series = stage.results && !stage.partial ? stage.json.length : 0;
      log('note', '  ' + pad(stage.index, 4) + pad(stage.stage, 30)
                  + (stageState(stage) || (stage.results ? 'results' : 'no results'))
                  + (series ? '  +' + plural(series, 'series', 'series') : ''));
    });
    if (run.failed_at) {
      log('err', endedIn(run.failed_at, run.stopped, run.stages));
    } else if (!run.complete) {
      log('note', 'Not every stage wrote results, and the log does not say why — '
                  + (run.log ? 'see ' + run.log + ' in the run directory.'
                             : 'there is no log in the run directory.'));
    }
  }

  /* ── The project behind the run ──────────────────────────────────────── */

  /* Whether the open run was calculated from `project`, and which of the project's
     stages the stage on screen is. The Results view draws the project's loads and
     water level over the contour, and they only belong there for a run of this
     project: the deck is named after the project (core/kratos/writer.py `deck_name`)
     and each Kratos stage after its place and name (core/kratos/parameters.py
     `stage_name`), so both have to agree.

     `{stage: id}`, with `stage` null for a project with no stages (everything is on
     in the stage the deck makes for it), or null when the run is not of this
     project or no stage is on screen. */
  function projectStage(project) {
    if (!project || !openRun || !openRun.stages || view.stage === null) return null;
    if (openRun.deck !== deckName(project)) return null;
    if (!(project.stages || []).length) return { stage: null };
    var own = App.Stages && App.Stages.order(project);
    if (!own) return null;
    var run = openRun.stages;
    if (run.length !== own.length) return null;
    for (var i = 0; i < own.length; i++) {
      if (run[i].name !== kratosStageName(i, own[i].name)) return null;
    }
    return { stage: own[view.stage - 1] ? own[view.stage - 1].id : null };
  }

  function deckName(project) {
    return String(project.name || '').replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'model';
  }

  function kratosStageName(index, label) {
    var cleaned = String(label || '').replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/_+/g, '_').replace(/^_+|_+$/g, '');
    return (index + 1) + '_' + (cleaned || 'Stage');
  }

  /* `1_First_excavation` back to `First excavation`, the same way the server does it
     for a stage row. Applied to `failed_at.name`, which is the raw stage name. */
  function tidy(name) {
    return String(name || '').replace(/^\d+_/, '').replace(/_/g, ' ');
  }

  function needRun(verb) {
    if (openRun && openRun.files) return true;
    if (openRun) {
      log('err', 'The open run has not been read yet — `results open ' + openRun.id
                 + '` to read it.');
      return false;
    }
    log('err', 'No run is open. `results runs` lists them, `results open <n>` opens one.');
    return false;
  }

  function listFiles() {
    if (!needRun()) return Promise.resolve();
    log('ok', plural(openRun.files.length, 'file') + ' in ' + openRun.id + ':');
    openRun.files.forEach(function (entry) {
      log('note', '  ' + pad(entry.name, 52) + size(entry.bytes));
    });
    log('note', 'Download one with `results get <name>`, or all of them with `results zip`.');
    return Promise.resolve();
  }

  function getFile(name) {
    if (!name) {
      log('err', 'Usage: results get <file name, as `results files` lists it>');
      return Promise.resolve();
    }
    if (!needRun()) return Promise.resolve();
    var known = openRun.files.some(function (entry) { return entry.name === name; });
    if (!known) {
      log('err', openRun.id + ' has no file called "' + name
                 + '". `results files` lists what it does have.');
      return Promise.resolve();
    }
    return saveFrom(fileUrl(openRun.id, name), name, 'application/octet-stream').then(function (saved) {
      if (saved) log('ok', 'Downloading ' + name + '.');
    }).catch(fail);
  }

  /* The save window first, while the click still counts (download.js). With no window, a
     link: the bytes are not pulled through memory just to be handed back. */
  function saveFrom(url, name, mime) {
    return App.Download.pickFile(name, mime).then(function (target) {
      if (target === App.Download.CANCELLED) {
        log('note', name + ' not saved.');
        return false;
      }
      if (!target) {
        App.Results.download(url, name);
        return true;
      }
      return fetch(url).then(function (response) {
        if (!response.ok) throw new Error('The server did not send ' + name + '.');
        return response.blob();
      }).then(function (blob) {
        return App.Download.write(target, name, blob, mime);
      }).then(function () { return true; });
    });
  }

  function getArchive() {
    if (!needRun()) return Promise.resolve();
    var name = openRun.id + '.zip';
    var described = name + ' — ' + plural(openRun.files.length, 'file')
                  + ', ' + size(openRun.bytes) + ' before compression.';
    return saveFrom(archiveUrl(openRun.id), name, 'application/zip').then(function (saved) {
      if (saved) log('ok', 'Downloading ' + described);
    }).catch(fail);
  }

  /* ── Choosing a stage ─────────────────────────────────────────────────── */

  function stagesOf() {
    return (openRun && openRun.stages) || [];
  }

  /* The last stage that wrote results: the end of the construction sequence, which is
     what someone opening a run almost always wants to see first. */
  function lastReadable() {
    var readable = stagesOf().filter(function (s) { return s.results; });
    return readable.length ? readable[readable.length - 1].index : null;
  }

  /* A number, or any part of a stage name. The name match is deliberately loose --
     `results stage first excavation` for `2_First_excavation` -- because the stage
     name is a mangling of something the user typed and nobody will retype the
     mangling. */
  function findStage(token) {
    var stages = stagesOf();
    if (/^\d+$/.test(token)) {
      var index = parseInt(token, 10);
      return stages.filter(function (s) { return s.index === index; })[0] || null;
    }
    var wanted = token.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return stages.filter(function (s) {
      return (s.stage || '').toLowerCase().indexOf(wanted) !== -1
          || (s.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').indexOf(wanted) !== -1;
    })[0] || null;
  }

  /* Load a stage's mesh and field menu, and put back whatever field was on screen.

     Keeping the field is the point of the whole mode: stepping through the stages on
     one quantity is the thing it is for, and retyping the field at every step would
     make that unusable. */
  function useStage(index, quiet) {
    var base = ROOT + '/' + encodeURIComponent(openRun.id) + '/stages/' + index;
    var wanted = view.field && view.field.field;
    var mine = ++ticket;
    return Promise.all([App.Api.get(base + '/mesh'),
                        App.Api.get(base + '/fields')]).then(function (both) {
      if (mine !== ticket) return;
      view.stage = index;
      view.displacement = null;
      view.pressure = null;
      view.vectors = null;
      view.mesh = both[0];
      view.catalogue = both[1];
      view.field = null;
      if (!quiet) log('ok', 'Stage ' + index + ' — ' + stageName(index) + ': '
                            + plural(both[0].sections.length, 'part') + ' drawn.');
      var shown = shownStage();
      if (!quiet && shown && shown.partial) log('err', 'Warning: ' + partialWarning(shown));
      changed();
      if (wanted && offered(wanted)) return useField(wanted, view.location, true);
      if (wanted) log('note', '"' + wanted + '" is not available in this stage.');

      /* Nothing chosen yet: draw something rather than nothing. An empty viewport in
         Results mode is indistinguishable from a broken one, and "open a run, see a
         result" is the whole point of the mode. */
      var preferred = defaultField();
      if (preferred) return useField(preferred, null, true);
      return redraw();
    }).catch(fail);
  }

  function stageName(index) {
    var found = stagesOf().filter(function (s) { return s.index === index; })[0];
    return found ? found.stage : String(index);
  }

  /* One readable stage forwards or backwards. Stages that wrote nothing are stepped
     over rather than landed on: a run that died partway leaves gaps, and stopping on
     one would put the viewer on a stage it cannot draw. */
  function step(direction) {
    var readable = stagesOf().filter(function (s) { return s.results; });
    if (!readable.length) return null;
    var at = readable.map(function (s) { return s.index; }).indexOf(view.stage);
    if (at < 0) return readable[direction > 0 ? 0 : readable.length - 1];
    var next = at + direction;
    if (next < 0) {
      log('note', 'Already at the first stage with results.');
      return null;
    }
    if (next >= readable.length) {
      log('note', 'Already at the last stage with results.');
      return null;
    }
    return readable[next];
  }

  function chooseStage(token) {
    if (!openRun) {
      log('err', 'No run is open. `results runs` lists them.');
      return Promise.resolve();
    }
    if (!token) {
      listStages();
      return Promise.resolve();
    }
    // `+` and `-` are what the Results menu's Next/Previous run, and what makes
    // walking the construction sequence one keystroke rather than one number.
    if (token === '+' || token === 'next' || token === '-' || token === 'previous') {
      var stepped = step(token === '+' || token === 'next' ? 1 : -1);
      return stepped ? useStage(stepped.index) : Promise.resolve();
    }
    var found = findStage(token);
    if (!found) {
      log('err', 'No stage matches "' + token + '" in ' + openRun.id + '.');
      listStages();
      return Promise.resolve();
    }
    if (!found.results) {
      log('err', 'Stage ' + found.index + ' ("' + found.stage + '") '
                 + (found.status === 'failed'
                    ? 'failed before it wrote any result.'
                    : found.status === 'stopped'
                    ? 'was stopped before it wrote any result.'
                    : found.status === 'not_run'
                    ? 'did not run: the calculation ended in an earlier stage.'
                    : 'wrote no results — the run stopped before it.'));
      return Promise.resolve();
    }
    return useStage(found.index);
  }

  function listStages() {
    stagesOf().forEach(function (s) {
      log('note', '  ' + pad(s.index, 4) + pad(s.stage, 30)
                  + (s.results ? '' : stageState(s) || 'no results')
                  + (s.index === view.stage ? '   ← shown' : ''));
    });
  }

  /* ── Choosing a field ─────────────────────────────────────────────────── */

  function entries() {
    var all = [];
    ((view.catalogue && view.catalogue.groups) || []).forEach(function (group) {
      group.fields.forEach(function (entry) {
        all.push({ group: group.name, entry: entry });
      });
    });
    return all;
  }

  /* The most wanted field this stage actually has, or its first if it has none of
     them. `null` only when the stage offers nothing at all. */
  function defaultField() {
    var preferred = stageCalculation() === 'mechanical' ? MECHANICAL_FIELDS
                                                        : PREFERRED_FIELDS;
    for (var i = 0; i < preferred.length; i++) {
      if (offered(preferred[i])) return preferred[i];
    }
    var first = entries()[0];
    return first ? first.entry.name : null;
  }

  function offered(name) {
    return entries().filter(function (row) { return row.entry.name === name; })[0];
  }

  function listFields() {
    if (!view.catalogue) {
      log('err', 'No stage is open. `results stage <n>` chooses one.');
      return Promise.resolve();
    }
    log('ok', 'Stage ' + view.stage + ' — ' + stageName(view.stage) + ' offers:');
    view.catalogue.groups.forEach(function (group) {
      log('note', '  ' + group.name);
      group.fields.forEach(function (entry) {
        log('note', '    ' + pad(entry.name, 10) + pad(entry.label, 24)
                    + pad(entry.unit, 6) + entry.locations.join('/'));
      });
    });
    log('note', 'Draw one with `results field <name>`.');
    return Promise.resolve();
  }

  function useField(name, where, quiet) {
    var row = offered(name);
    if (!row) {
      // Refused here rather than by the server: the catalogue already said what this
      // stage has, so there is no reason to spend a round trip learning it again.
      log('err', '"' + name + '" is not available in stage ' + view.stage
                 + '. `results fields` lists what is.');
      return Promise.resolve();
    }
    var locations = row.entry.locations;
    var at = where || (locations.indexOf(options.location) !== -1
                       ? options.location : locations[0]);
    if (locations.indexOf(at) === -1) {
      log('err', '"' + name + '" can only be shown per '
                 + locations.join(' or ') + '.');
      return Promise.resolve();
    }
    // A location typed for an integration-point field is the choice for all of them.
    if (where && locations.length > 1) options.location = where;
    var path = ROOT + '/' + encodeURIComponent(openRun.id) + '/stages/' + view.stage
             + '/field/' + encodeURIComponent(name) + '?location=' + at;
    var mine = ++ticket;
    return App.Api.get(path).then(function (field) {
      if (mine !== ticket) return field;
      view.field = field;
      view.location = at;
      changed();
      if (!quiet) {
        log('ok', field.label + ' (' + field.unit + '), stage ' + view.stage + ': '
                  + App.ResultsRender.format(field.min) + ' to '
                  + App.ResultsRender.format(field.max)
                  + ' over ' + plural(field.ids.length, at === 'nodes' ? 'node' : 'element')
                  + (locations.length > 1
                     ? (at === 'nodes' ? ', averaged to the nodes' : ', per element')
                     : '')
                  + '.');
        if (field.totals) log('note', totalsLine(field));
      }
      return redraw().then(function () { return field; });
    }).catch(fail);
  }

  /* The sums the server adds for a field whose total means something
     (core/results/fields.py `Definition.summed`): for the nodal water flow rate, the
     water the model lets out and takes in, and the difference -- zero in a steady
     state, the water the pores stored (negative) or gave up in a transient one. */
  function totalsLine(field) {
    var t = field.totals, f = App.ResultsRender.format, unit = ' ' + field.unit;
    if (field.field === 'flow_rate') {
      return '  Out ' + f(t.positive) + unit + ', in ' + f(-t.negative) + unit
           + ', out − in ' + f(t.net) + unit + '.';
    }
    return '  Sum ' + f(t.net) + unit + ' (positive ' + f(t.positive) + ', negative '
         + f(t.negative) + ').';
  }

  /* `results location elements|nodes`: where integration-point fields are drawn. */
  function setLocation(token) {
    var where = { element: 'elements', elements: 'elements', node: 'nodes',
                  nodes: 'nodes' }[(token || '').toLowerCase()];
    if (!where) {
      log('err', 'Usage: results location elements | nodes — per element, as the '
                 + 'solver computed it, or averaged to the nodes.');
      return Promise.resolve();
    }
    options.location = where;
    var row = view.field && offered(view.field.field);
    if (row && row.entry.locations.length > 1) return useField(view.field.field, where);
    log('note', 'Integration-point fields will be drawn '
                + (where === 'nodes' ? 'averaged to the nodes.' : 'per element.')
                + (row ? ' ' + row.entry.label + ' has values per node only.' : ''));
    changed();
    return Promise.resolve();
  }

  /* The vector fields this stage has, one per vector: `{name, label, unit}` of each
     magnitude, in menu order. What `results arrows <name>` takes. */
  function vectorFields() {
    var seen = {}, out = [];
    entries().forEach(function (row) {
      var name = row.entry.vector;
      if (!name || seen[name]) return;
      seen[name] = true;
      var whole = offered(name);
      out.push({ name: name, label: whole ? whole.entry.label : name,
                 unit: row.entry.unit, group: row.group });
    });
    return out;
  }

  /* The vector the arrows draw now, or null: what `options.arrows` asks for, if this
     stage has it. */
  function arrowsSource() {
    if (!options.arrows) return null;
    var wanted = offered(options.arrows);
    return wanted && wanted.entry.vector ? wanted.entry.vector : null;
  }

  /* The vector `results arrows on` draws: the one the field on screen is part of, or
     else the stage's first. Null when the stage wrote no vectors. */
  function defaultVector() {
    var row = view.field && offered(view.field.field);
    if (row && row.entry.vector) return row.entry.vector;
    return (vectorFields()[0] || {}).name || null;
  }

  /* `results arrows [on|off|<field>]`. */
  function setArrows(token) {
    var word = (token || '').toLowerCase();
    var on = word === 'on' || word === 'field' || word === 'yes'
             || (word === '' && !options.arrows);
    if (word === '' && options.arrows) options.arrows = null;
    else if (word === 'off' || word === 'no' || word === 'none') options.arrows = null;
    else if (on) {
      var vector = defaultVector();
      if (!vector) {
        log('err', 'This stage wrote no vectors to draw as arrows.');
        return Promise.resolve();
      }
      options.arrows = vector;
    } else {
      var row = offered(word);
      if (!row || !row.entry.vector) {
        var names = vectorFields().map(function (v) { return v.name; });
        log('err', (row ? row.entry.label + ' is not part of a vector.'
                        : 'No field called "' + word + '" in this stage.')
                   + (names.length ? ' Arrows can be drawn for ' + names.join(', ') + '.'
                                   : ' This stage wrote no vectors.'));
        return Promise.resolve();
      }
      options.arrows = row.entry.vector;
    }
    log('note', settingsLine());
    changed();
    return redraw();
  }

  /* A saved picture walks the stages and fields without a line in the log for each. */
  function show(stageIndex, fieldName) {
    var ready = stageIndex === view.stage ? Promise.resolve() : useStage(stageIndex, true);
    return ready.then(function () {
      if (!fieldName || (view.field && view.field.field === fieldName)) return null;
      return useField(fieldName, null, true);
    });
  }

  function fieldNames() {
    var names = [];
    ((view.catalogue && view.catalogue.groups) || []).forEach(function (group) {
      group.fields.forEach(function (entry) { names.push(entry.name); });
    });
    return names;
  }

  function needField(what) {
    if (view.field) return true;
    log('err', 'Nothing is on screen yet. `results field <name>` draws one'
               + (what ? ', then ' + what + '.' : '.'));
    return false;
  }

  /* ── Display options ──────────────────────────────────────────────────── */

  /* `results deform` takes a scale and what to deform by, in either order and either
     on its own: `50`, `auto`, `off`, `stage`, `stage 50`. Choosing what to deform by
     with deformation off turns it on, automatically scaled -- choosing the stage
     displacement is asking to see it. False, with nothing changed, for anything else. */
  function setDeform(token) {
    var words = token ? token.split(/[\s,]+/) : [];
    var factor = null, by = null;
    for (var i = 0; i < words.length; i++) {
      var word = words[i];
      if (word === 'total' || word === 'stage') {
        if (by !== null) return false;
        by = word;
      } else if (factor !== null) {
        return false;
      } else if (word === 'off' || word === 'none') {
        factor = 0;
      } else if (word === 'auto') {
        factor = 'auto';
      } else {
        // A whole word that is a number: `parseFloat` alone would take "5x" as 5.
        var digits = word.replace(/^[×x]/, '');
        var number = digits === '' ? NaN : Number(digits);
        if (!(number >= 0) || !isFinite(number)) return false;
        factor = number;
      }
    }
    if (factor === null) factor = by && options.deform ? options.deform : 'auto';
    options.deform = factor;
    if (by) options.deformBy = by;
    return true;
  }

  function deformLine() {
    if (!options.deform) return 'off';
    return (options.deform === 'auto' ? 'auto' : '×' + options.deform)
         + (options.deformBy === 'stage' ? ' by the stage displacement'
                                         : ' by the total displacement');
  }

  function setOption(verb, rest) {
    var token = (rest || '').trim().toLowerCase();

    if (verb === 'smooth') { options.bands = 0; }
    else if (verb === 'bands') {
      var n = parseInt(token, 10);
      if (!(n >= 2)) {
        log('err', 'Usage: results bands <a number of colour bands, 2 or more> '
                   + '— or `results smooth` for none.');
        return Promise.resolve();
      }
      options.bands = n;
    } else if (verb === 'map') {
      var maps = Object.keys(App.ResultsRender.MAPS);
      if (maps.indexOf(token) === -1) {
        log('err', 'No colour map called "' + token + '". There is '
                   + maps.join(', ') + '.');
        return Promise.resolve();
      }
      options.map = token;
    } else if (verb === 'deform') {
      if (!setDeform(token)) {
        log('err', 'Usage: results deform <factor> | auto | off  [total | stage]');
        return Promise.resolve();
      }
    } else if (verb === 'reverse' || verb === 'reversed') {
      // A bare `results reverse` flips it, which is what it is reached for; `on` and
      // `off` are there so a menu item can set it rather than toggle it and get out
      // of step with the tick beside its own label.
      options.reversed = token === '' ? !options.reversed
                       : !(token === 'off' || token === 'no' || token === 'false');
    } else if (verb === 'mesh') {
      // The element outlines over the shading. Toggled and set exactly like `reverse`.
      options.mesh = token === '' ? !options.mesh
                   : !(token === 'off' || token === 'no' || token === 'false');
    } else if (verb === 'loads') {
      // The loads and the water level over the shading (the viewport draws them from
      // the project, App.Viewport's `modeKeys`). Toggled and set like `mesh`.
      options.loads = token === '' ? !options.loads
                    : !(token === 'off' || token === 'no' || token === 'false');
    } else if (verb === 'zeroline') {
      // The zero water pressure line over a coupled stage. Toggled and set like `mesh`;
      // a flow stage draws it regardless (`zeroLineShown`).
      options.zeroLine = token === '' ? !options.zeroLine
                       : !(token === 'off' || token === 'no' || token === 'false');
    } else if (verb === 'range') {
      if (token === 'auto' || token === '') { options.min = options.max = null; }
      else {
        var parts = token.split(/[\s,]+/).map(parseFloat);
        if (parts.length !== 2 || !isFinite(parts[0]) || !isFinite(parts[1])) {
          log('err', 'Usage: results range <min> <max> — or `results range auto`.');
          return Promise.resolve();
        }
        options.min = Math.min(parts[0], parts[1]);
        options.max = Math.max(parts[0], parts[1]);
      }
    }
    // No request for the values -- they are already here and only the colours change,
    // which is what makes stepping the band count feel instant. Turning deformation on
    // is the one exception, and `redraw` is what fetches the vectors for it.
    log('note', settingsLine());
    changed();
    return redraw();
  }

  function settingsLine() {
    return 'Shading ' + (options.bands ? options.bands + ' bands' : 'smooth')
         + ', map ' + options.map + (options.reversed ? ' reversed' : '')
         + ', deformation ' + deformLine()
         + ', mesh ' + (options.mesh ? 'on' : 'off')
         + ', loads ' + (options.loads ? 'on' : 'off')
         + ', zero pressure line ' + (options.zeroLine ? 'on' : 'off')
         + ', arrows ' + (options.arrows || 'off')
         + ', integration points ' + (options.location === 'nodes' ? 'averaged to nodes'
                                                                   : 'per element')
         + ', range ' + (options.min === null ? 'auto' : options.min + ' to ' + options.max)
         + '.';
  }

  /* The legend's Min and Max boxes, as the `results range` they mean -- or `null`, with
     the reason logged, when they mean nothing. Both empty is the automatic range; one
     empty keeps that end where the legend has it now, so typing a single limit does
     what it looks like it does. A decimal comma is read as a point: half the people
     reading these numbers write 0,5. */
  function limitsCommand(minText, maxText) {
    if (!view.field) {
      log('err', 'Nothing is on screen yet, so there is no legend to set limits on.');
      return null;
    }
    var typed = [minText, maxText].map(function (text) {
      return String(text === undefined || text === null ? '' : text).trim();
    });
    if (!typed[0] && !typed[1]) return 'results range auto';

    var shown = [options.min === null ? view.field.min : options.min,
                 options.max === null ? view.field.max : options.max];
    var limits = [];
    for (var i = 0; i < 2; i++) {
      if (!typed[i]) { limits.push(shown[i]); continue; }
      var text = typed[i].replace(',', '.');
      var value = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text) ? parseFloat(text) : NaN;
      if (!isFinite(value)) {
        log('err', '"' + typed[i] + '" is not a number, so it cannot be the legend\'s '
                   + (i ? 'maximum' : 'minimum') + '.');
        return null;
      }
      limits.push(value);
    }
    if (limits[0] === limits[1]) {
      log('err', 'The minimum and the maximum are both ' + limits[0]
                 + ' — there would be no colours between them.');
      return null;
    }
    return 'results range ' + limits[0] + ' ' + limits[1];
  }

  /* ── Probing and exporting ────────────────────────────────────────────── */

  function atNode(token) {
    if (!view.stage) {
      log('err', 'No stage is open. `results stage <n>` chooses one.');
      return Promise.resolve();
    }
    if (!/^\d+$/.test((token || '').trim())) {
      log('err', 'Usage: results at <node id>');
      return Promise.resolve();
    }
    var path = ROOT + '/' + encodeURIComponent(openRun.id) + '/stages/' + view.stage
             + '/at/' + parseInt(token, 10);
    return App.Api.get(path).then(function (answer) {
      log('ok', 'Node ' + answer.node + ' at ('
                + answer.at.map(function (c) { return c.toFixed(3); }).join(', ')
                + ') in stage ' + view.stage + ':');
      var group = null;
      answer.values.forEach(function (row) {
        if (row.group !== group) { group = row.group; log('note', '  ' + group); }
        log('note', '    ' + pad(row.label, 26)
                    + pad(row.value === null || row.value === undefined ? '—'
                          : App.ResultsRender.format(row.value), 12)
                    + row.unit);
      });
      return answer;
    }).catch(fail);
  }

  function exportCsv() {
    if (!needField('`results csv` saves it')) return Promise.resolve();
    var name = [openRun.id, 'stage' + view.stage, view.field.field].join('_') + '.csv';
    var text = App.ResultsRender.csv(view.field, {
      run: openRun.id, stage: stageName(view.stage)
    });
    var rows = view.field.ids.length;
    return App.Download.pickFile(name, 'text/csv').then(function (target) {
      if (target === App.Download.CANCELLED) {
        log('note', name + ' not saved.');
        return null;
      }
      return App.Download.write(target, name, text, 'text/csv').then(function () {
        log('ok', 'Saved ' + name + ' — ' + plural(rows, 'row') + '.');
      });
    }).catch(fail);
  }

  function describeCurrent() {
    if (openRun && openRun.files) {
      report(openRun);
    } else if (openRun) {
      return openById(openRun.id);
    } else {
      log('note', 'No run is open.');
      usage();
    }
    return Promise.resolve();
  }

  function fail(error) {
    log('err', (error && error.message) || String(error));
  }

  /* ── Dispatch ─────────────────────────────────────────────────────────── */

  /* `false` means "not mine", and must be returned *before* anything is logged --
     see this file's header. Everything else returns a promise, so `patches.js` can
     chain on it and a test can wait for it. */
  function handleCommand(text) {
    var trimmed = String(text || '').trim();
    var parts = trimmed.split(/\s+/);
    if (parts[0].toLowerCase() !== 'results') return false;

    echo(trimmed);
    var verb = (parts[1] || '').toLowerCase();
    var rest = trimmed.slice(trimmed.indexOf(parts[1] || '') + (parts[1] || '').length)
                      .trim();

    if (!verb) return describeCurrent();
    if (verb === 'runs' || verb === 'list') return listRuns();
    if (verb === 'open') return openById(parts[2]);
    if (verb === 'files') return listFiles();
    // The name is the rest of the line, not the next token: an output file is named
    // after a stage, and a stage name is something the user typed spaces into.
    if (verb === 'get') return getFile(rest);
    if (verb === 'zip' || verb === 'archive') return getArchive();

    // Stage and field. `stage` takes the rest of the line for the same reason `get`
    // does -- "first excavation" is two words and one stage.
    if (verb === 'stage' || verb === 'phase') return chooseStage(rest);
    if (verb === 'fields') return listFields();
    if (verb === 'field') {
      if (!view.catalogue) {
        log('err', 'No stage is open. `results stage <n>` chooses one.');
        return Promise.resolve();
      }
      return useField(parts[2], (parts[3] || '').toLowerCase() || null);
    }
    if (verb === 'location') return setLocation(parts[2]);
    if (verb === 'arrows') return setArrows(parts[2]);
    if (verb === 'at') return atNode(parts[2]);
    if (verb === 'csv') return exportCsv();
    // The wall and interface curves, stage by stage: frontend/js/results-plot.js.
    if (verb === 'plot' && App.ResultsPlot) return App.ResultsPlot.command(rest);
    // The solver's convergence, read off the log: frontend/js/convergence-plot.js. It
    // works on a run that wrote no results, and on one still running.
    if (verb === 'convergence' && App.ConvergencePlot) {
      return App.ConvergencePlot.command(rest);
    }
    // Kratos' output while it ran: frontend/js/calculation-log.js.
    if (verb === 'log' && App.CalculationLog) {
      return App.CalculationLog.command(rest);
    }
    if (verb === 'bands' || verb === 'smooth' || verb === 'map'
        || verb === 'deform' || verb === 'range' || verb === 'mesh' || verb === 'loads'
        || verb === 'zeroline' || verb === 'reverse' || verb === 'reversed') {
      return setOption(verb, rest);
    }

    log('err', 'No such results command: "' + verb + '".');
    usage();
    return Promise.resolve();
  }

  return {
    handleCommand: handleCommand,
    current: current, forget: forget, remember: remember,
    onChange: onChange, ready: ready,
    stage: stage, location: location, field: field, state: state,
    show: show, fieldNames: fieldNames,
    fileUrl: fileUrl, archiveUrl: archiveUrl, download: download,
    draw: draw, present: present, redraw: redraw,
    options: function () { return options; },
    limitsCommand: limitsCommand, projectStage: projectStage,
    zeroLineShown: zeroLineShown,
    size: size, when: when, runLine: runLine,
    stageState: stageState, endedIn: endedIn, partialWarning: partialWarning
  };
})();
