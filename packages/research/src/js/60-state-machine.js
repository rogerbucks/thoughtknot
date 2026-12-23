/* ---------- State machine (spec/61) ----------
   Each note is a state. An arrow is a change of state: the event that starts it, and what must hold for it. */
function stLabel(l) {
  var e = prSaid(l, 'event'),
    g = prSaid(l, 'guard');
  return trunc((e + (g ? ' [' + g + ']' : '')).trim(), 26);
}
function stLinks(P) {
  return P.links.map(function (l, i) {
    return { k: 'l' + i, a: l.from.ref.id, b: l.to.ref.id, back: P.rk.back.indexOf(l) >= 0, l: l };
  });
}
/* On a narrow screen it runs down, so it fits. On a wide one it runs to the right. */
function stPicture(P) {
  var down = innerWidth < 760,
    links = stLinks(P),
    backs = links.filter(function (l) {
      return l.back;
    }),
    said = links.some(function (l) {
      return stLabel(l.l);
    }),
    L = prPlace(
      P.steps.map(function (r) {
        return { id: r.ref.id, w: 148, h: 56 };
      }),
      links,
      down ? { pad: 46, gap: 14, step: said ? 74 : 48, down: true } : { pad: 46, gap: 40, step: said ? 170 : 90 },
    ),
    out = backs.length * 22,
    svg = prSvg(
      L.W + (down ? out : 0),
      L.H + (down ? 0 : out),
      'State machine of ' + nOf(P.steps.length, 'state', 'states'),
    ),
    words = [],
    taken = [];
  links.forEach(function (l) {
    var p = prLine(L, l, backs.indexOf(l)),
      t = stLabel(l.l);
    svg.append(svgEl('path', { d: p.d, class: 'wf-link' + (l.back ? ' loop' : ''), 'marker-end': 'url(#prArrow)' }));
    if (!t) return;
    /* two labels never lie on each other */
    for (var y = p.mid[1] - 5, w = t.length * 6.6, n = 0; n < 20; n++) {
      var hit = taken.some(function (b) {
        return Math.abs(b[0] - p.mid[0]) < (b[2] + w) / 2 && Math.abs(b[1] - y) < 17;
      });
      if (!hit) break;
      y += 17;
    }
    taken.push([p.mid[0], y, w]);
    words.push(
      svgEl('rect', { x: p.mid[0] - w / 2 - 4, y: y - 12, width: w + 8, height: 17, rx: 4, class: 'pr-plate' }),
    );
    words.push(prText(p.mid[0], y, t, 'tl-ticktext pr-said'));
  });
  P.rk.starts.forEach(function (r) {
    var c = L.at[r.ref.id],
      from = down ? [c[0], c[1] - 60] : [c[0] - 106, c[1]],
      to = down ? [c[0], c[1] - 28] : [c[0] - 74, c[1]];
    svg.append(
      svgEl('path', { d: 'M' + from + 'L' + to, class: 'wf-link', 'marker-end': 'url(#prArrow)' }),
      svgEl('circle', { cx: from[0], cy: from[1], r: 7, class: 'pr-start' }),
    );
  });
  P.steps.forEach(function (r) {
    var c = L.at[r.ref.id],
      end = P.ends.indexOf(r) >= 0,
      shape = [svgEl('rect', { x: c[0] - 74, y: c[1] - 28, width: 148, height: 56, rx: 24, class: 'wf-box' })];
    if (end)
      shape.push(svgEl('rect', { x: c[0] - 69, y: c[1] - 23, width: 138, height: 46, rx: 19, class: 'pr-ring' }));
    svg.append(
      prNode(P, r, {
        x: c[0],
        y: c[1],
        shape: shape,
        is: 'a state' + (P.rk.starts.indexOf(r) >= 0 ? ', where it starts' : '') + (end ? ', where it ends' : ''),
      }),
      wfOut(P.rows, r, c[0] + (down ? 0 : 74), c[1] + (down ? 28 : 0)),
    );
  });
  words.forEach(function (e) {
    svg.append(e);
  });
  return plFrame('State machine', svg);
}
/* the changes of state in words, where the event and the condition are typed */
function stTable(P) {
  return tbl(
    ['From', 'When this happens', 'Only if', 'To', ''],
    P.links.map(function (l) {
      var k = l.from.ref.id + '>' + l.to.ref.id,
        name = l.from.title + ' to ' + l.to.title;
      return h(
        'tr',
        { 'data-link': k },
        td(l.from.title),
        td(
          prType('ev:' + k, 'What happens, ' + name, prSaid(l, 'event'), 'What happens', function (v) {
            prSay(l, 'event', v);
          }),
        ),
        td(
          prType('if:' + k, 'Only if, ' + name, prSaid(l, 'guard'), 'Always', function (v) {
            prSay(l, 'guard', v);
          }),
        ),
        td(l.to.title + (P.rk.back.indexOf(l) >= 0 ? ' (goes back)' : '')),
        td(prCut(l)),
      );
    }),
  );
}
function prCut(l) {
  return h('button', {
    type: 'button',
    class: 'linkbtn wf-cut',
    'aria-label': 'Take away the arrow from ' + l.from.title + ' to ' + l.to.title,
    title: 'Take away this arrow',
    text: '\u00d7',
    onclick: function () {
      wfCut(l);
    },
  });
}
/* two ways out of one state for the same event, with nothing to choose between them */
function stClash(P) {
  return P.steps
    .filter(function (r) {
      var seen = {};
      return (P.out[r.ref.id] || []).some(function (l) {
        var e = prSaid(l, 'event').toLowerCase(),
          k = e + '|' + prSaid(l, 'guard').toLowerCase();
        if (!e) return false;
        if (seen[k]) return true;
        seen[k] = 1;
      });
    })
    .map(function (r) {
      return wfTitle(r) + ' has two ways out for the same event. Say when each one is taken, under Only if.';
    });
}
regProcess('states', {
  label: 'State machine',
  about: 'What changes one state into another',
  words: 'state machine status event guard condition transition changes lifecycle',
  lack: 'Draw arrows between notes',
  path: 'M3 9a3 3 0 0 1 3-3h1a3 3 0 0 1 0 6H6a3 3 0 0 1-3-3zM14 17a3 3 0 0 1 3-3h1a3 3 0 0 1 0 6h-1a3 3 0 0 1-3-3zM10 9h6v5M14 17H7v-5',
  fit: function (rows) {
    return {
      ok: rowLinks(rows).some(function (l) {
        return l.kind === 'next' && prSaid(l, 'event');
      }),
    };
  },
  sketch: function () {
    return [
      s('path', { d: 'M52 30H100M124 42V62M100 74H52M30 62V42', class: 'vp-l', fill: 'none' }),
      [[30, 30], [124, 30], [124, 74], [30, 74]].map(function (c, i) {
        return s('rect', { x: c[0] - 22, y: c[1] - 12, width: 44, height: 24, rx: 11, class: i % 2 ? 'vp-b' : 'vp-a' });
      }),
    ]; // prettier-ignore
  },
  render: function (scope) {
    var P = prRead(scope);
    return prView(P, {
      title: 'State machine',
      says:
        nOf(P.steps.length, 'state', 'states') +
        ' and ' +
        nOf(P.links.length, 'change', 'changes') +
        '. Starts in ' +
        prNames(P.rk.starts, 'no state') +
        '. Ends in ' +
        prNames(P.ends, 'no state, because it goes round') +
        '.',
      leaves: 'Timing is not shown here. Timeline and Project plan show it.',
      warn: stClash(P),
      picture: stPicture(P),
      table: stTable(P),
    });
  },
});
