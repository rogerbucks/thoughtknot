/* ---------- The Check page (spec/58). ----------
   The answer to "Ready to share?" is at the top, with the three steps to it. Under it is one card at a time. */
ICONS.shield = 'M12 3l7 3v6c0 4-3 7-7 9c-4-2-7-5-7-9V6z';
ICONS.back = 'M15 5l-7 7l7 7';
ICONS.forward = 'M9 5l7 7l-7 7';

/* Where there is no room beside the card, its related items sit inside it. */
function ckNarrow() {
  return window.innerWidth < 1100;
}
function ckInside(c) {
  if (!ckNarrow()) return null;
  var a = ckAround(c),
    all = a.left.concat(a.right);
  return all.length ? h('div', null, h('h4', { text: 'Related items' }), ckChips(all, 'Related items', 'row')) : null;
}
function ckStep(st, here, deck) {
  var cards = deck.filter(function (c) {
    return c.step === st.n;
  });
  return h(
    'button',
    {
      type: 'button',
      class: 'ck-step' + (st.done ? ' done' : '') + (here ? ' here' : ''),
      'aria-current': here ? 'step' : null,
      'data-ck': 'step' + st.n,
      disabled: cards.length ? null : true,
      onclick: function () {
        var open = ckLeft(deck)
          .concat(deck)
          .find(function (c) {
            return c.open && c.step === st.n;
          });
        ckMove((open || cards[0]).id);
        render();
      },
    },
    h('span', { class: 'ck-dot' }, st.done ? icon('done', 18) : String(st.n)),
    h('b', { text: st.name }),
    h('span', { class: 'small mute', text: st.state }),
  );
}
function ckTop(v, deck, at) {
  return h(
    'section',
    { class: 'card ck-top', 'aria-label': 'Ready to share?' },
    h(
      'div',
      { class: 'ck-verdict', role: 'status' },
      h(
        'span',
        { class: 'ck-badge' + (v.ready ? ' ok' : v.wait ? '' : ' todo') },
        icon(v.ready ? 'check' : 'shield', 26),
      ),
      h('div', null, h('h2', { text: v.title }), h('p', { class: 'mute' + (v.wait ? ' readywait' : ''), text: v.sub })),
    ),
    v.wait
      ? v.reload
        ? h(
            'div',
            null,
            ckBtn('Reload', 'reload', '', function () {
              location.reload();
            }),
          )
        : null
      : h(
          'div',
          { class: 'ck-steps' },
          ckSteps(deck).map(function (st) {
            return ckStep(st, at.step === st.n, deck);
          }),
        ),
  );
}
function ckGo(by) {
  var to = CK.deck && CK.deck[CK.idx + by];
  if (!to) return;
  ckMove(to.id);
  render();
}
function ckArrow(by) {
  var to = CK.deck[CK.idx + by];
  return h(
    'button',
    {
      type: 'button',
      class: 'ck-arrow',
      'aria-label': by < 0 ? 'Previous card' : 'Next card',
      'data-ck': by < 0 ? 'prev' : 'next',
      disabled: to ? null : true,
      onclick: function () {
        ckGo(by);
      },
    },
    icon(by < 0 ? 'back' : 'forward', 24),
  );
}
var CK_STEP = ['Result', 'Fill the gaps', 'Confirm facts', 'Challenge it'],
  CK_WORD = { q: 'Question', f: 'Fact', g: 'Finding' };
/* Which card this is among those of its sort */
function ckPlace(c, deck) {
  if (!CK_WORD[c.kind]) return '';
  var same = deck.filter(function (x) {
    return x.kind === c.kind;
  });
  return CK_WORD[c.kind] + ' ' + (same.indexOf(c) + 1) + ' of ' + same.length;
}
function ckHead(c, deck) {
  var place = ckPlace(c, deck),
    coll = { q: 'questions', f: 'items' }[c.kind];
  return [
    h(
      'div',
      { class: 'ck-head' },
      h('b', { text: CK_STEP[c.step] }),
      h('span', { class: 'sp' }),
      h('span', { class: 'mute', text: place }),
      coll && !CK.edit && !CK.peek
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn ghost ck-edit',
              'data-ck': 'edit',
              onclick: function () {
                ckEdit(coll, c.rec);
              },
            },
            icon('edit', 18),
            'Edit',
          )
        : null,
    ),
    h(
      'div',
      { class: 'ck-bar', 'aria-hidden': 'true' },
      h('div', { style: 'width:' + Math.round((100 * (CK.idx + 1)) / deck.length) + '%' }),
    ),
  ];
}
function ckCard(c, deck, cs, v) {
  var item = CK.peek && itemById(CK.peek);
  if (!item) CK.peek = '';
  var face = CK.edit
    ? ckForm()
    : item
      ? ckPeek(c, item)
      : { q: ckQuestion, f: ckFact, k: ckCheck, c: ckChallenge, g: ckFinding }[c.kind]
        ? { q: ckQuestion, f: ckFact, k: ckCheck, c: ckChallenge, g: ckFinding }[c.kind](c, deck)
        : ckEnd(deck, cs, v.ready);
  var x0 = null;
  return h(
    'section',
    {
      class: 'card ck-card',
      tabindex: '-1',
      'aria-label': [CK_STEP[c.step], ckPlace(c, deck)].filter(Boolean).join(', '),
      'data-card': c.id,
      onpointerdown: function (e) {
        x0 = e.pointerType === 'touch' && !e.target.closest('.ck-rel,textarea,input') ? e.clientX : null;
      },
      onpointerup: function (e) {
        var by = x0 === null ? 0 : e.clientX - x0;
        x0 = null;
        if (Math.abs(by) > 60 && !CK.edit) ckGo(by < 0 ? 1 : -1);
      },
    },
    ckHead(c, deck),
    face,
  );
}

regView('review', { label: 'Check', rank: 50 });
VIEWS.review = function () {
  if (!T) return noTopic();
  if (CK.ws !== T.id) ckReset();
  var cs = checks(),
    deck = (CK.deck = ckDeck(cs)),
    v = ckVerdict(deck);
  if (v.wait) return h('div', { class: 'stack ck' }, ckTop(v, deck, {}));
  var c = ckSettle(deck),
    around = ckNarrow() ? { left: [], right: [] } : ckAround(c);
  return h(
    'div',
    { class: 'stack ck' },
    ckTop(v, deck, c),
    h(
      'div',
      { class: 'ck-deck' },
      ckArrow(-1),
      ckChips(around.left, 'Points at this', 'left'),
      ckCard(c, deck, cs, v),
      ckChips(around.right, 'This points at', 'right'),
      ckArrow(1),
    ),
  );
};

/* The arrow keys move between cards, unless something that uses them has the focus. */
document.addEventListener('keydown', function (e) {
  var by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!by || S.view !== 'review' || CK.edit || dlg.open || e.defaultPrevented) return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  var t = e.target;
  if (t !== document.body && (!t.closest('.ck') || t.closest('textarea,input,select,.ck-rel'))) return;
  e.preventDefault();
  ckGo(by);
});
/* A redraw keeps the keyboard's place: on the same button when it is still there, else on the card. */
(function () {
  var d0 = draw;
  draw = function () {
    var a = document.activeElement,
      inside = S.view === 'review' && a && a.closest && a.closest('.ck'),
      key = inside && a.getAttribute('data-ck'),
      text = inside && a.tagName === 'TEXTAREA',
      from = text ? a.selectionStart : 0,
      to = text ? a.selectionEnd : 0,
      card = CK.at;
    var r = d0.apply(this, arguments);
    var first = CK.edit && CK.edit.first && document.querySelector('.ck-field :is(textarea,input)');
    if (first) {
      CK.edit.first = false;
      first.focus();
      return r;
    }
    if (!inside || a.isConnected || document.activeElement !== document.body || S.view !== 'review') return r;
    var same =
        key &&
        (card === CK.at || /^(prev|next|step)/.test(key)) &&
        document.querySelector('.ck [data-ck="' + CSS.escape(key) + '"]:not([disabled])'),
      el = same || document.querySelector('.ck-card');
    if (!el) return r;
    el.focus({ preventScroll: true });
    if (text && same) el.setSelectionRange(from, to);
    return r;
  };
})();
