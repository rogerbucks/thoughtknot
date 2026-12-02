// The page the motion-budget bench runs in a headless browser (ES§77, motion_budget; scripts/motion-budget.mjs bundles
// it). It builds a drawing of a given size for each painter, plays one representative move of it frame by frame, and
// times each frame. It changes no painter: each move calls the painter's own code, or does what its caller does.
//
// A frame is timed three ways, and the bench reads them (scripts/motion-budget.mjs):
// - make: the milliseconds the script, and for the SVG moves the forced style and layout, took to make the frame.
// - work: make, plus the wait for the graphics chip to finish the frame, for the painters that draw on it.
// - gap: the time from this frame's start to the next frame's, as the browser's own clock gave it.
import { easeGlide, offsetAt } from '../../packages/core/src/layout-glide.ts';
import { DrawingMarks } from '../../packages/core/src/display/graph-view/focus-marks.ts';
import { untangledMarks } from '../../packages/core/src/render/render-untangle.ts';
import { paintCanvas } from '../../packages/core/src/render/paint-canvas.ts';
import { overviewOf } from '../../packages/core/src/overview.ts';
import { orbitFit, spaceMatrix, spaceOf } from '../../packages/core/src/space-view.ts';
import { PALETTES } from '../../packages/core/src/palette.ts';
import { canvasPainter, paintsOf, pickPainter } from '../../packages/core/src/display/graph-view/mark-painter.ts';
import { webgl2Painter } from '../../packages/core/src/display/graph-view/gl-painter.ts';
import { webgpuPainter } from '../../packages/core/src/display/graph-view/gpu-painter.ts';
import { webgl2SpacePainter } from '../../packages/core/src/display/graph-view/space-painter.ts';
import { webgpuSpacePainter } from '../../packages/core/src/display/graph-view/space-gpu-painter.ts';
import { canvasSpacePainter } from '../../packages/core/src/display/graph-view/space-canvas-painter.ts';
import { installDomHelpers } from '../../packages/core/src/display/dom-helpers.ts';
import { installHost } from '../../packages/core/src/display/host.ts';

installDomHelpers(window);
installHost({ icon() {}, isPhone: () => false, notice() {}, menu() {} });

/** The frames a move is played for, after a few that are not counted. */
const FRAMES = 90;
const WARM = 10;
const W = 1200;
const H = 800;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** A small deterministic random, so every run builds the same drawing. */
function seeded(seed = 7) {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** The next animation frame's time, as the browser gives it. */
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));

/**
 * Plays `step(i)` for each of the frames, one in each animation frame, and times it. `after` is awaited once a step has
 * made its frame, for a painter that must wait for the graphics chip. Gives each frame's make, work and gap.
 */
async function play(step, after = null) {
  const out = { make: [], work: [], gap: [] };
  let last = await nextFrame();
  for (let i = 0; i < FRAMES + WARM; i++) {
    const start = performance.now();
    step(i);
    const made = performance.now();
    if (after) await after();
    const done = performance.now();
    const at = await nextFrame();
    if (i >= WARM) {
      out.make.push(made - start);
      out.work.push(done - start);
      out.gap.push(at - last);
    }
    last = at;
  }
  return out;
}

/** The gap between frames of an idle page, taken as the browser's refresh interval. */
window.idleGap = async () => (await play(() => {})).gap;

/** What this browser paints with: the graphics renderer it reports, and whether WebGPU gave an adapter. */
window.deviceInfo = async () => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const adapter = (await navigator.gpu?.requestAdapter?.().catch(() => null)) ?? null;
  const info = adapter?.info ?? (await adapter?.requestAdapterInfo?.().catch(() => null)) ?? {};
  return {
    webgl2: gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'webgl2') : null,
    webgpu: adapter ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'adapter' : null,
    devicePixelRatio: window.devicePixelRatio,
    userAgent: navigator.userAgent,
  };
};

// ── the SVG painter and focus marks
let drawingNow = null;
/** A drawing of `count` things in a grid and about 1.5 links each, in the SVG the card holds. */
function drawing(count) {
  drawingNow?.remove();
  const rnd = seeded();
  const holder = document.body.appendChild(document.createElement('div'));
  holder.className = 'thoughtknot-svg';
  holder.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:hidden`;
  const columns = Math.ceil(Math.sqrt(count * 1.5));
  const cell = [W / columns, H / Math.ceil(count / columns)];
  const parts = [];
  for (let i = 0; i < count; i++) {
    const x = (i % columns) * cell[0] + 2,
      y = Math.floor(i / columns) * cell[1] + 2,
      w = cell[0] * 0.8,
      h = cell[1] * 0.6;
    parts.push(
      `<g class="node" id="node${i + 1}" data-key="t${i}"><title>t${i}</title><polygon fill="rgb(200, 240, 200)" stroke="rgb(0, 100, 0)" points="${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}"/><text x="${x + w / 2}" y="${y + h / 2}" font-size="9" fill="rgb(10, 10, 10)">Thing ${i}</text></g>`,
    );
  }
  const links = Math.floor(count * 1.5);
  for (let n = 0; n < links; n++) {
    const a = Math.floor(rnd() * count),
      b = Math.floor(rnd() * count);
    const [ax, ay] = [(a % columns) * cell[0] + cell[0] * 0.4, Math.floor(a / columns) * cell[1] + cell[1] * 0.6];
    const [bx, by] = [(b % columns) * cell[0] + cell[0] * 0.4, Math.floor(b / columns) * cell[1] + 2];
    parts.push(
      `<g class="edge" id="edge${n + 1}" data-link="${n}"><title>t${a}-&gt;t${b}</title><path fill="none" stroke="rgb(90, 90, 90)" d="M${ax},${ay} C${ax},${(ay + by) / 2} ${bx},${(ay + by) / 2} ${bx},${by}"/><polygon points="${bx - 2},${by - 4} ${bx},${by} ${bx + 2},${by - 4}"/></g>`,
    );
  }
  holder.innerHTML = `<svg xmlns="${SVG_NS}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><g class="graph">${parts.join('')}</g></svg>`;
  drawingNow = holder;
  return { svg: holder.querySelector('svg'), links };
}

/** The layout glide: each box eases from its old spot to its new one while links fade in (layout-glide-svg.ts). */
window.svgGlide = async (count) => {
  const rnd = seeded(11);
  const { svg } = drawing(count);
  const boxes = Array.from(svg.querySelectorAll('g.node[data-key]'));
  const faded = Array.from(svg.querySelectorAll('g.edge, g.cluster'));
  const moving = boxes.map((g) => ({ g, d: [(rnd() - 0.5) * 300, (rnd() - 0.5) * 200] }));
  // the glide's own put(t), as layout-glide-svg.ts runs it each frame
  const step = (i) => {
    const t = (i % FRAMES) / FRAMES;
    for (const { g, d } of moving) {
      const [dx, dy] = offsetAt(d, t);
      g.setAttribute('transform', `translate(${dx} ${dy})`);
    }
    const shown = String(Math.max(0, easeGlide(2 * t - 1)));
    for (const g of faded) g.setCssStyles({ opacity: shown });
    void svg.getBoundingClientRect(); // style and layout made inside the frame's make
  };
  return play(step);
};

/** The focus: a different third of the things is brought forward each frame, the rest fading (focus-marks.ts). */
window.focusMarks = async (count) => {
  const { svg, links } = drawing(count);
  const marks = new DrawingMarks(svg);
  const sets = [0, 1, 2].map((s) => ({
    things: new Set(Array.from({ length: count }, (_, i) => (i % 3 === s ? `t${i}` : null)).filter(Boolean)),
    edges: new Set(Array.from({ length: links }, (_, i) => (i % 3 === s ? i : null)).filter((x) => x !== null)),
  }));
  const none = { things: new Set(), edges: new Set() };
  const step = (i) => {
    marks.all({ kept: sets[i % 3], hidden: none, hot: null });
    void svg.getBoundingClientRect();
  };
  return play(step);
};

// ── the new rendering untangle
window.untangle = async (count) => {
  document.body.querySelectorAll('canvas.bench').forEach((c) => c.remove());
  const rnd = seeded(5);
  const groups = Math.max(1, Math.round(count / 20));
  const nodes = new Map(),
    marks = [],
    roots = [];
  for (let g = 0; g < groups; g++) {
    const items = Array.from({ length: Math.min(20, count - g * 20) }, (_, k) => `i${g}_${k}`);
    nodes.set(`g${g}`, { key: `g${g}`, name: `g${g}`, depth: 0, children: items, items });
    roots.push(`g${g}`);
    const [gx, gy] = [rnd() * W, rnd() * H];
    marks.push({ kind: 'cloud', key: `g${g}`, x: gx, y: gy, r: 30, fill: '#8899cc', alpha: 0.8, pick: true });
    marks.push({
      kind: 'label',
      key: `g${g}`,
      text: `Group ${g}`,
      x: gx - 20,
      y: gy - 6,
      w: 40,
      h: 12,
      px: 11,
      fill: '',
      ink: '#222',
      alpha: 1,
    });
    items.forEach((key, k) => {
      nodes.set(key, { key, name: key, depth: 1, children: [], items: [key], parent: `g${g}` });
      const [x, y] = [gx + Math.cos(k) * 22, gy + Math.sin(k) * 22];
      marks.push({ kind: 'dot', key, x, y, r: 3, fill: '#446', alpha: 1, pick: true });
      marks.push({
        kind: 'label',
        key,
        text: key,
        x: x + 4,
        y: y - 5,
        w: 30,
        h: 10,
        px: 9,
        fill: '',
        ink: '#222',
        alpha: 1,
      });
    });
    if (g)
      marks.push({
        kind: 'road',
        a: `g${g - 1}`,
        b: `g${g}`,
        from: [gx - 40, gy],
        to: [gx, gy],
        forward: 1,
        back: 0,
        width: 1,
        fill: '#99a',
        count: '',
        ink: '#222',
        chip: '#fff',
        alpha: 0.6,
      });
  }
  const scene = { depths: ['Group', 'Item'], nodes, roots, named: roots, roads: [[], []] };
  const canvas = Object.assign(document.body.appendChild(document.createElement('canvas')), { className: 'bench' });
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const items = [...nodes.keys()].filter((k) => nodes.get(k).depth === 1);
  const kept = [0, 1, 2].map((s) => new Set(items.filter((_, i) => i % 3 === s)));
  return play((i) => {
    const out = untangledMarks(marks, scene, { kept: kept[i % 3], hidden: new Set() }, PALETTES.light);
    paintCanvas(ctx, out, W, H);
  });
};

// ── the 2D painters: a pan of boxes and links ──

/** `count` boxes in a grid and about as many links, as the marks the mark painters are given. */
function flatMarks(count) {
  const rnd = seeded(3);
  const columns = Math.ceil(Math.sqrt(count));
  const marks = [];
  for (let i = 0; i < count; i++)
    marks.push({
      id: `t${i}`,
      kind: 'box',
      style: `kind.${i % 4}`,
      of: `k${i}`,
      x: (i % columns) * 40,
      y: Math.floor(i / columns) * 24,
      width: 32,
      height: 16,
    });
  for (let i = 0; i < count; i++) {
    const j = Math.floor(rnd() * count);
    marks.push({
      id: `e${i}`,
      kind: 'link',
      style: 'link',
      from: `k${i}`,
      to: `k${j}`,
      points: [
        [(i % columns) * 40 + 16, Math.floor(i / columns) * 24 + 8],
        [(j % columns) * 40 + 16, Math.floor(j / columns) * 24 + 8],
      ],
    });
  }
  return marks;
}
const MAKERS = {
  webgpu: webgpuPainter,
  webgl2: webgl2Painter,
  canvas: (c) => canvasPainter(c),
};
const SPACE_MAKERS = {
  webgpu: webgpuSpacePainter,
  webgl2: webgl2SpacePainter,
  canvas: canvasSpacePainter,
};
/** A fresh canvas of the page's size. */
function freshCanvas() {
  document.body.querySelectorAll('canvas.bench').forEach((c) => c.remove());
  const canvas = Object.assign(document.body.appendChild(document.createElement('canvas')), { className: 'bench' });
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`;
  return canvas;
}

/** A pan: the camera moves a little each frame, and every mark is given to the painter again. */
window.markPainter = async (kind, count) => {
  const canvas = freshCanvas();
  const painter = await pickPainter(canvas, [MAKERS[kind]]);
  if (!painter || painter.kind !== kind)
    return { unavailable: `${kind} gave ${painter ? painter.kind : 'no painter'}` };
  painter.resize(W, H, window.devicePixelRatio || 1);
  const marks = flatMarks(count),
    paints = paintsOf(PALETTES.light);
  const out = await play(
    (i) => painter.paint(marks, { x: (i % FRAMES) * 6, y: (i % FRAMES) * 3, scale: 1 }, paints),
    () => painter.painted(),
  );
  painter.destroy();
  return out;
};

// ── the 3D painters: a turn round a city
/** A city of `count` groups as blocks, from an overview of them (the 3D view's own input). */
function city(count) {
  const groups = Array.from({ length: count }, (_, i) => ({
    id: `group:g${i}`,
    label: `Group ${i}`,
    by: 'links',
    keys: Array.from({ length: 50 + ((i * 37) % 450) }, (_, k) => `g${i}_${k}`),
  }));
  const between = groups.slice(1).map((_, i) => ({ from: i, to: i + 1, links: 3 }));
  const laid = overviewOf({ by: 'links', groups, between });
  return spaceOf(laid.marks, { by: 'size', sizes: new Map(groups.map((g) => [g.id, g.keys.length])) });
}

/** A turn: the camera goes a little further round the city each frame. */
window.spacePainter = async (kind, count) => {
  const canvas = freshCanvas();
  const painter = await pickPainter(canvas, [SPACE_MAKERS[kind]]);
  if (!painter || painter.kind !== kind)
    return { unavailable: `${kind} gave ${painter ? painter.kind : 'no painter'}` };
  painter.resize(W, H, window.devicePixelRatio || 1);
  const space = city(count),
    orbit = orbitFit(space, W / H),
    paints = paintsOf(PALETTES.light);
  const out = await play(
    (i) =>
      painter.paint(
        space,
        spaceMatrix({ ...orbit, turn: orbit.turn + (i % FRAMES) * 0.02 }, W / H, orbit.distance),
        paints,
      ),
    () => painter.painted(),
  );
  painter.destroy();
  return { ...out, blocks: space.blocks?.length ?? null };
};
