// The words of the note screen's own bars (#3470). They are asked for on every draw.
import { wordsFor } from './words.js';

export const say = wordsFor('noteScreen', {
  note: 'Note',
  pens: 'Pens',
  tools: 'Tools',
  groupings: 'Research groupings',
  failed: 'That did not work: {reason}',
  title: 'Title',
  where: 'Where this note is',
  layoutNow: 'Layout: {layout}',
  layout: 'Layout',
  options: 'Options',
  optionsHave: 'fields, sort, filter, colours',
  present: 'Present',
  presentHas: 'moments or a tour',
  more: 'More',
  add: 'Add',
  close: 'Close',
  draw: 'Draw',
  stopDrawing: 'Stop drawing',
  navigate: 'Navigate',
  newNote: 'New note',
  newView: 'New view',
  addOther: 'Something else',
  addHas: 'words, a photo, a table',
  thisNote: 'This note',
  search: 'Search',
});

/** For a button that shows its name: the words on it, and the same for a screen reader. */
export const both = (key) => ({ label: say(key), text: say(key) });
