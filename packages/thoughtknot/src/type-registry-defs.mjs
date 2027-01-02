// Declarative built-in catalog for all 48 ThoughtKnot collections, with no imports of Node or packages: a browser runs it too.
import { LAYOUTS } from '../web/layout-list.js';

const fld = (key, label, type, extra) => (extra ? { key, label, type, ...extra } : { key, label, type });
const txt = (key, label, extra) => fld(key, label, 'text', extra);
const rtxt = (key, label) => txt(key, label, { required: true, searchable: true });
const stxt = (key, label) => txt(key, label, { searchable: true });
const qtxt = (key, label, extra) => txt(key, label, { queryable: true, ...extra });
const area = (key, label, extra) => fld(key, label, 'textarea', extra);
const sarea = (key, label) => area(key, label, { searchable: true });
const num = (key, label, extra) => fld(key, label, 'number', extra);
const dt = (key, label, extra) => fld(key, label, 'date', extra);
const qdt = (key, label) => dt(key, label, { queryable: true });
const sel = (key, label, options, extra) => fld(key, label, 'select', { enum: options, ...extra });
const qsel = (key, label, options) => sel(key, label, options, { queryable: true });
const bool = (key, label, extra) => fld(key, label, 'boolean', extra);
const tags = (key = 'tags', label = 'Tags') => fld(key, label, 'tags');

const TRUST_ENUM = ['not checked', 'my link', 'working', 'official'];
const LIFE_ENUM = ['seed', 'active', 'paused', 'planned', 'reference', 'archived'];
const PRIO_ENUM = ['low', 'medium', 'high', 'critical'];
const SEV_ENUM = ['low', 'medium', 'high', 'critical'];
const WORK_STATUS = ['open', 'in_progress', 'active', 'blocked', 'watching', 'mitigating', 'done', 'closed'];
const OBJ_STATUS = ['waiting', 'ready', 'promoted', 'paused', 'archived'];
const CURR_ENUM = ['AUD', 'GBP', 'USD', 'EUR'];
const CADENCE_ENUM = ['weekly', 'fortnightly', 'monthly', 'quarterly', 'semi-annual', 'annual'];
const REC_CADENCE_ENUM = ['daily', 'weekly', 'fortnightly', 'monthly', 'quarterly', 'annual'];

const BASE_WORK_FIELDS = [
  rtxt('title', 'Title'),
  qsel('status', 'Status', WORK_STATUS),
  qtxt('owner', 'Owner', { searchable: true }),
  sarea('summary', 'Summary'),
  tags(),
];
const CONTAINER_FIELDS = [
  qsel('default_layout', 'Layout', LAYOUTS),
  qsel('default_chrome', 'Chrome', ['unbounded', 'whisper', 'boxed']),
  qsel('nesting_style', 'Nesting', ['flush', 'indented']),
];

const mkType = (id, label, icon, group, o, fields) =>
  Object.assign(
    { id, label, icon, group, readable: !!o.r, writable: !!o.w, liveMission: !!o.live, citable: o.cite || false },
    { revChecked: !!o.rev, trusted: !!o.trust, role: o.ctr ? 'container' : o.lens ? 'lens' : 'element', fields },
    o.ctr ? { defaultLayout: o.ctr } : {},
    o.liveOrder !== undefined ? { liveOrder: o.liveOrder } : {},
  );

// Flags: r=readable, w=writable, live=LIVE_MISSION_STORES, cite='research'|'planning', rev=REV_CHECKED, trust=TRUSTED, ctr=defaultLayout, lens=1
export const BUILTIN_TYPES = [
  // Workspace collections (17)
  mkType('topics', 'Topics', '🗂', 'workspace', { r: 1, w: 1, rev: 1, ctr: 'spatial' }, [
    rtxt('name', 'Name'),
    area('description', 'Description', { searchable: true }),
    qsel('status', 'Status', LIFE_ENUM),
    ...CONTAINER_FIELDS,
    tags(),
  ]),
  mkType('items', 'Notes & Items', '📝', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1, trust: 1 }, [
    rtxt('name', 'Name'),
    qtxt('kind', 'Kind'),
    area('note', 'Note', { searchable: true }),
    qsel('trust_status', 'Trust', TRUST_ENUM),
    txt('url', 'Source URL'),
    tags(),
  ]),
  mkType('relations', 'Relations', '🔗', 'workspace', { r: 1, w: 1, rev: 1, trust: 1 }, [
    rtxt('label', 'Label'),
    qtxt('from', 'From', { required: true }),
    qtxt('to', 'To', { required: true }),
    qtxt('kind', 'Kind'),
    area('why', 'Why', { searchable: true }),
    qsel('routing_mode', 'Routing', ['auto_orthogonal', 'auto_curved', 'manual']),
    qsel('trust_status', 'Trust', TRUST_ENUM),
  ]),
  mkType('questions', 'Questions', '❓', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1 }, [
    rtxt('question', 'Question'),
    area('answer', 'Answer', { searchable: true }),
    qsel('priority', 'Priority', PRIO_ENUM),
    qsel('status', 'Status', ['open', 'answered', 'deferred', 'archived']),
    tags(),
  ]),
  mkType('plans', 'Plans', '🗺', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1 }, [
    rtxt('title', 'Title'),
    qsel('status', 'Status', WORK_STATUS),
    qtxt('owner', 'Owner'),
    area('summary', 'Summary', { searchable: true }),
    qdt('target_date', 'Target Date'),
  ]),
  mkType('sources', 'References', '📚', 'workspace', { r: 1, w: 1, rev: 1, trust: 1 }, [
    rtxt('name', 'Title'),
    qtxt('ref_type', 'Ref Type'),
    qtxt('issuer', 'Issuer', { searchable: true }),
    qdt('doc_date', 'Document Date'),
    qsel('trust_status', 'Trust', TRUST_ENUM),
    area('note', 'Extracted Text', { searchable: true }),
    tags(),
  ]),
  mkType('reviews', 'Reviews', '🔍', 'workspace', { r: 1, rev: 1 }, [
    rtxt('title', 'Title'),
    qsel('status', 'Status', ['open', 'approved', 'changes_requested', 'closed']),
    qtxt('owner', 'Reviewer'),
    area('summary', 'Summary', { searchable: true }),
  ]),
  mkType('boardels', 'Board Elements', '✏', 'workspace', { r: 1, w: 1, rev: 1 }, [
    qtxt('kind', 'Kind', { required: true }),
    txt('name', 'Label', { searchable: true }),
    area('note', 'Note', { searchable: true }),
  ]),
  mkType('layout', 'Layout', '📐', 'workspace', { rev: 1 }, [stxt('name', 'Name'), qtxt('kind', 'Kind')]),
  mkType('pages', 'Pages', '📰', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1, ctr: 'flow' }, [
    rtxt('title', 'Title'),
    qtxt('preset_id', 'Preset'),
    area('summary', 'Summary', { searchable: true }),
    qsel('status', 'Status', LIFE_ENUM),
    ...CONTAINER_FIELDS,
    tags(),
  ]),
  mkType('containers', 'Containers', '📦', 'workspace', { r: 1, w: 1, rev: 1, ctr: 'flow' }, [
    rtxt('title', 'Title'),
    qtxt('kind', 'Kind'),
    area('summary', 'Description', { searchable: true }),
    ...CONTAINER_FIELDS,
  ]),
  mkType('comments', 'Comments', '💬', 'workspace', { r: 1, w: 1, rev: 1 }, [
    qtxt('kind', 'Kind'),
    area('body', 'Body', { required: true, searchable: true }),
    qsel('status', 'Status', ['open', 'resolved', 'dismissed']),
    qtxt('assignee', 'Assignee', { searchable: true }),
    txt('itemId', 'Target ID'),
  ]),
  mkType('outputs', 'Outputs', '📤', 'workspace', { rev: 1 }, [
    txt('title', 'Title', { searchable: true }),
    qtxt('kind', 'Kind'),
    area('result', 'Result', { searchable: true }),
  ]),
  mkType('decisions', 'Decisions', '⚖', 'workspace', { r: 1, w: 1, cite: 'research', rev: 1 }, [
    rtxt('title', 'Title'),
    qsel('status', 'Status', ['proposed', 'accepted', 'superseded', 'rejected']),
    qdt('decided_at', 'Decided Date'),
    qtxt('owner', 'Owner'),
    area('why', 'Rationale', { searchable: true }),
    tags(),
  ]),
  mkType('feedback', 'Feedback', '🔁', 'workspace', { rev: 1 }, [
    qtxt('kind', 'Kind'),
    area('text', 'Feedback', { searchable: true }),
    qsel('status', 'Status', ['open', 'addressed', 'dismissed']),
  ]),
  mkType('feeds', 'Signals', '📡', 'workspace', { r: 1, w: 1, rev: 1 }, [
    rtxt('title', 'Title'),
    qtxt('channel', 'Channel'),
    qsel('status', 'Status', ['open', 'resolved', 'dismissed']),
    qtxt('promoted_to', 'Promoted To'),
    area('summary', 'Summary', { searchable: true }),
  ]),
  mkType('provenance', 'Provenance', '🧾', 'workspace', {}, [qtxt('kind', 'Kind'), sarea('note', 'Detail')]),

  // Later collections (10)
  mkType('placements', 'Placements', '📌', 'later', { r: 1, w: 1 }, [
    txt('refId', 'Target ID'),
    num('x', 'X', { unit: 'px' }),
    num('y', 'Y', { unit: 'px' }),
  ]),
  mkType('sections', 'Sections', '§', 'later', { r: 1, w: 1, ctr: 'flow' }, [
    rtxt('title', 'Title'),
    sarea('summary', 'Summary'),
    ...CONTAINER_FIELDS,
  ]),
  mkType('livelists', 'Live Lists', '📋', 'later', { r: 1, w: 1, lens: 1 }, [
    rtxt('title', 'Title'),
    sarea('summary', 'Description'),
  ]),
  mkType('recipes', 'Recipes', '🧪', 'later', { r: 1, w: 1 }, [
    rtxt('name', 'Name'),
    sarea('summary', 'Description'),
    tags(),
  ]),
  mkType('layouts', 'Layouts', '🧱', 'later', { r: 1, w: 1 }, [rtxt('name', 'Name'), qtxt('kind', 'Kind')]),
  mkType('templates', 'Templates', '📄', 'later', {}, [rtxt('name', 'Name'), sarea('body', 'Template Body')]),
  mkType('captures', 'Captures', '📥', 'later', {}, [stxt('title', 'Title'), sarea('text', 'Captured Text')]),
  mkType('highlights', 'Highlights', '🖍', 'later', {}, [
    area('text', 'Highlight', { required: true, searchable: true }),
    sarea('note', 'Note'),
  ]),
  mkType('copies', 'Copies', '📑', 'later', {}, [stxt('title', 'Title'), txt('source_id', 'Source ID')]),
  mkType('missions', 'Missions', '🚀', 'later', { r: 1, w: 1, ctr: 'flow' }, [
    rtxt('name', 'Name'),
    area('goal', 'Goal', { searchable: true }),
    qsel('status', 'Status', LIFE_ENUM),
    ...CONTAINER_FIELDS,
  ]),

  // Mission collections (16) — all liveMission, readable, and writable
  mkType('now', 'Now', '⚡', 'mission', { r: 1, w: 1, live: 1, liveOrder: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    qdt('due', 'Due Date'),
    qsel('priority', 'Priority', PRIO_ENUM),
    qsel('impact', 'Impact', ['low', 'medium', 'high']),
    qsel('effort', 'Effort', ['low', 'medium', 'high']),
    area('why', 'Why'),
  ]),
  mkType('outcomes', 'Outcomes', '🏁', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    qtxt('metric', 'Metric', { searchable: true }),
    qtxt('target', 'Target'),
    qtxt('horizon', 'Horizon'),
  ]),
  mkType('objectives', 'Objectives', '⏳', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('title', 'Title'),
    qsel('status', 'Status', OBJ_STATUS),
    qtxt('owner', 'Owner', { searchable: true }),
    area('summary', 'Summary', { searchable: true }),
    tags('depends_on', 'Depends On'),
    qtxt('horizon', 'Horizon'),
    qdt('target_date', 'Target Date'),
    qtxt('promoted_outcome_id', 'Promoted Mission'),
    tags(),
  ]),
  mkType('strategic_goals', 'Strategy', '🧭', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    qtxt('horizon', 'Horizon'),
    qtxt('area', 'Area'),
    area('why', 'Rationale', { searchable: true }),
  ]),
  mkType('outcome_specs', 'Outcome Specs', '📏', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    qsel('kind', 'Must or Wish', ['required', 'desired']),
    qtxt('metric', 'Metric', { searchable: true }),
    qtxt('baseline', 'Baseline'),
    qtxt('current', 'Now'),
    qtxt('threshold', 'Has to Be'),
    qtxt('target', 'Target'),
    txt('flex_lever', 'What Can Give'),
    txt('why', 'Why'),
  ]),
  mkType('recurring_items', 'Recurring', '🔄', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    qsel('cadence', 'Cadence', REC_CADENCE_ENUM),
    qdt('due', 'Next Due'),
  ]),
  mkType('schedule', 'Schedule', '📅', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    dt('start_date', 'Start Date'),
    qdt('target_date', 'Target Date'),
    qtxt('phase', 'Phase'),
    num('progress', 'Progress', { unit: '%', queryable: true }),
  ]),
  mkType('spend_ongoing', 'Spend', '💳', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('title', 'Title'),
    qtxt('vendor', 'Vendor', { searchable: true }),
    num('monthly', 'Monthly', { queryable: true }),
    qsel('cadence', 'Cadence', CADENCE_ENUM),
    qsel('currency', 'Currency', CURR_ENUM),
    qdt('start_month', 'Start Month'),
    qdt('end_month', 'End Month'),
    bool('inflow', 'Income / Inflow'),
    qtxt('category', 'Category'),
    qsel('status', 'Status', WORK_STATUS),
    qtxt('owner', 'Owner'),
    area('note', 'Notes', { searchable: true }),
    tags(),
  ]),
  mkType('spend_one_off', 'One-Off Spend', '🧾', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('title', 'Title'),
    qtxt('vendor', 'Vendor', { searchable: true }),
    num('amount', 'Amount', { queryable: true }),
    qsel('currency', 'Currency', CURR_ENUM),
    qdt('due', 'Planned Month / Date'),
    qtxt('category', 'Category'),
    qsel('status', 'Status', WORK_STATUS),
    area('note', 'Notes', { searchable: true }),
    tags(),
  ]),
  mkType('assets', 'Assets', '🖥', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('name', 'Name'),
    qtxt('category', 'Category'),
    qtxt('owner', 'Owner'),
    num('value', 'Value', { queryable: true }),
    num('debt', 'Debt / Residual', { queryable: true }),
    bool('liquid', 'Liquid Cash'),
    qsel('currency', 'Currency', CURR_ENUM),
    qsel('status', 'Status', ['active', 'planned', 'retired', 'archived']),
    area('summary', 'Details', { searchable: true }),
    tags(),
  ]),
  mkType('contracts', 'Contracts', '📄', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('title', 'Title'),
    qtxt('vendor', 'Counterparty', { searchable: true }),
    qtxt('counterparty', 'Counterparty (Alt)', { searchable: true }),
    qdt('start_date', 'Start Date'),
    qdt('end_date', 'End Date'),
    qdt('renewal_date', 'Renewal Date'),
    num('cost', 'Annual Cost', { queryable: true }),
    num('monthly_fixed_min', 'Monthly Fixed Min'),
    num('monthly_fixed_max', 'Monthly Fixed Max'),
    qsel('currency', 'Currency', CURR_ENUM),
    qsel('status', 'Status', ['active', 'renewing', 'expired', 'terminated', 'draft']),
    bool('auto_renew', 'Auto-Renew'),
    area('summary', 'Key Terms', { searchable: true }),
    tags(),
  ]),
  mkType('people', 'People', '👥', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('name', 'Name'),
    qtxt('role', 'Role', { searchable: true }),
    qtxt('owner', 'Team / Lead'),
    area('summary', 'Notes', { searchable: true }),
    tags(),
  ]),
  mkType('glossary', 'Glossary', '📖', 'mission', { r: 1, w: 1, live: 1 }, [
    rtxt('term', 'Term'),
    qtxt('category', 'Category'),
    area('definition', 'Definition', { required: true, searchable: true }),
    tags(),
  ]),
  mkType('risks', 'Risks', '⚠', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('title', 'Title'),
    qsel('severity', 'Severity', SEV_ENUM),
    qsel('likelihood', 'Likelihood', ['low', 'medium', 'high']),
    qsel('status', 'Status', ['open', 'watching', 'mitigating', 'closed']),
    qtxt('owner', 'Owner'),
    area('mitigation', 'Mitigation', { searchable: true }),
    area('impact', 'Impact', { searchable: true }),
    tags(),
  ]),
  mkType('issues', 'Issues', '🔥', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    rtxt('title', 'Title'),
    qsel('severity', 'Severity', SEV_ENUM),
    qsel('status', 'Status', ['open', 'in_progress', 'blocked', 'resolved', 'closed']),
    qtxt('owner', 'Owner'),
    area('summary', 'Summary', { searchable: true }),
    area('mitigation', 'Resolution', { searchable: true }),
    tags(),
  ]),
  mkType('situations', 'Situations', '📌', 'mission', { r: 1, w: 1, live: 1, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    qsel('severity', 'Severity', SEV_ENUM),
    area('impact', 'Impact', { searchable: true }),
  ]),

  // System / top-level collections (5)
  mkType('page_presets', 'Page Presets', '🎨', 'system', { r: 1, w: 1 }, [
    rtxt('name', 'Name'),
    qtxt('preset_id', 'Preset ID'),
    area('summary', 'Description', { searchable: true }),
  ]),
  mkType('files', 'Files', '📎', 'system', { r: 1, w: 1 }, [
    rtxt('name', 'Filename'),
    qtxt('mime', 'MIME Type'),
    num('size_bytes', 'Size', { unit: 'B' }),
  ]),
  mkType('journal', 'Journal', '🕒', 'system', { r: 1 }, [
    txt('summary', 'Summary', { searchable: true }),
    qtxt('action', 'Action'),
    qtxt('collection', 'Collection'),
  ]),
  mkType('goals', 'Goals', '🎯', 'system', { r: 1, w: 1, live: 1, liveOrder: 2, cite: 'planning' }, [
    ...BASE_WORK_FIELDS,
    num('hill_pos', 'Hill Position', { unit: '%', queryable: true }),
    num('progress', 'Progress', { unit: '%', queryable: true }),
    qsel('priority', 'Priority', PRIO_ENUM),
    qsel('impact', 'Impact', ['low', 'medium', 'high']),
    qsel('effort', 'Effort', ['low', 'medium', 'high']),
    qdt('target_date', 'Target Date'),
  ]),
  mkType('entities', 'Entities', '🏷', 'system', { r: 1 }, [
    rtxt('name', 'Name'),
    qtxt('kind', 'Kind'),
    area('note', 'Notes', { searchable: true }),
    tags(),
  ]),
];
