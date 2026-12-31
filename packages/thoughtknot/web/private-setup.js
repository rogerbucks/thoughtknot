// Setting up private notes for the first time: choose a passphrase, then save the recovery key. The same window in both
// apps. The key is shown only here, so the window stays until the user says that it is saved.

import { icon, mk } from './note-screen-menus.js';
import { passwordField } from './private-recover.js';
import { wordsFor } from './words.js';

const say = wordsFor('private-setup', {
  title: 'Set up your private vault',
  about: 'Private notes are locked with a passphrase that only you know. No assistant can read them.',
  passphrase: 'Choose a passphrase',
  passphraseHint: 'At least 14 characters. A few words that only you would put together work well.',
  again: 'Type it again',
  againHint: 'This catches a typing mistake.',
  go: 'Set up',
  busy: 'Setting up…',
  cancel: 'Cancel',
  short: 'The passphrase needs at least 14 characters. This has {count}.',
  different: 'The two are not the same. Type it again.',
  keyTitle: 'Save your recovery key',
  keyAbout: 'Your private vault is ready. If you forget the passphrase, only this key opens your private notes.',
  keyWhere: 'Keep it in your password manager. You see it only this once.',
  copy: 'Copy the key',
  copied: 'Copied. Now paste it somewhere safe.',
  copyByHand: 'The key is selected. Copy it by hand.',
  saved: 'I have saved it',
  saveFirst: 'Save the key first, then press “I have saved it”.',
  done: 'Your private vault is ready and open.',
  donePrivate: 'Your private vault is ready. You are in Private now, so new notes go there.',
  researchOnly:
    'This window shows Research only. Write your private notes on the main page of ThoughtKnot, in Private.',
});

/** What is wrong with what was typed, as the name of a sentence, or null. */
export function faultInNew({ passphrase, again }) {
  if (passphrase.length < 14) return 'short';
  return passphrase === again ? null : 'different';
}

/**
 * `onShown` gets the title of the first step, to say below it what opening these notes locks. `isResearchOnly` is for a
 * page that has no private notes to go to.
 */
export function createPrivateSetup({
  doc,
  api,
  onOpened,
  onShown = () => {},
  tell = () => {},
  isResearchOnly = false,
}) {
  const button = (label, cls, type, run) => {
    const b = mk(doc, 'button', cls, label);
    b.type = type;
    if (run) b.onclick = run;
    return b;
  };
  const rowOf = (...buttons) => {
    const row = mk(doc, 'div', 'tk-help-do');
    row.append(...buttons);
    return row;
  };
  const titleOf = (dialog, words) => {
    dialog.setAttribute('aria-label', words);
    return mk(doc, 'h2', 'tk-help-title', words);
  };

  let keyDialog = null;
  /** The second step. Only its own button closes it. */
  function showKey(dialog, recoveryKey) {
    const key = mk(doc, 'p', 'tk-setup-key', recoveryKey);
    key.tabIndex = 0;
    const said = mk(doc, 'p', 'tk-check-hint');
    said.setAttribute('role', 'status');
    const copy = async () => {
      try {
        await globalThis.navigator.clipboard.writeText(recoveryKey);
        said.textContent = say('copied');
      } catch {
        // Not every window lets a page copy.
        doc.getSelection?.()?.selectAllChildren(key);
        said.textContent = say('copyByHand');
      }
    };
    const stay = (ev) => {
      ev.preventDefault();
      said.textContent = say('saveFirst');
    };
    dialog.addEventListener('cancel', stay);
    dialog.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') stay(ev);
    });
    const first = button(say('copy'), 'tk-less-btn is-main', 'button', copy);
    const body = mk(doc, 'div', 'tk-help-body');
    const saved = button(say('saved'), 'tk-less-btn', 'button', () => dialog.close());
    body.append(
      titleOf(dialog, say('keyTitle')),
      mk(doc, 'p', '', say('keyAbout')),
      mk(doc, 'p', '', say('keyWhere')),
      ...(isResearchOnly ? [mk(doc, 'p', '', say('researchOnly'))] : []),
      key,
      said,
      rowOf(first, saved),
    );
    dialog.replaceChildren(body);
    keyDialog = dialog;
    first.focus();
    dialog.addEventListener('close', () => {
      // It may not stay in the page.
      dialog.replaceChildren();
      keyDialog = null;
    });
  }

  const open = () => {
    const opener = doc.activeElement;
    const dialog = mk(doc, 'dialog', 'tk-palette tk-help tk-recover');
    const close = () => dialog.close();
    const shut = button('', 'tk-palette-close', 'button', close);
    shut.setAttribute('aria-label', say('cancel'));
    shut.append(icon(doc, 'close'));
    const pass = passwordField(doc, 'tk-setup-pass', say('passphrase'), say('passphraseHint'), 'new-password');
    const again = passwordField(doc, 'tk-setup-again', say('again'), say('againHint'), 'new-password');
    const said = mk(doc, 'p', 'form-error');
    said.setAttribute('role', 'alert');
    const go = button(say('go'), 'tk-less-btn is-main', 'submit');
    const form = mk(doc, 'form', 'tk-help-body');
    form.noValidate = true;
    const title = titleOf(dialog, say('title'));
    form.append(
      title,
      mk(doc, 'p', '', say('about')),
      pass.box,
      again.box,
      said,
      rowOf(go, button(say('cancel'), 'tk-less-btn', 'button', close)),
    );
    const empty = () => {
      pass.input.value = '';
      again.input.value = '';
    };
    let isBusy = false;
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      if (isBusy) return;
      const typed = { passphrase: pass.input.value, again: again.input.value };
      const fault = faultInNew(typed);
      said.textContent = fault ? say(fault, { count: typed.passphrase.length }) : '';
      if (fault) return void (fault === 'short' ? pass : again).input.focus();
      isBusy = true;
      go.textContent = say('busy');
      let made;
      try {
        made = await api('/api/host/vault/init', { method: 'POST', body: { passphrase: typed.passphrase } });
      } catch (err) {
        said.textContent = err.message;
        pass.input.focus();
        return;
      } finally {
        isBusy = false;
        go.textContent = say('go');
      }
      empty();
      // Closed while the server was busy. The key has to be seen all the same.
      if (!dialog.isConnected) {
        doc.body.append(dialog);
        dialog.showModal();
      }
      showKey(dialog, made.recoveryKey);
      try {
        await onOpened?.();
        tell(say(isResearchOnly ? 'done' : 'donePrivate'));
      } catch (err) {
        tell(err.message);
      }
    };
    // The screen under it has keys of its own, and they may not hear these.
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
    dialog.addEventListener('close', () => {
      empty();
      dialog.remove();
      if (opener?.isConnected) opener.focus?.();
    });
    dialog.append(shut, form);
    doc.body.append(dialog);
    dialog.showModal();
    onShown(title);
    pass.input.focus();
    return dialog;
  };
  /** The window with the key while it is there, for what clears the page when private notes are locked. */
  return { open, showsKey: () => keyDialog };
}
