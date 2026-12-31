// "Use the recovery key" (#3568): opens private notes and sets a new passphrase, when the passphrase is forgotten or the key
// file is lost. The same window in both apps. The server checks the key on the notes before it changes anything.

import { icon, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('recover', {
  open: 'Use the recovery key',
  title: 'Open private notes with the recovery key',
  lost: 'The key file of your private notes is missing. If you have an older backup, you can also put the file back. With the recovery key you make it again.',
  forgot: 'The recovery key opens your private notes when the passphrase is forgotten.',
  key: 'Recovery key',
  keyHint:
    'The 64 letters and numbers that were shown once, when you set up your private notes. Dashes and spaces don’t matter.',
  passphrase: 'New passphrase',
  passphraseHint: 'At least 14 characters. It replaces the old one. The recovery key stays the same.',
  go: 'Open my private notes',
  busy: 'Checking the key…',
  cancel: 'Cancel',
  badKey: 'The recovery key has 64 letters and numbers, from 0 to 9 and a to f. This has {count}.',
  short: 'The new passphrase needs at least 14 characters.',
  done: 'Private notes are open. Use the new passphrase from now on.',
});

const KEY_LENGTH = 64;

/** The key without dashes and spaces. */
export const cleanKey = (typed) => String(typed ?? '').replace(/[\s-]/g, '');

/** What is wrong with what was typed, as the name of a sentence, or null. */
export function faultIn({ key, passphrase }) {
  const clean = cleanKey(key);
  if (clean.length !== KEY_LENGTH || /[^a-f0-9]/i.test(clean)) return 'badKey';
  return String(passphrase ?? '').length < 14 ? 'short' : null;
}

/** A field for something secret, with its name above it and a hint below. */
export function passwordField(doc, id, label, hint, autocomplete) {
  const box = mk(doc, 'div', 'tk-recover-field');
  const input = mk(doc, 'input');
  input.id = id;
  input.type = 'password';
  input.setAttribute('autocomplete', autocomplete);
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('aria-describedby', `${id}-hint`);
  const name = mk(doc, 'label', '', label);
  name.setAttribute('for', id);
  const note = mk(doc, 'p', 'tk-check-hint', hint);
  note.id = `${id}-hint`;
  box.append(name, input, note);
  return { box, input };
}

export function createRecover({ doc, api, onOpened, tell = () => {} }) {
  const open = ({ isKeyFileLost = false } = {}) => {
    const opener = doc.activeElement;
    const dialog = mk(doc, 'dialog', 'tk-palette tk-help tk-recover');
    dialog.setAttribute('aria-label', say('title'));
    const button = (label, cls, type, run) => {
      const b = mk(doc, 'button', cls, label);
      b.type = type;
      if (run) b.onclick = run;
      return b;
    };
    const close = () => dialog.close();
    const shut = button('', 'tk-palette-close', 'button', close);
    shut.setAttribute('aria-label', say('cancel'));
    shut.append(icon(doc, 'close'));
    const key = passwordField(doc, 'tk-recover-key', say('key'), say('keyHint'), 'off');
    const pass = passwordField(doc, 'tk-recover-pass', say('passphrase'), say('passphraseHint'), 'new-password');
    const said = mk(doc, 'p', 'form-error');
    said.setAttribute('role', 'alert');
    const go = button(say('go'), 'tk-less-btn is-main', 'submit');
    const row = mk(doc, 'div', 'tk-help-do');
    row.append(go, button(say('cancel'), 'tk-less-btn', 'button', close));
    const form = mk(doc, 'form', 'tk-help-body');
    form.noValidate = true;
    form.append(
      mk(doc, 'h2', 'tk-help-title', say('title')),
      mk(doc, 'p', '', say(isKeyFileLost ? 'lost' : 'forgot')),
      key.box,
      pass.box,
      said,
      row,
    );
    let isBusy = false;
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      if (isBusy) return;
      const typed = { key: key.input.value, passphrase: pass.input.value };
      const fault = faultIn(typed);
      said.textContent = fault ? say(fault, { count: cleanKey(typed.key).length }) : '';
      if (fault) return void (fault === 'short' ? pass : key).input.focus();
      isBusy = true;
      go.textContent = say('busy');
      try {
        const body = { recoveryKey: cleanKey(typed.key), newPassphrase: typed.passphrase };
        await api('/api/host/vault/recover', { method: 'POST', body });
        close();
        await onOpened?.();
        tell(say('done'));
      } catch (err) {
        said.textContent = err.message;
        key.input.focus();
      } finally {
        isBusy = false;
        go.textContent = say('go');
      }
    };
    // The screen under it has keys of its own, and they may not hear these.
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
    dialog.addEventListener('close', () => {
      // Neither may stay in the page.
      key.input.value = '';
      pass.input.value = '';
      dialog.remove();
      if (opener?.isConnected) opener.focus?.();
    });
    dialog.append(shut, form);
    doc.body.append(dialog);
    dialog.showModal();
    key.input.focus();
    return dialog;
  };

  /** Puts the button in the window that asks for the passphrase. Returns what shows it, for when there are private notes. */
  const addTo = (dialog, className) => {
    const b = mk(doc, 'button', className, say('open'));
    b.type = 'button';
    b.onclick = () => {
      dialog.close();
      open();
    };
    dialog.querySelector('.dialog-actions')?.prepend(b);
    return (isWanted) => (b.hidden = !isWanted);
  };
  return { open, addTo };
}
