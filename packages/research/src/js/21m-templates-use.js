/* ---------- using a template ----------
 Each saved record gets a new id. Every value that named an old id names the new one, so links, parts, boards and
 lists stay joined. Ids built from other ids, such as canvas places and page settings, are built again.
 Items get the next free references of their kinds and start not checked. */
function tplRemap(v, map) {
  if (typeof v === 'string') return Object.prototype.hasOwnProperty.call(map, v) ? map[v] : v;
  if (Array.isArray(v))
    return v.map(function (x) {
      return tplRemap(x, map);
    });
  if (v && typeof v === 'object') {
    var o = {};
    Object.keys(v).forEach(function (k) {
      o[k] = tplRemap(v[k], map);
    });
    return o;
  }
  return v;
}
function tplNewId(r, d) {
  if (r.k === 'lay') return d.topic + (d.container && d.container !== 'main' ? '_' + d.container : '') + '_' + d.item;
  if (r.k === 'rcp') return 'rc-' + d.page + '-' + d.view;
  if (r.k === 'lyt') return lytId(d.page, d.view, d.el && d.el.id);
  return null;
}
/* where a template's boxes are measured from: an element's first note, or the top left of an arrangement */
function tplCorner(t) {
  if (t.what === 'element') return { x: t.recs[0].d.x || 0, y: t.recs[0].d.y || 0 };
  return t.recs.reduce(
    function (m, r) {
      return typeof r.d.x === 'number' ? { x: Math.min(m.x, r.d.x), y: Math.min(m.y, r.d.y || 0) } : m;
    },
    { x: Infinity, y: Infinity },
  );
}
/* the changes that make one template's copies; target {topic, parent page, container, x, y} */
function tplUseOps(t, target) {
  var tid = target.topic,
    map = {},
    refs = {},
    ops = [],
    first = t.recs[0],
    at0 = tplCorner(t);
  t.recs.forEach(function (r) {
    if (r.k !== 'lay' && r.k !== 'rcp' && r.k !== 'lyt') map[r.id] = uid();
  });
  var old = first.d.topic;
  map[old] = tid;
  t.recs.forEach(function (r, i) {
    var d = tplRemap(r.d, map);
    d.topic = tid;
    d.createdAt = now();
    if (r.k === 'items') {
      refs[d.kind] = refs[d.kind] || parseInt(elmRef(tid, d.kind).slice(1), 10);
      d.ref =
        (KINDS.filter(function (k) {
          return k[0] === d.kind;
        })[0] || KINDS[0])[2] + refs[d.kind]++;
    }
    if (i === 0 && r.k === 'pgs') {
      d.parent = target.parent || '';
      d.at = navSibs(tid, d.parent).length;
    }
    /* a template that is not a page lands on the target board, its boxes as far apart as they were */
    if (t.what !== 'page' && (r.k === 'els' || r.k === 'lay')) {
      d.container = target.container || 'main';
      if (typeof r.d.x === 'number' || t.what === 'element') {
        d.x = (target.x || 0) + ((r.d.x || 0) - at0.x);
        d.y = (target.y || 0) + ((r.d.y || 0) - at0.y);
      }
    }
    if (i === 0 && r.k === 'els') delete d.parent;
    if (i === 0 && r.k === 'items') delete d.parent;
    ops.push(opNew(COLL[r.k], tid, tplNewId(r, d) || map[r.id], d));
  });
  /* an item template lands on the board it is used on */
  if (t.what === 'element' && first.k === 'items' && target.container)
    ops.push(
      opNew('layout', tid, tid + (target.container !== 'main' ? '_' + target.container : '') + '_' + map[first.id], {
        topic: tid,
        item: map[first.id],
        container: target.container,
        x: target.x || 0,
        y: target.y || 0,
      }),
    );
  return { ops: ops, id: map[first.id], map: map };
}
function tplUse(tplId, target) {
  var t = recNow('templates', tplId);
  if (!t) return Promise.reject(new Error('That template is gone.'));
  if (!plcLoaded()) return Promise.reject(plcNotLoaded());
  var made;
  try {
    made = tplUseOps(t, target);
  } catch (e) {
    return Promise.reject(e);
  }
  var label = 'New from template';
  return withAct(label, { ids: ['templates~' + tplId] }, function () {
    return gw.run(made.ops, label, { by: 'you', why: 'Use a template' });
  }).then(function (log) {
    WS.last = { label: label, log: log };
    toastUndo('Made "' + t.name + '".', undoLast);
    render();
    return made.id;
  });
}
function tplList(what) {
  return (S.tpl || [])
    .filter(function (t) {
      return t.what === what;
    })
    .sort(function (a, b) {
      return a.name.localeCompare(b.name);
    });
}
if (window.__calls && window.__store) window.__tpl = { save: tplSave, use: tplUse, list: tplList, recs: tplPageRecs };
