// The round + button beside the pen. It makes a note where the user is, and says where that is (#3853).
import { createThing } from './note-screen-add.js';
import { barButton } from './note-screen-menus.js';
import { canTakeItems } from './note-screen-used.js';
import { quoted } from './common-words.js';
import { findBy } from './list-index.js';
import { whereToAdd } from './stage2-slash-actions.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteNewButton', { newIn: 'New note in {note}', newNote: 'New note' });

/** The note or group a new note goes in: the selected one if it holds others, the one around what is selected, or the open one. */
export function newNotePlace(ctx) {
  const { local } = ctx;
  const nodeOf = (id) => (id ? findBy(local.nodes, 'id', id)[0] : null);
  const selected = nodeOf(local.selectedNodeId);
  const near = selected ? [selected, nodeOf(local.selectedIn)] : [nodeOf(local.picked?.holder)];
  const into = near.find((n) => n?.role === 'container' && canTakeItems(ctx, n));
  return into ?? whereToAdd(local);
}

const labelOf = (ctx) => {
  const place = newNotePlace(ctx);
  return place ? say('newIn', { note: quoted(place) }) : say('newNote');
};

export const newNoteButton = (ctx, screen) =>
  barButton(ctx.doc, {
    key: 'new-note',
    label: labelOf(ctx),
    iconName: 'add',
    cls: 'tk-nb-round tk-nb-new',
    run: () => {
      const into = newNotePlace(ctx)?.id;
      void screen.run(() => createThing(ctx, 'create_element', { kind: 'note', into }, (id) => ctx.openNote(id)));
    },
  });

/** Another item is selected, so a new note can go somewhere else. */
export function nameNewNote(ctx) {
  const button = ctx.ui.floats?.querySelector?.('[data-k="new-note"]');
  if (!button) return;
  const label = labelOf(ctx);
  button.title = label;
  button.setAttribute('aria-label', label);
}
