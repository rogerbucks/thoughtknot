/* Canvas, shapes (spec/40). A shape is a note with one more field, shape. So it holds text, links, tags and comments,
   and shows in search and in every view that shows notes. Only its drawing and its size differ. */
/* id: [name, usual width, usual height, the part of the width and of the height its text may fill, icon] */
var SHAPES = {
  rect: ['Rectangle', 160, 90, 0.9, 0.84, 'M4 6h16v12H4z'],
  round: ['Rounded', 160, 70, 0.8, 0.8, 'M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z'],
  ellipse: ['Ellipse', 160, 100, 0.7, 0.7, 'M12 6c5 0 9 2.700 9 6s-4 6-9 6s-9-2.700-9-6s4-6 9-6z'],
  diamond: ['Diamond', 170, 120, 0.55, 0.5, 'M12 3l9 9l-9 9l-9-9z'],
  triangle: ['Triangle', 170, 130, 0.5, 0.45, 'M12 4l9 16H3z'],
  hexagon: ['Hexagon', 170, 100, 0.72, 0.8, 'M7 5h10l4 7l-4 7H7l-4-7z'],
  slant: ['Slanted', 170, 90, 0.7, 0.84, 'M8 6h13l-5 12H3z'],
  drum: ['Drum', 140, 110, 0.88, 0.6, 'M4 7c0-4 16-4 16 0v10c0 4-16 4-16 0zM4 7c0 4 16 4 16 0'],
};
function shapeOf(n) {
  return n && n.type === 'note' && Object.prototype.hasOwnProperty.call(SHAPES, n.shape) ? n.shape : '';
}
/* what stands for a note without words in a list */
function noWords(n) {
  var k = shapeOf(n);
  return k ? '(' + SHAPES[k][0].toLowerCase() + ', no words)' : '(empty note)';
}
/* the outline of a shape that fills w by hh */
function shapePath(k, w, hh) {
  var r = Math.min(hh, w) / 2,
    a = Math.min(w * 0.18, hh * 0.45),
    c = Math.min(14, hh * 0.14),
    xy = function (l) {
      return 'M' + l.join(' L') + ' Z';
    };
  if (k === 'round')
    return `M${r} 0 H${w - r} A${r} ${r} 0 0 1 ${w - r} ${hh} H${r} A${r} ${r} 0 0 1 ${r} 0 Z`.replace(
      hh > w ? /^.*$/ : /^$/,
      `M0 ${r} A${r} ${r} 0 0 1 ${w} ${r} V${hh - r} A${r} ${r} 0 0 1 0 ${hh - r} Z`,
    );
  if (k === 'ellipse')
    return `M0 ${hh / 2} A${w / 2} ${hh / 2} 0 0 1 ${w} ${hh / 2} A${w / 2} ${hh / 2} 0 0 1 0 ${hh / 2} Z`;
  if (k === 'diamond') return xy([`${w / 2} 0`, `${w} ${hh / 2}`, `${w / 2} ${hh}`, `0 ${hh / 2}`]);
  if (k === 'triangle') return xy([`${w / 2} 0`, `${w} ${hh}`, `0 ${hh}`]);
  if (k === 'hexagon')
    return xy([`${a} 0`, `${w - a} 0`, `${w} ${hh / 2}`, `${w - a} ${hh}`, `${a} ${hh}`, `0 ${hh / 2}`]);
  if (k === 'slant') return xy([`${a} 0`, `${w} 0`, `${w - a} ${hh}`, `0 ${hh}`]);
  if (k === 'drum')
    return (
      `M0 ${c} A${w / 2} ${c} 0 0 1 ${w} ${c} V${hh - c} A${w / 2} ${c} 0 0 1 0 ${hh - c} Z ` +
      `M0 ${c} A${w / 2} ${c} 0 0 0 ${w} ${c}`
    );
  return xy(['0 0', `${w} 0`, `${w} ${hh}`, `0 ${hh}`]);
}
/* how far in from its box the side of a shape is, at the middle of its height: links end there */
function shapeInset(o, w, hh) {
  var k = shapeOf(o);
  return k === 'triangle' ? w / 4 : k === 'slant' ? Math.min(w * 0.18, hh * 0.45) / 2 : 0;
}
function shapeLines(n, w) {
  return n.text ? wrapPx(n.text, w * SHAPES[shapeOf(n)][3], 13) : [];
}
/* a shape is as big as it was made, and grows when its text needs more room */
function shapeH(n) {
  var t = SHAPES[shapeOf(n)],
    most = 12;
  return Math.max(MINH.note, n.h || t[2], Math.ceil((Math.min(most, shapeLines(n, noteWordsW(n)).length) * 17 + 8) / t[4]));
}
/* what a shape says about where it came from: only what a reader must know */
function shapeMark(n) {
  return [n.by === 'claude' ? 'Claude' : '', n.copyOf ? 'copy, not checked' : ''].filter(Boolean).join(' \u00b7 ');
}
function shapeG(b, cls) {
  var n = b.o,
    k = shapeOf(n),
    mark = shapeMark(n),
    all = shapeLines(n, b.w),
    room = Math.max(1, Math.floor((b.h * SHAPES[k][4]) / 17) - (mark ? 1 : 0)),
    L = all.length ? cutLines(all, room) : [],
    mid = k === 'triangle' ? b.h * 0.66 : k === 'drum' ? b.h * 0.56 : b.h / 2,
    top = mid - ((L.length + (mark ? 1 : 0)) * 17) / 2 + 13;
  return s(
    'g',
    {
      class: 'note shape drag ' + (n.by === 'claude' ? 'cl' : 'me') + cls,
      'data-id': n.id,
      'data-shape': k,
      transform: 'translate(' + b.x + ' ' + b.y + ')',
    },
    s('rect', { x: 0, y: 0, width: b.w, height: b.h, rx: 6 }),
    s('path', { class: 'shp', d: shapePath(k, b.w, b.h) }),
    mark
      ? s(
          'text',
          { class: 'code', x: b.w / 2, y: top, 'font-size': 10.5, 'text-anchor': 'middle' },
          truncPx(mark, b.w * SHAPES[k][3], 10.5),
        )
      : null,
    L.map(function (l, i) {
      return s('text', { x: b.w / 2, y: top + (i + (mark ? 1 : 0)) * 17, 'font-size': 13, 'text-anchor': 'middle' }, l);
    }),
    s('title', null, SHAPES[k][0] + (n.text ? ': ' + trunc(n.text, 200) : '')),
    cmBadge(n.id, b.w),
    edgeHandles(b.w, b.h, 'note'),
  );
}
(function () {
  /* a shape being resized follows its box */
  var place = placeHandles;
  placeHandles = function (g, w, hh) {
    place.apply(this, arguments);
    var p = g.querySelector(':scope>.shp');
    if (p) p.setAttribute('d', shapePath(g.getAttribute('data-shape'), w, hh));
  };
  var title = uiTitleOf;
  uiTitleOf = function (b) {
    var k = b && b.kind === 'note' && !String(b.o.text || '').trim() && shapeOf(b.o);
    return k ? SHAPES[k][0] : title.apply(this, arguments);
  };
})();
/* only a known shape, or none, is ever saved, and only on a note. A change holds just the fields that change. */
gw.schema('boardels', function (o) {
  if (o.shape && !((o.type || 'note') === 'note' && shapeOf({ type: 'note', shape: o.shape })))
    throw IntegrityError('this is not a shape ThoughtKnot knows');
});
