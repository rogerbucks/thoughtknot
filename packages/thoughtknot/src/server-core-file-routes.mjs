// HTTP routes for the photos, sounds, videos and other files in notes (#3345). Only the user can add or open one, so
// nothing in them or about them reaches an assistant through here.
import { Refusal } from './schema.mjs';
import { LARGEST_FILE, keepFile, keptBefore, openFile } from './media-files.mjs';
import { openVersion, replaceFile } from './file-versions.mjs';
import { sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

/** The most that is sent for one part. A player asks for the next part by itself. */
const PART = 4 * 1024 * 1024;

export async function readFileBody(req) {
  const most = `A file can be up to ${LARGEST_FILE / 1024 / 1024} MB.`;
  // Said before anything is sent, where the browser tells the size.
  if (Number(req.headers['content-length']) > LARGEST_FILE) throw new Refusal('too_big', most);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > LARGEST_FILE) throw new Refusal('too_big', most);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The part that was asked for, `null` for the whole file, or `false` for a part that isn't there. */
export function partOf(range, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(range || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = Math.min(size - 1, start + PART - 1, m[1] && m[2] ? Number(m[2]) : size - 1);
  return start < size && start <= end ? { start, end } : false;
}

function sendFile(req, res, { buf, filename, kind, mime }) {
  // A PDF and a picture made of drawing commands can carry scripts, so those are only saved and never opened here.
  const isShown = ['image', 'audio', 'video'].includes(kind);
  const size = buf.length;
  const part = partOf(req.headers.range, size);
  const headers = {
    'content-type': mime,
    'content-disposition': `${isShown ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    'content-security-policy': "default-src 'none'; sandbox",
    'cross-origin-resource-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
    'accept-ranges': 'bytes',
  };
  if (part === false) {
    res.writeHead(416, { ...headers, 'content-range': `bytes */${size}` });
    return void res.end();
  }
  const { start, end } = part ?? { start: 0, end: size - 1 };
  // A copy, because the opened file is wiped from memory when it is no longer needed.
  const sent = req.method === 'HEAD' ? null : Buffer.from(buf.subarray(start, end + 1));
  res.writeHead(part ? 206 : 200, {
    ...headers,
    'content-length': end - start + 1,
    ...(part ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
  });
  res.end(sent);
}

export function decoded(raw) {
  try {
    return decodeURIComponent(String(raw || ''));
  } catch {
    throw new Refusal('schema', 'The name of the file could not be read.');
  }
}

export async function handleCoreFileRoutes({ req, res, method, rest, url, store, zone, repo, actorCtxFrom }) {
  if (rest !== '/files' && !rest.startsWith('/files/')) return false;
  assertActorAllowed(req._trustedActorKind || 'human', { privileged: true });
  const vault = { store, zone, repo };
  if (method === 'POST' && rest === '/files') {
    const buf = await readFileBody(req);
    const about = { topic: url.searchParams.get('topic') || 'inbox', context: url.searchParams.get('context') };
    // The page makes it, so that a file that is sent twice is stored once.
    const id = url.searchParams.get('id') ?? undefined;
    if (id !== undefined && !/^[\w-]{1,80}$/.test(id)) throw new Refusal('schema', 'The id of the file is not one.');
    // The name is in a header, because addresses are what gets written to logs.
    const file = {
      buf,
      name: decoded(req.headers['x-thoughtknot-name']),
      said: req.headers['content-type'],
      id,
      ...about,
    };
    return (
      void sendJson(res, 201, { node: keptBefore(vault, id, buf) ?? keepFile(vault, file, actorCtxFrom(req)) }),
      true
    );
  }
  const id = /^\/files\/([^/]+)$/.exec(rest)?.[1];
  if (id && (method === 'GET' || method === 'HEAD')) {
    const mark = url.searchParams.get('v');
    const file = mark === null ? openFile(vault, decoded(id)) : openVersion(vault, decoded(id), mark);
    return (sendFile(req, res, file), true);
  }
  if (id && method === 'PUT') {
    const rev = Number(url.searchParams.get('rev'));
    if (!Number.isInteger(rev) || rev < 1) throw new Refusal('schema', 'rev must be the version that was read.');
    const file = {
      ...{ id: decoded(id), rev, buf: await readFileBody(req) },
      ...{ name: decoded(req.headers['x-thoughtknot-name']), said: req.headers['content-type'] },
    };
    return (sendJson(res, 200, { node: replaceFile(vault, file, actorCtxFrom(req)) }), true);
  }
  return false;
}
