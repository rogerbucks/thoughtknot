/* ---------- a live list over tables, on screen (spec/55) ----------
 The question stands above the answer as chips: what it starts from, its filters, its columns. Every choice is saved at
 once, with Undo, and nothing opens a form. A cell that shows one row's own value is edited here, in place. */
var TLU = { add: '', path: [], draft: null, sum: null };

/* a list from a table or a kind: picking one makes it at once */
function tlStart() {
  var kinds = {};
  I.forEach(function (i) {
    if (!tblOf(elmParent(i.id))) kinds[i.kind] = 1;
  });
  var tables = tlTables(),
    sel = h(
      'select',
      {
        id: 'tlstart',
        'aria-label': 'Start a list from',
        onchange: guard(function () {
          var v = sel.value;
          if (!v) return;
          return tlNew(v.charAt(0) === 't' ? { fromTable: v.slice(2) } : { fromKind: v.slice(2) }).then(render);
        }),
      },
      h('option', { value: '', text: 'Start from a table or a kind\u2026' }),
      h(
        'optgroup',
        { label: 'Tables' },
        tables.map(function (t) {
          return h('option', { value: 't:' + t, text: tlTableName(t) });
        }),
      ),
      h(
        'optgroup',
        { label: 'Every note of a kind' },
        Object.keys(kinds)
          .sort()
          .map(function (k) {
            return h('option', { value: 'k:' + k, text: kindName(k) });
          }),
      ),
    );
  return h('div', { class: 'row' }, sel);
}
function tlChipX(text, label, fn) {
  return h(
    'span',
    { class: 'tlChip' },
    h('span', { class: 'tlWord', text: text }),
    h('button', { type: 'button', class: 'tlX', 'aria-label': label, text: '\u00d7', onclick: fn }),
  );
}
function tlWithout(list, i) {
  return list.filter(function (x, j) {
    return j !== i;
  });
}
function tlOpenAdd(what) {
  TLU.add = TLU.add === what ? '' : what;
  TLU.path = [];
  TLU.draft = null;
  render();
}
function tlBar(ll) {
  var where = ll.where || [],
    ways = tlWays(tlPlace(ll, [])).filter(function (w) {
      return tlMany(ll, [w.step]);
    }),
    lines = h(
      'select',
      {
        'aria-label': 'One line for each',
        onchange: function () {
          tlSave(ll, { each: lines.value ? [JSON.parse(lines.value)] : [], by: null }, 'Change the lines');
        },
      },
      h('option', { value: '', text: 'One line per ' + (ll.fromTable ? tlOne(tlTableName(ll.fromTable)) : 'note') }),
      ways.map(function (w) {
        var v = JSON.stringify(w.step);
        return h('option', {
          value: v,
          text: 'One line per ' + tlOne(w.label),
          selected: JSON.stringify((ll.each || [])[0]) === v,
        });
      }),
    ),
    plus = function (what, label) {
      return h('button', {
        type: 'button',
        class: 'btn small',
        id: 'tladd-' + what,
        'aria-expanded': TLU.add === what ? 'true' : 'false',
        text: label,
        onclick: function () {
          tlOpenAdd(what);
        },
      });
    };
  return h(
    'div',
    { class: 'tlBar' },
    h(
      'div',
      { class: 'row' },
      h('b', { text: tlFrom(ll) }),
      where.map(function (c, i) {
        return tlChipX(tlWhereSay(ll, c), 'Remove the filter ' + tlWhereSay(ll, c), function () {
          tlSave(ll, { where: tlWithout(where, i) }, 'Remove a filter');
        });
      }),
      plus('where', '+ Filter'),
      plus('show', '+ Column'),
      ways.length ? lines : null,
      h('button', {
        type: 'button',
        class: 'btn small',
        id: 'tlsum',
        'aria-pressed': ll.sum ? 'true' : 'false',
        text: 'Summary',
        onclick: function () {
          tlSave(ll, { sum: ll.sum ? null : tlSumFirst(ll) }, ll.sum ? 'Show the rows' : 'Show a summary');
        },
      }),
    ),
    TLU.add === 'where' || TLU.add === 'show' ? tlPicker(ll, TLU.add) : null,
  );
}

/* ---------- the rows ---------- */
function tlListCell(ll, line, c) {
  var ends = tlEnds(ll, line, c),
    r = tlSpecRead(ll, c),
    place = tlPlace(ll, c.path);
  if (!ends.length && (c.path || []).length)
    return c.agg === 'count' ? h('span', { text: '0' }) : h('span', { class: 'tlGap', text: 'None' });
  if (!r && c.agg !== 'count') return h('span', { class: 'mute', text: '\u2013' });
  /* one row's own value is edited where it stands */
  if (c.col && !c.agg && ends.length === 1 && place.table) {
    var row = { id: ends[0], cells: (partRec(ends[0]) || {}).cells || {} };
    return tblInput(place.table, row, tlColIn(place.table, c.col));
  }
  if (!c.agg && !c.col && !c.key)
    return h(
      'div',
      { class: 'tlCell' },
      ends.map(function (id) {
        return tlChip(id);
      }),
    );
  var v = tlFold(ends, c);
  if (c.key === 'status' && Array.isArray(v))
    return h(
      'span',
      null,
      v
        .filter(function (x, i) {
          return v.indexOf(x) === i;
        })
        .map(pill),
    );
  return h('span', { class: 'tlVal', text: Array.isArray(v) ? v.map(tlShown).join(', ') : tlShown(v) });
}
function tlShown(v) {
  return typeof v === 'number' ? rlNum(v) : v === true ? 'yes' : v === false ? 'no' : String(v == null ? '' : v);
}
function tlTable(ll, lines, key) {
  var show = ll.show || [];
  if (!show.length) return h('p', { class: 'empty', text: 'No columns yet. Add one above.' });
  if (!lines.length) return h('p', { class: 'empty', text: 'No rows match. Try fewer filters.' });
  var totals = show.map(function (c) {
      return tlTotal(ll, lines, c);
    }),
    head = h(
      'tr',
      null,
      show.map(function (c, i) {
        var name = tlSpecSay(ll, c),
          on = ll.by === i;
        return h(
          'th',
          { scope: 'col', 'aria-sort': on ? (ll.desc ? 'descending' : 'ascending') : null },
          h('button', {
            type: 'button',
            class: 'tlHead',
            title: 'Sort by ' + name,
            text: name + (on ? (ll.desc ? ' \u2193' : ' \u2191') : ''),
            onclick: function () {
              tlSave(ll, { by: i, desc: on && !ll.desc }, 'Sort by ' + name);
            },
          }),
          h('button', {
            type: 'button',
            class: 'tlX tlDrop',
            'aria-label': 'Remove the column ' + name,
            text: '\u00d7',
            onclick: function () {
              tlSave(
                ll,
                { show: tlWithout(show, i), by: ll.by == null || on ? null : ll.by > i ? ll.by - 1 : ll.by },
                'Remove ' + name,
              );
            },
          }),
        );
      }),
    );
  var t = h(
    'table',
    { class: 'tktable tlList' },
    h('caption', { text: tlSay(ll) }),
    h('thead', null, head),
    h(
      'tbody',
      null,
      capRows(
        key,
        lines,
        function (l) {
          return h(
            'tr',
            { 'data-id': l.id, 'data-match': l.m || null },
            show.map(function (c) {
              return h('td', null, tlListCell(ll, l, c));
            }),
          );
        },
        show.length,
      ),
    ),
    totals.some(Boolean)
      ? h(
          'tfoot',
          null,
          h(
            'tr',
            null,
            totals.map(function (x) {
              return h('td', { text: x ? (x.how === 'count' ? 'All' : tlHow(x.how)) + ' ' + tlShown(x.v) : '' });
            }),
          ),
        )
      : null,
  );
  return scrolls(h('div', { class: 'tkTableScroll' }, t), tlSay(ll));
}
function tlView(ll) {
  if (ll.fromTable && !tblOf(ll.fromTable))
    return sec(ll.name, h('p', { class: 'empty', text: 'The table this list starts from was deleted. Restore it from the recycle bin to see the list again.' }), tlDropBtn(ll));
  var lines = tlLines(ll),
    trust = tlTrustSay(tlTrust(ll, lines)),
    name = h('input', {
      class: 'tlName',
      'aria-label': 'Name of this list',
      value: ll.name,
      maxlength: 200,
      onchange: function () {
        if (name.value.trim()) tlSave(ll, { name: name.value.trim() }, 'Rename the list');
      },
    });
  return sec(
    '',
    h('div', { class: 'row' }, name, tlDropBtn(ll)),
    ll.fromTable && tlGrain(ll.fromTable) ? h('p', { class: 'small mute', text: tlGrain(ll.fromTable) }) : null,
    tlBar(ll),
    h('p', {
      class: 'small mute tlTrust',
      role: 'status',
      text: nOf(lines.length, 'line', 'lines') + '. ' + trust + (ll.sum ? '' : ' Totals count each row once.'),
    }),
    ll.sum ? tlSummary(ll, lines) : tlTable(ll, lines, 'live:' + ll.id),
  );
}
function tlDropBtn(ll) {
  return btn(
    'Delete list',
    function () {
      LL.open = '';
      tlRun(dropOps([{ k: 'lls', o: recNow('livelists', ll.id) }]), 'Delete the list').catch(handleErr);
    },
    'danger',
  );
}
/* from an open table: a list that starts from it */
var tlOpen0 = tblOpen;
tblOpen = function (id) {
  var r = tlOpen0.apply(this, arguments),
    row = document.querySelector('#dlg .tkTableBox > .frow');
  if (row && tblOf(id))
    row.append(
      btn('Make a live list', function () {
        tlNew({ fromTable: id }).then(function () {
          closeModal();
          go('lists');
          render();
        }, handleErr);
      }),
    );
  return r;
};
