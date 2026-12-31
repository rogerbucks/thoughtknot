// The notes that changed last, as the first card of the Dashboard (#3754). Without it, the first screen of the app in
// Antigravity said nothing about notes.
import { untitled } from './common-words.js';
import { region } from './region.js';
import { isMirroredTopicNode } from './stage2-slash-actions.js';
import { wordsFor } from './words.js';

const say = wordsFor('dashboardNotes', {
  title: '📝 Latest notes',
  all: 'All notes →',
  none: 'No notes yet. Press All notes to write the first one.',
  notRead: 'Your notes could not be read just now. Press All notes to try again.',
});

const MOST = 5;
const AT_ONCE = 10;
const PARTS = new Set(['grouping', 'section']);
/** A topic has a note of its own that the user did not write, and a titled group is a part of a note. */
const isShown = (node) => !node.deleted_at && !PARTS.has(node.kind) && !isMirroredTopicNode(node);

const newestFirst = (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at);

/**
 * The notes that changed last, newest first. One that was written in Ideate, or started as a blank note, is no container,
 * so those are asked for apart. Of the blank ones, only those that are not an item of another note count.
 */
async function readLatest(read) {
  const list = async (which) => (await read(`/nodes?${which}`))?.nodes ?? [];
  const [holders, ideas, blank] = await Promise.all(
    ['role=container&limit=200', 'kind=items&limit=50', 'kind=note&role=element&limit=50'].map(list),
  );
  const notes = [...new Map([...holders, ...ideas].map((node) => [node.id, node])).values()].filter(isShown);
  const latest = notes.sort(newestFirst).slice(0, MOST);
  const isNewer = (node) => latest.length < MOST || newestFirst(node, latest.at(-1)) < 0;
  const isAlone = async ({ id }) =>
    ((await read(`/placements?child_id=${encodeURIComponent(id)}&limit=1`))?.placements ?? []).length === 0;
  const newer = blank.filter((node) => !node.deleted_at && isNewer(node));
  const alone = [];
  // A few at a time, because most can be items of one long note.
  for (let at = 0; at < newer.length && alone.length < MOST; at += AT_ONCE) {
    const some = newer.slice(at, at + AT_ONCE);
    const answers = await Promise.all(some.map(isAlone));
    alone.push(...some.filter((_, n) => answers[n]));
  }
  return [...latest, ...alone].sort(newestFirst).slice(0, MOST);
}

/** `read` asks the notes screen's own address, `open` opens one and `openAll` the Notes screen. */
export function createDashboardNotes({ doc, read, open, openAll }) {
  const mk = (tag, className, text = '') =>
    Object.assign(doc.createElement(tag), { className, ...(text ? { textContent: text } : {}) });
  const press = (className, text, onclick) => Object.assign(mk('button', className, text), { type: 'button', onclick });
  // What was read last stays until the answer is here, so that the card does not jump each time the screen is drawn.
  let latest = null;
  let turn = 0;

  const rowOf = ({ id, title, updated_at: at }) => {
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
      .then(() => readLatest(read))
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
