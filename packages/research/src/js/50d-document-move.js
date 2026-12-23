/* ---------- moving things in Document (spec/41) ----------
   Each element, group and section has Up and Down, and an element can be dragged by its grip. Each move is one change
   with Undo. It writes the page's reading order (50c), so Outline and Slides follow. The canvas keeps its places. */

function ordRun(build, msg) {
  return elRun(build, msg, msg + '.')
    .then(render)
    .catch(handleErr);
}
/* a redraw keeps the focus on the same button (data-mv), so a second press of Up goes on from the first */
var docDraw = draw;
draw = function () {
  var was = document.activeElement,
    key = was && was.getAttribute && was.getAttribute('data-mv'),
    out = docDraw.apply(this, arguments);
  if (!key || document.contains(was)) return out;
  var b = document.querySelector('#view [data-mv="' + CSS.escape(key) + '"]');
  if (b && b.disabled) b = b.parentNode.querySelector('[data-mv]:not([disabled])');
  if (b) b.focus({ preventScroll: true });
  return out;
};
function docArrow(by, name, key, on, run) {
  var word = by < 0 ? 'up' : 'down',
    mv = key + ':' + word;
  return h(
    'button',
    {
      type: 'button',
      class: 'btn small ghost tk-docmv',
      title: 'Move ' + word,
      'aria-label': 'Move ' + name + ' ' + word,
      'data-mv': mv,
      disabled: !on,
      onclick: function () {
        ordRun(run, 'Moved ' + word);
      },
    },
    icon(word, 16),
  );
}
function docMove(id, name, at) {
  if (!canChange(T)) return null;
  var step = function (by) {
    var to = ordStep(at.pg, at.c, id, by);
    return docArrow(by, trunc(name, 40), id, !!to, function () {
      return ordMoveOps(at.pg, at.c, id, to.g, to.before);
    });
  };
  return [step(-1), step(1)];
}
function docGrip() {
  return h('span', { class: 'tk-docgrip', title: 'Drag to move', 'aria-hidden': 'true' }, icon('grip', 16));
}
function docGroupMove(pg, c, gid, i, n) {
  if (!canChange(T) || n < 3) return null;
  return [-1, 1].map(function (by) {
    var on = i + by > 0 && i + by < n;
    return docArrow(by, 'the group', gid, on, function () {
      return ordGroupOps(pg, c, gid, by);
    });
  });
}
function docSectionMove(pg, c, i, n) {
  if (!canChange(T) || n < 2) return null;
  return [-1, 1].map(function (by) {
    return docArrow(by, 'the section ' + c.name, c.id, i + by >= 0 && i + by < n, function () {
      return ordSectionOps(pg, c.id, by);
    });
  });
}
/* the order takes the canvas's places only when a person asks */
function docCanvasOrder(pg) {
  if (!canChange(T) || !ordCanvasOps(pg).length) return null;
  return h('button', {
    type: 'button',
    class: 'btn small ghost tk-docorder',
    title: 'Put everything in the order the canvas shows: from the top, and left to right',
    text: 'Use the canvas order',
    onclick: function () {
      ordRun(function () {
        return ordCanvasOps(pg);
      }, 'Now in the order of the canvas');
    },
  });
}
function docHead(tag, text, acts, gid) {
  var head = h(tag, { text: text });
  if (gid) head.setAttribute('data-gh', gid);
  if (!acts) return head;
  return h('div', { class: 'tk-dochead', tabindex: '-1' }, head, h('div', { class: 'tk-docacts' }, acts));
}

/* ---------- the drag ---------- */
/* where a height on the screen falls: which group, and before which element */
function docDropAt(box, y, id) {
  var list = [].slice.call(box.querySelectorAll('.tk-docel[data-id],[data-gh]')).filter(function (e) {
      return e.getAttribute('data-id') !== id;
    }),
    g = '',
    last = null;
  for (var i = 0; i < list.length; i++) {
    var e = list[i],
      r = e.getBoundingClientRect(),
      over = y < r.top + r.height / 2;
    if (e.hasAttribute('data-gh')) {
      if (over) return { g: g, before: null, y: r.top - 6 };
      g = e.getAttribute('data-gh');
    } else if (over) return { g: e.getAttribute('data-g') || '', before: e.getAttribute('data-id'), y: r.top - 6 };
    last = r;
  }
  return last && { g: g, before: null, y: last.bottom + 4 };
}
function docGrab(ev) {
  var grip = ev.target.closest && ev.target.closest('.tk-docgrip'),
    row = grip && grip.closest('.tk-docel'),
    box = row && row.closest('.tk-docsec');
  if (!box || ev.button) return;
  ev.preventDefault();
  var id = row.getAttribute('data-id'),
    pg = pageById(row.closest('.tk-doc').getAttribute('data-id')),
    c = cById(box.getAttribute('data-cid')),
    line = h('div', { class: 'tk-docline' }),
    to = null;
  document.body.append(line);
  row.classList.add('tk-docdrag');
  var move = function (e) {
      to = docDropAt(box, e.clientY, id);
      if (!to) return;
      var b = box.getBoundingClientRect();
      line.style.cssText = 'left:' + b.left + 'px;width:' + b.width + 'px;top:' + to.y + 'px';
      if (e.clientY < 90) window.scrollBy(0, -12);
      else if (e.clientY > innerHeight - 90) window.scrollBy(0, 12);
    },
    end = function (e) {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      document.removeEventListener('keydown', key, true);
      line.remove();
      row.classList.remove('tk-docdrag');
      if (!to || !e || e.type !== 'pointerup') return;
      var t = to;
      ordRun(function () {
        return ordMoveOps(pg, c, id, t.g, t.before);
      }, 'Moved');
    },
    key = function (e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', key, true);
}
