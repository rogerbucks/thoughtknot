/* ---------- Outline: the ways to move a line (spec/36). ----------
 Each line has buttons for up, down, inside the one above, and out one level. Alt with an arrow key does the same.
 Each move is one change with Undo. */

/* ---------- doing it ---------- */
/* Runs a move once an edit that was open is saved. m: {run()} for pages, or {ops()}; m.into: the line it goes into */
function olDo(n, m) {
  if (!m || !canChange(T)) return Promise.resolve();
  if (ED.open && ED.open.blur) ED.open.blur();
  var said = 'Moved' + (m.into ? ' into "' + trunc(m.into.name, 40) + '"' : '');
  return Promise.resolve(OL.busy)
    .catch(function () {})
    .then(function () {
      OL.busy = null;
      return m.run ? m.run() : ordRun(m.ops, said);
    })
    .then(function () {
      /* what went into a closed branch must not vanish */
      if (m.into && !olIsOpen(m.into)) return olToggle(m.into);
    })
    .catch(handleErr);
}
function olTo(n, to, into) {
  return {
    into: into,
    ops: function () {
      return olElOps(n, to);
    },
  };
}
function olPlace(n, more) {
  return Object.assign({ pid: n.pid, cid: n.cid }, more);
}
/* beside another element: on the canvas, or among the parts of the same note */
function olBeside(n, d, after) {
  if (d.par) {
    var kids = elmKids(d.par).filter(function (k) {
      return k !== n.id;
    });
    return olTo(n, olPlace(d, { par: d.par, i: kids.indexOf(d.id) + (after ? 1 : 0) }));
  }
  var ids = d.list
    .map(function (e) {
      return e.id;
    })
    .filter(function (id) {
      return id !== n.id;
    });
  return olTo(n, olPlace(d, { g: d.g, before: after ? ids[ids.indexOf(d.id) + 1] || null : d.id }));
}
function olPageTo(n, parent, i, into) {
  return {
    into: into,
    run: function () {
      return navMovePage(n.id, { tid: T.id, parent: parent, i: i });
    },
  };
}

/* ---------- the buttons: up, down, in, out ---------- */
function olCanMove(n) {
  if (!canChange(T) || n.top || n.k === 'loose') return false;
  if (n.k !== 'el' || n.board) return true;
  var c = cById(n.cid);
  return canEditView(c) && c.kind !== 'kanban';
}
/* where a button takes a line, or null when it has nowhere to go */
function olStep(n, way) {
  var by = way === 'up' ? -1 : 1,
    prev = n.list && n.list[n.i - 1],
    side = way === 'up' || way === 'down',
    within = n.list && n.i + by >= 0 && n.i + by < n.list.length;
  if (n.k === 'page') {
    if (side)
      return within
        ? {
            run: function () {
              return navStep(n.id, by);
            },
          }
        : null;
    if (way === 'in')
      return prev ? olPageTo(n, prev.id, 1e6, { k: 'page', id: prev.id, name: prev.name, root: n.root }) : null;
    var up = pageById((pageById(n.id) || {}).parent);
    if (!up || up.id === n.root) return null;
    return olPageTo(n, up.parent || '', navSibs(T.id, up.parent || '', n.id).indexOf(up) + 1);
  }
  if (n.k === 'sec' || n.k === 'group')
    return side && within
      ? {
          ops: function () {
            var pg = pageById(n.pid);
            return n.k === 'sec' ? ordSectionOps(pg, n.cid, by) : ordGroupOps(pg, cById(n.cid), n.id, by);
          },
        }
      : null;
  return olStepEl(n, way, by, prev, within);
}
function olStepEl(n, way, by, prev, within) {
  if (!n.board) {
    if ((way !== 'up' && way !== 'down') || !within) return null;
    var next = way === 'up' ? prev : n.list[n.i + 2];
    return {
      ops: function () {
        return olRowOps(n, next && next.id);
      },
    };
  }
  if (way === 'in') {
    if (!prev || n.img || isImg(prev)) return null;
    return olTo(n, olPlace(n, { par: prev.id }), {
      k: 'el',
      id: prev.id,
      par: n.par,
      name: prev.kind ? prev.name : noteText(prev),
      root: n.root,
    });
  }
  if (way === 'out') return n.par ? olBeside(n, n.up, true) : n.g ? olTo(n, olPlace(n, { g: '' })) : null;
  if (n.par) return within ? olTo(n, olPlace(n, { par: n.par, i: n.i + by })) : null;
  if (!within && !(n.bi + by >= 0 && n.bi + by < n.bn)) return null;
  return {
    ops: function () {
      var pg = pageById(n.pid),
        c = cById(n.cid),
        to = ordStep(pg, c, n.id, by);
      return to ? ordMoveOps(pg, c, n.id, to.g, to.before) : [];
    },
  };
}
var OL_WAYS = [
  ['up', 'Move up', 'up', 'ArrowUp'],
  ['down', 'Move down', 'down', 'ArrowDown'],
  ['in', 'Move inside the one above', 'indent', 'ArrowRight'],
  ['out', 'Move out one level', 'outdent', 'ArrowLeft'],
];
function olMoves(n) {
  if (!olCanMove(n)) return null;
  return OL_WAYS.map(function (w) {
    var side = w[0] === 'up' || w[0] === 'down';
    /* sections and groups have no inside or outside to go to, and nor do the rows of a table */
    if (!side && (n.k === 'sec' || n.k === 'group' || (n.k === 'el' && !n.board))) return null;
    return h(
      'button',
      {
        type: 'button',
        class: 'btn small ghost olMv',
        title:
          w[1] +
          ' (' +
          (MAC ? '\u2325' : 'Alt+') +
          { up: '\u2191', down: '\u2193', in: '\u2192', out: '\u2190' }[w[0]] +
          ')',
        'aria-label': w[1] + ': ' + trunc(n.name, 40),
        'data-mv': 'ol:' + olKey(n) + ':' + w[0],
        disabled: !olStep(n, w[0]),
        /* the press keeps an open box open, so its words are saved before the move */
        onpointerdown: function (e) {
          if (ED.open) e.preventDefault();
        },
        onmousedown: function (e) {
          if (ED.open) e.preventDefault();
        },
        onclick: function () {
          olDo(n, olStep(n, w[0]));
        },
      },
      icon(w[2], 16),
    );
  });
}
function olKeys(e) {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('input,textarea')) return;
  var n = e.currentTarget.__ol,
    w = OL_WAYS.find(function (x) {
      return x[3] === e.key;
    });
  if (!w || !olCanMove(n)) return;
  /* Alt and Left is also the browser's Back */
  e.preventDefault();
  e.stopPropagation();
  olDo(n, olStep(n, w[0]));
}
