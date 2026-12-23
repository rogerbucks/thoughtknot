/* Interface board, part 3 of 5 (spec/30). */
/* chips: [{icon, label, run, pressed}]; from: 'left', 'right' or 'center', the side of the button that opened it */
function uiStripOpen(chips, from, key, reorder) {
  uiStripClose();
  var desk = !uiPhone(),
    rowsMax = desk ? 1 : 2;
  var strip = h('div', {
    id: 'tkStrip',
    role: 'toolbar',
    'aria-label': key === 'tools' ? 'Tools' : 'Actions',
    'data-key': key,
    'data-from': from,
  });
  var rows = h('div', { class: 'tk-rows' }),
    over = h('div', { class: 'tk-over' });
  strip.append(rows);
  document.body.append(strip);
  /* the room the strip may fill: the screen's width on a phone, a centred band on a desktop */
  var z = uiScale(),
    W = (desk ? Math.min(window.innerWidth / z - 120, 960) : window.innerWidth / z) - 16,
    gap = 6;
  /* measure each chip, then fill the bottom row first, then the row above */
  var els = chips.map(function (a, i) {
    return uiChip(a, i, reorder);
  });
  var meas = h('div', { class: 'tk-row', style: 'position:absolute;visibility:hidden' });
  rows.append(meas);
  els.forEach(function (e) {
    meas.append(e);
  });
  var widths = els.map(function (e) {
    return e.getBoundingClientRect().width / z;
  });
  meas.remove();
  var lines = [],
    cur = [],
    used = 0,
    i = 0;
  for (; i < els.length; i++) {
    var w = widths[i] + (cur.length ? gap : 0);
    if (cur.length && used + w > W) {
      lines.push(cur);
      if (lines.length >= rowsMax) break;
      cur = [];
      used = 0;
      w = widths[i];
    }
    cur.push(els[i]);
    used += w;
  }
  if (i >= els.length && cur.length) lines.push(cur);
  var rest = els.slice(
    lines.reduce(function (n, l) {
      return n + l.length;
    }, 0),
  );
  /* the first line is the bottom row, nearest the thumb */
  lines
    .slice()
    .reverse()
    .forEach(function (l) {
      var row = h('div', { class: 'tk-row' });
      l.forEach(function (e) {
        row.append(e);
      });
      rows.append(row);
    });
  rows.style.width = desk && !rest.length ? 'auto' : W + 'px';
  if (rest.length) {
    rest.forEach(function (e) {
      over.append(e);
    });
    over.style.gridTemplateRows = 'repeat(' + rowsMax + ',auto)';
    strip.append(over);
  }
  if (reorder) strip.append(reorder.bar);
  UIB.strip = strip;
  return strip;
}
/* ---------- Tools: every tool in the strip, in the person's order ---------- */
var UI_TOOLS = [
  ['note', 'Note', 'note', 'N'],
  ['shapes', 'Shapes', 'shape', 'S'],
  ['image', 'Image', 'image', 'I'],
  ['table', 'Table', 'table'],
  ['draw', 'Draw', 'draw', 'P'],
  ['pan', 'Pan', 'pan'],
  ['lasso', 'Lasso', 'lasso'],
  ['group', 'Group', 'group'],
  ['tidy', 'Tidy up', 'tidy'],
  ['fit', 'Fit', 'fit'],
  ['export', 'Export', 'export'],
  ['voice', 'Voice', 'voice'],
  ['connect', 'Connect', 'connect', 'L'],
  ['comment', 'Comment', 'comment'],
  ['ask', 'Ask Claude', 'ask'],
];
function uiToolKey() {
  return 'rb.toolorder.' + (S.me || 'me');
}
function uiToolOrder() {
  var saved = [];
  try {
    saved = JSON.parse(localStorage.getItem(uiToolKey()) || '[]') || [];
  } catch (e) {}
  var ids = UI_TOOLS.map(function (t) {
    return t[0];
  });
  /* an order saved before Note was a tool still starts with it */
  if (saved.length && saved.indexOf('note') < 0) saved.unshift('note');
  return saved
    .filter(function (x) {
      return ids.indexOf(x) >= 0;
    })
    .concat(
      ids.filter(function (x) {
        return saved.indexOf(x) < 0;
      }),
    );
}
function uiToolRun(id) {
  var bd = uiBoard(),
    c = bd ? bd.c : MAIN;
  uiStripClose();
  var need = function () {
    if (!bd) {
      toast('Open a canvas first.');
      return false;
    }
    return true;
  };
  ({
    note: function () {
      if (need()) cvNewHere(c);
    },
    shapes: shapeTools,
    image: function () {
      if (need()) imgAddForm(c);
    },
    table: function () {
      cForm(null, S.view === 'pages' ? S.page : null);
    },
    draw: function () {
      if (need()) UI.draw(c, 'pen');
    },
    pan: function () {
      S.btool = S.btool === 'pan' ? 'select' : 'pan';
      toast(S.btool === 'pan' ? 'Pan: drag to move around the canvas.' : 'Pan off.');
      render();
    },
    lasso: function () {
      if (S.btool === 'lasso') {
        S.btool = 'select';
        render();
      } else uiLassoOn();
    },
    group: function () {
      if (S.multi.length > 1) groupSel(c);
      else toast('Pick two or more notes first, with Lasso.');
    },
    tidy: function () {
      if (need())
        guard(function () {
          return tidy(c);
        })();
    },
    fit: function () {
      S.fit = !S.fit;
      render();
    },
    export: function () {
      exportDialog(bd && c.cid !== 'main' ? { kind: 'container', id: c.cid } : undefined);
    },
    voice: function () {
      captureDialog();
    },
    connect: function () {
      S.connect = !S.connect;
      S.from = '';
      if (S.connect) toast('Tap two notes to link them.');
      render();
    },
    comment: function () {
      if (need()) cmNewPin(c);
    },
    ask: function () {
      if (UI.askOpen) UI.askOpen();
      else UI.ask('');
    },
  })[id]();
}
/* away from a board, only the tools that work there */
var UI_ANYWHERE = ['table', 'export', 'voice', 'ask'];
function uiToolChips() {
  var ids = uiToolOrder();
  if (!uiBoard())
    ids = ids.filter(function (id) {
      return UI_ANYWHERE.indexOf(id) >= 0;
    });
  return ids.map(function (id) {
    var t = UI_TOOLS.find(function (x) {
      return x[0] === id;
    });
    return {
      id: id,
      icon: t[2],
      label: t[1],
      key: t[3],
      bar: id === 'draw' ? uiColGet('pen') : null,
      pressed:
        id === 'pan' || id === 'lasso'
          ? S.btool === id
          : id === 'fit'
            ? !!S.fit
            : id === 'connect'
              ? !!S.connect
              : null,
      run: function () {
        uiToolRun(id);
      },
    };
  });
}
function uiTools(btn) {
  if (UIB.strip && UIB.strip.dataset.key === 'tools') {
    uiStripClose();
    return;
  }
  var chips = uiToolChips().concat([{ id: 'reorder', icon: 'reorder', label: 'Reorder', run: uiReorder }]);
  uiStripOpen(chips, uiPhone() ? 'right' : 'center', 'tools');
  var b = btn || document.getElementById('tkToolsBtn') || document.getElementById('tkDockTools');
  if (b) {
    b.classList.add('tk-stripper');
    b.setAttribute('aria-expanded', 'true');
  }
}
/* Reorder: pick a tool, move it left or right, Done. Press-and-drag also works. Saved per person and device. */
function uiReorder() {
  var order = uiToolOrder(),
    at = -1;
  var save = function () {
    try {
      localStorage.setItem(uiToolKey(), JSON.stringify(order));
    } catch (e) {}
  };
  var bar = h('div', { class: 'tk-reorderbar' });
  var draw_ = function () {
    var chips = order.map(function (id) {
      var t = UI_TOOLS.find(function (x) {
        return x[0] === id;
      });
      return { id: id, icon: t[2], label: t[1] };
    });
    var left = tbtn('Move left', 'secondary', function () {
      if (at > 0) {
        order.splice(at - 1, 0, order.splice(at, 1)[0]);
        at--;
        save();
        draw_();
      }
    });
    var right = tbtn('Move right', 'secondary', function () {
      if (at >= 0 && at < order.length - 1) {
        order.splice(at + 1, 0, order.splice(at, 1)[0]);
        at++;
        save();
        draw_();
      }
    });
    left.id = 'tkMoveLeft';
    right.id = 'tkMoveRight';
    left.disabled = at <= 0;
    right.disabled = at < 0 || at >= order.length - 1;
    var done = tbtn(
      'Done',
      'primary',
      function () {
        save();
        uiStripClose();
        toast('Tool order saved on this device.');
      },
      'tkReorderDone',
    );
    bar.replaceChildren(
      h('span', { class: 'tk-mute', text: at < 0 ? 'Pick a tool to move.' : 'Moving ' + chips[at].label + '.' }),
      left,
      right,
      done,
    );
    var st = uiStripOpen(chips, uiPhone() ? 'right' : 'center', 'reorder', {
      at: at,
      bar: bar,
      pick: function (i) {
        at = i;
        draw_();
      },
    });
    /* press-and-drag: drop a tool on another to take its place */
    st.querySelectorAll('.tk-chip').forEach(function (ch, i) {
      ch.draggable = true;
      ch.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('text/plain', String(i));
      });
      ch.addEventListener('dragover', function (e) {
        e.preventDefault();
      });
      ch.addEventListener('drop', function (e) {
        e.preventDefault();
        var from = +e.dataTransfer.getData('text/plain');
        order.splice(i, 0, order.splice(from, 1)[0]);
        at = i;
        save();
        draw_();
      });
    });
  };
  draw_();
}
/* ---------- desktop dock and zoom ---------- */
var UI_POINTERS = [
  ['select', 'Select', 'pointer'],
  ['pan', 'Pan', 'pan'],
  ['lasso', 'Lasso', 'lasso'],
];
function uiPointerStrip() {
  uiStripOpen(
    UI_POINTERS.map(function (p) {
      return {
        icon: p[2],
        label: p[1],
        pressed: (S.btool || 'select') === p[0],
        run: function () {
          S.btool = p[0];
          uiStripClose();
          render();
        },
      };
    }),
    'center',
    'pointer',
  );
}
