/* Ink in every view, part 5 (spec/52): what drawn ink says about the items it joins. A line from one item to another
   implies a link, and a ring round several implies that they belong together. This is worked out from the ink each time
   and never saved. It is shown as drawn, not checked, until a person accepts it. */

/* the name of whatever ink is on, for a person or for Claude */
function inkNameOf(id) {
  var it = itemById(id),
    e = it || recNow('boardels', id);
  if (it) return it.name;
  if (e) return e.type === 'note' ? noteText(e) : e.name || e.label || 'a picture';
  var p = recNow('plans', id),
    d = /^d:([^:]+):(\d+)/.exec(id);
  if (p) return p.action;
  return d && rdSrc(d[1]) ? rdSrc(d[1]).title + ', page ' + d[2] : 'something that is gone';
}
/* only a note or an item can have a link */
function inkCanLink(id) {
  var e = recNow('boardels', id);
  return !!recNow('items', id) || (!!e && e.type === 'note');
}
function inkLinked(a, b) {
  var same = function (l) {
    return (l.from === a && l.to === b) || (l.from === b && l.to === a);
  };
  return (
    (S.rels || []).some(same) ||
    (S.els || []).some(function (e) {
      return e.type === 'link' && same(e);
    })
  );
}

/* ---------- links that ink implies ---------- */
/* a line's direction: its own head, or small strokes at its ends. a and z say at which end. */
function inkHeads(e, all) {
  var ps = inkPts(e),
    end = { a: !!inkTip(ps.slice().reverse()).head, z: !!inkTip(ps).head };
  all.forEach(function (x) {
    if (x.at && x.at.of === e.id) end[x.at.end] = true;
  });
  return end;
}
/* [{id, a, b, arrow, why, ink}] for the pairs that ink joins and nothing links yet. arrow: none, to (a to b) or both. */
function inkImplied(tid) {
  var out = [],
    seen = {},
    all = (S.els || []).filter(function (e) {
      return isInk(e) && e.topic === tid;
    });
  var put_ = function (a, b, arrow, why, ink, first) {
    var key = [a, b].sort().join('~'),
      e = recNow('boardels', first);
    if (a === b || seen[key] || !inkCanLink(a) || !inkCanLink(b) || inkLinked(a, b)) return;
    if (e && e.no && e.no[key]) return;
    seen[key] = 1;
    out.push({ id: first + '~' + key, a: a, b: b, arrow: arrow, why: why, ink: ink });
  };
  all.forEach(function (e) {
    var at = e.at || {};
    if (at.k === 'line' && !at.of) {
      var end = inkHeads(e, all),
        ids = [e.id].concat(
          all
            .filter(function (x) {
              return x.at && x.at.of === e.id;
            })
            .map(function (x) {
              return x.id;
            }),
        ),
        back = end.a && !end.z;
      put_(
        back ? at.to : at.from,
        back ? at.from : at.to,
        end.a && end.z ? 'both' : end.a || end.z ? 'to' : 'none',
        'You drew a line between these',
        ids,
        e.id,
      );
    }
    if (at.k === 'set')
      at.ids.slice(1).forEach(function (id, i) {
        put_(at.ids[i], id, 'none', 'You drew one ring round these', [e.id], e.id);
      });
  });
  if (T && T.id === tid)
    inkOnCanvases(all).forEach(function (x) {
      put_(x.a, x.b, x.arrow, x.why, x.ink, x.ink[0]);
    });
  return out;
}
/* The same on each canvas, where the ink is read from its shape. Worked out again only when a canvas has changed. */
var INK_READ = {};
function inkOnCanvases(all) {
  var by = {};
  all.forEach(function (e) {
    if (e.container !== INK_HOME) (by[e.container || 'main'] = by[e.container || 'main'] || []).push(e);
  });
  return [].concat.apply(
    [],
    Object.keys(by).map(function (cid) {
      var c = cid === 'main' ? MAIN : cById(cid);
      if (!c) return [];
      c = { cid: cid, filter: c.filter || {} };
      var sig = by[cid]
        .map(function (e) {
          return e.id + (e.rev || 0);
        })
        .concat(
          allBoxes(null, c).map(function (b) {
            return [b.o.id, b.x, b.y, b.w, b.h].join();
          }),
        )
        .join('|');
      if (!INK_READ[cid] || INK_READ[cid].sig !== sig) INK_READ[cid] = { sig: sig, got: inkJoins(inkSense(c)) };
      return INK_READ[cid].got;
    }),
  );
}
function inkJoins(an) {
  var out = [],
    real = function (ref) {
      return typeof ref === 'string' && ref.charAt(0) === '#' ? ref.slice(1) : '';
    };
  an.links.forEach(function (l) {
    if (real(l.from) && real(l.to))
      out.push({
        a: real(l.from),
        b: real(l.to),
        arrow: l.arrow,
        why: 'You drew a line between these',
        ink: l.ids.slice(),
      });
  });
  an.holds.forEach(function (g) {
    var ids = g.has.map(real).filter(Boolean);
    ids.slice(1).forEach(function (id, i) {
      out.push({ a: ids[i], b: id, arrow: 'none', why: 'You drew one ring round these', ink: g.ids.slice() });
    });
  });
  return out;
}
function inkImpliedBy(id) {
  return inkImplied(T.id).find(function (x) {
    return x.id === id;
  });
}
/* the step that makes a real link: a relation between two items, or a link on the canvas of a note */
function inkLinkOp(a, b, arrow, why) {
  if (recNow('items', a) && recNow('items', b)) {
    var r = {
      topic: T.id,
      from: a,
      to: b,
      label: 'links to',
      status: 'my link',
      by: 'you',
      why: why,
      createdAt: now(),
    };
    return opNew('relations', T.id, uid(), Object.assign(r, { arrow: arrow }));
  }
  var n = recNow('boardels', a) || recNow('boardels', b),
    l = { topic: T.id, type: 'link', container: n.container || 'main', from: a, to: b, label: '', arrow: arrow };
  return elAdd(uid(), Object.assign(l, { by: 'you', why: why, createdAt: now() }));
}
/* Accept makes a link of the person's own, never an official one. The ink stays. */
function inkImpliedAccept(id, reason) {
  var x = inkImpliedBy(id);
  if (!x) return Promise.reject(new Error('That ink has changed, so there is nothing to accept.'));
  return inkImpliedDo('Link what the ink joins', function () {
    return [inkLinkOp(x.a, x.b, x.arrow, reason || x.why)];
  });
}
/* Turning it down is kept on the stroke, so it is not offered again while that ink is there. */
function inkImpliedDrop(id, reason) {
  var x = inkImpliedBy(id),
    e = x && recNow('boardels', x.ink[0]);
  if (!e) return Promise.reject(new Error('That ink has changed, so there is nothing to turn down.'));
  var no = Object.assign({}, e.no);
  no[[x.a, x.b].sort().join('~')] = { at: now(), why: String(reason || '').slice(0, 300) };
  return inkImpliedDo('Turn down an ink link', function () {
    return [opUpd('boardels', e, { no: no })];
  });
}
function inkImpliedDo(label, ops) {
  return elRun(ops, label).then(function (log) {
    return {
      undo: function () {
        return undoOps(log);
      },
    };
  });
}
/* where the Graph view finds them */
S.inkLinks = { all: inkImplied, accept: inkImpliedAccept, drop: inkImpliedDrop };

/* ---------- what Claude is told ---------- */
/* one plain sentence for each mark, so that ink counts as something the person said */
function inkSay(e) {
  var at = e.at,
    on = function (id) {
      return '"' + trunc(inkNameOf(id), 60) + '"';
    };
  if (at.k === 'words')
    return (
      { under: 'underlined', strike: 'struck out', ring: 'ringed', mark: 'highlighted' }[at.how] +
      ' "' +
      trunc(at.q, 120) +
      '" in ' +
      on(at.id)
    );
  if (at.k === 'set') return 'drew one ring round ' + inkAnd(at.ids.slice(0, 12).map(on)) + ', so they belong together';
  if (at.k === 'line') {
    var end = inkHeads(e, EL.filter(isInk));
    if (end.a === end.z)
      return 'drew a line' + (end.a ? ' with two heads' : '') + ' between ' + on(at.from) + ' and ' + on(at.to);
    return 'drew an arrow from ' + on(end.z ? at.from : at.to) + ' to ' + on(end.z ? at.to : at.from);
  }
  if (at.k === 'place') return 'drew on the picture ' + on(at.id);
  return at.k === 'item' ? 'drew beside ' + on(at.id) : '';
}
(function () {
  var state = boardState;
  boardState = function () {
    var st = state.apply(this, arguments),
      mine = EL.filter(function (e) {
        return isInk(e) && e.at && !e.at.of;
      }),
      say = mine
        .map(inkSay)
        .filter(function (t, i, a) {
          return t && a.indexOf(t) === i;
        })
        .slice(0, 80);
    if (st.drawings && mine.length)
      st.drawings = st.drawings.filter(function (d) {
        return EL.some(function (e) {
          return isInk(e) && !e.at && cName(e.container || 'main') === d.board;
        });
      });
    if (say.length) st.inkMarks = { note: 'Marks the person drew by hand. Drawn, not checked.', marks: say };
    var links = T ? inkImplied(T.id).slice(0, 60) : [];
    if (links.length)
      st.inkImplies = {
        note: 'Drawn, not checked: links that the ink suggests and nobody has made. Never treat one as a fact.',
        links: links.map(function (x) {
          var way = { none: 'goes with', to: 'points to', both: 'points both ways with' }[x.arrow];
          return inkNameOf(x.a) + ' ' + way + ' ' + inkNameOf(x.b);
        }),
      };
    return st;
  };
})();
