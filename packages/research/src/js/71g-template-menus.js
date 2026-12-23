/* ---------- template menus (spec/36) ----------
 The element, page and canvas menus offer Save as template and making something from a template. */
function tplAskName(what, id, guess) {
  modal(
    'Save as template',
    formEl([{ id: 'name', label: 'Template name', value: guess || '' }], 'Save', function (v) {
      return tplSave(what, id, v.name || guess || 'Template').then(function () {
        dlg.close();
        toast('Saved the template "' + (v.name || guess) + '".');
      });
    }),
  );
}
function tplPick(what, target) {
  var list = tplList(what);
  if (!list.length) return toast('No ' + (what === 'element' ? 'note' : what) + ' templates yet. Save one from a note or page menu.');
  modal(
    what === 'page' ? 'New page from a template' : 'Add from a template',
    h(
      'ul',
      { class: 'tkTplList' },
      list.map(function (t) {
        return h(
          'li',
          null,
          btn(t.name, function () {
            dlg.close();
            tplUse(t.id, target).catch(handleErr);
          }),
        );
      }),
    ),
  );
}
ctxAction({
  id: 'tpl.save',
  group: 'c',
  label: 'Save as template\u2026',
  when: function (t) {
    return isBox(t) || t.kind === 'navpage';
  },
  run: function (t) {
    var page = t.kind === 'navpage',
      e = !page && elmOf(t.id);
    tplAskName(page ? 'page' : 'element', t.id, page ? (recNow('pages', t.id) || {}).name : e && e.text.split('\n')[0]);
  },
});
ctxAction({
  id: 'tpl.ws',
  group: 'c',
  label: 'Save workspace as a template\u2026',
  when: function (t) {
    return t.kind === 'navws' && wtCan(topicOf(t.id));
  },
  run: function (t) {
    wtAskName(topicOf(t.id));
  },
});
ctxAction({
  id: 'tpl.page',
  group: 'a',
  label: 'New page from a template\u2026',
  when: function (t) {
    return (t.kind === 'navpage' || t.kind === 'navws') && tplList('page').length > 0;
  },
  run: function (t) {
    tplPick('page', {
      topic: t.kind === 'navws' ? t.id : (recNow('pages', t.id) || {}).topic,
      parent: t.kind === 'navpage' ? t.id : '',
    });
  },
});
ctxAction({
  id: 'tpl.here',
  group: 'a',
  label: 'Add from a template\u2026',
  when: function (t) {
    return t.kind === 'board' && tplList('element').length > 0;
  },
  run: function (t) {
    var p = svgPt(t.svg, { clientX: t.x, clientY: t.y }),
      c = ctxBoardC(t);
    tplPick('element', { topic: T.id, container: c.cid, x: Math.round(p.x), y: Math.round(p.y) });
  },
});
