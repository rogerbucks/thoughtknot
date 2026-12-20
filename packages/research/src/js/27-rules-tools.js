/* ---------- rules: order and contradiction check ---------- */
function allRules() {
  var std = RULES.map(function (r) {
    return { key: 's' + r[0], num: String(r[0]), pri: r[1], text: r[2], src: 'Standard' };
  });
  var own = (T.rules || []).map(function (x, i) {
    return {
      key: 't' + i + ':' + x.text.slice(0, 20),
      num: 'T' + (i + 1),
      pri: x.pri,
      text: x.text,
      src: 'This topic',
    };
  });
  var all = std.concat(own),
    order = (T.ruleOrder || []).filter(function (k) {
      return all.some(function (r) {
        return r.key === k;
      });
    });
  all.forEach(function (r) {
    if (order.indexOf(r.key) < 0) order.push(r.key);
  });
  return order.map(function (k) {
    return all.find(function (r) {
      return r.key === k;
    });
  });
}
function moveRule(i, d) {
  var keys = allRules().map(function (r) {
      return r.key;
    }),
    j = i + d;
  if (j < 0 || j >= keys.length) return;
  var t = keys[i];
  keys[i] = keys[j];
  keys[j] = t;
  return patch('topics', T.id, { ruleOrder: keys });
}
function checkRules() {
  var rs = allRules(),
    body = h(
      'div',
      null,
      h('p', { class: 'mute', text: 'Claude is reading every rule, in your order. This takes about a minute.' }),
    );
  modal('Checking the rules', body);
  var p =
    'You check a rule set for a research board. Find contradictions (two rules that cannot both be followed), paradoxes, rules that undercut each other, gaps, and order problems (a rule that depends on one listed after it). Every finding must quote the rules involved by number as a test. Without a test, mark kind "opinion". Do not invent problems.\nRules in reading order:\n' +
    rs
      .map(function (r) {
        return r.num + ' [' + r.pri + ', ' + r.src + '] ' + r.text;
      })
      .join('\n') +
    '\nReturn ONLY JSON: {"summary":"one sentence","findings":[{"severity":"High|Medium|Low","rules":["n","n"],"issue":"","test":"","suggestion":"","kind":"finding|opinion"}]}';
  ask(p, { modelTier: 'complex', cache: false })
    .then(function (r) {
      var d = r.data || {};
      S.ruleCheck = {
        ts: now(),
        summary: str(d.summary),
        findings: arr(d.findings)
          .slice(0, 15)
          .map(function (f) {
            return {
              severity: str(f && f.severity) || 'Medium',
              rules: arr(f && f.rules)
                .map(String)
                .join(', '),
              issue: str(f && f.issue),
              test: str(f && f.test),
              suggestion: str(f && f.suggestion),
              kind: (f && f.kind === 'opinion') || !str(f && f.test) ? 'opinion' : 'finding',
            };
          })
          .filter(function (f) {
            return f.issue;
          }),
      };
      dlg.close();
      render();
    })
    .catch(function (e) {
      body.replaceChildren(h('p', { text: (e && e.message) || 'The check failed.' }));
      handleErr(e);
    });
}
function fixRule(f) {
  var nums = f.rules.split(/[ ,]+/).filter(Boolean),
    rs = allRules(),
    first = rs.findIndex(function (r) {
      return nums.indexOf(r.num) >= 0;
    });
  var rules = (T.rules || []).concat([
      { pri: f.severity === 'High' ? 'High' : 'Medium', text: f.suggestion, why: 'Fixes: ' + f.issue },
    ]),
    nk = 't' + (rules.length - 1) + ':' + f.suggestion.slice(0, 20);
  var order = rs.map(function (r) {
    return r.key;
  });
  order.splice(first >= 0 ? first + 1 : order.length, 0, nk);
  return patch('topics', T.id, { rules: rules, ruleOrder: order })
    .then(function () {
      return put('plans', uid(), {
        topic: T.id,
        pri: f.severity === 'High' ? 'High' : 'Medium',
        action: 'Propose standard change for rules ' + f.rules + ': ' + trunc(f.suggestion, 200),
        why: f.issue + ' A topic rule now covers it here; the standard itself changes only through the repo.',
        where: 'standard/SKILL.md',
        when: '',
        status: 'Proposed',
        note: '',
        createdAt: now(),
      });
    })
    .then(function () {
      f.fixed = true;
      bev('You fixed a rule conflict (' + f.rules + ') with a topic rule: "' + trunc(f.suggestion, 120) + '"');
      toast('Fixed: topic rule added after rule ' + (nums[0] || '') + ', and a standard change proposed on .Plan.');
      render();
    });
}
function rulesTools() {
  if (!T) return null;
  var rs = allRules(),
    rc = S.ruleCheck;
  return sec(
    'Rule order and checks',
    h('p', {
      class: 'sowhat',
      text: 'Put the rules in the order you want them read, then have Claude check the whole set for contradictions. Standard rules keep their numbers.',
    }),
    h(
      'div',
      { class: 'row' },
      h('button', {
        class: 'btn primary',
        type: 'button',
        disabled: !S.sample,
        onclick: checkRules,
        text: 'Check rules for contradictions',
      }),
      T.ruleOrder
        ? btn(
            'Reset to standard order',
            guard(function () {
              return patch('topics', T.id, { ruleOrder: null });
            }),
          )
        : null,
    ),
    rc
      ? h(
          'div',
          { style: 'margin-top:10px' },
          h('p', { text: rc.summary || '' }),
          rc.findings.length
            ? tbl(
                ['Severity', 'Rules', 'Issue', 'Test', 'Suggestion', ''],
                rc.findings.map(function (f) {
                  return h(
                    'tr',
                    null,
                    td(h('span', { class: 'pill ' + (f.severity === 'High' ? 'bad' : 'todo'), text: f.severity })),
                    td(f.rules),
                    td(
                      f.issue,
                      f.kind === 'opinion' ? h('div', { class: 'small mute', text: 'Opinion: no test given' }) : null,
                    ),
                    td(h('span', { class: 'small', text: f.test })),
                    td(f.suggestion),
                    td(
                      f.fixed
                        ? h('span', { class: 'pill ok', text: 'Fixed' })
                        : h(
                            'div',
                            { class: 'acts' },
                            f.suggestion
                              ? btn(
                                  'Fix',
                                  guard(function () {
                                    return fixRule(f);
                                  }),
                                )
                              : null,
                            btn(
                              'Add to .Plan',
                              guard(function () {
                                return put('plans', uid(), {
                                  topic: T.id,
                                  pri: f.severity === 'High' ? 'High' : 'Medium',
                                  action: 'Rules ' + f.rules + ': ' + f.issue,
                                  why: f.suggestion,
                                  where: '.Rules',
                                  when: '',
                                  status: 'Open',
                                  note: '',
                                  createdAt: now(),
                                }).then(function () {
                                  toast('Added to .Plan.');
                                });
                              }),
                            ),
                          ),
                    ),
                  );
                }),
              )
            : h('p', { class: 'mute', text: 'No contradictions found.' }),
        )
      : null,
    h(
      'details',
      null,
      h('summary', { text: 'Reading order (' + rs.length + ' rules)' }),
      tbl(
        ['', '#', 'Priority', 'Rule', 'From'],
        rs.map(function (r, i) {
          return h(
            'tr',
            null,
            td(
              h(
                'div',
                { class: 'acts' },
                btn(
                  '\u2191',
                  guard(function () {
                    return moveRule(i, -1);
                  }),
                ),
                btn(
                  '\u2193',
                  guard(function () {
                    return moveRule(i, 1);
                  }),
                ),
              ),
            ),
            td(h('span', { class: 'mono', text: r.num })),
            td(r.pri),
            td(r.text),
            td(h('span', { class: 'small mute', text: r.src })),
          );
        }),
      ),
    ),
  );
}
