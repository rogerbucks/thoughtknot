// Works out whether one release can open a vault that another has updated, from the numbered files in src/migrations.
// `sqlite-migrations.mjs` makes the real decision when the app opens a vault. This asks the same question beforehand,
// so an install never leaves the Mac without a release to go back to.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const APP = 'packages/thoughtknot/src';
const RUNNER = `${APP}/sqlite-migrations.mjs`;
const FOLDER = `${APP}/migrations`;
const NAME = /^(\d+)_.*\.sql$/;
const OLDEST = /^--\s*oldest_reader:\s*([1-9]\d*)\s*$/im;

/** `list` gives the names in the migrations folder, and `read` gives a file's text or ''. */
function describeFormats(list, read) {
  const migrations = list
    .filter((name) => NAME.test(name))
    .map((name) => {
      const version = Number(NAME.exec(name)[1]);
      return { version, oldest: Number(OLDEST.exec(read(`${FOLDER}/${name}`))?.[1] || version) };
    });
  return {
    latest: Math.max(0, ...migrations.map(({ version }) => version)),
    migrations,
    // An app from before this mark refuses every newer format, even one that only adds.
    readsMark: read(RUNNER).includes('oldest_reader_version'),
  };
}

export function formatsIn(dir) {
  const folder = path.join(dir, FOLDER);
  const read = (rel) => (fs.existsSync(path.join(dir, rel)) ? fs.readFileSync(path.join(dir, rel), 'utf8') : '');
  return describeFormats(fs.existsSync(folder) ? fs.readdirSync(folder) : [], read);
}

const git = (repo, args) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function formatsAt(repo, commit) {
  const names = git(repo, ['ls-tree', '--name-only', commit, `${FOLDER}/`])
    .split('\n')
    .filter(Boolean);
  return describeFormats(
    names.map((name) => path.posix.basename(name)),
    (rel) => git(repo, ['show', `${commit}:${rel}`]),
  );
}

/** Whether the release with `older` formats can open a vault once the one with `newer` formats has updated it. */
export function canOpenAfter(older, newer) {
  const added = newer.migrations.filter(({ version }) => version > older.latest);
  return !added.length || (older.readsMark && added.every(({ oldest }) => oldest <= older.latest));
}

/**
 * The newest version on the way to `from` that `current` can go back from, and that can itself open
 * the vault after `next`. Returns its commit, or null.
 */
export function findStepBetween(repo, current, next, from = 'HEAD') {
  let changes;
  try {
    changes = git(repo, ['rev-list', '--first-parent', from, '--', FOLDER, RUNNER]);
  } catch {
    return null;
  }
  // The formats stay the same from one of these changes to the next, so the version just before a change stands for all
  // of them. The history can then be of any length.
  const before = changes
    .split('\n')
    .filter(Boolean)
    .map((change) => `${change}^1`);
  for (const at of [from, ...before]) {
    let commit;
    try {
      commit = git(repo, ['rev-parse', '--verify', '--quiet', `${at}^{commit}`]).trim();
    } catch {
      // The first version of all has none before it.
      return null;
    }
    const step = formatsAt(repo, commit);
    // Older versions do not know the mark either.
    if (!step.readsMark) return null;
    if (canOpenAfter(step, next) && canOpenAfter(current, step)) return commit;
  }
  return null;
}

/** Writes the files of one commit into `dir`. */
export function exportCommit(repo, commit, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', commit], { maxBuffer: 1024 ** 3 });
  execFileSync('tar', ['-xf', '-', '-C', dir], { input: tar });
}
