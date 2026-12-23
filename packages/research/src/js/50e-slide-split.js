/* ---------- a page cut into slides that fit the screen (spec/53) ----------
   The page's reading order (50c) flows onto slides of one fixed size. A slide starts at each section. It fills until
   the next piece no longer fits, so text never shrinks and nothing is lost below the edge. A group, a note or an item
   that fits on one slide stays whole. A long table goes on with its header repeated. The fit is measured on a hidden
   slide drawn with the same styles, so what is measured is what is shown.
   A person's own cuts are layout records of the view "slides": cut 'start' or 'join', off, and title. */
var SLD = { sizes: { wide: [1280, 720], phone: [390, 693] }, cache: {}, probe: null, tries: {}, may: null };
function sldSet(pid) {
  var r = viewRecipe('page:' + pid, 'slides');
  return {
    screen: SLD.sizes[r.screen] ? r.screen : uiPhone() ? 'phone' : 'wide',
    split: r.split === 'section' ? 'section' : 'fit',
  };
}
/* what is set for one element: Claude's suggestion while it is only a preview, else the page's own layout */
function sldLay(pid, id) {
  var t = SLD.tries[SLD.root];
  if (t && t.lay[id]) return t.lay[id];
  return layoutOf(pid, 'slides', id) || {};
}

/* ---------- pieces: the smallest things a cut goes between ---------- */
/* A piece has a node to draw. `of` names what it came from, so two pieces of one list or table join up again. */
function sldText(el, nodes) {
  return nodes.map(function (n, i) {
    /* a picture or a sketch inside the element (50i) */
    if (n.nodeName === 'FIGURE') return sldPic(el, n.firstChild, n.textContent);
    return { id: el.id, of: el.id + ':' + i, node: n };
  });
}
/* a picture as a piece; `say` is what it is called where only words can go, in a file or for Claude */
function sldPic(el, pic, say) {
  sldShape(pic);
  return { id: el.id, of: el.id, pic: true, say: say, node: h('figure', null, pic) };
}
/* The styles size a picture by its shape. A slide is white in dark mode too, so its ink keeps its own colours. */
function sldShape(pic) {
  var box = (pic.getAttribute('viewBox') || '').split(' '),
    w = +box[2] || +pic.getAttribute('width') || 3,
    hh = +box[3] || +pic.getAttribute('height') || 2;
  pic.classList.remove('inksheet', 'inksmall');
  pic.style.setProperty('--ar', w / hh);
}
function sldEl(e) {
  if (isImg(e)) return sldText(e, [prtImage(e)]);
  var more = prtOf(e, { may: SLD.may });
  /* a picture of a part, inside a list of parts */
  more.forEach(function (n) {
    if (n.nodeName === 'FIGURE') return;
    n.querySelectorAll('.tk-partpic').forEach(function (f) {
      sldShape(f.firstChild);
    });
  });
  if (!e.kind) {
    var kids = [].slice.call(mdDom(String(e.text || '')).childNodes);
    return sldText(e, (kids.length || more.length ? kids : [h('p', { class: 'mute', text: noWords(e) })]).concat(more));
  }
  return sldText(
    e,
    [h('p', null, h('b', { text: nameCode(e) }), ' ', pill(e.status || 'not checked'))]
      .concat(e.definition ? h('p', { text: e.definition }) : [], more)
      .filter(Boolean),
  );
}
/* a table section, one piece for each row */
function sldRow(cid, e) {
  var cells = e.kind ? [nameCode(e), kindName(e.kind), pill(e.status || 'not checked')] : [noteText(e), 'Note', ''];
  var head = h(
    'thead',
    null,
    h(
      'tr',
      null,
      ['Name', 'Kind', 'Status'].map(function (t) {
        return h('th', { text: t });
      }),
    ),
  );
  var row = h(
    'tr',
    { 'data-id': e.id },
    cells.map(function (c) {
      return h('td', null, c);
    }),
  );
  return { id: e.id, of: cid + ':rows', node: h('table', null, head, h('tbody', null, row)) };
}
/* a page and its sub-pages as sections, each with its units: a group, or one element. A unit stays whole if it fits. */
function sldSections(root) {
  var out = [],
    seen = {};
  slidePages(root).forEach(function (x) {
    var pg = x.pg,
      secs = ordSections(pg),
      base = out.length;
    secs.forEach(function (c) {
      var own = secs.length === 1 && c.kind === 'board',
        S0 = { pg: pg, trail: own ? x.trail : x.trail.concat(pg.name), title: own ? pg.name : c.name, units: [] },
        one = function (e, g) {
          seen[e.id] = 1;
          return { id: e.id, g: g, pieces: sldEl(e) };
        };
      if (c.kind === 'board')
        ordCanvas(pg, c).blocks.forEach(function (b) {
          var els = b.els.map(function (e) {
            return one(e, b.g ? b.g.label || 'Group' : '');
          });
          S0.units = S0.units.concat(b.g ? [{ group: els }] : els);
        });
      else {
        var E = elemsOf(c);
        /* a Kanban of the workspace's own actions holds no elements: its actions are listed */
        if (c.kind === 'kanban' && !E.items.length && !E.notes.length)
          P.forEach(function (a) {
            var li = h('li', null, h('b', { text: a.stage || 'Backlog' }), ': ' + a.action);
            S0.units.push({ id: a.id, g: '', pieces: [{ id: a.id, of: c.id + ':acts', node: h('ul', null, li) }] });
          });
        E.items.concat(E.notes).forEach(function (e) {
          S0.units.push(c.kind === 'table' ? { id: e.id, g: '', pieces: [sldRow(c.id, e)], row: 1 } : one(e, ''));
        });
      }
      if (S0.units.length) out.push(S0);
    });
    if (out.length === base) out.push({ pg: pg, trail: x.trail, title: pg.name, units: [], bare: true });
  });
  /* the page of a note (spec/54) is read inside that note, so it has no slides of its own beside it */
  return out.filter(function (x) {
    return x.pg.id === root.id || !seen[x.pg.note];
  });
}
/* A piece too tall for a whole slide, in smaller ones. A list goes by its points, a table by its rows, a paragraph by
   its sentences. Null when it cannot be split. */
function sldSmaller(p) {
  var n = p.node,
    tag = n.nodeName,
    parts = [],
    make = function (kids, attrs) {
      var c = n.cloneNode(false);
      if (attrs) c.setAttribute('start', attrs);
      kids.forEach(function (k) {
        c.append(k);
      });
      return c;
    };
  if (tag === 'UL' || tag === 'OL') {
    var from = parseInt(n.getAttribute('start') || '1', 10);
    parts = [].slice.call(n.children).map(function (li, i) {
      return make([li.cloneNode(true)], tag === 'OL' ? from + i : null);
    });
  } else if (tag === 'TABLE') {
    parts = [].slice.call(n.querySelectorAll('tbody tr')).map(function (r) {
      return make([n.querySelector('thead').cloneNode(true), h('tbody', null, r.cloneNode(true))]);
    });
  } else if (tag === 'P') {
    var cur = [];
    [].slice.call(n.childNodes).forEach(function (k) {
      if (k.nodeType !== 3) return cur.push(k.cloneNode(true));
      sldSentences(k.textContent).forEach(function (t, i) {
        if (i) {
          parts.push(make(cur));
          cur = [];
        }
        if (t) cur.push(document.createTextNode(t));
      });
    });
    if (cur.length) parts.push(make(cur));
  }
  if (parts.length < 2) return null;
  return parts.map(function (x) {
    return { id: p.id, of: p.of, node: x };
  });
}
/* the sentences of a text; no lookbehind, which stops the app loading on an iPhone before iOS 16.4 */
function sldSentences(t) {
  return t.replace(/([.!?\u3002])\s+/g, '$1\n\n').split('\n\n');
}
/* puts a piece after the one before it: the same list, table or paragraph goes on, anything else is new */
function sldJoin(last, p) {
  var n = p.node.cloneNode(true);
  if (!last || last.of !== p.of) return false;
  var to = last.node;
  if (n.nodeName === 'TABLE')
    to.querySelector('tbody').append.apply(to.querySelector('tbody'), [].slice.call(n.querySelectorAll('tbody tr')));
  else {
    if (n.nodeName === 'P') to.append(' ');
    to.append.apply(to, [].slice.call(n.childNodes));
  }
  return true;
}

/* ---------- one slide ---------- */
/* its words in one column, and its pictures beside them on a wide screen */
function sldBody(sl, screen) {
  var text = h('div', { class: 'sld-text' }),
    pics = h('div', { class: 'sld-pics' }),
    group = '',
    last = null,
    box = null;
  sl.pieces.forEach(function (p) {
    if (p.g !== group && p.g) text.append(h('h4', { text: p.g }));
    if (p.g !== group) last = box = null;
    group = p.g;
    if (p.pic) {
      pics.append(h('div', { class: 'sld-el', 'data-id': p.id }, p.node.cloneNode(true)));
      return;
    }
    if (sldJoin(last, p)) return;
    var n = p.node.cloneNode(true);
    last = { of: p.of, node: n };
    if (n.nodeName === 'TABLE' && p.row) {
      text.append(n);
      box = null;
      return;
    }
    if (!box || box.getAttribute('data-id') !== p.id) {
      box = h('div', { class: 'sld-el', 'data-id': p.id });
      text.append(box);
    }
    box.append(n);
  });
  pics.style.setProperty('--n', Math.max(1, pics.children.length));
  var body = h('div', { class: 'sld-body' });
  if (text.children.length) body.append(text);
  if (pics.children.length) body.append(pics);
  if (text.children.length && pics.children.length) body.classList.add(screen === 'wide' ? 'two' : 'both');
  if (!sl.pieces.length) body.append(h('p', { class: 'empty', text: sl.empty || '' }));
  return body;
}
function sldFace(sl, screen) {
  return [
    h('div', { class: 'sld-trail', text: sl.trail.join(' \u203a ') }),
    h('h3', { text: sl.title + (sl.cont ? ' (continued)' : '') }),
    sldBody(sl, screen),
  ];
}
function sldFits(sl, screen) {
  var pics = sl.pieces.filter(function (p) {
    return p.pic;
  }).length;
  if (pics > (pics === sl.pieces.length ? 4 : 2)) return false;
  var P0 = SLD.probe;
  P0.replaceChildren.apply(P0, sldFace(sl, screen));
  var b = P0.querySelector('.sld-body');
  return b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1;
}
/* measuring needs a real, unseen slide in the page */
function sldMeasure(screen, fn) {
  var hold = h('div', { class: 'sld-probe', 'aria-hidden': 'true' });
  SLD.probe = h('div', { class: 'slide sld-' + screen });
  hold.append(SLD.probe);
  document.body.append(hold);
  try {
    return fn();
  } finally {
    hold.remove();
    SLD.probe = null;
  }
}

/* ---------- the split ---------- */
function sldDeck(root) {
  SLD.root = root.id;
  var set = sldSet(root.id),
    secs = sldSections(root),
    key = sldKey(root, secs, set),
    old = SLD.cache[root.id];
  if (old && old.key === key) return old.deck;
  var deck = sptNumber(sldCut(secs, set));
  deck.root = root.id;
  SLD.cache[root.id] = { key: key, deck: deck };
  return deck;
}
function sldCut(secs, set) {
  var deck = sldMeasure(set.screen, function () {
    return sldFlow(secs, set);
  });
  deck.set = set;
  return deck;
}
/* everything the split depends on, so an unchanged page is not measured again */
function sldKey(root, secs, set) {
  var out = [set.screen, set.split, SLD.tries[root.id] ? 'try' : '', document.fonts ? document.fonts.status : ''];
  secs.forEach(function (x) {
    out.push(x.pg.id, x.title, x.trail.join('/'));
    var add = function (u) {
      if (u.group) return u.group.forEach(add);
      var l = sldLay(x.pg.id, u.id);
      out.push(u.id, u.g, l.cut || '', l.off ? 'off' : '', l.title || '');
      u.pieces.forEach(function (p) {
        out.push(p.node.outerHTML);
      });
    };
    x.units.forEach(add);
  });
  return out.join('\u0001');
}
function sldFlow(secs, set) {
  var slides = [],
    off = [],
    cur = null,
    whole = set.split === 'section';
  /* why says what started it: a section, a cut of the person's own, a group kept whole, or a full slide */
  var fresh = function (x, why) {
      cur = { pg: x.pg, trail: x.trail, title: x.title, why: why, cont: why !== 'section', pieces: [] };
      slides.push(cur);
    },
    fits = function (pieces, alone) {
      return (
        whole || sldFits(Object.assign({}, cur, { pieces: alone ? pieces : cur.pieces.concat(pieces) }), set.screen)
      );
    },
    /* A heading goes with what follows it. So does the first line of a text or the first row of a table. */
    next = function (x, p) {
      var from = cur,
        n = from.pieces.length,
        first = function (q, i) {
          return /^H\d$/.test(q.node.nodeName) || (q.of === p.of && !(i && from.pieces[i - 1].of === p.of));
        };
      while (n > 0 && first(from.pieces[n - 1], n - 1)) n--;
      var goes = n ? from.pieces.splice(n) : [];
      fresh(x, 'full');
      cur.pieces = goes;
      /* two tall ones that do not fit together stay apart */
      if (goes.length && !fits([p]) && fits([p], true)) from.pieces = from.pieces.concat(goes.splice(0));
    },
    /* a piece at a time: what does not fit goes on the next slide, in smaller pieces when it fills more than one */
    flow = function (x, pieces) {
      pieces.forEach(function (p) {
        if (fits([p])) return void cur.pieces.push(p);
        var small = !fits([p], true) && sldSmaller(p);
        if (small)
          return flow(
            x,
            small.map(function (q) {
              return Object.assign({}, p, q);
            }),
          );
        if (cur.pieces.length) next(x, p);
        cur.pieces.push(p);
        if (!fits([], false)) cur.over = true;
      });
    },
    keep = function (x, pieces, lay) {
      if (lay.cut !== 'join' && cur.pieces.length && !fits(pieces) && fits(pieces, true)) fresh(x, 'kept');
    };
  secs.forEach(function (x) {
    var began = false,
      put = function (u) {
        var lay = sldLay(x.pg.id, u.id);
        if (lay.off) return void off.push({ pg: x.pg, id: u.id });
        if (!began && !(cur && lay.cut === 'join')) fresh(x, 'section');
        else if (began && lay.cut === 'start' && cur.pieces.length) fresh(x, 'own');
        began = true;
        if (!cur.pieces.length && lay.title) {
          cur.title = lay.title;
          cur.cont = false;
        }
        var pieces = u.pieces.map(function (p) {
          return Object.assign({ g: u.g, row: u.row, page: x.pg.id }, p);
        });
        keep(x, pieces, lay);
        flow(x, pieces);
      };
    x.units.forEach(function (u) {
      if (!u.group) return put(u);
      /* a group that fits on one slide is not cut */
      var all = [],
        first = sldLay(x.pg.id, u.group[0].id);
      u.group.forEach(function (e) {
        if (!sldLay(x.pg.id, e.id).off)
          all = all.concat(
            e.pieces.map(function (p) {
              return Object.assign({ g: e.g, page: x.pg.id }, p);
            }),
          );
      });
      if (began && all.length) keep(x, all, first);
      u.group.forEach(put);
    });
    if (x.bare) {
      fresh(x, 'section');
      cur.empty = ordSections(x.pg).length ? 'Nothing here yet.' : 'This page shows no sections.';
    }
  });
  if (!slides.length) {
    fresh(secs[0], 'section');
    cur.empty = 'Everything is left off the slides.';
  }
  return { slides: slides, off: off };
}
