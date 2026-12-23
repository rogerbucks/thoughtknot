/* ---------- Pipeline (spec/61) ----------
   One column for each step number, left to right. The number is the note's "order". Without one, it is how many arrows
   lead up to the note. Moving a card to another column gives the note that number, with Undo. */
function ppNo(P, r) {
  return r.order != null ? r.order : P.rk.rank[r.ref.id] + 1;
}
function ppRead(scope) {
  var P = prRead(scope);
  P.steps = P.rows.filter(function (r) {
    return r.order != null || P.g.steps.indexOf(r) >= 0;
  });
  P.no = {};
  P.steps.forEach(function (r) {
    P.no[r.ref.id] = ppNo(P, r);
  });
  P.cols = P.steps
    .map(function (r) {
      return P.no[r.ref.id];
    })
    .filter(function (n, i, all) {
      return all.indexOf(n) === i;
    })
    .sort(function (a, b) {
      return a - b;
    });
  P.last = P.cols.length ? Math.floor(P.cols[P.cols.length - 1]) + 1 : 1;
  return P;
}
function ppPut(P, r, n) {
  if (P.no[r.ref.id] === n || (n === '' && r.order == null)) return;
  S.pvFocus = r.ref.id;
  plSet([{ row: r, role: 'order', value: n }], wfTitle(r) + (n === '' ? ' has no step number' : ' is in step ' + n));
}
function ppDrag(P) {
  return {
    over: function (x, y) {
      var at = document.elementFromPoint(x, y),
        col = at && at.closest('#view .pp .kcol, #view .pp-all .pl-wait');
      if (!col) return null;
      var n = col.getAttribute('data-step');
      return { el: col, say: n ? 'Step ' + n : 'No step number', n: n ? Number(n) : '' };
    },
    drop: function (r, hit) {
      ppPut(P, r, hit.n);
    },
  };
}
function ppCard(P, r, c) {
  var step = function (n, sign, label) {
      var b = btn(sign, function () {
        ppPut(P, r, n);
      });
      b.setAttribute('aria-label', label + ': ' + r.title);
      b.title = label;
      return b;
    },
    own = r.order != null,
    card = h(
      'div',
      { class: 'kcard' + (isDone(r) ? ' done' : ''), 'data-id': r.ref.id, tabindex: '-1' },
      h('p', null, h('span', { class: 'pl-grip', 'aria-hidden': 'true' }), r.title),
      r.actor || r.status
        ? h('p', { class: 'small mute', text: [r.actor, r.status].filter(Boolean).join(', ') })
        : null,
      h(
        'div',
        { class: 'acts' },
        c > 0 ? step(P.cols[c - 1], '\u2190', 'Move to step ' + P.cols[c - 1]) : null,
        own ? step('', '\u00d7', 'Take the step number off') : null,
        step(P.cols[c + 1] || P.last, '\u2192', 'Move to step ' + (P.cols[c + 1] || P.last)),
      ),
    );
  card.addEventListener(
    'pointerdown',
    function (e) {
      if (e.target.closest('button')) e.stopImmediatePropagation();
    },
    true,
  );
  plDrag(card, ppDrag(P), r);
  if (S.pvFocus === r.ref.id)
    setTimeout(function () {
      if (card.isConnected && S.pvFocus === r.ref.id && !dlg.open) card.focus({ preventScroll: true });
      S.pvFocus = '';
    }, 0);
  return card;
}
function ppBoard(P) {
  return h(
    'div',
    { class: 'kanban kbn pp', tabindex: '0', role: 'region', 'aria-label': 'Pipeline steps' },
    P.cols
      .map(function (n, c) {
        var list = P.steps.filter(function (r) {
            return P.no[r.ref.id] === n;
          }),
          done = list.filter(isDone).length;
        return h(
          'div',
          { class: 'kcol', 'data-step': n },
          h('h3', { text: 'Step ' + n }),
          h('p', { class: 'small mute', text: done + ' of ' + list.length + ' done' }),
          growList(
            'pp:' + P.key + ':' + n,
            list,
            function (r) {
              return ppCard(P, r, c);
            },
            { end: h('div') },
          ),
        );
      })
      .concat(
        h(
          'div',
          { class: 'kcol pp-new', 'data-step': P.last },
          h('h3', { text: 'Step ' + P.last }),
          h('p', { class: 'small mute', text: 'Drop a note here for a new step.' }),
        ),
      ),
  );
}
/* arrows that do not run from one step to a later one, which columns can't show */
function ppBackwards(P) {
  var list = P.links.filter(function (l) {
    return P.no[l.from.ref.id] >= P.no[l.to.ref.id];
  });
  return !list.length
    ? null
    : h(
        'div',
        null,
        h('h3', { text: 'Arrows that go back or stay in one step (' + list.length + ')' }),
        h(
          'ul',
          null,
          list.map(function (l) {
            return h('li', { text: l.from.title + ' leads to ' + l.to.title });
          }),
        ),
      );
}
regProcess('pipeline', {
  label: 'Pipeline',
  about: 'What is in each step, and how far along',
  words: 'pipeline stages steps order progress left right funnel',
  lack: 'Drag notes into a step',
  path: 'M3 5h4l2 7l-2 7H3l2-7zM10 5h4l2 7l-2 7h-4l2-7zM17 5h2l2 7l-2 7h-2l2-7z',
  fit: function (rows) {
    return prHas(rows, function (r) {
      return r.order != null;
    });
  },
  sketch: function () {
    return [0, 1, 2, 3].map(function (c) {
      return [vpBox(8 + c * 37, 12, 34, 10, 'vp-c')].concat(
        [0, 1, 2].slice(0, 3 - (c % 3)).map(function (r) {
          return vpBox(10 + c * 37, 27 + r * 18, 30, 13, (c + r) % 2 ? 'vp-b' : 'vp-a');
        }),
      );
    });
  },
  render: function (scope) {
    var P = ppRead(scope),
      done = P.steps.filter(isDone).length,
      side = plSide(
        ppBoard(P),
        plWait(
          Object.assign(
            {
              key: 'pp:' + P.key,
              title: 'No step number yet',
              hint: 'Drag one into a step, or press it to put it in step ' + P.last + '.',
              rows: P.rows.filter(function (r) {
                return P.steps.indexOf(r) < 0;
              }),
              always: true,
              scope: scope,
              does: 'Put it in step ' + P.last + '.',
              open: function (r) {
                ppPut(P, r, P.last);
              },
            },
            ppDrag(P),
          ),
        ),
      );
    side.classList.add('pp-all');
    return sec(
      'Pipeline',
      h('p', {
        class: 'sowhat',
        text: P.steps.length
          ? nOf(P.steps.length, 'note', 'notes') + ' in ' + nOf(P.cols.length, 'step', 'steps') + ', ' + done + ' done.'
          : 'No steps yet. Drag a note into step 1.',
      }),
      h('p', { class: 'small mute', text: 'Loops are not drawn here. They are listed below.' }),
      side,
      ppBackwards(P),
    );
  },
});
