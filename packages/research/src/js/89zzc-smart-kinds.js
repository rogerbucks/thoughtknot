/* Smart templates (spec/48): shapes that know what they mean.
   Each one is made of ordinary notes, links and groups, so every view, comment, tag and Undo works on it. The outer
   group carries `smart` {k: which template, hub: the note the rest is about}. Each part of it is a group inside.
   A part has its own `smart` {zone, i: which part, x, y, verb: how its notes link to the hub}. What a note means is
   read from where it sits and what it links to, never stored twice. A starter note holds its first words in
   `starter`, and stops being one once a person types over them. */
var SM = {
  w: 300,
  gap: 24,
  m2: {
    label: '2x2',
    title: 'Effort and impact',
    about: 'Sort ideas by two questions.',
    x: 'Effort',
    y: 'Impact',
    add: 'Add idea',
    fresh: 'New idea',
    zones: [
      { label: 'Quick wins', x: 'Low', y: 'High', first: 'Low effort, high impact' },
      { label: 'Big bets', x: 'High', y: 'High', first: 'High effort, high impact' },
      { label: 'Fill-ins', x: 'Low', y: 'Low', first: 'Low effort, low impact' },
      { label: 'Leave for now', x: 'High', y: 'Low', first: 'High effort, low impact' },
    ],
  },
  swot: {
    label: 'SWOT',
    title: 'SWOT',
    about: 'Weigh what helps and harms, inside and out.',
    x: 'Effect',
    y: 'Where',
    add: 'Add point',
    fresh: 'New point',
    zones: [
      { label: 'Strengths', x: 'Helpful', y: 'Inside', first: 'What do we do well?' },
      { label: 'Weaknesses', x: 'Harmful', y: 'Inside', first: 'What holds us back?' },
      { label: 'Opportunities', x: 'Helpful', y: 'Outside', first: 'What could we gain?' },
      { label: 'Threats', x: 'Harmful', y: 'Outside', first: 'What could hurt us?' },
    ],
  },
  tree: {
    label: 'Decision tree',
    title: 'Decision tree',
    about: 'Follow each answer to what it leads to.',
    add: 'Add branch',
    fresh: 'What happens then',
    hub: 'What is the question?',
    kids: [
      ['Yes', 'What happens if yes?'],
      ['No', 'What happens if no?'],
    ],
  },
  cause: {
    label: 'Cause and effect',
    title: 'Cause and effect',
    about: 'Find what may be behind a problem.',
    add: 'Add cause',
    fresh: 'New cause',
    hub: 'What went wrong?',
    cols: ['Kind', 'Cause', 'Effect'],
    zones: [
      { label: 'People', verb: 'may cause', first: 'Who was involved?' },
      { label: 'Process', verb: 'may cause', first: 'Which step failed?' },
      { label: 'Tools', verb: 'may cause', first: 'What was missing?' },
      { label: 'Surroundings', verb: 'may cause', first: 'What else changed?' },
    ],
  },
  sides: {
    label: 'For and against',
    title: 'For and against',
    about: 'Set out the reasons on both sides.',
    add: 'Add reason',
    fresh: 'New reason',
    hub: 'What are we proposing?',
    cols: ['Side', 'Reason', 'About'],
    zones: [
      { label: 'For', verb: 'supports', first: 'Why should we?' },
      { label: 'Against', verb: 'argues against', first: 'Why should we not?' },
    ],
  },
};
var SM_KINDS = ['m2', 'swot', 'tree', 'cause', 'sides'];

/* where each part goes, from the template's top left corner: {w, h, hub: [x, y], zones: [[x, y, height]]} */
function smPlan(k) {
  var K = SM[k],
    W = SM.w,
    G = SM.gap,
    two = 2 * W + G;
  if (k === 'tree')
    return {
      w: 560,
      h: 250,
      hub: [16, 100],
      kids: [
        [340, 40],
        [340, 170],
      ],
    };
  if (k === 'cause')
    return {
      w: W + 380,
      h: 4 * 140 + 50,
      hub: [W + 170, 34 + 2 * 140 - 40],
      zones: K.zones.map(function (z, i) {
        return [16, 34 + i * 140, 124];
      }),
    };
  if (k === 'sides')
    return {
      w: two + 32,
      h: 400,
      hub: [16 + two / 2 - TW / 2, 34],
      zones: [
        [16, 170, 210],
        [16 + W + G, 170, 210],
      ],
    };
  return {
    w: two + 32,
    h: 450,
    zones: K.zones.map(function (z, i) {
      return [16 + (i % 2) * (W + G), 34 + Math.floor(i / 2) * (180 + G), 180];
    }),
  };
}
/* the changes that make a built-in template at x, y on this canvas; id is its outer group */
function smMakeOps(k, c, x, y) {
  var K = SM[k],
    P = smPlan(k),
    t = now(),
    ops = [],
    top = uid(),
    members = [];
  var rec = function (type, more) {
    return Object.assign(
      { topic: T.id, type: type, container: c.cid, uid: S.me || '', by: 'you', createdAt: t++ },
      more,
    );
  };
  var note = function (text, at) {
    var id = uid();
    ops.push(elAdd(id, rec('note', { text: text, starter: text, x: Math.round(x + at[0]), y: Math.round(y + at[1]) })));
    return id;
  };
  var link = function (from, to, label) {
    ops.push(elAdd(uid(), rec('link', { from: from, to: to, label: label })));
  };
  var hub = K.hub ? note(K.hub, P.hub) : '';
  if (hub) members.push(hub);
  (K.kids || []).forEach(function (kid, i) {
    var id = note(kid[1], P.kids[i]);
    link(hub, id, kid[0]);
    members.push(id);
  });
  (K.zones || []).forEach(function (z, i) {
    var at = P.zones[i],
      first = note(z.first, [at[0] + 16, at[1] + 34]),
      gid = uid(),
      smart = { zone: k, i: i };
    if (z.x) Object.assign(smart, { x: z.x, y: z.y });
    if (z.verb) {
      smart.verb = z.verb;
      link(first, hub, z.verb);
    }
    ops.push(elAdd(gid, rec('group', { label: z.label, members: [first], minW: SM.w, minH: at[2], smart: smart })));
    members.push(gid);
  });
  var own = { k: k };
  if (hub) own.hub = hub;
  if (K.x) Object.assign(own, { x: K.x, y: K.y });
  ops.push(elAdd(top, rec('group', { label: K.title, members: members, minW: P.w, minH: P.h, smart: own })));
  return { ops: ops, id: top };
}

/* ---------- which one a box belongs to ---------- */
function smOuter(g) {
  return !!(g && g.type === 'group' && g.smart && SM_KINDS.indexOf(g.smart.k) >= 0);
}
function smZone(g) {
  return !!(g && g.type === 'group' && g.smart && SM_KINDS.indexOf(g.smart.zone) >= 0);
}
/* the outer group of a note, part or group, or null */
function smTopOf(id) {
  for (var g = grpById(id) || parentGroup(id), n = 0; g && n < 7; g = parentGroup(g.id), n++) if (smOuter(g)) return g;
  return null;
}
/* the note the rest is about. A copied canvas has new ids, so there it is the first note that is in no part. */
function smHub(top) {
  var mine = (top.members || []).filter(function (id) {
    return !grpById(id) && !!elmOf(id);
  });
  if (!SM[top.smart.k].hub) return '';
  return mine.indexOf(top.smart.hub) >= 0 ? top.smart.hub : mine[0] || '';
}
function smStarter(o) {
  return !!(o && o.starter && o.text === o.starter);
}

/* ---------- the next step: one more idea, cause, reason or branch, in its place and linked ---------- */
function smLowest(ids, c) {
  return ids.reduce(
    function (m, id) {
      var b = boxOf(id, c);
      return b ? { x: Math.min(m.x, b.x), y: Math.max(m.y, b.y + b.h) } : m;
    },
    { x: 1e9, y: -1e9 },
  );
}
/* the answer a new branch starts with */
function smAnswer(from) {
  var used = EL.filter(function (e) {
    return e.type === 'link' && e.from === from;
  }).map(function (e) {
    return e.label;
  });
  return (
    ['Yes', 'No'].find(function (a) {
      return used.indexOf(a) < 0;
    }) || 'Otherwise'
  );
}
/* g is a part, or a whole tree. from is the tree note to branch from; without one, the question itself. */
function smAddPlan(g, c, from) {
  var top = smOuter(g) ? g : smTopOf(g.id);
  if (!top) return null;
  var K = SM[top.smart.k],
    hub = smHub(top);
  if (smZone(g)) {
    var f = groupBox(g, c),
      low = smLowest(leaves(g), c);
    if (!f) return null;
    if (low.x > 1e8) low = { x: f.x + 16, y: f.y + 22 };
    return { into: g, K: K, x: low.x, y: low.y + 12, to: g.smart.verb ? hub : '', label: g.smart.verb };
  }
  if (!K.kids) return null;
  var up = (from && boxOf(from, c)) || (hub && boxOf(hub, c));
  if (!up) return null;
  var kids = EL.filter(function (e) {
      return e.type === 'link' && e.from === up.o.id && boxOf(e.to, c);
    }).map(function (e) {
      return e.to;
    }),
    x = up.x + up.w + 134,
    y = kids.length ? smLowest(kids, c).y + 24 : up.y;
  return { into: g, K: K, x: x, y: smClear(x, y, c), from: up.o.id, label: smAnswer(up.o.id) };
}
/* the first height at or below y where a note at x covers nothing */
function smClear(x, y, c) {
  var bs = boardBoxes(c),
    hit = function (b) {
      return b.x < x + TW + 12 && b.x + b.w > x - 12 && b.y < y + 60 && b.y + b.h > y - 12;
    };
  for (var i = 0, b; i < 200 && (b = bs.find(hit)); i++) y = b.y + b.h + 24;
  return y;
}
function smAdd(gid, c, from) {
  var g = grpById(gid),
    p = g && smAddPlan(g, c, from);
  if (!p) return Promise.resolve('');
  var id = uid(),
    base = { topic: T.id, container: c.cid, uid: S.me || '', by: 'you', createdAt: now() };
  return elRun(
    function () {
      var ops = [
        elAdd(
          id,
          Object.assign({}, base, {
            type: 'note',
            text: p.K.fresh,
            starter: p.K.fresh,
            x: Math.round(p.x),
            y: Math.round(p.y),
          }),
        ),
      ];
      if (p.from || p.to)
        ops.push(
          elAdd(uid(), Object.assign({}, base, { type: 'link', from: p.from || id, to: p.to || id, label: p.label })),
        );
      return ops.concat(
        patchOps([{ k: 'els', o: g, f: { members: (g.members || []).concat([id]), rev: (g.rev || 0) + 1 } }]),
      );
    },
    p.K.add,
    'Added. Type over it, or Undo.',
  )
    .then(function () {
      return cvArrived([id]);
    })
    .then(function () {
      S.sel = id;
      S.multi = [];
      render();
      clearSoon(gid, c);
      var svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]');
      if (svg) inlineEdit(svg, id, c);
      return id;
    });
}
