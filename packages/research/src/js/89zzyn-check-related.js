/* ---------- The Check page: the items around the card (spec/58). ----------
   What points at this card sits on its left, and what it points at on its right, each with the words of the link. A
   press opens an item in the card, to read or edit, and leads back. */

/* {left, right}: lists of {item, verb} */
function ckAround(c) {
  var left = [],
    right = [],
    seen = {};
  var put1 = function (list, items, verb) {
    items.forEach(function (i) {
      if (!i || seen[i.id]) return;
      seen[i.id] = 1;
      list.push({ item: i, verb: verb });
    });
  };
  if (c.kind === 'f')
    R.forEach(function (r) {
      var out = r.from === c.rec.id,
        o = out || r.to === c.rec.id ? itemById(out ? r.to : r.from) : null,
        verb = r.label || 'relates to';
      if (o) (out ? right : left).push({ item: o, verb: out ? 'this ' + verb : verb + ' this' });
    });
  if (c.kind === 'q') {
    put1(left, itemsNamed(c.rec.text), 'named in this');
    put1(
      right,
      arr((c.rec.result || {}).items).map(function (x) {
        return findItem(x.name);
      }),
      'found for this',
    );
  }
  if (c.kind === 'g') {
    put1(right, itemsNamed(c.rec.where), 'this is about');
    put1(left, itemsNamed(c.rec.claim), 'named in this');
  }
  return { left: left, right: right };
}
function ckChip(x) {
  var on = CK.peek === x.item.id;
  return h(
    'button',
    {
      type: 'button',
      class: 'ck-chip',
      'aria-pressed': String(on),
      'data-ck': 'rel' + x.item.id,
      onclick: function () {
        CK.peek = on ? '' : x.item.id;
        CK.edit = null;
        render();
      },
    },
    h('span', { class: 'ck-verb', text: x.verb }),
    h('b', { text: vLabel(x.item) }),
    pill(x.item.status),
  );
}
/* One side of the card, or the row inside it on a small screen. Every item is there; a long list scrolls. */
function ckChips(list, name, cls) {
  if (!list.length) return null;
  var key = 'ck:' + CK.at + ':' + name;
  return scrolls(h('div', { class: 'ck-rel ' + cls }, growList(key, list, ckChip, { end: h('span') })), name);
}
/* A related item, opened in the card. */
function ckPeek(c, i) {
  var kind = { q: 'question', f: 'fact', g: 'finding' }[c.kind];
  return [
    h('div', null, pill(i.status)),
    ckTitle(vLabel(i), function () {
      ckEdit('items', i);
    }),
    h('p', { class: 'ck-says', text: i.definition || i.note || 'No definition yet.' }),
    h('p', { class: 'small mute', text: ctxWhat(i) }),
    h('div', { class: 'sp' }),
    h(
      'div',
      { class: 'ck-acts' },
      ckBtn('Back to the ' + kind, 'back', 'primary', function () {
        CK.peek = '';
        render();
      }),
      ckBtn('Edit', 'edit', '', function () {
        ckEdit('items', i);
      }),
    ),
  ];
}
