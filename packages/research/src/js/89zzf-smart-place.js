/* Smart templates, moving things about (spec/48). A part of a template stays when its last note leaves, so there is
   always somewhere to drop the next one. A note that moves to another part takes on that part's meaning. Its link to
   the main note is made, renamed or taken away in the same change. */

/* An empty part has no boxes to frame. It is drawn where the template puts it, measured from a part that has some. */
var smBox = groupBox;
groupBox = function (g, c, d, ex) {
  var b = smBox.apply(this, arguments);
  if (b || !smZone(g) || (d || 0) > 5) return b;
  var top = smTopOf(g.id),
    plan = smPlan(g.smart.zone).zones,
    mine = plan && plan[g.smart.i],
    near = null;
  if (!top || !mine) return b;
  smZones(top).some(function (z) {
    var at = z.id !== g.id && plan[z.smart.i] && smBox(z, c, 0, ex);
    if (at) near = { b: at, at: plan[z.smart.i] };
    return !!at;
  });
  return near
    ? {
        x: near.b.x + mine[0] - near.at[0],
        y: near.b.y + mine[1] - near.at[1],
        w: g.minW || SM.w,
        h: g.minH || mine[2],
        kind: 'group',
        o: g,
      }
    : b;
};

/* the link changes when a note leaves one part for another; either may be null */
function smRelink(id, from, to) {
  var ops = [],
    had = from && smZone(from) && from.smart.verb,
    will = to && smZone(to) && to.smart.verb,
    top0 = had && smTopOf(from.id),
    top1 = will && smTopOf(to.id),
    hub0 = top0 && smHub(top0),
    hub1 = top1 && smHub(top1),
    old = hub0
      ? EL.find(function (e) {
          return e.type === 'link' && e.from === id && e.to === hub0 && e.label === from.smart.verb;
        })
      : null;
  if (old && hub1 === hub0 && will === had) return ops;
  if (old && hub1 === hub0) return patchOps([{ k: 'els', o: old, f: { label: will, rev: (old.rev || 0) + 1 } }]);
  if (old) ops.push(elDel(old));
  var there = EL.some(function (e) {
    return e.type === 'link' && e.from === id && e.to === hub1;
  });
  if (hub1 && hub1 !== id && !there)
    ops.push(
      elAdd(uid(), {
        topic: T.id,
        type: 'link',
        container: to.container || 'main',
        from: id,
        to: hub1,
        label: will,
        uid: S.me || '',
        by: 'you',
        createdAt: now(),
      }),
    );
  return ops;
}
var smRegroup = regroup;
regroup = function (id, cx, cy, c) {
  var to = pcParse(id) ? null : dropGroup(id, cx, cy, c),
    from = pcParse(id) ? null : parentGroup(id);
  if ((!smZone(from) && !smZone(to)) || grpById(id) || (from && to && from.id === to.id))
    return smRegroup.apply(this, arguments);
  var f = [];
  if (from) {
    var rest = from.members.filter(function (m) {
      return m !== id;
    });
    /* an ordinary group with nothing left in it goes, as it always has */
    if (rest.length || smZone(from)) f.push({ k: 'els', o: from, f: { members: rest, rev: (from.rev || 0) + 1 } });
  }
  if (to) f.push({ k: 'els', o: to, f: { members: (to.members || []).concat([id]), rev: (to.rev || 0) + 1 } });
  return elRun(
    function () {
      return patchOps(f)
        .concat(from && !rest.length && !smZone(from) ? [elDel(from)] : [])
        .concat(smRelink(id, from, to));
    },
    'Move to a part',
    to ? 'Moved to "' + to.label + '".' : 'Took the box out of "' + from.label + '".',
  )
    .then(function () {
      bev(to ? 'You moved a box into "' + to.label + '"' : 'You took a box out of "' + from.label + '"');
      if (to) clearSoon(to.id, c);
    })
    .catch(handleErr);
};
/* deleting the last note of a part leaves the part, unless the template goes too */
var smDelPlan = cvDeletePlan;
cvDeletePlan = function (ids) {
  var out = smDelPlan.apply(this, arguments);
  out.ops = out.ops.filter(function (op) {
    var id = String(op.del || '')
        .split('/')
        .pop(),
      g = op.del && grpById(id),
      top = g && smZone(g) && ids.indexOf(id) < 0 ? smTopOf(id) : null;
    return !top || ids.indexOf(top.id) >= 0;
  });
  return out;
};
