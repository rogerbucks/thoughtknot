// A record that says it is private has no place in the research notes, which assistants can read. This refuses the mark,
// wherever it is in the record.
import { Refusal, isPlainObject } from './schema.mjs';

const PRIVATE = /^\s*(?:tier1_private|private|tier1)\s*$/i;

function holdsMark(value) {
  if (Array.isArray(value)) return value.some(holdsMark);
  if (!isPlainObject(value)) return false;
  return PRIVATE.test(String(value.privacy_tier ?? '')) || Object.values(value).some(holdsMark);
}

/** Whether a record, or a column of one that holds JSON, is marked private anywhere in it. */
export function isMarkedPrivate(value) {
  if (typeof value !== 'string') return holdsMark(value);
  // The name can also be written with an escape, such as \u005f for the line in it.
  if (!value.includes('privacy_tier') && !value.includes('\\u')) return false;
  try {
    return holdsMark(JSON.parse(value));
  } catch {
    return false;
  }
}

/** The same for a frozen copy, which keeps the columns of a record as texts inside its own JSON. */
export function isCopyMarkedPrivate(json) {
  let isFound = false;
  try {
    JSON.parse(json, (key, value) => {
      if (typeof value === 'string' && /^\s*[[{]/.test(value)) isFound ||= isCopyMarkedPrivate(value);
      isFound ||= key === 'privacy_tier' && PRIVATE.test(String(value));
      return value;
    });
  } catch {
    // Words that only look like JSON.
  }
  return isFound;
}

/**
 * Refuses a mark that is new. One that was let in before may stay, so that the user can still change that note, take the
 * mark off, or delete it.
 */
export function refuseMark(next, before = []) {
  if (!next.some(isMarkedPrivate) || before.some(isMarkedPrivate)) return;
  throw new Refusal('privacy', 'This is marked private, so it can’t go in the research notes. Add it to Private.');
}

/** The same for a link, or a place in a note. */
export function keepMarkOut({ privacyTier }, next, before = {}) {
  if (privacyTier === 'tier1_private') return;
  const parts = ({ privacy_tier, properties_json, anchor_json }) => [{ privacy_tier }, properties_json, anchor_json];
  refuseMark(parts(next), parts(before));
}
