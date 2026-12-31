// Private notes are open in one workspace at a time (#3553, docs/design/workspaces.md, "Private notes"). Before those of
// another one open, the windows on the ones that are open now save what was typed, and say when they have.
import crypto from 'node:crypto';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

const WAIT_MS = 3000;
/** How long pressing the button again means "go on without them". */
const SURE_MS = 2 * 60 * 1000;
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

  /** Resolves with whether every window on it has saved. One that is closed meanwhile is not waited for. */
  _ask({ store, sseClients }) {
    if (sseClients.size === 0) return true;
    const id = crypto.randomUUID();
    const windows = new Set();
    return new Promise((resolve) => {
      const end = (hasSaved) => {
        clearTimeout(timer);
        clearInterval(look);
        this.waiting.delete(id);
        resolve(hasSaved);
      };
      const check = () => windows.size >= sseClients.size && end(true);
      const timer = setTimeout(() => end(false), this.waitMs);
      const look = setInterval(check, 100);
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
    const isSure = Date.now() - (this.asked.get(sess.csrf) ?? -Infinity) < SURE_MS;
    this.asked.clear();
    if (isSure) return;
    const answers = await Promise.all(others.map((one) => this._ask(one)));
    if (answers.every(Boolean)) return;
    this.asked.set(sess.csrf, Date.now());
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
