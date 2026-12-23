/* ---------- a slide as shapes, for the PowerPoint file (spec/53). ----------
   The slide is drawn out of sight, as on the screen, and each thing on it is read off. That is its place, its words with
   their size and colour, its card and its table. Each becomes a box of its own in the file, so it can be moved there.
   Places are in the slide's own units, 1280 by 720. */
var PPT = { nodes: ['UL', 'OL', 'TABLE', 'FIGURE'] };
/* a colour of the page as six digits, and '' when nothing shows */
function pptHex(v) {
  v = v.trim();
  if (v[0] === '#')
    return (v.length === 4 ? v[1] + v[1] + v[2] + v[2] + v[3] + v[3] : v.slice(1)).toUpperCase();
  var n = (v.match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number);
  if (v.indexOf('color(srgb') === 0)
    n = n.map(function (x, i) {
      return i < 3 ? x * 255 : x;
    });
  if (n.length < 3 || n[3] === 0) return '';
  return n
    .slice(0, 3)
    .map(function (x) {
      return ('0' + Math.round(Math.min(255, Math.max(0, x))).toString(16)).slice(-2);
    })
    .join('')
    .toUpperCase();
}
/* The first letters named that an office computer has. The app's own ones are not on other computers. */
function pptFont(css) {
  var m = /Georgia|Verdana|Arial Black|monospace/.exec(css);
  return m ? (m[0] === 'monospace' ? 'Consolas' : m[0]) : 'Arial';
}
function pptRun(text, el, more) {
  var c = getComputedStyle(el);
  return Object.assign(
    {
      t: text,
      sz: parseFloat(c.fontSize) * 0.75,
      b: +c.fontWeight >= 600,
      i: c.fontStyle === 'italic',
      c: pptHex(c.color),
      f: pptFont(c.fontFamily),
    },
    more,
  );
}
function pptBlock(e) {
  return e.nodeType === 1 && !/^(inline|none|contents)/.test(getComputedStyle(e).display);
}
/* the paragraphs in a node: {runs, al, lh, before, bullet, num, lvl}; tables and pictures are read apart */
function pptParas(node, out, lvl) {
  var line = null,
    c = getComputedStyle(node),
    pre = c.whiteSpace.indexOf('pre') === 0,
    mark =
      c.display === 'list-item' && c.listStyleType !== 'none'
        ? node.parentNode.nodeName === 'OL'
          ? { num: node.value || [].indexOf.call(node.parentNode.children, node) + 1 }
          : { bullet: true }
        : {},
    open = function (e) {
      var s0 = getComputedStyle(e);
      line = Object.assign(
        {
          runs: [],
          al: s0.textAlign === 'center' ? 'ctr' : 'l',
          lh: parseFloat(s0.lineHeight) / parseFloat(s0.fontSize) || 1.3,
          before: 0,
          lvl: lvl,
        },
        mark,
      );
      mark = {};
      out.push(line);
    },
    walk = function (e, href) {
      [].forEach.call(e.childNodes, function (k) {
        if (k.nodeType === 3) {
          var t = pre ? k.data : k.data.replace(/\s+/g, ' ');
          if (!t.trim() && !(line && t && line.runs.length)) return;
          if (!line) open(e);
          line.runs.push(pptRun(t, e, href ? { href: href } : null));
        } else if (k.nodeType !== 1 || k.namespaceURI === NS || PPT.nodes.slice(2).indexOf(k.nodeName) >= 0) return;
        else if (k.nodeName === 'BR') {
          if (line) line.runs.push(pptRun('\n', e));
        } else if (pptBlock(k)) {
          if (Object.keys(mark).length && k.nodeName !== 'UL' && k.nodeName !== 'OL') {
            /* the first paragraph of a list point carries its mark */
            var n = out.length;
            pptParas(k, out, lvl);
            if (out[n]) Object.assign(out[n], mark);
            mark = {};
          } else pptParas(k, out, lvl + (k.nodeName === 'LI' && e.closest('li') ? 1 : 0));
          line = null;
        } else {
          /* a link in a note keeps its address aside (77), so a press on it can ask first */
          var to = k.getAttribute('data-href') || k.getAttribute('href') || '';
          walk(k, /^https?:\/\//.test(to) ? to : href);
        }
      });
    };
  walk(node, '');
  return out;
}
/* the room above each paragraph after the first, as it is on the screen */
function pptText(node) {
  var paras = pptParas(node, [], 0).filter(function (p) {
    p.runs = p.runs.filter(function (r) {
      return r.t;
    });
    return p.runs.length;
  });
  paras.forEach(function (p, i) {
    var a = p.runs[0],
      z = p.runs[p.runs.length - 1];
    if (a.t !== '\n') a.t = a.t.replace(/^ /, '');
    if (z.t !== '\n') z.t = z.t.replace(/ $/, '');
    if (i) p.before = Math.round(a.sz * 0.3);
  });
  return paras;
}
function pptTable(face, t) {
  var rows = [].slice.call(t.querySelectorAll('tr')),
    r0 = rows[0];
  return Object.assign(sptRect(face, t), {
    kind: 'table',
    line: pptHex(getComputedStyle(r0.children[0]).borderBottomColor),
    cols: [].map.call(r0.children, function (c) {
      return sptRect(face, c).w;
    }),
    rows: rows.map(function (r) {
      return {
        h: sptRect(face, r).h,
        cells: [].map.call(r.children, function (c) {
          return pptText(c);
        }),
      };
    }),
  });
}
/* one thing, or one part of it, as its shapes: its card with its words, then its tables */
function pptUnit(face, node, words) {
  var c = getComputedStyle(node),
    r = sptRect(face, node),
    fill = pptHex(c.backgroundColor),
    paras = words ? pptText(node) : [],
    out = [];
  if (fill || paras.length)
    out.push(
      Object.assign(r, {
        kind: 'text',
        fill: fill,
        round: parseFloat(c.borderTopLeftRadius) || 0,
        pad: [parseFloat(c.paddingLeft), parseFloat(c.paddingTop), parseFloat(c.paddingRight), parseFloat(c.paddingBottom)],
        paras: paras,
      }),
    );
  if (words)
    (node.nodeName === 'TABLE' ? [node] : [].slice.call(node.querySelectorAll('table'))).forEach(function (t) {
      out.push(pptTable(face, t));
    });
  return out;
}
/* a picture where it is; `cut` when it fills its box and is cut to it */
function pptPic(face, node, pic) {
  var r = sptRect(face, node);
  return Object.assign(r, { kind: 'pic', pic: pic, cut: (node.getAttribute('preserveAspectRatio') || '').indexOf('slice') > 0 });
}
function pptLinks(face) {
  var drawn = [].filter.call(face.querySelectorAll('.sld-links>g'), function (g) {
    return g.sllAt;
  });
  return drawn.map(function (g) {
    var t = g.querySelector('text');
    return Object.assign({ kind: 'link', ends: g.sllEnds }, g.sllAt, {
      c: pptHex(getComputedStyle(g.querySelector('.ln')).stroke),
      say: t && Object.assign(sptRect(face, t), { run: pptRun(t.textContent, t, { c: pptHex(getComputedStyle(t).fill) }) }),
    });
  });
}
/* Everything on one slide, from the back to the front. Each shape knows its thing and part, for its motion. */
function pptShapes(face, sl, pics, marks) {
  var out = [],
    seen = {},
    front = [],
    hold = function (list, box, part) {
      list.forEach(function (s0) {
        s0.box = box;
        s0.part = part || null;
        s0.key = shwKey(box, part);
        (box.node.classList.contains('sld-free') || (part && part.node.classList.contains('sld-free')) ? front : out).push(s0);
      });
    };
  face.sptBoxes.forEach(function (box) {
    if (box.on === 'pic') return;
    var parts = box.parts,
      said = [];
    if (parts.length) {
      /* a card with several parts: the card, then each part on it */
      hold(pptUnit(face, box.node, false), box);
      parts.forEach(function (p) {
        var list = pptUnit(face, p.node, p.node.nodeName !== 'FIGURE');
        said = said.concat(list);
        hold(list, box, p);
      });
    } else hold((said = pptUnit(face, box.node, true)), box);
    /* the mark of its source goes after its first words, as in the other files */
    var first = said.find(function (x) {
      return x.kind === 'text' && x.paras.length;
    });
    if (box.on !== 'el' || !marks[box.id] || seen[box.id] || !first) return;
    seen[box.id] = 1;
    var runs = first.paras[first.paras.length - 1].runs;
    runs.push(Object.assign({}, runs[runs.length - 1], { t: ocFnPlain(marks[box.id]) }));
  });
  /* a page with nothing on it yet: its title, and the line that says so */
  if (!face.sptBoxes.length)
    out = pptUnit(face, face.querySelector(':scope>h3'), true).concat(pptUnit(face, face.querySelector('.empty'), true));
  var back = [];
  pics.forEach(function (p, i) {
    var node = face.querySelector('[data-k="' + i + '"]');
    if (!node) return;
    var s0 = pptPic(face, node, p),
      box = face.sptBoxes.find(function (b) {
        return b.node.contains(node);
      });
    s0.box = box;
    s0.part = null;
    box.parts.forEach(function (q) {
      if (q.node.contains(node)) s0.part = q;
    });
    s0.key = 'pic ' + box.id + ' ' + i;
    /* one that fills a side or the slide lies behind the words */
    (node.closest('.sld-free') ? front : s0.cut ? back : out).push(s0);
  });
  var panel =
    face.classList.contains('lay-full') &&
    getComputedStyle(face, '::before'),
    trail = pptUnit(face, face.querySelector('.sld-trail'), true);
  if (panel)
    back.push({
      kind: 'text',
      x: parseFloat(panel.left),
      y: parseFloat(panel.top),
      w: parseFloat(panel.width),
      h: parseFloat(panel.height),
      fill: pptHex(panel.backgroundColor),
      round: 18,
      pad: [0, 0, 0, 0],
      paras: [],
    });
  /* the title comes first, as that is what a screen reader says first */
  return back.concat(pptLinks(face), out.slice(0, 1), trail, out.slice(1), front);
}
/* each slide of the deck as {theme, bg, shapes, steps}; the pictures get their files later (50ga) */
function pptDeck(deck, lines, marks) {
  sldMeasure('wide', function () {
    deck.slides.forEach(function (sl, i) {
      var pics = lines[i].pics;
      pics.forEach(function (p, k) {
        p.of.setAttribute('data-k', k);
      });
      var face = slideFace(sl, deck.set);
      SLD.probe.replaceWith(face);
      SLD.probe = face;
      if (face.sllDraw) face.sllDraw();
      var shapes = pptShapes(face, sl, pics, marks);
      lines[i].face = {
        theme: sl.theme || 'plain',
        go: motGoes(sl.pg.id) !== 'cut' ? motGoes(sl.pg.id) : motGoes(SLD.root),
        bg: pptHex(getComputedStyle(face).backgroundColor),
        accent: pptHex(getComputedStyle(face).getPropertyValue('--sa')),
        ink: pptHex(getComputedStyle(face).color),
        shapes: shapes,
        steps: motSteps(motList(face, sl)).map(function (step) {
          return step.map(function (e) {
            return { box: e.box, part: e.part, fx: e.fx, st: e.st };
          });
        }),
      };
      pics.forEach(function (p) {
        p.of.removeAttribute('data-k');
      });
    });
  });
  return lines;
}
