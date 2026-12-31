// The version of a record as the older mission stores write it: `rev:3`.
import { Refusal } from './schema.mjs';

/** The number in it, or 0 when it is not one of ours. */
export const revInEtag = (etag) => Number(/^rev:(\d+)$/.exec(String(etag ?? '').trim())?.[1] ?? 0);

export function parseRevEtag(expectedEtag) {
  if (!expectedEtag || typeof expectedEtag !== 'string') {
    throw new Refusal('precondition', 'expectedEtag is required for optimistic concurrency.');
  }
  if (!/^rev:\d+$/.test(expectedEtag.trim())) {
    throw new Refusal('conflict', `Invalid or stale expectedEtag "${expectedEtag}".`);
  }
  return revInEtag(expectedEtag);
}
