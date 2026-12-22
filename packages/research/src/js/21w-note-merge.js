/* ---------- merge a note into an element (spec/36, migration step 6). ----------
 A note merges into an element only when the person chooses it. The note's words join the element's notes. Its
 links, relations, comments and parts move to the element. Then the note goes, with its places on pages.
 It is one change with one Undo. The element keeps its own trust label, so a merge never makes anything official. */

function mergeNoteOps(noteId, itemId) {
  if (!plcLoaded()) throw plcNotLoaded();
  var n = recNow('boardels', noteId),
    it = recNow('items', itemId);
  if (!n || n.type !== 'note') throw new Error('Only a note can be merged.');
  if (!it) throw new Error('That element is gone.');
  if (n.topic !== it.topic) throw new Error('A note merges only into an element of the same workspace.');
  if (elmPath(itemId).indexOf(noteId) >= 0) throw new Error('A note cannot merge into one of its own parts.');
  var ops = [],
    moved = {};
  var words = String(n.text || '').trim();
  var f = {};
  if (words) f.note = it.note ? it.note + '\n\n' + words : words;
  if (Object.keys(f).length) ops.push(opUpd('items', it, f));
  /* both ends of a link or relation: point the note's end at the element, and drop one that would join it to itself */
  var ends = function (c, list, same) {
    list.forEach(function (r) {
      if (r.from !== noteId && r.to !== noteId) return;
      var a = r.from === noteId ? itemId : r.from,
        b = r.to === noteId ? itemId : r.to;
      moved[c + '/' + r.id] = 1;
      var twin = list.some(function (x) {
        return x !== r && x.from === a && x.to === b && same(x, r);
      });
      if (a === b || twin) ops = ops.concat(dropOps([{ k: gwKey(c), o: r }]));
      else ops.push(opUpd(c, r, { from: a, to: b }));
    });
  };
  ends('relations', S.rels || [], function (x, r) {
    return (x.label || '') === (r.label || '');
  });
  ends(
    'boardels',
    (S.els || []).filter(function (e) {
      return e.type === 'link';
    }),
    function (x, r) {
      return (x.label || '') === (r.label || '') && x.container === r.container;
    },
  );
  (S.cms || []).forEach(function (cm) {
    if (cm.target !== noteId) return;
    moved['comments/' + cm.id] = 1;
    ops.push(opUpd('comments', cm, { target: itemId }));
  });
  var at = elmKids(itemId).length;
  elmKids(noteId).forEach(function (k, i) {
    var c = recNow('items', k) ? 'items' : 'boardels';
    moved[c + '/' + k] = 1;
    ops.push(opUpd(c, recNow(c, k), { parent: itemId, at: at + i }));
  });
  /* the note goes, with what depends on it, except what just moved to the element */
  var deps = gwDependents('boardels', noteId).filter(function (d) {
    return !moved[COLL[d.k] + '/' + d.o.id];
  });
  return ops.concat(dropOps([{ k: 'els', o: n }].concat(deps)));
}
function mergeNote(noteId, itemId) {
  var ops;
  try {
    ops = mergeNoteOps(noteId, itemId);
  } catch (e) {
    return Promise.reject(e);
  }
  var it = recNow('items', itemId),
    label = 'Merge a note into ' + (it ? it.name : 'an element');
  return gw.run(ops, label, { by: 'you', route: 'canvas', why: 'Merge a note into an element' }).then(function (log) {
    WS.last = { label: label, log: log };
    toastUndo(label + '.', function () {
      return undoOps(log).catch(handleErr);
    });
    return log;
  });
}
/* the picker: the workspace's elements, narrowed as you type */
function mergeNoteOpen(noteId) {
  var n = recNow('boardels', noteId);
  if (!n) return;
  var q = h('input', { type: 'search', class: 'mgFind', 'aria-label': 'Find the element to merge into' }),
    list = h('ul', { class: 'mgList' });
  var fill = function () {
    var t = q.value.trim().toLowerCase();
    var hits = I.filter(function (i) {
      return i.topic === n.topic && (!t || (itemLabel(i) + ' ' + (i.kind || '')).toLowerCase().indexOf(t) >= 0);
    }).slice(0, 30);
    list.replaceChildren.apply(
      list,
      hits.length
        ? hits.map(function (i) {
            return h(
              'li',
              null,
              btn(itemLabel(i), function () {
                mergeNote(noteId, i.id).then(closeModal, handleErr);
              }),
            );
          })
        : [h('li', { class: 'mute', text: 'No element matches.' })],
    );
  };
  q.addEventListener('input', fill);
  modal(
    'Merge into an element',
    h(
      'div',
      null,
      h('p', {
        class: 'small mute',
        text: "The note's words join the element's notes, and its links and comments move with them. Undo puts it all back.",
      }),
      q,
      list,
    ),
  );
  fill();
  q.focus();
}
var mgActs = uiActs;
uiActs = function (id, c) {
  var A = mgActs.apply(this, arguments),
    b = boxOf(id, c);
  if (!b || b.kind !== 'note' || recNow('items', id)) return A;
  A.extra = (A.extra || []).concat([
    uiAct('merge', 'Merge into an element\u2026', function () {
      uiMenuClose();
      mergeNoteOpen(id);
    }),
  ]);
  return A;
};
if (window.__calls && window.__store) window.__merge = { ops: mergeNoteOps, run: mergeNote, open: mergeNoteOpen };
