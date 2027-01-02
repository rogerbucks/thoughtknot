// Quiet dependency-gated Horizon Objectives shelf for Strategy (#4000).
// Keeps pre-mission intentions visible with prerequisite progress without cluttering active missions,
// Dashboard counts, or Work-Back's default active set, and offers 1-click promotion once unlocked.

import { choiceName } from './known-names.js';
import { mk } from './note-screen-menus.js';
import { windowButton } from './window-parts.js';
import { wordsFor } from './words.js';

const say = wordsFor('objectivesShelf', {
  heading: '⏳ Horizon Objectives',
  subtitle: 'Pre-mission intentions waiting on prior dependencies · promotes to a mission once unlocked',
  addObjective: '+ Add Objective',
  empty: 'No horizon objectives waiting yet. Press + Add Objective to park one behind prior missions.',
  readyBadge: {
    one: 'Ready · {met} of {total} done',
    other: 'Ready · {met} of {total} done',
  },
  readyManual: 'Ready to promote',
  waitingBadge: {
    one: '{met} of {total} done',
    other: '{met} of {total} done',
  },
  needsDependencies: 'Add prerequisites',
  prereqDone: '✓ {label}',
  prereqWaiting: '⏳ {label}',
  promoteMission: '🏁 Promote to Mission',
  promoteMissionFor: 'Promote {title} to an active mission',
  edit: 'Edit',
  inspectObjective: 'Inspect objective {title}',
  openMission: 'Open Mission →',
  openPromotedFor: 'Open promoted mission for {title}',
  promotedSummary: {
    one: 'Promoted & inactive ({count})',
    other: 'Promoted & inactive ({count})',
  },
  targetHorizon: 'Horizon: {value}',
});

const MET_SET = new Set(['done', 'complete', 'completed', 'closed', 'resolved', 'shipped', 'promoted']);
const trimStr = (v) => String(v ?? '').trim();
const normKey = (v) =>
  trimStr(v)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

export function normalizeDeps(val) {
  const raw = Array.isArray(val) ? val : typeof val === 'string' ? val.split(',') : [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const id = trimStr(item);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function evaluateObjectivesShelf({
  objectives = [],
  outcomes = [],
  strategicGoals = [],
  goals = [],
  schedule = [],
} = {}) {
  const lookup = new Map();
  for (const list of [outcomes, strategicGoals, goals, schedule, objectives]) {
    for (const rec of Array.isArray(list) ? list : []) {
      const id = trimStr(rec?.id);
      if (id && !lookup.has(id)) lookup.set(id, rec);
    }
  }

  const items = (Array.isArray(objectives) ? objectives : [])
    .filter((o) => o && typeof o === 'object' && trimStr(o.id))
    .map((obj) => {
      const id = trimStr(obj.id);
      const st = normKey(obj.status || obj.lifecycle_status || 'waiting');
      const promotedId = trimStr(obj.promoted_outcome_id);
      const deps = normalizeDeps(obj.depends_on);
      const prerequisites = deps.map((depId) => {
        const target = lookup.get(depId) || null;
        const tst = target ? normKey(target.status || target.lifecycle_status) : 'missing';
        const met = Boolean(target) && MET_SET.has(tst);
        const code = target ? trimStr(target.code) : '';
        const name = target ? trimStr(target.short_title || target.title || target.name || depId) : depId;
        return { id: depId, label: code ? `${code} ${name}` : name, met, target };
      });
      const total = prerequisites.length;
      const met = prerequisites.filter((p) => p.met).length;
      let stage;
      if (st === 'promoted' || Boolean(promotedId)) stage = 'promoted';
      else if (st === 'paused' || st === 'archived') stage = st;
      else if (total > 0) stage = met === total ? 'ready' : 'waiting';
      else stage = st === 'ready' ? 'ready' : 'waiting';

      return {
        ...obj,
        id,
        title: trimStr(obj.title || obj.name || id),
        depends_on: deps,
        promoted_outcome_id: promotedId,
        stage,
        unlocked: stage === 'ready',
        total_prereqs: total,
        met_prereqs: met,
        prerequisites,
        promotedTarget: promotedId ? lookup.get(promotedId) || null : null,
      };
    });

  return {
    items,
    ready: items.filter((o) => o.stage === 'ready'),
    waiting: items.filter((o) => o.stage === 'waiting'),
    tucked: items.filter((o) => o.stage === 'promoted' || o.stage === 'paused' || o.stage === 'archived'),
  };
}

export function buildPromotedOutcome(objective, { outcomeId = '', activeTopic = 'workspace-main' } = {}) {
  const obj = objective && typeof objective === 'object' ? objective : {};
  const objId = trimStr(obj.id);
  const nextId =
    trimStr(outcomeId) ||
    trimStr(obj.promoted_outcome_id) ||
    `outcome-${objId.replace(/^obj(?:ective)?[-_]?/i, '') || 'promoted'}`;
  const title = trimStr(obj.title || obj.name || objId);
  const topic = trimStr(obj.topic) || activeTopic;
  const revNum = Number(obj.rev ?? obj.current_version ?? 0);
  const etag = trimStr(obj.etag) || (revNum > 0 ? `rev:${revNum}` : '');
  return {
    outcomeRecord: {
      id: nextId,
      topic,
      title,
      short_title: trimStr(obj.short_title) || title.slice(0, 32),
      summary: trimStr(obj.summary),
      owner: trimStr(obj.owner),
      horizon: trimStr(obj.horizon),
      target_date: trimStr(obj.target_date),
      level: 'primary',
      mission_type: 'mission',
      status: 'active',
      depends_on: normalizeDeps(obj.depends_on),
      derived_from_objective: objId,
      tags: Array.isArray(obj.tags) ? [...obj.tags] : [],
      trust_status: 'not checked',
      rev: 1,
    },
    updatedObjective: {
      ...obj,
      id: objId,
      topic,
      status: 'promoted',
      promoted_outcome_id: nextId,
      trust_status: obj.trust_status || 'not checked',
      ...(etag ? { etag } : {}),
    },
  };
}

function buildRow(doc, item, { onSelect, onPromoteObjective, isTucked = false }) {
  const row = mk(doc, 'div', 'mm-well');
  row.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;';

  const main = mk(doc, 'div', 'mm-dash-row-main');
  main.style.cssText = 'display:flex;flex-direction:column;gap:4px;min-width:200px;flex:1;';
  const topLine = mk(doc, 'div', 'mm-icon-group');
  topLine.append(mk(doc, 'strong', '', item.title));

  if (item.stage === 'ready') {
    const lbl =
      item.total_prereqs > 0
        ? say('readyBadge', { count: item.total_prereqs, met: item.met_prereqs, total: item.total_prereqs })
        : say('readyManual');
    topLine.append(mk(doc, 'span', 'mm-badge ok', lbl));
  } else if (item.stage === 'waiting') {
    const lbl =
      item.total_prereqs > 0
        ? say('waitingBadge', { count: item.total_prereqs, met: item.met_prereqs, total: item.total_prereqs })
        : say('needsDependencies');
    topLine.append(mk(doc, 'span', 'mm-badge warn', lbl));
  } else {
    topLine.append(mk(doc, 'span', 'mm-badge brand', choiceName(item.stage)));
  }

  const horizonVal = trimStr(item.target_date || item.horizon);
  if (horizonVal) topLine.append(mk(doc, 'span', 'mm-sub', say('targetHorizon', { value: horizonVal })));
  main.append(topLine);

  if (trimStr(item.summary)) main.append(mk(doc, 'span', 'mm-sub', trimStr(item.summary)));

  if (!isTucked && item.prerequisites.length > 0) {
    const chips = mk(doc, 'div', 'mm-icon-group');
    for (const p of item.prerequisites) {
      const chipText = p.met ? say('prereqDone', { label: p.label }) : say('prereqWaiting', { label: p.label });
      chips.append(mk(doc, 'span', p.met ? 'mm-badge ok' : 'mm-badge', chipText));
    }
    main.append(chips);
  }

  const actions = mk(doc, 'div', 'mm-icon-group');
  if (item.stage === 'ready' && onPromoteObjective) {
    actions.append(
      windowButton(doc, say('promoteMission'), () => onPromoteObjective(item), {
        look: 'main',
        name: say('promoteMissionFor', { title: item.title }),
      }),
    );
  }
  if (item.stage === 'promoted' && item.promotedTarget && onSelect) {
    actions.append(
      windowButton(doc, say('openMission'), () => onSelect('outcomes', item.promotedTarget), {
        name: say('openPromotedFor', { title: item.title }),
      }),
    );
  }
  if (onSelect) {
    actions.append(
      windowButton(doc, say('edit'), () => onSelect('objectives', item), {
        name: say('inspectObjective', { title: item.title }),
      }),
    );
  }

  row.append(main, actions);
  return row;
}

export function renderObjectivesShelf({
  doc = globalThis.document,
  objectives = [],
  outcomes = [],
  strategicGoals = [],
  goals = [],
  schedule = [],
  onSelect,
  onAddObjective,
  onPromoteObjective,
} = {}) {
  const shelf = evaluateObjectivesShelf({ objectives, outcomes, strategicGoals, goals, schedule });
  const card = mk(doc, 'section', 'mm-card');
  card.setAttribute('data-objectives-shelf', '1');
  card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';

  const head = mk(doc, 'div', 'mm-section-head');
  head.style.marginBottom = '0';
  const titleWrap = mk(doc, 'div');
  titleWrap.append(mk(doc, 'h2', '', say('heading')), mk(doc, 'span', 'mm-sub', say('subtitle')));
  head.append(titleWrap);
  if (onAddObjective) head.append(windowButton(doc, say('addObjective'), onAddObjective));
  card.append(head);

  const visible = [...shelf.ready, ...shelf.waiting];
  if (visible.length === 0 && shelf.tucked.length === 0) {
    card.append(mk(doc, 'p', 'mm-sub', say('empty')));
    return card;
  }

  if (visible.length > 0) {
    const list = mk(doc, 'div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
    for (const item of visible) list.append(buildRow(doc, item, { onSelect, onPromoteObjective }));
    card.append(list);
  }

  if (shelf.tucked.length > 0) {
    const details = mk(doc, 'details');
    details.append(mk(doc, 'summary', 'mm-sub', say('promotedSummary', { count: shelf.tucked.length })));
    const tuckedList = mk(doc, 'div');
    tuckedList.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:8px;';
    for (const item of shelf.tucked) {
      tuckedList.append(buildRow(doc, item, { onSelect, onPromoteObjective, isTucked: true }));
    }
    details.append(tuckedList);
    card.append(details);
  }

  return card;
}
