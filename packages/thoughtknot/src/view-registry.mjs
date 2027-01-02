// Declarative View Registry — zero-dependency single source of truth for ThoughtKnot top-level views.
// Zero external dependencies and zero Node built-in imports so it runs in both Node and the browser UI.

const VALID_VIEW_GROUPS = new Set(['workspace', 'research', 'system']);
const VIEW_ID_RE = /^[a-z][a-z0-9_-]{0,63}$/;
const BUTTON_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

const EXTRA_LENS_LABELS = Object.freeze({
  review: 'Review',
  history: 'History',
});

export const BUILTIN_VIEWS = Object.freeze([
  Object.freeze({
    id: 'dashboard',
    buttonId: 'lensDashboard',
    label: 'Dashboard',
    icon: '📊',
    researchScoped: false,
    publishable: true,
    supportsNotes: true,
    stores: Object.freeze(['now', 'outcomes', 'goals', 'risks', 'issues']),
    group: 'workspace',
  }),
  Object.freeze({
    id: 'mission',
    buttonId: 'lensMission',
    label: 'Strategy',
    icon: '🧭',
    researchScoped: false,
    publishable: true,
    supportsNotes: true,
    stores: Object.freeze([
      'goals',
      'outcomes',
      'objectives',
      'strategic_goals',
      'now',
      'risks',
      'issues',
      'situations',
    ]),
    group: 'workspace',
  }),
  Object.freeze({
    id: 'plan',
    buttonId: 'lensPlan',
    label: 'Plan & Execute',
    icon: '📅',
    researchScoped: false,
    publishable: true,
    supportsNotes: true,
    stores: Object.freeze(['schedule', 'now', 'recurring_items', 'contracts', 'goals', 'outcomes', 'issues', 'people']),
    group: 'workspace',
  }),
  Object.freeze({
    id: 'finance',
    buttonId: 'lensFinance',
    label: 'Finance',
    icon: '💳',
    researchScoped: false,
    publishable: true,
    supportsNotes: true,
    stores: Object.freeze(['spend_ongoing', 'spend_one_off', 'contracts', 'assets', 'decisions']),
    group: 'workspace',
  }),
  Object.freeze({
    id: 'governance',
    buttonId: 'lensGovernance',
    label: 'Governance',
    icon: '⚠',
    researchScoped: false,
    publishable: true,
    supportsNotes: true,
    stores: Object.freeze(['risks', 'issues', 'decisions', 'glossary', 'situations', 'outcomes']),
    group: 'workspace',
  }),
  Object.freeze({
    id: 'research',
    buttonId: 'lensResearch',
    label: 'Research',
    icon: '🔬',
    researchScoped: true,
    publishable: true,
    supportsNotes: true,
    stores: Object.freeze(['questions', 'items']),
    group: 'research',
  }),
  Object.freeze({
    id: 'references',
    buttonId: 'lensReferences',
    label: 'References',
    icon: '📚',
    researchScoped: false,
    publishable: false,
    supportsNotes: true,
    stores: Object.freeze([
      'sources',
      'relations',
      'items',
      'questions',
      'decisions',
      'goals',
      'contracts',
      'risks',
      'spend_ongoing',
    ]),
    group: 'research',
  }),
  Object.freeze({
    id: 'watchers',
    buttonId: 'lensWatchers',
    label: 'Watchers',
    icon: '📡',
    researchScoped: false,
    publishable: false,
    supportsNotes: true,
    stores: Object.freeze(['recipes', 'items', 'sources', 'risks']),
    group: 'research',
  }),
  Object.freeze({
    id: 'publisher',
    buttonId: 'lensPublisher',
    label: 'Publish',
    icon: '📰',
    title: 'Publish current mode in context',
    researchScoped: false,
    publishable: false,
    supportsNotes: false,
    stores: Object.freeze([]),
    group: 'system',
  }),
]);

const viewRegistry = new Map();

function defaultButtonId(id) {
  return 'lens' + id.charAt(0).toUpperCase() + id.slice(1);
}

function normalizeViewDef(def) {
  if (!def || typeof def !== 'object' || Array.isArray(def)) {
    throw new TypeError('View definition must be an object.');
  }
  const id = String(def.id || '').trim();
  if (!VIEW_ID_RE.test(id)) {
    throw new TypeError(`Invalid view id: "${id}".`);
  }
  const buttonId = String(def.buttonId || defaultButtonId(id)).trim();
  if (!BUTTON_ID_RE.test(buttonId)) {
    throw new TypeError(`View "${id}" has invalid buttonId: "${buttonId}".`);
  }
  const group = String(def.group || 'workspace');
  if (!VALID_VIEW_GROUPS.has(group)) {
    throw new TypeError(`View "${id}" has invalid group: "${group}".`);
  }
  const rawStores = Array.isArray(def.stores) ? def.stores : [];
  const stores = Object.freeze(rawStores.map((s) => String(s || '').trim()).filter(Boolean));
  const out = {
    id,
    buttonId,
    label: String(def.label || id),
    icon: String(def.icon || '📄'),
    researchScoped: Boolean(def.researchScoped),
    publishable: Boolean(def.publishable),
    supportsNotes: def.supportsNotes === undefined ? true : Boolean(def.supportsNotes),
    stores,
    group,
  };
  if (typeof def.title === 'string' && def.title.trim()) {
    out.title = def.title.trim();
  }
  return Object.freeze(out);
}

/** Registers or replaces a declarative top-level view definition in the live registry. */
export function registerView(def) {
  const normalized = normalizeViewDef(def);
  viewRegistry.set(normalized.id, normalized);
  return normalized;
}

for (const builtin of BUILTIN_VIEWS) {
  registerView(builtin);
}

/** Returns the registered view definition for id, or null if unknown. */
export function getViewDef(id) {
  if (typeof id !== 'string' || !id) return null;
  return viewRegistry.get(id) || null;
}

/** Lists registered view definitions matching an optional property filter object. */
export function listViews(filter = null) {
  const all = [...viewRegistry.values()];
  if (!filter || typeof filter !== 'object') return all;
  return all.filter((def) => {
    for (const [k, v] of Object.entries(filter)) {
      if (v === undefined) continue;
      if (def[k] !== v) return false;
    }
    return true;
  });
}

/** Derives Publish context mode [id, label] tuples from all publishable registered views. */
export function getContextModes() {
  const modes = [];
  for (const v of viewRegistry.values()) {
    if (!v.publishable) continue;
    modes.push([v.id, `${v.icon} ${v.label}`]);
    if (v.id === 'mission') {
      modes.push(['canvas', '📦 All Notes & Containers']);
    }
  }
  if (!modes.some(([id]) => id === 'canvas')) {
    modes.push(['canvas', '📦 All Notes & Containers']);
  }
  modes.push(['all', '🌐 Full Mission']);
  return modes;
}

/** Derives lens id -> plain display label map for note context pickers and chips. */
export function getLensLabels() {
  const labels = {};
  for (const v of viewRegistry.values()) {
    labels[v.id] = v.label;
  }
  for (const [k, label] of Object.entries(EXTRA_LENS_LABELS)) {
    if (!(k in labels)) labels[k] = label;
  }
  return labels;
}
