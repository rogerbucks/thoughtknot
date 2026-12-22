/* Derived notes, part 3 (spec/29): choosing the sources and the recipe. */
/* everything that can be added as a source, grouped: [group, [[ref, name]]] */
function derChoices(used) {
  var left = function (list, k, name) {
    return list
      .map(function (o) {
        return [k ? k + ':' + o.id : o.id, trunc(name(o), 70)];
      })
      .filter(function (x) {
        return used.indexOf(x[0]) < 0;
      });
  };
  var byName = function (o) {
    return o.name;
  };
  return [
    ['Pages', left(PG, 'page', byName)],
    ['Sections', left(allCs(), 'section', byName)],
    ['Items', left(I, 'item', nameCode)],
    [
      'Notes',
      left(
        EL.filter(function (e) {
          return e.type === 'note' && String(e.text || '').trim();
        }),
        '',
        noteText,
      ),
    ],
  ].filter(function (g) {
    return g[1].length;
  });
}
/* Derive a note from the sources in ids. cid is the canvas it was asked from, if any. */
function deriveForm(ids, cid) {
  ids = ids.slice();
  var list = h('ul', { class: 'dersrcs', id: 'dersrcs' }),
    add = h('select', { id: 'deradd', 'aria-label': 'Add a source' }),
    rec = derRecipeSel(''),
    msg = h('p', { class: 'ferr', role: 'alert' }),
    kids = h('div', { id: 'derkids' }),
    go_ = h('button', { class: 'btn primary', type: 'button', id: 'dermake', text: 'Make derived note' });
  rec.id = 'derrec';
  var paint = function () {
    list.replaceChildren.apply(
      list,
      ids.map(function (s, i) {
        return h(
          'li',
          { 'data-src': s },
          h('span', { text: derName(s, 80) }),
          h('button', {
            type: 'button',
            class: 'btn ghost small',
            style: 'min-width:44px;min-height:44px',
            'aria-label': 'Remove ' + derName(s, 80),
            text: '\u00d7',
            onclick: function () {
              ids.splice(i, 1);
              paint();
              add.focus();
            },
          }),
        );
      }),
    );
    add.replaceChildren.apply(
      add,
      [h('option', { value: '', text: ids.length ? 'Add another source\u2026' : 'Choose a source\u2026' })].concat(
        derChoices(ids).map(function (g) {
          return h(
            'optgroup',
            { label: g[0] },
            g[1].map(function (x) {
              return h('option', { value: x[0], text: x[1] });
            }),
          );
        }),
      ),
    );
    var made = ids.length === 1 ? derKids(ids[0]) : [];
    kids.replaceChildren.apply(
      kids,
      made.length
        ? [
            h('h3', { text: 'Already made from this' }),
            h(
              'ul',
              null,
              made.map(function (n) {
                return h(
                  'li',
                  null,
                  h('a', {
                    href: '#',
                    text: trunc(n.text, 80),
                    onclick: function (e) {
                      e.preventDefault();
                      derBack(n.id);
                    },
                  }),
                  ' ',
                  derPill(derStatus(n)),
                );
              }),
            ),
          ]
        : [],
    );
    msg.textContent = '';
    go_.disabled = !ids.length;
  };
  add.addEventListener('change', function () {
    if (add.value) ids.push(add.value);
    paint();
    add.focus();
  });
  go_.addEventListener('click', function () {
    var r = derRecipe(rec.value),
      why = derCannot(ids);
    if (!why && r && r.mode === 'prompt' && !S.sample)
      why = 'Claude features are not available in this view. Template recipes still work.';
    msg.textContent = why;
    if (why) return;
    go_.disabled = true;
    go_.textContent = 'Making\u2026';
    derCreate(ids, r.id, cid)
      .then(function () {
        if (dlg.open && document.body.contains(go_)) dlg.close();
        render();
      })
      .catch(function (e) {
        msg.textContent = (e && e.message) || String(e);
        go_.disabled = false;
        go_.textContent = 'Make derived note';
      });
  });
  modal(
    'Derive a note',
    h(
      'div',
      { class: 'stack' },
      h('p', {
        class: 'small mute',
        text: 'Makes one new note from everything below. It is marked not checked until you confirm it, and goes out of date when a source changes.',
      }),
      h('h3', { text: 'Made from' }),
      list,
      add,
      h('label', { class: 'fld' }, h('span', { text: 'Recipe' }), rec),
      kids,
      msg,
      h(
        'div',
        { class: 'frow' },
        btn('Recipes\u2026', function () {
          derRecipesUI();
        }),
        go_,
      ),
    ),
  );
  paint();
  (ids.length ? rec : add).focus();
}

/* ---------- the ways in ---------- */
/* the sources a menu's target stands for: every picked note and item, or the one thing pressed */
function derTargets(t) {
  var one = function (id) {
    return itemById(id) ? 'item:' + id : derNote(id) ? id : '';
  };
  if (t.kind === 'note' || t.kind === 'item') {
    var many = S.multi && S.multi.length > 1 && S.multi.indexOf(t.id) >= 0;
    return (many ? cvWithin(S.multi) : [t.id]).map(one).filter(Boolean);
  }
  if ((t.kind === 'page' || t.kind === 'navpage') && pageById(t.id)) return ['page:' + t.id];
  if ((t.kind === 'container' || t.kind === 'navcont') && cById(t.id)) return ['section:' + t.id];
  return [];
}
ctxAction({
  id: 'note.derive',
  group: 'a',
  label: function (t) {
    var n = derTargets(t).length;
    return n > 1 ? 'Derive a note from ' + n + ' selected\u2026' : 'Derive a note\u2026';
  },
  when: function (t) {
    return derTargets(t).length > 0;
  },
  run: function (t) {
    deriveForm(derTargets(t), t.svg ? ctxBoardC(t).cid : '');
  },
});
(function () {
  var cmds0 = uiCommands;
  uiCommands = function () {
    var out = cmds0.apply(this, arguments),
      pg = T && S.view === 'pages' && pageById(S.page);
    if (T)
      out.push({
        label: pg ? 'Derive a note from this page' : 'Derive a note',
        hint: 'Recipe',
        icon: 'note',
        run: function () {
          deriveForm(pg ? ['page:' + pg.id] : []);
        },
      });
    return out;
  };
})();
if (window.__calls && window.__store)
  window.__der = {
    pick: function (ids) {
      S.multi = ids.slice();
    },
    act: function (t) {
      var a = CTX.find(function (x) {
        return x.id === 'note.derive';
      });
      a.run(t);
      return a.label(t);
    },
    held: function (id) {
      return vpHeldRec('boardels', cvRec(id), vpHeldIds());
    },
    exported: function (cid) {
      var made = function (x) {
        return (JSON.stringify(x).match(/Made from/g) || []).length;
      };
      var kept = bnBoards({ kind: 'container', id: cid }, { keepHeld: true });
      return (
        'file ' +
        made(xBlocks({ kind: 'page', id: S.page })) +
        ', canvas note ' +
        made(bnBoards({ kind: 'container', id: cid })) +
        ', vault ' +
        made(kept)
      );
    },
  };
