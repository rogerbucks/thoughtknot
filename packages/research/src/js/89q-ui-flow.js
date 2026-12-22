/* Interface flows (spec/30): every state has a sign and a way out, and leaving one never loses work. */
/* ---------- Ask: a request, a reply or half-typed words survive putting the sheet away ---------- */
function askShown() {
  var d = document.getElementById('tkAskSheet');
  return !!(d && d.open);
}
function askHide() {
  if (askShown()) document.getElementById('tkAskSheet').close();
}
/* forget the plan, and take no notice of a reply still on its way */
function askDrop() {
  ASK.run++;
  ASK.plan = null;
  ASK.busy = false;
}
/* what the Ask bar says while a request runs or a plan waits */
function askWaiting() {
  return ASK.busy ? 'Claude is making a plan\u2026' : ASK.plan ? 'See Claude\u2019s plan' : '';
}
function askArrived(c) {
  if (askShown()) {
    askSheet(c);
    return;
  }
  uiBottom();
  toast('Claude\u2019s plan is ready.');
  document.getElementById('toast').append(
    h('button', {
      class: 'btn small',
      type: 'button',
      style: 'margin-left:10px',
      text: 'See the plan',
      onclick: function () {
        toast('');
        if (ASK.plan) askSheet(ASK.c);
      },
    }),
  );
}
function askBusyView(c, kids) {
  kids.push(
    h('p', { class: 'tk-mute', role: 'status', text: 'Claude is making a plan\u2026' }),
    h(
      'div',
      { class: 'tk-planbar' },
      tbtn(
        'Stop',
        'secondary',
        function () {
          ASK.draft = ASK.asked || '';
          askDrop();
          askSheet(c);
        },
        'tkAskStop',
      ),
    ),
  );
}
/* a plan for a board other than the one on screen says which */
function askWhere(c, kids) {
  var bd = uiBoard();
  if ((ASK.busy || ASK.plan) && (!bd || bd.c.cid !== c.cid))
    kids.push(h('div', { class: 'tk-about', id: 'tkAskWhere', text: 'For the canvas: ' + cName(c.cid) }));
}
/* ---------- the sign: a mode that is on says so, with its way out ---------- */
function uiSignParts() {
  if (S.connect)
    return [
      S.from ? 'Tap the note to link to' : 'Tap two notes to link',
      [
        'Cancel',
        function () {
          S.connect = false;
          S.from = '';
        },
      ],
    ];
  if (S.btool === 'pan')
    return [
      'Pan is on: drag to move',
      [
        'Done',
        function () {
          S.btool = 'select';
        },
      ],
    ];
  if (S.btool === 'lasso')
    return [
      'Lasso: draw around notes',
      [
        'Done',
        function () {
          S.btool = 'select';
        },
      ],
    ];
  var clear = [
    'Clear',
    function () {
      S.multi = [];
    },
  ];
  if (!S.multi.length) return null;
  if (S.multi.length === 1) return ['1 note picked', clear];
  return [
    S.multi.length + ' notes picked',
    [
      'Group',
      function () {
        groupSel(uiBoard().c);
      },
    ],
    clear,
  ];
}
function uiLassoOn() {
  S.btool = 'lasso';
  S.multi = [];
  S.sel = '';
  toast('Lasso: draw around the notes to pick them.');
  render();
}
function uiSign() {
  var old = document.getElementById('tkSign'),
    /* a computer shows the sign only for several picked boxes: its dock already shows the mode */
    bd = uiNew() && (uiPhone() || S.multi.length > 1) && uiBoard(),
    parts = bd && !inkOn(bd.c) ? uiSignParts() : null;
  if (old) old.remove();
  if (!parts) return;
  document.body.append(
    h(
      'div',
      { id: 'tkSign', role: 'group', 'aria-label': 'What is on' },
      h('span', { role: 'status', text: parts[0] }),
      parts.slice(1).map(function (b) {
        return h('button', {
          type: 'button',
          text: b[0],
          onclick: function () {
            b[1]();
            render();
          },
        });
      }),
    ),
  );
}
/* ---------- leaving a board: save what is being typed, and turn everything that belonged to it off ---------- */
function uiLeave(from, to) {
  UIB.back = null;
  if (S.endEdit) S.endEdit();
  uiMenuClose();
  uiRingClose();
  uiStripClose();
  ['tkSheet', 'tkPal', 'tkAskSheet'].forEach(function (id) {
    var d = document.getElementById(id);
    if (d && d.open) d.close();
  });
  S.connect = false;
  S.from = '';
  S.multi = [];
  S.ink = null;
  if (uiPhone() && (S.btool === 'pan' || S.btool === 'lasso')) S.btool = 'select';
  if (from[0] !== to[0]) askDrop();
}
function uiMoved() {
  var to = uiPlace(),
    from = UIB.was;
  UIB.was = to;
  if (from == null || from === to) return;
  var a = from.split('|'),
    b = to.split('|');
  /* the app filling in the first workspace or page is not a move */
  if (!a[0] || (a[0] === b[0] && a[1] === b[1] && !a[2])) return;
  uiLeave(a, b);
}
/* ---------- something on the board went away while a menu, ring, strip or link was open for it ---------- */
function uiGone(id) {
  var bd = id && uiBoard();
  return !!bd && !boxOf(id, bd.c);
}
function uiDropGone() {
  if (uiGone(UIB.menuFor)) uiMenuClose();
  if (UIB.ring && uiGone(UIB.ringFor)) uiRingClose();
  /* the actions of one note go when it does, or when it is no longer the one selected */
  if (UIB.strip && UIB.stripFor && (uiGone(UIB.stripFor) || S.sel !== UIB.stripFor)) uiStripClose();
  if (typeof S.from === 'string' && S.from && uiGone(S.from)) {
    S.from = '';
    S.connect = false;
    toast('That note was deleted, so there is nothing to link from.');
  }
  S.multi = S.multi.filter(function (id) {
    return !uiGone(id);
  });
}
/* ---------- typing on a phone: the note comes up to a readable size, and the board goes back after ---------- */
var UI_READ = 0.85;
function uiEditRoom(svg, id, c) {
  var ctm = svg.getScreenCTM(),
    b = boxOf(id, c);
  if (!ctm || !b) return svg;
  var wrap = uiWrapOf(svg),
    left = ctm.a * b.x + ctm.e;
  /* readable already, and the whole box is on screen */
  if (ctm.a >= UI_READ && left >= 0 && left + ctm.a * Math.max(b.w, 320) <= window.innerWidth) return svg;
  UIB.back = { fit: S.fit, z: S.bzoom, at: [wrap.scrollLeft, wrap.scrollTop], place: uiPlace() };
  S.fit = false;
  S.bzoom = Math.min(1.25, (window.innerWidth - 16) / Math.max(b.w, 320));
  UIB.back.on = S.bzoom;
  draw();
  var now_ = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]'),
    g = now_ && now_.querySelector('.drag[data-id="' + id + '"]');
  if (!g) return svg;
  var w = uiWrapOf(now_),
    r = g.getBoundingClientRect(),
    f = w.getBoundingClientRect();
  w.scrollLeft += r.left - f.left - 8;
  w.scrollTop += r.top - f.top - 24;
  return now_;
}
function uiEditBack() {
  var k = UIB.back;
  UIB.back = null;
  /* zoomed or moved to another board since: stay there */
  if (!k || k.place !== uiPlace() || S.fit || S.bzoom !== k.on) return;
  S.fit = k.fit;
  S.bzoom = k.z;
  draw();
  var w = document.querySelector('#view .boardwrap');
  if (w && !k.fit) {
    w.scrollLeft = k.at[0];
    w.scrollTop = k.at[1];
  }
}
/* the editor closed. True when the words were dealt with here. */
function uiEdited(id, text, was) {
  var live = S.els.some(function (e) {
      return e.id === id;
    }),
    fresh = UIB.fresh === id;
  UIB.fresh = '';
  uiEditBack();
  if (!live) {
    if (S.sel === id) S.sel = '';
    render();
    if (!text) return true;
    var o = copyBare(was);
    o.text = text;
    o.by = 'you';
    o.createdAt = now();
    put('boardels', uid(), o)
      .then(function () {
        toast('That note was deleted while you typed. Your words are in a new note.');
      })
      .catch(handleErr);
    return true;
  }
  /* a new note left without a word is not kept */
  if (!fresh || text || String(was.text || '').trim()) return false;
  if (S.sel === id) S.sel = '';
  toast('');
  /* there is nothing in it to recover, so no copy goes to the recycle bin */
  S.binOff = true;
  try {
    del('boardels', id).catch(handleErr).then(render);
  } finally {
    S.binOff = false;
  }
  return true;
}
/* a second finger while drawing pans the board: says so to the pen, which drops its stroke */
function uiInkTwo(e) {
  if (!uiNew() || e.pointerType !== 'touch') return false;
  /* the first finger down is on its own, whatever a busy page still remembers of the one before it */
  if (e.isPrimary) UIB.pts.clear();
  if (UIB.pts.size) return true;
  UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  return false;
}
function uiInkUp(e) {
  UIB.pts.delete(e.pointerId);
}
(function () {
  var drawn = draw;
  draw = function () {
    if (uiNew()) uiMoved();
    /* on a phone Lasso is done once it has picked something, and a drag moves the board again */
    if (uiNew() && uiPhone() && S.btool === 'lasso' && S.multi.length) S.btool = 'select';
    var r = drawn.apply(this, arguments);
    if (uiNew() && !S.dragging) uiDropGone();
    uiSign();
    return r;
  };
  /* where each finger is, also while the pen keeps the board from hearing about it */
  document.addEventListener(
    'pointermove',
    function (e) {
      if (UIB.pts.has(e.pointerId)) UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    },
    true,
  );
  S.edited = function (id, text, was) {
    return uiNew() && uiEdited(id, text, was);
  };
  var edit = inlineEdit;
  inlineEdit = function (svg, id, c) {
    if (S.endEdit) S.endEdit();
    var b = uiNew() && uiPhone() && boxOf(id, c),
      at = b && b.kind === 'note' && svg.isConnected ? uiEditRoom(svg, id, c) : svg;
    return edit.call(this, at, id, c);
  };
  var menu = uiElMenu;
  uiElMenu = function (id) {
    UIB.menuFor = id;
    return menu.apply(this, arguments);
  };
  var ring = uiRing;
  uiRing = function (t) {
    UIB.ringFor = t.kind === 'board' ? '' : t.id;
    return ring.apply(this, arguments);
  };
  var strip = uiStripOpen;
  uiStripOpen = function (chips, from, key) {
    UIB.stripFor = key === 'actions' || key === 'status' ? S.sel : '';
    return strip.apply(this, arguments);
  };
})();
