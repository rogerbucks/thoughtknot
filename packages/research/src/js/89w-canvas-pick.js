/* Canvas, what is picked (spec/40): Delete, Copy, the arrow keys and Select all act on every picked box. */
/* the boxes an action is about: everything picked, or else the one selected */
function cvPicked(c) {
  var ids = S.multi.length ? S.multi : S.sel && !/^l:/.test(S.sel) ? [S.sel] : [];
  return ids.filter(function (id) {
    return !!boxOf(id, c);
  });
}
function cvBoxes(n) {
  return n === 1 ? '1 box' : n + ' boxes';
}
/* ---------- Delete ---------- */
/* The steps that take the picked boxes away. A note or an item leaves the page and stays in the workspace. A picture or
   a group frame goes, with its links. A box that can do neither stays, and is counted. */
function cvDeletePlan(ids, c) {
  var out = { ops: [], gone: 0, off: 0, stay: 0 },
    dead = {},
    left = [],
    listed = [],
    cids = {},
    taken = allBoxes(null, MAIN);
  ids.forEach(function (id) {
    var r = cvRec(id);
    if (noteCanLeave(id, c)) {
      var from = offCids(id, c);
      from.forEach(function (cid) {
        cids[cid] = 1;
      });
      out.ops = out.ops.concat(noteLeaveOps(id, from, taken), offPlaceOps(id, from));
      left.push(id);
      out.off++;
    } else if (r) {
      dead[id] = 1;
      out.ops.push(elDel(r));
      out.gone++;
    } else if (itemById(id) && plfOwnBoard(id, c)) {
      out.ops = out.ops.concat(dropOps([{ k: 'lay', o: layOf(id, c) }]), offPlaceOps(id, [c.cid]));
      left.push(id);
      out.off++;
    } else if (itemCanLeave(id, c)) {
      listed.push(id);
      out.off++;
    } else out.stay++;
  });
  var links = EL.filter(function (e) {
    return e.type === 'link' && !dead[e.id] && (dead[e.from] || dead[e.to]);
  });
  /* a group forgets the boxes that go, and goes with its last one */
  if (listed.length) out.ops = out.ops.concat(itemListOps(listed, c.cid));
  cids[c.cid] = 1;
  out.ops = links.map(elDel).concat(out.ops, groupLeaveOps(left.concat(Object.keys(dead)), Object.keys(cids)));
  return out;
}
/* true when any picked box would be kept, only off the page */
function cvLeaves(c) {
  return cvPicked(c).some(function (id) {
    return itemById(id) ? itemCanLeave(id, c) : noteCanLeave(id, c);
  });
}
function cvDelete(ids, c) {
  var p = cvDeletePlan(ids, c),
    say = [];
  if (p.gone) say.push('Deleted ' + cvBoxes(p.gone) + '.');
  if (p.off) say.push('Took ' + cvBoxes(p.off) + ' off this ' + (uiPage() ? 'page' : 'canvas') + '.');
  if (p.stay === 1) say.push('1 box stays: every item is on this canvas.');
  if (p.stay > 1) say.push(p.stay + ' boxes stay: every item is on this canvas.');
  if (!p.ops.length) {
    toast(say.join(' '));
    return Promise.resolve();
  }
  uiMenuClose();
  return elRun(
    function () {
      return p.ops;
    },
    (p.gone ? 'Delete ' : 'Remove ') + cvBoxes(p.gone + p.off),
    say.join(' '),
  )
    .then(function () {
      p.ops.forEach(function (op) {
        if (op.del) delete S.tmpPos[String(op.del).split('/').pop()];
      });
      S.sel = '';
      S.multi = [];
      bev('You ' + (p.gone ? 'deleted ' : 'removed ') + cvBoxes(p.gone + p.off));
      render();
    })
    .catch(handleErr);
}
/* ---------- Copy ---------- */
/* What a copy of a note or picture holds. Each says it is a copy, not checked, and keeps the id of its original.
   Words that came from the person's vault stay held back from sharing in the copy too. */
function cvCopyRec(r, c, dx, dy) {
  var o = copyBare(r);
  if (!vpHeldRec('boardels', r, vpHeldIds())) {
    delete o.itemId;
    delete o.itemIds;
  }
  delete o.fromInk;
  return Object.assign(o, {
    container: c.cid,
    x: Math.round((r.x || 0) + dx),
    y: Math.round((r.y || 0) + dy),
    copyOf: r.id,
    by: 'you',
    uid: S.me || '',
    createdAt: now(),
  });
}
/* Copies the picked notes and pictures, and the links between them, as one change. The copies become the picked ones. */
function cvCopy(ids, c, dx, dy) {
  var one = ids.length === 1 && boxOf(ids[0], c);
  if (one && one.kind !== 'group') return copyBox(one, one.x + dx, one.y + dy, c);
  var to = {},
    list = cvWithin(ids)
      .map(cvRec)
      .filter(function (r) {
        return r && (r.type === 'note' || r.type === 'image');
      }),
    left = cvWithin(ids).filter(function (id) {
      return !grpById(id);
    }).length;
  if (!list.length) {
    toast('Pick notes or pictures to copy.');
    return Promise.resolve();
  }
  list.forEach(function (r) {
    to[r.id] = uid();
  });
  var skipped = left - list.length;
  return elRun(
    function () {
      return list
        .map(function (r) {
          return elAdd(to[r.id], cvCopyRec(r, c, dx, dy));
        })
        .concat(
          EL.filter(function (e) {
            return e.type === 'link' && to[e.from] && to[e.to];
          }).map(function (e) {
            var o = copyBare(e);
            return elAdd(uid(), Object.assign(o, { from: to[e.from], to: to[e.to], by: 'you', createdAt: now() }));
          }),
        );
    },
    'Copy ' + cvBoxes(list.length),
    'Copied ' + cvBoxes(list.length) + ', marked not checked.' + (skipped ? ' Items are not copied.' : ''),
  ).then(function () {
    var ids = list.map(function (r) {
      return to[r.id];
    });
    bev('You copied ' + cvBoxes(list.length));
    /* a box can be picked only once this screen has its record */
    return cvArrived(ids).then(function () {
      S.sel = '';
      S.multi = ids;
      render();
    });
  });
}
function cvArrived(ids) {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      var all = ids.every(function (id) {
        return !!recNow('boardels', id);
      });
      if (all || now() - t0 > CVM.wait) ok();
      else setTimeout(look, 40);
    })();
  });
}
/* ---------- Colour ---------- */
/* Gives every picked note one colour, or none, as one change. Items keep the colours that show their status. */
function cvColour(ids, kind, hex) {
  var notes = ids.map(cvRec).filter(function (r) {
    return r && r.type === 'note' && uiNoteCol(r, kind) !== hex;
  });
  return elRun(
    function () {
      return patchOps(
        notes.map(function (r) {
          return { k: 'els', o: r, f: kind === 'text' ? { tc: hex } : { hl: !!hex, hlc: hex } };
        }),
      );
    },
    'Colour ' + notes.length + (notes.length === 1 ? ' note' : ' notes'),
    (hex ? 'Coloured ' : 'Took the colour off ') + notes.length + (notes.length === 1 ? ' note.' : ' notes.'),
  ).catch(handleErr);
}
/* the colour selector for the picked notes; nothing changes until a colour is chosen */
function cvColours(c) {
  var ids = cvWithin(cvPicked(c)).filter(function (id) {
      var r = cvRec(id);
      return r && r.type === 'note';
    }),
    sign = document.getElementById('tkMany') || document.getElementById('tkSign');
  if (!ids.length) {
    toast('Pick notes to colour. Items keep the colour of their status.');
    return;
  }
  uiColours('hl', {
    id: ids[0],
    ids: ids,
    now: uiNoteCol(cvRec(ids[0]), 'hl'),
    rect: sign && sign.getBoundingClientRect(),
  });
}
/* ---------- arrow keys ---------- */
/* Presses add up and the boxes move at once. One save, with one Undo, follows the last press. */
function cvNudge(ids, c, dx, dy) {
  var n = CVM.nudge;
  if (!n) {
    uiMenuClose();
    n = CVM.nudge = { c: c, dx: 0, dy: 0, list: [] };
    n.list = cvWithin(ids)
      .map(function (id) {
        var b = boxOf(id, c);
        return b && b.kind !== 'group' ? { id: id, kind: b.kind, x: b.x, y: b.y } : null;
      })
      .filter(Boolean);
  }
  n.dx += dx;
  n.dy += dy;
  n.list.forEach(function (m) {
    CVM.hold[cvKey(m.id, c)] = { id: m.id, c: c, x: m.x + n.dx, y: m.y + n.dy, done: Promise.resolve() };
  });
  render();
  clearTimeout(n.t);
  n.t = setTimeout(cvNudged, 350);
}
function cvNudged() {
  var n = CVM.nudge;
  CVM.nudge = null;
  if (!n) return;
  clearTimeout(n.t);
  /* the message's Undo goes back to where the boxes were before the first press */
  n.list.forEach(function (m) {
    delete CVM.hold[cvKey(m.id, n.c)];
  });
  if (!n.dx && !n.dy) {
    render();
    return;
  }
  cvMoveMany(
    n.list.map(function (m) {
      return { id: m.id, kind: m.kind, x: m.x + n.dx, y: m.y + n.dy };
    }),
    n.c,
    'Moved ' + cvBoxes(n.list.length) + '.',
  ).catch(handleErr);
}
/* ---------- keys ---------- */
function cvAll(c) {
  S.sel = '';
  S.multi = boardBoxes(c)
    .concat(
      imgsIn(c).map(function (m) {
        return boxOf(m.id, c);
      }),
    )
    .map(function (b) {
      return b.o.id;
    })
    .filter(function (id) {
      return !bHidden(c, id);
    });
  uiMenuClose();
  render();
}
/* true when the key was for the picked boxes */
function cvKeyDown(e, c) {
  var mod = e.metaKey || e.ctrlKey,
    k = e.key.toLowerCase(),
    ids = cvPicked(c),
    st = e.shiftKey ? 1 : 8,
    dx = { arrowleft: -st, arrowright: st }[k] || 0,
    dy = { arrowup: -st, arrowdown: st }[k] || 0;
  if (mod && k === 'a' && !e.shiftKey) cvAll(c);
  /* while two boxes are being linked, the arrow keys go to the other one (89zzyw) */
  else if (!ids.length || S.connect) return false;
  else if (mod && k === 'd' && !e.shiftKey) cvCopy(ids, c, 24, 24).catch(handleErr);
  else if (mod) return false;
  else if (dx || dy) cvNudge(ids, c, dx, dy);
  else if ((k === 'delete' || k === 'backspace') && S.multi.length) cvDelete(ids, c);
  else if (k === 'escape' && S.multi.length) {
    S.multi = [];
    render();
  } else return false;
  return true;
}
(function () {
  /* the window hears a key before the canvas's own keys do, which act on one box only */
  window.addEventListener(
    'keydown',
    function (e) {
      var bd = uiNew() && uiBoard(),
        t = e.target;
      if (!bd || e.altKey || S.dragging || BR.drag || !e.key || document.querySelector('dialog[open]')) return;
      if (
        t.closest &&
        t.closest('input,textarea,select,[contenteditable="true"],[role="menu"],[role="toolbar"],[popover]')
      )
        return;
      if (UIB.ring || UIB.strip || inkOn(bd.c) || !cvKeyDown(e, bd.c)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  /* a save still waiting for the last arrow press goes before anything else happens */
  window.addEventListener('pointerdown', cvNudged, true);
  window.addEventListener('pagehide', cvNudged);
  var parts = uiSignParts;
  uiSignParts = function () {
    var p = parts.apply(this, arguments),
      bd = uiBoard();
    if (!p || S.multi.length < 2 || S.connect || S.btool === 'pan' || S.btool === 'lasso' || !bd) return p;
    /* before Clear, which stays last */
    p.splice(
      p.length - 1,
      0,
      [
        'Colour',
        function () {
          cvColours(bd.c);
        },
      ],
      [
        'Copy',
        function () {
          cvCopy(cvPicked(bd.c), bd.c, 24, 24).catch(handleErr);
        },
      ],
      [
        cvLeaves(bd.c) ? 'Remove' : 'Delete',
        function () {
          cvDelete(cvPicked(bd.c), bd.c);
        },
      ],
    );
    p[0] = S.multi.length + ' picked';
    return p;
  };
})();
