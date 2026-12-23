/* ---------- Kanban of a page's own notes (spec/38) ----------
   A page with no Kanban section shows its notes and to-dos as cards, in the same columns. A to-do is in its stage. A
   note is in the column its "stage" property names. A note with none waits beside the columns. Drag it in, or press it
   to put it in the first column. */
function kbnRows(pid) {
  return planEls({ page: pid });
}
/* the column of one row, or '' when it is on none */
function kbnStage(r) {
  if (r.ref.c === 'plans') return r.rec.stage || STAGES[0];
  var p = propOf(r.rec, ['stage']),
    v = p ? String(p.v).trim().toLowerCase() : '';
  return (
    STAGES.find(function (s) {
      return s.toLowerCase() === v;
    }) || ''
  );
}
function kbnPut(r, stage) {
  if (kbnStage(r) === stage) return;
  var own = r.ref.c === 'plans',
    p = own ? null : propOf(r.rec, ['stage']),
    src = own ? 'own:stage' : p ? p.src : 'p:stage';
  S.pvFocus = r.ref.id;
  plSet(
    [{ row: r, role: 'stage', src: src, value: stage }],
    '"' + trunc(r.title, 40) + '" ' + (stage ? 'is in ' + stage : 'is off the Kanban'),
  );
}
var KBN_DRAG = {
  over: function (x, y) {
    var at = document.elementFromPoint(x, y),
      col = at && at.closest('#view .kbn .kcol, #view .kbn-wait .pl-wait');
    if (!col) return null;
    var st = col.getAttribute('data-stage') || '';
    return { el: col, say: st || 'Take it off', stage: st };
  },
  drop: function (r, hit) {
    if (hit.stage || r.ref.c !== 'plans') kbnPut(r, hit.stage);
  },
};
function kbnCard(r, st) {
  var i = STAGES.indexOf(st),
    step = function (to, sign, label) {
      var b = btn(sign, function () {
        kbnPut(r, to);
      });
      b.setAttribute('aria-label', label + ': ' + r.title);
      b.title = label;
      return b;
    },
    card = h(
      'div',
      { class: 'kcard', 'data-id': r.ref.id, tabindex: '-1' },
      h('p', null, h('span', { class: 'pl-grip', 'aria-hidden': 'true' }), r.title),
      h(
        'div',
        { class: 'acts' },
        i > 0
          ? step(STAGES[i - 1], '\u2190', 'Move to ' + STAGES[i - 1])
          : r.ref.c === 'plans'
            ? null
            : step('', '\u00d7', 'Take off the Kanban'),
        i < STAGES.length - 1 ? step(STAGES[i + 1], '\u2192', 'Move to ' + STAGES[i + 1]) : null,
      ),
    );
  card.addEventListener(
    'pointerdown',
    function (e) {
      /* a press on a button is not a drag */
      if (e.target.closest('button')) e.stopImmediatePropagation();
    },
    true,
  );
  plDrag(card, KBN_DRAG, r);
  if (S.pvFocus === r.ref.id)
    setTimeout(function () {
      if (card.isConnected && S.pvFocus === r.ref.id && !dlg.open) card.focus({ preventScroll: true });
      S.pvFocus = '';
    }, 0);
  return card;
}
function kbnView(pg) {
  var rows = kbnRows(pg.id),
    wait = rows.filter(function (r) {
      return !kbnStage(r);
    }),
    board = h(
      'div',
      { class: 'kanban kbn', tabindex: '0', role: 'region', 'aria-label': 'Kanban columns' },
      STAGES.map(function (st) {
        var list = rows.filter(function (r) {
          return kbnStage(r) === st;
        });
        return h(
          'div',
          { class: 'kcol', 'data-stage': st },
          h('h3', { text: st + ' (' + list.length + ')' }),
          growList(
            'kbn:' + pg.id + ':' + st,
            list,
            function (r) {
              return kbnCard(r, st);
            },
            { end: h('div') },
          ),
        );
      }),
    );
  var side = plSide(
    board,
    plWait(
      Object.assign(
        {
          key: 'kbn:' + pg.id,
          title: 'Not on the Kanban',
          hint: 'Drag one into a column, or press it to put it in ' + STAGES[0] + '.',
          rows: wait,
          always: true,
          scope: { page: pg.id },
          does: 'Put it in ' + STAGES[0] + '.',
          open: function (r) {
            kbnPut(r, STAGES[0]);
          },
        },
        KBN_DRAG,
      ),
    ),
  );
  side.classList.add('kbn-wait');
  return sec('Kanban', side);
}
