// What the screens ask about the workspaces themselves (#3553, step 6): their names, and making, changing, archiving and
// restoring them. Only for the signed-in user of the browser. No tool of an assistant and no pane comes here.
import path from 'node:path';
import { askAgain, requireAgain } from './ask-again.mjs';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { handleAssistantScreens, openAsks } from './space-assistants.mjs';
import { openOldTokens } from './space-old-tokens.mjs';
import { handleSpaceCopies } from './space-copy-routes.mjs';
import { readBackupNotes } from './space-backup.mjs';
import { archiveSpace, reopenSpace } from './space-care.mjs';
import { faultOf, handleMend } from './space-mend.mjs';
import { requireAppKey } from './space-keys.mjs';
import { COLOURS, SYMBOLS, findSpace, rootOf } from './space-list.mjs';
import { createPrivateOnly, isPrivateOnly, readPrivateNames, renamePrivate } from './space-private-only.mjs';
import { isKeySaved, keyIdIn } from './space-recovery.mjs';
import { listSpaceBackups, restoreSpace } from './space-restore.mjs';
import { changeLook, createSpace, readSpaceNames } from './spaces.mjs';
import { readWorkflow, setWorkflow } from './workflow.mjs';

const ROUTE = '/api/host/spaces';

/** The backup of one, in the words of a screen. The first one is backed up as it always was, so it has no line here. */
function backupOf(notes, { code, first }) {
  const note = notes[code];
  if (first || !note) return null;
  const { at = null, goodAt = null, ok = false, missingFiles = 0, unsealedFiles = 0 } = note;
  return { at, goodAt, ok, missingFiles, unsealedFiles };
}

const viewOf = (entry, { names, notes, asks, openCodes }, isOther) => ({
  code: entry.code,
  // One that can't be read is null, and the screen says so.
  name: names.get(entry.code) ?? null,
  isFirst: entry.first,
  // Its name is private too, so it is null while those notes are locked.
  isPrivateOnly: isPrivateOnly(entry),
  holds: entry.holds,
  colour: entry.colour,
  symbol: entry.symbol,
  state: entry.state,
  backup: backupOf(notes, entry),
  // Its key is wrapped by an app key that this Mac doesn't have.
  needsKey: isOther,
  isPrivateOpen: openCodes.includes(entry.code),
  asks: asks.filter(({ code }) => code === entry.code).length,
});

function hasOtherKey(app, list, entry) {
  if (entry.first || entry.state !== 'repair') return false;
  const id = keyIdIn(rootOf(entry, app.spacesRoot));
  return id !== null && id !== list.appKeyId;
}

/** All workspaces, for the signed-in user. */
export function listForScreen({ app, list, openCodes = [], privateNames = [], externalTokens = null }) {
  const appKey = requireAppKey(app.keyStore, list.appKeyId);
  try {
    const names = new Map([...readSpaceNames(list, appKey), ...privateNames]);
    const notes = readBackupNotes(app.configDir);
    const asks = [
      ...openAsks(app, list, externalTokens),
      ...(externalTokens ? openOldTokens(externalTokens, list) : []),
    ];
    return {
      isOn: true,
      isKeySaved: isKeySaved(app, list),
      spaces: list.spaces.map((entry) =>
        viewOf(entry, { names, notes, asks, openCodes }, hasOtherKey(app, list, entry)),
      ),
      looks: { colours: COLOURS, symbols: SYMBOLS },
    };
  } finally {
    appKey.fill(0);
  }
}

/** The research notes of one workspace, opened when they are not yet. */
const withNotes = (spaces, code, fn) =>
  spaces.run(code, ({ coordinator }) => fn(coordinator.researchDb), { mayUpdate: true });

/** Null when the notes can't be read, such as when they are restored for that. */
async function workflowNow(spaces, code) {
  try {
    return await withNotes(spaces, code, (db) => readWorkflow(db));
  } catch (err) {
    if (err instanceof Refusal) return null;
    throw err;
  }
}

/** What the user can do with one workspace. */
const ACTIONS = Object.freeze({
  look: async (spaces, code, { name, colour, symbol }) => {
    const isHidden = isPrivateOnly(findSpace(spaces.list(), code));
    if (isHidden && name !== undefined) await renamePrivate(spaces, code, name);
    changeLook(spaces.app, code, { name: isHidden ? undefined : name, colour, symbol });
  },
  workflow: (spaces, code, { workflow }) => withNotes(spaces, code, (db) => void setWorkflow(db, workflow)),
  // Beside the first one's own backups, which is where the job puts them too.
  archive: ({ app, first }, code) =>
    void archiveSpace(app, code, { backupRoot: folderFor(app, code) ?? path.join(first.vaultRoot, 'backups') }),
  reopen: ({ app }, code) => void reopenSpace(app, code),
  check: async (spaces, code) => void (await spaces.check(code)),
  restore: async (spaces, code, { research = null, private: hidden = null }) => {
    const { app } = spaces;
    const before = await workflowNow(spaces, code);
    const { setAside } = await restoreSpace(app, code, { research, private: hidden });
    // A backup from before "After I check" must not let changes by assistants show unseen again.
    if (before !== null && before !== 'straight') await withNotes(spaces, code, (db) => void setWorkflow(db, before));
    return { hasOldFolder: Boolean(setAside) };
  },
});

/** The folder that the job used last, without `spaces/CODE` at its end. */
function folderFor(app, code) {
  const { folder } = readBackupNotes(app.configDir)[code] ?? {};
  return folder ? path.dirname(path.dirname(folder)) : null;
}

export async function handleSpaceScreens(ctx) {
  const { req, res, method, pathname, spaces } = ctx;
  if (await handleAssistantScreens(ctx)) return true;
  if (pathname !== ROUTE && !pathname.startsWith(`${ROUTE}/`)) return false;
  if (!spaces) {
    if (method !== 'GET' || pathname !== ROUTE) throw new Refusal('not_found', 'There is one workspace here.');
    sendJson(res, 200, { isOn: false, spaces: [] });
    return true;
  }
  const { app } = spaces;
  const answer = (status = 200, more = {}) => {
    const list = spaces.list();
    const open = { openCodes: spaces.openPrivateCodes(), privateNames: readPrivateNames(spaces, list) };
    sendJson(res, status, { ...listForScreen({ app, list, ...open, externalTokens: ctx.externalTokens }), ...more });
  };
  if (await handleMend(ctx, answer)) return true;
  const fault = faultOf(spaces);
  if (fault) {
    // The window says what is wrong, and what the user can do about it.
    if (method !== 'GET' || pathname !== ROUTE || fault.code !== 'needs_repair') throw fault;
    sendJson(res, 200, { isOn: true, spaces: [], fault: { part: fault.part, message: fault.message } });
    return true;
  }
  if (await handleSpaceCopies(ctx)) return true;
  if (pathname === ROUTE && method === 'GET') {
    answer();
    return true;
  }
  if (pathname === ROUTE && method === 'POST') {
    const { name, kind = 'client', passphrase } = await readJsonBody(req);
    if (kind === 'private') answer(201, await createPrivateOnly(spaces, { name, passphrase, sess: ctx.sess }));
    else answer(201, { code: createSpace({ ...app, name, kind }).code });
    return true;
  }
  const [code, action, ...rest] = pathname.slice(ROUTE.length + 1).split('/');
  if (rest.length > 0) throw new Refusal('not_found', 'Unknown API route.');
  findSpace(spaces.list(), code);
  if (method === 'GET' && action === 'backups') {
    sendJson(res, 200, listSpaceBackups(app, code));
    return true;
  }
  if (method === 'GET' && action === 'workflow') {
    sendJson(res, 200, { workflow: await withNotes(spaces, code, readWorkflow) });
    return true;
  }
  if (method !== 'POST' || !Object.hasOwn(ACTIONS, action ?? '')) {
    throw new Refusal('not_found', 'Unknown API route.');
  }
  const { proof, isQuestion, ...body } = await readJsonBody(req);
  if (action === 'workflow') {
    // Without the check, what an assistant changes shows everywhere at once, so that is one more thing given to it.
    const isLess = body.workflow === 'straight' && (await withNotes(spaces, code, readWorkflow)) !== 'straight';
    const what = `workflow ${code} straight`;
    if (isQuestion) {
      sendJson(res, 200, { again: isLess ? await askAgain(ctx, what) : null, isNeeded: isLess });
      return true;
    }
    if (isLess) await requireAgain(ctx, what, proof);
  }
  const more = await ACTIONS[action](spaces, code, body);
  // Windows on it hear at once that it changed.
  spaces.look();
  answer(200, more);
  return true;
}
