// "Back up now" in Settings on the main page (#3930). The window of Antigravity has its own button for the same.

import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { windowButton } from './window-parts.js';
import { wordsFor } from './words.js';

const say = wordsFor('backup-card', {
  title: 'Backup',
  about: 'Saves an encrypted copy of the research notes in your first workspace, on this computer.',
  others:
    'Your private notes and your other workspaces are not in it. The automatic backup takes those, when it is on.',
  now: 'Back up now',
  busy: 'Backing up',
  last: 'The last backup was made {when}.',
  none: 'There is no backup yet.',
  done: 'Backed up {when}.',
  failed: 'That did not work. {reason}',
});

const PATH = '/api/host/backup';

export function createBackupCard(doc, api) {
  const card = mk(doc, 'div', 'tk-settings-card');
  const said = mk(doc, 'span', 'tk-settings-hint');
  said.setAttribute('role', 'status');
  const tell = (key, { at }) => {
    said.textContent = at ? say(key, { when: region().moment(at) }) : say('none');
  };
  let isBusy = false;
  const press = windowButton(doc, say('now'), async () => {
    if (isBusy) return;
    isBusy = true;
    // Off, and not disabled, so that the focus stays on it.
    press.setAttribute('aria-disabled', 'true');
    said.textContent = say('busy');
    try {
      tell('done', await api(PATH, { method: 'POST', body: {} }));
    } catch (err) {
      said.textContent = say('failed', { reason: err?.message ?? '' });
    }
    isBusy = false;
    press.removeAttribute('aria-disabled');
  });
  card.append(
    mk(doc, 'h3', 'tk-settings-card-title', say('title')),
    mk(doc, 'span', 'tk-settings-hint', say('about')),
    mk(doc, 'span', 'tk-settings-hint', say('others')),
    press,
    said,
  );
  const look = async () => {
    try {
      const found = await api(PATH);
      if (!isBusy && !said.textContent) tell('last', found);
    } catch {
      // The button still works, and says what is wrong when it does not.
    }
  };
  return { card, ready: look() };
}
