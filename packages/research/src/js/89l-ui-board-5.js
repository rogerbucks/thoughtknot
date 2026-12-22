/* Interface board, part 5 of 5 (spec/30). */
/* the link dot on a selected note: drag it onto another note to link the two */
function uiLinkDot(svg, c) {
  var old = svg.querySelector('.tk-linkdot');
  if (old) old.remove();
  if (!uiNew() || !S.sel || S.multi.length) return;
  var b = boxOf(S.sel, c);
  if (!b || b.kind === 'group') return;
  var from = S.sel,
    cx = b.x + b.w + 12,
    cy = b.y + b.h / 2;
  var dot = s(
    'g',
    { class: 'tk-linkdot', role: 'button', 'aria-label': 'Drag to link' },
    s('circle', { cx: cx, cy: cy, r: 14, class: 'tk-dothit' }),
    s('circle', { cx: cx, cy: cy, r: 6 }),
  );
  svg.append(dot);
  dot.addEventListener('pointerdown', function (e) {
    e.stopPropagation();
    e.preventDefault();
    var line = s('path', { class: 'tk-linkline' });
    svg.append(line);
    S.dragging = true;
    freehand(
      svg,
      e,
      function (p) {
        var l = p[p.length - 1];
        line.setAttribute('d', 'M' + cx + ' ' + cy + ' L' + l.x + ' ' + l.y);
      },
      function (p) {
        S.dragging = false;
        line.remove();
        S.skipClick = true;
        if (!p.length) return;
        var l = p[p.length - 1],
          hit = boardBoxes(c).find(function (q) {
            return q.o.id !== from && l.x >= q.x && l.x <= q.x + q.w && l.y >= q.y && l.y <= q.y + q.h;
          });
        if (!hit) {
          toast('Drop the dot on another note to link them.');
          return;
        }
        var A = boxOf(from, c);
        if (A.kind === 'item' && hit.kind === 'item') {
          linkForm(from, hit.o.id, c);
          return;
        }
        var lid = uid();
        elRun(
          function () {
            return [
              elAdd(lid, {
                topic: T.id,
                type: 'link',
                container: c.cid,
                from: from,
                to: hit.o.id,
                label: '',
                by: 'you',
                createdAt: now(),
              }),
            ];
          },
          'Link',
          'Linked.',
        )
          .then(function () {
            bev('You linked two notes');
          })
          .catch(handleErr);
      },
    );
  });
}
/* ---------- styles ---------- */
var UI_BOARD_CSS = [
  'body.ui2 #view .cf-tool,body.ui2 #view .cf-hide,body.ui2 #view .bbar,body.ui2 #view .pcadd,body.ui2 #view .inkbar:not(.on),body.ui2 #view .pcoffer{display:none!important}',
  'body.ui2 #view .pcanvas{border:0;background:none;padding:0}',
  'body.ui2.tk-board{overflow:hidden;overscroll-behavior:none}',
  'body.ui2 #view .boardwrap{height:calc(100vh - 84px);background-color:var(--tk-ground);background-image:radial-gradient(var(--tk-dot) 1px,transparent 1px);background-size:20px 20px;border:0;border-radius:0;overscroll-behavior:contain}',
  'body.ui2.tk-phone #view .boardwrap{height:calc(100vh - 136px);touch-action:none}',
  'body.ui2 svg.board .note>rect:first-child{fill:var(--tk-surface);stroke:var(--tk-border);stroke-width:1;stroke-dasharray:none;rx:10px}',
  'body.ui2 svg.board .note.cl>rect:first-child{fill:var(--tk-sunken);stroke:var(--tk-mute);stroke-dasharray:4 3}',
  'body.ui2 svg.board .note .rsz{stroke:none}',
  'body.ui2 svg.board .note.sel>rect:first-child,body.ui2 svg.board .note.msel>rect:first-child{stroke:var(--tk-accent);stroke-width:2}',
  'body.ui2 svg.board .note text{fill:var(--tk-ink)}',
  'body.ui2 svg.board .note text.code{fill:var(--tk-mute)}',
  'body.ui2 svg.board .note.tk-hl>rect:first-child{fill:var(--tk-hl)!important}',
  'body.ui2 #toast{pointer-events:none}',
  'body.ui2 #toast button{pointer-events:auto}',
  'body.ui2 #toast .btn{background:transparent;color:#C7D2FE;border:1px solid rgba(255,255,255,.35);min-height:32px}',
  'body.ui2 .tk-linkdot circle{fill:var(--tk-accent);cursor:crosshair}',
  'body.ui2 .tk-linkdot .tk-dothit{fill:transparent}',
  'body.ui2 .tk-linkline{stroke:var(--tk-accent);stroke-width:2;stroke-dasharray:5 4;fill:none}',
  '#tkElMenu{position:fixed;z-index:60;display:flex;gap:2px;padding:4px;border-radius:var(--tk-r-bar);background:var(--tk-dark);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.25);font-family:var(--tk-font)}',
  '.tk-elbtn{display:inline-flex;align-items:center;gap:6px;min-width:var(--tk-hit);min-height:var(--tk-hit);justify-content:center;border:0;background:none;color:#fff;border-radius:var(--tk-r-ctl);padding:0 8px;font:500 var(--tk-t2) var(--tk-font);cursor:pointer}',
  '.tk-elbtn:hover,.tk-elbtn:focus-visible{background:rgba(255,255,255,.14)}',
  '.tk-elbtn[aria-pressed="true"]{background:rgba(254,240,138,.25)}',
  '.tk-elbtn.tk-danger{color:var(--tk-danger-dark)}',
  '#tkElMenu .tk-lab,#tkRing .tk-lab,#tkStrip .tk-lab,#tkDock .tk-lab{display:none}',
  'body.tk-labels #tkElMenu .tk-lab,body.tk-labels #tkRing .tk-lab,body.tk-labels #tkStrip .tk-lab,body.tk-labels #tkDock .tk-lab{display:inline}',
  '#tkElMenu .tk-ic,#tkRing .tk-ic,#tkStrip .tk-ic,#tkDock .tk-ic,#tkZoom .tk-ic{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
  '#tkRing{position:fixed;z-index:90;width:1px;height:1px;font-family:var(--tk-font)}',
  '#tkRing .tk-slice,#tkRing .tk-ringmid{position:absolute;left:-26px;top:-26px;width:52px;height:52px;border-radius:50%;border:1px solid var(--tk-border);background:var(--tk-surface);color:var(--tk-ink);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.18);animation:tkpop .12s ease-out}',
  'body.tk-labels #tkRing .tk-slice{width:64px;height:64px;left:-32px;top:-32px;font-size:10px}',
  '#tkRing .tk-ringmid{left:-18px;top:-18px;width:36px;height:36px;background:var(--tk-sunken)}',
  '#tkRing .tk-slice.tk-danger{color:var(--tk-danger)}',
  '@keyframes tkpop{from{opacity:0;scale:.6}to{opacity:1;scale:1}}',
  '@media (prefers-reduced-motion:reduce){#tkRing .tk-slice{animation:none}}',
  '#tkStrip{position:fixed;z-index:50;left:0;right:0;bottom:68px;display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;padding:6px 8px;background:var(--tk-surface);border-top:1px solid var(--tk-border);font-family:var(--tk-font)}',
  'body:not(.tk-phone) #tkStrip{left:calc(50% + 34px);right:auto;transform:translateX(-50%);bottom:84px;max-width:calc(100vw - 120px);border:1px solid var(--tk-border);border-radius:var(--tk-r-bar);box-shadow:0 6px 20px rgba(0,0,0,.12)}',
  '#tkStrip .tk-rows{flex:none;display:flex;flex-direction:column;gap:6px}',
  '#tkStrip .tk-row{display:flex;gap:6px}',
  '#tkStrip[data-from="right"] .tk-row{flex-direction:row-reverse}',
  '#tkStrip[data-from="center"] .tk-row{justify-content:center}',
  '#tkStrip .tk-over{flex:none;display:grid;grid-auto-flow:column;gap:6px;margin-left:8px;padding-left:8px;border-left:1px dashed var(--tk-border)}',
  '.tk-chip{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:44px;min-height:44px;padding:0 10px;border-radius:var(--tk-r-ctl);border:1px solid var(--tk-border);background:var(--tk-surface);color:var(--tk-ink);font:500 var(--tk-t2) var(--tk-font);cursor:pointer;white-space:nowrap}',
  '.tk-chip[aria-pressed="true"],.tk-chip.tk-picked{background:var(--tk-sel);color:var(--tk-seltext);border-color:var(--tk-accent)}',
  '.tk-chip.tk-danger{color:var(--tk-danger)}',
  '.tk-reorderbar{flex:none;display:flex;align-items:center;gap:6px;margin-left:12px}',
  '#tkStrip[data-key="reorder"]{flex-wrap:wrap}',
  '#tkDock{position:fixed;z-index:45;bottom:16px;left:calc(50% + 34px);transform:translateX(-50%);display:flex;align-items:center;gap:2px;padding:6px;border-radius:var(--tk-r-bar);background:var(--tk-surface);border:1px solid var(--tk-border);box-shadow:0 6px 20px rgba(0,0,0,.12)}',
  '.tk-docksep{width:1px;height:24px;background:var(--tk-border);margin:0 4px}',
  '#tkZoom{position:fixed;z-index:45;right:16px;bottom:16px;display:flex;align-items:center;padding:4px;border-radius:var(--tk-r-bar);background:var(--tk-surface);border:1px solid var(--tk-border)}',
  '.tk-zoomval{min-width:56px;font-variant-numeric:tabular-nums}',
  'body:not(.ui2) #tkDock,body:not(.ui2) #tkZoom,body:not(.ui2) #tkStrip,body:not(.ui2) #tkElMenu,body:not(.ui2) #tkRing{display:none}',
  '#tkGuide th{text-align:left;padding:6px 12px 6px 0;font-weight:600}',
].join('\n');
(function () {
  document.head.append(h('style', { id: 'tkBoardCss', text: UI_BOARD_CSS }));
  /* Draw: until the draw bar of the last step, Draw turns on the board's own drawing */
  UI.guide = uiGuide;
  UI.selected = uiSelected;
  UI.draw = function (c) {
    S.ink = inkOn(c) ? null : { cid: c.cid, col: (S.ink && S.ink.col) || 'ink', erase: false };
    render();
  };
  UI.tools = function (btn) {
    uiTools(btn);
  };
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector && st.querySelector('svg.board');
    if (svg) {
      uiGestures(svg, c || MAIN);
      uiLinkDot(svg, c || MAIN);
    }
    return st;
  };
  var note = noteG;
  noteG = function (b) {
    var g = note.apply(this, arguments);
    if (b && b.o && b.o.hl && g && g.classList) g.classList.add('tk-hl');
    return g;
  };
  /* a tap on a note selects it and opens its menu, instead of the old note dialog */
  var click = clickBox;
  clickBox = function (id, c) {
    if (!uiNew() || S.connect || UIB.details) return click.apply(this, arguments);
    S.sel = id;
    render();
    requestAnimationFrame(function () {
      uiElMenu(id, c || MAIN);
    });
  };
  /* long-press and right-click on a board open a ring; elsewhere the context menu stays */
  var open = ctxOpen;
  ctxOpen = function (t) {
    /* a pen held still is still drawing */
    if (uiNew() && t && t.svg && S.ink) return true;
    if (uiNew() && t && t.svg && ['board', 'note', 'item', 'group'].indexOf(t.kind) >= 0) return uiRing(t);
    return open.apply(this, arguments);
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (uiNew()) {
      /* a board page fills the screen and never scrolls under the bars; the board scrolls inside */
      var onBoard =
        S.view === 'pages' &&
        !!uiBoard() &&
        !document.querySelector('#view .pcanvas ~ section, #view .pcanvas ~ .card');
      document.body.classList.toggle('tk-board', onBoard);
      if (onBoard && window.scrollY) window.scrollTo(0, 0);
      uiDock();
      if (!S.sel || !uiBoard()) uiMenuClose();
    } else {
      document.body.classList.remove('tk-board');
      uiDock();
      uiMenuClose();
      uiStripClose();
      uiRingClose();
    }
    return r;
  };
  document.addEventListener(
    'pointerdown',
    function (e) {
      if (!uiNew()) return;
      var t = e.target;
      var ring = UIB.ring && !UIB.ring.contains(t),
        strip = UIB.strip && !UIB.strip.contains(t) && !t.closest('#tkBottom,#tkDock,#tkElMenu');
      UIB.shut = !!(ring || strip);
      if (ring) uiRingClose();
      if (strip) uiStripClose();
      if (!t.closest('#tkElMenu,svg.board,dialog')) uiMenuClose();
    },
    true,
  );
  document.addEventListener(
    'keydown',
    function (e) {
      if (!uiNew()) return;
      var typing = e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]');
      if (e.key === 'Escape') {
        uiRingClose();
        uiStripClose();
        uiMenuClose();
      }
      if (typing || dlg.open || e.altKey) return;
      var mod = e.metaKey || e.ctrlKey,
        bd = uiBoard();
      if (e.code === 'Space' && !mod && bd && !UIB.space) {
        UIB.space = true;
        UIB.spaceWas = S.btool || 'select';
        return;
      }
      if (mod && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        var u = document.querySelector('#toast button');
        if (u && /Undo/.test(u.textContent)) {
          e.preventDefault();
          u.click();
        }
        return;
      }
      if (mod || !bd) return;
      var k = e.key.toLowerCase();
      if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel && uiIsEl(S.sel)) {
        e.preventDefault();
        e.stopPropagation();
        uiDelete(S.sel);
      } else if (k === 'n') {
        e.preventDefault();
        var p = freeSlot(allBoxes(null, bd.c), null);
        uiNewNote(bd.c, p.x + TW / 2, p.y + 20);
      } else if (k === 't') {
        e.preventDefault();
        uiTools();
      } else if (k === 'v') {
        e.preventDefault();
        uiPointerStrip();
      } else if (k === 'p') {
        e.preventDefault();
        UI.draw(bd.c, 'pen');
      } else if (k === 'i') {
        e.preventDefault();
        imgAddForm(bd.c);
      } else if (k === 'l') {
        e.preventDefault();
        uiToolRun('connect');
      }
    },
    true,
  );
  document.addEventListener('keyup', function (e) {
    if (e.code === 'Space' && UIB.space) {
      UIB.space = false;
      if (S.btool === 'pan' && UIB.spaceWas !== 'pan') S.btool = UIB.spaceWas;
    }
  });
  /* the gesture guide once, the first time the new interface opens on a touch screen */
  setTimeout(function () {
    var seen = '1';
    try {
      seen = localStorage.getItem('rb.guide');
    } catch (e) {}
    if (uiNew() && !seen && matchMedia('(pointer:coarse)').matches && !window.__noGuide && !dlg.open) uiGuide();
  }, 1500);
})();
