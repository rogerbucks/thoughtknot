// Tells the open windows that something in a vault changed, so that they look whether what they show is still right.
import { broadcasterTo } from './space-bundle.mjs';

/**
 * To call before a request is carried out. It gives what to call after it, which tells the windows if the vault changed:
 * which vault, and from which browser, and nothing of what it was. It always gives true, for a request that was carried out.
 */
export function watchChange({ method, sseClients, studioDb, zone, by }) {
  if (method === 'GET' || !(sseClients?.size > 0)) return () => true;
  const before = studioDb.changeSeq();
  return () => {
    // The vault can have been locked meanwhile.
    if (studioDb.isOpen() && studioDb.changeSeq() !== before)
      broadcasterTo(sseClients)({ type: 'notes_changed', zone, by });
    return true;
  };
}
