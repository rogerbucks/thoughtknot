// When a check stays and when it goes. Only the user checks; changing what a checked record says takes its check away,
// while moving it, or sending it back unchanged, leaves the check alone.
import { canonicalJson } from './core-repo-helpers.mjs';
import { TRUST_LABELS, ensureThreeLayerMeta, isPlainObject } from './schema.mjs';

const BOOKKEEPING = ['rev', 'control', 'trust_status', 'verifiedAt', 'verified_at'];
const POSITION = ['x', 'y', 'w', 'h'];
/** Copies of a row's own columns, which reading a record adds to it. The columns themselves are compared separately. */
const COLUMN_COPIES = ['role', 'default_layout', 'default_chrome', 'nesting_style', 'source_query', 'query_grammar'];
const NOT_CONTENT = [...POSITION, ...COLUMN_COPIES];

const isEmpty = (v) =>
  v === undefined ||
  v === null ||
  v === '' ||
  (Array.isArray(v) && v.length === 0) ||
  (isPlainObject(v) && Object.keys(v).length === 0);

const parse = (raw) => {
  try {
    const v = JSON.parse(raw || '{}');
    return isPlainObject(v) ? v : {};
  } catch {
    return {};
  }
};

/** Everything in `fields` but the named ones, as text to compare. An empty field counts as a missing one. */
const textWithout = (fields, ignored) =>
  canonicalJson(Object.fromEntries(Object.entries(fields).filter(([k, v]) => !ignored.includes(k) && !isEmpty(v))));

/** Whether two records say the same, whatever their version, time or check. */
function sameWords(a, b, ignored = []) {
  const label = (r) => (TRUST_LABELS.includes(r.status) ? ['status'] : []);
  const words = (r) => textWithout(r, [...BOOKKEEPING, ...label(r), ...ignored]);
  return words(a) === words(b);
}

/** Whether a stored column still says the same. A live list keeps its record inside its properties. */
function sameColumn(name, before, after) {
  if (before === after) return true;
  if (name === 'content_json') return sameWords(parse(before), parse(after), NOT_CONTENT);
  if (name !== 'properties_json') return false;
  const { _lens_meta: a, ...restA } = parse(before);
  const { _lens_meta: b, ...restB } = parse(after);
  return canonicalJson(restA) === canonicalJson(restB) && sameWords(a || {}, b || {}, NOT_CONTENT);
}

const isChecked = (record) => (record?.trust_status ?? record?.status) === 'official';

function withoutCheck(record) {
  const { verifiedAt: _a, verified_at: _b, ...rest } = record;
  return { ...rest, trust_status: 'not checked', ...(rest.status === 'official' ? { status: 'not checked' } : {}) };
}

/** Puts back the check that `before` holds, for an update that says the same and may not touch it. */
function withCheckOf(before, after) {
  const { trust_status: _t, verifiedAt: _a, verified_at: _b, ...rest } = after;
  const kept = Object.entries(before).filter(
    ([k]) =>
      ['trust_status', 'verifiedAt', 'verified_at'].includes(k) ||
      (k === 'status' && isChecked({ status: before.status })),
  );
  return { ...rest, ...Object.fromEntries(kept) };
}

/** Keeps the check, and its date, in every copy that an update carries. */
function keepCheck(existing, updates) {
  if ('verified_at' in updates && existing.trust_status === 'official') updates.verified_at = existing.verified_at;
  const content = parse(existing.content_json);
  if (updates.content_json !== undefined && isChecked(content)) {
    updates.content_json = canonicalJson(withCheckOf(content, parse(updates.content_json)));
  }
  const list = parse(existing.properties_json)._lens_meta;
  if (updates.properties_json !== undefined && isChecked(list)) {
    const props = parse(updates.properties_json);
    updates.properties_json = canonicalJson({ ...props, _lens_meta: withCheckOf(list, props._lens_meta || {}) });
  }
}

/** Whether an update leaves out a check that a stored copy holds. */
function unchecksCopy(existing, updates) {
  const gone = (before, after) => isChecked(before) && !isChecked(after);
  return (
    (updates.content_json !== undefined && gone(parse(existing.content_json), parse(updates.content_json))) ||
    (updates.properties_json !== undefined &&
      gone(parse(existing.properties_json)._lens_meta, parse(updates.properties_json)._lens_meta))
  );
}

/**
 * Takes the check off a row, and off the copy of it inside the stored record, when an update changes what it says.
 * Leaving the copy would show the change as checked, and let the next save put the check back.
 * Unchecking the copy unchecks the row too, unless `mayUncheck` is false, as it is for an assistant's raw request.
 */
export function applyOfficialDemotion(existing, updates, substantiveFields = null, mayUncheck = true) {
  if (updates.trust_status === 'official' && existing.trust_status !== 'official') return;
  const contentChecked = isChecked(parse(existing.content_json));
  const listChecked = isChecked(parse(existing.properties_json)._lens_meta);
  if (existing.trust_status !== 'official' && !contentChecked && !listChecked) return;
  const changed = Object.keys(updates).some((k) => {
    if (k === 'trust_status' || k === 'verified_at') return false;
    if (substantiveFields && !substantiveFields.has(k)) return false;
    return !sameColumn(k, existing[k], updates[k]);
  });
  if (!changed && !(mayUncheck && unchecksCopy(existing, updates))) {
    if ((updates.trust_status ?? 'official') === 'official') keepCheck(existing, updates);
    return;
  }
  updates.trust_status = 'not checked';
  updates.verified_at = null;
  const content = parse(updates.content_json ?? existing.content_json);
  if (isChecked(content)) updates.content_json = canonicalJson(withoutCheck(content));
  const props = parse(updates.properties_json ?? existing.properties_json);
  if (isChecked(props._lens_meta)) {
    updates.properties_json = canonicalJson({ ...props, _lens_meta: withoutCheck(props._lens_meta) });
  }
}

/**
 * True when an assistant's `next`, which checkRecordSave has been over, says just what a checked record already says.
 * `source` is always the assistant's own name. `added` names fields that the reader put on the stored record.
 */
export function repeatsCheckedRecord(stored, next, zone, added = []) {
  if (!isChecked(stored)) return false;
  return sameWords(ensureThreeLayerMeta(stored, { zone }), next, ['source', ...added]);
}

/** The same question for a container row, whose columns hold part of what it says. */
export function repeatsCheckedContainer(existing, { prevContent, prevProps, content, props, fallbackLayout }) {
  if (existing?.trust_status !== 'official') return false;
  const before = {
    kind: content.kind,
    ...prevContent,
    role: existing.role,
    title: existing.title,
    name: existing.title,
    topic: existing.topic,
    default_layout: existing.default_layout ?? fallbackLayout,
    default_chrome: existing.default_chrome,
    nesting_style: existing.nesting_style,
  };
  return (
    sameWords(before, content, ['source']) && textWithout(prevProps, ['source']) === textWithout(props, ['source'])
  );
}
