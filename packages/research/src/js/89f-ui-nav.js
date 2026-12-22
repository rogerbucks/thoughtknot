/* ---------- interface navigation (spec/30) ---------- */
/* Five jobs, the rail, the top bar, the phone menu and the command palette. */
/* Desktop and tablet, 768 px and wider: a 68 px icon rail, 232 px with labels. A top bar holds the breadcrumb, the
   view switch, the share pill and Share. Phone: a top bar with the title and Share. A bottom bar holds Menu, the
   Ask-or-do field and Tools. Every other view is reached through search, the command palette or the menu. */
var UI_JOBS = [
  { id: 'home', view: 'home', icon: 'home', label: 'Home' },
  { id: 'capture', view: 'inbox', icon: 'capture', label: 'Capture' },
  { id: 'boards', view: 'pages', icon: 'boards', label: 'Pages' },
  { id: 'check', view: 'review', icon: 'check', label: 'Check' },
  { id: 'ask', view: 'claude', icon: 'ask', label: 'Ask Claude' },
];
/* hooks the later steps fill: Tools opens the context strip; Ask sends a request to Claude's plan. askOpen, guide
   and selected come from the board and Ask steps. Other modules may add unfiled (a count for the Capture badge) and
   scratch ({ is(topicId), fileInto(ids) } for File into). */
var UI = {
  tools: function () {
    cfSetTools(!cfTools());
  },
  ask: function (text) {
    S.draft = text || '';
    go('claude');
  },
  lastPage: '',
};
function uiFixes() {
  return T
    ? checks().filter(function (c) {
        return c.block && !c.ok;
      }).length
    : 0;
}
function uiUnfiled() {
  var n = T && typeof capsWaiting === 'function' ? capsWaiting().length : 0;
  if (UI.unfiled) n += UI.unfiled() || 0;
  return n;
}
function uiJobOf(v) {
  if (v === 'pages' || v === 'map' || v === 'containers') return 'boards';
  if (v === 'overview') return 'home';
  var j = UI_JOBS.find(function (x) {
    return x.view === v;
  });
  return j ? j.id : '';
}
function uiOpenJob(j) {
  if (j.id === 'boards') {
    var pg = (S.page && pageById(S.page)) || pageById(UI.lastPage) || kidsOf('')[0];
    if (pg) {
      openPage(pg.id);
      return;
    }
  }
  go(j.view);
}
function uiBadge(id) {
  return id === 'check' ? uiFixes() : id === 'capture' ? uiUnfiled() : 0;
}
/* the page being shown, if a page is on screen */
function uiPage() {
  return S.view === 'pages' && S.page && !S.fc ? pageById(S.page) : null;
}
function uiTitle() {
  var pg = uiPage();
  if (!T && (S.view === 'pages' || S.view === 'overview')) return viewLabel('home');
  return pg ? pg.name : viewLabel(S.view);
}
function uiEl(id, tag, attrs) {
  var e = document.getElementById(id);
  if (!e) {
    e = h(tag, Object.assign({ id: id }, attrs || {}));
    document.body.append(e);
  }
  return e;
}
/* ---------- desktop rail ---------- */
function uiRail() {
  var rail = uiEl('tkRail', 'nav', { 'aria-label': 'Main' });
  var job = uiJobOf(S.view);
  var items = [
    ibtn({
      icon: 'search',
      label: 'Search or command',
      key: 'Ctrl+K',
      cls: 'tk-railbtn',
      onclick: function () {
        uiPalette('');
      },
    }),
  ];
  UI_JOBS.forEach(function (j) {
    var b = ibtn({
      icon: j.icon,
      label: j.label,
      cls: 'tk-railbtn',
      badge: uiBadge(j.id),
      data: { job: j.id },
      onclick: function () {
        uiOpenJob(j);
      },
    });
    if (job === j.id) b.setAttribute('aria-current', 'page');
    items.push(b);
    if (j.id === 'boards' && uiLabels() && T) {
      var list = h('div', { class: 'tk-railpages' });
      PG.slice()
        .sort(function (a, b2) {
          return (a.at || 0) - (b2.at || 0);
        })
        .forEach(function (p) {
          list.append(
            h('button', {
              type: 'button',
              class: 'tk-railpage',
              'aria-current': S.view === 'pages' && S.page === p.id ? 'page' : null,
              text: p.name,
              onclick: function () {
                openPage(p.id);
              },
            }),
          );
        });
      items.push(list);
    }
  });
  items.push(h('span', { class: 'tk-grow' }));
  var st = ibtn({
    icon: 'settings',
    label: 'Settings',
    cls: 'tk-railbtn',
    onclick: function () {
      go('settings');
    },
  });
  if (S.view === 'settings') st.setAttribute('aria-current', 'page');
  items.push(st);
  rail.replaceChildren.apply(rail, items);
}
/* ---------- the top bar ---------- */
function uiCrumbMenu() {
  var m = uiEl('tkCrumbMenu', 'div', { class: 'tk-pop', popover: 'auto', role: 'menu', 'aria-label': 'Switch canvas' });
  var rows = [h('div', { class: 'tk-pophead', text: 'Canvases in ' + (T ? T.name : 'this workspace') })];
  PG.forEach(function (p) {
    rows.push(
      h('button', {
        type: 'button',
        role: 'menuitem',
        class: 'tk-popitem',
        text: p.name,
        onclick: function () {
          m.hidePopover();
          openPage(p.id);
        },
      }),
    );
  });
  if (S.topics.length > 1) {
    rows.push(h('div', { class: 'tk-pophead', text: 'Workspaces' }));
    S.topics.forEach(function (t) {
      rows.push(
        h('button', {
          type: 'button',
          role: 'menuitem',
          class: 'tk-popitem',
          'aria-current': t.id === S.topicId ? 'true' : null,
          text: t.name,
          onclick: function () {
            m.hidePopover();
            S.topicId = t.id;
            S.page = '';
            S.sel = '';
            save();
            render();
          },
        }),
      );
    });
  }
  m.replaceChildren.apply(m, rows);
  return m;
}
function uiViewSwitch(pg, modes) {
  var cur = pmodeOf(pg.id);
  return h(
    'div',
    { class: 'tk-seg', role: 'group', 'aria-label': 'View this page as' },
    modes.map(function (m) {
      return h(
        'button',
        {
          type: 'button',
          class: 'tk-segbtn',
          'aria-pressed': cur === m[0] ? 'true' : 'false',
          'data-mode': m[0],
          'aria-label': m[1],
          title: m[1],
          onclick: function () {
            setPmode(pg.id, m[0]);
          },
        },
        icon(m[2], 18),
        h('span', { text: m[1] }),
      );
    }),
  );
}
var UI_MODES = [
  ['whiteboard', 'Canvas', 'boards'],
  ['document', 'Document', 'document'],
  ['outline', 'Outline', 'outline'],
  ['slides', 'Slides', 'slides'],
  ['graph', 'Graph', 'graph'],
];
function uiShareBtn() {
  var fixes = uiFixes();
  return ibtn({
    icon: 'share',
    label: 'Share',
    kind: 'primary',
    id: 'tkShare',
    cls: 'tk-share',
    badge: uiPhone() ? fixes : 0,
    onclick: function () {
      shareDialog();
    },
  });
}
/* under a board's name on a phone: its workspace, and the view when it is not the board itself */
function uiSub(pg) {
  var m = uiModesFor(pg).find(function (x) {
    return x[0] === pmodeOf(pg.id);
  });
  return T.name + (m && m[0] !== 'whiteboard' ? ' \u00b7 ' + m[1] : '');
}
/* Home is about every workspace, so it has nothing of its own to share */
function uiShares() {
  return !!T && S.view !== 'home';
}
function uiTop() {
  var top = uiEl('tkTop', 'header', { 'aria-label': 'Page' });
  var pg = uiPage(),
    fixes = uiFixes(),
    kids = [];
  if (uiPhone()) {
    kids.push(
      h(
        'div',
        { class: 'tk-title' },
        h('b', { text: uiTitle() }),
        pg
          ? h('span', {
              class: 'tk-sub',
              text: uiSub(pg),
            })
          : null,
      ),
    );
    kids.push(h('span', { class: 'tk-grow' }));
    kids.push(
      ibtn({
        icon: 'help',
        label: 'Help',
        cls: 'tk-help',
        onclick: function () {
          if (UI.guide) UI.guide();
          else go('how');
        },
      }),
    );
    if (uiShares()) kids.push(uiShareBtn());
  } else {
    uiCrumbMenu();
    kids.push(
      h(
        'button',
        {
          type: 'button',
          class: 'tk-btn tk-quiet tk-crumb',
          popovertarget: 'tkCrumbMenu',
          // the name starts with the words on the button, so voice control finds it (WCAG 2.5.3)
          'aria-label': (uiShares() ? T.name : 'ThoughtKnot') + ' \u203a ' + uiTitle() + ', switch canvas',
        },
        h('span', { class: 'tk-mute', text: uiShares() ? T.name : 'ThoughtKnot' }),
        h('span', { class: 'tk-mute', text: '\u203a' }),
        h('b', { text: uiTitle() }),
        icon('chevron', 16),
      ),
    );
    var ms = pg ? uiModesFor(pg) : [];
    if (pg) kids.push(uiViewSwitch(pg, ms.slice(0, 4)));
    if (ms.length > 4) kids.push(uiMoreViews(pg, ms.slice(4)));
    kids.push(h('span', { class: 'tk-grow' }));
    if (fixes && uiShares())
      kids.push(
        h(
          'button',
          {
            type: 'button',
            class: 'tk-pill',
            id: 'tkSharePill',
            onclick: function () {
              go('review');
            },
          },
          'Not ready to share \u00b7 ' + fixes + ' to fix',
        ),
      );
    if (uiShares()) kids.push(uiShareBtn());
  }
  top.replaceChildren.apply(top, kids);
}
/* ---------- phone bottom bar ---------- */
function uiBottom() {
  var bar = uiEl('tkBottom', 'div', { role: 'toolbar', 'aria-label': 'Actions' });
  if (bar.dataset.own) return;
  var sel = UI.selected ? UI.selected() : null;
  bar.replaceChildren(
    ibtn({
      icon: 'menu',
      label: 'Menu',
      id: 'tkMenuBtn',
      expanded: !!(document.getElementById('tkSheet') || {}).open,
      onclick: function () {
        uiMenu();
      },
    }),
    h(
      'button',
      {
        type: 'button',
        class: 'tk-ask',
        id: 'tkAsk',
        onclick: function () {
          if (UI.askOpen) UI.askOpen();
          else uiPalette('');
        },
      },
      icon('ask', 18),
      h('span', { text: askWaiting() || (sel ? 'Ask about this note\u2026' : 'Ask or do\u2026') }),
      icon('voice', 18),
    ),
    ibtn({
      icon: 'tools',
      label: 'Tools',
      id: 'tkToolsBtn',
      key: 'T',
      onclick: function () {
        UI.tools(this);
      },
    }),
  );
}
/* ---------- the phone menu: a bottom sheet ---------- */
function uiSheet(id, label) {
  var d = document.getElementById(id);
  if (!d) {
    d = h('dialog', { id: id, class: 'tk-sheet', 'aria-label': label });
    d.addEventListener('click', function (e) {
      if (e.target === d) d.close();
    });
    d.addEventListener('close', function () {
      uiBottom();
    });
    document.body.append(d);
  }
  return d;
}
