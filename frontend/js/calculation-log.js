/* ══════════════════════════════════════════════════════════════════
   calculation-log.js — the Calculation log window: what Kratos wrote while it ran.

   Every run keeps the whole of Kratos' output in `kratos.log` in its run folder
   (core/analysis/calculation.py LOG_NAME). This window shows that file, with the lines
   that say why a run went wrong in red and the newest line in view, and saves a copy.

   Three ways in, one window: the Calculation log button of the Convergence window (the
   run that window shows), the Results menu's Calculation log… and `results log` in the
   command box (both: the run Kratos works on, else the open run, else the newest run,
   as `results convergence` takes it). `results log save` saves the file without the
   window; `kratos-cli results get RUN kratos.log` does the same in the terminal.

   Modeless, like the Convergence window, so it can be read beside it. While Kratos
   still writes the log, Refresh reads it again.

   The window is DOM, tested in the browser (frontend/tests/test-calculation-log.js);
   what it reads, marks and saves is tested headless in the same file.
   ══════════════════════════════════════════════════════════════════ */

var App = window.App || {};

App.CalculationLog = (function () {

  var LOG = 'kratos.log';
  var ROOT = '/api/results/runs';
  var SIZE = { width: 820, height: 600 };

  /* Lines worth seeing first: why a run failed or stopped. Matched without case. */
  var ALARM = /error|traceback|without convergence|did not converge|not converged|exceeded|stopped by the user/i;

  var win = null;
  var shown = { run: null, text: null };

  function log(kind, line) {
    if (App.Command && App.Command[kind]) App.Command[kind](line);
  }

  function fail(error) {
    log('err', (error && error.message) || String(error));
    return null;
  }

  /* The run `results log` means: the one Kratos works on, else the open one, else the
     newest on this machine (`App.ConvergencePlot.whichRun`). */
  function whichRun() {
    if (App.ConvergencePlot && App.ConvergencePlot.whichRun) {
      return App.ConvergencePlot.whichRun();
    }
    return Promise.resolve(App.Results && App.Results.current ? App.Results.current() : null);
  }

  function url(run) {
    return ((App.Api && App.Api.base) || '') + ROOT + '/' + encodeURIComponent(run)
           + '/files/' + LOG;
  }

  /* The log's text. Through the module object, so a test can stand in for the server. */
  function fetchText(run) {
    return window.fetch(url(run), { cache: 'no-store' }).then(function (response) {
      if (response.status === 404) throw new Error(run + ' has no calculation log.');
      if (!response.ok) throw new Error('The server did not send the log of ' + run + '.');
      return response.text();
    });
  }

  function read(run) {
    return App.CalculationLog.fetchText(run);
  }

  function escape(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* The log as HTML: every line as it is, the alarming ones in a red span. */
  function marked(text) {
    return String(text || '').split('\n').map(function (line) {
      var safe = escape(line);
      return ALARM.test(line) ? '<span class="clog-alarm">' + safe + '</span>' : safe;
    }).join('\n');
  }

  function fileName(run) {
    return run + '_' + LOG;
  }

  function size(text) {
    var bytes = String(text || '').length;
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  /* ── The window ───────────────────────────────────────────────────────── */

  function render() {
    if (!win) return;
    var text = shown.text || '';
    var lines = text ? text.split('\n').length : 0;
    win.body.querySelector('.clog-head').textContent = shown.run + ' — ' + lines
      + ' lines, ' + size(text) + '. The newest line is at the bottom; lines that say why '
      + 'a run failed or stopped are red.';
    var pre = win.body.querySelector('.clog-text');
    pre.innerHTML = marked(text);
    pre.scrollTop = pre.scrollHeight;
  }

  function openWindow() {
    if (win) return win;
    if (!App.Dialogs || !App.Dialogs.open || typeof document === 'undefined'
        || !document.getElementById('modal-layer')) {
      return null;
    }
    var handle = App.Dialogs.open({
      title: 'Calculation log',
      width: SIZE.width, height: SIZE.height,
      buttons: [
        { label: 'Save…', keepOpen: true, onClick: function () { save(shown.run); } },
        { label: 'Refresh', keepOpen: true, onClick: function () { refresh(); } },
        { label: 'Close', primary: true }
      ],
      onClose: function () { win = null; }
    });
    handle.dialog.classList.add('dlg-calc-log');
    handle.body.innerHTML = '<div class="clog-window"><div class="clog-head"></div>'
      + '<pre class="clog-text" tabindex="0"></pre></div>';
    // Modeless, as the Convergence window: the scrim would take the page's clicks.
    var layer = document.getElementById('modal-layer');
    var scrims = layer.querySelectorAll('.scrim');
    var scrim = scrims[scrims.length - 1];
    if (scrim && scrim.parentNode) scrim.parentNode.removeChild(scrim);
    win = handle;
    return handle;
  }

  /* Show the log of `run`, or of the run `results log` means. */
  function open(run) {
    var which = run ? Promise.resolve(run) : whichRun();
    return which.then(function (id) {
      if (!id) {
        log('err', 'No runs yet — press Calculate (F9) and one will appear.');
        return null;
      }
      return read(id).then(function (text) {
        shown = { run: id, text: text };
        if (openWindow()) render();
        else log('note', id + ': ' + size(text) + ' of calculation log.');
        return text;
      });
    }).catch(fail);
  }

  /* Read the log of the run shown again: Kratos may still be writing it. */
  function refresh() {
    if (!shown.run) return Promise.resolve(null);
    return open(shown.run);
  }

  /* Save a copy. The save window first, while the click still counts (download.js);
     the text is read after, so the copy is the log as it is now. */
  function save(run) {
    var which = run ? Promise.resolve(run) : whichRun();
    var name = run ? fileName(run) : null;
    // Asked at once when the run is known (the window's button), so the browser opens
    // its save window for the click.
    var target = name ? App.Download.pickFile(name, 'text/plain') : null;
    return which.then(function (id) {
      if (!id) {
        log('err', 'No runs yet — press Calculate (F9) and one will appear.');
        return null;
      }
      name = fileName(id);
      return Promise.resolve(target || App.Download.pickFile(name, 'text/plain'))
        .then(function (picked) {
          if (picked === App.Download.CANCELLED) {
            log('note', name + ' not saved.');
            return null;
          }
          return read(id).then(function (text) {
            return App.Download.write(picked, name, text, 'text/plain');
          }).then(function () {
            log('ok', 'Saved ' + name + '.');
            return name;
          });
        });
    }).catch(fail);
  }

  /* `results log` and `results log save`, routed here by results.js. Always a promise. */
  function command(rest) {
    var verb = String(rest || '').trim().toLowerCase();
    if (!verb) return open();
    if (verb === 'save') return save(win ? shown.run : null);
    log('err', 'No such log command: "' + verb + '". `results log` shows the calculation '
               + 'log; `results log save` saves it.');
    return Promise.resolve(null);
  }

  function close() {
    if (win) win.close();
  }

  function state() {
    return { open: !!win, run: shown.run, bytes: shown.text ? shown.text.length : 0 };
  }

  return {
    command: command, open: open, save: save, refresh: refresh, close: close,
    state: state, marked: marked, fileName: fileName, fetchText: fetchText, url: url
  };
})();
