/* Links typed as text, the window and the ways in (spec/59). The person types, sees at once what each line will make,
   and adds it all with one press. What was typed is kept until it is added, also when the window is closed. */
var LXB = { text: {}, c: null, at: null };
/* the ways to write, each a line to start from */
var LX_WAYS = [
  ['Arrow', 'Tea -> Coffee : replaces'],
  ['Words', 'Alice prefers tea'],
  ['Both ways', 'Alice <-> Bob : knows'],
  ['List', 'Alice: works on\n  - Launch plan\n  - Budget'],
  ['Check items', 'Shopping:\n  - [ ] Milk\n  - [x] Eggs'],
  ['Kind', 'Style guide is a document'],
];

/* a small picture of what the text makes: a box for each note, a line for each link */
function lxPicture(r) {
  var boxes = r.things;
  if (!boxes.length) return null;
  /* notes that are here already show too, so every link has both its ends */
  r = Object.assign(
    { links: r.links },
    lxPlaces(
      boxes.map(function (t) {
        return { key: t.key, w: TW, h: 44, own: 44 };
      }),
      r.links,
    ),
  );
  var svg = s('svg', {
      class: 'lx-pic',
      viewBox: '-12 -12 ' + (r.w + 24) + ' ' + (r.h + 24),
      'aria-hidden': 'true',
      style: 'max-height:' + Math.min(240, Math.round(r.h * 0.8 + 24)) + 'px',
    }),
    mid = function (k, way) {
      var q = r.at[k];
      return q && { x: q.x + (way * TW) / 2, y: q.y + q.h / 2 };
    };
  r.links.forEach(function (l) {
    var a = mid(l.from, 2),
      b = mid(l.to, 0);
    if (!a || !b) return;
    var dx = Math.max(40, Math.abs(b.x - a.x) / 2);
    svg.append(
      s('path', {
        d: 'M' + a.x + ' ' + a.y + 'C' + (a.x + dx) + ' ' + a.y + ' ' + (b.x - dx) + ' ' + b.y + ' ' + b.x + ' ' + b.y,
      }),
    );
  });
  boxes.forEach(function (t) {
    var q = r.at[t.key];
    svg.append(
      s('rect', { class: t.was ? 'lx-was' : null, x: q.x, y: q.y, width: TW, height: q.h, rx: 8 }),
      s('text', { x: q.x + 10, y: q.y + 24 }, trunc(t.name, 24)),
    );
  });
  return svg;
}
/* the same in words, a line for each link, checklist and note on its own */
function lxRows(r) {
  var name = {},
    linked = {},
    rows = [];
  r.things.forEach(function (t) {
    name[t.key] = t.name;
  });
  var row = function (icon_, words, tag) {
    var mark = tag ? [' ', h('span', { class: 'lx-tag', text: tag })] : null;
    rows.push(h('li', null, icon(icon_), h('span', null, words), mark));
  };
  r.links.forEach(function (l) {
    linked[l.from] = linked[l.to] = 1;
    row('connect', [
      h('b', { text: name[l.from] }),
      ' ' + (l.arrow === 'both' ? '\u2194' : l.arrow === 'none' ? '\u2014' : '\u2192') + ' ',
      l.label ? h('i', { text: l.label + ' ' }) : null,
      h('b', { text: name[l.to] }),
    ]);
  });
  r.lists.forEach(function (l) {
    linked[l.key] = 1;
    l.steps.forEach(function (st) {
      row('done', [h('b', { text: name[l.key] }), ': ' + st.text], st.done ? 'done' : 'to do');
    });
  });
  r.things.forEach(function (t) {
    if (t.kind) row('note', h('b', { text: t.name }), t.kind);
    else if (!linked[t.key]) row('note', h('b', { text: t.name }), t.was ? 'here already' : '');
  });
  return rows;
}
function lxShow(box, go, text) {
  var r = text.trim() ? lxPlan(text, LXB.c) : null,
    said = r && lxSaid(r);
  go.disabled = !r || !!r.err || r.empty;
  box.replaceChildren(
    h('p', {
      class: 'lx-said',
      role: 'status',
      text: !r
        ? 'What you type shows here before it is added.'
        : r.err || (said ? 'Makes ' + said + '.' : 'All of that is here already.'),
    }),
  );
  if (!r || r.err) return;
  var pic = lxPicture(r);
  if (pic) box.append(pic);
  box.append(h('ul', { class: 'lx-rows', 'aria-label': 'What each line makes' }, lxRows(r)));
}
/* at: where on the canvas it goes, or nothing for the middle of the view */
function lxOpen(c, at) {
  if (!canChange(T)) {
    toast('Only the person who shared this workspace can add to it.');
    return;
  }
  var key = T.id + '|' + c.cid,
    kept = LXB.text[key] || '',
    late = 0,
    box = h('div', { class: 'lx-out' }),
    err = h('p', { class: 'ferr', role: 'alert' }),
    ta = h('textarea', {
      id: 'lxText',
      rows: 6,
      spellcheck: 'true',
      placeholder: 'Alice prefers tea\nTea -> Coffee : replaces\n- [ ] Buy milk',
    }),
    go = h('button', { class: 'btn primary', type: 'button', id: 'lxAdd', text: 'Add to canvas' });
  LXB.c = c;
  ta.value = kept;
  var show = function () {
    LXB.text[key] = ta.value;
    err.textContent = '';
    clearTimeout(late);
    late = setTimeout(function () {
      lxShow(box, go, ta.value);
    }, 80);
  };
  var add = function () {
    if (go.disabled && !ta.value.trim()) return;
    go.disabled = true;
    clearTimeout(late);
    lxMake(ta.value, c, at)
      .then(function () {
        delete LXB.text[key];
        if (dlg.contains(ta)) dlg.close();
      })
      .catch(function (e) {
        /* the words stay in the window, so nothing typed is lost */
        go.disabled = false;
        err.textContent = (e && e.message) || String(e);
      });
  };
  ta.addEventListener('input', show);
  ta.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    if (!e.repeat) add();
  });
  go.addEventListener('click', add);
  var ways = LX_WAYS.map(function (w) {
    return h(
      'button',
      {
        type: 'button',
        class: 'lx-way',
        title: 'Add this example',
        onclick: function () {
          var v = ta.value.replace(/\s+$/, '');
          ta.value = (v ? v + '\n' : '') + w[1];
          show();
          ta.focus();
          /* the example is picked, so typing replaces it */
          ta.setSelectionRange(ta.value.length - w[1].length, ta.value.length);
        },
      },
      h('b', { text: w[0] }),
      h('code', { text: w[1].split('\n').slice(0, 2).join('\n') }),
    );
  });
  modal(
    'Type notes and links',
    h(
      'div',
      { class: 'stack lx-box' },
      h('div', { class: 'lx-ways', role: 'group', 'aria-label': 'Ways to write' }, ways),
      h('label', { for: 'lxText', text: 'One line for each. Mix the ways as you like.' }),
      h('div', { class: 'lx-two' }, ta, box),
      err,
      h(
        'div',
        { class: 'frow lx-go' },
        h('span', {
          class: 'small mute lx-hint',
          text: NAVKEY + 'Enter adds. A name already on this canvas is linked, not copied.',
        }),
        h('span', { class: 'sp' }),
        go,
      ),
    ),
  );
  dlg.classList.add('wide');
  lxShow(box, go, ta.value);
  ta.focus();
}

/* ---------- a note that already says it ---------- */
/* true when the words of a note hold a link or a check item */
function lxHas(n, c) {
  if (!n || n.type !== 'note' || !n.text || n.text.length > 4000) return false;
  var r = lxParse(noMarks(n.text), c);
  return r.links.length + r.lists.length > 0;
}
/* makes them beside the note. The note stays as it is. */
function lxFromNote(id, c) {
  var b = boxOf(id, c),
    n = cvRec(id);
  if (!b || !n) return Promise.resolve();
  var text = noMarks(n.text),
    r = lxPlan(text, c),
    x = b.x + b.w + 60,
    w = Math.max(r.w, TW),
    y = b.y,
    hit = function (q) {
      return q.x < x + w + 12 && q.x + q.w > x - 12 && q.y < y + r.h + 12 && q.y + q.h > y - 12;
    };
  for (var i = 0, all = allBoxes(id, c), q; i < 200 && (q = all.find(hit)); i++) y = q.y + q.h + 24;
  return lxMake(text, c, { x: x, y: y }).catch(handleErr);
}
/* pasted text is read this way only when at least half of its lines are arrows or check items */
function lxPasted(text, c) {
  var lines = String(text)
      .split('\n')
      .filter(function (l) {
        return l.trim();
      }),
    marked = lines.filter(function (l) {
      return /^\s*(?:[-*+]\s+)?\[[ xX]?\]\s/.test(l) || /\S\s*(?:[-=]+>|<[-=]+|[\u2192\u2190\u2194])\s*\S/.test(l);
    });
  if (!marked.length || marked.length * 2 < lines.length) return false;
  var r = lxParse(text, c, true);
  return r.links.length + r.lists.length > 0;
}

/* ---------- the ways in: Tools, the canvas menu, a note's menu and paste ---------- */
ctxAction({
  id: 'text.type',
  group: 'a',
  label: 'Type notes and links\u2026',
  when: function (t) {
    return t.kind === 'board';
  },
  run: function (t) {
    var p = svgPt(t.svg, { clientX: t.x, clientY: t.y });
    lxOpen(ctxBoardC(t), { x: Math.round(p.x), y: Math.round(p.y) });
  },
});
(function () {
  ICONS.typetext = 'M4 6h7M4 12h5M4 18h7M13 12h7M17 9l3 3-3 3';
  UI_TOOLS.push(['typetext', 'Type links', 'typetext']);
  var run0 = uiToolRun;
  uiToolRun = function (id) {
    if (id !== 'typetext') return run0.apply(this, arguments);
    uiStripClose();
    var bd = uiBoard();
    if (bd) lxOpen(bd.c);
    else toast('Open a canvas first.');
  };
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments),
      n = cvRec(id);
    if (n && canChange(T) && lxHas(n, c))
      A.extra = (A.extra || []).concat([
        uiAct('typetext', 'Make its notes and links', function () {
          uiMenuClose();
          lxFromNote(id, c);
        }),
      ]);
    return A;
  };
  var paste = cvPaste;
  cvPaste = function (text, c) {
    if (!canChange(T) || !lxPasted(text, c) || lxPlan(text, c, true).err) return paste.apply(this, arguments);
    return lxMake(text, c, null, true);
  };
})();
