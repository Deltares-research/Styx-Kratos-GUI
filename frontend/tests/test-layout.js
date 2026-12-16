(function () {
  /* The application shell as index.html lays it out: the right dock and its splitter
     are children of #app, after the command panel, so they can span the work area,
     the command splitter and the command panel. */
  function buildApp(selectionText) {
    var app = document.createElement('div');
    app.id = 'app';
    [['header', 'titlebar'], ['nav', 'menubar'], ['div', 'maintoolbar'], ['div', 'modetabs'],
     ['main', 'workarea'], ['div', 'split-cmd'], ['section', 'cmdpanel'],
     ['div', 'split-right'], ['aside', 'dock'], ['footer', 'statusbar']].forEach(function (part) {
      var child = document.createElement(part[0]);
      child.id = part[1];
      app.appendChild(child);
    });
    var workarea = app.querySelector('#workarea');
    ['aside', 'div', 'section'].forEach(function (tag) {
      workarea.appendChild(document.createElement(tag));
    });
    var dock = app.querySelector('#dock');
    var model = document.createElement('section');
    model.className = 'dock-panel';
    var selection = document.createElement('section');
    selection.className = 'dock-panel';
    var selectionBody = document.createElement('div');
    selectionBody.className = 'dock-body';
    selectionBody.textContent = selectionText || '';
    selection.appendChild(selectionBody);
    dock.appendChild(model);
    dock.appendChild(document.createElement('div'));
    dock.appendChild(selection);
    document.body.appendChild(app);
    return app;
  }

  test('a selected soil layer keeps the dock within its assigned rows', function () {
    var app = buildApp(Array(80).fill('Soil layer geometry property').join('\n'));
    try {
      var dock = document.getElementById('dock');
      T.ok(dock.scrollHeight <= dock.clientHeight,
           'selection content must scroll inside the dock rather than extend it');
      T.ok(app.scrollHeight <= app.clientHeight,
           'the dock must remain contained by the application frame');
      T.ok(dock.getBoundingClientRect().bottom <=
           document.getElementById('statusbar').getBoundingClientRect().top + 0.5,
           'the dock stops at the status bar');
    } finally {
      app.remove();
    }
  });

  test('the dock runs beside the work area and the command panel down to the status bar',
       function () {
    var app = buildApp('');
    try {
      var work = document.getElementById('workarea').getBoundingClientRect();
      var cmd = document.getElementById('cmdpanel').getBoundingClientRect();
      var dock = document.getElementById('dock').getBoundingClientRect();
      var status = document.getElementById('statusbar').getBoundingClientRect();
      T.ok(Math.abs(dock.top - work.top) < 0.5, 'the dock starts level with the work area');
      T.ok(Math.abs(dock.bottom - cmd.bottom) < 0.5, 'and ends level with the command panel');
      T.ok(Math.abs(dock.bottom - status.top) < 0.5, 'right above the status bar');
      T.ok(cmd.right <= dock.left, 'the command panel stops before the dock');
      T.ok(Math.abs(cmd.right - work.right) < 0.5, 'as wide as the work area');
      T.ok(Math.abs(status.right - dock.right) < 0.5, 'the status bar spans the full width');
    } finally {
      app.remove();
    }
  });

  test('a tall command panel cannot push the work area outside the application frame', function () {
    var root = document.documentElement;
    var previousHeight = root.style.getPropertyValue('--cmd-height');
    root.style.setProperty('--cmd-height', '460px');
    var app = buildApp('');

    try {
      T.ok(app.scrollHeight <= app.clientHeight,
           'the grid must constrain its command row instead of overflowing');
      T.ok(document.getElementById('workarea').clientHeight >= 120,
           'the work area must retain its minimum usable height');
    } finally {
      app.remove();
      root.style.setProperty('--cmd-height', previousHeight);
    }
  });
})();
