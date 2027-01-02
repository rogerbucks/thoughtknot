// A note as Markdown text (#3337, section 14), made on this device from what the note shows: its words, its fields, its
// links, and everything inside it under headings. What has no place in plain text is counted, so the user hears of it.

import { Mistake, isEmptyValue } from './field-values.js';
import { dataOf, extractUnifiedBlocks, formatDataValue, isMediaBlockPrivacyBlocked } from './multimedia-block-view.js';
import { readEmbed } from './note-embed-line.js';
import { isLive, learnPlaces, placeNow, screenOf } from './note-embed-places.js';
import { fieldsFor, inWords, nameFields, rawOf } from './note-fields-data.js';
import { columnsOf, inOrder, matching } from './note-options.js';
import { untitled } from './common-words.js';
import { CHECKED, NAME } from './note-rules.js';
import { summaryOf } from './note-page.js';
import { safeObj, usesOf } from './note-screen-used.js';
import { buildMaps } from './stage2-scope.js';
import { buildScopedMaps } from './stage2-slash-actions.js';
import { plainTables } from './text-table.js';
import { extractNodeTags } from './tags-ui.js';
import { placesShown, showsOthers, showsRows } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteAsText', {
  file: 'File',
  yes: 'Yes',
  no: 'No',
  gone: 'Something that was shown here is not there now.',
  above: 'It is above in full.',
  tags: 'Tags: {tags}',
  linked: 'Linked with: {notes}',
});
/** What is not in the text. */
const sayLeft = wordsFor('notInText', {
  notLoaded: 'items that may be missing, because there are more notes than the screen can load',
  filtered: { one: '{count} item that a filter hides', other: '{count} items that a filter hides' },
  locked: { one: '{count} part marked private', other: '{count} parts marked private' },
  tables: { one: 'the text of {count} item in a table', other: 'the text of {count} items in a table' },
  dataTables: { one: 'the rows of {count} data table', other: 'the rows of {count} data tables' },
  files: { one: '{count} photo or file kept on this device', other: '{count} photos and files kept on this device' },
  gone: {
    one: '{count} thing shown in the words that is no longer there',
    other: '{count} things shown in the words that are no longer there',
  },
  drawings: { one: '{count} drawing', other: '{count} drawings' },
  highlights: { one: '{count} highlight', other: '{count} highlights' },
  look: 'the layout, sizes and colours',
});

const DEEPEST = 6;
const oneLine = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const nameOf = (node) => oneLine(node.title) || untitled();
const isOnWeb = (src) => /^https?:\/\//i.test(String(src ?? '')) && URL.canParse(src);
/** A name that is not read as a link, a picture or bold. */
const plain = (text) => text.replace(/[\\[\]*_`|<>]/g, '\\$&');

const ORDERS = {
  tabs: (p) => p.tab_order ?? p.order_idx ?? 0,
  columns: (p) => (Number.isInteger(p.col) ? p.col : 0) * 1e6 + (p.order_idx || 0),
};

/** The items of a note as it shows them: in its own order, and without what its own filter hides. */
function itemsOf(ctx, node, layout, maps, left) {
  // What the open view shows from elsewhere is in no place of this note.
  const isFromElsewhere = showsOthers(ctx.local, node.id) && !showsRows(ctx, node);
  const all = isFromElsewhere ? placesShown(ctx.local, node.id) : (maps.placementsByParent.get(node.id) ?? []);
  const places = all.filter((p) => !p.deleted_at);
  const at = ORDERS[layout] ?? ((p) => p.order_idx || 0);
  const own = [...places].sort((a, b) => at(a) - at(b) || (a.id < b.id ? -1 : 1));
  const nodes = inOrder(ctx, node.id, own, maps.nodesById)
    .map((p) => maps.nodesById.get(p.child_id))
    .filter((one) => one && !one.deleted_at && one.kind !== 'ink');
  const fits = matching(ctx, node.id, nodes);
  const shown = fits ? nodes.filter((one) => fits.has(one.id)) : nodes;
  left.filtered += nodes.length - shown.length;
  return shown;
}

function valueOf(node, field) {
  const raw = rawOf(node, field);
  return raw instanceof Mistake || isEmptyValue(raw) ? '' : oneLine(inWords(field, raw));
}

/** An address as it is, with only what would end the link early written another way. */
const addressOf = (src) => new URL(src).href.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

const listed = (rows) =>
  rows.map(([name, value]) => `- **${plain(oneLine(name))}:** ${plain(oneLine(value))}`).join('\n');
const listedData = (data) => listed(Object.entries(data).map(([name, value]) => [name, formatDataValue(value)]));

/** The words of an item, in the order in which its page shows them. */
function wordsOf(node, left, zone) {
  const lead = summaryOf(node);
  const isBlank = !(safeObj(node.content_json).blocks?.length > 0);
  return [...(lead && isBlank ? [] : blockWords(node, left, zone)), ...(lead ? [lead.text] : [])];
}

function blockWords(node, left, zone) {
  const content = safeObj(node.content_json);
  const blocks = Array.isArray(content.blocks) ? content.blocks.filter((b) => b && typeof b === 'object') : [];
  if (blocks.length === 0) {
    if (content.filename || content.mime) left.files += 1;
    return [content.note || content.text || content.summary || content.body || ''];
  }
  return blocks.map((block) => {
    // As on the page, where an older block with a private address is locked too.
    const isLocked = isMediaBlockPrivacyBlocked(block, { activeZone: zone });
    if (isLocked) left.locked += 1;
    if (isLocked) return '';
    // A map in the note is among its links.
    if (block.type === 'map_chip') return '';
    if (block.type === 'data') {
      const name = oneLine(block.title || block.label);
      return [name && `**${plain(name)}**`, listedData(dataOf(block)) || block.text].filter(Boolean).join('\n\n');
    }
    if (typeof block.text === 'string') return block.text;
    const name = plain(oneLine(block.caption || block.alt || block.title || block.filename || say('file')));
    if (isOnWeb(block.src)) return `${block.type === 'image' ? '!' : ''}[${name}](${addressOf(block.src)})`;
    left.files += 1;
    return '';
  });
}

function tableOf(ctx, note, nodes) {
  const cols = [NAME, ...columnsOf(ctx, note, nodes)];
  const cell = (text) => plain(text) || ' ';
  const value = (node, col) => {
    if (col === NAME) return nameOf(node);
    if (col === CHECKED) return node.trust_status === 'official' ? say('yes') : say('no');
    return valueOf(node, col);
  };
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [
    line(cols.map((col) => cell(oneLine(col.name)))),
    line(cols.map(() => '---')),
    ...nodes.map((node) => line(cols.map((col) => cell(value(node, col))))),
  ].join('\n');
}

/** Stands before and after what is shown, until there is one empty line there. */
const APART = '\uE000';
const AROUND = /\n*\uE000\n*/g;
const FENCE = /^\s*(?:```|~~~)/;
/** What is shown inside something that is shown, as deep as on the page. */
const DEEPEST_SHOWN = 2;

/**
 * Words with what they show in place of each line that stands for it (#3459): a table for a table, a board or a chart, and
 * a quote for a note. `inside` are the notes around it, because one that shows itself would never end.
 */
function withShown(job, text, inside) {
  let isCode = false;
  return plainTables(text)
    .split('\n')
    .map((line) => {
      if (FENCE.test(line)) isCode = !isCode;
      const place = isCode ? null : readEmbed(line);
      return place ? `${APART}${shownPlace(job, place, inside)}${APART}` : line;
    })
    .join('\n')
    .replace(AROUND, '\n\n')
    .trim();
}

function shownPlace(given, { id, as, kept }, inside) {
  const got = placeNow(given.ctx, { id, kept });
  // One that shows another version than the note has now is copied as it shows.
  // Only the places on the screen are known from the start.
  const isUnknown = !given.isOld && !inside.includes(id) && Boolean(given.ctx.userApi()) && (!got || Boolean(got.why));
  if (isUnknown) given.unknown.push({ id, kept });
  const isOther = Boolean(got?.node) && !isLive(got);
  const ctx = isOther ? screenOf(given.ctx, got) : given.ctx;
  const job = isOther ? { ...given, ctx, raw: buildMaps(ctx.local), isOld: true } : given;
  const { raw, left, zone } = job;
  const node =
    (kept && !isOther && !given.isOld) || ['gone', 'new'].includes(got?.state) ? null : raw.nodesById.get(id);
  if (!node || node.deleted_at) {
    // One that is still to be asked for is not known to be gone.
    if (!isUnknown) left.gone += 1;
    return `*${say('gone')}*`;
  }
  const name = `**${plain(nameOf(node))}**`;
  // As on the page, where an older version has only the names of what is shown inside it.
  if (given.isOld || inside.includes(id) || inside.length > DEEPEST_SHOWN) return name;
  if (as !== 'card') {
    const items = itemsOf(ctx, node, 'table', raw, left);
    if (items.length === 0) return name;
    left.tables += items.length;
    return `${name}\n\n${tableOf(ctx, node, items)}`;
  }
  const words = wordsOf(node, left, zone)
    .map((text) => withShown(job, text.replace(/\r\n?/g, '\n').trim(), [...inside, id]))
    .filter(Boolean);
  return [name, ...words].join('\n\n').replace(/^/gm, '> ').replace(/^> $/gm, '>');
}

/** The text of the open note, and how much of each kind is not in it. */
export function noteAsMarkdown(ctx, root, layoutMode) {
  const { local } = ctx;
  const raw = buildMaps(local);
  const maps = buildScopedMaps(local, raw.nodesById, raw.placementsByParent);
  const left = { filtered: 0, files: 0, locked: 0, tables: 0, repeats: 0, gone: 0 };
  const job = { ctx, raw, left, zone: ctx.getZone(), unknown: [] };
  const seen = new Set();
  const parts = [];
  const add = (node, depth) => {
    const heading = `${'#'.repeat(Math.min(DEEPEST, depth))} ${plain(nameOf(node))}`;
    // An item can be in more than one note, and a note can hold a note that holds it.
    if (seen.has(node.id)) {
      left.repeats += 1;
      return void parts.push(heading, `*${say('above')}*`);
    }
    seen.add(node.id);
    parts.push(heading);
    const values = fieldsFor(ctx, [node])
      .map((field) => [field, valueOf(node, field)])
      .filter(([, value]) => value);
    const { fields, mapChips } = extractUnifiedBlocks(node, { nodesById: maps.nodesById, edges: local.edges });
    const tags = extractNodeTags(node);
    if (tags.length > 0) parts.push(say('tags', { tags: tags.map((tag) => plain(tag)).join(', ') }));
    parts.push(listed(values.map(([field, value]) => [field.name, value])));
    // What the page shows that is not a field of the user's.
    parts.push(listedData(nameFields(ctx, node, fields, { hasFieldRow: true })));
    parts.push(
      ...wordsOf(node, left, job.zone).map((text) => withShown(job, text.replace(/\r\n?/g, '\n').trim(), [node.id])),
    );
    const { linksTo, linkedFrom } = node._virtual ? { linksTo: [], linkedFrom: [] } : usesOf(local, node.id);
    const linked = [
      ...new Set([...linksTo.map((one) => one.node), ...linkedFrom.map((one) => one.node), ...mapChips].map(nameOf)),
    ];
    if (linked.length > 0) parts.push(say('linked', { notes: linked.map(plain).join(', ') }));
    if (node.role !== 'container') return;
    const layout = node === root ? layoutMode : (node.default_layout ?? 'flow');
    const items = itemsOf(ctx, node, layout, maps, left);
    if (layout === 'table' && items.length > 0) {
      left.tables += items.length;
      return void parts.push(tableOf(ctx, node, items));
    }
    for (const item of items) add(item, depth + 1);
  };
  add(root, 1);
  return { text: `${parts.filter(Boolean).join('\n\n')}\n`, left, ids: seen, unknown: job.unknown };
}

const MOST_ROUNDS = 10;
/** The same, after asking what the places show that are not on the screen. One can have others in its words. */
export async function wholeAsMarkdown(ctx, root, layoutMode) {
  for (let i = 0; i < MOST_ROUNDS; i += 1) {
    const made = noteAsMarkdown(ctx, root, layoutMode);
    if (made.unknown.length === 0) return made;
    await learnPlaces(ctx, made.unknown);
  }
  return noteAsMarkdown(ctx, root, layoutMode);
}

/** What is not in the text, in words. */
export function notInMarkdown(ctx, { left, ids }) {
  const { edges, marks = [], isCut } = ctx.local;
  const drawings = new Set(
    edges.filter((e) => !e.deleted_at && e.kind === 'annotates' && ids.has(e.to_id)).map((e) => e.from_id),
  ).size;
  const dataTables = ctx.local.nodes.filter((n) => n.kind === 'dataset' && ids.has(n.id)).length;
  const highlights = marks.filter((one) => !one.drawing && ids.has(one.node_id)).length;
  const some = (key, count) => count > 0 && sayLeft(key, { count });
  return [
    (isCut?.nodes || isCut?.placements) && sayLeft('notLoaded'),
    some('filtered', left.filtered),
    some('locked', left.locked),
    some('tables', left.tables),
    some('dataTables', dataTables),
    some('files', left.files),
    some('gone', left.gone),
    some('drawings', drawings),
    some('highlights', highlights),
    sayLeft('look'),
  ].filter(Boolean);
}
