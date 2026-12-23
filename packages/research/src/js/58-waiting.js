/* ---------- every view opens (spec/38) ----------
   A planning view never refuses to open. It draws what it can. What it can't place yet waits in a list beside the
   picture. Drag a name from the list into the picture, or press it, and the value is saved on the note, with Undo.
   This module has the list, the drag, the box that adds a note, and the rule that a redraw never eats typing. */
var PL = { range: {}, draft: {}, focus: '', cols: 0, down: false, missed: false };

/* the picture, with the list beside it (under it on a narrow screen) */
function plSide(main, aside) {
  if (!aside) return main;
  return h('div', { class: 'pl' }, h('div', { class: 'pl-main' }, main), aside);
}
/* o: {key, title, rows, hint, scope, open(row), over(x, y, row) -> {el, say} or null, drop(row, hit), line, on(row)} */
function plWait(o) {
  if (!o.rows.length && !o.always) return null;
  return h(
    'aside',
    { class: 'pl-wait', 'aria-label': o.title },
    h('h3', { text: o.title + (o.rows.length ? ' (' + o.rows.length + ')' : '') }),
    o.rows.length ? h('p', { class: 'small mute', text: o.hint }) : null,
    o.rows.length ? plChips(o) : null,
    plAdd(o.scope),
  );
}
function plChips(o) {
  return fullList(
    o.title,
    h(
      'ul',
      { class: 'pl-list' },
      growList(
        'wait:' + o.key,
        o.rows,
        function (r) {
          return h('li', null, plChip(o, r));
        },
        { first: 60 },
      ),
    ),
  );
}
function plChip(o, r) {
  var on = !!(o.on && o.on(r)),
    b = h(
      'button',
      {
        type: 'button',
        class: 'pl-chip' + (o.cls ? ' ' + o.cls : ''),
        'data-id': r.ref.id,
        'aria-pressed': o.on ? String(on) : null,
        'aria-label': r.title + (o.does ? '. ' + o.does : ''),
        onclick: function () {
          if (b._dragged) return (b._dragged = false);
          o.open(r);
        },
      },
      h('span', { class: 'pl-grip', 'aria-hidden': 'true' }),
      h('span', { text: r.title }),
    );
  plDrag(b, o, r);
  return b;
}

/* ---------- the drag ---------- */
/* A mouse or pen drags from anywhere on el. A finger drags from the grip only, so a swipe still scrolls.
   o.line draws an arrow from el to the pointer in place of the name that follows it. Escape cancels. */
function plDrag(el, o, row) {
  el.addEventListener('pointerdown', function (e) {
    if (e.button || (e.pointerType === 'touch' && !o.touch && !e.target.closest('.pl-grip'))) return;
    e.stopPropagation();
    el._dragged = false;
    /* no redraw under the hand, from the press on: a change that came in before the first move would end the drag */
    S.dragging = true;
    var ghost = null,
      over = false,
      hit = null,
      r0 = el.getBoundingClientRect(),
      from = [r0.left + r0.width / 2, r0.top + r0.height / 2];
    try {
      el.setPointerCapture(e.pointerId);
    } catch (x) {}
    var aim = function (next) {
      if (hit && hit.el) hit.el.classList.remove('pl-over');
      hit = next;
      if (hit && hit.el) hit.el.classList.add('pl-over');
    };
    var move = function (ev) {
      if (!ghost) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
        el._dragged = true;
        ghost = o.line ? plLine() : h('div', { class: 'pl-ghost' }, h('b', { text: trunc(row.title, 40) }), h('span'));
        document.body.append(ghost);
      }
      aim(o.over(ev.clientX, ev.clientY, row));
      if (o.line) ghost._to(from, [ev.clientX, ev.clientY]);
      else {
        ghost.style.transform = 'translate(' + (ev.clientX + 12) + 'px,' + (ev.clientY + 12) + 'px)';
        ghost.lastChild.textContent = hit ? hit.say : '';
        ghost.classList.toggle('on', !!hit);
      }
    };
    var stop = function () {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', stop);
      el.removeEventListener('lostpointercapture', stop);
      document.removeEventListener('keydown', esc, true);
      if (over) return;
      over = true;
      S.dragging = false;
      var late = function () {
        if (S.missed && !S.dragging) ((S.missed = false), render());
      };
      /* a plain press still has its click to come, so what waited is drawn after it */
      if (!ghost) return void setTimeout(late, 0);
      ghost.remove();
      ghost = null;
      late();
    };
    var up = function (ev) {
      var was = ghost && o.over(ev.clientX, ev.clientY, row);
      aim(null);
      stop();
      if (was) o.drop(row, was);
    };
    var esc = function (ev) {
      if (ev.key !== 'Escape' || !ghost) return;
      ev.preventDefault();
      ev.stopPropagation();
      aim(null);
      stop();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('lostpointercapture', stop);
    document.addEventListener('keydown', esc, true);
  });
}
function plLine() {
  var line = svgEl('line', { class: 'pl-arrow' }),
    dot = svgEl('circle', { r: 5, class: 'pl-tip' }),
    svg = svgEl('svg', { class: 'pl-lines', 'aria-hidden': 'true' });
  svg.append(line, dot);
  svg._to = function (a, b) {
    line.setAttribute('x1', a[0]);
    line.setAttribute('y1', a[1]);
    line.setAttribute('x2', b[0]);
    line.setAttribute('y2', b[1]);
    dot.setAttribute('cx', b[0]);
    dot.setAttribute('cy', b[1]);
  };
  return svg;
}
/* where a point of the screen is in a drawing, in the drawing's own units; null outside what shows of it */
function plPoint(svg, x, y) {
  var r = svg.getBoundingClientRect(),
    box = (svg.closest('.tl-wrap') || svg).getBoundingClientRect(),
    k = r.width / svg.viewBox.baseVal.width || 1;
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  return { x: (x - r.left) / k, y: (y - r.top) / k };
}
/* saves what a view changed, and says so when it can't */
function plSet(changes, label) {
  return Promise.resolve()
    .then(function () {
      return setRoles(changes, label);
    })
    .catch(handleErr);
}

/* ---------- the dates a timeline shows ---------- */
/* While things wait for a date, the axis has room to drop them. It shows four weeks at least. With nothing dated it
   shows the next eight. The room stays after a drop, so the picture never jumps under the hand. */
function plRoom(key, spans, waiting) {
  var was = PL.range[key];
  if (!waiting && !was) return spans;
  var t = dayNum(today()),
    lo = t,
    hi = t + 56;
  if (spans.length) {
    lo = hi = spans[0].a;
    spans.forEach(function (s) {
      lo = Math.min(lo, s.a);
      hi = Math.max(hi, s.b);
    });
    hi = Math.max(hi, lo + 28);
  }
  /* one far date that was undone does not leave years of empty axis behind */
  if (was && was.b - was.a <= 2 * (hi - lo) + 56) ((lo = Math.min(lo, was.a)), (hi = Math.max(hi, was.b)));
  PL.range[key] = { a: lo, b: hi };
  return spans.concat({ a: lo, b: hi });
}

/* the frame a picture scrolls in. It takes the focus, so the arrow keys scroll it even while it is empty. */
function plFrame(label, svg) {
  return h('div', { class: 'tl-wrap', tabindex: '0', role: 'region', 'aria-label': label + ' picture' }, svg);
}
/* where a dragged name would land: the day under the pointer. A to-do gets it as its due date, a note as its start. */
function tlOver(sc) {
  return function (x, y, r) {
    var svg = document.querySelector('#view svg.tl'),
      p = svg && plPoint(svg, x, y);
    if (!p) return null;
    var d = fromDay(Math.max(sc.lo, Math.round(sc.lo + p.x / sc.ppd))),
      due = r.ref.c === 'plans';
    return { el: svg, say: (due ? 'Due ' : '') + dayLabel(d), role: due ? 'end' : 'start', day: d };
  };
}

/* ---------- a new note from any view ---------- */
/* The changes that put a note on the page's first canvas, under what is there. A page with no canvas gets one. */
function plNoteOps(pg, text, more) {
  var c = (pg.containers || [])
      .filter(function (cid) {
        return !pHidden(pg.id, cid);
      })
      .map(cById)
      .find(function (x) {
        return x && x.kind === 'board';
      }),
    ops = [],
    cid = c ? c.id : uid(),
    at = { x: 40, y: 80 };
  if (!c)
    ops.push(
      opNew('containers', pg.topic, cid, {
        topic: pg.topic,
        name: pg.name + ' canvas',
        kind: 'board',
        filter: {},
        createdAt: now(),
      }),
      opUpd('pages', pg, { containers: (pg.containers || []).concat(cid) }),
    );
  else {
    var bs = boardBoxes({ cid: cid, filter: c.filter || {} }).filter(Boolean);
    bs.forEach(function (b, i) {
      at = { x: i ? Math.min(at.x, b.x) : b.x, y: Math.max(i ? at.y : 0, b.y + b.h + 24) };
    });
  }
  var rec = {
    topic: pg.topic,
    type: 'note',
    container: cid,
    text: text,
    x: Math.round(at.x),
    y: Math.round(at.y),
    by: 'you',
    uid: S.me || '',
    createdAt: now(),
  };
  return ops.concat(elAdd(uid(), Object.assign(rec, more || {})));
}
function plAdd(scope) {
  var pg = scope && scope.page && pageById(scope.page);
  /* a stand-in for all the pages has no canvas of its own to add to */
  if (!pg || pg.all) return null;
  var inp = h('input', { type: 'text', placeholder: 'Add a note', 'aria-label': 'Add a note', 'data-k': 'pl.add' });
  plFocus(inp, 'add:' + pg.id);
  return h(
    'form',
    {
      class: 'pl-add',
      'data-pltype': plAt(),
      onsubmit: function (e) {
        e.preventDefault();
        var text = inp.value.trim();
        if (!text) return;
        inp.value = '';
        Promise.resolve()
          .then(function () {
            return opsRun(plNoteOps(pageById(pg.id), text), 'Added "' + trunc(text, 40) + '"');
          })
          .catch(function (err) {
            /* the words are not lost */
            var box = document.querySelector('.pl-add input');
            if (box && !box.value) box.value = text;
            handleErr(err);
          });
      },
    },
    inp,
  );
}

/* ---------- typing and redraws ---------- */
/* a box that had the focus has it again after a redraw */
function plFocus(el, key) {
  el.addEventListener('focus', function () {
    PL.focus = key;
  });
  el.addEventListener('blur', function () {
    setTimeout(function () {
      if (el.isConnected && PL.focus === key && document.activeElement !== el) PL.focus = '';
    }, 0);
  });
  if (PL.focus === key)
    setTimeout(function () {
      if (el.isConnected && !dlg.open) el.focus({ preventScroll: true });
    }, 0);
}
/* the place on show: typing on another page or view never holds this one back */
function plAt() {
  return [S.topicId, S.view, S.page, S.page ? pmodeOf(S.page) : ''].join('/');
}
/* draws now, also when the hand is still in a box of the view */
function plDraw() {
  var a = document.activeElement;
  if (a && a.closest && a.closest('[data-pltype]')) a.blur();
  draw();
}
/* true while someone types in a view: the redraw waits until they leave the row */
function plTyping() {
  var a = document.activeElement,
    box = a && a.closest && a.closest('[data-pltype]');
  return (
    !!box &&
    box.getAttribute('data-pltype') === plAt() &&
    [].slice.call(box.querySelectorAll('input')).some(function (i) {
      return !!i.value;
    })
  );
}
(function () {
  var keep0 = grKeep;
  grKeep = function () {
    if (plTyping()) return (PL.missed = true);
    PL.missed = false;
    return keep0.apply(this, arguments);
  };
  document.addEventListener(
    'pointerdown',
    function () {
      PL.down = true;
    },
    true,
  );
  ['pointerup', 'pointercancel'].forEach(function (t) {
    document.addEventListener(
      t,
      function () {
        PL.down = false;
      },
      true,
    );
  });
  /* the redraw that waited comes once the press that left the box is done, so the press still finds its button */
  document.addEventListener('focusout', function () {
    if (!PL.missed) return;
    if (PL.down) document.addEventListener('pointerup', plLate, { once: true });
    else plLate();
  });
})();
function plLate() {
  setTimeout(function () {
    if (PL.missed && !plTyping()) render();
  }, 0);
}
