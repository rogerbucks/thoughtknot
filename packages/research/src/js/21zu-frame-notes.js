/* ---------- frames and sections hold notes (spec/36) ----------
 With contains links on (21zc), a frame on a canvas is a note that holds what it surrounds. Its
 member list is read as its contains links, so nothing is stored twice and every view keeps drawing it as a frame.
 When everything a frame surrounds already sits in one note, the frame is part of that note instead, and holds
 nothing of its own. A frame needs no name: until it has one it shows as Untitled with its first note's words.
 Deleting a frame never bins what it holds, because those notes are placed on the page as well. A section of a page
 holds what is on it and not inside one of its frames. Both stay frames and headings in every view. */
var FRN = { base: null, els: null, idx: null };

/* a frame by id, in any open workspace */
function frnById(id) {
  var g = id && recNow('boardels', id);
  return g && g.type === 'group' ? g : null;
}

function frnOn(g) {
  return !!g && g.type === 'group' && ctnOn(g.topic);
}
function frnMembers(g) {
  return (g.members || []).filter(function (id) {
    return !!partRec(id);
  });
}
/* a section of a page (a board container) is a note too, holding what is on it and not in one of its frames */
function frnSecOn(c) {
  return !!c && !!c.topic && ctnOn(c.topic);
}
function frnSecById(id) {
  var c = id && recNow('containers', id);
  return frnSecOn(c) ? c : null;
}
function frnSecMembers(c, els) {
  var framed = {},
    out = [];
  els.forEach(function (e) {
    if (e.type === 'group' && e.container === c.id)
      (e.members || []).forEach(function (m) {
        framed[m] = 1;
      });
  });
  els.forEach(function (e) {
    if (e.topic === c.topic && e.container === c.id && !framed[e.id] && (e.type === 'note' || e.type === 'group'))
      out.push(e.id);
  });
  (S.lay || []).forEach(function (l) {
    if (l.container === c.id && l.item && !framed[l.item] && recNow('items', l.item)) out.push(l.item);
  });
  return out;
}
/* the one note that already holds every member through links of its own, or '' */
function frnCommon(base, g, ms) {
  if (!ms.length) return '';
  var sets = ms.map(function (m) {
    return (base.of.get(m) || []).map(function (l) {
      return l.in;
    });
  });
  return (
    sets[0].find(function (n) {
      return (
        n !== g.id &&
        sets.every(function (s) {
          return s.indexOf(n) >= 0;
        })
      );
    }) || ''
  );
}
function frnLink(g, inId, el, at) {
  return {
    id: 'vf-' + inId + '-' + el,
    virtual: true,
    topic: g.topic,
    in: inId,
    el: { c: recNow('items', el) ? 'items' : 'boardels', id: el },
    at: at,
    createdAt: g.createdAt || 0,
  };
}
function frnCopy(m) {
  var out = new Map();
  m.forEach(function (v, k) {
    out.set(k, v.slice());
  });
  return out;
}
/* the stored links, plus the links each frame implies */
var frnIndex0 = ctnIndex;
ctnIndex = function () {
  var base = frnIndex0.apply(this, arguments),
    els = S.els || [];
  if (FRN.base === base && FRN.els === els && FRN.cns === S.cns && FRN.lay === S.lay) return FRN.idx;
  var gs = els.filter(frnOn),
    cs = (S.cns || []).filter(frnSecOn),
    idx = base;
  if (gs.length || cs.length) {
    idx = { in: frnCopy(base.in), of: frnCopy(base.of) };
    var add = function (l) {
      [
        [idx.in, l.in],
        [idx.of, ctnPart(l)],
      ].forEach(function (p) {
        if (!p[0].has(p[1])) p[0].set(p[1], []);
        p[0].get(p[1]).push(l);
      });
    };
    gs.forEach(function (g) {
      var ms = frnMembers(g),
        n = frnCommon(base, g, ms);
      if (n) add(frnLink(g, n, g.id, (base.in.get(n) || []).length));
      else
        ms.forEach(function (m, i) {
          add(frnLink(g, g.id, m, i));
        });
    });
    cs.forEach(function (c) {
      frnSecMembers(c, els).forEach(function (m, i) {
        add(frnLink(c, c.id, m, i));
      });
    });
    idx.in.forEach(function (ls) {
      ls.sort(function (a, b) {
        return (a.at || 0) - (b.at || 0) || (a.createdAt || 0) - (b.createdAt || 0);
      });
    });
    idx.of.forEach(function (ls) {
      ls.sort(function (a, b) {
        return (a.createdAt || 0) - (b.createdAt || 0) || (a.id < b.id ? -1 : 1);
      });
    });
  }
  FRN.base = base;
  FRN.els = els;
  FRN.cns = S.cns;
  FRN.lay = S.lay;
  FRN.idx = idx;
  return idx;
};
/* a frame counts as a note wherever notes inside notes are read */
var frnPartRec0 = partRec;
partRec = function (id) {
  var r = frnPartRec0.apply(this, arguments);
  if (r) return r;
  var g = recNow('boardels', id);
  return frnOn(g) ? g : frnSecById(id);
};
/* a frame's notes are on the page too, so deleting the frame takes none of them */
var frnOwnKids0 = elmOwnKids;
elmOwnKids = function (id) {
  return frnById(id) || frnSecById(id) ? [] : frnOwnKids0.apply(this, arguments);
};

/* ---------- a frame's name ---------- */
function grpName(g) {
  if (!g) return '';
  if (g.label) return g.label;
  var first = frnMembers(g)
    .map(partRec)
    .find(function (r) {
      return r && (r.text || r.name);
    });
  return 'Untitled' + (first ? ' \u00b7 ' + trunc(String(first.text || first.name).split('\n')[0], 40) : '');
}
/* how many notes a frame holds, for search and lists */
function frnHolds(g) {
  return frnOn(g) ? ctnIn(g.id).length : 0;
}

/* search finds a frame as a note, and says what it holds */
var frnSearch0 = sqRecords;
sqRecords = function () {
  return frnSearch0.apply(this, arguments).map(function (r) {
    var c = r.kind === 'container' && frnSecById(r.id);
    if (c)
      return Object.assign({}, r, {
        kind: 'note',
        label: (c.name || 'Untitled') + ' \u00b7 holds ' + ctnIn(c.id).length,
      });
    var g = r.kind === 'group' && frnById(r.id);
    if (!frnOn(g)) return r;
    var n = frnHolds(g);
    return Object.assign({}, r, {
      kind: 'note',
      label: grpName(g) + ' \u00b7 holds ' + n,
    });
  });
};

/* drawing a frame asks for no name in a switched workspace: it is a note from the start */
var frnSel0 = groupSel;
groupSel = function () {
  if (!ctnOn(T.id)) return frnSel0.apply(this, arguments);
  var form = openForm;
  openForm = function (title, fields, yes, done) {
    openForm = form;
    return guard(function () {
      return done({ label: '' });
    })();
  };
  try {
    return frnSel0.apply(this, arguments);
  } finally {
    openForm = form;
  }
};

if (window.__calls && window.__store)
  window.__frn = {
    name: function (id) {
      return grpName(frnById(id));
    },
    del: function (id) {
      return gw.del('boardels', id, { by: 'you' });
    },
    search: function () {
      return sqRecords({ t1: 1 });
    },
    frame: function (ids) {
      S.multi = ids.slice();
      return groupSel({ cid: 'main' });
    },
  };
