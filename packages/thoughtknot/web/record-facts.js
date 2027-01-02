// What a record says of itself, such as how bad a risk is, as fields (#3930). A list, a board or a matrix of records can
// then be sorted, grouped, filtered and filled in by them, like any other field. Each stays in the record itself, and not
// among the fields of the user. The server reads them with this too, so a value is never right on one and wrong on the other.

import { isEmptyValue, readValue, storedNumber } from './field-values.js';
import { choiceName, fieldName } from './known-names.js';
import { fieldForItem } from './money-groups.js';
import { KINDS_IN_ORDER, titleOfKind } from './record-kinds.js';

const WORK = ['open', 'in_progress', 'active', 'blocked', 'watching', 'mitigating', 'done', 'closed'];
const LEVELS = ['low', 'medium', 'high'];
const BAD = [...LEVELS, 'critical'];
const CURR = ['AUD', 'GBP', 'USD', 'EUR'];

/** The facts that records of each kind have, by their names there. An array is a choice, with what can be chosen. */
const WORKED = { status: WORK, owner: 'text', summary: 'text' };
export const FACTS_OF = Object.freeze({
  goals: {
    ...WORKED,
    ...{ progress: 'percent', hill_pos: 'percent', priority: BAD, impact: LEVELS, effort: LEVELS, target_date: 'date' },
  },
  strategic_goals: { ...WORKED, horizon: 'text', area: 'text', why: 'text' },
  outcomes: { ...WORKED, metric: 'text', target: 'text', horizon: 'text' },
  objectives: {
    ...{ status: ['waiting', 'ready', 'promoted', 'paused', 'archived'], owner: 'text', summary: 'text' },
    ...{ horizon: 'text', target_date: 'date' },
  },
  outcome_specs: {
    kind: ['required', 'desired'],
    ...WORKED,
    ...{ metric: 'text', baseline: 'text', current: 'text', threshold: 'text', target: 'text', flex_lever: 'text' },
    why: 'text',
  },
  now: { ...WORKED, due: 'date', priority: BAD, impact: LEVELS, effort: LEVELS, why: 'text' },
  plans: { ...WORKED, target_date: 'date' },
  schedule: { ...WORKED, start_date: 'date', target_date: 'date', phase: 'text', progress: 'percent' },
  recurring_items: {
    ...WORKED,
    ...{ cadence: ['daily', 'weekly', 'fortnightly', 'monthly', 'quarterly', 'annual'], due: 'date' },
  },
  decisions: {
    ...{ status: ['proposed', 'accepted', 'superseded', 'rejected'], decided_at: 'date', owner: 'text', why: 'text' },
  },
  questions: { priority: BAD, status: ['open', 'answered', 'deferred', 'archived'], answer: 'text' },
  risks: {
    ...{ severity: BAD, likelihood: LEVELS, status: ['open', 'watching', 'mitigating', 'closed'] },
    ...{ owner: 'text', mitigation: 'text', impact: 'text' },
  },
  issues: {
    summary: 'text',
    ...{ severity: BAD, status: ['open', 'in_progress', 'blocked', 'resolved', 'closed'] },
    ...{ owner: 'text', mitigation: 'text' },
  },
  situations: { severity: BAD, ...WORKED, impact: 'text' },
  people: { role: 'text', owner: 'text', summary: 'text' },
  glossary: { category: 'text', definition: 'text' },
  sources: { ref_type: 'text', issuer: 'text', doc_date: 'date' },
  feeds: { channel: 'text', status: ['open', 'resolved', 'dismissed'], summary: 'text' },
  spend_ongoing: {
    vendor: 'text',
    monthly: 'money',
    cadence: ['weekly', 'fortnightly', 'monthly', 'quarterly', 'semi-annual', 'annual'],
    currency: CURR,
    start_month: 'date',
    end_month: 'date',
    inflow: 'yesno',
    category: 'text',
    status: WORK,
    owner: 'text',
    note: 'text',
  },
  spend_one_off: {
    vendor: 'text',
    amount: 'money',
    currency: CURR,
    due: 'date',
    category: 'text',
    status: WORK,
    note: 'text',
  },
  assets: {
    category: 'text',
    owner: 'text',
    value: 'money',
    debt: 'money',
    liquid: 'yesno',
    currency: CURR,
    status: ['active', 'planned', 'retired', 'archived'],
    summary: 'text',
  },
  contracts: {
    vendor: 'text',
    counterparty: 'text',
    start_date: 'date',
    end_date: 'date',
    renewal_date: 'date',
    cost: 'money',
    monthly_fixed_min: 'money',
    monthly_fixed_max: 'money',
    currency: CURR,
    status: ['active', 'renewing', 'expired', 'terminated', 'draft'],
    auto_renew: 'yesno',
    summary: 'text',
  },
});

/* eslint-disable thoughtknot/words-in-a-list -- fieldName() changes them when they are drawn */
const LABELS = {
  status: 'Status',
  severity: 'Severity',
  likelihood: 'Likelihood',
  priority: 'Priority',
  impact: 'Impact',
  effort: 'Effort',
  owner: 'Owner',
  role: 'Role',
  progress: 'Progress',
  hill_pos: 'Hill Position',
  due: 'Due Date',
  start_date: 'Start Date',
  target_date: 'Target Date',
  decided_at: 'Decided Date',
  doc_date: 'Document Date',
  horizon: 'Horizon',
  area: 'Area',
  phase: 'Phase',
  cadence: 'Cadence',
  metric: 'Metric',
  baseline: 'Baseline',
  current: 'Now',
  threshold: 'Has to Be',
  flex_lever: 'What Can Give',
  need: 'Must or Wish',
  score: 'Score',
  when: 'Due or Target Date',
  target: 'Target',
  category: 'Category',
  channel: 'Channel',
  issuer: 'Issuer',
  ref_type: 'Ref Type',
  why: 'Why',
  mitigation: 'Mitigation',
  answer: 'Answer',
  definition: 'Definition',
  summary: 'Summary',
  kind: 'Kind',
  vendor: 'Vendor',
  monthly: 'Monthly',
  currency: 'Currency',
  start_month: 'Start Month',
  end_month: 'End Month',
  inflow: 'Income / Inflow',
  note: 'Notes',
  amount: 'Amount',
  value: 'Value',
  debt: 'Debt / Residual',
  liquid: 'Liquid Cash',
  counterparty: 'Counterparty',
  end_date: 'End Date',
  renewal_date: 'Renewal Date',
  cost: 'Annual Cost',
  monthly_fixed_min: 'Monthly Fixed Min',
  monthly_fixed_max: 'Monthly Fixed Max',
  auto_renew: 'Auto-Renew',
};
/* eslint-enable thoughtknot/words-in-a-list */

const FACT = '*fact:';
/** Which kind of record it is. It is read from where the record is kept, and never changed here. */
const KIND = `${FACT}kind`;
/** How far a record is. It is worked out in record-scores.js, and never typed. */
export const SCORE = `${FACT}score`;
/**
 * The one day that a record has to be ready by. Work has a due date and a goal a target date, so a list of both can be sorted by
 * this, and a calendar can show both. It is kept as the date that the record has, and is no fact of its own.
 */
export const WHEN = `${FACT}when`;
/** The kinds that have a score. */
export const SCORED = Object.freeze(['strategic_goals', 'outcomes', 'outcome_specs', 'goals']);
/** Whether a field, or the id of one, is a fact of records. The user has not made it, so it has no name or kind to change. */
export const isFact = (field) => String(field?.id ?? field ?? '').startsWith(FACT);
/** The fields that the user made. */
export const ownFields = (fields) => (fields ?? []).filter((field) => !isFact(field));

/** A goal has an impact to choose, and a risk has one in words. Those are two fields. */
const isOther = (key, how) => key === 'impact' && how === 'text';
/** A target keeps under `kind` whether it is a must. That is not what kind of record it is. */
const NEED = 'kind';
const idOf = (key, how) => `${FACT}${key}${key === NEED ? '.need' : isOther(key, how) ? '.text' : ''}`;
const keyOf = (id) => id.slice(FACT.length).replace(/\.(?:text|need)$/, '');

export const objectOf = (raw) => {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
};

/** The kind of a record whose facts can be shown and changed, or null. */
export function kindWithFacts(node) {
  if (!node || node.role !== 'element') return null;
  const kind = objectOf(node.properties_json)._legacy_collection;
  return typeof kind === 'string' && Object.hasOwn(FACTS_OF, kind) ? kind : null;
}

/** What a record says. A source that was captured keeps what was found in it one level down, and what is set here comes first. */
export const factsOfRecord = (content) => ({ ...objectOf(objectOf(content.properties).reference), ...content });

const isWords = (value) => Array.isArray(value) && value.every((one) => ['string', 'number'].includes(typeof one));
/** A fact that is kept as a list, such as two owners, shows as words with commas. Null for what a cell can't show. */
const shownFact = (value) => (isWords(value) ? value.join(', ') : typeof value === 'object' ? null : value);
const asList = (words) =>
  words
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean);

const read = new WeakMap();
/** The facts of a record, each under the id of its field. Nothing for a note. */
export function factsIn(node) {
  const kind = kindWithFacts(node);
  if (!kind) return null;
  if (read.has(node)) return read.get(node);
  const record = factsOfRecord(objectOf(node.content_json));
  const facts = Object.fromEntries([
    [KIND, kind],
    ...Object.entries(FACTS_OF[kind]).flatMap(([key, how]) =>
      Object.hasOwn(record, key) && !isEmptyValue(shownFact(record[key]))
        ? [[idOf(key, how), shownFact(record[key])]]
        : [],
    ),
  ]);
  const own = facts[`${FACT}${dateOf(kind)}`];
  if (own !== undefined) facts[WHEN] = own;
  read.set(node, facts);
  return facts;
}

const dateOf = (kind) => ['due', 'target_date'].find((key) => FACTS_OF[kind]?.[key] === 'date') ?? null;
/** What a field of records is called in a record of this kind, as its name there. Null where such a record has none. */
function keyIn(kind, id) {
  if (!kind || !isFact(id)) return null;
  const key = id === WHEN ? dateOf(kind) : keyOf(id);
  const how = key && Object.hasOwn(FACTS_OF[kind], key) ? FACTS_OF[kind][key] : null;
  return how && (id === WHEN || idOf(key, how) === id) ? key : null;
}
/** Whether an item can have a value in this field. A field of the user can be put on any note, and a fact only on its own kinds. */
export const canKeep = (node, field) =>
  !isFact(field) || keyIn(kindWithFacts(node), String(field?.id ?? field)) !== null;

const asField = (field, choices) => ({ ...field, choices, settings: field.settings ?? {}, isFact: true, rev: 0 });

const whenField = () => ({ ...asField({ id: WHEN, key: WHEN, name: fieldName(LABELS.when), kind: 'date' }, []), isBoth: true }); // prettier-ignore

/** The fields for the facts of these kinds. What a record says that is no usual choice, such as an older word, is one too. */
export function factFields(kinds, nodes = []) {
  const fields = new Map();
  for (const kind of kinds) {
    for (const [key, how] of Object.entries(FACTS_OF[kind] ?? {})) {
      const id = idOf(key, how);
      const isPick = Array.isArray(how);
      const had = fields.get(id);
      const values = [...new Set([...(had?.values ?? []), ...(isPick ? how : [])])];
      const settings = { ...had?.settings, ...(how === 'money' ? { currencyFromItem: true } : {}) };
      fields.set(id, {
        id,
        key: id,
        name: fieldName(id === `${FACT}kind.need` ? LABELS.need : LABELS[key]),
        kind: isPick ? 'choice' : how,
        values,
        settings,
      });
    }
  }
  for (const node of nodes) {
    for (const [id, value] of Object.entries(factsIn(node) ?? {})) {
      const field = fields.get(id);
      const isNew = field?.kind === 'choice' && typeof value === 'string' && !field.values.includes(value);
      if (isNew) field.values.push(value);
    }
  }
  const all = [...fields.values()].map(({ values, ...field }) =>
    asField(
      field,
      values.map((value) => ({ id: value, name: String(choiceName(value)) })),
    ),
  );
  // In a list with both, and not beside the only date that there is.
  if (new Set(kinds.map(dateOf).filter(Boolean)).size > 1) all.push(whenField());
  if (kinds.some((kind) => SCORED.includes(kind)))
    all.unshift({
      ...asField({ id: SCORE, key: SCORE, name: fieldName(LABELS.score), kind: 'percent' }, []),
      isFixed: true,
    });
  if (kinds.length < 2) return all;
  const choices = KINDS_IN_ORDER.filter((kind) => kinds.includes(kind)).map((id) => ({ id, name: titleOfKind(id) }));
  return [{ ...asField({ id: KIND, key: KIND, name: fieldName(LABELS.kind), kind: 'choice' }, choices), isFixed: true }, ...all]; // prettier-ignore
}

/**
 * A field by its id. Those for facts are only in the list while a list of records is open, and what waits to be saved is saved
 * from anywhere. So they are also found for a record, or for the kinds of one that is not stored yet.
 */
export function fieldWith({ fields }, id, { node = null, kinds = [kindWithFacts(node)].filter(Boolean) } = {}) {
  const here = (fields ?? []).find((field) => field.id === id);
  if (here || !isFact(id) || kinds.length === 0) return here;
  if (id === WHEN) return whenField();
  return factFields(kinds, node ? [node] : []).find((field) => field.id === id);
}

/** What to keep in a record for a fact that was set, as `[name, value]`. Null where a record of this kind has none such. */
export function factToKeep(node, id, raw) {
  const kind = kindWithFacts(node);
  const key = keyIn(kind, id);
  if (!key) return null;
  const own = idOf(key, FACTS_OF[kind][key]);
  const field = factFields([kind], [node]).find((one) => one.id === own);
  const { fits, empty, value } = readValue(fieldForItem(field, node), raw);
  if (!fits) return { key, field, value, isWrong: true };
  const was = factsOfRecord(objectOf(node.content_json))[key];
  // What is kept in a form that no cell shows would be lost without a word.
  if (was && shownFact(was) === null) return { key, field, value, isWrong: true };
  if (empty) return { key, field, value: null };
  if (Array.isArray(was) && typeof value === 'string') return { key, field, value: asList(value) };
  return { key, field, value: field.kind === 'percent' || field.kind === 'money' ? storedNumber(value) : value };
}

/** What a record says that it belongs to or needs, as names that a record keeps the id of another one under. */
const PART_OF = ['strategic_goal_id', 'outcome_id', 'outcome_ids', 'goal_id', 'goal_ids', 'parent_id', 'feeds_into'];
const NEEDS = ['depends_on', 'needs'];
const idsIn = (value) =>
  (Array.isArray(value) ? value : [value])
    .filter((one) => typeof one === 'string' && one.trim())
    .map((one) => one.trim());

/** People by their names in small letters, because an owner is written as a name. Two with one name could be either of them. */
function peopleByName(records) {
  const people = new Map();
  for (const node of records.filter((one) => kindWithFacts(one) === 'people')) {
    const name = String(node.title ?? '')
      .trim()
      .toLowerCase();
    if (name) people.set(name, people.has(name) ? null : node.id);
  }
  return people;
}

const linked = new WeakMap();
/**
 * The links that records have in themselves, such as the outcome that a goal is for. They read like any other link between two
 * items, and are changed in the record. One that names a record that is not here is left out.
 */
export function recordLinks({ nodes }) {
  if (!nodes) return [];
  if (linked.has(nodes)) return linked.get(nodes);
  const records = nodes.filter((node) => !node.deleted_at && kindWithFacts(node));
  const byId = new Map();
  for (const node of records) {
    const { _legacy_id: old } = objectOf(node.properties_json);
    for (const id of [old, node.id]) if (id) byId.set(id, node.id);
  }
  const people = peopleByName(records);
  const edge = (from, to, kind) =>
    from && to && from !== to
      ? [{ id: `*record:${from}|${to}`, from_id: from, to_id: to, kind, trust_status: 'not checked', _virtual: true }]
      : [];
  const links = records.flatMap((node) => {
    const record = objectOf(node.content_json);
    return [
      ...PART_OF.flatMap((key) => idsIn(record[key])).flatMap((id) => edge(node.id, byId.get(id), 'part_of')),
      ...idsIn(record.owner).flatMap((name) =>
        edge(node.id, people.get(name.toLowerCase()) ?? byId.get(name), 'owned_by'),
      ),
      ...NEEDS.flatMap((key) => idsIn(record[key])).flatMap((id) => edge(byId.get(id), node.id, 'needed_by')),
    ];
  });
  linked.set(nodes, links);
  return links;
}
