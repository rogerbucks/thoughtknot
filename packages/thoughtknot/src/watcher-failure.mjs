// What is kept when a watcher fails: its status, for the Watchers screen, and a line in the problem log (#3534).
import { isPlainObject } from './schema.mjs';
import { computeNextRunIso } from './watcher-config.mjs';

/** Marks a watcher as failed without re-checking its settings, because bad settings may be why it failed. */
export function recordWatcherFailure(store, { zone, watcher, nowIso, err, problems = null }) {
  problems?.record('running a watcher', err);
  const msg = err instanceof Error ? err.message : String(err);
  const schedule = isPlainObject(watcher.schedule) ? watcher.schedule : {};
  const record = {
    ...watcher,
    schedule: { ...schedule, last_run_at: nowIso, next_run_at: computeNextRunIso(nowIso, schedule) },
    last_status: 'error',
    last_summary: { watcher_id: watcher.id, status: 'error', run_at: nowIso, error: msg.slice(0, 400) },
    rev: (Number(watcher.rev) || 0) + 1,
  };
  try {
    store.save({ zone, collection: 'recipes', id: watcher.id, record, source: 'watcher_run' });
  } catch (failed) {
    console.error(`[watcher-daemon] could not record the failure of "${watcher.id}": ${failed?.message || failed}`);
  }
}
