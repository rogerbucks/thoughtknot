/* Ink in every view, part 6 (spec/52): clicking ink on a sheet picks it, as on a canvas, with Convert first. */
var inkBoardAny = inkBoard;
inkBoard = function () {
  var bd = inkBoardAny.apply(this, arguments);
  if (bd || !INKV.sheet || !INKV.layer) return bd;
  return { svg: INKV.layer.firstChild, c: INKV.sheet };
};
/* the pick goes when the view does, and its frame is drawn again with the ink */
function inkSheetPicked(sh) {
  var was = INKV.sheet;
  if (was && was.v === sh.v && was.page === sh.page) was.host = sh.host;
  else {
    if (was && INKP.c === was) inkClear();
    INKV.sheet = sh;
    INKV.peek = {};
  }
  if (INKP.ids.length && INKP.c === INKV.sheet) {
    INKP.ids = inkIds(inkPicked());
    inkMark();
  }
}
/* the stroke under the pointer, unless the press is for something that has a use of its own */
function inkSheetHit(e) {
  var layer = INKV.layer,
    t = e.target;
  if (!layer || !INKV.list.length || S.ink || INKC.on || !t.closest || !layer.parentNode.contains(t)) return null;
  /* the Edit button that shows on hover must not hide ink that is under it */
  if (t.closest('button:not(.tk-docedit),a,input,select,textarea,summary,label,[contenteditable="true"],mark.rdm'))
    return null;
  if (inkBoardAny()) return null;
  return inkHit(layer.firstChild, INKV.sheet, e, e.pointerType !== 'touch');
}
document.addEventListener(
  'pointerdown',
  function (e) {
    INKV.tap = null;
    if (!uiNew() || e.button > 0 || S.ink || !INKV.layer) return;
    var hit = inkSheetHit(e);
    if (hit) INKV.tap = { id: hit.id, x: e.clientX, y: e.clientY };
    if (hit && INKP.ids.indexOf(hit.id) >= 0 && e.pointerType !== 'touch') {
      INKV.tap = null;
      e.preventDefault();
      e.stopPropagation();
      inkPress(INKV.layer.firstChild, e, hit);
      return;
    }
    if (!hit && INKP.c === INKV.sheet && !e.target.closest('#tkElMenu,#tkStrip,#tkColours,[popover],dialog'))
      inkClear();
  },
  true,
);
document.addEventListener(
  'click',
  function (e) {
    var t = INKV.tap,
      had = INKP.ate && INKP.c && INKP.c === INKV.sheet;
    INKV.tap = null;
    INKP.ate = INKP.ate && !had;
    if (had && INKV.layer && INKV.layer.parentNode.contains(e.target) && !e.target.closest('button,a')) {
      e.stopPropagation();
      return;
    }
    if (!t || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8) return;
    var sel = window.getSelection(),
      hit = inkOne(t.id, INKV.sheet);
    if (!hit || (sel && !sel.isCollapsed)) return;
    e.preventDefault();
    e.stopPropagation();
    inkPick(hit, INKV.sheet, e.shiftKey);
  },
  true,
);

/* ---------- acting on it ---------- */
/* the records behind picked strokes, each once */
function inkRaws(list) {
  return list
    .map(function (e) {
      return e.raw || e;
    })
    .filter(function (e, i, a) {
      return a.indexOf(e) === i;
    });
}
var inkRunAny = inkRun;
inkRun = function (list, ops, label, msg) {
  return inkRunAny.call(this, inkRaws(list), ops, label, msg);
};
/* moved ink holds on to whatever it lies on now */
var inkMoveAny = inkMove;
inkMove = function (dx, dy) {
  var sh = INKP.c;
  if (!sh || !sh.sheet) return inkMoveAny.apply(this, arguments);
  var list = inkPicked(),
    seen = [];
  if (!list.length || (!dx && !dy)) return Promise.resolve();
  INKP.live = {};
  var set = {};
  list.forEach(function (e) {
    if (seen.indexOf(e.raw) >= 0) return;
    seen.push(e.raw);
    var o = inkHold(Object.assign({}, e, { pts: inkMoved(e.pts, dx, dy), w: e.raw.w }), sh);
    set[e.raw.id] = { at: o.at, pts: o.pts };
  });
  return inkRun(
    list,
    function (l) {
      return l.map(function (e) {
        return opUpd('boardels', e, set[e.id]);
      });
    },
    'Move ink',
    'Ink moved.',
  ).catch(function (er) {
    render();
    handleErr(er);
  });
};

/* ---------- Convert, on a sheet ---------- */
var inkWaysAny = inkWays;
inkWays = function () {
  if (!INKP.c || !INKP.c.sheet) return inkWaysAny.apply(this, arguments);
  var list = inkRaws(inkPicked()),
    line = list.filter(function (e) {
      return e.at.k === 'line' && !e.at.of;
    }),
    set = list.filter(function (e) {
      return e.at.k === 'set';
    }),
    marks = list.filter(function (e) {
      return e.at.how === 'mark' && (recNow('boardels', e.at.id) || {}).type === 'note';
    });
  if (line.length) return inkLineWays(line, list);
  if (set.length === 1) return inkSetWays(set[0], list);
  if (marks.length && marks.length === list.length) return [inkWordWay(marks)];
  return inkWritten(list) && inkTargetOf(list)
    ? [
        {
          label: 'Make it a comment',
          run: function () {
            return inkToComment(list);
          },
        },
      ]
    : [];
};
function inkWay(label, list, ops, msg) {
  return {
    label: label,
    run: function () {
      uiMenuClose();
      return inkRun(
        list,
        function (l) {
          return ops().concat(l.map(elDel));
        },
        'Convert ink',
        msg,
      )
        .then(inkClear)
        .catch(handleErr);
    },
  };
}
function inkLineWays(lines, list) {
  var all = EL.filter(isInk),
    todo = lines.filter(function (e) {
      return inkCanLink(e.at.from) && inkCanLink(e.at.to);
    });
  if (!todo.length) return [];
  return [
    inkWay(
      todo.length === 1
        ? 'Link "' + trunc(inkNameOf(todo[0].at.from), 24) + '" and "' + trunc(inkNameOf(todo[0].at.to), 24) + '"'
        : 'Make ' + todo.length + ' links',
      list,
      function () {
        return todo.map(function (e) {
          var end = inkHeads(e, all),
            back = end.a && !end.z;
          return inkLinkOp(
            back ? e.at.to : e.at.from,
            back ? e.at.from : e.at.to,
            end.a && end.z ? 'both' : end.a || end.z ? 'to' : 'none',
            '',
          );
        });
      },
      todo.length === 1 ? 'Linked.' : 'Made ' + todo.length + ' links.',
    ),
  ];
}
/* a ring round several notes of one canvas makes a group there; anything else that can be linked is linked in a chain */
function inkSetWays(e, list) {
  var ids = e.at.ids.filter(inkCanLink),
    home = {};
  ids.forEach(function (id) {
    home[(recNow('boardels', id) || {}).container || ''] = 1;
  });
  var cids = Object.keys(home),
    out = [];
  if (ids.length < 2) return out;
  if (cids.length === 1 && cids[0])
    out.push(
      inkWay(
        'Group these ' + ids.length,
        list,
        function () {
          var o = { topic: T.id, type: 'group', container: cids[0], uid: S.me || '', label: 'Group', members: ids };
          return [elAdd(uid(), Object.assign(o, { by: 'you', createdAt: now() }))];
        },
        'Grouped on their canvas.',
      ),
    );
  out.push(
    inkWay(
      'Link these ' + ids.length,
      list,
      function () {
        return ids.slice(1).reduce(function (ops, id, i) {
          return inkLinked(ids[i], id) ? ops : ops.concat([inkLinkOp(ids[i], id, 'none', '')]);
        }, []);
      },
      'Linked.',
    ),
  );
  return out;
}
/* highlighter over a note's words becomes part of the note, ==like this== */
function inkWordWay(marks) {
  return inkWay(
    'Highlight these words',
    marks,
    function () {
      var by = {};
      marks.forEach(function (e) {
        (by[e.at.id] = by[e.at.id] || []).push(e);
      });
      return Object.keys(by).map(function (id) {
        var n = recNow('boardels', id),
          f = inkMarkedText(n, by[id]);
        if (!f) throw new Error('Those words have changed, so they were left as they are.');
        return opUpd('boardels', n, f);
      });
    },
    'Words highlighted. The highlight moves with them.',
  );
}
function inkMarkedText(rec, marks) {
  var map = markMap(rec.text, []),
    got = {},
    ok = !!map;
  marks.forEach(function (e) {
    if (ok) ok = markQuoted(map, e.at, markInk(e), got);
  });
  return ok ? markFields(rec, map, got) : null;
}
/* gives the letters of quoted words a colour. False when the note does not have those words. */
function markQuoted(map, at_, hex, got) {
  var q = markBare(at_.q),
    all = map.at
      .map(function (a) {
        return a.ch;
      })
      .join(''),
    at = -1;
  for (var i = 0; i <= at_.n; i++) {
    var next = all.indexOf(q, at + 1);
    if (next < 0) break;
    at = next;
  }
  if (at < 0) return false;
  for (var k = at; k < at + q.length; k++) got[k] = hex;
  return true;
}

/* ---------- handwriting beside something becomes a comment on it ---------- */
function inkTargetOf(list) {
  var at = list[0].at,
    id = at.k === 'item' || at.k === 'place' ? at.id : '';
  return id &&
    list.every(function (e) {
      return e.at.id === id && !e.hl;
    }) &&
    (recNow('items', id) || recNow('boardels', id))
    ? id
    : '';
}
function inkToComment(list) {
  var c = INKP.c,
    ids = INKP.ids.slice(),
    id = inkTargetOf(list),
    an = { shapes: [], holds: [], links: [], out: [], free: [{ ids: ids, b: inkPickBox() }] };
  uiMenuClose();
  if (INKC.on) return Promise.resolve();
  inkBusy(true);
  if (S.sample) toast('Claude is reading your ink\u2026');
  return inkSaved(inkIds(list))
    .then(function () {
      return inkRead(c, an, ids, true);
    })
    .then(function (r) {
      inkBusy(false);
      var t = inkSaid(r.read.T1);
      if (!t.text) {
        toast(
          t.name
            ? 'That looks like a drawing of ' + t.name + ', so it stays as ink.'
            : inkLeft({ left: 1, names: [] }, r.why),
        );
        inkMenu();
        return;
      }
      var rec = { topic: T.id, target: id, text: t.text, uid: S.me || '', by: 'you', mentions: mentionsIn(t.text) };
      return inkRun(
        list,
        function (l) {
          return [opNew('comments', T.id, uid(), Object.assign(rec, { createdAt: now() }))].concat(l.map(elDel));
        },
        'Convert ink',
        'Made a comment: "' + trunc(t.text, 60) + '".',
      ).then(inkClear);
    })
    .catch(function (er) {
      inkBusy(false);
      handleErr(er);
    });
}

/* for the canvas's own press: the ink nearest to a point, and picking it */
UIB.ink = { near: cvNearInk, pick: inkPick };
