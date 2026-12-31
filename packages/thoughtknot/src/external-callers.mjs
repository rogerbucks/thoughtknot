// Who is calling /mcp/external, and what answers them. While there is no list of workspaces, a token goes to today's notes
// as before. With one, each message goes through the door of the workspaces (space-router.mjs), and the sealed list says
// which workspace a token is for.
import { jobOfType } from './ai-tool-jobs.mjs';
import { createScopedCoordinatorView, createScopedStoreView } from './external-views.mjs';
import { createStudioMcpHandler } from './mcp-handlers.mjs';
import { Refusal } from './schema.mjs';
import { findConnection, markOfToken, scopeOf } from './space-access.mjs';
import { createSpaceRouter } from './space-router.mjs';

const MAX_CACHED_HANDLERS = 64;

/** `mark` is another one when the connection is, `store` when its workspace was closed and opened again. */
function getOrCreateScopedHandler(
  cache,
  { id, mark, scope },
  { vaultRoot, store, coordinator, auditWriter, problems },
) {
  const existing = cache.get(id);
  if (existing && existing.mark === mark && existing.store === store) return existing.handler;
  if (existing) {
    try {
      existing.handler.close();
    } catch {
      /* ignore */
    }
    cache.delete(id);
  }
  while (cache.size >= MAX_CACHED_HANDLERS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = cache.get(oldestKey);
    cache.delete(oldestKey);
    try {
      evicted?.handler?.close();
    } catch {
      /* ignore */
    }
  }
  const scopedStore = createScopedStoreView(store, scope);
  const scopedCoordinator = scopedStore.coordinator || createScopedCoordinatorView(coordinator, scope);
  const handler = createStudioMcpHandler({
    vaultRoot,
    store: scopedStore,
    coordinator: scopedCoordinator,
    scope,
    auditWriter: auditWriter || null,
    problems,
  });
  cache.set(id, { mark, store, handler });
  return handler;
}

export function clearExternalMcpHandlerCache(cache, tokenId = null) {
  if (!cache) return;
  if (tokenId !== null) {
    const entry = cache.get(tokenId);
    if (!entry) return;
    cache.delete(tokenId);
    try {
      entry.handler.close();
    } catch {
      /* ignore */
    }
    return;
  }
  for (const entry of cache.values()) {
    try {
      entry.handler.close();
    } catch {
      /* ignore */
    }
  }
  cache.clear();
}

/** A token from before there were workspaces. */
function oldToken(externalTokens, secret, options) {
  const auth = externalTokens.verifyToken(secret, options);
  return auth && { id: auth.record.id, scope: auth.scope, mark: markOfToken(auth), name: auth.record.clientId };
}

/**
 * Finds a token in the sealed list. One from before has no line of its own: all of those have the line "outside". It
 * could propose notes, and still can until the user is asked about each one (step 6), if it is the same as at the update.
 */
function findOutside(list, secret, externalTokens, options) {
  const own = findConnection(list, secret);
  if (own) {
    if (own.kind !== 'token') return null;
    return { ...own, scope: scopeOf(own), mark: JSON.stringify([own.secretHash, own.scope]) };
  }
  const line = list.connections.find((one) => one.kind === 'outside' && one.isOn);
  const old = line && oldToken(externalTokens, secret, options);
  return old ? { ...line, ...old, mayPropose: line.before.includes(old.mark) } : null;
}

/** A token's own limits already keep finance out, so there is nothing to leave out of its answers. */
const leavesOut = (scope) => (scope.collectionList.every((type) => jobOfType(type) === 'research') ? ['finance'] : []);

function callerInSpaces(ctx, secret) {
  const { spaces, externalTokens, externalMcpHandlers: cache, externalAuditWriter: auditWriter, problems } = ctx;
  const readList = () => {
    if (spaces.fault) throw spaces.fault;
    return spaces.list();
  };
  const find = (list, given) => findOutside(list, given, externalTokens, { updateLastUsed: false });
  let caller;
  try {
    caller = findOutside(readList(), secret, externalTokens);
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    // What is wrong is for the user, not for an assistant.
    throw new Refusal('unavailable', 'This is not available now.');
  }
  if (!caller) return null;
  const handleRequest = createSpaceRouter({
    readList,
    find,
    // A token is for one workspace, so it never asks for names.
    nameOf: () => null,
    run: (entry, fn, connection) =>
      spaces.run(entry.code, ({ vaultRoot, store, coordinator }) => {
        const open = { vaultRoot, store, coordinator, auditWriter, problems };
        const handler = getOrCreateScopedHandler(cache, connection, open);
        return fn({
          handleRequest: handler.handleRequest,
          canLeaveOut: handler.canLeaveOut ?? leavesOut(connection.scope),
        });
      }),
  });
  return {
    id: caller.id,
    isGood() {
      try {
        const now = find(readList(), secret);
        return now?.id === caller.id && now.mark === caller.mark;
      } catch (err) {
        if (err instanceof Refusal) return false;
        throw err;
      }
    },
    handleRequest: (msg) => handleRequest(msg, { secret }),
  };
}

/**
 * Who shows this secret, or null: `{ id, isGood, handleRequest }`. Ask `isGood` again after each wait, so that a token
 * that is taken back stops at once.
 */
export function callerOf(ctx, secret) {
  if (ctx.spaces) return callerInSpaces(ctx, secret);
  const { externalTokens, vaultRoot, store, coordinator, externalAuditWriter: auditWriter = null, problems } = ctx;
  const auth = externalTokens.verifyToken(secret);
  if (!auth) return null;
  const { record, scope } = auth;
  const token = { id: record.id, scope, mark: markOfToken(auth) };
  const open = { vaultRoot, store, coordinator, auditWriter, problems };
  return {
    id: record.id,
    isGood: () => externalTokens.isGood(auth),
    handleRequest: (msg) => getOrCreateScopedHandler(ctx.externalMcpHandlers, token, open).handleRequest(msg),
  };
}
