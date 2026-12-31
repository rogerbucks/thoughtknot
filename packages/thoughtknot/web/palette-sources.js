// Where the results of the command palette come from (#3425). A source is { id, find(query, context) }, and `find` gives
// results, now or later. A result has: id, title, group, `run`, and maybe words, keys, icon, hint, fit, off, or `step`
// for a list to choose from. To add a source, give it to `palette.addSource`.

import { fieldWords, isOpenBlock } from './note-words.js';
import { safeObj } from './note-screen-used.js';

const ITEM = 'note.item';

/** How well an action suits the moment, when it does not say so itself: what is selected, then what is open. */
const fitOf = (action, fit) => fit || (action.scope === ITEM ? 1 : action.scope === 'app' ? 0 : 0.6);

/** Everything in the list of actions. Once something is typed, each choice of an action is a result as well. */
export function actionSource(actions) {
  const resultOf = ({ action, off, fit }) => ({
    id: action.id,
    title: action.label,
    words: action.words,
    group: action.group,
    keys: action.keys?.[0],
    icon: action.icon,
    isRisky: action.isRisky,
    canRemember: true,
    fit: off ? 0 : fitOf(action, fit),
    off,
    ...(action.choices ? { step: () => choicesOf(action) } : { run: () => actions.run(action.id) }),
  });
  const choicesOf = (action) =>
    action.choices().map(({ value, label }) => ({
      id: action.id,
      choice: value,
      title: label,
      group: action.label,
      icon: action.icon,
      canRemember: true,
      run: () => actions.run(action.id, value),
    }));
  return {
    id: 'actions',
    find(query) {
      const all = actions.list();
      const whole = all.map(resultOf);
      if (!query.trim()) return whole;
      const parts = all.filter(({ action, off }) => action.choices && !off);
      const each = parts.flatMap(({ action, fit }) =>
        choicesOf(action).map((one) => ({
          ...one,
          title: `${action.label}: ${one.title}`,
          words: action.words,
          group: action.group,
          fit: fitOf(action, fit),
        })),
      );
      return [...whole, ...each];
    },
  };
}

/** Looks for what was typed in what is open now. It comes last, so it is there when nothing else was meant. */
export const hereSource = ({ nameOf, look }) => ({
  id: 'here',
  find: (query) =>
    query.trim()
      ? [
          {
            id: 'here',
            title: `Find “${query.trim()}” ${nameOf()}`,
            group: 'Here',
            icon: 'search',
            isLast: true,
            run: () => look(query.trim()),
          },
        ]
      : [],
});

const MOST_WORDS = 4000;

/** The words of a note that may be searched. A block that is marked private is left out. */
export function searchWords(node) {
  const content = safeObj(node.content_json);
  const key = fieldWords(node);
  const blocks = Array.isArray(content.blocks) ? content.blocks : [];
  const words = [key && content[key], ...blocks.filter((block) => isOpenBlock(node, block)).map((block) => block.text)];
  return words
    .filter((text) => typeof text === 'string')
    .join(' ')
    .slice(0, MOST_WORDS);
}

/** Notes and areas, and not the goals, bills and other records that are kept beside them. */
const isNote = (node) => {
  const from = safeObj(node.properties_json)._legacy_collection;
  return (
    !node.deleted_at &&
    node.title &&
    !['ink', 'altitude_band'].includes(node.kind) &&
    /^(?:items|topics)?$/.test(from ?? '')
  );
};

const PAGE = 1000;
const MOST_PAGES = 50;

/** Everything in the vault, a page at a time. `readPage` asks for what comes after `limit` and `offset`. */
export async function readAll(readPage) {
  const all = new Map();
  for (let page = 0; page < MOST_PAGES; page += 1) {
    const nodes = (await readPage(`limit=${PAGE}&offset=${page * PAGE}`))?.nodes || [];
    // By id, because one that is saved meanwhile moves to another page.
    for (const node of nodes) all.set(node.id, node);
    if (nodes.length < PAGE) break;
  }
  return [...all.values()];
}

/** Notes by name and by the words in them. They are read once each time the palette opens, and never kept. */
export function noteSource({ read, open }) {
  let reading = null;
  return {
    id: 'notes',
    onClose: () => (reading = null),
    async find(query) {
      if (query.trim().length < 2) return [];
      reading ??= readAll(read).catch(() => []);
      const nodes = await reading;
      return nodes.filter(isNote).map((node) => ({
        id: `note:${node.id}`,
        title: node.title,
        words: searchWords(node),
        group: 'Notes',
        icon: 'open',
        run: () => open(node.id),
      }));
    },
  };
}
