/* Confidence and shaken marks on the canvas (spec/27).
   A thesis or assumption on a canvas says how sure it is, or that something under it broke. A note that became a
   claim carries the mark of the weakest one it became. The mark is worked out as the box is drawn, never saved.
   claimMark gives the words and claimMarkG the drawing, so any other view can show the same mark. */
var CLM = { items: null, rels: null, memo: null };
/* one memo while the records stay the same, so a canvas of claims walks each foundation once */
function claimMemo() {
  if (CLM.items !== I || CLM.rels !== R) CLM = { items: I, rels: R, memo: {} };
  return CLM.memo;
}
function claimMark(id, memo) {
  var c = itemById(id);
  if (!isClaim(c)) return null;
  if (settled(c)) {
    var s = vState(c),
      ok = TRUE_STATES.indexOf(s) >= 0,
      no = FALSE_STATES.indexOf(s) >= 0;
    return {
      k: ok ? 'ok' : no ? 'bad' : 'sure',
      level: ownLevel(c),
      text: (ok ? '\u2713 ' : no ? '\u2715 ' : '') + vName(c),
      why: 'Settled by a person.',
    };
  }
  var e = effLevel(id, memo || {});
  if (e.broken)
    return {
      k: 'bad',
      level: -1,
      text: '\u26a0 Shaken',
      why: 'It rests on ' + ((itemById(e.broken) || {}).name || 'something') + ', which broke.',
    };
  var held = e.level < ownLevel(c);
  return {
    k: held ? 'held' : 'sure',
    level: e.level,
    text: (held ? '\u2193 ' : '') + 'Sure: ' + confName(e.level).toLowerCase(),
    why: held
      ? 'Held back by ' + ((itemById(e.weak) || {}).name || 'what it rests on') + '.'
      : 'How sure this is, given what it rests on.',
  };
}
/* a small tag on the bottom edge of a box, in words as well as colour */
function claimMarkG(m, w, hh) {
  var tw = Math.ceil(textW(m.text, 11, true)) + 16;
  return s(
    'g',
    { class: 'clm clm-' + m.k, transform: 'translate(' + Math.round((w - tw) / 2) + ' ' + (hh - 9) + ')' },
    s('rect', { x: 0, y: 0, width: tw, height: 18, rx: 9 }),
    s('text', { x: tw / 2, y: 13, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 600 }, m.text),
  );
}
function claimMarkOn(g, m, b) {
  if (!g || !m) return g;
  g.append(claimMarkG(m, b.w, b.h));
  g.setAttribute('data-sure', m.k);
  var t = g.querySelector(':scope > title');
  if (!t) {
    t = s('title');
    g.append(t);
  }
  t.textContent = (t.textContent ? t.textContent + ' \u00b7 ' : '') + m.text.replace(/^\W+/, '') + '. ' + m.why;
  return g;
}
function noteMark(n) {
  return arr(n.itemIds)
    .concat(n.itemId || [])
    .map(function (id) {
      return claimMark(id, claimMemo());
    })
    .filter(Boolean)
    .sort(function (a, b) {
      return a.level - b.level;
    })[0];
}
(function () {
  var item = itemG,
    note = noteG;
  itemG = function (b) {
    var g = item.apply(this, arguments);
    return isClaim(b.o) ? claimMarkOn(g, claimMark(b.o.id, claimMemo()), b) : g;
  };
  noteG = function (b) {
    var g = note.apply(this, arguments);
    return b && b.o && (b.o.itemId || b.o.itemIds) ? claimMarkOn(g, noteMark(b.o), b) : g;
  };
})();
ctxAction({
  id: 'item.claim.ground',
  group: 'a',
  label: 'See what this rests on',
  when: function (t) {
    return t.kind === 'item' && isClaim(itemById(t.id));
  },
  run: function () {
    go('claims');
  },
});
