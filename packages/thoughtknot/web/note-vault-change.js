// Goes from the notes of one vault to those of the other. Everything that is about the notes of the first one is closed
// and let go of at once, so the screen is empty until the notes of the other one are there.

import { leaveTables } from './data-table-model.js';
import { stopDrawing } from './note-pen-off.js';
import { whenReleased } from './note-fields-data.js';
import { settle } from './note-screen-ink-pick.js';
import { barButton, mk } from './note-screen-menus.js';
import { forgetMenu } from './side-bar-menu.js';
import { stopPainting } from './note-theme-painter.js';
import { showTimeline } from './note-timeline.js';
import { createStage2LocalState } from './stage2-fallback.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-vault-change', {
  opening: 'Opening your notes.',
  failed: 'Your notes could not be opened. {why}',
  again: 'Try again',
  locked: 'These private notes are locked.',
  unlock: 'Unlock',
});

/**
 * What stays: words that are typed and not saved, each kept under the address of its own vault, saves that are on their
 * way, and choices about the screen itself. Anything new is let go of unless it is named here.
 */
const STAYS = new Set([
  ...[
    'unsaved',
    'fieldDrafts',
    'formulaDrafts',
    'blankFields',
    'toDoDrafts',
    'ownWrites',
    'dataTables',
    'researchDrafts',
  ],
  ...['optionsSaved', 'timelineSaved', 'inkVisibility', 'inspectorTab', 'detailsOpen', 'pens', 'ink', 'hl', 'find'],
]);

function clearLocal({ local, ownParts }) {
  const fresh = createStage2LocalState();
  for (const key of Object.keys(local)) {
    if (STAYS.has(key) || ownParts.has(key)) continue;
    if (key in fresh) local[key] = fresh[key];
    else delete local[key];
  }
  leaveTables(local);
  const { queue, saving, isSaving, waiting } = local.ink;
  clearTimeout(local.ink.resting);
  Object.assign(local.ink, fresh.ink, { queue, saving, isSaving, waiting });
  Object.assign(local.hl, { picked: null, chosen: null, placing: null, isSizing: false, isHeld: false });
}

/** An empty note area with `parts` in it, and nothing around it that is about a note. */
export function showNoNote(ctx, ...parts) {
  const { hostEl, ui, local } = ctx;
  showTimeline(ctx, { id: null, _virtual: true }, false);
  for (const host of [ui.treeHost, ui.inkSvg, ui.minimapHost, ui.itemBar, ui.pressHost, ui.reasons])
    if (host) host.textContent = '';
  for (const host of [ui.itemBar, ui.markBar, ui.inkBox, ui.sizer, ui.pressHost, ui.reasons])
    if (host) host.hidden = true;
  hostEl.classList?.remove('has-reasons');
  Object.assign(local.why, { pairs: [], sign: null, moved: null });
  ui.treeHost.append(...parts);
}

/** What has begun, such as a value that was typed just now and waits for its turn to be saved. */
const goingOn = (ctx) => {
  const { ink, editing, closing, ...local } = ctx.local;
  const typed = [editing?.closed, closing?.closed, whenReleased(ctx)];
  const saves = [
    local.makingRows,
    local.optionsSaved,
    local.timelineSaved,
    local.arranging,
    local.catchingUp,
    local.watcherSaved,
    ink.queue,
    ink.saving,
  ];
  return Promise.allSettled([...typed, ...saves, ctx.undoing, ctx.settled()]);
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Before the other vault is chosen: closes what is open, and resolves when everything that was begun is saved where it
 * belongs. It waits no longer than `maxMs`, for a server that does not answer.
 */
async function leaveVault(ctx, { maxMs = 3000 } = {}) {
  const { doc, hostEl, local, screen, side } = ctx;
  // A name that is typed in the side bar is saved as well.
  if ((side?.frame ?? hostEl).contains?.(doc.activeElement)) doc.activeElement.blur?.();
  void ctx.stopEditing();
  // The menu that the vault is chosen in can take the end of the press.
  ctx.endPress?.();
  if (local.ink.resting) void settle(ctx);
  ctx.show.stop();
  stopPainting(ctx);
  local.ink.full?.close();
  stopDrawing(ctx);
  screen.find.forget();
  screen.panels.close({ refocus: false });
  forgetMenu(ctx);
  ctx.quickLook.hide();
  ctx.slashPalette.close();
  const until = Date.now() + maxMs;
  do {
    await Promise.race([goingOn(ctx), pause(Math.max(0, until - Date.now()))]);
    // One that waited for another begins only now.
    await pause(0);
  } while (ctx.isSaving() && Date.now() < until);
}

/** Right after the other vault was chosen: lets go of the notes of the first one. `drawBars` draws the bars with no note. */
function enterVault(ctx, drawBars) {
  const { doc, hostEl, ui, local, screen } = ctx;
  local.renderer?.cancel();
  screen.panels.close({ refocus: false });
  clearLocal(ctx);
  forgetMenu(ctx);
  // The panel of a row would keep that row.
  delete screen.fill['data-row'];
  // The words of comments belong to the notes that are gone, though the list itself is a part of the screen.
  Object.assign(local, { comments: [], commenting: null });
  ctx.steps = {};
  for (const el of hostEl.querySelectorAll?.('.tk-undo-toast, .tk-place-menu, .tk-tl-words, dialog') ?? []) {
    // What lies over an open dialog, such as a file that is not stored yet, moves out of it first.
    if (el.open) el.close?.();
    el.remove();
  }
  const kept = new Set(Object.values(ui));
  for (const body of Object.values(screen.body))
    if (![...body.children].some((el) => kept.has(el))) body.textContent = '';
  for (const host of [ui.groupingsHost, ui.searchHost]) host.textContent = '';
  drawBars();
  showNoNote(ctx, mk(doc, 'p', 'muted', say('opening')));
}

/** Both halves of it, for a screen that was just built. What its parts made for themselves stays, because they hold on to it. */
export function vaultChange(ctx, drawBars) {
  const plain = createStage2LocalState();
  ctx.ownParts = new Set(Object.keys(ctx.local).filter((key) => !(key in plain)));
  return { leaveVault: (how) => leaveVault(ctx, how), enterVault: () => enterVault(ctx, drawBars) };
}

/** The notes could not be read, and there are none on the screen yet. */
export function sayNotOpened(ctx, err, again) {
  const { unlock } = ctx.screen.host;
  if (err.code === 'locked' && unlock) {
    const open = barButton(ctx.doc, { key: 'unlock', label: say('unlock'), text: say('unlock'), run: unlock });
    open.classList.add('tk-less-btn', 'is-main');
    return showNoNote(ctx, mk(ctx.doc, 'p', '', say('locked')), open);
  }
  const button = barButton(ctx.doc, { key: 'open-again', label: say('again'), text: say('again'), run: again });
  return showNoNote(ctx, mk(ctx.doc, 'p', '', say('failed', { why: err.message })), button);
}
