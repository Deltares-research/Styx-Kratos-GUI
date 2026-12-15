/* ══════════════════════════════════════════════════════════════════
   test-calculation-log.js — the Calculation log window.

   Opened the three ways the page opens it: `results log` in the command box (as the
   Results menu's Calculation log… runs it), and the Calculation log button of the
   Convergence window. The server is stood in for: `fetchText` answers with a log, and
   the save window answers "no picker", so a save is a download that is recorded here.
   ══════════════════════════════════════════════════════════════════ */

(function () {

  var L = App.CalculationLog;
  var RUN = 'Staged_excavation_2026-09-22_16-28';
  var LOG = 'begin\nRESIDUAL CRITERION: ratio 1e-3\n'
          + 'RuntimeError: The maximum number of cycles is reached without convergence!\n'
          + 'a <b> & c\nlast line';

  function rig(options) {
    options = options || {};
    var saved = { Api: App.Api, Command: App.Command, Download: App.Download,
                  current: App.Results.current, fetchText: L.fetchText };
    var ctx = { reads: [], files: [], lines: [], text: LOG };
    var layer = document.getElementById('modal-layer');
    var ownLayer = !layer;
    if (ownLayer) {
      layer = document.createElement('div');
      layer.id = 'modal-layer';
      document.body.appendChild(layer);
    }
    App.Api = { base: '', get: function (path) {
      if (path === '/api/calculate/status') return Promise.resolve({ run: null });
      if (path === '/api/results/runs') {
        return Promise.resolve({ runs: options.noRuns ? [] : [{ id: 'Newest_2026-09-23_10-00' }] });
      }
      return Promise.reject(new Error('no ' + path));
    } };
    App.Command = { ok: function (t) { ctx.lines.push('ok:' + t); },
                    err: function (t) { ctx.lines.push('err:' + t); },
                    note: function (t) { ctx.lines.push('note:' + t); },
                    write: function () {} };
    App.Download = Object.assign({}, App.Download, {
      pickFile: function () {
        return Promise.resolve(options.cancel ? App.Download.CANCELLED : null);
      },
      anchor: function (name, text) { ctx.files.push({ name: name, text: text }); }
    });
    App.Results.current = function () { return options.open === undefined ? RUN : options.open; };
    L.fetchText = function (run) {
      ctx.reads.push(run);
      return options.missing ? Promise.reject(new Error(run + ' has no calculation log.'))
                             : Promise.resolve(ctx.text);
    };
    ctx.layer = layer;
    ctx.restore = function () {
      L.close();
      if (App.ConvergenceWindow) App.ConvergenceWindow.close();
      if (ownLayer) layer.remove();
      App.Api = saved.Api;
      App.Command = saved.Command;
      App.Download = saved.Download;
      App.Results.current = saved.current;
      L.fetchText = saved.fetchText;
    };
    return ctx;
  }

  function done(ctx, promise) {
    return Promise.resolve(promise).then(function () { ctx.restore(); },
                                         function (e) { ctx.restore(); throw e; });
  }

  function windowOf(ctx) { return ctx.layer.querySelector('.dlg-calc-log'); }

  function button(dialog, label) {
    return Array.prototype.filter.call(dialog.querySelectorAll('button'), function (b) {
      return b.textContent === label;
    })[0];
  }

  function settle(ms) { return new Promise(function (r) { setTimeout(r, ms || 20); }); }

  test('calculation log: the lines that say why a run went wrong are red', function () {
    var html = L.marked('ok line\nRuntimeError: no\n<tag> & more\nStopped by the user after 3 s.');
    T.eq(html.split('class="clog-alarm"').length - 1, 2);
    T.ok(html.indexOf('&lt;tag&gt; &amp; more') >= 0, 'the text is escaped');
    T.eq(L.marked(''), '');
    T.eq(L.fileName(RUN), RUN + '_kratos.log');
    var api = App.Api;
    App.Api = { base: 'http://host:1' };
    T.eq(L.url('a b'), 'http://host:1/api/results/runs/a%20b/files/kratos.log');
    App.Api = api;
  });

  test('calculation log: results log shows the open run, newest line in view', function () {
    var ctx = rig();
    return done(ctx, App.Results.handleCommand('results log').then(function () {
      var win = windowOf(ctx);
      T.ok(win, 'the window opens');
      T.eq(ctx.reads, [RUN]);
      T.ok(win.querySelector('.clog-head').textContent.indexOf(RUN + ' — 5 lines') === 0);
      var pre = win.querySelector('.clog-text');
      T.ok(pre.textContent.indexOf('a <b> & c') >= 0);
      T.eq(pre.querySelectorAll('.clog-alarm').length, 1);
      T.ok(button(win, 'Save…') && button(win, 'Refresh') && button(win, 'Close'));
      T.eq(L.state(), { open: true, run: RUN, bytes: LOG.length });
      T.ok(!ctx.layer.querySelector('.scrim'), 'modeless: no scrim over the page');
    }));
  });

  test('calculation log: Refresh reads the log again, Save keeps a copy', function () {
    var ctx = rig();
    return done(ctx, L.open(RUN).then(function () {
      ctx.text = LOG + '\nanother line';
      button(windowOf(ctx), 'Refresh').click();
      return settle();
    }).then(function () {
      T.eq(ctx.reads, [RUN, RUN]);
      T.ok(windowOf(ctx).querySelector('.clog-text').textContent.indexOf('another line') > 0);
      button(windowOf(ctx), 'Save…').click();
      return settle();
    }).then(function () {
      T.eq(ctx.files, [{ name: RUN + '_kratos.log', text: LOG + '\nanother line' }]);
      T.ok(ctx.lines.indexOf('ok:Saved ' + RUN + '_kratos.log.') >= 0, ctx.lines.join(' | '));
    }));
  });

  test('calculation log: a save window that is closed saves nothing', function () {
    var ctx = rig({ cancel: true });
    return done(ctx, L.save(RUN).then(function () {
      T.eq(ctx.files, []);
      T.ok(ctx.lines.indexOf('note:' + RUN + '_kratos.log not saved.') >= 0);
    }));
  });

  test('calculation log: results log save without the window saves the run it means',
       function () {
    var ctx = rig({ open: null });
    return done(ctx, App.Results.handleCommand('results log save').then(function () {
      T.eq(ctx.files.length, 1);
      T.eq(ctx.files[0].name, 'Newest_2026-09-23_10-00_kratos.log', 'the newest run');
      T.ok(!windowOf(ctx), 'no window for a save');
    }));
  });

  test('calculation log: no run, no log and a wrong word each say so', function () {
    var ctx = rig({ open: null, noRuns: true });
    return done(ctx, L.command('').then(function () {
      T.ok(ctx.lines.some(function (l) { return l.indexOf('err:No runs yet') === 0; }));
      ctx.lines = [];
      return L.command('save');
    }).then(function () {
      T.ok(ctx.lines.some(function (l) { return l.indexOf('err:No runs yet') === 0; }));
      ctx.lines = [];
      return L.command('print');
    }).then(function () {
      T.ok(ctx.lines[0].indexOf('err:No such log command: "print"') === 0, ctx.lines.join());
      T.eq(L.refresh() instanceof Promise, true);
    }));
  });

  test('calculation log: a run without a log says so', function () {
    var ctx = rig({ missing: true });
    return done(ctx, L.open(RUN).then(function () {
      T.ok(ctx.lines.indexOf('err:' + RUN + ' has no calculation log.') >= 0);
      T.ok(!windowOf(ctx));
    }));
  });

  test('calculation log: the server is asked for the run\'s kratos.log', function () {
    var saved = window.fetch, api = App.Api;
    var asked = [];
    App.Api = { base: '' };
    function answer(status, text) {
      window.fetch = function (url) {
        asked.push(url);
        return Promise.resolve({ status: status, ok: status === 200,
                                 text: function () { return Promise.resolve(text); } });
      };
    }
    answer(200, 'the log');
    return L.fetchText(RUN).then(function (text) {
      T.eq(text, 'the log');
      T.eq(asked, ['/api/results/runs/' + RUN + '/files/kratos.log']);
      answer(404, '');
      return L.fetchText(RUN).then(null, function (e) { return e.message; });
    }).then(function (message) {
      T.eq(message, RUN + ' has no calculation log.');
      answer(500, '');
      return L.fetchText(RUN).then(null, function (e) { return e.message; });
    }).then(function (message) {
      T.eq(message, 'The server did not send the log of ' + RUN + '.');
      window.fetch = saved;
      App.Api = api;
    }, function (e) { window.fetch = saved; App.Api = api; throw e; });
  });

  test('calculation log: the Convergence window opens the log of the run it shows',
       function () {
    var ctx = rig();
    var answers = {};
    answers['/api/results/runs/' + RUN + '/convergence'] = {
      run: RUN, running: false, failed_at: null, log: true, stages: [], iterations: [] };
    var api = App.Api;
    App.Api = { base: '', get: function (path) {
      return path in answers ? Promise.resolve(answers[path]) : api.get(path);
    } };
    App.ConvergenceWindow.install();
    return done(ctx, App.ConvergencePlot.command('').then(function () {
      var conv = ctx.layer.querySelector('.dlg-convergence');
      var labels = Array.prototype.map.call(conv.querySelectorAll('.dlg-foot .btn'),
                                            function (b) { return b.textContent; });
      T.eq(labels, ['Save ▾', 'Calculation log', 'Stop calculation', 'Close'],
           'between Save and Close');
      button(conv, 'Calculation log').click();
      return settle();
    }).then(function () {
      T.ok(windowOf(ctx), 'the log window opens beside it');
      T.eq(ctx.reads, [RUN]);
      App.ConvergencePlot.forget();
    }));
  });

})();
