// What assistants asked for and need the user's OK for (#3553, docs/design/ai-levels.md, "Ask me"). The program that refused
// leaves a note for the web app, which shows a card. A note only says who, where and which kinds of work. It gives nothing:
// the OK itself is in the sealed list, and only the signed-in user puts it there.
import fs from 'node:fs';
import path from 'node:path';
import { JOBS } from './ai-levels.mjs';
import { isPlainObject } from './schema.mjs';
import { isSpaceCode, readJsonIfThere, writeJsonSafely } from './space-files.mjs';

const ID = /^con-[0-9a-f]{12}$/;
/** After this long, the assistant has given up or done something else. */
const SHOWN_MS = 60 * 60 * 1000;
/** Two in a row are the same question. */
const SAME_MS = 10 * 1000;

const folderOf = (configDir) => path.join(configDir, 'space-asks');
const fileOf = (configDir, id, code) => path.join(folderOf(configDir), `${id}.${code}.json`);

function readAsk(file, now) {
  try {
    const { jobs, at } = readJsonIfThere(file) ?? {};
    if (!Array.isArray(jobs) || !Number.isFinite(at) || at > now + SAME_MS || now - at > SHOWN_MS) return null;
    return { jobs: jobs.filter((job) => JOBS.includes(job)), at };
  } catch {
    return null;
  }
}

/** One note for each connection and workspace, so an assistant that asks a hundred times makes one card. */
export function noteAsk(configDir, { id, code, jobs }, now = Date.now()) {
  if (!ID.test(id) || !isSpaceCode(code)) return;
  const file = fileOf(configDir, id, code);
  const before = readAsk(file, now);
  if (before && now - before.at < SAME_MS && jobs.every((job) => before.jobs.includes(job))) return;
  try {
    fs.mkdirSync(folderOf(configDir), { recursive: true, mode: 0o700 });
    writeJsonSafely(file, { jobs: [...new Set([...(before?.jobs ?? []), ...jobs])], at: now });
  } catch {
    // Without a card the user can still allow it in the settings of this assistant.
  }
}

export function dropAsk(configDir, id, code) {
  if (ID.test(id) && isSpaceCode(code)) fs.rmSync(fileOf(configDir, id, code), { force: true });
}

/** The open questions of connections that are still there. Old notes, and those of others, are cleared. */
export function readAsks(configDir, list, now = Date.now()) {
  const folder = folderOf(configDir);
  if (!fs.existsSync(folder)) return [];
  const asks = [];
  for (const name of fs.readdirSync(folder)) {
    const [id, code] = name.split('.');
    const one = list.connections.find((each) => each.id === id && each.isOn && each.spaces.includes(code));
    const ask = one && readAsk(path.join(folder, name), now);
    if (isPlainObject(ask) && ask.jobs.length > 0) asks.push({ id, code, ...ask });
    else if (ID.test(id) && isSpaceCode(code)) dropAsk(configDir, id, code);
  }
  return asks.sort((a, b) => a.at - b.at);
}
