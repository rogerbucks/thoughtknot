// Pass 4 (Data Completeness + Option C):
// Renders all remaining derived datasets generically with zero personal constants:
//   - Strategy: Outcome Specs Scorecard (19 Required/Desired), Rich Situations + 18-Parameter Catalog, Orchestrator Areas & Threads
//   - Plan & Execute: 5 Exceptions Strip, Real 8 Dependencies Table, 6 Project Tolerances Table
//   - Governance: 4 Cashflow Gates, 6 Issues, 6 Scenario Assumptions, 6 People, System Probes + Backup Matrix + Repo Stats
//   - Option C: Generic Derived Data Explorer (auto-renders ANY key in snap.derived so future JSON files appear automatically)
(function () {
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
    head.appendChild(mk('h2', '', `🎯 Outcome Specs Scorecard (${specs.length} Floors & Targets)`));
    const filters = mk('div', 'mm-icon-group');
    for (const [k, lbl] of [
      ['all', `All (${specs.length})`],
      ['required', `Required Floors (${sum.required_count || specs.filter((s) => s.kind === 'required').length})`],
      ['desired', `Desired Targets (${sum.desired_count || specs.filter((s) => s.kind === 'desired').length})`],
      ['attention', 'Watch / At Risk'],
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
    for (const h of ['Code', 'Kind', 'Outcome Spec', 'Threshold', 'Current', 'Status', 'Flex Lever'])
      hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const s of rows) {
      const tr = document.createElement('tr');
      const cCode = document.createElement('td');
      cCode.appendChild(proofVal(s.id, s.code || s.id));
      const cKind = document.createElement('td');
      cKind.appendChild(mk('span', 'mm-badge ' + (s.kind === 'required' ? 'risk' : 'brand'), s.kind || 'spec'));
      const cSt = document.createElement('td');
      cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(s.status), s.status || '—'));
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
    card.appendChild(wrapScroll(tbl, 'Governance table'));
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
    head.appendChild(mk('h2', '', `📌 Live Situations (${active.length} Active · ${dormant.length} Dormant)`));
    if (params.length) {
      const btn = mk(
        'button',
        'mm-icon-btn' + (gdState.showParamCatalog ? ' active' : ''),
        `🎛 ${params.length} What-If Levers`,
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
      titleWrap.appendChild(proofVal(s.id, 'Inspect'));
      top.appendChild(titleWrap);
      top.appendChild(
        mk(
          'span',
          'mm-badge ' + badgeCls(s.severity || (s.active ? 'warn' : 'ok')),
          s.active ? s.severity || 'Active' : 'Dormant',
        ),
      );
      box.appendChild(top);
      if (s.summary) box.appendChild(mk('div', 'mm-sub', s.summary));
      if (s.trigger_summary) box.appendChild(mk('div', 'mm-mono', `Trigger: ${s.trigger_summary}`));
      if (Array.isArray(s.levers) && s.levers.length) {
        const lRow = mk('div', 'mm-icon-group');
        for (const lv of s.levers.slice(0, 4)) {
          lRow.appendChild(
            mk('span', 'mm-badge brand', typeof lv === 'string' ? lv : lv.label || lv.title || lv.id || 'Lever'),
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
      for (const h of ['Group', 'Parameter', 'Default', 'Confirmed', 'Impact Note']) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const p of params) {
        const tr = document.createElement('tr');
        const cConf = document.createElement('td');
        cConf.appendChild(
          mk('span', 'mm-badge ' + (p.confirmed ? 'ok' : 'warn'), p.confirmed ? 'Confirmed' : 'Assumed'),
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
      card.appendChild(wrapScroll(tbl, 'Governance table'));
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
    head.appendChild(mk('h2', '', `📡 Active Workspaces (${projects.length}) & Live Threads (${threads.length})`));
    const t1 = orch.tier1_mailbox_notice;
    if (t1 && t1.unread_count) {
      head.appendChild(mk('span', 'mm-badge risk', `🔒 Tier-1 Local Notice (${t1.unread_count})`));
    }
    card.appendChild(head);

    if (threads.length) {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Thread', 'State', 'Tags', 'Updated']) hr.appendChild(mk('th', '', h));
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
      card.appendChild(wrapScroll(tbl, 'Governance table'));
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
      card.appendChild(mk('h2', '', `🚨 Attention & Exceptions (${excs.length})`));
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
      card.appendChild(mk('h2', '', `🔗 Program Dependencies (${deps.length})`));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Dependency', 'Needs', 'Unlocks', 'Owner', 'Status']) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const d of deps) {
        const tr = document.createElement('tr');
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(d.status), d.status || '—'));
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
      card.appendChild(wrapScroll(tbl, 'Governance table'));
      frag.appendChild(card);
    }

    const tols = Array.isArray(lenses.project_tolerances) ? lenses.project_tolerances : [];
    if (tols.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', `📏 Project Tolerances (${tols.length})`));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Dimension', 'Allowed', 'Current', 'Status', 'Escalation Trigger'])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const t of tols) {
        const tr = document.createElement('tr');
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(t.status), t.status || '—'));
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
      card.appendChild(wrapScroll(tbl, 'Governance table'));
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
      card.appendChild(mk('h2', '', `🚧 Cashflow & Decision Gates (${gates.length})`));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Stage', 'Gate', 'Window', 'Status', 'Budget Note', 'Unlocks']) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const g of gates) {
        const tr = document.createElement('tr');
        const cTitle = document.createElement('td');
        cTitle.appendChild(proofVal(g.id, g.title || g.gate || g.id));
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(g.status), g.status || '—'));
        tr.append(
          mk('td', 'mm-mono', g.stage || '—'),
          cTitle,
          mk('td', 'mm-mono', g.target_window || g.window || '—'),
          cSt,
          mk('td', 'mm-sub', g.budget_note || ''),
          mk('td', 'mm-sub', g.unlocks || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, 'Governance table'));
      frag.appendChild(card);
    }

    const issues = Array.isArray(lenses.issues) ? lenses.issues : [];
    if (issues.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', `🔥 Open Issues Log (${issues.length})`));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Issue', 'Severity', 'Status', 'Owner', 'Impact & Resolution']) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const i of issues) {
        const tr = document.createElement('tr');
        const cSev = document.createElement('td');
        cSev.appendChild(mk('span', 'mm-badge ' + badgeCls(i.severity), i.severity || '—'));
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(i.status), i.status || '—'));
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
      card.appendChild(wrapScroll(tbl, 'Governance table'));
      frag.appendChild(card);
    }

    const scenAssump = Array.isArray(lenses.scenario_assumptions) ? lenses.scenario_assumptions : [];
    if (scenAssump.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', `📐 Scenario Assumptions (${scenAssump.length})`));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Parameter', 'Base', 'Stress', 'Lean', 'Confirmed', 'Impact']) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const a of scenAssump) {
        const tr = document.createElement('tr');
        const cC = document.createElement('td');
        cC.appendChild(mk('span', 'mm-badge ' + (a.confirmed ? 'ok' : 'warn'), a.confirmed ? 'Yes' : 'Assumed'));
        tr.append(
          mk('td', '', a.parameter || a.id),
          mk('td', 'mm-mono', String(a.base ?? '—')),
          mk('td', 'mm-mono', String(a.stress ?? '—')),
          mk('td', 'mm-mono', String(a.lean_mode ?? '—')),
          cC,
          mk('td', 'mm-sub', a.impact_note || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, 'Governance table'));
      frag.appendChild(card);
    }

    const ppl = derived && derived.people && Array.isArray(derived.people.items) ? derived.people.items : [];
    if (ppl.length) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
      card.appendChild(mk('h2', '', `👥 People & Responsibilities (${ppl.length})`));
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Person', 'Relationship', 'Status', 'Roles / Missions / Contracts', 'Notes'])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const p of ppl) {
        const tr = document.createElement('tr');
        const cN = document.createElement('td');
        cN.appendChild(proofVal(p.id, p.name || p.id));
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(p.status), p.status || 'active'));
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
      card.appendChild(wrapScroll(tbl, 'Governance table'));
      frag.appendChild(card);
    }

    // System Health: Live Probes + Backup Matrix + Repo Stats
    const probes = (derived && derived.probes) || {};
    const backups = derived && Array.isArray(derived.backup_matrix) ? derived.backup_matrix : [];
    const rStats = (derived && derived.repo_stats) || null;
    if (Object.keys(probes).length || backups.length || rStats) {
      const card = mk('section', 'mm-card');
      card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
      card.appendChild(mk('h2', '', '🛡 System Health, Live Probes, Backups & Repos'));
      if (rStats) {
        const wells = mk('div', 'mm-wells');
        for (const [lbl, val] of [
          ['GitHub Repos', rStats.total_github || 0],
          ['Public Repos', rStats.public_count || 0],
          ['Private Repos', rStats.private_count || 0],
          ['Local-Only Dev', rStats.local_only_count || 0],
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
              ? `${v.branch}${v.dirty_count ? ` (${v.dirty_count} dirty)` : ''}`
              : v.status || (v.exists ? 'present' : 'missing'));
          pBar.appendChild(mk('span', 'mm-badge ' + (ok ? 'ok' : 'warn'), `${k}: ${detail}`));
        }
        card.appendChild(pBar);
      }
      if (backups.length) {
        const btbl = mk('table', 'mm-table');
        const thead = document.createElement('thead');
        const hr = document.createElement('tr');
        for (const h of ['Store / Asset', 'Location', 'Host Loss', 'Tool Exit']) hr.appendChild(mk('th', '', h));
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
        card.appendChild(wrapScroll(btbl, 'Backup snapshots'));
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
    hL.appendChild(mk('h2', '', `🔍 Derived Data Explorer (${keys.length} Live Datasets)`));
    hL.appendChild(
      mk(
        'div',
        'mm-sub',
        'Auto-discovers every key from GET /v1/derived — future JSON files appear here automatically',
      ),
    );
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
        inp.placeholder = `Filter ${rows.length} rows in ${gdState.explorerKey}…`;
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
        wrap.setAttribute('aria-label', `${gdState.explorerKey} records`);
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
          card.appendChild(mk('div', 'mm-sub', `Showing first 100 of ${filtered.length} matching rows.`));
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
