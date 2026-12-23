/* ---------- Decision table view, part 2: the table, its checks and the Try row (spec/38) ---------- */
var DT_POLICY = [
  ['unique', 'Unique: one rule per case'],
  ['first', 'First: the first rule that matches'],
];
function dtCell(x, name, part) {
  var cur = x[part][name],
    t = cur ? cmpText(cur.v) : '\u2013';
  return h(
    'td',
    { class: part === 'c' ? 'dt-in' : 'dt-out' },
    h(
      'button',
      {
        type: 'button',
        class: 'cmp-cell',
        'aria-label':
          (part === 'c' ? 'If ' : 'Then ') + name + ' for ' + x.row.title + ': ' + (cur ? t : 'any') + '. Edit.',
        onclick: function () {
          dtEdit(x, name, part);
        },
      },
      t,
    ),
  );
}
function dtTable(rules, cs, os, hit, D, key) {
  var head = h(
    'tr',
    null,
    h('th', { text: '#' }),
    h('th', { text: 'Rule' }),
    cs.map(function (k) {
      return h('th', { class: 'dt-in', text: 'If ' + k });
    }),
    dtNewHeads(D, key, 'c'),
    os.map(function (k) {
      return h('th', { class: 'dt-out', text: 'Then ' + k });
    }),
    dtNewHeads(D, key, 'o'),
  );
  var blank = function (part) {
    return dtSide(D, part, []).map(function () {
      return h('td', { class: part === 'c' ? 'dt-in' : 'dt-out' });
    });
  };
  var body = rules.map(function (x) {
    var on = hit.indexOf(x) >= 0,
      lacks = x.ok ? '' : Object.keys(x.c).length ? 'Needs a Then' : 'Needs an If';
    return h(
      'tr',
      { 'data-id': x.row.ref.id, class: on ? 'dt-hit' : null },
      td(String(x.n) + (on ? ' \u2713' : '')),
      td(x.row.title, lacks ? h('div', { class: 'small mute', text: lacks }) : null),
      cs.map(function (k) {
        return dtCell(x, k, 'c');
      }),
      blank('c'),
      os.map(function (k) {
        return dtCell(x, k, 'o');
      }),
      blank('o'),
    );
  });
  return scrolls(
    h(
      'div',
      { class: 'scroll' },
      h(
        'table',
        { class: 'dt' },
        h('thead', null, head),
        h('tbody', null, body, dtNewRow(D, key, cs, os, rules.length + 1)),
      ),
    ),
    'Table: rules',
  );
}
/* Try: pick a value per input and see the rule it meets, and what follows */
function dtTry(rules, cs, os, vals, rc, key, policy) {
  var inputs = rc.try || {},
    pickers = cs.map(function (k) {
      var s = h(
        'select',
        { 'aria-label': 'Try ' + k },
        h('option', { value: '', text: '(pick)' }),
        vals[k].map(function (v) {
          return h('option', { value: v, text: v });
        }),
      );
      s.value = inputs[k] || '';
      s.addEventListener('change', function () {
        var t = Object.assign({}, viewRecipe(key, 'decision').try || {});
        t[k] = s.value;
        setViewRecipe(key, 'decision', { try: t });
      });
      return h('label', { class: 'small' }, k + ' ', s);
    });
  var ready = cs.every(function (k) {
      return inputs[k];
    }),
    hit = ready
      ? rules.filter(function (x) {
          return dtMatches(x, inputs, cs);
        })
      : [];
  if (policy === 'first') hit = hit.slice(0, 1);
  var said = !ready
    ? 'Pick a value for each input.'
    : !hit.length
      ? 'No rule covers this case.'
      : hit
          .map(function (x) {
            return (
              'Rule ' +
              x.n +
              ' (' +
              x.row.title +
              '): ' +
              os
                .map(function (k) {
                  return k + ' = ' + (x.o[k] ? cmpText(x.o[k].v) : '\u2013');
                })
                .join(', ')
            );
          })
          .join('; ');
  return {
    hit: hit,
    el: h(
      'div',
      { class: 'dt-try' },
      h('div', { class: 'row tl-ctl' }, h('b', { text: 'Try a case: ' }), pickers),
      h('p', { class: 'dt-said', 'aria-live': 'polite', text: said }),
    ),
  };
}
function dtFindings(chk, cs) {
  var items = [];
  chk.clash.forEach(function (p) {
    items.push('Rules ' + p[0].n + ' and ' + p[1].n + ' both match some cases and give different outcomes.');
  });
  chk.gaps.forEach(function (c) {
    items.push('Not covered: ' + dtCaseText(c, cs) + '.');
  });
  if (chk.capped)
    items.unshift('There are too many cases to check them all. This check covers ' + DT_CASES + ' of them.');
  return items.length
    ? h(
        'ul',
        { class: 'dt-find' },
        growList('dtfind', items, function (t) {
          return h('li', { text: t });
        }),
      )
    : h('p', { class: 'small', text: 'Every case is covered once, and no rules clash.' });
}
function decisionView(scope) {
  var rows = planEls(scope),
    key = scopeKey(scope),
    rc = viewRecipe(key, 'decision'),
    policy = rc.policy === 'first' ? 'first' : 'unique',
    all = dtAll(rows),
    rules = all.filter(function (x) {
      return x.ok;
    }),
    cs = dtCols(all, 'c'),
    os = dtCols(all, 'o'),
    D = dtDraft(key, cs, os),
    vals = dtValues(rules, cs),
    tr = dtTry(rules, cs, os, vals, rc, key, policy),
    chk = dtCheck(rules, cs, os, policy);
  return sec(
    'Decision table',
    h('p', {
      class: 'sowhat',
      text: nOf(rules.length, 'rule', 'rules') + '. Type in the last row to add one. An empty If matches anything.',
    }),
    segOf('Hit policy', DT_POLICY, policy, function (v) {
      setViewRecipe(key, 'decision', { policy: v });
    }),
    plSide(
      h(
        'form',
        {
          'data-pltype': plAt(),
          onsubmit: function (e) {
            e.preventDefault();
          },
          onkeydown: function (e) {
            if (e.key !== 'Enter' || !e.target.matches('.dt-type')) return;
            e.preventDefault();
            dtAdd(D, key, scope, cs, os, all.length + 1);
          },
        },
        dtTable(all, cs, os, tr.hit, D, key),
        dtNewBar(D, key, scope, cs, os, all.length + 1),
      ),
      dtWait(
        rows.filter(function (r) {
          return !all.some(function (x) {
            return x.row === r;
          });
        }),
        key,
        D,
      ),
    ),
    rules.length ? [tr.el, h('h3', { text: 'Checks' }), dtFindings(chk, cs)] : null,
  );
}
regPlanView('decision', {
  label: 'Decision table',
  icon: 'table',
  fit: function (rows) {
    return { ok: dtRules(rows).length >= 2 };
  },
  render: function (scope) {
    return decisionView(scope);
  },
});
