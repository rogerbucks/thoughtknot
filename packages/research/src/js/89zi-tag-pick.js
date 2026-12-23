/* The tag filter, part 2 (spec/32): choosing the tags, and the ways in. */
/* ---------- choosing tags ---------- */
/* The filter as buttons can show it: tags in, tags out, and any or all. Null when it was typed in a longer form. */
function tvModel(ex) {
  if (!ex) return { inc: [], not: [], any: false };
  var one = ex.groups.every(function (g) {
    return g.length === 1;
  });
  if (ex.rest || (ex.groups.length > 1 && !one)) return null;
  return { inc: [].concat.apply([], ex.groups), not: ex.not.slice(), any: ex.groups.length > 1 };
}
function tvWrite(m) {
  var tag = function (t) {
    return '#' + t;
  };
  return m.inc
    .map(tag)
    .join(m.any ? ' or ' : ' ')
    .concat(
      m.not
        .map(function (t) {
          return ' -#' + t;
        })
        .join(''),
    )
    .trim();
}
/* one press shows a tag, a second leaves it out, a third lets it go */
function tvPress(t) {
  var m = tvModel(tvEx()) || { inc: [], not: [], any: false },
    i = m.inc.indexOf(t),
    o = m.not.indexOf(t);
  if (i >= 0) {
    m.inc.splice(i, 1);
    m.not.push(t);
  } else if (o >= 0) m.not.splice(o, 1);
  else m.inc.push(t);
  tvSet(tvWrite(m));
  tvPaint();
}
function tvTags() {
  var n = {};
  tvRecs().forEach(function (o) {
    var mine = {};
    tagsOf(o).forEach(function (t) {
      t.split('/').forEach(function (x, i, p) {
        mine[p.slice(0, i + 1).join('/')] = 1;
      });
    });
    Object.keys(mine).forEach(function (t) {
      n[t] = (n[t] || 0) + 1;
    });
  });
  return n;
}
function tvChip(t, n, m) {
  var st = m && m.inc.indexOf(t) >= 0 ? 'in' : m && m.not.indexOf(t) >= 0 ? 'out' : '';
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-btn tk-secondary tk-tagchip',
      'data-tag': t,
      'data-st': st,
      'aria-label': '#' + t + ', ' + (n || 0) + ' here' + (st === 'in' ? ', shown' : st === 'out' ? ', left out' : ''),
      'aria-pressed': st ? 'true' : 'false',
      onclick: function () {
        tvPress(t);
      },
    },
    h('span', { text: (st === 'in' ? '\u2713 ' : st === 'out' ? '\u2212 ' : '') + '#' + t }),
    h('span', { class: 'tk-mute', text: String(n || 0) }),
  );
}
function tvPaint() {
  var box = document.getElementById('tkTagPick');
  if (!box) return;
  var was = document.activeElement,
    at = was && box.contains(was) ? was.dataset.tag || was.id : '',
    n = tvTags(),
    ex = tvEx(),
    m = tvModel(ex),
    saved = tagSaved();
  if (m)
    m.inc.concat(m.not).forEach(function (t) {
      n[t] = n[t] || 0;
    });
  var tags = Object.keys(n).sort();
  var how = function (any, label, id) {
    return h('button', {
      type: 'button',
      class: 'tk-segbtn',
      id: id,
      'aria-pressed': m.any === any ? 'true' : 'false',
      text: label,
      onclick: function () {
        m.any = any;
        tvSet(tvWrite(m));
        tvPaint();
      },
    });
  };
  var clear = tbtn(
    'Show all',
    'secondary',
    function () {
      tvSet('');
      tvPaint();
    },
    'tkTagNone',
  );
  clear.disabled = !ex;
  box.replaceChildren.apply(
    box,
    [
      h('div', { class: 'tk-pickhead' }, h('b', { text: 'Filter by tag' }), h('span', { class: 'tk-grow' }), clear),
      tags.length
        ? h('p', { class: 'small tk-mute', text: 'Press once to show a tag, twice to leave it out.' })
        : h('p', { class: 'small tk-mute', text: 'Nothing here has a tag yet. Write #word in a note to add one.' }),
      h(
        'div',
        { class: 'tk-tagchips', role: 'group', 'aria-label': 'Tags here' },
        tags.map(function (t) {
          return tvChip(t, n[t], m);
        }),
      ),
      m && m.inc.length > 1
        ? h(
            'div',
            { class: 'tk-seg', role: 'group', 'aria-label': 'Match' },
            how(false, 'All of these', 'tkTagAll'),
            how(true, 'Any of these', 'tkTagAny'),
          )
        : null,
      saved.length
        ? h(
            'div',
            { class: 'tk-tagchips', role: 'group', 'aria-label': 'Saved filters' },
            h('span', { class: 'tk-picklab', text: 'Saved filters' }),
            saved.map(function (x, i) {
              return h('button', {
                type: 'button',
                class: 'tk-btn tk-secondary',
                id: 'tkTagSaved' + i,
                'aria-pressed': x.q === tvText() ? 'true' : 'false',
                text: x.name,
                onclick: function () {
                  tvSet(x.q);
                  tvPaint();
                },
              });
            }),
          )
        : null,
      ex
        ? tbtn(
            'Save this filter\u2026',
            'quiet',
            function () {
              box.hidePopover();
              tagSaveFilter(tvText());
            },
            'tkTagSave',
          )
        : null,
    ].filter(Boolean),
  );
  var back =
    at &&
    [].find.call(box.querySelectorAll('button'), function (b) {
      return (b.dataset.tag || b.id) === at && !b.disabled;
    });
  if (at) (back || box.querySelector('button:not(:disabled)') || box).focus();
}
function tvOpen(e) {
  if (!tvKey()) {
    toast('Open a page or a canvas first.');
    return;
  }
  var box = document.getElementById('tkTagPick');
  if (!box) {
    box = h('div', { id: 'tkTagPick', popover: 'auto', role: 'dialog', 'aria-label': 'Filter by tag', tabindex: '-1' });
    document.body.append(box);
  }
  tvPaint();
  var from = (e && e.currentTarget) || document.getElementById('tkFilter');
  box.style.cssText = '';
  if (from && !uiPhone()) {
    var r = from.getBoundingClientRect();
    box.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 8 - 348 * uiScale())) + 'px';
    box.style.top = r.bottom + 6 + 'px';
  }
  box.showPopover();
  (box.querySelector('.tk-tagchip') || box).focus();
}

/* ---------- the ways in: the top bar, Tools and the command list ---------- */
(function () {
  var top0 = uiTop;
  uiTop = function () {
    var r = top0.apply(this, arguments),
      gap = document.querySelector('#tkTop > .tk-grow');
    if (!uiPhone() && gap && tvKey())
      gap.before(
        ibtn({
          icon: 'filter',
          label: 'Filter by tag',
          key: 'F',
          id: 'tkFilter',
          pressed: !!tvEx(),
          onclick: tvOpen,
        }),
      );
    return r;
  };
  UI_TOOLS.push(['filter', 'Filter', 'filter', 'F']);
  UI_ANYWHERE.push('filter');
  var run0 = uiToolRun;
  uiToolRun = function (id) {
    if (id !== 'filter') return run0.apply(this, arguments);
    uiStripClose();
    tvOpen();
  };
  var menu0 = uiMenu;
  uiMenu = function () {
    var r = menu0.apply(this, arguments),
      d = document.getElementById('tkSheet'),
      head =
        d &&
        [].find.call(d.querySelectorAll('.tk-sheethead'), function (x) {
          return x.textContent === 'Go to';
        });
    if (head && tvKey())
      head.before(
        h(
          'button',
          {
            type: 'button',
            class: 'tk-sheetitem',
            id: 'tkMenuFilter',
            onclick: function () {
              d.close();
              tvOpen();
            },
          },
          icon('filter', 20),
          h('span', { text: 'Filter by tag' }),
        ),
      );
    return r;
  };
  var cmds0 = uiCommands;
  uiCommands = function () {
    var out = cmds0.apply(this, arguments);
    if (tvKey())
      out.push({
        label: 'Filter by tag',
        hint: 'This view',
        icon: 'filter',
        run: function () {
          tvOpen();
        },
      });
    return out;
  };
  document.addEventListener('keydown', function (e) {
    if (!uiNew() || !tvKey() || dlg.open || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key !== 'f' && e.key !== 'F') return;
    if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"],dialog')) return;
    e.preventDefault();
    tvOpen();
  });
})();
