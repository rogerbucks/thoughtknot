// MCP tools for the public lists: one to search, open to an AI, and one that only the app's own buttons use.
import { DEFAULT_LIST_SOURCE, LIST_SOURCES } from './feed-mcp-schema.mjs';
import { describeFeeds, queueFeeds, startFeedRefresh, startRefreshWhenDue } from './feed-refresh.mjs';
import { restoreReference, saveListRecordAsReference, savedListReferences } from './feed-references.mjs';
import { withFeedFile } from './feed-file.mjs';
import { getFeedRecord, searchFeedRecords } from './feed-store.mjs';
import { KEV_SOURCE } from './kev-feed.mjs';
import { Refusal } from './schema.mjs';

const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
});

function pickSource(raw) {
  const source = raw === undefined || raw === '' ? DEFAULT_LIST_SOURCE : String(raw);
  if (!LIST_SOURCES.includes(source)) throw new Refusal('schema', `Unknown list: "${source.slice(0, 40)}".`);
  return source;
}

const lineOf = (r) =>
  [
    r.record_id,
    r.removed_at ? 'WITHDRAWN' : '',
    r.flagged ? 'KNOWN EXPLOITED' : '',
    r.score === null ? '' : `score ${r.score}`,
    r.published,
    [r.vendor, r.product].filter(Boolean).join(' / ').slice(0, 120),
    (r.title || r.summary).slice(0, 200),
  ]
    .filter(Boolean)
    .join(' · ');

function searchLists(id, args, { store, startFeedRefresh: start }) {
  // Antigravity runs no timer of its own, so using a list is what brings an old one up to date.
  startRefreshWhenDue(store, { start });
  const source = pickSource(args.source);
  const lists = describeFeeds(store);
  const saved = savedListReferences(store);
  const withSaved = (r) => ({ ...r, reference_id: saved.get(r.record_id) || null });
  if (args.recordId) {
    const recordId = String(args.recordId).trim().toUpperCase();
    const rec = withFeedFile(store, (db) => (db ? getFeedRecord(db, { source, recordId }) : null));
    if (!rec) return okRes(id, `${recordId.slice(0, 80)} is not in the list.`, { source, lists, record: null });
    return okRes(id, `${lineOf(rec)}\n${rec.summary}\n${rec.url}`, { source, lists, record: withSaved(rec) });
  }
  const since = String(args.since || '');
  if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Refusal('schema', 'since must be a YYYY-MM-DD date.');
  const found = withFeedFile(store, (db) =>
    db
      ? searchFeedRecords(db, {
          source,
          query: String(args.query || '').slice(0, 200),
          flagSource: KEV_SOURCE,
          flaggedOnly: args.exploitedOnly === true,
          minScore: typeof args.minScore === 'number' ? args.minScore : null,
          since,
          limit: args.limit,
          offset: args.offset,
        })
      : { records: [], hasMore: false },
  );
  const count = lists.find((l) => l.source === source).count;
  const text =
    count === 0
      ? 'The list has not been downloaded yet. A person can start it in ThoughtKnot, under References, Security list.'
      : [`${found.records.length} shown${found.hasMore ? ', more match' : ''}.`, ...found.records.map(lineOf)].join(
          '\n',
        );
  return okRes(id, text, { source, lists, hasMore: found.hasMore, records: found.records.map(withSaved) });
}

function runAction(id, args, ctx) {
  const { store } = ctx;
  if (args.action === 'refresh') {
    // This also turns the lists on, so they are fetched again every few hours from then on.
    if (!ctx.isAppWindow) {
      throw new Refusal('forbidden', 'A person starts the download in ThoughtKnot, under References, Security list.');
    }
    queueFeeds(store);
    (ctx.startFeedRefresh || startFeedRefresh)(store.coordinator.vaultRoot);
    return okRes(id, 'The download has started.', { lists: describeFeeds(store) });
  }
  if (args.action === 'save') {
    const recordId = String(args.recordId || '');
    const topic = args.topic ? String(args.topic) : undefined;
    const out = saveListRecordAsReference(store, { source: pickSource(args.source), recordId, topic });
    return okRes(id, `${recordId} is in References (${out.reference_id}).`, out);
  }
  if (args.action === 'restore') {
    const out = restoreReference(store, String(args.referenceId || ''));
    return okRes(id, 'Restored.', out);
  }
  throw new Refusal('schema', 'Unknown list action.');
}

export function handleFeedToolCall(id, toolName, args, ctx) {
  if (toolName === 'thoughtknot_search_lists') return searchLists(id, args, ctx);
  if (toolName === 'thoughtknot_list_action') return runAction(id, args, ctx);
  return null;
}
