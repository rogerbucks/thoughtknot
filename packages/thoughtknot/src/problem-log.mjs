// The problem log (#3533): what failed, where, when and in which version, on this computer only.
// It can never hold words from a note, a title, an id or a secret, because nothing is copied into it. Each fact is
// looked up in a list of our own (names of files, routes, tools and errors) or is a number. An error's message is only
// compared with a few patterns, and is never kept. See docs/design/problem-log.md.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getRuntimeInfo } from './mcp-html.mjs';
import { placeInBundle, STAGE2_BUNDLE_NAME } from './mcp-stage2-bundle.mjs';
import { THOUGHTKNOT_TOOLS } from './mcp-tools-schema.mjs';

const SRC = import.meta.dirname;
const WEB = path.resolve(SRC, '..', 'web');
const MOST_KEPT = 200;
const MOST_SCREENS = 100;
const MOST_FRAMES = 8;
/** A fault that repeats many times a second is written once in this time, and counted. */
const QUIET_MS = 5000;

const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const SCREENS = new Set(
  'dashboard strategy plan finance governance research references watchers publish review notes ideate'.split(' '),
);
const ERRORS = new Set(
  (
    'Error TypeError RangeError ReferenceError SyntaxError EvalError URIError AggregateError AssertionError ' +
    'SqliteError DOMException AbortError TimeoutError NotFoundError InvalidStateError NotAllowedError ' +
    'QuotaExceededError SecurityError DataError DataCloneError NetworkError HierarchyRequestError'
  ).split(' '),
);
const CODES = new Set(
  (
    'EACCES EADDRINUSE EADDRNOTAVAIL EBUSY ECONNREFUSED ECONNRESET EEXIST EISDIR EMFILE ENFILE ENOENT ENOMEM ENOSPC ' +
    'ENOTDIR ENOTEMPTY EPERM EPIPE EROFS ETIMEDOUT ENOTFOUND EAI_AGAIN EXDEV ELOOP EIO ERR_INVALID_ARG_TYPE ' +
    'ERR_INVALID_ARG_VALUE ERR_OUT_OF_RANGE ERR_HTTP_HEADERS_SENT ERR_HTTP_INVALID_HEADER_VALUE ERR_INVALID_CHAR ' +
    'ERR_INVALID_STATE ERR_INVALID_THIS ERR_INVALID_URL ERR_MODULE_NOT_FOUND ERR_SERVER_ALREADY_LISTEN ' +
    'ERR_STREAM_DESTROYED ERR_STREAM_WRITE_AFTER_END ERR_STRING_TOO_LONG ERR_BUFFER_OUT_OF_BOUNDS'
  ).split(' '),
);
/** What a "no" was about. A background job has nobody to tell, so a "no" is a problem there. */
const REFUSALS = new Set(
  (
    'aborted auth conflict corrupt egress_blocked forbidden locked network not_found not_initialised oversized ' +
    'precondition privacy rate_limited schema security tls trust unavailable'
  ).split(' '),
);
/** Only the main part of the code is kept, such as SQLITE_IOERR of SQLITE_IOERR_READ. */
const SQLITE_CODE =
  /^SQLITE_(?:ERROR|INTERNAL|PERM|ABORT|BUSY|LOCKED|NOMEM|READONLY|INTERRUPT|IOERR|CORRUPT|FULL|CANTOPEN|PROTOCOL|SCHEMA|TOOBIG|CONSTRAINT|MISMATCH|MISUSE|AUTH|RANGE|NOTADB)(?![A-Z])/;

/** What an error is about, in our words. The words of the message are not kept, because they can come from a note. */
const MEANINGS = [
  ['used something that was not there', /^(?:Cannot (?:read|set) propert|undefined is not an object|null is not an)/],
  ['called something that is not a function', /is not a function/],
  ['used a name that does not exist', /is not defined$|Can't find variable/],
  ['went round in circles', /call stack|too much recursion/i],
  ['text that is not JSON', /JSON/],
  ['the database is busy', /database (?:table )?is locked/],
  ['the database was closed', /database connection is not open/],
  ['the database has no such table or column', /^no such (?:table|column)/],
  ['a query was not valid', /syntax error/],
  ['the file is not a database, or the key is wrong', /file is not a database/],
  ['an answer had already been sent', /headers after they are sent/],
];
const KNOWN_MEANINGS = new Set(MEANINGS.map(([meaning]) => meaning));

/** The parts of our addresses. Anything else in one is an id or a search, so it is written as `:x`. */
const ROUTE_WORDS = new Set(
  (
    'ai altitude-bands annotations api app app-settings auth bin blocks capabilities changes chat check checks cite ' +
    'collections compact confirms core edges empty events exports external external-refs external-tokens fields focus-filter ' +
    'groupings groups health host import ink ink-strokes intake items language latest-notes login logout marks mcp members merge migrate ' +
    'models move nodes ocr options order passkeys placements point-folder problems promote prune put-back query ' +
    'rebuild-index redo references register revert revisions revoke rpc run run-due schema search settings setup ' +
    'snapshots sqlcipher start start-fresh state status steps stop stores surfaces tags test-connection thoughtknot timeline-cues ' +
    'timelines undo unlock values vault verify view-overrides watchers zones'
  ).split(' '),
);

export function routeShape(method, pathname) {
  const words = String(pathname || '')
    .split('/')
    .filter(Boolean)
    .slice(0, 8)
    .map((word) => (ROUTE_WORDS.has(word) ? word : ':x'));
  return `${METHODS.has(method) ? method : 'OTHER'} /${words.join('/')}`;
}

/** What a tool was doing, without what it was given. */
export function toolShape(name, args = {}) {
  if (!THOUGHTKNOT_TOOLS.some((tool) => tool.name === name)) return 'an unknown tool';
  if (name !== 'thoughtknot_core_request') return name;
  const method = String(args.method || 'GET').toUpperCase();
  return `${name} ${routeShape(method, String(args.path || '').split('?')[0])}`;
}

let ownFiles = null;
function fileOf(name) {
  if (!ownFiles) {
    ownFiles = new Map();
    for (const [dir, at] of [
      ['web', WEB],
      ['src', SRC],
    ]) {
      for (const file of fs.readdirSync(at)) if (/\.m?js$/.test(file)) ownFiles.set(file, `${dir}/${file}`);
    }
  }
  return ownFiles.get(name) ?? null;
}

const FRAME = /([\w.-]+\.m?js)(?:\?[^\s:)]*)?:(\d{1,6}):(\d{1,6})\)?$/;

/** The lines of our own code in a stack, such as `src/server.mjs:120:8`. A name that is not a file of ours is dropped. */
function framesOf(stack, message = '') {
  let text = String(stack || '');
  // The message comes first and can have lines of its own.
  const at = message ? text.indexOf(message) : -1;
  if (at >= 0) text = text.slice(at + message.length);
  const frames = [];
  for (const line of text.split('\n')) {
    const found = FRAME.exec(line.trim());
    if (!found || frames.length === MOST_FRAMES) continue;
    const [, name, row, col] = found;
    const place = name === STAGE2_BUNDLE_NAME ? placeInBundle(WEB, Number(row)) : { file: name, line: Number(row) };
    const file = place && fileOf(place.file);
    if (file) frames.push(`${file}:${place.line}:${Number(col)}`);
  }
  return frames;
}

const meaningOf = (message) => MEANINGS.find(([, pattern]) => pattern.test(message))?.[0] ?? null;
/** An error that was made from another one often has the code only in its message. */
function codeOf(err) {
  const text = typeof err?.code === 'string' ? err.code : '';
  if (CODES.has(text) || (isExpected(err) && REFUSALS.has(text))) return text;
  const words = typeof err?.message === 'string' ? err.message.split(/\W+/) : [];
  return SQLITE_CODE.exec(text)?.[0] ?? words.find((word) => CODES.has(word)) ?? null;
}

/** The facts of an error that are safe to keep. */
export function factsOf(err) {
  const message = typeof err?.message === 'string' ? err.message : '';
  return {
    error: ERRORS.has(err?.name) ? err.name : 'Error',
    code: codeOf(err),
    meaning: meaningOf(message),
    frames: framesOf(err?.stack, message),
  };
}

/** The same for one that a screen sent. It is checked here again, because a page could send anything. */
export function screenFacts(crash) {
  const { name, meaning, frames, screen } = crash && typeof crash === 'object' ? crash : {};
  const lines = Array.isArray(frames)
    ? frames.slice(0, 20).filter((one) => typeof one === 'string' && one.length < 200)
    : [];
  return {
    doing: SCREENS.has(screen) ? screen : null,
    error: ERRORS.has(name) ? name : 'Error',
    code: null,
    meaning: KNOWN_MEANINGS.has(meaning) ? meaning : null,
    frames: framesOf(lines.join('\n')),
  };
}

/** A browser by family and main version. The rest of what it says about itself is not kept. */
export function browserOf(userAgent) {
  const text = String(userAgent || '');
  const found = /(Edg|Firefox|FxiOS|CriOS|Chrome)\/(\d{1,3})|(Version)\/(\d{1,3})[^\n]*Safari/.exec(text);
  if (!found) return null;
  const names = { Edg: 'Edge', FxiOS: 'Firefox', CriOS: 'Chrome', Version: 'Safari' };
  const family = /Edg\//.test(text) ? 'Edge' : (names[found[1] ?? found[3]] ?? found[1]);
  const device = /iPhone|iPad|Android|Macintosh|Windows|Linux/.exec(text)?.[0];
  return `${family} ${found[2] ?? found[4]}${device ? `, ${device}` : ''}`;
}

/** An error that says "no" on purpose is not a problem. The name is read, because a reload can load the class twice. */
export const isExpected = (err) => err?.name === 'Refusal';

/** Null for one that another process is writing now, or that is damaged. It must not stop the rest. */
const readOne = (file) => {
  try {
    const one = JSON.parse(fs.readFileSync(file, 'utf8'));
    const texts = [one.at, one.last_at, one.part, one.error, one.node, one.system, one.same];
    const isWhole = texts.every((text) => typeof text === 'string') && Number.isInteger(one.times);
    return isWhole && Array.isArray(one.frames) ? one : null;
  } catch {
    return null;
  }
};

/** `part` is the process that keeps the log: 'server', 'plugin', or the job 'backup' or 'watchers'. */
export function createProblemLog({ configDir, part = 'server', runtime = {}, now = () => new Date() }) {
  const dir = path.join(configDir, 'problems');
  const recent = new Map();
  const numbers = () => {
    try {
      return fs
        .readdirSync(dir)
        .map((name) => Number(/^(\d{1,9})\.json$/.exec(name)?.[1] ?? 0))
        .filter(Boolean)
        .sort((a, b) => b - a);
    } catch {
      return [];
    }
  };
  const fileFor = (number) => path.join(dir, `${number}.json`);
  const readAll = () =>
    numbers()
      .flatMap((number) => {
        const one = readOne(fileFor(number));
        return one ? [{ ...one, number }] : [];
      })
      .sort((a, b) => b.last_at.localeCompare(a.last_at) || b.number - a.number);

  /** Screens have a limit of their own, so that a page that keeps failing can't push out what the server noted. */
  const prune = () => {
    const whole = readAll();
    const known = new Set(whole.map(({ number }) => number));
    const [newest, ...rest] = numbers();
    const odd = rest.filter((number) => !known.has(number));
    const screens = whole.filter((one) => one.part === 'screen').slice(MOST_SCREENS);
    const others = whole.filter((one) => !screens.includes(one)).slice(MOST_KEPT);
    const extra = [...screens, ...others].map(({ number }) => number);
    if (odd.length > MOST_KEPT) extra.push(...odd);
    // The highest number always stays, so that no number is used twice.
    for (const number of extra) if (number !== newest) fs.rmSync(fileFor(number), { force: true });
  };

  const replace = (number, problem) => {
    const draft = path.join(dir, `.${number}.${process.pid}`);
    fs.writeFileSync(draft, JSON.stringify(problem), { mode: 0o600 });
    fs.renameSync(draft, fileFor(number));
  };

  const keep = (facts, more) => {
    const at = now().toISOString();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const { number, ...same } = readAll().find((one) => one.same === facts.same) ?? {};
    if (number) {
      replace(number, { ...same, times: same.times + more, last_at: at });
      return number;
    }
    const problem = { ...facts, at, last_at: at, times: more };
    for (let next = (numbers()[0] ?? 0) + 1, tries = 0; tries < 20; next += 1, tries += 1) {
      try {
        // `wx` fails when the plugin and the web server take the same number at once.
        fs.writeFileSync(fileFor(next), JSON.stringify(problem), { mode: 0o600, flag: 'wx' });
        prune();
        return next;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
    }
    return null;
  };

  /** Never throws, because it runs while something else has gone wrong. Answers with the number, or null. */
  const save = (where, facts, browser = null) => {
    try {
      const whole = {
        part: where,
        ...facts,
        browser,
        version: runtime.version ?? null,
        commit: runtime.commit ?? null,
        mode: runtime.mode ?? null,
        node: process.version,
        system: `${os.platform()} ${os.release()} ${process.arch}`,
      };
      const same = crypto.createHash('sha256').update(JSON.stringify(whole)).digest('hex').slice(0, 16);
      const seen = recent.get(same);
      if (seen && now() - seen.at < QUIET_MS) {
        seen.more += 1;
        return seen.number;
      }
      const number = keep({ ...whole, same }, 1 + (seen?.more ?? 0));
      if (recent.size > 100) recent.clear();
      if (number) recent.set(same, { number, at: now(), more: 0 });
      return number;
    } catch {
      return null;
    }
  };

  const record = (doing, err) => {
    try {
      return save(part, { doing, ...factsOf(err) });
    } catch {
      return null;
    }
  };
  return {
    dir,
    record,
    recordScreen: (crash, userAgent) => save('screen', screenFacts(crash), browserOf(userAgent)),
    /** Notes why this process is about to stop. It changes nothing about how it stops. */
    watchProcess() {
      process.on('uncaughtExceptionMonitor', (err) => record('stopped without warning', err));
    },
    summary() {
      const all = readAll();
      return { count: all.length, latest: all[0] ? { number: all[0].number, at: all[0].last_at } : null };
    },
    report: (number = null) => writeReport(readAll(), number),
  };
}

/** The log of a plugin that has not opened its vault yet. It is the one that `createStudioMcpHandler` keeps. */
export function openPluginLog({ isExternal, devMode, vaultRoot }) {
  if (isExternal) return null;
  const configDir = devMode
    ? path.join(path.resolve(vaultRoot), '.dev-config')
    : path.join(os.homedir(), '.config', 'thoughtknot');
  return createProblemLog({ part: 'plugin', configDir, runtime: getRuntimeInfo({ devMode }) });
}

const PLACES = {
  server: 'the server',
  plugin: 'the Antigravity plugin',
  screen: 'a screen',
  backup: 'the backup job',
  watchers: 'the watcher job',
};
const VAULTS = { test: 'TEST', dev: 'TEST (developer copy)', release: 'PROD' };

function describe(one) {
  return [
    `Problem ${one.number}, ${VAULTS[one.mode] ?? 'unknown copy'}`,
    `When: ${one.last_at}${one.times > 1 ? ` (${one.times} times since ${one.at})` : ''}`,
    `Where: ${PLACES[one.part]}${one.doing ? `, ${one.doing}` : ''}`,
    `What: ${one.error}${one.code ? ` ${one.code}` : ''}${one.meaning ? `, ${one.meaning}` : ''}`,
    `Code: ${one.frames.join(' < ') || 'not known'}`,
    `Version: ${one.version ?? 'not known'}${one.commit ? `, commit ${one.commit}` : ''}`,
    `Computer: ${one.system}, Node ${one.node}${one.browser ? `, ${one.browser}` : ''}`,
  ].join('\n');
}

/** The newest five, or one by its number. English on purpose, because it is for whoever fixes it. Null when empty. */
function writeReport(all, number) {
  const one = number ? all.filter((problem) => problem.number === number) : [];
  const chosen = one.length > 0 ? one : all.slice(0, 5);
  if (chosen.length === 0) return null;
  const end = 'This report has no words, titles or ids from your notes.';
  return ['ThoughtKnot problem report', ...chosen.map(describe), end].join('\n\n');
}
