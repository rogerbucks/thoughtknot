// What the tools need to work on one store: a first topic, a line in the journal, and all that is there now.
import { withoutParts } from './leave-out.mjs';
import { collectStudioSnapshot } from './mcp-snapshot.mjs';
import { ZONE } from './mcp-tools-schema.mjs';

/** `leaveOut` names the kinds of work that the AI may not see anything of. `isReading` says that nothing may be saved. */
export function createActingOn({
  sqlcipherAdapter,
  fallbackMissionAdapter,
  sqlcipherConfigured,
  appSettings,
  getSetupStatus,
  runtime,
  makeId,
  isReadOnly,
}) {
  return (store, { adapter = sqlcipherAdapter, isReading = isReadOnly, leaveOut = [] } = {}) => {
    const ensureStarterTopic = (topicId = 'workspace-main') => {
      const existing = store.get(ZONE, 'topics', topicId);
      if (existing) return existing;
      const rec = {
        id: topicId,
        name: topicId === 'workspace-main' ? 'General' : topicId,
        role: 'container',
        default_layout: 'spatial',
        rev: 1,
      };
      if (!isReading)
        store.save({ zone: ZONE, collection: 'topics', id: topicId, record: rec, source: 'starter_topic' });
      return rec;
    };
    const recordJournal = ({ collection, recordId, action, before, after, summary }) => {
      if (isReading) return null;
      const jid = makeId('ver');
      const entry = {
        id: jid,
        ts: new Date().toISOString(),
        collection,
        recordId,
        action,
        summary: summary || `${action} ${collection}/${recordId}`,
        before: before || null,
        after: after || null,
      };
      try {
        store.save({ zone: ZONE, collection: 'journal', id: jid, record: entry, source: 'mcp_app' });
      } catch {
        /* ignore */
      }
      return entry;
    };
    const collectSnapshot = async (requestedTopic = null) =>
      withoutParts(
        await collectStudioSnapshot(
          store,
          adapter,
          appSettings,
          ensureStarterTopic,
          requestedTopic,
          adapter === sqlcipherAdapter ? fallbackMissionAdapter : null,
          getSetupStatus,
          sqlcipherConfigured,
          runtime,
        ),
        leaveOut,
      );
    return { store, ensureStarterTopic, recordJournal, collectSnapshot };
  };
}
