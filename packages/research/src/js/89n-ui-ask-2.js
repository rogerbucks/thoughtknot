/* Interface Ask and Draw, part 2 of 3 (spec/30). */
/* the plan: the request, Claude's answer, what it will change, and Change or Confirm */
function askPlanView(c, kids) {
  var lines = ASK.plan.changes
    .map(function (ch) {
      return askLine(ch, c);
    })
    .filter(Boolean);
  var runs = lines.filter(function (l) {
    return l.ok;
  }).length;
  kids.push(h('div', { class: 'tk-req' }, '\u201c' + ASK.plan.req + '\u201d'));
  if (ASK.plan.answer) kids.push(h('p', { class: 'tk-answer', text: ASK.plan.answer }));
  var left = ASK.plan.changes.length - runs;
  if (left)
    kids.push(
      h('p', {
        class: 'small mute',
        id: 'tkLeftOut',
        text:
          left === 1
            ? '1 proposed change was left out: Claude can\u2019t make it.'
            : left + ' proposed changes were left out: Claude can\u2019t make them.',
      }),
    );
  if (lines.length)
    kids.push(
      h(
        'div',
        { class: 'tk-plan', id: 'tkPlan' },
        h('div', { class: 'tk-sheethead', text: 'Claude will' }),
        h(
          'ul',
          null,
          lines.map(function (l) {
            return h('li', { class: l.ok ? '' : 'tk-mute', text: l.text });
          }),
        ),
      ),
    );
  kids.push(
    h(
      'div',
      { class: 'tk-planbar' },
      tbtn(
        'Change',
        'secondary',
        function () {
          var req = ASK.plan.req;
          ASK.plan = null;
          askSheet(c);
          var q = document.getElementById('tkAskQ');
          if (q) {
            q.value = req;
            q.focus();
          }
        },
        'tkAskChange',
      ),
      runs
        ? tbtn(
            'Confirm',
            'primary',
            function () {
              askPlanConfirm(c);
            },
            'tkAskConfirm',
          )
        : tbtn('Close', 'primary', askClose, 'tkAskDone'),
    ),
  );
}
/* the request field, the microphone where dictation works, Send and the suggestions */
function askInputView(c, sel, kids) {
  var q = h('input', {
    type: 'text',
    id: 'tkAskQ',
    placeholder: sel ? 'Ask about this note\u2026' : 'Ask or do\u2026',
    'aria-label': sel ? 'Ask about this note' : 'Ask or do',
    autocomplete: 'off',
  });
  var send = function () {
    var v = q.value.trim();
    if (v) askRun(v, c);
  };
  q.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      send();
    }
  });
  var mic = null;
  if (S.dict) {
    mic = ibtn({
      icon: 'voice',
      label: 'Speak',
      id: 'tkAskMic',
      onclick: function () {
        var dd = S.dict;
        if (dd.active()) {
          dd.stop().catch(function () {});
          return;
        }
        var off = dd.onFinal(function (e) {
          q.value += (q.value ? ' ' : '') + String(e.text || '').trim();
          off && off();
        });
        dd.start().catch(function () {});
      },
    });
  }
  kids.push(
    h(
      'div',
      { class: 'tk-askrow' },
      icon('ask', 18),
      q,
      mic,
      ibtn({ icon: 'done', label: 'Send', kind: 'primary', id: 'tkAskSend', onclick: send }),
    ),
  );
  var sug = (sel ? UI_SUGGEST.note : UI_SUGGEST.board).map(function (t) {
    return {
      label: t,
      run: function () {
        askRun(t, c);
      },
    };
  });
  if (!sel)
    sug.push({
      label: 'Sketch an idea (draw)',
      draw: true,
      run: function () {
        askClose();
        UI.draw(c, 'pen');
      },
    });
  kids.push(
    h(
      'div',
      { class: 'tk-sugs', role: 'list', 'aria-label': 'Suggestions' },
      sug.map(function (x) {
        return h(
          'button',
          { type: 'button', role: 'listitem', class: 'tk-sug', onclick: x.run },
          icon(x.draw ? 'draw' : 'ask', 16),
          h('span', { text: x.label }),
        );
      }),
    ),
  );
  setTimeout(function () {
    q.focus();
  });
}
function askSheet(c) {
  var d = document.getElementById('tkAskSheet');
  if (!d) {
    d = h('dialog', { id: 'tkAskSheet', class: 'tk-sheet tk-asksheet', 'aria-label': 'Ask or do' });
    d.addEventListener('click', function (e) {
      if (e.target === d) askClose();
    });
    d.addEventListener('close', function () {
      ASK.plan = null;
      uiBottom();
    });
    document.body.append(d);
  }
  var sel = ASK.about && boxOf(ASK.about, c),
    kids = [h('div', { class: 'tk-grab', 'aria-hidden': 'true' })];
  if (sel)
    kids.push(
      h(
        'div',
        { class: 'tk-about' },
        h('span', { class: 'tk-mute', text: 'About: ' }),
        h('b', { text: uiTitleOf(sel) }),
      ),
    );
  if (ASK.busy) kids.push(h('p', { class: 'tk-mute', role: 'status', text: 'Claude is making a plan\u2026' }));
  else if (ASK.plan) askPlanView(c, kids);
  else askInputView(c, sel, kids);
  d.replaceChildren();
  add(d, kids);
  if (!d.open) d.showModal();
}
/* ---------- Draw: the one real mode ---------- */
var UI_PALETTE = ['#1C1C1E', '#4338CA', '#15803D', '#B45309', '#EAB308'];
var DRAW = { start: 0, c: null, tool: 'pen' };
function pagePalette() {
  var pg = S.view === 'pages' && S.page && pageById(S.page);
  var p = pg && Array.isArray(pg.palette) && pg.palette.length ? pg.palette : UI_PALETTE;
  return p
    .filter(function (x) {
      return /^#[0-9a-f]{6}$/i.test(x);
    })
    .slice(0, 8);
}
function drawCol(hex) {
  INK.cols[hex] = hex;
  S.ink.col = hex;
  S.ink.erase = false;
  if (DRAW.tool === 'eraser') DRAW.tool = 'pen';
  render();
}
function drawTool(t) {
  DRAW.tool = t;
  S.ink.erase = t === 'eraser';
  if (t === 'hl' && !/^#/.test(S.ink.col || '')) drawCol('#EAB308');
  if (t === 'hl') {
    INK.cols['#EAB308'] = '#EAB308';
    if (S.ink.col === UI_PALETTE[0]) S.ink.col = '#EAB308';
  }
  INK.w = t === 'hl' ? 14 : 3;
  render();
}
function drawEnter(c, tool) {
  if (inkOn(c)) {
    drawDone(c);
    return;
  }
  var col = (S.ink && S.ink.col) || pagePalette()[0];
  INK.cols[col] = col;
  S.ink = { cid: c.cid, col: col, erase: false };
  DRAW.start = now();
  DRAW.c = c;
  uiMenuClose();
  uiStripClose();
  drawTool(tool === 'hl' ? 'hl' : 'pen');
}
function drawMine(c) {
  return inksIn(c).filter(function (e) {
    return e.uid === (S.me || '') && (e.createdAt || 0) >= DRAW.start;
  });
}
function drawDone(c) {
  var mine = drawMine(c);
  S.ink = null;
  INK.w = 3;
  render();
  if (!mine.length) return;
  var box = h(
    'div',
    { id: 'tkConvert' },
    h('p', {
      text: 'Claude can read your sketch: boxes become notes, lines become links, and handwriting becomes text. You check it before anything is added.',
    }),
    h(
      'div',
      { class: 'tk-planbar' },
      tbtn(
        'Keep as sketch',
        'secondary',
        function () {
          dlg.close();
        },
        'tkKeepSketch',
      ),
      tbtn(
        'Convert',
        'primary',
        function () {
          dlg.close();
          inkExtract(c);
        },
        'tkConvertBtn',
      ),
    ),
  );
  modal('Turn your sketch into notes and links?', box);
}
function drawUndo(c) {
  var last = drawMine(c).sort(function (a, b) {
    return (b.createdAt || 0) - (a.createdAt || 0);
  })[0];
  if (last) inkRemove([last], 'Stroke removed.').catch(handleErr);
}
/* the draw bar: it takes the place of the bottom bar, or of the dock on a desktop */
function drawBar(c) {
  var pal = pagePalette(),
    cur = (S.ink && S.ink.col) || '';
  return [
    ibtn({
      icon: 'pen',
      label: 'Pen',
      id: 'tkPen',
      pressed: DRAW.tool === 'pen',
      onclick: function () {
        drawTool('pen');
      },
    }),
    ibtn({
      icon: 'highlighter',
      label: 'Highlighter',
      id: 'tkHl',
      pressed: DRAW.tool === 'hl',
      onclick: function () {
        drawTool('hl');
      },
    }),
    ibtn({
      icon: 'eraser',
      label: 'Eraser',
      id: 'tkEraser',
      pressed: DRAW.tool === 'eraser',
      onclick: function () {
        drawTool('eraser');
      },
    }),
    h('span', { class: 'tk-docksep' }),
    h(
      'div',
      { class: 'tk-swatches', role: 'group', 'aria-label': 'Page colours' },
      pal.map(function (hex) {
        return h('button', {
          type: 'button',
          class: 'tk-swatch',
          'aria-label': 'Colour ' + hex,
          title: hex,
          'aria-pressed': cur.toLowerCase() === hex.toLowerCase() && DRAW.tool !== 'eraser' ? 'true' : 'false',
          style: 'background:' + hex,
          onclick: function () {
            drawCol(hex);
          },
        });
      }),
    ),
    ibtn({
      icon: 'palette',
      label: 'More colours',
      id: 'tkWheel',
      onclick: function () {
        pickerOpen(c);
      },
    }),
    h('span', { class: 'tk-docksep' }),
    ibtn({
      icon: 'undo',
      label: 'Undo stroke',
      id: 'tkUndoStroke',
      onclick: function () {
        drawUndo(c);
      },
    }),
    tbtn(
      'Done',
      'primary',
      function () {
        drawDone(c);
      },
      'tkDrawDone',
    ),
  ];
}
/* ---------- the colour picker: Grid, Spectrum and Sliders, and + Add to page ---------- */
function hslHex(hh, ss, ll) {
  ss /= 100;
  ll /= 100;
  var k = function (n) {
      return (n + hh / 30) % 12;
    },
    a = ss * Math.min(ll, 1 - ll),
    f = function (n) {
      return Math.round(255 * (ll - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    };
  return (
    '#' +
    [f(0), f(8), f(4)]
      .map(function (x) {
        return x.toString(16).padStart(2, '0');
      })
      .join('')
      .toUpperCase()
  );
}
function pickerGrid() {
  /* 12 hues across, 8 shades down, the first column greys */
  var out = [];
  for (var r = 0; r < 8; r++)
    for (var col = 0; col < 12; col++)
      out.push(col === 0 ? hslHex(0, 0, 95 - r * 12.5) : hslHex((col - 1) * 33, 85, 88 - r * 10));
  return out;
}
