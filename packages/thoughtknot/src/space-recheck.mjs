// Asks again, just before something is saved, whether the one who asked for it still may (#3553). A tool can wait for a web
// page or a model, and in that time the user can take a workspace back. Every save goes through `writeImmediate` in
// sqlite-engine.mjs, which calls `checkBeforeSave`, so no tool can forget it.
import { AsyncLocalStorage } from 'node:async_hooks';

const checks = new AsyncLocalStorage();

/** Runs `fn`, and everything it waits for. Before each save in it `check` is called, and stops the save by throwing. */
export const askingBeforeSaves = (check, fn) => checks.run(check, fn);

export function checkBeforeSave() {
  const check = checks.getStore();
  // The check may itself note something in a database.
  if (check) checks.run(null, check);
}
