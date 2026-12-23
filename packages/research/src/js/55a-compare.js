/* ---------- Matrix view, part 2: the comparison grid, and the view itself (spec/38) ---------- */
var CMP_COLS = 24; // how many things are drawn at once; the rest follow as the table is scrolled sideways
function cmpKinds(rows) {
  var k = {};
  rows.forEach(function (r) {
    k[r.kind] = (k[r.kind] || 0) + 1;
  });
  return Object.keys(k).sort(function (a, b) {
    return k[b] - k[a];
  });
}
/* fields that at least two of the things have. Some properties are structure that other views read:
   conditions, outcomes, next steps and dependencies. They are left out, and so is a built-in field that is
   the same everywhere. */
var CMP_SKIP = /^p:((if|when|then)\s.+|next|then|next step|depends on|dependson|after)$/i;
function cmpFields(things) {
  return mxFields(things).filter(function (fd) {
    var have = things.filter(function (r) {
      return fd.get(r) !== '';
    });
    if (have.length < 2 || CMP_SKIP.test(fd.key)) return false;
    return (
      fd.key.indexOf('own:') !== 0 ||
      have.some(function (r) {
        return String(fd.get(r)) !== String(fd.get(have[0]));
      })
    );
  });
}
function cmpText(v) {
  return v === '' || v == null
    ? '\u2013'
    : Array.isArray(v)
      ? v.join(', ')
      : v === true
        ? 'Yes'
        : v === false
          ? 'No'
          : String(v);
}
/* the most common value in a row; a cell that differs from it is marked */
function cmpCommon(things, fd) {
  var n = {},
    best = '',
    most = 0;
  things.forEach(function (r) {
    var v = cmpText(fd.get(r));
    n[v] = (n[v] || 0) + 1;
    if (n[v] > most) ((most = n[v]), (best = v));
  });
  return Object.keys(n).length > 1 && most >= 2 ? best : null;
}
function cmpVaries(things, fd) {
  return things.some(function (r) {
    return cmpText(fd.get(r)) !== cmpText(fd.get(things[0]));
  });
}
function cmpEdit(r, fd) {
  openForm(
    fd.label + ': ' + trunc(r.title, 40),
    [
      {
        id: 'v',
        label: fd.label,
        value: fd.get(r) === '' ? '' : cmpText(fd.get(r)),
        type: /^own:(start|due)$/.test(fd.key) ? 'date' : 'text',
      },
    ],
    'Save',
    function (v) {
      var val = fd.key.indexOf('own:') === 0 ? v.v : typeof propVal === 'function' ? propVal(v.v) : v.v;
      if (fd.key === 'own:impact' || fd.key === 'own:pri') {
        var ok = ['High', 'Medium', 'Low'].find(function (x) {
          return x.toLowerCase() === String(v.v).toLowerCase();
        });
        if (!ok) throw new Error('Use High, Medium or Low.');
        val = ok;
      }
      return setRoles(
        [{ row: r, role: fd.key, src: fd.key, value: val }],
        fd.label + ' of "' + trunc(r.title, 40) + '" changed',
      );
    },
  );
}
function cmpCell(r, fd, common) {
  var t = cmpText(fd.get(r)),
    differs = common != null && t !== common;
  return h(
    'td',
    { class: differs ? 'cmp-diff' : null, 'data-id': r.ref.id },
    h(
      'button',
      {
        type: 'button',
        class: 'cmp-cell',
        'aria-label': fd.label + ' of ' + r.title + ': ' + t + (differs ? ', differs' : '') + '. Edit.',
        onclick: function () {
          cmpEdit(r, fd);
        },
      },
      t,
      differs ? h('span', { class: 'cmp-mark', text: ' \u2260' }) : null,
    ),
  );
}
function cmpGrid(rows, rc, key) {
  var kinds = cmpKinds(rows).filter(function (k) {
      return cmpFields(
        rows.filter(function (r) {
          return r.kind === k;
        }),
      ).length;
    }),
    kind = kinds.indexOf(rc.kind) >= 0 ? rc.kind : kinds[0],
    things = rows.filter(function (r) {
      return r.kind === kind;
    }),
    fields = cmpFields(things),
    only = !!rc.diff,
    shown = fields.filter(function (fd) {
      return !only || cmpVaries(things, fd);
    });
  var ks = h(
    'select',
    { 'aria-label': 'Compare' },
    kinds.map(function (k) {
      return h('option', { value: k, text: k });
    }),
  );
  ks.value = kind;
  ks.addEventListener('change', function () {
    setViewRecipe(key, 'matrix', { kind: ks.value });
  });
  var top = function (r) {
    return h('th', { 'data-id': r.ref.id, text: trunc(r.title, 30) });
  };
  /* every row uses the same key, so all rows and the head grow together */
  var cols = 'cmp:' + key + ':' + kind,
    head = h('tr', null, h('th', { text: 'Field' })),
    trs = shown.map(function (fd) {
      return h('tr', { 'data-field': fd.key }, h('th', { text: fd.label }));
    }),
    commons = shown.map(function (fd) {
      return cmpCommon(things, fd);
    }),
    n = 0,
    end = h('th'),
    more = function (to) {
      var next = things.slice(n, to);
      head.append.apply(head, next.map(top));
      trs.forEach(function (tr, i) {
        next.forEach(function (r) {
          tr.append(cmpCell(r, shown[i], commons[i]));
        });
      });
      n = to;
      GROWN[cols] = to;
      if (n < things.length) head.append(end);
      return n < things.length;
    };
  if (more(GROWN[cols] || CMP_COLS))
    growEnd(end, 0, function () {
      return more(n + CMP_COLS);
    });
  return h(
    'div',
    null,
    h(
      'div',
      { class: 'row tl-ctl' },
      h('label', { class: 'small' }, 'Compare ', ks),
      h(
        'label',
        { class: 'chk small' },
        h('input', {
          type: 'checkbox',
          checked: only,
          onchange: function (e) {
            setViewRecipe(key, 'matrix', { diff: e.target.checked });
          },
        }),
        'Only rows that differ',
      ),
    ),
    scrolls(
      h('div', { class: 'scroll' }, h('table', { class: 'cmp' }, h('thead', null, head), h('tbody', null, trs))),
      'Table: comparison',
    ),
    h('p', {
      class: 'small mute',
      text:
        nOf(things.length, 'thing', 'things') +
        ' side by side. \u2260 marks a value that differs from the most common one in its row.',
    }),
  );
}
var MX_MODES = [
  ['quad', '2 \u00d7 2'],
  ['grid', 'Comparison grid'],
];
/* it fits when some two fields are both set on two things; once both axes are chosen it stays */
function mxFitQuad(rows, rc) {
  var axes = mxAxes(rows, rc && [rc.x, rc.y]);
  if (axes.length < 2) return false;
  if (rc && rc.x && rc.y) return true;
  return axes.some(function (a, i) {
    return axes.slice(i + 1).some(function (b) {
      return mxShare(rows, a, b) >= 2;
    });
  });
}
function mxFitGrid(rows) {
  return cmpKinds(rows).some(function (k) {
    var t = rows.filter(function (r) {
      return r.kind === k;
    });
    return t.length >= 2 && cmpFields(t).length >= 2;
  });
}
function matrixView(scope) {
  var rows = planEls(scope),
    fit = PMODE_VIEW.matrix.fit(rows);
  if (!fit.ok) return noFit('Matrix', fit.why);
  var key = scopeKey(scope),
    rc = viewRecipe(key, 'matrix'),
    modes = MX_MODES.filter(function (m) {
      return m[0] === 'quad' ? mxFitQuad(rows, rc) : mxFitGrid(rows);
    }),
    mode = modes.some(function (m) {
      return m[0] === rc.mode;
    })
      ? rc.mode
      : modes[0][0];
  return sec(
    'Matrix',
    h('p', {
      class: 'sowhat',
      text:
        mode === 'quad'
          ? 'Things placed by two of their values. Drag a dot to change them, or select it to type them. Undo is in the message that follows.'
          : 'Things side by side, one column each. Select a value to edit it.',
    }),
    modes.length > 1
      ? segOf('Show as', modes, mode, function (v) {
          setViewRecipe(key, 'matrix', { mode: v });
        })
      : null,
    mode === 'quad' ? mxQuad(rows, rc, key) : cmpGrid(rows, rc, key),
  );
}
regPlanView('matrix', {
  label: 'Matrix',
  icon: 'matrix',
  fit: function (rows) {
    return mxFitQuad(rows) || mxFitGrid(rows)
      ? { ok: true, why: '' }
      : {
          ok: false,
          why: 'A matrix needs two things with two values that can be compared, such as impact and effort, or two things of one kind that share two fields.',
        };
  },
  render: function (scope) {
    return matrixView(scope);
  },
});
