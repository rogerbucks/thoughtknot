/* Interface colours (spec/30): Pen, Highlight and Text each keep a colour of their own, and one selector sets them.
   A colour from data is only ever used once uiHex has checked it. */
var UI_PALETTE = ['#1C1C1E', '#4338CA', '#15803D', '#B45309', '#EAB308'];
var UI_COLS = {
  pen: { name: 'Pen colour', quick: UI_PALETTE },
  hl: {
    name: 'Highlight colour',
    quick: ['#EAB308', '#22C55E', '#3B82F6', '#EC4899', '#F97316'],
    none: 'No highlight',
  },
  text: { name: 'Text colour', quick: ['#1D4ED8', '#15803D', '#B45309', '#B91C1C', '#7E22CE'], none: 'Standard text' },
};
var UI_COLNOW = {};
function uiHex(x) {
  return typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x.toUpperCase() : '';
}
/* the colour a tool will use next: kept per device, one for each tool */
function uiColGet(kind) {
  var v = UI_COLNOW[kind];
  try {
    v = v || localStorage.getItem('rb.col.' + kind);
  } catch (e) {}
  return uiHex(v) || UI_COLS[kind].quick[0];
}
function uiColSet(kind, hex) {
  UI_COLNOW[kind] = hex;
  try {
    localStorage.setItem('rb.col.' + kind, hex);
  } catch (e) {}
}
/* ---------- colour sums ---------- */
function uiRgb(hex) {
  return [1, 3, 5].map(function (i) {
    return parseInt(hex.slice(i, i + 2), 16);
  });
}
/* part of a over the rest of b */
function uiMix(a, b, part) {
  var y = uiRgb(b);
  return (
    '#' +
    uiRgb(a)
      .map(function (v, i) {
        return Math.round(v * part + y[i] * (1 - part))
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
      .toUpperCase()
  );
}
/* WCAG 2.2 contrast ratio */
function uiContrast(a, b) {
  var lum = [a, b].map(function (hex) {
    var v = uiRgb(hex).map(function (n) {
      n /= 255;
      return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] + 0.05;
  });
  return Math.max(lum[0], lum[1]) / Math.min(lum[0], lum[1]);
}
/* the colour itself where it reads on this ground, or else its nearest darker or lighter shade that does */
function uiReadable(hex, ground, dark) {
  var out = hex;
  for (var part = 1; part >= 0 && uiContrast(out, ground) < 4.5; part -= 0.05)
    out = uiMix(hex, dark ? '#FFFFFF' : '#000000', Math.max(0, part));
  return out;
}
/* a plain word for a colour, for labels and screen readers */
function uiColName(hex) {
  var c = uiRgb(hex),
    hi = Math.max.apply(null, c),
    lo = Math.min.apply(null, c),
    d = hi - lo,
    light = (hi + lo) / 510;
  if (light < 0.13) return 'black';
  if (light > 0.96) return 'white';
  var tone = light < 0.3 ? 'dark ' : light > 0.72 ? 'light ' : '';
  if (d < 24) return tone + 'grey';
  var hue =
    60 * (hi === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : hi === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4);
  var names = [
    [14, 'red'],
    [40, 'orange'],
    [66, 'yellow'],
    [160, 'green'],
    [195, 'teal'],
    [232, 'blue'],
    [258, 'indigo'],
    [290, 'purple'],
    [345, 'pink'],
    [361, 'red'],
  ];
  return (
    tone +
    names.find(function (n) {
      return hue < n[0];
    })[1]
  );
}
/* ---------- a note's own colours ---------- */
/* what a note shows: its highlight and its text colour, or '' */
function uiNoteCol(o, kind) {
  if (kind === 'text') return uiHex(o.tc);
  return o.hl ? uiHex(o.hlc) || UI_COLS.hl.quick[0] : '';
}
/* the fill and text of a coloured note, light and dark, as CSS variables; the plain yellow keeps its token */
function uiTint(g, o) {
  if (!g || !g.style || !o) return g;
  var hl = uiNoteCol(o, 'hl'),
    tc = uiNoteCol(o, 'text'),
    own = hl && hl !== UI_COLS.hl.quick[0],
    light = own ? uiMix(hl, '#FFFFFF', 0.3) : hl ? '#FEF08A' : '#EFEFEC',
    dark = own ? uiMix(hl, '#1C1C1F', 0.3) : hl ? '#713F12' : '#26262A';
  if (own) {
    g.classList.add('tk-hlc');
    g.style.setProperty('--hl-l', light);
    g.style.setProperty('--hl-d', dark);
  }
  if (tc) {
    g.classList.add('tk-tc');
    g.style.setProperty('--tc-l', uiReadable(tc, light, false));
    g.style.setProperty('--tc-d', uiReadable(tc, dark, true));
  }
  return g;
}
function uiNoteSet(id, kind, hex) {
  if (kind === 'text') return patch('boardels', id, { tc: hex }).catch(handleErr);
  return patch('boardels', id, { hl: !!hex, hlc: hex }).catch(handleErr);
}
/* Highlight and Text on a note: a plain note takes the tool's colour at once, and the selector offers the others */
function uiNoteColour(id, kind) {
  var r = EL.find(function (e) {
    return e.id === id && e.type === 'note';
  });
  if (!r) return Promise.resolve();
  var g = document.querySelector('#view .drag[data-id="' + id + '"]'),
    now_ = uiNoteCol(r, kind),
    done = now_ ? Promise.resolve() : uiNoteSet(id, kind, uiColGet(kind));
  uiColours(kind, { id: id, now: now_ || uiColGet(kind), rect: g && g.getBoundingClientRect() });
  return done;
}
/* the colours in use on this canvas, most used first; colours saved with the page before come along */
function uiPageCols() {
  var bd = uiBoard(),
    pg = S.view === 'pages' && S.page && pageById(S.page),
    n = {},
    see = function (hex) {
      if (uiHex(hex)) n[uiHex(hex)] = (n[uiHex(hex)] || 0) + 1;
    };
  if (bd)
    EL.forEach(function (e) {
      if (!inC(e, bd.c)) return;
      if (isInk(e)) see(inkCol(e));
      else if (e.type === 'note') {
        see(uiNoteCol(e, 'hl'));
        see(uiNoteCol(e, 'text'));
      }
    });
  if (pg && Array.isArray(pg.palette)) pg.palette.forEach(see);
  return Object.keys(n)
    .sort(function (a, b) {
      return n[b] - n[a];
    })
    .slice(0, 16);
}
(function () {
  var note = noteG;
  noteG = function (b) {
    return uiTint(note.apply(this, arguments), b && b.o);
  };
})();
