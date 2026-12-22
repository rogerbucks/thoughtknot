/* A highlighter over a note marks the words it covers, not the whole note (spec/14). The mark is part of the note's
   words, ==like this==, so it moves with them, and Obsidian shows it too. mkc is the colour of a note's marks. */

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
    n;
  while ((n = walk.nextNode())) {
    var in_ = !!n.parentNode.closest('mark');
    nodes.push({ n: n, from: at.length });
    for (var i = 0; i < n.nodeValue.length; i++)
      if (/\S/.test(n.nodeValue[i])) at.push({ ch: n.nodeValue[i], node: nodes.length - 1, i: i, on: in_ });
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
  return at.length && k >= 0.8 * seen ? { dom: dom, nodes: nodes, at: at } : null;
}
/* the letters under highlighter strokes: whole words, with at least half their width covered */
function markUnder(b, lines, strokes) {
  var got = {};
  lines.forEach(function (l) {
    var re = /\S+/g,
      m;
    while ((m = re.exec(l.text))) {
      var x0 = b.x + l.x + textW(l.text.slice(0, m.index), 13),
        w = textW(m[0], 13),
        mid = b.y + l.y - 5,
        over = strokes.some(function (e) {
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
          if (k >= 0) got[k] = 1;
        });
    }
  });
  return got;
}
/* the note's words with these letters marked as well, or '' when the marking would change what they say */
function markText(md, map, got) {
  var was = map.dom.textContent;
  map.nodes.forEach(function (x, i) {
    var mine = map.at.filter(function (a) {
        return a.node === i;
      }),
      runs = [],
      run = null;
    mine.forEach(function (a) {
      var on = a.on || got[map.at.indexOf(a)];
      if (!on) run = null;
      else if (run) run[1] = a.i + 1;
      else runs.push((run = [a.i, a.i + 1]));
    });
    x.runs = runs;
  });
  map.nodes.forEach(function (x) {
    var n = x.n,
      t = n.nodeValue,
      f = document.createDocumentFragment(),
      k = 0;
    /* code shows its letters as they are, so it takes no mark */
    if (n.parentNode.closest('mark')) n.parentNode.closest('mark').replaceWith(n);
    if (!x.runs.length || n.parentNode.closest('code,pre')) return;
    x.runs.forEach(function (r) {
      f.append(t.slice(k, r[0]), mdEl('mark', [t.slice(r[0], r[1])]));
      k = r[1];
    });
    f.append(t.slice(k));
    n.replaceWith(f);
  });
  var out = domMd(map.dom).trim();
  return mdDom(out).textContent === was ? out : '';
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
function inkMarkWays(list, c) {
  var id = inkOverNote(list, c);
  if (!id) return [];
  var b = boxOf(id, c),
    lines = markLines(noteG(b, '')),
    map = markMap(b.o.text, lines),
    got = map ? markUnder(b, lines, list) : {},
    md = map && Object.keys(got).length ? markText(b.o.text, map, got) : '',
    hex = uiHex(inkCol(list[0])) || UI_COLS.hl.quick[0],
    way = function (label, fields, msg) {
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
    md
      ? way('Highlight these words', { text: md, mkc: hex }, 'Words highlighted. The highlight moves with them.')
      : null,
    way('Colour the whole note', { hl: true, hlc: hex }, 'Note coloured.'),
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
      hex = uiHex(b.o.mkc) || UI_COLS.hl.quick[0];
    if (!map) return g;
    lines.forEach(function (l) {
      var a = -1;
      for (var i = 0; i <= l.text.length; i++) {
        var on = i < l.text.length && l.at[i] >= 0 && map.at[l.at[i]].on;
        /* the space between two marked words is marked too */
        if (!on && a >= 0 && l.text[i] === ' ' && l.at[i + 1] >= 0 && map.at[l.at[i + 1]].on) continue;
        if (on && a < 0) a = i;
        if (on || a < 0) continue;
        var x = l.x + textW(l.text.slice(0, a), 13),
          w = textW(l.text.slice(a, i), 13);
        g.insertBefore(
          s('rect', { class: 'mark', x: x - 2, y: l.y - 12, width: w + 4, height: 16, rx: 3, style: 'fill:' + hex }),
          l.el,
        );
        a = -1;
      }
    });
    return g;
  };
})();
