/* ---------- Kanban order (spec/06) ----------
 A Kanban keeps the order of its cards in its section's order list, as tables and lists do. Cards show in that order
 in each column. You move a card up or down by dragging it, or with its arrow buttons. One move is one change with
 Undo, and it never makes anything official.
 A plan row may carry its place and reason in its timing, as "Backlog 3: reason". The card shows that reason, and a
 move renumbers those rows so the numbers match the new order. */
var KB_REASON = /^\s*([A-Za-z][A-Za-z ]*?) (\d+):\s*(.*)$/;

/* the cards of one column, in the section's order */
function kbRows(c, rows) {
  return orderRows(c, rows);
}
/* the reason a card sits where it does, from "Stage n: reason" in its timing, or its why */
function kbReason(p) {
  var m = KB_REASON.exec(String(p.when || ''));
  return m ? m[3] : p.why || '';
}
function kbStage(p) {
  return p.stage || 'Backlog';
}
/* every plan row of the section, in order: column by column */
function kbAll(c) {
  return STAGES.reduce(function (out, st) {
    return out.concat(
      kbRows(
        c,
        P.filter(function (p) {
          return kbStage(p) === st;
        }),
      ),
    );
  }, []);
}
/* the changes that renumber "Stage n: reason" timings to match the order */
function kbRenumber(list, skip) {
  var n = {},
    ops = [];
  list.forEach(function (p) {
    var st = p.stage,
      m = KB_REASON.exec(String(p.o.when || ''));
    n[st] = (n[st] || 0) + 1;
    var want = m ? st + ' ' + n[st] + ': ' + m[3] : null;
    if (want && want !== p.o.when && p.o.id !== skip) ops.push(opUpd('plans', p.o, { when: want }));
    if (want && p.o.id === skip) p.when = want;
  });
  return ops;
}
/* move a card before another card, or to the end of a column; one change with Undo */
function kbMove(cid, id, beforeId, stage) {
  var c = cById(cid),
    cr = recNow('containers', cid),
    pr = recNow('plans', id);
  if (!c || !cr || !pr) return Promise.reject(new Error('That card or section is gone.'));
  stage = stage || kbStage(pr);
  var list = kbAll(c)
    .filter(function (p) {
      return p.id !== id;
    })
    .map(function (p) {
      return { o: p, stage: kbStage(p) };
    });
  var at = beforeId
    ? list.findIndex(function (x) {
        return x.o.id === beforeId;
      })
    : -1;
  if (at < 0) {
    at = list.length;
    for (var i = list.length - 1; i >= 0; i--)
      if (STAGES.indexOf(list[i].stage) <= STAGES.indexOf(stage)) {
        at = i + 1;
        break;
      }
    if (i < 0) at = 0;
  }
  var me = { o: pr, stage: stage };
  list.splice(at, 0, me);
  var order = list.map(function (x) {
    return x.o.id;
  });
  var ops = kbRenumber(list, id),
    ch = {};
  if (stage !== kbStage(pr)) ch.stage = stage;
  if (me.when) ch.when = me.when;
  if (Object.keys(ch).length) ops.push(opUpd('plans', pr, ch));
  ops.unshift(opUpd('containers', cr, { order: order }));
  var label = stage !== kbStage(pr) ? 'Moved to ' + stage : 'Moved the card';
  return gw.run(ops, label, { by: 'you', why: 'Kanban order' }).then(function (log) {
    toastUndo(label + '.', function () {
      return undoOps(log).catch(handleErr);
    });
    return log;
  });
}
/* one step up or down within its column */
function kbStep(cid, id, dir) {
  var c = cById(cid),
    p = recNow('plans', id);
  if (!c || !p) return Promise.resolve();
  var col = kbRows(
      c,
      P.filter(function (x) {
        return kbStage(x) === kbStage(p);
      }),
    ),
    i = col.findIndex(function (x) {
      return x.id === id;
    }),
    j = i + dir;
  if (i < 0 || j < 0 || j >= col.length) return Promise.resolve();
  var before = dir < 0 ? col[j].id : col[j + 1] ? col[j + 1].id : null;
  return kbMove(cid, id, before, kbStage(p));
}
/* where a dragged card lands: before the first card whose middle is below the pointer */
function kbDropBefore(col, card, y) {
  var cs = [].slice.call(col.querySelectorAll('.kcard[data-id]')).filter(function (x) {
    return x !== card;
  });
  for (var i = 0; i < cs.length; i++) {
    var r = cs[i].getBoundingClientRect();
    if (y < r.top + r.height / 2) return cs[i].getAttribute('data-id');
  }
  return null;
}
/* the card just below this one in its column, or null when it is last */
function kbNextOf(cid, id) {
  var c = cById(cid),
    p = recNow('plans', id);
  if (!c || !p) return null;
  var col = kbRows(
      c,
      P.filter(function (x) {
        return kbStage(x) === kbStage(p);
      }),
    ),
    i = col.findIndex(function (x) {
      return x.id === id;
    });
  return col[i + 1] ? col[i + 1].id : null;
}
