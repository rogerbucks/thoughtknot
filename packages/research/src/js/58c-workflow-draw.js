/* ---------- Workflow, drawing the arrows (spec/38) ----------
   Drag from a note, or from the dot on a step, to the note that comes next. Or press one and then the other. The arrow
   is a "next" link. Between two notes with a kind, or two on one canvas, it is the link the canvas shows.
   Otherwise the first note names the second in its "next" property. */
function wfTitle(r) {
  return '"' + trunc(r.title, 40) + '"';
}
/* the changes that make b the next step after a */
function wfLinkOps(a, b) {
  var c = a.ref.c;
  if (c === 'items' && b.ref.c === 'items')
    return [
      opNew('relations', a.rec.topic, uid(), {
        topic: a.rec.topic,
        from: a.ref.id,
        to: b.ref.id,
        label: 'next',
        status: 'my link',
        note: '',
        by: 'you',
        createdAt: now(),
      }),
    ];
  if (c === 'boardels' && b.ref.c === 'boardels' && (a.rec.container || 'main') === (b.rec.container || 'main'))
    return [
      elAdd(uid(), {
        topic: a.rec.topic,
        type: 'link',
        container: a.rec.container || 'main',
        from: a.ref.id,
        to: b.ref.id,
        label: 'next',
        by: 'you',
        createdAt: now(),
      }),
    ];
  return [opUpd(c, a.rec, roleFields(a, 'next', a.next.concat(b.ref.id)))];
}
function wfLink(rows, from, to) {
  var by = function (id) {
      return rows.find(function (r) {
        return r.ref.id === id;
      });
    },
    a = by(from),
    b = by(to);
  S.wfFrom = '';
  if (!a || !b || a === b) return render();
  if (
    rowLinks(rows).some(function (l) {
      return l.kind === 'next' && l.from === a && l.to === b;
    })
  ) {
    toast(wfTitle(a) + ' already leads to ' + wfTitle(b) + '.');
    return render();
  }
  Promise.resolve()
    .then(function () {
      return opsRun(wfLinkOps(a, b), wfTitle(a) + ' leads to ' + wfTitle(b));
    })
    .catch(handleErr);
}
/* press one note, then the one that comes next; the same one twice lets go */
function wfPick(rows, id) {
  if (S.wfFrom && S.wfFrom !== id) return wfLink(rows, S.wfFrom, id);
  S.wfFrom = S.wfFrom ? '' : id;
  S.pvFocus = id;
  render();
}
document.addEventListener(
  'keydown',
  function (e) {
    if (e.key !== 'Escape' || !S.wfFrom || dlg.open) return;
    e.preventDefault();
    e.stopPropagation();
    S.wfFrom = '';
    render();
  },
  true,
);
/* how a drag finds the note under it */
function wfDrag(rows) {
  return {
    line: true,
    over: function (x, y, r) {
      var at = document.elementFromPoint(x, y),
        el = at && at.closest('#view .wf-step, #view .wf-chip');
      return el && el.getAttribute('data-id') !== r.ref.id ? { el: el, say: '' } : null;
    },
    drop: function (r, hit) {
      wfLink(rows, r.ref.id, hit.el.getAttribute('data-id'));
    },
  };
}
/* the dot on the right of a step, to draw an arrow from */
function wfOut(rows, s, x, y) {
  var g = svgEl('g', { class: 'wf-out', 'aria-hidden': 'true' }),
    tip = svgEl('title', {});
  tip.textContent = 'Drag to the next step';
  g.append(
    tip,
    svgEl('circle', { cx: x, cy: y, r: 15, class: 'wf-outhit' }),
    svgEl('circle', { cx: x, cy: y, r: 5, class: 'wf-outdot' }),
  );
  plDrag(g, Object.assign({ touch: true }, wfDrag(rows)), s);
  return g;
}
function wfWait(rows, g, scope) {
  return plWait(
    Object.assign(
      {
        key: 'wf:' + scopeKey(scope),
        title: 'Not steps yet',
        hint: 'Drag from one to the note that comes next, or press one and then the other.',
        rows: rows.filter(function (r) {
          return g.steps.indexOf(r) < 0;
        }),
        always: !g.steps.length,
        scope: scope,
        cls: 'wf-chip',
        does: 'Press it, then the note that comes next.',
        on: function (r) {
          return S.wfFrom === r.ref.id;
        },
        open: function (r) {
          wfPick(rows, r.ref.id);
        },
      },
      wfDrag(rows),
    ),
  );
}
/* says what the next press does */
function wfSaying(rows) {
  var a =
    S.wfFrom &&
    rows.find(function (r) {
      return r.ref.id === S.wfFrom;
    });
  return a
    ? h('p', { class: 'wf-saying', role: 'status', text: wfTitle(a) + ' leads to\u2026 Press the next note.' })
    : null;
}

/* ---------- taking an arrow away ---------- */
function wfCut(l) {
  Promise.resolve()
    .then(function () {
      var label = wfTitle(l.from) + ' no longer leads to ' + wfTitle(l.to);
      if (!l.rel && !l.el)
        return setRoles(
          [
            {
              row: l.from,
              role: 'next',
              value: l.from.next.filter(function (t) {
                return t !== l.tok;
              }),
            },
          ],
          label,
        );
      var c = l.rel ? 'relations' : 'boardels',
        o = l.rel || l.el;
      return opsRun(dropOps([{ k: gwKey(c), o: o }].concat(gwDependents(c, o.id))), label);
    })
    .catch(handleErr);
}
function wfNexts(g, s, back) {
  return g.links
    .filter(function (l) {
      return l.from === s;
    })
    .map(function (l) {
      return h(
        'span',
        { class: 'wf-next' },
        l.to.title + (back.indexOf(l) >= 0 ? ' (loops back)' : ''),
        h('button', {
          type: 'button',
          class: 'linkbtn wf-cut',
          'aria-label': 'Take away the arrow from ' + s.title + ' to ' + l.to.title,
          title: 'Take away this arrow',
          text: '\u00d7',
          onclick: function () {
            wfCut(l);
          },
        }),
      );
    });
}

/* ---------- lanes ---------- */
/* the lanes in use, those added by hand, and last the one for steps with no actor */
function wfLanes(steps, rc) {
  var out = (rc.lanes || []).slice();
  steps.forEach(function (s) {
    if (s.actor && out.indexOf(s.actor) < 0) out.push(s.actor);
  });
  if (
    !out.length ||
    steps.some(function (s) {
      return !s.actor;
    })
  )
    out.push(WF_NO);
  return out;
}
function wfAddLane(key, rc, word) {
  var say = 'Add ' + (word || 'a lane');
  return btn(say, function () {
    openForm(
      say,
      [{ id: 'who', label: word ? 'Who it is' : 'Who does the steps in it', placeholder: 'Reviewer' }],
      'Add',
      function (v) {
        var who = String(v.who || '').trim();
        if (!who) throw new Error(word ? 'Say who it is.' : 'Say who the lane is for.');
        if ((rc.lanes || []).indexOf(who) < 0) setViewRecipe(key, 'workflow', { lanes: (rc.lanes || []).concat(who) });
      },
    );
  });
}
