/* Interface, Escape and tooltips (spec/30). One press of Escape puts away one thing, the nearest first. */
/* ---------- Escape ---------- */
/* Steps other modules add after the ones here, such as a side panel: each puts one thing away and returns true. */
var UI_ESC = [];
/* true when something in front of the page takes this press itself: a window, a menu, a ring or a text field */
function escTaken(t) {
  return !!(
    S.dragging ||
    UIB.ring ||
    UIB.strip ||
    document.querySelector('dialog[open],#tkElMenu,#ctxmenu,#sqmBar,[popover]:popover-open') ||
    (t && t.closest && t.closest('input,textarea,select,[contenteditable="true"]'))
  );
}
/* puts the nearest thing away: a mode, then what is picked, then the one section that fills the page */
function escStep() {
  var bd = uiBoard();
  if (bd && inkOn(bd.c)) {
    /* the strokes stay; Done asks what to do with them */
    drawDone(bd.c);
    return true;
  }
  if (S.connect) {
    S.connect = false;
    S.from = '';
  } else if (bd && !UIB.space && (S.btool === 'pan' || S.btool === 'lasso')) S.btool = 'select';
  else if (bd && (S.multi.length || S.sel)) {
    S.multi = [];
    S.sel = '';
  } else if (S.view === 'pages' && S.fc) S.fc = '';
  else
    return UI_ESC.some(function (fn) {
      return fn();
    });
  toast('');
  render();
  return true;
}
/* ---------- tooltips ---------- */
/* The browser's own tooltip waits about a second. This one waits a moment, and none when the pointer goes straight
   from one button to the next. It shows the same title, which is back in place once the pointer leaves. */
var TIP = { el: null, still: null, box: null, t: 0, gone: 0, wait: 250, next: 400 };
function tipHide() {
  clearTimeout(TIP.t);
  if (TIP.box) {
    TIP.box.remove();
    TIP.box = null;
    TIP.gone = now();
  }
  var e = TIP.el;
  TIP.el = null;
  if (e && !e.hasAttribute('title')) e.setAttribute('title', TIP.text);
}
function tipShow() {
  var e = TIP.el;
  if (!e || !e.isConnected) {
    tipHide();
    return;
  }
  var box = h('div', { id: 'tkTip', role: 'tooltip', text: TIP.text }),
    r = e.getBoundingClientRect();
  /* a window in front of the page hides everything outside it */
  (e.closest('dialog,[popover]') || document.body).append(box);
  TIP.box = box;
  var b = box.getBoundingClientRect(),
    side = e.closest('#tkRail'),
    x = side ? r.right + 8 : r.left + r.width / 2 - b.width / 2,
    y = side ? r.top + r.height / 2 - b.height / 2 : r.bottom + 8;
  if (!side && y + b.height > window.innerHeight - 8) y = r.top - b.height - 8;
  box.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - b.width - 8, x))) + 'px';
  box.style.top = Math.round(Math.max(8, y)) + 'px';
}
function tipFor(e) {
  if (e === TIP.el) return;
  tipHide();
  if (!e) return;
  TIP.el = e;
  TIP.text = e.getAttribute('title');
  e.removeAttribute('title');
  /* a control with no other name keeps this one while its title is away */
  if (!e.hasAttribute('aria-label') && !e.textContent.trim()) e.setAttribute('aria-label', TIP.text);
  TIP.t = setTimeout(tipShow, now() - TIP.gone < TIP.next ? 0 : TIP.wait);
}
function tipAt(t) {
  if (TIP.el && TIP.el.contains(t)) return TIP.el;
  var e = t && t.closest && t.closest('[title]');
  return e && e.namespaceURI !== NS && e.getAttribute('title').trim() ? e : null;
}
(function () {
  window.addEventListener(
    'keydown',
    function (e) {
      tipHide();
      if (e.key !== 'Escape' || !uiNew() || e.defaultPrevented || escTaken(e.target) || !escStep()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  /* after a press nothing shows until the pointer moves, so what a press draws under it brings no tooltip */
  document.addEventListener('pointerover', function (e) {
    var p = TIP.still;
    if (p && Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) < 4) return;
    TIP.still = null;
    if (uiNew() && e.pointerType !== 'touch') tipFor(tipAt(e.target));
  });
  document.documentElement.addEventListener('pointerleave', tipHide);
  document.addEventListener('focusin', function (e) {
    if (uiNew() && e.target.matches && e.target.matches(':focus-visible')) tipFor(tipAt(e.target));
  });
  document.addEventListener('focusout', tipHide);
  window.addEventListener(
    'pointerdown',
    function (e) {
      tipHide();
      TIP.still = { x: e.clientX, y: e.clientY };
    },
    true,
  );
  window.addEventListener('wheel', tipHide, { capture: true, passive: true });
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (TIP.el && !TIP.el.isConnected) tipHide();
    return r;
  };
})();
