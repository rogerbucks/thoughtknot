/* The Pages and elements panel, taking off and deleting (spec/41). On a page, Delete only takes an element off that page.
   Deleting it for good is here, in the menu at the end of its row. That menu names the pages it is on. */

/* ---------- on this page: the tick takes it off again ---------- */
function brOffEnd(e, ctx) {
  var c = ctx.c,
    can = ctx.can && (e.note ? noteCanLeave(e.id, c) : itemCanLeave(e.id, c));
  if (!can) return h('span', { class: 'tk-brhere', title: 'On this canvas' }, icon('done', 18));
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-bradd tk-broff',
      'data-k': 'off:' + e.id,
      'aria-label': 'Remove ' + e.name + ' from this ' + (uiPage() ? 'page' : 'canvas'),
      title: offLabel(),
      onclick: function () {
        if (e.note) noteOff(e.id, c);
        else offItem(e.id, c);
      },
    },
    icon('done', 18),
  );
}

/* ---------- the menu at the end of a row ---------- */
function brDots(id, name, open) {
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-bradd tk-brdots',
      'data-k': 'more:' + id,
      'aria-haspopup': 'menu',
      'aria-label': 'More for ' + name,
      title: 'More',
      onclick: function (ev) {
        open(ev.currentTarget.getBoundingClientRect());
      },
    },
    icon('more', 18),
  );
}
function brMoreEnd(e, ctx) {
  if (!ctx.can) return null;
  return brDots(e.id, e.name, function (r) {
    var open = function () {
        if (e.note) noteForm(e.o, 0, 0, MAIN);
        else itemForm(e.o.kind, e.o);
      },
      gone = function () {
        brDelete(e);
      };
    brMenu(e.id, e.name, brPlaces(e.where), r, [
      ['Open', 'edit', open],
      [e.where.page.length > 1 ? 'Delete from all pages' : 'Delete', 'delete', gone],
    ]);
  });
}
/* acts: [label, icon, what it does]. `on` says where the thing is. */
function brMenu(id, name, on, r, acts) {
  var old = document.getElementById('tkBrMenu');
  if (old) old.remove();
  var box = h(
    'div',
    { id: 'tkBrMenu', popover: 'auto' },
    h('p', { class: 'tk-brmenuon', text: on }),
    h(
      'div',
      { role: 'menu', 'aria-label': 'Actions for ' + name },
      acts.map(function (a) {
        return h(
          'button',
          {
            type: 'button',
            role: 'menuitem',
            class: 'tk-sheetitem' + (a[1] === 'delete' ? ' tk-danger' : ''),
            onclick: function () {
              box.hidePopover();
              a[2]();
            },
          },
          icon(a[1], 20),
          h('span', { text: a[0] }),
        );
      }),
    ),
  );
  box.addEventListener('keydown', function (ev) {
    var all = [].slice.call(box.querySelectorAll('[role="menuitem"]')),
      step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
  });
  box.addEventListener('toggle', function (ev) {
    if (ev.newState !== 'closed') return;
    var inside = box.contains(document.activeElement) || document.activeElement === document.body,
      back = document.querySelector('#tkSide [data-k="more:' + CSS.escape(id) + '"]');
    box.remove();
    if (inside && back) back.focus();
  });
  document.body.append(box);
  box.showPopover();
  box.style.left = Math.max(8, Math.min(window.innerWidth - box.offsetWidth - 8, r.right - box.offsetWidth)) + 'px';
  box.style.top = Math.max(8, Math.min(window.innerHeight - box.offsetHeight - 8, r.bottom + 4)) + 'px';
  box.querySelector('[role="menuitem"]').focus();
}

/* ---------- deleting for good ---------- */
/* The element with everything that hangs on it: its links, relationships, places and comments, and its spot in a group.
   It is one change with one Undo, and the recycle bin keeps it. */
function brDeleteOps(id) {
  var on = {},
    mine = function (o) {
      return o.from === id || o.to === id;
    },
    pick = function (k, list) {
      return list.map(function (o) {
        return { k: k, o: o };
      });
    },
    links = EL.filter(function (x) {
      return x.type === 'link' && mine(x);
    });
  EL.forEach(function (g) {
    if (g.type === 'group') on[g.container || 'main'] = 1;
  });
  return brOnce(
    dropOps(
      pick('els', links).concat(
        pick('rels', R.filter(mine)),
        pick('lay', noteLays(id)),
        pick('lyt', layoutsOf(id)),
        pick(
          'cms',
          CM.filter(function (c) {
            return c.target === id;
          }),
        ),
      ),
    ).concat(
      groupLeaveOps([id], Object.keys(on)),
      brCascadeOps(id),
      dropOps([cvRec(id) ? { k: 'els', o: cvRec(id) } : { k: 'items', o: itemById(id) }]),
    ),
  );
}
/* what a delete through the gateway would also take (02a cascades): placements, contains links and parts held
   nowhere else. brOnce keeps one of each step. */
function brCascadeOps(id) {
  return dropOps(gwDependents(cvRec(id) ? 'boardels' : 'items', id));
}
function brOnce(ops) {
  var seen = {};
  return ops.filter(function (op) {
    if (!op.del) return true;
    if (seen[op.del]) return false;
    return (seen[op.del] = 1);
  });
}
function brDelete(e) {
  var was = e.where.page.length ? 'It was on ' + brPlaces(e.where).slice(3) + '.' : 'It was not on a page.';
  return elRun(
    function () {
      return brDeleteOps(e.id);
    },
    'Delete "' + trunc(e.name, 40) + '"',
    'Deleted "' + trunc(e.name, 40) + '". ' + was + ' The recycle bin keeps it for 30 days.',
  )
    .then(function () {
      S.sel = '';
      S.multi = [];
      bev('You deleted "' + trunc(e.name, 60) + '" everywhere');
      render();
    })
    .catch(handleErr);
}

/* ---------- hidden before Hide went (spec/05): named at the top, with one press to show it all again ---------- */
function brHid(c) {
  var out = {},
    here = brHere(c);
  if (c)
    bHiddenList(c).forEach(function (id) {
      if (here[id]) out[id] = 1;
    });
  return out;
}
function brUnhide(c, ids) {
  return saveBview(c, {
    hidden: bHiddenList(c).filter(function (id) {
      return ids.indexOf(id) < 0;
    }),
  });
}
function brHidNote(ctx) {
  var ids = Object.keys(ctx.hid);
  if (!ids.length) return null;
  var names = ids.map(function (id) {
    var n = cvRec(id);
    return '"' + (n ? brLine(n.text) : nameCode(itemById(id))) + '"';
  });
  return h(
    'div',
    { class: 'tk-brhid' },
    h('p', { text: 'Hidden on this canvas: ' + names.join(', ') + '.' }),
    h('button', {
      type: 'button',
      class: 'btn small',
      'data-k': 'unhide',
      text: 'Show',
      onclick: function () {
        brUnhide(ctx.c, ids);
      },
    }),
  );
}
if (window.__calls && window.__store)
  window.__bdel = {
    run: function (id) {
      return brDelete(brEl(itemById(id) || cvRec(id), brWhere()));
    },
  };
