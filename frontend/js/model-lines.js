/* ══════════════════════════════════════════════════════════════════
   model-lines.js — the lines of the model a load or a boundary condition is drawn on.

   A point load, a line load, a normal load, and a support or a water pressure drawn
   in the 2D section are always on a line the model already has: the soil's outer
   boundary (the ground, the floor and faces of a pit), a line between two soil bodies
   (a layer boundary, a line that splits the soil), a drawn line, and -- for what may
   act on a structure -- a sheet pile. They are drawn the way a flow boundary condition
   is (boundary-conditions.js `drawFlowBoundary`), with two snaps:

     1. Primary: every click, and every point typed as "x y", is moved onto the
        nearest of those lines, however far off it was made. There is nowhere else
        for it to go.
     2. Secondary: with snapping on, it then moves along that line to the nearest of
        its corners (where a line turns, ends or meets another) or of the points where
        it crosses a grid line of the snapping distance, within that distance
        (App.SurfaceWater.snapOnto). A corner of the soil, or a round coordinate, and
        still on the line.

   A line load is straight, so once its first end is placed its second snaps onto the
   lines that run straight on from the one the first is on only (`snapper`'s
   `straight`): along the ground, or up a slope.

   The clicks are on the lines; the straight stretches between them need not be: one
   from the ground straight down to a layer boundary cuts across the soil. `follows`
   tells, so a drawing that leaves the lines is refused with what to do instead.

   Pure, no DOM and no three.js: the drawing tools hand `snapper` to App.DrawInput.
   ══════════════════════════════════════════════════════════════════ */

var App = window.App || {};

App.ModelLines = (function () {

  var ON_LINE = 1e-3;   // metres a point may be off the line it is on
  var PROBES = 16;      // places each stretch is looked at by `follows`

  function segmentsOf(points) {
    var out = [];
    for (var i = 1; i < (points || []).length; i += 1) {
      out.push({ a: [points[i - 1][0], points[i - 1][1]], b: [points[i][0], points[i][1]] });
    }
    return out;
  }

  /* The sheet piles that are switched on: a wall panel and a member are 3D. */
  function livePiles(project) {
    return ((project && project.beams) || []).filter(function (beam) {
      return beam.active !== false && (beam.kind || 'beam') === 'beam';
    });
  }

  function builtSections() {
    return App.Viewport && App.Viewport.builtSections ? App.Viewport.builtSections() : null;
  }

  /* Every segment `{a, b}` something can be drawn along: the lines of the soil as
     built (App.SurfaceWater.geometryLines: its outer boundary and the lines between
     its bodies; none before a build), the drawn lines, and with `which.piles` the live
     sheet piles. `sections` are the build's (the viewport's when not given). */
  function edges(project, which, sections) {
    which = which || {};
    if (!project) return [];
    var out = [];
    var built = sections || builtSections();
    if (built && App.SurfaceWater && App.SurfaceWater.geometryLines) {
      out = App.SurfaceWater.geometryLines(built, App.SurfaceWater.soilKeys(project));
    }
    (project.lines || []).forEach(function (line) {
      out = out.concat(segmentsOf(line.points));
    });
    if (which.piles) {
      livePiles(project).forEach(function (pile) {
        out = out.concat(segmentsOf(pile.points));
      });
    }
    return out;
  }

  /* Whether `edge` lies level at the height `y`. */
  function levelAt(edge, y) {
    return Math.abs(edge.a[1] - y) <= ON_LINE && Math.abs(edge.b[1] - y) <= ON_LINE;
  }

  /* How far `p` is from the infinite line through `edge`. */
  function offLine(p, edge) {
    var dx = edge.b[0] - edge.a[0], dy = edge.b[1] - edge.a[1];
    var length = Math.sqrt(dx * dx + dy * dy);
    if (!length) return Infinity;
    return Math.abs((p[0] - edge.a[0]) * dy - (p[1] - edge.a[1]) * dx) / length;
  }

  /* The edges of `list` on a straight line with one that `point` is on: where a line
     load from `point` can run. Empty when `point` is on none. */
  function straightOn(list, point) {
    var carriers = list.filter(function (edge) {
      var near = App.SurfaceWater.nearestOn([edge], point[0], point[1]);
      return !!near && near.distance <= ON_LINE;
    });
    return list.filter(function (edge) {
      return carriers.some(function (carrier) {
        return offLine(edge.a, carrier) <= ON_LINE && offLine(edge.b, carrier) <= ON_LINE;
      });
    });
  }

  /* What App.DrawInput moves each point with (a tool's `snapPoint`): onto the nearest
     of `list` (`edges`), then with snapping on (`step`) along it to a corner or a grid
     crossing within `step` (App.SurfaceWater.snapOnto). `placed` are the points
     already placed; once there is one, with `options.level` only the level lines at
     its height are snapped onto, and with `options.straight` only the lines straight
     on from the one it is on -- a line load's second end -- unless there are none.
     Null when there is no line. */
  function snapper(list, options) {
    options = options || {};
    if (!list || !list.length || !App.SurfaceWater) return null;
    var corners = App.SurfaceWater.corners(list);
    return function (point, step, placed) {
      var use = list, cornerList = corners;
      if (options.level && placed && placed.length) {
        var y = placed[0][1];
        var flat = list.filter(function (edge) { return levelAt(edge, y); });
        if (flat.length) {
          use = flat;
          cornerList = corners.filter(function (c) { return Math.abs(c[1] - y) <= ON_LINE; });
        }
      } else if (options.straight && placed && placed.length) {
        var onward = straightOn(list, placed[0]);
        if (onward.length) {
          use = onward;
          cornerList = corners.filter(function (c) {
            var near = App.SurfaceWater.nearestOn(onward, c[0], c[1]);
            return !!near && near.distance <= ON_LINE;
          });
        }
      }
      var near = App.SurfaceWater.snapOnto(use, cornerList, point[0], point[1], step);
      // To the micrometre: a point on a sloping line is not worth its last few bits.
      return near ? [micro(near.point[0]), micro(near.point[1])] : null;
    };
  }

  /* Whether the polyline `points` runs along `list` all the way: each stretch is
     looked at in PROBES places, so one that cuts across the soil between two lines
     is caught however short. */
  function follows(list, points) {
    if (!list || !list.length || !points || !points.length) return false;
    function on(q) {
      var near = App.SurfaceWater.nearestOn(list, q[0], q[1]);
      return !!near && near.distance <= ON_LINE;
    }
    if (points.length === 1) return on(points[0]);
    for (var i = 1; i < points.length; i += 1) {
      var a = points[i - 1], b = points[i];
      for (var k = 0; k <= PROBES; k += 1) {
        var t = k / PROBES;
        if (!on([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])) return false;
      }
    }
    return true;
  }

  /* To the micrometre, as a snapped click is (draw-input.js `snapTo`). */
  function micro(value) { return Math.round(value * 1e6) / 1e6; }

  /* The drawn points as [x, y], to the micrometre, with a point that repeats the one
     before it dropped: a double click lands twice on one spot. */
  function drawn(points) {
    var out = [];
    (points || []).forEach(function (p) {
      var q = [micro(p[0]), micro(p[1])];
      var last = out[out.length - 1];
      if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
    });
    return out;
  }

  return { ON_LINE: ON_LINE, segmentsOf: segmentsOf, livePiles: livePiles, edges: edges,
           levelAt: levelAt, snapper: snapper, follows: follows, drawn: drawn,
           micro: micro };
})();
