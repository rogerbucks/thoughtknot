// "Remind me" in the notes (#3498): the bell beside a to-do, and the row in the menus of a note.

import { barButton, menuRow } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-remind', {
  bell: 'Remind me: {words}',
  row: 'Remind me about this note',
  set: 'Reminder {when}: {words}',
});

const reminders = () => globalThis.window?.__TK_REMINDERS__ ?? null;
const vaultOf = (ctx) => (/\/private$/.test(ctx.coreBase()) ? 'private' : 'research');

/** The bell beside a to-do in the list, or null where there are no reminders. */
export function remindBell(ctx, note, { words, part, at, comment }, done) {
  const all = reminders();
  if (!all) return null;
  const one = { vault: vaultOf(ctx), kind: 'to-do', node_id: note.id, comment, part, at, words, title: note.title };
  const has = all.existing(one);
  const label = has ? say('set', { when: region().moment(has.due), words }) : say('bell', { words });
  const key = `remind-${note.id}-${comment ?? `${part}-${at}`}`;
  return barButton(ctx.doc, {
    key,
    label,
    iconName: 'bell',
    cls: `tk-remind-bell${has ? ' is-set' : ''}`,
    run: () =>
      all.ask(one, {
        done: async () => {
          await done();
          // The list was drawn again, with another bell in the same place.
          [...ctx.doc.querySelectorAll('.tk-remind-bell')].find((b) => b.dataset.k === key)?.focus();
        },
      }),
  });
}

/** The row in the menu of a note. */
export function remindRow(ctx, body, { node, key, run }) {
  const all = reminders();
  if (!all || node._virtual) return;
  const one = { vault: vaultOf(ctx), kind: 'note', node_id: node.id, title: node.title };
  const has = all.existing(one);
  const hint = has ? region().moment(has.due) : null;
  body.appendChild(menuRow(ctx.doc, { key, label: say('row'), hint, run: () => run(() => all.ask(one)) }));
}
