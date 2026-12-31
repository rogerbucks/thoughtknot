// What changes for the workspaces (#3553) when an older release takes over that doesn't know them. It only reads the list,
// without the app key, so it can say how many there are and not what they are called.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canOpenAfter, formatsIn } from './plugin-formats.mjs';

const FILES = path.join('packages', 'thoughtknot', 'src', 'space-files.mjs');

/** Null when there is no such file. One that is damaged is an error, because it can't be said what would change. */
function readList(configDir, name) {
  const file = path.join(configDir, name);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${file} can't be read.`, { cause: err });
  }
}

const configDirOf = ({ env = process.env, home = os.homedir() }) =>
  env.THOUGHTKNOT_CONFIG_DIR?.replace(/^~(?=\/|$)/, () => home) || path.join(home, '.config', 'thoughtknot');

/** Whether the release in `dir` uses the list of workspaces. */
export function knowsSpaces(dir) {
  const file = path.join(dir, FILES);
  return fs.existsSync(file) && /^export const SPACES_ON = true;/m.test(fs.readFileSync(file, 'utf8'));
}

const WHO = {
  plugin: 'the Antigravity plugin',
  open: 'assistants on this Mac that show no token',
  outside: 'outside assistants with a token from before there were workspaces',
};

/** Who can't read the first workspace now, and could with a release that doesn't know the list. */
function whoComesBack(list) {
  const first = list.spaces.find((one) => one.first);
  const has = (one) =>
    one.isOn && first?.state === 'ready' && one.spaces.includes(first.code) && first.levels.includes(one.level);
  // There can be more than one plugin. One that still has it says nothing about the others.
  return Object.keys(WHO).filter((kind) => {
    const all = list.connections.filter((one) => one.kind === kind);
    return !all.length || !all.every(has);
  });
}

/**
 * What the user should know before `targetDir` takes over from `newerDir`. Null when there is no list, or when nothing
 * changes. `mustAsk` holds what gives somebody access again.
 */
export function whatGoingBackChanges(targetDir, newerDir, options = {}) {
  const configDir = configDirOf(options);
  const list = readList(configDir, 'spaces.json');
  if (!list) return null;
  if (!Array.isArray(list.spaces) || !Array.isArray(list.connections)) {
    throw new Error('The list of workspaces is damaged. Open ThoughtKnot and repair it before you go back.');
  }
  const others = list.spaces.filter((one) => !one.first);
  if (!knowsSpaces(targetDir)) {
    return { mustAsk: whoComesBack(list).map((kind) => WHO[kind]), hidden: others.length, tooNew: [] };
  }
  const notes = readList(configDir, 'space-backups.json') ?? {};
  const [older, newer] = [formatsIn(targetDir), formatsIn(newerDir)];
  const isTooNew = ({ code, format = 0 }) => {
    // One that never said its format can have the newest one.
    const own = Math.max(format, notes[code]?.format ?? 0) || Infinity;
    const migrations = newer.migrations.filter(({ version }) => version <= own);
    return !canOpenAfter(older, { ...newer, migrations });
  };
  const tooNew = others.filter(isTooNew).map(({ code }) => code);
  return tooNew.length ? { mustAsk: [], hidden: 0, tooNew } : null;
}

/** Stops until the user agrees that access comes back. */
export function assertAccessMayReturn({ mustAsk = [] } = {}) {
  if (!mustAsk.length) return;
  throw new Error(
    `The older version doesn't know your workspaces, so it would let these read your first workspace again: ${mustAsk.join('; ')}. Nothing was changed. To go back anyway, add --give-access-again. To keep them out, turn the plugin off in Antigravity and take the tokens away first.`,
  );
}

export function sayGoingBack(changes) {
  if (!changes) return '';
  const { hidden, tooNew, mustAsk } = changes;
  const words = [];
  if (hidden) {
    words.push(
      `${hidden} other workspace(s) stay as they are, but this version doesn't show them or back them up. They are back with the next update.`,
    );
  }
  if (tooNew.length) words.push(`This version can be too old to open the workspace(s) ${tooNew.join(', ')}.`);
  if (mustAsk.length) words.push(`These can read your first workspace again: ${mustAsk.join('; ')}.`);
  if (hidden || mustAsk.length) words.push('Start a new chat in each assistant that is open.');
  return ` ${words.join(' ')}`;
}
