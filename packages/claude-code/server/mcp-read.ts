// The MCP server's read of a note, safe against a swap after its check (editor spec §77, host_opens_no_hidden_note).
// The server settles a note's links and checks it is inside the folder. Then it reads that settled path. A folder on
// the way could be swapped for a link in between. So the read opens the file first. Then it makes sure the open file
// is the one at that path, with no link on the way:
// - On macOS the open refuses a link anywhere in the path (O_NOFOLLOW_ANY). The settled path has none.
// - On Linux the open file's own path, as the system gives it, must be the settled path.
// - Elsewhere the path is settled again, and must be the same. The open file and the file at the path must also be
//   one file. Both checks run after the open.
import { constants } from 'node:fs';
import { open, readlink, realpath, stat } from 'node:fs/promises';

/** macOS's flag that refuses a link in any part of the path. Node does not name it. */
const O_NOFOLLOW_ANY = 0x20000000;

/** The text of the note at `path`, a path with its links already settled. Rejects if the open file is not that one. */
export async function safeRead(path: string): Promise<string> {
  const mac = process.platform === 'darwin';
  const handle = await open(path, constants.O_RDONLY | (mac ? O_NOFOLLOW_ANY : (constants.O_NOFOLLOW ?? 0)));
  try {
    if (!mac) {
      const opened = await handle.stat();
      if (process.platform === 'linux') {
        if ((await readlink(`/proc/self/fd/${handle.fd}`)) !== path) throw new Error('moved');
      } else {
        const now = await stat(path);
        if ((await realpath(path)) !== path || now.dev !== opened.dev || now.ino !== opened.ino)
          throw new Error('moved');
      }
    }
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}
