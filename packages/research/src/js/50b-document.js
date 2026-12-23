/* The Document view (spec/41): a page read from top to bottom, like a written document. Each section is a heading.
   Each note, item and picture shows in full, in the page's reading order (50c). It is built from the page each
   time. The buttons and the drag that change the order are in 50d. */
regView('document', {
  label: 'Document',
  scope: 'page',
  rank: 15,
  render: function (sc, pg) {
    return docView(pg);
  },
});
function docEdit(label, fn, id) {
  return h(
    'button',
    {
      type: 'button',
      class: 'btn small ghost tk-docedit',
      title: 'Edit',
      'aria-label': 'Edit ' + label,
      'data-mv': id ? id + ':edit' : null,
      onclick: function () {
        fn();
      },
    },
    icon('edit', 16),
  );
}
/* the left margin: the grip that drags, then Edit */
function docLeft(edit, moves) {
  var grip = moves && canChange(T) ? docGrip() : null;
  return grip || edit ? h('div', { class: 'tk-docleft' }, grip, edit) : null;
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
function docNote(n, at) {
  /* a reader of the words alone (89zzb) passes no place */
  at = at || { ctx: null };
  var words = docNoteWords(n);
  return h(
    'div',
    { class: 'tk-docel', 'data-id': n.id, 'data-g': at.g, tabindex: '-1' },
    docLeft(canChange(T) ? docEdit('note ' + noteText(n), words.docType, n.id) : null, at.pg),
    h('div', { class: 'tk-doctext' }, words, prtOf(n, { live: true }), docPartEdit(n)),
    h(
      'div',
      { class: 'tk-docacts' },
      at.pg ? docMove(n.id, noteText(n), at) : null,
      edMore(n.id, 'boardels', noteText(n)),
      docOff(n.id, 'note ' + noteText(n), at.ctx),
    ),
  );
}
function docItem(i, at) {
  var more = [i.owner, i.version ? ver(i.version) : ''].filter(Boolean).join(' \u00b7 ');
  return h(
    'div',
    { class: 'tk-docel', 'data-id': i.id, 'data-g': at.g, tabindex: '-1' },
    docLeft(
      docEdit(i.name, function () {
        itemForm(i.kind, i);
      }),
      at.pg,
    ),
    h(
      'div',
      { class: 'tk-doctext' },
      h('p', null, docItemWords(i, 'name'), ' ', pill(i.status || 'not checked')),
      more ? h('p', { class: 'small mute', text: more }) : null,
      i.definition ? docItemWords(i, 'definition') : null,
      prtOf(i, { live: true }),
      docPartEdit(i),
    ),
    h('div', { class: 'tk-docacts' }, docMove(i.id, i.name, at), docOff(i.id, i.name, at.ctx)),
  );
}
function docImage(m, at) {
  var w = Math.min(680, imgW(m)),
    hh = Math.round(w / imgAspect(m)),
    pic = s(
      'svg',
      { viewBox: '0 0 ' + w + ' ' + hh, width: w, height: hh, role: 'img', 'aria-label': m.alt || imgLabel(m) },
      imgPic(m, w, hh),
    );
  return h(
    'figure',
    { class: 'tk-docel tk-docpic', 'data-id': m.id, 'data-g': at.g, tabindex: '-1' },
    docLeft(null, at.pg),
    pic,
    h('figcaption', { text: imgLabel(m) }),
    h('div', { class: 'tk-docacts' }, docMove(m.id, imgLabel(m), at)),
  );
}
/* at says where it sits: the page, the canvas and the group */
function docEl(e, at) {
  if (e.kind) return docItem(e, at);
  return isImg(e) ? docImage(e, at) : docNote(e, at);
}
/* the pen strokes of a canvas that only the canvas shows: the strokes of a named drawing show with it (89zzo) */
function docInkLeft(ctx) {
  return inksIn(ctx).filter(function (e) {
    return !(e.ig && itemById(e.ig));
  }).length;
}
function docInkLine(n) {
  return h('p', { class: 'small mute', text: nOf(n, 'pen stroke is', 'pen strokes are') + ' on the canvas only.' });
}
/* a canvas as prose: what sits in no group first, then each group under its own heading */
function docCanvas(pg, c) {
  var D = ordCanvas(pg, c),
    ink = docInkLeft(D.ctx),
    box = h('div', { class: 'tk-docsec', 'data-cid': c.id });
  D.blocks.forEach(function (b, i) {
    var gid = b.g ? b.g.id : '';
    if (b.g) box.append(docHead('h3', b.g.label || 'Group', docGroupMove(pg, c, gid, i, D.blocks.length), gid));
    var draw1 = function (e) {
      return docEl(e, { pg: pg, c: c, ctx: D.ctx, g: gid });
    };
    /* a template's parts get their headings in Document (89zzd) */
    (b.g ? docInGroup(b.g, b.els, draw1) : b.els.map(draw1)).forEach(function (n) {
      box.append(n);
    });
  });
  if (!D.size) box.append(h('p', { class: 'empty', text: 'Nothing here yet.' }));
  if (ink) box.append(docInkLine(ink));
  return box;
}
function docView(pg) {
  var shown = ordSections(pg),
    kids = kidsOf(pg.id),
    root = h('article', {
      class: 'card tk-doc',
      'data-ctx': 'page',
      'data-id': pg.id,
      'aria-label': 'Document: ' + pg.name,
      onpointerdown: docGrab,
    });
  root.append(docHead('h1', pg.name, docCanvasOrder(pg)));
  shown.forEach(function (c, i) {
    /* a page's own canvas needs no heading of its own: the page's name already says it */
    if (shown.length > 1 || c.kind !== 'board')
      root.append(docHead('h2', c.name, docSectionMove(pg, c, i, shown.length)));
    root.append(c.kind === 'board' ? docCanvas(pg, c) : renderView(c, viewOf(pg, c)));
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
