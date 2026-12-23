/* Interface, the rest of the phone flows (spec/30). */
/* a search field with its results under it, filled while the person types: the palette and the phone menu share it */
function uiFinder(q, id, done) {
  var list = h('div', { class: 'tk-palist', role: 'listbox', id: id, 'aria-label': 'Results' });
  var all = uiCommands(),
    shown = [],
    at = 0;
  var pick = function (c) {
    done();
    c.run();
  };
  var fill = function () {
    var v = q.value.trim();
    shown = v ? uiMatch(v, all) : all.slice();
    var same = shown.some(function (c) {
      return c.label.toLowerCase() === v.toLowerCase();
    });
    if (v && T)
      I.forEach(function (i) {
        if ((i.name || '').toLowerCase().indexOf(v.toLowerCase()) < 0) return;
        shown.push({
          label: i.name,
          hint: 'Item',
          icon: 'note',
          run: function () {
            S.sel = i.id;
            go('data');
          },
        });
      });
    /* asking Claude is always last, and stays in sight under a long list */
    var ask =
      !v || same
        ? []
        : [
            {
              label: 'Ask Claude: ' + v,
              hint: 'Claude plans it, you confirm',
              icon: 'ask',
              ask: true,
              run: function () {
                UI.ask(v);
              },
            },
          ];
    var found = shown;
    shown = found.concat(ask);
    at = Math.min(at, Math.max(0, shown.length - 1));
    var row = function (c, i) {
      return h(
        'button',
        {
          type: 'button',
          role: 'option',
          class: 'tk-palitem' + (c.ask ? ' tk-palask' : ''),
          'aria-selected': i === at ? 'true' : 'false',
          onclick: function () {
            pick(c);
          },
        },
        icon(c.icon, 18),
        h('span', { class: 'tk-pallab', text: c.label }),
        h('span', { class: 'tk-mute', text: c.hint }),
      );
    };
    list.replaceChildren.apply(
      list,
      growList('find:' + id + ':' + v, found, row, {
        first: 40,
        least: Math.min(at + 1, found.length),
        end: h('span'),
      }).concat(
        ask.map(function (c) {
          return row(c, found.length);
        }),
      ),
    );
    var on = list.querySelector('[aria-selected="true"]');
    if (on && at) on.scrollIntoView({ block: 'nearest' });
  };
  q.addEventListener('input', function () {
    at = 0;
    fill();
  });
  q.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = Math.max(0, Math.min(shown.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
      fill();
    } else if (e.key === 'Enter' && shown[at]) {
      e.preventDefault();
      pick(shown[at]);
    }
  });
  return { list: list, fill: fill };
}
/* On a phone the keyboard covers the bottom of the screen. So the menu moves to the top while its search is in use,
   and once there are words in it, only the results show. */
function uiFindTop(d, q) {
  d.classList.remove('tk-findtop', 'tk-finding');
  /* not on focus: a dialog that opens gives its first field the focus by itself */
  var top = function () {
    var vv = window.visualViewport;
    d.style.setProperty('--tk-seen', Math.round(vv ? vv.height : window.innerHeight) + 'px');
    d.classList.add('tk-findtop');
  };
  q.addEventListener('click', top);
  q.addEventListener('input', function () {
    top();
    d.classList.toggle('tk-finding', !!q.value.trim());
  });
}
/* ---------- a form put away with changes in it keeps them ---------- */
/* Close, Escape or another dialog puts a form away. Cancel and Save are the person's own answer, so they keep nothing.
   Kept changes stay in memory only, under the place, the thing selected, and what the form held when it opened. */
var UIF = { open: [], kept: {} };
function uiFormVals(f) {
  var v = {};
  [].forEach.call(f.elements, function (e) {
    if (e.id && /^f_/.test(e.id) && ['password', 'file'].indexOf(e.type) < 0)
      v[e.id] = e.type === 'checkbox' ? e.checked : e.value;
  });
  return v;
}
function uiFormFill(f, v) {
  [].forEach.call(f.elements, function (e) {
    if (!(e.id in v)) return;
    if (e.type === 'checkbox') e.checked = v[e.id];
    else e.value = v[e.id];
  });
}
/* called as a form is put away; true when something was kept */
function uiKeepForms() {
  var kept = false;
  UIF.open = UIF.open.filter(function (st) {
    if (!dlg.contains(st.form)) return false;
    var v = uiFormVals(st.form);
    if (st.done || JSON.stringify(v) === st.was) return false;
    UIF.kept[st.key] = v;
    return !(kept = true);
  });
  return kept;
}
function uiKeepable(f, submit) {
  var st = { form: f, was: JSON.stringify(uiFormVals(f)), done: false };
  st.key = [T ? T.id : '', S.view, S.sel, submit, f.innerText || f.textContent, st.was].join('|');
  var old = UIF.kept[st.key];
  if (old) {
    uiFormFill(f, old);
    delete UIF.kept[st.key];
    f.prepend(
      h(
        'p',
        { class: 'tk-kept', role: 'status' },
        'Your unsaved changes are back. ',
        h('button', {
          type: 'button',
          class: 'linkbtn',
          text: 'Discard them',
          onclick: function () {
            st.done = true;
            dlg.close();
          },
        }),
      ),
    );
  }
  var cancel = f.querySelector('.frow button[type="button"]');
  if (cancel)
    cancel.addEventListener(
      'click',
      function () {
        st.done = true;
      },
      true,
    );
  UIF.open.push(st);
  return st;
}
(function () {
  var make = formEl;
  formEl = function (fields, submit, onSubmit) {
    if (!uiNew()) return make.apply(this, arguments);
    var st = null,
      f = make.call(this, fields, submit, function (v) {
        st.done = true;
        return Promise.resolve()
          .then(function () {
            return onSubmit(v);
          })
          .then(
            function (r) {
              st.done = r !== false;
              return r;
            },
            function (er) {
              st.done = false;
              throw er;
            },
          );
      });
    st = uiKeepable(f, submit);
    return f;
  };
  var show = modal;
  modal = function () {
    /* a form made for this dialog is not in it yet, so it stays on the list */
    var next = UIF.open.filter(function (st) {
      return !dlg.contains(st.form);
    });
    if (dlg.open) {
      uiKeepForms();
      UIF.open = UIF.open.concat(next);
    }
    return show.apply(this, arguments);
  };
  dlg.addEventListener('close', function () {
    if (!dlg.open && uiKeepForms()) toast('Not saved yet. Open it again to carry on: your changes are kept.');
  });
  /* choosing a note is not a move: Back leaves the board, and does not step back through what was selected */
  var sync = syncHash,
    bare = function (x) {
      return String(x || '').replace(/-s[A-Za-z0-9]+$/, '');
    };
  syncHash = function () {
    if (uiNew() && S.hashed && bare(stateHash()) === bare(S.hashed)) S.fromHash = true;
    return sync.apply(this, arguments);
  };
})();
