/* ---------- spatial container: positions from rules, pins, reorient, zoom ---------- */
var SPF = {
  none: 'Nothing (one band)',
  kind: 'Kind',
  status: 'Trust status',
  key: 'Key or not',
  links: 'Number of relationships',
  asOf: 'As of date',
  createdAt: 'Date added',
};
var SPCAT = {
  kind: function () {
    return KINDS.map(function (k) {
      return k[0];
    });
  },
  status: function () {
    return ['not checked', 'my link', 'official'];
  },
  key: function () {
    return ['other', 'key'];
  },
  none: function () {
    return [''];
  },
};
function spVal(i, f) {
  if (f === 'kind') return i.kind;
  if (f === 'status') return i.status || 'not checked';
  if (f === 'key') return i.key ? 'key' : 'other';
  if (f === 'none') return '';
  if (f === 'links')
    return R.filter(function (r) {
      return r.from === i.id || r.to === i.id;
    }).length;
  var d = f === 'asOf' ? Date.parse(i.asOf || '') : i.createdAt || 0;
  return isNaN(d) ? null : d;
}
function spNorm(its, f) {
  var out = {};
  if (SPCAT[f]) {
    var cats = SPCAT[f]();
    its.forEach(function (i) {
      var k = cats.indexOf(spVal(i, f));
      out[i.id] = k < 0 ? null : (k + 0.5) / cats.length;
    });
    return {
      pos: out,
      ticks: cats.map(function (c, k) {
        return { at: (k + 0.5) / cats.length, label: f === 'none' ? '' : c || 'none' };
      }),
      cat: true,
    };
  }
  var vs = its
      .map(function (i) {
        return spVal(i, f);
      })
      .filter(function (v) {
        return v != null;
      }),
    lo = Math.min.apply(null, vs),
    hi = Math.max.apply(null, vs);
  if (!vs.length) {
    lo = 0;
    hi = 1;
  }
  if (hi === lo) hi = lo + 1;
  its.forEach(function (i) {
    var v = spVal(i, f);
    out[i.id] = v == null ? null : 0.06 + (0.88 * (v - lo)) / (hi - lo);
  });
  var fmt = function (v) {
    return f === 'links'
      ? String(Math.round(v))
      : new Date(v).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  };
  return {
    pos: out,
    ticks: [0, 0.5, 1].map(function (t) {
      return { at: 0.06 + 0.88 * t, label: vs.length ? fmt(lo + t * (hi - lo)) : '' };
    }),
    cat: false,
  };
}
function spOpts(c) {
  var o = Object.assign({ x: 'kind', y: 'status', swap: false, flipX: false, flipY: false, zoom: 1 }, c.sp || {});
  if (o.swap) {
    var x = o.x;
    o.x = o.y;
    o.y = x;
    o.swap = false;
  }
  return o;
}
function spSet(c, o) {
  var sp = Object.assign(spOpts(c), o);
  return patch('containers', c.id, { sp: sp });
}
function spatialBody(c) {
  var o = spOpts(c),
    its = itemsIn({ cid: c.id, filter: c.filter || {}, view: true }),
    pins = c.pins || {};
  var fx = o.swap ? o.y : o.x,
    fy = o.swap ? o.x : o.y,
    ax = spNorm(its, fx),
    ay = spNorm(its, fy);
  var W = Math.round(Math.max(760, its.length * 60) * o.zoom),
    H = Math.round(Math.max(480, its.length * 30) * o.zoom),
    PL = 110,
    PB = 44,
    BW = 150,
    BH = 40;
  Object.keys(pins).forEach(function (k) {
    var q = pins[k];
    if (
      its.some(function (i) {
        return i.id === k;
      })
    ) {
      W = Math.max(W, Math.round(q.x * o.zoom) + BW + 20);
      H = Math.max(H, Math.round(q.y * o.zoom) + BH + PB + 10);
    }
  });
  var px = function (v) {
      v = o.flipX ? 1 - v : v;
      return PL + v * (W - PL - BW - 10);
    },
    py = function (v) {
      v = o.flipY ? v : 1 - v;
      return 10 + v * (H - PB - BH - 20);
    };
  var svg = s('svg', {
    class: 'board spatial',
    width: W,
    height: H,
    viewBox: '0 0 ' + W + ' ' + H,
    role: 'img',
    'aria-label': 'Spatial view: ' + SPF[fx] + ' across, ' + SPF[fy] + ' up. Drag a box to pin it.',
  });
  var gl = s('g', { class: 'axes' });
  ax.ticks.forEach(function (t) {
    var x = px(t.at) + BW / 2;
    gl.append(
      s('line', { x1: x, y1: 6, x2: x, y2: H - PB, class: 'grid' }),
      s('text', { x: x, y: H - PB + 18, 'text-anchor': 'middle', 'font-size': 11.5 }, trunc(t.label, 22)),
    );
  });
  ay.ticks.forEach(function (t) {
    var y = py(t.at) + BH / 2;
    gl.append(
      s('line', { x1: PL - 6, y1: y, x2: W - 4, y2: y, class: 'grid' }),
      s('text', { x: PL - 10, y: y + 4, 'text-anchor': 'end', 'font-size': 11.5 }, trunc(t.label, 16)),
    );
  });
  gl.append(
    s(
      'text',
      { x: (W + PL) / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 600 },
      SPF[fx] + (o.flipX ? ' (reversed)' : '') + ' \u2192',
    ),
    s(
      'text',
      { x: 8, y: 16, 'font-size': 12, 'font-weight': 600 },
      '\u2191 ' + SPF[fy] + (o.flipY ? ' (reversed)' : ''),
    ),
  );
  svg.append(gl);
  var placed = [],
    ng = s('g'),
    unplaced = [];
  its.forEach(function (i) {
    var pin = pins[i.id],
      x,
      y;
    if (pin) {
      x = pin.x * o.zoom;
      y = pin.y * o.zoom;
    } else {
      if (ax.pos[i.id] == null || ay.pos[i.id] == null) {
        unplaced.push(i);
        return;
      }
      x = px(ax.pos[i.id]);
      y = py(ay.pos[i.id]);
      var n = 0;
      while (
        n < 30 &&
        placed.some(function (b) {
          return Math.abs(b.x - x) < BW + 6 && Math.abs(b.y - y) < BH + 6;
        })
      ) {
        y += (n % 2 ? -1 : 1) * (BH + 8) * Math.ceil((n + 1) / 2);
        n++;
      }
      y = Math.max(4, Math.min(H - PB - BH, y));
    }
    placed.push({ x: x, y: y });
    var st = { official: 'ok', 'my link': 'link' }[i.status] || 'todo';
    var g = s(
      'g',
      {
        class: 'nd drag ' + st + (pin ? ' pinned' : '') + (focusDim(i) ? ' dim' : ''),
        'data-id': i.id,
        transform: 'translate(' + x + ' ' + y + ')',
      },
      s('rect', { x: 0, y: 0, width: BW, height: BH, rx: 9 }),
      s('text', { x: 10, y: 17, 'font-size': 12.5, 'font-weight': 600 }, trunc(i.name, 20)),
      s(
        'text',
        { class: 'code', x: 10, y: 32, 'font-size': 11 },
        (pin ? '\u{1F4CC} pinned  ' : '') + trunc(i.code || i.kind, 16),
      ),
      s('title', null, nameCode(i) + (pin ? ' \u00b7 pinned: you placed it' : ' \u00b7 placed by the rules')),
    );
    g._p = { x: x, y: y, i: i };
    ng.append(g);
  });
  svg.append(ng);
  var drag = null;
  svg.addEventListener('pointerdown', function (e) {
    var g = e.target.closest('.drag');
    if (!g) return;
    var p = svgPt(svg, e);
    drag = {
      g: g,
      dx: p.x - g._p.x,
      dy: p.y - g._p.y,
      moved: false,
      tol: SNAP * svgScale(svg),
      oth: [].slice
        .call(ng.children)
        .filter(function (x) {
          return x !== g;
        })
        .map(function (x) {
          return { x: x._p.x, y: x._p.y, w: BW, h: BH };
        }),
    };
    S.dragging = true;
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var p = svgPt(svg, e);
    var md = dragMode(e),
      res = snapRect(
        { x: p.x - drag.dx, y: p.y - drag.dy, w: BW, h: BH },
        md === 'free' ? [] : drag.oth,
        'all',
        drag.tol,
      );
    drag.x = Math.max(0, res.r.x);
    drag.y = Math.max(0, res.r.y);
    drawGuides(svg, res.guides);
    dragHint(
      e,
      md === 'free' ? 'free' : 'Pin here',
      md === 'free' ? '' : 'snaps to neighbours \u00b7 ' + KEYN.free + ' place exactly',
    );
    if (Math.abs(drag.x - drag.g._p.x) + Math.abs(drag.y - drag.g._p.y) > 3) drag.moved = true;
    drag.g.setAttribute('transform', 'translate(' + drag.x + ' ' + drag.y + ')');
  });
  svg.addEventListener('pointerup', function () {
    if (!drag) return;
    var d = drag;
    drag = null;
    S.dragging = false;
    clearGuides(svg);
    dragHint(null);
    var it = d.g._p.i;
    if (!d.moved) {
      spPinForm(c, it);
      return;
    }
    var np = Object.assign({}, pins);
    np[it.id] = { x: Math.round(d.x / o.zoom), y: Math.round(d.y / o.zoom) };
    patch('containers', c.id, { pins: np })
      .then(function () {
        bev('You pinned "' + it.name + '" by hand in spatial container "' + c.name + '"');
      })
      .catch(handleErr);
  });
  var sel = function (lbl, val, fn) {
    var x = h(
      'select',
      { 'aria-label': lbl },
      Object.keys(SPF).map(function (k) {
        return h('option', { value: k, text: SPF[k], selected: k === val });
      }),
    );
    x.addEventListener('change', function () {
      fn(x.value);
    });
    return h('label', { class: 'small' }, lbl + ' ', x);
  };
  var npins = Object.keys(pins).filter(function (k) {
    return its.some(function (i) {
      return i.id === k;
    });
  }).length;
  return h(
    'div',
    null,
    h(
      'div',
      { class: 'row' },
      sel('Across', o.x, function (v) {
        spSet(c, { x: v }).catch(handleErr);
      }),
      sel('Up', o.y, function (v) {
        spSet(c, { y: v }).catch(handleErr);
      }),
      btn(
        '\u21c4 Swap axes',
        guard(function () {
          return spSet(c, { x: o.y, y: o.x, swap: false });
        }),
      ),
      btn(
        '\u2194 Flip across',
        guard(function () {
          return spSet(c, { flipX: !o.flipX });
        }),
      ),
      btn(
        '\u2195 Flip up',
        guard(function () {
          return spSet(c, { flipY: !o.flipY });
        }),
      ),
      btn(
        '\u2212',
        guard(function () {
          return spSet(c, { zoom: Math.max(0.5, +(o.zoom - 0.25).toFixed(2)) });
        }),
      ),
      h('span', { class: 'small mute', text: Math.round(o.zoom * 100) + '%' }),
      btn(
        '+',
        guard(function () {
          return spSet(c, { zoom: Math.min(2.5, +(o.zoom + 0.25).toFixed(2)) });
        }),
      ),
      npins
        ? btn(
            'Release all pins (' + npins + ')',
            guard(function () {
              return patch('containers', c.id, { pins: {} });
            }),
          )
        : null,
    ),
    h('p', {
      class: 'small mute',
      text: 'Boxes sit where the rules put them. Drag one to pin it by hand (fixed); click it to release the pin (adjustable again).',
    }),
    h('div', { class: 'bstage' }, h('div', { class: 'boardwrap' }, svg)),
    unplaced.length
      ? h('p', {
          class: 'small mute',
          text:
            'Not placed (no value for this axis): ' +
            unplaced
              .map(function (i) {
                return i.name;
              })
              .join(', '),
        })
      : null,
  );
}
function spPinForm(c, it) {
  var pins = c.pins || {},
    pinned = !!pins[it.id];
  modal(
    it.name,
    h(
      'div',
      null,
      h('p', {
        text: pinned
          ? 'You pinned this box by hand, so the rules no longer move it.'
          : 'The rules place this box. Drag it to pin it.',
      }),
      nameCode(it),
      ' ',
      pill(it.status),
      h(
        'div',
        { class: 'frow' },
        pinned
          ? h('button', {
              class: 'btn primary',
              type: 'button',
              onclick: function () {
                dlg.close();
                var np = Object.assign({}, pins);
                delete np[it.id];
                patch('containers', c.id, { pins: np }).catch(handleErr);
              },
              text: 'Release pin',
            })
          : null,
        h('button', {
          class: 'btn',
          type: 'button',
          onclick: function () {
            dlg.close();
          },
          text: 'Close',
        }),
      ),
    ),
  );
}
