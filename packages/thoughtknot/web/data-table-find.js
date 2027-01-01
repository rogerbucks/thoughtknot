// Search in a note that holds a data table (#3542). Only what is in sight is on the screen, so the search says that the rest
// was not looked through, and offers to look in all of it. That is no filter: the user's own filter stays as it is.

import { reload, tell } from './data-table-model.js';
import { barButton, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataFind', {
  some: 'In a data table, only what is on the screen is searched.',
  all: 'Look in all rows',
  allOf: 'Look in all rows of {title}',
  only: 'Only the rows with “{words}” show.',
  none: 'No row has “{words}”.',
  noneLeft: 'No row that the filter leaves has “{words}”.',
  show: 'Show all rows again',
});

const MOST_LETTERS = 200;
const SOON_MS = 60;

/** Shows only the rows that have these words in any column, or all of them again. */
export function lookFor({ ctx, model }, words) {
  Object.assign(model, { words, range: null, top: 0, query: null });
  reload(ctx, model);
  tell(model);
}

/** What the table says while only rows with some words show, or null. */
export function aboutWords({ words, count }, isFiltered) {
  if (!words) return null;
  return say(count > 0 ? 'only' : isFiltered ? 'noneLeft' : 'none', { words });
}

export const allRowsButton = (view) =>
  barButton(view.ctx.doc, {
    key: `data-all-rows-${view.model.id}`,
    label: say('show'),
    text: say('show'),
    run: () => {
      lookFor(view, null);
      view.wrap.focus({ preventScroll: true });
    },
  });

/** The data tables in this note with more in them than is on the screen, each in one of its places. */
function longOnes({ local, ui }, words) {
  const isHere = (view) => view.wrap.isConnected && ui.treeHost.contains(view.wrap);
  return [...(local.dataTables?.values() ?? [])].flatMap((model) => {
    const view = [...model.views].find(isHere);
    if (!view || model.isWhole || !model.fields || model.words === words) return [];
    // Only the rows with other words show now, and these can be in the rest.
    return model.words || model.count > view.rowEls.size || view.wide() < model.fields.length ? [view] : [];
  });
}

/** Fills the line under the search. */
export function drawDataFind(ctx, line, query) {
  const words = query.trim().slice(0, MOST_LETTERS);
  const views = words ? longOnes(ctx, words) : [];
  const says = JSON.stringify([words, views.map(({ model, isFixed }) => [model.id, model.title, isFixed])]);
  line.hidden = views.length === 0;
  if (line.dataset.says === says) return;
  line.dataset.says = says;
  const hadFocus = line.contains(ctx.doc.activeElement);
  line.textContent = '';
  // The button that was pressed is gone, so the user goes on where the words are.
  if (hadFocus) line.parentElement?.querySelector('[data-k="find-words"]')?.focus();
  if (views.length === 0) return;
  const note = mk(ctx.doc, 'span', 'tk-find-note');
  note.setAttribute('role', 'status');
  line.append(note);
  // Only words that come into a line that is there already are read out.
  setTimeout(() => (note.textContent = say('some')), SOON_MS);
  for (const view of views.filter(({ isFixed }) => !isFixed)) {
    const label = say('allOf', { title: view.model.title });
    const text = views.length > 1 ? label : say('all');
    const run = () => {
      lookFor(view, words);
      drawDataFind(ctx, line, query);
    };
    line.append(barButton(ctx.doc, { key: `find-data-${view.model.id}`, label, text, run }));
  }
}
