/* ---------- interface: the Ask-or-do bar, Draw and its colours (spec/30) ---------- */
/* Ask: Claude never edits straight away. It shows a plan of every change, and nothing happens until Confirm. Change
   goes back to the request. After Confirm, one Undo takes the whole change back, and provenance keeps the request. */
var ASK = { about: '', plan: null, busy: false, draft: '', asked: '', c: null, topic: '', run: 0 };
var UI_SUGGEST = {
  board: ['What is missing from this canvas?', 'Summarise this canvas', 'Group notes by status'],
  note: ['Find a source for this', 'Link to related notes', 'Mark as checked'],
};
/* ---------- the plan ---------- */
/* What Claude may see: the board's notes, items and links. Content from an Obsidian vault stays out (spec/19). */
function askContext(c) {
  var vault = function (o) {
    return !!(o && (o.vault || o.obsidian || o.fromFeed));
  };
  var boxes = boardBoxes(c).filter(function (b) {
    return !vault(b.o);
  });
  var ids = {};
  boxes.forEach(function (b) {
    ids[b.o.id] = 1;
  });
  return {
    notes: boxes
      .filter(function (b) {
        return b.kind === 'note';
      })
      .map(function (b) {
        return { id: b.o.id, text: String(b.o.text || '').slice(0, 600), x: b.x, y: b.y, highlighted: !!b.o.hl };
      }),
    items: boxes
      .filter(function (b) {
        return b.kind === 'item';
      })
      .map(function (b) {
        return { id: b.o.id, name: b.o.name, kind: b.o.kind, status: b.o.status || 'not checked' };
      }),
    links: EL.filter(function (e) {
      return e.type === 'link' && ids[e.from] && ids[e.to];
    }).map(function (e) {
      return { from: e.from, to: e.to, label: e.label || '', reads: linkWords(e) };
    }),
    relationships: R.filter(function (r) {
      return ids[r.from] && ids[r.to];
    }).map(function (r) {
      return { from: r.from, to: r.to, label: relLabel(r), why: r.why || '', status: r.status, reads: linkWords(r) };
    }),
    linkRule: LINK_RULE,
  };
}
var ASK_PRE =
  'You help a person change or understand a research workspace. You never change it yourself: you propose a plan, and the ' +
  'person confirms it. Reply with JSON only: {"answer": "a short reply in plain words", "changes": [...]}. Each change ' +
  'is one of: {"op":"add_note","text":"...","near":"<note or item id>"}, {"op":"edit_note","id":"...","text":"..."}, ' +
  '{"op":"link","from":"<id>","to":"<id>","label":"a word or two"}, {"op":"highlight","id":"<note id>"}, ' +
  '{"op":"status","id":"<item id>","status":"not checked" or "my link"}, {"op":"group","ids":["..."],"label":"..."}, ' +
  '{"op":"delete_note","id":"<note id>"}. Use only ids from the canvas. Never mark anything official: only the person can, ' +
  'with Confirm. You have no web access here; if the request needs a search, say so in the answer and propose no change. ' +
  'If the request asks a question, answer it and leave changes empty.';
function askPrompt(req, about, c) {
  return (
    ASK_PRE +
    '\nBoard: ' +
    JSON.stringify(askContext(c)) +
    (about ? '\nThe person selected: ' + about : '') +
    '\nRequest: ' +
    req
  );
}
/* one change in words, and whether it can run */
function askLine(ch, c) {
  var name = function (id) {
    var b = boxOf(id, c);
    return b ? (b.kind === 'item' ? b.o.name : '"' + trunc(String(b.o.text || '').split('\n')[0], 40) + '"') : null;
  };
  var ok = function () {
    return [].slice.call(arguments).every(function (x) {
      return x != null;
    });
  };
  switch (ch && ch.op) {
    case 'add_note':
      return ch.text ? { text: 'Add a note: "' + trunc(ch.text, 80) + '"', ok: true } : null;
    case 'edit_note':
      return ok(name(ch.id)) && ch.text
        ? { text: 'Change ' + name(ch.id) + ' to "' + trunc(ch.text, 60) + '"', ok: true }
        : null;
    case 'link':
      return ok(name(ch.from), name(ch.to))
        ? { text: 'Link ' + name(ch.from) + ' to ' + name(ch.to) + (ch.label ? ' (' + ch.label + ')' : ''), ok: true }
        : null;
    case 'highlight':
      return ok(name(ch.id)) ? { text: 'Highlight ' + name(ch.id), ok: true } : null;
    case 'status':
      if (!itemById(ch.id)) return null;
      if (ch.status === 'official')
        return { text: 'Needs your Confirm: mark ' + name(ch.id) + ' official in Details', ok: false };
      return ['not checked', 'my link'].indexOf(ch.status) >= 0
        ? { text: 'Mark ' + name(ch.id) + ' ' + ch.status, ok: true }
        : null;
    case 'group':
      return Array.isArray(ch.ids) &&
        ch.ids.length > 1 &&
        ch.ids.every(function (x) {
          return name(x);
        })
        ? { text: 'Group ' + ch.ids.length + ' notes as "' + trunc(ch.label || 'Group', 40) + '"', ok: true }
        : null;
    case 'delete_note':
      return EL.some(function (e) {
        return e.id === ch.id && e.type === 'note';
      })
        ? { text: 'Delete ' + name(ch.id), ok: true }
        : null;
  }
  return null;
}
/* a whole-record write with its undo, in the store that holds the record */
function askSet(coll, rec, data) {
  var p = storePath(coll, homeOf(coll, rec.id, rec)) + '/' + rec.id,
    old = bare(rec),
    nu = Object.assign(bare(rec), data, { updatedAt: now(), rev: (rec.rev || 0) + 1 });
  delete old.id;
  delete nu.id;
  if (typeof validateRec === 'function') validateRec(coll, Object.assign({ id: rec.id }, nu), false);
  return { set: p, data: nu, undo: { set: p, data: old } };
}
function askOps(plan, c) {
  var ops = [],
    made = 0;
  plan.forEach(function (ch) {
    if (!askLine(ch, c) || !askLine(ch, c).ok) return;
    if (ch.op === 'add_note') {
      var near = ch.near && boxOf(ch.near, c),
        p = freeSlot(allBoxes(null, c), near || null);
      ops.push(
        elAdd(uid(), {
          topic: T.id,
          type: 'note',
          container: c.cid,
          uid: '',
          text: String(ch.text).slice(0, 4000),
          x: p.x,
          y: p.y + made * 8,
          by: 'claude',
          createdAt: now(),
        }),
      );
      made++;
    } else if (ch.op === 'edit_note' || ch.op === 'highlight') {
      var r = EL.find(function (e) {
        return e.id === ch.id;
      });
      ops.push(askSet('boardels', r, ch.op === 'edit_note' ? { text: String(ch.text).slice(0, 4000) } : { hl: true }));
    } else if (ch.op === 'link') {
      ops.push(
        elAdd(uid(), {
          topic: T.id,
          type: 'link',
          container: c.cid,
          from: ch.from,
          to: ch.to,
          label: String(ch.label || '').slice(0, 60),
          by: 'claude',
          createdAt: now(),
        }),
      );
    } else if (ch.op === 'status') {
      ops.push(askSet('items', itemById(ch.id), { status: ch.status }));
    } else if (ch.op === 'group') {
      ops.push(
        elAdd(uid(), {
          topic: T.id,
          type: 'group',
          container: c.cid,
          label: String(ch.label || 'Group').slice(0, 80),
          members: ch.ids.slice(0, 200),
          by: 'claude',
          createdAt: now(),
        }),
      );
    } else if (ch.op === 'delete_note') {
      var n = EL.find(function (e) {
        return e.id === ch.id;
      });
      EL.filter(function (e) {
        return e.type === 'link' && (e.from === n.id || e.to === n.id);
      }).forEach(function (l) {
        ops.push(elDel(l));
      });
      ops.push(elDel(n));
    }
  });
  return ops;
}
function askRun(req, c) {
  if (!S.sample) {
    toast('Claude is not available here. Open the app in Claude to ask.');
    return;
  }
  var sel = ASK.about && boxOf(ASK.about, c);
  var run = ++ASK.run;
  ASK.busy = true;
  ASK.plan = null;
  ASK.draft = '';
  ASK.asked = req;
  ASK.c = c;
  ASK.topic = T.id;
  askSheet(c);
  var words = askPrompt(req, sel ? (sel.kind === 'item' ? 'item ' + sel.o.id : 'note ' + sel.o.id) : '', c),
    how = { modelTier: 'default', cache: false },
    ink = ASK.ink;
  /* asked about ink: Claude gets a picture of it beside the question */
  (ink
    ? inkPicture(ink.c, { shapes: [], free: [], links: [] }, ink.ids).then(function (blob) {
        if (!blob) throw new Error('The drawing is no longer there.');
        return S.sample(
          words + '\n\nThe picture is a drawing on this canvas. The request is about it.',
          Object.assign({ images: [blob] }, how),
        );
      })
    : S.sample([{ role: 'user', content: words }], how)
  )
    .then(function (res) {
      /* stopped, or a newer request took its place */
      if (run !== ASK.run) return;
      var d = parseJson(res && res.text) || {};
      ASK.busy = false;
      ASK.plan = {
        req: req,
        answer: String(d.answer || ''),
        changes: Array.isArray(d.changes) ? d.changes.slice(0, 40) : [],
      };
      askArrived(c);
    })
    .catch(function (e) {
      if (run !== ASK.run) return;
      ASK.busy = false;
      ASK.draft = req;
      if (askShown()) askSheet(c);
      uiBottom();
      handleErr(e);
    });
}
function askPlanConfirm(c) {
  var plan = ASK.plan,
    label = 'Claude: ' + trunc(plan.req, 120);
  var ops;
  try {
    ops = askOps(plan.changes, c);
  } catch (e) {
    handleErr(e);
    return;
  }
  askClose();
  if (!ops.length) return;
  asSrc('ai', function () {
    return runOps(ops, label);
  })
    .then(function (log) {
      bev('You confirmed Claude\u2019s plan: ' + plan.req);
      toastUndo('Done: ' + trunc(plan.req, 60).replace(/[.?!\u2026]+$/, '') + '.', function () {
        return undoOps(log);
      });
    })
    .catch(function (e) {
      undoOps(e.log || []).catch(function () {});
      handleErr(e);
    });
}
/* ---------- the sheet: request, suggestions, then Claude's plan ---------- */
/* done with this request: close the sheet and forget the plan. askHide only puts the sheet away. */
function askClose() {
  askDrop();
  askHide();
}
function uiAskOpen(id) {
  var bd = uiBoard();
  /* a request still running, or a plan not yet answered, comes back as it was */
  if (ASK.busy || ASK.plan) {
    askSheet(ASK.c);
    return;
  }
  ASK.about = id || S.sel || '';
  if (!INKP.ids.length) ASK.ink = null;
  if (!bd) {
    uiPalette('');
    return;
  }
  askSheet(bd.c);
}
