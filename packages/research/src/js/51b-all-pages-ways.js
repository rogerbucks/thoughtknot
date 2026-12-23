/* ---------- All pages, the ways in (spec/57) ----------
   The panel has it on the word "Pages", and the rail on a second press of Pages. The list under the page's name, the
   phone's menu and the command box have it too. */
/* opens every page at once, in the view that is on screen now */
function openAll() {
  var pg = uiPage();
  if (pg && !pg.all) setPageViewOf(ALLP.id, pmodeOf(pg.id));
  S.sel = '';
  openPage(ALLP.id);
}
(function () {
  /* in the panel, the arrow folds the list and the word "Pages" shows them all */
  var head = brHead,
    section = brSecRow,
    cmds = uiCommands;
  brHead = function (id, label, count) {
    var el = head.apply(this, arguments);
    if (id !== 'pages') return el;
    var fold = el.querySelector('h3 button'),
      words = [].slice.call(fold.children, 1);
    fold.classList.add('allfold');
    fold.setAttribute('aria-label', 'List of pages');
    fold.after(
      h(
        'button',
        {
          type: 'button',
          class: 'allgo',
          'data-k': 'all:pages',
          'aria-current': allOn() ? 'page' : null,
          'aria-label': label + ', ' + count + '. Show all pages',
          title: 'Show all pages',
          onclick: function () {
            if (uiPhone()) BR.open = false;
            openAll();
          },
        },
        words,
      ),
    );
    return el;
  };
  /* the panel offers no "Add to this page" where there is no one page */
  brSecRow = function () {
    return allOn() ? allAs(null, section, this, arguments) : section.apply(this, arguments);
  };
  uiCommands = function () {
    var out = cmds.apply(this, arguments);
    if (T) out.push({ label: 'All pages', hint: 'Every page, in any view', icon: 'boards', run: openAll });
    return out;
  };
})();
