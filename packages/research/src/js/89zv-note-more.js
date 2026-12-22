/* The rest of a note's details (spec/46): to-dos, versions, comments and dates. Each waits under More, with a line
   that says what it is for, until the note uses it. */
/* ---------- to-dos ---------- */
function npTodoOp(ids, action) {
  var at = { k: 'el', id: ids[0] };
  /* one to-do can be about several notes: the first is its place, and the others are named beside it */
  if (ids.length > 1) at.more = ids.slice(1);
  return opNew('plans', T.id, uid(), {
    topic: T.id,
    pri: 'Medium',
    action: action,
    why: '',
    where: '',
    owner: '',
    when: '',
    start: '',
    due: '',
    status: 'Open',
    note: '',
    at: at,
    createdAt: now(),
  });
}
function npTodoAdd(ids, action) {
  NP.add = '';
  return elRun(
    function () {
      return [npTodoOp(ids, action)];
    },
    'Add to-do',
    ids.length > 1 ? 'One to-do added for ' + ids.length + ' notes.' : 'To-do added. It is in your plan too.',
  )
    .then(render)
    .catch(handleErr);
}
function npTodoRow(r, extra) {
  var tick = h('input', { type: 'checkbox', 'aria-label': 'Done: ' + r.action, 'data-k': 'todo.' + r.id });
  tick.checked = !planOpen(r);
  tick.addEventListener('change', function () {
    var done = tick.checked;
    elRun(
      function () {
        return [opUpd('plans', recNow('plans', r.id), { stage: done ? 'Done' : '' })];
      },
      'To-do',
      done ? 'Done.' : 'Open again.',
    )
      .then(render)
      .catch(handleErr);
  });
  var name = npBtn(
    r.action,
    'todo.open.' + r.id,
    function () {
      planForm(recNow('plans', r.id));
    },
    'quiet',
  );
  name.title = 'Open this to-do';
  return h('div', { class: 'tk-nptodo' }, tick, name, extra ? h('span', { class: 'tk-mute', text: extra }) : null);
}
function npTodos(n) {
  var rows = plansAt({ k: 'el', id: n.id }, true);
  if (!rows.length && NP.add !== 'todo') return null;
  return npPart(
    'todo',
    'To-dos',
    rows.map(function (r) {
      return npTodoRow(r);
    }),
    NP.add === 'todo'
      ? npField('What needs doing?', 'todo.in', null, function (v) {
          npTodoAdd([n.id], v);
        })
      : npBtn('Add another', 'todo.add', function () {
          npShow('todo');
        }),
  );
}

/* ---------- versions ---------- */
/* a version this note was made from, or one made from it */
function npVersion(e, own) {
  var st = derStatus(e),
    r = derRecipe(e.der.recipe),
    k = 'ver.' + e.id;
  var redo = function (b) {
    var go = function () {
      b.disabled = true;
      b.textContent = 'Making\u2026';
      return derRebuild(e.id)
        .then(function () {
          npSay('Made again from the words as they are now. Not checked.');
        })
        .catch(handleErr)
        .then(function () {
          npDraw(true);
        });
    };
    if (e.der.out === trHash(e.text)) return go();
    askConfirm('Make again', 'This replaces your edits with a new text from the sources.', 'Replace', function () {
      return derRebuild(e.id).then(function () {
        openNoteAt(NP.id, 'version');
      });
    });
  };
  return h(
    'div',
    { class: 'tk-npver', 'data-der': e.id },
    h('div', { class: 'tk-nprow' }, h('b', { text: r ? r.name : 'A version' }), derPill(st)),
    own
      ? h('p', { class: 'tk-mute' }, 'Made from ' + e.der.from.map(function (s) { return derName(s); }).join(', ') + '.')
      : h('p', { text: mdPlain(e.text) }),
    h(
      'div',
      { class: 'tk-nprow' },
      own
        ? null
        : npBtn('Open', k + '.open', function () {
            openNoteAt(e.id);
          }),
      own && derNote(e.der.from[0])
        ? npBtn('Open the original', k + '.from', function () {
            openNoteAt(e.der.from[0]);
          })
        : null,
      st.k === 'auto' || st.k === 'edited'
        ? npBtn('Check and confirm', k + '.ok', function () {
            derConfirmForm(e.id);
          })
        : null,
      r && (r.mode === 'template' || S.sample)
        ? npBtn(st.k === 'stale' ? 'Update it' : 'Make again', k + '.redo', function (ev) {
            redo(ev.currentTarget);
          })
        : null,
      own
        ? npBtn('Stop following', k + '.cut', function () {
            npSave(e.id, { der: null }, 'Detach', 'This is an ordinary note now.');
          })
        : null,
    ),
  );
}
function npVersions(n) {
  var kids = derKids(n.id),
    own = derOf(n);
  if (!kids.length && !own && !NP.show.version) return null;
  return npPart(
    'version',
    own && !kids.length && !NP.show.version ? 'Made from another note' : 'Versions of this note',
    own ? npVersion(n, true) : null,
    kids.map(function (e) {
      return npVersion(e);
    }),
    NP.show.version
      ? h(
          'div',
          { class: 'tk-npchips' },
          derRecipes().map(function (r) {
            var b = npBtn(r.name, 'ver.make.' + r.id, function () {
              b.disabled = true;
              b.textContent = 'Making\u2026';
              derCreate([n.id], r.id)
                .catch(handleErr)
                .then(function () {
                  npDraw(true);
                });
            });
            b.disabled = r.mode === 'prompt' && !S.sample;
            return b;
          }),
          npBtn('Edit this list\u2026', 'ver.list', function () { derRecipesUI(); }, 'quiet'),
        )
      : npBtn('Make another', 'ver.more', function () {
          npShow('version');
        }),
  );
}

/* ---------- comments ---------- */
/* the thread is drawn by the comments code (24), as it is everywhere else; to-dos have their own part here */
function npComments(n) {
  if (!cmFor(n.id).length && !NP.show.comments) return null;
  if (!NP.talk) {
    NP.talk = commentsUI(n.id, 'note');
    var plan = NP.talk.querySelector('.planat');
    if (plan) plan.remove();
  }
  return npPart('comments', 'Discussion', NP.talk);
}

/* ---------- dates ---------- */
function npDateField(label, role, rows, k) {
  var vals = rows.map(function (r) {
      var v = role === 'start' ? r.start : r.end;
      return isoOk(v) ? v : '';
    }),
    mixed = vals.some(function (v) {
      return v !== vals[0];
    }),
    inp = h('input', { type: 'date', 'data-k': k });
  inp.value = mixed ? '' : vals[0];
  inp.addEventListener('change', function () {
    Promise.resolve()
      .then(function () {
        return setRoles(
          rows.map(function (r) {
            return { row: noteRow(cvRec(r.ref.id)), role: role, value: inp.value };
          }),
          label + (inp.value ? ' date set' : ' date taken off') + (rows.length > 1 ? ' on ' + rows.length + ' notes' : ''),
        );
      })
      .then(render)
      .catch(function (e) {
        npSay((e && e.message) || 'That did not save.');
        npDraw(true);
      });
  });
  return h(
    'label',
    { class: 'tk-npprop' },
    h('span', { text: label }),
    inp,
    mixed ? h('span', { class: 'tk-mute', text: 'Mixed' }) : null,
  );
}
function npDates(ids) {
  var rows = ids.map(function (id) {
      return noteRow(cvRec(id));
    }),
    used = rows.some(function (r) {
      return r.start || r.end;
    });
  if (!used && !NP.show.dates && ids.length === 1) return null;
  return npPart('dates', 'Dates', npDateField('Start', 'start', rows, 'date.start'), npDateField('Due', 'end', rows, 'date.due'));
}

/* ---------- More ---------- */
var NP_MORE = [
  ['todo', 'done', 'Add a to-do', 'A job this note needs. It shows in your plan too.'],
  ['version', 'document', 'Make a version of this', 'A summary or slide text that says when the note has changed.'],
  ['comments', 'comment', 'Discuss', 'Comments for you, other people or Claude.'],
  ['dates', 'reorder', 'Set dates', 'Puts the note on the timeline.'],
];
function npMore(used) {
  var left = NP_MORE.filter(function (m) {
    return !used[m[0]];
  });
  if (!left.length || !npCanEdit()) return null;
  var b = npBtn(
    NP.more ? 'Show less' : 'More: ' + left.map(function (m) { return { todo: 'to-do', version: 'versions', comments: 'discussion', dates: 'dates' }[m[0]]; }).join(', '),
    'more',
    function () {
      npSet({ more: !NP.more });
    },
    'quiet',
  );
  b.id = 'tkNoteRest';
  b.classList.add('tk-npline');
  b.setAttribute('aria-expanded', NP.more ? 'true' : 'false');
  return h(
    'section',
    { class: 'tk-nppart', 'aria-label': 'More' },
    b,
    NP.more
      ? left.map(function (m) {
          var row = h(
            'button',
            { type: 'button', class: 'tk-btn tk-quiet tk-npmore', 'data-more': m[0], 'data-k': 'more.' + m[0] },
            icon(m[1]),
            h('span', null, h('b', { text: m[2] }), h('span', { class: 'tk-mute', text: m[3] })),
          );
          row.addEventListener('click', function () {
            npShow(m[0]);
          });
          return row;
        })
      : null,
  );
}
/* the panel for one note, in the order people need it */
function npParts(n) {
  var parts = { todo: npTodos(n), version: npVersions(n), comments: npComments(n), dates: npDates([n.id]) };
  return [npLang(n), npTags(n), npPages(n), parts.todo, parts.version, parts.comments, parts.dates, npMore(parts)];
}
