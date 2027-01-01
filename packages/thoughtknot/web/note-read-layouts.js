// What the layouts for arranging and reading add to a note once its items are drawn (#3631). The items are the same as in
// a list, with all that belongs to them: a gallery and a main item with others beside it are only styles, a fold-out list
// starts with every item closed, and a checklist does too and has a tick before each.

import { fullTextButton, isTitlesOnly, keepFocus, setOpenInAll } from './all-notes.js';
import { placeFor } from './item-size.js';
import { dressCards } from './note-cards.js';
import { canBeDone, isDone, isWorkedOut, setDone } from './note-done.js';
import { isShownInWords } from './note-embed-line.js';
import { itemsIn } from './note-options.js';
import { ownBody, slotsOf } from './note-lanes.js';
import { barButton, focusKey, icon, mk } from './note-screen-menus.js';
import { idIn } from './note-screen-map.js';
import { isAllAreas } from './research-scope.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('read-layouts', {
  openAll: 'Open all',
  foldAll: 'Fold all',
  count: '{done} of {all} done',
  done: 'Done: {name}',
  workedOut: 'Done: {name}. A formula works this out',
  add: 'Add something to do',
  untitled: 'Untitled',
});

const own = (frame) => slotsOf(ownBody(frame) ?? { children: [] }).filter((el) => el.classList?.contains('tk-slot'));
const headOf = (slot) => slot.querySelector('.tk-container-head, .tk-element-head, .tk-ext-ref-head');

function dressFolds(ctx, frame, bar) {
  const { local, doc } = ctx;
  const slots = own(frame).filter((slot) => placeFor(slot));
  if (isAllAreas(frame.dataset.nodeId)) bar.append(barButton(doc, fullTextButton(ctx)));
  if (slots.length < 2) return;
  const paths = slots.map((slot) => `${frame.dataset.placementPath}/${placeFor(slot).id}`);
  const all = (key, isOpen) => {
    const run = () => {
      keepFocus(ctx, `${key}-${frame.dataset.nodeId}`);
      // An item that is closed to start with is in this list while it is open.
      if (isTitlesOnly(local)) setOpenInAll(local, paths, isOpen);
      else for (const path of paths) local.collapsedIds[isOpen ? 'add' : 'delete'](path);
      ctx.renderStage();
    };
    bar.append(barButton(doc, { key: `${key}-${frame.dataset.nodeId}`, label: say(key), text: say(key), run }));
  };
  all('openAll', true);
  all('foldAll', false);
}

function tickFor(ctx, node) {
  const { doc } = ctx;
  const [now, isFixed] = [isDone(ctx, node), isWorkedOut(ctx, node)];
  const b = mk(doc, 'button', `tk-tick${now ? ' is-done' : ''}`);
  Object.assign(b, { type: 'button', disabled: isFixed || !ctx.userApi() });
  b.dataset.k = `done-${node.id}`;
  b.setAttribute('role', 'checkbox');
  b.setAttribute('aria-checked', String(now));
  const name = node.title || say('untitled');
  b.setAttribute('aria-label', say(isFixed ? 'workedOut' : 'done', { name }));
  if (isFixed) b.title = say('workedOut', { name });
  const box = mk(doc, 'span', 'tk-tick-box');
  if (now) box.append(icon(doc, 'check'));
  b.append(box);
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    void setDone(ctx, node, !now);
  };
  return b;
}

function drawCount(ctx, nodes, bar) {
  const done = nodes.filter((node) => isDone(ctx, node)).length;
  const { number } = region();
  const words = say('count', { done: number(done), all: number(nodes.length) });
  const line = mk(ctx.doc, 'progress', 'tk-done-bar');
  Object.assign(line, { max: Math.max(1, nodes.length), value: done });
  line.setAttribute('aria-hidden', 'true');
  const count = mk(ctx.doc, 'span', 'tk-done-count', words);
  // These are words of the app, and the note can be read the other way.
  count.dir = 'auto';
  bar.append(count, line);
}

/** One line for something new, which stays there for the next one. */
function drawAdd(ctx) {
  const { doc, local } = ctx;
  // Each note keeps what is typed in it.
  const drafts = (local.toDoDrafts ??= new Map());
  const draft = `${ctx.coreBase()}/${local.activeContainerId}`;
  const box = mk(doc, 'input', 'tk-nm-input tk-done-add');
  Object.assign(box, { type: 'text', placeholder: say('add'), autocomplete: 'off', value: drafts.get(draft) ?? '' });
  box.setAttribute('aria-label', say('add'));
  box.dataset.k = 'done-add';
  box.onclick = (ev) => ev?.stopPropagation?.();
  box.oninput = () => drafts.set(draft, box.value);
  box.onkeydown = (ev) => {
    const title = box.value.trim();
    if (ev.key !== 'Enter' || ev.isComposing || !title) return;
    ev.preventDefault();
    ev.stopPropagation();
    box.value = '';
    drafts.delete(draft);
    let isAdded = false;
    const add = async () => {
      await ctx.addThing('create_element', { kind: 'note', title });
      isAdded = true;
    };
    // The next one can be typed at once, so the new one is not chosen.
    void ctx.screen.run(add, { stays: true }).then(() => {
      if (isAdded) ctx.selectItem(null);
      else if (!drafts.get(draft)) {
        // What was typed is not lost with it.
        drafts.set(draft, title);
        ctx.renderStage();
      }
      focusKey(ctx, 'done-add');
    });
  };
  return box;
}

function dressChecklist(ctx, frame, bar) {
  const { local } = ctx;
  const byId = new Map(local.nodes.map((node) => [node.id, node]));
  const seen = [];
  for (const slot of own(frame)) {
    const node = byId.get(placeFor(slot) && idIn(slot));
    const head = canBeDone(node) && headOf(slot);
    if (!head) continue;
    seen.push(node);
    slot.classList.toggle('is-done', isDone(ctx, node));
    head.insertBefore(tickFor(ctx, node), head.firstChild);
  }
  // With a filter on, or a group that is folded, the count is still of all that is in the note.
  const all = itemsIn(ctx, frame.dataset.nodeId).filter(canBeDone);
  const nodes = all.length > 0 ? all : seen;
  if (nodes.length > 0) drawCount(ctx, nodes, bar);
  const isOpen = frame.classList.contains('is-root') && !byId.get(frame.dataset.nodeId)?._virtual;
  if (isOpen && ctx.userApi()) frame.append(drawAdd(ctx));
}

/** How many items are in the main column's side, so that a long main item does not push those apart. */
function dressMain(frame) {
  ownBody(frame)?.style.setProperty?.('--tk-beside', String(Math.max(1, own(frame).length - 1)));
}

const TYPED_IN = "[contenteditable='true'], textarea";

/** Names the item whose words are typed in, and those around it. A gallery shows all of its words then. */
function nameTyping({ ui }, at) {
  for (const el of ui.treeHost.querySelectorAll?.('.is-typing-in') ?? []) el.classList.remove('is-typing-in');
  if (!at?.matches?.(TYPED_IN) || !ui.treeHost.contains?.(at)) return;
  for (let el = at.closest('.tk-element'); el; el = el.parentElement?.closest('.tk-element'))
    el.classList.add('is-typing-in');
}

/** The styles can't look for this themselves: with :has() in them, each change on the screen takes long (#3940). */
export function watchTyping(ctx) {
  ctx.ui.treeHost.addEventListener?.('focusin', (ev) => nameTyping(ctx, ev.target));
  ctx.ui.treeHost.addEventListener?.('focusout', () => nameTyping(ctx, null));
}

/** Adds what belongs to these layouts, in every note on the screen that shows as one. */
export function showReadLayouts(ctx) {
  const { ui, doc } = ctx;
  // What had the focus can be gone, or be drawn again.
  nameTyping(ctx, doc.activeElement);
  const framesOf = (mode) =>
    [...(ui.treeHost.querySelectorAll?.(`.layout-${mode}`) ?? [])].filter(
      (el) => !isShownInWords(el) && !el.classList.contains('is-folded'),
    );
  framesOf('main').forEach(dressMain);
  for (const mode of ['fold', 'checklist'])
    for (const frame of framesOf(mode)) {
      const bar = mk(doc, 'div', 'tk-read-bar');
      if (mode === 'checklist') dressChecklist(ctx, frame, bar);
      else dressFolds(ctx, frame, bar);
      if (bar.children.length > 0) frame.insertBefore(bar, ownBody(frame));
    }
  // Slides show every item.
  if (ctx.show?.how !== 'slides') for (const frame of framesOf('flashcards')) dressCards(ctx, frame);
}
