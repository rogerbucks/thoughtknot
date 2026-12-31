// The tick box beside the title (#3352). It checks the note and what is showing in it, and only the user can use it.

import { icon, menuHeading, menuRow, mk, renderElsewhere } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { buildScopedMaps, isMirroredTopicNode } from './stage2-slash-actions.js';
import { buildMaps } from './stage2-workspace-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { itemCount, quoted, untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteCheck', {
  noteNot: 'Note not checked',
  checkedOf: '{done} of {all} checked',
  checkedOfMore: '{done} of {all} or more checked',
  notLoaded: 'Items not loaded',
  checked: 'Checked',
  notChecked: 'Not checked',
  changedSince: {
    one: '{count} item changed since you looked, so look again.',
    other: '{count} items changed since you looked, so look again.',
  },
  withItems: { one: 'this note and {count} item in it', other: 'this note and {count} items in it' },
  leftOut: { one: '{count} item not showing was left out.', other: '{count} items not showing were left out.' },
  checkedWhat: 'Checked {what}.',
  tookOff: { one: 'Took off {count} check.', other: 'Took off {count} checks.' },
  checkedInNote: 'Checked in this note',
  checkHidden: { one: 'Check the {count} item not showing too', other: 'Check the {count} items not showing too' },
  takeOffTick: { one: 'Take off this tick ({count} item)', other: 'Take off this tick ({count} items)' },
  takeOffAll: { one: 'Take off {count} check', other: 'Take off all {count} checks' },
  separately: {
    one: '{count} item here was checked separately, not by this tick.',
    other: '{count} items here were checked separately, not by this tick.',
  },
  allShowing: {
    one: 'Everything showing is checked. {count} item not showing is not.',
    other: 'Everything showing is checked. {count} items not showing are not.',
  },
  showChecked: 'Show what is checked',
  willLeaveOut: {
    one: '{count} item not showing will be left out.',
    other: '{count} items not showing will be left out.',
  },
  checksAll: 'This checks everything showing in "{title}".',
  checkItems: { one: 'Check {count} item', other: 'Check {count} items' },
  newSince: { one: '{count} new since you checked', other: '{count} new since you checked' },
  withNew: { one: '{text} · {count} new', other: '{text} · {count} new' },
  didNotWork: 'That did not work: {message}',
  onlyYou: 'Only you can check a note, so it is done in ThoughtKnot and not beside an assistant.',
  holdsMore: 'Open "{title}" to check it, because it holds other notes.',
});

const ASK_ABOVE = 10;
const isChecked = (node) => node?.trust_status === 'official';
/** Sentences after each other. Some have nothing to say. */
const together = (...sentences) => sentences.filter(Boolean).join(' ');

/** Every link the screen draws from. An area also shows items that no note holds, which have no stored link. */
function placementsOf(ctx) {
  const raw = buildMaps(ctx.local);
  return [...buildScopedMaps(ctx.local, raw.nodesById, raw.placementsByParent).placementsByParent.values()].flat();
}

/** Every item inside a note, at any depth, once each. Drawings are part of the item they are on. */
export function listInside(nodes, placements, noteId, isCut = false) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const byParent = Map.groupBy(placements, (p) => p.parent_id);
  const found = new Map();
  const missing = new Set();
  const queue = [noteId];
  while (queue.length > 0) {
    for (const p of byParent.get(queue.shift()) || []) {
      const node = byId.get(p.child_id);
      if (p.deleted_at || p.child_id === noteId || node?.kind === 'ink') continue;
      // A very large vault arrives in part, so an item can be known only by its link.
      if (!node) {
        if (isCut) missing.add(p.child_id);
        continue;
      }
      const placedAt = p.created_at || node.created_at || '';
      const known = found.get(node.id);
      if (known) {
        if (placedAt < known.placedAt) known.placedAt = placedAt;
        continue;
      }
      found.set(node.id, { node, placedAt });
      queue.push(node.id);
    }
  }
  return { items: [...found.values()], missing: missing.size };
}

/** What the tick box says. `mixed` is the dash. */
export function readCheckState(nodes, placements, note, isCut = false) {
  const { items, missing } = listInside(nodes, placements, note.id, isCut);
  const done = items.filter((it) => isChecked(it.node)).length;
  const all = items.length + missing;
  // An area's own items have no stored link, so in a very large vault the ones that did not load can't be counted.
  const unsure = isCut && isMirroredTopicNode(note);
  const on = isChecked(note);
  const fresh = on ? items.filter((it) => !isChecked(it.node) && it.placedAt > (note.verified_at || '')).length : 0;
  let state = 'mixed';
  let text = done === all && !unsure ? say('noteNot') : say(unsure ? 'checkedOfMore' : 'checkedOf', { done, all });
  if (all === 0 && on && unsure) text = say('notLoaded');
  if (on && done === all && !unsure) [state, text] = ['true', say('checked')];
  else if (!on && done === 0) [state, text] = ['false', say('notChecked')];
  return { state, text, fresh, missing, inside: items.map((it) => it.node) };
}

/** The items drawn on screen now. A folded note, a closed tab and anything filtered out do not count. */
export function listShowing(treeHost) {
  const ids = new Set();
  for (const el of treeHost.querySelectorAll?.('[data-node-id]') || []) {
    const folded = el.classList?.contains('is-folded');
    // One that shows only its title was not seen.
    const isMini = el.parentElement?.classList?.contains('is-mini');
    if (folded || isMini || el.closest?.('.tk-focus-hidden') || el.getClientRects?.().length === 0) continue;
    ids.add(el.dataset.nodeId);
  }
  return ids;
}

const asItems = (nodes) => nodes.map(({ id, fingerprint }) => ({ id, fingerprint }));

async function send(ctx, path, body) {
  const out = await ctx.userApi()(`${ctx.coreBase()}${path}`, { method: 'POST', body });
  await ctx.loadStage();
  // The check is saved by now, so a failed refresh elsewhere is not a failed check.
  await ctx.onChecked().catch(() => {});
  return out;
}

function changedNote(out) {
  const n = out.changed.length;
  return n > 0 ? say('changedSince', { count: n }) : '';
}

function whatWas(ids, note) {
  if (!ids.includes(note.id)) return itemCount(ids.length);
  return ids.length > 1 ? say('withItems', { count: ids.length - 1 }) : quoted(note);
}

async function putOn(ctx, note, nodes, hidden = 0) {
  const { doc, hostEl } = ctx;
  const out = await send(ctx, '/checks', { note_id: note.id, items: asItems(nodes) });
  const left = hidden > 0 ? say('leftOut', { count: hidden }) : '';
  showUndoToast({
    doc,
    hostEl,
    message: together(say('checkedWhat', { what: whatWas(out.checked, note) }), left, changedNote(out)),
    onUndo: out.checked.length ? undoThis(ctx, out) : null,
  });
}

async function takeOff(ctx, note, nodes = null) {
  const { doc, hostEl } = ctx;
  const out = await send(ctx, '/checks/off', { note_id: note.id, ...(nodes ? { items: asItems(nodes) } : {}) });
  const n = out.unchecked.length;
  showUndoToast({
    doc,
    hostEl,
    message: together(say('tookOff', { count: n }), changedNote(out)),
    onUndo: n > 0 ? undoThis(ctx, out) : null,
  });
}

/** Ticks or unticks one item from its own menu. */
export const toggleOne = (ctx, node) => (isChecked(node) ? takeOff(ctx, node, [node]) : putOn(ctx, node, [node]));

/** Ticks or unticks a row of a table where it stands. It covers the words that the user saw, and nothing newer. */
export async function toggleInTable(ctx, node) {
  if (!ctx.userApi()) return void ctx.setStatus(say('onlyYou'));
  // As in its menu, a note that holds others has its own tick box, which shows what the tick covers.
  if (node.role === 'container') return void ctx.setStatus(say('holdsMore', { title: node.title || untitled() }));
  if (ctx.isChecking) return;
  ctx.isChecking = true;
  // The row stays in sight, also when a filter goes by the tick.
  ctx.local.changedRow = node.id;
  try {
    await ctx.screen.run(() => toggleOne(ctx, node));
  } finally {
    ctx.isChecking = false;
  }
}

function renderQuestion(ctx, screen, body, { text, rows }) {
  const { doc } = ctx;
  body.append(mk(doc, 'p', 'tk-nm-note', text));
  for (const [key, label, fn] of rows) {
    const row = menuRow(doc, { key, label, run: () => screen.run(fn) });
    row.dataset.first = '1';
    body.append(row);
  }
}

/** Lists items by name. Choosing one selects it, or opens the note that it is in. */
function renderList(ctx, screen, body, nodes) {
  const { doc, local } = ctx;
  body.textContent = '';
  body.append(menuHeading(doc, say('checkedInNote')));
  for (const n of nodes) {
    const pick = () => {
      if (!listShowing(ctx.ui.treeHost).has(n.id)) {
        const held = local.placements.find((p) => !p.deleted_at && p.child_id === n.id);
        if (held) ctx.openNote(held.parent_id);
      }
      local.selectedNodeId = n.id;
      ctx.renderStage();
    };
    body.append(menuRow(doc, { key: `checked-${n.id}`, label: n.title || untitled(), run: () => screen.run(pick) }));
  }
}

/** Nothing showing is left to check, so a press is about taking checks off, or about the hidden ones. */
async function askAboutOff(ctx, screen, note, { inside, hidden, open }) {
  const { ids } = await ctx.userApi()(`${ctx.coreBase()}/checks?note_id=${encodeURIComponent(note.id)}`);
  const own = new Set([note.id, ...inside.map((n) => n.id)]);
  const checked = [note, ...inside].filter(isChecked);
  const mine = ids.filter((id) => own.has(id)).length;
  const elsewhere = checked.length - mine;
  if (elsewhere === 0 && hidden.length === 0) return takeOff(ctx, note);
  const { body } = screen;
  const rows = [];
  if (hidden.length > 0) {
    rows.push(['check-hidden', say('checkHidden', { count: hidden.length }), () => putOn(ctx, note, hidden)]);
  }
  if (mine > 0) rows.push(['check-off', say('takeOffTick', { count: ids.length }), () => takeOff(ctx, note)]);
  if (elsewhere > 0) {
    const all = say('takeOffAll', { count: checked.length });
    rows.push(['check-off-all', all, () => takeOff(ctx, note, checked)]);
  }
  const text = elsewhere > 0 ? say('separately', { count: elsewhere }) : say('allShowing', { count: hidden.length });
  open(() => {
    renderQuestion(ctx, screen, body.check, { text, rows });
    const show = menuRow(ctx.doc, {
      key: 'check-show',
      label: say('showChecked'),
      run: () => renderList(ctx, screen, body.check, checked),
    });
    body.check.append(show);
  });
}

async function press(ctx, screen, note, button) {
  const { doc, ui, local } = ctx;
  const { body, panels } = screen;
  const wasOpen = panels.current() === 'check';
  panels.close();
  if (wasOpen) return undefined;
  const open = (draw) => {
    body.check.textContent = '';
    draw();
    // The bar may have been drawn again since the press, so find the button by its key.
    panels.open('check', ui.toolbar.querySelector?.('[data-k="check"]') || button);
  };
  if (!ctx.userApi()) {
    return open(() =>
      renderElsewhere(doc, body.check, { text: say('onlyYou'), url: ctx.checkUrl(note.id), key: 'check-open' }),
    );
  }
  const { inside, missing } = readCheckState(local.nodes, placementsOf(ctx), note, local.isCut?.nodes);
  const showing = listShowing(ui.treeHost);
  const unchecked = inside.filter((n) => !isChecked(n));
  const hidden = unchecked.filter((n) => !showing.has(n.id));
  const now = [note, ...unchecked].filter((n) => !isChecked(n) && (n === note || showing.has(n.id)));
  if (now.length === 0) return askAboutOff(ctx, screen, note, { inside, hidden, open });
  const left = hidden.length + missing;
  const go = () => putOn(ctx, note, now, left);
  if (now.length <= ASK_ABOVE) return go();
  const rest = left > 0 ? say('willLeaveOut', { count: left }) : '';
  open(() => {
    const text = together(say('checksAll', { title: note.title || untitled() }), rest);
    renderQuestion(ctx, screen, body.check, {
      text,
      rows: [['check-go', say('checkItems', { count: now.length }), go]],
    });
  });
}

/** The box itself. It says its state in words, by shape and by colour. */
export function renderCheckBox(ctx, screen, note) {
  const { doc, local } = ctx;
  const { state, text, fresh } = readCheckState(local.nodes, placementsOf(ctx), note, local.isCut?.nodes);
  const b = mk(doc, 'button', `tk-nb tk-nc is-${state}`);
  b.type = 'button';
  b.dataset.k = 'check';
  b.dataset.panel = 'check';
  b.setAttribute('role', 'checkbox');
  b.setAttribute('aria-checked', state);
  const added = fresh > 0 ? say('newSince', { count: fresh }) : '';
  if (added) b.classList.add('has-new');
  b.title = [text, added].filter(Boolean).join('. ');
  b.setAttribute('aria-label', b.title);
  const box = mk(doc, 'span', 'tk-nc-box');
  if (state !== 'false') box.append(icon(doc, state === 'true' ? 'check' : 'dash'));
  b.append(box, mk(doc, 'span', 'tk-nb-text', added ? say('withNew', { text, count: fresh }) : text));
  b.onclick = async (ev) => {
    ev?.stopPropagation?.();
    // A second press before the first is saved would send words that the first has just changed.
    if (ctx.isChecking) return;
    ctx.isChecking = true;
    try {
      await press(ctx, screen, note, b);
    } catch (err) {
      ctx.setStatus?.(say('didNotWork', { message: err.message }));
    } finally {
      ctx.isChecking = false;
    }
  };
  return b;
}
