// A ship is one fixed version that Roger tries in TEST and then installs in PROD, while building carries on in `main`.
// `ships.json` on `main` names each ship's commit. `reviewed` holds the commit that passed the ship's review, so a new
// commit has to pass again. A fault in a ship is fixed in `main` first, then picked onto the branch `ship/<number>`,
// and `ships.json` moves to that commit.
import { execFileSync } from 'node:child_process';

const FULL_ID = /^[0-9a-f]{40}$/;
const MIGRATIONS = 'packages/thoughtknot/src/migrations';

const git = (repo, args) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const works = (repo, args) => {
  try {
    git(repo, args);
    return true;
  } catch {
    return false;
  }
};

/** The number in "1", "ship-1" or "Ship 1", or '' for any other text. */
export const shipNumber = (text) => /^(?:ship[- ]?)?([1-9]\d{0,3})$/i.exec(String(text).trim())?.[1] || '';

/** The ship's `{ number, commit, isReviewed }`, read from `main` on GitHub. */
export function findShip(repo, text) {
  const number = shipNumber(text);
  if (!number) throw new Error(`"${text}" is not a ship. Give its number, such as 1.`);
  git(repo, ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
  let list = {};
  if (works(repo, ['cat-file', '-e', 'origin/main:ships.json'])) {
    list = JSON.parse(git(repo, ['show', 'origin/main:ships.json'])).ships || {};
  }
  if (!Object.hasOwn(list, number)) throw new Error(`There is no Ship ${number} yet. Nothing was changed.`);
  const { commit, reviewed } = list[number];
  if (!FULL_ID.test(commit)) throw new Error(`ships.json has no full commit id for Ship ${number}.`);
  // The branch exists only once a ship has needed a fix.
  const branch = `refs/remotes/origin/ship/${number}`;
  const hasBranch = works(repo, ['fetch', '--quiet', 'origin', `+refs/heads/ship/${number}:${branch}`]);
  const isOn = (ref) => works(repo, ['merge-base', '--is-ancestor', commit, ref]);
  if (!isOn('refs/remotes/origin/main') && !(hasBranch && isOn(branch))) {
    throw new Error(`The version in ships.json is not on main or on ship/${number}, so it was not used.`);
  }
  // A format that `main` does not have would leave the vault unreadable for the next ship.
  const own = git(repo, [
    'diff',
    '--name-only',
    '--no-renames',
    '--diff-filter=AM',
    'origin/main',
    commit,
    '--',
    MIGRATIONS,
  ]);
  if (own) throw new Error(`Ship ${number} has a vault format that main does not have, so it was not used: ${own}`);
  return { number, commit, isReviewed: reviewed === commit };
}
