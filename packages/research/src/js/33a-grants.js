/* ---------- named sharing: grants, projections and checked changes (spec/37) ----------
 Host-free: no page, no store, no other module. The app loads it inside its closure and test/app.test.js runs it in
 Node. A grant gives one person a role on one workspace, whole or in part. The owner's app builds each person's
 copy (the projection) from it, and checks each change that person sends back before anything is saved. */
var NS_ROLES = ['viewer', 'commenter', 'editor', 'owner'];
var NS_CAN = {
  viewer: { read: 1 },
  commenter: { read: 1, comment: 1 },
  editor: { read: 1, comment: 1, edit: 1, add: 1 },
  owner: { read: 1, comment: 1, edit: 1, add: 1, remove: 1, approve: 1 },
};
function nsCan(role, act) {
  return !!(NS_CAN[role] && NS_CAN[role][act]);
}
/* The store rules the live page declares (spec/37). Nobody below platform Editor reads the shared area.
 Each person reads their own share and writes only their own inbox. */
var NS_RULES = [
  { path: '', read: 'admin', write: 'admin' },
  { path: 'data/users/{self}', read: 'view', write: 'interact' },
  { path: 'shares', read: 'owner', write: 'owner' },
  { path: 'shares/{self}', read: 'view', write: 'owner' },
  { path: 'inbox', read: 'owner', write: 'owner' },
  { path: 'inbox/{self}', read: 'view', write: 'interact' },
];
/* collections a person may change through a share; workspaces, .Plan rows, reviews and logs stay the owner's */
var NS_EDITABLE = {
  items: 1,
  relations: 1,
  questions: 1,
  sources: 1,
  boardels: 1,
  layout: 1,
  pages: 1,
  containers: 1,
  comments: 1,
  decisions: 1,
  feedback: 1,
};
/* never sent to a share: internal records, and fields that name private places */
var NS_SKIP = { plans: 1, reviews: 1, feeds: 1, outputs: 1 };
var NS_STRIP = ['_home', 'instance', 'vault', 'obsidian', 'ext', 'svc'];
/* fields a person can never set through a share, whatever their role: a change that sets one is refused */
var NS_LOCKED = {
  verifiedAt: 1,
  verifiedBy: 1,
  sharedBy: 1,
  sharedAt: 1,
  obsidian: 1,
  vault: 1,
  instance: 1,
  ext: 1,
  locked: 1,
  vocabApproved: 1,
  dupOf: 1,
};
/* fields the app keeps itself: dropped from a change and set by the owner's app */
var NS_DROP = { id: 1, rev: 1, topic: 1, uid: 1, by: 1, createdAt: 1, updatedAt: 1 };
var NS_MAX = 5000;
function nsStr(v) {
  return v == null ? '' : String(v);
}
function nsGrantOk(g) {
  if (!g || typeof g !== 'object') return 'A grant must be an object.';
  if (!/^[\w:@.+~-]{1,200}$/.test(nsStr(g.person))) return 'A grant must name a person.';
  if (!/^[\w-]{1,80}$/.test(nsStr(g.ws))) return 'A grant must name a workspace.';
  if (NS_ROLES.indexOf(g.role) < 0) return 'Unknown role: ' + nsStr(g.role);
  if (g.parts != null && !Array.isArray(g.parts)) return 'Parts must be a list.';
  if (g.client != null && typeof g.client !== 'string') return 'Client must be text.';
  return '';
}
function nsInternal(c, o) {
  return !!(NS_SKIP[c] || (c === 'pages' && /^\./.test(nsStr(o.name))) || o.internal);
}
function nsClean(o) {
  var d = {};
  Object.keys(o).forEach(function (k) {
    if (NS_STRIP.indexOf(k) < 0) d[k] = o[k];
  });
  return d;
}
/* A person's projection. cands: [{c,o}], what the app gathered for the grant. That is the whole workspace or the
 chosen parts with what goes with them, plus the workspace record and the vocabularies it uses.
 opts.held(c,o): held back (from Obsidian, not cleared). opts.topicOk(topicId): another workspace's record may
 go (a vocabulary on the Global shelf, the person's own client shelf, or this workspace's local shelf).
 Records left out that a kept link points at come back as locked placeholders: id only, no name or content. */
function nsProject(g, cands, opts) {
  opts = opts || {};
  var why = nsGrantOk(g);
  if (why) throw new Error(why);
  var held =
      opts.held ||
      function () {
        return false;
      },
    topicOk =
      opts.topicOk ||
      function () {
        return false;
      };
  var keep = {},
    docs = [],
    out = { held: 0, internal: 0, walled: 0, locked: 0 };
  (cands || []).forEach(function (x) {
    var c = x.c,
      o = x.o;
    if (!o || !o.id) return;
    var t = c === 'topics' ? o.id : o.topic;
    if (t !== g.ws && !topicOk(t)) {
      out.walled++;
      return;
    }
    if (nsInternal(c, o)) {
      out.internal++;
      return;
    }
    if (held(c, o)) {
      out.held++;
      return;
    }
    if (keep[c + '/' + o.id]) return;
    keep[c + '/' + o.id] = 1;
    docs.push({ c: c, id: o.id, data: nsClean(o) });
  });
  /* a kept link to something left out shows a locked placeholder, so nothing private leaks and the link still reads */
  var want = {};
  docs.forEach(function (d) {
    var o = d.data;
    if (d.c === 'relations') {
      [o.from, o.to].forEach(function (i) {
        if (i && !keep['items/' + i]) want[i] = 1;
      });
    }
    if (d.c === 'layout' && o.item && !keep['items/' + o.item] && !keep['boardels/' + o.item]) want[o.item] = 1;
  });
  Object.keys(want)
    .sort()
    .forEach(function (i) {
      out.locked++;
      docs.push({
        c: 'items',
        id: i,
        data: { topic: g.ws, name: 'Private item', kind: 'locked', locked: true, status: 'not checked' },
      });
    });
  if (docs.length > NS_MAX)
    throw new Error(
      'That share holds ' + docs.length + ' records, over the limit of ' + NS_MAX + '. Share fewer parts.',
    );
  out.docs = docs;
  return out;
}
/* Checks one change a person sent from their share. have: {'c/id': record} of that person's projection.
 Returns {ok:true, kind, c, id, data} with only the fields they may set, or {ok:false, why}. */
function nsCheckOp(op, g, have) {
  function no(w) {
    return { ok: false, why: w };
  }
  if (!op || typeof op !== 'object') return no('Not a change.');
  var why = nsGrantOk(g);
  if (why) return no(why);
  if (op.grant !== g.id) return no('That change names another share.');
  var kind = op.kind,
    c = nsStr(op.c),
    id = nsStr(op.id);
  if (['edit', 'add', 'remove', 'approve'].indexOf(kind) < 0) return no('Unknown change: ' + nsStr(kind));
  if (!/^[\w-]{1,80}$/.test(id)) return no('Bad record id.');
  var ex = have[c + '/' + id];
  if (ex && ex.locked) return no('That record is private.');
  if (kind === 'approve') {
    if (!nsCan(g.role, 'approve')) return no('Only a vocabulary owner can approve.');
    if (c !== 'items' || !ex) return no('Approve a term that is in the share.');
    return { ok: true, kind: kind, c: c, id: id, data: { vocabApproved: { by: g.person, at: op.at || 0 } } };
  }
  if (!NS_EDITABLE[c]) return no('That kind of record cannot be changed through a share.');
  var isComment = c === 'comments';
  if (kind === 'remove') {
    if (!ex) return no('That record is not in the share.');
    if (isComment && ex.uid === g.person && nsCan(g.role, 'comment'))
      return { ok: true, kind: kind, c: c, id: id, data: null };
    if (!nsCan(g.role, 'remove')) return no('Your role cannot delete.');
    return { ok: true, kind: kind, c: c, id: id, data: null };
  }
  if (kind === 'add' && ex) return no('That record already exists.');
  if (kind === 'edit' && !ex) return no('That record is not in the share.');
  if (isComment) {
    if (!nsCan(g.role, 'comment')) return no('Your role can only view.');
    if (kind === 'edit' && ex.uid !== g.person) return no('You can change only your own comments.');
  } else if (!nsCan(g.role, kind))
    return no(g.role === 'commenter' ? 'Your role can only comment.' : 'Your role can only view.');
  var f = op.fields;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return no('A change needs fields.');
  var data = {},
    bad = [];
  Object.keys(f).forEach(function (k) {
    if (NS_LOCKED[k]) bad.push(k);
    else if (!NS_DROP[k] && !/^_/.test(k)) data[k] = f[k];
  });
  if (bad.length) return no('Fields you cannot set: ' + bad.join(', ') + '.');
  /* only the owner's own Confirm makes anything official; anything a person changes is not checked again */
  if ('status' in data && data.status !== 'not checked' && !isComment)
    return no('Only the owner can set a trust label.');
  if (c === 'items' || c === 'relations' || c === 'questions') data.status = 'not checked';
  /* a new comment or link may only point at records the person can see */
  function inShare(i) {
    return Object.keys(have).some(function (k) {
      return k.slice(k.indexOf('/') + 1) === i && !have[k].locked;
    });
  }
  var ends = isComment ? (f.target === 'main' ? [] : [f.target]) : c === 'relations' ? [f.from, f.to] : [];
  if (
    ends.some(function (i) {
      return i != null && !inShare(nsStr(i));
    })
  )
    return no('That points at something outside the share.');
  if (isComment && f.parent != null && !have['comments/' + nsStr(f.parent)])
    return no('That reply is to a comment outside the share.');
  if (kind === 'add') {
    data.topic = g.ws;
    data.uid = g.person;
    data.by = g.person;
    data.createdAt = +op.at || 0;
  }
  return { ok: true, kind: kind, c: c, id: id, data: data, baseRev: +op.baseRev || 0 };
}
