/* Interface navigation, part 2 of 2 (spec/30). */
function uiMenu() {
  var d = uiSheet('tkSheet', 'Menu'),
    pg = uiPage();
  var q = h('input', {
    type: 'search',
    id: 'tkMenuQ',
    placeholder: 'Search or type a command',
    'aria-label': 'Search or type a command',
  });
  q.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      d.close();
      uiPalette(q.value);
    }
  });
  var item = function (ic, label, fn, cur) {
    return h(
      'button',
      {
        type: 'button',
        class: 'tk-sheetitem',
        'aria-current': cur ? 'page' : null,
        onclick: function () {
          d.close();
          fn();
        },
      },
      icon(ic, 20),
      h('span', { text: label }),
    );
  };
  var labels = h('input', { type: 'checkbox', id: 'tkMenuLabels' });
  labels.checked = uiLabels();
  labels.addEventListener('change', function () {
    uiSetLabels(labels.checked);
  });
  var job = uiJobOf(S.view);
  d.replaceChildren();
  add(d, [
    h('div', { class: 'tk-grab', 'aria-hidden': 'true' }),
    h('div', { class: 'tk-sheetsearch' }, icon('search', 18), q),
    pg ? h('div', { class: 'tk-sheethead', text: 'View this page as' }) : null,
    pg ? uiViewSwitch(pg, uiModesFor(pg)) : null,
    h('div', { class: 'tk-sheethead', text: 'Go to' }),
    UI_JOBS.map(function (j) {
      var b = item(
        j.icon,
        j.label,
        function () {
          uiOpenJob(j);
        },
        job === j.id,
      );
      var n = uiBadge(j.id);
      if (n) b.append(h('span', { class: 'tk-badge', text: String(n) }));
      return b;
    }),
    PG.length ? h('div', { class: 'tk-sheethead', text: 'Canvases in ' + (T ? T.name : '') }) : null,
    PG.map(function (p) {
      return item(
        'note',
        p.name,
        function () {
          openPage(p.id);
        },
        S.view === 'pages' && S.page === p.id,
      );
    }),
    item('settings', 'Settings', function () {
      go('settings');
    }),
    h(
      'label',
      { class: 'tk-sheetlabels', for: 'tkMenuLabels' },
      labels,
      h('span', { text: 'Show labels on all buttons' }),
    ),
  ]);
  d.querySelectorAll('.tk-seg button').forEach(function (b) {
    b.addEventListener('click', function () {
      d.close();
    });
  });
  if (!d.open) d.showModal();
  uiBottom();
}
/* ---------- the command palette ---------- */
function uiCommands() {
  var out = [];
  UI_JOBS.forEach(function (j) {
    out.push({
      label: j.label,
      hint: 'Go to',
      icon: j.icon,
      run: function () {
        uiOpenJob(j);
      },
    });
  });
  VIEWNAMES.forEach(function (v) {
    if (
      UI_JOBS.some(function (j) {
        return j.view === v;
      })
    )
      return;
    out.push({
      label: viewLabel(v),
      hint: 'View',
      icon: 'details',
      run: function () {
        go(v);
      },
    });
  });
  PG.forEach(function (p) {
    out.push({
      label: p.name,
      hint: 'Canvas',
      icon: 'boards',
      run: function () {
        openPage(p.id);
      },
    });
  });
  S.topics.forEach(function (t) {
    if (t.id === S.topicId) return;
    out.push({
      label: t.name,
      hint: 'Workspace',
      icon: 'home',
      run: function () {
        S.topicId = t.id;
        S.page = '';
        S.sel = '';
        save();
        render();
      },
    });
  });
  /* the header's own actions, wherever content first has put them */
  var seen = {};
  document.querySelectorAll('header.top button, #cfMenu .cfitems button').forEach(function (b) {
    if (['sideToggle', 'cfMore', 'cfAll'].indexOf(b.id) >= 0) return;
    var label = (b.getAttribute('aria-label') || b.textContent || '').trim();
    if (!label || seen[label]) return;
    seen[label] = 1;
    out.push({
      label: label.replace(/^\+\s*/, ''),
      hint: 'Action',
      icon: 'more',
      run: function () {
        b.click();
      },
    });
  });
  out.push({ label: 'Share', hint: 'Action', icon: 'share', run: shareDialog });
  [
    [
      'Export',
      'export',
      function () {
        exportDialog();
      },
    ],
    ['New workspace', 'plus', newTopic],
    ['Edit workspace', 'edit', editTopic],
    ['Backup', 'export', typeof backupDialog === 'function' ? backupDialog : null],
    ['Split or merge', 'group', typeof splitDialog === 'function' ? splitDialog : null],
  ].forEach(function (a) {
    if (a[2] && !seen[a[0]]) {
      seen[a[0]] = 1;
      out.push({ label: a[0], hint: 'Action', icon: a[1], run: a[2] });
    }
  });
  out.push({
    label: uiLabels() ? 'Hide button labels' : 'Show labels on all buttons',
    hint: 'Setting',
    icon: 'settings',
    run: function () {
      uiSetLabels(!uiLabels());
    },
  });
  return out;
}
function uiMatch(q, list) {
  var w = q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(function (c) {
    var t = (c.label + ' ' + c.hint).toLowerCase();
    return w.every(function (x) {
      return t.indexOf(x) >= 0;
    });
  });
}
function uiPalette(text) {
  var d = document.getElementById('tkPal');
  if (!d) {
    d = h('dialog', { id: 'tkPal', class: 'tk-pal', 'aria-label': 'Search or command' });
    d.addEventListener('click', function (e) {
      if (e.target === d) d.close();
    });
    document.body.append(d);
  }
  var q = h('input', {
    type: 'search',
    id: 'tkPalQ',
    placeholder: 'Search, go to, or ask Claude\u2026',
    'aria-label': 'Search or command',
    autocomplete: 'off',
  });
  var list = h('div', { class: 'tk-palist', role: 'listbox', id: 'tkPalList', 'aria-label': 'Results' });
  var all = uiCommands(),
    shown = [],
    at = 0;
  var pick = function (c) {
    d.close();
    c.run();
  };
  var fill = function () {
    var v = q.value.trim();
    shown = v ? uiMatch(v, all).slice(0, 12) : all.slice(0, 12);
    if (
      v &&
      !shown.some(function (c) {
        return c.label.toLowerCase() === v.toLowerCase();
      })
    )
      shown.push({
        label: 'Ask Claude: ' + v,
        hint: 'Claude plans it, you confirm',
        icon: 'ask',
        ask: true,
        run: function () {
          UI.ask(v);
        },
      });
    if (v && T)
      I.filter(function (i) {
        return (i.name || '').toLowerCase().indexOf(v.toLowerCase()) >= 0;
      })
        .slice(0, 5)
        .forEach(function (i) {
          shown.splice(shown.length - 1, 0, {
            label: i.name,
            hint: 'Item',
            icon: 'note',
            run: function () {
              S.sel = i.id;
              go('data');
            },
          });
        });
    at = Math.min(at, Math.max(0, shown.length - 1));
    list.replaceChildren.apply(
      list,
      shown.map(function (c, i) {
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
      }),
    );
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
  q.value = text || '';
  fill();
  d.replaceChildren(h('div', { class: 'tk-palq' }, icon('search', 20), q), list);
  if (!d.open) d.showModal();
  q.focus();
}
/* ---------- styles ---------- */
var UI_NAV_CSS = [
  'body.ui2>header.top,body.ui2>nav.tabs,body.ui2 #side,body.ui2 #view .cf-head,body.ui2 #view .pmodes{display:none!important}',
  'body.ui2>main{margin:0!important;max-width:none;padding:68px 16px 24px 84px}',
  'body.ui2.tk-labels:not(.tk-phone)>main{padding-left:248px}',
  'body.ui2.tk-phone>main{padding:60px 8px 84px}',
  'body.ui2>#tkRail,body.ui2>#tkTop,body.ui2>#tkBottom{margin:0!important}',
  'body:not(.ui2) #tkRail,body:not(.ui2) #tkTop,body:not(.ui2) #tkBottom{display:none}',
  '#tkRail{position:fixed;z-index:40;left:0;top:0;bottom:0;width:68px;display:flex;flex-direction:column;align-items:center;gap:4px;padding:12px 0;background:var(--tk-surface);border-right:1px solid var(--tk-border)}',
  'body.tk-labels #tkRail{width:232px;align-items:stretch;padding:12px}',
  'body.tk-labels #tkRail .tk-ib{justify-content:flex-start}',
  '#tkRail .tk-railbtn{width:48px;height:44px}',
  'body.tk-labels #tkRail .tk-railbtn{width:auto}',
  '.tk-railpages{display:flex;flex-direction:column;padding-left:32px}',
  '.tk-railpage{background:none;border:0;text-align:left;padding:6px 8px;border-radius:var(--tk-r-ctl);font:var(--tk-t2) var(--tk-font);color:var(--tk-mute);cursor:pointer;min-height:32px}',
  '.tk-railpage[aria-current="page"]{background:var(--tk-sel);color:var(--tk-seltext)}',
  '.tk-grow{flex:1}',
  'body.tk-phone #tkRail{display:none}',
  '#tkTop{position:fixed;z-index:40;top:0;left:68px;right:0;height:56px;display:flex;align-items:center;gap:12px;padding:0 16px;background:var(--tk-surface);border-bottom:1px solid var(--tk-border)}',
  'body.tk-labels:not(.tk-phone) #tkTop{left:232px}',
  'body.tk-phone #tkTop{left:0;height:52px;padding:0 8px 0 16px;gap:4px}',
  '#tkTop .tk-crumb{gap:6px;font-size:var(--tk-t3)}',
  '.tk-mute{color:var(--tk-mute)}',
  '.tk-title{display:flex;flex-direction:column;min-width:0}',
  '.tk-title b{font:600 var(--tk-t3)/1.2 var(--tk-font);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.tk-sub{font:var(--tk-t1) var(--tk-font);color:var(--tk-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.tk-seg{display:inline-flex;gap:2px;padding:2px;border-radius:var(--tk-r-ctl);background:var(--tk-sunken)}',
  '.tk-segbtn{display:inline-flex;align-items:center;gap:6px;border:0;background:none;border-radius:6px;padding:0 10px;min-height:32px;font:500 var(--tk-t2) var(--tk-font);color:var(--tk-mute);cursor:pointer}',
  '.tk-segbtn[aria-pressed="true"]{background:var(--tk-surface);color:var(--tk-ink);box-shadow:0 1px 2px rgba(0,0,0,.12)}',
  '.tk-segbtn .tk-ic{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
  'body:not(.tk-labels) #tkTop .tk-segbtn span{display:none}',
  '.tk-pill{border:1px solid var(--tk-warnline);background:var(--tk-warnbg);color:var(--tk-unchecked);border-radius:999px;padding:0 12px;min-height:32px;font:600 var(--tk-t1) var(--tk-font);cursor:pointer}',
  '#tkBottom{position:fixed;z-index:40;left:0;right:0;bottom:0;height:68px;display:none;align-items:center;gap:8px;padding:8px 8px calc(8px + env(safe-area-inset-bottom));background:var(--tk-surface);border-top:1px solid var(--tk-border)}',
  'body.ui2.tk-phone #tkBottom{display:flex}',
  '.tk-ask{flex:1;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 12px;border-radius:999px;border:1px solid var(--tk-border);background:var(--tk-field);color:var(--tk-mute);font:var(--tk-t2) var(--tk-font);cursor:text;text-align:left}',
  '.tk-ask span{flex:1}',
  '.tk-sheet{position:fixed;inset:auto 0 0 0;margin:0;width:100%;max-width:none;max-height:85vh;border:0;border-radius:var(--tk-r-sheet) var(--tk-r-sheet) 0 0;padding:8px 16px 24px;background:var(--tk-surface);color:var(--tk-ink);font-family:var(--tk-font);overflow:auto}',
  '.tk-sheet::backdrop{background:rgba(0,0,0,.3)}',
  '.tk-grab{width:40px;height:4px;border-radius:2px;background:var(--tk-border);margin:0 auto 12px}',
  '.tk-sheetsearch,.tk-palq{display:flex;align-items:center;gap:8px;border:1px solid var(--tk-border);border-radius:var(--tk-r-bar);padding:0 12px;background:var(--tk-field)}',
  '.tk-sheetsearch input,.tk-palq input{flex:1;border:0;background:none;min-height:44px;font:var(--tk-t3) var(--tk-font);outline:none}',
  '.tk-sheethead{font:600 var(--tk-t1) var(--tk-font);color:var(--tk-mute);text-transform:uppercase;letter-spacing:.04em;margin:16px 0 6px}',
  '.tk-sheetitem{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;border:0;background:none;border-radius:var(--tk-r-ctl);padding:0 8px;font:var(--tk-t3) var(--tk-font);color:var(--tk-ink);text-align:left;cursor:pointer}',
  '.tk-sheetitem span{flex:1}',
  '.tk-sheetitem[aria-current="page"]{background:var(--tk-sel);color:var(--tk-seltext)}',
  '.tk-sheet .tk-ic,.tk-pal .tk-ic,.tk-ask .tk-ic{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}',
  '.tk-sheet .tk-seg{display:flex}',
  '.tk-sheet .tk-segbtn{flex:1;justify-content:center;min-height:44px}',
  '.tk-sheetlabels{display:flex;align-items:center;gap:12px;min-height:44px;margin-top:12px;padding:0 8px;border-top:1px solid var(--tk-border);font:var(--tk-t3) var(--tk-font)}',
  '.tk-pal{width:min(640px,94vw);border:1px solid var(--tk-border);border-radius:var(--tk-r-bar);padding:12px;background:var(--tk-surface);color:var(--tk-ink);font-family:var(--tk-font);margin-top:12vh}',
  '.tk-pal::backdrop{background:rgba(0,0,0,.25)}',
  '.tk-palist{display:flex;flex-direction:column;margin-top:8px;max-height:60vh;overflow:auto}',
  '.tk-palitem{display:flex;align-items:center;gap:10px;min-height:40px;border:0;background:none;border-radius:var(--tk-r-ctl);padding:0 10px;text-align:left;cursor:pointer;font:var(--tk-t2) var(--tk-font);color:var(--tk-ink)}',
  '.tk-palitem[aria-selected="true"]{background:var(--tk-sel);color:var(--tk-seltext)}',
  '.tk-pallab{flex:1}',
  '.tk-palask .tk-pallab{font-weight:600}',
  '.tk-pop{border:1px solid var(--tk-border);border-radius:var(--tk-r-bar);padding:6px;background:var(--tk-surface);min-width:240px;font-family:var(--tk-font);box-shadow:0 8px 24px rgba(0,0,0,.12);position:fixed;top:52px;left:84px;margin:0}',
  '.tk-pophead{font:600 var(--tk-t1) var(--tk-font);color:var(--tk-mute);padding:8px 10px 4px}',
  '.tk-popitem{display:block;width:100%;text-align:left;border:0;background:none;border-radius:var(--tk-r-ctl);padding:8px 10px;font:var(--tk-t2) var(--tk-font);cursor:pointer}',
  '.tk-popitem:hover{background:var(--tk-sel)}',
  'body.ui2.tk-phone #toast{top:60px}',
  'body.ui2:not(.tk-phone) #toast{top:64px;left:calc(50% + 34px)}',
].join('\n');
(function () {
  document.head.append(h('style', { id: 'tkNavCss', text: UI_NAV_CSS }));
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (uiNew()) {
      if (uiPage()) UI.lastPage = S.page;
      uiRail();
      uiTop();
      uiBottom();
    }
    return r;
  };
  document.addEventListener('keydown', function (e) {
    if (!uiNew()) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      uiPalette('');
    }
  });
})();
