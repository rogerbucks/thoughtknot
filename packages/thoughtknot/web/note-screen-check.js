// The tick box beside the title (#3352). It checks the note and what is showing in it, and only the user can use it.

import { icon, menuHeading, menuRow, mk, renderElsewhere } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { buildScopedMaps, isMirroredTopicNode } from './stage2-slash-actions.js';
import { buildMaps } from './stage2-workspace-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteCheck', {
  onlyYou: 'Only you can check a note, so it is done in ThoughtKnot and not beside an assistant.',
  holdsMore: 'Open "{title}" to check it, because it holds other notes.',
});

const ASK_ABOVE = 10;
const isChecked = (node) => node?.trust_status === 'official';
const count = (n) => `${n} ${n === 1 ? 'item' : 'items'}`;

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
  let text = done === all && !unsure ? 'Note not checked' : `${done} of ${all}${unsure ? ' or more' : ''} checked`;
  if (all === 0 && on && unsure) text = 'Items not loaded';
  if (on && done === all && !unsure) [state, text] = ['true', 'Checked'];
  else if (!on && done === 0) [state, text] = ['false', 'Not checked'];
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
  return n > 0 ? ` ${count(n)} changed since you looked, so look again.` : '';
}

function whatWas(ids, note) {
  if (!ids.includes(note.id)) return count(ids.length);
  return ids.length > 1 ? `this note and ${count(ids.length - 1)} in it` : `"${note.title || 'Untitled'}"`;
}

async function putOn(ctx, note, nodes, hidden = 0) {
  const { doc, hostEl } = ctx;
  const out = await send(ctx, '/checks', { note_id: note.id, items: asItems(nodes) });
  const left = hidden > 0 ? ` ${count(hidden)} not showing ${hidden === 1 ? 'was' : 'were'} left out.` : '';
  showUndoToast({
    doc,
    hostEl,
    message: `Checked ${whatWas(out.checked, note)}.${left}${changedNote(out)}`,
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
    message: `Took off ${n} ${n === 1 ? 'check' : 'checks'}.${changedNote(out)}`,
    onUndo: n > 0 ? undoThis(ctx, out) : null,
  });
}

/** Ticks or unticks one item from its own menu. */
export const toggleOne = (ctx, node) => (isChecked(node) ? takeOff(ctx, node, [node]) : putOn(ctx, node, [node]));

/** Ticks or unticks a row of a table where it stands. It covers the words that the user saw, and nothing newer. */
export async function toggleInTable(ctx, node) {
  if (!ctx.userApi()) return void ctx.setStatus(say('onlyYou'));
  // As in its menu, a note that holds others has its own tick box, which shows what the tick covers.
  if (node.role === 'container') return void ctx.setStatus(say('holdsMore', { title: node.title || 'Untitled' }));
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
  body.append(menuHeading(doc, 'Checked in this note'));
  for (const n of nodes) {
    const pick = () => {
      if (!listShowing(ctx.ui.treeHost).has(n.id)) {
        const held = local.placements.find((p) => !p.deleted_at && p.child_id === n.id);
        if (held) ctx.openNote(held.parent_id);
      }
      local.selectedNodeId = n.id;
      ctx.renderStage();
    };
    body.append(menuRow(doc, { key: `checked-${n.id}`, label: n.title || 'Untitled', run: () => screen.run(pick) }));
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
    rows.push(['check-hidden', `Check the ${count(hidden.length)} not showing too`, () => putOn(ctx, note, hidden)]);
  }
  if (mine > 0) rows.push(['check-off', `Take off this tick (${count(ids.length)})`, () => takeOff(ctx, note)]);
  if (elsewhere > 0) {
    const all = `Take off all ${checked.length} checks`;
    rows.push(['check-off-all', all, () => takeOff(ctx, note, checked)]);
  }
  const text =
    elsewhere > 0
      ? `${count(elsewhere)} here ${elsewhere === 1 ? 'was' : 'were'} checked separately, not by this tick.`
      : `Everything showing is checked. ${count(hidden.length)} not showing ${hidden.length === 1 ? 'is' : 'are'} not.`;
  open(() => {
    renderQuestion(ctx, screen, body.check, { text, rows });
    const show = menuRow(ctx.doc, {
      key: 'check-show',
      label: 'Show what is checked',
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
  const rest = left > 0 ? ` ${count(left)} not showing will be left out.` : '';
  open(() => {
    const text = `This checks everything showing in "${note.title || 'Untitled'}".${rest}`;
    renderQuestion(ctx, screen, body.check, { text, rows: [['check-go', `Check ${count(now.length)}`, go]] });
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
  const added = fresh > 0 ? `${fresh} new since you checked` : '';
  if (added) b.classList.add('has-new');
  b.title = [text, added].filter(Boolean).join('. ');
  b.setAttribute('aria-label', b.title);
  const box = mk(doc, 'span', 'tk-nc-box');
  if (state !== 'false') box.append(icon(doc, state === 'true' ? 'check' : 'dash'));
  b.append(box, mk(doc, 'span', 'tk-nb-text', added ? `${text} · ${fresh} new` : text));
  b.onclick = async (ev) => {
    ev?.stopPropagation?.();
    // A second press before the first is saved would send words that the first has just changed.
    if (ctx.isChecking) return;
    ctx.isChecking = true;
    try {
      await press(ctx, screen, note, b);
    } catch (err) {
      ctx.setStatus?.(`That did not work: ${err.message}`);
    } finally {
      ctx.isChecking = false;
    }
  };
  return b;
}
