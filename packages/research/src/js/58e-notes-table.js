/* ---------- Table of a page's own notes (spec/38) ----------
   A page with no smart template shows every note and to-do in rows, with a column for each field any of them has.
   Press a cell to set that value on the note, with Undo. A new field is a column of its own at once. */
function ntDates(r, role) {
  var v = r[role],
    label = role === 'start' ? 'Start' : 'Due';
  return h(
    'td',
    { 'data-id': r.ref.id, class: 'nt-day' },
    h('button', {
      type: 'button',
      class: 'cmp-cell',
      'aria-label': label + ' of ' + r.title + ': ' + (dayLabel(v) || 'none') + '. Edit.',
      text: dayLabel(v) || '\u2013',
      onclick: function () {
        datesForm(r);
      },
    }),
  );
}
/* a next step is kept as the note's id, and reads as its name */
function ntText(r, f, rows) {
  var t = cmpText(f.get(r));
  if (f.label.toLowerCase() !== 'next') return t;
  var to = rows.filter(function (x) {
    return x.ref.id === t;
  })[0];
  return to ? to.title : t;
}
function ntCell(r, f, rows) {
  if (!mxTakes(r, f)) return h('td', { class: 'mute' });
  var t = ntText(r, f, rows);
  return h(
    'td',
    { 'data-id': r.ref.id },
    h('button', {
      type: 'button',
      class: 'cmp-cell',
      'aria-label': f.label + ' of ' + r.title + ': ' + t + '. Edit.',
      text: t,
      onclick: function () {
        mxEditFields(r, [f]);
      },
    }),
  );
}
function ntView(pg) {
  var scope = { page: pg.id },
    key = scopeKey(scope),
    rc = viewRecipe(key, 'smart'),
    rows = planEls(scope),
    fields = mxFields(rows);
  (rc.cols || []).forEach(function (k) {
    var f = mxField(rows, k);
    if (
      f &&
      !fields.some(function (x) {
        return x.key === f.key;
      })
    )
      fields.push(f);
  });
  var add = btn('New field', function () {
    openForm('New field', [{ id: 'name', label: 'Name', placeholder: 'Risk' }], 'Add', function (v) {
      var name = String(v.name || '').trim();
      if (!name) throw new Error('Give the field a name.');
      setViewRecipe(key, 'smart', { cols: (rc.cols || []).concat('p:' + name) });
    });
  });
  var heads = ['Note', 'Start', 'Due'].concat(
    fields.map(function (f) {
      return f.label;
    }),
  );
  return sec(
    'Table',
    rows.length
      ? tbl(
          heads,
          capRows(
            'notes:' + pg.id,
            rows,
            function (r) {
              return h(
                'tr',
                { 'data-id': r.ref.id },
                h('th', { scope: 'row', class: 'nt-name', text: r.title }),
                ntDates(r, 'start'),
                ntDates(r, 'end'),
                fields.map(function (f) {
                  return ntCell(r, f, rows);
                }),
              );
            },
            heads.length,
          ),
        )
      : h('p', { class: 'empty', text: 'No notes on this page yet.' }),
    h('div', { class: 'row tl-ctl' }, rows.length ? add : null, plAdd(scope)),
  );
}
