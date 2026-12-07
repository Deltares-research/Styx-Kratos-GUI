/* Calculate — handing the deck to Kratos and reporting what came back. */

function withCalculateStubs(body) {
  var saved = { Api: App.Api, Command: App.Command, PROJECT: App.PROJECT, Results: App.Results };
  var logged = [];
  App.Command = {
    ok: function (line) { logged.push(['ok', line]); },
    note: function (line) { logged.push(['note', line]); },
    err: function (line) { logged.push(['err', line]); },
    write: function (kind, line) { logged.push([kind, line]); }
  };
  // Reading the run back is App.Results' job (test-results.js); here it is only handed on.
  App.Results = { remembered: [], remember: function (result) {
    App.Results.remembered.push(result);
    return Promise.resolve();
  } };
  App.PROJECT = { name: 'Deep excavation — Rotterdam Zuid',
                  mesh: { element_size: 2.5, order: 2 } };

  function restore() {
    App.Api = saved.Api; App.Command = saved.Command; App.PROJECT = saved.PROJECT;
    App.Results = saved.Results;
  }

  var outcome;
  try {
    outcome = body(logged);
  } catch (error) {
    restore();
    throw error;
  }
  if (outcome && typeof outcome.then === 'function') {
    return outcome.then(function (value) { restore(); return value; },
                        function (error) { restore(); throw error; });
  }
  restore();
  return outcome;
}

function calculationResult(overrides) {
  var result = {
    ok: true, returncode: 0, seconds: 12.5,
    directory: 'C:\\Users\\someone\\KratosGUI\\runs\\Model_2026-09-20_10-15',
    inputs: ['Model.mdpa', 'MaterialParameters.json', 'ProjectParameters.json'],
    outputs: ['Model_1_Stage.post.msh', 'Model_1_Stage.post.res'],
    log: 'kratos.log', error: null,
    stats: { nodes: 38942, elements: 24118 }, warnings: []
  };
  Object.keys(overrides || {}).forEach(function (key) { result[key] = overrides[key]; });
  return result;
}

test('calculate sends the project mesh settings to the solver endpoint', function () {
  return withCalculateStubs(function () {
    var sent = null;
    App.Api = { post: function (path, body) {
      sent = { path: path, body: body };
      return Promise.resolve(calculationResult());
    } };
    return App.Calculate.run().then(function () {
      T.eq(sent.path, '/api/calculate');
      T.eq(sent.body.order, 2, "the project's own mesh settings, as the export uses");
    });
  });
});

test('a successful calculation says where the results were written', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () { return Promise.resolve(calculationResult()); } };
    return App.Calculate.run().then(function () {
      var done = logged.filter(function (line) { return line[0] === 'ok'; });
      T.eq(done.length, 1, 'one line saying it worked');
      T.ok(done[0][1].indexOf('Model_2026-09-20_10-15') !== -1,
           'and it names the directory the user has to open: ' + done[0][1]);
      T.ok(logged.some(function (line) {
        return line[1].indexOf('Model_1_Stage.post.res') !== -1;
      }), 'the result files are named, not just counted');
      T.eq(App.Results.remembered.length, 1, 'the run is handed to Results to open');
    });
  });
});

test('a calculation Kratos refused reports its reason', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.resolve(calculationResult({
        ok: false, returncode: 1, outputs: [],
        error: 'Error: There is no sub model part with name "Sheet_pile_1"'
      }));
    } };
    return App.Calculate.run().then(function () {
      T.ok(logged.some(function (line) {
        return line[0] === 'err' && line[1].indexOf('Sheet_pile_1') !== -1;
      }), 'what Kratos said reaches the log rather than "calculation failed"');
      T.ok(logged.some(function (line) {
        return line[1].indexOf('kratos.log') !== -1;
      }), 'and the full log is pointed at, since only its tail was sent');
    });
  });
});

test('an export warning is repeated before the run is reported', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.resolve(calculationResult({
        warnings: ['Mohr-Coulomb is written as linear elastic']
      }));
    } };
    return App.Calculate.run().then(function () {
      var warned = logged.findIndex(function (line) {
        return line[1].indexOf('linear elastic') !== -1;
      });
      var done = logged.findIndex(function (line) { return line[0] === 'ok'; });
      T.ok(warned !== -1 && warned < done,
           'a caveat about the model is worth more before the result than after it');
    });
  });
});

test('a server that refused the request is reported, not swallowed', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.reject(new Error('A calculation is already running.'));
    } };
    return App.Calculate.run().then(function () {
      T.ok(logged.some(function (line) {
        return line[0] === 'err' && line[1].indexOf('already running') !== -1;
      }), 'the failure names its cause');
    });
  });
});

test('a second press while one is in flight is refused rather than queued', function () {
  return withCalculateStubs(function (logged) {
    var release;
    App.Api = { post: function () {
      return new Promise(function (resolve) { release = resolve; });
    } };
    var first = App.Calculate.run();
    App.Calculate.run();
    T.ok(logged.some(function (line) {
      return line[1].indexOf('already running') !== -1;
    }), 'the second press says so');
    release(calculationResult());
    return first;
  });
});

function failedIn(stage, error) {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.resolve(calculationResult({
        ok: false, returncode: 1, seconds: 12.0, stage: stage, error: error, log: 'kratos.log'
      }));
    } };
    return App.Calculate.run().then(function () {
      return logged.filter(function (line) { return line[0] === 'err'; })
                   .map(function (line) { return line[1]; });
    });
  });
}

test('a stage that did not converge is named, and Results shows the stages before it',
     function () {
  return failedIn({ index: 4, of: 7, name: '4_First_excavation' },
                  'RuntimeError: The maximum number of cycles is reached without convergence!'
  ).then(function (red) {
    T.eq(red[0], 'Stage 4 of 7 ("4_First_excavation") did not converge. The stages before '
                 + 'it ran, and Results shows them.', red.join(' | '));
  });
});

test('a first stage that failed for another reason says only that it failed', function () {
  return failedIn({ index: 1, of: 3, name: '1_Initial' }, 'Error: Singular matrix')
    .then(function (red) {
      T.eq(red[0], 'Stage 1 of 3 ("1_Initial") failed. The stages before it ran.',
           red.join(' | '));
    });
});

test('a run the user stopped is reported as stopped, not as a failure', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.resolve(calculationResult({
        ok: false, stopped: true, returncode: 1, seconds: 41.2,
        stage: { index: 3, of: 7, name: 'Second excavation' },
        error: 'Stopped by the user after 41.2 s, in stage 3 of 7 (Second excavation).'
      }));
    } };
    return App.Calculate.run().then(function () {
      T.ok(!logged.some(function (line) { return line[0] === 'err'; }), 'no red lines');
      T.ok(logged.some(function (line) {
        return line[1] === 'Calculation stopped after 41.2 s, in stage 3 of 7 ("Second '
             + 'excavation"). The stages before it finished and keep their results. The '
             + 'model has not changed.';
      }), logged.map(function (line) { return line[1]; }).join(' | '));
      T.ok(logged.some(function (line) { return line[1].indexOf('Model_2026-09-20_10-15') > 0; }),
           'and where its files are');
      T.eq(App.Results.remembered.length, 1, 'what it wrote can still be opened');
    });
  });
});

test('a stop that cannot reach the server says so and leaves the run going', function () {
  return withCalculateStubs(function (logged) {
    var release;
    App.Api = { post: function (path) {
      if (path === '/api/calculate/stop') return Promise.reject(new Error('offline'));
      return new Promise(function (resolve) { release = resolve; });
    } };
    var run = App.Calculate.run();
    return App.Calculate.stop().then(function (answer) {
      T.eq(answer, false);
      T.eq(App.Calculate.stopping(), false);
      T.eq(App.Calculate.running(), true);
      T.ok(logged.some(function (line) {
        return line[0] === 'err' && line[1] === 'The calculation could not be stopped: offline';
      }));
      release(calculationResult());
      return run;
    });
  });
});

test('a broken calculation listener is reported separately without failing the run', function () {
  return withCalculateStubs(function (logged) {
    var timeout = window.setTimeout, scheduled = [], armed = true;
    var failure = new Error('calculation listener failed');
    App.Calculate.onChange(function () {
      if (armed) { armed = false; throw failure; }
    });
    App.Api = { post: function () { return Promise.resolve(calculationResult()); } };
    window.setTimeout = function (callback, delay) {
      scheduled.push({ callback: callback, delay: delay });
      return 0;
    };
    var run;
    try { run = App.Calculate.run(); }
    finally { window.setTimeout = timeout; armed = false; }
    return run.then(function (result) {
      T.ok(result.ok);
      T.eq(App.Calculate.running(), false);
      T.eq(scheduled.length, 1);
      T.eq(scheduled[0].delay, 0);
      T.ok(!logged.some(function (line) { return line[0] === 'err'; }));
      return T.rejects(scheduled[0].callback);
    }).then(function (error) { T.eq(error, failure); });
  });
});

/* A model meshed already is not meshed again; one with no mesh gets a warning first. */
function withViewportMesh(hasMesh, body) {
  var saved = App.Viewport;
  App.Viewport = {
    hasMesh: function () { return hasMesh; },
    calculatedMeshFits: function () { return false; },
    meshKey: function () { return 'key'; },
    rememberCalculatedMesh: function () {},
    meshRefinements: function () { return []; }
  };
  function restore() { App.Viewport = saved; }
  return Promise.resolve().then(body).then(function (value) { restore(); return value; },
                                           function (error) { restore(); throw error; });
}

test('a model with a mesh is calculated from that mesh, with no warning', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.resolve(calculationResult({ mesh_reused: true }));
    } };
    return withViewportMesh(true, function () {
      return App.Calculate.run().then(function () {
        T.ok(logged.some(function (line) {
          return line[1].indexOf('from the existing mesh') !== -1;
        }), 'the log says the existing mesh is used');
        T.ok(!logged.some(function (line) { return /Warning|Meshing/.test(line[1]); }),
             'no warning and no "Meshing" line');
      });
    });
  });
});

test('a model with no mesh is warned about before it is meshed', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.resolve(calculationResult({ mesh_reused: false }));
    } };
    return withViewportMesh(false, function () {
      return App.Calculate.run().then(function () {
        var warned = logged.findIndex(function (line) {
          return line[1].indexOf('Warning: the model has no mesh yet') !== -1;
        });
        T.ok(warned !== -1, 'the warning is in the log');
        T.ok(logged[warned][1].indexOf('global element size 2.5 m') !== -1,
             'and it names the global element size: ' + logged[warned][1]);
        T.ok(logged[warned + 1][1].indexOf('Meshing') === 0, 'then the run meshes');
      });
    });
  });
});

test('what the server did about the mesh is said when the page did not expect it', function () {
  return withCalculateStubs(function (logged) {
    App.Api = { post: function () {
      return Promise.resolve(calculationResult({ mesh_reused: false }));
    } };
    return withViewportMesh(true, function () {
      return App.Calculate.run().then(function () {
        T.ok(logged.some(function (line) {
          return line[1].indexOf('meshed the model again') !== -1;
        }), 'a mesh the server lost is said');
        logged.length = 0;
        App.Api = { post: function () {
          return Promise.resolve(calculationResult({ mesh_reused: true }));
        } };
        App.Viewport.hasMesh = function () { return false; };
        return App.Calculate.run();
      }).then(function () {
        T.ok(logged.some(function (line) {
          return line[1].indexOf('still had a mesh') !== -1;
        }), 'and so is a mesh the server still had');
      });
    });
  });
});

test('a deck case is run as it is, with no word about a mesh', function () {
  return withCalculateStubs(function (logged) {
    App.PROJECT = { deck: { name: 'imported' }, mesh: {} };
    App.Api = { post: function () { return Promise.resolve(calculationResult()); } };
    return withViewportMesh(false, function () {
      return App.Calculate.run().then(function () {
        T.ok(logged.some(function (line) { return line[1] === 'Running the deck with Kratos…'; }));
        T.ok(!logged.some(function (line) { return /mesh/i.test(line[1]); }));
      });
    });
  });
});
