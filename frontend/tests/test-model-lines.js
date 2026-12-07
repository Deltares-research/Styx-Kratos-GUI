/* The lines of the model a load or a boundary condition is drawn on, and the two
   snaps onto them (js/model-lines.js). Pure: no DOM, no three.js. */
(function () {
  var ML = function () { return App.ModelLines; };

  /* Two layers, 0..-10 and -10..-25, 50 m wide, as the build sends their sections. */
  function sections() {
    function rect(key, y0, y1) {
      return { key: key, positions: [0, y0, 0, 50, y0, 0, 50, y1, 0, 0, y1, 0],
               indices: [0, 1, 2, 0, 2, 3] };
    }
    return [rect('soil_L1', -10, 0), rect('soil_L2', -25, -10)];
  }

  function project() {
    return { dimension: 2, layers: [{ id: 'L1' }, { id: 'L2' }],
             lines: [{ id: 'line_1', points: [[10, -4], [20, -4], [20, -6]] }],
             beams: [{ id: 'pile', kind: 'beam', points: [[30, 2], [30, -12]] },
                     { id: 'off', kind: 'beam', active: false, points: [[40, 0], [40, -5]] },
                     { id: 'wall', kind: 'panel', points: [[45, 0], [45, -5]] }] };
  }

  test('the lines are the soil\'s, the drawn ones, and the live sheet piles when asked', function () {
    var plain = ML().edges(project(), {}, sections());
    var piled = ML().edges(project(), { piles: true }, sections());
    T.eq(piled.length - plain.length, 1, 'one live pile: not the switched-off one or a panel');
    T.ok(plain.some(function (e) { return e.a[1] === -4 && e.b[1] === -4; }), 'a drawn line');
    T.eq(ML().edges(null, {}, sections()), []);
    T.eq(ML().edges({ lines: [] }, {}, null).length, 0, 'before a build, only drawn lines');
  });

  test('primary snap: onto the nearest line, however far off', function () {
    var snap = ML().snapper(ML().edges(project(), { piles: true }, sections()));
    T.eq(snap([5, -1]), [5, 0], 'the ground');
    T.eq(snap([5, -8]), [5, -10], 'the layer boundary');
    T.eq(snap([15, -3.5]), [15, -4], 'a drawn line');
    T.eq(snap([30.5, 1]), [30, 1], 'a pile above the ground');
    T.eq(snap([25, -40]), [25, -25], 'from outside the model too');
  });

  test('secondary snap: with a snapping distance, along the line to a corner or grid', function () {
    var snap = ML().snapper(ML().edges(project(), {}, sections()));
    T.eq(snap([12.3, -3.9], 1), [12, -4], 'a grid crossing of the drawn line');
    T.eq(snap([19.6, -3.9], 1), [20, -4], 'the bend of the drawn line');
    T.eq(snap([19.4, -3.9], 1), [19, -4], 'or the grid crossing, when that is nearer');
    T.eq(snap([12.3, -3.9], null), [12.3, -4], 'with snapping off, only the primary snap');
  });

  test('a level snapper holds the second point at the height of the first', function () {
    var list = ML().edges(project(), {}, sections());
    var snap = ML().snapper(list, { level: true });
    T.eq(snap([15, -8]), [15, -10], 'the first point: the nearest line');
    T.eq(snap([15, -8], null, [[5, 0, 0]]), [15, 0], 'the second: level with the first');
    T.eq(snap([15, -5], null, [[12, -4, 0]]), [15, -4], 'on a drawn line as well');
    T.eq(snap([15, -8], null, [[20, -5, 0]]), [15, -10],
         'no level line at that height: the nearest line again');
  });

  test('follows: a drawing that stays on the lines, and one that cuts across', function () {
    var list = ML().edges(project(), {}, sections());
    T.eq(ML().follows(list, [[0, 0], [50, 0]]), true, 'the ground');
    T.eq(ML().follows(list, [[50, 0], [50, -10], [30, -10]]), true, 'around a corner');
    T.eq(ML().follows(list, [[10, -4], [20, -4], [20, -6]]), true, 'a drawn line');
    T.eq(ML().follows(list, [[25, 0], [25, -10]]), false, 'across the soil');
    T.eq(ML().follows(list, [[0, 0], [30, -10]]), false, 'from the ground to the boundary');
    T.eq(ML().follows(list, [[5, 0]]), true, 'one point on a line');
    T.eq(ML().follows([], [[5, 0]]), false, 'no lines');
  });

  test('drawn points: to the micrometre, a double click one point', function () {
    T.eq(ML().drawn([[1.00000004, 2, 0], [1, 2, 0], [3, 4, 0]]), [[1, 2], [3, 4]]);
  });

  test('no lines, no snapper', function () {
    T.eq(ML().snapper([]), null);
  });
})();
