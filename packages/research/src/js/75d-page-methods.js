/* ---------- methods for one page and its sub-pages (spec/24) ----------
 A method in use may name a page (use.page). Then it applies on that page and every page under it.
 With no page it applies to the whole workspace. The same method can be used in two places, each with its own steps.
 A use whose page is deleted keeps its steps and applies nowhere until the page is restored or another place is chosen. */
function useAt(item, page) {
  return usesHere().some(function (u) {
    return u.item === item && str(u.page) === str(page);
  });
}
function usesOn(pid) {
  return usesHere().filter(function (u) {
    return !u.page || pageUnder(pid, u.page);
  });
}
function useScope(page) {
  if (!page) return 'Whole workspace';
  var p = pageById(page);
  return p ? p.name : 'Deleted page';
}
/* the places a method can apply: the workspace, then the page tree, indented */
function useScopes(keep) {
  var out = [['', 'Whole workspace']],
    seen = {};
  (function walk(pid, depth) {
    kidsOf(pid).forEach(function (p) {
      if (seen[p.id]) return;
      seen[p.id] = 1;
      out.push([p.id, '\u00a0\u00a0'.repeat(depth) + p.name]);
      walk(p.id, depth + 1);
    });
  })('', 0);
  // a page whose parent is gone still has a place in the list
  PG.forEach(function (p) {
    if (!seen[p.id]) out.push([p.id, p.name]);
  });
  if (keep && !pageById(keep)) out.push([keep, 'Deleted page']);
  return out;
}
/* ---------- the Methods view ---------- */
var MPG = { topic: '', page: '' };
/* the page the view is narrowed to; it lasts while that workspace is open and the page exists */
function mpgPick() {
  return T && MPG.topic === T.id && pageById(MPG.page) ? MPG.page : '';
}
function mpgShow(pid) {
  MPG = { topic: T ? T.id : '', page: pid || '' };
}
function mpgShown(all) {
  return mpgPick() ? usesOn(mpgPick()) : all;
}
function mpgFilter(all) {
  if (
    !mpgPick() &&
    !all.some(function (u) {
      return u.page;
    })
  )
    return null;
  var opts = useScopes('');
  opts[0] = ['', 'All pages'];
  return mpgField('Show methods for', 'mpgfilter', opts, mpgPick(), function (v) {
    mpgShow(v);
    render();
  });
}
function mpgField(label, id, opts, value, run) {
  var s = h(
    'select',
    {
      id: id,
      onchange: guard(function () {
        return run(s.value);
      }),
    },
    opts.map(function (o) {
      return h('option', { value: o[0], text: o[1] });
    }),
  );
  s.value = value;
  return h('span', { class: 'row' }, h('label', { class: 'small', for: id, text: label }), s);
}
function mpgSelect(u, m) {
  if (!PG.length && !u.page) return null;
  return mpgField('Applies to', 'mpgfor' + u.id, useScopes(u.page), str(u.page), function (v) {
    return mpgMove(u, m, v).catch(function (e) {
      render();
      throw e;
    });
  });
}
/* Moving a method keeps its steps, states and evidence. */
function mpgMove(u, m, page) {
  var was = str(u.page),
    set = function (to) {
      return updUse(u.id, function (x) {
        x.page = to;
        return x;
      });
    };
  if (useAt(u.item, page))
    return Promise.reject(new Error('"' + m.name + '" is already in use there, with its own steps.'));
  return set(page).then(function () {
    toastUndo(m.name + ' now applies to: ' + useScope(page) + '.', function () {
      if (useAt(u.item, was)) throw new Error('"' + m.name + '" has been put in use there since.');
      return set(was);
    });
  });
}
/* ---------- from a page: what applies here ---------- */
function mpgOpen(pid) {
  dlg.close();
  mpgShow(pid);
  go('methods');
}
function pageMethods(pid) {
  var pg = pageById(pid);
  if (!pg) return;
  var list = usesOn(pid).filter(function (u) {
    return itemById(u.item);
  });
  var rows = list.map(function (u) {
    var m = itemById(u.item),
      n = useProgress(u);
    return h(
      'li',
      { 'data-id': u.id },
      h('b', { text: m.name }),
      h('div', {
        class: 'small mute',
        text:
          roleName(u.role) +
          '. ' +
          (n.total ? n.done + ' of ' + n.total + ' done' : 'No steps yet') +
          '. ' +
          (u.page === pid ? 'This page and its sub-pages' : u.page ? 'From ' + useScope(u.page) : 'Whole workspace') +
          '.',
      }),
    );
  });
  modal(
    'Methods for ' + pg.name,
    h(
      'div',
      { class: 'stack', id: 'mpgdlg' },
      rows.length ? h('ul', null, rows) : h('p', { class: 'mute', text: 'No method applies to this page yet.' }),
      h(
        'div',
        { class: 'frow' },
        list.length
          ? h('button', {
              class: 'btn',
              type: 'button',
              text: 'See the steps',
              onclick: function () {
                mpgOpen(pid);
              },
            })
          : null,
        h('button', {
          class: 'btn primary',
          type: 'button',
          text: 'Use a method here',
          onclick: function () {
            useForm(null, pid);
          },
        }),
      ),
    ),
  );
}
ctxAction({
  id: 'page.methods',
  group: 'b',
  label: 'Methods for this page\u2026',
  when: function (t) {
    return (t.kind === 'page' || t.kind === 'navpage') && !!pageById(t.id);
  },
  run: function (t) {
    pageMethods(t.id);
  },
});
(function () {
  var cmds0 = uiCommands;
  uiCommands = function () {
    var out = cmds0.apply(this, arguments),
      pg = T && S.view === 'pages' && pageById(S.page);
    if (pg)
      out.push({
        label: 'Methods for this page',
        hint: 'Steps and standards',
        icon: 'check',
        run: function () {
          pageMethods(pg.id);
        },
      });
    return out;
  };
})();
/* ---------- Claude ---------- */
CHAT_PRE +=
  ' A method may apply to one page and its sub-pages only: call get_methods with the page you are working on.';
/* a page by the name or id Claude gives; no name means the whole workspace */
function mpgNamed(name) {
  var n = str(name).trim().toLowerCase();
  if (!n || n === 'whole workspace') return '';
  var hit = PG.filter(function (p) {
    return p.id === str(name).trim() || p.name.toLowerCase() === n;
  });
  if (!hit.length) throw new Error('No page called "' + str(name) + '".');
  if (hit.length > 1)
    throw new Error(
      'More than one page is called "' +
        str(name) +
        '". Give the page id: ' +
        hit
          .map(function (p) {
            return p.id;
          })
          .join(', ') +
        '.',
    );
  return hit[0].id;
}
/* one method can be in use in several places, so Claude must say which one it means */
function oneUse(name, page, list) {
  if (/^\s*whole workspace\s*$/i.test(str(page)))
    list = list.filter(function (u) {
      return !u.page;
    });
  var pid = mpgNamed(page);
  if (pid) {
    var on = list.filter(function (u) {
      return !u.page || pageUnder(pid, u.page);
    });
    // the nearest place wins: this page, then the page above it, then the workspace
    for (var p = pageById(pid), i = 0; p && i < 50; p = pageById(p.parent), i++) {
      var near = on.filter(function (u) {
        return u.page === p.id;
      })[0];
      if (near) return near;
    }
    return on[0] || null;
  }
  if (list.length > 1)
    throw new Error(
      '"' +
        str(name) +
        '" is in use in ' +
        list.length +
        ' places. Name the page: ' +
        list
          .map(function (u) {
            return useScope(u.page);
          })
          .join(', ') +
        '.',
    );
  return list[0] || null;
}
if (window.__calls && window.__store)
  window.__pm = {
    on: function (pid) {
      return usesOn(pid).map(function (u) {
        return itemById(u.item).name + ' (' + useScope(u.page) + ')';
      });
    },
    act: function (pid) {
      CTX.find(function (x) {
        return x.id === 'page.methods';
      }).run({ kind: 'page', id: pid });
    },
  };
