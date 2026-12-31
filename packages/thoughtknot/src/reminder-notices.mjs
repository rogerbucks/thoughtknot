// Reminders outside the app, on the Mac that runs the server (#3498). It is the Mac's own notice, sent by a command on this
// computer, so nothing goes through a cloud service. Off until the user turns it on.
import { execFile } from 'node:child_process';
import { dueNow } from '../web/reminder-times.js';
import { listReminders, markTold, readSettings, untold } from './reminders.mjs';
import { sendMacOsNotification } from './watcher-notify.mjs';

const CHECK_MS = 30_000;

const wordsOf = ({ kind, words, title }) => words || (kind === 'review' ? 'Go through your review inbox.' : title);

/** One notice for all that are due, so the end of quiet time is one sound. A private one adds nothing but its number. */
export function noticeOf(open, hidden) {
  const count = open.length + hidden;
  if (count === 0) return null;
  const body = count === 1 ? (open.length ? wordsOf(open[0]) : 'A reminder is due.') : `${count} reminders are due.`;
  return { title: 'ThoughtKnot', body: body || 'A reminder is due.' };
}

/** Answers with the check that the timer runs. */
export function createNotices(coordinator, { send = sendMacOsNotification, platform = process.platform } = {}) {
  // Only times. The private vault locks itself, and its reminders are still due then.
  let waiting = [];
  const isTold = new Set();
  return (now = Date.now()) => {
    const { researchDb, privateDb } = coordinator;
    if (platform !== 'darwin' || !researchDb) return null;
    const settings = readSettings(researchDb.db);
    if (!settings.isOn || !settings.onMac) return null;
    if (privateDb) waiting = untold(privateDb, listReminders(privateDb)).map(({ id, due }) => ({ id, due }));
    const open = untold(researchDb, dueNow(listReminders(researchDb), settings, now).due);
    const hidden = dueNow(waiting, settings, now).due.filter(({ id, due }) => !isTold.has(`${id} ${due}`));
    const notice = noticeOf(open, hidden.length);
    if (!notice) return null;
    markTold(researchDb, open);
    if (privateDb) markTold(privateDb, hidden);
    for (const { id, due } of hidden) isTold.add(`${id} ${due}`);
    send({ ...notice, execFileImpl: (file, args) => execFile(file, args, { timeout: 10_000 }, () => {}), platform });
    return notice;
  };
}

export function keepReminding(coordinator, { everyMs = CHECK_MS } = {}) {
  const check = createNotices(coordinator);
  const timer = setInterval(() => {
    try {
      check();
    } catch (err) {
      console.error(`[reminders] ${err.code || err.name}`);
    }
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
