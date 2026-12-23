/* ---------- Pole, the picture, the card and the table (spec/62) ---------- */
function poDrag(M) {
  return {
    over: function (x, y, r) {
      var at = document.elementFromPoint(x, y),
        el = at && at.closest('#view .po-goal'),
        g = el && M.by[el.getAttribute('data-id')];
      return g && g !== r ? { el: el, say: 'For ' + trunc(g.title, 30), g: g } : null;
    },
    drop: function (r, hit) {
      poSet(M, r, hit.g, 1);
    },
  };
}
function poMark(M, L, r, goal) {
  var c = L.at[r.ref.id],
    id = r.ref.id,
    w = goal ? PO.w : 132,
    hh = goal ? PO.h : 32,
    lines = grWrap(r.title, goal ? 20 : 18).slice(0, 2),
    shown = lines.join(' '),
    on = PO.pick[M.key] === id,
    ties = M.goals
      .map(function (g) {
        var s = poSay(M, r, g);
        return s ? (s > 0 ? 'for ' : 'against ') + g.title : '';
      })
      .filter(Boolean),
    g = svgEl('g', {
      class: (goal ? 'po-goal' : 'po-note') + (on ? ' on' : ''),
      tabindex: '0',
      role: 'button',
      'aria-pressed': String(on),
      'data-id': id,
      'aria-label':
        (r.title.indexOf(shown) < 0 ? shown + ', ' : '') + r.title + ', ' + (goal ? 'a goal' : ties.join(', ')),
    }),
    tip = svgEl('title', {});
  tip.textContent = r.title;
  g.append(
    tip,
    svgEl('rect', { x: c[0] - w / 2, y: c[1] - hh / 2, width: w, height: hh, rx: goal ? 22 : 7, class: 'wf-box' }),
  );
  lines.forEach(function (t, i) {
    g.append(prText(c[0], c[1] + 4 + (i - (lines.length - 1) / 2) * 14, t, 'tl-label'));
  });
  g.addEventListener('click', function () {
    if (!g._dragged) poPick(M, id);
    g._dragged = false;
  });
  g.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), poPick(M, id));
  });
  if (!goal) plDrag(g, poDrag(M), r);
  if (S.pvFocus === id)
    setTimeout(function () {
      if (g.isConnected && !dlg.open) g.focus({ preventScroll: true });
    }, 0);
  return g;
}
function poPicture(M) {
  var L = poPlace(M),
    svg = prSvg(
      L.W,
      L.H,
      'Pole view of ' + nOf(M.goals.length, 'goal', 'goals') + ' and ' + nOf(M.near.length, 'note', 'notes'),
    ),
    pick = PO.pick[M.key];
  M.near.forEach(function (r) {
    Object.keys(M.of[r.ref.id]).forEach(function (id) {
      var a = L.at[r.ref.id],
        b = L.at[id],
        say = M.of[r.ref.id][id].say;
      svg.append(
        svgEl('path', {
          d: 'M' + a + 'L' + b,
          class: 'po-line' + (say < 0 ? ' no' : '') + (pick && pick !== id && pick !== r.ref.id ? ' dim' : ''),
        }),
      );
    });
  });
  M.near.forEach(function (r) {
    svg.append(poMark(M, L, r, false));
  });
  M.goals.forEach(function (r) {
    svg.append(poMark(M, L, r, true));
  });
  return plFrame('Pole', svg);
}
/* what was pressed: for, against or neither, for each goal */
function poCard(M) {
  var r = M.by[PO.pick[M.key]];
  if (!r) return null;
  var goal = M.goals.indexOf(r) >= 0,
    turn = btn(goal ? 'Not a goal' : 'Make it a goal', function () {
      poGoal(M, r, !goal);
    });
  if (goal) {
    var list = function (say, name) {
      var of = M.near.filter(function (x) {
        return poSay(M, x, r) === say;
      });
      return [
        h('h4', { text: name + ' (' + of.length + ')' }),
        h('ul', { class: 'pl-list' }, of.map(function (x) { return h('li', { text: x.title }); })), // prettier-ignore
      ];
    };
    return h('section', { class: 'po-card', 'aria-label': r.title }, h('h3', { text: r.title }), list(1, 'For it'), list(-1, 'Against it'), turn); // prettier-ignore
  }
  return h(
    'section',
    { class: 'po-card', 'aria-label': r.title },
    h('h3', { text: r.title }),
    M.goals.map(function (g) {
      return h(
        'div',
        { class: 'po-ask', role: 'group', 'aria-label': g.title },
        h('span', { text: g.title }),
        [[1, 'For'], [0, 'Neither'], [-1, 'Against']].map(function (c) {
          var b = btn(c[1], function () {
            PL.focus = 'po:' + g.ref.id + c[0];
            poSet(M, r, g, c[0]);
          });
          b.setAttribute('aria-pressed', String(poSay(M, r, g) === c[0]));
          plFocus(b, 'po:' + g.ref.id + c[0]);
          return b;
        }), // prettier-ignore
      );
    }),
    M.goals.length ? null : h('p', { class: 'small mute', text: 'A goal stays put, and other notes sit near it.' }),
    turn,
  );
}
function poTable(M) {
  return tbl(
    ['Note'].concat(
      M.goals.map(function (g) {
        return g.title;
      }),
    ),
    M.near.concat(M.wait).map(function (r) {
      return h(
        'tr',
        { 'data-id': r.ref.id },
        td(r.title),
        M.goals.map(function (g) {
          var key = 'pt:' + r.ref.id + ':' + g.ref.id,
            sel = h(
              'select',
              {
                'aria-label': r.title + ', for or against ' + g.title,
                'data-k': key,
                onchange: function () {
                  PL.focus = key;
                  poSet(M, r, g, Number(sel.value));
                },
              },
              h('option', { value: '0', text: '\u2013' }),
              h('option', { value: '1', text: 'For' }),
              h('option', { value: '-1', text: 'Against' }),
            );
          sel.value = String(poSay(M, r, g));
          plFocus(sel, key);
          return td(sel);
        }),
      );
    }),
  );
}
regProcess('poles', {
  label: 'Pole',
  group: 'Compare and decide',
  about: 'Which notes serve which goals',
  words: 'pole poles goals goal intent aims for against pull options support',
  lack: 'Make a note a goal',
  path: 'M12 3v18M12 5h7l-2 2.5L19 10h-7M5 12h3M4 16h4M15 14h5M15 18h4',
  fit: function (rows) {
    return prHas(rows, poIsGoal);
  },
  sketch: function () {
    return [
      vpLine(30, 26, 52, 46), vpLine(130, 26, 108, 46), vpLine(80, 84, 80, 62), vpLine(130, 26, 80, 62),
      [[30, 22], [130, 22], [80, 86]].map(function (c) { return s('rect', { x: c[0] - 22, y: c[1] - 9, width: 44, height: 18, rx: 9, class: 'vp-d' }); }),
      [[52, 46], [108, 46], [80, 62], [38, 58]].map(function (c, i) { return vpBox(c[0] - 13, c[1] - 6, 26, 12, i % 2 ? 'vp-b' : 'vp-a'); }),
    ]; // prettier-ignore
  },
  render: function (scope) {
    var M = poRead(scope),
      wait = plWait(
        Object.assign(
          {
            key: 'po:' + M.key,
            title: M.goals.length ? 'Not near a goal yet' : 'Notes',
            hint: M.goals.length
              ? 'Drag one onto a goal it is for, or press it to choose.'
              : 'Press one, then make it a goal.',
            rows: M.wait,
            always: true,
            scope: scope,
            does: 'Say which goals it is for.',
            on: function (r) {
              return PO.pick[M.key] === r.ref.id;
            },
            open: function (r) {
              poPick(M, r.ref.id);
            },
          },
          poDrag(M),
        ),
      ),
      card = poCard(M);
    if (card) wait.prepend(card);
    return sec(
      'Pole',
      h('p', {
        class: 'sowhat',
        text: M.goals.length
          ? nOf(M.goals.length, 'goal', 'goals') + '. ' + nOf(M.near.length, 'note', 'notes') + ' for or against one.'
          : 'No goals yet. Press a note, then make it a goal.',
      }),
      h('p', { class: 'small mute', text: 'A full line is for a goal, and a dashed line is against it. Other links are not shown here.' }), // prettier-ignore
      plSide(poPicture(M), wait),
      M.goals.length && M.near.length + M.wait.length ? poTable(M) : null,
    );
  },
});
