// When a check stays and when it goes. Only the user checks; changing what a checked record says takes its check away,
// while moving it, or sending it back unchanged, leaves the check alone.
import { canonicalJson } from './core-repo-helpers.mjs';
import { TRUST_LABELS, ensureThreeLayerMeta, isPlainObject } from './schema.mjs';

const BOOKKEEPING = ['rev', 'control', 'trust_status', 'verifiedAt', 'verified_at'];
const POSITION = ['x', 'y', 'w', 'h'];
/** Copies of a row's own columns, which reading a record adds to it. The columns themselves are compared separately. */
const COLUMN_COPIES = ['role', 'default_layout', 'default_chrome', 'nesting_style', 'source_query', 'query_grammar'];
/** What the user makes of a note in research. Only they can write it, and it changes none of the words that they checked. */
const ABOUT = ['research', 'research_suggested'];
const NOT_CONTENT = [...POSITION, ...COLUMN_COPIES, ...ABOUT];
/** What changes without taking a check away. So none of it counts as words that a checked note says. */
export const NOT_WORDS = Object.freeze([...NOT_CONTENT, ...BOOKKEEPING]);

const isEmpty = (v) =>
  v === undefined ||
  v === null ||
  v === '' ||
  (Array.isArray(v) && v.length === 0) ||
  (isPlainObject(v) && Object.keys(v).length === 0);

const parse = (raw, other = {}) => {
  try {
    const v = JSON.parse(raw || '{}');
    return isPlainObject(v) ? v : other;
  } catch {
    return other;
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

/** The same, for a record and one that was read from its row, which has copies of the row's columns. */
export const saysTheSame = (record, read) => sameWords(record, read, COLUMN_COPIES);

/** Whether a stored column still says the same. A live list keeps its record inside its properties. */
export function sameColumn(name, before, after) {
  if (before === after) return true;
  if (name === 'content_json') return sameWords(parse(before), parse(after), NOT_CONTENT);
  if (name !== 'properties_json') return false;
  const { _lens_meta: a, ...restA } = parse(before);
  const { _lens_meta: b, ...restB } = parse(after);
  return canonicalJson(restA) === canonicalJson(restB) && sameWords(a || {}, b || {}, NOT_CONTENT);
}

/** Whether a trust label reads as checked, whatever its case or type. */
export const saysChecked = (value) => /^\s*official\s*$/i.test(String(value ?? ''));

/** The labels anyone may give a record. Any other text in a trust label is not one, however it looks on screen. */
const isOpenLabel = (value) => TRUST_LABELS.includes(value) && value !== 'official';

function withoutDates(record) {
  const { verifiedAt: _a, verified_at: _b, ...rest } = record;
  return rest;
}

/**
 * The row's own columns say whether a record is checked, and when. This gives a record that agrees with them, whatever
 * the copy of the check inside it claims.
 */
export function agreeWithRow(record, row, isAllowed = isOpenLabel) {
  if (row.trust_status === undefined) return record;
  const { trust_status: trust, status } = record;
  if (row.trust_status === 'official') {
    const label = status !== undefined && (status === trust || status === 'not checked');
    return {
      ...record,
      trust_status: 'official',
      ...(label ? { status: 'official' } : {}),
      ...(row.verified_at ? { verifiedAt: row.verified_at } : {}),
    };
  }
  // A status can also be the record's own word, such as "active". It is a trust label only when it reads as one.
  const isLabel = TRUST_LABELS.includes(status) || (typeof status !== 'string' && saysChecked(status));
  const badTrust = (trust ?? null) !== null && !isAllowed(trust);
  const badStatus = (isLabel && !isAllowed(status)) || (badTrust && String(status) === String(trust));
  const out = badTrust || badStatus ? withoutDates(record) : { ...record };
  if (badTrust) out.trust_status = row.trust_status;
  if (badStatus) out.status = row.trust_status;
  // Without a trust label, a screen would show the status in its place.
  else if ((trust ?? null) === null && (status ?? null) !== null && !isLabel) out.trust_status = row.trust_status;
  return out;
}

/**
 * Makes what an assistant writes agree with the row it lands in, whose trust columns only the user can set. A label
 * that the user gave the stored copy may stay. A copy that says nothing about a check is left that way.
 */
export function agreeWithRowOnWrite(fields, row, existing = {}) {
  const tidy = (record, stored) => {
    if (row.trust_status === 'official') {
      const claims = BOOKKEEPING.slice(2).some((k) => k in record) || TRUST_LABELS.includes(record.status);
      return claims ? agreeWithRow(record, row) : record;
    }
    const known = [row.trust_status, stored?.trust_status, stored?.status];
    return withoutDates(agreeWithRow(record, row, (label) => isOpenLabel(label) && known.includes(label)));
  };
  if (row.trust_status !== 'official' && 'verified_at' in fields) fields.verified_at = null;
  // Anything but an object is left as sent, for the usual checks to accept or refuse.
  const content = fields.content_json ? parse(fields.content_json, null) : null;
  if (content) fields.content_json = canonicalJson(tidy(content, parse(existing.content_json)));
  const props = parse(fields.properties_json);
  if (isPlainObject(props._lens_meta)) {
    const stored = parse(existing.properties_json)._lens_meta;
    fields.properties_json = canonicalJson({ ...props, _lens_meta: tidy(props._lens_meta, stored) });
  }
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
 * `isSame` tells whether a column still says what was checked.
 */
export function applyOfficialDemotion(
  existing,
  updates,
  substantiveFields = null,
  mayUncheck = true,
  isSame = sameColumn,
) {
  if (updates.trust_status === 'official' && existing.trust_status !== 'official') return;
  const contentChecked = isChecked(parse(existing.content_json));
  const listChecked = isChecked(parse(existing.properties_json)._lens_meta);
  if (existing.trust_status !== 'official' && !contentChecked && !listChecked) return;
  const changed = Object.keys(updates).some((k) => {
    if (k === 'trust_status' || k === 'verified_at') return false;
    if (substantiveFields && !substantiveFields.has(k)) return false;
    return !isSame(k, existing[k], updates[k]);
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

/**
 * The name of a record can be changed in Notes too (#3930), which changes its row. The record says the same. Only for what a
 * row is named after: the word of a glossary entry is not, so its row can have an older one or only the id.
 */
export function named(content, { title }) {
  const [key, other] = ['title', 'name'].filter((one) => typeof content[one] === 'string' && content[one]);
  // With two of them, which one the row was named after is not known.
  return key && !other && title && title !== content[key] ? { ...content, [key]: title } : content;
}
