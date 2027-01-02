// A card in Settings for one display choice that is on or off (#3854).

import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('settingsSwitch', { off: 'Off', on: 'On' });
const prefs = () => globalThis.window?.__TK_UI_PREFS__;

/** `name` is the display choice, `isOn` says how it is now, and `redraw` draws the settings again after a change. */
export function switchCard({ name, title, hint, isOn, redraw }) {
  const doc = globalThis.document;
  const mark = `tk-${name}-card`;
  const card = mk(doc, 'div', `tk-settings-card ${mark}`);
  const row = mk(doc, 'div', 'tk-settings-chips');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', title);
  for (const on of [false, true]) {
    const b = mk(doc, 'button', `tk-settings-chip${on === isOn() ? ' active' : ''}`, say(on ? 'on' : 'off'));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on === isOn()));
    b.onclick = () => {
      prefs().setPref(name, on);
      redraw();
      doc.querySelectorAll(`.${mark} button`)[Number(on)]?.focus();
    };
    row.append(b);
  }
  card.append(mk(doc, 'h3', 'tk-settings-card-title', title), row, mk(doc, 'span', 'tk-settings-hint', hint));
  return card;
}

/** The same choice as an action of the palette. */
export const switchAction = ({ id, name, label, words, icon = 'options' }) => ({
  id,
  scope: 'app',
  group: 'View',
  get label() {
    return label();
  },
  get words() {
    return words();
  },
  icon,
  state: () => (prefs()?.setPref ? { off: '' } : null),
  choices: () => [
    { value: 'on', label: say('on') },
    { value: 'off', label: say('off') },
  ],
  run: (choice) => prefs().setPref(name, choice === 'on'),
});
