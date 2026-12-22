/* ---------- Copy with formatting (spec/08). ---------- */
/* Apple Notes has no way in for a web page, but it keeps headings, lists and tables that are pasted. So this puts the
   export on the clipboard as rich text. Plain text goes beside it, for apps that take only that. */
function xRichHtml(scope) {
  var html = toHtml(xBlocks(scope), xName(scope));
  return html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
}
/* the older way: select the drawn page and copy the selection, for frames that refuse the clipboard */
function xRichSelect(html) {
  var box = h('div', { class: 'xrich', contenteditable: 'true', 'aria-hidden': 'true' }),
    sel = window.getSelection(),
    r = document.createRange(),
    ok = false;
  box.append(
    document.importNode(new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html').body.firstChild, true),
  );
  (dlg.open ? dlg : document.body).append(box);
  r.selectNodeContents(box);
  sel.removeAllRanges();
  sel.addRange(r);
  try {
    ok = document.execCommand('copy');
  } catch (e) {}
  sel.removeAllRanges();
  box.remove();
  return ok;
}
function xRich(scope) {
  var html = xRichHtml(scope),
    text = toText(xBlocks(scope)),
    done = function () {
      toast('Copied with its formatting. Open a note in Apple Notes and paste.');
    },
    old = function () {
      if (xRichSelect(html)) return done();
      xCopyBox(text, 'Copying with formatting is blocked here. Copy this plain text and paste it into Notes.');
    };
  if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem !== 'function')
    return Promise.resolve(old());
  return navigator.clipboard
    .write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ])
    .then(done, old);
}
(function () {
  var dialog = exportDialog;
  exportDialog = function (scope) {
    var r = dialog.apply(this, arguments),
      share = [].slice.call(dlg.querySelectorAll('button')).find(function (b) {
        return /^Share/.test(b.textContent);
      });
    if (share)
      share.after(
        ' ',
        h('button', {
          type: 'button',
          class: 'btn',
          id: 'xRich',
          text: 'Copy for Apple Notes',
          onclick: guard(function () {
            return xRich(scope || { kind: 'workspace' });
          }),
        }),
      );
    return r;
  };
})();
