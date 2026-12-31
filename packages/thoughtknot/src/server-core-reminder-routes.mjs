// HTTP routes for the user's reminders (#3498). Only for the user's own windows. Never for an assistant.
import { isByAppWindow } from './core-revisions.mjs';
import { addReminder, dropReminder, listReminders, moveReminder, readSettings } from './reminders.mjs';
import { saveReminderSettings } from './settings-save.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export async function handleCoreReminderRoutes({ req, res, method, rest, studioDb, actorCtxFrom }) {
  if (rest !== '/reminders' || !['GET', 'POST'].includes(method)) return false;
  const { actorKind, actorId } = actorCtxFrom(req);
  if (!isByAppWindow(actorId)) assertActorAllowed(actorKind, { privileged: true });
  const isPrivate = studioDb.privacyTier === 'tier1_private';
  if (method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
    if (isPlainObject(body.add)) addReminder(studioDb, body.add);
    else if (isPlainObject(body.move)) moveReminder(studioDb, body.move);
    else if (typeof body.drop === 'string') dropReminder(studioDb, body.drop);
    else if (body.settings && !isPrivate) saveReminderSettings(studioDb, body.settings);
    else throw new Refusal('schema', 'Say what to do with a reminder.');
  }
  const reminders = listReminders(studioDb);
  // The settings are for both vaults, and are kept in the one that is always open.
  // The Mac can show a notice for every workspace, each with its own setting (src/space-jobs.mjs).
  const isMac = process.platform === 'darwin';
  const more = isPrivate ? {} : { settings: readSettings(studioDb.db), is_mac: isMac };
  return (void sendJson(res, 200, { reminders, ...more }), true);
}
