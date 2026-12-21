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
function dtTable(rules, cs, os, hit) {
  var head = h(
    'tr',
    null,
    h('th', { text: '#' }),
    h('th', { text: 'Rule' }),
    cs.map(function (k) {
      return h('th', { class: 'dt-in', text: 'If ' + k });
    }),
    os.map(function (k) {
      return h('th', { class: 'dt-out', text: 'Then ' + k });
    }),
  );
  var body = rules.map(function (x, i) {
    var on = hit.indexOf(x) >= 0;
    return h(
      'tr',
      { 'data-id': x.row.ref.id, class: on ? 'dt-hit' : null },
      td(String(i + 1) + (on ? ' \u2713' : '')),
      td(x.row.title),
      cs.map(function (k) {
        return dtCell(x, k, 'c');
      }),
      os.map(function (k) {
        return dtCell(x, k, 'o');
      }),
    );
  });
  return h('div', { class: 'scroll' }, h('table', { class: 'dt' }, h('thead', null, head), h('tbody', null, body)));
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
              (rules.indexOf(x) + 1) +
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
function dtFindings(chk, cs, rules) {
  var items = [];
  chk.clash.forEach(function (p) {
    items.push(
      'Rules ' +
        (rules.indexOf(p[0]) + 1) +
        ' and ' +
        (rules.indexOf(p[1]) + 1) +
        ' both match some cases and give different outcomes.',
    );
  });
  chk.gaps.slice(0, 8).forEach(function (c) {
    items.push('Not covered: ' + dtCaseText(c, cs) + '.');
  });
  if (chk.gaps.length > 8) items.push(chk.gaps.length - 8 + ' more cases are not covered.');
  if (chk.capped) items.push('Only the first ' + DT_CASES + ' cases were checked.');
  return items.length
    ? h(
        'ul',
        { class: 'dt-find' },
        items.map(function (t) {
          return h('li', { text: t });
        }),
      )
    : h('p', { class: 'small', text: 'Every case is covered once, and no rules clash.' });
}
function decisionView(scope) {
  var rows = planEls(scope),
    fit = PMODE_VIEW.decision.fit(rows);
  if (!fit.ok) return noFit('Decision table', fit.why);
  var key = scopeKey(scope),
    rc = viewRecipe(key, 'decision'),
    policy = rc.policy === 'first' ? 'first' : 'unique',
    rules = dtRules(rows),
    cs = dtCols(rules, 'c'),
    os = dtCols(rules, 'o'),
    vals = dtValues(rules, cs),
    tr = dtTry(rules, cs, os, vals, rc, key, policy),
    chk = dtCheck(rules, cs, os, policy);
  return sec(
    'Decision table',
    h('p', {
      class: 'sowhat',
      text:
        nOf(rules.length, 'rule', 'rules') +
        '. A rule is a thing with properties named "if \u2026" and "then \u2026". An empty condition matches anything. Select a cell to edit it.',
    }),
    segOf('Hit policy', DT_POLICY, policy, function (v) {
      setViewRecipe(key, 'decision', { policy: v });
    }),
    dtTable(rules, cs, os, tr.hit),
    tr.el,
    h('h3', { text: 'Checks' }),
    dtFindings(chk, cs, rules),
  );
}
regPlanView('decision', {
  label: 'Decision table',
  icon: 'table',
  fit: function (rows) {
    return dtRules(rows).length >= 2
      ? { ok: true, why: '' }
      : {
          ok: false,
          why: 'A decision table needs at least two rules: things with a property named "if \u2026" and one named "then \u2026".',
        };
  },
  render: function (scope) {
    return decisionView(scope);
  },
});
