/* ---------- pictures ---------- */
function loopSvg(c) {
  var boxes = [
    ['Open questions', c ? c.open + ' of ' + CAP : 'the queue', 'todo'],
    ['Search', 'up to 4 at once', 'neu'],
    ['Finding', c ? c.found + ' not confirmed' : 'not checked', 'todo'],
    ['You confirm', c ? c.off + ' official' : "at the owner's source", 'ok'],
    ['New questions', 'join the queue', 'todo'],
  ];
  var arrows = ['asks', 'returns', 'you check', 'raises'];
  var nodes = [];
  boxes.forEach(function (b, i) {
    var x = 10 + i * 160;
    nodes.push(
      s(
        'g',
        { class: 'nd ' + b[2] },
        s('rect', { x: x, y: 22, width: 140, height: 70, rx: 10 }),
        s('text', { x: x + 70, y: 52, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 600 }, b[0]),
        s('text', { x: x + 70, y: 72, 'text-anchor': 'middle', 'font-size': 12 }, b[1]),
      ),
    );
  });
  var arr2 = arrows.map(function (a, i) {
    var x1 = 150 + i * 160,
      x2 = 170 + i * 160;
    return s(
      'g',
      null,
      s('path', { class: 'edge', d: 'M' + x1 + ' 57 L' + (x2 - 4) + ' 57', 'marker-end': 'url(#ah)' }),
      s('text', { x: (x1 + x2) / 2, y: 46, 'text-anchor': 'middle', 'font-size': 11 }, a),
    );
  });
  var back = s(
    'g',
    null,
    s('path', { class: 'edge dash', d: 'M720 92 C720 150 80 150 80 92', 'marker-end': 'url(#ah)' }),
    s(
      'text',
      { x: 400, y: 148, 'text-anchor': 'middle', 'font-size': 12 },
      'answers raise new questions; the queue never grows past ' + CAP,
    ),
  );
  return h(
    'div',
    { class: 'svgwrap' },
    s(
      'svg',
      {
        viewBox: '0 0 800 166',
        role: 'img',
        'aria-label': 'Research loop: questions, search, finding, you confirm, new questions',
      },
      s(
        'defs',
        null,
        s(
          'marker',
          {
            id: 'ah',
            viewBox: '0 0 10 10',
            refX: 9,
            refY: 5,
            markerWidth: 7,
            markerHeight: 7,
            orient: 'auto-start-reverse',
          },
          s('path', { class: 'ah', d: 'M0 0 L10 5 L0 10 z' }),
        ),
      ),
      nodes,
      arr2,
      back,
    ),
  );
}
function statusBar(st) {
  function seg(c, n, l) {
    return n ? h('div', { class: c, style: 'flex:' + n + ' 1 0', text: l + ' ' + n }) : null;
  }
  return h(
    'div',
    { class: 'bar', role: 'img', 'aria-label': countLine() },
    st.y
      ? [seg('ok', st.off, 'Official'), seg('link', st.lk, 'My link'), seg('todo', st.nc, 'Not checked')]
      : h('div', { text: 'No items yet' }),
  );
}
function legend() {
  return h(
    'div',
    { class: 'legend' },
    h('span', null, h('i', { class: 'ok' }), 'Official'),
    h('span', null, h('i', { class: 'link' }), 'My link (unofficial)'),
    h('span', null, h('i', { class: 'todo' }), 'Not checked or to do'),
    h('span', null, h('i', { class: 'solid' }), 'Official relationship'),
    h('span', null, h('i', { class: 'dash' }), 'My link relationship'),
    h('span', null, '\u2605 key item'),
  );
}
function mapSvg(items, rels) {
  var cols = KINDS.map(function (k) {
    return k[0];
  }).filter(function (k) {
    return items.some(function (i) {
      return i.kind === k;
    });
  });
  var W = 190,
    H = 56,
    GY = 22,
    GX = 150,
    M = 24,
    pos = {};
  cols.forEach(function (k, ci) {
    items
      .filter(function (i) {
        return i.kind === k;
      })
      .forEach(function (it, ri) {
        pos[it.id] = { x: M + ci * (W + GX), y: M + ri * (H + GY), ci: ci };
      });
  });
  var maxRows = Math.max.apply(
    null,
    cols
      .map(function (k) {
        return items.filter(function (i) {
          return i.kind === k;
        }).length;
      })
      .concat([1]),
  );
  var width = Math.max(480, M * 2 + cols.length * W + (cols.length - 1) * GX + 130),
    height = M * 2 + maxRows * H + (maxRows - 1) * GY;
  var edges = [],
    labs = [];
  rels.forEach(function (r) {
    var a = pos[r.from],
      b = pos[r.to];
    if (!a || !b) return;
    var x1,
      y1 = a.y + H / 2,
      x2,
      y2 = b.y + H / 2,
      d,
      lx,
      ly;
    if (a.ci === b.ci) {
      x1 = a.x + W;
      x2 = b.x + W;
      d = 'M' + x1 + ' ' + y1 + ' C' + (x1 + 70) + ' ' + y1 + ' ' + (x2 + 70) + ' ' + y2 + ' ' + x2 + ' ' + y2;
      lx = x1 + 40;
      ly = (y1 + y2) / 2;
      if (a === b) {
        d =
          'M' +
          x1 +
          ' ' +
          y1 +
          ' C' +
          (x1 + 60) +
          ' ' +
          (y1 - 40) +
          ' ' +
          (x1 + 60) +
          ' ' +
          (y1 + 40) +
          ' ' +
          x1 +
          ' ' +
          (y1 + 8);
        ly = y1;
      }
    } else {
      x1 = a.ci < b.ci ? a.x + W : a.x;
      x2 = a.ci < b.ci ? b.x : b.x + W;
      var dx = (x2 - x1) / 2;
      d = 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2;
      lx = (x1 + x2) / 2;
      ly = (y1 + y2) / 2;
    }
    edges.push(s('path', { class: 'edge' + (r.status === 'official' ? '' : ' dash'), d: d, 'marker-end': 'url(#ah)' }));
    var rl = relLabel(r),
      lw = Math.max(34, rl.length * 6.4 + 12);
    labs.push(
      s(
        'g',
        { class: 'elab' },
        s('rect', { x: lx - lw / 2, y: ly - 10, width: lw, height: 20, rx: 5 }),
        s('text', { x: lx, y: ly + 4, 'text-anchor': 'middle' }, rl),
      ),
    );
  });
  var nodes = items.map(function (it) {
    var p = pos[it.id],
      st = { official: 'ok', 'my link': 'link' }[it.status] || 'todo';
    return s(
      'g',
      { class: 'nd ' + st },
      s('rect', { x: p.x, y: p.y, width: W, height: H, rx: 10 }),
      s('text', { x: p.x + 12, y: p.y + 24, 'font-size': 13, 'font-weight': 600 }, trunc(it.name, 24)),
      s(
        'text',
        { class: 'code', x: p.x + 12, y: p.y + 43, 'font-size': 11.5 },
        trunc((it.code || it.kind) + (it.version ? '  ' + ver(it.version) : ''), 28),
      ),
      it.key ? s('text', { x: p.x + W - 18, y: p.y + 22, 'font-size': 14 }, '\u2605') : null,
    );
  });
  return h(
    'div',
    { class: 'svgwrap' },
    s(
      'svg',
      {
        viewBox: '0 0 ' + width + ' ' + height,
        style: 'max-width:' + width + 'px',
        role: 'img',
        'aria-label': 'Relationship map',
      },
      s(
        'defs',
        null,
        s(
          'marker',
          {
            id: 'ah2',
            viewBox: '0 0 10 10',
            refX: 9,
            refY: 5,
            markerWidth: 7,
            markerHeight: 7,
            orient: 'auto-start-reverse',
          },
          s('path', { class: 'ah', d: 'M0 0 L10 5 L0 10 z' }),
        ),
      ),
      edges.map(function (e) {
        e.setAttribute('marker-end', 'url(#ah2)');
        return e;
      }),
      nodes,
      labs,
    ),
  );
}
