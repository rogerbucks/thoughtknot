/* ---------- Replay a path (spec/20). ---------- */
/* Every change of stage is in the record's change log (72). Replay walks one thing through the stages it has been in, one
   step at a time, with who moved it and when. It reads only; nothing here writes data. */
var REPLAY = { paces: { slow: 2400, normal: 1200, fast: 600 }, pace: 'normal' };
var REPLAY_OF = {
  plans: { field: 'stage', first: 'Backlog', order: STAGES },
  items: { field: 'status', first: 'not checked', order: ['not checked', 'my link', 'official'] },
  captures: { field: 'state', first: 'new', order: ['new', 'working', 'done', 'reviewed'] },
};
function replayName(c, v) {
  if (c === 'captures') return CAP_STATE[v] || v;
  if (c === 'items') return v.charAt(0).toUpperCase() + v.slice(1);
  return v;
}
/* the steps, oldest first: {to, at, by, ai}. The first one is where the thing began. */
function replaySteps(c, id) {
  var of = REPLAY_OF[c],
    d = of && provDoc(c, id),
    out = [];
  if (!d) return out;
  (d.entries || []).forEach(function (e) {
    var f = (e.f || {})[of.field],
      /* a new record's entry fills in every field, its workspace too */
      born = !!(e.f && e.f.topic && e.f.topic[0] == null);
    if (!out.length) {
      if (!f && !born) return;
      if (born) {
        out.push({ to: String((f && f[1]) || of.first), at: e.at, by: e.by, ai: e.src === 'ai' });
        return;
      }
      out.push({ to: String(f[0] || of.first), at: 0, by: '', ai: false });
    }
    if (f && String(f[1] || of.first) !== out[out.length - 1].to)
      out.push({ to: String(f[1] || of.first), at: e.at, by: e.by, ai: e.src === 'ai' });
  });
  return out;
}
/* the collection a thing with a stage is in, from its id */
function replayKind(id) {
  if (
    P.some(function (p) {
      return p.id === id;
    })
  )
    return 'plans';
  if (itemById(id)) return 'items';
  return (S.caps || []).some(function (x) {
    return x.id === id;
  })
    ? 'captures'
    : '';
}
function replayWords(c, s, n) {
  return (
    (n ? 'Moved to ' : 'Started at ') +
    replayName(c, s.to) +
    (s.at ? ', ' + fmtWhen(s.at) : '') +
    (s.by ? ', by ' + provWho(s.by) + (s.ai && s.by !== 'claude' ? ' with AI' : '') : '')
  );
}
/* the stages in a row, with an arc for each move, and a dot that runs along them */
function replayPicture(c, steps) {
  var order = REPLAY_OF[c].order.slice();
  steps.forEach(function (x) {
    if (order.indexOf(x.to) < 0) order.push(x.to);
  });
  var W = 120,
    GAP = 24,
    Y = 90,
    x = function (v) {
      return 10 + order.indexOf(v) * (W + GAP) + W / 2;
    },
    boxes = {},
    arcs = [],
    svg = s('svg', {
      viewBox: '0 0 ' + (20 + order.length * (W + GAP) - GAP) + ' 180',
      role: 'img',
      'aria-label':
        'Path: ' +
        steps
          .map(function (q) {
            return replayName(c, q.to);
          })
          .join(', then '),
    });
  order.forEach(function (v) {
    var g = s(
      'g',
      { class: 'rpbox', 'data-stage': v },
      s('rect', { x: x(v) - W / 2, y: Y - 20, width: W, height: 40, rx: 8 }),
      s('text', { x: x(v), y: Y + 5, 'text-anchor': 'middle', 'font-size': 14 }, replayName(c, v)),
    );
    boxes[v] = g;
    svg.append(g);
  });
  /* forward moves arc above the row, moves back arc below it */
  steps.forEach(function (st, n) {
    if (!n) return;
    var a = x(steps[n - 1].to),
      b = x(st.to),
      up = b > a ? -1 : 1,
      bend = Math.min(68, 28 + Math.abs(b - a) / 8),
      p = s('path', {
        class: 'rparc',
        d:
          'M' +
          a +
          ' ' +
          (Y + up * 20) +
          ' Q' +
          (a + b) / 2 +
          ' ' +
          (Y + up * (20 + bend)) +
          ' ' +
          b +
          ' ' +
          (Y + up * 20),
      });
    arcs[n] = p;
    svg.append(p);
  });
  var dot = s('circle', { class: 'rpdot', r: 7, cx: x(steps[0].to), cy: Y - 20 });
  svg.append(dot);
  return { svg: svg, boxes: boxes, arcs: arcs, dot: dot };
}
/* The dot goes along the arrow of step n, or straight to its end when the step is not played or motion is off. */
function replayDot(pic, steps, n, run) {
  cancelAnimationFrame(pic.frame);
  var arc = pic.arcs[n],
    put = function (k) {
      if (!arc) return;
      var q = arc.getPointAtLength(arc.getTotalLength() * k);
      pic.dot.setAttribute('cx', q.x);
      pic.dot.setAttribute('cy', q.y);
    };
  if (!n) {
    var r = pic.boxes[steps[0].to].firstChild;
    pic.dot.setAttribute('cx', +r.getAttribute('x') + 60);
    pic.dot.setAttribute('cy', r.getAttribute('y'));
    return;
  }
  if (!run || motionStill()) return put(1);
  var t0 = 0,
    ms = Math.min(700, REPLAY.paces[REPLAY.pace] * 0.7),
    go_ = function (t) {
      t0 = t0 || t;
      var k = Math.min(1, (t - t0) / ms);
      put(1 - Math.pow(1 - k, 3));
      if (k < 1 && pic.dot.isConnected) pic.frame = requestAnimationFrame(go_);
    };
  pic.frame = requestAnimationFrame(go_);
}
function replayPace() {
  var pace = h(
    'select',
    { 'aria-label': 'Pace' },
    Object.keys(REPLAY.paces).map(function (k) {
      return h('option', {
        value: k,
        text: k.charAt(0).toUpperCase() + k.slice(1),
        selected: k === REPLAY.pace || null,
      });
    }),
  );
  pace.onchange = function () {
    REPLAY.pace = pace.value;
  };
  return pace;
}
function replayShow(c, id, name) {
  var steps = replaySteps(c, id);
  if (steps.length < 2) {
    toast('It has not moved yet, so there is nothing to replay.');
    return;
  }
  var pic = replayPicture(c, steps),
    at = 0,
    timer = 0,
    signed = ((provDoc(c, id) || {}).signed || []).length,
    say = h('p', { class: 'rpsay', role: 'status' }),
    list = h(
      'ol',
      { class: 'rplist' },
      steps.map(function (x, n) {
        return h('li', { text: replayWords(c, x, n) });
      }),
    ),
    play = h('button', { type: 'button', class: 'btn primary', id: 'rpPlay', text: 'Play' }),
    pace = replayPace(),
    show = function (n, run) {
      at = n;
      Object.keys(pic.boxes).forEach(function (k) {
        pic.boxes[k].classList.toggle('on', k === steps[n].to);
      });
      pic.arcs.forEach(function (p, i) {
        p.classList.toggle('gone', i <= n);
        p.classList.toggle('on', i === n);
      });
      [].slice.call(list.children).forEach(function (li, i) {
        if (i === n) li.setAttribute('aria-current', 'step');
        else li.removeAttribute('aria-current');
      });
      say.textContent = 'Step ' + (n + 1) + ' of ' + steps.length + '. ' + replayWords(c, steps[n], n) + '.';
      replayDot(pic, steps, n, run);
    },
    stop = function () {
      clearTimeout(timer);
      timer = 0;
      play.textContent = at === steps.length - 1 ? 'Play again' : 'Play';
    },
    tick = function () {
      timer = setTimeout(function () {
        if (!play.isConnected || !dlg.open) return stop();
        show(at + 1, true);
        if (at < steps.length - 1) tick();
        else stop();
      }, REPLAY.paces[REPLAY.pace]);
    };
  play.onclick = function () {
    if (timer) return stop();
    if (at === steps.length - 1) show(0);
    play.textContent = 'Pause';
    tick();
  };
  var move = function (d) {
    return function () {
      stop();
      show(Math.max(0, Math.min(steps.length - 1, at + d)), true);
      stop();
    };
  };
  modal(
    'Path of ' + trunc(name || provLabel({ c: c, rid: id }), 80),
    h(
      'div',
      { class: 'rpview' },
      scrolls(h('div', { class: 'svgwrap' }, pic.svg), 'Picture: the path through the stages'),
      say,
      h(
        'div',
        { class: 'row' },
        btn('Back', move(-1)),
        play,
        btn('Forward', move(1)),
        h('label', { class: 'small' }, 'Pace ', pace),
      ),
      list,
      signed
        ? h('p', {
            class: 'small mute',
            text: 'Steps before the last sign-off are not kept one by one. History shows who made them.',
          })
        : null,
    ),
  );
  show(0);
}

/* ---------- where it is offered ---------- */
ctxAction({
  id: 'stage.replay',
  group: 'b',
  label: 'Replay its path',
  when: function (t) {
    var c = t.id && replayKind(t.id);
    return !!c && replaySteps(c, t.id).length > 1;
  },
  run: function (t) {
    replayShow(replayKind(t.id), t.id);
  },
});
/* The column a card just reached lights up once. Its place is found again after each drawing, so nothing is kept. */
function replayPulse(ids) {
  if (motionStill()) return;
  ids.forEach(function (id) {
    document.querySelectorAll('#view .kcol [data-id="' + CSS.escape(id) + '"]').forEach(function (card) {
      var col = card.closest('.kcol');
      if (!col.animate) return;
      col.setAttribute('data-reached', id);
      var a = col.animate([{ boxShadow: '0 0 0 3px var(--accent)' }, { boxShadow: '0 0 0 3px transparent' }], {
        duration: 1200,
        easing: 'ease-out',
      });
      a.onfinish = function () {
        col.removeAttribute('data-reached');
      };
    });
  });
}
(function () {
  /* a card can be pressed for its menu, and its history leads to the path */
  var body = cBody;
  cBody = function () {
    var el = body.apply(this, arguments);
    if (el && el.querySelectorAll)
      el.querySelectorAll('.kcard[data-id]').forEach(function (k) {
        if (!k.hasAttribute('data-ctx')) ctxMark(k, 'plan', k.getAttribute('data-id'));
      });
    return el;
  };
  var after = motionAfter;
  motionAfter = function () {
    var was = MOTION.prev,
      where = MOTION.where,
      r = after.apply(this, arguments);
    if (was && where === MOTION.where)
      replayPulse(
        P.filter(function (p) {
          return stageChanged(was[p.id], MOTION.prev[p.id]);
        })
          .slice(0, MOTION.most)
          .map(function (p) {
            return p.id;
          }),
      );
    return r;
  };
  var panel = provPanel;
  provPanel = function (c, id, name) {
    var r = panel.apply(this, arguments);
    if (REPLAY_OF[c] && replaySteps(c, id).length > 1)
      dlg.querySelector('.stack').firstElementChild.after(
        h(
          'div',
          { class: 'row' },
          btn('Replay its path', function () {
            replayShow(c, id, name);
          }),
        ),
      );
    return r;
  };
})();
