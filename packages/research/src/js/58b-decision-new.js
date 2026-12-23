/* ---------- Decision table, typing rules in (spec/38) ----------
   The last row of the table is empty and ready to type in: a name, a value for each If, and what follows. Enter adds
   the rule as a note. A new If or Then column is named in its own heading. A note that is not a rule yet can take
   the row: drag it onto the table, or press it. Nothing is saved until the rule is added. */

/* a new column: p is 'c' for If and 'o' for Then, k its key in the draft, n the name typed over it,
   own: a person asked for it */
function dtCol(p, own) {
  return { p: p, n: '', k: 'new' + ++PL.cols, own: !!own };
}
/* what is typed so far: a name or the note it is for, the new columns, and the values by column */
function dtDraft(key, cs, os) {
  var D = PL.draft[key] || (PL.draft[key] = { id: '', name: '', v: {}, cols: [], say: '' }),
    need = function (p, have) {
      if (
        !have.length &&
        !D.cols.some(function (c) {
          return c.p === p;
        })
      )
        D.cols.push(dtCol(p));
    };
  /* a column that others have by now is no longer new */
  D.cols = D.cols.filter(function (c) {
    /* the column an empty table starts with goes once the table has one */
    if (!c.n) return c.own || !!D.v[c.k] || !(c.p === 'c' ? cs : os).length;
    if ((c.p === 'c' ? cs : os).indexOf(dtName(c.n)) < 0) return true;
    if (D.v[c.k]) D.v[c.p + ':' + dtName(c.n)] = D.v[c.k];
    return false;
  });
  need('c', cs);
  need('o', os);
  return D;
}
function dtName(s) {
  return String(s || '')
    .trim()
    .replace(/^(if|when|then)\s+/i, '')
    .toLowerCase();
}
/* the columns of one side: the table's own, then the new ones */
function dtSide(D, part, names) {
  return names
    .map(function (n) {
      return { k: part + ':' + n, n: n };
    })
    .concat(
      D.cols
        .map(function (c) {
          return { k: c.k, c: c };
        })
        .filter(function (x) {
          return x.c.p === part;
        }),
    );
}
function dtInput(key, id, label, value, hint, put) {
  var i = h('input', {
    type: 'text',
    class: 'dt-type',
    'data-dt': id,
    'aria-label': label,
    placeholder: hint,
    value: value || '',
  });
  i.value = value || '';
  i.addEventListener('input', function () {
    put(i.value);
  });
  plFocus(i, 'dt:' + key + ':' + id);
  return i;
}
/* headings for the new columns */
function dtNewHeads(D, key, part) {
  return dtSide(D, part, []).map(function (x) {
    var word = part === 'c' ? 'If' : 'Then';
    return h(
      'th',
      { class: part === 'c' ? 'dt-in' : 'dt-out' },
      word + ' ',
      dtInput(key, 'h' + x.k, word + ' what', x.c.n, part === 'c' ? 'risk' : 'review', function (v) {
        x.c.n = v;
      }),
    );
  });
}
function dtNewRow(D, key, cs, os, n) {
  var cell = function (x, part) {
      var name = x.n || 'the new column';
      return h(
        'td',
        { class: part === 'c' ? 'dt-in' : 'dt-out' },
        dtInput(
          key,
          x.k,
          (part === 'c' ? 'If ' : 'Then ') + name,
          D.v[x.k],
          part === 'c' ? 'any' : 'outcome',
          function (v) {
            D.v[x.k] = v;
          },
        ),
      );
    },
    side = function (part, names) {
      return dtSide(D, part, names).map(function (x) {
        return cell(x, part);
      });
    };
  return h(
    'tr',
    { class: 'dt-new' },
    td(String(n)),
    td(
      D.id
        ? h(
            'span',
            { class: 'dt-from' },
            D.name + ' ',
            h('button', {
              type: 'button',
              class: 'linkbtn',
              'aria-label': 'Do not use "' + D.name + '"',
              text: '\u00d7',
              onclick: function () {
                D.id = D.name = '';
                plDraw();
              },
            }),
          )
        : dtInput(key, 'name', 'Name of the rule', D.name, 'New rule', function (v) {
            D.name = v;
          }),
    ),
    side('c', cs),
    side('o', os),
  );
}
/* what the row would save, or why it can't yet */
function dtReady(D, cs, os) {
  var props = {},
    any = '',
    ends = 0,
    why = '';
  [
    ['c', cs],
    ['o', os],
  ].forEach(function (s) {
    dtSide(D, s[0], s[1]).forEach(function (x) {
      var v = String(D.v[x.k] || '').trim(),
        n = x.n || dtName(x.c.n);
      if (!n) {
        if (v) why = why || 'Name the column over "' + v + '".';
        return;
      }
      if (s[0] === 'c' && !any) any = 'if ' + n;
      if (!v) return;
      if (s[0] === 'o') ends++;
      props[(s[0] === 'c' ? 'if ' : 'then ') + n] = v;
    });
  });
  if (!why && !any) why = 'Name what the rule looks at, such as risk.';
  if (!why && !ends) why = 'Type what follows, under Then.';
  /* a rule that matches everything still names one thing it looks at */
  if (
    !Object.keys(props).some(function (k) {
      return k.indexOf('if ') === 0;
    })
  )
    props[any] = '-';
  return { why: why, props: props };
}
function dtAdd(D, key, scope, cs, os, n) {
  var got = dtReady(D, cs, os),
    name = String(D.name || '').trim() || 'Rule ' + n;
  D.say = got.why;
  if (got.why) {
    var say = document.querySelector('#view .dt-say');
    if (say) say.textContent = got.why;
    return;
  }
  var row =
    D.id &&
    planEls(scope).find(function (r) {
      return r.ref.id === D.id;
    });
  Promise.resolve()
    .then(function () {
      if (D.id && !row) throw new Error('That note is not on this page any more.');
      if (row)
        return setRoles(
          Object.keys(got.props).map(function (k) {
            return { row: row, role: k, src: 'p:' + k, value: got.props[k] };
          }),
          '"' + trunc(name, 40) + '" is a rule',
        );
      var pg = pageById(scope.page);
      if (!pg || pg.all) throw new Error('Press a note in the list first, to make it the rule.');
      return opsRun(
        plNoteOps(pg, name, { props: got.props }),
        'Rule "' + trunc(name, 40) + '" added',
      );
    })
    .then(function () {
      delete PL.draft[key];
      PL.focus = 'dt:' + key + ':name';
      plDraw();
    })
    .catch(handleErr);
}
/* the buttons under the table */
function dtNewBar(D, key, scope, cs, os, n) {
  var col = function (p, text) {
    return btn(text, function () {
      var c = dtCol(p, true);
      D.cols.push(c);
      PL.focus = 'dt:' + key + ':h' + c.k;
      plDraw();
    });
  };
  return h(
    'div',
    { class: 'row tl-ctl dt-bar' },
    btn(
      'Add the rule',
      function () {
        dtAdd(D, key, scope, cs, os, n);
      },
      'primary',
    ),
    col('c', '+ If'),
    col('o', '+ Then'),
    h('span', { class: 'small dt-say', role: 'status', text: D.say }),
  );
}
/* the notes that are not rules yet */
function dtWait(rows, key, D) {
  var use = function (r) {
    D.id = r.ref.id;
    D.name = r.title;
    PL.focus = 'dt:' + key + ':' + (document.querySelector('.dt-new .dt-in input') || { dataset: {} }).dataset.dt;
    plDraw();
  };
  return plWait({
    key: 'dt:' + key,
    title: 'Not rules yet',
    hint: 'Drag one onto the table, or press it, then type its If and Then.',
    rows: rows,
    scope: null,
    does: 'Make it a rule.',
    open: use,
    over: function (x, y) {
      var t = document.querySelector('#view table.dt'),
        r = t && t.getBoundingClientRect();
      if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
      return { el: t.querySelector('.dt-new'), say: 'Make it a rule' };
    },
    drop: use,
  });
}
