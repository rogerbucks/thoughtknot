// Who may change what a place shows as frozen (#3457).
import { isByAppWindow } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';

/** What is frozen stays as it is until the user says so. An assistant can't make a frozen copy either. */
export function assertMayFreeze({ actorKind, actorId }, place, copyId) {
  if ((copyId ?? null) === place.frozen_snapshot_id || actorKind === 'human' || isByAppWindow(actorId)) return;
  throw new Refusal('forbidden', 'Only the user can change what is frozen here.');
}
