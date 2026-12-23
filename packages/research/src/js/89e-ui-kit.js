/* ---------- interface kit: design tokens, one icon set, icon buttons and the labels setting (spec/30) ---------- */
/* The redesigned interface turns on with body.ui2. It is the default. "Use the new interface" in Settings turns it off
   for this device (localStorage rb.ui: '1' off, anything else on). Labels on every icon button: localStorage rb.labels. */
var UI_ON = null,
  UI_LABELS = null;
function uiNew() {
  if (UI_ON != null) return UI_ON;
  try {
    return localStorage.getItem('rb.ui') !== '1';
  } catch (e) {
    return true;
  }
}
function uiSetNew(on) {
  UI_ON = !!on;
  try {
    localStorage.setItem('rb.ui', on ? '2' : '1');
  } catch (e) {}
  uiApply();
  draw();
}
function uiLabels() {
  if (UI_LABELS != null) return UI_LABELS;
  try {
    return localStorage.getItem('rb.labels') === '1';
  } catch (e) {
    return false;
  }
}
function uiSetLabels(on) {
  UI_LABELS = !!on;
  try {
    localStorage.setItem('rb.labels', on ? '1' : '0');
  } catch (e) {}
  uiApply();
  draw();
}
function uiPhone() {
  return window.innerWidth < 768;
}
function uiApply() {
  var b = document.body;
  b.classList.toggle('ui2', uiNew());
  b.classList.toggle('tk-labels', uiLabels());
  b.classList.toggle('tk-phone', uiPhone());
}
/* one line-icon set: 24 px grid, drawn at 18-22 px with a 1.8 px stroke */
var ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM20 20l-4-4',
  home: 'M4 11l8-7l8 7M6 9.5V20h12V9.5',
  capture: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5',
  boards: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  check: 'M12 3l7 3v6c0 4-3 7-7 9c-4-2-7-5-7-9V6zM9 12l2 2l4-4',
  ask: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z',
  convert: 'M5 19L15 9M13 7l4 4M18 3v4M16 5h4M20 13v3M18.5 14.5h3M7 4v3M5.5 5.5h3',
  settings:
    'M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM10.5 2.3L13.5 2.3L13.6 5A7.2 7.2 0 0 1 15.8 5.9L17.8 4.1L19.9 6.2L18.1 8.2A7.2 7.2 0 0 1 19 10.4L21.7 10.5L21.7 13.5L19 13.6A7.2 7.2 0 0 1 18.1 15.8L19.9 17.8L17.8 19.9L15.8 18.1A7.2 7.2 0 0 1 13.6 19L13.5 21.7L10.5 21.7L10.4 19A7.2 7.2 0 0 1 8.2 18.1L6.2 19.9L4.1 17.8L5.9 15.8A7.2 7.2 0 0 1 5 13.6L2.3 13.5L2.3 10.5L5 10.4A7.2 7.2 0 0 1 5.9 8.2L4.1 6.2L6.2 4.1L8.2 5.9A7.2 7.2 0 0 1 10.4 5z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  tools: 'M14.5 4a4.5 4.5 0 0 0-4.3 5.8L4 16v4h4l6.2-6.2A4.5 4.5 0 0 0 20 9.5l-3 3l-3-3l3-3A4.5 4.5 0 0 0 14.5 4z',
  share: 'M12 15V3M7 8l5-5l5 5M5 13v7h14v-7',
  pointer: 'M5 3l14 8l-6 1.5L10 19z',
  pan: 'M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5',
  lasso: 'M12 4c5 0 8 2.5 8 5.5S17 15 12 15S4 12.5 4 9.5S7 4 12 4zM8 14c-1 2-1 4 1 5c1.5.7 3 0 3-1.5',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5',
  draw: 'M4 20l4-1l11-11l-3-3L5 16zM14 7l3 3',
  highlighter: 'M9 15l-4 4h6l1.5-1.5M9 15l7-11l4 3l-8 11zM9 15l3 3',
  eraser: 'M4 16l9-9l6 6l-6 6H8zM9 11l6 6M8 19h12',
  image: 'M4 5h16v14H4zM4 16l5-5l4 4l3-3l4 4M15.5 8.5a1 1 0 1 0 0 .1',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  connect: 'M6 6a2 2 0 1 0 0 .1M18 18a2 2 0 1 0 0 .1M7.5 7.5l9 9',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  group: 'M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M8 8h8v8H8z',
  tidy: 'M4 6h7M4 12h11M4 18h16M15 4v4M19 10v4',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  export: 'M12 3v12M7 10l5 5l5-5M5 21h14',
  voice: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  comment: 'M4 5h16v11H9l-5 4z',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  help: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01',
  status: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM8 12l3 3l5-6',
  tags: 'M3 12V3h9l9 9l-9 9zM8 8h.01',
  details: 'M4 5h16v14H4zM14 5v14M16.5 9h1.5M16.5 12h1.5',
  palette:
    'M12 3a9 9 0 0 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5s1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.5-4-8-9-8zM7.5 11h.01M10 7h.01M15 7h.01',
  reorder: 'M7 4v16M4 7l3-3l3 3M17 20V4M14 17l3 3l3-3',
  document: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  outline: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  slides: 'M3 5h18v12H3zM8 21h8M12 17v4',
  graph: 'M6 6a2 2 0 1 0 0 .1M18 8a2 2 0 1 0 0 .1M10 18a2 2 0 1 0 0 .1M7.7 7l2 9M8 6l8 2M16.5 9.5l-5 7.5',
  done: 'M5 12l5 5l9-10',
  pen: 'M4 20l4-1l11-11l-3-3L5 16z',
  chevron: 'M6 9l6 6l6-6',
  up: 'M12 19V5M6 11l6-6l6 6',
  down: 'M12 5v14M6 13l6 6l6-6',
  indent: 'M4 6h16M11 12h9M11 18h9M4 10l3 3l-3 3',
  outdent: 'M4 6h16M11 12h9M11 18h9M7 10l-3 3l3 3',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  textcol: 'M6 19L12 4l6 15M8.2 13.5h7.6',
};
/* an icon as an SVG element; the name is one of ICONS, an unknown name draws nothing. Its class gives it its tint.
   bar: the colour the tool will use, drawn as a bar under the icon */
function icon(name, size, bar) {
  var px = size || 20,
    tall = bar ? 30 : 24;
  return s(
    'svg',
    {
      class: 'tk-ic tk-i-' + name,
      viewBox: '0 0 24 ' + tall,
      width: px,
      height: (px * tall) / 24,
      'aria-hidden': 'true',
      focusable: 'false',
    },
    s('path', { d: ICONS[name] || '' }),
    bar ? s('rect', { class: 'tk-icbar', x: 2, y: 23.5, width: 20, height: 5.5, rx: 1.5, fill: bar }) : null,
  );
}
/* an icon button: a real button with an accessible name and a tooltip that names its shortcut. Its label shows when
   the labels setting is on. o: {icon, label, key, kind ('quiet' | 'secondary' | 'primary'), pressed, expanded, id, onclick, bar (a colour)} */
function ibtn(o) {
  var b = h(
    'button',
    {
      type: 'button',
      class: 'tk-btn tk-' + (o.kind || 'quiet') + ' tk-ib' + (o.cls ? ' ' + o.cls : ''),
      id: o.id || null,
      // a count on the button is part of its name, so a screen reader says it too (WCAG 2.5.3)
      'aria-label': o.badge ? o.label + ', ' + o.badge : o.label,
      title: (o.key ? o.label + ' (' + o.key + ')' : o.label) + (o.bar ? ': ' + uiColName(o.bar) : ''),
      'aria-pressed': o.pressed == null ? null : o.pressed ? 'true' : 'false',
      'aria-expanded': o.expanded == null ? null : o.expanded ? 'true' : 'false',
      onclick: o.onclick || null,
    },
    o.icon ? icon(o.icon, o.size, o.bar) : null,
    h('span', { class: 'tk-lab', text: o.label }),
    o.badge ? h('span', { class: 'tk-badge', text: String(o.badge) }) : null,
  );
  if (o.data) for (var k in o.data) b.dataset[k] = o.data[k];
  return b;
}
/* a text button in one of the three styles */
function tbtn(label, kind, fn, id) {
  return h('button', {
    type: 'button',
    class: 'tk-btn tk-' + (kind || 'secondary'),
    id: id || null,
    text: label,
    onclick: fn,
  });
}
/* dark values of the same tokens; text keeps at least 4.5 to 1 against its ground */
var UI_DARK =
  '--tk-ground:#121214;--tk-dot:#2A2A2E;--tk-surface:#1C1C1F;--tk-border:#2E2E33;--tk-ink:#F2F2F4;--tk-mute:#A1A1A8;' +
  '--tk-accent:#6A62EE;--tk-sel:#2B2A4A;--tk-seltext:#C7D2FE;--tk-official:#4ADE80;--tk-mylink:#60A5FA;' +
  '--tk-unchecked:#FBBF24;--tk-danger:#F87171;--tk-danger-dark:#FCA5A5;--tk-hl:#713F12;--tk-hlpen:#EAB308;' +
  '--tk-dark:#2C2C30;--tk-sunken:#26262A;--tk-field:#232327;--tk-warnbg:#3A2A12;--tk-warnline:#6B4A1A;--tk-onunchecked:#1C1C1E;color-scheme:dark';
/* the tokens and the kit's styles, scoped to body.ui2 so the classic layout is untouched */
var UI_CSS = [
  'body.ui2{--tk-font:"Noto Sans",system-ui,-apple-system,"Segoe UI",sans-serif;--tk-s1:4px;--tk-s2:8px;--tk-s3:12px;--tk-s4:16px;--tk-s5:24px;--tk-s6:32px;',
  '--tk-r-ctl:8px;--tk-r-note:10px;--tk-r-bar:12px;--tk-r-sheet:18px;--tk-ground:#F7F7F5;--tk-dot:#D9D9D5;--tk-surface:#FFFFFF;--tk-border:#E2E2DF;',
  '--tk-ink:#1C1C1E;--tk-mute:#6B6B70;--tk-accent:#4338CA;--tk-sel:#EAE9FB;--tk-seltext:#312E81;--tk-official:#15803D;--tk-mylink:#2563EB;',
  '--tk-unchecked:#B45309;--tk-danger:#B91C1C;--tk-danger-dark:#FCA5A5;--tk-hl:#FEF08A;--tk-hlpen:#EAB308;--tk-dark:#1C1C1E;',
  '--tk-t1:12px;--tk-t2:14px;--tk-t3:16px;--tk-title:28px;--tk-hit:36px;font-family:var(--tk-font);',
  '--tk-sunken:#EFEFEC;--tk-field:#F2F2EF;--tk-warnbg:#FFF7ED;--tk-warnline:#F5D9B8;--tk-ontext:#FFFFFF;--tk-onunchecked:#FFFFFF}',
  /* dark: follows the device unless the Theme setting says Light, or set to Dark */
  '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) body.ui2{' + UI_DARK + '}}',
  ':root[data-theme="dark"] body.ui2{' + UI_DARK + '}',
  'body.ui2{background:var(--tk-ground);color:var(--tk-ink)}',
  'body.ui2.tk-phone,body.ui2 .tk-touch{--tk-hit:44px}',
  '@media (pointer:coarse){body.ui2{--tk-hit:44px}}',
  'body.ui2 .tk-btn{font:500 var(--tk-t2)/1.2 var(--tk-font);border-radius:var(--tk-r-ctl);min-height:var(--tk-hit);padding:0 var(--tk-s3);display:inline-flex;align-items:center;justify-content:center;gap:var(--tk-s2);cursor:pointer;color:var(--tk-ink);position:relative}',
  'body.ui2 .tk-primary{background:var(--tk-accent);border:1px solid var(--tk-accent);color:var(--tk-ontext)}',
  'body.ui2 .tk-secondary{background:var(--tk-surface);border:1px solid var(--tk-border)}',
  'body.ui2 .tk-quiet{background:transparent;border:1px solid transparent}',
  '@media (hover:hover){body.ui2 .tk-quiet:hover,body.ui2 .tk-secondary:hover{background:var(--tk-sel)}}',
  'body.ui2 .tk-btn[aria-pressed="true"],body.ui2 .tk-btn[aria-current="page"]{background:var(--tk-sel);color:var(--tk-seltext)}',
  'body.ui2 .tk-ib{min-width:var(--tk-hit);padding:0 var(--tk-s2)}',
  'body.ui2 .tk-ic{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}',
  'body.ui2 .tk-ib .tk-lab{display:none}',
  'body.ui2.tk-labels .tk-ib .tk-lab{display:inline}',
  'body.ui2 .tk-badge{font:600 var(--tk-t1)/16px var(--tk-font);min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--tk-unchecked);color:var(--tk-onunchecked)}',
  'body.ui2 .tk-ib .tk-badge{position:absolute;top:2px;right:2px}',
  'body.ui2.tk-labels .tk-ib .tk-badge{position:static}',
  'body.ui2 #toast{top:64px;bottom:auto;background:var(--tk-dark);color:#fff;border-radius:var(--tk-r-bar);font:500 var(--tk-t2)/1.4 var(--tk-font);z-index:80}',
  '@media (prefers-reduced-motion:reduce){body.ui2 .tk-anim{animation:none!important;transition:none!important}}',
].join('\n');
function uiStyles() {
  if (document.getElementById('tkKitCss')) return;
  document.head.append(h('style', { id: 'tkKitCss', text: UI_CSS }));
}
/* Settings: the labels choice and, until the new interface is the default, the switch that turns it on */
function uiSettings() {
  var labels = h('input', { type: 'checkbox', id: 'tkLabels' });
  labels.checked = uiLabels();
  labels.addEventListener('change', function () {
    uiSetLabels(labels.checked);
    toast(labels.checked ? 'Labels on every button.' : 'Icons only. Each button still names itself to screen readers.');
  });
  var on = h('input', { type: 'checkbox', id: 'tkNew' });
  on.checked = uiNew();
  on.addEventListener('change', function () {
    uiSetNew(on.checked);
  });
  var line = function (input, label, hint) {
    return h(
      'div',
      { class: 'setrow' },
      h(
        'label',
        { class: 'setlab', for: input.id },
        h('b', { text: label }),
        h('span', { class: 'small mute', text: hint }),
      ),
      input,
    );
  };
  return h(
    'section',
    { class: 'card', id: 'tkSettings' },
    h('h2', { text: 'Interface on this device' }),
    line(
      labels,
      'Show labels on all buttons',
      'Puts text beside every icon: the bars, the rail, strips, rings and menus.',
    ),
    line(on, 'Use the new interface', 'The content-first layout. Turn it off for the classic layout on this device.'),
  );
}
(function () {
  uiStyles();
  var settings = VIEWS.settings;
  VIEWS.settings = function () {
    var root = settings.apply(this, arguments);
    if (!root || !root.querySelectorAll) return root;
    /* after Display and accessibility, which it belongs with */
    var after = [].slice.call(root.querySelectorAll(':scope > section')).find(function (x) {
      var t = x.querySelector('h2');
      return t && t.textContent === 'Display and accessibility';
    });
    if (after) after.after(uiSettings());
    else root.prepend(uiSettings());
    return root;
  };
  var drawn = draw;
  draw = function () {
    uiApply();
    return drawn.apply(this, arguments);
  };
  window.addEventListener('resize', function () {
    var was = document.body.classList.contains('tk-phone');
    uiApply();
    if (was !== uiPhone()) render();
  });
  uiApply();
})();
