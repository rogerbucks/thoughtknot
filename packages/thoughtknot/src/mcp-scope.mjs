// Fail-closed MCP scope profile parsing, startup validation, and vault identity checks (#3279).
import fs from 'node:fs';
import path from 'node:path';
import { expandHome } from './mcp-html.mjs';
import {
  EXTERNAL_DEFAULT_COLLECTIONS,
  EXTERNAL_DEFAULT_SET,
  EXTERNAL_HARD_BLOCKED_COLLECTIONS,
  EXTERNAL_PROPOSE_TOOLS,
  EXTERNAL_READ_TOOLS,
  HARD_BLOCKED_SET,
  PROFILES,
  TOPIC_PREFIX_RE,
  effectiveTopicList,
  emitScopeAudit,
  filterToolsForScope,
  isCollectionAllowed,
  isToolAllowed,
  nodeRefInScope,
  recordInTopicScope,
  sanitizeRecordForScope,
  sanitizeSearchHit,
  topicInScope,
  uniformScopeRefusal,
  validateClientId,
} from './mcp-scope-helpers.mjs';
import { Refusal, isSafeId } from './schema.mjs';

export {
  EXTERNAL_DEFAULT_COLLECTIONS,
  EXTERNAL_HARD_BLOCKED_COLLECTIONS,
  EXTERNAL_PROPOSE_TOOLS,
  EXTERNAL_READ_TOOLS,
  PROFILES,
  TOPIC_PREFIX_RE,
  effectiveTopicList,
  emitScopeAudit,
  filterToolsForScope,
  isCollectionAllowed,
  isToolAllowed,
  nodeRefInScope,
  recordInTopicScope,
  sanitizeRecordForScope,
  sanitizeSearchHit,
  topicInScope,
  uniformScopeRefusal,
};

const VALUE_FLAGS = new Map([
  ['--profile', 'profile'],
  ['--topics', 'topics'],
  ['--collections', 'collections'],
  ['--topic-prefix', 'topicPrefix'],
  ['--vault', 'vaultRoot'],
  ['--expect-vault-id', 'expectVaultId'],
  ['--client-id', 'clientId'],
]);

function validateTopicPrefix(raw) {
  const prefix = typeof raw === 'string' ? raw.trim() : '';
  if (!prefix || !TOPIC_PREFIX_RE.test(prefix)) {
    throw new Refusal('schema', 'Invalid or missing --topic-prefix (must match /^[a-z0-9][a-z0-9_-]{1,31}-$/).');
  }
  return prefix;
}

function splitListFlag(raw, flagName) {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  if (typeof raw !== 'string') throw new Refusal('schema', `${flagName} must be a comma-separated list.`);
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function validateTopicList(rawTopics) {
  const list = [...new Set(splitListFlag(rawTopics, '--topics'))];
  if (list.length === 0) {
    throw new Refusal('schema', 'external-research profile requires a non-empty --topics allowlist.');
  }
  for (const tid of list) {
    if (!isSafeId(tid)) throw new Refusal('schema', `Invalid topic id in --topics: ${tid}`);
  }
  return Object.freeze(list);
}

function validateCollectionList(rawCollections) {
  if (rawCollections === undefined || rawCollections === null) {
    return EXTERNAL_DEFAULT_COLLECTIONS;
  }
  const list = [...new Set(splitListFlag(rawCollections, '--collections'))];
  if (list.length === 0) {
    throw new Refusal('schema', '--collections must not be empty when specified.');
  }
  for (const col of list) {
    if (HARD_BLOCKED_SET.has(col)) {
      throw new Refusal('forbidden', `Collection "${col}" is hard-blocked in external-research profile.`);
    }
    if (!EXTERNAL_DEFAULT_SET.has(col)) {
      throw new Refusal('forbidden', `Collection "${col}" is not allowed in external-research profile.`);
    }
  }
  return Object.freeze(list);
}

/** Builds and validates a frozen MCP scope policy object (fail-closed). */
export function resolveMcpScope({
  profile = 'trusted',
  topics = undefined,
  collections = undefined,
  readOnly = undefined,
  explicitReadOnly = false,
  allowPropose = false,
  allowCreateTopics = false,
  topicPrefix = null,
  vaultRoot = null,
  expectVaultId = null,
  clientId = null,
  devMode = false,
  isPlugin = false,
} = {}) {
  const normProfile = String(profile || 'trusted').trim();
  if (!PROFILES.includes(normProfile)) {
    throw new Refusal('schema', `Unknown --profile "${normProfile}". Expected: ${PROFILES.join(' | ')}.`);
  }
  const wantsReadOnly = Boolean(explicitReadOnly || readOnly === true);
  const wantsPropose = Boolean(allowPropose);
  const wantsCreateTopics = Boolean(allowCreateTopics);
  const wantsDevMode = Boolean(devMode);
  const hasTopicPrefix = topicPrefix !== null && topicPrefix !== undefined;
  if (wantsReadOnly && wantsPropose) {
    throw new Refusal('schema', 'Conflicting flags: --read-only and --allow-propose cannot both be set.');
  }
  const isExternal = normProfile === 'external-research';
  if (isExternal && isPlugin) {
    throw new Refusal('schema', 'Conflicting flags: --plugin cannot be used with --profile external-research.');
  }
  if (isExternal && wantsDevMode) {
    throw new Refusal('schema', 'Conflicting flags: --dev cannot be used with --profile external-research.');
  }
  if (!isExternal && (wantsCreateTopics || hasTopicPrefix)) {
    throw new Refusal('schema', '--allow-create-topics and --topic-prefix require --profile external-research.');
  }
  const effectiveReadOnly = isExternal ? !wantsPropose : wantsReadOnly;
  const effectiveVaultRoot = vaultRoot ? expandHome(String(vaultRoot).trim()) : null;
  if (expectVaultId !== null && expectVaultId !== undefined && !String(expectVaultId).trim()) {
    throw new Refusal('schema', '--expect-vault-id must be a non-empty string.');
  }
  const cleanExpectVaultId = expectVaultId ? String(expectVaultId).trim() : null;
  const cleanClientId = validateClientId(clientId);

  if (!isExternal) {
    return Object.freeze({
      profile: 'trusted',
      isExternal: false,
      readOnly: effectiveReadOnly,
      allowPropose: false,
      allowCreateTopics: false,
      topicPrefix: null,
      explicitReadOnly: Boolean(explicitReadOnly),
      topics: null,
      topicList: null,
      collections: null,
      collectionList: null,
      allowedTools: null,
      vaultRoot: effectiveVaultRoot,
      expectVaultId: cleanExpectVaultId,
      clientId: cleanClientId,
      devMode: wantsDevMode,
      isPlugin: Boolean(isPlugin),
    });
  }

  if (wantsCreateTopics && (wantsReadOnly || !wantsPropose)) {
    throw new Refusal('schema', '--allow-create-topics requires --allow-propose and cannot be used with --read-only.');
  }
  if (hasTopicPrefix && !wantsCreateTopics) {
    throw new Refusal('schema', '--topic-prefix requires --allow-create-topics.');
  }
  const cleanTopicPrefix = wantsCreateTopics ? validateTopicPrefix(topicPrefix) : null;
  if (topics === undefined || topics === null) {
    throw new Refusal('schema', 'external-research profile requires an explicit --topics <id1,id2,...> allowlist.');
  }
  const topicList = validateTopicList(topics);
  const collectionList = validateCollectionList(collections);
  const allowedTools = wantsPropose ? [...EXTERNAL_READ_TOOLS, ...EXTERNAL_PROPOSE_TOOLS] : [...EXTERNAL_READ_TOOLS];

  return Object.freeze({
    profile: 'external-research',
    isExternal: true,
    readOnly: effectiveReadOnly,
    allowPropose: wantsPropose,
    allowCreateTopics: wantsCreateTopics,
    topicPrefix: cleanTopicPrefix,
    explicitReadOnly: Boolean(explicitReadOnly),
    topics: new Set(topicList),
    topicList,
    collections: new Set(collectionList),
    collectionList,
    allowedTools: new Set(allowedTools),
    vaultRoot: effectiveVaultRoot,
    expectVaultId: cleanExpectVaultId,
    clientId: cleanClientId,
    devMode: false,
  });
}

/** Parses CLI flags for src/mcp-server.mjs with strict fail-closed validation. */
export function parseMcpCliArgs(argv = []) {
  const opts = {
    profile: 'trusted',
    topics: undefined,
    collections: undefined,
    explicitReadOnly: false,
    allowPropose: false,
    allowCreateTopics: false,
    topicPrefix: null,
    vaultRoot: null,
    expectVaultId: null,
    clientId: null,
    devMode: false,
    isPlugin: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = String(argv[i] || '');
    if (raw === '--plugin') {
      opts.isPlugin = true;
      continue;
    }
    if (raw === '--dev') {
      opts.devMode = true;
      continue;
    }
    if (raw === '--read-only') {
      opts.explicitReadOnly = true;
      continue;
    }
    if (raw === '--allow-propose') {
      opts.allowPropose = true;
      continue;
    }
    if (raw === '--allow-create-topics') {
      opts.allowCreateTopics = true;
      continue;
    }
    const eq = raw.indexOf('=');
    const flag = eq > 0 ? raw.slice(0, eq) : raw;
    const key = VALUE_FLAGS.get(flag);
    if (!key) throw new Refusal('schema', `Unknown CLI flag: ${raw}`);
    const val = eq > 0 ? raw.slice(eq + 1) : argv[i + 1];
    if (val === undefined || (eq < 0 && String(val).startsWith('--'))) {
      throw new Refusal('schema', `Missing value for flag: ${flag}`);
    }
    if (eq < 0) i += 1;
    opts[key] = String(val);
  }
  return resolveMcpScope(opts);
}

/** Verifies --expect-vault-id against vault_meta.vault_id (or research/.vault-id fallback). Refuses on mismatch. */
export function verifyExpectedVaultId({ scope, coordinator = null, vaultRoot = null } = {}) {
  if (!scope?.expectVaultId) return;
  let actual = null;
  if (coordinator?.researchDb?.isOpen?.()) {
    try {
      actual = coordinator.researchDb.meta().vault_id || null;
    } catch {
      actual = null;
    }
  }
  if (!actual && vaultRoot) {
    const idFile = path.join(path.resolve(vaultRoot), 'research', '.vault-id');
    if (fs.existsSync(idFile)) {
      try {
        actual = fs.readFileSync(idFile, 'utf8').trim() || null;
      } catch {
        actual = null;
      }
    }
  }
  if (!actual || actual !== scope.expectVaultId) {
    throw new Refusal('forbidden', 'Vault identity mismatch; refusing to start.');
  }
}

/** Resolves and validates topic for external-research proposals without leaking out-of-scope topics. */
export function resolveProposalTopic(scope, requestedTopic) {
  if (!scope?.isExternal) return String(requestedTopic || 'workspace-main');
  const candidate =
    requestedTopic !== undefined && requestedTopic !== null && String(requestedTopic).trim() !== ''
      ? String(requestedTopic).trim()
      : scope.topicList[0];
  if (!topicInScope(scope, candidate)) throw uniformScopeRefusal();
  return candidate;
}

/** Applies external-research provenance tags and forces trust_status="not checked". */
export function stampExternalProvenance(record, scope) {
  if (!scope?.isExternal) return record;
  const props = record.properties && typeof record.properties === 'object' ? { ...record.properties } : {};
  props.created_by_kind = 'ai';
  props.scope_profile = scope.profile;
  if (scope.clientId) props.external_client_id = scope.clientId;
  return {
    ...record,
    trust_status: 'not checked',
    status: 'not checked',
    created_by_kind: 'ai',
    ...(scope.clientId ? { client_id: scope.clientId } : {}),
    properties: props,
  };
}

/** Runs FTS5 search strictly filtered and sanitized for external-research scope. */
export function runScopedSearch(store, zone, query, args, scope) {
  if (args.collection && !isCollectionAllowed(scope, String(args.collection))) throw uniformScopeRefusal();
  if (args.goalId !== undefined && args.goalId !== null && String(args.goalId) !== '') throw uniformScopeRefusal();
  const limit = Math.max(1, Math.min(Number(args.limit) || 20, 50));
  const raw = store.search(zone, query, {
    collection: args.collection || null,
    limit: Math.min(Math.max(limit * 3, 50), 100),
    allowedCollections: scope.collectionList,
    allowedTopics: effectiveTopicList(scope, store),
    pieces: args.pieces === true,
  });
  return raw
    .map((r) => sanitizeSearchHit(r, scope, store))
    .filter(Boolean)
    .slice(0, limit);
}

/** Checks write permission and topic/reference scope before proposing a note or connector. */
export function assertScopedWriteAllowed(scope, { col, existing = null, refs = [], store = null } = {}) {
  if (!scope?.isExternal) return;
  if (scope.readOnly || !scope.allowPropose) {
    throw new Refusal('forbidden', 'Write proposals are disabled in read-only mode.');
  }
  if (existing && !recordInTopicScope(col, existing, scope, store)) throw uniformScopeRefusal();
  for (const ref of refs) {
    if (ref && !nodeRefInScope(ref.value, scope, ref.store ?? store)) throw uniformScopeRefusal();
  }
}

/** Audits an external-research MCP tool call without logging secrets or record bodies. */
export function auditToolInvocation(scope, toolName, args, status, writer) {
  if (!scope?.isExternal) return;
  const colByTool = {
    thoughtknot_propose_note: 'items',
    thoughtknot_propose_connector: 'relations',
    thoughtknot_propose_record: args?.collection || null,
    thoughtknot_propose_container: args?.kind === 'topic' ? 'topics' : 'containers',
    thoughtknot_propose_placements: 'placements',
  };
  const col = Object.prototype.hasOwnProperty.call(colByTool, toolName)
    ? colByTool[toolName]
    : args?.collection || null;
  emitScopeAudit(scope, { tool: toolName, collection: col, topic: args?.topic || null, status, writer });
}
