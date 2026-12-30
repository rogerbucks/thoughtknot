// Shared DOM-safe note body: formatted Markdown when the renderer is loaded, plain text otherwise (#3281).

/** Builds a note body element from Markdown. Never parses HTML: raw tags in the text stay visible as text. */
export function renderMarkdownBody(doc, text, className = '') {
  const source = String(text ?? '');
  const md = globalThis.window?.__TK_MARKDOWN__;
  if (typeof md?.renderMarkdown === 'function') {
    const el = md.renderMarkdown(source, { document: doc, compact: true });
    el.className = [el.className, className].filter(Boolean).join(' ');
    return el;
  }
  const p = doc.createElement('p');
  if (className) p.className = className;
  p.textContent = source;
  return p;
}

/** True when a click landed on a control inside a rendered body (a link or Copy), so the card must not react. */
export function isBodyControlClick(ev) {
  return Boolean(ev?.target?.closest?.('.tk-md a, .tk-md button'));
}
