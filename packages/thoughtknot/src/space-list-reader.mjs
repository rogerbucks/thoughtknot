// Reads the list of workspaces for a program that keeps running (#3553), and reads it again only when its file changed.
// Checking its seal asks the Keychain, which is slow.
import fs from 'node:fs';
import { listPath, requireSpaceList } from './space-list.mjs';

const START_AGAIN_MS = 10_000;
/** A fault that passes, such as a locked Keychain. It is asked again soon, but not for each request. */
const PASSING_MS = 2000;

export class SpaceListReader {
  /** `check` looks at a list that was just read, and throws when it is an older copy. */
  constructor(app, check) {
    this.app = app;
    this.check = check;
    this.seen = null;
  }

  read() {
    const stat = fs.statSync(listPath(this.app.configDir), { bigint: true, throwIfNoEntry: false });
    const mark = stat && `${stat.ino}:${stat.size}:${stat.mtimeNs}`;
    // What is wrong may be put right without a change of the file, such as an app key that is back.
    const { err: before, at } = this.seen ?? {};
    const isStale = before && Date.now() - at >= (before.code === 'needs_repair' ? START_AGAIN_MS : PASSING_MS);
    if (!this.seen || isStale || this.seen.mark !== mark) {
      try {
        const list = requireSpaceList(this.app);
        this.check(list);
        this.seen = { mark, list };
      } catch (err) {
        this.seen = { mark, err, at: Date.now() };
      }
    }
    if (this.seen.err) throw this.seen.err;
    return this.seen.list;
  }
}
