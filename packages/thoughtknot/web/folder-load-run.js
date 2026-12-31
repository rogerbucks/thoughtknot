// Loads a folder in steps (#3589): read, check, then send. The browser hands over the files to read only, so nothing here
// can change one. Each step can be done again after a stop: the server knows what is in already.

import { holderOf, leftOut, linkFinder, noteFrom, splitTop, wordsIn } from './folder-read.js';
import { wordsFor } from './words.js';

const MOST_READ = 100 * 1024 * 1024;
const MOST_NOTES = 50;
const MOST_CHARS = 1_000_000;
const MOST_LINKS = 500;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
async function fingerprint(bytes) {
  return hex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)));
}
const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());

/** Every folder that has something in it, each after the one it is in. */
function foldersOf(paths) {
  const found = new Set();
  for (const path of paths) for (let at = holderOf(path); at; at = holderOf(at)) found.add(at);
  return [...found].sort();
}

const sayName = wordsFor('folderLoadNames', {
  folder: 'Folder',
});

/** The files that a folder picker gave, as paths inside the folder, in the order of their names. */
export function filesFrom(picked) {
  const all = [...picked].map((file) => {
    const full = (file.webkitRelativePath || file.name).normalize('NFC');
    const cut = full.indexOf('/');
    return { file, folder: full.slice(0, Math.max(0, cut)), path: full.slice(cut + 1) };
  });
  // This order is stored, so it is the same for every language. Note 2 comes before Note 10.
  const key = ({ path }) => path.toLowerCase().replace(/\d+/g, (digits) => digits.padStart(12, '0'));
  const keyed = all.map((one) => [key(one), one]).sort(([a], [b]) => (a < b ? -1 : 1));
  return { folder: all[0]?.folder || sayName('folder'), files: keyed.map(([, one]) => one) };
}

/** Reads each file once, to know what it is. The words are not kept, because a folder can be larger than the memory. */
async function readOne({ file, path }) {
  const about = { path, file, size: file.size, modified: new Date(file.lastModified || 0).toISOString() };
  const why = leftOut(path) ?? (file.size > MOST_READ ? 'large' : null);
  if (why) return { ...about, why };
  let bytes;
  try {
    bytes = await bytesOf(file);
  } catch {
    return { ...about, why: 'unreadable' };
  }
  const words = wordsIn(path, bytes);
  if (words === null && bytes.length === 0) return { ...about, why: 'empty' };
  const isNote = words !== null;
  const more = isNote ? { aliases: splitTop(words).aliases } : { head: hex(bytes.subarray(0, 32)), type: file.type };
  return { ...about, size: bytes.length, isNote, sha256: await fingerprint(bytes), ...more };
}

/** `say` gives the reason for a refusal in words, because the list of loads keeps it. */
export function createRun({ api, zone, picked, say }) {
  const base = `/api/core/${zone}/loads`;
  const post = (at, body) => api(`${base}${at}`, { method: 'POST', body });
  const { folder, files } = filesFrom(picked);
  let isStopped = false;
  let read = null;
  let plan = null;
  const refused = new Map();
  const suspects = new Set();
  let lost = 0;

  const pause = () => {
    if (isStopped) throw Object.assign(new Error('stopped'), { isStop: true });
  };

  /** Reads the folder, and asks what would happen with each file. Stores nothing. */
  const check = async ({ onProgress = () => {} } = {}) => {
    isStopped = false;
    if (!read) {
      const done = [];
      for (const one of files) {
        pause();
        done.push(await readOne(one));
        onProgress({ step: 'read', at: done.length, of: files.length });
      }
      read = done;
    }
    for (const one of read) if (one.why) refused.set(one.path, say(one.why));
    const sent = read.filter((one) => !one.why && !refused.has(one.path));
    const answer = await post('/check', {
      folder,
      files: sent.map(({ path, sha256, size, modified, isNote, head, type }) => ({
        path,
        sha256,
        size,
        modified,
        isNote,
        head,
        type,
      })),
    });
    const states = new Map(answer.files.map((one) => [one.path, one]));
    for (const one of answer.files) if (one.state === 'refused') refused.set(one.path, one.why);
    plan = { ...answer, states };
    return summary();
  };

  const within = (...wanted) => read.filter((one) => wanted.includes(plan.states.get(one.path)?.state));

  function summary() {
    const fresh = within('new');
    return {
      folder,
      total: files.length,
      isAgain: plan.is_again,
      notes: fresh.filter((one) => one.isNote).map((one) => one.path),
      files: fresh.filter((one) => !one.isNote).map((one) => one.path),
      done: within('done').map((one) => one.path),
      here: within('here').map((one) => one.path),
      changed: within('changed').map((one) => one.path),
      refused: [...refused].map(([path, why]) => ({ path, why })),
    };
  }

  /** The bytes as they were when the folder was read, or null when the file has changed or gone since. */
  const again = async (one) => {
    try {
      const bytes = await bytesOf(one.file);
      return (await fingerprint(bytes)) === one.sha256 ? bytes : null;
    } catch {
      return null;
    }
  };

  const sendFile = async (one, order) => {
    const bytes = await again(one);
    if (!bytes) return void refused.set(one.path, say('moved'));
    const about = {
      load: plan.load,
      root: plan.root,
      path: one.path,
      sha256: one.sha256,
      modified: one.modified,
      order,
    };
    const file = new globalThis.File([bytes], JSON.stringify(about), { type: one.type || 'application/octet-stream' });
    try {
      await api(`${base}/files`, { method: 'POST', file });
    } catch (err) {
      // This file can't come in, and the others can. Anything else stops the load, so that it can go on later.
      if (![400, 413].includes(err.status)) throw err;
      refused.set(one.path, err.message);
    }
  };

  /** Loads what was agreed. `withChanged` also brings in the files that changed since an earlier load. */
  const load = async ({ withChanged = false, onProgress = () => {} } = {}) => {
    isStopped = false;
    const fresh = within('new', ...(withChanged ? ['changed'] : []));
    const isFresh = new Set(fresh);
    const order = new Map(read.map((one, i) => [one, i]));
    const step = { step: 'load', at: within('done').length, of: fresh.length + within('done').length };
    const tick = (n = 1) => onProgress(Object.assign(step, { at: step.at + n }));
    tick(0);
    const paths = read.filter((one) => plan.states.has(one.path) && !refused.has(one.path)).map((one) => one.path);
    const folders = foldersOf(paths);
    ({ root: plan.root } = await post('/start', { load: plan.load, root: plan.root, folder, folders }));

    // Before the notes, so that no note links to a file that turns out not to come in.
    for (const one of fresh.filter((o) => !o.isNote)) {
      pause();
      await sendFile(one, folders.length + order.get(one));
      tick();
    }
    const find = linkFinder(
      read
        .filter((one) => plan.states.has(one.path) && !refused.has(one.path))
        .map((one) => {
          const { id, was } = plan.states.get(one.path);
          return { path: one.path, isNote: one.isNote, aliases: one.aliases, id: isFresh.has(one) ? id : (was ?? id) };
        }),
    );
    const links = [];
    lost = 0;
    let batch = [];
    let chars = 0;
    const send = async () => {
      if (batch.length === 0) return;
      const { notes } = await post('/notes', { load: plan.load, root: plan.root, notes: batch });
      for (const { path, why, is_suspect: isSuspect } of notes) {
        if (why) refused.set(path, why);
        if (isSuspect) suspects.add(path);
      }
      tick(batch.length);
      [batch, chars] = [[], 0];
    };
    // Those that came in before a stop are read again too, because their links are made at the end.
    for (const one of read.filter((o) => o.isNote && (isFresh.has(o) || plan.states.get(o.path)?.state === 'done'))) {
      pause();
      const bytes = await again(one);
      if (!bytes) {
        if (!isFresh.has(one)) continue;
        refused.set(one.path, say('moved'));
        tick();
        continue;
      }
      const note = noteFrom(one.path, wordsIn(one.path, bytes), find);
      lost += note.lost;
      links.push(...note.links.map((to) => ({ from: plan.states.get(one.path).id, to })));
      if (!isFresh.has(one)) continue;
      const { path, sha256, size, modified } = one;
      const { title, text, tags } = note;
      batch.push({ path, sha256, size, modified, title, text, tags, order: folders.length + order.get(one) });
      chars += text.length;
      if (batch.length >= MOST_NOTES || chars >= MOST_CHARS) await send();
    }
    await send();
    for (let i = 0; i < links.length; i += MOST_LINKS) {
      pause();
      await post('/links', { load: plan.load, root: plan.root, links: links.slice(i, i + MOST_LINKS) });
    }
    const changed = withChanged ? 0 : within('changed').length;
    const here = within('here').length;
    const list = [...refused].map(([path, why]) => ({ path, why }));
    const brought = read
      .filter((one) => !refused.has(one.path) && (isFresh.has(one) || plan.states.get(one.path)?.state === 'done'))
      .map((one) => plan.states.get(one.path).id);
    const sums = { total: files.length, here, changed, refused: list.length };
    const end = await post('/finish', { load: plan.load, root: plan.root, brought, ...sums });
    if (!end.is_done) throw Object.assign(new Error(say('missing')), { isMissing: true });
    return { ...end, load: plan.load, folder, total: files.length, refused: list, lost, suspects: [...suspects] };
  };

  return { check, load, stop: () => void (isStopped = true), folder, count: files.length };
}

/**
 * Undoes a load part by part. `typed` are the items that the
 * user is still typing in. Answers with what stays because someone worked on it.
 */
export async function undoLoad({ api, zone, load, all = false, typed = [], onProgress = () => {} }) {
  let removed = 0;
  for (;;) {
    const part = await api(`/api/core/${zone}/loads/undo`, { method: 'POST', body: { load, all, typed } });
    removed += part.removed;
    onProgress({ step: 'undo', at: removed, of: removed + part.left });
    if (part.left === 0) return { removed, kept: part.kept };
  }
}
