// Which kind of work each tool and each type of record is (#3584, docs/design/ai-levels.md). `mayDo` in ai-levels.mjs says
// whether an AI may do it. A tool, a type or a route that isn't listed here has no kind, and is refused.

const words = (text) => text.split(' ');
const has = (table, name) => typeof name === 'string' && Object.hasOwn(table, name);

/** The kind of work that reading a type of record is. A new type needs a line here, or no AI can use it. */
export const TYPES_BY_JOB = Object.freeze({
  finance: Object.freeze(words('spend_ongoing spend_one_off assets contracts')),
  research: Object.freeze(
    words(
      'topics items relations questions plans sources reviews boardels layout pages containers comments outputs decisions ' +
        'feedback feeds provenance placements sections livelists recipes layouts templates captures highlights copies ' +
        'missions now outcomes objectives strategic_goals outcome_specs recurring_items schedule people glossary risks issues ' +
        'situations page_presets files journal goals entities',
    ),
  ),
});

/** Answers that are worked out from finance records, by their name in `thoughtknot_get_derived`. */
export const FINANCE_SUMS = Object.freeze(['spend_plan', 'spend_12m', 'assets', 'contracts', 'proof_registry']);
/** The other ones. They can still have a finance record in them. */
export const OTHER_SUMS = Object.freeze(
  words(
    'strategic_outcomes objectives objectives_rollup strategic_goals outcome_specs outcome_specs_summary workstreams recurring_items lenses schedule ' +
      'situations people connection_atlas',
  ),
);

/** 'finance' or 'research', or null for a type that isn't known. */
export function jobOfType(type) {
  return Object.keys(TYPES_BY_JOB).find((job) => TYPES_BY_JOB[job].includes(type)) ?? null;
}

const FINANCE_NAME = new RegExp(`\\b(?:${TYPES_BY_JOB.finance.join('|')})\\b`, 'i');
/** A question can come as JSON in a string, and there a letter can be written as a code. */
const plain = (sent) => {
  try {
    return typeof sent === 'string' ? JSON.parse(sent) : sent;
  } catch {
    return sent;
  }
};
const LIVE_FINANCE = new RegExp(`\\*live:[^"'\\s]*\\b(?:${TYPES_BY_JOB.finance.join('|')})\\b`, 'i');
const CALC_FINANCE = /\*calc:[^\s"']*/i;
/** Where a request says a type, and a query that is one text, such as `kind:contracts`. */
const TYPE_KEY = /(?:^|[._])(?:kinds?|types?|collections?|mission_store)$/i;
const LIVE_KEY = /(?:^|[._])(?:from|deltas_json|deltas|filter|query)$/i;
const IN_QUERY = new RegExp(
  `\\b(?:kinds?|types?|collections?)\\b["'\\s]*(?:[:=~]|\\bin\\b)[^:=]*${FINANCE_NAME.source}`,
  'i',
);

const saysType = (value, isType = false, isLiveCheck = false) => {
  const one = plain(value);
  if (one && typeof one === 'object') {
    if (Array.isArray(one)) return one.some((each) => saysType(each, isType, isLiveCheck));
    // Part of a query: `{ field: 'kind', op: '=', value: 'contracts' }`.
    if (typeof one.field === 'string' && TYPE_KEY.test(one.field) && saysType(one.value, true, isLiveCheck)) {
      return true;
    }
    return Object.entries(one).some(([key, each]) => {
      const q = key === 'query' ? plain(each) : null;
      return (
        saysType(each, isType || TYPE_KEY.test(key), isLiveCheck || LIVE_KEY.test(key)) ||
        (typeof q === 'string' && (IN_QUERY.test(q) || LIVE_FINANCE.test(q) || CALC_FINANCE.test(q)))
      );
    });
  }
  return (
    (isType && FINANCE_NAME.test(String(one))) ||
    (isLiveCheck && typeof one === 'string' && (LIVE_FINANCE.test(one) || CALC_FINANCE.test(one)))
  );
};

/**
 * Whether a type of finance is asked for by name. In the words of a note, or in a search for words, "contracts" is only a
 * word. A finance record that is met all the same is left out, because `mayMeet` then still has finance in it.
 */
const namesFinance = (sent) => (saysType(sent) ? ['finance'] : []);

/** `mayMeet` is what can come along without being asked for. See `kindOfWork`. */
const answer = (action, jobs, mayMeet = ['finance']) => ({
  action,
  jobs: [...new Set(jobs)],
  mayMeet: mayMeet.filter((job) => !jobs.includes(job)),
});
const read = (...jobs) => answer('read', jobs);
const change = (...jobs) => answer('change', jobs);

/** A tool that names a type of record. */
const byType =
  (make, field, isOptional = false) =>
  (args) => {
    const type = args[field];
    if (isOptional && (type === undefined || type === null || type === '')) return make();
    const job = jobOfType(type);
    if (!job) return null;
    return make(...(job === 'finance' ? ['finance'] : []));
  };

function sumsOf({ section, sections }) {
  const wanted = [section, ...(Array.isArray(sections) ? sections : [])].filter(Boolean);
  if (!wanted.every((name) => FINANCE_SUMS.includes(name) || OTHER_SUMS.includes(name))) return null;
  return wanted.some((name) => FINANCE_SUMS.includes(name)) ? read('research', 'finance') : read('research');
}

/** The first word of a route of `thoughtknot_core_request`, and what a change under it is. */
export const ROUTE_CHANGES = Object.freeze({
  fields: 'tables',
  ...Object.fromEntries(
    words(
      'nodes edges placements tags groupings spots marks search steps snapshots revisions view-overrides surfaces ' +
        'focus-filter altitude-bands external-refs ink ink-strokes timelines timeline-cues comments to-dos',
    ).map((route) => [route, 'write']),
  ),
});
/** A field whose name begins so is a fact of a record (#3930), such as its status, and setting it changes the record itself. */
const setsFact = (body) => {
  let sent = body ?? '';
  try {
    // A body can be sent as text, where the same name can be written in several ways.
    if (typeof sent === 'string') sent = JSON.parse(sent);
  } catch {
    // What can't be read is looked at as it is, and refused later.
  }
  return JSON.stringify(sent).includes('*fact:');
};
const FINANCE_FACT_KEYS = Object.freeze([
  'monthly',
  'amount',
  'value',
  'debt',
  'cost',
  'monthly_fixed_min',
  'monthly_fixed_max',
  'liquid',
  'auto_renew',
  'vendor',
  'counterparty',
  'renewal_date',
  'start_month',
  'end_month',
  'inflow',
  'currency',
]);
const FINANCE_FACT_RE = new RegExp(`\\*fact:(?:${FINANCE_FACT_KEYS.join('|')})(?:\\.(?:text|need))?\\b`, 'i');

const setsFinanceFact = (body) => {
  let sent = body ?? '';
  try {
    if (typeof sent === 'string') sent = JSON.parse(sent);
  } catch {
    // What can't be read is looked at as it is, and refused later.
  }
  return FINANCE_FACT_RE.test(JSON.stringify(sent));
};

/** These are sent as a change, and only read. */
const READING_POSTS = ['/nodes/query', '/focus-filter', '/search'];

function routeOf({ method = 'GET', path: sent, body }) {
  // Written in another way, a route could look like one that isn't there. The first word is all that is read here.
  const [, clean, route, rest = ''] = /^(\/([a-z-]+)(?:\/[^?#]*)?)([?#].*)?$/s.exec(String(sent)) ?? [];
  if (!has(ROUTE_CHANGES, route) || /%|\.\./.test(clean)) return null;
  // The same name can be in an address twice, so each is looked at.
  const finance = namesFinance([...[...new URLSearchParams(rest)].map(([key, each]) => ({ [key]: each })), body]);
  const verb = String(method).toUpperCase();
  const isReading = verb === 'GET' || (verb === 'POST' && READING_POSTS.includes(clean));
  if (isReading) return read('research', ...finance);
  const records = route === 'fields' && setsFact(body) ? ['write'] : [];
  const factFinance = route === 'fields' && setsFinanceFact(body) ? ['finance'] : [];
  return change(ROUTE_CHANGES[route], ...records, ...finance, ...factFinance);
}

const TOOLS = Object.freeze({
  open_thoughtknot: () => read('research'),
  thoughtknot_search: byType((...more) => read('research', ...more), 'collection', true),
  thoughtknot_list: byType((...more) => read('research', ...more), 'collection'),
  thoughtknot_get: byType((...more) => read('research', ...more), 'collection'),
  thoughtknot_core_query: ({ query }) => read('research', ...namesFinance({ query })),
  thoughtknot_get_derived: sumsOf,
  thoughtknot_list_types: () => read('research'),
  thoughtknot_search_lists: () => read('research'),
  thoughtknot_workback_plan: () => read('research'),
  thoughtknot_compose_page: () => read('research'),

  thoughtknot_propose_note: () => change('write'),
  thoughtknot_propose_connector: () => change('write'),
  thoughtknot_propose_container: () => change('write'),
  thoughtknot_propose_placements: () => change('write'),
  thoughtknot_propose_page: () => change('write'),
  thoughtknot_propose_record: byType((...more) => change('write', ...more), 'collection'),
  thoughtknot_capture_reference: () => change('write'),
  thoughtknot_cite_reference: byType((...more) => change('write', ...more), 'targetCollection'),
  // Words get a spot that is kept, so that the link still finds them later.
  thoughtknot_link: ({ words: quoted }) => (quoted ? change('write') : read('research')),
  thoughtknot_workback_propose_steps: () => change('write'),
  thoughtknot_draft_mission: ({ save }) => (save ? change('write') : read('research')),
  thoughtknot_make_table: ({ into }) => (into ? change('tables', 'write') : change('tables')),

  thoughtknot_list_watchers: () => read('upkeep'),
  thoughtknot_save_watcher: () => change('upkeep'),
  thoughtknot_run_watcher: () => change('upkeep'),
  // Files that wait in the inbox, or in the mail, become notes.
  thoughtknot_intake_run: () => change('upkeep', 'write'),

  thoughtknot_core_request: routeOf,
});

/** For the window of the app itself, where the user presses the buttons. An AI never gets them, whatever its level. */
export const ONLY_FOR_THE_WINDOW = Object.freeze(
  words(
    'thoughtknot_app_snapshot thoughtknot_app_save thoughtknot_app_restore thoughtknot_app_delete ' +
      'thoughtknot_app_language thoughtknot_backup_status thoughtknot_backup_now thoughtknot_test_connection ' +
      'thoughtknot_problem thoughtknot_list_action',
  ),
);

export const TOOLS_WITH_A_KIND = Object.freeze(Object.keys(TOOLS));

/**
 * The kind of work in one request, worked out from the tool and what it names. Null when it isn't known: refuse it.
 *
 * `action` and `jobs` go to `mayDo` as they are. `mayMeet` is what the answer can hold without being asked for, such as a
 * contract in a search. The caller looks at the type of each record: without that job, it is left out when reading, and
 * counts as not there when changing.
 */
export function kindOfWork(tool, args = {}) {
  if (!has(TOOLS, tool) || args === null || typeof args !== 'object') return null;
  return TOOLS[tool](args);
}
