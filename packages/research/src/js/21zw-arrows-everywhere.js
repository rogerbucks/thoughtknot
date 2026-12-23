/* ---------- an arrow shows wherever both of its notes show (spec/36) ----------
 An arrow is a link between two notes. Drawn on one board, it shows on every board and page that shows both ends,
 and in that board's export. It is not tied to the board it was drawn on. cnEndOn says whether one end shows on a
 canvas, so every view that draws arrows asks the same question. Owner's decision, 23 Dec 2026. */

/* does the note, item, frame or card with this id show on canvas c? c is a canvas or a board id */
function cnEndOn(id, c) {
  if (typeof c === 'string') c = { cid: c, filter: {} };
  c = c || MAIN;
  if (typeof bHidden === 'function' && bHidden(c, id)) return false;
  var e = EL.find(function (x) {
    return x.id === id;
  });
  if (e && e.type === 'note') return noteOn(e, c);
  if (e && e.type === 'group') return inC(e, c) && !!groupBox(e, c);
  if (e) return inC(e, c);
  if (
    itemsIn(c).some(function (it) {
      return it.id === id;
    })
  )
    return true;
  /* a sub-page or section card: shown when the canvas draws a box for it */
  var b = boxOf(id, c);
  return !!(b && b.kind !== 'item' && b.kind !== 'note');
}

if (window.__calls && window.__store)
  window.__arr = {
    on: function (id, cid) {
      return cnEndOn(id, cid);
    },
    /* the arrows in one board's export */
    out: function (cid) {
      return bnBoards({ kind: 'container', id: cid }).boards.reduce(function (n, b) {
        return n + b.connectors.length;
      }, 0);
    },
  };
