/* ---------- Map, drawing and moving it (spec/62) ---------- */
/* draws the marks again for the part that shows; the land only moves */
function mpDraw(M) {
  var b = M.box;
  M.land.setAttribute('transform', 'scale(' + b.k + ') translate(' + -b.x + ' ' + -b.y + ')');
  M.svg.classList.toggle('near', b.k > mpWorld(M.Z).k * 1.01);
  var piles = mpPiles(M),
    taken = piles.map(function (p) {
      var r = p.of.length > 1 ? 12 : 7;
      return [p.x - r, p.y - r, r * 2, r * 2];
    });
  M.marks.textContent = '';
  M.words.textContent = '';
  piles.forEach(function (p) {
    M.marks.append(mpMark(M, p, taken));
  });
  /* the names of countries, where there is room and the map is close enough */
  if (b.k > 0.3)
    mpBook().all.forEach(function (c) {
      var x = ((c.lon + 180) * 10 - b.x) * b.k,
        y = ((90 - c.lat) * 10 - b.y) * b.k,
        w = c.name.length * 6 + 8;
      if (x < w / 2 || y < 10 || x > M.Z.w - w / 2 || y > M.Z.h - 10) return;
      var hit = taken.some(function (t) {
        return x - w / 2 < t[0] + t[2] && t[0] < x + w / 2 && y - 8 < t[1] + t[3] && t[1] < y + 8;
      });
      if (hit) return;
      taken.push([x - w / 2, y - 8, w, 16]);
      M.words.append(prText(x, y + 4, c.name, 'mp-land-name'));
    });
}
function mpGo(M, box) {
  M.box = MP.box[M.key] = box;
  mpDraw(M);
}
/* a drag on the map itself moves it */
function mpPan(M) {
  M.svg.addEventListener('pointerdown', function (e) {
    if (e.button || e.target.closest('.mp-mark')) return;
    /* the whole world is on show: a finger scrolls the page */
    if (e.pointerType === 'touch' && !M.svg.classList.contains('near')) return;
    var from = Object.assign({}, M.box),
      k = M.svg.getBoundingClientRect().width / M.Z.w || 1;
    M.svg.setPointerCapture(e.pointerId);
    var move = function (ev) {
        M.svg.classList.add('moving');
        mpGo(M, mpFit({ k: from.k, x: from.x - (ev.clientX - e.clientX) / k / from.k, y: from.y - (ev.clientY - e.clientY) / k / from.k }, M.Z)); // prettier-ignore
      },
      stop = function () {
        M.svg.classList.remove('moving');
        M.svg.removeEventListener('pointermove', move);
        M.svg.removeEventListener('pointerup', stop);
        M.svg.removeEventListener('pointercancel', stop);
      };
    M.svg.addEventListener('pointermove', move);
    M.svg.addEventListener('pointerup', stop);
    M.svg.addEventListener('pointercancel', stop);
  });
  M.svg.addEventListener(
    'wheel',
    function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      var p = plPoint(M.svg, e.clientX, e.clientY);
      mpGo(M, mpZoom(M.box, M.Z, Math.exp(-e.deltaY / 200), p && [p.x, p.y]));
    },
    { passive: false },
  );
}
function mpPicture(M) {
  var Z = M.Z,
    svg = (M.svg = svgEl('svg', {
      class: 'mp',
      width: Z.w,
      height: Z.h,
      viewBox: '0 0 ' + Z.w + ' ' + Z.h,
      role: 'group',
      'aria-label': 'Map with ' + nOf(M.spots.length, 'note', 'notes'),
    }));
  M.land = svgEl('g', { 'aria-hidden': 'true' });
  /* land that crosses the date line is drawn at both edges, and cut there */
  var cut = svgEl('clipPath', { id: 'mpCut' });
  cut.append(svgEl('rect', { x: 0, y: 0, width: 3600, height: 1800 }));
  M.land.append(
    cut,
    svgEl('path', { d: MP_LAND, class: 'mp-land', 'clip-path': 'url(#mpCut)' }),
    svgEl('path', { d: MP_LINES, class: 'mp-line' }),
  );
  M.words = svgEl('g', { 'aria-hidden': 'true' });
  M.marks = svgEl('g', {});
  svg.append(M.land, M.words, M.marks);
  mpDraw(M);
  mpPan(M);
  var frame = plFrame('Map', svg);
  if (S.pvFocus === 'map') mpRefocus(frame);
  frame.addEventListener('focus', function () {
    S.pvFocus = 'map';
  });
  /* leaving it on purpose is not a redraw: then it is not given back */
  frame.addEventListener('blur', function () {
    setTimeout(function () {
      if (frame.isConnected && document.activeElement !== frame && S.pvFocus === 'map') S.pvFocus = '';
    }, 0);
  });
  frame.addEventListener('keydown', function (e) {
    var m = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key],
      z = { '+': 1.5, '=': 1.5, '-': 1 / 1.5 }[e.key];
    if (e.target !== frame || (!m && !z) || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (z) return mpGo(M, mpZoom(M.box, Z, z));
    mpGo(M, mpFit({ k: M.box.k, x: M.box.x + (m[0] * 60) / M.box.k, y: M.box.y + (m[1] * 60) / M.box.k }, Z));
  });
  return frame;
}
function mpButtons(M) {
  var b = function (sign, label, fn) {
    var e = btn(sign, function () {
      mpGo(M, fn());
    });
    if (label) ((e.title = label), e.setAttribute('aria-label', label));
    return e;
  };
  return h(
    'div',
    { class: 'row tl-ctl' },
    b('\u2212', 'Further out', function () {
      return mpZoom(M.box, M.Z, 1 / 1.5);
    }),
    b('+', 'Closer', function () {
      return mpZoom(M.box, M.Z, 1.5);
    }),
    b('Fit to notes', '', function () {
      return mpNear(M.spots, M.Z);
    }),
    b('World', '', function () {
      return mpWorld(M.Z);
    }),
  );
}
/* the notes that share the mark that was pressed */
function mpHere(M) {
  var p =
    M.open &&
    mpPiles(M).find(function (q) {
      return q.of[0].r.ref.id === M.open && q.of.length > 1;
    });
  return !p
    ? null
    : h(
        'div',
        { class: 'mp-here' },
        h('h3', { text: p.of.length + ' notes here' }),
        h(
          'ul',
          { class: 'pl-list' },
          p.of.map(function (s) {
            return h(
              'li',
              null,
              btn(s.r.title + ', ' + mpSaid(s.r), function () {
                mpForm(s.r);
              }),
            );
          }),
        ),
      );
}
function mpTable(M) {
  return tbl(
    ['Note', 'Country', 'Latitude', 'Longitude'],
    M.spots
      .map(function (s) {
        return s.r;
      })
      .concat(M.wait)
      .map(function (r) {
        var cell = function (k, label, hint, save) {
          var p = propOf(r.rec, MP_KEYS[k]);
          return td(
            prType('mp:' + k + ':' + r.ref.id, label + ': ' + r.title, p ? String(p.v) : '', hint, function (v) {
              try {
                save(v);
              } catch (e) {
                handleErr(e);
                render();
              }
            }),
          );
        };
        var deg = function (k, most, label) {
          return cell(k, label, '\u2013', function (v) {
            var n = v === '' ? '' : mpDeg(v, most);
            if (n === null)
              throw new Error('A ' + label.toLowerCase() + ' is a number from -' + most + ' to ' + most + '.');
            var one = {};
            one[k] = n;
            var p = propOf(r.rec, MP_KEYS[k]);
            plSet([{ row: r, role: k, src: p ? p.src : 'p:' + MP_KEYS[k][0], value: n }], wfTitle(r) + ': ' + label.toLowerCase() + ' saved'); // prettier-ignore
          });
        };
        return h(
          'tr',
          { 'data-id': r.ref.id },
          td(r.title),
          cell('place', 'Country', 'Type a country', function (v) {
            mpSetPlace(r, v);
          }),
          deg('lat', 90, 'Latitude'),
          deg('lon', 180, 'Longitude'),
        );
      }),
  );
}
regProcess('worldmap', {
  label: 'Map',
  group: 'Compare and decide',
  about: 'Where in the world each note is',
  words: 'map world country countries place places where geography jurisdiction latitude longitude',
  lack: 'Drag notes onto the map',
  path: 'M9 4L3 6v14l6-2l6 2l6-2V4l-6 2zM9 4v14M15 6v14',
  fit: function (rows) {
    return prHas(rows, mpAt);
  },
  sketch: function (D) {
    return [
      s('path', { d: MP_LAND, class: 'vp-c', transform: 'translate(4 12) scale(.0422)' }),
      vpList(D.rows.map(mpAt).filter(Boolean), 40, function (a) {
        return s('circle', { cx: 4 + (a.lon + 180) * 0.422, cy: 12 + (90 - a.lat) * 0.422, r: 4, class: 'vp-d' });
      }),
    ];
  },
  render: function (scope) {
    var M = mpRead(scope);
    M.open = MP.open[M.key];
    return sec(
      'Map',
      h('p', {
        class: 'sowhat',
        text: M.spots.length
          ? nOf(M.spots.length, 'note', 'notes') +
            ' on the map' +
            (M.wait.length ? ', ' + M.wait.length + ' with no place yet.' : '.')
          : 'No places yet. Drag a note onto the map, or type its country.',
      }),
      h('p', {
        class: 'small mute',
        text: 'Links are not shown here. The outline is simplified from Natural Earth, and takes no side on any border.',
      }),
      mpButtons(M),
      plSide(
        h('div', null, mpPicture(M), mpHere(M)),
        plWait(
          Object.assign(
            {
              key: 'mp:' + M.key,
              title: 'No place yet',
              hint: 'Drag one onto the map, or press it to type where it is.',
              rows: M.wait,
              always: true,
              scope: scope,
              does: 'Type where it is.',
              open: mpForm,
            },
            Object.assign(mpDrag(M), { touch: false }),
          ),
        ),
      ),
      M.rows.length ? mpTable(M) : null,
    );
  },
});
