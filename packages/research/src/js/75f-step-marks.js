/* ---------- a method's progress on the canvas (spec/24) ----------
   An item that is a part of a method in use says so on the canvas once its step is done, and again once a person has
   confirmed it. The method itself says how many of its steps are done. On a page, only the methods that apply there
   count. The mark is worked out as the box is drawn and never saved. */
var STM = { uses: null, page: null, by: null };
function stmPage() {
  return S.view === 'pages' && pageById(S.page) ? S.page : '';
}
/* what each item on this page's canvases says: one pass over the steps, kept while the methods stay the same */
function stmAll() {
  var uses = usesHere(),
    pid = stmPage(),
    by = {};
  if (!uses.length) return by;
  if (STM.uses === uses && STM.page === pid && STM.pages === PG) return STM.by;
  var on = pid
    ? usesOn(pid)
    : uses.filter(function (u) {
        return !u.page;
      });
  on.forEach(function (u) {
    var n = useProgress(u);
    if (n.total) (by[u.item] = by[u.item] || { steps: [], of: [] }).of.push(n);
    (u.steps || []).forEach(function (s) {
      if (s.part && s.state !== 'na') (by[s.part] = by[s.part] || { steps: [], of: [] }).steps.push({ u: u, s: s });
    });
  });
  STM = { uses: uses, page: pid, pages: PG, by: by };
  return by;
}
/* A part of two methods is done here only when both say so. An open step has no mark. */
function stepMark(id) {
  var x = stmAll()[id];
  if (!x) return null;
  if (x.of.length) {
    var done = 0,
      total = 0,
      sure = 0;
    x.of.forEach(function (n) {
      done += n.done;
      total += n.total;
      sure += n.confirmed;
    });
    return {
      k: sure === total ? 'sure' : done ? 'done' : 'open',
      text: done + ' of ' + total + ' done',
      why: 'A method in use here. ' + sure + ' confirmed by a person.',
    };
  }
  var every = function (fn) {
    return x.steps.every(function (y) {
      return fn(y.s);
    });
  };
  if (
    !every(function (s) {
      return s.state === 'done';
    })
  )
    return null;
  var names = x.steps
      .map(function (y) {
        return (itemById(y.u.item) || {}).name;
      })
      .filter(Boolean)
      .join(', '),
    ok = every(function (s) {
      return s.checked;
    });
  return ok
    ? { k: 'sure', text: '\u2713 Confirmed', why: 'Its step in ' + names + ' is done, and a person confirmed it.' }
    : { k: 'done', text: 'Done, not confirmed', why: 'Its step in ' + names + ' is done. No person confirmed it yet.' };
}
function stepMarkOn(g, b) {
  var m = g && stepMark(b.o.id);
  if (!m) return g;
  var tw = Math.ceil(textW(m.text, 11, true)) + 16;
  g.append(
    s(
      'g',
      { class: 'clm stm stm-' + m.k, transform: 'translate(8 -14)' },
      s('rect', { x: 0, y: 0, width: tw, height: 18, rx: 9 }),
      s('text', { x: tw / 2, y: 13, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 600 }, m.text),
    ),
  );
  g.setAttribute('data-step', m.k);
  var t = g.querySelector(':scope > title');
  if (!t) {
    t = s('title');
    g.append(t);
  }
  t.textContent = (t.textContent ? t.textContent + ' \u00b7 ' : '') + m.text.replace(/^\W+/, '') + '. ' + m.why;
  return g;
}
(function () {
  var item = itemG;
  itemG = function (b) {
    return stepMarkOn(item.apply(this, arguments), b);
  };
})();
ctxAction({
  id: 'item.step',
  group: 'a',
  label: 'See its step in Methods',
  when: function (t) {
    var x = t.kind === 'item' && stmAll()[t.id];
    return !!x && x.steps.length > 0;
  },
  run: function (t) {
    var at = stmAll()[t.id].steps[0];
    mpgShow(stmPage());
    go('methods');
    requestAnimationFrame(function () {
      var row = document.querySelector('.muse[data-id="' + at.u.id + '"] .mstep[data-id="' + at.s.id + '"]');
      if (row) row.scrollIntoView({ block: 'center' });
    });
  },
});
