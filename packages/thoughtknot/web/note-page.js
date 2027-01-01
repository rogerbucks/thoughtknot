// The top of an open note: its tags, fields and words, and one plain line when there is nothing to show (#3357).
// Every note uses it, whether or not it holds others.

import { viewKeptFor } from './all-notes.js';
import { clearFilterOf, groupsIn, leftIn } from './note-options.js';
import { renderExternalRefCard } from './altitude-and-media-ui.js';
import { keptOf } from './kept-ink.js';
import { extractContainerLeadInfo, renderContainerLeadBody } from './container-render-views.js';
import { renderUnifiedMultimediaBody } from './multimedia-block-view.js';
import { isOthers, onlyOthers, othersTitle, renderFacts } from './other-records.js';
import { returnToField } from './note-fields.js';
import { barButton, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { offerWriting } from './note-screen-write.js';
import { canTakeItems, describeNamesake, noteAround } from './note-screen-used.js';
import { isAllAreas } from './research-scope.js';
import { extractNodeTags, renderTagChips } from './tags-ui.js';
import { bindDropAndPasteCapture, showUndoToast } from './uxin-capture-and-tabs.js';
import { allResearch, untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('notePage', {
  nothingMatchesFilter: 'Nothing here matches the filter of this note.',
  clearFilter: 'Clear the filter',
  nothingMatches: 'Nothing here matches.',
  noWords: 'There are no words in this note yet.',
  noItems: 'There are no items in this note yet. Add some, or drop them here.',
  nothingYet: 'Nothing is in this note yet. Add words, photos or notes, or drop them here.',
  addToNote: 'Add to this note',
  add: 'Add',
  cannotHold: "This can't hold other items.",
  openNoteFirst: 'Open a note first, then add it there.',
  gone: 'That note is no longer here. Copy the words if you still need them.',
  copied: 'Copied.',
  copyHand: 'Copy this by hand: {title}',
  notSaved: 'Not saved: {what}',
  titleNotSaved: 'Not saved: "{title}"',
  trySaveAgain: 'Try to save again',
  tryAgain: 'Try again',
  copyWords: 'Copy the words',
  copy: 'Copy',
  letGo: 'Let go of {what}',
  letGoWords: 'Let go of the words',
  discard: 'Discard',
});

/** Whether a note is one that holds others. A plain note becomes one when the first item is put in it. */
export const canHoldItems = (node) => node?.role !== 'element';

/** Pressing the heading of a group selects the group. Its words can be changed once it is selected. */
export function asGroupHeading(title, { depth, select }) {
  title.setAttribute('aria-level', String(Math.min(6, depth + 2)));
  title.tabIndex = 0;
  title.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    select();
  };
}

function blocksOf(node) {
  try {
    const content = typeof node.content_json === 'string' ? JSON.parse(node.content_json) : node.content_json;
    return Array.isArray(content?.blocks) ? content.blocks : [];
  } catch {
    return [];
  }
}

/** The summary that folds away above the items, unless the note's blocks already hold the same words. */
export function summaryOf(node) {
  const lead = canHoldItems(node) ? extractContainerLeadInfo(node) : null;
  const inBlocks = lead && blocksOf(node).some((b) => String(b?.text || '').includes(lead.text));
  return inBlocks ? null : lead;
}

/** Draws the open note's own part. `view` carries what the tree was drawn with: edges, strokes, zone and callbacks. */
export function renderNotePage(doc, node, frame, view) {
  const { callbacks } = view;
  const page = mk(doc, 'div', 'tk-note-page');
  const tags = extractNodeTags(node);
  if (tags.length > 0) {
    page.appendChild(renderTagChips({ doc, tags, readOnly: true, onClickTag: callbacks.onFilterByTag }));
  }
  const fields = frame.classList?.contains('is-root') && !node._virtual && callbacks.renderFields?.(node);
  if (fields) page.appendChild(fields);
  page.append(...[renderFacts(doc, node)].filter(Boolean));
  const rowOf = node.kind === 'row_note' && callbacks.renderRowOf?.(node);
  if (rowOf) page.appendChild(rowOf);
  if (node.kind === 'external_ref') {
    page.appendChild(renderExternalRefCard({ doc, node, callbacks }));
  } else if (node.kind === 'dataset' && callbacks.renderData) {
    page.appendChild(callbacks.renderData(node, { readOnly: view.readOnly }));
  } else if (!node._virtual) {
    // With no blocks, the words here would be the summary a second time.
    const showBlocks = blocksOf(node).length > 0 || !summaryOf(node);
    const body = renderUnifiedMultimediaBody({
      ...view,
      doc,
      node,
      asPage: true,
      showBlocks,
      hasFieldRow: Boolean(fields),
    });
    if (body.children.length > 0) page.appendChild(body);
  }
  if (page.children.length > 0) frame.appendChild(page);
  if (summaryOf(node)) renderContainerLeadBody(doc, node, frame);
}

/** Says why a page is blank and what can be done, once everything has been drawn. */
export function renderNothingHere(ctx, { activeNode, shown, isEmpty, onClearFilter }) {
  const { doc, ui } = ctx;
  // With every group folded nothing is drawn, but the headings say what is there.
  if (activeNode.kind === 'dataset') return;
  if (!isEmpty || groupsIn(ctx, activeNode.id)?.some((group) => group.nodes.length > 0)) return;
  // The row of fields is always there, so by itself it is not something to read.
  const page = ui.treeHost.querySelector?.('.tk-note-page');
  // A note that was just made in a lane has a value already, and is still there to be written in.
  const isJustMade = ctx.local.justMade === activeNode.id;
  const isMore = (el) =>
    !['tk-fields', 'tk-dt-of'].some((cls) => el.classList.contains(cls)) ||
    (!isJustMade && el.querySelector('input, select, textarea'));
  const hasOwn = [...(page?.children || [])].some(isMore) || Boolean(ui.treeHost.querySelector?.('.tk-container-lead'));
  const box = mk(doc, 'div', 'tk-note-none');
  const line = (text) => box.appendChild(mk(doc, 'p', '', text));
  const own = leftIn(ctx, activeNode.id);
  if (own?.all > 0) {
    line(say('nothingMatchesFilter'));
    const run = () => void clearFilterOf(ctx, activeNode.id);
    box.appendChild(
      barButton(doc, { key: 'none-clear-own', label: say('clearFilter'), text: say('clearFilter'), run }),
    );
  } else if (canHoldItems(activeNode) && shown?.hiddenCount > 0) {
    line(say('nothingMatches'));
    if (shown.canClear !== false) {
      box.appendChild(
        barButton(doc, { key: 'none-clear', label: say('clearFilter'), text: say('clearFilter'), run: onClearFilter }),
      );
    }
  } else if (!canHoldItems(activeNode)) {
    if (hasOwn || offerWriting(ctx, activeNode)) return;
    line(say('noWords'));
  } else {
    const canWrite = !hasOwn && offerWriting(ctx, activeNode);
    line(onlyOthers(shown?.others) ?? say(hasOwn || canWrite ? 'noItems' : 'nothingYet'));
    box.appendChild(
      barButton(doc, {
        key: 'none-add',
        label: say('addToNote'),
        text: say('add'),
        iconName: 'add',
        cls: 'is-main',
        run: (el) => ctx.screen.panels.open('add', el),
      }),
    );
  }
  ui.treeHost.appendChild(box);
}

/** Takes what is dropped or pasted anywhere on the page, so the browser never opens the file in place of the app. */
export function acceptDrops(ctx, onCapture) {
  const { local, ui } = ctx;
  const open = () => local.nodes.find((n) => n.id === local.activeContainerId);
  bindDropAndPasteCapture({
    containerEl: ui.scroll,
    getFocusFilter: () => local.focusFilter,
    getTarget: () => {
      const node = open();
      // A research grouping takes new things, as its own frame does, though nothing is moved into one.
      const takes = node && (canHoldItems(node) || canTakeItems(ctx, node));
      return takes ? { containerId: node.id, defaultTopic: node.topic || undefined } : null;
    },
    onCapture,
    onRefused: () => ctx.setStatus(open() ? say('cannotHold') : say('openNoteFirst')),
  });
}

/** Private and research are separate, so words from one never show in the other. */
const unsavedKey = (ctx, id) => `${ctx.coreBase()}/${id}`;

/** The line shown while a title could not be saved. Each one stays until it is saved or let go. */
export const renderUnsaved = (ctx) =>
  [...ctx.local.unsaved].flatMap(([key, it]) => {
    const isHere = key.startsWith(unsavedKey(ctx, ''));
    it.show?.(isHere);
    return isHere ? renderOneUnsaved(ctx, key, it) : [];
  });

const gone = () => say('gone');
const short = (words) => (words.length > 80 ? `${words.slice(0, 80)}...` : words);

function renderOneUnsaved(ctx, key, unsaved) {
  const { doc, local } = ctx;
  // A note can have more than one, when saving fails again.
  const which = unsaved.step ?? unsaved.edit?.step ?? unsaved.id;
  const drop = () => {
    local.unsaved.delete(key);
    unsaved.drop?.();
    ctx.renderStage();
  };
  const again = async () => {
    if (unsaved.again) return void (await unsaved.again());
    // Read the note again first, because its version may be what was out of date.
    await ctx.loadStage();
    if (!unsaved.edit) return void (await ctx.saveTitle(unsaved.id, unsaved.title));
    if (!local.nodes.some((n) => n.id === unsaved.id)) return void ctx.setStatus(gone());
    if (local.activeContainerId !== unsaved.id) ctx.openNote(unsaved.id);
    // The line goes once the words are in a box again, and not before.
    if (!(await ctx.editWords(unsaved.id, { from: unsaved }))) return;
    local.unsaved.delete(key);
    // The new box keeps them from here on.
    unsaved.drop?.();
  };
  const copy = async () => {
    try {
      await globalThis.navigator.clipboard.writeText(unsaved.title);
      ctx.setStatus(say('copied'));
    } catch {
      ctx.setStatus(say('copyHand', { title: unsaved.title }));
    }
  };
  const words = mk(
    doc,
    'span',
    'tk-note-unsaved',
    unsaved.what ? say('notSaved', { what: unsaved.what }) : say('titleNotSaved', { title: short(unsaved.title) }),
  );
  words.setAttribute('role', 'alert');
  words.title = unsaved.why;
  return [
    words,
    ...ctx.reasonOf(unsaved),
    barButton(doc, {
      key: `unsaved-again-${which}`,
      label: say('trySaveAgain'),
      text: say('tryAgain'),
      run: () => void again(),
    }),
    // A line has no words to copy.
    ...(unsaved.what
      ? []
      : [
          barButton(doc, {
            key: `unsaved-copy-${which}`,
            label: say('copyWords'),
            text: say('copy'),
            run: () => void copy(),
          }),
        ]),
    barButton(doc, {
      key: `unsaved-drop-${which}`,
      label: unsaved.what ? say('letGo', { what: unsaved.what }) : say('letGoWords'),
      text: say('discard'),
      run: drop,
    }),
  ];
}

const MAX_STEPS = 50;

/** Where Back goes: the note this one was opened from, or the one that holds it. */
export function backTo(ctx, trail = ctx.screen.lastView?.trail || []) {
  const { local } = ctx;
  const step = local.steps.at(-1);
  if (step && step.to === local.activeContainerId) {
    if (isAllAreas(step.from)) return { id: step.from, title: allResearch() };
    const from = local.nodes.find((n) => n.id === step.from && !n.deleted_at);
    // From the other records of a topic, which are no note.
    if (isOthers(step.from)) return { id: step.from, title: othersTitle(step.from) };
    if (from) return { id: from.id, title: from.title || untitled() };
  }
  // It was opened from another screen, so going back goes there.
  if (local.cameFrom?.id === local.activeContainerId) return { title: local.cameFrom.title, run: local.cameFrom.run };
  return trail.at(-2) || null;
}

/** Keeps the way back. A jump up the path that skips it starts again from there. */
function recordStep(local, id, back) {
  const last = local.steps.at(-1);
  if (last && last.to !== local.activeContainerId) local.steps = [];
  if (back) {
    const at = local.steps.findLastIndex((s) => s.from === id);
    local.steps = at > -1 ? local.steps.slice(0, at) : [];
  } else if (id !== local.activeContainerId) {
    local.steps = [...local.steps, { from: local.activeContainerId, to: id }].slice(-MAX_STEPS);
  }
}

/** The note to open for this one: for a drawing the note where it shows, and otherwise the note itself. */
function drawnOn(local, id) {
  if (local.nodes.find((n) => n.id === id)?.kind !== 'ink') return id;
  const on = local.edges.find((e) => e.kind === 'annotates' && e.from_id === id && !e.deleted_at)?.to_id;
  if (!on || keptOf(local.nodes.find((n) => n.id === id))?.as === 'page') return on ?? id;
  return noteAround(local, on)?.id ?? on;
}

/** Opens a note at its top. Going back returns to the same place, with the item that was opened still selected. */
export function openNote(ctx, opened, back) {
  const { local, ui } = ctx;
  const id = drawnOn(local, opened);
  // A drawing is no page. It opens where it is, and is selected there.
  if (id !== opened) local.wantSpot = opened;
  const plain = local.nodes.find((n) => n.id === id)?.role === 'element';
  // Whatever way the user leaves a note, what they were typing in it is saved and put away.
  if (id !== local.activeContainerId) void ctx.stopEditing?.();
  recordStep(local, id, back);
  if (id !== local.activeContainerId) local.openedAt = Date.now();
  local.leftAt.set(local.activeContainerId, { top: ui.scroll.scrollTop, item: plain ? id : null });
  const was = (back && local.leftAt.get(id)) || { top: 0, item: null };
  Object.assign(local, {
    activeContainerId: id,
    selectedNodeId: was.item,
    picked: null,
    activeOverride: viewKeptFor(local, id),
    returnTop: was.top,
    writeNext: back ? null : id,
  });
  ui.scroll.scrollTop = 0;
  ctx.renderStage();
}

/** Puts the page back where it was, once it has been drawn. The keyboard carries on from the item that was opened. */
export function arrive(ctx) {
  const { local, ui } = ctx;
  returnToField(ctx);
  if (local.returnTop === null) return;
  ui.scroll.scrollTop = local.returnTop;
  local.returnTop = null;
  (ui.treeHost.querySelector?.('.is-selected') || ui.scroll).focus?.({ preventScroll: true });
}

/**
 * Saves a title. If that fails, the words are kept on screen until they are saved, copied or let go. `from` is the title
 * that the user changed: another one that came in while they typed is not replaced without a word.
 */
export async function saveTitle(ctx, id, title, from = null) {
  const { local } = ctx;
  const key = unsavedKey(ctx, id);
  const node = local.nodes.find((n) => n.id === id);
  const zone = ctx.getZone();
  if (!node) {
    // What was kept for it is not tried again. The user can copy it, or let it go.
    const waits = local.unsaved.get(key);
    if (waits) {
      waits.why = gone();
      ctx.titleIsNotSaved(id, from, title, gone(), zone);
    }
    return void ctx.setStatus(gone());
  }
  const was = from ?? node.title ?? '';
  try {
    await ctx.asStep(async () => {
      // A change that this one waited for can have given the note a new version.
      const now = local.nodes.find((n) => n.id === id);
      if (!now) throw new Error(gone());
      if (now.title === title) {
        ctx.titleIsSaved(id, zone);
        return void (local.unsaved.delete(key) && ctx.renderStage());
      }
      const own = local.ownWrites.get(key);
      if ((now.title ?? '') !== was && !(own?.title === now.title && own.was === was) && own?.tried !== now.title)
        throw new Error(`It was changed to "${now.title}" meanwhile.`);
      // If this one fails, a title typed meanwhile still starts from what is there now.
      local.ownWrites.set(key, { was: title, title: now.title, tried: title });
      await ctx.api(`${ctx.coreBase()}/nodes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { expected_rev: now.rev, patch: { title } },
      });
      local.ownWrites.set(key, { was, title });
      local.unsaved.delete(key);
      ctx.titleIsSaved(id, zone);
      await ctx.loadStage();
      const other = describeNamesake(ctx, id, title);
      if (other)
        showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, ...other, onUndo: undoThis(ctx), durationMs: 10_000 });
    });
  } catch (err) {
    // In the other vault nothing is wrong with it. It goes on when this one is opened again.
    const isWaiting = zone !== ctx.getZone();
    local.unsaved.set(key, {
      id,
      title,
      from: was,
      why: err.message,
      isWaiting,
      drop: () => ctx.titleIsSaved(id, zone),
    });
    ctx.titleIsNotSaved(id, was, title, err.message, zone);
    ctx.renderStage();
  }
}
