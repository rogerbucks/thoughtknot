// What the reasons kept in test/seen-failing/ excuse (spec §12, tests_first). `exceptions` is what exceptionsIn reads, in
// scripts/tests-first-records.mjs. The command is scripts/tests-first.mjs.

/**
 * The name a reason for a whole test file at one commit keeps in place of a test's. No test is called that, as a commit
 * id is in it, and each commit has a reason of its own.
 */
export const wholeFileTest = (commit) => `whole file at ${commit}`;

/** Whether `exceptions` keeps a reason of its own for `test` in `file`: never one inherited, as `toString` is. */
export const excused = (exceptions, file, test) =>
  Object.hasOwn(exceptions, file) && Object.hasOwn(exceptions[file], test);

/** Whether `exceptions` keeps a reason for `test` in `file` that is not for a fault: one for a test that passed first. */
export const plainExcused = (exceptions, file, test) =>
  excused(exceptions, file, test) && exceptions[file][test].fault !== true;

/** Whether `exceptions` keeps a reason that `test` in `file` failed at its own commit `commit`, among those it names. */
export const faultExcused = (exceptions, file, test, commit) =>
  excused(exceptions, file, test) &&
  exceptions[file][test].fault === true &&
  exceptions[file][test].whole_file !== true &&
  exceptions[file][test].commits.includes(commit);

/** Whether `exceptions` keeps a reason for the whole of `file` not replayed at `commit` (--excuse --whole-file). */
export const wholeFileExcused = (exceptions, file, commit) =>
  excused(exceptions, file, wholeFileTest(commit)) && exceptions[file][wholeFileTest(commit)].whole_file === true;
