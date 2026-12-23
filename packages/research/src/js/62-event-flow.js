/* ---------- Event flow (spec/61) ----------
   From top to bottom: something happens (an event), then someone does something (a step). The note's "flow type" says
   which it is. A note that does not say is a step. */
var EF_KEYS = ['flow type'];
function efIs(r) {
  var p = propOf(r.rec, EF_KEYS);
  return !!p && String(p.v).trim().toLowerCase() === 'event';
}
function efTurn(r, to) {
  var p = propOf(r.rec, EF_KEYS);
  plSet(
    [{ row: r, role: 'flow type', src: p ? p.src : 'p:flow type', value: to }],
    wfTitle(r) + ' is ' + (to === 'event' ? 'an event' : 'a step'),
  );
}
/* the choice between an event and a step, for a row of a table */
function efPick(r) {
  var on = efIs(r) ? 'event' : 'step',
    sel = h(
      'select',
      {
        'aria-label': 'Event or step: ' + r.title,
        'data-k': 'ef:' + r.ref.id,
        onchange: function () {
          PL.focus = 'ef:' + r.ref.id;
          efTurn(r, sel.value);
        },
      },
      h('option', { value: 'step', text: 'Step' }),
      h('option', { value: 'event', text: 'Event' }),
    );
  sel.value = on;
  plFocus(sel, 'ef:' + r.ref.id);
  return sel;
}
function efShape(event, x, y, w, hh) {
  if (!event) return svgEl('rect', { x: x - w / 2, y: y - hh / 2, width: w, height: hh, rx: 10, class: 'wf-box' });
  var c = 16;
  return svgEl('path', {
    d: 'M' + [x - w / 2 + c, y - hh / 2] + 'H' + (x + w / 2 - c) + 'L' + [x + w / 2, y] + 'L' + [x + w / 2 - c, y + hh / 2] + 'H' + (x - w / 2 + c) + 'L' + [x - w / 2, y] + 'Z',
    class: 'wf-box pr-event',
  }); // prettier-ignore
}
function efPicture(P) {
  var links = stLinks(P),
    backs = links.filter(function (l) {
      return l.back;
    }),
    L = prPlace(
      P.steps.map(function (r) {
        return { id: r.ref.id, w: 168, h: 54 };
      }),
      links,
      { pad: 16, gap: 24, step: 40, down: true },
    ),
    svg = prSvg(
      L.W + (backs.length ? backs.length * 22 : 0),
      L.H,
      'Event flow of ' + nOf(P.steps.length, 'note', 'notes'),
    );
  links.forEach(function (l) {
    svg.append(svgEl('path', { d: prLine(L, l, backs.indexOf(l)).d, class: 'wf-link' + (l.back ? ' loop' : ''), 'marker-end': 'url(#prArrow)' })); // prettier-ignore
  });
  P.steps.forEach(function (r) {
    var c = L.at[r.ref.id],
      ev = efIs(r);
    svg.append(
      prNode(P, r, {
        x: c[0],
        y: c[1],
        shape: efShape(ev, c[0], c[1], 168, 54),
        is: ev ? 'an event' : 'a step',
        max: 20,
      }),
      wfOut(P.rows, r, c[0], c[1] + 27),
    );
  });
  return plFrame('Event flow', svg);
}
function efTable(P) {
  return tbl(
    ['Note', 'Event or step', 'Next', 'Done by'],
    P.steps
      .slice()
      .sort(function (a, b) {
        return P.rk.rank[a.ref.id] - P.rk.rank[b.ref.id];
      })
      .map(function (r) {
        return h(
          'tr',
          { 'data-id': r.ref.id },
          td(r.title),
          td(efPick(r)),
          td(wfNexts(P.g, r, P.rk.back)),
          td(r.actor || WF_NO),
        );
      }),
  );
}
regProcess('events', {
  label: 'Event flow',
  about: 'What happens, and what is done about it',
  words: 'event flow events trigger happens response epc process',
  lack: 'Draw arrows between notes',
  path: 'M8 3h8l3 3l-3 3H8L5 6zM12 9v3M6 12h12v4H6zM12 16v2M8 18h8l2 1.5L16 21H8l-2-1.5z',
  fit: function (rows) {
    return prHas(rows, efIs);
  },
  sketch: function () {
    return [
      vpLine(80, 24, 80, 84),
      s('path', { d: 'M56 8H104L112 17L104 26H56L48 17Z', class: 'vp-b' }),
      vpBox(50, 41, 60, 18, 'vp-a'),
      s('path', { d: 'M56 74H104L112 83L104 92H56L48 83Z', class: 'vp-b' }),
    ];
  },
  render: function (scope) {
    var P = prRead(scope),
      ev = P.steps.filter(efIs).length,
      pairs = P.links.filter(function (l) {
        return efIs(l.from) && efIs(l.to);
      });
    return prView(P, {
      title: 'Event flow',
      says: nOf(ev, 'event', 'events') + ' and ' + nOf(P.steps.length - ev, 'step', 'steps') + '. Starts with ' + prNames(P.rk.starts, 'nothing') + '.', // prettier-ignore
      leaves: 'Timing is not shown here. Timeline and Project plan show it.',
      warn: ev
        ? pairs.map(function (l) {
            return wfTitle(l.from) + ' and ' + wfTitle(l.to) + ' are both events. What is done between them?';
          })
        : P.steps.length
          ? ['No events yet. In the table, turn a note into an event if it is something that happens.']
          : [],
      picture: efPicture(P),
      table: efTable(P),
    });
  },
});
