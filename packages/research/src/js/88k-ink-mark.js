/* A highlighter over a note marks the words it covers, not the whole note (spec/14). The mark is part of the note's
   words, ==like this==, so it moves with them, and Obsidian shows it too. mkc is the colour of a note's marks. When
   they differ, mkl lists each one's words and colour: [{t, c}]. */

/* ---------- the words on a note ---------- */
/* the lines a note shows, each with its place on the canvas */
function markLines(g) {
  return [].filter
    .call(g.children, function (t) {
      return t.tagName === 'text' && !t.classList.contains('code') && +t.getAttribute('font-size') === 13;
    })
    .map(function (t) {
      return { el: t, text: t.textContent, x: +t.getAttribute('x'), y: +t.getAttribute('y') };
    });
}
function markBare(t) {
  return t.replace(/\s+/g, '');
}
/* The letters of a note as its words are stored, without spaces, and which of them the page shows where. What a line
   adds of its own, such as a bullet, matches no letter. Null when the page shows other words, as a translation does. */
function markMap(md, lines) {
  var dom = mdDom(md),
    walk = document.createTreeWalker(dom, 4),
    nodes = [],
    at = [],
    marks = [],
    n;
  while ((n = walk.nextNode())) {
    var in_ = n.parentNode.closest('mark');
    if (in_ && marks.indexOf(in_) < 0) marks.push(in_);
    nodes.push({ n: n, from: at.length });
    for (var i = 0; i < n.nodeValue.length; i++)
      if (/\S/.test(n.nodeValue[i]))
        at.push({ ch: n.nodeValue[i], node: nodes.length - 1, i: i, m: marks.indexOf(in_) });
  }
  var k = 0,
    cut = false;
  lines.forEach(function (l) {
    l.at = [].map.call(l.text, function (ch) {
      if (!/\S/.test(ch)) return -1;
      if (k < at.length && at[k].ch === ch) return k++;
      cut = cut || k < at.length;
      return -1;
    });
  });
  var seen = markBare(
    lines
      .map(function (l) {
        return l.text;
      })
      .join(''),
  ).length;
  /* nearly every letter shown has to be one of the note's own */
  return at.length && k >= 0.8 * seen
    ? {
        dom: dom,
        nodes: nodes,
        at: at,
        marks: marks.map(function (m) {
          return m.textContent;
        }),
      }
    : null;
}
/* the colour of each mark of a note: that of the same words, else of the mark at the same place, else the note's one */
function markHues(rec, texts) {
  var list = Array.isArray(rec.mkl) ? rec.mkl : [],
    used = {};
  return texts.map(function (t, i) {
    var k = list.findIndex(function (x, j) {
      return x && x.t === t && !used[j];
    });
    if (k >= 0) used[k] = 1;
    else if (list.length === texts.length) k = i;
    return uiHex((list[k] || {}).c) || uiHex(rec.mkc) || UI_COLS.hl.quick[0];
  });
}
/* the letters under highlighter strokes, each with its colour: whole words, with at least half their width covered */
function markUnder(b, lines, strokes) {
  var got = {};
  lines.forEach(function (l) {
    var re = /\S+/g,
      m;
    while ((m = re.exec(l.text))) {
      var x0 = b.x + l.x + textW(l.text.slice(0, m.index), 13),
        w = textW(m[0], 13),
        mid = b.y + l.y - 5,
        over = strokes.find(function (e) {
          var half = inkWide(e) / 2,
            spots = inkSpots(inkGeo(e).ps).filter(function (p) {
              return Math.abs(p.y - mid) <= Math.max(8, half);
            });
          if (!spots.length) return false;
          var s0 = inkBox(spots);
          return Math.min(x0 + w, s0.x + s0.w + half) - Math.max(x0, s0.x - half) >= w / 2;
        });
      if (over)
        l.at.slice(m.index, m.index + m[0].length).forEach(function (k) {
          if (k >= 0) got[k] = markInk(over);
        });
    }
  });
  return got;
}
function markInk(e) {
  return uiHex(inkCol(e)) || UI_COLS.hl.quick[0];
}
/* The fields of a note whose letters get these colours, or lose their mark where the colour is ''. Null when that
   would change what the note says, or changes nothing. */
function markFields(rec, map, got) {
  if (!map || !Object.keys(got).length) return null;
  var was = map.dom.textContent,
    hues = markHues(rec, map.marks),
    list = [],
    runs = {},
    run = null;
  map.at.forEach(function (a, k) {
    var c = k in got ? got[k] : a.m < 0 ? '' : hues[a.m],
      x = map.nodes[a.node];
    if (run && (run.node !== a.node || run.c !== c)) run = null;
    /* code shows its letters as they are, so it takes no mark */
    if (!c || x.n.parentNode.closest('code,pre')) return;
    if (run) run.to = a.i + 1;
    else {
      run = { node: a.node, from: a.i, to: a.i + 1, c: c };
      (runs[a.node] = runs[a.node] || []).push(run);
      list.push(run);
    }
  });
  list.forEach(function (r) {
    r.t = map.nodes[r.node].n.nodeValue.slice(r.from, r.to);
  });
  map.dom.querySelectorAll('mark').forEach(function (m) {
    m.replaceWith.apply(m, [].slice.call(m.childNodes));
  });
  map.nodes.forEach(function (x, i) {
    if (!runs[i]) return;
    var t = x.n.nodeValue,
      f = document.createDocumentFragment(),
      k = 0;
    runs[i].forEach(function (r) {
      f.append(t.slice(k, r.from), mdEl('mark', [r.t]));
      k = r.to;
    });
    f.append(t.slice(k));
    x.n.replaceWith(f);
  });
  var md = domMd(map.dom).trim(),
    many = list.some(function (r) {
      return r.c !== list[0].c;
    }),
    out = { text: md };
  if (mdDom(md).textContent !== was) return null;
  if (list.length) out.mkc = list[list.length - 1].c;
  if (many || rec.mkl)
    out.mkl = many
      ? list.map(function (r) {
          return { t: r.t, c: r.c };
        })
      : [];
  return Object.keys(out).some(function (k) {
    return JSON.stringify(out[k]) !== JSON.stringify(rec[k]);
  })
    ? out
    : null;
}

/* ---------- Convert, for a highlighter stroke ---------- */
/* the note most of the highlighter strokes lie on */
function inkOverNote(list, c) {
  var n = {},
    best = '',
    all = 0;
  list.forEach(function (e) {
    inkSpots(inkGeo(e).ps).forEach(function (p) {
      all++;
      EL.forEach(function (x) {
        if (x.type === 'note' && noteOn(x, c) && inkNear(boxOf(x.id, c), p, 2)) n[x.id] = (n[x.id] || 0) + 1;
      });
    });
  });
  Object.keys(n).forEach(function (id) {
    if (!best || n[id] > n[best]) best = id;
  });
  return best && n[best] * 2 >= all ? best : '';
}
/* what highlighter strokes on a canvas change in the note under them: {id, f}, or null when they cover none of its words */
function inkMarks(list, c) {
  var id = inkOverNote(list, c);
  if (!id) return null;
  var b = boxOf(id, c),
    lines = markLines(noteG(b, '')),
    map = markMap(b.o.text, lines),
    f = map && markFields(b.o, map, markUnder(b, lines, list));
  return f ? { id: id, f: f } : null;
}
function inkMarkWays(list, c) {
  var id = inkOverNote(list, c),
    m = inkMarks(list, c);
  if (!id) return [];
  var way = function (label, fields, msg) {
    return {
      label: label,
      run: function () {
        var n = recNow('boardels', id),
          used = inkPicked();
        uiMenuClose();
        if (!n) return;
        return inkRun(
          used,
          function (used) {
            return [opUpd('boardels', n, fields)].concat(used.map(elDel));
          },
          'Highlight',
          msg,
        )
          .then(inkClear)
          .catch(handleErr);
      },
    };
  };
  return [
    m ? way('Highlight these words', m.f, 'Words highlighted. The highlight moves with them.') : null,
    way('Colour the whole note', { hl: true, hlc: markInk(list[0]) }, 'Note coloured.'),
  ].filter(Boolean);
}

/* ---------- showing it on the canvas ---------- */
(function () {
  var note = noteG;
  noteG = function (b) {
    var g = note.apply(this, arguments),
      md = b && b.o && b.o.text;
    if (!g || typeof md !== 'string' || md.indexOf('==') < 0) return g;
    var lines = markLines(g),
      map = markMap(md, lines),
      hues = map && markHues(b.o, map.marks);
    if (!map) return g;
    /* which mark a letter is in, or -1 */
    var in_ = function (l, i) {
      return i < l.text.length && l.at[i] >= 0 ? map.at[l.at[i]].m : -1;
    };
    lines.forEach(function (l) {
      var a = -1;
      for (var i = 0; i <= l.text.length; i++) {
        var m = in_(l, i),
          was = a < 0 ? -1 : in_(l, a);
        /* the space between two marked words is marked too */
        if (a >= 0 && hues[l.text[i] === ' ' ? in_(l, i + 1) : m] === hues[was]) continue;
        if (a < 0) {
          if (m >= 0) a = i;
          continue;
        }
        var x = l.x + textW(l.text.slice(0, a), 13),
          w = textW(l.text.slice(a, i), 13);
        g.insertBefore(
          s('rect', {
            class: 'mark',
            x: x - 2,
            y: l.y - 12,
            width: w + 4,
            height: 16,
            rx: 3,
            style: 'fill:' + hues[was],
          }),
          l.el,
        );
        a = m >= 0 ? i : -1;
      }
    });
    return g;
  };
})();
