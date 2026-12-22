/* ---------- Outline: edit each line where it is (spec/36). ----------
 Every line of the Outline can be edited in place: the page and sub-page names, section names, item names and
 notes. The ⋯ beside an item or note opens its details. An item with a card body has a ▸ that shows its headings.
 Show everything there lists every block, and each heading and text block edits in place too. */
function olName(c, id, field, label, text, multi, show, none) {
  return edEdit({
    key: c + ':' + id + ':' + field,
    label: label,
    text: text,
    empty: none || (multi ? '(empty note)' : ''),
    multi: multi,
    show: show,
    save: function (v) {
      var f = {};
      f[field] = v;
      return edSave(c, id, f, 'Edited ' + label.toLowerCase());
    },
  });
}
/* one card block as an Outline line */
function olBlock(id, r, b) {
  if (b.t === 'heading' || b.t === 'text')
    return h(
      'li',
      { class: 'olBlock t-' + b.t },
      edEdit({
        key: 'card:' + id + ':' + b.id,
        label: b.t === 'heading' ? 'Heading' : 'Text',
        text: b.text,
        empty: '(empty)',
        multi: b.t === 'text',
        save: function (v) {
          return cardSet(id, b.id, { text: v });
        },
      }),
    );
  if (b.t === 'el') {
    var e = elmOf(b.e);
    return h('li', { class: 'olBlock mute', text: e ? e.text.split('\n')[0] : '' });
  }
  var f = cardField(r, b.f),
    v = cardValue(r, f);
  if (!f) return null;
  return h(
    'li',
    { class: 'olBlock t-field' },
    h('button', {
      type: 'button',
      class: 'btn ghost small',
      text: f.label + ': ' + (v === '' ? '\u2013' : v === true ? 'yes' : v === false ? 'no' : String(v).split('\n')[0]),
      onclick: function () {
        cardOpen(id, b.id);
      },
    }),
  );
}
/* the ▸ under an item with a card body: headings first, everything on request */
function olCard(i) {
  var body = Array.isArray(i.body) ? i.body : [];
  if (!body.length) return [];
  var st = ED.exp[i.id] || 0,
    tog = h('button', {
      type: 'button',
      class: 'btn ghost small olTog',
      'aria-expanded': st ? 'true' : 'false',
      'aria-label': (st ? 'Hide' : 'Show') + ' the card of ' + i.name,
      text: st ? '\u25be' : '\u25b8',
      onclick: function () {
        ED.exp[i.id] = st ? 0 : 1;
        render();
      },
    });
  if (!st) return [tog];
  var shown = body.filter(function (b) {
    return st === 2 || b.t === 'heading';
  });
  var all =
    st === 1 && shown.length < body.length
      ? h(
          'li',
          null,
          h('button', {
            type: 'button',
            class: 'btn ghost small',
            text: 'Show everything',
            onclick: function () {
              ED.exp[i.id] = 2;
              render();
            },
          }),
        )
      : null;
  return [
    tog,
    h(
      'ul',
      { class: 'olCard' },
      shown.map(function (b) {
        return olBlock(i.id, i, b);
      }),
      all,
    ),
  ];
}
function olItem(i) {
  return h(
    'li',
    { class: 'olItem', 'data-id': i.id },
    h(
      'span',
      { class: 'olLabel' },
      i.ref ? h('span', { class: 'mute', text: i.ref + ' ' }) : null,
      olName('items', i.id, 'name', 'Name', i.name),
    ),
    ' ',
    pill(i.status || 'not checked'),
    edMore(i.id, 'items', i.name),
    olCard(i),
  );
}
function olNote(n) {
  return h(
    'li',
    { class: 'olNote mute', 'data-id': n.id },
    h('span', { class: 'olLabel' }, 'Note: ', olName('boardels', n.id, 'text', 'Note', n.text || '', true, noteText(n), noWords(n))),
    edMore(n.id, 'boardels', noteText(n)),
  );
}
outlineOf = function (pg, depth) {
  var li = h('li', null, h(depth ? 'b' : 'strong', null, olName('pages', pg.id, 'name', 'Page name', pg.name)));
  var ul = h('ul', null);
  pageParts(pg).forEach(function (p) {
    var one = function (e) {
      var li = e.kind
          ? olItem(e)
          : isImg(e)
            ? h('li', { class: 'mute', 'data-id': e.id }, 'Picture: ' + imgLabel(e))
            : olNote(e),
        k = p.c.kind === 'board' ? elmKids(e.id).map(partRec).filter(Boolean) : [];
      /* an element's parts sit under it, as in the reading order (50i) */
      if (k.length) li.append(h('ul', null, k.map(one)));
      return li;
    };
    /* a canvas in the page's reading order (50c), its groups as branches; other sections as they list their rows */
    var inner = h(
      'ul',
      null,
      p.c.kind === 'board'
        ? ordCanvas(pg, p.c).blocks.map(function (b) {
            return b.g ? h('li', null, h('span', { text: b.g.label || 'Group' }), h('ul', null, b.els.map(one))) : b.els.map(one);
          })
        : p.items.concat(p.notes).map(one),
    );
    if (!inner.children.length)
      inner.append(h('li', { class: 'mute', text: tvEx() ? 'Nothing here matches the filter' : 'Empty' }));
    var name = p.c.builtin
      ? h('span', { text: p.c.name })
      : olName('containers', p.c.id, 'name', 'Section name', p.c.name);
    var kind = h('span', { class: 'mute', text: ' (' + (VIEWKINDS[p.c.kind] || p.c.kind) + ')' });
    ul.append(h('li', null, h('span', { class: 'olLabel' }, name, kind), inner));
  });
  if (depth < 6)
    kidsOf(pg.id).forEach(function (k) {
      ul.append(outlineOf(k, depth + 1));
    });
  if (ul.children.length) li.append(ul);
  return li;
};

if (window.__calls && window.__store)
  window.__ol = {
    setMode: function (pid, m) {
      setPmode(pid, m);
    },
  };
