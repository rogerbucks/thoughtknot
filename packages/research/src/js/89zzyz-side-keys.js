/* Side bars by keyboard (spec/07): the arrow keys, Home, End and typing a name, in Pages and notes (89zc) and in the
   Navigator (32). Alt with an arrow key still moves a page (71a). Typing finds a name only while the keyboard is in
   use, so a click in the list leaves the canvas's own letter keys alone. */
var SDK = { typed: '', at: 0, wait: 800 };

/* the two lists: their rows, the name in a row, and what folds a row */
function sdkList(t) {
  var br = t.closest('#tkSide .tk-brlist'),
    box = br || t.closest('#sidebody');
  if (!box) return null;
  var rows = br ? '.tk-brname,.tk-brhead h3 button' : '.trow[data-key] a',
    row = t.closest(br ? '.tk-brrow,.tk-brhead' : '.trow[data-key]');
  return {
    box: box,
    names: function () {
      return [].slice.call(box.querySelectorAll(rows));
    },
    name: row && row.querySelector(rows),
    fold: row && row.querySelector('button[aria-expanded]'),
    /* the Navigator is drawn again when a row folds, and gives the focus back to this one (71a) */
    key: br ? '' : row && row.getAttribute('data-key'),
  };
}
/* the row that holds this one: the row above its list */
function sdkUp(l) {
  var ul = l.name && l.name.closest('ul'),
    li = ul && ul.parentNode.closest('li,section');
  if (!li) return null;
  return li.querySelector('.tk-brname,.tk-brhead h3 button,.trow[data-key] a');
}
function sdkGo(el) {
  if (!el) return;
  CVK.keys = true;
  el.focus();
  el.scrollIntoView({ block: 'nearest' });
}
/* the next name that starts with what was typed, from the row after this one */
function sdkFind(l, ch) {
  var again = now() - SDK.at < SDK.wait;
  SDK.typed = (again ? SDK.typed : '') + ch.toLowerCase();
  SDK.at = now();
  growAll(l.box);
  var all = l.names(),
    i = all.indexOf(l.name),
    /* a longer start may still fit the row it is on */
    from = SDK.typed.length > 1 ? i : i + 1;
  for (var n = 0; n < all.length; n++) {
    var el = all[(from + n + all.length) % all.length];
    if (el.textContent.trim().toLowerCase().indexOf(SDK.typed) === 0) return el;
  }
  return null;
}
/* true when the key was for the list */
function sdkKey(e) {
  var t = e.target,
    k = e.key;
  if (!t.closest || !k || e.altKey || e.ctrlKey || e.metaKey || dlg.open) return false;
  /* from the search field, down goes into the list */
  if (k === 'ArrowDown' && t.matches('#tkSideQ,#sideq')) {
    var first = document.querySelector(t.id === 'sideq' ? '#sidebody .trow[data-key] a' : '#tkSide .tk-brname');
    sdkGo(first);
    return !!first;
  }
  var l = t.closest('input,select,textarea') ? null : sdkList(t);
  if (!l || !l.name) return false;
  var all = l.names(),
    i = all.indexOf(l.name),
    shut = l.fold && l.fold.getAttribute('aria-expanded') === 'false';
  /* any other key ends the name that was being typed */
  if (k.length > 1) SDK.typed = '';
  if (k === 'ArrowDown') sdkGo(all[i + 1]);
  else if (k === 'ArrowUp' && i === 0) sdkGo(document.querySelector(l.key ? '#sideq' : '#tkSideQ'));
  else if (k === 'ArrowUp') sdkGo(all[i - 1]);
  else if (k === 'Home') sdkGo(all[0]);
  else if (k === 'End') {
    growAll(l.box);
    all = l.names();
    sdkGo(all[all.length - 1]);
  } else if (k === 'ArrowRight' || k === 'ArrowLeft') {
    if (l.fold && shut === (k === 'ArrowRight')) {
      if (l.key) S.navFocus = l.key;
      else l.name.focus();
      CVK.keys = true;
      l.fold.click();
    } else if (k === 'ArrowLeft') sdkGo(sdkUp(l));
    else if (l.fold) sdkGo(all[i + 1]);
  } else if (k.length === 1 && CVK.keys && (k !== ' ' || (SDK.typed && now() - SDK.at < SDK.wait)))
    sdkGo(sdkFind(l, k));
  else return false;
  return true;
}
window.addEventListener(
  'keydown',
  function (e) {
    if (!sdkKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
