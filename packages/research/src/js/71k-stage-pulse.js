/* ---------- a step that is done passes the work on (spec/20) ----------
 In the Workflow view, a step whose status changes lights up once. When it is now done, a dot runs once along each arrow
 to the next step, and that step lights up as the dot arrives. The words say the change as well. The status is the
 step's own, so this follows changes by the person, by Claude and by others. View only: nothing here writes data.
 Any picture can join in. Its steps carry data-id and data-status, and its arrows carry data-from and data-to. */
var PULSE = { ms: 900, was: null, where: '', runs: [] };
function pulseMap() {
  var m = {};
  document.querySelectorAll('#view svg [data-status][data-id]').forEach(function (g) {
    m[g.getAttribute('data-id')] = { say: g.getAttribute('data-status'), done: g.classList.contains('done') };
  });
  return m;
}
function pulseStep(id) {
  return document.querySelector('#view svg [data-status][data-id="' + CSS.escape(id) + '"]');
}
function pulseLight(id) {
  var g = pulseStep(id),
    box = g && g.querySelector('rect');
  if (!box || !box.animate) return;
  g.setAttribute('data-reached', '1');
  box.animate([{ stroke: 'var(--accent)', strokeWidth: '5px' }, {}], { duration: 1200, easing: 'ease-out' }).onfinish =
    function () {
      g.removeAttribute('data-reached');
    };
}
/* The arrow is looked up again for each frame, so a redraw on the way does not lose the dot. */
function pulseRun(from, to) {
  var t0 = 0,
    dot = null,
    over = false,
    end = function (lit) {
      if (over) return;
      over = true;
      if (dot) dot.remove();
      PULSE.runs = PULSE.runs.filter(function (f) {
        return f !== end;
      });
      if (lit === true) pulseLight(to);
    },
    frame = function (ts) {
      if (over) return;
      t0 = t0 || ts;
      var path = document.querySelector(
          '#view svg path[data-from="' + CSS.escape(from) + '"][data-to="' + CSS.escape(to) + '"]',
        ),
        f = Math.min(1, (ts - t0) / PULSE.ms);
      if (!path) return end();
      if (!dot || dot.parentNode !== path.parentNode) {
        if (dot) dot.remove();
        dot = svgEl('circle', { r: 6, class: 'wf-dot', 'aria-hidden': 'true' });
        path.parentNode.append(dot);
      }
      var p = path.getPointAtLength(path.getTotalLength() * (1 - Math.pow(1 - f, 2)));
      dot.setAttribute('cx', p.x);
      dot.setAttribute('cy', p.y);
      if (f < 1) requestAnimationFrame(frame);
      else end(true);
    };
  PULSE.runs.push(end);
  requestAnimationFrame(frame);
}
function pulseAfter() {
  var where = motionWhere() + '|' + pageViewOf(S.page || ''),
    was = PULSE.where === where ? PULSE.was : null,
    is = pulseMap();
  PULSE.was = is;
  PULSE.where = where;
  if (!was) return;
  var ids = Object.keys(is).filter(function (id) {
    return was[id] && was[id].say !== is[id].say;
  });
  if (!ids.length || ids.length > MOTION.most) return;
  ids.forEach(function (id) {
    MOTION.notes[id] = { text: 'Now ' + (is[id].say || 'without a status'), until: Date.now() + MOTION.noteMs };
  });
  motionSay(
    ids
      .map(function (id) {
        return MOTION.notes[id].text;
      })
      .join('. ') + '.',
  );
  motionNotes();
  setTimeout(render, MOTION.noteMs + 50);
  if (motionStill()) return;
  ids.forEach(function (id) {
    pulseLight(id);
    if (is[id].done && !was[id].done)
      document.querySelectorAll('#view svg path[data-from="' + CSS.escape(id) + '"]').forEach(function (l) {
        pulseRun(id, l.getAttribute('data-to'));
      });
  });
}
(function () {
  var drawn = draw,
    stop = motionStop;
  draw = function () {
    var held = S.dragging,
      r = drawn.apply(this, arguments);
    if (!held) pulseAfter();
    return r;
  };
  /* a press ends every glide, and every dot on its way */
  motionStop = function () {
    PULSE.runs.slice().forEach(function (f) {
      f();
    });
    return stop.apply(this, arguments);
  };
})();
