// Zero-dependency Unified Multi-media Block Renderer (#3120).
// Shared by Notes, Comments, Data, and Media records: renders rich text, images, files,
// audio/video clips, derived_from OCR/transcript drawer, element-attached ink, structured data fields,
// and embedded Map chips while enforcing Tier 1 / Tier 2 privacy boundaries.

import { findDerivedNodesForMedia, renderDerivedMediaDrawer } from './altitude-and-media-ui.js';
import { renderMarkdownBody } from './markdown-body.js';
import { renderAttachedInkBadge } from './multimedia-ink-badge.js';
import { drawSketch } from './note-sketch.js';
import { UNIFIED_BLOCK_KINDS } from './block-kinds.js';
import { firstWords, isOpenBlock } from './note-words.js';
import { say, sayLocked } from './multimedia-block-words.js';

export { UNIFIED_BLOCK_KINDS };
const INTERNAL_PROP_KEYS = new Set(['tags', 'captured_via', 'mime', 'grouping_mode', 'scoped_grouping_id', 'ink_tool']);
const DATA_META_KEYS = new Set(['type', 'privacy_tier', 'label', 'title', 'caption', 'fields', 'data', 'text']);

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

function decodeSafeOnce(val) {
  try {
    return decodeURIComponent(val);
  } catch {
    return val.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
}

function hasPrivatePathSegment(raw) {
  if (typeof raw !== 'string' || !raw) return false;
  let cur = raw;
  for (let i = 0; i <= 4; i += 1) {
    const normalized = cur.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
    if (/(?:^|\/)private(?:\/|$|[?#])/.test(normalized)) return true;
    const next = decodeSafeOnce(cur);
    if (next === cur) break;
    cur = next;
  }
  return false;
}

function isSafeBrowserMediaUrl(raw) {
  if (raw === null || raw === undefined || raw === '') return true;
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/[\0\r\n]/.test(trimmed)) return false;
  if (/^data:image\/svg\+xml/i.test(trimmed)) return false;
  if (/^data:(?:image|audio|video)\//i.test(trimmed)) return true;
  if (/^https:\/\//i.test(trimmed)) return true;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false;
  let cur = trimmed;
  for (let i = 0; i <= 4; i += 1) {
    const normalized = cur.replace(/\\/g, '/');
    if (/(?:^|\/)\.\.(?:\/|$|[?#])/.test(normalized)) return false;
    const next = decodeSafeOnce(cur);
    if (next === cur) break;
    cur = next;
  }
  return true;
}

/** Returns true if a media block belongs to Tier 1 private storage and must be blocked in a Tier 2 research view. */
export function isMediaBlockPrivacyBlocked(block, { activeZone = 'research' } = {}) {
  if (activeZone === 'private') return false;
  const tier = String(block?.privacy_tier || '').toLowerCase();
  if (tier === 'tier1_private' || tier === 'private' || tier === 'tier1') return true;
  return ['src', 'url', 'path', 'href'].some((key) => hasPrivatePathSegment(block?.[key]));
}

/**
 * Where the app's own copy of a file is. Only code can name it, because what is stored can't have a symbol. So an address
 * that was written in a note, by an assistant or anyone else, never becomes something to press.
 */
const OWN_FILE = Symbol('own-file');

/** Saves a file to the device. It is never opened in the app, because it can carry a script. */
function saveLink(doc, href, name, words, cls = '') {
  const link = mk(doc, 'a', cls, words);
  link.href = href;
  link.setAttribute('download', name || '');
  link.title = say('save');
  return link;
}

/** Normalizes any Note, Comment, Data, or Media node into unified multi-media blocks, fields, and map chips. */
export function extractUnifiedBlocks(node, { nodesById = new Map(), edges = [], inkStrokes = [], file = null } = {}) {
  const content = safeJson(node?.content_json);
  const props = safeJson(node?.properties_json);
  const blocks = [];
  /** Which part of the note each block of words is, so that it can be changed where it is drawn. */
  const wordKeys = new Map();

  if (Array.isArray(content.blocks) && content.blocks.length > 0) {
    for (const [i, b] of content.blocks.entries()) {
      if (b && typeof b === 'object' && b.type) blocks.push(b);
      if (isOpenBlock(node, b)) wordKeys.set(b, `b${i}`);
    }
  } else {
    const text = content.note || content.text || content.summary || content.body || '';
    if (text) blocks.push({ type: 'rich_text', text });
    if (text) wordKeys.set(blocks[0], firstWords(node));
    if (content.filename || content.mime) {
      const mime = String(content.mime || '');
      const filename = content.filename || '';
      const more = {
        filename,
        mime,
        size: Number(content.size) || 0,
        path: content.path,
        href: content.href,
        [OWN_FILE]: file,
      };
      const src = file || content.src || content.url || '';
      const type = /^(image|audio|video)\//.exec(mime)?.[1] ?? 'file';
      const name = filename || node.title;
      if (!file && safeJson(node.representations).original) {
        // It is kept, and this window may not open it.
        blocks.push({ ...more, type: 'file', filename: name, isElsewhere: true });
      } else if (type === 'image') blocks.push({ ...more, type, src, alt: name || say('image') });
      else if (type === 'file') {
        blocks.push({ ...more, type, filename: filename || `${name || 'attachment'}${content.ending ?? ''}`, src });
      } else {
        const said = name || say(type);
        // An item with a file of its own is called after it already.
        blocks.push({ ...more, type, src, title: file ? null : said, name: said });
      }
    }
  }

  // Structured data fields from content_json.fields / content_json.data + custom properties_json
  const fields = {};
  if (content.fields && typeof content.fields === 'object' && !Array.isArray(content.fields)) {
    Object.assign(fields, content.fields);
  }
  if (content.data && typeof content.data === 'object' && !Array.isArray(content.data)) {
    Object.assign(fields, content.data);
  }
  for (const [k, v] of Object.entries(props)) {
    if (!INTERNAL_PROP_KEYS.has(k) && !k.startsWith('_') && v !== undefined && v !== null && typeof v !== 'object') {
      if (!(k in fields)) fields[k] = v;
    }
  }

  // Embedded Map chips referenced by this Note/Comment/Data record
  const mapChips = [];
  const seenMaps = new Set();
  const addMapChip = (mapId) => {
    if (!mapId || seenMaps.has(mapId)) return;
    const m = nodesById.get(mapId);
    if (m && !m.deleted_at && (m.kind === 'map' || m.default_layout === 'spatial')) {
      seenMaps.add(mapId);
      mapChips.push(m);
    }
  };
  if (Array.isArray(content.map_refs)) {
    for (const mid of content.map_refs) addMapChip(mid);
  }
  for (const b of blocks) {
    if (b.type === 'map_chip' && b.map_id) addMapChip(b.map_id);
  }
  for (const e of edges) {
    if (e.deleted_at) continue;
    if (e.from_id === node.id && (e.kind === 'cites' || e.kind === 'links_to' || e.kind === 'annotates')) {
      addMapChip(e.to_id);
    }
  }

  // Element-attached Ink strokes anchored specifically to this node
  const attachedInkNodeIds = new Set(
    edges
      .filter((e) => !e.deleted_at && e.kind === 'annotates' && e.anchor_space === 'element' && e.to_id === node.id)
      .map((e) => e.from_id),
  );
  const attachedStrokes = inkStrokes.filter((s) => !s.deleted_at && attachedInkNodeIds.has(s.ink_node_id));

  // Derived OCR / transcript nodes linked via derived_from
  const derivedItems = findDerivedNodesForMedia(node.id, nodesById, edges);

  return { blocks, wordKeys, fields, mapChips, attachedStrokes, derivedItems };
}

const FILES = new Set(['image', 'audio', 'video', 'file']);
/** Before files were kept, what was dropped, pasted or attached had a name with nothing behind it. */
const isNameOnly = (block) =>
  FILES.has(block.type) &&
  Boolean(block.filename) &&
  !block.isElsewhere &&
  !block[OWN_FILE] &&
  ['src', 'url', 'path', 'href'].every((key) => !block[key]);

const fileChip = (doc, { filename, mime, size, [OWN_FILE]: href }) => {
  const parts = [
    filename || say('attachment'),
    !href && mime,
    size && say('kb', { size: Math.max(1, Math.round(size / 1024)) }),
  ];
  const words = `📎 ${parts.filter(Boolean).join(' · ')}`;
  return href ? saveLink(doc, href, filename, words, 'tk-mm-file-chip') : mk(doc, 'div', 'tk-mm-file-chip', words);
};

function renderMediaBlock(doc, block, { activeZone }) {
  if (isMediaBlockPrivacyBlocked(block, { activeZone })) {
    const locked = mk(doc, 'div', 'tk-mm-privacy-lock', sayLocked(sayLocked.has(block.type) ? block.type : 'file'));
    locked.setAttribute('data-privacy-blocked', 'true');
    return locked;
  }
  if (block.type === 'rich_text' || block.type === 'text') {
    return renderMarkdownBody(doc, block.text || '', 'tk-element-body tk-mm-text');
  }
  if (isNameOnly(block) || block.isElsewhere) {
    const box = mk(doc, 'div', 'tk-mm-name-only');
    const why = block.isElsewhere ? say('elsewhere') : say('onlyName');
    box.append(fileChip(doc, block), mk(doc, 'p', 'tk-mm-missing', why));
    return box;
  }
  if (block.type === 'image') {
    const fig = mk(doc, 'figure', 'tk-mm-figure');
    const img = mk(doc, 'img', 'tk-mm-image');
    img.setAttribute('loading', 'lazy');
    if (isSafeBrowserMediaUrl(block.src)) img.setAttribute('src', block.src || '');
    img.setAttribute('alt', block.alt || block.caption || say('picture'));
    // Its name still says what was there, and where to look for it.
    img.onerror = () => {
      const name =
        block.alt ||
        block.caption ||
        String(block.src || '')
          .split('/')
          .at(-1) ||
        say('aPhoto');
      img.hidden = true;
      // It is there, and this browser can't show its kind, such as a photo straight from an iPhone.
      const canSave = block[OWN_FILE] && block.mime === 'image/heic';
      const words = canSave ? `${say('cantShow', { name })} ` : say('notFound', { name });
      const line = mk(doc, 'p', 'tk-mm-missing', words);
      if (canSave) line.appendChild(saveLink(doc, block[OWN_FILE], name, say('saveIt')));
      fig.insertBefore(line, img);
    };
    fig.appendChild(img);
    if (block.caption) fig.appendChild(mk(doc, 'figcaption', 'muted', block.caption));
    return fig;
  }
  if (block.type === 'audio' || block.type === 'video') {
    const box = mk(doc, 'div', `tk-mm-av tk-mm-${block.type}`);
    if (block.title) box.appendChild(mk(doc, 'div', 'tk-mm-av-title', block.title));
    const mediaEl = mk(doc, block.type, 'tk-mm-media-el');
    mediaEl.setAttribute('controls', 'true');
    if (block.name) mediaEl.setAttribute('aria-label', block.name);
    // A sound is only fetched when it is played. A video shows its first picture.
    mediaEl.setAttribute('preload', block.type === 'audio' ? 'none' : 'metadata');
    if (block.src && isSafeBrowserMediaUrl(block.src)) mediaEl.setAttribute('src', block.src);
    box.appendChild(mediaEl);
    return box;
  }
  if (block.type === 'file') {
    return fileChip(doc, block);
  }
  if (block.type === 'data') {
    const grid = renderDataFieldsGrid(doc, dataOf(block));
    if (!grid && block.text === undefined) return null;
    const wrap = mk(doc, 'div', 'tk-mm-data-block');
    if (block.title || block.label) wrap.appendChild(mk(doc, 'div', 'tk-mm-data-title', block.title || block.label));
    if (grid) wrap.appendChild(grid);
    else wrap.appendChild(renderMarkdownBody(doc, block.text, 'tk-mm-text'));
    return wrap;
  }
  return null;
}

/** The names and values that a block of data shows. */
export function dataOf(block) {
  const isGiven = (part) => part && typeof part === 'object' && !Array.isArray(part);
  if (isGiven(block.fields)) return block.fields;
  if (isGiven(block.data)) return block.data;
  return Object.fromEntries(Object.entries(block).filter(([k, v]) => !DATA_META_KEYS.has(k) && (v ?? null) !== null));
}

export function formatDataValue(val) {
  if (val !== null && typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function renderDataFieldsGrid(doc, fields) {
  const entries = Object.entries(fields);
  if (entries.length === 0) return null;
  const grid = mk(doc, 'dl', 'tk-mm-fields');
  for (const [k, v] of entries) {
    const row = mk(doc, 'div', 'tk-mm-field-row');
    row.appendChild(mk(doc, 'dt', 'tk-mm-field-key', k));
    row.appendChild(mk(doc, 'dd', 'tk-mm-field-val', formatDataValue(v)));
    grid.appendChild(row);
  }
  return grid;
}

/**
 * Renders the unified multi-media body for Notes, Comments, Data, and Media elements.
 * Combines prose, images, files, audio/video, derived_from OCR/transcript drawer,
 * object-attached ink annotations, structured data fields, and embedded Map chips.
 */
export function renderUnifiedMultimediaBody({
  doc = globalThis.document,
  node,
  activeZone = 'research',
  nodesById = new Map(),
  edges = [],
  inkStrokes = [],
  inkVisible = true,
  callbacks = {},
  asPage = false, // The open note: fields come first, and its drawings are already on the page.
  showBlocks = true,
  hasFieldRow = false, // Its fields stand in a row of their own, where they can be changed.
}) {
  const file = callbacks.fileUrl?.(node) ?? null;
  const { blocks, wordKeys, fields, mapChips, attachedStrokes, derivedItems } = extractUnifiedBlocks(node, {
    nodesById,
    edges,
    inkStrokes,
    file,
  });

  const container = mk(doc, 'div', `tk-mm-unified tk-mm-kind-${node.kind || 'note'}`);
  const fieldsEl = renderDataFieldsGrid(doc, callbacks.nameFields?.(node, fields, { hasFieldRow }) ?? fields);
  if (fieldsEl && asPage) container.appendChild(fieldsEl);
  for (const b of showBlocks ? blocks : []) {
    if (b.type === 'map_chip') continue;
    const rendered = renderMediaBlock(doc, b, { activeZone });
    if (rendered && wordKeys.has(b)) rendered.dataset.words = wordKeys.get(b);
    if (rendered) container.appendChild(rendered);
  }
  const sketch = drawSketch(doc, node, { isPage: Boolean(asPage) });
  if (sketch) container.appendChild(sketch);

  if (fieldsEl && !asPage) container.appendChild(fieldsEl);

  if (mapChips.length > 0) {
    const chipsRow = mk(doc, 'div', 'tk-mm-map-chips');
    for (const mapNode of mapChips) {
      const chip = mk(doc, 'button', 'tk-map-chip', `🗺️ ${mapNode.title || mapNode.id}`);
      chip.type = 'button';
      chip.dataset.names = mapNode.id;
      chip.onclick = (ev) => {
        ev.stopPropagation();
        callbacks.onJumpToNode?.(mapNode.id);
      };
      chipsRow.appendChild(chip);
    }
    container.appendChild(chipsRow);
  }

  const inkBadge = renderAttachedInkBadge(doc, attachedStrokes, { visible: inkVisible });
  if (inkBadge && !asPage) container.appendChild(inkBadge);

  // Without the file nothing was read from it, though an older drop wrote that it would be. A kept file speaks for itself.
  const isWaiting = ({ node: one }) => String(safeJson(one.content_json).text).startsWith('Pending local ');
  // Words that were typed on the card do not bring the file back.
  const files = blocks.filter(({ type }) => FILES.has(type));
  const isSettled = (one) => one.isElsewhere || isNameOnly(one) || (file && one.src === file);
  const isAlone = files.length > 0 && files.every(isSettled) && derivedItems.every(isWaiting);
  if (!isAlone && (node.kind === 'media' || derivedItems.length > 0)) {
    container.appendChild(renderDerivedMediaDrawer({ doc, mediaNode: node, derivedItems, callbacks }));
  }

  // A picture and nothing else. The gallery puts that above the name.
  const only = container.children?.length === 1 ? container.children[0] : null;
  if (only?.className === 'tk-mm-figure') container.className += ' is-figure';
  return container;
}
