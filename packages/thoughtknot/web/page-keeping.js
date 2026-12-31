// One for each page of the app (#3497): what is saved, the sign that says it, and the keeping of what is typed. The notes
// and the older screens all use it, so they never say different things.

import { createFormKeeper } from './kept-form.js';
import { createKeptTyping } from './kept-typing.js';
import { createSaveSign } from './save-sign.js';
import { createSaveState } from './save-state.js';
import { createVaultTyping, firstThatKeeps } from './vault-typing.js';

/**
 * `userApi` gives the user's own way to the server, or null in a window that has none. `bridge` is the way that such a
 * window has instead. `ping` asks for something small.
 */
export function createPageKeeping({ doc, userApi, bridge = null, getZone, ping, tell, storage }) {
  const readKey = async (zone) => {
    const door = userApi();
    return door ? (await door(`/api/core/${zone}/typing-key`)).key : null;
  };
  const saving = createSaveState({ ping });
  const inBrowser = createKeptTyping({ readKey, ...(storage === undefined ? {} : { storage }) });
  const kept = bridge ? firstThatKeeps(inBrowser, createVaultTyping({ api: bridge })) : inBrowser;
  const forms = createFormKeeper({
    doc,
    saving,
    kept,
    getZone,
    confirm: (what) => (globalThis.window?.__TK_CONFIRM__ ?? (async () => false))(what),
  });
  return {
    saving,
    kept,
    forms,
    makeSign: () => createSaveSign({ doc, saving, tell, onPress: () => forms.showWaiting() }),
    forget: (zone) => {
      kept.forget(zone);
      forms.forgetZone(zone);
    },
  };
}
