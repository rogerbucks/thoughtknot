// Pass 4 (Data Completeness + Option C):
// Renders all remaining derived datasets generically with zero personal constants:
//   - Strategy: Outcome Specs Scorecard (19 Required/Desired), Rich Situations + 18-Parameter Catalog, Orchestrator Areas & Threads
//   - Plan & Execute: 5 Exceptions Strip, Real 8 Dependencies Table, 6 Project Tolerances Table
//   - Governance: 4 Cashflow Gates, 6 Issues, 6 Scenario Assumptions, 6 People, System Probes + Backup Matrix + Repo Stats
//   - Option C: Generic Derived Data Explorer (auto-renders ANY key in snap.derived so future JSON files appear automatically)
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmGovernanceDeep', {
    outcomeSpecsScorecard: '🎯 Outcome Specs Scorecard ({count} Floors & Targets)',
    all: 'All ({count})',
    requiredFloors: 'Required Floors ({count})',
    desiredTargets: 'Desired Targets ({count})',
    watchRisk: 'Watch / At Risk',
    code: 'Code',
    kind: 'Kind',
    outcomeSpec: 'Outcome Spec',
    threshold: 'Threshold',
    current: 'Current',
    status: 'Status',
    flexLever: 'Flex Lever',
    governanceTable: 'Governance table',
    liveSituationsActive: '📌 Live Situations ({active} Active · {dormant} Dormant)',
    whatIfLevers: '🎛 {count} What-If Levers',
    inspect: 'Inspect',
    active: 'Active',
    dormant: 'Dormant',
    trigger: 'Trigger: {summary}',
    lever: 'Lever',
    group: 'Group',
    parameter: 'Parameter',
    default: 'Default',
    confirmed: 'Confirmed',
    impactNote: 'Impact Note',
    assumed: 'Assumed',
    activeWorkspacesLive: '📡 Active topics ({workspaces}) & Live Threads ({threads})',
    tierLocalNotice: '🔒 Tier-1 Local Notice ({count})',
    thread: 'Thread',
    state: 'State',
    tags: 'Tags',
    updated: 'Updated',
    attentionExceptions: '🚨 Attention & Exceptions ({count})',
    programDependencies: '🔗 Program Dependencies ({count})',
    dependency: 'Dependency',
    needs: 'Needs',
    unlocks: 'Unlocks',
    owner: 'Owner',
    projectTolerances: '📏 Project Tolerances ({count})',
    dimension: 'Dimension',
    allowed: 'Allowed',
    escalationTrigger: 'Escalation Trigger',
    cashflowDecisionGates: '🚧 Cashflow & Decision Gates ({count})',
    stage: 'Stage',
    gate: 'Gate',
    window: 'Window',
    budgetNote: 'Budget Note',
    openIssuesLog: '🔥 Open Issues Log ({count})',
    issue: 'Issue',
    severity: 'Severity',
    impactResolution: 'Impact & Resolution',
    scenarioAssumptions: '📐 Scenario Assumptions ({count})',
    base: 'Base',
    stress: 'Stress',
    lean: 'Lean',
    impact: 'Impact',
    yes: 'Yes',
    peopleResponsibilities: '👥 People & Responsibilities ({count})',
    person: 'Person',
    relationship: 'Relationship',
    rolesMissionsContracts: 'Roles / Missions / Contracts',
    notes: 'Notes',
    systemHealthLive: '🛡 System Health, Live Probes, Backups & Repos',
    githubRepos: 'GitHub Repos',
    publicRepos: 'Public Repos',
    privateRepos: 'Private Repos',
    localOnlyDev: 'Local-Only Dev',
    branchDirty: '{branch} ({count} dirty)',
    present: 'present',
    missing: 'missing',
    storeAsset: 'Store / Asset',
    location: 'Location',
    hostLoss: 'Host Loss',
    toolExit: 'Tool Exit',
    backupSnapshots: 'Backup snapshots',
    derivedDataExplorer: '🔍 Derived Data Explorer ({count} Live Datasets)',
    autoDiscoversEvery: 'Auto-discovers every key from GET /v1/derived — future JSON files appear here automatically',
    filterRows: 'Filter {count} rows in {dataset}…',
    records: '{dataset} records',
    showingFirstMatching: 'Showing first 100 of {count} matching rows.',
  });
  const { choiceName, dataName } = window.__TK_WORDS__.names;

  const gdState = {
    specFilter: 'all', // 'all' | 'required' | 'desired' | 'attention'
    showParamCatalog: false,
    explorerKey: null,
    explorerQuery: '',
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const wrapScroll = (tbl, label) => {
    const w = mk('div', 'mm-table-scroll');
    w.tabIndex = 0;
    w.setAttribute('role', 'region');
    if (label) w.setAttribute('aria-label', label);
    w.appendChild(tbl);
    return w;
  };
  function badgeCls(status) {
    const s = String(status || '').toLowerCase();
    if (
      s.includes('risk') ||
      s.includes('crit') ||
      s.includes('high') ||
      s.includes('fail') ||
      s.includes('red') ||
      s.includes('block')
    )
      return 'risk';
    if (
      s.includes('watch') ||
      s.includes('warn') ||
      s.includes('med') ||
      s.includes('amber') ||
      s.includes('gated') ||
      s.includes('open')
    )
      return 'warn';
    if (
      s.includes('achiev') ||
      s.includes('ok') ||
      s.includes('green') ||
      s.includes('pass') ||
      s.includes('done') ||
      s.includes('resolv') ||
      s.includes('active') ||
      s.includes('healthy')
    )
      return 'ok';
    return 'brand';
  }
  function proofVal(proofId, text) {
    if (window.__TK_PROOF__ && proofId) return window.__TK_PROOF__.createProofTrigger(proofId, text);
    return mk('span', '', text);
  }
  const rerender = () => {
    if (window.__TK_RERENDER__) window.__TK_RERENDER__();
  };

  /** 1. Strategy: Outcome Specs Scorecard (19 Required & Desired specs) */
  function renderOutcomeSpecsCard({ derived }) {
    const specs = derived && Array.isArray(derived.outcome_specs) ? derived.outcome_specs : [];
    if (!specs.length) return null;
    const sum = (derived && derived.outcome_specs_summary) || {};
    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    head.appendChild(mk('h2', '', say('outcomeSpecsScorecard', { count: specs.length })));
    const filters = mk('div', 'mm-icon-group');
    for (const [k, lbl] of [
      ['all', say('all', { count: specs.length })],
      [
        'required',
        say('requiredFloors', { count: sum.required_count || specs.filter((s) => s.kind === 'required').length }),
      ],
      [
        'desired',
        say('desiredTargets', { count: sum.desired_count || specs.filter((s) => s.kind === 'desired').length }),
      ],
      ['attention', say('watchRisk')],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (gdState.specFilter === k ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        gdState.specFilter = k;
        rerender();
      };
      filters.appendChild(b);
    }
    head.appendChild(filters);
    card.appendChild(head);

    const rows = specs.filter((s) => {
      if (gdState.specFilter === 'required') return String(s.kind).toLowerCase() === 'required';
      if (gdState.specFilter === 'desired') return String(s.kind).toLowerCase() === 'desired';
      if (gdState.specFilter === 'attention') {
        const st = String(s.status || '').toLowerCase();
        return st.includes('watch') || st.includes('risk') || st.includes('red') || st.includes('amber');
      }
      return true;
    });

    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of [
      say('code'),
      say('kind'),
      say('outcomeSpec'),
      say('threshold'),
      say('current'),
      say('status'),
      say('flexLever'),
    ])
      hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const s of rows) {
      const tr = document.createElement('tr');
      const cCode = document.createElement('td');
      cCode.appendChild(proofVal(s.id, s.code || s.id));
      const cKind = document.createElement('td');
      cKind.appendChild(
        mk('span', 'mm-badge ' + (s.kind === 'required' ? 'risk' : 'brand'), choiceName(s.kind || 'spec')),
      );
      const cSt = document.createElement('td');
      cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(s.status), choiceName(s.status) || '—'));
      tr.append(
        cCode,
        cKind,
        mk('td', '', s.title || s.id),
        mk('td', 'mm-mono', s.threshold || '—'),
        mk('td', 'mm-mono', s.current || '—'),
        cSt,
        mk('td', 'mm-sub', s.flex_lever || s.why || ''),
      );
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    card.appendChild(wrapScroll(tbl, say('governanceTable')));
    return card;
  }

  /** 2. Strategy: Rich Situations + 18-Parameter What-If Lever Catalog */
  function renderRichSituationsCard({ derived }) {
    const sits = derived && derived.situations;
    if (!sits || typeof sits !== 'object') return null;
    const active = Array.isArray(sits.active) ? sits.active : [];
    const dormant = Array.isArray(sits.dormant) ? sits.dormant : [];
    const params = Array.isArray(sits.parameter_catalog) ? sits.parameter_catalog : [];
    if (!active.length && !dormant.length && !params.length) return null;

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    head.appendChild(mk('h2', '', say('liveSituationsActive', { active: active.length, dormant: dormant.length })));
    if (params.length) {
      const btn = mk(
        'button',
        'mm-icon-btn' + (gdState.showParamCatalog ? ' active' : ''),
        say('whatIfLevers', { count: params.length }),
      );
      btn.type = 'button';
      btn.onclick = () => {
        gdState.showParamCatalog = !gdState.showParamCatalog;
        rerender();
      };
      head.appendChild(btn);
    }
    card.appendChild(head);

    for (const s of [...active, ...dormant]) {
      const box = mk('div', 'mm-well');
      box.style.cssText = 'cursor:default;display:flex;flex-direction:column;gap:6px;';
      const top = mk('div', 'mm-section-head');
      top.style.marginBottom = '0';
      const titleWrap = mk('div', 'mm-icon-group');
      titleWrap.appendChild(mk('strong', '', `${s.icon || '📌'} ${s.title || s.id}`));
      titleWrap.appendChild(proofVal(s.id, say('inspect')));
      top.appendChild(titleWrap);
      top.appendChild(
        mk(
          'span',
          'mm-badge ' + badgeCls(s.severity || (s.active ? 'warn' : 'ok')),
          s.active ? s.severity || say('active') : say('dormant'),
        ),
      );
      box.appendChild(top);
      if (s.summary) box.appendChild(mk('div', 'mm-sub', s.summary));
      if (s.trigger_summary) box.appendChild(mk('div', 'mm-mono', say('trigger', { summary: s.trigger_summary })));
      if (Array.isArray(s.levers) && s.levers.length) {
        const lRow = mk('div', 'mm-icon-group');
        for (const lv of s.levers.slice(0, 4)) {
          lRow.appendChild(
            mk('span', 'mm-badge brand', typeof lv === 'string' ? lv : lv.label || lv.title || lv.id || say('lever')),
          );
        }
        box.appendChild(lRow);
      }
      card.appendChild(box);
    }

    if (gdState.showParamCatalog && params.length) {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('group'), say('parameter'), say('default'), say('confirmed'), say('impactNote')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const p of params) {
        const tr = document.createElement('tr');
        const cConf = document.createElement('td');
        cConf.appendChild(
          mk('span', 'mm-badge ' + (p.confirmed ? 'ok' : 'warn'), p.confirmed ? say('confirmed') : say('assumed')),
        );
        tr.append(
          mk('td', 'mm-sub', p.group_label || p.group || '—'),
          mk('td', '', p.label || p.id),
          mk('td', 'mm-mono', String(p.default_value ?? '—')),
          cConf,
          mk('td', 'mm-sub', p.impact_note || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
    }
    return card;
  }

  /** 3. Strategy: Orchestrator Projects, Mailboxes & Live Threads */
  function renderOrchestratorCard({ derived }) {
    const orch = derived && derived.orchestrator;
    if (!orch || !orch.enabled) return null;
    const projects = Array.isArray(orch.projects) ? orch.projects : [];
    const threads = Array.isArray(orch.live_threads) ? orch.live_threads : [];
    if (!projects.length && !threads.length) return null;

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    head.appendChild(
      mk('h2', '', say('activeWorkspacesLive', { workspaces: projects.length, threads: threads.length })),
    );
    const t1 = orch.tier1_mailbox_notice;
    if (t1 && t1.unread_count) {
      head.appendChild(mk('span', 'mm-badge risk', say('tierLocalNotice', { count: t1.unread_count })));
    }
    card.appendChild(head);

    if (threads.length) {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('thread'), say('state'), say('tags'), say('updated')]) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const t of threads) {
        const tr = document.createElement('tr');
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(t.runState), t.runState || '—'));
        tr.append(
          mk('td', '', t.title || t.id),
          cSt,
          mk('td', 'mm-sub', Array.isArray(t.tags) ? t.tags.join(', ') : ''),
          mk('td', 'mm-mono', String(t.updateTime || '').slice(0, 16)),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
    }
    return card;
  }

  /** 4. Plan & Execute: Exceptions + Real Dependencies (8) + Project Tolerances (6) */
  function renderPlanDeepCards({ derived }) {
    const frag = document.createDocumentFragment();
    const excs = derived && Array.isArray(derived.exceptions) ? derived.exceptions : [];
    if (excs.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
      card.appendChild(mk('h2', '', say('attentionExceptions', { count: excs.length })));
      const bar = mk('div', 'mm-icon-group');
      for (const ex of excs) {
        bar.appendChild(mk('span', 'mm-badge ' + badgeCls(ex.severity), `${ex.label || ex.kind}`));
      }
      card.appendChild(bar);
      frag.appendChild(card);
    }

    const lenses = (derived && derived.lenses) || {};
    const deps = Array.isArray(lenses.dependencies) ? lenses.dependencies : [];
    if (deps.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', say('programDependencies', { count: deps.length })));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('dependency'), say('needs'), say('unlocks'), say('owner'), say('status')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const d of deps) {
        const tr = document.createElement('tr');
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(d.status), choiceName(d.status) || '—'));
        tr.append(
          mk('td', '', d.label || d.id),
          mk('td', 'mm-sub', Array.isArray(d.needs) ? d.needs.join(', ') : d.needs || '—'),
          mk('td', 'mm-sub', Array.isArray(d.unlocks) ? d.unlocks.join(', ') : d.unlocks || '—'),
          mk('td', 'mm-sub', d.owner || '—'),
          cSt,
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
      frag.appendChild(card);
    }

    const tols = Array.isArray(lenses.project_tolerances) ? lenses.project_tolerances : [];
    if (tols.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', say('projectTolerances', { count: tols.length })));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('dimension'), say('allowed'), say('current'), say('status'), say('escalationTrigger')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const t of tols) {
        const tr = document.createElement('tr');
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(t.status), choiceName(t.status) || '—'));
        tr.append(
          mk('td', '', t.dimension || t.id),
          mk('td', 'mm-mono', t.allowed || '—'),
          mk('td', 'mm-mono', t.current || '—'),
          cSt,
          mk('td', 'mm-sub', t.trigger || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
      frag.appendChild(card);
    }
    return frag;
  }

  /** 5. Governance: Gates (4), Issues (6), Scenario Assumptions (6), People (6), Probes/Backups/Repos */
  function renderGovernanceDeepCards({ derived }) {
    const frag = document.createDocumentFragment();
    const lenses = (derived && derived.lenses) || {};

    const gates = Array.isArray(lenses.cashflow_gates) ? lenses.cashflow_gates : [];
    if (gates.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', say('cashflowDecisionGates', { count: gates.length })));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('stage'), say('gate'), say('window'), say('status'), say('budgetNote'), say('unlocks')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const g of gates) {
        const tr = document.createElement('tr');
        const cTitle = document.createElement('td');
        cTitle.appendChild(proofVal(g.id, g.title || dataName(g.gate) || g.id));
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(g.status), choiceName(g.status) || '—'));
        tr.append(
          mk('td', 'mm-mono', choiceName(g.stage) || '—'),
          cTitle,
          mk('td', 'mm-mono', g.target_window || g.window || '—'),
          cSt,
          mk('td', 'mm-sub', dataName(g.budget_note) || ''),
          mk('td', 'mm-sub', g.unlocks || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
      frag.appendChild(card);
    }

    const issues = Array.isArray(lenses.issues) ? lenses.issues : [];
    if (issues.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', say('openIssuesLog', { count: issues.length })));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('issue'), say('severity'), say('status'), say('owner'), say('impactResolution')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const i of issues) {
        const tr = document.createElement('tr');
        const cSev = document.createElement('td');
        cSev.appendChild(mk('span', 'mm-badge ' + badgeCls(i.severity), choiceName(i.severity) || '—'));
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(i.status), choiceName(i.status) || '—'));
        tr.append(
          mk('td', '', i.title || i.id),
          cSev,
          cSt,
          mk('td', 'mm-sub', i.owner || '—'),
          mk('td', 'mm-sub', [i.impact, i.resolution].filter(Boolean).join(' · ')),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
      frag.appendChild(card);
    }

    const scenAssump = Array.isArray(lenses.scenario_assumptions) ? lenses.scenario_assumptions : [];
    if (scenAssump.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', say('scenarioAssumptions', { count: scenAssump.length })));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('parameter'), say('base'), say('stress'), say('lean'), say('confirmed'), say('impact')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const a of scenAssump) {
        const tr = document.createElement('tr');
        const cC = document.createElement('td');
        cC.appendChild(
          mk('span', 'mm-badge ' + (a.confirmed ? 'ok' : 'warn'), a.confirmed ? say('yes') : say('assumed')),
        );
        tr.append(
          mk('td', '', dataName(a.parameter) || a.id),
          mk('td', 'mm-mono', dataName(String(a.base ?? '—'))),
          mk('td', 'mm-mono', dataName(String(a.stress ?? '—'))),
          mk('td', 'mm-mono', dataName(String(a.lean_mode ?? '—'))),
          cC,
          mk('td', 'mm-sub', dataName(a.impact_note) || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
      frag.appendChild(card);
    }

    const ppl = derived && derived.people && Array.isArray(derived.people.items) ? derived.people.items : [];
    if (ppl.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', say('peopleResponsibilities', { count: ppl.length })));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('person'), say('relationship'), say('status'), say('rolesMissionsContracts'), say('notes')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const p of ppl) {
        const tr = document.createElement('tr');
        const cN = document.createElement('td');
        cN.appendChild(proofVal(p.id, p.name || p.id));
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(p.status), choiceName(p.status || 'active')));
        tr.append(
          cN,
          mk('td', 'mm-sub', p.relationship || '—'),
          cSt,
          mk('td', 'mm-mono', `${p.roles_count || 0}R · ${p.missions_count || 0}M · ${p.contracts_count || 0}C`),
          mk('td', 'mm-sub', p.notes || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, say('governanceTable')));
      frag.appendChild(card);
    }

    // System Health: Live Probes + Backup Matrix + Repo Stats
    const probes = (derived && derived.probes) || {};
    const backups = derived && Array.isArray(derived.backup_matrix) ? derived.backup_matrix : [];
    const rStats = (derived && derived.repo_stats) || null;
    if (Object.keys(probes).length || backups.length || rStats) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
      card.appendChild(mk('h2', '', say('systemHealthLive')));
      if (rStats) {
        const wells = mk('div', 'mm-wells');
        for (const [lbl, val] of [
          [say('githubRepos'), rStats.total_github || 0],
          [say('publicRepos'), rStats.public_count || 0],
          [say('privateRepos'), rStats.private_count || 0],
          [say('localOnlyDev'), rStats.local_only_count || 0],
        ]) {
          const w = mk('div', 'mm-well');
          w.style.cursor = 'default';
          w.append(mk('div', 'mm-micro', lbl), mk('div', 'mm-kpi-val', String(val)));
          wells.appendChild(w);
        }
        card.appendChild(wells);
      }
      if (Object.keys(probes).length) {
        const pBar = mk('div', 'mm-icon-group');
        for (const [k, v] of Object.entries(probes)) {
          const ok = v && (v.exists === true || v.status === 'online' || v.status === 'ok');
          const detail =
            v &&
            (v.branch
              ? v.dirty_count
                ? say('branchDirty', { branch: v.branch, count: v.dirty_count })
                : v.branch
              : v.status || say(v.exists ? 'present' : 'missing'));
          pBar.appendChild(mk('span', 'mm-badge ' + (ok ? 'ok' : 'warn'), `${k}: ${detail}`));
        }
        card.appendChild(pBar);
      }
      if (backups.length) {
        const btbl = mk('table', 'mm-table');
        const thead = document.createElement('thead');
        const hr = document.createElement('tr');
        for (const h of [say('storeAsset'), say('location'), say('hostLoss'), say('toolExit')])
          hr.appendChild(mk('th', '', h));
        thead.appendChild(hr);
        btbl.appendChild(thead);
        const tbody = document.createElement('tbody');
        for (const b of backups) {
          const tr = document.createElement('tr');
          tr.append(
            mk('td', '', b.name || '—'),
            mk('td', 'mm-mono', b.location || '—'),
            mk('td', 'mm-sub', `${b.macDies || ''} ${b.macNote || ''}`.trim()),
            mk('td', 'mm-sub', `${b.leaveAgy || ''} ${b.agyNote || ''}`.trim()),
          );
          tbody.appendChild(tr);
        }
        btbl.appendChild(tbody);
        card.appendChild(wrapScroll(btbl, say('backupSnapshots')));
      }
      frag.appendChild(card);
    }

    return frag;
  }

  /** 6. Option C: Generic Auto-Rendering Derived Data Explorer (future-proof for ANY JSON key) */
  function renderDerivedDataExplorer({ derived }) {
    if (!derived || typeof derived !== 'object') return null;
    const keys = Object.keys(derived).sort();
    if (!keys.length) return null;

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    const hL = mk('div');
    hL.appendChild(mk('h2', '', say('derivedDataExplorer', { count: keys.length })));
    hL.appendChild(mk('div', 'mm-sub', say('autoDiscoversEvery')));
    head.appendChild(hL);
    card.appendChild(head);

    const pills = mk('div', 'mm-icon-group');
    for (const k of keys) {
      const v = derived[k];
      const countTag = Array.isArray(v)
        ? ` (${v.length})`
        : v && typeof v === 'object'
          ? ` {${Object.keys(v).length}}`
          : '';
      const b = mk('button', 'mm-icon-btn' + (gdState.explorerKey === k ? ' active' : ''), `${k}${countTag}`);
      b.type = 'button';
      b.onclick = () => {
        gdState.explorerKey = gdState.explorerKey === k ? null : k;
        gdState.explorerQuery = '';
        rerender();
      };
      pills.appendChild(b);
    }
    card.appendChild(pills);

    if (gdState.explorerKey && Object.prototype.hasOwnProperty.call(derived, gdState.explorerKey)) {
      const val = derived[gdState.explorerKey];
      const rows = Array.isArray(val) ? val : val && Array.isArray(val.items) ? val.items : null;
      if (rows && rows.length && typeof rows[0] === 'object' && rows[0] !== null) {
        const cols = Array.from(new Set(rows.slice(0, 10).flatMap((r) => Object.keys(r || {})))).slice(0, 8);
        const inp = document.createElement('input');
        inp.type = 'search';
        inp.dataset.tkSearchId = 'gov-explorer';
        inp.placeholder = say('filterRows', { count: rows.length, dataset: gdState.explorerKey });
        inp.value = gdState.explorerQuery;
        inp.oninput = () => {
          gdState.explorerQuery = inp.value;
          rerender();
        };
        card.appendChild(inp);

        const q = gdState.explorerQuery.trim().toLowerCase();
        const filtered = q ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q)) : rows;
        const wrap = mk('div', 'mm-table-scroll');
        wrap.tabIndex = 0;
        wrap.setAttribute('role', 'region');
        wrap.setAttribute('aria-label', say('records', { dataset: gdState.explorerKey }));
        wrap.style.cssText =
          'overflow-x:auto;max-height:380px;overflow-y:auto;border:1px solid var(--mm-border);border-radius:calc(10px * var(--tk-corner, 1));';
        const tbl = mk('table', 'mm-table');
        const thead = document.createElement('thead');
        const hr = document.createElement('tr');
        for (const c of cols) hr.appendChild(mk('th', '', c));
        thead.appendChild(hr);
        tbl.appendChild(thead);
        const tbody = document.createElement('tbody');
        for (const r of filtered.slice(0, 100)) {
          const tr = document.createElement('tr');
          for (const c of cols) {
            const cell = r[c];
            const txt =
              cell && typeof cell === 'object' ? JSON.stringify(cell).slice(0, 80) : String(cell ?? '—').slice(0, 100);
            tr.appendChild(mk('td', 'mm-sub', txt));
          }
          tbody.appendChild(tr);
        }
        tbl.appendChild(tbody);
        wrap.appendChild(tbl);
        card.appendChild(wrap);
        if (filtered.length > 100)
          card.appendChild(mk('div', 'mm-sub', say('showingFirstMatching', { count: filtered.length })));
      } else {
        const pre = mk('pre', 'mm-mono', JSON.stringify(val, null, 2).slice(0, 12000));
        pre.style.cssText =
          'max-height:360px;overflow:auto;background:var(--mm-well);padding:10px;border-radius:calc(10px * var(--tk-corner, 1));margin:0;';
        card.appendChild(pre);
      }
    }
    return card;
  }

  window.__TK_GOV_DEEP__ = {
    renderOutcomeSpecsCard,
    renderRichSituationsCard,
    renderOrchestratorCard,
    renderPlanDeepCards,
    renderGovernanceDeepCards,
    renderDerivedDataExplorer,
  };
})();
