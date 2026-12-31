// Reads the list of workspaces for a program that keeps running (#3553), and reads it again only when its file changed.
// Checking its seal asks the Keychain, which is slow.
import fs from 'node:fs';
import { listPath, requireSpaceList } from './space-list.mjs';

const START_AGAIN_MS = 10_000;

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
    const isStale = this.seen?.err && Date.now() - this.seen.at >= START_AGAIN_MS;
    if (!mark || isStale || this.seen?.mark !== mark) {
      try {
        const list = requireSpaceList(this.app);
        this.check(list);
        this.seen = { mark, list };
      } catch (err) {
        // A Keychain that was locked can be open the next time, with the same file.
        this.seen = { mark: err.code === 'needs_repair' ? mark : null, err, at: Date.now() };
      }
    }
    if (this.seen.err) throw this.seen.err;
    return this.seen.list;
  }
}
