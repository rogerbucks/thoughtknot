/* ---------- layouts of a slide (spec/53) ----------
   A layout puts what is already on a slide in another arrangement. It never changes the words, nor where the cuts are.
   Only layouts that fit are offered: each is tried on the hidden slide (50e), with the largest letters that fit.
   The choice is kept in the layout record of the slide's first element, apart for wide and phone slides:
   lays: [{s: screen, n: which slide of a long element, k: the layout}]. */
var SLL = {
  names: {
    flip: 'Picture first',
    full: 'Full picture',
    cover: 'Cover',
    number: 'Big number',
    cards: 'Cards',
    steps: 'Steps down',
    ring: 'Circle',
    map: 'Map',
    words: 'Large words',
  },
  zooms: [1.8, 1.6, 1.4, 1.25, 1.1, 1, 0.9, 0.8],
  most: 40,
  /* the row and the column of each thing in a circle, going round from the top */
  rings: {
    3: ['1/2', '2/3', '2/1'],
    4: ['1/2', '2/3', '3/2', '2/1'],
    5: ['1/2', '2/3', '3/3', '3/1', '2/1'],
    6: ['1/2', '2/3', '3/3', '4/2', '3/1', '2/1'],
  },
};
function sllCheck(o) {
  if (!('lays' in o)) return o;
  var wrong =
    !Array.isArray(o.lays) ||
    o.lays.length > SLL.most ||
    o.lays.some(function (q) {
      return (
        !q ||
        !Object.prototype.hasOwnProperty.call(SLD.sizes, q.s) ||
        !Object.prototype.hasOwnProperty.call(SLL.names, q.k) ||
        typeof q.n !== 'number' ||
        !(q.n >= 0 && q.n < 9999)
      );
    });
  if (wrong) throw IntegrityError('A layout of a slide must be one the app knows.');
  return o;
}
gw.schema('layouts', sllCheck);
function sllKept(sl) {
  var p = sl.pieces[0],
    r = p && layoutOf(p.page, 'slides', p.id);
  return (r && r.lays) || [];
}

/* ---------- what a slide is made of ---------- */
/* The things a layout spreads out. They are the slide's elements, or the points of its one list. */
function sllCells(face) {
  var text = face.querySelector('.sld-text'),
    kids = text ? [].slice.call(text.children) : [],
    els = kids.filter(function (e) {
      return e.matches('.sld-el');
    });
  if (els.length > 1) return { box: text, cells: els, heads: kids.length - els.length };
  var lists =
    els.length === 1 && kids.length === 1
      ? [].slice.call(els[0].children).filter(function (e) {
          return e.nodeName === 'UL' || e.nodeName === 'OL';
        })
      : [];
  if (lists.length === 1) return { box: lists[0], cells: [].slice.call(lists[0].children), heads: 0, list: true };
  return { box: text, cells: els, heads: kids.length - els.length };
}
/* the text that opens with a number, such as "412 people came"; a year alone is no such number */
var SLL_NUM = /^\s*([^\w\s]?\d[\d.,]*\s?(?:%|\u2030|[kKmM]\b|bn\b)?)(?=\s|$)/;
function sllNumber(node) {
  var walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT),
    t = walk.nextNode();
  while (t && !t.data.trim()) t = walk.nextNode();
  var m = t && node.textContent.trim().length <= 120 && SLL_NUM.exec(t.data);
  return m && !/^(19|20)\d\d$/.test(m[1].trim()) ? { text: t, from: m[0].length - m[1].length, len: m[1].length } : null;
}
/* the places of a map: the rows and columns things have on the canvas */
function sllGrid(sl, cells) {
  var c = sl.cid && cById(sl.cid),
    ctx = c && elemsOf(c).ctx,
    boxes = cells.map(function (e) {
      return ctx && boxOf(e.getAttribute('data-id'), ctx);
    });
  if (!boxes.every(Boolean)) return null;
  var lines = function (at, len) {
      var mid = function (b) {
          return b[at] + b[len] / 2;
        },
        order = boxes.slice().sort(function (a, b) {
          return mid(a) - mid(b);
        }),
        line = 0,
        out = [];
      order.forEach(function (b, i) {
        if (i && mid(b) - mid(order[i - 1]) > Math.min(b[len], order[i - 1][len]) * 0.6) line++;
        out[boxes.indexOf(b)] = line + 1;
      });
      return out;
    },
    col = lines('x', 'w'),
    row = lines('y', 'h'),
    seen = {},
    places = boxes.map(function (b, i) {
      return row[i] + '/' + col[i];
    });
  if (Math.max.apply(null, col) > 4 || Math.max.apply(null, row) > 5) return null;
  /* two things in one place would lie on each other */
  var twice = places.some(function (p) {
    if (seen[p]) return true;
    seen[p] = 1;
    return false;
  });
  return twice ? null : { places: places, cols: Math.max.apply(null, col) };
}
function sllIds(cells) {
  return cells.map(function (e) {
    return e.getAttribute('data-id');
  });
}
/* the links between the things on this slide */
function sllLinks(ids) {
  var on = {};
  ids.forEach(function (id) {
    on[id] = 1;
  });
  return R.concat(
    EL.filter(function (e) {
      return e.type === 'link';
    }),
  ).filter(function (l) {
    return l.from !== l.to && on[l.from] && on[l.to];
  });
}

/* ---------- drawing ---------- */
/* Can this layout be tried on what is there? It answers with what the drawing needs, or null. */
function sllPlan(face, sl, screen, k) {
  var pics = face.querySelectorAll('.sld-pics>.sld-el').length,
    c = sllCells(face),
    n = c.cells.length,
    wide = screen === 'wide',
    plan = { box: c.box, cells: c.cells, heads: c.heads, list: c.list };
  if (k === 'flip') return pics && pics < 3 && c.box ? plan : null;
  if (k === 'full') return pics === 1 && c.box ? plan : null;
  if (k === 'cover') return pics < 2 && c.box && !c.heads && c.box.textContent.length <= 220 ? plan : null;
  if (k === 'words') return !pics && c.box ? plan : null;
  if (k === 'number') {
    plan.hero = c.cells.find(sllNumber);
    return plan.hero && n < 6 && !c.heads ? plan : null;
  }
  if (k === 'cards') return n > 1 && n < 7 && pics < 3 ? plan : null;
  if (pics || c.heads > 1 || (c.heads && c.box.firstElementChild.nodeName !== 'H4')) return null;
  if (k === 'steps') return n > 1 && n < 6 ? plan : null;
  if (!wide) return null;
  if (k === 'ring') {
    plan.places = SLL.rings[n];
    plan.cols = 3;
    return plan.places ? plan : null;
  }
  if (c.list || n < 2 || !sllLinks(sllIds(c.cells)).length) return null;
  var g = sllGrid(sl, c.cells);
  return g && Object.assign(plan, g);
}
/* puts a drawn slide in its layout; false when what is there does not suit it */
function sllDress(face, sl, screen, look) {
  var k = look.k,
    p = sllPlan(face, sl, screen, k),
    n = p && p.cells.length;
  if (!p) return false;
  face.classList.add('lay-' + k);
  face.style.setProperty('--z', look.z);
  if (k === 'cover' || k === 'full' || k === 'flip')
    face.querySelectorAll('.sld-pics figure>svg:not(.tk-sk)').forEach(function (e) {
      e.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    });
  if (k === 'cover') face.setAttribute('data-em', screen === 'wide' ? '2.5' : '1.9');
  if (/^(flip|full|cover|words)$/.test(k)) return true;
  p.box.classList.add('sld-cells');
  p.box.style.setProperty('--c', k === 'cards' ? (n === 4 && screen === 'wide' ? 4 : Math.min(3, n)) : p.cols || n);
  p.cells.forEach(function (e, i) {
    e.classList.add('sld-cell');
    if (k === 'steps') e.style.setProperty('--in', i / (n - 1));
    if (p.places) {
      var at = p.places[i].split('/');
      e.style.gridArea = +at[0] + (p.heads ? 1 : 0) + '/' + at[1];
    }
  });
  if (k === 'number') {
    var f = sllNumber(p.hero),
      num = f.text.splitText(f.from);
    num.splitText(f.len);
    p.hero.classList.add('sld-hero');
    num.replaceWith(h('span', { class: 'sld-num', text: num.data }));
    if (n === 1) p.box.classList.add('one');
  }
  if ((k === 'map' || k === 'ring') && !p.list) sllLines(face, sllLinks(sllIds(p.cells)));
  return true;
}
/* The links, drawn between the things as they lie now. They are drawn again when one is moved. */
function sllLines(face, links) {
  if (!links.length) return;
  var svg = s('svg', { class: 'sld-links', viewBox: '0 0 ' + SLD.sizes.wide.join(' '), 'aria-hidden': 'true' });
  face.prepend(svg);
  face.sllDraw = function () {
    svg.replaceChildren();
    var size = [face.offsetWidth, face.offsetHeight],
      at = {};
    svg.setAttribute('viewBox', '0 0 ' + size.join(' '));
    face.querySelectorAll('.sld-cell[data-id]').forEach(function (e) {
      at[e.getAttribute('data-id')] = sptRect(face, e);
    });
    links.forEach(function (l) {
      if (!at[l.from] || !at[l.to]) return;
      var g = sllLine(at[l.from], at[l.to], relLabel(l), linkHeads(l));
      g.sllEnds = [l.from, l.to];
      svg.append(g);
    });
    sllShown(face);
  };
}
/* A link shows once both its ends do. With a delay it draws itself from one to the other. */
function sllShown(face, delay) {
  face.querySelectorAll('.sld-links>g').forEach(function (g) {
    var on = g.sllEnds.every(function (id) {
        return !face.querySelector('.sld-cell.sld-wait[data-id="' + CSS.escape(id) + '"]');
      }),
      came = on && g.classList.contains('sld-wait');
    g.classList.toggle('sld-wait', !on);
    if (!came || delay === undefined || motionStill()) return;
    [].forEach.call(g.children, function (e) {
      var line = e.matches('.ln');
      if (line) e.setAttribute('pathLength', '1');
      e.animate(
        line
          ? [
              { strokeDasharray: '1 1', strokeDashoffset: 1 },
              { strokeDasharray: '1 1', strokeDashoffset: 0 },
            ]
          : MOT_KEYS.fade,
        { duration: line ? 500 : 250, delay: delay + (line ? 0 : 400), fill: 'backwards' },
      );
    });
  });
}
function sllLine(a, b, label, on) {
  var x1 = a.x + a.w / 2,
    y1 = a.y + a.h / 2,
    dx = b.x + b.w / 2 - x1,
    dy = b.y + b.h / 2 - y1,
    len = Math.hypot(dx, dy) || 1,
    ux = dx / len,
    uy = dy / len,
    /* how far it runs under a thing before it leaves its edge */
    cut = function (r, pad) {
      return Math.min((r.w / 2 + pad) / Math.max(1e-6, Math.abs(ux)), (r.h / 2 + pad) / Math.max(1e-6, Math.abs(uy)));
    },
    from = cut(a, on.from ? 18 : 4),
    to = len - cut(b, on.to ? 18 : 4),
    g = s('g', {});
  if (to <= from) return g;
  var p = function (d) {
      return [x1 + ux * d, y1 + uy * d];
    },
    head = function (d, way) {
      var q = p(d);
      return s('path', {
        d:
          'M' +
          [q[0] + ux * 16 * way, q[1] + uy * 16 * way] +
          'L' +
          [q[0] - uy * 9, q[1] + ux * 9] +
          'L' +
          [q[0] + uy * 9, q[1] - ux * 9] +
          'z',
      });
    },
    mid = p((from + to) / 2),
    steep = Math.abs(dy) > Math.abs(dx);
  /* where it is, heads and all, for the PowerPoint file (50t) */
  g.sllAt = { a: p(from - (on.from ? 16 : 0)), b: p(to + (on.to ? 16 : 0)), from: on.from, to: on.to };
  g.append(s('path', { class: 'ln', d: 'M' + p(from) + 'L' + p(to) }));
  if (on.to) g.append(head(to, 1));
  if (on.from) g.append(head(from, -1));
  if (label)
    g.append(
      s('text', {
        x: mid[0] + (steep ? 14 : 0),
        y: mid[1] + (steep ? 6 : -12),
        'text-anchor': steep ? 'start' : 'middle',
      }, label),
    );
  return g;
}
