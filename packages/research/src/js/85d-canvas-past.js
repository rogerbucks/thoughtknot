/* ---------- a canvas as it looked on a past date (spec/31) ----------
 The app keeps daily copies of the person's private records (85-backup). A copy holds every position, which the
 version history leaves out. So a whole canvas can be drawn from it, by the same code that draws the live one.
 While that one drawing is made, the records of the copy stand in for the live ones. Nothing else runs meanwhile.
 Nothing is written. The picture shown is a plain copy of the drawing, so it cannot be edited. */
var CVP = { open: 0, got: {} };
/* Draws canvas c from the rows of a daily copy. The result is {svg, boxes, links}, or null when it was not there yet. */
function cvpDraw(cols, tid, c) {
  var was = {},
    T0 = T,
    held = { sel: S.sel, multi: S.multi, from: S.from, fit: S.fit, tmpPos: S.tmpPos, connect: S.connect },
    place = placeLater,
    cid = c.cid || 'main';
  Object.keys(COLL).forEach(function (k) {
    was[k] = S[k];
    S[k] = (cols[COLL[k]] || []).map(function (r) {
      return Object.assign({}, r.data, { id: r.id, _home: r.home });
    });
  });
  /* notes kept with the items show among the notes (21za) */
  S.els = S.els.concat(S.items.filter(oneIsNote));
  S.items = S.items.filter(function (o) {
    return !oneIsNote(o);
  });
  try {
    placeLater = function () {};
    Object.assign(S, { sel: '', multi: [], from: '', fit: true, tmpPos: {}, connect: false });
    T = S.topics.find(function (t) {
      return t.id === tid;
    });
    wsLists(tid);
    if (!T) return null;
    /* the filter of that day, not of today */
    var rec = cid === 'main' ? null : cById(cid);
    if (cid !== 'main' && !rec) return null;
    if (rec) c = Object.assign({}, c, { filter: rec.filter || {} });
    var svg = boardSvg(c).querySelector('svg.board').cloneNode(true),
      boxes = {},
      links = 0;
    boardBoxes(c).forEach(function (b) {
      boxes[b.o.id] = { x: b.x, y: b.y, w: b.w, h: b.h };
    });
    R.concat(EL).forEach(function (l) {
      if (l.from && l.to && boxes[l.from] && boxes[l.to]) links++;
    });
    return { svg: svg, boxes: boxes, links: links };
  } finally {
    Object.keys(was).forEach(function (k) {
      S[k] = was[k];
    });
    Object.assign(S, held);
    placeLater = place;
    T = T0;
    wsLists(T && T.id);
    /* the drawing code remembers the last board it made, so the live one is drawn again */
    render();
  }
}
function cvpCount(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's');
}
/* what the canvas held then, and how it differs from now */
function cvpSays(past, live) {
  var then = Object.keys(past.boxes),
    since = Object.keys(live).filter(function (id) {
      return !past.boxes[id];
    }).length,
    gone = then.filter(function (id) {
      return !live[id];
    }).length,
    moved = then.filter(function (id) {
      var a = past.boxes[id],
        b = live[id];
      return b && (a.x !== b.x || a.y !== b.y);
    }).length,
    diff = [since ? since + ' added' : '', gone ? gone + ' taken off' : '', moved ? moved + ' moved' : ''].filter(
      Boolean,
    );
  return (
    cvpCount(then.length, 'note') +
    ' and ' +
    cvpCount(past.links, 'link') +
    '. ' +
    (diff.length ? 'Since then: ' + diff.join(', ') + '.' : 'Nothing has been added, taken off or moved since.')
  );
}
function cvpNow(c) {
  var out = {},
    rec = c.cid && c.cid !== 'main' && cById(c.cid);
  if (rec) c = Object.assign({}, c, { filter: rec.filter || {} });
  boardBoxes(c).forEach(function (b) {
    out[b.o.id] = { x: b.x, y: b.y };
  });
  return out;
}
/* a copy is read once while the window is open */
function cvpLoad(snap) {
  if (!CVP.got[snap.id])
    CVP.got[snap.id] = bkLoadSnap(snap).catch(function (e) {
      delete CVP.got[snap.id];
      throw e;
    });
  return CVP.got[snap.id];
}
function cvpWhen(snap) {
  return fmtWhen(snap.at);
}
/* one past day at a time: a slider over the days kept, with a button to each side */
function cvpView(c, snaps) {
  var tid = T.id,
    turn = ++CVP.open,
    at = snaps.length - 1,
    real = false,
    day = h('b', { id: 'cvpDay' }),
    says = h('p', { class: 'small', role: 'status', id: 'cvpSays' }),
    pic = h('div', { class: 'cvp-pic', tabindex: '0', role: 'region', 'aria-label': 'The canvas on that day' }),
    range = h('input', { type: 'range', min: 0, max: at, step: 1, value: at, 'aria-label': 'Day', id: 'cvpRange' }),
    size = btn('Actual size', function () {
      real = !real;
      fit();
    }),
    older = btn('\u2190 Earlier', function () {
      show(at - 1);
    }),
    newer = btn('Later \u2192', function () {
      show(at + 1);
    });
  function fit() {
    pic.classList.toggle('cvp-real', real);
    size.textContent = real ? 'Fit to window' : 'Actual size';
  }
  function show(n) {
    at = Math.max(0, Math.min(snaps.length - 1, n));
    var snap = snaps[at],
      mine = at;
    range.value = at;
    range.setAttribute('aria-valuetext', cvpWhen(snap));
    day.textContent = cvpWhen(snap);
    older.disabled = at === 0;
    newer.disabled = at === snaps.length - 1;
    return cvpLoad(snap)
      .then(function (b) {
        /* a slider moved on, a closed window or another workspace: this answer is for nobody */
        if (turn !== CVP.open || mine !== at || !dlg.contains(pic) || !T || T.id !== tid) return;
        var past = cvpDraw(b.collections, tid, c);
        size.disabled = !past;
        says.textContent = past ? cvpSays(past, cvpNow(c)) : 'This canvas did not exist yet on that day.';
        if (!past) return pic.replaceChildren();
        var vb = past.svg.getAttribute('viewBox').split(' ');
        past.svg.setAttribute('width', vb[2]);
        past.svg.setAttribute('height', vb[3]);
        past.svg.setAttribute('aria-label', 'The canvas on ' + cvpWhen(snap) + '. ' + says.textContent);
        /* inert works on an HTML element only, not on the drawing itself */
        pic.replaceChildren(h('div', { class: 'cvp-in', inert: '' }, past.svg));
      })
      .catch(function (e) {
        if (mine !== at) return;
        pic.replaceChildren();
        says.textContent = (e && e.message) || 'That day could not be read.';
      });
  }
  range.addEventListener('input', function () {
    show(+range.value);
  });
  modal(
    'Canvas on a past date',
    h(
      'div',
      { class: 'stack' },
      h('div', { class: 'row cvp-bar' }, older, range, newer, day, h('span', { class: 'sp' }), size),
      says,
      pic,
      h('p', {
        class: 'small mute',
        text:
          'To look at only: nothing here changes your canvas. ' +
          (cvpShared(tid) ? 'Shared notes are not in the daily copies, so they are missing here. ' : '') +
          'To bring a day back, use Backup and restore.',
      }),
    ),
  );
  dlg.classList.add('wide');
  return show(at);
}
function cvpShared(tid) {
  return S.els.concat(S.items).some(function (o) {
    return o.topic === tid && o._home && o._home !== 'p';
  });
}
function cvpOpen(c) {
  CVP.got = {};
  return bkSnaps().then(function (snaps) {
    if (T && T._home && T._home !== 'p')
      return toast('The daily copies hold your private workspaces only, and this one is shared.');
    if (!snaps.length) return toast('No past day is kept yet. The app keeps a copy each day you use it.');
    return cvpView(c, snaps);
  });
}
/* found by search on every canvas, and in the menu of an empty spot in the older interface */
(function () {
  var cmds = uiCommands;
  uiCommands = function () {
    var out = cmds.apply(this, arguments),
      on = T && SH.raw && uiBoard();
    if (on)
      out.push({
        label: 'See this canvas on a past date',
        hint: 'Canvas',
        icon: 'boards',
        run: guard(function () {
          return cvpOpen(on.c);
        }),
      });
    return out;
  };
})();
ctxAction({
  id: 'board.past',
  group: 'y',
  label: 'See it on a past date\u2026',
  when: function (t) {
    return t.kind === 'board' && !!SH.raw && !!T;
  },
  run: function (t) {
    return cvpOpen(t.svg.__c || ctxBoardC(t));
  },
});

/* ---------- which daily copies are kept ---------- */
/* The newest 7, then the last of each week for 4 weeks, and of each month for 12. The older ones share a set space,
   and the oldest go first when it is full. */
var KEEP = { weeks: 4, months: 12, old: 10 * 1024 * 1024 };
function bkKeep(snaps) {
  var all = snaps.slice().sort(function (a, b) {
      return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
    }),
    weeks = {},
    months = {},
    size = 0,
    full = false;
  return all
    .filter(function (s, i) {
      if (i < BK.keep) return true;
      var t = Date.parse(s.at) || 0,
        w = Math.floor((t / 86400000 + 3) / 7),
        m = String(s.at).slice(0, 7),
        want = false;
      if (!weeks[w] && Object.keys(weeks).length < KEEP.weeks) want = weeks[w] = true;
      if (!months[m] && Object.keys(months).length < KEEP.months) want = months[m] = true;
      if (!want || full) return false;
      size += s.bytes || (s.parts || 0) * BK.part;
      full = size > KEEP.old;
      return !full;
    })
    .reverse();
}
if (window.__calls && window.__store)
  window.__cvp = { draw: cvpDraw, open: cvpOpen, keep: bkKeep, now: cvpNow, CVP: CVP };
