// The full view of a drawing (#3382): what it is on, copied onto dotted paper, up to 8 times as big. The note stays as it
// is underneath, and what is changed here is saved through the same door as on the note. Everything here is in the
// pixels of what the drawing is on.

import { createContainerNavBar } from './container-nav-bar.js';
import { boxOf } from './drawn-lines.js';
import { penOn, showAsKept } from './ink-line.js';
import { ownColour } from './ink-pens.js';
import { colorOf, inkDots } from './note-screen-ink-dots.js';
import { draw, middle, picked, placeOf, zoomBy, zoomTo } from './note-screen-ink-full-view.js';
import {
  bindPaper,
  change,
  erase,
  flush,
  onNote,
  put,
  recolor,
  ready,
  restyle,
  thicken,
} from './note-screen-ink-full-work.js';
import { takeFrame } from './note-ink-frame-lines.js';
import { drawDots } from './note-ink-joints.js';
import { drawStrip, framesButton, startFrames, stopPreview } from './note-ink-frames.js';
import { dropLoop, isPart, splitButton, splitWords } from './note-ink-split.js';
import { pickInk, pickedLines, settle } from './note-screen-ink-pick.js';
import { bindTidy, tidyButton } from './note-tidy.js';
import { alignButton } from './note-align.js';
import { flipAs } from './item-size.js';
import { upright } from './item-turn.js';
import { turnHandle } from './note-turn.js';
import { inkStyleButton } from './note-pens.js';
import { barButton, keepFocus, mk } from './note-screen-menus.js';
import { wearLookAt } from './note-theme.js';
import { frameOf, sizeOf } from './note-screen-pictures.js';
import { numbers } from './note-screen-ink-numbers.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('inkFull', {
  name: 'Full view of the drawing',
  drawing: 'Drawing',
  on: 'Drawing on "{name}"',
  before: 'Previous drawing',
  next: 'Next drawing',
  count: '{at} of {all}',
  back: 'Back to the note',
  done: 'Done',
  deleteAll: 'Delete the drawing',
  deleteFrame: 'Delete this frame',
  deletePart: 'Delete this part',
  deleteLines: 'Delete these lines',
  deleteLine: 'Delete this line',
  press: 'What a press does',
  select: 'Select and move',
  add: 'Add a line. Shift makes it straight',
  erase: 'Erase part of it',
  numbers: 'Exact numbers',
  thin: 'Thin line',
  medium: 'Medium line',
  thick: 'Thick line',
  veryThick: 'Very thick line',
  nextLine: 'The next line',
  look: 'Colour and width',
  keys: 'Drawing. Arrow keys move it, plus and minus zoom, comma and full stop turn it, Delete deletes it.',
});

const SVG = 'http://www.w3.org/2000/svg';
/** The paper round what is drawn on, in its pixels. */
const ROUND = 160;
const WIDTHS = Object.freeze({ thin: 1.5, medium: 2.5, thick: 5, veryThick: 10 });
const px = (n) => `${n.toFixed(1)}px`;

/** The lines as they are on the note, in the pixels of what they are on. */
function readLines(f) {
  const [{ el }] = pickedLines(f.ctx);
  // On an item that is turned, they are shown and changed as they are when it stands upright.
  upright(el, () => readUpright(f));
}

function readUpright(f) {
  const lines = pickedLines(f.ctx);
  const frame = lines[0].el.closest?.('[data-node-id]') ?? frameOf(f.ctx.ui);
  const { left, top, width } = frame.getBoundingClientRect();
  const size = sizeOf(frame);
  const by = width / size.width || 1;
  Object.assign(f, { frame, size });
  f.lines = lines.map((line) => ({
    ...line,
    points: line.points.map(([x, y]) => [(x - left) / by, (y - top) / by]),
    width: (line.width * line.scale) / by,
    scale: 1,
    color: line.el.getAttribute('stroke'),
    pen: penOn(line.el),
  }));
  const at = boxOf(f.lines);
  // It never gets smaller while this is open, so that there is room to keep the paper where it is.
  f.round = Math.max(
    f.round ?? 0,
    ROUND + Math.max(0, -at.left, -at.top, at.right - size.width, at.bottom - size.height),
  );
}

/** What the drawing is on, to look at. Nothing in it can be pressed, played or loaded again. */
function copyOf(f) {
  const { doc, ui, local } = f.ctx;
  const holder = mk(doc, 'div', ui.treeHost.className);
  holder.inert = true;
  holder.setAttribute('aria-hidden', 'true');
  wearLookAt(f.paper, f.frame.parentElement);
  if (!f.frame.cloneNode) return holder;
  const copy = f.frame.cloneNode(true);
  copy.classList.remove('is-selected');
  flipAs(copy, f.frame);
  for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
  for (const el of copy.querySelectorAll('iframe, video, audio, source')) el.removeAttribute('src');
  showAsKept(copy);
  for (const el of copy.querySelectorAll('[data-frame-line], [data-frame-line] + .tk-ink-look')) el.remove();
  for (const el of copy.querySelectorAll('polyline')) {
    if (el.dataset.drawing === local.ink.picked) el.classList.add('is-behind');
  }
  Object.assign(copy.style, { zoom: '1', margin: '0', width: px(f.size.width), height: px(f.size.height) });
  holder.append(copy);
  return holder;
}

/** Shows the whole drawing, with room round it. */
function fit(f) {
  const at = boxOf(f.lines);
  const { clientWidth: width = 0, clientHeight: height = 0 } = f.paper;
  const by = Math.min(
    (width * 0.6) / Math.max(1, at.right - at.left),
    (height * 0.6) / Math.max(1, at.bottom - at.top),
  );
  zoomTo(f, Math.min(4, by || 1), middle(f), [(at.left + at.right) / 2, (at.top + at.bottom) / 2]);
}

function isInView(f) {
  const { left, top, right, bottom } = boxOf(f.lines);
  const [sheet, paper] = [f.sheet, f.paper].map((el) => el.getBoundingClientRect());
  const [x, y] = [(n) => sheet.left + (n + f.round) * f.zoom, (n) => sheet.top + (n + f.round) * f.zoom];
  return x(left) >= paper.left && x(right) <= paper.right && y(top) >= paper.top && y(bottom) <= paper.bottom;
}

/** Leaves room for the panel that is open over it, so that the drawing can be seen while it changes. */
function makeRoom(f, body) {
  const panel = body?.closest?.('.tk-nm');
  const { width = 0 } = f.ctx.hostEl.getBoundingClientRect?.() ?? {};
  const isPhone = width <= 700;
  const now = panel ? `${isPhone ? panel.offsetHeight : panel.offsetWidth} ${width}` : '';
  if (now === f.room) return;
  f.room = now;
  f.root.style.paddingBottom = panel && isPhone ? px(panel.offsetHeight) : '';
  f.foot.style.display = panel && isPhone ? 'none' : '';
  f.paper.style.right = panel && !isPhone ? px(panel.offsetWidth + 24) : '';
  if (panel && !isPhone) {
    const top = f.head.offsetHeight + 12;
    Object.assign(panel.style, { left: 'auto', right: '12px', top: px(top), bottom: 'auto' });
    panel.style.maxHeight = `calc(100% - ${px(top + 12)})`;
  }
  // The zoom stays, and nothing moves under a press, unless the panel is over the drawing.
  if (panel && !isInView(f)) fit(f);
}

function isAsStored({ ctx, loop }) {
  const told = (lines) => lines.map(({ id, rev }) => `${id} ${rev}`).join();
  return told(pickedLines(ctx)) === told(loop);
}

/** The drawing as it is stored now, after a change here or somewhere else. False when it is not there any more. */
function refresh(f) {
  const { ink } = f.ctx.local;
  if (ink.isSaving || ink.isHeld || f.isMoved) return;
  if (!ink.picked) return void f.close();
  // A loop stays while its lines are as they were. After Undo, or a change somewhere else, it is about other lines.
  if (f.loop && isAsStored(f)) return;
  dropLoop(f);
  // What is in the middle stays there, also when the paper gets more room round it.
  const at = middle(f);
  const spot = placeOf(f, ...at);
  if (f.of !== ink.picked) Object.assign(f, { of: ink.picked, book: null });
  readLines(f);
  takeFrame(f);
  f.picks = f.picks.filter((one) => f.lines.some(({ id }) => id === one));
  f.live = null;
  f.layer.querySelector('.tk-tree-host')?.remove();
  f.layer.insertBefore(copyOf(f), f.now);
  f.readFirst();
  zoomTo(f, f.zoom, at, spot);
  tools(f);
  f.ctx.inkStyleAgain?.();
}

/** The buttons above and below the paper. */
function tools(f) {
  const { ctx, head, foot } = f;
  const { doc, local } = ctx;
  const id = f.frame.dataset.nodeId;
  const all = ctx.drawings.in({ id });
  const at = all.findIndex((one) => one.id === local.ink.picked);
  const go = (by) => async () => {
    await flush(f);
    dropLoop(f);
    await pickInk(ctx, all[(at + by + all.length) % all.length].id);
    fit(f);
  };
  const step = (key, label, by) => {
    const button = barButton(doc, { key, label, iconName: 'back', run: go(by) });
    if (by > 0) button.classList.add('is-turned');
    return button;
  };
  const title = local.nodes.find((node) => node.id === id)?.title || untitled();
  const name = mk(doc, 'h2', 'tk-ink-full-name', say('on', { name: title }));
  const steps = [
    step('full-before', say('before'), -1),
    mk(doc, 'span', 'tk-ink-full-count', say('count', { at: at + 1, all: all.length })),
    step('full-next', say('next'), 1),
  ];
  const back = barButton(doc, { key: 'full-back', label: say('back'), iconName: 'back', run: f.close });
  const done = barButton(doc, {
    key: 'full-done',
    label: say('done'),
    text: say('done'),
    cls: 'is-main',
    run: f.close,
  });
  keepFocus(doc, head, () => {
    head.textContent = '';
    head.append(back, name, ...(all.length > 1 ? steps : []), done);
  });
  keepFocus(doc, foot, () => {
    foot.textContent = '';
    // The next line has the pen of the one that it is added to. A frame has only what is for one pose.
    const more = f.book ? [] : [tidyButton(f.ctx), framesButton(f)];
    const style =
      f.mode === 'pen' ? [] : [inkStyleButton(f.ctx, 'full-style'), alignButton(f.ctx, 'full-align'), ...more];
    const part = isPart(f) && !f.book ? [splitButton(f, onNote)] : [];
    foot.append(modes(f), ...part, ...style, looks(f), f.numbers);
  });
  drawStrip(f);
  f.paper.dataset.mode = f.mode;
}

function groupOf(f, label, buttons) {
  const el = mk(f.ctx.doc, 'div', '');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', label);
  el.append(...buttons);
  return el;
}

function deletes(f) {
  if (f.picks.length === 0) return say(f.book ? 'deleteFrame' : 'deleteAll');
  if (f.loop) return say('deletePart');
  return say(f.picks.length > 1 ? 'deleteLines' : 'deleteLine');
}

function modes(f) {
  const { doc } = f.ctx;
  const mode = (key, label, iconName) => {
    const run = () => {
      void flush(f);
      if (!f.ctx.local.ink.isSaving) dropLoop(f);
      f.mode = key;
      draw(f);
      tools(f);
    };
    return barButton(doc, { key: `full-${key}`, label, iconName, pressed: f.mode === key, run });
  };
  const more = () => {
    f.numbers.classList.toggle('is-open');
    tools(f);
  };
  const isOpen = f.numbers.classList.contains('is-open');
  return groupOf(f, say('press'), [
    mode('select', say('select'), 'pointer'),
    mode('pen', say('add'), 'pen'),
    mode('rub', say('erase'), 'rub'),
    ...(f.book ? [] : [mode('split', splitWords('tool'), 'split')]),
    barButton(doc, {
      key: 'full-delete',
      label: deletes(f),
      iconName: 'bin',
      run: () => void erase(f),
    }),
    barButton(doc, {
      ...{ key: 'full-numbers', label: say('numbers'), iconName: 'options', cls: 'tk-ink-only-phone' },
      ...{ pressed: isOpen, run: more },
    }),
  ]);
}

/** Colours and pen widths. With the pen they are for the next line, and else for what is selected. */
function looks(f) {
  const { doc } = f.ctx;
  const isPen = f.mode === 'pen';
  const its = picked(f);
  const now = isPen ? ownColour(f.pen) : colorOf(its.map(ownColour));
  const set = (what) => (Object.assign(f.pen, what), tools(f));
  const dots = inkDots(doc, {
    ...{ now, start: 'full' },
    run: (name, color) => (isPen ? set({ color, pen: { ...f.pen.pen, tone: 'own' } }) : void recolor(f, name, color)),
  });
  const wide = Object.entries(WIDTHS).map(([name, width]) => {
    const pressed = isPen ? f.pen.width === width : its.every((one) => Math.abs(one.width - width) < 0.05);
    const run = () => (isPen ? set({ width }) : void thicken(f, width));
    const key = `full-wide-${width}`;
    const button = barButton(doc, { key, label: say(name), pressed, run });
    const bar = mk(doc, 'span', 'tk-ink-wide');
    bar.style.height = px(width);
    button.append(bar);
    return button;
  });
  return groupOf(f, say(isPen ? 'nextLine' : 'look'), [...dots, ...wide]);
}

function build(ctx) {
  const { doc, hostEl, local } = ctx;
  const el = (cls, parent, tag = 'div') => parent.appendChild(mk(doc, tag, cls));
  const root = mk(doc, 'div', 'tk-ink-full');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', say('name'));
  const f = {
    ctx,
    root,
    zoom: 1,
    mode: 'select',
    picks: [],
    book: null,
    behind: [],
    shown: null,
    playing: null,
    loop: null,
    ring: null,
    live: null,
    isMoved: false,
    resting: null,
  };
  f.head = el('tk-note-bar', root);
  const middleEl = el('tk-ink-middle', root);
  f.paper = el('tk-ink-paper', middleEl);
  f.paper.tabIndex = 0;
  f.paper.setAttribute('role', 'group');
  f.paper.setAttribute('aria-label', say('keys'));
  // A drawing keeps its places in every language.
  f.paper.setAttribute('dir', 'ltr');
  f.sheet = el('tk-ink-sheet', f.paper);
  f.layer = el('tk-ink-layer', f.sheet);
  f.now = doc.createElementNS(SVG, 'svg');
  f.now.setAttribute('class', 'tk-ink-now');
  f.now.setAttribute('aria-hidden', 'true');
  f.layer.append(f.now);
  f.box = el('tk-ink-box', f.sheet);
  f.corner = el('tk-ink-corner', f.box, 'span');
  f.handle = turnHandle(doc);
  f.box.append(f.handle);
  f.nav = createContainerNavBar({
    ...{ doc, label: say('drawing'), placement: 'inline', hints: [] },
    onZoomIn: () => zoomBy(f, 'in'),
    onZoomOut: () => zoomBy(f, 'out'),
    onResetZoom: () => zoomTo(f, 1),
    onFit: () => fit(f),
  });
  el('tk-ink-zoom', middleEl).append(f.nav.el);
  f.strip = el('tk-frame-strip', root);
  f.strip.hidden = true;
  f.foot = el('tk-ink-foot', root);
  f.foot.setAttribute('role', 'toolbar');
  f.foot.setAttribute('aria-label', say('drawing'));
  f.numbers = numbers(doc, (key, value) => void change(f, key, value));
  // Nothing under it takes a press or the focus.
  // The panel for the look of a line opens over it. That is outside this one, so it is not said to be modal.
  const under = [...hostEl.children].filter((one) => !one.inert && !one.classList.contains('tk-nm'));
  for (const one of under) one.inert = true;
  hostEl.append(root);
  hostEl.classList.add('has-ink-full');
  f.refresh = () => refresh(f);
  f.marks = () => drawDots(f);
  f.keepInView = () => void (isInView(f) || fit(f));
  f.startFrames = () => startFrames(f);
  f.picked = () => picked(f);
  f.restyle = (how, message) => restyle(f, how, message);
  f.tools = () => tools(f);
  f.flush = () => flush(f);
  f.ready = () => ready(f);
  f.put = (lines, message) => put(f, lines, message);
  // The panel is put by its button after it is filled, so this waits for that.
  f.makeRoom = (body) => void Promise.resolve().then(() => local.ink.full === f && makeRoom(f, body));
  f.close = () => {
    if (local.ink.full !== f) return;
    stopPreview(f);
    void flush(f);
    // Its panels are over the note otherwise, for a drawing that is not on the paper any more.
    if (['neat', 'ink', 'align'].includes(ctx.screen.panels.current())) ctx.screen.panels.close({ refocus: false });
    local.ink.full = null;
    f.nav.destroy();
    root.remove();
    for (const one of under) one.inert = false;
    hostEl.classList.remove('has-ink-full');
    if (!ctx.ui.inkBox.hidden) ctx.ui.inkBox.focus({ preventScroll: true });
  };
  bindPaper(f);
  bindTidy(f);
  return f;
}

/** Opens the selected drawing on its own. */
export async function openFull(ctx) {
  const { ink } = ctx.local;
  if (!ink.picked || ink.full || ink.also.length > 0) return;
  if (ink.resting) void settle(ctx);
  if (ink.isSaving) await ink.saving;
  if (!ink.picked || ink.full || pickedLines(ctx).length === 0) return;
  const f = build(ctx);
  ink.full = f;
  ink.isRubbing = false;
  const { color, width, pen } = (readLines(f), f.lines.at(-1));
  f.pen = { color, width, pen };
  refresh(f);
  fit(f);
  f.paper.focus({ preventScroll: true });
}
