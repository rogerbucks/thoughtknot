// Which files may hold a note's classification, for gate-guard.ts (spec ES§26, risk TRUST-1; Roger, 9 Dec 2026).
// The word `classification` bound for a file that is no note changes no note. So it is not refused there. The
// editor gates any `.md` note it opens, in a vault or not, so a Markdown file counts wherever it is.
//
// What may be a note, and so is judged (`mayBeNote`):
// - a `.md` file, by the path given or its real path, links settled;
// - any file whose front matter holds a classification: a note renamed, to be changed and renamed back;
// - a file named as a gate's settings are (gate-code.ts), and a file with another hard link, which may be a note under
//   another name;
// - a file that cannot be read, or whose place cannot be told: each check fails closed.
// A file not yet made has no classification to change.
//
// Bash is not parsed fully. So it is let off the word only when it is plainly bound elsewhere (`commandLeavesNotes`).
// Each step runs a program, by its bare name, known to touch only the files it names. Each file it names is no note
// and no folder. Anything else keeps gate-shell.ts's strict rule. Inline Python, node or perl code keeps it too: code
// can build a note's name from parts no check of its text can follow. On Windows nothing is narrowed.
import { classificationOf } from '@thoughtknot/core';
import type { GatePorts } from './gate-guard.ts';
import { commandOf, programOnlyReads } from './gate-shell.ts';
import { LITERAL_DOLLAR, UNKNOWN, shellSteps } from './shell-steps.ts';
import type { ShellStep } from './shell-steps.ts';

/** A note's name: the gate reads only `.md` files as notes. */
const NOTE_NAME = /\.md$/i;

/** The settings files that set a gate, the mod's or Claude Code's: judged whatever they hold (gate-code.ts). */
const SETTINGS_FILE = /(^|\/)((settings|data)\.json|settings\.local\.json)$/i;

/** How many names a command may hold before they are not looked up, each a process to start: it then counts. */
const MOST_NAMES = 256;

/**
 * The programs that touch only the files named in their words, and never a folder's contents unless told to by an
 * option refused below. Any other program keeps the strict rule: one may reach files it does not name.
 */
const NAMED_ONLY = new Set([
  '[',
  'base64',
  'basename',
  'cat',
  'cmp',
  'cp',
  'cut',
  'date',
  'diff',
  'dirname',
  'echo',
  'grep',
  'head',
  'jq',
  'ls',
  'md5',
  'mkdir',
  'mv',
  'nl',
  'paste',
  'printf',
  'pwd',
  'realpath',
  'sed',
  'sha256sum',
  'shasum',
  'sort',
  'tail',
  'tee',
  'test',
  'touch',
  'tr',
  'true',
  'uniq',
  'uuidgen',
  'wc',
]);

/** The programs that may be given a folder, as they do not reach into it. */
const TAKES_FOLDER = new Set(['[', 'basename', 'dirname', 'ls', 'mkdir', 'pwd', 'realpath', 'test']);

/** An option that makes a program reach into a folder: `-r`, `-R`, `--recursive`. */
const RECURSIVE = /^(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive|--dereference-recursive)$/;

/** The ports the check asks of. */
export type NotePorts = Pick<GatePorts, 'realPath' | 'links' | 'home' | 'cwd' | 'read'>;

const isMissing = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
};

/** Whether the host is Windows, by its working folder. There nothing is narrowed. */
const onWindows = (ports: NotePorts) => /^[A-Za-z]:[\\/]|\\/.test(ports.cwd);

/** A path as given, from the session's folder when relative. Its `..` is left for the real path to settle. */
const fromCwd = (path: string, cwd: string) => (path.startsWith('/') ? path : `${cwd.replace(/\/+$/, '')}/${path}`);

/** A path's real path, links and `..` settled as the system does; null when it is not there. Other failures reject. */
async function realOf(path: string, ports: NotePorts): Promise<string | null> {
  try {
    return await ports.realPath(path);
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}

/** A file's text, or null when it cannot be read (a folder among them). */
async function textOf(path: string, ports: NotePorts): Promise<string | null> {
  if (!ports.read) return null;
  try {
    return await ports.read(path);
  } catch {
    return null;
  }
}

/** Whether an existing file, by its path and its real path, may be a note; `text` is what it holds, null unread. */
async function fileMayBeNote(path: string, real: string, text: string | null, ports: NotePorts): Promise<boolean> {
  if ([path, real].some((p) => SETTINGS_FILE.test(p) || NOTE_NAME.test(p))) return true;
  if (text === null || classificationOf(text).kind !== 'none') return true;
  if (!ports.links) return true;
  return (await ports.links(path)) !== 1;
}

/**
 * Whether a file tool's target may be a note whose classification the guard judges. A file not there has none to
 * change. `text` is what it holds now when already read (null when it could not be read).
 */
export async function mayBeNote(path: string, ports: NotePorts, text?: string | null): Promise<boolean> {
  if (onWindows(ports)) return true;
  try {
    const full = fromCwd(path, ports.cwd);
    const real = await realOf(full, ports);
    if (real === null) return false;
    return await fileMayBeNote(full, real, text === undefined ? await textOf(full, ports) : text, ports);
  } catch {
    return true;
  }
}

/**
 * The program a step runs: '' when it runs none. A program named with a folder is `/`, which no list holds: a file
 * Claude made could be given a listed program's name.
 */
const programOf = (command: readonly string[]) => {
  const first = command[0] ?? '';
  return first.includes('/') ? '/' : first;
};

/**
 * The names a step gives, or null when it is not plainly bound for the files it names. They are its words but the
 * program's, and its redirections. A heredoc `cat` writes to a file is its text alone.
 */
function namesOf(step: ShellStep): string[] | null {
  const command = commandOf(step.words);
  const program = programOf(command);
  // a step that only sets names has none of its own; a value it sets may not be used, as no `$` is let through
  if (!program) return step.words.some((w) => w.includes(UNKNOWN)) ? null : [];
  const args = command.slice(1);
  const names = [...step.writes.map((w) => w.to), ...(step.reads ?? [])];
  if (!NAMED_ONLY.has(program) || args.some((a) => RECURSIVE.test(a))) return null;
  // sed's own commands could write (`w`) or run (`e`) more: only a script that prints or substitutes, made in place
  if (program === 'sed' && !programOnlyReads(['sed', ...withoutInPlace(args)])) return null;
  // a heredoc is text the program reads; only `cat` sending it to a file is known to do no more with it
  if (step.body !== null && !(command.length === 1 && program === 'cat' && step.writes.length === 1)) return null;
  for (const arg of args) names.push(...arg.split('=').slice(arg.startsWith('-') ? 1 : 0));
  return names;
}

/** sed's words without its in-place option, `-i`, `-i.bak`, `--in-place`, and macOS's empty suffix after `-i`. */
function withoutInPlace(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] as string;
    if (arg === '-i' && args[at + 1] === '') at += 1;
    else if (!/^(-i|--in-place)/.test(arg)) out.push(arg);
  }
  return out;
}

/** Whether a name a step gives is bound for no note: not there, or a file that may be no note (a folder, if allowed). */
async function nameLeavesNotes(name: string, folders: boolean, ports: NotePorts): Promise<boolean> {
  if (!name || name === '-' || (name.startsWith('-') && !name.includes('/'))) return true;
  if (name === '/dev/null') return true;
  // a device, such as standard input, may give a path; a process's own folders may lead anywhere
  if (/^\/(dev|proc)\//.test(name) || /^~(?!\/)/.test(name)) return false;
  const given = ports.home ? name.replace(/^~(?=\/)/, ports.home) : name;
  if (given.startsWith('~')) return false;
  const full = fromCwd(given, ports.cwd);
  const real = await realOf(full, ports);
  if (real === null) return true;
  const text = await textOf(full, ports);
  // a name there that cannot be read is a folder, or a file unread: only a program that does not reach in may take it
  if (text === null) return folders;
  return !(await fileMayBeNote(full, real, text, ports));
}

/**
 * Whether a Bash command is plainly bound for files that are no notes, so that naming `classification` is no change
 * to one. Each step must run a program that touches only the files it names. No word may hold a variable, a `$(…)`, a pattern or a change of folder. Each name given must be a file not
 * there, or one there that may be no note. Anything not read here keeps the strict rule.
 */
export async function commandLeavesNotes(command: string, ports: NotePorts): Promise<boolean> {
  if (onWindows(ports) || !ports.read) return false;
  const steps = shellSteps(command);
  if (!steps) return false;
  try {
    let count = 0;
    for (const step of steps) {
      if (step.spreads?.length || (step.body !== null && !step.literal)) return false;
      if (step.words.some((w) => w.includes(UNKNOWN) || w.replaceAll(LITERAL_DOLLAR, '').includes('$'))) return false;
      // a redirection's target with a variable, a substitution or a pattern is not known here
      if (
        [...step.writes.map((w) => w.to), ...(step.reads ?? [])].some(
          (w) => w.includes(UNKNOWN) || /[$*?[\]{}]/.test(w),
        )
      )
        return false;
      const names = namesOf(step);
      if (names === null) return false;
      const folders = TAKES_FOLDER.has(programOf(commandOf(step.words)));
      for (const name of names) {
        count += 1;
        if (count > MOST_NAMES) return false;
        if (!(await nameLeavesNotes(name.replaceAll(LITERAL_DOLLAR, '$'), folders, ports))) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}
