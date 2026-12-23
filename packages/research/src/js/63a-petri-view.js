/* ---------- Petri net, the picture and trying it out (spec/61) ---------- */
function pnDots(x, y, n, r) {
  if (n > 4) return [prText(x, y + 5, String(n), 'tl-label pr-count')];
  var at = [[], [[0, 0]], [[-6, 0], [6, 0]], [[-6, 5], [6, 5], [0, -6]], [[-6, -6], [6, -6], [-6, 6], [6, 6]]][n] || []; // prettier-ignore
  return at.map(function (d) {
    var k = n === 1 ? 0 : r < 14 ? 0.62 : 1;
    return svgEl('circle', { cx: x + d[0] * k, cy: y + d[1] * k, r: r < 14 ? 3.4 : 4.5, class: 'pr-token' });
  });
}
function pnPicture(P, N, run, ready) {
  var ids = Object.keys(N.nodes),
    backs = N.arcs.filter(function (a) {
      return a.back;
    }),
    L = prPlace(
      ids.map(function (id) {
        var n = N.nodes[id];
        return {
          id: id,
          w: n.place ? (n.row ? 48 : 24) : 14,
          h: n.row ? 58 : 26,
          round: n.place,
          /* how wide its name is, so a line back passes beside it */
          name: n.row
            ? Math.max.apply(
                null,
                grWrap(n.row.title, 15).map(function (x) {
                  return x.length;
                }),
              ) * 6.4
            : 0,
        };
      }),
      N.arcs,
      { pad: 56, gap: 62, step: 92 },
    ),
    svg = prSvg(
      L.W,
      L.H + (backs.length ? backs.length * 22 : 0),
      'Petri net of ' + nOf(P.steps.length, 'note', 'notes'),
    );
  N.arcs.forEach(function (a) {
    svg.append(svgEl('path', { d: prLine(L, a, backs.indexOf(a)).d, class: 'wf-link' + (a.back ? ' loop' : ''), 'marker-end': 'url(#prArrow)' })); // prettier-ignore
  });
  ids.forEach(function (id) {
    var n = N.nodes[id],
      c = L.at[id],
      r = n.row ? 24 : 12,
      on = ready.indexOf(id) >= 0,
      tokens = run.marks[id] || 0,
      shape = n.place
        ? [svgEl('circle', { cx: c[0], cy: c[1], r: r, class: 'wf-box' })].concat(pnDots(c[0], c[1], tokens, r))
        : [svgEl('rect', { x: c[0] - 7, y: c[1] - r - 3, width: 14, height: r * 2 + 6, rx: 3, class: 'wf-box pr-bar' + (on ? ' on' : '') })]; // prettier-ignore
    if (!n.row) {
      var g = svgEl('g', {}),
        tip = svgEl('title', {});
      tip.textContent = n.name + (n.place ? ', ' + nOf(tokens, 'token', 'tokens') : '');
      g.append(tip);
      shape.forEach(function (e) {
        g.append(e);
      });
      return svg.append(g);
    }
    svg.append(
      prNode(P, n.row, {
        x: c[0],
        y: c[1] + 44 + (grWrap(n.row.title, 15).length - 1) * 7.5,
        shape: shape,
        max: 15,
        cls: n.place ? 'pr-place' : 'pr-step',
        is: n.place
          ? 'a place with ' + nOf(tokens, 'token', 'tokens')
          : 'a step' + (on ? ' that can run now' : ' that waits for a token'),
      }),
      wfOut(P.rows, n.row, c[0] + (n.place ? 24 : 7), c[1]),
    );
  });
  return plFrame('Petri net', svg);
}
/* a button for each step that can run, and a way back */
function pnTry(P, N, run, ready) {
  var last = run.did[run.did.length - 1];
  return [
    ready.map(function (id) {
      var b = btn('Do: ' + trunc(N.nodes[id].name, 30), function () {
        run.marks = pnFire(N, run.marks, id);
        run.did.push(N.nodes[id].name);
        PL.focus = 'pn:' + P.key;
        render();
      });
      b.setAttribute('data-k', 'pn:' + id);
      return b;
    }),
    run.did.length
      ? btn('Start again', function () {
          delete PN.runs[P.key];
          PL.focus = 'pn:' + P.key;
          render();
        })
      : null,
    (function () {
      var say = h('span', {
        class: 'small pr-say',
        role: 'status',
        tabindex: '-1',
        text:
          (last ? 'Did "' + trunc(last, 40) + '". ' : '') +
          (ready.length
            ? nOf(ready.length, 'step', 'steps') + ' can run.'
            : 'Nothing can run. Every step waits for a token.'),
      });
      plFocus(say, 'pn:' + P.key);
      return say;
    })(),
  ];
}
function pnTable(P, N) {
  /* a small place or bar is named by the note on its other side */
  var names = function (list, end) {
    var out = [];
    list.forEach(function (x) {
      var n = N.nodes[x[end]],
        far = n.row
          ? []
          : pnSides(N, n.id)[end === 'a' ? 'from' : 'to'].map(function (y) {
              return N.nodes[y[end]].name;
            }),
        say = n.row ? n.name : far.join(' or ') || (end === 'a' ? 'The start' : 'The end');
      out.push(say + (x.back ? ' (goes back)' : ''));
    });
    return out.join(', ') || '\u2013';
  };
  return tbl(
    ['Note', 'Event or step', 'Takes from', 'Gives to', 'Tokens at the start'],
    P.steps.map(function (r) {
      var e = pnSides(N, r.ref.id);
      return h(
        'tr',
        { 'data-id': r.ref.id },
        td(r.title),
        td(efPick(r)),
        td(names(e.from, 'a')),
        td(names(e.to, 'b')),
        td(
          efIs(r)
            ? prType('tk:' + r.ref.id, 'Tokens at the start: ' + r.title, String(pnTokens(r) || ''), String(N.start[r.ref.id] || 0), function (v) {
                var n = Math.floor(Number(v)),
                  p = propOf(r.rec, ['tokens']);
                if (v !== '' && !(n >= 0)) return toast('Tokens are a whole number, from 0 up.');
                plSet([{ row: r, role: 'tokens', src: p ? p.src : 'p:tokens', value: v === '' ? '' : n }], wfTitle(r) + ' starts with ' + nOf(v === '' ? 0 : n, 'token', 'tokens')); // prettier-ignore
              }, 'number') // prettier-ignore
            : '\u2013',
        ),
      );
    }),
  );
}
regProcess('petri', {
  label: 'Petri net',
  about: 'What must be ready before a step can run',
  words: 'petri net places transitions tokens parallel wait ready concurrency',
  lack: 'Draw arrows between notes',
  path: 'M3 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 6v12M15 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M9 12h3h3',
  fit: function (rows) {
    return prHas(rows, pnTokens);
  },
  sketch: function () {
    return [
      vpLine(28, 50, 130, 28),
      vpLine(76, 50, 130, 72),
      vpLine(28, 50, 76, 50),
      s('circle', { cx: 28, cy: 50, r: 13, class: 'vp-b' }),
      s('circle', { cx: 28, cy: 50, r: 4, class: 'vp-d' }),
      vpBox(73, 34, 7, 32, 'vp-a'),
      s('circle', { cx: 130, cy: 28, r: 13, class: 'vp-b' }),
      s('circle', { cx: 130, cy: 72, r: 13, class: 'vp-b' }),
    ];
  },
  render: function (scope) {
    var P = prRead(scope),
      N = pnNet(P),
      run = pnRun(P, N),
      ready = pnReady(N, run.marks);
    return prView(P, {
      title: 'Petri net',
      says:
        nOf(P.steps.length - P.steps.filter(efIs).length, 'step', 'steps') +
        ' and ' +
        nOf(P.steps.filter(efIs).length, 'event', 'events') +
        '. A step runs when every place before it has a token. For a choice, put an event before the two steps.',
      leaves: 'Timing is not shown here. Trying it out changes nothing on the page.',
      ctl: P.steps.length ? pnTry(P, N, run, ready) : null,
      picture: pnPicture(P, N, run, ready),
      table: pnTable(P, N),
    });
  },
});
