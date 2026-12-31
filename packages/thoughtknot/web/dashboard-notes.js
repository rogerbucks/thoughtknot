// The notes that changed last, as the first card of the Dashboard (#3754). Without it, the first screen of the app in
// Antigravity said nothing about notes.
import { untitled } from './common-words.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('dashboardNotes', {
  title: '📝 Latest notes',
  all: 'All notes →',
  none: 'No notes yet. Press All notes to write the first one.',
  notRead: 'Your notes could not be read just now. Press All notes to try again.',
});

const MOST = 5;
/** `read` asks the notes screen's own address, `open` opens one and `openAll` the Notes screen. */
export function createDashboardNotes({ doc, read, open, openAll }) {
  const mk = (tag, className, text = '') =>
    Object.assign(doc.createElement(tag), { className, ...(text ? { textContent: text } : {}) });
  const press = (className, text, onclick) => Object.assign(mk('button', className, text), { type: 'button', onclick });
  // What was read last stays until the answer is here, so that the card does not jump each time the screen is drawn.
  let latest = null;
  let turn = 0;

  const rowOf = ({ id, title, changed_at: at }) => {
    const row = press('mm-dash-row', '', () => open(id));
    const main = mk('div', 'mm-dash-row-main');
    main.append(mk('span', 'mm-dash-row-title', title || untitled()));
    main.append(mk('span', 'mm-dash-row-sub', region().moment(at)));
    row.append(main);
    return row;
  };

  const fill = (body) => {
    body.textContent = '';
    if (!latest) return;
    body.className = latest.length > 0 ? 'mm-dash-list' : '';
    body.append(...(latest.length > 0 ? latest.map(rowOf) : [mk('p', 'mm-sub', say('none'))]));
  };

  const card = () => {
    const box = mk('section', 'mm-card mm-dash-card');
    const head = mk('div', 'mm-dash-card-head');
    head.append(mk('h2', 'mm-dash-card-title', say('title')), press('mm-dash-link', say('all'), openAll));
    const body = mk('div', '');
    box.append(head, body);
    fill(body);
    const shown = JSON.stringify(latest);
    const mine = turn;
    // The screen is drawn first.
    const filled = Promise.resolve()
      .then(async () => (await read(`/latest-notes?limit=${MOST}`)).notes)
      .then(
        (next) => {
          if (mine !== turn) return;
          latest = next;
          if (JSON.stringify(next) !== shown) fill(body);
        },
        () => {
          // It can be that the user signed out, so no title stays.
          latest = null;
          body.className = '';
          body.textContent = '';
          body.append(mk('p', 'mm-sub', say('notRead')));
        },
      );
    return { box, filled };
  };
  /** After signing out, no title may stay. */
  const forget = () => {
    turn += 1;
    latest = null;
  };
  return { card, forget };
}
