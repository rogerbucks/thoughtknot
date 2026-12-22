/* ---------- checklists (spec/36) ----------
 A checklist is an element whose parts can be ticked, such as action points or review steps. Each step is a part of
 its own, so it keeps its own comments and history. Ticking a step marks it done; it never makes anything official.
 The parent's roll-up shows how many are ticked, such as 3 of 5. */
function clOf(id) {
  var r = partRec(id);
  return r && r.checklist ? r : null;
}
gw.guard(function (w) {
  if (w.kind === 'del' || (w.c !== 'items' && w.c !== 'boardels')) return;
  var d = w.data || {};
  if ('done' in d && d.done != null && typeof d.done !== 'boolean') throw IntegrityError('A tick is yes or no.');
  if ('checklist' in d && d.checklist != null && typeof d.checklist !== 'boolean')
    throw IntegrityError('A checklist mark is yes or no.');
});
var CL_HOW = { by: 'you', why: 'Checklist' };
function clMake(id) {
  return gw.patch(tblColl(id), id, { checklist: true }, CL_HOW);
}
function clTick(id, on) {
  return gw.patch(tblColl(id), id, { done: !!on }, CL_HOW);
}
function clAdd(id, text) {
  return elmAddPart(id, String(text || '').trim() || 'New step', { done: false });
}
function clSteps(id) {
  return elmKids(id).map(function (k) {
    var r = partRec(k) || {};
    return { id: k, text: (r.name || r.text || '').split('\n')[0], done: r.done === true };
  });
}
/* one line for the parent, such as "3 of 5 done" */
function clLine(id) {
  var s = clSteps(id),
    n = s.filter(function (x) {
      return x.done;
    }).length;
  return s.length ? n + ' of ' + s.length + ' done' : 'No steps yet';
}
function clList(id) {
  return h(
    'ul',
    { class: 'tkChecklist', 'data-checklist': id, 'aria-label': clLine(id) },
    clSteps(id).map(function (s) {
      var box = h('input', {
        type: 'checkbox',
        'aria-label': s.text,
        onchange: function (e) {
          clTick(s.id, e.target.checked).catch(handleErr);
        },
      });
      box.checked = s.done;
      return h('li', { class: s.done ? 'done' : '' }, h('label', { class: 'chk' }, box, s.text));
    }),
  );
}
function clOpen(id) {
  var name = elmOf(id) ? elmOf(id).text.split('\n')[0] : 'Checklist',
    add = h('input', { type: 'text', 'aria-label': 'New step', placeholder: 'Add a step' });
  add.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !add.value.trim()) return;
    var v = add.value;
    add.value = '';
    clAdd(id, v).catch(handleErr);
  });
  modal(
    name,
    h(
      'div',
      { class: 'tkChecklistBox' },
      h('p', { class: 'tkRollup', 'aria-live': 'polite', text: clLine(id) }),
      clList(id),
      add,
    ),
  );
}
/* the open checklist follows the store */
var clRender = render;
render = function () {
  var r = clRender.apply(this, arguments),
    l = dlg.open && dlg.querySelector('ul.tkChecklist');
  if (l && !l.contains(document.activeElement)) {
    var id = l.getAttribute('data-checklist');
    if (clOf(id)) {
      l.replaceWith(clList(id));
      var line = dlg.querySelector('.tkChecklistBox .tkRollup');
      if (line) line.textContent = clLine(id);
    }
  }
  return r;
};
var clActs = uiActs;
uiActs = function (id, c) {
  var A = clActs.apply(this, arguments),
    b = boxOf(id, c);
  if (!b || (b.kind !== 'note' && b.kind !== 'item') || tblOf(id)) return A;
  var on = !!clOf(id);
  A.extra = (A.extra || []).concat([
    uiAct('done', on ? 'Open checklist' : 'Make a checklist', function () {
      uiMenuClose();
      if (on) clOpen(id);
      else
        clMake(id).then(function () {
          clOpen(id);
        }, handleErr);
    }),
  ]);
  return A;
};

if (window.__calls && window.__store)
  window.__cl = { make: clMake, tick: clTick, add: clAdd, steps: clSteps, line: clLine, open: clOpen };
