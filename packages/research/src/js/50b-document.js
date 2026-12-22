/* The Document view (spec/41): a page read from top to bottom, like a written document. Each section is a heading.
   Each note, item and picture shows in full, in the page's reading order. It is built from the page each time. */
regView('document', {
  label: 'Document',
  scope: 'page',
  rank: 15,
  render: function (sc, pg) {
    return docView(pg);
  },
});
/* the reading order: the page's placements, then anything not placed yet, in the order it was made */
function docOrder(pg, list) {
  var at = {};
  placementsOn(pg.id).forEach(function (p, i) {
    if (at[p.el.id] == null) at[p.el.id] = i;
  });
  return list
    .map(function (e, i) {
      return { e: e, k: at[e.id] == null ? 1e6 + i : at[e.id] };
    })
    .sort(function (a, b) {
      return a.k - b.k;
    })
    .map(function (x) {
      return x.e;
    });
}
function docEdit(label, fn) {
  return h('button', {
    type: 'button',
    class: 'btn small ghost tk-docedit',
    text: 'Edit',
    'aria-label': 'Edit ' + label,
    onclick: fn,
  });
}
/* takes a note or an item off the page, as Delete does on the canvas */
function docOff(id, label, ctx) {
  if (!canChange(T) || !(itemById(id) ? itemCanLeave(id, ctx) : noteCanLeave(id, ctx))) return null;
  return h(
    'button',
    {
      type: 'button',
      class: 'btn small ghost tk-docoff',
      title: offLabel(),
      'aria-label': 'Remove ' + label + ' from this page',
      onclick: function () {
        uiDelete(id);
      },
    },
    icon('delete', 16),
  );
}
function docNote(n, ctx) {
  var t = String(n.text || '');
  return h(
    'div',
    { class: 'tk-docel', 'data-id': n.id },
    h('div', { class: 'tk-doctext' }, t.trim() ? mdDom(t) : h('p', { class: 'mute', text: '(empty note)' })),
    h(
      'div',
      { class: 'tk-docacts' },
      docEdit('note ' + noteText(n), function () {
        noteForm(n, 0, 0, ctx);
      }),
      docOff(n.id, 'note ' + noteText(n), ctx),
    ),
  );
}
function docItem(i, ctx) {
  var more = [i.owner, i.version ? ver(i.version) : ''].filter(Boolean).join(' \u00b7 ');
  return h(
    'div',
    { class: 'tk-docel', 'data-id': i.id },
    h(
      'div',
      { class: 'tk-doctext' },
      h('p', null, h('b', { text: nameCode(i) }), ' ', pill(i.status || 'not checked')),
      more ? h('p', { class: 'small mute', text: more }) : null,
      i.definition ? h('p', { text: i.definition }) : null,
      i.note ? mdDom(i.note) : null,
    ),
    h(
      'div',
      { class: 'tk-docacts' },
      docEdit(i.name, function () {
        itemForm(i.kind, i);
      }),
      docOff(i.id, i.name, ctx),
    ),
  );
}
function docImage(m) {
  var w = Math.min(680, imgW(m)),
    hh = Math.round(w / imgAspect(m)),
    pic = s(
      'svg',
      { viewBox: '0 0 ' + w + ' ' + hh, width: w, height: hh, role: 'img', 'aria-label': m.alt || imgLabel(m) },
      imgPic(m, w, hh),
    );
  return h('figure', { class: 'tk-docel tk-docpic', 'data-id': m.id }, pic, h('figcaption', { text: imgLabel(m) }));
}
function docEl(e, ctx) {
  if (e.kind) return docItem(e, ctx);
  return isImg(e) ? docImage(e) : docNote(e, ctx);
}
/* a canvas as prose: what sits in no group first, then each group under its own heading */
function docCanvas(pg, c) {
  var E = elemsOf(c),
    all = docOrder(pg, E.notes.concat(imgsIn(E.ctx), E.items)).filter(function (e) {
      return !bHidden(E.ctx, e.id);
    }),
    left = {},
    ink = inksIn(E.ctx).length,
    out = [];
  all.forEach(function (e) {
    left[e.id] = e;
  });
  var take = function (ids) {
    return all.filter(function (e) {
      var mine = left[e.id] && ids.indexOf(e.id) >= 0;
      if (mine) delete left[e.id];
      return mine;
    });
  };
  /* the outer groups come first, so a group inside a group stays under the outer one's heading */
  var groups = groupsIn(E.ctx)
    .map(function (g) {
      return { g: g, ids: leaves(g) };
    })
    .sort(function (a, b) {
      return b.ids.length - a.ids.length;
    })
    .map(function (x) {
      return { g: x.g, els: take(x.ids) };
    })
    .filter(function (x) {
      return x.els.length;
    });
  var draw1 = function (e) {
    return docEl(e, E.ctx);
  };
  out = all
    .filter(function (e) {
      return left[e.id];
    })
    .map(draw1);
  docOrder(
    pg,
    groups.map(function (x) {
      return x.els[0];
    }),
  ).forEach(function (first) {
    var x = groups.find(function (y) {
      return y.els[0] === first;
    });
    out.push(h('h3', { text: x.g.label || 'Group' }));
    out = out.concat(x.els.map(draw1));
  });
  if (!all.length) out.push(h('p', { class: 'empty', text: 'Nothing here yet.' }));
  if (ink)
    out.push(
      h('p', { class: 'small mute', text: nOf(ink, 'pen stroke is', 'pen strokes are') + ' on the canvas only.' }),
    );
  return out;
}
function docView(pg) {
  var shown = (pg.containers || []).filter(function (cid) {
      return cById(cid) && !pHidden(pg.id, cid);
    }),
    kids = kidsOf(pg.id),
    root = h('article', {
      class: 'card tk-doc',
      'data-ctx': 'page',
      'data-id': pg.id,
      'aria-label': 'Document: ' + pg.name,
    });
  root.append(h('h1', { text: pg.name }));
  shown.forEach(function (cid) {
    var c = cById(cid);
    /* a page's own canvas needs no heading of its own: the page's name already says it */
    if (shown.length > 1 || c.kind !== 'board') root.append(h('h2', { text: c.name }));
    if (c.kind === 'board') root.append.apply(root, docCanvas(pg, c));
    else root.append(renderView(c, viewOf(pg, c)));
  });
  if (!shown.length) root.append(h('p', { class: 'empty', text: 'This page shows no sections yet.' }));
  if (kids.length)
    root.append(
      h('h2', { text: 'Sub-pages' }),
      h(
        'ul',
        { class: 'tk-dockids' },
        kids.map(function (k) {
          return h(
            'li',
            null,
            h('a', {
              href: '#pages',
              onclick: function (e) {
                e.preventDefault();
                openPage(k.id);
              },
              text: k.name,
            }),
          );
        }),
      ),
    );
  return root;
}
