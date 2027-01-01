// The pens on the note screen (#3337): the bar with them while drawing, and the panel for how a line looks. The panel is
// the same for the next line and for a drawing that is selected.

import { addLineTo, penOn } from './ink-line.js';
import { WAYS } from './ink-tidy.js';
import { tidy } from './ink-tidy.js';
import { bindMotion } from './note-motion.js';
import { PEN, STRENGTH, canFill, colourOf, paintOf } from './ink-style.js';
import { INK_COLORS } from './note-screen-ink-dots.js';
import { linesOn, pickInk, pickedLines, rowOf, saveEach, whenSaved } from './note-screen-ink-pick.js';
import { barButton, keepFocus, menuHeading, menuRow, mk, panelButton } from './note-screen-menus.js';
import { stopPainting } from './note-theme-painter.js';
import { createPens } from './pen-list.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('pens', {
  'pen-everyday': 'Everyday pen',
  'pen-highlighter': 'Highlighter',
  'pen-chalk': 'Chalk',
  'pen-arrow': 'Arrow',
  'pen-dashed': 'Dashed line',
  'pen-brush': 'Paint brush',
  'pen-flow': 'Flow',
  mine: 'My pen',
  withKey: '{name} ({key})',
  grain: 'Texture',
  'grain-none': 'Smooth',
  'grain-chalk': 'Chalk',
  'grain-pencil': 'Pencil',
  'grain-crayon': 'Crayon',
  dash: 'Line',
  'dash-solid': 'Solid',
  'dash-dash': 'Dashed',
  'dash-dot': 'Dotted',
  tip: 'Tip',
  'tip-round': 'Round',
  'tip-flat': 'Flat',
  'tip-brush': 'Brush',
  end: 'Ends',
  'end-none': 'None',
  'end-end': 'Arrow',
  'end-both': 'Both',
  fill: 'Fill',
  'fill-none': 'No fill',
  'fill-sky': 'Sky',
  'fill-grass': 'Grass',
  'fill-soil': 'Soil',
  'fill-sunny': 'Sunny',
  'fill-rose': 'Rose',
  'fill-lilac': 'Lilac',
  'fill-grey': 'Grey',
  'fill-paper': 'Paper',
  rim: 'Outline',
  'rim-shown': 'Shown',
  'rim-hidden': 'Hidden',
  move: 'Movement',
  'move-still': 'Still',
  'move-flow': 'Flow',
  'move-arrows': 'Arrows',
  'move-wobble': 'Wobble',
  'move-pulse': 'Pulse',
  pace: 'Speed',
  'pace-slow': 'Slow',
  'pace-medium': 'Medium',
  'pace-fast': 'Fast',
  course: 'Direction',
  'course-on': 'As drawn',
  'course-back': 'The other way',
  open: 'A fill shows only in a closed shape. Bring the ends of the line together.',
  joinUp: 'Join up',
  joinUpLong: 'Join up the ends of the line, so that the fill shows',
  way: 'As I draw',
  'way-free': 'Free',
  'way-smooth': 'Smooth',
  'way-shapes': 'Shapes',
  'way-straight': 'Straight',
  'about-free': 'Lines stay just as you draw them.',
  'about-smooth': 'Takes the wobble out of each line.',
  'about-shapes': 'Makes a clear circle, box, triangle or line neat. Writing stays as it is.',
  'about-straight': 'Every line is a straight one.',
  themed: 'Colour that goes with the theme',
  'tone-ink': 'Ink',
  'tone-pink': 'Pink',
  'tone-yellow': 'Yellow',
  'tone-green': 'Green',
  'tone-blue': 'Blue',
  'tone-violet': 'Violet',
  fixed: 'Colour that always stays the same',
  'fixed-yellow': 'Always yellow',
  'fixed-green': 'Always green',
  'fixed-blue': 'Always blue',
  'fixed-pink': 'Always pink',
  'fixed-orange': 'Always orange',
  mix: 'Mix a colour',
  faint: 'This colour is hard to see on this note.',
  mixed: 'Mixed',
  width: 'Width',
  strength: 'Strength',
  name: 'Name of this pen',
  add: 'Keep this as a new pen',
  addShort: 'New pen',
  save: 'Keep the changes to this pen',
  saveShort: 'Save',
  back: 'Put this pen back as it was kept',
  backShort: 'Put back',
  later: 'Move this pen later',
  sooner: 'Move this pen sooner',
  delete: 'Delete this pen. Its lines stay',
  look: 'Change this pen',
  lookShort: 'Pen',
  changed: 'The drawing looks different now.',
  like: 'Make it like {name}',
  likeAny: 'Make it like one of your pens',
  take: 'Draw with this',
  takeHint: 'the next lines look the same',
  style: 'Style of the line',
  styleShort: 'Style',
});
/** The pens that the app starts with are named in the user's language until they are renamed. */
const START = ['everyday', 'highlighter', 'chalk', 'arrow', 'dashed', 'brush', 'flow'];
const nameOf = ({ id, name }) => name || say(START.includes(id) ? `pen-${id}` : 'mine');

const SVG = 'http://www.w3.org/2000/svg';
const WIDTHS = Object.freeze([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20, 28, 40, 60]);
const SETS = Object.freeze(['grain', 'dash', 'tip', 'end']);
/** What a line needs to stand out from what is behind it, as WCAG has it for shapes. */
const SEEN = 3;
const BETWEEN = 80;

/** A short line in a look, for a button. */
function sampleOf(doc, { color, width, pen }, [wide, high] = [44, 28]) {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'tk-pen-sample');
  svg.setAttribute('viewBox', `0 0 ${wide} ${high}`);
  svg.setAttribute('width', String(wide));
  svg.setAttribute('height', String(high));
  svg.setAttribute('aria-hidden', 'true');
  const points = Array.from({ length: 25 }, (_, i) => {
    const part = i / 24;
    return `${(8 + part * (wide - 16)).toFixed(1)},${(high / 2 + Math.sin(part * 6.3) * high * 0.18).toFixed(1)}`;
  });
  addLineTo(svg, { points: points.join(' '), color, width: Math.min(width, high * 0.6), pen });
  return svg;
}

const light = ([r, g, b]) => {
  const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * x + 0.7152 * y + 0.0722 * z + 0.05;
};
const hexOf = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** Whether a colour of its own is hard to see on what the note has behind it now. */
export function isFaint(color, ground) {
  const under = String(ground)
    .match(/[\d.]+/g)
    ?.map(Number);
  if (!under || under.length < 3 || under[3] === 0) return false;
  const [a, b] = [light(hexOf(color)), light(under)];
  return Math.max(a, b) / Math.min(a, b) < SEEN;
}

/** The colour behind the lines: that of the first thing round them that has one. */
function groundOf({ doc, ui }) {
  const styleOf = doc.defaultView?.getComputedStyle;
  for (let el = styleOf ? ui.treeHost : null; el; el = el.parentElement) {
    const { backgroundColor } = styleOf(el);
    if (!/^(transparent|rgba\(.*, 0\))$/.test(backgroundColor)) return backgroundColor;
  }
  return '';
}

const same = (all) => (new Set(all).size === 1 ? all[0] : null);

/** What these lines have in common. What they differ in is null. */
export function commonLook(looks) {
  const pen = Object.fromEntries(
    Object.entries(PEN).map(([key, choices]) => [key, same(looks.map((one) => one.pen[key] ?? choices[0]))]),
  );
  return {
    color: same(looks.map((one) => one.color.toLowerCase())),
    width: same(looks.map((one) => one.width)),
    pen: { ...pen, strength: same(looks.map((one) => one.pen.strength ?? 1)) },
  };
}

/** The round buttons with a colour, for a row of them. */
export const dotsIn = (doc) => ({
  row: (label, buttons) => {
    const el = mk(doc, 'div', 'tk-nm-seg tk-look-set is-dots');
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', label);
    el.append(...buttons);
    return el;
  },
  dotButton: ({ key, label, colour, pressed, run }) => {
    const button = barButton(doc, { key, label, pressed, run });
    const dot = mk(doc, 'span', 'tk-look-dot');
    dot.style.background = colour;
    button.append(dot);
    return button;
  },
});

/** What a paint is called. */
export const paintName = (paint) => say(`fill-${paint}`);

/** What is inside a closed line. `isOpen` says that none of these lines is closed, and `joinUp` closes them, if it can. */
function fillRows({ doc }, { now, set, isOpen, joinUp }) {
  const { row, dotButton } = dotsIn(doc);
  const dots = PEN.fill.map((fill) => {
    const more = { pressed: now.pen.fill === fill, run: () => set({ pen: { fill } }) };
    const button = dotButton({
      ...{ key: `pen-fill-${fill}`, label: say(`fill-${fill}`), colour: fill === 'none' ? '' : paintOf(fill) },
      ...more,
    });
    button.children[0].classList.toggle('is-none', fill === 'none');
    return button;
  });
  const out = [menuHeading(doc, say('fill')), row(say('fill'), dots)];
  const hasFill = now.pen.fill !== 'none';
  if (hasFill && isOpen) {
    const note = mk(doc, 'p', 'tk-nm-note', say('open'));
    note.setAttribute('role', 'status');
    out.push(note);
    if (joinUp)
      out.push(barButton(doc, { key: 'pen-join', label: say('joinUpLong'), text: say('joinUp'), run: joinUp }));
  }
  return hasFill ? [...out, ...setRow(doc, { key: 'rim', now, set })] : out;
}

/** A row with the choices of one setting. */
function setRow(doc, { key, now, set }) {
  const el = mk(doc, 'div', 'tk-nm-seg tk-look-set');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', say(key));
  // Medium is what a pen has by itself, and it is between the others.
  const values = key === 'pace' ? ['slow', 'medium', 'fast'] : PEN[key];
  for (const value of values) {
    const run = () => set({ pen: { [key]: value } });
    const label = say(`${key}-${value}`);
    el.append(menuRow(doc, { key: `pen-${key}-${value}`, label, checked: now.pen[key] === value, run }));
  }
  return [menuHeading(doc, say(key)), el];
}

function colourRow(ctx, { now, set }) {
  const { doc } = ctx;
  const { row, dotButton } = dotsIn(doc);
  const tones = PEN.tone
    .filter((tone) => tone !== 'own')
    .map((tone) =>
      dotButton({
        ...{ key: `pen-tone-${tone}`, label: say(`tone-${tone}`), colour: colourOf({ tone }) },
        ...{ pressed: now.pen.tone === tone, run: () => set({ pen: { tone } }) },
      }),
    );
  const isOwn = now.pen.tone === 'own';
  const own = Object.entries(INK_COLORS).map(([name, color]) =>
    dotButton({
      ...{ key: `pen-own-${name}`, label: say(`fixed-${name}`), colour: color },
      ...{ pressed: isOwn && now.color === color, run: () => set({ color, pen: { tone: 'own' } }) },
    }),
  );
  const pick = mk(doc, 'input', 'tk-pen-colour');
  Object.assign(pick, { type: 'color', value: now.color ?? INK_COLORS.blue, title: say('mix') });
  pick.dataset.k = 'pen-mix';
  pick.setAttribute('aria-label', say('mix'));
  pick.onchange = () => set({ color: pick.value, pen: { tone: 'own' } });
  const out = [
    menuHeading(doc, say('themed')),
    row(say('themed'), tones),
    menuHeading(doc, say('fixed')),
    row(say('fixed'), [...own, pick]),
  ];
  // A highlighter is faint on purpose.
  const isLight = (now.pen.strength ?? 1) < 0.6;
  if (isOwn && now.color && !isLight && isFaint(now.color, groundOf(ctx))) {
    const warn = mk(doc, 'p', 'tk-nm-note tk-pen-warn', say('faint'));
    warn.setAttribute('role', 'status');
    out.push(warn);
  }
  return out;
}

/** A slider. It shows its value while it is moved, and changes the line when it is let go. */
export function slider(doc, { key, label, least, most, value, shown, isMixed, live, run }) {
  const row = mk(doc, 'label', 'tk-pen-slide');
  const input = mk(doc, 'input', '');
  Object.assign(input, { type: 'range', min: String(least), max: String(most), step: '1', value: String(value) });
  input.dataset.k = key;
  const out = mk(doc, 'span', 'tk-pen-amount', shown(value));
  const tell = () => {
    out.textContent = shown(Number(input.value));
    input.setAttribute('aria-valuetext', out.textContent);
  };
  tell();
  // Several lines that differ. It says so until the slider is moved.
  if (isMixed) {
    out.textContent = say('mixed');
    input.setAttribute('aria-valuetext', out.textContent);
  }
  input.oninput = () => {
    tell();
    live?.(Number(input.value));
  };
  input.onchange = () => run(Number(input.value));
  row.append(mk(doc, 'span', 'tk-pen-name', label), input, out);
  return row;
}

const nearest = (width) =>
  WIDTHS.reduce((best, one, i) => (Math.abs(one - width) < Math.abs(WIDTHS[best] - width) ? i : best), 0);

/** Everything that can be set for a line. `now` is how it looks, and `set` changes it. */
function lookRows(ctx, { now, set, isOpen = false, joinUp = null }) {
  const { doc } = ctx;
  const rows = [...colourRow(ctx, { now, set })];
  rows.push(
    slider(doc, {
      ...{ key: 'pen-width', label: say('width'), least: 0, most: WIDTHS.length - 1, value: nearest(now.width ?? 3) },
      isMixed: now.width === null,
      shown: (i) =>
        region().number(now.width !== null && i === nearest(now.width) ? Math.round(now.width * 10) / 10 : WIDTHS[i]),
      run: (i) => set({ width: WIDTHS[i] }),
    }),
    slider(doc, {
      ...{ key: 'pen-strength', label: say('strength'), least: STRENGTH.least * 10, most: STRENGTH.most * 10 },
      ...{
        value: Math.round((now.pen.strength ?? 1) * 10),
        isMixed: now.pen.strength === null,
        shown: (n) => region().percent(n / 10),
      },
      run: (n) => set({ pen: { strength: n / 10 } }),
    }),
  );
  rows.push(...fillRows(ctx, { now, set, isOpen, joinUp }));
  const moves =
    now.pen.move === 'still' ? [] : ['flow', 'arrows'].includes(now.pen.move) ? ['pace', 'course'] : ['pace'];
  for (const key of [...SETS, 'move', ...moves]) rows.push(...setRow(doc, { key, now, set }));
  return rows;
}

export function refill(ctx, panel, fill) {
  const { doc, screen } = ctx;
  const body = screen.body[panel];
  keepFocus(doc, body, () => {
    body.textContent = '';
    fill(body);
  });
  screen.panels.holdFocus();
}

const penFrom = ({ local }) => (local.pens ??= createPens(storageOf()));
function storageOf() {
  try {
    return globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The pen in use is the one that the next line is drawn with. */
function takeUp(ctx) {
  ctx.inkController.setPen(penFrom(ctx).now());
}

/** What the pen does to each line as it is drawn. How it was drawn is kept, so Tidy can bring that back. */
function wayRow({ doc }, now, set) {
  const el = mk(doc, 'div', 'tk-nm-seg tk-look-set');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', say('way'));
  for (const way of WAYS) {
    const run = () => set({ way });
    el.append(menuRow(doc, { key: `pen-way-${way}`, label: say(`way-${way}`), checked: now.way === way, run }));
  }
  return [menuHeading(doc, say('way')), el, mk(doc, 'p', 'tk-nm-note', say(`about-${now.way}`))];
}

function fillPen(ctx) {
  const { doc } = ctx;
  const pens = penFrom(ctx);
  const again = () => {
    takeUp(ctx);
    drawPenBar(ctx);
    fillPen(ctx);
  };
  const act = (key, run, more = {}) =>
    barButton(doc, { key: `pen-${key}`, label: say(key), run: () => (run(), again()), ...more });
  refill(ctx, 'pen', (body) => {
    const name = mk(doc, 'input', 'tk-pen-title');
    Object.assign(name, { type: 'text', value: nameOf(pens.current()), maxLength: 30 });
    name.dataset.k = 'pen-name';
    name.setAttribute('aria-label', say('name'));
    name.onchange = () => (pens.rename(name.value), again());
    const top = mk(doc, 'div', 'tk-pen-top');
    top.append(sampleOf(doc, pens.now(), [64, 40]), name);
    const set = (change) => (pens.change(change), again());
    const foot = mk(doc, 'div', 'tk-pen-foot');
    const fresh = pens.canAdd() ? [act('add', () => pens.add(), { text: say('addShort') })] : [];
    if (pens.isChanged()) {
      foot.append(
        act('save', () => pens.save(), { text: say('saveShort'), cls: 'is-main' }),
        ...fresh,
        act('back', () => pens.back(), { text: say('backShort') }),
      );
    } else {
      const last = act('later', () => pens.move(1), { iconName: 'back', cls: 'is-turned' });
      foot.append(
        ...fresh,
        act('sooner', () => pens.move(-1), { iconName: 'back' }),
        last,
        ...(pens.all().length > 1 ? [act('delete', () => pens.remove(), { iconName: 'bin' })] : []),
      );
    }
    body.append(top, foot, ...lookRows(ctx, { now: commonLook([pens.now()]), set }), ...wayRow(ctx, pens.now(), set));
  });
}

/** The pens in reach while the user draws. */
export function drawPenBar(ctx) {
  const { doc, ui, screen } = ctx;
  const bar = ui.penBar;
  const isDrawing = Boolean(ctx.inkController?.getState().drawMode);
  bar.hidden = !isDrawing;
  ctx.hostEl.classList.toggle('has-pens', isDrawing);
  ctx.lookForMotion?.();
  if (!isDrawing) {
    bar.textContent = '';
    if (screen.panels.current() === 'pen') screen.panels.close({ refocus: false });
    return;
  }
  const pens = penFrom(ctx);
  takeUp(ctx);
  keepFocus(doc, bar, () => {
    bar.textContent = '';
    const row = mk(doc, 'div', 'tk-pen-row');
    for (const [i, one] of pens.all().entries()) {
      const isOn = one === pens.current();
      const run = () => {
        pens.use(one.id);
        takeUp(ctx);
        drawPenBar(ctx);
        if (screen.panels.current() === 'pen') fillPen(ctx);
      };
      const button = barButton(doc, { key: `pen-use-${one.id}`, label: nameOf(one), pressed: isOn, run });
      if (i < 9) button.title = say('withKey', { name: nameOf(one), key: i + 1 });
      button.append(sampleOf(doc, isOn ? pens.now() : one));
      row.append(button);
    }
    bar.append(
      row,
      panelButton(screen, doc, 'pen-look', 'pen', { label: say('look'), text: say('lookShort'), iconName: 'style' }),
    );
  });
}

/** Changes only this of how the selected drawing looks. In the full view it can be one line of it. */
async function restyle(ctx, change) {
  const { full } = ctx.local.ink;
  if (full) return void (await full.restyle(change, say('changed')));
  await whenSaved(ctx, () => saveEach(ctx, change, say('changed')));
}

function fillInk(ctx) {
  const { doc, local, screen } = ctx;
  const all = local.ink.full ? local.ink.full.picked() : local.ink.picked ? pickedLines(ctx) : [];
  if (all.length === 0) return screen.panels.close({ refocus: false });
  const looks = all.map(({ id, el, limb, ...line }) => {
    // A line of a later frame has no row of its own.
    const row = limb ? line : rowOf(local, id);
    return { color: row?.color ?? '#facc15', width: row?.width ?? 2.5, pen: row?.pen ?? (el ? penOn(el) : {}) };
  });
  const set = (change) => restyle(ctx, change);
  const isOpen = !all.some(({ points }) => canFill(points));
  // Only where that closes one, and it is clear which one. Others in the drawing can be open on purpose. The frames of a flip-book have no Tidy.
  const isJoined = (line, i) => looks[i].pen.fill && canFill(tidy('join', [line], { isWide: true })[0].points);
  const isOne = !local.ink.full?.book && local.ink.also.length === 0;
  const [open, ...others] = isOpen && isOne ? all.filter(isJoined) : [];
  const joinUp = open && others.length === 0 ? () => void ctx.closeInk(open.id) : null;
  refill(ctx, 'ink', (body) => {
    const pens = mk(doc, 'div', 'tk-pen-row');
    for (const one of penFrom(ctx).all()) {
      const run = () => set({ color: one.color, width: one.width, pen: { ...PLAIN, ...one.pen } });
      const button = barButton(doc, { key: `ink-like-${one.id}`, label: say('like', { name: nameOf(one) }), run });
      button.append(sampleOf(doc, one));
      pens.append(button);
    }
    const draw = () => {
      penFrom(ctx).change({ ...looks[0], pen: { ...PLAIN, ...looks[0].pen, inside: 'whole' } });
      screen.panels.close({ refocus: false });
      local.ink.full?.close();
      ctx.toggleDraw(true);
    };
    body.append(
      menuHeading(doc, say('likeAny')),
      pens,
      ...lookRows(ctx, { now: commonLook(looks), set, isOpen, joinUp }),
      menuRow(doc, { key: 'ink-take', label: say('take'), hint: say('takeHint'), run: draw }),
    );
  });
  local.ink.full?.makeRoom(screen.body.ink);
}

/** Every choice of the plain pen, so that what another pen has is taken off. */
const PLAIN = Object.freeze({
  // Holes are a part of the line, and not of how it looks.
  ...Object.fromEntries(Object.entries(PEN).flatMap(([key, choices]) => (key === 'inside' ? [] : [[key, choices[0]]]))),
  strength: 1,
});

/** The button that opens the look of the selected drawing. */
export const inkStyleButton = (ctx, key) =>
  panelButton(ctx.screen, ctx.doc, key, 'ink', { label: say('style'), text: say('styleShort'), iconName: 'style' });

/** Shows the look again when the drawing was changed or let go of. */
export const inkStyleAgain = (ctx) => ctx.screen?.panels.current() === 'ink' && !ctx.local.ink.isSaving && fillInk(ctx);

/** A look that was worked out for a page of another size is drawn again once the size rests. */
function lookAgain(ctx) {
  if (!ctx.ui.inkSvg?.querySelector?.('.tk-ink-look')) return;
  clearTimeout(ctx.resized);
  ctx.resized = setTimeout(() => ctx.renderStage(), 200);
}

/** How wide the three round buttons are, in pixels, with some room to spare. */
const ROUND_ONES = 166;

/** The pens of the note screen, and what happens when the user stops drawing. */
export function bindPens(ctx, screen) {
  const { doc, local, hostEl } = ctx;
  // The bar with the pens stands beside the round buttons. When those have words, it goes above them.
  const { ResizeObserver } = globalThis;
  const { floats } = ctx.ui;
  if (ResizeObserver) new ResizeObserver(() => hostEl.classList.toggle('has-wide-floats', floats.offsetWidth > ROUND_ONES)).observe(floats); // prettier-ignore
  bindMotion(ctx);
  screen.fill.pen = () => fillPen(ctx);
  screen.fill.ink = () => fillInk(ctx);
  ctx.inkStyleAgain = () => inkStyleAgain(ctx);
  ctx.lookAgain = () => lookAgain(ctx);
  const { toggleDraw } = ctx;
  // Only Stop selects what was drawn. A search or a presentation ends the drawing too, and takes the keys.
  ctx.toggleDraw = (isOn, { picks = false } = {}) => {
    const { drawMode } = ctx.inkController.getState();
    if (isOn === drawMode) return;
    // The painter takes every press, so the pen would draw nothing.
    if (!drawMode) stopPainting(ctx);
    toggleDraw();
    if (!drawMode) return;
    if (picks) void pickNewest(ctx);
    else local.ink.newest = null;
  };
  doc.addEventListener?.('keydown', (ev) => {
    const isPlain = !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.defaultPrevented && /^[1-9]$/.test(ev.key);
    const isTyping = /INPUT|TEXTAREA|SELECT/.test(ev.target?.tagName ?? '') || ev.target?.isContentEditable;
    if (!isPlain || isTyping || !ctx.inkController.getState().drawMode || !hostEl.getClientRects?.().length) return;
    const one = penFrom(ctx).all()[Number(ev.key) - 1];
    if (!one) return;
    ev.preventDefault();
    penFrom(ctx).use(one.id);
    takeUp(ctx);
    drawPenBar(ctx);
    ctx.setStatus(nameOf(one));
  });
  local.ink.newest = null;
}

/** What was drawn last is selected when the user stops drawing, so that it can be moved or changed at once. */
async function pickNewest(ctx) {
  const { ink } = ctx.local;
  const { newest } = ink;
  ink.newest = null;
  if (!newest || !ctx.userApi()) return;
  const id = await newest;
  await new Promise((resolve) => setTimeout(resolve, BETWEEN));
  const isFree = !ctx.inkController.getState().drawMode && !ink.picked && !ctx.local.selectedNodeId;
  if (id && isFree && linesOn(ctx, id).length > 0) await pickInk(ctx, id);
}
