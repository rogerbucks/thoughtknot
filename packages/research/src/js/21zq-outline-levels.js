/* ---------- Outline: open and close branches, by level or one by one (spec/36). ----------
 Every branch has an arrow that hides or shows what is inside it. The buttons above the list set how deep the whole
 list opens. A closed branch says how many things it holds, so nothing is hidden in silence.
 This is one person's view of one page. It is kept in their settings, like a section folded on the page (49), and it
 changes no data. */
var OL = { root: '', busy: null, deep: 1 },
  OL_LEVELS = [
    [1, 'Sections'],
    [2, 'Groups'],
    [3, 'Notes'],
    [4, 'Inside notes'],
  ],
  /* Where notes hold notes through links (21zc), a section or a group is one more note, so the levels go by depth. */
  OL_DEPTHS = [
    [1, '1 level'],
    [2, '2 levels'],
    [3, '3 levels'],
    [4, 'All levels'],
  ],
  /* the first level at which a branch of each sort is open */
  OL_OPEN = { page: 1, sec: 2, group: 3, loose: 3, el: 4 };

function olLevel(root) {
  return pview(root || OL.root).olv || 4;
}
function olByDepth() {
  return ctnOn(T.id);
}
/* Does the level alone open this branch? By depth, each sub-page counts its own levels from one. */
function olOpens(n) {
  var level = olLevel(n.root);
  if (level === 4 || n.k === 'page') return true;
  return olByDepth() ? level > n.deep : level >= OL_OPEN[n.k];
}
/* branches opened or closed by hand, against what the level says */
function olFlips(root) {
  return pview(root).olf || [];
}
function olKey(n) {
  return n.k + ':' + (n.k === 'sec' ? n.pid + ':' : '') + n.id + (n.par ? '@' + n.par : '');
}
/* While a search marks its words, every branch is open, so a match is never out of sight (44b). */
function olSought() {
  return SQM.terms.length > 0 || !!SQM.id;
}
function olIsOpen(n) {
  return !!n.top || olSought() || olOpens(n) !== olFlips(n.root).indexOf(olKey(n)) >= 0;
}
function olToggle(n) {
  if (olSought()) sqmClear();
  return savePview(n.root, { olf: toggleIn(olFlips(n.root), olKey(n)) });
}
function olLevels(root) {
  var on = olSought() ? 4 : olFlips(root).length ? 0 : olLevel(root);
  return h(
    'div',
    { class: 'seg olLevels', role: 'group', 'aria-label': 'How much to show' },
    (olByDepth() ? OL_DEPTHS : OL_LEVELS).map(function (l) {
      return h('button', {
        type: 'button',
        class: 'btn small' + (l[0] === on ? ' primary' : ''),
        'aria-pressed': l[0] === on ? 'true' : 'false',
        'data-mv': 'ollevel:' + l[0],
        text: l[1],
        onclick: function () {
          if (olSought()) sqmClear();
          savePview(root, { olv: l[0], olf: [] });
        },
      });
    }),
  );
}
/* One line and what is under it. n says what the line is and where it sits; 21zr moves it by that.
   o: {words, more, after, cls, count, kids(), none} */
function olBranch(n, o) {
  n.root = OL.root;
  n.deep = OL.deep;
  var open = olIsOpen(n),
    key = 'ol:' + olKey(n) + ':fold',
    row = h(
      'div',
      { class: 'olRow' },
      olGrip(n),
      o.count && !n.top
        ? h('button', {
            type: 'button',
            class: 'olFold',
            'aria-expanded': open ? 'true' : 'false',
            'aria-label': (open ? 'Hide' : 'Show') + ' what is inside ' + trunc(n.name, 40),
            'data-mv': key,
            onclick: function () {
              olToggle(n);
            },
          })
        : h('span', { class: 'olDot', 'aria-hidden': 'true' }),
      h(
        'span',
        { class: 'olWords' },
        o.words,
        !open && o.count ? h('span', { class: 'olCount', text: o.count + ' inside' }) : null,
      ),
      h('span', { class: 'olActs' }, o.more, olMoves(n)),
    ),
    li = h('li', { class: o.cls || null, 'data-id': n.k === 'el' ? n.id : null }, row, o.after);
  row.__ol = n;
  row.addEventListener('keydown', olKeys);
  /* the empty end of a line is part of the line */
  row.addEventListener('click', function (e) {
    var line = row.querySelector('.edLine');
    if (line && (e.target === row || e.target.classList.contains('olWords'))) line.click();
  });
  if (open && o.count) {
    OL.deep = n.k === 'page' ? 1 : n.deep + 1;
    li.append(h('ul', null, o.kids()));
    OL.deep = n.deep;
  } else if (open && o.none) li.append(h('ul', null, h('li', { class: 'mute olNone', text: o.none })));
  return li;
}
outlineView = function (pg) {
  var s = sec(
    'Outline',
    h('p', {
      class: 'sowhat',
      text: 'This page and its sub-pages as one list. Click a line to edit it, or drag its handle to move it.',
    }),
    olLevels(pg.id),
    h('ul', { class: 'tree pagetree', onpointerdown: olGrab }, outlineOf(pg, 0)),
  );
  s.classList.add('olView');
  return s;
};
