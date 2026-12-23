/* ---------- test questions (spec/63) ---------- */
/* A few fixed questions for a workspace, each with what a right answer must say. They run only when a person asks. Claude
   answers with the tools the chat has for reading, and this page marks the answer by its words. So a run costs one answer
   for each question, and the same answer always gets the same mark. */
var TQ = { max: 10, some: 5, wide: 2, left: 0, run: 0, on: {} };
var TQ_FACTS = [
  ['version', 'Which version of {name} is current?'],
  ['owner', 'Who owns {name}?'],
  ['code', 'What is the code of {name}?'],
];

function tqAll(t) {
  t = t || T;
  return t && Array.isArray(t.tests) ? t.tests : [];
}
/* the fact a question was made from, while it is still official, true today and free to leave the vault */
function tqFact(q) {
  var i = q.ref && itemById(q.ref.item);
  return i && i.status === 'official' && !shareBlocked(i) && !/^(ended|not)/.test(validState(i))
    ? str(i[q.ref.field]).trim()
    : '';
}
/* What the answer must say: a list of lines, each a list of ways to say it. A question made from a fact follows that fact.
   Null when there is nothing to mark against. */
function tqMust(q) {
  if (q.ref) {
    var v = tqFact(q);
    if (!v) return null;
    if (q.ref.field !== 'version') return [[v]];
    v = v.replace(/^v(?=\d)/i, '');
    return [[v, 'v' + v]];
  }
  var lines = arr(q.must)
    .map(function (l) {
      return str(l)
        .split('|')
        .map(function (x) {
          return x.trim();
        })
        .filter(Boolean);
    })
    .filter(function (l) {
      return l.length;
    });
  return lines.length ? lines : null;
}
function tqPlain(t) {
  return sqFold(t)
    .replace(/[*_`\u2019']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
/* a whole word or phrase: "2.0" is not in "12.0", nor in "2.0.1" */
function tqSays(answer, want) {
  var a = ' ' + tqPlain(answer) + ' ',
    w = tqPlain(want),
    word = /[\p{L}\p{N}]/u,
    at = w ? a.indexOf(w) : -1;
  for (; at >= 0; at = a.indexOf(w, at + 1)) {
    var pre = a.slice(0, at),
      post = a.slice(at + w.length);
    if (word.test(w[0]) && (word.test(pre.slice(-1)) || /\d[.,]$/.test(pre))) continue;
    if (word.test(w.slice(-1)) && (word.test(post[0]) || (/\d$/.test(w) && /^[.,]\d/.test(post)))) continue;
    return true;
  }
  return false;
}
/* the lines the answer does not say; none means it passed */
function tqMissing(answer, must) {
  return must
    .filter(function (ways) {
      return !ways.some(function (w) {
        return tqSays(answer, w);
      });
    })
    .map(function (ways) {
      return ways[0];
    });
}
/* ---------- asking ---------- */
function tqPrompt(q) {
  var names = heldNames();
  return [
    {
      role: 'user',
      content:
        CHAT_PRE +
        '\nTopic: ' +
        talkMask(T.name, names) +
        '.\nThis is a test of what the workspace says. Only the tools that read are here, so change nothing. ' +
        'Use what the workspace says, not what you remember, and say so when it does not say.',
    },
    { role: 'assistant', content: 'Understood.' },
    { role: 'user', content: talkMask(q.q, names) + '\nAnswer in at most 60 words. [test-question]' },
  ];
}
function tqTools() {
  return chatTools().filter(function (t) {
    return HELD_READS.test(t.name);
  });
}
function tqAsk(q) {
  var must = tqMust(q);
  if (!must) return Promise.reject(new Error('A question had nothing to be marked against.'));
  return S.sample(tqPrompt(q), { tools: tqTools(), modelTier: 'default', cache: false }).then(function (r) {
    var a = trunc(str(r && r.text).trim(), 1200),
      miss = tqMissing(a, must);
    return { at: now(), ok: !!a && !miss.length, answer: a, missing: miss };
  });
}
/* Runs them, two at a time, and saves every mark in one write. Leaving the workspace stops the run, because the tools read
   the workspace that is open. An answer that did not come keeps the mark from before. */
function tqRun(list) {
  if (!S.sample || TQ.left || !list.length) return Promise.resolve();
  var tid = T.id,
    run = ++TQ.run,
    got = {},
    failed = '';
  TQ.left = list.length;
  list.forEach(function (q) {
    TQ.on[q.id] = 1;
  });
  render();
  return pool(list.slice(), TQ.wide, function (q) {
    if (!T || T.id !== tid) return Promise.resolve();
    return tqAsk(q)
      .then(
        function (r) {
          if (T && T.id === tid) got[q.id] = r;
        },
        function (e) {
          failed = (e && e.message) || 'Claude did not answer.';
        },
      )
      .then(function () {
        TQ.left--;
        delete TQ.on[q.id];
      });
  })
    .then(function () {
      if (run === TQ.run) {
        TQ.left = 0;
        TQ.on = {};
      }
      var t = topicAny(tid);
      if (!t || !Object.keys(got).length) return;
      return patch('topics', tid, {
        tests: tqAll(t).map(function (q) {
          return got[q.id] ? Object.assign({}, q, { last: got[q.id] }) : q;
        }),
      });
    })
    .then(function () {
      var ids = Object.keys(got),
        ok = ids.filter(function (id) {
          return got[id].ok;
        }).length;
      toast(
        (ids.length ? ok + ' of ' + ids.length + ' passed.' : 'No question was answered.') +
          (failed ? ' Not all were answered: ' + failed : ''),
      );
      render();
    });
}
/* ---------- the list ---------- */
function tqSave(list, msg) {
  var was = tqAll().slice(),
    tid = T.id;
  return patch('topics', tid, { tests: list }).then(function () {
    if (msg)
      toastUndo(msg, function () {
        return patch('topics', tid, { tests: was });
      });
  });
}
function tqForm(q) {
  var must =
    q && q.ref
      ? null
      : {
          id: 'must',
          label: 'A right answer says',
          type: 'textarea',
          value: q ? arr(q.must).join('\n') : '',
          hint: 'One on each line. Put | between two ways to say the same thing, such as 2024 | February 2024.',
        };
  openForm(
    q ? 'Edit test question' : 'Add test question',
    [{ id: 'q', label: 'Question', type: 'textarea', rows: 2, value: q ? q.q : '' }].concat(must || []),
    'Save',
    function (v) {
      if (!v.q) throw new Error('Write the question.');
      var next = Object.assign({}, q || { id: uid(), at: now() }, { q: trunc(v.q, 400), last: null });
      if (must) {
        next.must = v.must
          .split('\n')
          .map(function (l) {
            return trunc(l.trim(), 200);
          })
          .filter(Boolean)
          .slice(0, 10);
        if (!tqMust(next)) throw new Error('Say what a right answer says.');
      }
      var list = tqAll();
      if (!q && list.length >= TQ.max) throw new Error('A workspace has at most ' + TQ.max + ' test questions.');
      return tqSave(
        q
          ? list.map(function (x) {
              return x.id === q.id ? next : x;
            })
          : list.concat([next]),
      );
    },
  );
}
/* Questions the official facts can answer, one for each fact first, key items first. No call to Claude is made. */
function tqFromFacts() {
  var have = {},
    out = [],
    room = Math.min(TQ.some, TQ.max - tqAll().length);
  tqAll().forEach(function (q) {
    if (q.ref) have[q.ref.item + q.ref.field] = 1;
  });
  var its = I.slice().sort(function (a, b) {
    return (b.key ? 1 : 0) - (a.key ? 1 : 0);
  });
  TQ_FACTS.forEach(function (f) {
    its.forEach(function (i) {
      var q = { id: uid(), at: now(), q: f[1].replace('{name}', i.name), ref: { item: i.id, field: f[0] }, last: null };
      if (out.length < room && !have[i.id + f[0]] && tqFact(q)) out.push(q);
    });
  });
  return out;
}
/* only a person writes a test question or its mark, so Claude cannot set its own exam */
gw.guard(function (w) {
  var o = w.data;
  if (w.c !== 'topics' || !o || !('tests' in o) || o.tests == null) return;
  if (!Array.isArray(o.tests) || o.tests.length > TQ.max)
    throw IntegrityError('A workspace has at most ' + TQ.max + ' test questions.');
  if (!byPerson() && !same(o.tests, (recNow('topics', w.id) || {}).tests || []))
    throw IntegrityError('Only a person can change the test questions.', 'trust');
});
/* ---------- where they show: under the chat ---------- */
function tqMark(q) {
  if (TQ.on[q.id]) return h('span', { class: 'pill neu', text: 'Asking\u2026' });
  if (!tqMust(q)) return h('span', { class: 'pill todo', text: 'Cannot be marked' });
  if (!q.last) return h('span', { class: 'pill neu', text: 'Not run' });
  return h('span', { class: 'pill ' + (q.last.ok ? 'ok' : 'bad'), text: q.last.ok ? 'Passed' : 'Missed' });
}
function tqRow(q) {
  var must = tqMust(q),
    last = q.last,
    from = q.ref && itemById(q.ref.item);
  return h(
    'li',
    { class: 'tk-tq', 'data-id': q.id },
    h('div', { class: 'row' }, tqMark(q), h('b', { class: 'sp', text: q.q })),
    h('p', {
      class: 'small mute',
      text:
        (must
          ? 'Must say: ' +
            must
              .map(function (w) {
                return q.ref ? w[0] : w.join(' or ');
              })
              .join('; ')
          : 'The fact it follows is no longer official and current.') + (from ? ' (from ' + nameCode(from) + ')' : ''),
    }),
    last && last.missing && last.missing.length
      ? h('p', { class: 'small', text: 'Not in the answer: ' + last.missing.join('; ') })
      : null,
    last && last.answer
      ? h(
          'details',
          null,
          h('summary', {
            text:
              'Claude\u2019s answer, ' +
              dayLabel(fromDay(Math.floor((last.at - new Date(last.at).getTimezoneOffset() * 60000) / DAY))),
          }),
          h('p', { class: 'small', text: last.answer }),
        )
      : null,
    h(
      'div',
      { class: 'acts' },
      S.sample && must && !TQ.left
        ? btn(
            'Run',
            guard(function () {
              return tqRun([q]);
            }),
          )
        : null,
      btn('Edit', function () {
        tqForm(q);
      }),
      btn(
        'Delete',
        guard(function () {
          return tqSave(
            tqAll().filter(function (x) {
              return x.id !== q.id;
            }),
            'Test question deleted.',
          );
        }),
      ),
    ),
  );
}
function tqSection() {
  var list = tqAll(),
    facts = tqFromFacts(),
    ready = list.filter(tqMust),
    many = function (n) {
      return n + (n === 1 ? ' question' : ' questions');
    };
  return sec(
    'Test questions',
    h('p', {
      class: 'sowhat',
      text: 'Check that Claude answers from your facts. They run only when you press Run, and each one is a single question to Claude.',
    }),
    h(
      'div',
      { class: 'row' },
      ready.length
        ? h('button', {
            class: 'btn primary',
            type: 'button',
            id: 'tqrun',
            disabled: !S.sample || !!TQ.left,
            text: TQ.left ? 'Asking\u2026' : 'Run ' + many(ready.length),
            onclick: guard(function () {
              return tqRun(ready);
            }),
          })
        : null,
      list.length < TQ.max
        ? btn('Add a question', function () {
            tqForm(null);
          })
        : null,
      facts.length
        ? btn(
            'Add ' + facts.length + ' from official facts',
            guard(function () {
              return tqSave(tqAll().concat(facts), many(facts.length) + ' added.');
            }),
          )
        : null,
    ),
    list.length ? h('ul', { class: 'tk-tqs' }, list.map(tqRow)) : h('p', { class: 'empty', text: 'None yet.' }),
  );
}
(function () {
  var view = VIEWS.claude;
  VIEWS.claude = function () {
    var root = view.apply(this, arguments);
    if (T && root && root.append) root.append(tqSection());
    return root;
  };
})();
