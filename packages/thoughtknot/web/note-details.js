// The Details panel of a note or an item (#3669): what it is, where it is, when it changed and whether it is checked, in
// plain words, with its tags. What is stored of it is under Technical details.

import { itemCount, untitled } from './common-words.js';
import { mk } from './note-screen-menus.js';
import { goToItem, holdersOf, isGroup, usesOf } from './note-screen-used.js';
import { openUsed } from './note-used-list.js';
import { region } from './region.js';
import { renderTagEditor } from './tags-ui.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteDetails', {
  none: 'Select an item to see its details.',
  what: 'What',
  note: 'Note',
  notes: 'Note with items',
  group: 'Group',
  drawing: 'Drawing',
  table: 'Table',
  media: 'Photo, sound or video',
  where: 'In',
  nowhere: 'In no other note',
  more: { one: 'and {count} more', other: 'and {count} more' },
  holds: 'Holds',
  empty: 'No items yet',
  added: 'Added',
  changed: 'Last changed',
  byAssistant: '{day}, by an assistant',
  check: 'Check',
  checked: 'Checked on {day}',
  checkedOnly: 'Checked',
  notChecked: 'Not checked yet',
  used: 'Linked',
  uses: { one: '{count} link or mention', other: '{count} links or mentions' },
  tags: 'Tags',
  technical: 'Technical details',
  technicalWhy: 'How this is stored. Useful when you report a problem.',
});

/** More notes than this are counted, and "Where it is used" lists them all. */
const MOST_NAMED = 4;
const KINDS = { section: 'group', ink: 'drawing', media: 'media', image: 'media', data_table: 'table' };

/** What something is, in a word or two. A kind that has no words here says its own name. */
function whatItIs(node, count) {
  if (isGroup(node)) return say('group');
  if (Object.hasOwn(KINDS, node.kind)) return say(KINDS[node.kind]);
  if (count > 0 || node.role === 'container') return say('notes');
  if (['note', 'items', 'page', 'container'].includes(node.kind)) return say('note');
  const own = String(node.kind || '').replaceAll('_', ' ').trim(); // prettier-ignore
  return own ? own[0].toUpperCase() + own.slice(1) : say('note');
}

const dayOf = (instant) => region().dayOfInstant(instant);

function checkOf(node) {
  if (node.trust_status !== 'official') return say('notChecked');
  const day = dayOf(node.verified_at);
  return day ? say('checked', { day }) : say('checkedOnly');
}

/** Up to this width the panel lies over the note, so what a press in it opens would be behind it. */
const OVER_THE_NOTE = 960;

function linkTo(ctx, text, key, run) {
  const el = mk(ctx.doc, 'button', 'tk-details-go', text);
  el.type = 'button';
  el.dataset.k = key;
  el.dir = 'auto';
  el.onclick = () => {
    if (ctx.doc.defaultView?.innerWidth <= OVER_THE_NOTE) ctx.closeDetails();
    run();
  };
  return el;
}

/** The notes that it is in, each to go to. */
function placesFor(ctx, node) {
  const holders = holdersOf(ctx.local, node.id);
  if (holders.length === 0) return [say('nowhere')];
  const named = holders
    .slice(0, MOST_NAMED)
    .map((holder) =>
      linkTo(ctx, holder.title || untitled(), `details-in-${holder.id}`, () => goToItem(ctx, node.id, holder)),
    );
  return holders.length > MOST_NAMED ? [...named, say('more', { count: holders.length - MOST_NAMED })] : named;
}

function factsOf(ctx, node) {
  const { local } = ctx;
  const inside = local.placements.filter((p) => !p.deleted_at && p.parent_id === node.id).length;
  const { linked, inText } = usesOf(local, node.id);
  const count = linked + inText.length;
  const changed = dayOf(node.updated_at);
  return [
    ['what', [whatItIs(node, inside)]],
    ['where', placesFor(ctx, node)],
    ...(inside > 0 || node.role === 'container' ? [['holds', [inside > 0 ? itemCount(inside) : say('empty')]]] : []),
    ...(count > 0
      ? [['used', [linkTo(ctx, say('uses', { count }), 'details-used', () => openUsed(ctx, node, ctx.screen.moreButton()))]]] // prettier-ignore
      : []),
    ['check', [checkOf(node)]],
    ['changed', [node.updated_by_kind === 'ai' && changed ? say('byAssistant', { day: changed }) : changed]],
    ['added', [dayOf(node.created_at)]],
  ].filter(([, parts]) => parts.some(Boolean));
}

/** The record as it is stored. It is written out when it is opened, because it can be long. */
function technical(ctx, node) {
  const { doc, local } = ctx;
  const box = mk(doc, 'details', 'tk-details-technical');
  const summary = mk(doc, 'summary', '', say('technical'));
  summary.dataset.k = 'details-technical';
  box.append(summary);
  const fill = () => {
    if (!box.open || box.children.length > 1) return;
    const pre = mk(doc, 'pre', 'code-box', JSON.stringify(node, null, 2));
    pre.tabIndex = 0;
    pre.dir = 'ltr';
    box.append(mk(doc, 'p', '', say('technicalWhy')), pre);
  };
  // It stays as it was when the screen is drawn again.
  box.open = local.isTechnicalOpen === true;
  box.ontoggle = () => {
    local.isTechnicalOpen = box.open;
    fill();
  };
  fill();
  return box;
}

/** Fills the panel for what is selected, or for the note itself. */
export function renderDetails(ctx, targetEl, node, callbacks) {
  const { doc, local } = ctx;
  targetEl.textContent = '';
  const box = mk(doc, 'div', 'tk-details');
  targetEl.append(box);
  if (!node) return void box.append(mk(doc, 'p', '', say('none')));
  const title = mk(doc, 'h3', '', node.title || untitled());
  title.dir = 'auto';
  const list = mk(doc, 'dl', '');
  for (const [key, parts] of factsOf(ctx, node)) {
    const value = mk(doc, 'dd', '');
    value.append(...parts.map((one) => (typeof one === 'string' ? mk(doc, 'span', '', one) : one)));
    list.append(mk(doc, 'dt', '', say(key)), value);
  }
  box.append(title, list, mk(doc, 'h4', '', say('tags')));
  renderTagEditor({ doc, targetEl: box, node, allTags: local.tags, callbacks });
  box.append(technical(ctx, node));
}

/** Shows beside the note what belongs to the item that is chosen, or else to the note itself. */
export function renderInspectorPanel(ctx, nodesById, activeNode) {
  if (!ctx.inspectorEl || ctx.screen.host.isPanelTaken?.()) return;
  const saveTags = async (at, opts) => {
    await ctx.asStep(() => ctx.api(`${ctx.coreBase()}/nodes/${at}`, opts));
    await ctx.loadStage();
  };
  const node = nodesById.get(ctx.local.selectedNodeId) || (activeNode?._virtual ? null : activeNode) || null;
  renderDetails(ctx, ctx.inspectorEl, node, {
    onFilterByTag: (tag) => ctx.onFilterByTag(tag),
    onAddTag: (id, tag) => saveTags(`${encodeURIComponent(id)}/tags`, { method: 'POST', body: { tags: [tag] } }),
    onRemoveTag: (id, tag) =>
      saveTags(`${encodeURIComponent(id)}/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' }),
  });
}
