/* ---------- Actor model (spec/61) ----------
   A box for each actor, with the steps it does. An arrow from one actor's step to another actor's step is a message
   between them. A step goes to an actor by a drag onto its box, or by pressing the step and then the actor's name. */
var AM_W = 196,
  AM_ROW = 30;
function amRead(scope) {
  var P = prRead(scope);
  P.steps = P.rows.filter(function (r) {
    return r.actor || P.g.steps.indexOf(r) >= 0;
  });
  P.actors = wfLanes(P.steps, viewRecipe(P.key, 'workflow'));
  P.of = {};
  P.steps.forEach(function (r) {
    P.of[r.ref.id] = r.actor || WF_NO;
  });
  P.sent = [];
  P.links.forEach(function (l) {
    var a = P.of[l.from.ref.id],
      b = P.of[l.to.ref.id];
    if (a === b) return;
    var m = P.sent.find(function (x) {
      return x.a === a && x.b === b;
    });
    if (!m) P.sent.push((m = { a: a, b: b, links: [] }));
    m.links.push(l);
  });
  return P;
}
function amGive(P, r, who) {
  var a = who === WF_NO ? '' : who;
  S.wfFrom = '';
  S.pvFocus = r.ref.id;
  if (r.actor === a) return render();
  plSet([{ row: r, role: 'actor', value: a }], wfTitle(r) + ' now done by ' + (a || 'no one named'));
}
function amDrag(P) {
  return {
    over: function (x, y) {
      var at = document.elementFromPoint(x, y),
        box = at && at.closest('#view .pr-actor');
      return box ? { el: box, say: box.getAttribute('data-actor'), who: box.getAttribute('data-actor') } : null;
    },
    drop: function (r, hit) {
      amGive(P, r, hit.who);
    },
  };
}
/* The middle of each box. A narrow screen has one column. A wide one has a ring that grows until no two boxes touch. */
function amPlace(P, W) {
  var size = P.actors.map(function (a) {
      var n = P.steps.filter(function (r) {
        return P.of[r.ref.id] === a;
      }).length;
      return 52 + Math.max(1, n) * AM_ROW;
    }),
    at = [];
  if (W < 620 || size.length < 2) {
    var y = 14;
    size.forEach(function (hh) {
      at.push([AM_W / 2 + 12, y + hh / 2]);
      y += hh + 40;
    });
    return {
      at: at,
      size: size,
      W: size.length < 2 ? AM_W + 24 : Math.max(AM_W + 120, Math.min(W, 340)),
      H: y - 26,
      col: true,
    };
  }
  for (var R = 150; R < 4000; R += 20) {
    at = size.map(function (_, i) {
      var t = (i / size.length) * 2 * Math.PI - Math.PI / (size.length === 2 ? 1 : 2);
      return [Math.cos(t) * R * 1.35, Math.sin(t) * R];
    });
    var touch = at.some(function (p, i) {
      return at.some(function (q, j) {
        return j > i && Math.abs(p[0] - q[0]) < AM_W + 90 && Math.abs(p[1] - q[1]) < (size[i] + size[j]) / 2 + 44;
      });
    });
    if (!touch) break;
  }
  var lo = Infinity,
    top = Infinity,
    hi = -Infinity,
    low = -Infinity;
  at.forEach(function (p, i) {
    lo = Math.min(lo, p[0] - AM_W / 2);
    hi = Math.max(hi, p[0] + AM_W / 2);
    top = Math.min(top, p[1] - size[i] / 2);
    low = Math.max(low, p[1] + size[i] / 2);
  });
  return {
    size: size,
    W: hi - lo + 28,
    H: low - top + 28,
    at: at.map(function (p) {
      return [p[0] - lo + 14, p[1] - top + 14];
    }),
  };
}
/* where a line from the middle of a box to a point leaves the box */
function amEdge(c, hh, to) {
  var dx = to[0] - c[0],
    dy = to[1] - c[1],
    k = Math.min(dx ? (AM_W / 2 + 2) / Math.abs(dx) : Infinity, dy ? (hh / 2 + 2) / Math.abs(dy) : Infinity);
  return [c[0] + dx * k, c[1] + dy * k];
}
function amMessage(P, L, m, n) {
  var i = P.actors.indexOf(m.a),
    j = P.actors.indexOf(m.b),
    a = L.at[i],
    b = L.at[j],
    e = prSaid(m.links[0], 'event'),
    say = m.links.length > 1 ? m.links.length + ' messages' : trunc(e || 'to ' + m.links[0].to.title, 22),
    d,
    mid;
  if (L.col) {
    var x0 = a[0] + AM_W / 2,
      x = x0 + 26 + Math.abs(i - j) * 16 + (n % 3) * 7,
      y1 = a[1] + (i < j ? 8 : -8),
      y2 = b[1] + (i < j ? -8 : 8);
    d = 'M' + [x0, y1] + ' C' + [x, y1] + ' ' + [x, y2] + ' ' + [x0 + 2, y2];
    mid = [x0 + (x - x0) * 0.75, (y1 + y2) / 2];
    say = String(m.links.length);
  } else {
    /* the way there and the way back bend apart */
    var mx = (a[0] + b[0]) / 2,
      my = (a[1] + b[1]) / 2,
      len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      c = [mx - ((b[1] - a[1]) / len) * 34, my + ((b[0] - a[0]) / len) * 34],
      p = amEdge(a, L.size[i], c),
      q = amEdge(b, L.size[j], c);
    d = 'M' + p + ' Q' + c + ' ' + q;
    mid = [(p[0] + q[0] + 2 * c[0]) / 4, (p[1] + q[1] + 2 * c[1]) / 4];
  }
  var w = say.length * 6.6 + 8;
  return {
    line: svgEl('path', { d: d, class: 'wf-link', 'marker-end': 'url(#prArrow)' }),
    words: [
      svgEl('rect', { x: mid[0] - w / 2, y: mid[1] - 9, width: w, height: 17, rx: 4, class: 'pr-plate' }),
      prText(mid[0], mid[1] + 4, say, 'tl-ticktext pr-said'),
    ],
  };
}
function amBox(P, L, who, i) {
  var c = L.at[i],
    hh = L.size[i],
    x = c[0] - AM_W / 2,
    y = c[1] - hh / 2,
    mine = P.steps.filter(function (r) {
      return P.of[r.ref.id] === who;
    }),
    g = svgEl('g', { class: 'pr-actor' + (who === WF_NO ? ' none' : ''), 'data-actor': who }),
    head = svgEl('g', {
      class: 'pr-head',
      tabindex: '0',
      role: 'button',
      'aria-label':
        trunc(who, 22) +
        ', ' +
        nOf(mine.length, 'step', 'steps') +
        '. Press a step first, then this, to give it the step.',
    }),
    give = function () {
      var r = P.rows.find(function (x) {
        return x.ref.id === S.wfFrom;
      });
      if (r) amGive(P, r, who);
      else toast('Press a step first, then ' + who + '.');
    };
  head.append(
    svgEl('rect', { x: x + 4, y: y + 4, width: AM_W - 8, height: 30, rx: 8, class: 'pr-hit' }),
    prText(c[0], y + 24, trunc(who, 22), 'tl-label pr-who'),
  );
  head.addEventListener('click', give);
  head.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), give());
  });
  g.append(svgEl('rect', { x: x, y: y, width: AM_W, height: hh, rx: 12, class: 'pr-frame' }), head);
  if (!mine.length) g.append(prText(c[0], y + 58, 'Drag a step here', 'tl-ticktext'));
  mine.forEach(function (r, k) {
    var ry = y + 38 + k * AM_ROW;
    g.append(
      prNode(P, r, {
        x: x + 18,
        y: ry + 13,
        anchor: 'start',
        max: 99,
        shape: svgEl('rect', { x: x + 8, y: ry, width: AM_W - 16, height: 26, rx: 6, class: 'wf-box' }),
        is: 'done by ' + (r.actor || 'no one named'),
        drag: amDrag(P),
      }),
    );
  });
  return g;
}
function amPicture(P) {
  var W = Math.min(innerWidth, (document.getElementById('view') || document.body).clientWidth || innerWidth),
    L = amPlace(P, W - 260),
    svg = prSvg(L.W, L.H, 'Actor model of ' + nOf(P.actors.length, 'actor', 'actors')),
    words = [];
  P.sent.forEach(function (m, n) {
    var x = amMessage(P, L, m, n);
    svg.append(x.line);
    words = words.concat(x.words);
  });
  P.actors.forEach(function (who, i) {
    svg.append(amBox(P, L, who, i));
  });
  words.forEach(function (e) {
    svg.append(e);
  });
  return plFrame('Actor model', svg);
}
function amTable(P) {
  var list = P.sent.reduce(function (all, m) {
    return all.concat(m.links);
  }, []);
  if (!list.length)
    return h('p', { class: 'mute', text: 'No messages yet. One shows when a step leads to a step of another actor.' });
  return tbl(
    ['From', 'After', 'Message', 'To', 'Who then does', ''],
    list.map(function (l) {
      var k = l.from.ref.id + '>' + l.to.ref.id;
      return h(
        'tr',
        { 'data-link': k },
        td(P.of[l.from.ref.id]),
        td(l.from.title),
        td(
          prType(
            'ev:' + k,
            'Message, ' + l.from.title + ' to ' + l.to.title,
            prSaid(l, 'event'),
            'What is sent',
            function (v) {
              prSay(l, 'event', v);
            },
          ),
        ),
        td(P.of[l.to.ref.id]),
        td(l.to.title),
        td(prCut(l)),
      );
    }),
  );
}
regProcess('actors', {
  label: 'Actor model',
  about: 'Who does what, and what passes between them',
  words: 'actor model actors messages who roles responsibilities handover hand over',
  lack: 'Give each step an actor',
  path: 'M4 4h6v6H4zM14 14h6v6h-6zM10 7h7v7M14 17H7v-7',
  fit: function (rows) {
    var seen = {};
    rows.forEach(function (r) {
      if (r.actor) seen[r.actor] = 1;
    });
    return { ok: Object.keys(seen).length > 1 };
  },
  sketch: function () {
    return [
      vpLine(50, 30, 112, 30),
      vpLine(112, 40, 82, 74),
      [[12, 12], [100, 12], [56, 60]].map(function (c, i) {
        return [vpBox(c[0], c[1], 46, 30, 'vp-c'), vpBox(c[0] + 5, c[1] + 6, 36, 7, i % 2 ? 'vp-b' : 'vp-a'), vpBox(c[0] + 5, c[1] + 17, 36, 7, 'vp-a')];
      }),
    ]; // prettier-ignore
  },
  render: function (scope) {
    var P = amRead(scope),
      n = P.sent.reduce(function (sum, m) {
        return sum + m.links.length;
      }, 0),
      named = P.actors.filter(function (a) {
        return a !== WF_NO;
      }).length;
    return prView(P, {
      title: 'Actor model',
      says: nOf(named, 'actor', 'actors') + ', ' + nOf(P.steps.length, 'step', 'steps') + ' and ' + nOf(n, 'message', 'messages') + ' between them.', // prettier-ignore
      none: 'No steps yet. Drag a note onto an actor.',
      leaves: 'Timing, and loops inside one actor, are not shown here. Workflow shows loops.',
      ctl: wfAddLane(P.key, viewRecipe(P.key, 'workflow'), 'an actor'),
      picture: amPicture(P),
      wait: plWait(
        Object.assign(
          {
            key: 'am:' + P.key,
            title: 'No actor or step yet',
            hint: 'Drag one onto an actor. Or press it, then the name of the actor.',
            rows: P.rows.filter(function (r) {
              return P.steps.indexOf(r) < 0;
            }),
            always: !P.steps.length,
            scope: scope,
            cls: 'wf-chip',
            does: 'Press it, then the name of an actor.',
            on: function (r) {
              return S.wfFrom === r.ref.id;
            },
            open: function (r) {
              wfPick(P.rows, r.ref.id);
            },
          },
          amDrag(P),
        ),
      ),
      table: amTable(P),
    });
  },
});
