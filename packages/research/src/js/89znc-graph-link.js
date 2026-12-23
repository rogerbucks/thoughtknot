/* ---------- Graph, linking two elements by hand (spec/44) ----------
   Drag one dot onto another, or press Link to and find the other one (89zne). A link made here is the person's own
   ("My link"), never official. Its properties open beside the map (89znd) and are optional. */

/* what an element can be linked to: item to item, note to item, and notes on the same canvas */
function grLinks2(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (a.coll === 'items' && b.coll === 'items') return true;
  if (a.coll === 'boardels' && b.coll === 'items') return true;
  if (a.coll === 'items' && b.coll === 'boardels') return true;
  return a.coll === 'boardels' && b.coll === 'boardels' && a.sec === b.sec;
}
/* the change itself, and how to take it back */
function grLinkJob(a, b) {
  if (a.coll === 'items' && b.coll === 'items') {
    var rid = uid();
    return {
      made: rid,
      run: function () {
        return put('relations', rid, {
          topic: T.id,
          from: a.id,
          to: b.id,
          label: 'relates to',
          status: 'my link',
          by: 'you',
          createdAt: now(),
        });
      },
      undo: function () {
        return del('relations', rid);
      },
    };
  }
  if (a.coll === 'boardels' && b.coll === 'boardels') {
    var lid = uid();
    return {
      made: lid,
      run: function () {
        return put('boardels', lid, {
          topic: T.id,
          type: 'link',
          container: a.sec,
          from: a.id,
          to: b.id,
          label: '',
          by: 'you',
          createdAt: now(),
        });
      },
      undo: function () {
        return del('boardels', lid);
      },
    };
  }
  var n = a.coll === 'boardels' ? a : b,
    i = n === a ? b : a,
    was = n.rec.itemIds || (n.rec.itemId ? [n.rec.itemId] : []);
  return {
    run: function () {
      return patch('boardels', n.id, { itemIds: was.concat(i.id) });
    },
    undo: function () {
      return patch('boardels', n.id, { itemIds: was });
    },
  };
}
function grLink(v, a, b) {
  var st = v.M.st;
  grAim(st, '');
  grSettle();
  if (grTied(a.id)[b.id]) {
    toast('These two are already linked.');
    grShow(v);
    return Promise.resolve();
  }
  if (!grLinks2(a, b)) {
    toast('A link needs an item, or two notes on the same canvas.');
    grShow(v);
    return Promise.resolve();
  }
  var job = grLinkJob(a, b);
  st.sel = a.id;
  st.road = st.group = '';
  return job
    .run()
    .then(function () {
      toastUndo(
        v.M.C.by[b.id]
          ? 'Linked. Saved as your own link.'
          : 'Linked. The other element is on another page, so it is listed on this card.',
        job.undo,
      );
      st.made = job.made || '';
      render();
    })
    .catch(handleErr);
}

/* ---------- dragging one dot onto another ---------- */
/* A mouse or a pen drags at once. A finger scrolls the page as usual: on a phone, Link to does the same job.
   The page is not drawn again between the press and the release. Otherwise a change from elsewhere, such as Claude's
   check, would take the dot out of the person's hand. A draw that was held back happens on release. */
function grDrag(v, L, svg) {
  var from = null,
    line = null;
  var dotAt = function (e) {
    var t = document.elementFromPoint(e.clientX, e.clientY),
      g = t && t.closest && t.closest('.gr-n');
    return g && svg.contains(g) ? g : null;
  };
  var clear = function () {
    if (line) line.remove();
    line = null;
    svg.querySelectorAll('.gr-n.aim').forEach(function (x) {
      x.classList.remove('aim');
    });
  };
  svg.addEventListener('pointerdown', function (e) {
    var g = e.target.closest('.gr-n');
    if (!g || e.pointerType === 'touch' || e.button || S.dragging) return;
    from = { id: g.getAttribute('data-k').slice(2), x: e.clientX, y: e.clientY, at: e.pointerId };
    S.dragging = true;
    S.missed = false;
    hold(true);
  });
  svg.addEventListener('pointermove', function (e) {
    if (!from || e.pointerId !== from.at) return;
    if (!line) {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8) return;
      line = s('path', { class: 'gr-l on gr-drag' });
      svg.append(line);
      svg.setPointerCapture(e.pointerId);
    }
    var b = svg.getBoundingClientRect(),
      f = L.W / b.width,
      over = dotAt(e);
    line.setAttribute('d', 'M' + L.dots[from.id] + ' L' + [(e.clientX - b.left) * f, (e.clientY - b.top) * f]);
    svg.querySelectorAll('.gr-n.aim').forEach(function (x) {
      x.classList.remove('aim');
    });
    if (over && over.getAttribute('data-k') !== 'n:' + from.id) over.classList.add('aim');
  });
  var end = function (e, drop) {
    var was = from,
      drawn = line,
      over = drop && drawn ? dotAt(e) : null;
    from = null;
    S.dragging = false;
    hold(false);
    clear();
    /* after the click that follows this release, which needs the dot it was pressed on */
    if (S.missed) setTimeout(render, 0);
    if (!drawn) return;
    /* the press that ends a drag is not a click on the dot */
    var stop = function (c) {
      c.stopPropagation();
      c.preventDefault();
    };
    svg.addEventListener('click', stop, { capture: true, once: true });
    requestAnimationFrame(function () {
      svg.removeEventListener('click', stop, { capture: true });
    });
    var id = over && over.getAttribute('data-k').slice(2);
    if (id && id !== was.id) grLink(v, v.M.C.by[was.id], v.M.C.by[id]);
    else if (drop && !id) grDropOn(v, was.id, e);
  };
  /* the release is heard wherever it happens, so the page is never left held */
  var ended = function (e) {
    if (from && (e.pointerId == null || e.pointerId === from.at || e.type === 'contextmenu'))
      end(e, e.type === 'pointerup');
  };
  var hold = function (on) {
    ['pointerup', 'pointercancel', 'contextmenu', 'blur'].forEach(function (t) {
      window[on ? 'addEventListener' : 'removeEventListener'](t, ended, true);
    });
  };
}

/* ---------- an element nothing links to ---------- */
function grLone(v, e, bare) {
  var M = v.M,
    st = M.st,
    /* what is fine on its own is said for this page, so only a near step offers it */
    far = st.zoom === 'all' || st.zoom === 'out';
  return h(
    'div',
    { class: 'gr-lone' },
    bare
      ? h('p', { text: far ? 'Nothing shown here links to it yet.' : 'Nothing on this page links to it yet.' })
      : h('b', { text: e.full }),
    bare || !e.text || e.text === e.full ? null : h('p', { class: 'small', text: e.text }),
    h(
      'div',
      { class: 'row' },
      e.coll !== 'plans' && !bare
        ? btn('Link to\u2026', function () {
            grAim(st, st.aim === e.id ? '' : e.id);
            grShow(v);
            grFindFocus(v);
          })
        : null,
      far
        ? null
        : btn('Fine on its own', function () {
            grSetAlone(v, grAlone(M.pg.id).concat(e.id), 'Marked as fine on its own.');
          }),
    ),
    st.aim === e.id && !bare ? grLinkTo(v, e) : null,
  );
}
