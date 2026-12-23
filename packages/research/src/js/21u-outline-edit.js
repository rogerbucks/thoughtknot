/* ---------- Outline: edit each line where it is (spec/36). ----------
 Every line of the Outline can be edited in place: the page and sub-page names, section, group and item names, and
 notes. Its branches open and close by level (21zq) and its lines move (21zr). The ⋯ beside an item or note opens its details. An item with a card body has a ▸ that shows its headings.
 Show everything there lists every block, and each heading and text block edits in place too. */
function olName(c, id, field, label, text, multi, show, none) {
  if (!canChange(T)) return h('span', { text: show || text || none || '' });
  var line = edEdit({
    key: c + ':' + id + ':' + field,
    label: label,
    text: text,
    empty: none || (multi ? '(empty note)' : ''),
    multi: multi,
    show: show,
    save: function (v) {
      var f = {};
      f[field] = v;
      /* a move pressed while the box was open waits for this save (21zr) */
      return (OL.busy = edSave(c, id, f, 'Edited ' + label.toLowerCase()));
    },
  });
  line.setAttribute('data-mv', 'ol:' + c + ':' + id);
  return olCaretAt(line, String(text || ''));
}
/* A click puts the caret where it was made. A click that ends a text selection does not open the box. */
function olCaretAt(line, text) {
  var at = null;
  line.addEventListener('pointerdown', function (e) {
    var p = document.caretPositionFromPoint
        ? document.caretPositionFromPoint(e.clientX, e.clientY)
        : document.caretRangeFromPoint && document.caretRangeFromPoint(e.clientX, e.clientY),
      node = p && (p.offsetNode || p.startContainer);
    at = node && line.contains(node) ? (p.offsetNode ? p.offset : p.startOffset) : line.textContent.length;
  });
  line.addEventListener(
    'click',
    function (e) {
      var s = window.getSelection();
      if (e.detail && s && !s.isCollapsed && line.contains(s.anchorNode)) e.stopImmediatePropagation();
    },
    true,
  );
  line.addEventListener('click', function (e) {
    var box = ED.open;
    if (!e.detail || at == null || !box || !box.setSelectionRange) return;
    /* a note's line shows its first words, which can start after a Markdown mark */
    var i = Math.min(text.length, at + Math.max(0, text.indexOf(line.textContent.slice(0, 12))));
    box.setSelectionRange(i, i);
  });
  return line;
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
/* the words of an item, a note or a picture */
function olWords(e) {
  if (e.kind)
    return [
      h(
        'span',
        { class: 'olLabel' },
        e.ref ? h('span', { class: 'mute', text: e.ref + ' ' }) : null,
        olName('items', e.id, 'name', 'Name', e.name),
      ),
      ' ',
      pill(e.status || 'not checked'),
    ];
  if (isImg(e)) return [h('span', { class: 'olLabel', text: 'Picture: ' + imgLabel(e) })];
  return [
    h(
      'span',
      { class: 'olLabel' },
      'Note: ',
      olName('boardels', e.id, 'text', 'Note', e.text || '', true, noteText(e), noWords(e)),
    ),
  ];
}
/* an item, a note or a picture as one line, with its parts under it, as in the reading order (50i) */
function olEl(e, n) {
  var kids = n.board && !isImg(e) ? elmKids(e.id).map(partRec).filter(Boolean) : [];
  Object.assign(n, {
    k: 'el',
    id: e.id,
    img: isImg(e),
    name: e.kind ? nameCode(e) : isImg(e) ? imgLabel(e) : noteText(e),
  });
  return olBranch(n, {
    cls: e.kind ? 'olItem' : 'olNote mute',
    words: olWords(e),
    more: isImg(e) ? null : edMore(e.id, e.kind ? 'items' : 'boardels', e.kind ? e.name : noteText(e)),
    after: e.kind ? olCard(e) : null,
    count: kids.length,
    kids: function () {
      return kids.map(function (k, i) {
        return olEl(k, { board: true, pid: n.pid, cid: n.cid, g: n.g, par: e.id, up: n, i: i, list: kids });
      });
    },
  });
}
/* a canvas in the page's reading order (50c): what is in no group, then each group as a branch */
function olCanvas(pg, c) {
  var blocks = ordCanvas(pg, c).blocks,
    els = function (b, bi) {
      return b.els.map(function (e, i) {
        var g = b.g ? b.g.id : '';
        return olEl(e, { board: true, pid: pg.id, cid: c.id, g: g, i: i, list: b.els, bi: bi, bn: blocks.length });
      });
    };
  return blocks.map(function (b, bi) {
    /* at the level of groups, what is in no group folds into a line of its own */
    if (!b.g && (olLevel() !== 2 || olByDepth() || !b.els.length)) return els(b, bi);
    var n = { k: b.g ? 'group' : 'loose', id: b.g ? b.g.id : c.id, pid: pg.id, cid: c.id, board: true };
    n.name = b.g ? b.g.label || 'Group' : blocks.length > 1 ? 'Not in a group' : 'Notes';
    Object.assign(n, { i: bi - 1, list: blocks.slice(1) });
    return olBranch(n, {
      words: b.g
        ? olName('boardels', b.g.id, 'label', 'Group name', n.name)
        : h('span', { class: 'mute', text: n.name }),
      count: b.els.length,
      kids: function () {
        return els(b, bi);
      },
    });
  });
}
function olSection(pg, p, i, list) {
  var c = p.c,
    board = c.kind === 'board',
    rows = board ? null : c.kind === 'kanban' ? p.items.concat(p.notes) : orderRows(c, p.items.concat(p.notes)),
    n = { k: 'sec', id: c.id, cid: c.id, pid: pg.id, board: board, name: c.name, i: i, list: list };
  return olBranch(n, {
    words: h(
      'span',
      { class: 'olLabel' },
      c.builtin ? h('span', { text: c.name }) : olName('containers', c.id, 'name', 'Section name', c.name),
      h('span', { class: 'mute', text: ' (' + (VIEWKINDS[c.kind] || c.kind) + ')' }),
    ),
    count: board ? ordCanvas(pg, c).size : rows.length,
    kids: function () {
      return board
        ? olCanvas(pg, c)
        : rows.map(function (e, i) {
            return olEl(e, { pid: pg.id, cid: c.id, g: '', i: i, list: rows });
          });
    },
    none: tvEx() ? 'Nothing here matches the filter' : 'Empty',
  });
}
outlineOf = function (pg, depth, i, list) {
  if (!depth) OL.root = pg.id;
  var parts = pageParts(pg),
    subs = depth < 50 ? kidsOf(pg.id) : [];
  return olBranch(
    { k: 'page', id: pg.id, pid: pg.id, name: pg.name, top: !depth, all: !!pg.all, i: i, list: list },
    {
      words: h(depth ? 'b' : 'strong', null, pg.all ? pg.name : olName('pages', pg.id, 'name', 'Page name', pg.name)),
      count: parts.length + subs.length,
      kids: function () {
        return parts
          .map(function (p, i) {
            return olSection(pg, p, i, parts);
          })
          .concat(
            subs.map(function (k, i) {
              return outlineOf(k, depth + 1, i, subs);
            }),
          );
      },
    },
  );
};

if (window.__calls && window.__store)
  window.__ol = {
    setMode: function (pid, m) {
      setPmode(pid, m);
    },
  };
