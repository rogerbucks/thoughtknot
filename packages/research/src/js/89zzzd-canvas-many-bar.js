/* Canvas, the bar for several picked objects, part 2 (spec/40): its actions, its place, and the phone's sign. */
/* Every action for the picked ids. bar: on the bar itself. The rest is under More. Another module can add its own by
   wrapping this. */
function cvManyActs(ids, c) {
  var notes = cvWithin(ids).filter(function (id) {
      var r = cvRec(id);
      return r && r.type === 'note';
    }),
    act = function (icon_, label, run, more) {
      return Object.assign({ id: icon_, icon: icon_, label: label, run: run }, more);
    };
  return [
    act('pageadd', 'New page with these', () => cvNewPage(ids, c), { bar_: true }),
    act('copy', 'Copy', () => cvCopy(ids, c, 24, 24).catch(handleErr), { bar_: true }),
    act('summary', 'Summarise', () => cvSummarise(ids, c), { bar_: true }),
    act('group', 'Group', () => cvGroup(ids, c), { bar_: true }),
    notes.length ? act('highlighter', 'Colour', () => cvColours(c), { bar_: true }) : null,
    act('tags', 'Tags', () => tagsForm(ids.map(tagFind)), { bar_: true }),
    act('link', 'Link in order', () => cvLinkMany(ids, c)),
    act('tidy', 'Tidy', () => Promise.resolve(tidy(c)).catch(handleErr)),
    /* the note panel puts its own function here */
    UI.notesMany && notes.length > 1 ? act('details', 'Details', () => UI.notesMany(notes)) : null,
    act('ask', 'Ask Claude', () => uiAskOpen()),
    act('delete', cvLeaves(c) ? 'Remove' : 'Delete', () => cvDelete(ids, c), { bar_: true, danger: true, key: 'Delete' }),
  ].filter(Boolean);
}
function cvManyIds() {
  var bd = uiBoard();
  return bd ? cvPicked(bd.c) : [];
}
/* a row of every action, above the dock */
function cvManyMore() {
  var bd = uiBoard(),
    open = UIB.strip && UIB.strip.dataset.key === 'many';
  uiStripClose();
  if (open || !bd) return;
  uiStripOpen(
    cvManyActs(cvManyIds(), bd.c).map(function (a) {
      return Object.assign({}, a, {
        run: function () {
          uiStripClose();
          a.run();
        },
      });
    }),
    'center',
    'many',
  );
}
/* the frame round every picked box, on the screen */
function cvManyRect(svg) {
  var out = null;
  svg.querySelectorAll('.msel').forEach(function (g) {
    var r = g.getBoundingClientRect();
    out = out || { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    out.left = Math.min(out.left, r.left);
    out.right = Math.max(out.right, r.right);
    out.top = Math.min(out.top, r.top);
    out.bottom = Math.max(out.bottom, r.bottom);
  });
  if (out) out.width = out.right - out.left;
  return out;
}
function cvManyPlace() {
  var m = document.getElementById('tkMany'),
    bd = uiBoard(),
    svg = bd && document.querySelector('#view svg.board[data-cid="' + bd.c.cid + '"]'),
    r = m && svg && cvManyRect(svg);
  if (r) cvBarPlace(m, r, svg);
}
function cvManyBar() {
  var old = document.getElementById('tkMany'),
    bd = uiNew() && !uiPhone() && uiBoard(),
    /* a pick or a drag still under way has no bar yet */
    on = bd && !inkOn(bd.c) && !S.connect && S.btool !== 'pan' && S.btool !== 'lasso' && S.multi.length > 1,
    ids = on ? cvManyIds() : [],
    held = old && old.contains(document.activeElement) ? document.activeElement.dataset.tool : '';
  if (old) old.remove();
  if (ids.length < 2) return;
  var acts = cvManyActs(ids, bd.c).filter(function (a) {
    return a.bar_;
  });
  acts.push({ id: 'more', icon: 'more', label: 'More actions', run: cvManyMore });
  document.body.append(
    h(
      'div',
      { id: 'tkMany', role: 'toolbar', 'aria-label': 'Actions for what is picked' },
      h('span', { role: 'status', text: ids.length + ' picked' }),
      acts.map(function (a) {
        return h(
          'button',
          {
            type: 'button',
            class: 'tk-elbtn' + (a.danger ? ' tk-danger' : ''),
            'aria-label': a.label,
            title: uiActTitle(a),
            'data-tool': a.id,
            onclick: a.run,
          },
          icon(a.icon, 18),
          h('span', { class: 'tk-lab', text: a.label }),
        );
      }),
    ),
  );
  cvManyPlace();
  /* a redraw keeps the button that had the focus */
  if (held) {
    var b = document.querySelector('#tkMany [data-tool="' + held + '"]');
    if (b) b.focus();
  }
}
(function () {
  var parts = uiSignParts,
    sign = uiSign,
    at = 0;
  /* on a phone the sign offers them all; Clear stays last */
  uiSignParts = function () {
    var p = parts.apply(this, arguments);
    if (!p || S.multi.length < 2 || S.connect || S.btool === 'pan' || S.btool === 'lasso' || !uiBoard()) return p;
    p = p.filter(function (b) {
      return b[0] !== 'Group';
    });
    p.splice(1, 0, ['Tools', cvManyMore]);
    return p;
  };
  /* on a computer the bar beside the picked boxes takes the place of the sign */
  uiSign = function () {
    sign.apply(this, arguments);
    cvManyBar();
    var s0 = document.getElementById('tkSign');
    if (s0 && document.getElementById('tkMany')) s0.remove();
  };
  var soon = function () {
    if (at || !document.getElementById('tkMany')) return;
    at = requestAnimationFrame(function () {
      at = 0;
      cvManyPlace();
    });
  };
  ['scroll', 'resize', 'wheel'].forEach(function (t) {
    window.addEventListener(t, soon, { capture: true, passive: true });
  });
  /* the bar steps aside while the boxes are dragged */
  window.addEventListener(
    'pointerdown',
    function (e) {
      var m = document.getElementById('tkMany');
      if (m && e.target.closest && e.target.closest('svg.board')) m.classList.add('tk-aside');
    },
    true,
  );
  ['pointerup', 'pointercancel'].forEach(function (t) {
    window.addEventListener(t, function () {
      requestAnimationFrame(function () {
        var m = document.getElementById('tkMany');
        if (!m || S.dragging) return;
        m.classList.remove('tk-aside');
        cvManyPlace();
      });
    });
  });
})();
