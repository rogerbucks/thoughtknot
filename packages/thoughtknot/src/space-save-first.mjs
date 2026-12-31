// Private notes are open in one workspace at a time (#3553, docs/design/workspaces.md, "Private notes"). Before those of
// another one open, the windows on the ones that are open now save what was typed, and say when they have.
import crypto from 'node:crypto';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

const WAIT_MS = 3000;
/** How long pressing the button again means "go on without them". */
const SURE_MS = 2 * 60 * 1000;
/** A browser tries again after about three seconds. */
export const LOST_MS = 5000;
const OPENS = /^\/api\/host\/vault\/(?:init|unlock|recover)$/;
const SAVED = '/api/host/vault/saved';

export class SaveFirst {
  /** `openOnes()` gives the parts of each workspace whose private notes are open: `{ store, sseClients }`. */
  constructor(openOnes, { waitMs = WAIT_MS } = {}) {
    this.openOnes = openOnes;
    this.waitMs = waitMs;
    this.waiting = new Map();
    this.asked = new Map();
  }

  /**
   * Resolves with whether every window that is on it now has saved. One that goes away without an answer has not: what was
   * typed there may be lost. A page from before windows had a name is only counted.
   */
  _ask({ store, sseClients }) {
    // One whose connection just dropped can be there still, with words that it could not save.
    const hasLost = [...(sseClients.left?.values() ?? [])].some((at) => Date.now() - at < LOST_MS);
    if (sseClients.size === 0) return !hasLost;
    const id = crypto.randomUUID();
    const windows = new Set();
    const named = new Set([...sseClients].map((res) => res.windowName).filter(Boolean));
    const unnamed = [...sseClients].filter((res) => !res.windowName).length;
    const hasAll = () =>
      [...named].every((name) => windows.has(name)) &&
      [...windows].filter((name) => !named.has(name)).length >= unnamed;
    return new Promise((resolve) => {
      const end = (hasSaved) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        resolve(hasSaved && !hasLost);
      };
      const check = () => hasAll() && end(true);
      const timer = setTimeout(() => end(false), this.waitMs);
      this.waiting.set(id, { store, said: (by) => (windows.add(by), check()) });
      for (const res of sseClients)
        if (!res.writableEnded) res.write(`data: ${JSON.stringify({ type: 'save-now', id })}\n\n`);
    });
  }

  /** Before private notes open in the workspace with these parts. Refuses once when something may not be saved. */
  async before({ method, pathname, sess }, parts) {
    if (method === 'POST' && OPENS.test(pathname)) await this.beforeOpening(sess, parts.store);
  }

  async beforeOpening(sess, own) {
    const others = this.openOnes().filter(({ store }) => store !== own);
    if (others.length === 0) return;
    // The second press is for the same place only, and the windows are asked again: more can be typed by now.
    const before = this.asked.get(sess.csrf);
    const isSure = before?.own === own && Date.now() - before.at < SURE_MS;
    this.asked.clear();
    const answers = await Promise.all(others.map((one) => this._ask(one)));
    if (isSure || answers.every(Boolean)) return;
    this.asked.set(sess.csrf, { own, at: Date.now() });
    throw new Refusal(
      'conflict',
      'Private notes in another workspace are open, and a window there may have words that are not saved. ' +
        'Look there first, or press the button again to go on without them.',
    );
  }

  /** A window says that it has saved. True when this request was that. */
  async hears({ req, res, method, pathname }, { store }) {
    if (method !== 'POST' || pathname !== SAVED) return false;
    const { id, by } = await readJsonBody(req);
    const one = this.waiting.get(id);
    if (one?.store === store && typeof by === 'string') one.said(by.slice(0, 64));
    sendJson(res, 200, { ok: true });
    return true;
  }
}
