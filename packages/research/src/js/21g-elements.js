/* ---------- elements: notes and items as one thing (spec/36) ----------
 Notes and items are both elements. A note is an element with no kind. An item is an element with a kind.
 Each element reads the same way here, whichever collection holds it today.
 Giving a note a kind turns it into an item in place. It keeps its id, place, links, comments and history.
 The change is one step with Undo, and the new item is never official. */

/* one element, read the same way whether it is a note or an item */
function elmOf(id) {
  var it = recNow('items', id);
  if (it)
    return { id: id, kind: it.kind || '', text: it.name || '', more: it.note || '', status: it.status || '', o: it };
  var n = recNow('boardels', id);
  if (!n || n.type !== 'note') return null;
  return { id: id, kind: '', text: n.text || '', more: '', status: '', o: n };
}
/* every element of the open workspace: plain notes first, then items */
function elmsHere() {
  var notes = (EL || []).filter(function (e) {
    return e.type === 'note';
  });
  return notes
    .map(function (n) {
      return elmOf(n.id);
    })
    .concat(
      (I || []).map(function (i) {
        return elmOf(i.id);
      }),
    );
}
/* the note's first line names the item; the rest becomes its note */
function elmSplit(text) {
  var t = String(text || '').trim(),
    nl = t.indexOf('\n'),
    first = (nl < 0 ? t : t.slice(0, nl)).trim(),
    rest = nl < 0 ? '' : t.slice(nl + 1).trim();
  if (first.length > 120) {
    rest = (first.slice(120) + (rest ? '\n' + rest : '')).trim();
    first = first.slice(0, 120);
  }
  return { name: first || 'Untitled', note: rest };
}
/* the next free reference for this kind in the note's workspace, like D4 */
function elmRef(tid, kind) {
  var k = KINDS.filter(function (y) {
      return y[0] === kind;
    })[0],
    top = (S.items || []).reduce(function (m, i) {
      return i.topic === tid && i.kind === kind ? Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0) : m;
    }, 0);
  /* a kind of the workspace's own has no letter in KINDS, so it takes its first letter */
  return (
    (k
      ? k[2]
      : String(kind || 'X')
          .charAt(0)
          .toUpperCase()) +
    (top + 1)
  );
}
/* the changes that turn one note into an item of this kind, on the same spot */
function elmKindOps(noteId, kind) {
  if (!plcLoaded()) throw plcNotLoaded();
  var n = recNow('boardels', noteId);
  if (!n || n.type !== 'note') throw new Error('Only a note can be given a kind.');
  if (kindIds().indexOf(kind) < 0) throw new Error('That kind is not in this workspace.');
  if (recNow('items', noteId)) throw new Error('That note already has a kind.');
  var cid = n.container || 'main',
    s = elmSplit(n.text),
    item = {
      topic: n.topic,
      kind: kind,
      ref: elmRef(n.topic, kind),
      name: s.name,
      code: '',
      owner: '',
      version: '',
      asOf: '',
      url: n.url || '',
      impact: 'Medium',
      status: 'not checked',
      key: false,
      own: false,
      note: s.note,
      fromNote: n.id,
      by: n.by || 'you',
      createdAt: n.createdAt || now(),
    },
    spot = { topic: n.topic, item: n.id, container: cid, x: n.x || 0, y: n.y || 0, by: 'you' };
  /* what the views saved on the note goes along: its dates and its properties */
  ['start', 'due', 'props'].forEach(function (k) {
    if (n[k]) item[k] = n[k];
  });
  if (n.w) spot.w = n.w;
  /* tags and pieces go along. The pieces come after the fields of the kind. */
  if (tagsField(n).length) item.tags = tagsField(n);
  if (Array.isArray(n.body) && n.body.length) item.body = cardDefault(item).concat(n.body);
  return dropOps([{ k: 'els', o: n }]).concat([
    opNew('items', n.topic, n.id, item),
    opNew('layout', n.topic, n.topic + (cid !== 'main' ? '_' + cid : '') + '_' + n.id, spot),
  ]);
}
function elmGiveKind(noteId, kind) {
  var ops;
  try {
    ops = elmKindOps(noteId, kind);
  } catch (e) {
    return Promise.reject(e);
  }
  var label = 'Give a note a kind',
    from = { ids: ['boardels~' + noteId] };
  return withAct(label, from, function () {
    return gw.run(ops, label, { by: 'you', route: 'canvas', why: 'Give it a kind' });
  }).then(function (log) {
    WS.last = { label: label, log: log, elm: noteId };
    toastUndo('Now a ' + kind + ', not checked.', undoLast);
    render();
    return log;
  });
}
/* Undo puts the note back only while the item is as it was made. A later edit, such as a Confirm, would be lost. */
function elmChanged(u) {
  var it = u && u.elm && recNow('items', u.elm);
  return !!it && (it.rev || 1) > 1;
}
var elmUndoRaw = undoLast;
undoLast = function () {
  if (elmChanged(WS.last)) {
    toast('The item has changed since, so Undo would lose that change. Nothing was undone.');
    return Promise.resolve(false);
  }
  return elmUndoRaw.apply(this, arguments);
};
/* the kind picker on a selected note */
function elmKindPick(id) {
  uiStripOpen(
    KINDS.map(function (k) {
      return {
        icon: 'status',
        label: k[1],
        run: function () {
          uiStripClose();
          elmGiveKind(id, k[0]).catch(handleErr);
        },
      };
    }),
    'center',
    'kind',
  );
}
var elmActs = uiActs;
uiActs = function (id, c) {
  var A = elmActs.apply(this, arguments),
    b = boxOf(id, c);
  if (b && b.kind === 'note')
    A.extra = (A.extra || []).concat([
      uiAct('status', 'Give it a kind', function () {
        uiMenuClose();
        elmKindPick(id);
      }),
    ]);
  return A;
};

/* the mock runtime's scenarios reach the reads and the change */
if (window.__calls && window.__store)
  window.__elm = { of: elmOf, here: elmsHere, ops: elmKindOps, give: elmGiveKind, acts: uiActs, undo: undoLast };
