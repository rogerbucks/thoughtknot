/* Missions (spec/65), part 6: what Claude may read. A note from Obsidian, and what is attached to a question, is asked
   about each time. The person can have the answer remembered for one note or for a folder: ask, allow or never. A note's
   own answer beats its folder's, and the nearest folder's beats one further up. Only the person sets one.
   Each answer is a field of its own in the person's settings, so two devices never undo each other's. */
var MAY_SAYS = { ask: 'Ask each time', allow: 'Allow', never: 'Never' };

/* ---------- where a record belongs ---------- */
/* the vault and folders of an item's note, or [] when they are not known */
function mayPath(i) {
  var m = /[?&]vault=([^&]*)&file=([^&]*)/.exec(str(i && i.ext && i.ext.ref));
  if (!/^obsidian:/.test(str(i && i.ext && i.ext.ref)) || !m) return [];
  try {
    return [decodeURIComponent(m[1])].concat(decodeURIComponent(m[2]).split('/').slice(0, -1));
  } catch (e) {
    return [];
  }
}
/* A record as this part needs it: {id, name, dir, dirName}. A note on a canvas goes by the item it is about. */
function mayPlace(x) {
  var e = recNow('boardels', x.id),
    m = e && e.mq && miRec((recNow('missions', e.mq) || {}).mission);
  if (m) return { id: e.id, name: x.name, dir: 'mission:' + m.id, dirName: 'Mission: ' + m.name };
  var i = recNow('items', (e && e.itemId) || x.id),
    path = mayPath(i);
  return { id: i ? i.id : x.id, name: i ? i.name : x.name, dir: path.join('/'), dirName: path.join(' / ') };
}

/* ---------- the remembered answers ---------- */
function mayGet(kind, id) {
  var v = (SET.user || {})['may:' + kind + ':' + id];
  return v && MAY_SAYS[v.s] ? v.s : '';
}
/* s is ask, allow, never, or '' to go by the folder again */
function maySet(kind, id, name, s) {
  if (!byPerson()) return Promise.reject(IntegrityError('Only a person can set what Claude may read.', 'trust'));
  var f = {};
  f['may:' + kind + ':' + id] = MAY_SAYS[s] ? { s: s, name: trunc(name, 200) } : '';
  return saveUser(f);
}
function mayDir(dir) {
  for (var at = dir, s0; at; at = at.indexOf('/') < 0 ? '' : at.replace(/\/[^/]*$/, ''))
    if ((s0 = mayGet('dir', at))) return s0;
  return 'ask';
}
function mayOf(p) {
  return mayGet('note', p.id) || mayDir(p.dir);
}

/* ---------- asking ---------- */
/* what a request holds that was not asked about yet */
function mayLeft(list, may) {
  return list.filter(function (x) {
    return arr(may).indexOf(x.id) < 0 && arr(may).indexOf(mayPlace(x).id) < 0;
  });
}
/* Gives the ids of what may go. typed is true when the words themselves hold it, so nothing can be left out: then it
   all goes, or the request stops. Otherwise what is not allowed is left out, and the request goes on without it. */
function mayAsk(list, typed, model) {
  var seen = {},
    all = list.map(mayPlace).filter(function (p) {
      return !seen[p.id] && (seen[p.id] = 1);
    }),
    ids = function (l) {
      return l.map(function (p) {
        return p.id;
      });
    },
    by = function (s) {
      return all.filter(function (p) {
        return mayOf(p) === s;
      });
    },
    no = function () {
      var never = typed ? by('never')[0] : null;
      if (never) throw new Error('Nothing was sent. “' + never.name + '” is set to Never.');
    };
  return Promise.resolve().then(function () {
    no();
    if (!by('ask').length) return ids(by('allow'));
    var p = SVC.queue.then(function () {
      /* an earlier question may have settled this one */
      no();
      var open = by('ask');
      if (!open.length) return ids(by('allow'));
      return mayShow(open, typed, model).then(function (yes) {
        no();
        return ids(by('allow')).concat(
          ids(
            open.filter(function (x) {
              return yes && mayOf(x) === 'ask';
            }),
          ),
        );
      });
    });
    SVC.queue = p.catch(function () {});
    return p;
  });
}
/* one row for each note, with what to remember about it */
function mayRow(p, n, once) {
  var dir = p.dir ? 'everything in ' + p.dirName : '',
    sel = h(
      'select',
      { id: 'tkMay' + n },
      [
        ['', 'Ask me again'],
        ['allow note', 'Always allow this'],
        dir ? ['allow dir', 'Always allow ' + dir] : null,
        ['never note', 'Never allow this'],
        dir ? ['never dir', 'Never allow ' + dir] : null,
      ]
        .filter(Boolean)
        .map(function (o) {
          return h('option', { value: o[0], text: o[1] });
        }),
    );
  return {
    el: h(
      'li',
      null,
      h('b', { text: p.name }),
      p.dirName ? h('span', { class: 'small mute', text: 'In ' + p.dirName }) : null,
      once ? null : h('label', { for: sel.id, text: 'Next time' }),
      once ? null : sel,
    ),
    save: function () {
      var v = sel.value.split(' ');
      if (!v[0]) return null;
      return v[1] === 'dir' ? maySet('dir', p.dir, p.dirName, v[0]) : maySet('note', p.id, p.name, v[0]);
    },
  };
}
/* model names one on this Mac. Then nothing leaves it, and the answer is for this time only: a lasting one is about Claude. */
function mayShow(list, typed, model) {
  return new Promise(function (ok, no) {
    var done = false,
      many = list.length > 1,
      who = model || MI_WHO,
      rows = list.map(function (p, n) {
        return mayRow(p, n, !!model);
      }),
      d = h('dialog', { class: 'svcdlg heldask tk-mayask', 'aria-label': 'Let ' + who + ' read this?' }),
      end = function (yes, keep) {
        if (done) return;
        done = true;
        if (d.open) d.close();
        d.remove();
        if (!keep) return no(new Error('Nothing was sent to ' + who + '.'));
        /* saved one after the other, and before anything goes */
        rows
          .reduce(function (p, r) {
            return p.then(r.save);
          }, Promise.resolve())
          .then(function () {
            if (typed && !yes) throw new Error('Nothing was sent to ' + who + '.');
            ok(yes);
          })
          .catch(no);
      },
      b = function (text, cls, yes) {
        return h('button', {
          class: 'btn' + cls,
          type: 'button',
          text: text,
          onclick: function () {
            end(yes, true);
          },
        });
      };
    d.append(
      h(
        'div',
        { class: 'dbox' },
        h('div', { class: 'dhead' }, h('h2', { text: 'Let ' + who + ' read ' + (many ? 'these?' : 'this?') })),
        h('p', {
          text: typed
            ? 'Your words name or quote ' + (many ? 'these private notes.' : 'this private note.') + ' Nothing was sent yet.'
            : (many ? 'These are' : 'This is') + ' private and may help here. ' + (model ? 'It stays on this Mac. ' : '') + 'Nothing was sent yet.',
        }),
        h(
          'ul',
          null,
          rows.map(function (r) {
            return r.el;
          }),
        ),
        h(
          'div',
          { class: 'frow' },
          b(typed ? "Don't send" : 'Go on without', '', false),
          b(many ? 'Allow all' : 'Allow', ' primary', true),
        ),
      ),
    );
    d.addEventListener('close', function () {
      end(false, false);
    });
    document.body.append(d);
    d.showModal();
  });
}

/* ---------- the list, to look at and change ---------- */
/* every folder with something private in it, and every answer given earlier: [{dir, name, notes}] */
function mayDirs() {
  var by = {},
    at = function (dir, name) {
      return (by[dir] = by[dir] || { dir: dir, name: name, notes: [] });
    },
    put_ = function (p) {
      at(p.dir, p.dirName || 'No folder known').notes.push(p);
    };
  arr(S.items).filter(vpFrom).forEach(function (i) {
    put_(mayPlace(i));
    /* a folder above can be set as well */
    mayPath(i).forEach(function (x, n, path) {
      at(path.slice(0, n + 1).join('/'), path.slice(0, n + 1).join(' / '));
    });
  });
  arr(S.els).forEach(function (e) {
    if (e.mq && miHolds(e)) put_(mayPlace({ id: e.id, name: miHeldName(e) }));
  });
  Object.keys(SET.user || {}).forEach(function (k) {
    var m = /^may:(dir|note):(.*)$/.exec(k),
      v = m && SET.user[k];
    if (!v || !v.s) return;
    if (m[1] === 'dir') at(m[2], v.name);
    else if (
      !Object.keys(by).some(function (d) {
        return by[d].notes.some(function (p) {
          return p.id === m[2];
        });
      })
    )
      at('', 'No folder known').notes.push({ id: m[2], name: v.name, dir: '', dirName: '' });
  });
  return Object.keys(by)
    .sort()
    .map(function (k) {
      return by[k];
    });
}
function mayPick(kind, id, name, dir) {
  var over = kind === 'dir' ? dir.replace(/\/?[^/]*$/, '') : dir,
    from = kind === 'note' ? !!dir : !!over,
    sel = h(
      'select',
      { 'aria-label': 'Claude may read ' + name },
      (from ? [['', 'As its folder: ' + mayDir(over)]] : [])
        .concat(
          Object.keys(MAY_SAYS).map(function (s0) {
            return [s0, MAY_SAYS[s0]];
          }),
        )
        .map(function (o) {
          return h('option', { value: o[0], text: o[1] });
        }),
    );
  sel.value = mayGet(kind, id) || (from ? '' : 'ask');
  sel.addEventListener(
    'change',
    guard(function () {
      return maySet(kind, id, name, sel.value).then(function () {
        if (dlg.open && dlg.querySelector('.tk-may')) mayFill();
        toast('Saved.');
      });
    }),
  );
  return sel;
}
/* draws the list again in place, with the same folders open and the keyboard where it was */
function mayFill() {
  var box = dlg.querySelector('.tk-may'),
    on = [].map.call(box.querySelectorAll('details[open]'), function (x) {
      return x.dataset.dir;
    }),
    was = box.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : '',
    dirs = mayDirs();
  box.replaceChildren(
    dirs.length
      ? h(
          'ul',
          null,
          growList('may', dirs, function (f) {
            return h(
              'li',
              null,
              h('div', { class: 'tk-mayrow' }, h('b', { text: f.name }), f.dir ? mayPick('dir', f.dir, f.name, f.dir) : null),
              f.notes.length
                ? h(
                    'details',
                    { 'data-dir': f.dir, open: on.indexOf(f.dir) >= 0 || null },
                    h('summary', { text: f.notes.length + (f.notes.length === 1 ? ' note' : ' notes') }),
                    h(
                      'ul',
                      null,
                      growList('may' + f.dir, f.notes, function (p) {
                        return h(
                          'li',
                          { class: 'tk-mayrow' },
                          h('span', { text: p.name }),
                          mayPick('note', p.id, p.name, p.dir),
                        );
                      }),
                    ),
                  )
                : null,
            );
          }),
        )
      : h('p', { class: 'mute', text: 'Nothing private is here yet. Notes from Obsidian will show with their folders.' }),
  );
  [].some.call(box.querySelectorAll('select'), function (x) {
    if (x.getAttribute('aria-label') !== was) return false;
    x.focus();
    return true;
  });
}
function mayList() {
  modal(
    'What Claude may read in missions',
    h(
      'div',
      null,
      h('p', { text: 'A note’s own choice beats its folder’s. Everywhere else in the app, Claude still asks each time.' }),
      h('div', { class: 'tk-may' }),
    ),
  );
  mayFill();
}
(function () {
  var view = VIEWS.settings;
  VIEWS.settings = function () {
    var root = view.apply(this, arguments);
    root.append(
      sec(
        'What Claude may read in missions',
        h('p', {
          class: 'sowhat',
          text: 'Private notes and attachments: ask each time, allow or never, for a folder or one note.',
        }),
        h('button', { type: 'button', class: 'btn', id: 'tkMayOpen', text: 'See and change', onclick: mayList }),
      ),
    );
    return root;
  };
})();
