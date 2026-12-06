// What of a Bash command the guards on named paths judge (spec §26, risks TRUST-1 and TRUST-2). Three things are
// guarded in Bash by the words a command holds: the Cowork skill's settings, the vault plug-in's settings and the
// mod's data folder. A shell cannot be fully parsed, so words are all there is. Until 6 Dec 2026 every word counted.
// So a grep pattern in brackets was taken for a wildcard, and a fixture's text for a path the command writes.
//
// Now a plain command is judged by fewer words. It is plain when every step is one of these:
//
// - a reader. Its program is on the short list below, run as it is. It sends nothing to a file, and has no option
//   that writes or runs a program. No word of it would the shell expand: no `$`, substitution or brace, and no
//   wildcard that could become an option. Its words are left out, as it changes nothing. The list is narrower than
//   the one gate-shell.ts trusts: three reviews of this change found ways round any wider one.
// - a `cd`, `mkdir` or `pushd`. Its words are judged.
// - a heredoc `cat` writes to files. The files are judged. Its text is left out only when each file is text alone:
//   a note, a table, data or a test fixture. Each must be spelt plainly, under no dot-folder, with no `cd` first.
//   Any other file may be run later by the shell, git, Claude Code or another tool, so the text is judged too.
//
// No step may hold a word the shell expands, nor a heredoc it expands. `$_` carries what a dropped step named, and
// `$[…]` in a heredoc can run code.
//
// Any other command is judged whole, as before: null is answered. Another step could run what a heredoc wrote. It
// could set a variable a reader uses, or change what a reader's name runs. These cannot all be told apart here. A
// Python heredoc is judged whole too: what Python can reach is too wide to read here.
import { commandOf, programOnlyReads } from './gate-shell.ts';
import { UNKNOWN, shellSteps } from './shell-steps.ts';
import type { ShellStep } from './shell-steps.ts';

/** Readers whose options all only read. */
const PLAIN_READERS = new Set([
  'basename',
  'cat',
  'cut',
  'dirname',
  'echo',
  'head',
  'ls',
  'nl',
  'pwd',
  'realpath',
  'tail',
  'tr',
  'true',
  'uuidgen',
  'wc',
  'which',
]);

/** The options of `grep` that write or run a program: ugrep's filter, pager, viewer, its config and saving it. */
const GREP_MORE = /^(--(fil|pag|vie|con|sav|pre)|---|-@)/;

/** The options of `sort` that write a file or run a program. */
const SORT_MORE = /^(-[^-]*o|--o|--c)/;

/** The options of `uniq` that only change what it prints: it may read only what is piped to it, and write nothing. */
const UNIQ_OPTIONS = /^-[cdiu]+$/;

/** The options of `find` that only choose what to list, and print it. Any other, such as -delete or -rm, is not. */
const FIND_OPTIONS = new Set([
  '!',
  '-a',
  '-and',
  '-depth',
  '-empty',
  '-H',
  '-iname',
  '-ipath',
  '-L',
  '-maxdepth',
  '-mindepth',
  '-mtime',
  '-name',
  '-newer',
  '-not',
  '-o',
  '-or',
  '-P',
  '-path',
  '-print',
  '-print0',
  '-prune',
  '-size',
  '-type',
]);

/** Whether a program with these arguments only reads. */
function readerOnly([program = '', ...args]: readonly string[]): boolean {
  if (PLAIN_READERS.has(program)) return true;
  if (program === 'grep') return !args.some((arg) => GREP_MORE.test(arg));
  if (program === 'sort') return !args.some((arg) => SORT_MORE.test(arg));
  if (program === 'uniq') return args.every((arg) => UNIQ_OPTIONS.test(arg));
  if (program === 'sed') return programOnlyReads([program, ...args]);
  if (program === 'find') return args.every((arg) => !arg.startsWith('-') || FIND_OPTIONS.has(arg));
  return false;
}

/** Steps that run nothing and write no file's text: they change folder or make one. */
const FOLDER_STEPS = new Set(['cd', 'mkdir', 'pushd']);

/** A word the shell would expand when the step runs: a variable or a substitution. */
const EXPANDS = new RegExp(`[$\`${UNKNOWN}]`);

/**
 * A file whose text is only text: a note, a table, data or a test's fixture. It is spelt plainly, with no dot-folder,
 * so no tool runs it. A test file is run by the tests, as one the Write tool writes is: it is judged by its path alone.
 */
const TEXT_FILE = /^[\w/-][\w/.-]*\.(md|txt|csv|json|test\.js|test\.mjs|test\.ts)$/;
const TOOL_FILE =
  /(^|\/)\.(?!\.?\/)|(^|\/)(package|hooks|settings|settings\.local|plugin|marketplace|tasks|launch)\.json$/;
const textOnly = (file: string) => TEXT_FILE.test(file) && !TOOL_FILE.test(file);

/** The words before a step's command: keywords, and the variables it sets. */
const leadOf = (step: ShellStep, command: readonly string[]) => step.words.slice(0, step.words.length - command.length);

/** Whether a step only reads: a listed reader, run as it is, with no word the shell would expand or spread. */
function onlyReads(step: ShellStep): boolean {
  const command = commandOf(step.words);
  if (!command.length || step.writes.length || leadOf(step, command).length) return false;
  // a word the shell expands, or spreads into other words, may become an option that writes (`$'-delete'`, `{-o,x}`)
  if (step.spreads?.length || [...step.words, ...(step.reads ?? [])].some((w) => EXPANDS.test(w))) return false;
  return readerOnly(command);
}

/** Whether a step only changes folder or makes one. */
function folderStep(step: ShellStep): boolean {
  const command = commandOf(step.words);
  return !step.writes.length && !step.body && !leadOf(step, command).length && FOLDER_STEPS.has(command[0] ?? '');
}

/** The files a `cat` heredoc writes, its text being only theirs; null when the step is no such write. */
function catWrites(step: ShellStep): string[] | null {
  const command = commandOf(step.words);
  const plain = step.body !== null && !step.reads?.length && !leadOf(step, command).length;
  return plain && command.length === 1 && command[0] === 'cat' && step.writes.length
    ? step.writes.map((w) => w.to)
    : null;
}

/**
 * The text of `command` the guards on named paths judge, one word to a line, as the shell reads them (quotes taken
 * out). Empty when every step only reads. Null when the command is not plain, so the caller judges it whole.
 */
export function judgedText(command: string): string | null {
  const steps = shellSteps(command);
  if (!steps) return null;
  const judged: string[] = [];
  for (const [at, step] of steps.entries()) {
    // a heredoc whose end word is not plain may end elsewhere in the shell, and hide a step in what is read as its text
    if (step.sub || (step.body !== null && !step.plainEnd)) return null;
    // a word the shell expands may carry what a dropped step named (`$_`). A heredoc that expands may run code
    // (`$[…]`). Either is judged whole
    const words = [...step.words, ...step.writes.map((w) => w.to), ...(step.reads ?? [])];
    if (step.spreads?.length || words.some((w) => EXPANDS.test(w)) || (step.body !== null && !step.literal))
      return null;
    // a heredoc piped on is read by the next step, not written to a file
    if (step.body !== null && steps[at + 1]?.after === '|') return null;
    if (onlyReads(step)) continue;
    if (folderStep(step)) {
      judged.push(...step.words);
      continue;
    }
    const writes = catWrites(step);
    if (writes === null || step.after === '|') return null;
    judged.push(...step.words, ...writes);
    // after a `cd` a relative file's place is not known, so its text is judged
    const moved = steps.some((other) => ['cd', 'pushd'].includes(commandOf(other.words)[0] ?? ''));
    if (moved || !writes.every(textOnly)) judged.push(step.body ?? '');
  }
  return judged.join('\n');
}
