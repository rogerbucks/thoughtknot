/* ---------- Graph, the Blocks look (spec/44) ----------
   The same groups, highways and card, with each group's elements as a list. It suits reading and research: names show
   on one line, in order, and many fit on a screen. The look is part of the page's Graph recipe. */
var GR_LINE = 32;

function grBlocks(pid) {
  return viewRecipe('page:' + pid, 'graph').look === 'blocks';
}
/* the switch between the two looks */
function grLooks(v) {
  var on = v.M.blocks;
  return h(
    'div',
    { class: 'gr-seg', role: 'group', 'aria-label': 'Look' },
    [
      ['Graph', false],
      ['Blocks', true],
    ].map(function (o) {
      return h('button', {
        type: 'button',
        class: 'btn small',
        'data-k': 'look:' + o[0],
        'aria-pressed': on === o[1] ? 'true' : 'false',
        text: o[0],
        onclick: guard(function () {
          if (on === o[1]) return;
          return Promise.resolve(setViewRecipe('page:' + v.pg.id, 'graph', { look: o[1] ? 'blocks' : 'graph' })).then(
            render,
          );
        }),
      });
    }),
  );
}
/* one line per element, best-linked first. A group with many elements takes the full width, in columns. */
function grLines(ids, w, W, one, wide) {
  var many = !one && (wide || ids.length > GR.big),
    gw = many ? W - 40 : w,
    cols = many ? Math.max(1, Math.floor(gw / 300)) : 1,
    rows = Math.ceil(ids.length / cols);
  return {
    dots: ids.map(function (id, i) {
      return {
        id: id,
        x: -gw / 2 + 26 + (Math.floor(i / Math.max(1, rows)) * (gw - 16)) / cols,
        y: (i % Math.max(1, rows)) * GR_LINE - 6,
      };
    }),
    h: rows ? rows * GR_LINE + 70 : 62,
    w: gw,
    line: (gw - 16) / cols,
  };
}
/* an element as a line: its dot, then its name */
function grLine(g, p, w, t) {
  g.append(
    s('rect', { class: 'gr-hit gr-line', x: p[0] - 16, y: p[1] - 15, width: w - 4, height: 30, rx: 8 }),
    s('circle', { cx: p[0], cy: p[1], r: 5.5 }),
    s('text', { class: 'gr-lb', x: p[0] + 16, y: p[1] + 5 }, t),
  );
  return g;
}
