/* ---------- the sample workspace (spec/39). ---------- */
/* A made-up subject that shows each part of the app: canvases, links, groups and items to check. It also has a
   decision, dated to-dos and a Live list. It is the person's own private copy. Nothing in it is official or decided,
   because only a person does that. Every record has the workspace's own createdAt. So what the person adds later can
   be told apart. */
var SMP = {
  name: 'Sample: a community garden',
  w5: {
    who: 'Anyone new to ThoughtKnot',
    what: 'Choosing a site for a made-up community garden',
    when: '',
    where: '',
    why: 'To try ThoughtKnot before using it on real work',
    how: 'Open Start here, then change anything you like',
  },
  /* each page has one canvas. A note is [key, column, row, text]; a link is [from, to, label]. */
  pages: [
    {
      key: 'a',
      name: 'Start here',
      notes: [
        ['a1', 0, 0, 'Welcome. This garden is made up, so change anything you like.'],
        ['a2', 0, 1, 'This is a note. Select it to edit it, link it or delete it.'],
        ['a3', 1, 1, 'A link joins two notes and can say why.'],
        ['a4', 0, 2, 'Claude can add, link and sort notes. It shows a plan first, and you confirm it.'],
        ['a5', 1, 2, 'Only you can decide something or make it official.'],
        ['a6', 0, 3, 'Next: open Choose a site, from Menu or the name at the top.'],
      ],
      links: [
        ['a2', 'a3', 'is joined to'],
        ['a4', 'a5', 'because'],
      ],
    },
    {
      key: 'b',
      name: 'Choose a site',
      notes: [
        ['b1', 0, 0, 'Sunny all day'],
        ['b2', 0, 1, 'Floods in most winters'],
        ['b3', 0, 2, 'Ten minutes from the station'],
        ['b4', 1, 0, 'Shade after 3 pm'],
        ['b5', 1, 1, 'Needs permission from the council'],
        ['b6', 1, 2, 'Has a water tap'],
      ],
      groups: [
        ['Riverside field', ['b1', 'b2', 'b3']],
        ['Old school yard', ['b4', 'b5', 'b6']],
      ],
      links: [['b6', 'i1', 'supports']],
      items: [
        ['i1', 1, 3.6],
        ['i2', 0, 3.6],
      ],
    },
    {
      key: 'c',
      name: 'Opening day',
      notes: [
        ['c1', 0, 0, 'The to-dos for opening day have dates.'],
        ['c2', 0, 1, 'View this page as a Timeline to see them in order of date.'],
        ['c3', 1, 1, 'Dates count from the day you added this sample.'],
      ],
      links: [['c1', 'c2', '']],
    },
  ],
  items: [
    ['i1', 'thesis', 'H1', 'The yard grows more', 'medium', 'It has a water tap, so more food in the first year'],
    ['i2', 'assumption', 'A1', '20 households will join', 'high', 'Made up for this sample'],
    ['i3', 'term', 'T1', 'Plot', '', 'The strip of ground one household looks after.'],
  ],
  /* action, why it matters, priority, first day, last day: days from when the sample was added */
  todos: [
    ['Ask the council for permission', 'Nothing can start without it', 'High', 0, 5],
    ['Invite households to join', 'Tests whether 20 will join', 'High', 3, 12],
    ['Mark out the plots', 'Each household needs to know its strip', 'Medium', 13, 16],
    ['Hold the opening day', 'The first planting', 'Medium', 20, 20],
  ],
  decision: {
    question: 'Which site should the garden use?',
    context: 'Compare the two groups on the page Choose a site, then decide.',
    options: [
      { text: 'Riverside field', pro: 'Sunny all day', con: 'Floods in most winters' },
      { text: 'Old school yard', pro: 'Has a water tap', con: 'Shade after 3 pm' },
    ],
  },
  question: ['Which vegetables are easiest for people new to growing food?', 'It decides what to plant first.'],
};
/* where a column and row sit on a canvas: two columns, so a phone shows a whole canvas at a readable size */
function smpAt(col, row) {
  return { x: 40 + col * 270, y: 60 + row * 110 };
}
/* the workspace's own kinds and verbs: a thesis, an assumption and what one rests on */
function smpModel(more) {
  return {
    kinds: CLAIM_KINDS.map(function (k) {
      return { id: k[0], label: k[1], prefix: k[2], meaning: k[3] };
    }).concat(more || []),
    verbs: ['rests on', 'contradicts'].map(function (v) {
      return { verb: v, inverse: CLAIM_VERBS[v].inverse, meaning: CLAIM_VERBS[v].meaning };
    }),
    fields: {},
  };
}
function smpItem(x, at) {
  var o = {
    kind: x[1],
    ref: x[2],
    name: x[3],
    code: '',
    owner: '',
    version: '',
    asOf: '',
    url: '',
    impact: 'Medium',
    status: 'not checked',
    key: false,
    own: true,
    note: x[4] ? '' : x[5],
  };
  if (x[6]) o.props = x[6];
  if (!x[4]) return o;
  o.conf = { level: x[4], why: x[5], by: 'you', at: at };
  o.verdict = { state: x[1] === 'thesis' ? 'open' : 'held', by: 'you', at: at };
  return o;
}
/* one page: its canvas, then the notes, groups, links and item places on it */
function smpPageOps(add, id, pg, n) {
  var cid = id(pg.key + 'canvas');
  add('containers', cid, { name: pg.name + ' canvas', kind: pg.kind || 'board', filter: {} });
  add('pages', id(pg.key + 'page'), { name: pg.name, parent: '', at: n + 1, containers: [cid] });
  var el = function (key, o) {
    add('boardels', id(key), Object.assign({ container: cid, by: 'you' }, o));
  };
  pg.notes.forEach(function (x) {
    el(x[0], Object.assign({ type: 'note', uid: '', text: x[3] }, smpAt(x[1], x[2])));
  });
  (pg.groups || []).forEach(function (g, i) {
    el(pg.key + 'group' + i, { type: 'group', uid: '', label: g[0], members: g[1].map(id) });
  });
  (pg.links || []).forEach(function (l, i) {
    el(pg.key + 'link' + i, { type: 'link', from: id(l[0]), to: id(l[1]), label: l[2] });
  });
  (pg.items || []).forEach(function (x) {
    var key = id('') + '_' + cid + '_' + id(x[0]);
    add('layout', key, Object.assign({ item: id(x[0]), container: cid, by: 'you' }, smpAt(x[1], x[2])));
  });
}
/* every step that makes the sample, as one list: the workspace's id starts the id of everything in it */
function smpOps(tid, at, from) {
  var smp = from || SMP,
    ops = [],
    id = function (key) {
      return tid + key;
    },
    add = function (c, rid, o) {
      ops.push(opNew(c, tid, rid, Object.assign(c === 'topics' ? {} : { topic: tid }, o, { createdAt: at })));
    };
  add('topics', tid, {
    name: smp.name,
    w5: smp.w5,
    asOf: '',
    rules: [],
    reviewers: [],
    sample: smp.id || true,
    model: smpModel(smp.kinds),
  });
  smp.items.forEach(function (x) {
    add('items', id(x[0]), smpItem(x, at));
  });
  add('relations', id('rel'), {
    from: id('i1'),
    to: id('i2'),
    label: 'rests on',
    status: 'my link',
    by: 'you',
    why: '',
  });
  smp.pages.forEach(function (pg, n) {
    smpPageOps(add, id, pg, n);
  });
  smp.todos.forEach(function (x, i) {
    add('plans', id('todo' + i), {
      action: x[0],
      why: x[1],
      pri: x[2],
      status: 'Open',
      owner: '',
      start: addDays(today(), x[3]),
      due: addDays(today(), x[4]),
      at: { k: 'page', id: id('cpage'), sub: false },
    });
  });
  add(
    'decisions',
    id('dec'),
    Object.assign({ status: 'open', chosen: null, why: '', effects: '', by: 'you' }, smp.decision),
  );
  add('questions', id('ask'), { text: smp.question[0], why: smp.question[1], state: 'open' });
  add('livelists', id('list'), {
    name: 'Not checked yet',
    scope: 'ws',
    page: '',
    query: 'status:"not checked"',
    sort: 'name',
  });
  return ops;
}
