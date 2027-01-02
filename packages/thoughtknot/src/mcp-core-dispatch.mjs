// Tier 2-only MCP bridge into Stage 2–4 Core HTTP routes (/api/core/research/*).
// Security invariant: strictly bound to zone = "research"; private/ and path traversal are refused.
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { translateSqliteConstraintError } from './core-constraints.mjs';
import { noteToolFault } from './problem-tool.mjs';
import { captureReference, citeReference } from './references.mjs';
import { THOUGHTKNOT_TOOLS } from './mcp-tools-schema.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { handleCoreRoutes } from './server-core-routes.mjs';
import { statusForRefusal } from './server-static.mjs';
import { windowName } from './who-writes.mjs';

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);
/**
 * The routes that an assistant can reach, by their first word. A new route stays closed to assistants until it is added
 * here, so add it only once it is safe for one to call. This is about the first word only: a new action under an open one,
 * such as `/nodes/ID/…`, is open at once and needs its own check. The user's own window in the Antigravity app reaches the others too.
 */
export const OPEN_TO_ASSISTANTS = new Set(
  (
    'nodes edges placements fields tags groupings spots marks search steps snapshots revisions view-overrides surfaces ' +
    'focus-filter altitude-bands external-refs ink ink-strokes timelines timeline-cues comments to-dos'
  ).split(' '),
);
const PRIVILEGED_ROUTE_RE =
  /\/(?:compact|revert|checks|bin|groups)(?:\/|$)|\/surfaces(?:\/[^/]+)?\/(?:promote|prune)(?:\/|$)/i;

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
  if (
    decoded.includes('\\') ||
    /[\p{Cc}]/u.test(decodeURIComponent(rawPath.split('?')[0])) ||
    /(^|\/)\.\.(\/|$)/.test(decoded)
  ) {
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

function assertMcpRouteAllowed(url) {
  if (url.searchParams.get('purge') === 'true') {
    throw new Refusal('forbidden', 'Privileged purge route is not allowed over MCP.');
  }
  const pathPart = url.pathname.toLowerCase();
  if (PRIVILEGED_ROUTE_RE.test(pathPart)) {
    throw new Refusal('forbidden', 'Privileged route is not allowed over MCP.');
  }
}

function sanitizeMcpBody(body) {
  if (body === undefined) return undefined;
  const clean = { ...body };
  delete clean.actor_kind;
  delete clean.confirm_digest;
  delete clean.purge;
  return clean;
}

function makeInMemoryReq(method, body) {
  const sanitized = sanitizeMcpBody(body);
  const hasBody = method !== 'GET' && method !== 'DELETE' && sanitized !== undefined;
  const raw = hasBody ? Buffer.from(JSON.stringify(sanitized), 'utf8') : null;
  const req = Readable.from(raw ? [raw] : []);
  req.method = method;
  req._trustedActorKind = 'ai';
  req.headers = { 'content-type': 'application/json', 'x-thoughtknot-actor-kind': 'ai' };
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
    if (!url.pathname.startsWith('/api/core/research/')) {
      throw new Refusal('forbidden', 'MCP Core bridge is strictly limited to Tier 2 research/; private/ is forbidden.');
    }
    assertMcpRouteAllowed(url);
    if (!ctx.isAppWindow && !OPEN_TO_ASSISTANTS.has(url.pathname.split('/')[4])) {
      return structuredFailure(id, 404, 'not_found', `Unknown Core API route: ${method} ${url.pathname}`);
    }
    const req = Object.assign(makeInMemoryReq(method, args.body), { _aiName: ctx.isAppWindow ? windowName() : 'mcp' });
    const res = makeInMemoryRes();
    const handled = await handleCoreRoutes({
      req,
      res,
      method,
      pathname: url.pathname,
      url,
      coordinator: ctx.coordinator,
      appSettings: ctx.appSettings,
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
    if (mapped) return structuredFailure(id, statusForRefusal(mapped.code), mapped.code, mapped.message);
    return structuredFailure(id, 500, 'internal', noteToolFault('thoughtknot_core_request', args, err, ctx));
  }
}

/** Passes on only the arguments the tool declares, so a caller cannot reach captureReference's internal options. */
function pickCaptureArgs(args) {
  const tool = THOUGHTKNOT_TOOLS.find((t) => t.name === 'thoughtknot_capture_reference');
  return Object.fromEntries(Object.keys(tool.inputSchema.properties).flatMap((k) => (k in args ? [[k, args[k]]] : [])));
}

export function handleReferenceTools(id, toolName, args, { store, zone = 'research' }) {
  if (toolName === 'thoughtknot_capture_reference') {
    const out = captureReference(store, { ...pickCaptureArgs(args), zone, source: 'mcp_reference_capture' });
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [
          {
            type: 'text',
            text: `${out.status === 'duplicate' ? 'Duplicate reference' : 'Captured reference'} sources/${out.record.id} (trust_status="${out.record.trust_status}").`,
          },
        ],
        structuredContent: out,
      },
    };
  }
  if (toolName === 'thoughtknot_cite_reference') {
    const out = citeReference(store, {
      zone,
      referenceId: String(args.referenceId || ''),
      targetCollection: String(args.targetCollection || ''),
      targetId: String(args.targetId || ''),
      topic: args.topic ? String(args.topic) : null,
      spanId: args.spanId ? String(args.spanId) : null,
      quote: args.quote ? String(args.quote) : '',
      why: args.why ? String(args.why) : '',
    });
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [
          {
            type: 'text',
            text: `Cited sources/${args.referenceId} from ${args.targetCollection}/${args.targetId} (${out.domain}, trust_status="not checked").`,
          },
        ],
        structuredContent: out,
      },
    };
  }
  return null;
}
