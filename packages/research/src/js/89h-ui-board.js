/* ---------- interface board (spec/30) ---------- */
/* Gestures, the element menu, rings, Delete with Undo, the context strip and Tools.
   Phone and tablet gestures: a tap on a note opens its menu. Drag a selected note's
   dot to link it. Drag on empty space to move the board. Two fingers pan and zoom. A long-press opens a ring. A swipe down from
   the board's top edge searches. Desktop: click is a tap, the right button held a long-press, Space and drag pans. Every gesture
   also has a visible way in. */
var UIB = { c: null, svg: null, touch: null, strip: null, ring: null, space: false, pts: new Map() };
/* fingers on the screen, wherever they lift: a board drawn again mid-gesture must not keep a stale one */
['pointerup', 'pointercancel'].forEach(function (k) {
  window.addEventListener(
    k,
    function (e) {
      setTimeout(function () {
        UIB.pts.delete(e.pointerId);
      });
    },
    true,
  );
});
/* the board the person is looking at: the first one on screen */
function uiBoard() {
  var svg = document.querySelector('#view svg.board');
  if (!svg) return null;
  return { svg: svg, c: svg.__c || MAIN };
}
function uiSelected() {
  if (!uiNew() || !S.sel) return null;
  var b = uiBoard();
  return b ? boxOf(S.sel, b.c) : null;
}
function uiIsEl(id) {
  return EL.some(function (e) {
    return e.id === id;
  });
}
function uiTitleOf(b) {
  if (!b) return '';
  return b.kind === 'item'
    ? b.o.name
    : b.kind === 'group'
      ? b.o.label || 'Group'
      : b.kind === 'card'
        ? pcName({ k: b.o.k, id: b.o.ref })
        : b.kind === 'image'
          ? imgLabel(b.o)
          : trunc(String(b.o.text || noWords(b.o)).split('\n')[0], 60);
}
/* ---------- a new note where the person tapped, ready to type; one Undo takes it back ---------- */
function uiNewNote(c, x, y) {
  if (!T) return Promise.resolve();
  var id = uid();
  var rec = {
    topic: T.id,
    type: 'note',
    container: c.cid,
    uid: S.me || '',
    text: '',
    x: Math.round(x - TW / 2),
    y: Math.round(y - 20),
    by: 'you',
    createdAt: now(),
  };
  return elRun(
    function () {
      return [elAdd(id, rec)];
    },
    'New note',
    'New note added.',
  )
    .then(function () {
      S.sel = id;
      UIB.fresh = id;
      bev('You added a note');
      uiEditSoon(id, c);
    })
    .catch(handleErr);
}
/* open the in-place editor once the new note is drawn */
function uiEditSoon(id, c) {
  var tries = 0;
  (function wait() {
    var svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]');
    if (svg && svg.querySelector('.drag[data-id="' + id + '"]')) {
      inlineEdit(svg, id, c);
      return;
    }
    if (++tries < 40) setTimeout(wait, 50);
  })();
}
/* ---------- Delete: never asks; "Note deleted · Undo" brings it back with its links ---------- */
function uiDelete(id) {
  var r = EL.find(function (e) {
    return e.id === id;
  });
  if (!r) return Promise.resolve();
  var links = EL.filter(function (e) {
    return e.type === 'link' && (e.from === id || e.to === id);
  });
  var what =
    r.type === 'note'
      ? 'Note'
      : r.type === 'group'
        ? 'Group'
        : r.type === 'image'
          ? 'Picture'
          : r.type === 'link'
            ? 'Link'
            : 'Drawing';
  uiMenuClose();
  return elRun(
    function () {
      return links.map(elDel).concat([elDel(r)]);
    },
    'Delete ' + what.toLowerCase(),
    what + ' deleted.',
  )
    .then(function () {
      S.sel = '';
      S.multi = [];
      bev('You deleted a ' + what.toLowerCase());
      render();
    })
    .catch(handleErr);
}
function uiLinkFrom(id) {
  S.connect = true;
  S.from = id;
  uiMenuClose();
  toast('Tap the note to link to.');
  render();
}
function uiComment(id, b) {
  uiMenuClose();
  modal(uiTitleOf(b), commentsUI(id, b && b.kind === 'item' ? 'item' : 'note'));
}
function uiDetails(id, c) {
  uiMenuClose();
  UIB.details = true;
  try {
    clickBox(id, c);
  } finally {
    UIB.details = false;
  }
}
function uiAskAbout(id, b) {
  uiMenuClose();
  if (UI.askOpen) UI.askOpen(id);
  else UI.ask('About "' + uiTitleOf(b) + '": ');
}
function uiStatus(id, b) {
  if (!b || b.kind !== 'item') return;
  var set = function (st) {
    return function () {
      uiStripClose();
      patch('items', id, { status: st })
        .then(function () {
          toast('Marked ' + st + '.');
        })
        .catch(handleErr);
    };
  };
  uiStripOpen(
    [
      {
        icon: 'status',
        label: 'Not checked',
        run: set('not checked'),
        pressed: (b.o.status || 'not checked') === 'not checked',
      },
      { icon: 'link', label: 'My link', run: set('my link'), pressed: b.o.status === 'my link' },
      {
        icon: 'done',
        label: 'Confirm as official\u2026',
        run: function () {
          uiStripClose();
          uiDetails(id, UIB.c || MAIN);
        },
      },
    ],
    'center',
    'status',
  );
}
/* the actions a selected element offers, by name; the menus and rings pick from these */
/* one action for the menus and rings */
function uiAct(icon, label, run, more) {
  return Object.assign({ icon: icon, label: label, run: run }, more || {});
}
/* actions other modules register for this kind of element, shown under More */
function uiExtraActs(tags, tt) {
  return tags
    .map(function (a) {
      return { a: a, label: typeof a.label === 'function' ? a.label(tt) : a.label };
    })
    .filter(function (x) {
      /* the menu has its own Edit, Comment, Link and Delete */
      return (
        x.a.id !== 'tags' &&
        x.a.id !== 'note.del' &&
        x.label &&
        !/^(delete|edit|comments?|connect|pick|unpick)\b/i.test(x.label)
      );
    })
    .map(function (x) {
      return uiAct('more', x.label, function () {
        uiMenuClose();
        x.a.run(tt);
      });
    });
}
function uiActs(id, c) {
  var b = boxOf(id, c),
    note = b && b.kind === 'note',
    item = b && b.kind === 'item',
    tt = { kind: note ? 'note' : b && b.kind, id: id, page: S.view === 'pages' ? S.page : '' };
  /* actions such as Hide for me read the canvas they act on from it */
  tt.svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]');
  var tags = typeof ctxItems === 'function' ? ctxItems(Object.assign({ el: null }, tt)) : [];
  var tagAct = tags.find(function (a) {
    return a.id === 'tags';
  });
  var A = {
    edit: uiAct('edit', 'Edit', function () {
      uiMenuClose();
      var svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]');
      if (item) uiDetails(id, c);
      else if (svg) inlineEdit(svg, id, c);
    }),
    highlight: note
      ? uiAct(
          'highlighter',
          'Note colour',
          function () {
            uiMenuClose();
            uiNoteColour(id, 'hl');
          },
          { pressed: !!b.o.hl, bar: uiNoteCol(b.o, 'hl') || uiColGet('hl') },
        )
      : null,
    textcol: note
      ? uiAct(
          'textcol',
          'Text colour',
          function () {
            uiMenuClose();
            uiNoteColour(id, 'text');
          },
          { pressed: !!uiNoteCol(b.o, 'text'), bar: uiNoteCol(b.o, 'text') || uiColGet('text') },
        )
      : null,
    link: uiAct('link', 'Link', function () {
      uiLinkFrom(id);
    }),
    comment: uiAct('comment', 'Comment', function () {
      uiComment(id, b);
    }),
    status: item
      ? uiAct('status', 'Status', function () {
          uiStatus(id, b);
        })
      : null,
    tags: tagAct
      ? uiAct('tags', 'Tags', function () {
          uiMenuClose();
          tagAct.run(tt);
        })
      : null,
    ask: uiAct('ask', 'Ask Claude', function () {
      uiAskAbout(id, b);
    }),
    details: uiAct('details', 'Details', function () {
      uiDetails(id, c);
    }),
    del: uiIsEl(id)
      ? uiAct(
          'delete',
          'Delete',
          function () {
            uiDelete(id);
          },
          { danger: true, key: 'Delete' },
        )
      : null,
  };
  if (UI.scratch && T && UI.scratch.is(T.id))
    A.file = uiAct('boards', 'File into\u2026', function () {
      uiMenuClose();
      UI.scratch.fileInto([id]);
    });
  A.extra = uiExtraActs(tags, tt);
  return A;
}
