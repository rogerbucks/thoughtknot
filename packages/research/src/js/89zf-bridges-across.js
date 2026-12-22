/* Bridges to the person's other workspaces (spec/27).
   An item here may pair with an item in another workspace. They have the same name, or share telling words.
   Pairs are worked out on this screen each time and never saved. A client's words stay behind that client's wall.
   Notes held back from Obsidian are left out. A workspace that others can see gets no pairs, because a question
   made from one names the other item. */
var ACROSS_MAX = 8,
  ACROSS_POOL = 2000;
/* why this workspace gets no bridges from the others, or '' when it may */
function acrossOff(t) {
  if (!t) return 'Open a workspace first.';
  if (isVocab(t) || t.scratch || t.sample) return 'This workspace is not compared with your others.';
  return shareState(t) !== 'private' || nsGrantsFor(t.id).length
    ? 'This workspace is shared, so names from your other workspaces are kept out of it.'
    : '';
}
/* another workspace may be named here when it is the person's own, and general work or the same client's */
function acrossOk(o, t) {
  if (o.id === t.id || o._home === 'g' || !canChange(o) || o.scratch || o.sample || isVocab(o)) return false;
  return !wsClient(o) || wsClient(o) === wsClient(t);
}
function acrossPool(t) {
  var ws = {};
  S.topics.forEach(function (o) {
    if (acrossOk(o, t)) ws[o.id] = { id: o.id, name: o.name };
  });
  var list = (S.items || [])
    .filter(function (i) {
      return ws[i.topic] && !isClaim(i) && !shareBlocked(i);
    })
    .slice(0, ACROSS_POOL);
  return { ws: ws, list: list };
}
function sameName(a, b) {
  var x = str(a.name).trim().toLowerCase();
  return !!x && x === str(b.name).trim().toLowerCase();
}
/* words to the items here that hold them, so each item elsewhere meets only the ones it shares a word with */
function wordIndex(its, ws) {
  var m = new Map();
  its.forEach(function (i) {
    ws[i.id].forEach(function (w) {
      if (!m.has(w)) m.set(w, []);
      m.get(w).push(i);
    });
  });
  return m;
}
function acrossPairs(its, pool, ws, skip) {
  var all = its.concat(pool.list),
    df = wordCounts(
      all.map(function (i) {
        return ws[i.id];
      }),
    ),
    index = wordIndex(its, ws),
    out = [];
  pool.list.forEach(function (o) {
    var shared = new Map();
    telling(ws[o.id], df, all.length).forEach(function (w) {
      (index.get(w) || []).forEach(function (i) {
        if (!shared.has(i)) shared.set(i, []);
        shared.get(i).push(w);
      });
    });
    its.forEach(function (i) {
      if (sameName(i, o) && !shared.has(i)) shared.set(i, []);
    });
    shared.forEach(function (list, i) {
      var same = sameName(i, o),
        key = bridgeKey(i.id, o.id);
      if ((!same && list.length < 2) || skip[key]) return;
      out.push({
        a: i,
        b: o,
        key: key,
        score: sumRare(list, df, all.length) + (same ? rareness(all.length, 1) : 0),
        why: same ? 'The same name in both workspaces.' : 'Both mention: ' + list.slice(0, 4).join(', ') + '.',
        workspace: pool.ws[o.topic],
      });
    });
  });
  return out;
}
function bridgesAcross() {
  if (acrossOff(T)) return [];
  var skip = {},
    ws = {},
    used = {},
    pool = acrossPool(T),
    its = I.filter(function (i) {
      return !isClaim(i);
    }).slice(0, 400);
  probesOf(T).forEach(function (p) {
    if (p.key) skip[p.key] = 1;
  });
  (S.rels || []).forEach(function (r) {
    skip[bridgeKey(r.from, r.to)] = 1;
  });
  its.concat(pool.list).forEach(function (i) {
    ws[i.id] = words(i);
  });
  /* no item takes more than two places, so one busy item cannot fill the list */
  return acrossPairs(its, pool, ws, skip)
    .sort(function (p, q) {
      return q.score - p.score || (p.key < q.key ? -1 : 1);
    })
    .filter(function (b) {
      var x = (used[b.a.id] = (used[b.a.id] || 0) + 1),
        y = (used[b.b.id] = (used[b.b.id] || 0) + 1);
      return x <= 2 && y <= 2;
    })
    .slice(0, ACROSS_MAX);
}
/* every reader of bridges() gets these too, each with the other workspace's id and name in `workspace` */
var bridgesHere = bridges;
bridges = function () {
  return bridgesHere().concat(bridgesAcross());
};
var bridgeActHere = bridgeAct;
bridgeAct = function (b, how) {
  if (!b.workspace) return bridgeActHere(b, how);
  if (how === 'open') {
    S.topicId = b.workspace.id;
    save();
    pick();
    openTarget(b.b.id);
    return Promise.resolve();
  }
  if (how === 'dismiss')
    return saveProbes(
      probesOf(T).concat([
        { type: 'bridge', key: b.key, text: 'A link to another workspace', state: 'dismissed', by: 'you' },
      ]),
    );
  if (how !== 'ask') return Promise.reject(new Error('Ask it as a question: links stay inside one workspace.'));
  var off = acrossOff(T);
  if (off) return Promise.reject(new Error(off));
  if (openQs().length >= CAP) return Promise.reject(new Error('The question queue is full.'));
  return put('questions', uid(), {
    topic: T.id,
    text:
      'How does ' +
      b.a.name +
      ' relate to ' +
      b.b.name +
      ' in the workspace ' +
      b.workspace.name +
      ', and does that open a new area?',
    why: b.why,
    state: 'open',
    createdAt: now(),
  });
};
function acrossRow(b) {
  var act = function (how) {
      return guard(function () {
        return bridgeAct(b, how);
      });
    },
    acts = [
      { label: 'Ask as a question', run: act('ask') },
      { label: 'Open it there', run: act('open') },
      { label: 'Turn down', run: act('dismiss') },
    ];
  return h(
    'tr',
    { class: 'bridge across', 'data-key': b.key },
    td(b.a.name),
    td(h('b', { text: b.b.name }), h('div', { class: 'small mute', text: 'in ' + b.workspace.name })),
    td(b.why),
    td(
      h(
        'div',
        { class: 'acts' },
        talkActs(acts, function () {
          return {
            title: b.a.name + ' \u2194 ' + b.b.name,
            about: 'A link to another workspace that might open a new research area',
            details: ['Why: ' + b.why, 'The other workspace: ' + b.workspace.name],
          };
        }),
      ),
    ),
  );
}
function acrossSec() {
  var off = acrossOff(T),
    list = off ? [] : bridgesAcross();
  return sec(
    'Links to your other workspaces',
    h('p', {
      class: 'small mute',
      text: off || 'Things here that share a name or rare words with something in another workspace of yours.',
    }),
    list.length
      ? tbl(['Here', 'There', 'Why', ''], list.map(acrossRow))
      : off
        ? null
        : h('p', { class: 'small mute', text: 'None found yet.' }),
  );
}
