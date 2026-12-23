/* ---------- the buttons that place things on a slide (spec/53) ----------
   They do all that a drag does. There are nine places to move to, sizes, widths, and the way back. */
function sptSpot(cx, cy) {
  return function (q, r, size) {
    var side = size[0] === 1280 ? 64 : 22,
      top = size[0] === 1280 ? 44 : 20;
    q.x = [side, (size[0] - r.w) / 2, size[0] - side - r.w][cx];
    q.y = [top, (size[1] - r.h) / 2, size[1] - top - r.h][cy];
  };
}
var SPD_SPOTS = [
  ['\u2196', 'top left'],
  ['\u2191', 'top middle'],
  ['\u2197', 'top right'],
  ['\u2190', 'middle left'],
  ['\u2022', 'centre'],
  ['\u2192', 'middle right'],
  ['\u2199', 'bottom left'],
  ['\u2193', 'bottom middle'],
  ['\u2198', 'bottom right'],
];
function sptSize(by) {
  return function (q, r, size, o) {
    /* a picture has no letters: its width is its size */
    if (o.box.on === 'pic' || (o.part && o.part.node.matches('figure'))) q.w *= by;
    else q.k = Math.min(4, Math.max(0.4, Math.round(q.k * by * 100) / 100));
  };
}
function sptPlaceMenu() {
  var one = function (text, name, key, fn) {
    return slideBtn(
      text,
      'spot:' + key,
      function () {
        sptChange(fn, 'Moved on the slide');
      },
      { 'aria-label': name, title: name },
    );
  };
  return h(
    'div',
    { class: 'sld-spots', role: 'group', 'aria-label': 'Place on the slide' },
    SPD_SPOTS.map(function (x, i) {
      return one(x[0], 'Move to the ' + x[1], i, sptSpot(i % 3, Math.floor(i / 3)));
    }),
  );
}
function sptBar(deck, sl, face) {
  var row = h('div', { class: 'row sld-place', role: 'group', 'aria-label': 'Place on the slide' }),
    screen = deck.set.screen;
  if (!sptCan(deck) || !sl.pieces.length) return null;
  var o = sptNow(face),
    act = function (text, key, fn, msg, more) {
      return slideBtn(
        text,
        key,
        function () {
          sptChange(fn, msg);
        },
        more,
      );
    };
  if (!o) {
    if (!sptPlaced(sl, screen, sptSpots).length) return null;
    row.append(
      slideBtn('Back to the layout', 'clear', function () {
        sptFlush();
        sptClear(sl, screen);
      }),
    );
    return row;
  }
  if (o.box.parts.length) row.append(sptWhich(o));
  row.append(
    slideBtn(
      'Place',
      'place',
      function () {
        SPD.open = !SPD.open;
        render();
      },
      { 'aria-expanded': SPD.open ? 'true' : 'false' },
    ),
    act('Smaller', 'less', sptSize(1 / 1.1), 'Smaller on the slide'),
    act('Larger', 'more', sptSize(1.1), 'Larger on the slide'),
    act(
      'Narrower',
      'thin',
      function (q) {
        q.w -= 40;
      },
      'New width on the slide',
    ),
    act(
      'Wider',
      'wide',
      function (q) {
        q.w += 40;
      },
      'New width on the slide',
    ),
  );
  var back = sptBack(o);
  if (back)
    row.append(
      slideBtn('Back in place', 'home', function () {
        sptFlush();
        sptSave(o.box.page, o.box.id, back, 'Back in its place');
      }),
    );
  if (SPD.open) row.append(sptPlaceMenu());
  return row;
}
/* the whole thing, or one part of it */
function sptWhich(o) {
  return h(
    'div',
    { class: 'row sld-seg', role: 'group', 'aria-label': 'What to move' },
    [
      ['Whole', null],
      ['One part', o.part ? SPD.pick.part : 0],
    ].map(function (x) {
      var on = !!o.part === (x[1] !== null);
      return slideBtn(
        x[0],
        'which:' + x[0],
        function () {
          sptFlush();
          sptPick(o.box, x[1]);
          render();
        },
        { 'aria-pressed': on ? 'true' : 'false', class: 'btn small' + (on ? ' primary' : '') },
      );
    }),
  );
}
/* the element's places without the picked one; null when it sits where the flow puts it */
function sptBack(o) {
  var all = sptSpots(o.box.page, o.box.id),
    left = all.filter(function (q) {
      if (o.part) return q !== sptFind(all, o.box, o.screen, o.part, o.box.parts);
      return !sptOf(q, o.box, o.screen);
    });
  return left.length < all.length ? left : null;
}
