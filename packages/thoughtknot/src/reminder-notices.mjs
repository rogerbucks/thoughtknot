// Reminders outside the app, on the Mac that runs the server (#3498). It is the Mac's own notice, sent by a command on this
// computer, so nothing goes through a cloud service. Off until the user turns it on.
import { execFile } from 'node:child_process';
import { dueNow, quietUntil } from '../web/reminder-times.js';
import { listReminders, markTold, readSettings, untold } from './reminders.mjs';
import { sendMacOsNotification } from './watcher-notify.mjs';

const CHECK_MS = 30_000;

const sayIfFailed = (err) => err && console.error(`[reminders] ${err.code || err.name}`);

const wordsOf = ({ kind, words, title }) => words || (kind === 'review' ? 'Go through your review inbox.' : title);

/** One notice for all that are due, so the end of quiet time is one sound. A private one adds nothing but its number. */
export function noticeOf(open, hidden) {
  const count = open.length + hidden;
  if (count === 0) return null;
  const body = count === 1 ? (open.length ? wordsOf(open[0]) : 'A reminder is due.') : `${count} reminders are due.`;
  return { title: 'ThoughtKnot', body: body || 'A reminder is due.' };
}

/**
 * Answers with the check that the timer runs. Its `nextAt` says when there can be something new, if no reminder changes.
 * With `hidesWords` a notice says only that something is due, as for a workspace that can belong to a client.
 */
export function createNotices(
  coordinator,
  { send = sendMacOsNotification, platform = process.platform, hidesWords = false } = {},
) {
  // Only times. The private vault locks itself, and its reminders are still due then.
  let waiting = [];
  const isTold = new Set();
  const waitingNow = () => waiting.filter(({ id, due }) => !isTold.has(`${id} ${due}`));
  const check = (now = Date.now()) => {
    const { researchDb, privateDb } = coordinator;
    if (platform !== 'darwin' || !researchDb) return null;
    const settings = readSettings(researchDb.db);
    if (!settings.isOn || !settings.onMac) return null;
    if (privateDb) waiting = untold(privateDb, listReminders(privateDb)).map(({ id, due }) => ({ id, due }));
    const open = untold(researchDb, dueNow(listReminders(researchDb), settings, now).due);
    const hidden = dueNow(waitingNow(), settings, now).due;
    const notice = noticeOf(open, hidden.length);
    if (!notice) return null;
    if (hidesWords) notice.body = 'Something is due in ThoughtKnot.';
    markTold(researchDb, open);
    if (privateDb) markTold(privateDb, hidden);
    for (const { id, due } of hidden) isTold.add(`${id} ${due}`);
    send({ ...notice, execFileImpl: (file, args) => execFile(file, args, { timeout: 10_000 }, sayIfFailed), platform });
    return notice;
  };
  check.nextAt = (now = Date.now()) => {
    const { researchDb } = coordinator;
    const settings = readSettings(researchDb.db);
    if (platform !== 'darwin' || !settings.isOn || !settings.onMac) return Infinity;
    const next = Math.min(...[...untold(researchDb, listReminders(researchDb)), ...waitingNow()].map(({ due }) => due));
    return next > now ? next : (quietUntil(settings, now, settings.zone) ?? now);
  };
  return check;
}

/** `spaces` is what the server has open of the workspaces, or null while there are none (#3553). */
export function keepReminding(coordinator, { everyMs = CHECK_MS, spaces = null } = {}) {
  const check = createNotices(coordinator);
  const run = (look) => {
    try {
      look();
    } catch (err) {
      sayIfFailed(err);
    }
  };
  const timer = setInterval(() => {
    run(() => (spaces?.isFirstOn() ?? true) && check());
    run(() => spaces?.remind());
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
