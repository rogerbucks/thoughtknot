VIEWS.review = function () {
  if (!T) return noTopic();
  var cs = checks(),
    root = h('div', { class: 'stack' }),
    g = gate(),
    last = RV.slice().sort(function (a, b) {
      return b.ts - a.ts;
    })[0];
  root.append(
    sec(
      'Gate checks',
      h(
        'div',
        { class: 'tiles' },
        cs.map(function (c) {
          return h(
            'div',
            { class: 'tile ' + (c.ok ? 'pass' : c.block ? 'fail' : 'warn') },
            h('b', { text: (c.ok ? 'Pass \u00b7 ' : c.block ? 'Fix \u00b7 ' : 'Warn \u00b7 ') + c.title }),
            h('span', { class: 'small', text: c.detail }),
          );
        }),
      ),
      h('p', {
        class: 'sowhat',
        text: g.ready
          ? 'Every blocking check passes.'
          : g.fails.length + ' blocking check' + (g.fails.length > 1 ? 's' : '') + ' failing.',
      }),
    ),
  );
  var revs = T.reviewers || [];
  root.append(
    sec(
      'Adversarial review',
      h('p', {
        text: 'A separate reader that has not seen the work attacks it on the strongest tier. Every finding must carry a test that can be checked. Findings without one are listed as opinion.',
      }),
      revs.length
        ? h('p', { class: 'small', text: 'Also reviewing as: ' + revs.join('; ') })
        : h('p', { class: 'small mute', text: 'Add named reviewers on .Rules to point it at the readers who matter.' }),
      h(
        'div',
        { class: 'row' },
        h('button', {
          class: 'btn primary',
          type: 'button',
          disabled: !S.sample || !I.length,
          onclick: runReview,
          text: last ? 'Run a new review' : 'Run review',
        }),
        last ? h('span', { class: 'small mute', text: 'Last review ' + new Date(last.ts).toLocaleString() }) : null,
      ),
    ),
  );
  if (last) {
    var fs = arr(last.findings);
    root.append(
      sec(
        'Findings from the last review',
        fs.length
          ? fs.map(function (f, i) {
              return reviewCard(last, f, i);
            })
          : h('p', { class: 'empty', text: 'The reviewer raised nothing.' }),
        last.summary ? h('p', { class: 'small mute', text: last.summary }) : null,
      ),
    );
  }
  return root;
};
function boardJson() {
  return JSON.stringify({
    topic: T.name,
    scope: T.w5 || {},
    asOf: T.asOf || '',
    items: I.map(function (i) {
      return {
        ref: i.ref,
        kind: i.kind,
        name: i.name,
        code: i.code,
        aka: akaList(i.aka),
        definition: i.definition || '',
        owner: i.owner,
        version: i.version,
        asOf: i.asOf,
        status: i.status,
        impact: i.impact,
        mySuggestion: !!i.own,
        key: !!i.key,
        sourceLink: i.url || '',
        note: i.note || '',
      };
    }),
    relationships: R.map(function (r) {
      var a = itemById(r.from),
        b = itemById(r.to);
      return {
        from: a ? a.name : '?',
        label: r.label,
        strength: r.strength || '',
        to: b ? b.name : '?',
        status: r.status,
        why: r.why || '',
        source: r.sourceUrl || '',
        madeBy: whoMade(r),
      };
    }),
    openQuestions: openQs().map(function (q) {
      return q.text;
    }),
    findings: Q.filter(function (q) {
      return q.state === 'answered';
    }).map(function (q) {
      return { question: q.text, finding: (q.result || {}).finding, status: q.fstatus };
    }),
    board: boardState(),
    comments: CM.map(function (x) {
      var it = itemById(x.target),
        n = EL.find(function (e) {
          return e.id === x.target;
        }),
        c = cById(x.target);
      return {
        on: it
          ? it.name
          : n
            ? n.type === 'group'
              ? 'group ' + n.label
              : 'note ' + n.id
            : c
              ? 'container ' + c.name
              : '?',
        by: x.by === 'claude' ? 'Claude' : whoName(x.uid),
        text: x.text,
      };
    }),
  });
}
function runReview() {
  var body = h(
    'div',
    null,
    h('p', { class: 'mute', text: 'The reviewer is reading the board. This can take a minute.' }),
  );
  modal('Review running', body);
  var floor = [
    'Implied order: arrows or numbers that suggest a sequence the source does not define.',
    'Versions: every document and revision is current; drafts are still drafts.',
    'Mappings: each is labelled official or my link; unofficial ones are not presented as official.',
    "Claims written from memory: verify against the owner's source or mark not checked.",
    'Consistency: the same fact reads the same everywhere.',
    "Plain English and executive level; the subject's own vocabulary.",
  ];
  var p =
    'You are a hostile reviewer who has not seen this work being produced. Attack this research board.\nMinimum floor (raise anything else you see too):\n- ' +
    floor.join('\n- ') +
    '\n' +
    (T.reviewers || [])
      .map(function (x) {
        return 'Review as if ' + x + ' will read it.';
      })
      .join('\n') +
    '\nEvery finding needs a concrete, falsifiable test: quote the two lines that contradict, name the items that still say the old word, show the arithmetic. If you cannot write a test, mark kind "opinion". Do not invent problems to fill space: a false finding costs more than a missed one.\nBoard JSON:\n' +
    boardJson() +
    '\nReturn ONLY JSON: {"summary":"one sentence","findings":[{"severity":"High|Medium|Low","where":"item or relationship","claim":"","test":"","kind":"finding|opinion"}]}';
  ask(p, { modelTier: 'complex', cache: false })
    .then(function (r) {
      var d = r.data || {};
      var fs = arr(d.findings)
        .slice(0, 20)
        .map(function (f) {
          return {
            severity: ['High', 'Medium', 'Low'].indexOf(str(f && f.severity)) >= 0 ? f.severity : 'Medium',
            where: str(f && f.where),
            claim: str(f && f.claim),
            test: str(f && f.test),
            kind: (f && f.kind === 'opinion') || !str(f && f.test) ? 'opinion' : 'finding',
            state: 'open',
          };
        })
        .filter(function (f) {
          return f.claim;
        });
      return put('reviews', uid(), {
        topic: T.id,
        ts: now(),
        findings: fs,
        summary: str(d.summary) || (r.data ? '' : 'The reviewer answer could not be read as findings.'),
      })
        .then(function () {
          return patch('topics', T.id, { reviewedOn: today() });
        })
        .then(function () {
          dlg.close();
          toast('Review saved. ' + fs.length + ' finding' + (fs.length === 1 ? '' : 's') + '.');
        });
    })
    .catch(function (e) {
      body.replaceChildren(h('p', { text: (e && e.message) || 'The review failed.' }));
      handleErr(e);
    });
}
function reviewCard(rv, f, i) {
  var cls = f.kind === 'opinion' ? 'neu' : f.severity === 'High' ? 'bad' : f.severity === 'Medium' ? 'todo' : 'link';
  function setState(st) {
    var nf = arr(rv.findings).map(function (x, j) {
      return j === i ? Object.assign({}, x, { state: st }) : x;
    });
    return patch('reviews', rv.id, { findings: nf });
  }
  return h(
    'div',
    {
      class: 'q' + (f.state === 'open' ? '' : ' done'),
      style: 'margin-bottom:10px' + (f.state === 'dismissed' ? ';opacity:.6' : ''),
    },
    h(
      'div',
      { class: 'row' },
      h('span', { class: 'pill ' + cls, text: f.kind === 'opinion' ? 'Opinion' : f.severity }),
      h('b', { class: 'sp', text: f.claim }),
      f.state !== 'open'
        ? h('span', { class: 'pill neu', text: f.state === 'planned' ? 'On the Plan' : 'Dismissed' })
        : null,
    ),
    f.where ? h('p', { class: 'small mute', text: 'Where: ' + f.where }) : null,
    f.test
      ? h('p', { class: 'small', text: 'Test: ' + f.test })
      : h('p', { class: 'small mute', text: 'No test given.' }),
    f.state === 'open'
      ? h(
          'div',
          { class: 'row' },
          btn(
            'Add to Plan',
            guard(function () {
              return put('plans', uid(), {
                topic: T.id,
                pri: f.severity,
                action: 'Fix: ' + trunc(f.claim, 140),
                why: 'Review finding. Test: ' + trunc(f.test || 'none', 140),
                where: f.where || '',
                when: 'Next update',
                status: 'Open',
                note: '',
                createdAt: now(),
              }).then(function () {
                return setState('planned');
              });
            }),
          ),
          btn(
            'Does not hold',
            guard(function () {
              return setState('dismissed');
            }),
          ),
        )
      : null,
  );
}

var PRI = { High: 0, Medium: 1, Low: 2 };
