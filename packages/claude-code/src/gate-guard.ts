// What sets Claude's gate is the user's alone (spec §26, risk TRUST-1). Two things in the vault set it: the matrix note
// that gives Claude's row, and each note's classification line in its front matter. A session that could change either
// could lower its own gate. So Claude's own writes to them are refused, as its writes to the data folder are.
//
// The matrix note is named in the settings by its path inside the vault. Any vault may hold it, so a write is refused
// when its real path ends with that path. For Bash, the note's file name alone counts.
//
// A classification is judged by what the call leaves. The note is read, the call's change is made to a copy, and the
// classification before and after is compared. A note not yet made has none to change, so a new note may be written.
// A Write over a note that exists is a change, never a new note, so a class cannot be reset by writing the note again.
// A change may raise the class, never lower it. Both sides must be one class among those set (lowest first, read
// through the settings' table of class names). The class after must rank above the one before. It must also be one
// the user lists in settings.json under `classificationRaises`: the classes Claude may raise a note to. The list is
// the user's alone, as the data folder is, and none set means no raise. So a class the user keeps for themselves (a
// credential, say) is left off it. Anything else is refused: a move down, a class not set, none, or one that
// cannot be read. When the note cannot be read, a call is refused if any text it carries holds a classification line.
// Bash is judged by gate-shell.ts, which still refuses any change.
//
// Only a file that may be a note is judged (Roger, 9 Dec 2026). gate-notes.ts tells which: a `.md` file, one whose
// front matter holds a classification, a gate's settings file, or one with another hard link. So a JSON file in a
// temporary folder is not judged, whatever its text. A Bash command plainly bound for such files may name the word.
import { classificationOf, matchClass, word } from '@thoughtknot/core';
import {
  bothWays,
  forms,
  namesWord,
  onWindows,
  pathOf,
  sessionFolderGoneRefusal,
  slashed,
  slashedPorts,
} from './data-guard.ts';
import type { GuardPorts, ToolInput } from './data-guard.ts';
import { shellMayRun } from './gate-shell.ts';
import { judgedText } from './shell-judged.ts';
import { commandLeavesNotes, mayBeNote } from './gate-notes.ts';

// The refusals are said when made, in the language set then. Claude Code shows them in the chat, so the person may read them.

/** The refusal on the matrix note: it names no path or text of the call. */
export const matrixNoteRefusal = (): string => word('cc.refusal.matrix-note');

/** The refusal on the plug-in's settings file in the vault's config folder: it names no path or text of the call. */
export const vaultSettingsRefusal = (): string => word('cc.refusal.vault-settings');

/**
 * The plug-in's settings file in a vault's config folder, as the end of a path. It sets what an AI may open in
 * Obsidian. A session that could change it could loosen that gate (gate_settings_per_device, H-27). Any hidden
 * folder counts, as Obsidian lets the config folder be renamed.
 */
const VAULT_SETTINGS = /\/\.[^/]+\/plugins\/thoughtknot\/data\.json$/i;

/**
 * A Bash command that could reach that file. A shell can spell a path many ways, so the file's name alone counts, as
 * the matrix note's does. So does a word into a `plugins` folder that names ThoughtKnot or holds a wildcard. A `cd`
 * there, or a glob, could reach the file without naming it.
 */
const reachesVaultSettings = (command: string): boolean =>
  namesWord(command, 'data.json') || /plugins\/+[^\s]*(thoughtknot|[*?[])/i.test(command);

/** The refusal on the Cowork skill's settings file: it names no path or text of the call. */
export const coworkSettingsRefusal = (): string => word('cc.refusal.cowork-settings');

/** The Cowork skill's folder. Its settings.json sets the Cowork script's gate (gate_settings_per_device, H-19). */
const COWORK_SKILL = 'thoughtknot-graph-notes';
const COWORK_SETTINGS = new RegExp(`/${COWORK_SKILL}/settings\\.json$`, 'i');

/** Whether a part of a path, with a wildcard in it, could match the Cowork skill's folder. */
const globMatchesSkill = (part: string): boolean => {
  // a part with other marks in it, such as code, is not a folder's name
  if (!/^[\w.*?[\]!-]+$/.test(part)) return false;
  // the shell's own reading, matched here: no pattern is built from the command
  const steps: ((c: string) => boolean | 'any')[] = [];
  for (let i = 0; i < part.length; i += 1) {
    const c = (part[i] as string).toLowerCase();
    const end = c === '[' ? part.indexOf(']', i + 2) : -1;
    if (c === '*') steps.push(() => 'any');
    else if (c === '?') steps.push(() => true);
    else if (end > 0) {
      const not = part[i + 1] === '!';
      const set = part.slice(not ? i + 2 : i + 1, end).toLowerCase();
      steps.push((n) => inSet(set, n) !== not);
      i = end;
    } else steps.push((n) => n === c);
  }
  // can[s][j]: the steps from s on match the name from j on
  const name = COWORK_SKILL;
  const can = steps.map(() => new Array<boolean>(name.length + 1).fill(false));
  can.push(new Array<boolean>(name.length + 1).fill(false).map((_, j) => j === name.length));
  for (let s = steps.length - 1; s >= 0; s -= 1)
    for (let j = name.length; j >= 0; j -= 1) {
      const step = steps[s] as (c: string) => boolean | 'any';
      const row = can[s] as boolean[];
      const next = can[s + 1] as boolean[];
      if (step('') === 'any') row[j] = !!next[j] || (j < name.length && !!row[j + 1]);
      else row[j] = j < name.length && step(name[j] as string) === true && !!next[j + 1];
    }
  return !!can[0]?.[0];
};

/** Whether a letter is in a shell's bracket set, such as `a-z_`. */
const inSet = (set: string, c: string): boolean => {
  for (let i = 0; i < set.length; i += 1) {
    if (set[i + 1] === '-' && i + 2 < set.length) {
      if (c >= (set[i] as string) && c <= (set[i + 2] as string)) return true;
      i += 2;
    } else if (set[i] === c) return true;
  }
  return false;
};

/**
 * A Bash command that could reach the Cowork skill's settings file. One that names the skill's folder and settings,
 * or names settings from inside that folder, counts. So does a wildcard that could match the folder, with a letter of
 * its own or before settings. A bare `*` alone is common, so it counts only before settings.
 */
function reachesCoworkSettings(command: string, cwd: string): boolean {
  const settings = /settings/i.test(command);
  const inSkill = cwd.replace(/\\/g, '/').toLowerCase().split('/').includes(COWORK_SKILL);
  if (settings && (inSkill || command.toLowerCase().includes(COWORK_SKILL))) return true;
  return command.split(/\s+/).some((w) =>
    w.split('/').some((part, i, all) => {
      if (!/[*?[]/.test(part) || !globMatchesSkill(part)) return false;
      return /[^*?[\]]/.test(part) || /settings/i.test(all.slice(i + 1).join('/'));
    }),
  );
}

/** The refusal on a classification line: it names no level, path or text of the call. */
export const classificationRefusal = (): string => word('cc.refusal.classification');

/** The refusal on a raise to a class the user has not listed: it names no level, path or text of the call. */
export const classificationRaiseRefusal = (): string =>
  word('cc.refusal.classification-raise', { settings: 'settings.json', key: RAISES_KEY });

/** The key in settings.json that lists the classes Claude may raise a note to. */
export const RAISES_KEY = 'classificationRaises';

/** The classes Claude may raise a note to, from the saved settings: only a list of names counts, else none. */
export function raisesFrom(saved: unknown): string[] {
  const given = saved && typeof saved === 'object' ? (saved as Record<string, unknown>)[RAISES_KEY] : undefined;
  return Array.isArray(given) ? given.filter((c): c is string => typeof c === 'string') : [];
}

/** The refusal when the guard could not tell where a path leads. */
export const gateCheckFailedRefusal = (): string => word('cc.refusal.gate-check-failed');

/** What this guard asks of the host: the matrix note's path in the vault (none when none is set), and a read. */
export type GatePorts = Omit<GuardPorts, 'data'> & {
  matrixNote: string | null;
  /** A file's text; rejects when it cannot be read. With none, any classification line in a call refuses it. */
  read?: (path: string) => Promise<string>;
  /** The classifications set, lowest first. With none, every change of a classification is refused. */
  classifications?: readonly string[];
  /** The settings' table from a note's class names to the classifications set (aiClassMap). */
  classMap?: Record<string, string>;
  /** The classes Claude may raise a note to (settings.json `classificationRaises`). With none, no raise is allowed. */
  raises?: readonly string[];
  /** How many hard links a file has. With none, Bash may not rewrite an existing code file that names it (ES§26). */
  links?: (path: string) => Promise<number>;
};

/** A line that sets a classification, top-level or not: what the gate's own reader looks for. */
const CLASSIFICATION_LINE = /^\s*-?\s*["']?classification["']?\s*:/im;

/** One change of an edit: the text replaced, its replacement, and whether every copy is replaced. */
type Change = { old_string?: unknown; new_string?: unknown; replace_all?: unknown };

/** The text after `changes`, made one by one to `text`; a change whose text is not found leaves it, as the tool fails. */
function afterChanges(text: string, changes: readonly Change[]): string {
  let out = text;
  for (const c of changes) {
    if (typeof c.old_string !== 'string' || typeof c.new_string !== 'string' || !c.old_string) continue;
    out =
      c.replace_all === true
        ? out.split(c.old_string).join(c.new_string)
        : out.replace(c.old_string, () => String(c.new_string));
  }
  return out;
}

/** The note's text after the call, or null when the call's tool is not one whose result can be worked out. */
function textAfter(tool: string, input: Record<string, unknown>, before: string): string | null {
  if (tool === 'Write' && typeof input.content === 'string') return input.content;
  if (tool === 'Edit') return afterChanges(before, [input]);
  if (tool === 'MultiEdit' && Array.isArray(input.edits)) return afterChanges(before, input.edits as Change[]);
  return null;
}

/** Every text a call carries, however deep: what is judged when the note cannot be read. */
function textsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(textsOf);
  if (value && typeof value === 'object') return Object.values(value).flatMap(textsOf);
  return [];
}

/** The matrix note's path in the vault, as parts joined by `/`, without a leading `./` or `/`. */
const vaultPath = (note: string) => note.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');

const sameClassification = (before: string, after: string) =>
  JSON.stringify(classificationOf(before)) === JSON.stringify(classificationOf(after));

/** The rank of a note's one class among those set, lowest first; null when it has none, several, or one not set. */
function rankOf(text: string, ports: GatePorts): number | null {
  const c = classificationOf(text);
  const levels = [...(ports.classifications ?? [])];
  if (c.kind !== 'given') return null;
  const level = matchClass(c.level, levels, ports.classMap ?? {});
  return level === null ? null : levels.indexOf(level);
}

/** The refusal for a change from `before` to `after`, or null when it leaves the class or raises it to one listed. */
function judgeChange(before: string, after: string, ports: GatePorts): string | null {
  if (sameClassification(before, after)) return null;
  const from = rankOf(before, ports);
  const to = rankOf(after, ports);
  if (from === null || to === null || to <= from) return classificationRefusal();
  const levels = [...(ports.classifications ?? [])];
  const listed = (ports.raises ?? []).some((r) => matchClass(r, levels, ports.classMap ?? {}) === levels[to]);
  return listed ? null : classificationRaiseRefusal();
}

async function guardClassification(tool: string, path: string, input: Record<string, unknown>, ports: GatePorts) {
  let before: string | null = null;
  try {
    before = ports.read ? await ports.read(path) : null;
  } catch {
    // a note not yet made has no classification to change
    if (tool === 'Write') return null;
  }
  // a file that may be no note carries no classification the gate reads (gate-notes.ts)
  if (!(await mayBeNote(path, ports, before))) return null;
  const after = before === null ? null : textAfter(tool, input, before);
  if (before !== null && after !== null) return judgeChange(before, after, ports);
  const carried = textsOf({ ...input, file_path: '', notebook_path: '', path: '' });
  return carried.some((t) => CLASSIFICATION_LINE.test(t)) ? classificationRefusal() : null;
}

/**
 * The refusal for a call that would change what sets Claude's gate: the matrix note, or a note's classification line.
 * Null when the call may go on. Reads are not judged.
 */
export async function guardGateFiles(tool: string, input: ToolInput, ports: GatePorts): Promise<string | null> {
  const note = ports.matrixNote ? vaultPath(ports.matrixNote) : '';
  if (tool === 'Bash') {
    const given = typeof input.command === 'string' ? input.command : '';
    const command = bothWays(given);
    if (note && namesWord(command, note.slice(note.lastIndexOf('/') + 1))) return matrixNoteRefusal();
    // a command that changes a classification is refused for that first: it is the refusal that says what to do.
    // The word counts unless the command is plainly bound for files that are no notes (gate-notes.ts).
    const named = namesWord(command, 'classification') && !(await commandLeavesNotes(given, ports));
    if (!(await shellMayRun(given, named, ports))) return classificationRefusal();
    // only the words that can lead to a write: not a step that only reads, nor the text a heredoc writes to a file
    const judged = bothWays(judgedText(given) ?? given);
    if (reachesVaultSettings(judged)) return vaultSettingsRefusal();
    return reachesCoworkSettings(judged, ports.cwd) ? coworkSettingsRefusal() : null;
  }
  const path = pathOf(tool, input);
  if (path === null) return null;
  try {
    const given = { ...ports, data: '' };
    // on Windows the path and the folders are read with slashes, as the data folder's guard reads them
    const found = onWindows(given) ? await forms(slashed(path), slashedPorts(given)) : await forms(path, given);
    if (found.some((f) => VAULT_SETTINGS.test(f))) return vaultSettingsRefusal();
    if (found.some((f) => COWORK_SETTINGS.test(f))) return coworkSettingsRefusal();
    if (note) {
      const tail = `/${note.toLowerCase()}`;
      if (found.some((f) => f.toLowerCase().endsWith(tail))) return matrixNoteRefusal();
    }
  } catch {
    return ports.cwdGone ? sessionFolderGoneRefusal() : gateCheckFailedRefusal();
  }
  return guardClassification(tool, path, input, ports);
}
