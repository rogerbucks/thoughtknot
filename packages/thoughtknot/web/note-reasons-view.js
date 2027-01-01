// "How we got here" (#3457): the reasons of the note on the screen and of what is in it, beside the note or inside it. The
// two are matched part by part, so scrolling one brings the same part of the other level with it.

import { findBy } from './list-index.js';
import { renderMarkdownBody } from './markdown-body.js';
import {
  FIRST,
  PARTS,
  canExplain,
  nameOfPart,
  openWaitingReason,
  partWith,
  reasonsOf,
  removeReason,
  stillSays,
  writeReason,
} from './note-reasons.js';
import { askEvidence, drawConfidence, drawEvidence } from './note-evidence.js';
import { whoMade } from './note-history.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { plainWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('reasonsView', {
  title: 'How we got here',
  add: 'Add a reason',
  by: 'Who wrote this: {who}',
  all: 'All of this note',
  beside: 'Beside',
  change: 'Edit',
  gone: 'These words are no longer in the note.',
  hidden: 'Hidden. To see it again, press More.',
  hide: 'Hide how we got here',
  inside: 'Inside',
  more: 'More',
  none: 'Off',
  notKnown: 'It is not known who wrote this.',
  remove: 'Take out',
  show: 'Show in the note',
  together: 'Scroll together',
  undo: 'Undo',
  untitled: 'Untitled',
  why: 'Why?',
  whyNote: 'Why this note?',
  whyFor: 'Why? {words}',
});

const WHERE = 'tk.reasons.where';
const APART = 'tk.reasons.apart';
const PLACES = ['beside', 'inside', 'none'];
/** Narrower than this, a note and its reasons are too thin side by side. */
const LEAST = 860;
/** How far under the top edge a part still counts as the one that is read. */
const EDGE = 24;
const PRESS_MS = 600;

const storeOf = ({ doc }) => (doc.defaultView ?? globalThis).localStorage;
function read(ctx, key) {
  try {
    return storeOf(ctx)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function keep(ctx, key, value) {
  ctx.local.why.kept.set(key, value);
  try {
    storeOf(ctx)?.setItem(key, value);
  } catch {
    // It stays this way until the app is opened again.
  }
}
const kept = (ctx, key) => ctx.local.why.kept.get(key) ?? read(ctx, key);

/** Two notes on one screen can have a reason with the same id. */
const keyOf = ({ noteId, id }) => `${noteId}-${id}`;

const isWide = ({ hostEl }) => (hostEl.clientWidth ?? LEAST) >= LEAST;
/** Where the user wants the reasons on this device. */
const whereOf = (ctx) => (PLACES.includes(kept(ctx, WHERE)) ? kept(ctx, WHERE) : 'beside');
/** Where they are now. A narrow screen has no room beside the note. */
const placeNow = (ctx) => (whereOf(ctx) === 'beside' && !isWide(ctx) ? 'inside' : whereOf(ctx));
const isLinked = (ctx) => kept(ctx, APART) !== 'yes';

/** Each reason with the part of the note that it is about, in the order of the note. */
function findAll(ctx) {
  const { ui, local } = ctx;
  const seen = new Set();
  const found = [];
  for (const el of ui.treeHost.querySelectorAll?.(ITEM) ?? []) {
    const id = el.dataset.nodeId;
    if (seen.has(id) || el.closest('.tk-embed')) continue;
    seen.add(id);
    const [node] = findBy(local.nodes, 'id', id);
    const own = reasonsOf(node).map((one) => {
      const part = one.words ? partWith(el, one.words) : null;
      return {
        one,
        node,
        item: el,
        el: part ?? el,
        isGone: Boolean(one.words && !part && !stillSays(node, one.words)),
      };
    });
    found.push(...own.filter((it) => !it.one.words), ...own.filter((it) => it.one.words));
  }
  const side = (a, b) => a.compareDocumentPosition?.(b) ?? 0;
  return found.sort(({ el: a }, { el: b }) => (side(a, b) & 4 ? -1 : side(a, b) & 2 ? 1 : 0));
}

const nameOf = (ctx, { one, node }) => {
  if (one.words) return plainWords(one.words, 120);
  return node.id === ctx.local.activeContainerId ? say('all') : node.title || say('untitled');
};

/** Says who wrote a reason. When it was the user, only with `isAll`. `writer` comes from the change log, and never from the reason. */
export function writerLine(doc, writer, { isAll = false } = {}) {
  if (!writer || (writer.by === 'me' && !isAll)) return null;
  const words = writer.by === 'unknown' ? say('notKnown') : say('by', { who: whoMade(writer) });
  return mk(doc, 'p', 'tk-nm-note', words);
}

const MOST_AT_ONCE = 100;
const noteKey = (ctx, node) => `${ctx.coreBase()} ${node.id}`;
/** Undefined until the first answer is in. After a change it is the last answer, until the new one comes. */
const writerOf = (ctx, { one, node }) => {
  const known = ctx.local.why.writers.get(noteKey(ctx, node))?.found;
  return known && (known[one.id] ?? { by: 'unknown' });
};

/** Asks who wrote the reasons on the screen, once for each version of a note, and draws them again if that is news. */
async function askWriters(ctx) {
  const { writers, pairs } = ctx.local.why;
  const base = ctx.coreBase();
  const nodes = [...new Map(pairs.map(({ node }) => [noteKey(ctx, node), node]))].filter(
    ([key, { rev }]) => writers.get(key)?.rev !== rev,
  );
  if (nodes.length === 0) return;
  const saw = () => JSON.stringify(nodes.map(([key]) => writers.get(key)?.found));
  const before = saw();
  for (const [key, { rev }] of nodes) writers.set(key, { rev, found: writers.get(key)?.found });
  for (let i = 0; i < nodes.length; i += MOST_AT_ONCE) {
    const part = nodes.slice(i, i + MOST_AT_ONCE);
    const ids = part.map(([, { id }]) => encodeURIComponent(id)).join(',');
    // Without an answer it says that it is not known, and the next time that the note is drawn it asks again.
    const answer = await ctx.api(`${base}/reasons?notes=${ids}`).catch(() => null);
    for (const [key, { id, rev }] of part) {
      if (writers.get(key)?.rev !== rev) continue;
      writers.set(key, answer ? { rev, found: answer.writers?.[id] ?? {} } : { rev: null, found: {} });
    }
  }
  if (base !== ctx.coreBase() || saw() === before) return;
  const had = ctx.doc.activeElement?.closest?.('.tk-why') && ctx.doc.activeElement.dataset.k;
  draw(ctx, { isAnswer: true });
  if (had) [...ctx.ui.treeHost.querySelectorAll('.tk-why [data-k]')].find((el) => el.dataset.k === had)?.focus?.();
}

/** What only the user can do with a reason. */
function drawActs(ctx, { one, node }) {
  const { doc, screen } = ctx;
  if (!canExplain(ctx, node)) return null;
  const acts = mk(doc, 'div', 'tk-why-acts');
  const add = (key, run) =>
    acts.append(barButton(doc, { key: `why-${key}-${keyOf(one)}`, label: say(key), text: say(key), run }));
  add('change', () => writeReason(ctx, node, { one }));
  add('remove', () => void screen.run(() => removeReason(ctx, one)));
  return acts;
}

const foundFor = ({ local }, { noteId, id }) => local.why.evidence[noteId]?.[id];

function drawParts(ctx, box, it) {
  const { doc } = ctx;
  const { one } = it;
  const [first, rest] = [PARTS.slice(0, FIRST), PARTS.slice(FIRST)].map((keys) => keys.filter((key) => one[key]));
  const list = (keys) => {
    const dl = mk(doc, 'dl', 'tk-why-parts');
    for (const key of keys) {
      const words = mk(doc, 'dd');
      words.dir = 'auto';
      words.append(renderMarkdownBody(doc, one[key], 'tk-why-words'));
      dl.append(mk(doc, 'dt', '', nameOfPart(key)), words);
    }
    return dl;
  };
  if (first.length > 0) box.append(list(first));
  box.append(...drawEvidence(doc, foundFor(ctx, one)));
  const acts = drawActs(ctx, it);
  if (rest.length === 0 && !acts) return;
  const more = mk(doc, 'details', 'tk-why-more');
  const top = mk(doc, 'summary', '', say('more'));
  top.dataset.k = `why-more-${keyOf(one)}`;
  more.open = first.length === 0;
  more.append(top, ...(rest.length > 0 ? [list(rest)] : []), ...(acts ? [acts] : []));
  box.append(more);
}

/** One reason. `isLevel` is for beside the note, where its name goes to the part that it is about. */
function drawOne(ctx, it, { isLevel = false } = {}) {
  const { doc } = ctx;
  const { one } = it;
  const box = mk(doc, 'article', 'tk-why-one');
  const name = nameOf(ctx, it);
  box.setAttribute('aria-label', name);
  if (isLevel) {
    const go = mk(doc, 'button', 'tk-why-for', name);
    Object.assign(go, { type: 'button', title: say('show'), dir: 'auto' });
    go.dataset.k = `why-for-${keyOf(one)}`;
    go.onclick = () => showPart(ctx, keyOf(one));
    box.append(go);
  }
  if (it.isGone) box.append(mk(doc, 'p', 'tk-nm-note', say('gone')));
  box.append(...[writerLine(doc, writerOf(ctx, it))].filter(Boolean));
  drawParts(ctx, box, it);
  return box;
}
const pairOf = (ctx, key) => ctx.local.why.pairs.find((it) => keyOf(it.one) === key);
function mark(ctx, key) {
  for (const it of ctx.local.why.pairs) {
    const isOn = keyOf(it.one) === key;
    it.box?.classList.toggle('is-now', isOn);
    if (!isOn && it.el !== pairOf(ctx, key)?.el) it.el.classList.remove('is-why-now');
    else if (isOn) it.el.classList.add('is-why-now');
  }
}

/** Scrolls one side without the other one answering to it. */
function move(ctx, side, by) {
  if (Math.abs(by) < 1) return;
  const was = side.scrollTop;
  side.scrollTop = was + by;
  if (side.scrollTop !== was) ctx.local.why.moved = side;
}
const topOf = (el) => el.getBoundingClientRect().top;

/** Goes to the part of the note that a reason is about. */
function showPart(ctx, key) {
  const it = pairOf(ctx, key);
  if (!it) return;
  const { scroll } = ctx.ui;
  mark(ctx, key);
  const { top, bottom } = it.el.getBoundingClientRect();
  const view = scroll.getBoundingClientRect();
  if (top < view.top || Math.min(bottom, top + 80) > view.bottom) move(ctx, scroll, top - view.top - EDGE);
}

/** Brings the reason of a part level with it. */
function showReason(ctx, it) {
  mark(ctx, keyOf(it.one));
  move(ctx, ctx.ui.reasons, topOf(it.box) - Math.max(topOf(it.el), topOf(ctx.ui.reasons) + EDGE));
}

/** The part that is read on one side comes level on the other. */
function follow(ctx, from, to, [own, others]) {
  const { why } = ctx.local;
  if (why.moved === from) return void (why.moved = null);
  // The user just pressed a part. Starting to type there can move the note a little, and that is not reading on.
  if (from === ctx.ui.scroll && Date.now() < why.pressed + PRESS_MS) return;
  if (!isLinked(ctx) || why.pairs.length === 0 || placeNow(ctx) !== 'beside') return;
  const edge = topOf(from) + EDGE;
  const at = why.pairs.findLast((it) => topOf(it[own]) <= edge) ?? why.pairs[0];
  mark(ctx, keyOf(at.one));
  move(ctx, to, topOf(at[others]) - Math.max(topOf(at[own]), topOf(to)));
}

function setWhere(ctx, where) {
  keep(ctx, WHERE, where);
  ctx.local.why.sign = null;
  ctx.renderStage();
}

function drawSide(ctx) {
  const { doc, ui, local } = ctx;
  const { pairs } = local.why;
  const sign = JSON.stringify([
    pairs.map((it) => [it.one, it.isGone, nameOf(ctx, it), writerOf(ctx, it), foundFor(ctx, it.one)]),
    local.activeContainerId,
  ]);
  const lists = ui.reasons.querySelector?.('.tk-why-list');
  if (local.why.sign === sign && lists) {
    pairs.forEach((it, i) => (it.box = lists.children[i]));
    return;
  }
  const had = doc.activeElement?.dataset?.k;
  local.why.sign = sign;
  const top = ui.reasons.scrollTop;
  ui.reasons.textContent = '';
  const head = mk(doc, 'div', 'tk-why-head');
  const link = barButton(doc, {
    key: 'why-together',
    label: say('together'),
    iconName: 'joined',
    pressed: isLinked(ctx),
    run: () => {
      keep(ctx, APART, isLinked(ctx) ? 'yes' : 'no');
      link.setAttribute('aria-pressed', String(isLinked(ctx)));
    },
  });
  const hide = () => {
    const was = whereOf(ctx);
    setWhere(ctx, 'none');
    ui.scroll.focus?.({ preventScroll: true });
    showUndoToast({ doc, hostEl: ctx.hostEl, message: say('hidden'), onUndo: () => setWhere(ctx, was) });
  };
  head.append(
    mk(doc, 'h2', '', say('title')),
    link,
    barButton(doc, { key: 'why-hide', label: say('hide'), iconName: 'close', run: hide }),
  );
  const list = mk(doc, 'div', 'tk-why-list');
  for (const it of pairs) {
    it.box = drawOne(ctx, it, { isLevel: true });
    list.append(it.box);
  }
  const sure = drawConfidence(
    doc,
    pairs.filter((it) => !it.isGone).map((it) => foundFor(ctx, it.one)),
  );
  ui.reasons.append(head, ...sure, list);
  const note = local.nodes.find((n) => n.id === local.activeContainerId);
  if (canExplain(ctx, note)) {
    const add = { key: 'why-add', label: say('add'), text: say('add'), iconName: 'add' };
    ui.reasons.append(barButton(doc, { ...add, run: () => writeReason(ctx, note) }));
  }
  ui.reasons.scrollTop = top;
  if (had) [...ui.reasons.querySelectorAll('[data-k]')].find((el) => el.dataset.k === had)?.focus?.();
}

/** Items of a fixed size have no room for more words, so there the reason opens in the panel. */
const hasRoom = (el) => !el.closest('table, .layout-body-spatial, .is-mini, .tk-mini, .tk-map-preview');

function drawInside(ctx) {
  const { doc, local, screen } = ctx;
  const byPart = Map.groupBy(local.why.pairs, (it) => it.el);
  for (const [el, list] of byPart) {
    // What is in the box where words are typed is saved as words. It comes back when the typing ends.
    if (el.closest('.tk-edit')) continue;
    const box = mk(doc, 'div', 'tk-why');
    const [{ one }] = list;
    const isOpen = () => local.why.open.has(keyOf(one));
    const fill = () => {
      for (const old of box.querySelectorAll('.tk-why-one')) old.remove();
      button.setAttribute('aria-expanded', String(isOpen()));
      if (isOpen()) box.append(...list.map((it) => drawOne(ctx, it)));
    };
    const press = () => {
      if (!hasRoom(el)) {
        screen.body.why.textContent = '';
        screen.body.why.append(...list.map((it) => drawOne(ctx, it, { isLevel: true })));
        return void screen.panels.open('why', button);
      }
      if (isOpen()) local.why.open.delete(keyOf(one));
      else local.why.open.add(keyOf(one));
      fill();
    };
    const isWhole = !one.words && el.classList.contains('is-root');
    const label = say('whyFor', { words: nameOf(ctx, list[0]) });
    const button = barButton(doc, {
      key: `why-${keyOf(one)}`,
      label,
      text: say(isWhole ? 'whyNote' : 'why'),
      run: press,
      cls: 'tk-why-open',
    });
    box.append(button);
    // A press here is not one on the item, and does not start typing in its words.
    for (const type of ['click', 'dblclick', 'pointerdown']) box.addEventListener(type, (ev) => ev.stopPropagation());
    fill();
    const isPart = list[0].item !== el;
    if (isPart && !/^(?:LI|TD|TH)$/.test(el.tagName)) el.after(box);
    else if (el.tagName === 'TR') el.querySelector('td, th')?.append(box);
    else if (el.classList.contains('is-root')) el.insertBefore(box, el.children[1] ?? null);
    else el.append(box);
  }
}

function draw(ctx, { isAnswer = false } = {}) {
  const { ui, hostEl, local } = ctx;
  for (const old of ui.treeHost.querySelectorAll?.('.tk-why') ?? []) old.remove();
  local.why.pairs = whereOf(ctx) === 'none' || ctx.show?.isOn() ? [] : findAll(ctx);
  // Asking how wide the screen is makes the browser lay out the whole note, so only a note with reasons asks.
  const where = local.why.pairs.length > 0 ? placeNow(ctx) : 'none';
  const ids = new Set(local.why.pairs.map((it) => it.one.noteId));
  void askEvidence(ctx, [...ids], () => draw(ctx, { isAnswer: true }));
  if (!isAnswer) void askWriters(ctx);
  const isBeside = where === 'beside' && local.why.pairs.length > 0;
  ui.reasons.hidden = !isBeside;
  hostEl.classList?.toggle('has-reasons', isBeside);
  if (isBeside) return void drawSide(ctx);
  ui.reasons.textContent = '';
  local.why.sign = null;
  if (where === 'inside') drawInside(ctx);
}

/** The rows in More: where the reasons show on this device. */
export function whereRow(ctx, body) {
  const { doc } = ctx;
  const seg = mk(doc, 'div', 'tk-nm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('title'));
  const now = placeNow(ctx);
  for (const place of PLACES.filter((one) => one !== 'beside' || isWide(ctx))) {
    const run = () => ctx.screen.run(() => setWhere(ctx, place));
    seg.append(menuRow(doc, { key: `why-where-${place}`, label: say(place), checked: place === now, run }));
  }
  body.append(menuHeading(doc, say('title')), seg);
}

export function bindReasons(ctx, add) {
  const { doc, ui, hostEl, local } = ctx;
  ctx.showWaiting = () => openWaitingReason(ctx);
  add('reasons', 'tk-note-reasons', ui.middle).hidden = true;
  ui.reasons.setAttribute('role', 'complementary');
  ui.reasons.setAttribute('aria-label', say('title'));
  ui.reasons.tabIndex = 0;
  local.why = {
    pairs: [],
    open: new Set(),
    kept: new Map(),
    writers: new Map(),
    evidence: {},
    sign: null,
    moved: null,
    pressed: 0,
  };
  ctx.drawReasons = () => draw(ctx);
  ui.scroll.addEventListener?.('scroll', () => follow(ctx, ui.scroll, ui.reasons, ['el', 'box']), { passive: true });
  ui.reasons.addEventListener?.('scroll', () => follow(ctx, ui.reasons, ui.scroll, ['box', 'el']), { passive: true });
  // Pressing a part shows its reason, and everything else that a press does still happens.
  ui.treeHost.addEventListener?.('click', ({ target }) => {
    if (ui.reasons.hidden) return;
    const it = local.why.pairs.findLast(({ el }) => el.contains?.(target));
    if (!it?.box) return;
    local.why.pressed = Date.now();
    showReason(ctx, it);
  }, true); // prettier-ignore
  const { ResizeObserver } = doc.defaultView ?? {};
  if (!ResizeObserver) return;
  let was = isWide(ctx);
  new ResizeObserver(() => {
    if (was === isWide(ctx)) return;
    was = isWide(ctx);
    if (whereOf(ctx) === 'beside') draw(ctx);
  }).observe(hostEl);
}
