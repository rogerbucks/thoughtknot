/* Missions (spec/65), part 10: the whole mission in one picture, with every answer. In a what if it marks what differs.
   The same picture can be saved as a file. */
var MI_INK = {
  ground: '#F7F7F5',
  surface: '#FFFFFF',
  border: '#C9C9C5',
  ink: '#1C1C1E',
  mute: '#5F5F64',
  accent: '#4338CA',
  sel: '#EAE9FB',
  official: '#15803D',
};
/* the colours of the screen, light or dark */
function miInks() {
  var st = getComputedStyle(document.body),
    out = {};
  Object.keys(MI_INK).forEach(function (k) {
    out[k] = st.getPropertyValue('--tk-' + k).trim() || MI_INK[k];
  });
  return out;
}
/* what the picture says of one question */
function miPicOne(q, diff) {
  var d = diff.find(function (x) {
      return x.q.id === q.id;
    }),
    a = miAnswer(q);
  return {
    q: q.text,
    a: a || (q.state === 'parked' ? 'Parked' : 'To decide'),
    was: d ? 'Now: ' + (d.was || 'to decide') : '',
    done: !!a,
    parked: q.state === 'parked',
  };
}
function miPicSvg(W, H, ink, out) {
  return s(
    'svg',
    {
      class: 'tk-mipic',
      xmlns: NS,
      viewBox: '0 0 ' + W + ' ' + H,
      width: W,
      height: H,
      role: 'img',
      'aria-label': 'The mission in one picture. The same is below in words.',
      'font-family': '"Noto Sans",system-ui,"Segoe UI",sans-serif',
    },
    s('rect', { width: W, height: H, fill: ink.ground }),
    out,
  );
}
/* The picture as SVG. cols is how many parts stand side by side. Sizes are in points of the picture. */
function miPicture(m, cols, ink) {
  var sc = MI.sc && miSc(m, MI.sc),
    diff = sc ? miDiff(m, sc) : [],
    CW = 280,
    GAP = 24,
    PAD = 20,
    W = Math.max(cols, 1) * (CW + GAP) - GAP + PAD * 2,
    out = [],
    y = PAD,
    text = function (t, x, wide, px, bold, fill, to) {
      wrapPx(t, wide, px, bold).forEach(function (line) {
        y += Math.round(px * 1.35);
        (to || out).push(
          s('text', { x: x, y: y, 'font-size': px, 'font-weight': bold ? 600 : 400, fill: fill }, truncPx(line, wide, px, bold)),
        );
      });
    };
  text(m.name, PAD, W - PAD * 2, 22, true, ink.ink);
  if (m.goal) text(m.goal, PAD, W - PAD * 2, 15, false, ink.mute);
  if (sc) {
    y += 6;
    text('What if: ' + sc.name, PAD, W - PAD * 2, 17, true, ink.accent);
    if (sc.about) text(sc.about, PAD, W - PAD * 2, 14, false, ink.mute);
  }
  var qs = miQs(m),
    done = qs.filter(function (q) {
      return q.state === 'answered';
    }).length;
  y += 4;
  text(done + ' of ' + qs.length + ' decided' + (sc ? '. ' + miDiffers(diff.length) : ''), PAD, W - PAD * 2, 14, true, ink.official);
  var top = y + 34,
    ends = [];
  m.parts.forEach(function (p, i) {
    var c = i % Math.max(cols, 1),
      x = PAD + c * (CW + GAP),
      from = ends[c] == null ? top : ends[c] + 26,
      inner = [];
    out.push(
      s('path', {
        d: ends[c] == null ? 'M' + (x + 20) + ' ' + (top - 16) + 'V' + from : 'M' + (x + 20) + ' ' + ends[c] + 'V' + from,
        stroke: ink.border,
        'stroke-width': 2,
        fill: 'none',
      }),
    );
    y = from + 8;
    text(p.name, x + 14, CW - 28, 17, true, ink.ink, inner);
    miOf(m, p.id).forEach(function (q) {
      var one = miPicOne(q, diff);
      y += 10;
      var at = y;
      text(one.q, x + 36, CW - 50, 13, false, ink.mute, inner);
      text(one.a, x + 36, CW - 50, 15, one.done, one.done ? ink.ink : ink.mute, inner);
      if (one.was) {
        text(one.was, x + 36, CW - 50, 13, false, ink.accent, inner);
        inner.unshift(
          s('rect', { x: x + 6, y: at - 1, width: CW - 12, height: y - at + 10, rx: 8, fill: ink.sel, stroke: ink.accent }),
        );
      }
      inner.push(
        s('circle', {
          cx: x + 22,
          cy: at + 13,
          r: 6,
          fill: one.done ? ink.official : 'none',
          stroke: one.done ? ink.official : ink.mute,
          'stroke-width': 2,
          'stroke-dasharray': one.parked ? '3 3' : null,
        }),
      );
      if (one.was) y += 4;
    });
    y += 14;
    out.push(
      s('rect', { x: x, y: from, width: CW, height: y - from, rx: 12, fill: ink.surface, stroke: ink.border, 'stroke-width': 1.5 }),
    );
    out = out.concat(inner);
    ends[c] = y;
  });
  if (m.parts.length)
    out.unshift(
      s('path', {
        d: 'M' + (PAD + 20) + ' ' + (top - 16) + 'H' + (PAD + (Math.min(cols, m.parts.length) - 1) * (CW + GAP) + 20),
        stroke: ink.border,
        'stroke-width': 2,
        fill: 'none',
      }),
    );
  var H = Math.max.apply(null, [y].concat(ends.filter(Boolean))) + PAD;
  return miPicSvg(W, H, ink, out);
}

/* ---------- saving it ---------- */
/* twice the size of the picture, or as large as a phone can draw */
function miPicBlob(svg) {
  var W = +svg.getAttribute('width'),
    H = +svg.getAttribute('height'),
    k = Math.min(2, Math.sqrt(16e6 / (W * H)));
  return new Promise(function (ok, no) {
    var im = new Image();
    im.onload = function () {
      var cv = document.createElement('canvas');
      cv.width = Math.round(W * k);
      cv.height = Math.round(H * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      slpBlob(cv, 'image/png').then(ok, no);
    };
    im.onerror = function () {
      no(new Error('The picture could not be drawn.'));
    };
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  });
}
function miPicSave(m) {
  var sc = MI.sc && miSc(m, MI.sc),
    words = m.name + (sc ? ' what if ' + sc.name : ''),
    name = (words.replace(/[^\w .-]+/g, ' ').trim().slice(0, 80) || 'mission') + '.png',
    C = window.claude;
  return Promise.all([
    miPicBlob(miPicture(m, Math.min(4, m.parts.length), MI_INK)),
    C && C.use ? C.use('downloads') : null,
  ]).then(function (r) {
    if (!r[1] || !r[1].save) throw new Error('Saving files is not available here. Open the app in a browser to save.');
    return r[1].save({ filename: name, data: r[0] }).then(
      function () {
        toast('Saved ' + name + '.');
      },
      function (e) {
        if (e && e.code === 'declined') return;
        throw new Error('The picture could not be saved.');
      },
    );
  });
}

/* ---------- on the screen ---------- */
function miPicView(at) {
  var m = at.m,
    sc = MI.sc && miSc(m, MI.sc),
    room = uiPhone() ? 1 : Math.max(1, Math.floor((window.innerWidth - 460) / 304)),
    diff = sc ? miDiff(m, sc) : [];
  return [
    miHead(sc ? 'What if: ' + sc.name : 'In one picture'),
    h('div', { class: 'tk-mipicbox' }, miPicture(m, Math.min(room, 4, Math.max(m.parts.length, 1)), miInks())),
    sc && sc.note
      ? h(
          'section',
          { class: 'tk-minoteof' },
          h('h3', { text: 'What follows' }),
          h('p', { text: sc.note }),
          sc.who ? h('p', { class: 'tk-mifrom', text: 'From ' + sc.who + ', not checked.' }) : null,
        )
      : null,
    sc ? miDiffList(diff) : null,
    miTools(
      sc
        ? [
            diff.length
              ? tbtn(
                  'Use these answers',
                  'primary',
                  guard(function () {
                    return miScUse(m, sc);
                  }),
                )
              : null,
            tbtn('Try other answers', diff.length ? 'secondary' : 'primary', function () {
              miAt({ lv: MI.q ? 2 : 0 }, 'in');
            }),
            miAskBtn('follows', 'Ask Claude what follows'),
            tbtn('Change', 'quiet', function () {
              miScForm(m, sc);
            }),
            tbtn(
              'Delete what if',
              'quiet',
              guard(function () {
                return miScDrop(m, sc);
              }),
            ),
            miPicSaveBtn(m),
          ]
        : [miPicSaveBtn(m)],
    ),
    h(
      'details',
      { class: 'tk-miwords' },
      h('summary', { text: 'The same in words' }),
      m.parts.map(function (p) {
        return [
          h('h3', { text: p.name }),
          h(
            'ul',
            null,
            miOf(m, p.id).map(function (q) {
              return h('li', null, q.text + ' ', h('b', { text: miPicOne(q, []).a }));
            }),
          ),
        ];
      }),
    ),
  ];
}
function miPicSaveBtn(m) {
  return tbtn(
    'Save as a picture',
    'quiet',
    guard(function () {
      return miPicSave(m);
    }),
    'tkMiSave',
  );
}
/* each answer that differs, with what it brings and what could go wrong */
function miDiffList(diff) {
  if (!diff.length) return h('p', { class: 'tk-mimute', text: 'No answer differs yet. Try another answer.' });
  return h(
    'ul',
    { class: 'tk-midiff' },
    diff.map(function (d) {
      return h(
        'li',
        null,
        h('b', { text: d.q.text }),
        h('p', null, 'Now: ', d.was || 'to decide', h('br'), 'What if: ', h('b', { text: d.now })),
        d.opt && d.opt.good ? h('p', { class: 'tk-mimute', text: 'Gain: ' + d.opt.good }) : null,
        d.opt && d.opt.risk ? h('p', { class: 'tk-mimute', text: 'Risk: ' + d.opt.risk }) : null,
      );
    }),
  );
}
if (window.__calls && window.__store)
  window.__missions = {
    /* a save by Claude, which must be refused */
    asClaude: function (c, id, f) {
      return asSrc('ai', function () {
        return patch(c, id, f);
      }).then(
        function () {
          return 'saved';
        },
        function (e) {
          return e.message;
        },
      );
    },
    shared: function () {
      return topicDocs(T.id).map(function (x) {
        return x.c;
      });
    },
    zoom: miZoom,
    /* what the canvas watch, a review and the tools read */
    reads: function () {
      return boardJson() + reviewJson();
    },
    asks: function (t) {
      var check = heldCheck();
      return JSON.stringify(check ? check(t) : []);
    },
    open: function (id) {
      openEl(id);
    },
  };
