// Records that are no notes, such as plans, risks, goals and bills, in the Notes screen (#3931). A topic lists its notes,
// and has one more row, "Other records", with a closed group for each kind. Nothing is stored for these rows.

import { mk } from './note-screen-menus.js';
import { isItem, safeObj } from './note-screen-used.js';
import { choiceName, fieldName, kindName } from './known-names.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('otherRecords', {
  title: 'Other records',
  open: { one: '{count} other record', other: '{count} other records' },
  openHint: 'Shows what else is in {name}, such as plans, goals, risks and money',
  onlyThese: 'There are no notes here yet, but there are other records.',
  facts: 'What this record says',
  yes: 'Yes',
  no: 'No',
});

const ROW = '*others:';
/** Whether it is one of these rows, and no note. */
export const isOthers = (id) => String(id ?? '').startsWith(ROW);
export const othersOf = (areaId) => `${ROW}${areaId}`;
const placeOf = (id) => `virtual-root-${id}`;

/* eslint-disable thoughtknot/words-in-a-list -- kindName() changes them when they are drawn */
/** The names of the kinds as the record types have them. A kind that is not here is listed under its own name. */
const KINDS = new Map([
  ['goals', 'Goals'],
  ['strategic_goals', 'Strategy'],
  ['outcomes', 'Outcomes'],
  ['outcome_specs', 'Outcome Specs'],
  ['now', 'Now'],
  ['plans', 'Plans'],
  ['schedule', 'Schedule'],
  ['recurring_items', 'Recurring'],
  ['decisions', 'Decisions'],
  ['questions', 'Questions'],
  ['risks', 'Risks'],
  ['issues', 'Issues'],
  ['situations', 'Situations'],
  ['spend_ongoing', 'Spend'],
  ['spend_one_off', 'One-Off Spend'],
  ['contracts', 'Contracts'],
  ['assets', 'Assets'],
  ['people', 'People'],
  ['glossary', 'Glossary'],
  ['sources', 'References'],
  ['feeds', 'Signals'],
  ['reviews', 'Reviews'],
  ['files', 'Files'],
  ['entities', 'Entities'],
]);
/* eslint-enable thoughtknot/words-in-a-list */
/**
 * Lists that are no records of their own: notes and topics, which are listed already, what belongs to another record, and
 * what the app keeps for itself.
 */
const NOT_LISTED = new Set([
  'items',
  'topics',
  'containers',
  'pages',
  'sections',
  'missions',
  'relations',
  'placements',
  'comments',
  'highlights',
  'boardels',
  'layout',
  'layouts',
  'livelists',
  'page_presets',
  'templates',
  'copies',
  'captures',
  'outputs',
  'feedback',
  'provenance',
  'journal',
  'watchers',
  'recipes',
  'proposals',
]);

/** Where a record that is no note is kept: its list and its id there, or null. */
export function recordAt(node) {
  const kind = recordKind(node);
  return kind && { collection: kind, id: safeObj(node.properties_json)._legacy_id ?? node.id };
}

/** The list that a record that is no note is kept in, or null. */
export function recordKind(node) {
  if (!isItem(node) || node.role !== 'element') return null;
  const kind = safeObj(node.properties_json)._legacy_collection;
  return kind && !NOT_LISTED.has(kind) ? kind : null;
}

const ORDER = [...KINDS.keys()];
const titleOfKind = (kind) => (KINDS.has(kind) ? kindName(KINDS.get(kind)) : kind.replaceAll('_', ' '));
const rank = (kind) => (ORDER.indexOf(kind) + 1 || ORDER.length + 1) - 1;

/** Adds the rows for `records` of a topic to the maps, and returns the one that holds them all, or null. */
export function addOthers({ nodes, placements }, areaId, records) {
  const byKind = new Map();
  for (const node of records) {
    const kind = recordKind(node);
    if (kind) byKind.set(kind, [...(byKind.get(kind) ?? []), node]);
  }
  if (byKind.size === 0) return null;
  const base = { role: 'container', kind: 'other_records', default_layout: 'fold', _virtual: true };
  const top = { ...base, id: othersOf(areaId), title: say('title') };
  const put = (holder, children) => {
    nodes.set(holder.id, holder);
    placements.set(
      holder.id,
      children.map((child, i) => ({
        ...{ id: placeOf(child.id), parent_id: holder.id, child_id: child.id, order_idx: i },
        ...{ col_span: 1, row_span: 1, rev: 0, _virtual: true },
      })),
    );
    return holder;
  };
  const kinds = [...byKind].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
  return put(
    top,
    kinds.map(([kind, list]) => put({ ...base, id: `${top.id}|${kind}`, title: titleOfKind(kind) }, list)),
  );
}

/** The topic that one of these rows is about, or null. */
export const areaOfOthers = (id) => (isOthers(id) ? id.slice(ROW.length).split('|')[0] : null);

/** The way from a topic to its other records, for the path above the note. The topic itself does not draw them. */
export const wayToOthers = (nodesById) =>
  [...nodesById.keys()]
    .filter((id) => isOthers(id) && id === othersOf(areaOfOthers(id)))
    .map((id) => ({ parent_id: areaOfOthers(id), child_id: id }));

/** How many other records a topic has, by the maps that the screen is drawn from. */
export function countOthers(placementsByParent, areaId) {
  const kinds = placementsByParent?.get(othersOf(areaId)) ?? [];
  return kinds.reduce((sum, { child_id: kind }) => sum + (placementsByParent.get(kind)?.length ?? 0), 0);
}

/** What the button of a topic needs to open its other records, or null where there are none. */
export function othersButton(ctx, node, count) {
  if (!count) return null;
  const label = say('openHint', { name: node.title });
  return { key: 'others', label, text: say('open', { count }), run: () => ctx.openNote(othersOf(node.id)) };
}
/** What an empty topic says when it has other records, or null. */
export const onlyOthers = (count) => (count ? say('onlyThese') : null);
/** The name of one of these rows, by its id. */
export const othersTitle = (id) => {
  const [, kind] = String(id).slice(ROW.length).split('|');
  return kind ? titleOfKind(kind) : say('title');
};

/* eslint-disable thoughtknot/words-in-a-list -- fieldName() changes them when they are drawn */
/** What a record says beside its name and words. Only these are shown, so nothing that the app keeps for itself is. */
const FACTS = Object.entries({
  status: 'Status',
  severity: 'Severity',
  likelihood: 'Likelihood',
  priority: 'Priority',
  impact: 'Impact',
  effort: 'Effort',
  owner: 'Owner',
  role: 'Role',
  vendor: 'Vendor',
  counterparty: 'Counterparty',
  category: 'Category',
  monthly: 'Monthly',
  amount: 'Amount',
  cost: 'Annual Cost',
  value: 'Value',
  debt: 'Debt / Residual',
  cadence: 'Cadence',
  inflow: 'Income / Inflow',
  auto_renew: 'Auto-Renew',
  due: 'Due Date',
  start_date: 'Start Date',
  target_date: 'Target Date',
  end_date: 'End Date',
  renewal_date: 'Renewal Date',
  start_month: 'Start Month',
  end_month: 'End Month',
  decided_at: 'Decided Date',
  doc_date: 'Document Date',
  horizon: 'Horizon',
  area: 'Area',
  phase: 'Phase',
  progress: 'Progress',
  metric: 'Metric',
  baseline: 'Baseline',
  target: 'Target',
  issuer: 'Issuer',
  channel: 'Channel',
  answer: 'Answer',
  definition: 'Definition',
  why: 'Why',
  mitigation: 'Mitigation',
});
/* eslint-enable thoughtknot/words-in-a-list */
const MONEY = new Set(['monthly', 'amount', 'cost', 'value', 'debt']);

function factText(key, value, record) {
  if (typeof value === 'boolean') return say(value ? 'yes' : 'no');
  if (typeof value === 'number') {
    if (MONEY.has(key) && record.currency) return region().money(value, record.currency);
    return key === 'progress' ? region().percentOf100(value) : region().number(value);
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  return /^\d{4}-\d\d-\d\d$/.test(value) ? region().day(value) : choiceName(value);
}

/** The facts of a record that is no note, such as how bad a risk is, or null. They are read here, and changed on `/app`. */
export function renderFacts(doc, node) {
  if (!recordKind(node)) return null;
  const record = safeObj(node.content_json);
  const list = mk(doc, 'dl', 'tk-facts');
  list.setAttribute('aria-label', say('facts'));
  for (const [key, label] of FACTS) {
    const text = factText(key, record[key], record);
    if (text === null) continue;
    const row = mk(doc, 'div', 'tk-fact');
    row.append(mk(doc, 'dt', '', fieldName(label)), mk(doc, 'dd', '', text));
    list.append(row);
  }
  return list.children.length > 0 ? list : null;
}

/** The other records of a topic as a place to go back to. They are no note, so they are not among the notes. */
export const othersPlace = (id) => (isOthers(id) ? { id, title: othersTitle(id) } : null);
