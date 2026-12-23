/* The Pages and elements panel, sections and pages (spec/41). A section can be taken off a page and kept. Deleting a
   section or a page for good keeps every note and item that was on it: they stay in the panel. */

/* ---------- the sections worth listing: every table, list and Kanban, and each canvas that is not one page's own ---------- */
function brSecList() {
  return CN.filter(function (c) {
    return c.kind !== 'board' || pagesShowing(c.id).length !== 1;
  });
}
function brSecOn(c) {
  var names = pagesShowing(c.id).map(function (p) {
    return p.name;
  });
  return names.length ? 'On ' + names.join(', ') : 'Not on a page';
}
var BR_SEC = { board: 'Canvas', table: 'Table', list: 'List', kanban: 'Kanban', spatial: 'Spatial' };
function brSecRow(c, ctx) {
  var pg = uiPage(),
    here = pg && (pg.containers || []).indexOf(c.id) >= 0,
    to = pagesShowing(c.id)[0],
    end = null;
  if (pg && ctx.can)
    end = h(
      'button',
      {
        type: 'button',
        class: 'tk-bradd' + (here ? ' tk-broff' : ''),
        'data-k': (here ? 'off:' : 'add:') + c.id,
        'aria-label': (here ? 'Remove ' + c.name + ' from' : 'Add ' + c.name + ' to') + ' this page',
        title: here ? 'Remove from this page' : 'Add to this page',
        onclick: function () {
          if (here) hideBlock(pg, c.id);
          else brSecAdd(pg, c);
        },
      },
      icon(here ? 'done' : 'plus', 18),
    );
  return h(
    'li',
    null,
    h(
      'div',
      { class: 'tk-brrow', style: '--d:0', 'data-sec': c.id },
      brArrow(c.id, false, '', null),
      h(
        'button',
        {
          type: 'button',
          class: 'tk-brname',
          'data-k': 'e:' + c.id,
          onclick: function () {
            if (uiPhone()) brShow(false);
            if (here) return;
            if (to) openPage(to.id);
            else focusOn(c.id);
          },
        },
        h('span', { class: 'tk-brt', text: c.name }),
        h('span', {
          class: 'tk-brsub',
          text: (BR_SEC[c.kind] || c.kind) + ' \u00b7 ' + (here ? 'On this page' : brSecOn(c)),
        }),
      ),
      end,
      ctx.can
        ? brDots(c.id, c.name, function (r) {
            var gone = function () {
              brSectionDelete(c);
            };
            brMenu(c.id, c.name, brSecOn(c), r, [['Delete', 'delete', gone]]);
          })
        : null,
    ),
  );
}
function brSections(ctx) {
  var list = brSecList().filter(function (c) {
    return !BR.q || brHit(BR.q, c.name);
  });
  if (!list.length) return null;
  return h(
    'section',
    null,
    brHead('sections', 'Sections', list.length),
    BR.shut.sections && !BR.q
      ? null
      : h(
          'ul',
          null,
          list.map(function (c) {
            return brSecRow(c, ctx);
          }),
        ),
  );
}
function brSecAdd(pg, c) {
  return elRun(
    function () {
      return [opUpd('pages', pg, { containers: (pg.containers || []).concat([c.id]) })];
    },
    'Add to this page',
    'Added "' + trunc(c.name, 50) + '" to this page.',
  )
    .then(render)
    .catch(handleErr);
}

/* ---------- deleting a section or a page for good ---------- */
/* What goes with a section: its drawings, pictures and frames, and the places on it. Its notes leave it and are kept,
   and so are the links between things that stay. */
function brSectionOps(cid, taken) {
  var on = EL.filter(function (e) {
      return (e.container || 'main') === cid;
    }),
    gone = {},
    ops = [];
  on.forEach(function (e) {
    if (e.type !== 'note' && e.type !== 'link') gone[e.id] = 1;
  });
  EL.forEach(function (e) {
    if (e.type === 'card' && e.refId === cid) gone[e.id] = 1;
  });
  EL.forEach(function (e) {
    if (e.type === 'link' && (gone[e.from] || gone[e.to] || e.from === cid || e.to === cid)) gone[e.id] = 1;
    else if (e.type === 'link' && (e.container || 'main') === cid)
      ops.push(opUpd('boardels', e, { container: 'main' }));
    else if (e.type === 'note' && noteOn(e, { cid: cid })) ops = ops.concat(noteLeaveOps(e.id, [cid], taken));
  });
  var moved = {};
  ops.forEach(function (op) {
    if (op.del) moved[gwPathRec(op.del).id] = 1;
  });
  var pick = function (k, list) {
    return list.map(function (o) {
      return { k: k, o: o };
    });
  };
  return ops.concat(
    dropOps(
      pick(
        'els',
        EL.filter(function (e) {
          return gone[e.id];
        }),
      ).concat(
        pick(
          'lay',
          LY.filter(function (l) {
            return l.container === cid && !moved[l.id];
          }),
        ),
        pick(
          'cms',
          CM.filter(function (m) {
            return m.target === cid;
          }),
        ),
        pick('cns', [recNow('containers', cid)]),
      ),
    ),
  );
}
/* what stays, for the message */
function brKept(cids) {
  var seen = {};
  cids.forEach(function (cid) {
    if ((cById(cid) || {}).kind === 'board')
      Object.keys(brHere({ cid: cid, filter: cById(cid).filter || {} })).forEach(function (id) {
        seen[id] = 1;
      });
  });
  var n = Object.keys(seen).length;
  if (!n) return '';
  return n === 1
    ? ' The note on it stays in Pages and notes.'
    : ' The ' + n + ' notes on it stay in Pages and notes.';
}
function brGone(ops, label, msg) {
  return elRun(
    function () {
      return ops;
    },
    label,
    msg,
  )
    .then(function () {
      S.sel = '';
      S.multi = [];
      bev('You used: ' + label);
    })
    .catch(handleErr);
}
function brSectionDelete(c) {
  var ps = pagesShowing(c.id),
    ops = brSectionOps(c.id, allBoxes(null, MAIN)).concat(
      ps.map(function (p) {
        return opUpd('pages', p, {
          containers: p.containers.filter(function (x) {
            return x !== c.id;
          }),
        });
      }),
    ),
    name = '"' + trunc(c.name, 40) + '"';
  return brGone(ops, 'Delete section ' + name, 'Deleted ' + name + '.' + brKept([c.id])).then(render);
}
/* a page goes with the sections no other page shows; its sub-pages move up one level */
function brPageOps(p) {
  var own = (p.containers || []).filter(function (cid) {
      return recNow('containers', cid) && pagesShowing(cid).length === 1;
    }),
    taken = allBoxes(null, MAIN),
    ops = [],
    seen = {};
  own.forEach(function (cid) {
    ops = ops.concat(brSectionOps(cid, taken));
  });
  kidsOf(p.id).forEach(function (k) {
    ops.push(opUpd('pages', k, { parent: p.parent || '' }));
  });
  ops = ops.concat(dropOps(gwDependents('pages', p.id).concat([{ k: 'pgs', o: p }])));
  return {
    own: own,
    ops: ops.filter(function (op) {
      var k = op.del;
      if (!k) return true;
      if (seen[k]) return false;
      return (seen[k] = true);
    }),
  };
}
function brPageDelete(p) {
  var d = brPageOps(p),
    name = '"' + trunc(p.name, 40) + '"',
    next =
      pageById(p.parent) ||
      PG.find(function (x) {
        return x.id !== p.id;
      }),
    kept = brKept(d.own);
  return brGone(d.ops, 'Delete page ' + name, 'Deleted page ' + name + '.' + kept).then(function () {
    if (S.view !== 'pages' || S.page !== p.id) return render();
    if (next) return openPage(next.id);
    S.page = '';
    go('overview');
  });
}
function brPageDots(p, ctx) {
  if (!ctx.can) return null;
  return brDots(p.id, p.name, function (r) {
    var up = pageById(p.parent),
      gone = function () {
        brPageDelete(p);
      };
    brMenu(p.id, p.name, up ? 'Page inside ' + up.name : 'Page', r, [['Delete page', 'delete', gone]]);
  });
}
