/* Interface zoom (spec/30): makes the bars, panels, menus, windows and text bigger or smaller. The canvas and the other
   drawn views keep their own zoom. One choice per device, in localStorage rb.uiZoom. The styles read it as --uz (97l). */
var UIZ = { steps: [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2], want: 1, on: 1 };
/* the zoom in use, for code that sets a size or a place in screen pixels */
function uiScale() {
  return UIZ.on;
}
/* how much the page around an element is zoomed, so that something dragged stays under the pointer */
function uiScaleOf(el) {
  return el.currentCSSZoom || 1;
}
/* The largest step that keeps this window's layout whole: a computer's needs 768 px, a phone's 312 px. */
function uizMost() {
  var room = window.innerWidth / (uiPhone() ? 312 : 768);
  return UIZ.steps.reduce(function (a, z) {
    return z <= room ? Math.max(a, z) : a;
  }, 1);
}
function uizSay() {
  return Math.round(UIZ.on * 100) + '%';
}
function uizApply() {
  UIZ.on = Math.min(UIZ.want, uizMost());
  var b = document.body,
    on = UIZ.on !== 1;
  if (on) b.style.setProperty('--uz', String(UIZ.on));
  else b.style.removeProperty('--uz');
  if (b.classList.contains('tk-uz') !== on) b.classList.toggle('tk-uz', on);
  /* the bars drop their words when the window has too few of their own pixels, as they do in a window that narrow */
  var room = on && !uiPhone() ? window.innerWidth / UIZ.on : 1e4;
  [
    ['tk-uzslim', 1100],
    ['tk-uzthin', 861],
  ].forEach(function (c) {
    if (b.classList.contains(c[0]) !== room < c[1]) b.classList.toggle(c[0], room < c[1]);
  });
  document.querySelectorAll('.tk-uzbox').forEach(uizPaint);
}
/* z: a step. The open view is not redrawn, so a note being typed in stays open. */
function uizSet(z) {
  var was = UIZ.on;
  UIZ.want = z;
  uizApply();
  try {
    if (z === 1) localStorage.removeItem('rb.uiZoom');
    else localStorage.setItem('rb.uiZoom', String(z));
  } catch (e) {}
  if (UIZ.on === was) return;
  uiMenuClose();
  uiStripClose();
  uiRingClose();
  /* what measures the window measures again */
  window.dispatchEvent(new Event('resize'));
  cvManyPlace();
}
/* d: 1 bigger, -1 smaller, 0 back to 100%. Always says where it ends up. */
function uizStep(d) {
  var most = uizMost(),
    at = UIZ.steps.indexOf(UIZ.on),
    to = d ? UIZ.steps[Math.max(0, Math.min(UIZ.steps.length - 1, at + d))] : 1,
    end = to > most || to === UIZ.on;
  if (!end || !d) uizSet(to);
  /* an Undo on offer stays */
  if (document.querySelector('#toast button')) return;
  toast(
    'Interface zoom ' +
      uizSay() +
      (d && end ? (d > 0 ? '. That is the largest that fits this window.' : '. That is the smallest.') : ''),
  );
}

/* ---------- the control: −, the size (back to 100%), + ---------- */
function uizPaint(box) {
  var b = box.querySelectorAll('button');
  b[0].setAttribute('aria-disabled', UIZ.on === UIZ.steps[0] ? 'true' : 'false');
  b[1].textContent = uizSay();
  b[2].setAttribute('aria-disabled', UIZ.on >= uizMost() ? 'true' : 'false');
}
function uizBox() {
  var step = function (d) {
      return function () {
        uizStep(d);
      };
    },
    box = h(
      'div',
      { class: 'tk-uzbox', role: 'group', 'aria-label': 'Interface zoom' },
      ibtn({ icon: 'minus', label: 'Zoom the interface out', key: KEYN.force + ' with \u2212', onclick: step(-1) }),
      h('button', {
        type: 'button',
        class: 'tk-btn tk-quiet tk-zoomval',
        title: 'Back to 100% (' + KEYN.force + ' with 0)',
        onclick: step(0),
      }),
      ibtn({ icon: 'plus', label: 'Zoom the interface in', key: KEYN.force + ' with +', onclick: step(1) }),
    );
  uizPaint(box);
  return box;
}

/* ---------- keys: Alt (Option on a Mac) with plus, minus or 0. The browser keeps Ctrl and Cmd for its own zoom. ---------- */
function uizKey(e) {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  /* with Option held, a Mac types another sign, so the key's place counts too */
  if (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd') return 1;
  if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') return -1;
  if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') return 0;
  return null;
}
(function () {
  try {
    var z = parseFloat(localStorage.getItem('rb.uiZoom'));
    if (UIZ.steps.indexOf(z) >= 0) UIZ.want = z;
  } catch (e) {}
  uizApply();
  window.addEventListener('resize', function () {
    if (UIZ.want !== 1 || UIZ.on !== 1) uizApply();
  });
  document.addEventListener('keydown', function (e) {
    var d = uizKey(e);
    if (d == null) return;
    /* on a Mac, Option with these keys types a dash or a sign */
    if (MAC && e.target.closest && e.target.closest('input,textarea,[contenteditable]')) return;
    e.preventDefault();
    uizStep(d);
  });
  var set = uiSettings;
  uiSettings = function () {
    var root = set.apply(this, arguments);
    root.querySelector('h2').after(
      h(
        'div',
        { class: 'setrow' },
        h(
          'div',
          { class: 'setlab' },
          h('b', { text: 'Interface zoom' }),
          h('span', {
            class: 'small mute',
            text:
              'Bars, menus, windows and text. The canvas and the graph keep their own zoom.' +
              (uiPhone() ? '' : ' Shortcut: ' + KEYN.force + ' with + or \u2212, and with 0 for 100%.'),
          }),
        ),
        uizBox(),
      ),
    );
    return root;
  };
  var menu = uiMenu;
  uiMenu = function () {
    var r = menu.apply(this, arguments);
    document
      .querySelector('#tkSheet .tk-sheetlabels')
      .before(h('div', { class: 'tk-uzrow' }, h('span', { text: 'Interface zoom' }), uizBox()));
    return r;
  };
  var cmds = uiCommands;
  uiCommands = function () {
    return cmds.apply(this, arguments).concat(
      [
        ['Zoom the interface in', 'plus', 1],
        ['Zoom the interface out', 'minus', -1],
        ['Interface zoom back to 100%', 'fit', 0],
      ].map(function (a) {
        return {
          label: a[0],
          hint: 'Setting, now ' + uizSay(),
          icon: a[1],
          run: function () {
            uizStep(a[2]);
          },
        };
      }),
    );
  };
})();
