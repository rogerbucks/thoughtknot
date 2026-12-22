/* ---------- where used (spec/36) ----------
 One element can sit on many pages, and an edit in one place shows everywhere. Where used lists those pages, so
 that reuse is visible. A part is used wherever its parent is. Each page in the list opens with one tap. */
function elmWhere(id) {
  var seen = {},
    out = [];
  elmPath(id).forEach(function (x) {
    placementsOf(x).forEach(function (p) {
      if (seen[p.page]) return;
      var pg = recNow('pages', p.page);
      if (!pg) return;
      seen[p.page] = 1;
      out.push({ page: p.page, name: pg.name || 'Untitled page', topic: pg.topic, via: x === id ? '' : x });
    });
  });
  return out.sort(function (a, b) {
    return a.name.localeCompare(b.name);
  });
}
function elmWhereLine(id) {
  var n = elmWhere(id).length;
  return n === 0 ? 'Not on any page' : n === 1 ? 'On 1 page' : 'On ' + n + ' pages';
}
function elmWhereOpen(id) {
  var list = elmWhere(id);
  modal(
    'Where used',
    h(
      'div',
      null,
      h('p', { text: elmWhereLine(id) + '. A change here shows on every one.' }),
      h(
        'ul',
        { class: 'tkTplList' },
        list.map(function (w) {
          return h(
            'li',
            null,
            btn(w.name + (w.via ? ' (through its parent)' : ''), function () {
              dlg.close();
              if (w.topic !== S.topicId) {
                S.topicId = w.topic;
                save();
                pick();
              }
              openPage(w.page);
            }),
          );
        }),
      ),
    ),
  );
}
var wuActs = uiActs;
uiActs = function (id, c) {
  var A = wuActs.apply(this, arguments),
    b = boxOf(id, c);
  if (!b || (b.kind !== 'note' && b.kind !== 'item')) return A;
  A.extra = (A.extra || []).concat([
    uiAct('boards', elmWhereLine(id), function () {
      uiMenuClose();
      elmWhereOpen(id);
    }),
  ]);
  return A;
};

if (window.__calls && window.__store) window.__where = { of: elmWhere, line: elmWhereLine, open: elmWhereOpen };
