/* Linked copies (spec/49). A copy is a note, item or picture of its own. A separate record joins it to the original.
   That record keeps what both said when they last agreed, so a later change on either side can be told apart. It is
   never shared, so a shared copy says nothing about where it came from. */
COLL.cps = 'copies';
KEYOF.copies = 'cps';
PROV_SKIP.copies = 1;
var CP = {
  /* a longer value, such as the text of a drawing, is kept as a fingerprint */
  long: 20000,
  item: ['name', 'note', 'definition', 'code', 'owner', 'version', 'asOf', 'url', 'aka', 'body'],
  pic: ['svg', 'asset', 'src', 'url', 'nw', 'nh', 'crop'],
  names: {
    text: 'Words',
    name: 'Name',
    note: 'Note',
    definition: 'Definition',
    code: 'Code',
    owner: 'Owner',
    version: 'Version',
    asOf: 'As of',
    url: 'Link',
    aka: 'Other names',
    body: 'Card',
    alt: 'Description',
    pic: 'Picture',
  },
};
gw.schema('copies', function (o, partial) {
  if (partial && !('copy' in o) && !('of' in o)) return;
  if (!o.copy || !o.copy.id || !o.of || !o.of.id || o.copy.id === o.of.id)
    throw IntegrityError('A linked copy names the copy and its original.');
  if (!o.base || !o.mine) throw IntegrityError('A linked copy keeps what both said when they last agreed.');
});
/* the record goes with the copy; a copy whose original is deleted keeps its record, so it can say so */
['boardels', 'items'].forEach(function (c) {
  gw.cascade(c, function (id) {
    return [['copies', 'cp-' + id]];
  });
});
/* kept out of everything that is shared */
var cpDocs = topicDocs;
topicDocs = function () {
  return cpDocs.apply(this, arguments).filter(function (x) {
    return x.c !== 'copies';
  });
};
/* a split takes the record along with its copy */
var cpSplit = splitPlan;
splitPlan = function () {
  var P = cpSplit.apply(this, arguments);
  arr(S.cps).forEach(function (r) {
    if (
      P.moves.some(function (m) {
        return m.o.id === r.copy.id;
      })
    )
      P.moves.push({ k: 'cps', o: r });
  });
  return P;
};

/* ---------- finding them ---------- */
function cpRec(id) {
  return recNow('items', id) || recNow('boardels', id);
}
function cpOf(id) {
  return S.cps ? idxOf(S.cps).get('cp-' + id) : null;
}
/* the copies made from one element that still exist */
function cpFrom(id) {
  return arr(S.cps).filter(function (r) {
    return r.of.id === id && cpRec(r.copy.id);
  });
}

/* ---------- what is compared ---------- */
function cpType(o) {
  return o.type === 'note' ? 'note' : o.type === 'image' ? 'image' : 'item';
}
/* the same text for the same value, in whatever order the store returns its parts */
function cpStr(v) {
  if (v == null || v === '') return '';
  if (Array.isArray(v)) return v.length ? '[' + v.map(cpStr).join(',') + ']' : '';
  if (typeof v !== 'object') return String(v);
  return (
    '{' +
    Object.keys(v)
      .sort()
      .map(function (k) {
        return k + ':' + cpStr(v[k]);
      })
      .join(',') +
    '}'
  );
}
function cpKeep(v) {
  var t = cpStr(v);
  return t.length > CP.long ? { tooLong: t.length + '.' + hashOf(t) } : v;
}
/* the values that say something. Size, place, colour and trust are each side's own. */
function cpVals(o) {
  var t = cpType(o),
    out = {},
    put = function (k, v) {
      if (cpStr(v) !== '') out[k] = cpKeep(v);
    };
  if (t === 'note') put('text', o.text);
  else if (t === 'image') {
    put('name', o.name);
    put('alt', o.alt);
    var pic = {};
    CP.pic.forEach(function (k) {
      pic[k] = o[k] == null ? null : o[k];
    });
    put('pic', pic);
  } else {
    CP.item.forEach(function (k) {
      put(k, o[k]);
    });
    /* one entry for each field, so a change to one leaves the others alone */
    ['f', 'props'].forEach(function (g) {
      Object.keys(o[g] || {}).forEach(function (k) {
        put(g + '.' + k, o[g][k]);
      });
    });
  }
  return out;
}
/* a note's words as an item says them, and back, for a pair where only one side was given a kind */
function cpAs(v, t) {
  var it = v;
  if ('text' in v) {
    var sp = elmSplit(v.text);
    it = { name: sp.name };
    if (sp.note) it.note = sp.note;
  }
  return t === 'note' ? { text: (it.name || '') + (it.note ? '\n' + it.note : '') } : it;
}
function cpDiffer(a, b) {
  var keys = {};
  Object.keys(a).forEach(function (k) {
    keys[k] = 1;
  });
  Object.keys(b).forEach(function (k) {
    keys[k] = 1;
  });
  return Object.keys(keys).filter(function (k) {
    return cpStr(a[k]) !== cpStr(b[k]);
  });
}
/* how one copy stands: {state, theirs, mine, was, is, copy, of}. `theirs` lists what the original changed, and
   `mine` what was changed in the copy. null when the copy is gone or nothing has loaded yet. */
function cpState(r) {
  var copy = r && cpRec(r.copy.id),
    of = r && cpRec(r.of.id);
  if (!copy) return null;
  if (!of) return S.loaded.items && S.loaded.els ? { state: 'gone', copy: copy, theirs: [], mine: [] } : null;
  var t = cpType(copy),
    v = [r.base, cpVals(of), r.mine, cpVals(copy)],
    mixed =
      t !== 'image' &&
      v.some(function (x) {
        return 'text' in x !== (t === 'note');
      });
  if (mixed)
    v = v.map(function (x) {
      return cpAs(x, t);
    });
  var theirs = cpDiffer(v[0], v[1]),
    mine = cpDiffer(v[2], v[3]);
  return {
    state: theirs.length ? (mine.length ? 'both' : 'changed') : mine.length ? 'mine' : 'step',
    theirs: theirs,
    mine: mine,
    was: v[0],
    is: v[1],
    copy: copy,
    of: of,
  };
}

/* ---------- making copies ---------- */
/* Values that name another element. In the same workspace they stay. In another one they name that workspace's own
   copy of it when `to` finds one. If not, a block in a card becomes its words, and any other mention is left out. */
function cpNames(d, to) {
  if (d.itemId && !to(d.itemId)) delete d.itemId;
  if (d.itemId) d.itemId = to(d.itemId);
  if (d.itemIds) d.itemIds = d.itemIds.map(to).filter(Boolean);
  if (d.body)
    d.body = d.body.map(function (b) {
      if (b.t !== 'el') return b;
      var e = to(b.e),
        o = !e && elmOf(b.e);
      return e ? Object.assign({}, b, { e: e }) : { id: b.id, t: 'text', text: trunc((o && o.text) || '', 1000) };
    });
  if (d.f) {
    d.f = Object.assign({}, d.f);
    Object.keys(d.f).forEach(function (k) {
      if (typeof d.f[k] !== 'string' || !recNow('items', d.f[k])) return;
      var e = to(d.f[k]);
      if (e) d.f[k] = e;
      else delete d.f[k];
    });
  }
  return d;
}
/* the changes that put copies on a canvas. recs come from smPickRecs; at is where the top left box goes. */
function cpMakeOps(recs, at, linked) {
  var has = {},
    away = recs[0].d.topic !== at.topic,
    kept = function (id) {
      return has[id] ? id : '';
    };
  recs.forEach(function (r) {
    has[r.id] = 1;
  });
  recs = recs.map(function (r) {
    var d = Object.assign({}, r.d);
    if (d.parent && !has[d.parent]) delete d.parent;
    return { k: r.k, id: r.id, d: away ? cpNames(d, kept) : d };
  });
  var made = tplUseOps({ what: 'arrangement', recs: recs }, at),
    data = {};
  made.ops.forEach(function (op) {
    data[gwPathRec(op.set).id] = op.data;
  });
  if (linked)
    recs.forEach(function (r) {
      if (r.k !== 'items' && !(r.k === 'els' && (r.d.type === 'note' || r.d.type === 'image'))) return;
      var id = made.map[r.id];
      made.ops.push(
        opNew('copies', at.topic, 'cp-' + id, {
          topic: at.topic,
          copy: { c: COLL[r.k], id: id },
          of: { c: COLL[r.k], id: r.id },
          base: cpVals(cpRec(r.id)),
          mine: cpVals(data[id]),
          by: 'you',
          createdAt: now(),
        }),
      );
    });
  return made;
}

/* ---------- keeping them in step ---------- */
/* the copy's own version of an element the original names */
function cpHere(topic) {
  return function (id) {
    var r = cpFrom(id).find(function (x) {
      return cpRec(x.copy.id).topic === topic;
    });
    return r ? r.copy.id : '';
  };
}
/* Takes only what the original changed. The copy is not checked again, as its words are new. */
function cpTakeOps(id) {
  var r = cpOf(id),
    st = cpState(r);
  if (!st || !st.theirs.length) return [];
  var why = reuseWhy(st.of.topic, st.copy.topic);
  if (why) throw new Error(why);
  var src = cpType(st.copy) === cpType(st.of) ? bare(st.of) : st.is,
    f = {},
    done = Object.assign({}, r.mine);
  if (st.of.topic !== st.copy.topic) src = cpNames(Object.assign({}, src), cpHere(st.copy.topic));
  st.theirs.forEach(function (k) {
    var g = /^(f|props)\.(.*)$/.exec(k);
    if (k === 'pic')
      CP.pic.forEach(function (x) {
        f[x] = src[x] == null ? null : src[x];
      });
    else if (g) {
      f[g[1]] = f[g[1]] || Object.assign({}, st.copy[g[1]]);
      var v = (src[g[1]] || {})[g[2]];
      if (v == null) delete f[g[1]][g[2]];
      else f[g[1]][g[2]] = v;
    } else f[k] = src[k] == null ? (k === 'body' || k === 'aka' ? null : '') : src[k];
  });
  if (cpType(st.copy) === 'item') Object.assign(f, { status: 'not checked', verifiedAt: '' });
  if (vpHeldRec(r.of.c, st.of, vpHeldIds()) || vpFrom(st.of)) f.obsidian = { at: now(), fields: [] };
  var after = cpVals(Object.assign({}, st.copy, f));
  if ('text' in done !== 'text' in after && cpType(st.copy) !== 'image') done = cpAs(done, cpType(st.copy));
  st.theirs.forEach(function (k) {
    if (k in after) done[k] = after[k];
    else delete done[k];
  });
  return [
    opUpd(recNow('items', id) ? 'items' : 'boardels', st.copy, f),
    opUpd('copies', r, { base: cpVals(st.of), mine: done }),
  ];
}
function cpTake(ids) {
  return elRun(
    function () {
      return ids.reduce(function (l, id) {
        return l.concat(cpTakeOps(id));
      }, []);
    },
    'Take the change',
    ids.length > 1 ? ids.length + ' copies now match their originals.' : 'The copy now has the change.',
  );
}
/* the copy stays as it is, and the change is not offered again */
function cpKeepMine(id) {
  var r = cpOf(id),
    of = cpRec(r.of.id);
  return elRun(
    function () {
      return [opUpd('copies', r, { base: cpVals(of) })];
    },
    'Keep mine',
    'Kept yours. You will hear about the next change.',
  );
}
function cpPart(id) {
  return elRun(
    function () {
      return dropOps([{ k: 'cps', o: cpOf(id) }]);
    },
    'Make it separate',
    'This is now separate from the original.',
  );
}
