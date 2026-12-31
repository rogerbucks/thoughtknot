// Print or save a copy of the open note (#3337, section 14): on paper or as PDF, as Markdown, as a picture, and a table as
// CSV. Only the user can ask for it. Everything is made on this device, and no AI tool and no server hears of it.

import { fileName, openExport, saveFile, warnAndList } from './note-export.js';
import { noteAsMarkdown, notInMarkdown, wholeAsMarkdown } from './note-markdown.js';
import { pictureOf, printNote } from './note-picture.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';

const KINDS = Object.freeze({
  print: [
    'Print or PDF',
    'Print',
    'On paper, or choose "Save as PDF" in the window that opens. Drawings and colours come too.',
  ],
  text: ['Markdown', 'Save the file', 'Text with headings, fields and links that any notes app or editor opens.'],
  picture: [
    'Image',
    'Save the image',
    'One picture of the whole note, as it looks now. Drawings and colours come too.',
  ],
});
const HOW_SEEN = 'what is folded, minimised, in another tab or hidden by a filter';

const noteOf = ({ local }) => local.nodes.find((n) => n.id === local.activeContainerId);
const layoutOf = (ctx) => ctx.screen.lastView?.layoutMode ?? 'flow';

/** What a copy of the page can't have in it. */
function notOnPage(ctx, kind) {
  const has = (what) => Boolean(ctx.ui.treeHost.querySelector?.(what));
  const isMap = has('.layout-body-spatial > .tk-slot');
  return [
    HOW_SEEN,
    isMap && 'the end of long words in the boxes of a canvas',
    ctx.ui.inkSvg?.children?.length > 0 && 'drawings on the page as a whole, which are not on an item',
    has('video, audio, iframe') && 'sound and video',
    kind === 'picture' && 'links that can be pressed, and words that can be copied',
  ].filter(Boolean);
}

async function make(ctx, kind) {
  const note = noteOf(ctx);
  if (kind === 'print') {
    if (await printNote(ctx)) return null;
    return 'This window can’t print. Open the note in the browser app, or save it as an image.';
  }
  if (kind === 'text') {
    const name = fileName(note.title, 'md', 'Note');
    const { text } = await wholeAsMarkdown(ctx, note, layoutOf(ctx));
    return (await saveFile(ctx, name, () => text, { label: 'Markdown', type: 'text/markdown' }))
      ? `Saved ${name}.`
      : null;
  }
  const name = fileName(note.title, 'png', 'Note');
  let missing = 0;
  const draw = async () => {
    const made = await pictureOf(ctx);
    missing = made.missing;
    return made.blob;
  };
  if (!(await saveFile(ctx, name, draw, { label: 'Image', type: 'image/png' }))) return null;
  const lost = missing > 0 ? ` ${missing === 1 ? 'One photo is' : `${missing} photos are`} only a name in it.` : '';
  return `Saved ${name}.${lost}`;
}

function fillCopy(ctx, state) {
  const { doc, screen, local } = ctx;
  const body = screen.body.copy;
  const had = doc.activeElement?.dataset?.k;
  body.textContent = '';
  const note = noteOf(ctx);
  if (!note || !ctx.userApi()) return void body.append(mk(doc, 'p', 'tk-nm-note', 'There is no note here now.'));
  const kinds = mk(doc, 'div', 'tk-nm-seg');
  for (const [kind, [label]] of Object.entries(KINDS)) {
    const run = () => {
      state.kind = kind;
      fillCopy(ctx, state);
    };
    kinds.append(menuRow(doc, { key: `copy-${kind}`, label, checked: state.kind === kind, run }));
  }
  if (local.shownTable?.note.id === note.id && layoutOf(ctx) === 'table') {
    const run = () => openExport(ctx, screen.moreButton());
    kinds.append(menuRow(doc, { key: 'copy-table', label: 'Table (CSV)', run }));
  }
  const { kind } = state;
  const [, words, what] = KINDS[kind];
  body.append(kinds, mk(doc, 'p', 'tk-nm-note', what));
  const made = kind === 'text' ? noteAsMarkdown(ctx, note, layoutOf(ctx)) : null;
  warnAndList(ctx, body, made ? notInMarkdown(ctx, made) : notOnPage(ctx, kind));
  if (made?.unknown.length > 0 && !state.hasAsked) {
    state.hasAsked = true;
    const again = () => screen.panels.current() === 'copy' && state.kind === 'text' && fillCopy(ctx, state);
    // A failure is told when the copy is made.
    void wholeAsMarkdown(ctx, note, layoutOf(ctx)).then(again, () => {});
  }
  const run = async () => {
    if (state.isBusy) return;
    state.isBusy = true;
    try {
      const said = await make(ctx, kind);
      if (said) ctx.setStatus(said);
      if (said?.startsWith('Saved')) screen.panels.close();
    } catch (err) {
      ctx.setStatus(`The copy was not made. ${err.message}`);
    } finally {
      state.isBusy = false;
    }
  };
  const text = ctx.getZone() === 'private' && kind !== 'print' ? 'Save without protection' : words;
  const row = mk(doc, 'div', 'tk-fx-do');
  row.append(barButton(doc, { key: 'copy-do', label: text, text, cls: 'is-main', run: () => void run() }));
  body.append(row);
  if (had?.startsWith('copy-')) body.querySelector?.(`[data-k="${had}"]`)?.focus?.();
}

/** The row in the menu of the note. An assistant's window does not have it. */
export function copyRow(ctx, body) {
  const { doc, screen } = ctx;
  if (!ctx.userApi()) return;
  const run = () => {
    const state = { kind: 'print', isBusy: false };
    screen.fill.copy = () => fillCopy(ctx, state);
    screen.panels.open('copy', screen.moreButton());
  };
  body.append(menuRow(doc, { key: 'more-copy', label: 'Print or save a copy', hint: 'PDF, Markdown, image', run }));
}
