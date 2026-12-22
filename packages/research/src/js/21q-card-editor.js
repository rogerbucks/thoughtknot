/* ---------- the card editor (spec/36) ----------
 One editor for a card's body: fields, headings and free text, in any order. Each change saves when you leave the
 box, with Undo. Escape keeps the words and leaves the box. Editing never makes anything official. */

/* the input for one field block, by its type */
function cardInput(f, v, label) {
  var a = { 'aria-label': label },
    inp;
  if (f.type === 'bool') {
    inp = h('input', Object.assign({ type: 'checkbox' }, a));
    inp.checked = v === true;
    return inp;
  }
  if (f.type === 'select' || f.type === 'item') {
    var opts =
      f.type === 'select'
        ? (f.options || []).map(function (o) {
            return [o, o];
          })
        : (I || []).map(function (i) {
            return [i.id, nameCode(i)];
          });
    inp = h(
      'select',
      a,
      [['', '\u2013']].concat(opts).map(function (o) {
        return h('option', { value: o[0], text: o[1] });
      }),
    );
  } else if (f.type === 'long') inp = h('textarea', Object.assign({ rows: 4 }, a));
  else {
    var t = f.type === 'number' || f.type === 'percent' ? 'number' : f.type === 'date' ? 'date' : 'text';
    inp = h('input', Object.assign({ type: t }, a));
  }
  inp.value = v == null ? '' : String(v);
  return inp;
}
function cardRead(f, inp) {
  if (f.type === 'bool') return inp.checked;
  var v = inp.value;
  if ((f.type === 'number' || f.type === 'percent') && v !== '') return Number(v);
  return v;
}
/* Escape keeps the words and leaves the box */
function cardKeys(inp) {
  inp.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    inp.blur();
  });
  return inp;
}
function cardSaved(p) {
  return p.then(function (log) {
    log = Array.isArray(log) ? log : WS.last && WS.last.log;
    if (log && log.length)
      toastUndo('Card saved.', function () {
        undoOps(log).catch(handleErr);
      });
  }, handleErr);
}
/* the editable part of one block */
function cardEditOf(id, r, b) {
  if (b.t === 'heading' || b.t === 'text') {
    var inp =
      b.t === 'heading'
        ? h('input', { type: 'text', class: 'tkCardHead', 'aria-label': 'Heading', value: b.text })
        : h('textarea', { rows: 3, 'aria-label': 'Text', text: b.text });
    if (b.t === 'text') inp.value = b.text;
    inp.addEventListener('change', function () {
      cardSaved(cardSet(id, b.id, { text: inp.value }));
    });
    return cardKeys(inp);
  }
  if (b.t === 'el') {
    var e = elmOf(b.e);
    return h('p', { class: 'tkCardEl', text: e ? e.text.split('\n')[0] : 'An element that is gone' });
  }
  if (CARD_KINDS[b.t]) return CARD_KINDS[b.t].edit(b);
  var f = cardField(r, b.f);
  if (!f) return h('p', { class: 'empty', text: 'A field this kind no longer has' });
  var fi = cardInput(f, cardValue(r, f), f.label);
  fi.addEventListener('change', function () {
    cardSaved(cardSet(id, b.id, { value: cardRead(f, fi) }));
  });
  return h('label', { class: 'fld' }, h('span', { text: f.label }), cardKeys(fi));
}
function cardTool(label, run) {
  return h('button', { class: 'btn ghost small', type: 'button', text: label, onclick: run });
}
/* the small buttons beside a block */
function cardTools(id, b, i, n) {
  var t = [
    i > 0
      ? cardTool('Up', function () {
          cardSaved(cardMove(id, b.id, i - 1));
        })
      : null,
    i < n - 1
      ? cardTool('Down', function () {
          cardSaved(cardMove(id, b.id, i + 1));
        })
      : null,
    cardTool('Copy link', function () {
      cardLink(id, b.id).then(function (ref) {
        var done = function () {
          toast('Link copied: ' + ref);
        };
        if (navigator.clipboard) navigator.clipboard.writeText(ref).then(done, done);
        else done();
      }, handleErr);
    }),
    b.t === 'heading' || b.t === 'text'
      ? cardTool('Make it an element', function () {
          cardSaved(cardPromote(id, b.id));
        })
      : null,
    cardTool('Remove', function () {
      cardSaved(cardDrop(id, b.id));
    }),
  ];
  return h('div', { class: 'tkCardTools', role: 'group', 'aria-label': 'Block actions' }, t);
}
function cardList(id) {
  var r = partRec(id),
    body = cardBody(id);
  return h(
    'ol',
    { class: 'tkCard', 'data-card': id },
    body.map(function (b, i) {
      return h(
        'li',
        { class: 'tkCardBlock t-' + b.t, 'data-block': b.id, id: 'blk-' + b.id },
        cardEditOf(id, r, b),
        cardTools(id, b, i, body.length),
      );
    }),
  );
}
/* buttons that add a block, and the fields of the kind not shown yet */
function cardAdders(id) {
  var r = partRec(id),
    used = {};
  cardBody(id).forEach(function (b) {
    if (b.t === 'field') used[b.f] = 1;
  });
  var free = cardFields(r).filter(function (f) {
    return !used[f.id];
  });
  var pick = h(
    'select',
    { 'aria-label': 'Add a field' },
    [h('option', { value: '', text: 'Add a field\u2026' })].concat(
      free.map(function (f) {
        return h('option', { value: f.id, text: f.label });
      }),
    ),
  );
  pick.addEventListener('change', function () {
    if (pick.value) cardSaved(cardAdd(id, { t: 'field', f: pick.value }));
  });
  return h(
    'div',
    { class: 'frow tkCardAdd' },
    h('button', {
      class: 'btn',
      type: 'button',
      text: 'Add heading',
      onclick: function () {
        cardSaved(cardAdd(id, { t: 'heading' }));
      },
    }),
    h('button', {
      class: 'btn',
      type: 'button',
      text: 'Add text',
      onclick: function () {
        cardSaved(cardAdd(id, { t: 'text' }));
      },
    }),
    free.length ? pick : null,
  );
}
function cardOpen(id, bid) {
  var e = elmOf(id);
  modal(
    e ? e.text.split('\n')[0] || 'Card' : 'Card',
    h('div', { class: 'tkCardBox', 'data-card': id }, cardList(id), cardAdders(id)),
  );
  var at = bid && dlg.querySelector('[data-block="' + bid + '"] input, [data-block="' + bid + '"] textarea');
  if (at) at.focus();
}
/* the open card follows the store, unless you are typing in it */
var cardRender = render;
render = function () {
  var r = cardRender.apply(this, arguments),
    box = dlg.open && dlg.querySelector('.tkCardBox');
  var a = document.activeElement;
  if (box && !(box.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) {
    var id = box.getAttribute('data-card');
    if (partRec(id)) box.replaceChildren(cardList(id), cardAdders(id));
  }
  return r;
};
var cardActs = uiActs;
uiActs = function (id, c) {
  var A = cardActs.apply(this, arguments),
    b = boxOf(id, c);
  if (!b || (b.kind !== 'note' && b.kind !== 'item') || tblOf(id)) return A;
  A.extra = (A.extra || []).concat([
    uiAct('details', 'Edit card', function () {
      uiMenuClose();
      cardOpen(id);
    }),
  ]);
  return A;
};

if (window.__calls && window.__store)
  window.__card = {
    body: cardBody,
    add: cardAdd,
    move: cardMove,
    drop: cardDrop,
    set: cardSet,
    link: cardLink,
    find: cardFind,
    promote: cardPromote,
    text: cardText,
    open: cardOpen,
  };
