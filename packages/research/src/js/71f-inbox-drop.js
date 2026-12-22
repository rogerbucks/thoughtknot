/* ---------- The Inbox: drag a note onto a page, and Search (spec/35). ----------
 On the Inbox canvas, a note dragged onto a page in the side bar is filed into that page. Any page list may
 offer the same by marking a row with data-drop-page="<page id>". It is the same one
 change as File into, with Undo. Search over all workspaces also reads the Inbox, which only its owner can see. */
var SCRD = { id: '', dest: '', row: null };
/* the page row under the pointer, if it is a page this person may file into */
function scrDropRow(x, y) {
  var els = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
  for (var i = 0; i < els.length; i++) {
    var r = els[i].closest && els[i].closest('#sidebody .trow[data-key^="p:"],[data-drop-page]');
    if (r) {
      var dest = 'p:' + (r.getAttribute('data-drop-page') || r.getAttribute('data-key').slice(2));
      var ok = scrDests().some(function (d) {
        return d[0] === dest;
      });
      return ok ? { row: r, dest: dest } : null;
    }
  }
  return null;
}
function scrDropMark(row) {
  if (SCRD.row && SCRD.row !== row) SCRD.row.style.outline = '';
  SCRD.row = row || null;
  if (row) row.style.outline = '2px dashed var(--accent, #2a6df4)';
}
function scrOnInbox() {
  return !!(T && isScratch(T.id));
}
document.addEventListener(
  'pointerdown',
  function (e) {
    SCRD.id = '';
    SCRD.dest = '';
    var g = scrOnInbox() && e.target.closest && e.target.closest('#view svg.board .drag');
    if (g) SCRD.id = g.getAttribute('data-id') || '';
  },
  true,
);
document.addEventListener(
  'pointermove',
  function (e) {
    if (!SCRD.id || !S.dragging) return;
    var hit = scrDropRow(e.clientX, e.clientY);
    scrDropMark(hit && hit.row);
  },
  true,
);
document.addEventListener(
  'pointerup',
  function (e) {
    if (!SCRD.id) return;
    var hit = S.dragging ? scrDropRow(e.clientX, e.clientY) : null;
    scrDropMark(null);
    SCRD.dest = hit ? hit.dest : '';
    if (!hit) SCRD.id = '';
  },
  true,
);
/* the canvas then asks to move the note: file it instead, and skip regrouping where it was dropped */
function scrTakeDrop() {
  if (!SCRD.dest || !SCRD.id) return null;
  var ids = scrIds(SCRD.id),
    dest = SCRD.dest;
  SCRD.dest = '';
  SCRD.id = '';
  SCRD.skip = true;
  setTimeout(function () {
    SCRD.skip = false;
  }, 0);
  return scrFile(ids, dest);
}
var moveBoxBeforeDrop = moveBox;
moveBox = function () {
  return scrTakeDrop() || moveBoxBeforeDrop.apply(this, arguments);
};
var cvMoveManyBeforeDrop = cvMoveMany;
cvMoveMany = function () {
  return scrTakeDrop() || cvMoveManyBeforeDrop.apply(this, arguments);
};
var regroupBeforeDrop = regroup;
regroup = function () {
  if (SCRD.skip) return;
  return regroupBeforeDrop.apply(this, arguments);
};
/* Search over every workspace reads the Inbox too */
var sqTopicsBeforeInbox = sqTopics;
sqTopics = function () {
  var list = sqTopicsBeforeInbox.apply(this, arguments),
    s = scratchTopic();
  return s &&
    !list.some(function (t) {
      return t.id === s.id;
    })
    ? list.concat([s])
    : list;
};
/* the Inbox is not in the workspace list, so name it where a workspace name is shown */
var tNameBeforeInbox = tName;
tName = function (id) {
  return isScratch(id) ? 'Inbox' : tNameBeforeInbox.apply(this, arguments);
};
