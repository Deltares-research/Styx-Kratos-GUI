/* ══════════════════════════════════════════════════════════════════
   water-command.js — `water`: set, show or remove the project's water level.

       water              the level, or that there is none
       water <level>      set it (metres, inside the model), e.g. `water -1.5`
       water off          remove it (also `none`, `remove`)

   A model is not born with a water level (core/model/templates.py `blank_project`): it has
   one when its author sets one, and this is where that is done. Once set, the level is
   also editable in the Selection explorer, as before. What the water weighs is not the
   level's: it is the water's (`Fluid.specific_weight`), edited under Water properties.

   This module only decides what was asked and what to send to
   `PUT /api/project/water`. It has no DOM in it, so the headless runner executes it
   (frontend/tests/test-water-command.js). Sending, and redrawing what comes back, is
   patches.js's `runWaterCommand`.
   ══════════════════════════════════════════════════════════════════ */

(function (App) {
  'use strict';

  var USAGE = 'Use `water <level>` to set it, e.g. water -1.5, or `water off` to remove it.';
  var REMOVE = ['off', 'none', 'remove'];

  function fixed(value) { return Number(value).toFixed(2); }

  /* `ctx` is `{water, domain, conditions}`: the project's current level (or null), its
     extents and, when given, its boundary conditions -- with no water pressure among
     them, setting a level says that it fixes no pressure by itself.
     Returns `false` for anything that is not this command; otherwise `{ok, message,
     body}`, where `body` is what to PUT, or null when there is nothing to send. */
  function command(text, ctx) {
    var words = String(text || '').trim().split(/\s+/);
    if ((words[0] || '').toLowerCase() !== 'water') return false;

    var water = ctx.water || null;
    var domain = ctx.domain || {};
    var arg = (words[1] || '').toLowerCase();

    if (!arg) {
      return { ok: true, body: null, message: water
        ? 'Water level: ' + fixed(water.y) + ' m.'
        : 'This model has no water level. ' + USAGE };
    }

    if (REMOVE.indexOf(arg) >= 0) return remove(water);

    var level = Number(words[1]);
    if (words.length > 2 || words[1] === '' || !isFinite(level)) {
      return { ok: false, body: null, message: '"' + words.slice(1).join(' ')
               + '" is not a water level. ' + USAGE };
    }
    // The property editor's own bounds (frontend/js/model.js `waterLevelEditor`): a level
    // outside the model describes nothing.
    if (typeof domain.y_bottom === 'number' && typeof domain.y_top === 'number'
        && (level <= domain.y_bottom || level >= domain.y_top)) {
      return { ok: false, body: null, message: 'The water level must lie between '
               + fixed(domain.y_bottom) + ' and ' + fixed(domain.y_top) + ' m.' };
    }
    // Everything else about an existing level is the user's and is kept. A new level
    // takes the server's defaults.
    var next = water ? Object.assign({}, water, { y: level }) : { y: level };
    var message = 'Water level set to ' + fixed(level) + ' m.';
    if (ctx.conditions && !ctx.conditions.some(function (c) {
      return c.kind === 'water_pressure';
    })) {
      message += ' It fixes no pressure by itself: add a water pressure condition in '
        + 'Model conditions > Water boundary conditions for pore pressures about it.';
    }
    return { ok: true, body: { water: next }, message: message };
  }

  /* `water off`, and the Delete of the selected water level (patches.js
     `deleteObject`), as `kratos-cli water P off`: what to PUT for the level `water`
     (or null) to go, in the same `{ok, message, body}` as `command`. */
  function remove(water) {
    if (!water) return { ok: true, body: null, message: 'There is no water level to remove.' };
    return { ok: true, body: { water: null }, message: 'Water level removed.' };
  }

  App.WaterCommand = { command: command, remove: remove };

})(window.App = window.App || {});
