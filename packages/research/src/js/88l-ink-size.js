/* The size of the pen, the highlighter and the eraser (spec/14). Each keeps its own, on this device. */
var INK_SIZES = {
  pen: { name: 'Pen size', all: [1.5, 3, 6, 12], at: 3 },
  hl: { name: 'Highlighter size', all: [8, 14, 24, 36], at: 14 },
  eraser: { name: 'Eraser size', all: [6, 16, 32, 64], at: 16 },
};
var INK_SIZE_NAMES = ['Fine', 'Medium', 'Thick', 'Extra'];
function inkSize(tool) {
  var k = INK_SIZES[tool],
    v = 0;
  try {
    v = +localStorage.getItem('rb.size.' + tool);
  } catch (e) {}
  return k.all.indexOf(v) >= 0 ? v : k.at;
}
function inkSizeSet(tool, v) {
  try {
    localStorage.setItem('rb.size.' + tool, String(v));
  } catch (e) {}
  drawTool(tool);
}
/* a dot that grows with the stroke; the eraser's is a ring, as it leaves nothing */
function inkDot(tool, v, max) {
  var px = Math.max(3, Math.min(max, v * ({ eraser: 0.62, pen: 1.8 }[tool] || 1))) + 'px',
    dot = h('i', { class: tool === 'eraser' ? 'tk-ring' : null });
  dot.style.width = dot.style.height = px;
  return h('span', { class: 'tk-dot', 'aria-hidden': 'true' }, dot);
}
function inkSizeName(tool) {
  return INK_SIZE_NAMES[INK_SIZES[tool].all.indexOf(inkSize(tool))];
}
/* the button in the draw bar: it shows the size in hand */
function inkSizeBtn() {
  var t = DRAW.tool,
    b = ibtn({
      label:
        t === 'pen'
          ? 'Pen style and size: ' + inkTipName(inkTipNow()).toLowerCase() + ', ' + inkSizeName(t).toLowerCase()
          : INK_SIZES[t].name + ': ' + inkSizeName(t).toLowerCase(),
      id: 'tkInkSize',
      cls: 'tk-sizebtn',
      onclick: function () {
        inkSizes(this);
      },
    });
  b.prepend(t === 'pen' && inkTipNow() !== 'pen' ? inkSample(inkTipNow()) : inkDot(t, inkSize(t), 20));
  b.querySelector('.tk-lab').textContent = 'Size';
  return b;
}
/* four sizes beside the button; one press sets the size and puts them away */
function inkSizes(btn) {
  var t = DRAW.tool,
    old = document.getElementById('tkSizes'),
    r = btn.getBoundingClientRect();
  if (old) old.remove();
  var box = h(
    'div',
    {
      id: 'tkSizes',
      popover: 'auto',
      role: 'group',
      'aria-label': t === 'pen' ? 'Pen style and size' : INK_SIZES[t].name,
    },
    t === 'pen' ? inkTips() : null,
    INK_SIZES[t].all.map(function (v, i) {
      return h(
        'button',
        {
          type: 'button',
          'aria-pressed': v === inkSize(t) ? 'true' : 'false',
          onclick: function () {
            box.hidePopover();
            box.remove();
            inkSizeSet(t, v);
          },
        },
        inkDot(t, v, 40),
        INK_SIZE_NAMES[i],
      );
    }),
  );
  document.body.append(box);
  box.showPopover();
  var w = box.offsetWidth,
    top = r.top - box.offsetHeight - 12;
  box.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  box.style.top = (top >= 8 ? top : r.bottom + 12) + 'px';
  box.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
}
