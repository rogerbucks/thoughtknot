// Work-Back Planning shared UI card (#3105) for Antigravity MCP App + /app browser host.
// Zero innerHTML, zero external deps, keyboard/ARIA accessible tablist, narrow-pane friendly.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmWorkback', {
    actionPlan: 'Action Plan',
    backwardPath: 'Backward Path',
    alignmentConflicts: 'Alignment & Conflicts',
    met: 'Met',
    readyNow: 'Ready Now',
    gap: 'Gap',
    blocked: 'Blocked',
    unknown: 'Unknown',
    unblockFirst: 'Unblock First',
    highLeverageShared: 'High-Leverage (Shared)',
    criticalPath: 'Critical Path',
    clarifyUnknowns: 'Clarify Unknowns',
    targetGoalsOutcomes: 'Target Goals & Outcomes',
    allActive: 'All Active',
    clear: 'Clear',
    noGoalsOutcomes: 'No goals or outcomes yet. Add one in Strategy to plan backwards.',
    targetDateOverride: 'Target date override for {title}',
    selectOneMore: 'Select one or more goals above to generate a backward action plan.',
    cycleDetectedAcross: {
      one: 'Cycle detected across {count} link; traced safely without looping.',
      other: 'Cycle detected across {count} links; traced safely without looping.',
    },
    everythingSelectedBackward: 'Everything on the selected backward path looks clear or complete.',
    selectOneMore2: 'Select one or more goals to visualize the backward path.',
    backwardPlanningFlow: {
      one: 'Backward planning flow from today to {count} target goal',
      other: 'Backward planning flow from today to {count} target goals',
    },
    shared: 'Shared',
    clash: 'Clash',
    criticalPath2: 'Critical path',
    sharedPrerequisiteHub: 'Shared prerequisite hub',
    blockedRisk: 'Blocked / risk',
    alreadyMet: 'Already met',
    selectMoreGoals: 'Select 2 or more goals above to see shared prerequisites, clashes, and reinforcements.',
    sharedPrerequisites: 'Shared Prerequisites ({count})',
    noSharedPrerequisites: 'No shared prerequisites detected across the selected goals.',
    prerequisite: 'Prerequisite',
    status: 'Status',
    unlocksGoals: 'Unlocks Goals',
    sharedPrerequisites2: 'Shared prerequisites',
    conflictsClashes: 'Conflicts & Clashes ({count})',
    noContradictionsOwner: 'No contradictions, owner crunch windows, or cashflow clashes found.',
    ownerCrunch: 'Owner crunch',
    cashflowCrunch: 'Cashflow crunch',
    contradiction: 'Contradiction',
    reinforcements: 'Reinforcements ({count})',
    noExplicitSupports: 'No explicit supports or enables links between the selected goals.',
    reviewableProposalsNever: 'Reviewable Proposals ({count}) — Never Auto-Applied',
    noPendingProposals: 'No pending proposals for this work-back plan.',
    notChecked: 'not checked',
    today: 'TODAY',
    ownerOptional: 'Owner (optional)',
    owner: 'Owner for {title}',
    dueDate: 'Due date for {title}',
    acceptAddNow: 'Accept → Add to Now',
    dismiss: 'Dismiss',
    workBackPlanner: 'Work-Back Planner',
    workBackEngine: 'Work-back engine is not loaded yet.',
    workBackPlanning: 'Work-Back Planning',
    planBackwardsFrom: 'Plan backwards from one or more goals to today · propose, never auto-apply',
    workBackPlan: 'Parts of the work-back plan',
  });

  const GOAL_STORES = ['goals', 'strategic_goals', 'outcomes'];
  const MET = new Set(['done', 'complete', 'completed', 'closed', 'resolved', 'shipped', 'archived']);
  const tabs = () => [
    ['action', say('actionPlan')],
    ['path', say('backwardPath')],
    ['align', say('alignmentConflicts')],
  ];
  const readiness = () => [
    ['met', say('met'), 'ok'],
    ['actionable', say('readyNow'), 'brand'],
    ['gap', say('gap'), 'warn'],
    ['blocked', say('blocked'), 'risk'],
    ['unknown', say('unknown'), ''],
  ];
  const adviceGroups = () => [
    ['unblock_first', say('unblockFirst'), 'risk'],
    ['high_leverage', say('highLeverageShared'), 'brand'],
    ['critical_path', say('criticalPath'), 'warn'],
    ['clarify_unknowns', say('clarifyUnknowns'), ''],
  ];

  const wbState = {
    selectedGoalIds: null, // null => default to all active goals
    targetDates: {},
    subTab: 'action',
    dismissedIds: new Set(),
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const svgEl = (tag, attrs = {}, text) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null && v !== '') n.setAttribute(k, String(v));
    }
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function collectCandidates(stores) {
    const out = [];
    const seen = new Set();
    for (const st of GOAL_STORES) {
      for (const r of Array.isArray(stores?.[st]) ? stores[st] : []) {
        if (!r || !r.id || seen.has(r.id)) continue;
        seen.add(r.id);
        const status = String(r.status || r.lifecycle_status || '').toLowerCase();
        out.push({
          id: String(r.id),
          store: st,
          title: String(r.title || r.name || r.id),
          due: String(r.due || r.due_date || r.target_date || r.deadline || '').slice(0, 10),
          active: !MET.has(status),
          raw: r,
        });
      }
    }
    return out;
  }

  function buildGoalPicker(candidates, activeSet, refresh) {
    const box = mk('div', 'wb-picker');
    const head = mk('div', 'wb-picker-head');
    head.appendChild(mk('span', 'mm-micro', say('targetGoalsOutcomes')));
    const actions = mk('div', 'mm-icon-group');
    const btnAll = mk('button', 'mm-icon-btn wb-mini-btn', say('allActive'));
    btnAll.type = 'button';
    btnAll.onclick = () => {
      wbState.selectedGoalIds = null;
      refresh();
    };
    const btnClear = mk('button', 'mm-icon-btn wb-mini-btn', say('clear'));
    btnClear.type = 'button';
    btnClear.onclick = () => {
      wbState.selectedGoalIds = [];
      refresh();
    };
    actions.append(btnAll, btnClear);
    head.appendChild(actions);
    box.appendChild(head);

    if (candidates.length === 0) {
      box.appendChild(mk('div', 'mm-sub', say('noGoalsOutcomes')));
      return box;
    }

    const chips = mk('div', 'wb-goal-chips');
    for (const g of candidates) {
      const checked = activeSet.has(g.id);
      const lbl = mk('label', 'wb-goal-chip' + (checked ? ' is-selected' : ''));
      const cb = mk('input');
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.onchange = () => {
        const next = new Set(activeSet);
        if (cb.checked) next.add(g.id);
        else next.delete(g.id);
        wbState.selectedGoalIds = [...next];
        refresh();
      };
      lbl.append(cb, mk('span', 'wb-goal-chip-title', g.title));
      lbl.appendChild(mk('span', 'mm-badge', g.store.replace(/_/g, ' ')));
      chips.appendChild(lbl);
    }
    box.appendChild(chips);

    const selectedList = candidates.filter((g) => activeSet.has(g.id));
    if (selectedList.length > 0) {
      const dateGrid = mk('div', 'wb-date-grid');
      for (const g of selectedList) {
        const row = mk('label', 'wb-date-item');
        row.appendChild(mk('span', 'mm-sub', g.title.slice(0, 26)));
        const inp = mk('input');
        inp.type = 'date';
        inp.value = wbState.targetDates[g.id] ?? g.due ?? '';
        inp.setAttribute('aria-label', say('targetDateOverride', { title: g.title }));
        inp.onchange = () => {
          if (inp.value) wbState.targetDates[g.id] = inp.value;
          else delete wbState.targetDates[g.id];
          refresh();
        };
        row.appendChild(inp);
        dateGrid.appendChild(row);
      }
      box.appendChild(dateGrid);
    }
    return box;
  }

  function buildActionPlanPanel(plan, nodeById, onSelect) {
    const panel = mk('div', 'wb-panel');
    const summary = mk('div', 'wb-readiness-strip');
    for (const [key, label, tone] of readiness()) {
      const pill = mk('div', 'wb-stat-pill' + (tone ? ' tone-' + tone : ''));
      pill.append(mk('span', 'wb-stat-val', String(plan.readiness.counts[key] || 0)), mk('span', 'wb-stat-lbl', label));
      summary.appendChild(pill);
    }
    panel.appendChild(summary);

    if (plan.targets.length === 0) {
      panel.appendChild(mk('p', 'mm-sub', say('selectOneMore')));
      return panel;
    }

    if (plan.cycles.length > 0) {
      panel.appendChild(mk('div', 'wb-alert-line', say('cycleDetectedAcross', { count: plan.cycles.length })));
    }

    const totalAdvice = plan.nextSteps.length;
    if (totalAdvice === 0) {
      panel.appendChild(mk('p', 'mm-sub', say('everythingSelectedBackward')));
      return panel;
    }

    const grid = mk('div', 'wb-advice-grid');
    for (const [cat, heading, tone] of adviceGroups()) {
      const list = plan.adviceByCategory[cat] || [];
      if (list.length === 0) continue;
      const grp = mk('section', 'wb-advice-group');
      const gh = mk('div', 'wb-advice-head');
      gh.append(mk('span', 'mm-badge ' + tone, heading), mk('span', 'mm-sub', String(list.length)));
      grp.appendChild(gh);
      for (const item of list) {
        const node = nodeById.get(item.id);
        const btn = mk('button', 'wb-step-btn');
        btn.type = 'button';
        btn.append(mk('strong', 'wb-step-title', item.title), mk('span', 'mm-sub', item.reason));
        btn.onclick = () => {
          if (onSelect && node) onSelect(node.store, node.raw);
        };
        grp.appendChild(btn);
      }
      grid.appendChild(grp);
    }
    panel.appendChild(grid);
    return panel;
  }

  function buildBackwardPathPanel(plan, nodeById, onSelect) {
    const panel = mk('div', 'wb-panel');
    if (plan.nodes.length === 0) {
      panel.appendChild(mk('p', 'mm-sub', say('selectOneMore2')));
      return panel;
    }

    const targetIds = new Set(plan.targets.map((t) => t.id));
    const sharedIds = new Set(plan.sharedPrerequisites.map((s) => s.id));
    const conflictNodeIds = new Set(plan.conflicts.flatMap((c) => c.nodeIds || []));
    const critIds = new Set(plan.criticalPathIds);

    // Distance backward from any target goal (goals = 0, direct prereqs = 1, ...).
    const dist = new Map();
    const queue = [];
    for (const t of plan.targets) {
      dist.set(t.id, 0);
      queue.push(t.id);
    }
    const prereqsByNode = new Map();
    for (const e of plan.edges) {
      if (!prereqsByNode.has(e.to)) prereqsByNode.set(e.to, []);
      prereqsByNode.get(e.to).push(e.from);
    }
    while (queue.length > 0) {
      const cur = queue.shift();
      const d = dist.get(cur) || 0;
      for (const pid of prereqsByNode.get(cur) || []) {
        if (!dist.has(pid) && d < 6) {
          dist.set(pid, d + 1);
          queue.push(pid);
        }
      }
    }
    let maxDist = 0;
    for (const n of plan.nodes) {
      if (!dist.has(n.id)) dist.set(n.id, 1);
      if (dist.get(n.id) > maxDist) maxDist = dist.get(n.id);
    }

    const cols = new Map();
    for (const n of plan.nodes) {
      const colIdx = maxDist - (dist.get(n.id) || 0) + 1; // col 0 = Now anchor
      if (!cols.has(colIdx)) cols.set(colIdx, []);
      cols.get(colIdx).push(n);
    }
    const numCols = maxDist + 2;
    const colW = 192;
    const boxW = 158;
    const boxH = 54;
    const rowGap = 68;
    let maxRows = 1;
    for (const list of cols.values()) if (list.length > maxRows) maxRows = list.length;

    const svgW = Math.max(540, numCols * colW + 24);
    const svgH = Math.max(180, maxRows * rowGap + 56);
    const pos = new Map();

    const wrap = mk('div', 'wb-svg-wrap');
    const svg = svgEl('svg', {
      viewBox: `0 0 ${svgW} ${svgH}`,
      class: 'wb-flow-svg',
      role: 'img',
      'aria-label': say('backwardPlanningFlow', { count: plan.targets.length }),
    });

    // Today / Now anchor column.
    const nowY = Math.round(svgH / 2 - 22);
    svg.appendChild(svgEl('rect', { x: 12, y: nowY, width: 108, height: 44, rx: 10, class: 'wb-node-now' }));
    svg.appendChild(
      svgEl('text', { x: 66, y: nowY + 19, 'text-anchor': 'middle', class: 'wb-svg-lbl-bold' }, say('today')),
    );
    svg.appendChild(
      svgEl('text', { x: 66, y: nowY + 34, 'text-anchor': 'middle', class: 'wb-svg-lbl-sub' }, plan.today),
    );

    const colKeys = [...cols.keys()].sort((a, b) => a - b);
    for (const ck of colKeys) {
      const list = cols.get(ck);
      const x = 14 + ck * colW;
      const startY = Math.round((svgH - list.length * rowGap) / 2 + 12);
      list.forEach((n, idx) => {
        pos.set(n.id, { x, y: startY + idx * rowGap, w: boxW, h: boxH });
      });
    }

    // Draw prerequisite edges left → right (prereq → target).
    for (const e of plan.edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      const isCrit = critIds.has(e.from) && critIds.has(e.to);
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x;
      const y2 = b.y + b.h / 2;
      const mx = Math.round((x1 + x2) / 2);
      svg.appendChild(
        svgEl('path', {
          d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
          class: 'wb-edge' + (isCrit ? ' is-crit' : ''),
          fill: 'none',
        }),
      );
    }

    // Draw node boxes.
    for (const n of plan.nodes) {
      const p = pos.get(n.id);
      if (!p) continue;
      const classes = ['wb-node-group'];
      if (critIds.has(n.id)) classes.push('is-crit');
      if (n.readiness.state === 'blocked') classes.push('is-blocked');
      else if (n.readiness.state === 'met') classes.push('is-met');
      if (sharedIds.has(n.id)) classes.push('is-shared');
      if (conflictNodeIds.has(n.id)) classes.push('is-conflict');
      if (targetIds.has(n.id)) classes.push('is-target');

      const g = svgEl('g', {
        class: classes.join(' '),
        tabindex: '0',
        role: 'button',
        'aria-label': `${n.title} — ${n.readiness.label}`,
      });
      const activate = () => {
        if (onSelect) onSelect(n.store, n.raw);
      };
      g.onclick = activate;
      g.onkeydown = (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          activate();
        }
      };
      g.appendChild(svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 10, class: 'wb-node-rect' }));
      const label = n.title.length > 22 ? n.title.slice(0, 21) + '…' : n.title;
      g.appendChild(svgEl('text', { x: p.x + 10, y: p.y + 21, class: 'wb-svg-lbl-bold' }, label));
      const tags = [];
      if (sharedIds.has(n.id)) tags.push(say('shared'));
      if (n.readiness.state === 'blocked') tags.push(say('blocked'));
      else if (conflictNodeIds.has(n.id)) tags.push(say('clash'));
      else tags.push(n.readiness.label.split(' ')[0]);
      if (n.latestStart) tags.push(n.latestStart);
      g.appendChild(
        svgEl('text', { x: p.x + 10, y: p.y + 39, class: 'wb-svg-lbl-sub' }, tags.join(' · ').slice(0, 26)),
      );
      svg.appendChild(g);
    }

    wrap.appendChild(svg);
    panel.appendChild(wrap);

    const legend = mk('div', 'wb-legend');
    for (const [cls, text] of [
      ['is-crit', say('criticalPath2')],
      ['is-shared', say('sharedPrerequisiteHub')],
      ['is-blocked', say('blockedRisk')],
      ['is-met', say('alreadyMet')],
    ]) {
      const li = mk('span', 'wb-legend-item');
      li.append(mk('span', 'wb-legend-dot ' + cls), document.createTextNode(text));
      legend.appendChild(li);
    }
    panel.appendChild(legend);
    return panel;
  }

  function buildAlignmentPanel(plan, nodeById, onSelect) {
    const panel = mk('div', 'wb-panel');
    if (plan.targets.length < 2) {
      panel.appendChild(mk('p', 'mm-sub', say('selectMoreGoals')));
      return panel;
    }

    // Shared Prerequisites Matrix
    const spSec = mk('section', 'wb-align-sec');
    spSec.appendChild(
      mk('h3', 'wb-align-title', say('sharedPrerequisites', { count: plan.sharedPrerequisites.length })),
    );
    if (plan.sharedPrerequisites.length === 0) {
      spSec.appendChild(mk('p', 'mm-sub', say('noSharedPrerequisites')));
    } else {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      hr.append(mk('th', '', say('prerequisite')), mk('th', '', say('status')), mk('th', '', say('unlocksGoals')));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const sp of plan.sharedPrerequisites) {
        const node = nodeById.get(sp.id);
        const tr = document.createElement('tr');
        tr.appendChild(mk('td', '', sp.title));
        const tdSt = document.createElement('td');
        tdSt.appendChild(mk('span', 'mm-badge', sp.readiness));
        tr.appendChild(tdSt);
        tr.appendChild(mk('td', 'mm-sub', sp.label));
        tr.onclick = () => {
          if (onSelect && node) onSelect(node.store, node.raw);
        };
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      const tScroll = mk('div', 'mm-table-scroll');
      tScroll.tabIndex = 0;
      tScroll.setAttribute('role', 'region');
      tScroll.setAttribute('aria-label', say('sharedPrerequisites2'));
      tScroll.appendChild(tbl);
      spSec.appendChild(tScroll);
    }
    panel.appendChild(spSec);

    // Conflicts & Clashes
    const cfSec = mk('section', 'wb-align-sec');
    cfSec.appendChild(mk('h3', 'wb-align-title', say('conflictsClashes', { count: plan.conflicts.length })));
    if (plan.conflicts.length === 0) {
      cfSec.appendChild(mk('p', 'mm-sub', say('noContradictionsOwner')));
    } else {
      for (const cf of plan.conflicts) {
        const row = mk('div', 'wb-align-row is-conflict');
        const badgeText =
          cf.kind === 'owner_clash'
            ? say('ownerCrunch')
            : cf.kind === 'cashflow_crunch'
              ? say('cashflowCrunch')
              : say('contradiction');
        row.append(mk('span', 'mm-badge risk', badgeText), mk('span', '', cf.label));
        cfSec.appendChild(row);
      }
    }
    panel.appendChild(cfSec);

    // Reinforcements
    const rfSec = mk('section', 'wb-align-sec');
    rfSec.appendChild(mk('h3', 'wb-align-title', say('reinforcements', { count: plan.reinforcements.length })));
    if (plan.reinforcements.length === 0) {
      rfSec.appendChild(mk('p', 'mm-sub', say('noExplicitSupports')));
    } else {
      for (const rf of plan.reinforcements) {
        const row = mk('div', 'wb-align-row is-ok');
        row.append(mk('span', 'mm-badge ok', rf.type), mk('span', '', rf.label));
        rfSec.appendChild(row);
      }
    }
    panel.appendChild(rfSec);
    return panel;
  }

  function isAcceptedProposal(prop, nowItems) {
    const pTitle = String(prop?.title || '')
      .trim()
      .toLowerCase();
    for (const n of Array.isArray(nowItems) ? nowItems : []) {
      if (!n || n.source !== 'workback_proposal') continue;
      if (n.proposal_id && n.proposal_id === prop.id) return true;
      if (
        pTitle &&
        String(n.title || '')
          .trim()
          .toLowerCase() === pTitle
      ) {
        return true;
      }
    }
    return false;
  }

  function buildProposalTray(plan, nowItems, onAcceptProposal, refresh) {
    const visible = plan.proposals.filter((p) => !wbState.dismissedIds.has(p.id) && !isAcceptedProposal(p, nowItems));
    const tray = mk('section', 'wb-proposal-tray');
    const head = mk('div', 'wb-picker-head');
    head.appendChild(mk('span', 'mm-micro', say('reviewableProposalsNever', { count: visible.length })));
    tray.appendChild(head);
    if (visible.length === 0) {
      tray.appendChild(mk('p', 'mm-sub', say('noPendingProposals')));
      return tray;
    }
    for (const prop of visible) {
      const row = mk('div', 'wb-prop-row');
      const info = mk('div', 'wb-prop-info');
      const titleLine = mk('div', 'wb-prop-title-line');
      titleLine.append(mk('strong', '', prop.title), mk('span', 'mm-badge warn', say('notChecked')));
      info.append(titleLine, mk('div', 'mm-sub', prop.why));
      const fieldsRow = mk('div', 'wb-date-grid');
      fieldsRow.style.marginTop = '6px';
      const ownerInp = mk('input');
      ownerInp.type = 'text';
      ownerInp.placeholder = say('ownerOptional');
      ownerInp.value = prop.owner || '';
      ownerInp.setAttribute('aria-label', say('owner', { title: prop.title }));
      const dueInp = mk('input');
      dueInp.type = 'date';
      dueInp.value = String(prop.due || '').slice(0, 10);
      dueInp.setAttribute('aria-label', say('dueDate', { title: prop.title }));
      fieldsRow.append(ownerInp, dueInp);
      info.appendChild(fieldsRow);
      const btns = mk('div', 'mm-icon-group');
      const acceptBtn = mk('button', 'mm-icon-btn active wb-mini-btn', say('acceptAddNow'));
      acceptBtn.type = 'button';
      acceptBtn.onclick = async () => {
        if (typeof onAcceptProposal !== 'function') return;
        acceptBtn.disabled = true;
        try {
          await onAcceptProposal(
            Object.assign({}, prop, {
              owner: ownerInp.value.trim(),
              due: dueInp.value.trim(),
              trust_status: 'not checked',
            }),
          );
          wbState.dismissedIds.add(prop.id);
          refresh();
        } finally {
          acceptBtn.disabled = false;
        }
      };
      const dismissBtn = mk('button', 'mm-icon-btn wb-mini-btn', say('dismiss'));
      dismissBtn.type = 'button';
      dismissBtn.onclick = () => {
        wbState.dismissedIds.add(prop.id);
        refresh();
      };
      btns.append(acceptBtn, dismissBtn);
      row.append(info, btns);
      tray.appendChild(row);
    }
    return tray;
  }

  function renderWorkbackCard({ stores = {}, relations = [], derived = null, onSelect, onAcceptProposal } = {}) {
    const card = mk('section', 'mm-card wb-card');
    card.id = 'workbackPlannerCard';

    const renderInner = (focusTabId) => {
      card.textContent = '';
      const core = window.__TK_WORKBACK_CORE__;
      if (!core || typeof core.computeWorkbackPlan !== 'function') {
        card.appendChild(mk('h2', '', say('workBackPlanner')));
        card.appendChild(mk('p', 'mm-sub', say('workBackEngine')));
        return;
      }

      const candidates = collectCandidates(stores);
      const activeSet =
        wbState.selectedGoalIds === null
          ? new Set(candidates.filter((c) => c.active).map((c) => c.id))
          : new Set(wbState.selectedGoalIds);

      const head = mk('div', 'mm-section-head');
      const titleWrap = mk('div');
      titleWrap.append(mk('h2', '', say('workBackPlanning')), mk('span', 'mm-sub', say('planBackwardsFrom')));
      head.appendChild(titleWrap);
      card.appendChild(head);

      card.appendChild(buildGoalPicker(candidates, activeSet, () => renderInner()));

      const selectedIds = [...activeSet];
      const plan =
        candidates.length > 0 && selectedIds.length === 0
          ? {
              today: new Date().toISOString().slice(0, 10),
              targets: [],
              nodes: [],
              edges: [],
              cycles: [],
              criticalPathIds: [],
              sharedPrerequisites: [],
              conflicts: [],
              reinforcements: [],
              readiness: { counts: { met: 0, actionable: 0, gap: 0, blocked: 0, unknown: 0 } },
              adviceByCategory: { unblock_first: [], high_leverage: [], critical_path: [], clarify_unknowns: [] },
              nextSteps: [],
              proposals: [],
            }
          : core.computeWorkbackPlan({
              goalIds: candidates.length > 0 ? selectedIds : [],
              stores,
              relations,
              targetDates: wbState.targetDates,
              derived,
            });
      const nodeById = new Map(plan.nodes.map((n) => [n.id, n]));

      // Accessible ARIA tablist
      const tablist = mk('div', 'wb-tablist');
      tablist.setAttribute('role', 'tablist');
      tablist.setAttribute('aria-label', say('workBackPlan'));
      tabs().forEach(([tid, label], idx) => {
        const isSel = wbState.subTab === tid;
        const btn = mk('button', 'wb-tab' + (isSel ? ' active' : ''), label);
        btn.type = 'button';
        btn.id = `wb-tab-${tid}`;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(isSel));
        btn.setAttribute('aria-controls', `wb-panel-${tid}`);
        btn.tabIndex = isSel ? 0 : -1;
        btn.onclick = () => {
          wbState.subTab = tid;
          renderInner(`wb-tab-${tid}`);
        };
        btn.onkeydown = (ev) => {
          let nextIdx = -1;
          const [on, back] = ['ArrowRight', 'ArrowLeft'];
          const isRtl = document.documentElement?.dir === 'rtl';
          if (ev.key === (isRtl ? back : on)) nextIdx = (idx + 1) % tabs().length;
          else if (ev.key === (isRtl ? on : back)) nextIdx = (idx - 1 + tabs().length) % tabs().length;
          else if (ev.key === 'Home') nextIdx = 0;
          else if (ev.key === 'End') nextIdx = tabs().length - 1;
          if (nextIdx >= 0) {
            ev.preventDefault();
            const nextId = tabs()[nextIdx][0];
            wbState.subTab = nextId;
            renderInner(`wb-tab-${nextId}`);
          }
        };
        tablist.appendChild(btn);
      });
      card.appendChild(tablist);

      const panelWrap = mk('div', 'wb-tabpanel');
      panelWrap.id = `wb-panel-${wbState.subTab}`;
      panelWrap.setAttribute('role', 'tabpanel');
      panelWrap.setAttribute('aria-labelledby', `wb-tab-${wbState.subTab}`);
      if (wbState.subTab === 'action') panelWrap.appendChild(buildActionPlanPanel(plan, nodeById, onSelect));
      else if (wbState.subTab === 'path') panelWrap.appendChild(buildBackwardPathPanel(plan, nodeById, onSelect));
      else panelWrap.appendChild(buildAlignmentPanel(plan, nodeById, onSelect));
      card.appendChild(panelWrap);

      card.appendChild(buildProposalTray(plan, stores?.now || [], onAcceptProposal, () => renderInner()));

      if (focusTabId) {
        const el = card.querySelector(`#${focusTabId}`);
        if (el && typeof el.focus === 'function') el.focus();
      }
    };

    renderInner();
    return card;
  }

  window.__TK_WORKBACK__ = {
    renderWorkbackCard,
  };
})();
