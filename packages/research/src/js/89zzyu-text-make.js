/* Links typed as text, the making (spec/59). What the reader found becomes notes, links and checklists on one canvas,
   as one change with one Undo. A name that is there already is linked, never made twice. */
var LXM = { max: 200, gapX: 90, gapY: 26, row: 4 };

/* the first line of a note, as its name */
function lxName(n) {
  return mdPlain(noMarks(n.text || '')).split('\n')[0];
}
/* everything a typed name can mean on this canvas: id by key. An item counts wherever it is in the workspace. */
function lxHere(c) {
  var m = {};
  I.forEach(function (i) {
    var k = lxKey(i.name);
    if (k && !m[k]) m[k] = i.id;
  });
  EL.forEach(function (e) {
    var k = noteOn(e, c) ? lxKey(lxName(e)) : '';
    if (k) m[k] = e.id;
  });
  itemsIn(c).forEach(function (i) {
    var k = lxKey(i.name);
    if (k) m[k] = i.id;
  });
  return m;
}
/* what the reader needs to know about this workspace: its verbs, the labels in use, its kinds and its names */
function lxKnown(here) {
  var o = { verbs: {}, kinds: {}, names: here };
  VERBS.concat(Object.keys(VERB_MODEL)).forEach(function (v) {
    o.verbs[lxKey(v)] = 1;
  });
  EL.concat(R).forEach(function (l) {
    /* one short word, such as "to", would cut ordinary sentences */
    if (l.from && lxKey(l.label).length > 3) o.verbs[lxKey(l.label)] = 1;
  });
  KINDS.forEach(function (k) {
    o.kinds[lxKey(k[0])] = o.kinds[lxKey(k[1])] = k[0];
  });
  return o;
}
function lxParse(text, c, arrows) {
  return lxRead(text, Object.assign(lxKnown(lxHere(c)), { arrows: !!arrows }));
}
/* What a text would make on a canvas, without writing: {things, links, lists, fresh, at, w, h, err}.
   Each thing has the id it has or will have, and `was` when it is there already. */
function lxPlan(text, c, arrows) {
  var r = lxParse(text, c, arrows),
    here = lxHere(c),
    on = brHere(c),
    ids = {};
  r.things.forEach(function (t) {
    t.was = here[t.key] || '';
    t.id = ids[t.key] = t.was || uid();
    /* an item from elsewhere in the workspace gets a place here */
    t.bring = !!t.was && !on[t.was];
    t.list = r.lists.some(function (l) {
      return l.key === t.key;
    });
    t.text = t.name + (t.more ? '\n' + t.more : '');
  });
  r.links = r.links.filter(function (l) {
    l.a = ids[l.from];
    l.b = ids[l.to];
    return !EL.some(function (e) {
      return (
        e.type === 'link' &&
        inC(e, c) &&
        lxKey(e.label) === lxKey(l.label) &&
        ((e.from === l.a && e.to === l.b) || (l.arrow !== 'to' && e.from === l.b && e.to === l.a))
      );
    });
  });
  r.fresh = r.things.filter(function (t) {
    return !t.was;
  });
  var P_ = lxPlaces(
    r.things
      .filter(function (t) {
        return !t.was || t.bring;
      })
      .map(function (t) {
        var z = t.bring ? brSize(t.was) : t.kind ? itemSize({}) : { w: TW, h: noteContentH({ text: t.text }) };
        var under = r.lists.reduce(function (s, l) {
          return l.key !== t.key
            ? s
            : l.steps.reduce(function (n, st) {
                return n + lxStepH(st);
              }, s + 12);
        }, 0);
        return { key: t.key, w: z.w + (under ? 20 : 0), h: z.h + under, own: z.h };
      }),
    r.links,
  );
  r.at = P_.at;
  r.w = P_.w;
  r.h = P_.h;
  r.steps = r.lists.reduce(function (n, l) {
    return n + l.steps.length;
  }, 0);
  var all = r.fresh.length + r.links.length + r.steps;
  r.err = all > LXM.max ? 'That makes ' + all + ' things. Add at most ' + LXM.max + ' at a time.' : '';
  r.empty = !all && !lxGives(r).length;
  return r;
}
/* notes that are there already and get a kind from this text */
function lxGives(r) {
  return r.things.filter(function (t) {
    return t.was && t.kind && !itemById(t.was) && cvRec(t.was);
  });
}
function lxSaid(r) {
  var out = [],
    add = function (n, one, many) {
      if (n) out.push(nOf(n, one, many));
    };
  add(r.fresh.length, 'note', 'notes');
  add(r.links.length, 'link', 'links');
  add(r.steps, 'check item', 'check items');
  add(lxGives(r).length, 'kind', 'kinds');
  return out.length < 2 ? out.join('') : out.slice(0, -1).join(', ') + ' and ' + out[out.length - 1];
}

/* ---------- the change ---------- */
/* a note with a kind is an item, not checked, with a place on this canvas */
function lxItemOps(t, ref, p, c) {
  return [
    opNew('items', T.id, t.id, {
      topic: T.id,
      kind: t.kind,
      ref: ref,
      name: t.name.slice(0, 300),
      code: '',
      owner: '',
      version: '',
      asOf: '',
      url: '',
      impact: 'Medium',
      status: 'not checked',
      key: false,
      own: false,
      note: t.more,
      by: 'you',
      createdAt: now(),
    }),
  ].concat(brPutOps([{ id: t.id, x: p.x, y: p.y }], c));
}
/* the room a step takes on the canvas, under its checklist */
function lxStepH(st) {
  return noteContentH({ text: st.text }) + 8;
}
/* the steps of one checklist: notes inside the note, held the way this workspace holds them */
function lxStepOps(l, holder, kind, ref, p, c) {
  var linked = ctnOn(T.id),
    at = elmKids(holder.id).length,
    ops = [],
    y = p.y;
  l.steps.forEach(function (st, i) {
    var id = uid(),
      item = !!kind,
      rec = item
        ? { topic: T.id, kind: kind, ref: ref(kind), name: st.text.slice(0, 300), status: 'not checked' }
        : { topic: T.id, type: 'note', container: c.cid, uid: S.me || '', text: st.text, x: p.x, y: y, by: 'you' };
    y += lxStepH(st);
    rec.done = st.done;
    rec.createdAt = now() + i;
    if (!linked) {
      rec.parent = holder.id;
      rec.at = at + i;
    }
    ops.push(opNew(item ? 'items' : 'boardels', T.id, id, rec));
    if (linked)
      ops.push(
        opNew('placements', T.id, ctnId(holder.id, id), {
          topic: T.id,
          in: holder.id,
          el: { c: item ? 'items' : 'boardels', id: id },
          at: at + i,
          by: 'you',
          createdAt: now(),
        }),
      );
  });
  return ops;
}
function lxOps(r, c, spot) {
  var ops = [],
    refs = {},
    ref = function (kind) {
      var m = /^(\D*)(\d+)$/.exec(refs[kind] || '');
      return (refs[kind] = m ? m[1] + (+m[2] + 1) : elmRef(T.id, kind));
    };
  r.things.forEach(function (t, i) {
    var q = r.at[t.key] || { x: 0, y: 0 },
      p = { x: Math.round(spot.x + q.x), y: Math.round(spot.y + q.y) };
    if (t.bring) ops = ops.concat(brPutOps([{ id: t.was, x: p.x, y: p.y }], c));
    if (t.was) return;
    if (t.kind) {
      ops = ops.concat(lxItemOps(t, ref(t.kind), p, c));
      return;
    }
    var rec = {
      topic: T.id,
      type: 'note',
      container: c.cid,
      uid: S.me || '',
      text: t.text,
      x: p.x,
      y: p.y,
      by: 'you',
      createdAt: now() + i,
    };
    ops.push(elAdd(t.id, rec));
  });
  lxGives(r).forEach(function (t) {
    var give = elmKindOps(t.was, t.kind),
      n = ref(t.kind);
    give.forEach(function (op) {
      if (op.set && op.data && op.data.ref) op.data.ref = n;
    });
    ops = ops.concat(give);
  });
  r.lists.forEach(function (l) {
    var t = r.things.find(function (x) {
        return x.key === l.key;
      }),
      made = !t.was || lxGives(r).indexOf(t) >= 0,
      it = recNow('items', t.was),
      old = made ? null : it || recNow('boardels', t.was),
      b = t.was && !t.bring ? boxOf(t.was, c) : null,
      q = r.at[t.key];
    if (old && !old.checklist) ops.push(opUpd(it ? 'items' : 'boardels', old, { checklist: true }));
    if (made)
      ops.forEach(function (op) {
        if (op.set && op.data && gwPathRec(op.set).id === t.id && (op.data.kind || op.data.type))
          op.data.checklist = true;
      });
    var under = b
      ? { x: Math.round(b.x) + 20, y: Math.round(b.y + b.h) + 12 + 50 * elmKids(t.id).length }
      : { x: Math.round(spot.x + q.x) + 20, y: Math.round(spot.y + q.y + q.h) + 12 };
    ops = ops.concat(lxStepOps(l, t, it ? it.kind : t.kind, ref, under, c));
  });
  r.links.forEach(function (l) {
    var rec = {
      topic: T.id,
      type: 'link',
      container: c.cid,
      from: l.a,
      to: l.b,
      label: l.label,
      by: 'you',
      createdAt: now(),
    };
    rec.arrow = l.arrow;
    ops.push(elAdd(uid(), rec));
  });
  return ops;
}
/* Adds what a text says to a canvas. near: a point to put it at, else the free place nearest the middle of the view. */
function lxMake(text, c, near, arrows) {
  var r = lxPlan(text, c, arrows),
    why = !canChange(T)
      ? 'Only the person who shared this workspace can add to it.'
      : r.err || (r.empty ? 'All of that is here already.' : '');
  if (why) return Promise.reject(new Error(why));
  var spot = near || lxSpot(r, c),
    said = lxSaid(r),
    ids = r.things.map(function (t) {
      return t.id;
    });
  return elRun(
    function () {
      return lxOps(r, c, spot);
    },
    'Type as text',
    said ? 'Added ' + said + '.' : 'Added.',
  ).then(function () {
    bev('You typed ' + (said || 'notes') + ' as text');
    return lxArrived(ids).then(function () {
      S.sel = ids.length === 1 ? ids[0] : '';
      S.multi = ids.length > 1 ? ids : [];
      render();
      if (r.w) lxInView(r, spot, c);
      return r;
    });
  });
}
function lxArrived(ids) {
  return cvArrived(
    ids.filter(function (id) {
      return !recNow('items', id);
    }),
  );
}
if (window.__calls && window.__store) window.__lx = { read: lxParse, plan: lxPlan, places: lxPlaces };
