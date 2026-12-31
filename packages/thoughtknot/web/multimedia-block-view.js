// Zero-dependency Unified Multi-media Block Renderer (#3120).
// Shared by Notes, Comments, Data, and Media records: renders rich text, images, files,
// audio/video clips, derived_from OCR/transcript drawer, element-attached ink, structured data fields,
// and embedded Map chips while enforcing Tier 1 / Tier 2 privacy boundaries.

import { findDerivedNodesForMedia, renderDerivedMediaDrawer } from './altitude-and-media-ui.js';
import { renderMarkdownBody } from './markdown-body.js';
import { ONLY_THE_NAME } from './uxin-capture-and-tabs.js';
import { firstWords, isOpenBlock } from './note-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('multimediaBlockView', {
  image: 'Image',
  audio: 'Audio',
  video: 'Video',
  attachment: 'Attachment',
  tierPrivateHidden: '🔒 Tier 1 private {type} hidden in Tier 2 view',
  embeddedImage: 'Embedded image',
  photo: 'a photo',
  photoMissing: "This photo can't be found: {name}",
  inkStrokes: { one: '✒ {count} ink stroke', other: '✒ {count} ink strokes' },
  inkHidden: '✒ {count} ink hidden',
});

export const UNIFIED_BLOCK_KINDS = Object.freeze(new Set(['note', 'text', 'comment', 'data', 'media']));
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

/** Normalizes any Note, Comment, Data, or Media node into unified multi-media blocks, fields, and map chips. */
export function extractUnifiedBlocks(node, { nodesById = new Map(), edges = [], inkStrokes = [] } = {}) {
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
      const more = { filename, mime, size: Number(content.size) || 0, path: content.path, href: content.href };
      const src = content.src || content.url || '';
      if (mime.startsWith('image/')) {
        blocks.push({ ...more, type: 'image', src, alt: filename || node.title || say('image') });
      } else if (mime.startsWith('audio/')) {
        blocks.push({ ...more, type: 'audio', src, title: filename || node.title || say('audio') });
      } else if (mime.startsWith('video/')) {
        blocks.push({ ...more, type: 'video', src, title: filename || node.title || say('video') });
      } else {
        blocks.push({ ...more, type: 'file', filename: filename || 'attachment', src });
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
/** Files are not kept yet when they are dropped, pasted or attached, so what has a name can have nothing behind it. */
const isNameOnly = (block) =>
  FILES.has(block.type) && Boolean(block.filename) && ['src', 'url', 'path', 'href'].every((key) => !block[key]);

const fileChip = (doc, { filename, mime, size }) => {
  const parts = [filename || say('attachment'), mime, size && `${Math.max(1, Math.round(size / 1024))} KB`];
  return mk(doc, 'div', 'tk-mm-file-chip', `📎 ${parts.filter(Boolean).join(' · ')}`);
};

function renderMediaBlock(doc, block, { activeZone }) {
  if (isMediaBlockPrivacyBlocked(block, { activeZone })) {
    const locked = mk(doc, 'div', 'tk-mm-privacy-lock', say('tierPrivateHidden', { type: block.type }));
    locked.setAttribute('data-privacy-blocked', 'true');
    return locked;
  }
  if (block.type === 'rich_text' || block.type === 'text') {
    return renderMarkdownBody(doc, block.text || '', 'tk-element-body tk-mm-text');
  }
  if (isNameOnly(block)) {
    const box = mk(doc, 'div', 'tk-mm-name-only');
    box.append(fileChip(doc, block), mk(doc, 'p', 'tk-mm-missing', ONLY_THE_NAME));
    return box;
  }
  if (block.type === 'image') {
    const fig = mk(doc, 'figure', 'tk-mm-figure');
    const img = mk(doc, 'img', 'tk-mm-image');
    if (isSafeBrowserMediaUrl(block.src)) img.setAttribute('src', block.src || '');
    img.setAttribute('alt', block.alt || block.caption || say('embeddedImage'));
    // Its name still says what was there, and where to look for it.
    img.onerror = () => {
      const name =
        block.alt ||
        block.caption ||
        String(block.src || '')
          .split('/')
          .at(-1) ||
        say('photo');
      img.hidden = true;
      fig.insertBefore(mk(doc, 'p', 'tk-mm-missing', say('photoMissing', { name })), img);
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

function renderAttachedInkBadge(doc, strokes, { visible = true }) {
  if (!strokes || strokes.length === 0) return null;
  const wrap = mk(doc, 'div', `tk-mm-ink-attached${visible ? '' : ' is-hidden'}`);
  wrap.appendChild(mk(doc, 'span', 'badge', say(visible ? 'inkStrokes' : 'inkHidden', { count: strokes.length })));
  if (visible && typeof doc.createElementNS === 'function') {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tk-mm-ink-preview');
    svg.setAttribute('viewBox', '0 0 100 40');
    for (const s of strokes) {
      let pts;
      try {
        pts = typeof s.path_json === 'string' ? JSON.parse(s.path_json) : s.path_json || [];
      } catch {
        pts = [];
      }
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const poly = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute(
        'points',
        pts
          .map((pt) => {
            const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt.x);
            const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt.y);
            const sx = s.coord_unit === 'norm' ? x * 100 : x;
            const sy = s.coord_unit === 'norm' ? y * 40 : y;
            return `${sx},${sy}`;
          })
          .join(' '),
      );
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', s.color || '#facc15');
      poly.setAttribute('stroke-width', String(s.width || 2));
      svg.appendChild(poly);
    }
    wrap.appendChild(svg);
  }
  return wrap;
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
  const { blocks, wordKeys, fields, mapChips, attachedStrokes, derivedItems } = extractUnifiedBlocks(node, {
    nodesById,
    edges,
    inkStrokes,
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

  // Without the file nothing was read from it, though an older drop wrote that it would be.
  const isWaiting = ({ node: one }) => String(safeJson(one.content_json).text).startsWith('Pending local ');
  // Words that were typed on the card do not bring the file back.
  const files = blocks.filter(({ type }) => FILES.has(type));
  const hasNone = files.length > 0 && files.every(isNameOnly) && derivedItems.every(isWaiting);
  if (!hasNone && (node.kind === 'media' || derivedItems.length > 0)) {
    container.appendChild(renderDerivedMediaDrawer({ doc, mediaNode: node, derivedItems, callbacks }));
  }

  return container;
}
