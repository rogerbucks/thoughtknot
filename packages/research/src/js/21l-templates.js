/* ---------- templates (spec/36) ----------
 A template is a saved shape to start from: an element with its parts, or a page with its sub-pages and contents.
 Using one makes fresh copies with new ids in the chosen workspace, as one change with one Undo.
 Every copied item starts not checked, because a template is never evidence. The template keeps no link to its copies.
 Templates are saved in the workspace they came from, and any of them can be used in any workspace. */
COLL.tpl = 'templates';
var TPL = { max: 600, keep: { pgs: 1, cns: 1, els: 1, lay: 1, items: 1, lls: 1, rcp: 1, lyt: 1, rels: 1 } };
gw.schema('templates', function (o, partial) {
  var has = function (k) {
    return !partial || k in o;
  };
  if (has('name') && (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 80))
    throw IntegrityError('A template needs a name of up to 80 characters.');
  if (has('what') && ['element', 'page', 'arrangement', 'workspace'].indexOf(o.what) < 0)
    throw IntegrityError('A template is an element, a page, an arrangement or a workspace.');
  if (!has('recs')) return;
  if (!Array.isArray(o.recs) || !o.recs.length || o.recs.length > TPL.max)
    throw IntegrityError('A template holds 1 to ' + TPL.max + ' records.');
  o.recs.forEach(function (r) {
    if (!r || !TPL.keep[r.k] || typeof r.id !== 'string' || !r.d || typeof r.d !== 'object')
      throw IntegrityError('A template record must name a kept collection, an id and its data.');
  });
});
function tplClean(o) {
  var d = bare(o);
  ['rev', 'updatedAt', 'verifiedAt', 'sharedBy', 'sharedAt', 'verdict', 'dupOf', 'fromNote', 'copyOf'].forEach(
    function (k) {
      delete d[k];
    },
  );
  if ('status' in d) d.status = 'not checked';
  return d;
}
function tplRec(k, o) {
  return { k: k, id: o.id, d: tplClean(o) };
}
/* an element and all its parts */
function tplElementRecs(id) {
  var out = [],
    seen = {};
  (function walk(x, dep) {
    if (seen[x] || dep > PARTS.max) return;
    seen[x] = 1;
    var it = recNow('items', x),
      n = !it && recNow('boardels', x);
    if (it) out.push(tplRec('items', it));
    else if (n) out.push(tplRec('els', n));
    elmKids(x).forEach(function (k) {
      walk(k, dep + 1);
    });
  })(id, 0);
  return out;
}
/* a page, its sub-pages, their boards with what is on them, and their lists, recipes and layouts */
function tplPageRecs(pid) {
  var out = [],
    seen = {},
    add = function (k, o) {
      if (o && !seen[k + '|' + o.id]) {
        seen[k + '|' + o.id] = 1;
        out.push(tplRec(k, o));
      }
    };
  (function page(id, dep) {
    var pg = recNow('pages', id);
    if (!pg || dep > 8) return;
    add('pgs', pg);
    (pg.containers || []).forEach(function (cid) {
      add('cns', recNow('containers', cid));
      (S.els || []).forEach(function (e) {
        if (e.container === cid && e.topic === pg.topic) add('els', e);
      });
      (S.lay || []).forEach(function (l) {
        if (l.container !== cid || l.topic !== pg.topic) return;
        add('lay', l);
        tplElementRecs(l.item).forEach(function (r) {
          add(r.k, Object.assign({ id: r.id }, r.d));
        });
      });
    });
    ['lls', 'rcp', 'lyt'].forEach(function (k) {
      (S[k] || []).forEach(function (r) {
        if (r.page === id) add(k, r);
      });
    });
    (S.pgs || []).forEach(function (c) {
      if (c.parent === id && c.topic === pg.topic) page(c.id, dep + 1);
    });
  })(pid, 0);
  return out;
}
function tplSave(what, id, name) {
  var recs = what === 'page' ? tplPageRecs(id) : tplElementRecs(id);
  if (!recs.length) return Promise.reject(new Error('Nothing to save there.'));
  var topic = recs[0].d.topic,
    tid = uid();
  return gw
    .put(
      'templates',
      tid,
      { topic: topic, name: String(name).trim().slice(0, 80), what: what, recs: recs, by: 'you', createdAt: now() },
      { by: 'you', why: 'Save as template' },
    )
    .then(function () {
      return tid;
    });
}
