/* ---------- a canvas link becomes a relation (spec/36, page model step 2) ----------
 A line drawn on one canvas says something about that canvas only. A relation is a claim about the two elements, and
 it shows wherever both are. A labelled line between two elements becomes a relation only when the person asks.
 The relation takes the line's place, its label, its direction when one was set, and its comments, in one change with
 one Undo. It is "my link", as every link a person makes by hand. It never makes anything official. */

/* '' when the line can become a relation, else the reason it can't */
function mkRelWhyNot(l) {
  if (!l || l.type !== 'link') return 'This is not a line between two boxes.';
  if (!String(l.label || '').trim()) return 'Give the line a label first: the label becomes the relation.';
  if (!itemById(l.from) || !itemById(l.to)) return 'Both ends must be elements. A note can be merged into one first.';
  if (l.from === l.to) return 'An element cannot relate to itself.';
  if (ORDER_WORDS.test(l.label))
    return 'That label implies an order. Use a neutral verb unless the source defines one.';
  /* the same claim twice is refused; a different relation between the same two is a new claim */
  var verb = String(l.label).trim().toLowerCase(),
    twin = (S.rels || []).some(function (r) {
      var same = (r.from === l.from && r.to === l.to) || (r.from === l.to && r.to === l.from);
      return (
        same &&
        String(r.label || '')
          .trim()
          .toLowerCase() === verb
      );
    });
  return twin ? 'These two elements are already related this way.' : '';
}
/* the relation, the line's comments moved to it, and the line gone: one list of changes */
function mkRelOps(l, id) {
  var why = mkRelWhyNot(l);
  if (why) throw new Error(why);
  var a = linkArrow(l),
    rec = {
      topic: l.topic || T.id,
      from: l.from,
      to: l.to,
      label: String(l.label).trim(),
      status: 'my link',
      note: l.note || 'made from a line on the canvas',
      by: 'you',
      createdAt: now(),
    },
    moved = {};
  if (a) rec.arrow = a;
  /* a line that shows its flow keeps it as a relation (PR 2977) */
  if (l.flow === true) rec.flow = true;
  var ops = [opNew('relations', rec.topic, id, rec)];
  (S.cms || []).forEach(function (cm) {
    if (cm.target !== l.id) return;
    moved['comments/' + cm.id] = 1;
    ops.push(opUpd('comments', cm, { target: id }));
  });
  var deps = gwDependents('boardels', l.id).filter(function (d) {
    return !moved[COLL[d.k] + '/' + d.o.id];
  });
  return ops.concat(dropOps([{ k: 'els', o: l }].concat(deps)));
}
function mkRel(linkId) {
  var l = recNow('boardels', linkId),
    id = uid(),
    ops;
  try {
    ops = mkRelOps(l, id);
  } catch (e) {
    return Promise.reject(e);
  }
  var label = 'Made a relation: ' + l.label;
  return gw
    .run(ops, label, { by: 'you', route: 'canvas', why: 'Make a relation from a canvas line' })
    .then(function (log) {
      WS.last = { label: label, log: log };
      bev('You made a relation from a line on the canvas');
      /* the check warns and never blocks: a verb outside the model can be changed in the relation's own form */
      var warn = relCheck(itemById(l.from), itemById(l.to), l.label, '');
      toastUndo(warn ? label + '. ' + warn : label + '.', function () {
        return undoOps(log).catch(handleErr);
      });
      return id;
    });
}
/* the entry, for the link bar and the context menu alike: none where the line can't become a relation */
function mkRelAct(linkId) {
  return mkRelWhyNot(recNow('boardels', linkId)) ? null : { label: 'Make a relation', run: mkRel };
}
/* the same, as a button on a line's own bar */
function mkRelBarAct(linkId) {
  var a = mkRelAct(linkId);
  return (
    a && {
      icon: 'linerel',
      label: a.label,
      run: function () {
        uiMenuClose();
        a.run(linkId).catch(handleErr);
      },
    }
  );
}
Promise.resolve().then(function () {
  /* a line with a ring in the middle: the line now says something about both ends (ICONS is made later, in 89e) */
  ICONS.linerel = 'M4 12h5M15 12h5M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0';
  ctxAction({
    id: 'link.relation',
    group: 'a',
    label: 'Make a relation',
    when: function (t) {
      return t.kind === 'link' && !!mkRelAct(t.id);
    },
    run: function (t) {
      return mkRel(t.id).catch(handleErr);
    },
  });
});
if (window.__calls && window.__store) window.__mkrel = { whyNot: mkRelWhyNot, ops: mkRelOps, run: mkRel };
