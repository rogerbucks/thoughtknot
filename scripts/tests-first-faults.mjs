// Reasons for faults (spec §12, tests_first). A new test that failed at its own commit is kept in the record as not
// replayed. `--excuse --fault` keeps the reason it did, in test/seen-failing/. Records and reasons are kept by
// scripts/tests-first-records.mjs; the command is scripts/tests-first.mjs.
import {
  EXCUSALS,
  RecordsError,
  excusalName,
  exceptionsIn,
  excuse,
  keep,
  readRecords,
} from './tests-first-records.mjs';
import { wholeFileTest } from './tests-first-reasons.mjs';

/** Each commit at which the records hold a fault of `test` in `file`, with the file's entry in that commit's record. */
function faultsOf(repo, file, test) {
  return [...readRecords(repo).commits.values()].flatMap((r) =>
    r.files.filter((f) => f.file === file && (f.faults ?? []).some((x) => x.test === test)).map((f) => [r.commit, f]),
  );
}

/**
 * Keeps the reason `test`, in the test file `file`, failed at its own commit and so could not be replayed. `evidence`
 * says why, and which commit fixed it. Gives the file's path from the root. The reason names every commit at which
 * the records hold that fault. So a later fault of the same test, recorded after, is not excused by it. Only a fault of
 * a file that was replayed is excused. If no test of a file passed at its own commit, the file was not replayed at
 * all. A reason would not make it so. A reason for any other test is refused. A reason kept already is replaced
 * only when `force` is given.
 */
export function excuseFault(repo, file, test, evidence, force = false) {
  const rel = `${EXCUSALS}/${excusalName(file, test)}`;
  const held = faultsOf(repo, file, test);
  const commits = held
    .filter(([, f]) => !f.notReplayed)
    .map(([commit]) => commit)
    .sort(); // sorted, so the reason file is the same wherever it is written
  if (held.length && !commits.length)
    throw new RecordsError(
      `${rel}: no test in ${file} passes at its own commit, so the file was not replayed, and a reason would not make it so`,
    );
  if (!commits.length) throw new RecordsError(`${rel}: the records hold no fault of "${test}" in ${file}`);
  return keep(repo, file, test, { seen_failing_first: false, fault: true, commits, evidence }, force);
}

/**
 * Keeps one reason that the whole test file `file` was not replayed at `commit`. That is a commit id, or the start of one
 * that is unique among the recorded commits. It is for a file the commit's record holds as not replayed, such as one
 * whose source was cut short. A file that was replayed is refused, so no test that should have failed first is hidden.
 * The reason covers that commit alone. It is kept under the test name `whole file at <commit>`. Gives the file's path
 * from the root. A reason kept already is replaced only when `force` is given.
 */
export function excuseWholeFile(repo, file, commit, evidence, force = false) {
  const { commits } = readRecords(repo);
  const found = [...commits.keys()].filter((c) => commit.length >= 7 && c.startsWith(commit));
  if (found.length !== 1)
    throw new RecordsError(
      found.length
        ? `${commit} starts ${found.length} recorded commits; give more of it`
        : `no recorded commit starts with ${commit}`,
    );
  const id = found[0];
  const held = commits.get(id).files.find((f) => f.file === file);
  const rel = `${EXCUSALS}/${excusalName(file, wholeFileTest(id))}`;
  if (!held) throw new RecordsError(`${rel}: the record of ${id.slice(0, 7)} holds no record of ${file}`);
  if (!held.notReplayed || held.failedFirst?.length || held.passedFirst?.length)
    throw new RecordsError(
      `${rel}: ${file} was replayed at ${id.slice(0, 7)}, so a reason for the whole file would hide a test that ` +
        'should have failed first. Keep a reason for the test instead.',
    );
  const reason = { seen_failing_first: false, fault: true, whole_file: true, commits: [id], evidence };
  return keep(repo, file, wholeFileTest(id), reason, force);
}

/**
 * The commits a fault reason names that the records do not hold as a fault of its test. For a whole-file reason, they
 * are those where the file was not replayed. Each is given as
 * `file :: test @ commit`: a wrong commit, or one a rebase has replaced. Empty when every reason is as it should be.
 */
export function faultReasonsWithoutFault(repo) {
  return Object.entries(exceptionsIn(repo)).flatMap(([file, tests]) =>
    Object.entries(tests)
      .filter(([, reason]) => reason.fault === true)
      .flatMap(([test, reason]) => {
        // a whole-file reason holds where the commit's record holds that file as not replayed
        const held = reason.whole_file
          ? [...readRecords(repo).commits.values()]
              .filter((r) => r.files.some((f) => f.file === file && f.notReplayed))
              .map((r) => r.commit)
          : faultsOf(repo, file, test)
              .filter(([, f]) => !f.notReplayed)
              .map(([commit]) => commit);
        return reason.commits.filter((c) => !held.includes(c)).map((c) => `${file} :: ${test} @ ${c}`);
      }),
  );
}

const isFlag = (a) => a === '--force' || a === '--fault' || a === '--whole-file';

/**
 * The words after `--excuse`: `--force`, `--fault` and `--whole-file`, in either order, and only before its three
 * arguments. One after them is not a flag but an argument. A flag in an argument's place, or --fault with --whole-file,
 * leaves `args` empty, so the usage is printed.
 */
export function parseExcuse(rest) {
  const lead = rest.findIndex((a) => !isFlag(a));
  const flags = rest.slice(0, lead < 0 ? rest.length : lead);
  const args = rest.slice(flags.length);
  const [fault, wholeFile] = [flags.includes('--fault'), flags.includes('--whole-file')];
  const valid = args.length === 3 && args.every((a) => a && !isFlag(a)) && !(fault && wholeFile);
  return { force: flags.includes('--force'), fault, wholeFile, args: valid ? args : [] };
}

/** Keeps the reason `parsed` (from parseExcuse) asks for, as a plain reason, a fault's or a whole file's. */
export function keepExcuse(repo, { force, fault, wholeFile, args: [file, test, evidence] }) {
  return (wholeFile ? excuseWholeFile : fault ? excuseFault : excuse)(repo, file, test, evidence, force);
}
