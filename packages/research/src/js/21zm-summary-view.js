/* ---------- a summary on screen (spec/55) ----------
 Three choices stand above the table: what goes down, what goes across and what each cell shows.
 Each is saved at once, with Undo.
 Under them are the levels: roll up to a coarser group, or drill down to a finer one. */
function tlSumSay(ll, c) {
  if (!c) return 'Nothing';
  var part = TLS.parts.find(function (p) {
    return p[0] === c.part;
  });
  return tlSpecSay(ll, c) + (part && c.part !== 'day' ? ' by ' + part[1].toLowerCase() : '');
}
/* every group a summary can start with: a column here, or a link and the columns at its end */
function tlSumChoices(ll) {
  var out = [],
    add = function (c) {
      out.push(c);
    };
  tlReads(tlPlace(ll, [])).forEach(function (r) {
    if (r.key !== '' && r.type !== 'long') add(tlSpecOf([], r));
  });
  tlWays(tlPlace(ll, [])).forEach(function (w) {
    add({ path: [w.step], key: '' });
    tlReads(tlPlace(ll, [w.step])).forEach(function (r, i) {
      if (i && r.key !== '' && r.type !== 'long') add(tlSpecOf([w.step], r));
    });
    tlWays(tlPlace(ll, [w.step])).forEach(function (x) {
      /* straight back to where it came from says nothing new */
      if (!x.rel && !(x.step.back && x.step.back === w.step.col) && x.step.col !== w.step.back) add({ path: [w.step, x.step], key: '' });
    });
  });
  return out;
}
/* what a cell can show: how many rows, or a number worked out from them */
function tlSumVals(ll) {
  var out = [{ path: [], agg: 'count' }],
    nums = function (path) {
      tlReads(tlPlace(ll, path)).forEach(function (r) {
        if (r.type === 'number' || r.type === 'percent')
          (r.type === 'percent' ? ['avg', 'min', 'max'] : ['sum', 'avg', 'min', 'max']).forEach(function (a) {
            out.push(Object.assign(tlSpecOf(path, r), { agg: a }));
          });
      });
    };
  nums([]);
  tlWays(tlPlace(ll, [])).forEach(function (w) {
    out.push({ path: [w.step], agg: 'count' });
    nums([w.step]);
  });
  return out;
}
function tlSumPick(ll, which, label, list, none) {
  var cur = ll.sum[which],
    has = false,
    sel = h(
      'select',
      {
        id: 'tlsum-' + which,
        onchange: function () {
          var s = Object.assign({}, ll.sum);
          s[which] = sel.value ? JSON.parse(sel.value) : null;
          TLU.sum = null;
          tlSave(ll, { sum: s }, 'Change the summary');
        },
      },
      none ? h('option', { value: '', text: none }) : null,
      list.map(function (c) {
        var v = JSON.stringify(c),
          on = v === JSON.stringify(cur);
        has = has || on;
        return h('option', { value: v, selected: on, text: tlSumOpt(ll, c) });
      }),
    );
  if (cur && !has) sel.append(h('option', { value: JSON.stringify(cur), selected: true, text: tlSumSay(ll, cur) }));
  return h('label', { class: 'tlPick' }, h('span', { class: 'small mute', text: label }), sel);
}
function tlSumOpt(ll, c) {
  return c.agg === 'count' && !c.path.length ? 'How many ' + (ll.fromTable ? tlTableName(ll.fromTable) : 'notes') : tlSumSay(ll, c);
}
function tlLevels(ll, which, word) {
  var c = ll.sum[which];
  if (!c) return null;
  var to = function (x, label) {
      var s = Object.assign({}, ll.sum);
      s[which] = x.to;
      TLU.sum = null;
      tlSave(ll, { sum: s }, label);
    },
    d = tlDown(ll, c),
    ups = tlUps(ll, c);
  if (!d && !ups.length) return null;
  return h(
    'div',
    { class: 'row tlWays', role: 'group', 'aria-label': 'Levels ' + word },
    h('span', { class: 'small mute', text: 'Levels ' + word + ':' }),
    d
      ? btn('\u25be Drill down to ' + d.label, function () {
          to(d, 'Drill down to ' + d.label);
        })
      : null,
    ups.map(function (u) {
      return btn('\u25b4 Roll up to ' + u.label, function () {
        to(u, 'Roll up to ' + u.label);
      });
    }),
  );
}
function tlSumCell(ids, c, at, open) {
  if (!ids || !ids.length) return h('span', { class: 'tlGap', text: '\u2013', 'aria-label': 'Nothing here' });
  var t = { n: 0, open: 0 };
  ids.forEach(function (id) {
    if (!recNow('items', id)) return;
    t.n++;
    if (((partRec(id) || {}).status || 'not checked') === 'not checked') t.open++;
  });
  return h('button', {
    type: 'button',
    class: 'tlSumV' + (t.open ? ' open' : ''),
    'aria-expanded': open ? 'true' : 'false',
    title: nOf(ids.length, 'row', 'rows') + (t.open ? ', ' + t.open + ' not checked' : ''),
    'data-at': at,
    text: tlShown(tlSumVal(ids, c)) || '\u2013',
    onclick: function () {
      TLU.sum = open ? null : at;
      render();
    },
  });
}
function tlSummary(ll, lines) {
  var P = tlPivot(ll, lines),
    sum = ll.sum,
    choices = tlSumChoices(ll),
    wide = !!sum.across,
    cell = function (ids, at) {
      return h('td', null, tlSumCell(ids, sum.val, at, TLU.sum === at));
    },
    key = function (d, a) {
      return JSON.stringify([d.k, a.k]);
    };
  var table = h(
    'table',
    { class: 'tktable tlList tlSum' },
    h('caption', { text: tlSumOpt(ll, sum.val) + ' for each ' + tlSumSay(ll, sum.down) + (wide ? ' and ' + tlSumSay(ll, sum.across) : '') }),
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', { scope: 'col', text: tlSumSay(ll, sum.down) }),
        wide
          ? P.across.map(function (a) {
              return h('th', { scope: 'col', text: a.say });
            })
          : null,
        h('th', { scope: 'col', text: 'All' }),
      ),
    ),
    h(
      'tbody',
      null,
      capRows(
        'sum:' + ll.id,
        P.down,
        function (d) {
          return h(
            'tr',
            null,
            h('th', { scope: 'row', text: d.say }),
            wide
              ? P.across.map(function (a) {
                  return cell(P.cells[key(d, a)], key(d, a));
                })
              : null,
            cell(P.rows['k' + d.k], 'k' + d.k),
          );
        },
        P.across.length + 2,
      ),
    ),
    h(
      'tfoot',
      null,
      h(
        'tr',
        null,
        h('th', { scope: 'row', text: 'All' }),
        wide
          ? P.across.map(function (a) {
              return cell(P.cols['k' + a.k], 'a' + a.k);
            })
          : null,
        cell(P.all, 'all'),
      ),
    ),
  );
  return h(
    'div',
    null,
    h(
      'div',
      { class: 'row tlPicks' },
      tlSumPick(ll, 'down', 'Down', choices),
      tlSumPick(ll, 'across', 'Across', choices, 'Nothing'),
      tlSumPick(ll, 'val', 'Show', tlSumVals(ll)),
    ),
    tlLevels(ll, 'down', 'down'),
    tlLevels(ll, 'across', 'across'),
    scrolls(h('div', { class: 'tkTableScroll' }, table), 'Summary'),
    h('p', {
      class: 'small mute',
      text: 'Each row counts once. A dotted number has rows that are not checked. Press a number to see its rows.',
    }),
    tlBehind(ll, P),
  );
}
/* the rows behind the pressed number */
function tlBehind(ll, P) {
  var at = TLU.sum,
    ids = !at
      ? null
      : at === 'all'
        ? P.all
        : at.charAt(0) === 'k'
          ? P.rows[at]
          : at.charAt(0) === 'a'
            ? P.cols['k' + at.slice(1)]
            : P.cells[at];
  if (!ids) return null;
  var end = tlPlace(ll, ll.sum.val.path);
  return h(
    'div',
    { class: 'tlSide', id: 'tlbehind', role: 'region', 'aria-label': 'Rows behind this number' },
    h('h3', { text: nOf(ids.length, 'row', 'rows') + ' behind this number' }),
    grLazy(h('ul', { class: 'tlRows' }), ids, function (id) {
      return h(
        'li',
        { class: 'tlBack' },
        tlChip(id),
        end.table
          ? h('span', {
              class: 'small',
              text: tblCols(end.table)
                .slice(1)
                .filter(function (c) {
                  return !c.to && c.type !== 'long' && tlRead(id, { col: c.id }) !== '';
                })
                .map(function (c) {
                  return c.label + ': ' + tlShown(tlRead(id, { col: c.id }));
                })
                .join(', '),
            })
          : null,
        recNow('items', id) ? pill(tlRead(id, { key: 'status' })) : null,
      );
    }),
    btn('Close', function () {
      TLU.sum = null;
      render();
    }),
  );
}
