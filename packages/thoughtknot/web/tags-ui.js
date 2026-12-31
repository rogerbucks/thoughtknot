// Zero-dependency System-wide Tags UI & helpers (#3116).
// Renders clutter-free tag chips with inline autocomplete and tag creation across all elements and containers.
import { wordsFor } from './words.js';

const say = wordsFor('tagsUi', {
  removeTag: 'Remove tag {tag}',
  addTag: '+ add #tag…',
  addTag2: 'Add tag',
});

const SAFE_TAG_RE = /^[a-z0-9][a-z0-9._:/-]{0,63}$/;

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/** Normalizes a tag string (strips leading #, lowercases, collapses whitespace to "-") or returns empty string. */
export function normalizeClientTag(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
  return SAFE_TAG_RE.test(cleaned) ? cleaned : '';
}

/** Extracts sorted unique normalized tags from a node's properties_json. */
export function extractNodeTags(node) {
  if (!node) return [];
  let props;
  try {
    props = typeof node.properties_json === 'string' ? JSON.parse(node.properties_json) : node.properties_json || {};
  } catch {
    props = {};
  }
  const rawList = [
    ...(Array.isArray(props.tags) ? props.tags : []),
    ...(Array.isArray(props.focus_tags) ? props.focus_tags : []),
  ];
  return [...new Set(rawList.map(normalizeClientTag).filter(Boolean))].sort();
}

/** Filters existing tag catalog for autocomplete, excluding already-attached tags. */
export function filterTagSuggestions(allTags = [], query = '', excludeTags = []) {
  const q = String(query || '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase();
  const skip = new Set(excludeTags.map(normalizeClientTag));
  return allTags
    .map((item) =>
      typeof item === 'string'
        ? { tag: normalizeClientTag(item), count: 1 }
        : { tag: normalizeClientTag(item.tag), count: Number(item.count) || 0 },
    )
    .filter((item) => item.tag && !skip.has(item.tag) && (!q || item.tag.includes(q)))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Renders compact, clutter-free `#tag` chips with optional click-to-filter and remove buttons. */
export function renderTagChips({ doc = globalThis.document, tags = [], readOnly = false, onClickTag, onRemoveTag }) {
  const wrap = mk(doc, 'div', 'tk-tag-list');
  for (const tag of tags) {
    const chip = mk(doc, 'span', 'tk-tag-chip');
    const lbl = mk(doc, 'button', 'tk-tag-label', `#${tag}`);
    lbl.type = 'button';
    lbl.onclick = (ev) => {
      ev.stopPropagation();
      onClickTag?.(tag);
    };
    chip.appendChild(lbl);
    if (!readOnly && typeof onRemoveTag === 'function') {
      const rm = mk(doc, 'button', 'tk-tag-rm', '×');
      rm.type = 'button';
      rm.setAttribute('aria-label', say('removeTag', { tag }));
      rm.onclick = (ev) => {
        ev.stopPropagation();
        onRemoveTag(tag);
      };
      chip.appendChild(rm);
    }
    wrap.appendChild(chip);
  }
  return wrap;
}

/** Renders an inline tag editor with autocomplete datalist and Enter-to-create-tag support. */
export function renderTagEditor({
  doc = globalThis.document,
  targetEl,
  node,
  allTags = [],
  readOnly = false,
  callbacks = {},
}) {
  if (!targetEl || !node) return null;
  const tags = extractNodeTags(node);
  const box = mk(doc, 'div', 'tk-tag-editor');
  box.appendChild(
    renderTagChips({
      doc,
      tags,
      readOnly,
      onClickTag: (tag) => callbacks.onFilterByTag?.(tag),
      onRemoveTag: readOnly ? null : (tag) => callbacks.onRemoveTag?.(node.id, tag),
    }),
  );

  if (!readOnly) {
    const listId = `tk-tag-dl-${node.id}`;
    const input = mk(doc, 'input', 'tk-tag-input');
    input.type = 'text';
    input.placeholder = say('addTag');
    input.setAttribute('aria-label', say('addTag2'));
    input.setAttribute('list', listId);

    const datalist = mk(doc, 'datalist');
    datalist.id = listId;
    for (const s of filterTagSuggestions(allTags, '', tags).slice(0, 25)) {
      const opt = mk(doc, 'option');
      opt.value = s.tag;
      datalist.appendChild(opt);
    }

    input.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const next = normalizeClientTag(input.value);
      if (!next) return;
      input.value = '';
      callbacks.onAddTag?.(node.id, next);
    };
    box.append(input, datalist);
  }

  targetEl.appendChild(box);
  return box;
}
