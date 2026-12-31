// Asks again, just before something is saved, whether the one who asked for it still may (#3553). A tool can wait for a web
// page or a model, and in that time the user can take a workspace back. Every save goes through `writeImmediate` in
// sqlite-engine.mjs, which calls `checkBeforeSave`, so no tool can forget it.
import { AsyncLocalStorage } from 'node:async_hooks';

const checks = new AsyncLocalStorage();

/** Runs `fn`, and everything it waits for. Before each save in it `check` is called, and stops the save by throwing. */
export const askingBeforeSaves = (check, fn) => checks.run(check, fn);

const stops = new WeakSet();

export function checkBeforeSave() {
  const check = checks.getStore();
  if (!check) return;
  try {
    // The check may itself note something in a database.
    checks.run(null, check);
  } catch (err) {
    stops.add(err);
    throw err;
  }
}

/** Whether a save failed because of that check. A job with many parts then stops, and doesn't go on to the next part. */
export const wasTakenBack = (err) => stops.has(err);
