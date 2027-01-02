// A small vault with the real change log and the real routes, and the note screen on top of it, for pressing in tests.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { asOwner } from '../src/who-writes.mjs';
import { useRegion } from '../web/region.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';
import { makeFakeDoc } from './fake-dom.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
// The same on every computer that runs the tests.
useRegion({}, { languages: ['en-AU'] });
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

/** The storage of a browser, which is still there when the app is opened again. */
export function makeStorage() {
  const kept = new Map();
  return {
    kept,
    get length() {
      return kept.size;
    },
    key: (i) => [...kept.keys()][i] ?? null,
    getItem: (name) => kept.get(name) ?? null,
    setItem: (name, text) => void kept.set(name, text),
    removeItem: (name) => void kept.delete(name),
  };
}

/** The requests of the newest screen that have no answer yet. Those of a test that is over do not count. */
let busy = new Set();
/** On a busy computer a fixed wait is too short: this goes on until nothing was asked for a while. */
export async function untilQuiet() {
  let calm = 0;
  // One that is held back on purpose does not hold the test.
  for (let i = 0; i < 300 && calm < 3; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    calm = busy.size === 0 ? calm + 1 : 0;
  }
}

export function makeVault(t, { area = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-remove-'));
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const db = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
  t.after(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const repo = new CoreRepository(db);
  for (const id of ['garden', 'allotment', 'jobs']) {
    const props = area && id === 'garden' ? { _legacy_collection: 'topics', _legacy_id: id } : {};
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden', properties_json: props });
  }
  for (const id of ['gate', 'seeds', 'diary'])
    repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
  for (const [i, [parent_id, child_id]] of [
    ['garden', 'jobs'],
    ['garden', 'diary'],
    ['jobs', 'gate'],
    ['jobs', 'seeds'],
    ['allotment', 'diary'],
  ].entries())
    repo.createPlacement({ id: `${parent_id}>${child_id}`, parent_id, child_id, order_idx: i, col_span: 2 });
  return { db, repo, dir };
}

/** garden > (jobs > (gate, seeds), diary); allotment > diary. */
export async function openRealScreen(
  t,
  at = 'garden',
  {
    assistant = false,
    bridge = false,
    area = false,
    from = null,
    beside = null,
    scope = null,
    width = null,
    start = null,
  } = {},
) {
  // `from` is another screen: its vault and browser, opened again. `beside` is a private vault, and what the app gives for it.
  const { db, repo, dir } = from ?? makeVault(t, { area });
  const storage = from?.storage ?? makeStorage();
  // Files are kept beside the vault, without a key here.
  const store = { vaultRoot: dir, isSqliteBacked: false, zoneDir: (zone) => path.join(dir, zone) };
  const refreshed = [];
  /** `before` runs before each request, and throwing in it is a server that can't be reached. */
  /** `afterChange` runs once, after the next edit is saved and before the screen hears of it. */
  const fx = { device: null, before: null, afterChange: null, after: null, zone: 'research', scope };
  busy = new Set();
  /** The real routes, as the user or as an assistant. */
  const serve = (user) => {
    const ask = async (at, { method = 'GET', body, file } = {}) => {
      await fx.before?.(method, at);
      const req = Readable.from(file ? [file.bytes] : body ? [Buffer.from(JSON.stringify(body))] : []);
      const headers = file ? { 'content-type': file.type, 'x-thoughtknot-name': encodeURIComponent(file.name) } : {};
      Object.assign(req, { method, headers }, user ? {} : { _trustedActorKind: 'ai' });
      const url = new URL(at, 'http://127.0.0.1');
      if (url.searchParams.get('by')) fx.device = url.searchParams.get('by');
      let [status, text] = [200, ''];
      const res = { writeHead: (code) => ((status = code), res), end: (part = '') => (text += part) };
      const coordinator = { researchDb: db, researchRepo: repo, ...beside?.vault };
      const route = user ? asOwner(handleCoreRoutes) : handleCoreRoutes;
      try {
        await route({ req, res, method, pathname: url.pathname, url, coordinator, store });
      } catch (err) {
        // On a busy computer the screen can still be reading when its test is over. It gets no answer any more.
        if (/connection is not open/.test(err.message)) return new Promise(() => {});
        throw err;
      }
      if (method === 'PATCH' && fx.afterChange) {
        const next = fx.afterChange;
        fx.afterChange = null;
        await next();
      }
      // Throwing in it is an answer that gets lost on the way back.
      await fx.after?.(method);
      const answer = JSON.parse(text || '{}');
      if (status >= 400) {
        const err = new Error(answer.error?.message || answer.message || String(answer.error));
        throw Object.assign(err, { status, code: answer.code ?? answer.error?.code });
      }
      return url.pathname.endsWith('/bin') ? { ...answer, backups: ['~/copies'] } : answer;
    };
    return async (...given) => {
      const [now, one] = [busy, {}];
      now.add(one);
      try {
        return await ask(...given);
      } finally {
        now.delete(one);
      }
    };
  };
  const doc = makeFakeDoc();
  const heard = {};
  // As in a browser: who asks to hear of it on the way in hears of it first.
  const first = new WeakSet();
  doc.addEventListener = (type, fn, how) => {
    const all = (heard[type] ??= []);
    if (how !== true && !how?.capture) return void all.push(fn);
    first.add(fn);
    all.splice(all.filter((one) => first.has(one)).length, 0, fn);
  };
  // The window hears of a key before anything on the page does.
  Object.assign(doc.defaultView, { addEventListener: (type, fn) => (first.add(fn), (heard[type] ??= []).unshift(fn)) });
  const hostEl = doc.createElement('div');
  if (width) hostEl.getBoundingClientRect = () => ({ left: 0, top: 0, width, height: 800 });
  hostEl.getClientRects = () => [{}];
  const inspectorEl = doc.createElement('div');
  const ws = createStage2Workspace({
    doc,
    hostEl,
    inspectorEl,
    getZone: () => fx.zone,
    ...(scope === null ? {} : { getTopic: () => fx.scope, onAreaChange: (next) => ((fx.scope = next), ws.load()) }),
    // On the Antigravity app's own local page the ordinary door is the assistant's, and the user has one beside it.
    api: serve(!assistant && !bridge),
    host: {
      storage,
      userApi: () => (assistant ? null : serve(true)),
      checkUrl: (id) => `http://127.0.0.1:1/app?note=${id}`,
      onChecked: async () => refreshed.push(1),
      ...(start ? { startsWith: () => start } : {}),
      ...(beside ? { privateNotes: beside.host } : {}),
    },
  });
  // On a slow computer the screen is drawn in several steps, and only all of them together can be pressed.
  const drawn = async () => {
    while (!ws.isDrawn()) await pause();
  };
  const settle = async () => {
    await pause();
    await drawn();
  };
  // The bar beside the notes is in the host too, and the notes have a part of it.
  ws.inner().hostEl.getClientRects = () => hostEl.getClientRects();
  if (width) ws.inner().hostEl.getBoundingClientRect = () => hostEl.getBoundingClientRect();
  Object.defineProperty(ws.inner().hostEl, 'clientWidth', {
    configurable: true,
    get: () => hostEl.clientWidth,
    set: (width) => {
      hostEl.clientWidth = width;
    },
  });
  for (const name of ['load', 'focusContainer']) {
    const run = ws[name];
    ws[name] = async (...given) => {
      // What a test changes in the vault itself shows, as after Show. With `fx.isOther` another window did it.
      ws.inner().local.takesAll = !fx.isOther;
      await run(...given);
      await drawn();
    };
  }
  await ws.load();
  if (at) await ws.focusContainer(at);
  const all = (el = hostEl) => el.children.flatMap((c) => [c, ...all(c)]);
  const words = (el) => [el, ...all(el)].map((x) => x._text).join(' ');
  const byKey = (key) => all().find((el) => el.dataset.k === key);
  const toast = () => all().findLast((el) => el.classList.contains('tk-undo-toast'));
  const click = async (el) => {
    await el.onclick({ stopPropagation() {}, target: el });
    await settle();
  };
  /** Presses a key with Ctrl held, and says whether the app took it. */
  const pressKey = async (key, more = {}) => {
    let taken = false;
    let isStopped = false;
    const ev = { type: 'keydown', key, ctrlKey: true, stopPropagation() {} };
    // As in a browser: whoever hears of the key next can tell that it was taken.
    ev.preventDefault = () => (taken = ev.defaultPrevented = true);
    Object.assign(ev, { stopImmediatePropagation: () => (isStopped = true) }, more);
    for (const fn of heard[ev.type] || []) if (!isStopped) fn(ev);
    await settle();
    return taken;
  };
  /** Moves a mouse or a finger over an element. Only pressing down is heard by the note, and the rest by the page. */
  const point = async (type, el, more = {}) => {
    const ev = { target: el, pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, ...more };
    doc.elementFromPoint = () => el;
    if (type === 'pointerdown') el.closest('.tk-tree-host').dispatch(type, ev);
    else for (const fn of heard[type] || []) fn(ev);
    await settle();
  };
  return Object.assign(fx, {
    api: serve(true),
    /** The same routes, asked by an assistant. */
    assistant: serve(false),
    db,
    repo,
    storage,
    doc,
    hostEl,
    all,
    pressKey,
    point,
    ws,
    byKey,
    words,
    refreshed,
    click,
    /** Presses one of several elements for the same item, as a pointer does: the page hears of it first. */
    pressOn: (el) => {
      el.closest('.tk-tree-host').dispatch('click', { target: el });
      return click(el);
    },
    press: async (key) => {
      // What can be done with a changed view is in the menu of its tab.
      if (/^view-(save|save-new|put-back|show)$/.test(key)) {
        // The menu is there once the name is typed.
        byKey('view-name')?.onkeydown({ key: 'Enter' });
        await click(byKey('view-menu'));
      }
      return click(byKey(key));
    },
    select: (id) => click(all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'))),
    said: () => words(toast()),
    details: () => words(inspectorEl),
    toastButton: (label) => all(toast()).find((el) => el._text === label),
    panel: (key) => words(all().find((el) => el.classList.contains(`tk-nm-${key}`))),
    isOpen: (key) => !all().find((el) => el.classList.contains(`tk-nm-${key}`)).hidden,
    inside: (id) => listPlacements(db, { parentId: id }).map((p) => p.child_id),
  });
}
