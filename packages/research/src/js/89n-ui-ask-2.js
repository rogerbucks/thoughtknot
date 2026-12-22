/* Interface Ask and Draw, part 2 of 3 (spec/30). */
/* the plan can be discussed before it runs. Putting the request back to edit it is one of the choices */
function askTalk(c, lines, runs) {
  talkOver({
    key: 'ask' + ASK.plan.req,
    title: '\u201c' + ASK.plan.req + '\u201d',
    about: ASK.plan.answer,
    details: lines.map(function (l) {
      return 'Claude will: ' + l.text;
    }),
    choices: (runs
      ? [
          {
            label: 'Confirm',
            run: function () {
              askPlanConfirm(c);
            },
          },
        ]
      : []
    ).concat(
      {
        label: 'Change the request',
        run: function () {
          ASK.draft = ASK.plan.req;
          ASK.plan = null;
          askSheet(c);
        },
      },
      { label: runs ? 'Discard' : 'Close', run: askClose },
    ),
  });
}
/* the plan: the request, Claude's answer, what it will change, and Discuss or Confirm */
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
      runs ? tbtn('Discard', 'quiet', askClose, 'tkAskDiscard') : null,
      tbtn(
        TALK_OTHER,
        'secondary',
        function () {
          askTalk(c, lines, runs);
        },
        'tkAskDiscuss',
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
    value: ASK.draft,
    oninput: function () {
      ASK.draft = q.value;
    },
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
          ASK.draft = q.value;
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
        askHide();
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
      if (e.target === d) askHide();
    });
    d.addEventListener('close', uiBottom);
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
  askWhere(c, kids);
  if (ASK.busy) askBusyView(c, kids);
  else if (ASK.plan) askPlanView(c, kids);
  else askInputView(c, sel, kids);
  d.replaceChildren();
  add(d, kids);
  if (!d.open) d.showModal();
}
/* ---------- Draw: the one real mode ---------- */
var DRAW = { start: 0, c: null, tool: 'pen', last: 'pen' };
/* the pen and the highlighter each draw in their own colour; the eraser keeps the colour of the tool before it */
function drawKind() {
  return (DRAW.tool === 'eraser' ? DRAW.last : DRAW.tool) === 'hl' ? 'hl' : 'pen';
}
function drawCol(hex) {
  uiColSet(drawKind(), hex);
  drawTool(DRAW.last);
}
function drawTool(t) {
  DRAW.tool = t;
  if (t !== 'eraser') DRAW.last = t;
  var col = uiColGet(drawKind());
  INK.cols[col] = col;
  S.ink.col = col;
  S.ink.erase = t === 'eraser';
  INK.w = t === 'hl' ? 14 : 3;
  render();
}
/* Pen or Highlighter: the first press takes it up, and a press on the one in hand opens its colours */
function drawPick(t, btn) {
  if (DRAW.tool === t) drawColours(btn);
  else drawTool(t);
}
function drawColours(btn) {
  uiColours(drawKind(), { rect: btn.getBoundingClientRect() });
}
function drawEnter(c, tool) {
  if (inkOn(c)) {
    drawDone(c);
    return;
  }
  S.ink = { cid: c.cid, col: uiColGet('pen'), erase: false };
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
  var kind = drawKind(),
    tool = function (ic, label, id, t) {
      return ibtn({
        icon: ic,
        label: label,
        id: id,
        pressed: DRAW.tool === t,
        bar: t === 'eraser' ? null : uiColGet(t),
        onclick: function () {
          if (t === 'eraser') drawTool(t);
          else drawPick(t, this);
        },
      });
    };
  /* a computer's bar has the quick colours and the canvas's 3 most used. A phone's has room for Colour only. */
  var quick = uiPhone()
    ? null
    : h(
        'div',
        { class: 'tk-swatches', role: 'group', 'aria-label': 'Quick colours' },
        UI_COLS[kind].quick
          .concat(
            uiPageCols()
              .filter(function (x) {
                return UI_COLS[kind].quick.indexOf(x) < 0;
              })
              .slice(0, 3),
          )
          .map(function (hex) {
            return uiSwatch(hex, DRAW.tool === 'eraser' ? '' : uiColGet(kind));
          }),
      );
  if (quick)
    quick.addEventListener('click', function (e) {
      var t = e.target.closest('[data-hex]');
      if (t) drawCol(t.dataset.hex);
    });
  return [
    tool('pen', 'Pen', 'tkPen', 'pen'),
    tool('highlighter', 'Highlighter', 'tkHl', 'hl'),
    tool('eraser', 'Eraser', 'tkEraser', 'eraser'),
    h('span', { class: 'tk-docksep' }),
    quick,
    ibtn({
      icon: 'palette',
      label: 'Colour',
      id: 'tkWheel',
      bar: uiColGet(kind),
      onclick: function () {
        drawColours(this);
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
