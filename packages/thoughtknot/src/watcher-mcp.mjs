// Tier 2 MCP tool definitions and dispatcher for ThoughtKnot Watchers (strictly research/ zone).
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

export async function handleWatcherToolCall(id, toolName, args, ctx) {
  const { store, omlx, appSettings, fetchImpl, collectSnapshot } = ctx;
  const canonical = String(toolName || '').startsWith('studio_')
    ? `thoughtknot_${String(toolName).slice('studio_'.length)}`
    : String(toolName || '');
  if (canonical === 'thoughtknot_list_watchers') {
    const watchers = listWatchers(store, ZONE);
    return okRes(id, `Found ${watchers.length} watcher(s) and ${WATCHER_TEMPLATES.length} template(s).`, {
      zone: ZONE,
      watchers,
      templates: WATCHER_TEMPLATES,
    });
  }
  if (canonical === 'thoughtknot_save_watcher') {
    const raw = isPlainObject(args.watcher) ? args.watcher : {};
    const payload = args.templateId ? createWatcherFromTemplate(String(args.templateId), raw) : raw;
    if (!payload.id) throw new Refusal('schema', 'watcher.id (or templateId) is required.');
    const saved = saveWatcher(store, { zone: ZONE, watcher: payload, source: 'mcp_watcher_config' });
    const snap = collectSnapshot ? await collectSnapshot(saved.topic) : null;
    return okRes(
      id,
      `Saved watcher recipes/${saved.id} (${saved.enabled ? 'enabled' : 'disabled'}, adapter=${saved.source.adapter}).`,
      snap ? { ...snap, watcher: saved } : { watcher: saved },
    );
  }
  if (canonical === 'thoughtknot_run_watcher') {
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
