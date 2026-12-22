/* The colour selector (spec/30): the canvas's most used colours, quick colours, then Grid, Spectrum and Sliders.
   P is its state: kind (pen, hl or text), now (the colour chosen), id (the note it colours, if any), tab and hsl. */
var UI_PICKTAB = 'grid';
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
/* 12 across, 8 shades down: the first column greys, the others 11 hues */
function pickerGrid() {
  var out = [];
  for (var r = 0; r < 8; r++)
    for (var col = 0; col < 12; col++)
      out.push(col === 0 ? hslHex(0, 0, 95 - r * 12.5) : hslHex((col - 1) * 33, 85, 88 - r * 10));
  return out;
}
/* one colour to press */
function uiSwatch(hex, now_, cls) {
  var say = uiColName(hex);
  return h('button', {
    type: 'button',
    class: cls || 'tk-swatch',
    'aria-label': say + ' ' + hex,
    title: say.charAt(0).toUpperCase() + say.slice(1) + ' ' + hex,
    'aria-pressed': hex === now_ ? 'true' : 'false',
    'data-hex': hex,
    style: 'background:' + hex,
  });
}
function pickRow(label, cols, now_) {
  return h(
    'div',
    { class: 'tk-pickrow', role: 'group', 'aria-label': label },
    h('span', { class: 'tk-picklab', text: label }),
    h(
      'div',
      { class: 'tk-swatches' },
      cols.map(function (hex) {
        return uiSwatch(hex, now_);
      }),
    ),
  );
}
function pickTabs(P) {
  return h(
    'div',
    { class: 'tk-seg', role: 'tablist' },
    [
      ['grid', 'Grid'],
      ['spectrum', 'Spectrum'],
      ['sliders', 'Sliders'],
    ].map(function (t) {
      var on = P.tab === t[0] ? 'true' : 'false';
      return h(
        'button',
        { type: 'button', role: 'tab', class: 'tk-segbtn', 'aria-selected': on, 'aria-pressed': on, 'data-tab': t[0] },
        h('span', { text: t[1] }),
      );
    }),
  );
}
function pickSpectrumPane(P) {
  var pane = h('div', { class: 'tk-spectrum', role: 'img', 'aria-label': 'Spectrum: click to pick a colour' });
  pane.addEventListener('click', function (e) {
    var r = pane.getBoundingClientRect();
    P.hsl = [
      Math.round(((e.clientX - r.left) / r.width) * 360),
      90,
      Math.round(90 - ((e.clientY - r.top) / r.height) * 80),
    ];
    pickUse(P, hslHex(P.hsl[0], P.hsl[1], P.hsl[2]));
  });
  return pane;
}
function pickSliderPane(P) {
  return h(
    'div',
    { class: 'tk-sliders' },
    [
      ['Hue', 360],
      ['Saturation', 100],
      ['Lightness', 100],
    ].map(function (sl, i) {
      var inp = h('input', { type: 'range', min: 0, max: sl[1], value: P.hsl[i], 'aria-label': sl[0] });
      var read = function () {
        P.hsl[i] = +inp.value;
        return hslHex(P.hsl[0], P.hsl[1], P.hsl[2]);
      };
      /* the sample follows the slider; the colour is used when it is let go */
      inp.addEventListener('input', function () {
        P.box.querySelector('.tk-pickswatch').style.background = read();
      });
      inp.addEventListener('change', function () {
        pickUse(P, read());
      });
      return h('label', { class: 'tk-slider' }, h('span', { text: sl[0] }), inp);
    }),
  );
}
/* use a colour: the tool keeps it, and the note or the pen in hand takes it */
function pickUse(P, hex) {
  P.now = hex;
  if (hex) uiColSet(P.kind, hex);
  if (P.ids) cvColour(P.ids, P.kind, hex);
  else if (P.use) P.use(hex);
  else if (P.id) uiNoteSet(P.id, P.kind, hex);
  else if (S.ink) drawCol(hex);
  pickPaint(P);
}
function pickPaint(P) {
  var K = UI_COLS[P.kind],
    was = document.activeElement,
    key = was && P.box.contains(was) ? was.dataset : null,
    at = was && was.getAttribute('aria-label'),
    used = uiPageCols();
  if (P.now && P.id && used.indexOf(P.now) < 0) used.unshift(P.now);
  var pane =
    P.tab === 'grid'
      ? h(
          'div',
          { class: 'tk-grid' },
          pickerGrid().map(function (hex) {
            return uiSwatch(hex, P.now, 'tk-cell');
          }),
        )
      : P.tab === 'spectrum'
        ? pickSpectrumPane(P)
        : pickSliderPane(P);
  P.box.replaceChildren(
    h(
      'div',
      { class: 'tk-pickhead' },
      h('span', { class: 'tk-pickswatch', style: P.now ? 'background:' + P.now : null }),
      h('b', { text: K.name }),
      h('span', { class: 'tk-mute', id: 'tkColNow', text: P.now ? uiColName(P.now) : 'none' }),
      h('span', { class: 'tk-grow' }),
      ibtn({
        icon: 'close',
        label: 'Close colours',
        onclick: function () {
          P.box.hidePopover();
        },
      }),
    ),
  );
  if (used.length) P.box.append(pickRow('Most used on this canvas', used, P.now));
  P.box.append(pickRow('Quick colours', K.quick, P.now));
  if (P.id)
    P.box.append(
      tbtn(
        K.none,
        'secondary',
        function () {
          pickUse(P, '');
        },
        'tkNoColour',
      ),
    );
  P.box.append(pickTabs(P), pane);
  if (!key) return;
  /* the drawing was fresh, so put the focus back on what was pressed */
  var back = [].slice.call(P.box.querySelectorAll('button,input')).find(function (e) {
    return key.tab ? e.dataset.tab === key.tab : e.getAttribute('aria-label') === at;
  });
  if (back) back.focus({ preventScroll: true });
}
/* beside what opened it on a desktop; at the bottom of a phone, near the thumb. A note it colours stays in
   view. */
function pickPlace(box, r, forNote) {
  if (!r) return;
  if (uiPhone()) {
    /* over a note the selector is lower, and goes to the top when the note is in the bottom half */
    box.classList.toggle('tk-pickhalf', forNote);
    box.classList.toggle('tk-picktop', forNote && r.top + r.height / 2 > window.innerHeight / 2);
    return;
  }
  var w = box.offsetWidth,
    t = box.offsetHeight,
    left = r.right + 12;
  if (r.top > window.innerHeight - 120) left = r.left + r.width / 2 - w / 2;
  else if (left + w > window.innerWidth - 8) left = r.left - w - 12;
  box.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, left)) + 'px';
  box.style.top =
    Math.max(8, r.top > window.innerHeight - 120 ? r.top - t - 12 : Math.min(window.innerHeight - t - 8, r.top)) + 'px';
}
/* o: {id, now, rect, use}, and ids when several notes are picked. use takes each colour itself, as picked ink does.
   Without any of them the selector sets the pen or highlighter in hand. */
function uiColours(kind, o) {
  o = o || {};
  var box = document.getElementById('tkColours');
  if (box) box.remove();
  box = h('div', {
    id: 'tkColours',
    popover: 'auto',
    role: 'dialog',
    'aria-label': kind === 'hl' && (o.id || o.ids) ? 'Note colour' : UI_COLS[kind].name,
  });
  var P = {
    kind: kind,
    id: o.id,
    ids: o.ids,
    use: o.use,
    now: o.now || uiColGet(kind),
    tab: UI_PICKTAB,
    hsl: [230, 70, 50],
    box: box,
  };
  box.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tab],[data-hex]');
    if (!t) return;
    if (t.dataset.hex) pickUse(P, t.dataset.hex);
    else {
      P.tab = UI_PICKTAB = t.dataset.tab;
      pickPaint(P);
    }
  });
  document.body.append(box);
  pickPaint(P);
  box.showPopover();
  pickPlace(box, o.rect, !!(o.id || o.use));
  var on = box.querySelector('[aria-pressed="true"]');
  if (on) on.focus({ preventScroll: true });
}
/* is the selector open, and the press outside it? Then the press only closes it. */
function uiColoursShut(t) {
  var box = document.getElementById('tkColours');
  return !!box && box.matches(':popover-open') && !box.contains(t);
}
