/* ---------- picking a column or a filter by following links (spec/55) ----------
 The way so far reads as a trail. The table map shows it as a picture. At each stop the columns there can
 be picked, or another link followed. */
function tlPicker(ll, what) {
  var place = tlPlace(ll, TLU.path),
    many = tlMany(ll, TLU.path),
    say = tlPathSay(ll, TLU.path),
    done = function (f, label) {
      TLU.add = '';
      TLU.path = [];
      TLU.draft = null;
      return tlSave(ll, f, label);
    },
    show = function (c) {
      return done({ show: (ll.show || []).concat([c]) }, 'Add ' + tlSpecSay(ll, c));
    },
    path = TLU.path.slice(),
    go = function (p) {
      TLU.path = p;
      TLU.draft = null;
      render();
    };
  var box = h(
    'div',
    { class: 'tlSide', role: 'group', 'aria-label': what === 'show' ? 'Add a column' : 'Add a filter' },
    h(
      'div',
      { class: 'row tlCrumb' },
      h('button', { type: 'button', class: 'btn small ghost', text: tlFrom(ll), onclick: function () { go([]); } }),
      say.map(function (s, i) {
        return h('button', {
          type: 'button',
          class: 'btn small ghost',
          text: '\u203a ' + s,
          onclick: function () {
            go(path.slice(0, i + 1));
          },
        });
      }),
    ),
    tlMap(ll, path, go),
  );
  if (what === 'show') box.append(tlPickCols(ll, place, path, many, show));
  else box.append(tlPickWhere(ll, place, path, done));
  if (path.length < TLP.max) {
    var ways = tlWays(place);
    if (ways.length)
      box.append(
        h(
          'div',
          { class: 'row tlWays' },
          h('span', { class: 'small mute', text: 'Follow a link:' }),
          ways.map(function (w) {
            return btn(w.label + ' \u203a', function () {
              go(path.concat([w.step]));
            });
          }),
        ),
      );
  }
  return box;
}
function tlPickCols(ll, place, path, many, show) {
  return h(
    'div',
    { class: 'tlReads' },
    path.length && many
      ? btn('How many', function () {
          show({ path: path, agg: 'count' });
        })
      : null,
    tlReads(place).map(function (r) {
      var c = { path: path };
      if (r.col) c.col = r.col;
      else c.key = r.key;
      var one = btn(r.label, function () {
        show(c);
      });
      if (!many || (r.type !== 'number' && r.type !== 'percent' && r.type !== 'date')) return one;
      return h(
        'span',
        { class: 'tlHowS' },
        one,
        (r.type === 'date' ? ['min', 'max'] : ['min', 'max', 'avg', 'sum']).map(function (a) {
          return btn(
            r.type === 'date' ? (a === 'min' ? 'Earliest' : 'Latest') : tlHow(a),
            function () {
              show(Object.assign({}, c, { agg: a }));
            },
            'ghost',
          );
        }),
      );
    }),
  );
}
/* the ways to compare a column of this type */
function tlOpts(num) {
  return TLP_OPS.filter(function (o) {
    return num ? o[0] !== 'has' : !/[<>]/.test(o[0]);
  }).map(function (o) {
    return h('option', { value: o[0], text: o[1] });
  });
}
/* the box for a filter's value: its choices when the column has them, else a field of its type */
function tlValueBox(r, num, opts) {
  if (!opts)
    return h('input', { type: r.type === 'date' ? 'date' : num ? 'number' : 'text', step: 'any', 'aria-label': 'Value' });
  return h(
    'select',
    { 'aria-label': 'Value' },
    opts.map(function (x) {
      return h('option', { value: x, text: x });
    }),
  );
}
/* a filter: a column, how to compare, and the value. It is saved when the value is there. */
function tlPickWhere(ll, place, path, done) {
  var reads = tlReads(place),
    col = h(
      'select',
      { 'aria-label': 'Column to filter on' },
      reads.map(function (r, i) {
        return h('option', { value: i, text: r.label });
      }),
    ),
    op = h('select', { 'aria-label': 'How to compare' }),
    val = h('span'),
    get = function () {
      return '';
    };
  var add = function (c) {
    done({ where: (ll.where || []).concat([c]) }, 'Filter: ' + tlWhereSay(ll, c));
  };
  var fill = function () {
    var r = reads[+col.value],
      num = /^(number|percent|date)$/.test(r.type),
      opts = r.key === 'status' ? TRUST : r.type === 'bool' ? ['yes', 'no'] : r.options;
    op.replaceChildren.apply(op, tlOpts(num));
    if (!num && !opts) op.value = 'has';
    var inp = tlValueBox(r, num, opts);
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') send();
    });
    get = function () {
      return inp.value.trim();
    };
    /* a redraw while the filter is half written keeps what is there */
    inp.addEventListener('input', keep);
    val.replaceChildren(inp);
    hide();
  };
  var keep = function () {
    TLU.draft = { col: col.value, op: op.value, val: get() };
  };
  var hide = function () {
    val.hidden = /^(empty|full)$/.test(op.value);
  };
  var send = function (not) {
    var r = reads[+col.value],
      c = { path: path, op: op.value };
    if (r.col) c.col = r.col;
    else c.key = r.key;
    if (!val.hidden) {
      c.val = get();
      if (c.val === '') return toast('Give a value to compare with.');
    }
    if (not === true) c.not = true;
    add(c);
  };
  col.addEventListener('change', function () {
    fill();
    keep();
  });
  op.addEventListener('change', function () {
    hide();
    keep();
  });
  var was = TLU.draft;
  if (was && reads[+was.col]) col.value = was.col;
  fill();
  if (was) {
    op.value = was.op;
    val.firstChild.value = was.val;
    hide();
  }
  var last = path.length ? tlPathSay(ll, path).pop() : '';
  return h(
    'div',
    { class: 'tlReads' },
    path.length
      ? [
          btn('Has ' + last, function () {
            add({ path: path, op: 'some' });
          }),
          btn('Has no ' + last, function () {
            add({ path: path, op: 'some', not: true });
          }),
        ]
      : null,
    h('span', { class: 'row' }, col, op, val, btn('Add filter', send, 'primary'),
      path.length
        ? btn('None like this', function () {
            send(true);
          })
        : null,
    ),
  );
}
