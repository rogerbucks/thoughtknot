// Declarative built-in catalog for all 47 ThoughtKnot collections.
// Zero external dependencies and zero Node built-in imports so it runs in both Node and the browser UI.

const fld = (key, label, type, extra) => (extra ? { key, label, type, ...extra } : { key, label, type });
const txt = (key, label, extra) => fld(key, label, 'text', extra);
const area = (key, label, extra) => fld(key, label, 'textarea', extra);
const num = (key, label, extra) => fld(key, label, 'number', extra);
const dt = (key, label, extra) => fld(key, label, 'date', extra);
const sel = (key, label, options, extra) => fld(key, label, 'select', { enum: options, ...extra });
const bool = (key, label, extra) => fld(key, label, 'boolean', extra);
const tags = (key = 'tags', label = 'Tags') => fld(key, label, 'tags');

const TRUST_ENUM = ['not checked', 'my link', 'working', 'official'];
const LIFE_ENUM = ['seed', 'active', 'paused', 'planned', 'reference', 'archived'];
const PRIO_ENUM = ['low', 'medium', 'high', 'critical'];
const SEV_ENUM = ['low', 'medium', 'high', 'critical'];
const WORK_STATUS = ['open', 'in_progress', 'active', 'blocked', 'watching', 'mitigating', 'done', 'closed'];
const CURR_ENUM = ['AUD', 'GBP', 'USD', 'EUR'];

const BASE_WORK_FIELDS = [
  txt('title', 'Title', { required: true, searchable: true }),
  sel('status', 'Status', WORK_STATUS, { queryable: true }),
  txt('owner', 'Owner', { searchable: true, queryable: true }),
  area('summary', 'Summary', { searchable: true }),
  tags(),
];

const LAYOUTS =
  'spatial flow columns grid table board calendar schedule hierarchy pivot timeline kanban document'.split(' ');
const CONTAINER_FIELDS = [
  sel('default_layout', 'Layout', LAYOUTS, { queryable: true }),
  sel('default_chrome', 'Chrome', ['unbounded', 'whisper', 'boxed'], { queryable: true }),
  sel('nesting_style', 'Nesting', ['flush', 'indented'], { queryable: true }),
];

const mkType = (id, label, icon, group, opts, fields) => ({
  id,
  label,
  icon,
  group,
  readable: Boolean(opts.r),
  writable: Boolean(opts.w),
  liveMission: Boolean(opts.live),
  citable: opts.cite || false,
  revChecked: Boolean(opts.rev),
  trusted: Boolean(opts.trust),
  role: opts.ctr ? 'container' : opts.lens ? 'lens' : 'element',
  ...(opts.ctr ? { defaultLayout: opts.ctr } : {}),
  ...(opts.liveOrder !== undefined ? { liveOrder: opts.liveOrder } : {}),
  fields,
});

// Flags: r=readable, w=writable, live=LIVE_MISSION_STORES, cite='research'|'planning', rev=REV_CHECKED, trust=TRUSTED, ctr=defaultLayout, lens=1
export const BUILTIN_TYPES = [
  // Workspace collections (17)
  mkType('topics', 'Topics', '🗂', 'workspace', { r: 1, w: 1, rev: 1, ctr: 'spatial' }, [
    txt('name', 'Name', { required: true, searchable: true }),
    area('description', 'Description', { searchable: true }),
    sel('status', 'Status', LIFE_ENUM, { queryable: true }),
    ...CONTAINER_FIELDS,
    tags(),
  ]),
  mkType('items', 'Notes & Items', '📝', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1, trust: 1 }, [
    txt('name', 'Name', { required: true, searchable: true }),
    txt('kind', 'Kind', { queryable: true }),
    area('note', 'Note', { searchable: true }),
    sel('trust_status', 'Trust', TRUST_ENUM, { queryable: true }),
    txt('url', 'Source URL'),
    tags(),
  ]),
  mkType('relations', 'Relations', '🔗', 'workspace', { r: 1, w: 1, rev: 1, trust: 1 }, [
    txt('label', 'Label', { required: true, searchable: true }),
    txt('from', 'From', { required: true, queryable: true }),
    txt('to', 'To', { required: true, queryable: true }),
    txt('kind', 'Kind', { queryable: true }),
    area('why', 'Why', { searchable: true }),
    sel('routing_mode', 'Routing', ['auto_orthogonal', 'auto_curved', 'manual'], { queryable: true }),
    sel('trust_status', 'Trust', TRUST_ENUM, { queryable: true }),
  ]),
  mkType('questions', 'Questions', '❓', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1 }, [
    txt('question', 'Question', { required: true, searchable: true }),
    area('answer', 'Answer', { searchable: true }),
    sel('priority', 'Priority', PRIO_ENUM, { queryable: true }),
    sel('status', 'Status', ['open', 'answered', 'deferred', 'archived'], { queryable: true }),
    tags(),
  ]),
  mkType('plans', 'Plans', '🗺', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1 }, [
    txt('title', 'Title', { required: true, searchable: true }),
    sel('status', 'Status', WORK_STATUS, { queryable: true }),
    txt('owner', 'Owner', { queryable: true }),
    area('summary', 'Summary', { searchable: true }),
    dt('target_date', 'Target Date', { queryable: true }),
  ]),
  mkType('sources', 'References', '📚', 'workspace', { r: 1, w: 1, rev: 1, trust: 1 }, [
    txt('name', 'Title', { required: true, searchable: true }),
    txt('ref_type', 'Ref Type', { queryable: true }),
    txt('issuer', 'Issuer', { searchable: true, queryable: true }),
    dt('doc_date', 'Document Date', { queryable: true }),
    sel('trust_status', 'Trust', TRUST_ENUM, { queryable: true }),
    area('note', 'Extracted Text', { searchable: true }),
    tags(),
  ]),
  mkType('reviews', 'Reviews', '🔍', 'workspace', { r: 1, rev: 1 }, [
    txt('title', 'Title', { required: true, searchable: true }),
    sel('status', 'Status', ['open', 'approved', 'changes_requested', 'closed'], { queryable: true }),
    txt('owner', 'Reviewer', { queryable: true }),
    area('summary', 'Summary', { searchable: true }),
  ]),
  mkType('boardels', 'Board Elements', '✏', 'workspace', { r: 1, w: 1, rev: 1 }, [
    txt('kind', 'Kind', { required: true, queryable: true }),
    txt('name', 'Label', { searchable: true }),
    area('note', 'Note', { searchable: true }),
  ]),
  mkType('layout', 'Layout', '📐', 'workspace', { rev: 1 }, [
    txt('name', 'Name', { searchable: true }),
    txt('kind', 'Kind', { queryable: true }),
  ]),
  mkType('pages', 'Pages', '📰', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1, ctr: 'flow' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    txt('preset_id', 'Preset', { queryable: true }),
    area('summary', 'Summary', { searchable: true }),
    sel('status', 'Status', LIFE_ENUM, { queryable: true }),
    ...CONTAINER_FIELDS,
    tags(),
  ]),
  mkType('containers', 'Containers', '📦', 'workspace', { r: 1, w: 1, rev: 1, ctr: 'flow' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    txt('kind', 'Kind', { queryable: true }),
    area('summary', 'Description', { searchable: true }),
    ...CONTAINER_FIELDS,
  ]),
  mkType('comments', 'Comments', '💬', 'workspace', { r: 1, w: 1, rev: 1 }, [
    txt('kind', 'Kind', { queryable: true }),
    area('body', 'Body', { required: true, searchable: true }),
    sel('status', 'Status', ['open', 'resolved', 'dismissed'], { queryable: true }),
    txt('assignee', 'Assignee', { searchable: true, queryable: true }),
    txt('itemId', 'Target ID'),
  ]),
  mkType('outputs', 'Outputs', '📤', 'workspace', { rev: 1 }, [
    txt('title', 'Title', { searchable: true }),
    txt('kind', 'Kind', { queryable: true }),
    area('result', 'Result', { searchable: true }),
  ]),
  mkType('decisions', 'Decisions', '⚖', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1 }, [
    txt('title', 'Title', { required: true, searchable: true }),
    sel('status', 'Status', ['proposed', 'accepted', 'superseded', 'rejected'], { queryable: true }),
    dt('decided_at', 'Decided Date', { queryable: true }),
    txt('owner', 'Owner', { queryable: true }),
    area('why', 'Rationale', { searchable: true }),
    tags(),
  ]),
  mkType('feedback', 'Feedback', '🔁', 'workspace', { rev: 1 }, [
    txt('kind', 'Kind', { queryable: true }),
    area('text', 'Feedback', { searchable: true }),
    sel('status', 'Status', ['open', 'addressed', 'dismissed'], { queryable: true }),
  ]),
  mkType('feeds', 'Signals', '📡', 'workspace', { r: 1, w: 1, rev: 1 }, [
    txt('title', 'Title', { required: true, searchable: true }),
    txt('channel', 'Channel', { queryable: true }),
    sel('status', 'Status', ['open', 'resolved', 'dismissed'], { queryable: true }),
    txt('promoted_to', 'Promoted To', { queryable: true }),
    area('summary', 'Summary', { searchable: true }),
  ]),
  mkType('provenance', 'Provenance', '🧾', 'workspace', {}, [
    txt('kind', 'Kind', { queryable: true }),
    area('note', 'Detail', { searchable: true }),
  ]),

  // Later collections (10)
  mkType('placements', 'Placements', '📌', 'later', { r: 1, w: 1 }, [
    txt('refId', 'Target ID'),
    num('x', 'X', { unit: 'px' }),
    num('y', 'Y', { unit: 'px' }),
  ]),
  mkType('sections', 'Sections', '§', 'later', { r: 1, w: 1, ctr: 'flow' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    area('summary', 'Summary', { searchable: true }),
    ...CONTAINER_FIELDS,
  ]),
  mkType('livelists', 'Live Lists', '📋', 'later', { r: 1, w: 1, lens: 1 }, [
    txt('title', 'Title', { required: true, searchable: true }),
    area('summary', 'Description', { searchable: true }),
  ]),
  mkType('recipes', 'Recipes', '🧪', 'later', { r: 1, w: 1 }, [
    txt('name', 'Name', { required: true, searchable: true }),
    area('summary', 'Description', { searchable: true }),
    tags(),
  ]),
  mkType('layouts', 'Layouts', '🧱', 'later', { r: 1, w: 1 }, [
    txt('name', 'Name', { required: true, searchable: true }),
    txt('kind', 'Kind', { queryable: true }),
  ]),
  mkType('templates', 'Templates', '📄', 'later', {}, [
    txt('name', 'Name', { required: true, searchable: true }),
    area('body', 'Template Body', { searchable: true }),
  ]),
  mkType('captures', 'Captures', '📥', 'later', {}, [
    txt('title', 'Title', { searchable: true }),
    area('text', 'Captured Text', { searchable: true }),
  ]),
  mkType('highlights', 'Highlights', '🖍', 'later', {}, [
    area('text', 'Highlight', { required: true, searchable: true }),
    area('note', 'Note', { searchable: true }),
  ]),
  mkType('copies', 'Copies', '📑', 'later', {}, [
    txt('title', 'Title', { searchable: true }),
    txt('source_id', 'Source ID'),
  ]),
  mkType('missions', 'Missions', '🚀', 'later', { r: 1, w: 1, ctr: 'flow' }, [
    txt('name', 'Name', { required: true, searchable: true }),
    area('goal', 'Goal', { searchable: true }),
    sel('status', 'Status', LIFE_ENUM, { queryable: true }),
    ...CONTAINER_FIELDS,
  ]),

  // Mission collections (15) — all liveMission, readable, and writable
  mkType('now', 'Now', '⚡', 'mission', { r: 1, w: 1, live: 1, liveOrder: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    dt('due', 'Due Date', { queryable: true }),
    sel('priority', 'Priority', PRIO_ENUM, { queryable: true }),
    sel('impact', 'Impact', ['low', 'medium', 'high'], { queryable: true }),
    sel('effort', 'Effort', ['low', 'medium', 'high'], { queryable: true }),
    area('why', 'Why'),
  ]),
  mkType('outcomes', 'Outcomes', '🏁', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    txt('metric', 'Metric', { searchable: true, queryable: true }),
    txt('target', 'Target', { queryable: true }),
    txt('horizon', 'Horizon', { queryable: true }),
  ]),
  mkType('strategic_goals', 'Strategy', '🧭', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    txt('horizon', 'Horizon', { queryable: true }),
    txt('area', 'Area', { queryable: true }),
    area('why', 'Rationale', { searchable: true }),
  ]),
  mkType('outcome_specs', 'Outcome Specs', '📏', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    txt('metric', 'Metric', { searchable: true, queryable: true }),
    txt('baseline', 'Baseline', { queryable: true }),
    txt('target', 'Target', { queryable: true }),
  ]),
  mkType('recurring_items', 'Recurring', '🔄', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    sel('cadence', 'Cadence', ['daily', 'weekly', 'fortnightly', 'monthly', 'quarterly', 'annual'], {
      queryable: true,
    }),
    dt('due', 'Next Due', { queryable: true }),
  ]),
  mkType('schedule', 'Schedule', '📅', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    dt('start_date', 'Start Date'),
    dt('target_date', 'Target Date', { queryable: true }),
    txt('phase', 'Phase', { queryable: true }),
    num('progress', 'Progress', { unit: '%', queryable: true }),
  ]),
  mkType('spend_ongoing', 'Spend', '💳', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    txt('vendor', 'Vendor', { searchable: true, queryable: true }),
    num('monthly', 'Monthly', { queryable: true }),
    sel('cadence', 'Cadence', ['weekly', 'fortnightly', 'monthly', 'quarterly', 'semi-annual', 'annual'], {
      queryable: true,
    }),
    sel('currency', 'Currency', CURR_ENUM, { queryable: true }),
    dt('start_month', 'Start Month', { queryable: true }),
    dt('end_month', 'End Month', { queryable: true }),
    bool('inflow', 'Income / Inflow'),
    txt('category', 'Category', { queryable: true }),
    sel('status', 'Status', WORK_STATUS, { queryable: true }),
    txt('owner', 'Owner', { queryable: true }),
    area('note', 'Notes', { searchable: true }),
    tags(),
  ]),
  mkType('spend_one_off', 'One-Off Spend', '🧾', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    txt('vendor', 'Vendor', { searchable: true, queryable: true }),
    num('amount', 'Amount', { queryable: true }),
    sel('currency', 'Currency', CURR_ENUM, { queryable: true }),
    dt('due', 'Planned Month / Date', { queryable: true }),
    txt('category', 'Category', { queryable: true }),
    sel('status', 'Status', WORK_STATUS, { queryable: true }),
    area('note', 'Notes', { searchable: true }),
    tags(),
  ]),
  mkType('assets', 'Assets', '🖥', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    txt('name', 'Name', { required: true, searchable: true }),
    txt('category', 'Category', { queryable: true }),
    txt('owner', 'Owner', { queryable: true }),
    num('value', 'Value', { queryable: true }),
    num('debt', 'Debt / Residual', { queryable: true }),
    bool('liquid', 'Liquid Cash'),
    sel('currency', 'Currency', CURR_ENUM, { queryable: true }),
    sel('status', 'Status', ['active', 'planned', 'retired', 'archived'], { queryable: true }),
    area('summary', 'Details', { searchable: true }),
    tags(),
  ]),
  mkType('contracts', 'Contracts', '📄', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    txt('vendor', 'Counterparty', { searchable: true, queryable: true }),
    txt('counterparty', 'Counterparty (Alt)', { searchable: true, queryable: true }),
    dt('start_date', 'Start Date', { queryable: true }),
    dt('end_date', 'End Date', { queryable: true }),
    dt('renewal_date', 'Renewal Date', { queryable: true }),
    num('cost', 'Annual Cost', { queryable: true }),
    num('monthly_fixed_min', 'Monthly Fixed Min'),
    num('monthly_fixed_max', 'Monthly Fixed Max'),
    sel('currency', 'Currency', CURR_ENUM, { queryable: true }),
    sel('status', 'Status', ['active', 'renewing', 'expired', 'terminated', 'draft'], { queryable: true }),
    bool('auto_renew', 'Auto-Renew'),
    area('summary', 'Key Terms', { searchable: true }),
    tags(),
  ]),
  mkType('people', 'People', '👥', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    txt('name', 'Name', { required: true, searchable: true }),
    txt('role', 'Role', { searchable: true, queryable: true }),
    txt('owner', 'Team / Lead', { queryable: true }),
    area('summary', 'Notes', { searchable: true }),
    tags(),
  ]),
  mkType('glossary', 'Glossary', '📖', 'mission', { r: 1, w: 1, live: 1 }, [
    txt('term', 'Term', { required: true, searchable: true }),
    txt('category', 'Category', { queryable: true }),
    area('definition', 'Definition', { required: true, searchable: true }),
    tags(),
  ]),
  mkType('risks', 'Risks', '⚠', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    sel('severity', 'Severity', SEV_ENUM, { queryable: true }),
    sel('likelihood', 'Likelihood', ['low', 'medium', 'high'], { queryable: true }),
    sel('status', 'Status', ['open', 'watching', 'mitigating', 'closed'], { queryable: true }),
    txt('owner', 'Owner', { queryable: true }),
    area('mitigation', 'Mitigation', { searchable: true }),
    area('impact', 'Impact', { searchable: true }),
    tags(),
  ]),
  mkType('issues', 'Issues', '🔥', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    txt('title', 'Title', { required: true, searchable: true }),
    sel('severity', 'Severity', SEV_ENUM, { queryable: true }),
    sel('status', 'Status', ['open', 'in_progress', 'blocked', 'resolved', 'closed'], { queryable: true }),
    txt('owner', 'Owner', { queryable: true }),
    area('summary', 'Summary', { searchable: true }),
    area('mitigation', 'Resolution', { searchable: true }),
    tags(),
  ]),
  mkType('situations', 'Situations', '📌', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    sel('severity', 'Severity', SEV_ENUM, { queryable: true }),
    area('impact', 'Impact', { searchable: true }),
  ]),

  // System / top-level collections (5)
  mkType('page_presets', 'Page Presets', '🎨', 'system', { r: 1, w: 1 }, [
    txt('name', 'Name', { required: true, searchable: true }),
    txt('preset_id', 'Preset ID', { queryable: true }),
    area('summary', 'Description', { searchable: true }),
  ]),
  mkType('files', 'Files', '📎', 'system', { r: 1, w: 1 }, [
    txt('name', 'Filename', { required: true, searchable: true }),
    txt('mime', 'MIME Type', { queryable: true }),
    num('size_bytes', 'Size', { unit: 'B' }),
  ]),
  mkType('journal', 'Journal', '🕒', 'system', { r: 1 }, [
    txt('summary', 'Summary', { searchable: true }),
    txt('action', 'Action', { queryable: true }),
    txt('collection', 'Collection', { queryable: true }),
  ]),
  mkType('goals', 'Goals', '🎯', 'system', { r: 1, w: 1, live: 1, liveOrder: 2, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    num('hill_pos', 'Hill Position', { unit: '%', queryable: true }),
    num('progress', 'Progress', { unit: '%', queryable: true }),
    sel('priority', 'Priority', PRIO_ENUM, { queryable: true }),
    sel('impact', 'Impact', ['low', 'medium', 'high'], { queryable: true }),
    sel('effort', 'Effort', ['low', 'medium', 'high'], { queryable: true }),
    dt('target_date', 'Target Date', { queryable: true }),
  ]),
  mkType('entities', 'Entities', '🏷', 'system', { r: 1 }, [
    txt('name', 'Name', { required: true, searchable: true }),
    txt('kind', 'Kind', { queryable: true }),
    area('note', 'Notes', { searchable: true }),
    tags(),
  ]),
];
