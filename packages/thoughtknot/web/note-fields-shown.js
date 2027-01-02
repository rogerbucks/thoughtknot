// Whether the fields of a note, such as Cost or Due, stand above its words (#3991). One choice for all notes on this device, and
// off until the user turns it on. Nothing is lost: a table, a board and a filter show and use them as before. Something that
// was typed and could not be saved always shows (web/note-fields.css).

import { canHaveFields } from './field-values.js';
import { keepFocus, menuRow } from './note-screen-menus.js';
import { switchAction, switchCard } from './settings-switch.js';
import { wordsFor } from './words.js';

const say = wordsFor('fieldsShown', {
  title: 'Fields of a note',
  show: 'Show fields',
  hint: 'Shows the fields, such as a cost or a date, above the words of every note. Tables and boards show them either way.',
  search: 'field fields property properties show hide add cost date status',
});
const PREF = 'fields';
const prefs = () => globalThis.window?.__TK_UI_PREFS__;

export const showsFields = () => prefs()?.getPrefs?.()?.[PREF] === true;

/** The switch in the menu of a note. */
export function fieldsRow(ctx, body, note) {
  if (!prefs()?.setPref || note._virtual || !canHaveFields(note)) return;
  const run = () => {
    prefs().setPref(PREF, !showsFields());
    // What links to rows was not read again while nobody saw it.
    ctx.renderStage();
    keepFocus(ctx.doc, ctx.hostEl, () => ctx.screen.fill.more());
  };
  body.append(menuRow(ctx.doc, { key: 'more-show-fields', label: say('show'), checked: showsFields(), run }));
}

/** Puts the choice in Settings. */
export function startFieldsShown() {
  const settingsCard = (redraw) =>
    switchCard({ name: PREF, title: say('title'), hint: say('hint'), isOn: showsFields, redraw });
  globalThis.window.__TK_FIELDS__ = { settingsCard };
}
export const fieldsAction = () =>
  switchAction({ id: 'app.fields', name: PREF, label: () => say('title'), words: () => say('search') });
