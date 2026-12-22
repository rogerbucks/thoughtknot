/* Interface Ask and Draw, part 3 of 3 (spec/30). */
/* the picker's state: P.pick (the colour), P.tab, P.hsl, P.palNow (the palette as last saved, ahead of the store's
   echo), P.body and P.paint */
function pickTabs(P) {
  var tabs = [
    ['grid', 'Grid'],
    ['spectrum', 'Spectrum'],
    ['sliders', 'Sliders'],
  ];
  return h(
    'div',
    { class: 'tk-seg', role: 'tablist' },
    tabs.map(function (t) {
      var on = P.tab === t[0] ? 'true' : 'false';
      return h(
        'button',
        { type: 'button', role: 'tab', class: 'tk-segbtn', 'aria-selected': on, 'aria-pressed': on, 'data-tab': t[0] },
        h('span', { text: t[1] }),
      );
    }),
  );
}
function pickGridPane(P) {
  return h(
    'div',
    { class: 'tk-grid' },
    pickerGrid().map(function (hex) {
      return h('button', {
        type: 'button',
        class: 'tk-cell',
        'aria-label': hex,
        title: hex,
        style: 'background:' + hex,
        'aria-pressed': hex === P.pick ? 'true' : 'false',
        'data-hex': hex,
      });
    }),
  );
}
function pickSpectrumPane(P) {
  var pane = h('div', { class: 'tk-spectrum', role: 'img', 'aria-label': 'Spectrum: click to pick a colour' });
  pane.addEventListener('click', function (e) {
    var r = pane.getBoundingClientRect();
    P.pick = hslHex(
      Math.round(((e.clientX - r.left) / r.width) * 360),
      90,
      Math.round(90 - ((e.clientY - r.top) / r.height) * 80),
    );
    P.paint();
  });
  return pane;
}
function pickSliderPane(P) {
  var rows = [
    ['Hue', 0, 360],
    ['Saturation', 1, 100],
    ['Lightness', 2, 100],
  ];
  return h(
    'div',
    { class: 'tk-sliders' },
    rows.map(function (sl) {
      var inp = h('input', { type: 'range', min: 0, max: sl[2], value: P.hsl[sl[1]], 'aria-label': sl[0] });
      inp.addEventListener('input', function () {
        P.hsl[sl[1]] = +inp.value;
        P.pick = hslHex(P.hsl[0], P.hsl[1], P.hsl[2]);
        var sw = P.body.querySelector('.tk-pickswatch');
        if (sw) sw.style.background = P.pick;
      });
      inp.addEventListener('change', P.paint);
      return h('label', { class: 'tk-slider' }, h('span', { text: sl[0] }), inp);
    }),
  );
}
/* save the page's palette, then repaint with it and say so */
function pickSave(P, pg, pal, msg, undo) {
  return patch('pages', pg.id, { palette: pal })
    .then(function () {
      P.palNow = pal;
      if (undo) toastUndo(msg, undo);
      else toast(msg);
      P.paint();
    })
    .catch(handleErr);
}
function pickAdd(P, pal) {
  var pg = S.view === 'pages' && S.page && pageById(S.page);
  if (!pg) toast('Open a page to keep colours with it.');
  else if (pal.length >= 8) toast('A page keeps 8 colours at most. Remove one first.');
  else pickSave(P, pg, pal.concat([P.pick]), 'Added to this page\u2019s colours.');
}
function pickRemove(P, pal, hex) {
  var pg = S.view === 'pages' && S.page && pageById(S.page);
  if (!pg) return;
  var next = pal.filter(function (x) {
    return x !== hex;
  });
  if (!next.length) {
    toast('A page keeps at least one colour.');
    return;
  }
  var before = Array.isArray(pg.palette) ? pg.palette.slice() : UI_PALETTE.slice();
  pickSave(P, pg, next, 'Removed from this page\u2019s colours.', function () {
    return patch('pages', pg.id, { palette: before });
  });
}
/* the page's own colours; pressing one removes it from the page */
function pickOwn(P, pal) {
  return h(
    'div',
    { class: 'tk-pagecols', 'aria-label': 'This page\u2019s colours' },
    h('span', { class: 'small mute', text: 'This page:' }),
    pal.map(function (hex) {
      return h('button', {
        type: 'button',
        class: 'tk-swatch tk-rmcol',
        'aria-label': 'Remove ' + hex + ' from this page',
        title: 'Remove ' + hex,
        style: 'background:' + hex,
        onclick: function () {
          pickRemove(P, pal, hex);
        },
      });
    }),
  );
}
function pickPaint(P) {
  var pal = P.palNow || pagePalette(),
    onPal = pal.some(function (x) {
      return x.toLowerCase() === P.pick.toLowerCase();
    }),
    pane = P.tab === 'grid' ? pickGridPane(P) : P.tab === 'spectrum' ? pickSpectrumPane(P) : pickSliderPane(P),
    onPage = S.view === 'pages' && S.page && pageById(S.page);
  var foot = h(
    'div',
    { class: 'tk-pickfoot' },
    h('span', { class: 'tk-pickswatch', style: 'background:' + P.pick }),
    h('code', { text: P.pick }),
    h('span', { class: 'tk-grow' }),
    onPal ? null : tbtn('+ Add to page', 'secondary', pickAdd.bind(null, P, pal), 'tkAddColour'),
    tbtn(
      'Use',
      'primary',
      function () {
        dlg.close();
        drawCol(P.pick);
      },
      'tkUseColour',
    ),
  );
  var why =
    'This colour is not on the page\u2019s palette. Adding it keeps everyone who edits this page on the same colours.';
  P.body.replaceChildren(
    pickTabs(P),
    pane,
    onPage ? pickOwn(P, pal) : null,
    foot,
    onPal ? null : h('p', { class: 'small mute', text: why }),
  );
}
function pickerOpen() {
  var P = { pick: (S.ink && S.ink.col) || UI_PALETTE[0], tab: 'grid', hsl: [230, 70, 50], palNow: null };
  P.body = h('div', { id: 'tkPicker' });
  P.paint = function () {
    pickPaint(P);
  };
  /* tabs and grid cells are drawn fresh on each paint, so one listener serves them all */
  P.body.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-tab],[data-hex]');
    if (!t) return;
    if (t.dataset.tab) P.tab = t.dataset.tab;
    else P.pick = t.dataset.hex;
    P.paint();
  });
  P.paint();
  modal('Colours', P.body);
}
/* ---------- styles ---------- */
var UI_ASK_CSS = [
  '.tk-asksheet{padding-bottom:20px}',
  'body:not(.tk-phone) .tk-asksheet{inset:auto auto 96px 50%;transform:translateX(calc(-50% + 34px));width:min(640px,90vw);border-radius:var(--tk-r-sheet);border:1px solid var(--tk-border)}',
  'body.ui2 .inkbar{display:none!important}',
  /* the retired Tools switch: its buttons no longer show */
  '#cfMore,#cfMenu,.cf-toolbtn{display:none!important}',
  /* screen budget: a board page starts right under the top bar and runs to the bottom bar */
  'body.ui2.tk-board>main{padding:56px 0 0 68px}',
  'body.ui2.tk-board.tk-labels:not(.tk-phone)>main{padding-left:232px}',
  'body.ui2.tk-board.tk-phone>main{padding:52px 0 0}',
  'body.ui2.tk-board #view .boardwrap{margin:0;height:calc(100dvh - 56px);max-height:none}',
  'body.ui2.tk-board.tk-phone #view .boardwrap{height:calc(100dvh - 120px)}',
  '.tk-askrow{display:flex;align-items:center;gap:8px;border:1px solid var(--tk-border);border-radius:999px;padding:0 4px 0 12px;background:var(--tk-field)}',
  '.tk-askrow input{flex:1;min-width:0;border:0;background:none;min-height:44px;font:var(--tk-t3) var(--tk-font);outline:none;color:var(--tk-ink)}',
  '.tk-askrow .tk-ic,.tk-sug .tk-ic,.tk-asksheet .tk-ic{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
  '.tk-sugs{display:flex;flex-direction:column;gap:4px;margin-top:12px}',
  '.tk-sug{display:flex;align-items:center;gap:10px;min-height:44px;border:0;background:none;border-radius:var(--tk-r-ctl);padding:0 8px;text-align:left;font:var(--tk-t2) var(--tk-font);color:var(--tk-ink);cursor:pointer}',
  '.tk-sug:hover{background:var(--tk-sel)}',
  '.tk-about{font:var(--tk-t2) var(--tk-font);margin-bottom:8px}',
  '.tk-req{font:600 var(--tk-t3) var(--tk-font);margin:4px 0 8px}',
  '.tk-answer{font:var(--tk-t2)/1.5 var(--tk-font);margin:0 0 8px}',
  '.tk-plan{border:1px solid var(--tk-border);border-radius:var(--tk-r-bar);padding:4px 12px 8px;background:var(--tk-field)}',
  '.tk-plan ul{margin:0;padding-left:20px;font:var(--tk-t2)/1.5 var(--tk-font)}',
  '.tk-planbar{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}',
  'body.ui2 #tkBottom.tk-drawing,body.ui2 #tkDock.tk-drawing{gap:4px;overflow-x:auto}',
  '#tkDrawDone{position:sticky;right:0;flex:none;box-shadow:-8px 0 8px var(--tk-surface)}',
  'body.tk-phone .tk-drawing .tk-swatch{width:30px;height:30px;flex:none}',
  'body.tk-phone .tk-drawing>*{flex:none}',
  '.tk-swatches{display:flex;gap:6px;align-items:center}',
  '.tk-swatch{width:28px;height:28px;border-radius:50%;border:2px solid var(--tk-surface);box-shadow:0 0 0 1px var(--tk-border);cursor:pointer;flex:none}',
  'body.tk-phone .tk-swatch{width:32px;height:32px}',
  '.tk-swatch[aria-pressed="true"]{box-shadow:0 0 0 2px var(--tk-accent)}',
  '.tk-pagecols{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:12px}',
  '.tk-rmcol{position:relative}',
  '.tk-rmcol::after{content:"\\00d7";position:absolute;inset:0;display:grid;place-items:center;color:#fff;font:700 14px var(--tk-font);text-shadow:0 0 2px #000;opacity:0}',
  '.tk-rmcol:hover::after,.tk-rmcol:focus-visible::after{opacity:1}',
  '#tkHint{position:fixed;z-index:55;top:60px;left:50%;transform:translateX(-50%);background:var(--tk-dark);color:#fff;border-radius:999px;padding:6px 14px;font:500 var(--tk-t1) var(--tk-font);pointer-events:none;white-space:nowrap}',
  'body:not(.tk-phone) #tkHint{top:56px;left:calc(50% + 34px)}',
  'body.ui2 svg.board path.ink.tk-hlstroke{opacity:.35}',
  '#tkPicker .tk-seg{display:flex;margin-bottom:12px}',
  '#tkPicker .tk-segbtn{flex:1;justify-content:center}',
  '.tk-grid{display:grid;grid-template-columns:repeat(12,1fr);gap:2px}',
  '.tk-cell{aspect-ratio:1;border:0;border-radius:3px;cursor:pointer;min-width:0;padding:0}',
  '.tk-cell[aria-pressed="true"]{outline:2px solid var(--tk-ink);outline-offset:1px}',
  '.tk-spectrum{height:180px;border-radius:var(--tk-r-ctl);cursor:crosshair;background:linear-gradient(to bottom,rgba(255,255,255,.9),rgba(255,255,255,0) 50%,rgba(0,0,0,0) 50%,rgba(0,0,0,.9)),linear-gradient(to right,red,#ff0,lime,cyan,blue,#f0f,red)}',
  '.tk-sliders{display:flex;flex-direction:column;gap:10px}',
  '.tk-slider{display:flex;align-items:center;gap:12px}',
  '.tk-slider span{width:90px}',
  '.tk-slider input{flex:1}',
  '.tk-pickfoot{display:flex;align-items:center;gap:8px;margin-top:12px}',
  '.tk-pickswatch{width:32px;height:32px;border-radius:var(--tk-r-ctl);border:1px solid var(--tk-border)}',
].join('\n');
/* ---------- screen budget: a board page's canvas fills the screen below the top bar ---------- */
function uiFill() {
  if (!uiNew() || !document.body.classList.contains('tk-board')) return;
  var svg = document.querySelector('#view svg.board'),
    wrap = svg && svg.closest('.boardwrap');
  if (!wrap) return;
  if (S.fit) {
    svg.style.width = '100%';
    svg.style.height = '100%';
    return;
  }
  /* once for each drawing: a redraw that waits for the end of a drag or an edit keeps the same one */
  if (svg.__room) return;
  svg.__room = true;
  /* widen the drawing area, not the zoom: the view box grows with the svg, so one unit stays one unit times the zoom */
  var z = bZoom(),
    w = +svg.getAttribute('width'),
    hh = +svg.getAttribute('height'),
    vb = (svg.getAttribute('viewBox') || '').split(' ').map(Number),
    W = Math.max(w, Math.ceil(wrap.clientWidth / z)),
    H = Math.max(hh, Math.ceil(wrap.clientHeight / z));
  /* nearly a screen of room on every side, so the canvas never seems to end */
  var px = Math.round((wrap.clientWidth * 0.9) / z),
    py = Math.round((wrap.clientHeight * 0.9) / z);
  W += 2 * px;
  H += 2 * py;
  if (W === w && H === hh) return;
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  if (vb.length === 4) svg.setAttribute('viewBox', [vb[0] - px, vb[1] - py, vb[2] + W - w, vb[3] + H - hh].join(' '));
  svg.style.width = Math.round(W * z) + 'px';
  svg.style.height = Math.round(H * z) + 'px';
}
(function () {
  document.head.append(h('style', { id: 'tkAskCss', text: UI_ASK_CSS }));
  UI.askOpen = uiAskOpen;
  UI.ask = function (text) {
    var bd = uiBoard();
    if (!bd) {
      S.draft = text || '';
      go('claude');
      return;
    }
    ASK.about = '';
    askDrop();
    askSheet(bd.c);
    var q = document.getElementById('tkAskQ');
    if (q && text) {
      q.value = text;
      askRun(text, bd.c);
    }
  };
  UI.draw = function (c, tool) {
    drawEnter(c, tool);
  };
  UI.dockAsk = function () {
    var say = S.sel ? 'Ask about this note' : 'Ask or do';
    return h(
      'button',
      {
        type: 'button',
        class: 'tk-ask tk-dockask',
        id: 'tkDockAsk',
        'aria-label': say,
        onclick: function () {
          uiAskOpen();
        },
      },
      icon('ask', 18),
      h('span', { text: say + '\u2026' }),
    );
  };
  /* strokes keep their colour as written, and a highlighter stroke its width and see-through ink */
  var inkSave = put;
  put = function (coll, id, o) {
    if (coll === 'boardels' && o && o.type === 'ink' && S.ink && DRAW.tool === 'hl') {
      var a = [].slice.call(arguments);
      a[2] = Object.assign({}, o, { hl: true, w: 14 });
      return inkSave.apply(this, a);
    }
    return inkSave.apply(this, arguments);
  };
  var col = inkCol;
  inkCol = function (e) {
    return e && /^#[0-9a-f]{6}$/i.test(e.col || '') ? e.col : col.apply(this, arguments);
  };
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector && st.querySelector('svg.board');
    if (svg)
      svg.querySelectorAll('path.ink[data-id]').forEach(function (p) {
        var r = EL.find(function (e) {
          return e.id === p.getAttribute('data-id');
        });
        if (r && r.hl) {
          p.classList.add('tk-hlstroke');
          p.setAttribute('stroke-width', '14');
        }
      });
    if (svg && inkOn(c || MAIN) && DRAW.tool === 'hl') svg.classList.add('tk-hlpen');
    return st;
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    var bd = uiBoard(),
      on = uiNew() && bd && inkOn(bd.c),
      bar = document.getElementById(uiPhone() ? 'tkBottom' : 'tkDock'),
      hint = document.getElementById('tkHint');
    if (on && bar) {
      bar.dataset.own = '1';
      bar.classList.add('tk-drawing');
      bar.replaceChildren();
      add(bar, drawBar(bd.c));
      if (!hint)
        document.body.append(h('div', { id: 'tkHint', role: 'status', text: 'Drawing. Two fingers still pan.' }));
    } else {
      ['tkBottom', 'tkDock'].forEach(function (k) {
        var b = document.getElementById(k);
        if (b && b.dataset.own) {
          delete b.dataset.own;
          b.classList.remove('tk-drawing');
          if (k === 'tkBottom') uiBottom();
          else uiDock();
        }
      });
      if (hint) hint.remove();
    }
    uiFill();
    return r;
  };
  window.addEventListener('resize', function () {
    if (uiNew() && document.body.classList.contains('tk-board')) render();
  });
  /* the old content-first "Tools" switch is retired: the new interface has its own Tools, and the classic layout shows
     every tool */
  cfTools = function () {
    return true;
  };
})();
