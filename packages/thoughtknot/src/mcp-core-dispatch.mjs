// Tier 2-only MCP bridge into Stage 2–4 Core HTTP routes (/api/core/research/*).
// Security invariant: strictly bound to zone = "research"; private/ and path traversal are refused.
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { translateSqliteConstraintError } from './core-constraints.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { handleCoreRoutes } from './server-core-routes.mjs';
import { statusForRefusal } from './server-static.mjs';

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);

function normalizeCorePath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath) {
    throw new Refusal('schema', 'Core API path must start with "/".');
  }
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    throw new Refusal('schema', 'Malformed URL encoding in Core API path.');
  }
  if (decoded.includes('\\') || decoded.includes('\0') || /(^|\/)\.\.(\/|$)/.test(decoded)) {
    throw new Refusal('forbidden', 'Invalid traversal sequence in Core API path.');
  }
  if (!rawPath.startsWith('/')) {
    throw new Refusal('schema', 'Core API path must start with "/".');
  }
  const lower = decoded.toLowerCase();
  if (
    lower === '/private' ||
    lower.startsWith('/private/') ||
    lower.startsWith('/api/core/private') ||
    lower.startsWith('/api/core/research/private')
  ) {
    throw new Refusal('forbidden', 'MCP Core bridge is strictly limited to Tier 2 research/; private/ is forbidden.');
  }
  return rawPath;
}

function makeInMemoryReq(method, body) {
  const hasBody = method !== 'GET' && method !== 'DELETE' && body !== undefined;
  const raw = hasBody ? Buffer.from(JSON.stringify(body), 'utf8') : null;
  const req = Readable.from(raw ? [raw] : []);
  req.method = method;
  req.headers = { 'content-type': 'application/json', 'x-thoughtknot-actor-kind': 'human' };
  return req;
}

function makeInMemoryRes() {
  const res = new EventEmitter();
  res.statusCode = 200;
  res.headers = {};
  const chunks = [];
  res.writeHead = (code, headers = {}) => {
    res.statusCode = code;
    res.headers = { ...res.headers, ...headers };
    return res;
  };
  res.write = (chunk) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
    return true;
  };
  res.end = (chunk) => {
    if (chunk) res.write(chunk);
    res.rawText = Buffer.concat(chunks).toString('utf8');
  };
  return res;
}

function structuredFailure(id, status, code, error) {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text: `${code} (${status}): ${error}` }],
      structuredContent: { ok: false, status, code, error },
    },
  };
}

export async function dispatchMcpCoreRequest(id, args = {}, ctx = {}) {
  try {
    if (args.zone !== undefined && args.zone !== 'research') {
      throw new Refusal('forbidden', 'MCP Core bridge is strictly limited to Tier 2 research/; private/ is forbidden.');
    }
    const method = String(args.method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      throw new Refusal('schema', `Unsupported Core API method: ${method}`);
    }
    const rawPath = normalizeCorePath(args.path);
    if (args.body !== undefined && !isPlainObject(args.body)) {
      throw new Refusal('schema', 'Core API body must be a JSON object.');
    }
    const url = new URL(`/api/core/research${rawPath}`, 'http://127.0.0.1');
    const req = makeInMemoryReq(method, args.body);
    const res = makeInMemoryRes();
    const handled = await handleCoreRoutes({
      req,
      res,
      method,
      pathname: url.pathname,
      url,
      coordinator: ctx.coordinator,
    });
    if (!handled) return structuredFailure(id, 404, 'not_found', `Unknown Core API route: ${method} ${url.pathname}`);
    let data = null;
    try {
      data = res.rawText ? JSON.parse(res.rawText) : {};
    } catch {
      data = { raw: res.rawText || '' };
    }
    if (res.statusCode >= 400) {
      return structuredFailure(id, res.statusCode, data?.code || 'error', data?.error || `HTTP ${res.statusCode}`);
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: `${method} ${rawPath} → HTTP ${res.statusCode}` }],
        structuredContent: { ok: true, status: res.statusCode, data },
      },
    };
  } catch (err) {
    const mapped = err instanceof Refusal ? err : translateSqliteConstraintError(err);
    const status = mapped ? statusForRefusal(mapped.code) : 500;
    const code = mapped ? mapped.code : 'internal';
    const message = mapped ? mapped.message : 'Internal Core error.';
    return structuredFailure(id, status, code, message);
  }
}
