VIEWS.overview = function () {
  if (!T) {
    return h(
      'div',
      { class: 'stack' },
      sec(
        'Start a research topic',
        h('p', {
          text: 'One app for the whole research whiteboard standard: facts with trust labels, a relationship map, a capped research queue, a review and a plan.',
        }),
        loopSvg(null),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onclick: newTopic, text: 'Start a topic' }),
          h('button', { class: 'btn', type: 'button', onclick: guard(exampleTopic), text: 'Try an example topic' }),
        ),
      ),
      sec(
        'Read first',
        h('p', {
          text: 'This app holds the research board standard itself (version 2026-12-20.6); read it in full under How it works. Open "How it works" for the standard laid out, and ".Rules" for the 24 rules and how this app enforces each.',
        }),
      ),
    );
  }
  var st = stats(),
    g = gate(),
    w = T.w5 || {},
    rl = lastReview();
  var root = h('div', { class: 'stack' });
  root.append(
    h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'hero' },
        h('h1', { text: T.name }),
        h('span', {
          class: 'pill ' + (g.ready ? 'ok' : 'bad'),
          text: g.ready ? 'Ready to share' : 'Not ready to share',
        }),
        h('span', { class: 'sp' }),
        btn('Edit topic', editTopic),
        btn('Copy report', showReport),
        btn('Export', function () {
          exportDialog();
        }),
      ),
      h('p', {
        class: 'sowhat',
        text:
          countLine() +
          (g.ready
            ? '. Every gate check passes.'
            : '. ' + g.fails.length + ' gate check' + (g.fails.length > 1 ? 's' : '') + ' to fix before sharing.'),
      }),
      h('div', { style: 'margin:12px 0 6px' }, statusBar(st)),
      legend(),
    ),
  );
  root.append(
    sec(
      'Research loop',
      loopSvg({
        open: openQs().length,
        found: Q.filter(function (q) {
          return q.state === 'answered' && q.fstatus !== 'official';
        }).length,
        off: st.off,
      }),
    ),
  );
  var cells = [
    ['Who', w.who],
    ['What', w.what],
    ['When', (w.when || '') + (T.asOf ? (w.when ? ' \u00b7 ' : '') + 'as of ' + T.asOf : '')],
    ['Where', w.where],
    ['Why', w.why],
    ['How', w.how],
  ];
  root.append(
    sec(
      'Who, what, when, where, why, how',
      h(
        'div',
        { class: 'w5' },
        cells.map(function (c) {
          return h('div', null, h('b', { text: c[0] }), h('span', { text: c[1] || 'Not set' }));
        }),
      ),
    ),
  );
  var offs = I.filter(function (i) {
    return i.status === 'official';
  });
  root.append(
    sec(
      'As of',
      h(
        'p',
        null,
        T.asOf ? 'As of ' + T.asOf + '.' : 'No as-of date yet.',
        rl ? ' Reviewed ' + new Date(rl).toLocaleDateString() + '.' : ' Not reviewed.',
      ),
      h('p', {
        class: 'small mute',
        text: offs.length
          ? 'Versions checked: ' +
            offs
              .map(function (i) {
                return i.name + ' ' + i.version;
              })
              .join('; ')
          : 'No versions checked yet.',
      }),
      btn(
        'Set as of today',
        guard(function () {
          return patch('topics', T.id, { asOf: today() });
        }),
      ),
    ),
  );
  root.append(
    sec(
      'Gate before sharing',
      checks().map(function (c) {
        return h(
          'div',
          { class: 'check' },
          h('span', {
            class: 'pill ' + (c.ok ? 'ok' : c.block ? 'bad' : 'todo'),
            text: c.ok ? 'Pass' : c.block ? 'Fix' : 'Warn',
          }),
          h(
            'div',
            { class: 't' },
            h('b', { text: c.title }),
            h('div', { class: 'small mute', text: c.detail + ' (rule ' + c.rule + ')' }),
          ),
          c.ok
            ? null
            : btn('Open', function () {
                go(c.view);
              }),
        );
      }),
    ),
  );
  root.append(
    sec(
      'Sources',
      h('p', { text: SR.length + " recorded. Search results add themselves; confirmed items add the owner's link." }),
      btn('See sources', function () {
        go('research');
      }),
    ),
  );
  root.append(
    h(
      'p',
      null,
      btn(
        'Delete this topic',
        function () {
          askConfirm(
            'Delete topic',
            'Delete "' + T.name + '" and everything in it? This cannot be undone.',
            'Delete',
            deleteTopic,
          );
        },
        'danger ghost',
      ),
    ),
  );
  return root;
};

function relForm(r) {
  var opts = I.map(function (i) {
    return [i.id, nameCode(i)];
  });
  openForm(
    r ? 'Edit relationship' : 'Add relationship',
    [
      { id: 'from', label: 'From', type: 'select', options: opts, value: r ? r.from : '' },
      {
        id: 'label',
        label: 'Relationship',
        value: r ? r.label : 'maps to',
        hint: 'For example: ' + VERBS.join(', ') + '.',
      },
      { id: 'to', label: 'To', type: 'select', options: opts, value: r ? r.to : opts[1] ? opts[1][0] : '' },
      {
        id: 'status',
        label: 'Label',
        type: 'select',
        options: [
          ['my link', 'My link (unofficial)'],
          ['official', 'Official (published by the owner)'],
        ],
        value: r ? r.status : 'my link',
        hint: 'Only choose Official if the owner publishes this mapping.',
      },
      {
        id: 'strength',
        label: 'How close is the match? (for "maps to")',
        type: 'select',
        options: [['', 'Not set']].concat(
          STRENGTHS.map(function (s) {
            return [s[0], s[1] + ': ' + s[2]];
          }),
        ),
        value: r ? r.strength || '' : '',
      },
      {
        id: 'why',
        label: 'Why',
        type: 'textarea',
        value: r ? r.why || '' : '',
        hint: 'The reason for this link, in a sentence.',
      },
      {
        id: 'sourceUrl',
        label: 'Source that backs it',
        type: 'url',
        value: r ? r.sourceUrl || '' : '',
        placeholder: 'https://',
      },
      { id: 'note', label: 'Note', value: r ? r.note : '' },
    ],
    'Save',
    function (v) {
      if (v.sourceUrl && !/^https:\/\//.test(v.sourceUrl)) throw new Error('The source link must start with https://');
      if (!v.label) throw new Error('Name the relationship.');
      if (v.from === v.to) throw new Error('Pick two different items.');
      if (ORDER_WORDS.test(v.label))
        throw new Error('That label implies an order. Use a neutral verb unless the source defines one.');
      var id = r ? r.id : uid();
      return put('relations', id, {
        topic: T.id,
        from: v.from,
        to: v.to,
        label: v.label,
        status: v.status,
        note: v.note,
        strength: String(v.label).toLowerCase() === 'maps to' ? v.strength : '',
        why: v.why,
        sourceUrl: v.sourceUrl,
        by: r ? r.by || 'you' : 'you',
        createdAt: r ? r.createdAt : now(),
      });
    },
  );
}
