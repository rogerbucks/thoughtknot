// Words that many screens share (#3470), each in one place, so that a name can change everywhere at once.
import { wordsFor } from './words.js';

const say = wordsFor('common', {
  untitled: 'Untitled',
  items: { one: '{count} item', other: '{count} items' },
  allResearch: 'All research',
  allNotes: 'All notes',
  general: 'General',
  quoted: '"{name}"',
  noteGone: 'A note that this needs is no longer here. It may have been moved to another workspace or put in the Bin.',
  requestFailed: 'Request failed ({status})',
});

/** The groups that actions are in. An action names its group in English, and that name is changed only when it is drawn. */
const sayGroup = wordsFor('actionGroups', {
  'Go to': 'Go to',
  Make: 'Make',
  View: 'How it looks',
  App: 'App',
  Anywhere: 'Anywhere',
  'This note': 'This note',
  'The selected item': 'The selected item',
  'Review inbox': 'Review inbox',
  'Used lately': 'Used lately',
  'Put away': 'Put away',
});
/** Groups that the palette and the list of shortcuts name themselves. In English, as in an action. */
/* eslint-disable thoughtknot/words-in-a-list -- groupName() changes them when they are drawn */
export const GROUPS = {
  go: 'Go to',
  anywhere: 'Anywhere',
  review: 'Review inbox',
  lately: 'Used lately',
  away: 'Put away',
  note: 'This note',
  item: 'The selected item',
};
/* eslint-enable thoughtknot/words-in-a-list */
/** The name of a group of actions as the user reads it. */
export const groupName = (group) => (sayGroup.has(group) ? sayGroup(group) : group);

/** Why a request failed, as the user reads it. The id of a note that is gone would mean nothing to them. */
export function whyFailed(data, status) {
  if (data.code === 'not_found' && String(data.error).startsWith('Node not found')) return say('noteGone');
  return data.error || say('requestFailed', { status });
}
// The hosts of the Antigravity app and of /app are no modules, so they find it here.
if (globalThis.window) globalThis.window.__TK_WHY__ = whyFailed;
/** The name of a note that has none. */
export const untitled = () => say('untitled');
/** Such as "3 items". */
export const itemCount = (count) => say('items', { count });
/** Every topic together. Roger chose Topic as the word for what screens still call an area (31 Dec 2026). */
export const allResearch = () => say(globalThis.__TK_SPACE__?.isPrivateOnly?.() ? 'allNotes' : 'allResearch');
/** The topic that is there from the start. */
export const generalTopic = () => say('general');

/** The name of a note in a sentence, in the quotation marks of the language. */
export const quoted = (node) => say('quoted', { name: node?.title || untitled() });

/** What something new is called until it has a name of its own. It is stored, in the language that it was made in. */
const sayNew = wordsFor('newTitles', {
  note: 'New Note',
  text: 'New Text',
  media: 'New Media',
  data: 'New Data',
  map: 'New Map',
  section: 'New group',
  goals: 'New goal',
  strategic_goals: 'New strategy',
  outcomes: 'New outcome',
  objectives: 'New objective',
  outcome_specs: 'New outcome spec',
  now: 'New action',
  plans: 'New plan',
  schedule: 'New step',
  recurring_items: 'New recurring item',
  decisions: 'New decision',
  questions: 'New question',
  risks: 'New risk',
  issues: 'New issue',
  situations: 'New situation',
  people: 'New person',
  glossary: 'New word',
  sources: 'New reference',
  feeds: 'New signal',
  spend_ongoing: 'New ongoing spend',
  spend_one_off: 'New one-off spend',
  assets: 'New asset',
  contracts: 'New contract',
  other: 'New {kind}',
});
export const newTitle = (kind) =>
  kind !== 'other' && sayNew.has(kind)
    ? sayNew(kind)
    : sayNew('other', { kind: kind.charAt(0).toUpperCase() + kind.slice(1) });

/** The kinds whose name can give way to the first words. */
const GIVEN = sayNew.keys.filter((kind) => !['media', 'data', 'map', 'section', 'other'].includes(kind));

/** Whether the app gave this title, in any language, because it is stored in the one it was made in, so that the first words can take its place. */
export const isGivenTitle = (title) =>
  ['', untitled(), ...GIVEN.map(newTitle)].includes(title) ||
  [say.everywhere('untitled'), ...GIVEN.map((kind) => sayNew.everywhere(kind))].flat().includes(title);

// For the plain scripts, which can't import it.
(globalThis.window ?? globalThis).__TK_WORDS__.newTitle = newTitle;
