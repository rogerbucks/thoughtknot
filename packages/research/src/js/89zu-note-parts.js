/* The parts of a note's details (spec/46): languages, tags, pages, to-dos, versions, comments and dates. */
/* ---------- small pieces ---------- */
function npPart(part, title) {
  return h(
    'section',
    { class: 'tk-nppart', 'data-part': part, 'aria-label': title },
    h('h3', { class: 'tk-nplab', text: title }),
    [].slice.call(arguments, 2),
  );
}
function npBtn(label, k, fn, kind) {
  var b = tbtn(label, kind || 'secondary', fn);
  b.dataset.k = k;
  return b;
}
function npChip(label, off, k, drop) {
  return h(
    'span',
    { class: 'tk-npchip' },
    h('span', { text: label }),
    drop
      ? h(
          'button',
          { type: 'button', class: 'tk-npx', 'aria-label': off, title: off, 'data-k': k, onclick: drop },
          icon('close', 14),
        )
      : null,
  );
}
/* one field with an Add button; Enter adds too */
function npField(label, k, list, add) {
  var inp = h('input', { type: 'text', 'aria-label': label, placeholder: label, autocomplete: 'off', 'data-k': k }),
    dl = list && h('datalist', { id: 'tkNoteList' }),
    go = function () {
      var v = inp.value.trim();
      if (!v) return inp.focus();
      inp.value = '';
      add(v);
    };
  if (dl) {
    list.forEach(function (x) {
      dl.append(h('option', { value: x }));
    });
    inp.setAttribute('list', 'tkNoteList');
  }
  inp.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    go();
  });
  return h('div', { class: 'tk-npfield' }, inp, dl, npBtn('Add', k + '.go', go, 'primary'));
}

/* ---------- languages ---------- */
/* the languages this note is, or should be, translated into: the workspace's, and any it has already */
function npLangs(n) {
  return trList(wsSet('trLangs'))
    .concat(Object.keys(n.tr || {}))
    .filter(function (c, i, a) {
      return a.indexOf(c) === i && !(n.lang && trBase(n.lang) === trBase(c));
    });
}
function npLangName(c) {
  return trName(c).replace(/ \(.*\)$/, '');
}
function npLangRow(n, c) {
  var t = trOf(n, c),
    off = (n.trOff || []).indexOf(c) >= 0,
    name = npLangName(c),
    k = 'lang.' + c;
  var turn = function (list, tr, msg) {
    npSave(n.id, { trOff: list, tr: tr }, 'Languages', msg);
  };
  if (off)
    return h(
      'div',
      { class: 'tk-nplang', 'data-lang': c },
      h('div', { class: 'tk-nprow' }, h('b', { text: name }), h('span', { class: 'tk-mute', text: 'Off for this note' })),
      npBtn('Translate here again', k + '.on', function () {
        var list = n.trOff.filter(function (x) {
          return x !== c;
        });
        turn(list, n.tr || {}, name + ' is on again for this note.');
      }),
    );
  var ta = h('textarea', { rows: 3, 'aria-label': name + ' text', 'data-k': k, lang: c });
  ta.value = t ? t.text : '';
  ta.placeholder = S.sample ? 'Claude writes this, or type it yourself' : 'Type the ' + name + ' text';
  ta.addEventListener('change', function () {
    var text = ta.value.trim(),
      m = trNote(n.id);
    if (!text || !m) return;
    var tr = Object.assign({}, m.tr || {});
    tr[c] = { text: text, state: 'edited', by: 'you', uid: S.me || '', src: trHash(m.text), at: now() };
    npSave(n.id, { tr: tr }, 'Edit translation', name + ' saved. Claude leaves your words alone.');
  });
  return h(
    'div',
    { class: 'tk-nplang', 'data-lang': c },
    h('div', { class: 'tk-nprow' }, h('b', { text: name }), t ? trPill(trState(n, t)) : null),
    ta,
    h(
      'div',
      { class: 'tk-nprow' },
      t && trState(n, t) !== 'verified'
        ? npBtn('Check and confirm', k + '.ok', function () {
            trConfirmForm(n.id, c);
          })
        : null,
      S.sample
        ? npBtn(t ? 'Translate again' : 'Translate now', k + '.go', function (e) {
            e.target.disabled = true;
            e.target.textContent = 'Translating\u2026';
            trRun([trNote(n.id)], [c], true).catch(handleErr).then(function () {
              npDraw(true);
            });
          })
        : null,
      npBtn('Not on this note', k + '.off', function () {
        var tr = Object.assign({}, n.tr || {});
        delete tr[c];
        turn((n.trOff || []).concat(c), tr, name + ' is off for this note.');
      }),
    ),
  );
}
function npLang(n) {
  var codes = npLangs(n),
    on = codes.filter(function (c) {
      return (n.trOff || []).indexOf(c) < 0;
    });
  if (!codes.length && !NP.show.lang) return null;
  var line = on.length ? 'Also in ' + on.map(npLangName).join(', ') : 'No translation on this note',
    open = !!NP.show.lang,
    b = npBtn(line, 'lang', function () {
      NP.show.lang = !open;
      npDraw(true);
    });
  b.classList.add('tk-npline');
  b.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!open) return h('section', { class: 'tk-nppart', 'data-part': 'lang', 'aria-label': 'Languages' }, b);
  var src = trLangSel(n.lang || '', 'Not set'),
    more = trLangSel('', 'Another language\u2026');
  src.dataset.k = 'lang.src';
  src.addEventListener('change', function () {
    npSave(n.id, { lang: src.value }, 'Set language', 'Written in ' + npLangName(src.value) + '.');
  });
  more.setAttribute('aria-label', 'Also translate into');
  more.dataset.k = 'lang.more';
  more.disabled = !S.sample;
  more.addEventListener('change', function () {
    if (!more.value || on.indexOf(more.value) >= 0) return;
    more.disabled = true;
    npSay('Translating\u2026');
    trRun([trNote(n.id)], [more.value], true)
      .then(function () {
        npSay('Translated. Not checked yet.');
      })
      .catch(handleErr)
      .then(function () {
        npDraw(true);
      });
  });
  return h(
    'section',
    { class: 'tk-nppart', 'data-part': 'lang', 'aria-label': 'Languages' },
    b,
    h('label', { class: 'tk-npprop' }, h('span', { text: 'Written in' }), src),
    codes.map(function (c) {
      return npLangRow(n, c);
    }),
    more,
  );
}

/* ---------- tags ---------- */
function npTags(n) {
  var own = tagsField(n),
    said = tagsInText(kdText(n)).filter(function (t) {
      return own.indexOf(t) < 0;
    });
  return npPart(
    'tags',
    'Tags',
    h(
      'div',
      { class: 'tk-npchips' },
      own.map(function (t) {
        return npChip('#' + t, 'Take off ' + t, 'tag.' + t, function () {
          var list = tagsField(ntRec(n.id)).filter(function (x) {
            return x !== t;
          });
          npSave(n.id, { tags: list }, 'Tags', 'Took off #' + t + '.');
        });
      }),
      said.map(function (t) {
        return npChip('#' + t + ' (in the words)');
      }),
      npBtn('Add a tag', 'tags.add', function () {
        npSet({ add: NP.add === 'tags' ? '' : 'tags' });
      }),
    ),
    NP.add === 'tags'
      ? npField('Tag, or several split by commas', 'tags.in', tagAll(), function (v) {
          var add = v.split(',').map(tagNorm).filter(Boolean);
          npSave(n.id, { tags: tagList(tagsField(ntRec(n.id)).concat(add)) }, 'Tags', 'Tagged #' + add.join(', #') + '.');
        })
      : null,
  );
}

/* ---------- pages ---------- */
/* where a note is: each page with the canvases that show it there, then canvases that are on no page */
function npPlaces(id) {
  var w = brWhere()[id] || { cid: {}, page: [] },
    left = Object.assign({}, w.cid);
  var out = w.page.map(function (pid) {
    var pg = pageById(pid),
      cids = pg.containers.filter(function (c) {
        delete left[c];
        return w.cid[c];
      });
    return { id: pid, name: pg.name, cids: cids };
  });
  return out.concat(
    Object.keys(left).map(function (c) {
      return { id: 'c:' + c, name: c === 'main' ? 'Main canvas' : cName(c), cids: [c] };
    }),
  );
}
/* The changes that take notes off some canvases, as one set, so a group they share forgets them all. None when one of
   them is on the Main canvas and nowhere else: it has no page to leave. */
function npOffOps(ids, cids) {
  if (ids.length === 1 && itemById(ids[0])) return kdOffOps(ids[0], cids);
  var stuck =
    cids.indexOf('main') >= 0 &&
    ids.some(function (id) {
      return [cvRec(id)].concat(noteLays(id)).every(function (r) {
        return cids.indexOf(r.container || 'main') >= 0;
      });
    });
  if (stuck) return [];
  var taken = allBoxes(null, MAIN);
  return ids
    .reduce(function (ops, id) {
      return ops.concat(noteLeaveOps(id, cids, taken));
    }, [])
    .concat(groupLeaveOps(ids, cids));
}
/* the canvas a page would show the note on: its first one; null when it has none, or shows the note already */
function npCanvas(id, pg) {
  var c = (pg.containers || []).map(cById).find(function (x) {
    return x && x.kind === 'board';
  });
  return c && !(itemById(id) ? brHere({ cid: c.id, filter: c.filter || {} })[id] : noteOn(cvRec(id), { cid: c.id, filter: {} })) ? { cid: c.id, filter: c.filter || {} } : null;
}
/* the changes that give a note a place there */
function npOnOps(id, pg) {
  var c = npCanvas(id, pg);
  if (!c) return [];
  var p = freeSlot(allBoxes(null, c), null);
  reserve(c, p, TW, 120);
  return brPutOps([{ id: id, x: p.x, y: p.y }], c);
}
function npPages(n) {
  var at = npPlaces(n.id),
    on = at.map(function (x) {
      return x.id;
    }),
    run = function (build, msg) {
      elRun(build, 'Pages of a note', msg).then(render).catch(handleErr);
    };
  var others = pageOrder().filter(function (p) {
    return on.indexOf(p.id) < 0 && npCanvas(n.id, p);
  });
  return npPart(
    'pages',
    'On pages',
    h(
      'div',
      { class: 'tk-npchips' },
      at.map(function (x) {
        var can = npOffOps([n.id], x.cids).length;
        return npChip(
          x.name,
          'Take off ' + x.name,
          'page.' + x.id,
          can &&
            function () {
              run(
                function () {
                  return npOffOps([n.id], x.cids);
                },
                'Taken off ' + x.name + '.',
              );
            },
        );
      }),
      others.length
        ? npBtn('Add to a page', 'pages.add', function () {
            npSet({ add: NP.add === 'pages' ? '' : 'pages' });
          })
        : null,
    ),
    NP.add === 'pages'
      ? h(
          'div',
          { class: 'tk-nplist' },
          others.map(function (p) {
            return npBtn(
              p.name,
              'pages.to.' + p.id,
              function () {
                NP.add = '';
                run(
                  function () {
                    return npOnOps(n.id, p);
                  },
                  'Added to ' + p.name + '. It is the same note, not a copy.',
                );
              },
              'quiet',
            );
          }),
        )
      : null,
  );
}
