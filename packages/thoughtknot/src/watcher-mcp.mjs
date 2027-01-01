// Tier 2 MCP tool definitions and dispatcher for ThoughtKnot Watchers (strictly research/ zone).
import { formatWatchersText } from './mcp-text-format.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { WATCHER_TEMPLATES, createWatcherFromTemplate } from './watcher-config.mjs';
import { runDueWatchers } from './watcher-daemon.mjs';
import { listWatchers, runWatcher, saveWatcher } from './watcher-engine.mjs';

const ZONE = 'research';

export const WATCHER_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_list_watchers',
    title: 'List Scheduled Watchers',
    description:
      'List declarative Watchers configured in ThoughtKnot (Tier 2 research/) along with built-in starter templates.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'thoughtknot_save_watcher',
    title: 'Save or Create Scheduled Watcher',
    description:
      'Create or update a declarative Watcher (from templateId or raw config). Enforces HTTPS host allowlist and defaults enabled=false.',
    inputSchema: {
      type: 'object',
      properties: {
        templateId: {
          type: 'string',
          description: 'Optional starter template id (e.g. cyber-cisa-kev, cyber-acsc, fastmail-alerts).',
        },
        watcher: {
          type: 'object',
          description: 'Watcher fields (id, name, topic, enabled, schedule, source, applicability, analysis).',
        },
      },
    },
  },
  {
    name: 'thoughtknot_run_watcher',
    title: 'Run Watcher Capture & Analysis',
    description:
      'Run a Watcher (or all due enabled Watchers) safely into sources/ and publish its Flow 2A Analysis Artefact (all trust_status="not checked").',
    inputSchema: {
      type: 'object',
      properties: {
        watcherId: {
          type: 'string',
          description: 'Watcher id to run immediately. Omit to run all due enabled watchers.',
        },
        force: { type: 'boolean', description: 'Run even if not yet due.' },
      },
    },
  },
]);

const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
});

function normHostList(list) {
  return [
    ...new Set(
      (Array.isArray(list) ? list : [])
        .map((h) =>
          String(h || '')
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    ),
  ].sort();
}

function resolveAllowedAlertEmails(ctx) {
  const fromCtx = Array.isArray(ctx?.watcherEmailAllowlist) ? ctx.watcherEmailAllowlist : null;
  const fromSettings = ctx?.appSettings?.getSettings?.().watcherAllowedEmails;
  const raw = fromCtx || (Array.isArray(fromSettings) ? fromSettings : null);
  return raw?.length
    ? new Set(
        raw
          .map((e) =>
            String(e || '')
              .trim()
              .toLowerCase(),
          )
          .filter(Boolean),
      )
    : null;
}

const hadAssets = (existing) => Boolean(existing?.notifications?.include_matched_assets);

const mailSourceOf = (watcher) =>
  String(watcher?.source?.adapter || '').toLowerCase() === 'fastmail'
    ? `fastmail:${String(watcher.source.mailbox || '').trim()}`
    : '';

/** Which mailbox a watcher reads is a person's choice: an AI may only use the template's own mailbox. */
function assertMailSourceUnchanged({ payload, existing, templateId }) {
  const baseline = existing || WATCHER_TEMPLATES.find((t) => t.template_id === templateId);
  // An update may leave `source` out, which keeps the stored one.
  const next = isPlainObject(payload?.source) ? mailSourceOf(payload) : mailSourceOf(existing);
  if (next && next !== mailSourceOf(baseline)) {
    throw new Refusal(
      'trust',
      'Choosing the mailbox a watcher reads requires approval in the local ThoughtKnot host UI.',
    );
  }
}

/** A disabled mailbox watcher has not been approved, so an AI may not run it. */
function assertMcpWatcherRunAllowed(watcher, ctx) {
  if (ctx?.actorKind === 'human' && ctx?.hostApproved === true) return;
  if (watcher?.source?.adapter === 'fastmail' && !watcher.enabled) {
    throw new Refusal('trust', 'Turn this mailbox watcher on in the local ThoughtKnot host UI before running it.');
  }
}

function assertMcpWatcherAuthoringAllowed({ raw, payload, existing, templateId, ctx }) {
  const emailTo = String(payload?.notifications?.email_to || '')
    .trim()
    .toLowerCase();
  const prevEmail = String(existing?.notifications?.email_to || '')
    .trim()
    .toLowerCase();
  const allowlist = resolveAllowedAlertEmails(ctx);
  if (emailTo && allowlist && !allowlist.has(emailTo)) {
    throw new Refusal('trust', 'Watcher email_to address is not in the host-configured alert allowlist.');
  }
  if (ctx?.actorKind === 'human' && ctx?.hostApproved === true) return;

  const wantEnabled = Boolean(payload?.enabled);
  const wasEnabled = Boolean(existing?.enabled);
  if (wantEnabled && !wasEnabled) {
    throw new Refusal('trust', 'Enabling a watcher requires approval in the local ThoughtKnot host UI.');
  }

  const nextMacos = Boolean(payload?.notifications?.macos_notify);
  const prevMacos = Boolean(existing?.notifications?.macos_notify);
  if (nextMacos !== prevMacos) {
    throw new Refusal('trust', 'Changing watcher macos_notify requires approval in the local ThoughtKnot host UI.');
  }

  if (emailTo !== prevEmail) {
    throw new Refusal('trust', 'Changing watcher email_to requires approval in the local ThoughtKnot host UI.');
  }

  if (Boolean(payload?.notifications?.include_matched_assets) !== hadAssets(existing)) {
    throw new Refusal(
      'trust',
      'Changing watcher include_matched_assets requires approval in the local ThoughtKnot host UI.',
    );
  }

  const nextInterests = payload?.applicability?.use_interests !== false;
  const prevInterests = existing ? existing?.applicability?.use_interests !== false : true;
  if (existing && (emailTo || prevEmail) && nextInterests && !prevInterests) {
    throw new Refusal(
      'trust',
      'Enabling watcher use_interests when email alerts are configured requires approval in the local ThoughtKnot host UI.',
    );
  }

  assertMailSourceUnchanged({ payload, existing, templateId });

  const nextTrustLevel = payload?.trust_level || 'not checked';
  const prevTrustLevel = existing?.trust_level || 'not checked';
  if (nextTrustLevel !== prevTrustLevel) {
    throw new Refusal('trust', 'Changing watcher trust_level requires approval in the local ThoughtKnot host UI.');
  }

  const rawHasTtl = isPlainObject(raw) && Object.prototype.hasOwnProperty.call(raw, 'working_ttl_days');
  const nextTtl = payload?.working_ttl_days ?? null;
  const prevTtl = existing?.working_ttl_days ?? null;
  if ((rawHasTtl && raw.working_ttl_days !== undefined && !existing) || (existing && nextTtl !== prevTtl)) {
    throw new Refusal('trust', 'Changing watcher working_ttl_days requires approval in the local ThoughtKnot host UI.');
  }

  const nextHosts = normHostList(payload?.source?.allowed_hosts);
  if (existing) {
    const prevHosts = normHostList(existing?.source?.allowed_hosts);
    if (JSON.stringify(nextHosts) !== JSON.stringify(prevHosts)) {
      throw new Refusal('trust', 'Changing watcher allowed_hosts requires approval in the local ThoughtKnot host UI.');
    }
  } else if (templateId) {
    const tpl = WATCHER_TEMPLATES.find((t) => t.template_id === templateId);
    const tplHosts = normHostList(tpl?.source?.allowed_hosts);
    const rawHostsProvided = raw?.source && Object.prototype.hasOwnProperty.call(raw.source, 'allowed_hosts');
    if (rawHostsProvided && JSON.stringify(nextHosts) !== JSON.stringify(tplHosts)) {
      throw new Refusal(
        'trust',
        'Customizing watcher allowed_hosts requires approval in the local ThoughtKnot host UI.',
      );
    }
  } else if (nextHosts.length > 0) {
    throw new Refusal('trust', 'Adding watcher allowed_hosts requires approval in the local ThoughtKnot host UI.');
  }
}

export async function handleWatcherToolCall(id, toolName, args, ctx) {
  const { store, omlx, appSettings, fetchImpl, collectSnapshot } = ctx;
  if (toolName === 'thoughtknot_list_watchers') {
    const watchers = listWatchers(store, ZONE);
    return okRes(id, formatWatchersText(watchers, WATCHER_TEMPLATES), {
      zone: ZONE,
      watchers,
      templates: WATCHER_TEMPLATES,
    });
  }
  if (toolName === 'thoughtknot_save_watcher') {
    const raw = isPlainObject(args.watcher) ? args.watcher : {};
    const templateId = args.templateId ? String(args.templateId) : '';
    const rawId = String(raw.id || (templateId ? `watch-${templateId}` : '')).trim();
    const existing = rawId ? store.get(ZONE, 'recipes', rawId) : null;
    if (existing && existing.kind !== 'watcher') {
      throw new Refusal('trust', `recipes/${rawId} is not a watcher, so it cannot be turned into one here.`);
    }
    const payload = templateId ? createWatcherFromTemplate(templateId, raw) : raw;
    if (!payload.id) throw new Refusal('schema', 'watcher.id (or templateId) is required.');
    assertMcpWatcherAuthoringAllowed({ raw, payload, existing, templateId, ctx });
    const saved = saveWatcher(store, { zone: ZONE, watcher: payload, source: 'mcp_watcher_config' });
    const snap = collectSnapshot ? await collectSnapshot(saved.topic) : null;
    return okRes(
      id,
      `Saved watcher recipes/${saved.id} (${saved.enabled ? 'enabled' : 'disabled'}, adapter=${saved.source.adapter}).`,
      snap ? { ...snap, watcher: saved } : { watcher: saved },
    );
  }
  if (toolName === 'thoughtknot_run_watcher') {
    if (args.watcherId) assertMcpWatcherRunAllowed(store.get(ZONE, 'recipes', String(args.watcherId)), ctx);
    const out = args.watcherId
      ? await runWatcher(store, {
          zone: ZONE,
          watcherId: String(args.watcherId),
          omlxClient: omlx,
          settingsStore: appSettings,
          fetchImpl: fetchImpl || globalThis.fetch,
        })
      : await runDueWatchers(store, {
          zone: ZONE,
          force: Boolean(args.force),
          omlxClient: omlx,
          settingsStore: appSettings,
          fetchImpl: fetchImpl || globalThis.fetch,
        });
    const snap = collectSnapshot ? await collectSnapshot() : null;
    const summaryText = args.watcherId
      ? `Watcher ${args.watcherId}: status=${out.status}, captured=${out.captured_sources}, applicable=${out.applicable}, quarantined=${out.quarantined}, artefact=${out.artefact_id || 'none'}.`
      : `Ran ${out.ran}/${out.total_watchers} due watcher(s) (errors=${out.errors}).`;
    return okRes(id, summaryText, snap ? { ...snap, runResult: out } : out);
  }
  return null;
}
