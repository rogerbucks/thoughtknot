// Shared DOM-safe note body: formatted Markdown when the renderer is loaded, plain text otherwise (#3281).

import { embedPlace } from './note-embed-line.js';

/** For each drawn body, its pieces of text in order, and where each one starts in the words as they are stored. */
const drawn = new WeakMap();
export const piecesOf = (el) => drawn.get(el) || [];
export const keepPieces = (el, pieces) => void drawn.set(el, pieces);

/**
 * Names the parts of a body that have a picture in them, and the body itself, for the gallery (web/note-read-layouts.css).
 * `el` is the body, or something in it that was filled later. A body can be shown in the words of another one.
 */
export function markPictures(el) {
  for (let body = el.closest?.('.tk-md'); body; body = body.parentElement?.closest('.tk-md')) {
    let has = false;
    for (const part of body.children) {
      const isIn = Boolean(part.querySelector('img'));
      part.classList.toggle('has-picture', isIn);
      has ||= isIn;
    }
    body.classList.toggle('has-picture', has);
  }
}

/**
 * Builds a note body element from Markdown. Never parses HTML: raw tags in the text stay visible as text. `from` is where
 * the text starts in the words as they are stored, when blank space before it is left out.
 */
export function renderMarkdownBody(doc, text, className = '', from = 0) {
  const source = String(text ?? '');
  const md = globalThis.window?.__TK_MARKDOWN__;
  const pieces = [];
  if (typeof md?.renderMarkdown === 'function') {
    const el = md.renderMarkdown(source, {
      document: doc,
      compact: true,
      onText: (node, at) => pieces.push({ node, at: from + at }),
      place: (line, at) => embedPlace(doc, line, from + at),
    });
    // A footnote is drawn at the end, wherever its words are in the text.
    pieces.sort((a, b) => a.at - b.at);
    keepPieces(el, pieces);
    if (from) {
      for (const box of el.querySelectorAll?.('.tk-md-check') || []) box.dataset.at = from + Number(box.dataset.at);
      for (const table of el.querySelectorAll?.('[data-table-at]') || [])
        table.dataset.tableAt = from + Number(table.dataset.tableAt);
    }
    // The gallery shows only some of them (web/note-read-layouts.css).
    for (const part of el.children ?? []) part.className = [part.className, 'tk-md-part'].filter(Boolean).join(' ');
    el.className = [el.className, className].filter(Boolean).join(' ');
    return el;
  }
  const p = doc.createElement('p');
  if (className) p.className = className;
  p.textContent = source;
  keepPieces(p, p.firstChild ? [{ node: p.firstChild, at: from }] : []);
  return p;
}

/** True when a click landed on a control inside a rendered body (a link or Copy), so the card must not react. */
export function isBodyControlClick(ev) {
  return Boolean(ev?.target?.closest?.('.tk-md a, .tk-md button'));
}
