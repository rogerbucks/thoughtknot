/* ---------- audiences and outputs (stream O, steps 6 and 8) ---------- */
// An audience is a lens on the same facts: which kinds, how much detail, what tone, and
// whether it can be published. An output is a piece of writing for one audience. It records
// the facts it was built from (id and updatedAt), so a change marks only that output stale
// and Rebuild touches only stale outputs.
var DETAIL = [
  ['brief', 'Brief: the headline and the few things that matter'],
  ['standard', 'Standard: main points with names and codes'],
  ['full', 'Full: every item and link in scope'],
];
var AUD_PRESETS = [
  {
    name: 'Executive',
    detail: 'brief',
    tone: 'Plain English, decisions and risks first, no jargon',
    kinds: [],
    showUnchecked: false,
    publishable: true,
  },
  {
    name: 'Practitioner',
    detail: 'standard',
    tone: 'Practical: what to do and where it maps',
    kinds: [],
    showUnchecked: true,
    publishable: false,
  },
  {
    name: 'Auditor',
    detail: 'full',
    tone: 'Exact: sources, versions, dates and trust labels on every claim',
    kinds: [],
    showUnchecked: true,
    publishable: false,
  },
];
function audiences() {
  return T && Array.isArray(T.audiences) ? T.audiences : [];
}
function audById(id) {
  return (
    audiences().filter(function (a) {
      return a.id === id;
    })[0] || null
  );
}
function outsHere() {
  return (S.outs || []).filter(function (o) {
    return T && o.topic === T.id;
  });
}
function inScope(a) {
  var its = I.filter(function (i) {
    return (
      (!a.kinds || !a.kinds.length || a.kinds.indexOf(i.kind) >= 0) && (a.showUnchecked || i.status !== 'not checked')
    );
  });
  var ids = {};
  its.forEach(function (i) {
    ids[i.id] = 1;
  });
  return {
    items: its,
    rels: R.filter(function (r) {
      return ids[r.from] && ids[r.to];
    }),
  };
}
function stamp(list) {
  var m = {};
  list.forEach(function (x) {
    m[x.id] = x.updatedAt || x.createdAt || 0;
  });
  return m;
}
// Why an output is stale, or '' when it is current.
function staleWhy(o) {
  var a = audById(o.audience);
  if (!a) return 'Its audience was removed.';
  var b = o.builtFrom || {},
    sc = inScope(a),
    n = 0,
    gone = 0,
    added = 0;
  [
    ['items', sc.items, I],
    ['rels', sc.rels, R],
  ].forEach(function (x) {
    var was = b[x[0]] || {},
      now = {};
    x[1].forEach(function (r) {
      now[r.id] = 1;
      if (!(r.id in was)) added++;
      else if (String(was[r.id]) !== String(r.updatedAt || r.createdAt || 0)) n++;
    });
    Object.keys(was).forEach(function (id) {
      if (!now[id]) gone++;
    });
  });
  if (String(o.audSig || '') !== audSig(a)) return 'The audience settings changed.';
  var p = [];
  if (n) p.push(n + ' changed');
  if (added) p.push(added + ' new');
  if (gone) p.push(gone + ' removed or out of scope');
  return p.length ? 'Facts ' + p.join(', ') + ' since it was written.' : '';
}
function audSig(a) {
  return JSON.stringify([a.name, a.detail, a.tone, a.kinds, a.showUnchecked, a.publishable]);
}
function audForm(a) {
  var ks = KINDS.map(function (k) {
    return {
      id: 'k_' + k[0],
      type: 'check',
      label: 'Include ' + k[1].toLowerCase(),
      value: a ? !a.kinds || !a.kinds.length || a.kinds.indexOf(k[0]) >= 0 : true,
    };
  });
  openForm(
    a ? 'Edit audience' : 'Add audience',
    [
      { id: 'name', label: 'Audience', value: a ? a.name : '', placeholder: 'Executive' },
      { id: 'detail', label: 'Detail', type: 'select', options: DETAIL, value: a ? a.detail : 'standard' },
      {
        id: 'tone',
        label: 'Tone and needs',
        type: 'textarea',
        value: a ? a.tone : '',
        hint: 'What this reader cares about and how to write for them.',
      },
      {
        id: 'showUnchecked',
        type: 'check',
        label: 'Include items that are not checked yet (they stay labelled)',
        value: a ? a.showUnchecked : true,
      },
      {
        id: 'publishable',
        type: 'check',
        label:
          'Publishable: mark writing for this audience as fit to share outside the workspace (a label shown on the output; Copy still works for every output)',
        value: a ? a.publishable : false,
      },
    ].concat(ks),
    'Save',
    function (v) {
      if (!v.name) throw new Error('Name the audience.');
      var kinds = KINDS.filter(function (k) {
        return v['k_' + k[0]];
      }).map(function (k) {
        return k[0];
      });
      if (!kinds.length) throw new Error('Include at least one kind.');
      var o = {
        id: a ? a.id : uid(),
        name: v.name,
        detail: v.detail,
        tone: v.tone,
        showUnchecked: v.showUnchecked,
        publishable: v.publishable,
        kinds: kinds.length === KINDS.length ? [] : kinds,
      };
      var list = audiences()
        .filter(function (x) {
          return x.id !== o.id;
        })
        .concat([o]);
      return patch('topics', T.id, { audiences: list });
    },
  );
}
function addPreset(p) {
  return patch('topics', T.id, { audiences: audiences().concat([Object.assign({ id: uid() }, p)]) });
}
function writeFor(a, old) {
  if (!S.sample) return Promise.reject(new Error('Claude is not available here.'));
  var sc = inScope(a),
    words = { brief: 120, standard: 300, full: 700 }[a.detail] || 300;
  var facts = {
    items: sc.items.map(function (i) {
      return {
        name: i.name,
        code: i.code,
        aka: akaList(i.aka),
        kind: i.kind,
        definition: i.definition || '',
        owner: i.owner,
        version: i.version,
        asOf: i.asOf,
        status: i.status,
        mySuggestion: !!i.own,
      };
    }),
    relationships: sc.rels.map(function (r) {
      var x = itemById(r.from),
        y = itemById(r.to);
      return { from: x ? x.name : '?', verb: relLabel(r), to: y ? y.name : '?', status: r.status, why: r.why || '' };
    }),
  };
  var p =
    'Write for this AUDIENCE: ' +
    a.name +
    '. Detail: ' +
    a.detail +
    ' (at most ' +
    words +
    ' words). Tone and needs: ' +
    (a.tone || 'plain English') +
    '.\nTopic: ' +
    T.name +
    '.\nRules: use only the facts below. Never call anything official unless its status is official. Mark anything not checked as "not checked" and anything my link as "unofficial". Names first, codes in brackets. No order words unless the facts define an order.\nFacts: ' +
    JSON.stringify(facts) +
    '\nReturn ONLY JSON: {"title":"short title","text":"the writing, plain text with line breaks","why":"one sentence on what you chose to put first and why"}';
  return S.sample(p, { modelTier: 'complex', cache: false }).then(function (res) {
    var d = parseJson(res.text) || {};
    var text = str(d.text) || str(res.text);
    if (!text) throw new Error('Claude returned nothing.');
    var o = {
      topic: T.id,
      audience: a.id,
      name: str(d.title) || a.name + ' summary',
      text: text,
      why: str(d.why),
      builtFrom: { items: stamp(sc.items), rels: stamp(sc.rels) },
      audSig: audSig(a),
      builtAt: now(),
      by: 'claude',
      publishable: !!a.publishable,
      createdAt: old ? old.createdAt : now(),
    };
    return put('outputs', old ? old.id : uid(), o);
  });
}
function rebuildStale() {
  var st = outsHere().filter(function (o) {
    return staleWhy(o) && audById(o.audience);
  });
  if (!st.length) {
    toast('Every output is current.');
    return Promise.resolve();
  }
  return st
    .reduce(function (p, o) {
      return p.then(function () {
        return writeFor(audById(o.audience), o);
      });
    }, Promise.resolve())
    .then(function () {
      toast('Rebuilt ' + st.length + ' stale output' + (st.length > 1 ? 's' : '') + '. The rest were current.');
    });
}
VIEWS.outputs = function () {
  if (!T) return noTopic();
  var root = h('div', { class: 'stack' }),
    au = audiences(),
    os = outsHere(),
    stale = os.filter(function (o) {
      return staleWhy(o);
    });
  root.append(
    sec(
      'Audiences',
      h('p', {
        class: 'sowhat',
        text: 'The same facts, written for different readers. Nothing is copied: each output is rebuilt from Master data.',
      }),
      au.length
        ? tbl(
            ['Audience', 'Detail', 'Tone', 'Scope', ''],
            au.map(function (a) {
              return h(
                'tr',
                null,
                td(
                  h('b', { text: a.name }),
                  a.publishable
                    ? h('div', null, h('span', { class: 'pill ok', text: 'publishable' }))
                    : h('div', null, h('span', { class: 'pill neu', text: 'internal' })),
                ),
                td(a.detail),
                td(a.tone || ''),
                td(
                  (a.kinds && a.kinds.length ? a.kinds.join(', ') : 'all kinds') +
                    (a.showUnchecked ? '' : ', checked only'),
                ),
                td(
                  h(
                    'div',
                    { class: 'acts' },
                    S.sample
                      ? btn(
                          'Write',
                          guard(function () {
                            return writeFor(a);
                          }),
                        )
                      : null,
                    btn('Edit', function () {
                      audForm(a);
                    }),
                    btn(
                      'Remove',
                      function () {
                        askConfirm(
                          'Remove audience',
                          'Remove "' + a.name + '"? Its outputs stay but show as stale.',
                          'Remove',
                          function () {
                            return patch('topics', T.id, {
                              audiences: au.filter(function (x) {
                                return x.id !== a.id;
                              }),
                            });
                          },
                        );
                      },
                      'danger',
                    ),
                  ),
                ),
              );
            }),
          )
        : h('p', { class: 'empty', text: 'No audiences yet. Start from a preset or add your own.' }),
      h(
        'div',
        { class: 'row' },
        btn('Add audience', function () {
          audForm();
        }),
        AUD_PRESETS.filter(function (p) {
          return !au.some(function (a) {
            return a.name === p.name;
          });
        }).map(function (p) {
          return btn(
            'Add ' + p.name.toLowerCase(),
            guard(function () {
              return addPreset(p);
            }),
          );
        }),
      ),
    ),
  );
  root.append(
    sec(
      'Outputs',
      h('p', {
        class: 'sowhat',
        text: os.length
          ? stale.length
            ? stale.length + ' of ' + os.length + ' out of date. Rebuild touches only those.'
            : 'All ' + os.length + ' current.'
          : 'Nothing written yet.',
      }),
      stale.length && S.sample
        ? h('div', { class: 'row' }, btn('Rebuild ' + stale.length + ' stale', guard(rebuildStale), 'primary'))
        : null,
      os.map(function (o) {
        var a = audById(o.audience),
          w = staleWhy(o);
        return h(
          'article',
          { class: 'card out' + (w ? ' stale' : ''), 'data-id': o.id },
          h(
            'div',
            { class: 'row' },
            h('b', { text: o.name }),
            h('span', {
              class: 'mute small',
              text: ' for ' + (a ? a.name : '(removed audience)') + ', ' + new Date(o.builtAt).toLocaleString(),
            }),
            h('span', { class: 'sp' }),
            w
              ? h('span', { class: 'pill todo', title: w, text: 'Out of date' })
              : h('span', { class: 'pill ok', text: 'Current' }),
          ),
          w ? h('p', { class: 'small', text: w }) : null,
          h('pre', { class: 'outtext', text: o.text }),
          o.why ? h('p', { class: 'small mute', text: 'Why this shape: ' + o.why }) : null,
          h(
            'div',
            { class: 'acts' },
            btn('Copy', function () {
              try {
                navigator.clipboard.writeText(o.text).then(function () {
                  toast('Copied.');
                });
              } catch (e) {
                toast('Copy is blocked here.');
              }
            }),
            a && S.sample
              ? btn(
                  w ? 'Rebuild' : 'Rewrite',
                  guard(function () {
                    return writeFor(a, o);
                  }),
                )
              : null,
            btn(
              'Delete',
              function () {
                askConfirm('Delete output', 'Delete "' + o.name + '"?', 'Delete', function () {
                  return del('outputs', o.id);
                });
              },
              'danger',
            ),
          ),
        );
      }),
    ),
  );
  return root;
};
