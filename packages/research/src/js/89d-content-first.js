/* ---------- content first: the content leads; tools wait behind Tools and the More menu (spec/28) ---------- */
/* Lean is the default. "Show all tools" brings back every control where it was. The choice is kept per device. */
var CF_KEEP = ['sideToggle', 'topicSel', 'hereNow', 'saveState', 'capBtn', 'cfMore', 'cfMenu'],
  CF_MARK = new Map();
var CF_ON = null; // the choice in this page, so Tools still works where storage is blocked
function cfTools() {
  if (CF_ON != null) return CF_ON;
  try {
    return localStorage.getItem('rb.tools') === '1';
  } catch (e) {
    return false;
  }
}
function cfSetTools(on) {
  CF_ON = !!on;
  try {
    localStorage.setItem('rb.tools', on ? '1' : '0');
  } catch (e) {}
  var m = document.getElementById('cfMenu');
  if (m && m.hidePopover && m.matches(':popover-open')) m.hidePopover();
  if (typeof sideApply === 'function') sideApply();
  draw();
  toast(on ? 'All tools shown.' : 'Content first: tools are in Tools and More.');
}
function cfApply() {
  document.body.classList.toggle('cf-lean', !cfTools());
}
/* the More menu in the header: actions that are not the content */
function cfMenu() {
  var hd = document.querySelector('header.top');
  if (!hd) return null;
  var menu = document.getElementById('cfMenu');
  if (menu) return menu;
  menu = h('div', { id: 'cfMenu', class: 'cfmenu', popover: 'auto', 'aria-label': 'More actions' });
  var more = h('button', {
    class: 'btn small',
    id: 'cfMore',
    type: 'button',
    'aria-label': 'More actions',
    title: 'More actions',
    popovertarget: 'cfMenu',
    text: '\u22ef',
  });
  var all = h('button', {
    class: 'btn small cftools',
    id: 'cfAll',
    type: 'button',
    onclick: function () {
      cfSetTools(!cfTools());
    },
  });
  menu.append(h('div', { class: 'cfitems' }), all);
  menu.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button');
    if (b && b !== all && menu.hidePopover) menu.hidePopover();
  });
  hd.append(more, menu);
  return menu;
}
/* move header actions into the menu when lean, and back to their own places when all tools show */
function cfHeader() {
  var hd = document.querySelector('header.top'),
    menu = cfMenu();
  if (!hd || !menu) return;
  var lean = !cfTools(),
    items = menu.querySelector('.cfitems');
  if (lean)
    [].slice.call(hd.children).forEach(function (el) {
      if (el.tagName !== 'BUTTON' || CF_KEEP.indexOf(el.id) >= 0) return;
      var mark = document.createComment('cf');
      el.before(mark);
      CF_MARK.set(el, mark);
      items.append(el);
    });
  else
    CF_MARK.forEach(function (mark, el) {
      if (mark.parentNode) mark.replaceWith(el);
    });
  if (!lean) CF_MARK.clear();
  var all = document.getElementById('cfAll');
  all.textContent = lean ? 'Show all tools' : 'Content first (hide tools)';
  all.setAttribute('aria-pressed', lean ? 'false' : 'true');
}
/* a page: keep its name, modes and content; hide the page list card, page admin and container tool rows */
function cfTag(root) {
  var q = function (sel) {
    return [].slice.call(root.querySelectorAll(sel));
  };
  q(':scope > section.card').forEach(function (sec) {
    var t = sec.querySelector('h2');
    if (t && t.textContent === 'Pages') sec.classList.add('cf-hide');
  });
  var head = root.querySelector(':scope > div.row');
  if (head && head.querySelector('h2')) {
    head.classList.add('cf-head');
    var after = false;
    [].slice.call(head.children).forEach(function (el) {
      if (el.classList.contains('sp')) after = true;
      else if (after) el.classList.add('cf-hide');
    });
    var tb = h('button', {
      class: 'btn small cf-toolbtn',
      type: 'button',
      'aria-pressed': cfTools() ? 'true' : 'false',
      title: 'Show or hide the page and container tools',
      text: 'Tools',
      onclick: function () {
        cfSetTools(!cfTools());
      },
    });
    head.append(tb);
  }
  q(':scope > .cmstrip').forEach(function (el) {
    el.classList.add('cf-hide');
  });
  q(':scope > section.card > div.row.small.mute').forEach(function (el) {
    el.classList.add('cf-hide');
  });
  q('.pcadd').forEach(function (el) {
    el.classList.add('cf-tool');
  });
  q('.bstage').forEach(function (st) {
    var row = st.previousElementSibling;
    if (row && row.classList.contains('row')) row.classList.add('cf-tool');
  });
}
(function () {
  var pages = VIEWS.pages;
  VIEWS.pages = function () {
    var root = pages.apply(this, arguments);
    if (root && S.page && root.querySelector) cfTag(root);
    return root;
  };
  var pinned = sidePinned;
  sidePinned = function () {
    if (!cfTools() && sideMode() !== 'wide') return false;
    return pinned.apply(this, arguments);
  };
  var drawn = draw;
  draw = function () {
    cfApply();
    var r = drawn.apply(this, arguments);
    cfHeader();
    return r;
  };
  cfApply();
})();
