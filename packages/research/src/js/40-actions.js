/* ---------- actions ---------- */
function newTopic() {
  openForm(
    'New topic',
    [
      { id: 'name', label: 'Topic name' },
      { id: 'what', label: 'What is this about?', type: 'textarea', rows: 2 },
      { id: 'who', label: 'Who will read it?' },
      { id: 'why', label: 'Why: what does it feed into?' },
    ],
    'Create',
    function (v) {
      if (!v.name) throw new Error('Give the topic a name.');
      var id = uid();
      return put('topics', id, {
        name: v.name,
        w5: { who: v.who, what: v.what, when: '', where: '', why: v.why, how: '' },
        asOf: '',
        rules: [],
        reviewers: [],
        createdAt: now(),
      }).then(function () {
        S.topicId = id;
        save();
        go('overview');
      });
    },
  );
}
function editTopic() {
  var w = T.w5 || {};
  openForm(
    'Edit topic',
    [
      { id: 'name', label: 'Topic name', value: T.name },
      { id: 'who', label: 'Who', value: w.who },
      { id: 'what', label: 'What', value: w.what },
      { id: 'when', label: 'When', value: w.when },
      { id: 'where', label: 'Where', value: w.where },
      { id: 'why', label: 'Why', value: w.why },
      { id: 'how', label: 'How', value: w.how },
      { id: 'asOf', label: 'As of', type: 'date', value: T.asOf },
    ],
    'Save',
    function (v) {
      if (!v.name) throw new Error('Name is required.');
      return patch('topics', T.id, {
        name: v.name,
        w5: { who: v.who, what: v.what, when: v.when, where: v.where, why: v.why, how: v.how },
        asOf: v.asOf,
      });
    },
  );
}
function exampleTopic() {
  var id = uid();
  return put('topics', id, {
    name: 'Example: NIST Cybersecurity Framework',
    w5: {
      who: 'Executives and security leads',
      what: 'How the NIST Cybersecurity Framework is structured and which version is current',
      when: '',
      where: '',
      why: 'Decide whether to adopt it as our baseline',
      how: 'Owner sources first',
    },
    asOf: '',
    rules: [],
    reviewers: [],
    createdAt: now(),
  })
    .then(function () {
      var qs = [
        [
          'Which version of the NIST Cybersecurity Framework is current, and when was it published?',
          'The board must name the current version.',
        ],
        ['What are the core functions of the current version?', 'They shape the map.'],
        [
          'Which NIST documents supersede or support the framework?',
          'To record supersedes and depends-on relationships.',
        ],
      ];
      return Promise.all(
        qs.map(function (x, i) {
          return put('questions', uid(), { topic: id, text: x[0], why: x[1], state: 'open', createdAt: now() + i });
        }),
      );
    })
    .then(function () {
      S.topicId = id;
      save();
      go('research');
    });
}
function deleteTopic() {
  var id = T.id,
    jobs = [];
  [
    ['items', I],
    ['relations', R],
    ['questions', Q],
    ['plans', P],
    ['sources', SR],
    ['reviews', RV],
    ['boardels', EL],
    ['layout', LY],
    ['pages', PG],
    ['containers', CN],
    ['comments', CM],
  ].forEach(function (p) {
    p[1].forEach(function (o) {
      jobs.push(function () {
        return del(p[0], o.id);
      });
    });
  });
  return jobs
    .reduce(function (a, f) {
      return a.then(f);
    }, Promise.resolve())
    .then(function () {
      return del('topics', id);
    })
    .then(function () {
      S.topicId = null;
      save();
      go('overview');
    });
}
function showReport() {
  var st = stats(),
    L = [];
  L.push('# ' + T.name, 'As of ' + (T.asOf || 'not set') + '. ' + countLine() + '.', '');
  var w = T.w5 || {};
  ['who', 'what', 'when', 'where', 'why', 'how'].forEach(function (k) {
    if (w[k]) L.push('- ' + k[0].toUpperCase() + k.slice(1) + ': ' + w[k]);
  });
  KINDS.forEach(function (k) {
    var l = I.filter(function (i) {
      return i.kind === k[0];
    });
    if (!l.length) return;
    L.push('', '## ' + k[1]);
    l.forEach(function (i) {
      L.push(
        '- ' +
          (i.key ? '\u2605 ' : '') +
          nameCode(i) +
          ' \u2014 ' +
          [i.owner, i.version && ver(i.version), i.asOf, i.status, i.own && 'my suggestion, not a standard', i.url]
            .filter(Boolean)
            .join(', '),
      );
    });
  });
  if (R.length) {
    L.push('', '## Relationships');
    R.forEach(function (r) {
      var a = itemById(r.from),
        b = itemById(r.to);
      if (a && b)
        L.push(
          '- ' + a.name + ' ' + relLabel(r) + ' ' + b.name + ' (' + r.status + ')' + (r.why ? ' \u2013 ' + r.why : ''),
        );
    });
  }
  var fs = Q.filter(function (q) {
    return q.state === 'answered';
  });
  if (fs.length) {
    L.push('', '## Findings');
    fs.forEach(function (q) {
      L.push('- ' + q.text + ' \u2014 ' + ((q.result || {}).finding || '') + ' [' + (q.fstatus || 'not checked') + ']');
    });
  }
  if (SR.length) {
    L.push('', '## Sources');
    SR.forEach(function (x) {
      L.push('- ' + (x.title || x.url) + ' ' + x.url);
    });
  }
  var txt = L.join('\n'),
    ta = h('textarea', { rows: 14, readonly: true });
  ta.value = txt;
  modal(
    'Report (leaves out .Plan, .Rules and Review)',
    h(
      'div',
      null,
      ta,
      h(
        'div',
        { class: 'frow', style: 'margin-top:8px' },
        h('button', {
          class: 'btn primary',
          type: 'button',
          text: 'Copy',
          onclick: function () {
            try {
              navigator.clipboard.writeText(txt).then(
                function () {
                  toast('Copied.');
                },
                function () {
                  ta.select();
                  toast('Select and copy the text.');
                },
              );
            } catch (e) {
              ta.select();
              toast('Select and copy the text.');
            }
          },
        }),
      ),
    ),
  );
}
