// Quiet dependency-gated Horizon Objectives shelf for Strategy (#4000).
// Keeps pre-mission intentions visible with prerequisite progress without cluttering active missions,
// Dashboard counts, or Work-Back's default active set, and offers 1-click promotion once unlocked.

import { choiceName } from './known-names.js';
import { mk } from './note-screen-menus.js';
import {
  buildObjectivePromotion,
  computeObjectivesRollup,
  derivePromotedOutcomeId,
  normalizeObjectiveDeps,
  stripObjectiveDisplayFields,
  toggleObjectiveDependency,
} from './objectives-logic.js';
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
  needsDependencies: 'Choose prerequisites',
  choosePrerequisites: {
    one: 'Choose prerequisites ({count} linked)',
    other: 'Choose prerequisites ({count} linked)',
  },
  pickPrerequisiteFor: 'Toggle prerequisite {label} for {title}',
  prereqSelected: '✓ {label}',
  prereqAvailable: '+ {label}',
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

const trimStr = (v) => String(v ?? '').trim();

export {
  buildObjectivePromotion as buildPromotedOutcome,
  computeObjectivesRollup as evaluateObjectivesShelf,
  derivePromotedOutcomeId,
  normalizeObjectiveDeps as normalizeDeps,
  stripObjectiveDisplayFields,
  toggleObjectiveDependency,
};

function buildPrerequisitePicker(doc, item, candidates, onToggleDependency) {
  if (!onToggleDependency || candidates.length === 0) return null;
  const linkedIds = new Set(item.prerequisites.map((p) => p.id));
  const picker = mk(doc, 'details');
  if (item.prerequisites.length === 0) picker.open = true;
  picker.append(mk(doc, 'summary', 'mm-sub', say('choosePrerequisites', { count: item.prerequisites.length })));
  const bar = mk(doc, 'div', 'mm-icon-group');
  bar.style.marginTop = '6px';
  for (const cand of candidates) {
    const chosen = linkedIds.has(cand.id);
    const btn = windowButton(
      doc,
      chosen ? say('prereqSelected', { label: cand.label }) : say('prereqAvailable', { label: cand.label }),
      async () => {
        btn.disabled = true;
        try {
          await onToggleDependency(item.raw, cand.id);
        } finally {
          btn.disabled = false;
        }
      },
      {
        look: chosen ? 'main' : '',
        name: say('pickPrerequisiteFor', { label: cand.label, title: item.title }),
      },
    );
    btn.setAttribute('aria-pressed', String(chosen));
    bar.append(btn);
  }
  picker.append(bar);
  return picker;
}

function buildRow(doc, item, { candidates, outcomes, onSelect, onPromoteObjective, onToggleDependency, isTucked }) {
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

  if (!isTucked) {
    const picker = buildPrerequisitePicker(doc, item, candidates, onToggleDependency);
    if (picker) main.append(picker);
  }

  const actions = mk(doc, 'div', 'mm-icon-group');
  if (item.stage === 'ready' && onPromoteObjective) {
    const promoteBtn = windowButton(
      doc,
      say('promoteMission'),
      async () => {
        if (promoteBtn.disabled) return;
        promoteBtn.disabled = true;
        try {
          await onPromoteObjective(item.raw);
        } finally {
          promoteBtn.disabled = false;
        }
      },
      {
        look: 'main',
        name: say('promoteMissionFor', { title: item.title }),
      },
    );
    actions.append(promoteBtn);
  }
  const linkedMission =
    item.stage === 'promoted' && item.promoted_outcome_id
      ? (Array.isArray(outcomes) ? outcomes : []).find((o) => trimStr(o?.id) === item.promoted_outcome_id) || null
      : null;
  if (linkedMission && onSelect) {
    actions.append(
      windowButton(doc, say('openMission'), () => onSelect('outcomes', linkedMission), {
        name: say('openPromotedFor', { title: item.title }),
      }),
    );
  }
  if (onSelect) {
    actions.append(
      windowButton(doc, say('edit'), () => onSelect('objectives', item.raw), {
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
  onToggleDependency,
} = {}) {
  const shelf = computeObjectivesRollup({ objectives, outcomes, strategicGoals, goals, schedule });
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
    for (const item of visible) {
      list.append(
        buildRow(doc, item, {
          candidates: shelf.candidates,
          outcomes,
          onSelect,
          onPromoteObjective,
          onToggleDependency,
          isTucked: false,
        }),
      );
    }
    card.append(list);
  }

  if (shelf.tucked.length > 0) {
    const details = mk(doc, 'details');
    details.append(mk(doc, 'summary', 'mm-sub', say('promotedSummary', { count: shelf.tucked.length })));
    const tuckedList = mk(doc, 'div');
    tuckedList.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:8px;';
    for (const item of shelf.tucked) {
      tuckedList.append(
        buildRow(doc, item, {
          candidates: shelf.candidates,
          outcomes,
          onSelect,
          onPromoteObjective,
          onToggleDependency,
          isTucked: true,
        }),
      );
    }
    details.append(tuckedList);
    card.append(details);
  }

  return card;
}
