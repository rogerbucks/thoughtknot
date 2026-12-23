/* Links typed as text, the places (spec/59): columns along the links, the free space they land in, and the view. */
/* Places for the new notes, from 0,0: a column for each step along the links, then the notes without a link in rows.
   boxes: [{key, w, h}]. Returns {at: {key: {x, y}}, w, h}. */
function lxPlaces(boxes, links) {
  var at = {},
    col = {},
    size = {},
    joined = {};
  boxes.forEach(function (b) {
    size[b.key] = b;
  });
  links = links.filter(function (l) {
    return size[l.from] && size[l.to];
  });
  links.forEach(function (l) {
    joined[l.from] = joined[l.to] = 1;
  });
  /* a link moves its end one column on. Passes stop at the number of notes, so a loop ends too. */
  var moved = true;
  for (var n = 0; moved && n < Math.min(boxes.length, 12); n++) {
    moved = false;
    links.forEach(function (l) {
      var want = (col[l.from] || 0) + 1;
      if ((col[l.to] || 0) >= want || want > 11) return;
      col[l.to] = want;
      moved = true;
    });
  }
  /* columns left empty by a loop close up */
  var used = [];
  boxes.forEach(function (b) {
    if (joined[b.key] && used.indexOf(col[b.key] || 0) < 0) used.push(col[b.key] || 0);
  });
  used.sort(function (a, b) {
    return a - b;
  });
  var w = 0,
    high = 0,
    cols = used.map(function (u) {
      var list = boxes.filter(function (b) {
          return joined[b.key] && (col[b.key] || 0) === u;
        }),
        tall = list.reduce(function (s, b) {
          return s + b.h + LXM.gapY;
        }, -LXM.gapY);
      high = Math.max(high, tall);
      return { list: list, tall: tall };
    });
  cols.forEach(function (q) {
    var y = Math.round((high - q.tall) / 2),
      wide = 0;
    q.list.forEach(function (b) {
      at[b.key] = { x: w, y: y, h: b.own };
      y += b.h + LXM.gapY;
      wide = Math.max(wide, b.w);
    });
    w += wide + LXM.gapX;
  });
  w = Math.max(0, w - LXM.gapX);
  var x = 0,
    row = 0,
    y0 = high ? high + 2 * LXM.gapY : 0,
    i = 0;
  boxes.forEach(function (b) {
    if (joined[b.key]) return;
    if (i && i % LXM.row === 0) {
      y0 += row + LXM.gapY;
      x = row = 0;
    }
    at[b.key] = { x: x, y: y0, h: b.own };
    x += b.w + 24;
    row = Math.max(row, b.h);
    w = Math.max(w, x - 24);
    i++;
  });
  return { at: at, w: w, h: i ? y0 + row : high };
}
/* The free place for all of it: beside a note it links to that is here already, else nearest the middle of the view. */
function lxSpot(r, c) {
  var w = Math.max(r.w, TW),
    high = Math.max(r.h, 40),
    v = cvFirst(),
    bs = allBoxes(null, c),
    old = r.things.find(function (t) {
      return (
        t.was &&
        !t.bring &&
        r.links.some(function (l) {
          return l.from === t.key || l.to === t.key;
        })
      );
    }),
    b = old && boxOf(old.was, c),
    p;
  if (b) p = { x: b.x + b.w + LXM.gapX, y: b.y + (b.h - high) / 2 };
  else if (v && (v.svg.__c || MAIN).cid === c.cid) {
    var m = brMiddle(v),
      q = svgPt(v.svg, { clientX: m.x, clientY: m.y });
    p = { x: q.x - w / 2, y: q.y - high / 2 };
  } else return brSpot(c, { w: w, h: high });
  /* looks outwards in small steps, so it lands as near as there is room */
  for (var n = 0; n < 60; n++)
    for (var i = -n; i <= n; i++)
      for (var j = -n; j <= n; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== n) continue;
        var x = p.x + j * 40,
          y = p.y + i * 40,
          hit = bs.some(function (k) {
            return x < k.x + k.w + 12 && x + w + 12 > k.x && y < k.y + k.h + 12 && y + high + 12 > k.y;
          });
        if (!hit) return { x: x, y: y };
      }
  return brSpot(c, { w: w, h: high });
}
/* brings it into view when any of it is outside, and leaves the view alone when all of it shows */
function lxInView(r, spot, c) {
  var v = cvFirst();
  if (!v || S.fit || (v.svg.__c || MAIN).cid !== c.cid) return;
  var q = v.wrap.getBoundingClientRect(),
    a = svgPt(v.svg, { clientX: q.left, clientY: q.top }),
    b = svgPt(v.svg, { clientX: q.right, clientY: q.bottom });
  var vw = b.x - a.x - 80,
    vh = b.y - a.y - 160,
    z = { x: spot.x, y: spot.y, r: spot.x + r.w, b: spot.y + r.h };
  /* the notes it links to show as well, as far as there is room */
  r.links.forEach(function (l) {
    [l.a, l.b].forEach(function (id) {
      var k = boxOf(id, c);
      if (!k) return;
      var n = {
        x: Math.min(z.x, k.x),
        y: Math.min(z.y, k.y),
        r: Math.max(z.r, k.x + k.w),
        b: Math.max(z.b, k.y + k.h),
      };
      if (n.r - n.x <= vw && n.b - n.y <= vh) z = n;
    });
  });
  if (z.x >= a.x && z.y >= a.y && z.r <= b.x && z.b <= b.y) return;
  /* in the middle when it fits, else from its first corner */
  cvScrollTo(v, {
    x: z.x - 40 - Math.max(0, (vw - z.r + z.x) / 2),
    y: z.y - 80 - Math.max(0, (vh - z.b + z.y) / 2),
  });
}
