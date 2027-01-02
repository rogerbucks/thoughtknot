// Print or save a copy of the open note (#3337, section 14): on paper or as PDF, as Markdown, as a picture, and a table as
// CSV. Only the user can ask for it. Everything is made on this device, and no AI tool and no server hears of it.

import { noteOpen } from './app-screens.js';
import { fileName, openExport, saveFile, warnAndList } from './note-export.js';
import { noteAsMarkdown, notInMarkdown, wholeAsMarkdown } from './note-markdown.js';
import { pictureOf, printNote } from './note-picture.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteCopy', {
  printPdf: 'Print or PDF',
  print: 'Print',
  printHow: 'On paper, or choose "Save as PDF" in the window that opens. Drawings and colours come too.',
  markdown: 'Markdown',
  saveFile: 'Save the file',
  textHow: 'Text with headings, fields and links that any notes app or editor opens.',
  image: 'Image',
  saveImage: 'Save the image',
  imageHow: 'One picture of the whole note, as it looks now. Drawings and colours come too.',
  folded: 'what is folded, minimised, in another tab or hidden by a filter',
  longWords: 'the end of long words in the boxes of a canvas',
  pageDrawings: 'drawings on the page as a whole, which are not on an item',
  tableRows: 'the rows of a data table that are not in sight',
  soundVideo: 'sound and video',
  links: 'links that can be pressed, and words that can be copied',
  noPrint: 'This window can’t print. Open the note in the browser app, or save it as an image.',
  note: 'Note',
  saved: 'Saved {name}.',
  savedWithout: {
    one: 'Saved {name}. One photo is only a name in it.',
    other: 'Saved {name}. {count} photos are only a name in it.',
  },
  noNote: 'There is no note here now.',
  tableCsv: 'Table (CSV)',
  copyNotMade: 'The copy was not made. {message}',
  saveWithoutProtection: 'Save without protection',
  printSaveCopy: 'Print or save a copy',
  pdfMarkdownImage: 'PDF, Markdown, image',
});

/** Each kind of copy, with the keys of its name, its button and what it is good for. */
const KINDS = Object.freeze({
  print: ['printPdf', 'print', 'printHow'],
  text: ['markdown', 'saveFile', 'textHow'],
  picture: ['image', 'saveImage', 'imageHow'],
});

const noteOf = ({ local }) => noteOpen(local);
const layoutOf = (ctx) => ctx.screen.lastView?.layoutMode ?? 'flow';

/** What a copy of the page can't have in it. */
function notOnPage(ctx, kind) {
  const has = (what) => Boolean(ctx.ui.treeHost.querySelector?.(what));
  const isMap = has('.layout-body-spatial > .tk-slot');
  return [
    say('folded'),
    isMap && say('longWords'),
    ctx.ui.inkSvg?.children?.length > 0 && say('pageDrawings'),
    has('.tk-dt') && say('tableRows'),
    has('video, audio, iframe') && say('soundVideo'),
    kind === 'picture' && say('links'),
  ].filter(Boolean);
}

/** Makes the copy. Gives what to say about it, and whether it was saved. Null when there is nothing to say. */
async function make(ctx, kind) {
  const note = noteOf(ctx);
  if (kind === 'print') {
    if (await printNote(ctx)) return null;
    return { said: say('noPrint'), isSaved: false };
  }
  if (kind === 'text') {
    const name = fileName(note.title, 'md', say('note'));
    const { text } = await wholeAsMarkdown(ctx, note, layoutOf(ctx));
    return (await saveFile(ctx, name, () => text, { label: say('markdown'), type: 'text/markdown' }))
      ? { said: say('saved', { name }), isSaved: true }
      : null;
  }
  const name = fileName(note.title, 'png', say('note'));
  let missing = 0;
  const draw = async () => {
    const made = await pictureOf(ctx);
    missing = made.missing;
    return made.blob;
  };
  if (!(await saveFile(ctx, name, draw, { label: say('image'), type: 'image/png' }))) return null;
  const said = missing > 0 ? say('savedWithout', { name, count: missing }) : say('saved', { name });
  return { said, isSaved: true };
}

function fillCopy(ctx, state) {
  const { doc, screen, local } = ctx;
  const body = screen.body.copy;
  const had = doc.activeElement?.dataset?.k;
  body.textContent = '';
  const note = noteOf(ctx);
  if (!note || !ctx.userApi()) return void body.append(mk(doc, 'p', 'tk-nm-note', say('noNote')));
  const kinds = mk(doc, 'div', 'tk-nm-seg');
  for (const [kind, [name]] of Object.entries(KINDS)) {
    const run = () => {
      state.kind = kind;
      fillCopy(ctx, state);
    };
    kinds.append(menuRow(doc, { key: `copy-${kind}`, label: say(name), checked: state.kind === kind, run }));
  }
  if (local.shownTable?.note.id === note.id && layoutOf(ctx) === 'table') {
    const run = () => openExport(ctx, screen.moreButton());
    kinds.append(menuRow(doc, { key: 'copy-table', label: say('tableCsv'), run }));
  }
  const { kind } = state;
  const [, button, how] = KINDS[kind];
  body.append(kinds, mk(doc, 'p', 'tk-nm-note', say(how)));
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
      const made = await make(ctx, kind);
      if (made) ctx.setStatus(made.said);
      if (made?.isSaved) screen.panels.close();
    } catch (err) {
      ctx.setStatus(say('copyNotMade', { message: err.message }));
    } finally {
      state.isBusy = false;
    }
  };
  const text = ctx.getZone() === 'private' && kind !== 'print' ? say('saveWithoutProtection') : say(button);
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
  body.append(menuRow(doc, { key: 'more-copy', label: say('printSaveCopy'), hint: say('pdfMarkdownImage'), run }));
}
