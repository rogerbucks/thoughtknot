/* ---------- the build's to-do list as cards (stream I) ----------
 The build carries BACKLOG.md, so the app shows what is open in this very version. Its first table shows as cards in
 columns, by status. The rest of the file follows as text. The cards are read each time and never saved. So they can't
 drift from the file, and they never double a workspace's own .Plan cards. A .Plan card of the open workspace with exactly the same title gets a
 link. Anything less sure gets none. */
var BLD_COLS = [
  ['Waits for a choice', /^waits|the owner tries/i],
  ['Under way', /under way|^partly|not merged|^the owner approved/i],
  ['Built', /^built/i],
  ['Open', /./],
];
var BLD_SEEN = {};
/* the rows of the first table with an Action and a Status column */
function bldRows(text) {
  var lines = String(text || '').split('\n'),
    at = lines.findIndex(function (l) {
      return /^\|/.test(l) && /\|\s*Action\s*\|/.test(l) && /\|\s*Status\s*\|/.test(l);
    }),
    out = [];
  if (at < 0) return out;
  var head = docCells(lines[at]);
  for (var i = at + 2; i < lines.length && /^\|/.test(lines[i]); i++) {
    var c = docCells(lines[i]),
      row = {};
    head.forEach(function (n, k) {
      row[n.toLowerCase()] = c[k] || '';
    });
    out.push(row);
  }
  return out;
}
/* the title is the first clause, and the rest is one press away */
function bldTitle(t) {
  var m = /^(?:Fix|Question): /.exec(t),
    from = m ? m[0].length : 0,
    at = t.slice(from).search(/[:.?](\s|$)/);
  return at < 0 ? t : t.slice(0, from + at + (t.charAt(from + at) === '?' ? 1 : 0));
}
function bldCol(row) {
  return BLD_COLS.find(function (c) {
    return c[1].test(row.status || 'Open');
  })[0];
}
function bldTwin(title) {
  var t = title.trim().toLowerCase();
  return T
    ? P.find(function (p) {
        return (
          String(p.action || '')
            .trim()
            .toLowerCase() === t
        );
      })
    : null;
}
function bldCard(row, path) {
  var title = bldTitle(row.action || ''),
    rest = (row.action || '')
      .slice(title.length)
      .replace(/^[:.]?\s*/, '')
      .trim(),
    twin = bldTwin(title);
  return h(
    'li',
    { class: 'kcard' },
    h('div', { class: 'small mute', text: (row.priority || 'Medium') + ' priority' }),
    h('p', null, h('b', null, docInline(title, path))),
    h('p', { class: 'small' }, docInline(row.status || '', path)),
    h(
      'details',
      { open: BLD_SEEN[title] ? '' : null },
      h('summary', {
        class: 'small',
        text: 'More',
        /* a redraw keeps an open card open. Noted on the press, since the toggle event comes too late for a redraw */
        onclick: function (e) {
          BLD_SEEN[title] = !e.target.parentNode.open;
        },
      }),
      rest ? h('p', { class: 'small' }, docInline(rest, path)) : null,
      row['why it matters']
        ? h('p', { class: 'small' }, h('b', { text: 'Why: ' }), docInline(row['why it matters'], path))
        : null,
    ),
    twin
      ? btn('Open the card in this workspace', function () {
          planGoCard(twin);
        })
      : null,
  );
}
function bldBoard(d, q) {
  var rows = bldRows(d.text).filter(function (r) {
    return (
      !q ||
      Object.keys(r).some(function (k) {
        return r[k].toLowerCase().indexOf(q) >= 0;
      })
    );
  });
  return h(
    'div',
    { class: 'kanban bldcards' },
    ['Open', 'Under way', 'Waits for a choice', 'Built'].map(function (name) {
      var mine = rows.filter(function (r) {
        return bldCol(r) === name;
      });
      return h(
        'section',
        { class: 'kcol', 'aria-label': name },
        h('h3', { text: name + ' (' + mine.length + ')' }),
        mine.length
          ? h(
              'ul',
              { class: 'navl' },
              mine.map(function (r) {
                return bldCard(r, d.path);
              }),
            )
          : null,
      );
    }),
  );
}
var docsBeforeCards = VIEWS.docs;
VIEWS.docs = function () {
  var root = docsBeforeCards.apply(this, arguments),
    d = docByPath(S.doc) || APP_DOCS[0],
    q = (S.docq || '').trim().toLowerCase(),
    table =
      d &&
      d.path === 'BACKLOG.md' &&
      [].find.call(root.querySelectorAll('.doc table'), function (t) {
        var h1 = t.querySelector('thead');
        return h1 && /Action/.test(h1.textContent) && /Status/.test(h1.textContent);
      });
  if (!table) return root;
  /* a search for the file's own words filters the cards, as it filters every table of the page */
  (table.closest('.scroll') || table).replaceWith(bldBoard(d, q && docText(d).indexOf(q) >= 0 ? q : ''));
  return root;
};
