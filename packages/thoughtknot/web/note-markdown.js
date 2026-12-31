// A note as Markdown text (#3337, section 14), made on this device from what the note shows: its words, its fields, its
// links, and everything inside it under headings. What has no place in plain text is counted, so the user hears of it.

import { Mistake, isEmptyValue } from './field-values.js';
import { fieldsFor, inWords, rawOf } from './note-fields-data.js';
import { columnsOf, inOrder, matching } from './note-options.js';
import { CHECKED, NAME } from './note-rules.js';
import { safeObj, usesOf } from './note-screen-used.js';
import { buildMaps } from './stage2-scope.js';
import { buildScopedMaps } from './stage2-slash-actions.js';
import { isOpenBlock } from './note-words.js';

const DEEPEST = 6;
const oneLine = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const nameOf = (node) => oneLine(node.title) || 'Untitled';
const isOnWeb = (src) => /^https?:\/\//i.test(String(src ?? ''));
/** A name that is not read as a link, a picture or bold. */
const plain = (text) => text.replace(/[\\[\]*_`|<>]/g, '\\$&');

const ORDERS = {
  tabs: (p) => p.tab_order ?? p.order_idx ?? 0,
  columns: (p) => (Number.isInteger(p.col) ? p.col : 0) * 1e6 + (p.order_idx || 0),
};

/** The items of a note as it shows them: in its own order, and without what its own filter hides. */
function itemsOf(ctx, node, layout, maps, left) {
  const places = (maps.placementsByParent.get(node.id) ?? []).filter((p) => !p.deleted_at);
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

function wordsOf(node, left) {
  const content = safeObj(node.content_json);
  const blocks = Array.isArray(content.blocks) ? content.blocks.filter((b) => b && typeof b === 'object') : [];
  if (blocks.length === 0) {
    if (content.filename || content.mime) left.files += 1;
    return [content.note || content.text || content.summary || content.body || ''];
  }
  return blocks.map((block) => {
    const isLocked = !isOpenBlock(node, { ...block, type: 'text' });
    if (isLocked) left.locked += 1;
    if (isLocked) return '';
    if (typeof block.text === 'string') return block.text;
    const name = plain(oneLine(block.caption || block.alt || block.title || block.filename || 'File'));
    if (isOnWeb(block.src)) return `${block.type === 'image' ? '!' : ''}[${name}](${encodeURI(decodeSafe(block.src))})`;
    left.files += 1;
    return '';
  });
}

const decodeSafe = (src) => {
  try {
    return decodeURI(src);
  } catch {
    return src;
  }
};

function tableOf(ctx, note, nodes) {
  const cols = [NAME, ...columnsOf(ctx, note, nodes)];
  const cell = (text) => plain(text) || ' ';
  const value = (node, col) => {
    if (col === NAME) return nameOf(node);
    if (col === CHECKED) return node.trust_status === 'official' ? 'Yes' : 'No';
    return valueOf(node, col);
  };
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [
    line(cols.map((col) => cell(oneLine(col.name)))),
    line(cols.map(() => '---')),
    ...nodes.map((node) => line(cols.map((col) => cell(value(node, col))))),
  ].join('\n');
}

/** The text of the open note, and how much of each kind is not in it. */
export function noteAsMarkdown(ctx, root, layoutMode) {
  const { local } = ctx;
  const raw = buildMaps(local);
  const maps = buildScopedMaps(local, raw.nodesById, raw.placementsByParent);
  const left = { filtered: 0, files: 0, locked: 0, tables: 0, repeats: 0 };
  const seen = new Set();
  const parts = [];
  const add = (node, depth) => {
    const heading = `${'#'.repeat(Math.min(DEEPEST, depth))} ${plain(nameOf(node))}`;
    // An item can be in more than one note, and a note can hold a note that holds it.
    if (seen.has(node.id)) {
      left.repeats += 1;
      return void parts.push(heading, '*It is above in full.*');
    }
    seen.add(node.id);
    parts.push(heading);
    const values = fieldsFor(ctx, [node])
      .map((field) => [field, valueOf(node, field)])
      .filter(([, value]) => value);
    if (values.length > 0)
      parts.push(values.map(([f, value]) => `- **${plain(oneLine(f.name))}:** ${plain(value)}`).join('\n'));
    parts.push(...wordsOf(node, left).map((text) => text.replace(/\r\n?/g, '\n').trim()));
    const { linksTo, linkedFrom } = node._virtual ? { linksTo: [], linkedFrom: [] } : usesOf(local, node.id);
    const linked = [...new Set([...linksTo, ...linkedFrom].map((one) => nameOf(one.node)))];
    if (linked.length > 0) parts.push(`Linked with: ${linked.map(plain).join(', ')}`);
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
  return { text: `${parts.filter(Boolean).join('\n\n')}\n`, left, ids: seen };
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What is not in the text, in words. */
export function notInMarkdown(ctx, { left, ids }) {
  const { edges, marks = [], isCut } = ctx.local;
  const drawings = new Set(
    edges.filter((e) => !e.deleted_at && e.kind === 'annotates' && ids.has(e.to_id)).map((e) => e.from_id),
  ).size;
  const highlights = marks.filter((one) => !one.drawing && ids.has(one.node_id)).length;
  return [
    (isCut?.nodes || isCut?.placements) &&
      'items that may be missing, because there are more notes than the screen can load',
    left.filtered > 0 && `${count(left.filtered, 'item')} that a filter hides`,
    left.locked > 0 && `${count(left.locked, 'part')} marked private`,
    left.tables > 0 && `the text of ${count(left.tables, 'item')} in a table`,
    left.files > 0 && `${count(left.files, 'photo or file', 'photos and files')} kept on this device`,
    drawings > 0 && count(drawings, 'drawing'),
    highlights > 0 && count(highlights, 'highlight'),
    'the layout, sizes and colours',
  ].filter(Boolean);
}
