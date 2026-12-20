VIEWS.research = function () {
  if (!T) return noTopic();
  var open = openQs().sort(function (a, b) {
      return (a.createdAt || 0) - (b.createdAt || 0);
    }),
    done = Q.filter(function (q) {
      return q.state === 'answered';
    });
  var root = h('div', { class: 'stack' });
  var slots = [];
  for (var n = 0; n < CAP; n++) slots.push(h('span', { class: 'slot' + (n < open.length ? ' f' : '') }));
  var canRun = !!S.sample,
    limNote =
      S.sample && S.limits && S.limits.webSearch === false
        ? 'Web search is not available in this view. Answers come from memory and stay "not checked".'
        : '';
  root.append(
    sec(
      'Research queue',
      h('div', { class: 'slots', role: 'img', 'aria-label': open.length + ' of ' + CAP + ' open' }, slots),
      h('p', {
        class: 'sowhat',
        text: open.length + ' of ' + CAP + ' open. Answer one, replace the orange box, then add what it raises.',
      }),
      limNote ? h('p', { class: 'banner', text: limNote }) : null,
      !S.sample
        ? h('p', {
            class: 'banner',
            text: 'Claude is not available in this view, so questions can be recorded but not run.',
          })
        : null,
      h(
        'div',
        { class: 'row', style: 'margin-top:10px' },
        h('button', {
          class: 'btn primary',
          type: 'button',
          disabled: open.length >= CAP,
          onclick: function () {
            qForm();
          },
          text: 'Add question',
        }),
        h('button', {
          class: 'btn',
          type: 'button',
          disabled: !canRun || open.length >= CAP,
          onclick: suggestQs,
          text: 'Suggest questions',
        }),
        h('button', {
          class: 'btn',
          type: 'button',
          disabled: !canRun || !open.length,
          onclick: guard(function () {
            var todo = open.filter(function (q) {
              return !q.result && !S.running[q.id];
            });
            if (!todo.length) {
              toast('Every open question already has a result.');
              return;
            }
            return pool(todo, 4, runQuestion);
          }),
          text: 'Run all open (4 at a time)',
        }),
      ),
    ),
  );
  open.forEach(function (q) {
    root.append(qCard(q));
  });
  if (!open.length)
    root.append(
      h('p', { class: 'empty', text: 'The queue is empty. Add a question, or ask for suggestions from the scope.' }),
    );
  if (done.length)
    root.append(
      sec(
        'Findings',
        done
          .sort(function (a, b) {
            return (b.updatedAt || 0) - (a.updatedAt || 0);
          })
          .map(findCard),
      ),
    );
  root.append(linksSec());
  root.append(
    sec(
      'Sources',
      SR.length
        ? tbl(
            ['Title', 'Owner', 'Link', 'How found', ''],
            SR.slice()
              .sort(function (a, b) {
                return (b.createdAt || 0) - (a.createdAt || 0);
              })
              .map(function (x) {
                return h(
                  'tr',
                  null,
                  td(x.title || x.url),
                  td(x.owner || '\u2013'),
                  td(ext(x.url, 'open')),
                  td(
                    x.how === 'confirmed'
                      ? pill('official')
                      : h('span', {
                          class: 'pill todo',
                          text:
                            x.how === 'linked'
                              ? 'linked by you'
                              : x.how === 'manual'
                                ? 'added by you'
                                : 'found by search',
                        }),
                  ),
                  td(
                    btn(
                      'Remove',
                      guard(function () {
                        return del('sources', x.id);
                      }),
                      'danger',
                    ),
                  ),
                );
              }),
          )
        : h('p', { class: 'empty', text: 'None yet.' }),
      h(
        'div',
        { style: 'margin-top:8px' },
        btn('Add source', function () {
          openForm(
            'Add source',
            [
              { id: 'title', label: 'Title' },
              { id: 'owner', label: 'Owner' },
              { id: 'url', label: 'Link', type: 'url', placeholder: 'https://' },
            ],
            'Add',
            function (v) {
              if (!/^https:\/\//.test(v.url)) throw new Error('The link must start with https://');
              return addSource(v.url, v.title, v.owner, 'manual');
            },
          );
        }),
      ),
    ),
  );
  return root;
};
function qForm() {
  openForm(
    'Add question',
    [
      { id: 'text', label: 'Question', type: 'textarea', rows: 2 },
      { id: 'why', label: 'Why it matters', hint: 'One line.' },
    ],
    'Add to queue',
    function (v) {
      if (!v.text) throw new Error('Write the question.');
      if (openQs().length >= CAP)
        throw new Error('The queue is full (' + CAP + '). Drop a lower-value question first.');
      return put('questions', uid(), { topic: T.id, text: v.text, why: v.why, state: 'open', createdAt: now() });
    },
  );
}
function suggestQs() {
  var body = h('div', null, h('p', { class: 'mute', text: 'Reading the scope and the board…' }));
  modal('Suggested questions', body);
  var p =
    'Topic: ' +
    T.name +
    '. Scope: ' +
    JSON.stringify(T.w5 || {}) +
    '. Already on the board: ' +
    I.map(function (i) {
      return i.name;
    })
      .slice(0, 40)
      .join('; ') +
    '. Existing questions: ' +
    Q.map(function (q) {
      return q.text;
    })
      .slice(0, 20)
      .join(' | ') +
    '.\nSuggest up to 5 research questions that move the board forward. Each must be answerable from an owner\'s published source. Return ONLY JSON: {"questions":[{"text":"","why":"one line"}]}';
  ask(p, { modelTier: 'default', cache: false })
    .then(function (r) {
      var list = arr(r.data && r.data.questions)
        .map(function (x) {
          return { text: str(x && x.text), why: str(x && x.why) };
        })
        .filter(function (x) {
          return x.text;
        })
        .slice(0, 5);
      if (!list.length) {
        body.replaceChildren(h('p', { text: 'No usable suggestions came back. Try again.' }));
        return;
      }
      body.replaceChildren(
        list.map(function (x, i) {
          var b = h('button', {
            class: 'btn small primary',
            type: 'button',
            text: 'Add',
            onclick: guard(function () {
              if (openQs().length >= CAP) {
                toast('The queue is full.');
                return;
              }
              b.disabled = true;
              return put('questions', uid(), {
                topic: T.id,
                text: x.text,
                why: x.why,
                state: 'open',
                createdAt: now() + i,
              });
            }),
          });
          return h(
            'div',
            { class: 'check' },
            h('div', { class: 't' }, h('b', { text: x.text }), h('div', { class: 'small mute', text: x.why })),
            b,
          );
        }),
      );
    })
    .catch(function (e) {
      body.replaceChildren(h('p', { text: (e && e.message) || 'Failed.' }));
      handleErr(e);
    });
}
function qCard(q) {
  var r = q.result,
    running = !!S.running[q.id];
  var c = h(
    'div',
    { class: 'q' },
    h('div', { class: 'row' }, h('b', { class: 'sp', text: q.text }), h('span', { class: 'pill todo', text: 'open' })),
    q.why ? h('p', { class: 'small mute', text: 'Why it matters: ' + q.why }) : null,
    h(
      'div',
      { class: 'row' },
      h('button', {
        class: 'btn small primary',
        type: 'button',
        disabled: !S.sample || running,
        onclick: function () {
          runQuestion(q);
        },
        text: running ? 'Searching\u2026' : r ? 'Run again' : 'Run search',
      }),
      r
        ? h('button', {
            class: 'btn small',
            type: 'button',
            onclick: guard(function () {
              return patch('questions', q.id, { state: 'answered', fstatus: 'not checked' });
            }),
            text: 'Accept answer',
          })
        : null,
      btn(
        'Drop',
        function () {
          askConfirm('Drop question', 'Remove this question from the queue?', 'Drop', function () {
            return del('questions', q.id);
          });
        },
        'danger',
      ),
    ),
  );
  if (r) {
    var res = h(
      'div',
      { class: 'res' },
      h('p', { text: r.finding }),
      h(
        'div',
        { class: 'chips' },
        [
          ['Owner', r.owner],
          ['Version', r.version],
          ['Date', r.date],
          ['Confidence', r.confidence],
        ]
          .filter(function (x) {
            return x[1];
          })
          .map(function (x) {
            return h('span', { class: 'chip', text: x[0] + ': ' + x[1] });
          }),
        h('span', { class: 'pill todo', text: 'not checked' }),
      ),
      r.sources && r.sources.length
        ? h(
            'p',
            { class: 'small' },
            'Sources: ',
            r.sources.map(function (x, i) {
              return [i ? ' \u00b7 ' : '', ext(x.url, trunc(x.title || x.url, 40))];
            }),
          )
        : h('p', { class: 'small mute', text: 'No sources came back.' }),
      r.couldNot ? h('p', { class: 'small mute', text: 'Could not confirm: ' + r.couldNot }) : null,
    );
    if (r.items && r.items.length) {
      res.append(
        h(
          'p',
          { class: 'small' },
          'Items found: ' +
            r.items
              .map(function (x) {
                return x.name;
              })
              .join('; ') +
            '. ',
        ),
        h('button', {
          class: 'btn small',
          type: 'button',
          disabled: !!r.itemsSaved,
          text: r.itemsSaved ? 'Saved to master data' : 'Save as master data (not checked)',
          onclick: guard(function () {
            return saveItems(q);
          }),
        }),
      );
    }
    if (r.raised && r.raised.length) {
      res.append(
        h('p', { class: 'small', style: 'margin-top:8px' }, 'This answer raises:'),
        r.raised.map(function (x, i) {
          return h(
            'div',
            { class: 'row' },
            h('span', { class: 'sp small', text: x.text }),
            h('button', {
              class: 'btn small',
              type: 'button',
              disabled: !!x.added,
              text: x.added ? 'Added' : 'Add to queue',
              onclick: guard(function () {
                if (openQs().length >= CAP) {
                  toast('The queue is full (' + CAP + '). Drop a lower-value question first.');
                  return;
                }
                var nr = Object.assign({}, r, {
                  raised: r.raised.map(function (y, j) {
                    return j === i ? Object.assign({}, y, { added: true }) : y;
                  }),
                });
                return put('questions', uid(), {
                  topic: T.id,
                  text: x.text,
                  why: x.why,
                  state: 'open',
                  createdAt: now(),
                }).then(function () {
                  return patch('questions', q.id, { result: nr });
                });
              }),
            }),
          );
        }),
      );
    }
    c.append(res);
  }
  return c;
}
function saveItems(q) {
  var r = q.result,
    k = {};
  I.forEach(function (i) {
    k[i.kind + '|' + i.name.toLowerCase()] = 1;
  });
  var cnt = {};
  KINDS.forEach(function (x) {
    cnt[x[0]] = I.filter(function (i) {
      return i.kind === x[0];
    }).reduce(function (m, i) {
      return Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0);
    }, 0);
  });
  var jobs = [];
  r.items.forEach(function (x) {
    if (k[x.kind + '|' + x.name.toLowerCase()]) return;
    cnt[x.kind]++;
    var pre = KINDS.filter(function (y) {
      return y[0] === x.kind;
    })[0][2];
    jobs.push(
      put('items', uid(), {
        topic: T.id,
        kind: x.kind,
        ref: pre + cnt[x.kind],
        name: x.name,
        code: x.code,
        owner: x.owner,
        version: x.version,
        asOf: x.asOf,
        url: '',
        impact: 'Medium',
        status: 'not checked',
        key: false,
        own: false,
        note: 'From research: ' + trunc(q.text, 80),
        createdAt: now(),
      }),
    );
  });
  return Promise.all(jobs)
    .then(function () {
      return patch('questions', q.id, { result: Object.assign({}, r, { itemsSaved: true }) });
    })
    .then(function () {
      toast(jobs.length + ' item' + (jobs.length === 1 ? '' : 's') + ' saved as not checked.');
    });
}
function findCard(q) {
  var r = q.result || {},
    ok = q.fstatus === 'official';
  return h(
    'div',
    { class: 'q done' + (ok ? ' ok' : ''), style: 'margin-bottom:10px' },
    h('div', { class: 'row' }, h('b', { class: 'sp', text: q.text }), pill(ok ? 'official' : 'not checked')),
    h('p', { text: r.finding || '' }),
    r.sources && r.sources.length
      ? h(
          'p',
          { class: 'small' },
          'Sources: ',
          r.sources.map(function (x, i) {
            return [i ? ' \u00b7 ' : '', ext(x.url, trunc(x.title || x.url, 40))];
          }),
        )
      : null,
    h(
      'div',
      { class: 'row' },
      ok
        ? null
        : btn('Confirm checked', function () {
            openForm(
              'Confirm finding',
              [
                {
                  id: 'url',
                  label: "Owner's source link",
                  type: 'url',
                  value: (r.sources && r.sources[0] && r.sources[0].url) || '',
                  hint: 'Must start with https://',
                },
                {
                  id: 'ok',
                  type: 'check',
                  label: "I opened this page today and it supports the finding and is the owner's own source.",
                },
              ],
              'Mark official',
              function (v) {
                if (!v.ok) throw new Error('Tick the box once you have checked.');
                if (!/^https:\/\//.test(v.url)) throw new Error('The link must start with https://');
                return patch('questions', q.id, { fstatus: 'official', verifiedAt: today() })
                  .then(function () {
                    return addSource(v.url, trunc(q.text, 60), r.owner, 'confirmed');
                  })
                  .then(function () {
                    return patch('topics', T.id, { asOf: today() });
                  });
              },
            );
          }),
      btn(
        'Back to queue',
        guard(function () {
          if (openQs().length >= CAP) {
            toast('The queue is full.');
            return;
          }
          return patch('questions', q.id, { state: 'open' });
        }),
      ),
      btn(
        'Delete',
        function () {
          askConfirm('Delete finding', 'Delete this finding?', 'Delete', function () {
            return del('questions', q.id);
          });
        },
        'danger',
      ),
    ),
  );
}
