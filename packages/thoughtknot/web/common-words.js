// Words that many screens share (#3470), each in one place, so that a name can change everywhere at once.
import { wordsFor } from './words.js';

const say = wordsFor('common', {
  untitled: 'Untitled',
  items: { one: '{count} item', other: '{count} items' },
  allResearch: 'All research',
  general: 'General',
});

/** The name of a note that has none. */
export const untitled = () => say('untitled');
/** Such as "3 items". */
export const itemCount = (count) => say('items', { count });
/** Every topic together. Roger chose Topic as the word for what screens still call an area (31 Dec 2026). */
export const allResearch = () => say('allResearch');
/** The topic that is there from the start. */
export const generalTopic = () => say('general');
