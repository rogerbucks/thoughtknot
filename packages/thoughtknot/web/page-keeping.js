// One for each page of the app (#3497): what is saved, the sign that says it, and the keeping of what is typed. The notes
// and the older screens all use it, so they never say different things.

import { deviceHistory } from './device-history.js';
import { createFormKeeper } from './kept-form.js';
import { createKeptLook } from './kept-look.js';
import { createKeptTyping } from './kept-typing.js';
import { createOwnTyping } from './own-typing.js';
import { createSaveSign, explain } from './save-sign.js';
import { createSaveState } from './save-state.js';
import { createVaultTyping, firstThatKeeps } from './vault-typing.js';

/** The question of the older screens where they are loaded, and the same one here for a page without them. */
function ask(doc, what) {
  const { title, message, confirmLabel, cancelLabel } = what;
  const shared = globalThis.window?.__TK_CONFIRM__;
  if (shared) return shared(what);
  const mk = (tag, cls, text = '') => Object.assign(doc.createElement(tag), { className: cls, textContent: text });
  const before = doc.activeElement;
  return new Promise((resolve) => {
    const box = mk('dialog', 'host-dialog');
    box.setAttribute('aria-label', title);
    const actions = mk('div', 'dialog-actions');
    const cancel = mk('button', 'btn-secondary', cancelLabel);
    const go = mk('button', 'btn-primary', confirmLabel);
    for (const button of [cancel, go]) button.type = 'button';
    cancel.onclick = () => box.close('');
    go.onclick = () => box.close('ok');
    box.addEventListener('close', () => {
      box.remove();
      before?.focus?.();
      resolve(box.returnValue === 'ok');
    });
    actions.append(cancel, go);
    box.append(mk('h1', 'tk-dialog-title', title), mk('p', '', message), actions);
    doc.body.append(box);
    box.showModal();
  });
}

/**
 * `userApi` gives the user's own way to the server, or null in a window that has none. `bridge` is the way that such a
 * window has instead. `ping` asks for something small.
 */
export function createPageKeeping({ doc, userApi, bridge = null, getZone, ping, tell, storage, locks }) {
  const readKey = async (zone) => {
    const door = userApi();
    return door ? (await door(`/api/core/${zone}/typing-key`)).key : null;
  };
  const saving = createSaveState({ ping });
  const inBrowser = createKeptTyping({ readKey, locks, ...(storage === undefined ? {} : { storage }) });
  const kept = createOwnTyping(bridge ? firstThatKeeps(inBrowser, createVaultTyping({ api: bridge })) : inBrowser);
  const forms = createFormKeeper({
    doc,
    saving,
    kept,
    getZone,
    confirm: (what) => ask(doc, what),
  });
  const keptLook = createKeptLook({
    api: bridge ?? ((...given) => userApi()(...given)),
    prefs: () => globalThis.window?.__TK_UI_PREFS__,
  });
  const look = {
    /** Follows the display settings from here on, once the page has them. */
    watch: () => deviceHistory.watch(),
    load() {
      deviceHistory.watch();
      return keptLook.load();
    },
  };
  deviceHistory.watch();
  let isLost = false;
  /** The reason can be read once. There are no words to go back to, so then it is over. */
  const readWhy = () => {
    if (!isLost || saving.state() !== 'failed') return false;
    tell(explain(saving));
    isLost = false;
    saving.saved('change');
    return true;
  };
  return {
    saving,
    kept,
    forms,
    look,
    makeSign: () => createSaveSign({ doc, saving, tell, onPress: () => forms.showWaiting() || readWhy() }),
    /** Runs a change that has no form, such as a delete, and lets the sign say so when it was not saved. */
    async change(run) {
      const key = {};
      saving.typed(key);
      try {
        const out = await run();
        isLost = false;
        saving.saved('change');
        return out;
      } catch (err) {
        // A form says it by itself, and keeps the words.
        if (!forms.isSaving()) {
          isLost = true;
          saving.refused('change', err.message);
        }
        throw err;
      } finally {
        saving.saved(key);
      }
    },
    forget: (zone) => {
      kept.forget(zone);
      forms.forgetZone(zone);
    },
  };
}
