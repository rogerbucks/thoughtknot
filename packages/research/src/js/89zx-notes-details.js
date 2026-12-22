/* Details of several notes (spec/46): what they share, changed for all of them as one change with one Undo. */
/* ---------- what they share ---------- */
/* a button for a tag or page: on all of the notes, or on some. One press puts it on all, or takes it off all. */
function nmChip(label, count, k, press) {
  var n = NP.ids.length,
    all = count === n;
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-btn tk-secondary tk-nmchip',
      'aria-pressed': all ? 'true' : count ? 'mixed' : 'false',
      'aria-label': label + ', on ' + (all ? 'all' : count + ' of ' + n),
      title: all ? 'Take it off all of them' : 'Put it on all of them',
      'data-k': k,
      disabled: !press,
      onclick: function () {
        press(!all);
      },
    },
    h('span', { text: label }),
    all ? null : h('span', { class: 'tk-mute', text: count + ' of ' + n }),
  );
}
function nmRun(build, label, msg) {
  return nmRunAll(
    function () {
      return [].concat.apply([], NP.ids.map(build));
    },
    label,
    msg,
  );
}
function nmRunAll(build, label, msg) {
  NP.add = '';
  return elRun(build, label, msg)
    .then(render)
    .catch(handleErr);
}
/* adds tags to every note, or takes them off */
function nmTag(tags, on) {
  return nmRun(
    function (id) {
      var n = cvRec(id),
        was = tagsField(n),
        list = on
          ? tagList(was.concat(tags))
          : was.filter(function (t) {
              return tags.indexOf(t) < 0;
            });
      return list.length === was.length ? [] : [opUpd('boardels', n, { tags: list })];
    },
    'Tags',
    (on ? 'Put #' : 'Took #') + tags.join(', #') + (on ? ' on ' : ' off ') + NP.ids.length + ' notes.',
  );
}
function nmTags() {
  var count = {};
  NP.ids.forEach(function (id) {
    tagsField(cvRec(id)).forEach(function (t) {
      count[t] = (count[t] || 0) + 1;
    });
  });
  return npPart(
    'tags',
    'Tags',
    h(
      'div',
      { class: 'tk-npchips' },
      Object.keys(count)
        .sort()
        .map(function (t) {
          return nmChip('#' + t, count[t], 'tag.' + t, function (on) {
            nmTag([t], on);
          });
        }),
      npBtn('Add a tag', 'tags.add', function () {
        npSet({ add: NP.add === 'tags' ? '' : 'tags' });
      }),
    ),
    NP.add === 'tags'
      ? npField('Tag for all of them', 'tags.in', tagAll(), function (v) {
          nmTag(v.split(',').map(tagNorm).filter(Boolean), true);
        })
      : null,
  );
}
function nmPages() {
  var on = {};
  NP.ids.forEach(function (id) {
    npPlaces(id).forEach(function (x) {
      (on[x.id] = on[x.id] || {})[id] = x.cids;
    });
  });
  var chips = pageOrder().map(function (p) {
    var has = on[p.id] || {},
      count = Object.keys(has).length,
      all = count === NP.ids.length,
      /* the page's canvases that hold any of the notes */
      cids = (p.containers || []).filter(function (cid) {
        return Object.keys(has).some(function (id) {
          return has[id].indexOf(cid) >= 0;
        });
      }),
      can = all
        ? npOffOps(NP.ids, cids).length
        : NP.ids.every(function (id) {
            return has[id] || npCanvas(id, p);
          });
    if (!count && !can) return null;
    return nmChip(
      p.name,
      count,
      'page.' + p.id,
      can
        ? function (add) {
            if (!add)
              return nmRunAll(
                function () {
                  return npOffOps(NP.ids, cids);
                },
                'Pages of notes',
                'Taken off ' + p.name + '.',
              );
            nmRun(
              function (id) {
                return npOnOps(id, p);
              },
              'Pages of notes',
              'Put on ' + p.name + '.',
            );
          }
        : null,
    );
  });
  return npPart('pages', 'On pages', h('div', { class: 'tk-npchips' }, chips));
}
function nmTodos() {
  var rows = {};
  NP.ids.forEach(function (id) {
    plansAt({ k: 'el', id: id }).forEach(function (r) {
      (rows[r.id] = rows[r.id] || { r: r, n: 0 }).n++;
    });
  });
  return npPart(
    'todo',
    'To-dos',
    Object.keys(rows).map(function (k) {
      return npTodoRow(rows[k].r, rows[k].n === NP.ids.length ? 'on all' : 'on ' + rows[k].n + ' of ' + NP.ids.length);
    }),
    NP.add === 'todo'
      ? npField('What needs doing?', 'todo.in', null, function (v) {
          npTodoAdd(NP.ids.slice(), v);
        })
      : npBtn('Add one to-do for all of them', 'todo.add', function () {
          npShow('todo');
        }),
  );
}
function nmParts() {
  return [
    h('p', { class: 'tk-mute', text: 'A change here goes to all ' + NP.ids.length + '. One Undo takes it back everywhere.' }),
    nmTags(),
    nmPages(),
    npDates(NP.ids),
    nmTodos(),
  ];
}
/* Opens the details of several notes. Things that are not notes are left out, and one note opens on its own. */
function openNotesMany(ids) {
  var list = ids.filter(function (id, i) {
    return trNote(id) && ids.indexOf(id) === i;
  });
  if (!list.length) return toast('Pick some notes first.');
  if (list.length === 1) return openNoteAt(list[0]);
  npOpen(list);
}
ctxAction({
  id: 'notes.details',
  group: 'a',
  label: function () {
    return 'Details of ' + S.multi.filter(trNote).length + ' notes\u2026';
  },
  when: function (t) {
    return uiNew() && t.kind === 'note' && S.multi.indexOf(t.id) >= 0 && S.multi.filter(trNote).length > 1;
  },
  run: function () {
    openNotesMany(S.multi.slice());
  },
});

(function () {
  /* ---------- a to-do about several notes shows on each of them ---------- */
  var covers_ = covers;
  covers = function (a, pl) {
    if (a && a.k === 'el' && pl.k === 'el' && Array.isArray(a.more) && a.more.indexOf(pl.id) >= 0) return true;
    return covers_.apply(this, arguments);
  };
  var label_ = atLabel;
  atLabel = function (a) {
    var l = label_.apply(this, arguments);
    if (!(a && a.k === 'el' && Array.isArray(a.more) && a.more.length)) return l;
    /* name every note it is about, never a count of the rest */
    var all = [l].concat(a.more.map(elLabel));
    return all.slice(0, -1).join(', ') + ' and ' + all[all.length - 1];
  };
  /* editing the to-do keeps the other notes, unless it is given another place */
  var picker_ = anchorPicker;
  anchorPicker = function (a0) {
    var box = picker_.apply(this, arguments),
      read = box.read;
    box.read = function () {
      var a = read.apply(this, arguments);
      return a && a0 && a.k === 'el' && a0.k === 'el' && a.id === a0.id && a0.more ? Object.assign(a, { more: a0.more }) : a;
    };
    return box;
  };

  /* ---------- Settings: the languages to translate into, as buttons to press ---------- */
  var settings_ = VIEWS.settings;
  VIEWS.settings = function () {
    var root = settings_.apply(this, arguments),
      inp = root.querySelector('#set-trauto');
    if (!uiNew() || !inp) return root;
    var on = trList(inp.value),
      codes = TR_LANGS.map(function (x) {
        return x[0];
      });
    codes = codes.concat(
      on.filter(function (c) {
        return codes.indexOf(c) < 0;
      }),
    );
    var chips = h(
      'div',
      { id: 'tkLangs', class: 'tk-npchips', role: 'group', 'aria-label': 'Translate notes into' },
      codes.map(function (c) {
        var is = on.indexOf(c) >= 0,
          b = tbtn(npLangName(c), 'secondary', function () {
            var list = is
              ? on.filter(function (x) {
                  return x !== c;
                })
              : on.concat(c);
            if (list.length > 8) return toast('Eight languages at most.');
            saveWs({ trLangs: list.join(', ') })
              .then(function () {
                render();
                var again = document.querySelector('#tkLangs [data-lang="' + c + '"]');
                if (again) again.focus();
              })
              .catch(handleErr);
          });
        b.dataset.lang = c;
        b.setAttribute('aria-pressed', is ? 'true' : 'false');
        return b;
      }),
    );
    var row = inp.closest('.setrow');
    row.after(chips, h('details', { class: 'tk-npcodes' }, h('summary', { text: 'Type language codes' }), inp));
    var hint = row.querySelector('.small.mute');
    if (hint)
      hint.textContent =
        'Pick languages once. Claude then translates new and changed notes, not checked. With none picked, notes show no languages.';
    return root;
  };
})();

/* the bar beside several picked notes opens the panel through this */
UI.notesMany = openNotesMany;
/* the mock runtime's scenarios open the panel for what is picked, or for the notes they name */
if (window.__calls && window.__store)
  window.openNotes = function (ids) {
    openNotesMany(ids || S.multi.slice());
  };
