/* ---------- things a person placed on a slide (spec/53) ----------
   The flow (50e) gives everything a place. A person can place a thing by hand. That is the title, an element, a group's
   name, a table, or one part of an element, such as a list point. The place is kept in the element's layout record of the view
   "slides", apart for wide and phone slides, in the slide's own units. Nothing else on the slide moves: what was placed
   leaves its gap, so the cuts stay as they are. The page and the canvas never change. */
var SPT = {
  live: {},
  chain: Promise.resolve(),
  most: 80,
  kinds: { head: 1, el: 1, pic: 1, group: 1, table: 1 },
  ems: { H4: 0.85, TABLE: 0.8, PRE: 0.75 },
};
/* a place names what it is for: s screen, on kind, n which slide of a long element, j which one of its pictures.
   One part of an element also has h, a mark made from its words, i its number and c how many there were. */
function sptCheck(o) {
  if (!('spots' in o)) return o;
  var bad = function (v, lo, hi) {
      return typeof v !== 'number' || !isFinite(v) || v < lo || v > hi;
    },
    wrong =
      !Array.isArray(o.spots) ||
      o.spots.length > SPT.most ||
      o.spots.some(function (q) {
        return (
          !q ||
          !Object.prototype.hasOwnProperty.call(SLD.sizes, q.s) ||
          !Object.prototype.hasOwnProperty.call(SPT.kinds, q.on) ||
          bad(q.n, 0, 9999) ||
          bad(q.j, 0, 9999) ||
          bad(q.x, -3000, 3000) ||
          bad(q.y, -3000, 3000) ||
          bad(q.w, 10, 3000) ||
          bad(q.k, 0.2, 8) ||
          ('h' in q && (typeof q.h !== 'string' || q.h.length > 12 || bad(q.i, 0, 9999) || bad(q.c, 0, 9999)))
        );
      });
  if (wrong) throw IntegrityError('A place on a slide must be numbers that fit a slide.');
  return o;
}
gw.schema('layouts', sptCheck);

/* ---------- reading ---------- */
/* what is stored for one element, or what was just done while it is being saved */
function sptSpots(pid, id) {
  var r = layoutOf(pid, 'slides', id),
    kept = (r && r.spots) || [],
    l = SPT.live[pid + '/' + id];
  if (!l) return kept;
  if (l.done && (now() - l.done > 1500 || JSON.stringify(kept) === JSON.stringify(l.spots))) {
    delete SPT.live[pid + '/' + id];
    return kept;
  }
  return l.spots;
}
/* a short mark of some words, so a part is known again after others are added before it, and no words are stored */
function sptMark(node) {
  var t = node.nodeName + (node.textContent || '').replace(/\s+/g, ' ').trim(),
    n = 5381;
  for (var i = 0; i < t.length; i++) n = ((n * 33) ^ t.charCodeAt(i)) >>> 0;
  return n.toString(36);
}
/* on how many slides before this one an element was already shown */
function sptNumber(deck) {
  var seen = {};
  deck.slides.forEach(function (sl) {
    var here = {};
    sl.nth = {};
    sl.pieces.forEach(function (p) {
      if (here[p.id]) return;
      here[p.id] = 1;
      sl.nth[p.id] = seen[p.id] || 0;
      seen[p.id] = sl.nth[p.id] + 1;
    });
  });
  return deck;
}
/* everything on a drawn slide that can be placed by itself */
function sptBoxes(face, sl) {
  if (!sl.pieces.length) return [];
  var out = [],
    count = {},
    page = {},
    add = function (node, on, id) {
      var key = on + '|' + id;
      count[key] = (count[key] || 0) + 1;
      out.push({ node: node, on: on, id: id, page: page[id], n: (sl.nth || {})[id] || 0, j: count[key] - 1 });
    };
  sl.pieces.forEach(function (p) {
    page[p.id] = p.page;
  });
  add(face.querySelector(':scope>h3'), 'head', sl.pieces[0].id);
  face.querySelectorAll('.sld-text>*').forEach(function (e) {
    if (e.nodeName === 'TABLE') return add(e, 'table', e.querySelector('tr[data-id]').getAttribute('data-id'));
    if (e.nodeName !== 'H4') return add(e, 'el', e.getAttribute('data-id'));
    var next = e.nextElementSibling,
      of = next && (next.matches('[data-id]') ? next : next.querySelector('[data-id]'));
    if (of) add(e, 'group', of.getAttribute('data-id'));
  });
  face.querySelectorAll('.sld-pics>[data-id]').forEach(function (e) {
    add(e, 'pic', e.getAttribute('data-id'));
  });
  return out;
}
/* the parts of an element: each list point, paragraph, heading, table or picture in it. One alone is the element. */
function sptParts(box) {
  if (box.on !== 'el') return [];
  var out = [];
  [].slice.call(box.node.children).forEach(function (e) {
    out = out.concat(e.nodeName === 'UL' || e.nodeName === 'OL' ? [].slice.call(e.children) : [e]);
  });
  if (out.length < 2) return [];
  return out.map(function (e, i) {
    return { node: e, i: i, c: out.length, h: sptMark(e) };
  });
}
function sptOf(q, box, screen) {
  return q.s === screen && q.on === box.on && q.n === box.n && q.j === box.j;
}
/* The place of a whole thing, or of one part. A part is known by its words. When they were changed it is known by its
   number, as long as no part was added or taken away. */
function sptFind(spots, box, screen, part, parts) {
  if (!part)
    return spots.find(function (q) {
      return !q.h && sptOf(q, box, screen);
    });
  var same = spots.filter(function (q) {
    return q.h === part.h && q.s === screen && q.on === box.on;
  });
  return (
    same.find(function (q) {
      return q.i === part.i;
    }) ||
    same.find(function (q) {
      return !parts.some(function (p) {
        return p.h === part.h && p.i < part.i;
      });
    }) ||
    spots.find(function (q) {
      return (
        q.h &&
        q.i === part.i &&
        q.c === part.c &&
        sptOf(q, box, screen) &&
        !parts.some(function (p) {
          return p.h === q.h;
        })
      );
    })
  );
}

/* ---------- drawing ---------- */
/* the size of the letters before a person changed it, as the styles set it */
function sptEm(node) {
  if (/^H\d$/.test(node.nodeName) && node.nodeName !== 'H4') return node.parentNode.matches('.slide') ? +node.parentNode.getAttribute('data-em') || 1.75 : 1.1;
  return SPT.ems[node.nodeName] || 1;
}
/* Puts a thing at its place. A hidden copy keeps its gap. (ox, oy) is where the box it sits in was placed. */
function sptPut(node, q, ox, oy) {
  if (!node.classList.contains('sld-free')) {
    var gap = node.cloneNode(true),
      n = node.nodeName === 'LI' && node.parentNode.nodeName === 'OL' && [].indexOf.call(node.parentNode.children, node);
    [gap].concat([].slice.call(gap.querySelectorAll('*'))).forEach(function (e) {
      ['data-id', 'data-mv', 'data-spot', 'tabindex', 'id'].forEach(function (a) {
        e.removeAttribute(a);
      });
    });
    gap.classList.remove('on', 'half', 'sld-part');
    gap.classList.add('sld-gap');
    gap.setAttribute('aria-hidden', 'true');
    if (n !== false) node.value = (parseInt(node.parentNode.getAttribute('start') || '1', 10) || 1) + n;
    node.setAttribute('data-em', sptEm(node));
    node.before(gap);
    node.classList.add('sld-free');
  }
  node.style.left = q.x - (ox || 0) + 'px';
  node.style.top = q.y - (oy || 0) + 'px';
  node.style.width = q.w + 'px';
  if (q.k !== 1) node.style.fontSize = q.k * node.getAttribute('data-em') + 'em';
  else node.style.fontSize = '';
}
/* one thing and its parts, at the places in the list */
function sptLay(box, spots, screen) {
  var whole = sptFind(spots, box, screen);
  if (whole) sptPut(box.node, whole);
  box.parts.forEach(function (p) {
    var q = sptFind(spots, box, screen, p, box.parts);
    if (q) sptPut(p.node, q, whole ? whole.x : 0, whole ? whole.y : 0);
  });
}
/* a drawn slide with what a person placed. It keeps the list of its things, read before any gap is put in. */
function sptApply(face, sl, screen) {
  face.sptBoxes = sptBoxes(face, sl);
  face.sptScreen = screen;
  face.sptBoxes.forEach(function (box) {
    box.parts = sptParts(box);
    var spots = sl.fresh ? [] : sptSpots(box.page, box.id);
    if (spots.length) sptLay(box, spots, screen);
  });
  return face;
}

/* ---------- saving ---------- */
/* shows it at once, then saves it as one change with Undo */
function sptSave(pid, id, spots, msg) {
  var key = pid + '/' + id,
    mine = (SPT.live[key] = { spots: spots });
  render();
  SPT.chain = SPT.chain.then(function () {
    if (SPT.live[key] !== mine) return;
    return elRun(
      function () {
        return slidePutOps(pid, id, { spots: spots });
      },
      msg,
      msg + '.',
    )
      .then(function () {
        mine.done = now();
      })
      .catch(function (e) {
        if (SPT.live[key] === mine) delete SPT.live[key];
        handleErr(e);
      })
      .then(render);
  });
  return SPT.chain;
}
/* everything on one slide goes back to where the flow puts it, in one change */
function sptClear(sl, screen) {
  var ops = [];
  sptPlaced(sl, screen, sptSpots).forEach(function (x) {
    ops = ops.concat(slidePutOps(x.page, x.id, { spots: x.left }));
    delete SPT.live[x.page + '/' + x.id];
  });
  return elRun(
    function () {
      return ops;
    },
    'Back to the layout',
    'Everything on this slide is back in the layout.',
  )
    .then(render)
    .catch(handleErr);
}
/* the elements of a slide with something set on it, such as a place, and what stays when that is cleared */
function sptPlaced(sl, screen, read) {
  var seen = {},
    out = [];
  sl.pieces.forEach(function (p) {
    if (seen[p.id]) return;
    seen[p.id] = 1;
    var all = read(p.page, p.id),
      left = all.filter(function (q) {
        return q.s !== screen || q.n !== sl.nth[p.id];
      });
    if (left.length < all.length) out.push({ page: p.page, id: p.id, left: left });
  });
  return out;
}
