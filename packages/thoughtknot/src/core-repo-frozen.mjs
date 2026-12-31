// Who may change what a place shows as frozen (#3457).
import { isByAppWindow } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';

/**
 * What a place shows as frozen stays as it is until the user says so. An assistant can't make a frozen copy either. It can
 * remove the place, as it can any other, which the history shows and which can be undone.
 */
export function assertMayFreeze({ actorKind, actorId }, place, copyId) {
  if ((copyId ?? null) === place.frozen_snapshot_id || actorKind === 'human' || isByAppWindow(actorId)) return;
  throw new Refusal('forbidden', 'Only the user can change what is frozen here.');
}
