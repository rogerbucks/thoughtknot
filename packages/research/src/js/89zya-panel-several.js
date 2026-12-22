/* The Pages and elements panel, several at once (spec/41). Ctrl or Cmd and a press picks a row, and Shift picks a run
   of rows. The Select button does the same for a finger or the keyboard. The picked ones are dragged, added or taken
   off together, as one change with one Undo. */
ICONS.pick = 'M4 5h4v4H4zM4 15h4v4H4zM11 7h9M11 17h9M5 7l1 1 2-3';

/* what is picked, as a map; null when nothing is being picked. An element that is gone is forgotten. */
function brPickMap() {
  var P0 = BR.pick;
  if (!P0 || !T || P0.t !== T.id) return (BR.pick = null);
  P0.ids = P0.ids.filter(function (id) {
    return itemById(id) || cvRec(id);
  });
  return P0.ids.reduce(function (m, id) {
    m[id] = 1;
    return m;
  }, {});
}
function brPickStart() {
  if (!brPickMap()) BR.pick = { t: T.id, ids: [], last: '' };
  return BR.pick;
}
function brPickEnd() {
  var bar = document.querySelector('#tkSide .tk-brbar'),
    inside = bar && bar.contains(document.activeElement);
  BR.pick = null;
  brDraw();
  var b = document.getElementById('tkBrPick');
  if (inside && b) b.focus();
}
/* a press on a name; true when it picked instead of going there */
function brPickPress(id, ev) {
  if (!BR.pick && !(canChange(T) && (ev.ctrlKey || ev.metaKey || ev.shiftKey))) return false;
  var P0 = brPickStart(),
    i = P0.ids.indexOf(id);
  if (ev.shiftKey && P0.last) {
    var rows = [].map.call(document.querySelectorAll('#tkSide [data-el]'), function (r) {
        return r.getAttribute('data-el');
      }),
      a = rows.indexOf(P0.last),
      b = rows.indexOf(id);
    if (a >= 0)
      rows.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(function (x) {
        if (P0.ids.indexOf(x) < 0) P0.ids.push(x);
      });
    else if (i < 0) P0.ids.push(id);
  } else if (i < 0) P0.ids.push(id);
  else P0.ids.splice(i, 1);
  P0.last = id;
  brDraw();
  return true;
}
/* what a drag that starts on this row takes: every picked element that is not here yet, or this one alone */
function brPickDrag(id) {
  var map = brPickMap(),
    here = brHere(brTarget());
  if (!map || !map[id]) return [id];
  return BR.pick.ids.filter(function (x) {
    return !here[x];
  });
}
function brPickHint(ctx) {
  if (BR.pick.ids.length) return '';
  return ctx.c ? 'Press each element you want. Then add them together.' : 'Open a page to add elements to it.';
}
function brPickBtn() {
  return h(
    'button',
    {
      type: 'button',
      id: 'tkBrPick',
      class: 'tk-bradd',
      'aria-label': 'Select several',
      title: 'Select several',
      'aria-pressed': 'false',
      onclick: function () {
        if (BR.pick) return brPickEnd();
        brPickStart();
        brDraw();
      },
    },
    icon('pick', 18),
  );
}
/* the bar under the list: how many are picked, and what can be done with them */
function brPickDraw(side, ctx) {
  var bar = side.querySelector('.tk-brbar'),
    btn0 = side.querySelector('#tkBrPick'),
    was = bar.contains(document.activeElement) && document.activeElement.textContent;
  btn0.hidden = !ctx.can;
  btn0.setAttribute('aria-pressed', String(!!ctx.pick));
  bar.hidden = !ctx.pick;
  if (!ctx.pick) return bar.replaceChildren();
  var c = ctx.c,
    ids = BR.pick.ids,
    add = ids.filter(function (id) {
      return !ctx.here[id];
    }),
    off = ids.filter(function (id) {
      return c && ctx.here[id] && (cvRec(id) ? noteCanLeave(id, c) : itemCanLeave(id, c));
    }),
    one = function (label, cls, fn) {
      return h('button', { type: 'button', class: 'btn small' + cls, text: label, onclick: fn });
    };
  bar.replaceChildren.apply(
    bar,
    [
      h('span', { role: 'status', text: ids.length + ' picked' }),
      c && add.length
        ? one('Add ' + add.length + ' to this canvas', ' primary', function () {
            brAddMany(add, brTarget());
          })
        : null,
      off.length
        ? one('Remove ' + off.length + ' from this ' + (uiPage() ? 'page' : 'canvas'), '', function () {
            brPickEnd();
            cvDelete(off, brTarget());
          })
        : null,
      one('Done', ' ghost', brPickEnd),
    ].filter(Boolean),
  );
  if (!was) return;
  var back = [].find.call(bar.querySelectorAll('button'), function (b) {
    return b.textContent === was;
  });
  if (back) back.focus();
}

/* ---------- several onto a canvas ---------- */
/* rows of up to four, in the order they were picked; the places are measured from the top left */
function brBlock(ids) {
  var cols = Math.min(4, Math.ceil(Math.sqrt(ids.length))),
    x = 0,
    y = 0,
    tall = 0,
    out = { list: [], w: 0, h: 0 };
  ids.forEach(function (id, i) {
    var z = brSize(id);
    if (i && i % cols === 0) {
      y += tall + 24;
      x = tall = 0;
    }
    out.list.push({ id: id, x: x, y: y });
    tall = Math.max(tall, z.h);
    out.w = Math.max(out.w, x + z.w);
    out.h = Math.max(out.h, y + z.h);
    x += z.w + 24;
  });
  return out;
}
/* `at` is where the first one goes; without it, the whole block goes in the nearest free place */
function brAddMany(ids, c, at) {
  if (!c || !canChange(T)) return Promise.resolve();
  var here = brHere(c);
  ids = ids.filter(function (id) {
    return !here[id] && (itemById(id) || cvRec(id));
  });
  if (!ids.length) return Promise.resolve();
  if (ids.length === 1) {
    brPickEnd();
    return brAdd(ids[0], c, at);
  }
  var B = brBlock(ids),
    p = at || brSpot(c, B);
  B.list.forEach(function (o) {
    o.x += p.x;
    o.y += p.y;
  });
  return elRun(
    function () {
      return brPutOps(B.list, c);
    },
    'Add ' + ids.length + ' to canvas',
    'Added ' + ids.length + ' elements. They are the same ones, not copies.',
  )
    .then(function () {
      bev('You brought ' + ids.length + ' elements onto canvas "' + cName(c.cid) + '"');
      S.sel = '';
      S.multi = ids.slice();
      brPickEnd();
      var hid = ids.filter(function (id) {
        return bHidden(c, id);
      });
      if (hid.length) return brUnhide(c, hid);
      render();
    })
    .catch(handleErr);
}
