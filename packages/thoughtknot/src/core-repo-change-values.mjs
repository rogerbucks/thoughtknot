// The two versions that a row of the log has of something, and the values in them that differ (#3457, #3509).
import { canonicalJson } from './core-repo-helpers.mjs';
import { isPlainObject } from './schema.mjs';
import { FORMULAS } from '../web/field-cells.js';

/** What the app keeps for itself. Nobody reads it, so it is no part of a review. */
const APPS_OWN =
  /^(?:rev|id|role|topic|topics|kind|collection|source|control|trust_status|status_at|verifiedAt|verified_at|updated_at|updatedAt|created_at|createdAt|created_by_kind|scope_profile|external_client_id|_.*)$/;

export const parse = (raw) => {
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return raw;
  }
};
const same = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** A value as someone would read it. */
export function asWords(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(asWords).filter(Boolean).join('\n');
  if (!isPlainObject(value)) return String(value);
  const words = value.text ?? value.caption ?? value.title ?? value.name;
  if (typeof words === 'string' && words) return words;
  const shown = Object.entries(value).filter(([key]) => !APPS_OWN.test(key));
  return shown.map(([key, one]) => `${key.replaceAll('_', ' ')}: ${asWords(one)}`).join(', ');
}

/** Each value that differs between two versions of a field, by its name. */
export function leaves(was, now, path, out) {
  if (same(was, now)) return;
  if ([was, now].some(isPlainObject) && [was, now].every((one) => one === undefined || isPlainObject(one))) {
    for (const key of new Set([...Object.keys(was ?? {}), ...Object.keys(now ?? {})])) {
      if (key === FORMULAS) leaves(was?.[key], now?.[key], [...path, 'formula'], out);
      // The record of a note names itself, which its title says already.
      else if (!APPS_OWN.test(key)) leaves(was?.[key], now?.[key], [...path, key], out);
    }
    return;
  }
  out.push({ path, was, now });
}

/** The two versions that one row of the log has of the fields it changed. */
export function twoVersions(row) {
  const diff = JSON.parse(row.diff_json);
  if (!Array.isArray(diff)) return row.op === 'insert' ? [{}, diff] : null;
  if (!diff[0]?.path || diff[0].path === '/') return [diff[0]?.before ?? {}, diff[0]?.after ?? {}];
  const of = (which) => Object.fromEntries(diff.map((one) => [one.path.slice(1), one[which]]));
  return [of('before'), of('after')];
}
