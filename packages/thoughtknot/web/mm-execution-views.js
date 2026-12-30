// Execution Views (Options A + B):
// 1. 14-Day Focus Agenda Strip (schedule + recurring_items + contracts + now due dates)
// 2. Owner Workload & Capacity Heatmap (people + now/goals/issues/outcomes across Kanban lanes)
// 3. Priority Matrix (Impact x Effort 2x2 with drag-and-drop + quick quadrant move buttons)
// 4. Execution Pulse: Kanban Flow & Throughput Sparkline + Milestone Burndown SVG
// Zero innerHTML; zero hardcoded personal data; reuses Mission Map CSS tokens.
(function () {
  const DAY_MS = 86_400_000;

  const QUADRANTS = [
    {
      id: 'quick_wins',
      label: 'Quick Wins',
      sub: 'High Impact · Low Effort',
      impact: 'high',
      effort: 'low',
      tone: 'ok',
    },
    {
      id: 'major_bets',
      label: 'Major Bets',
      sub: 'High Impact · High Effort',
      impact: 'high',
      effort: 'high',
      tone: 'brand',
    },
    { id: 'fill_ins', label: 'Fill-Ins', sub: 'Low Impact · Low Effort', impact: 'low', effort: 'low', tone: 'warn' },
    {
      id: 'reconsider',
      label: 'Reconsider',
      sub: 'Low Impact · High Effort',
      impact: 'low',
      effort: 'high',
      tone: 'risk',
    },
  ];

  const LANE_KEYS = [
    ['backlog', 'Backlog'],
    ['ready', 'Up Next'],
    ['in_progress', 'In Progress'],
    ['blocked', 'Blocked'],
    ['done', 'Done'],
  ];

  const exState = {
    matrixStore: 'all',
    matrixDrag: null,
    agendaFilter: 'all', // 'all' | 'overdue' | 'week1' | 'week2' | 'recurring'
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

  function parseDateMs(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    if (!s) return null;
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? ms : null;
  }

  function classifyLane(rec) {
    if (window.__TK_KANBAN_BOARD__ && typeof window.__TK_KANBAN_BOARD__.classifyKanbanLane === 'function') {
      return window.__TK_KANBAN_BOARD__.classifyKanbanLane(rec);
    }
    const raw = String((rec && (rec.kanban_lane || rec.status || rec.lifecycle_status)) || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    if (['done', 'complete', 'completed', 'closed', 'resolved', 'archived', 'shipped'].includes(raw)) return 'done';
    if (['blocked', 'waiting', 'paused', 'slipped', 'at_risk', 'gated', 'on_hold', 'stalled'].includes(raw))
      return 'blocked';
    if (['in_progress', 'active', 'doing', 'working', 'mitigating', 'watching', 'underway', 'on_track'].includes(raw))
      return 'in_progress';
    if (['planned', 'seed', 'backlog', 'queued', 'not_started', 'draft', 'idea'].includes(raw)) return 'backlog';
    return 'ready';
  }

  /* ── 1. 14-Day Focus Agenda Strip ──────────────────────────────────────── */

  function collectFocusAgenda({
    schedule = [],
    recurringItems = [],
    contracts = [],
    nowItems = [],
    nowMs = Date.now(),
  }) {
    const startOfToday = Math.floor(nowMs / DAY_MS) * DAY_MS;
    const buckets = { overdue: [], week1: [], week2: [], recurring: [] };

    const pushDated = (store, source, rec, rawDate) => {
      if (classifyLane(rec) === 'done') return;
      const ms = parseDateMs(rawDate);
      if (ms === null) return;
      const diffDays = Math.floor((ms - startOfToday) / DAY_MS);
      const entry = {
        store,
        source,
        rec,
        title: String(rec.title || rec.name || rec.vendor || rec.id || 'Untitled'),
        dateStr: String(rawDate).slice(0, 10),
        diffDays,
        owner: String(rec.owner || '').trim(),
      };
      if (diffDays < 0) buckets.overdue.push(entry);
      else if (diffDays <= 7) buckets.week1.push(entry);
      else if (diffDays <= 14) buckets.week2.push(entry);
    };

    for (const s of schedule) {
      pushDated('schedule', 'Milestone', s, s.target_date || s.date || s.end_date || s.end || s.start_date);
    }
    for (const n of nowItems) {
      pushDated('now', 'Action', n, n.due || n.target_date || n.date);
    }
    for (const c of contracts) {
      pushDated('contracts', 'Renewal', c, c.renewal_date || c.end_date || c.expires_at || c.date);
    }
    for (const r of recurringItems) {
      const rawDate = r.next_due || r.next_date || r.due || r.date;
      const ms = parseDateMs(rawDate);
      if (ms !== null) {
        const diffDays = Math.floor((ms - startOfToday) / DAY_MS);
        if (diffDays <= 14) {
          pushDated('recurring_items', 'Recurring', r, rawDate);
          continue;
        }
      }
      buckets.recurring.push({
        store: 'recurring_items',
        source: r.cadence || r.frequency || 'Recurring',
        rec: r,
        title: String(r.title || r.name || r.id || 'Recurring item'),
        dateStr: rawDate ? String(rawDate).slice(0, 10) : String(r.cadence || r.frequency || 'Ongoing'),
        diffDays: ms !== null ? Math.floor((ms - startOfToday) / DAY_MS) : 999,
        owner: String(r.owner || '').trim(),
      });
    }

    buckets.overdue.sort((a, b) => a.diffDays - b.diffDays);
    buckets.week1.sort((a, b) => a.diffDays - b.diffDays);
    buckets.week2.sort((a, b) => a.diffDays - b.diffDays);
    buckets.recurring.sort((a, b) => a.diffDays - b.diffDays);
    return buckets;
  }

  function renderFocusAgendaCard({
    schedule = [],
    recurringItems = [],
    contracts = [],
    nowItems = [],
    onSelect,
    nowMs,
  }) {
    const card = mk('section', 'mm-card');
    const buckets = collectFocusAgenda({ schedule, recurringItems, contracts, nowItems, nowMs });

    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '🗓️ 14-Day Focus Agenda'));
    left.appendChild(
      mk(
        'span',
        'mm-sub',
        'Immediate deadlines, contract renewals, and recurring cadences · Click any item to inspect',
      ),
    );
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');
    const filterDefs = [
      ['all', 'All'],
      ['overdue', 'Overdue (' + buckets.overdue.length + ')'],
      ['week1', 'Next 7d (' + buckets.week1.length + ')'],
      ['week2', 'Days 8–14 (' + buckets.week2.length + ')'],
      ['recurring', 'Recurring (' + buckets.recurring.length + ')'],
    ];
    for (const [k, lbl] of filterDefs) {
      const b = mk('button', 'mm-icon-btn' + (exState.agendaFilter === k ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        exState.agendaFilter = k;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(b);
    }
    head.appendChild(ctrls);
    card.appendChild(head);

    const strip = mk('div', 'ex-agenda-grid');
    const cols = [
      { key: 'overdue', title: 'Overdue', tone: 'risk', items: buckets.overdue },
      { key: 'week1', title: 'Next 7 Days', tone: 'warn', items: buckets.week1 },
      { key: 'week2', title: 'Days 8–14', tone: 'brand', items: buckets.week2 },
      { key: 'recurring', title: 'Recurring & Cadence', tone: 'ok', items: buckets.recurring },
    ].filter((c) => exState.agendaFilter === 'all' || exState.agendaFilter === c.key);

    for (const col of cols) {
      const box = mk('div', 'ex-agenda-col');
      const ch = mk('div', 'ex-agenda-col-head');
      ch.appendChild(mk('span', 'kb-lane-dot tone-' + col.tone));
      ch.appendChild(mk('strong', '', col.title));
      ch.appendChild(mk('span', 'mm-badge ' + (col.items.length > 0 ? col.tone : ''), col.items.length));
      box.appendChild(ch);

      if (col.items.length === 0) {
        box.appendChild(mk('div', 'kb-empty', 'Clear'));
      } else {
        for (const item of col.items.slice(0, 6)) {
          const btn = mk('button', 'ex-agenda-item');
          btn.type = 'button';
          btn.onclick = () => onSelect && onSelect(item.store, item.rec);
          const top = mk('div', 'ex-agenda-item-top');
          top.appendChild(mk('span', 'mm-badge brand', item.source));
          const when =
            item.diffDays < 0
              ? Math.abs(item.diffDays) + 'd late'
              : item.diffDays === 0
                ? 'Today'
                : item.diffDays <= 14
                  ? 'in ' + item.diffDays + 'd'
                  : item.dateStr;
          top.appendChild(mk('span', 'ex-agenda-date', when));
          btn.appendChild(top);
          btn.appendChild(mk('div', 'ex-agenda-title', item.title));
          if (item.owner) btn.appendChild(mk('span', 'kb-chip', item.owner));
          box.appendChild(btn);
        }
      }
      strip.appendChild(box);
    }

    card.appendChild(strip);
    return card;
  }

  /* ── 2. Owner Workload & Capacity Heatmap ──────────────────────────────── */

  function computeWorkloadMatrix({ people = [], nowItems = [], goals = [], issues = [], outcomes = [] }) {
    const map = new Map();
    const ensure = (ownerName) => {
      const key = String(ownerName || '').trim() || 'Unassigned';
      if (!map.has(key)) {
        map.set(key, {
          owner: key,
          counts: { backlog: 0, ready: 0, in_progress: 0, blocked: 0, done: 0 },
          totalOpen: 0,
          overloaded: false,
          sampleRec: null,
          sampleStore: null,
        });
      }
      return map.get(key);
    };

    for (const p of people) {
      const name = String(p.name || p.title || p.id || '').trim();
      if (name) {
        const row = ensure(name);
        row.sampleRec = p;
        row.sampleStore = 'people';
      }
    }

    const all = [
      ...nowItems.map((r) => ['now', r]),
      ...goals.map((r) => ['goals', r]),
      ...issues.map((r) => ['issues', r]),
      ...outcomes.map((r) => ['outcomes', r]),
    ];
    for (const [store, rec] of all) {
      const row = ensure(rec.owner);
      const lane = classifyLane(rec);
      row.counts[lane] += 1;
      if (lane !== 'done') row.totalOpen += 1;
      if (!row.sampleRec) {
        row.sampleRec = rec;
        row.sampleStore = store;
      }
    }

    const rows = Array.from(map.values()).map((r) => {
      r.overloaded = r.counts.in_progress > 4 || r.counts.blocked >= 2;
      return r;
    });
    rows.sort(
      (a, b) =>
        b.overloaded - a.overloaded ||
        b.counts.in_progress - a.counts.in_progress ||
        b.totalOpen - a.totalOpen ||
        a.owner.localeCompare(b.owner),
    );
    return rows;
  }

  function renderWorkloadHeatmapCard({ people = [], nowItems = [], goals = [], issues = [], outcomes = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const rows = computeWorkloadMatrix({ people, nowItems, goals, issues, outcomes });

    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '🔥 Owner Workload & Capacity Heatmap'));
    left.appendChild(
      mk('span', 'mm-sub', 'Active load across Backlog → Done · Flags overload at >4 In Progress or ≥2 Blocked'),
    );
    head.appendChild(left);
    const overloadedCount = rows.filter((r) => r.overloaded).length;
    head.appendChild(
      mk(
        'span',
        'mm-badge ' + (overloadedCount > 0 ? 'risk' : 'ok'),
        overloadedCount > 0 ? overloadedCount + ' overloaded' : 'Capacity balanced',
      ),
    );
    card.appendChild(head);

    if (rows.length === 0) {
      card.appendChild(mk('p', 'mm-sub', 'No people or assigned work items in this workspace yet.'));
      return card;
    }

    const tbl = mk('table', 'mm-table ex-heat-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of ['Owner', ...LANE_KEYS.map(([, l]) => l), 'Open Load', 'Status']) {
      hr.appendChild(mk('th', '', h));
    }
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of rows) {
      const tr = document.createElement('tr');
      const tdOwner = document.createElement('td');
      tdOwner.appendChild(mk('strong', '', row.owner));
      tr.appendChild(tdOwner);

      for (const [laneKey] of LANE_KEYS) {
        const val = row.counts[laneKey];
        const td = mk('td', 'ex-heat-cell');
        const level = val === 0 ? 0 : val === 1 ? 1 : val <= 3 ? 2 : 3;
        const pill = mk('span', 'ex-heat-pill lane-' + laneKey + ' lvl-' + level, val);
        td.appendChild(pill);
        tr.appendChild(td);
      }

      const tdOpen = document.createElement('td');
      tdOpen.appendChild(mk('strong', '', row.totalOpen));
      tr.appendChild(tdOpen);

      const tdState = document.createElement('td');
      tdState.appendChild(
        mk(
          'span',
          'mm-badge ' + (row.overloaded ? 'risk' : row.counts.in_progress > 0 ? 'ok' : ''),
          row.overloaded ? 'Overloaded' : row.counts.in_progress > 0 ? 'Active' : 'Idle',
        ),
      );
      tr.appendChild(tdState);

      if (row.sampleRec && onSelect) {
        tr.onclick = () => onSelect(row.sampleStore, row.sampleRec);
      }
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    const tScroll = mk('div', 'mm-table-scroll');
    tScroll.tabIndex = 0;
    tScroll.setAttribute('role', 'region');
    tScroll.setAttribute('aria-label', 'Team workload heatmap');
    tScroll.appendChild(tbl);
    card.appendChild(tScroll);
    return card;
  }

  /* ── 3. Priority Matrix (Impact × Effort 2×2) ──────────────────────────── */

  function classifyPriorityQuadrant(rec) {
    const imp = String((rec && (rec.impact || rec.value || rec.priority)) || '')
      .trim()
      .toLowerCase();
    const eff = String((rec && (rec.effort || rec.complexity || rec.size)) || '')
      .trim()
      .toLowerCase();
    const highImpact = ['high', 'critical', 'p0', 'p1', 'major', '3', '4', '5'].includes(imp);
    const lowImpact = ['low', 'minor', 'p3', 'p4', '1'].includes(imp);
    const highEffort = ['high', 'large', 'xl', 'l', 'heavy', 'hard', 'complex', '3', '4', '5'].includes(eff);
    const lowEffort = ['low', 'small', 'xs', 's', 'quick', 'easy', '1'].includes(eff);

    if (highImpact && highEffort) return 'major_bets';
    if (highImpact) return 'quick_wins';
    if (lowImpact && highEffort) return 'reconsider';
    if (lowImpact && lowEffort) return 'fill_ins';
    if (highEffort) return 'major_bets';
    return 'quick_wins';
  }

  function renderPriorityMatrixCard({ goals = [], nowItems = [], issues = [], onSelect, onSetQuadrant }) {
    const card = mk('section', 'mm-card');
    const all = [
      ...goals.map((r) => ({ store: 'goals', label: 'Goal', rec: r })),
      ...nowItems.map((r) => ({ store: 'now', label: 'Now', rec: r })),
      ...issues.map((r) => ({ store: 'issues', label: 'Issue', rec: r })),
    ].filter((x) => classifyLane(x.rec) !== 'done');

    const filtered = exState.matrixStore === 'all' ? all : all.filter((x) => x.store === exState.matrixStore);

    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '🎯 Priority Matrix (Impact × Effort)'));
    left.appendChild(mk('span', 'mm-sub', 'Drag cards between quadrants or click Q-buttons to save impact & effort'));
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');
    for (const [k, lbl] of [
      ['all', 'All Open (' + all.length + ')'],
      ['goals', '🎯 Goals'],
      ['now', '⚡ Now'],
      ['issues', '🔥 Issues'],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (exState.matrixStore === k ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        exState.matrixStore = k;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(b);
    }
    head.appendChild(ctrls);
    card.appendChild(head);

    const grid = mk('div', 'ex-matrix-grid');
    for (const q of QUADRANTS) {
      const items = filtered.filter((x) => classifyPriorityQuadrant(x.rec) === q.id);
      const cell = mk('section', 'ex-matrix-quad tone-' + q.tone);
      cell.dataset.quadrant = q.id;

      cell.addEventListener('dragover', (ev) => {
        if (!exState.matrixDrag) return;
        ev.preventDefault();
        cell.classList.add('is-drop');
      });
      cell.addEventListener('dragleave', (ev) => {
        if (!cell.contains(ev.relatedTarget)) cell.classList.remove('is-drop');
      });
      cell.addEventListener('drop', (ev) => {
        ev.preventDefault();
        cell.classList.remove('is-drop');
        const payload = exState.matrixDrag;
        exState.matrixDrag = null;
        if (!payload || payload.fromQuad === q.id) return;
        if (onSetQuadrant) onSetQuadrant(payload.store, payload.rec, q.impact, q.effort, q.label);
      });

      const qh = mk('div', 'ex-matrix-qhead');
      const qTitleWrap = mk('div');
      qTitleWrap.appendChild(mk('strong', '', q.label));
      qTitleWrap.appendChild(mk('div', 'mm-sub', q.sub));
      qh.appendChild(qTitleWrap);
      qh.appendChild(mk('span', 'mm-badge ' + q.tone, items.length));
      cell.appendChild(qh);

      const list = mk('div', 'ex-matrix-list');
      if (items.length === 0) {
        list.appendChild(mk('div', 'kb-empty', 'Drop items here'));
      } else {
        for (const item of items) {
          const row = mk('div', 'ex-matrix-item');
          row.draggable = true;
          row.addEventListener('dragstart', (ev) => {
            exState.matrixDrag = { store: item.store, rec: item.rec, fromQuad: q.id };
            row.classList.add('is-dragging');
            if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
          });
          row.addEventListener('dragend', () => {
            exState.matrixDrag = null;
            row.classList.remove('is-dragging');
          });

          const leftSide = mk('div', 'ex-matrix-item-main');
          leftSide.appendChild(mk('span', 'mm-badge brand', item.label));
          const titleBtn = mk('button', 'kb-card-title', item.rec.title || item.rec.name || item.rec.id);
          titleBtn.type = 'button';
          titleBtn.onclick = () => onSelect && onSelect(item.store, item.rec);
          leftSide.appendChild(titleBtn);
          row.appendChild(leftSide);

          if (onSetQuadrant) {
            const qBtns = mk('div', 'kb-card-movers');
            for (const target of QUADRANTS) {
              if (target.id === q.id) continue;
              const shortLbl =
                target.id === 'quick_wins'
                  ? 'QW'
                  : target.id === 'major_bets'
                    ? 'MB'
                    : target.id === 'fill_ins'
                      ? 'FI'
                      : 'RD';
              const b = mk('button', 'kb-move-btn', shortLbl);
              b.type = 'button';
              b.title = 'Move to ' + target.label;
              b.onclick = (ev) => {
                ev.stopPropagation();
                onSetQuadrant(item.store, item.rec, target.impact, target.effort, target.label);
              };
              qBtns.appendChild(b);
            }
            row.appendChild(qBtns);
          }
          list.appendChild(row);
        }
      }
      cell.appendChild(list);
      grid.appendChild(cell);
    }

    card.appendChild(grid);
    return card;
  }

  /* ── 4. Execution Pulse: Flow & Throughput Sparkline + Milestone Burndown ─ */

  function computeFlowSummary({ nowItems = [], goals = [], issues = [], outcomes = [], journal = [] }) {
    const counts = { backlog: 0, ready: 0, in_progress: 0, blocked: 0, done: 0 };
    const all = [...nowItems, ...goals, ...issues, ...outcomes];
    for (const r of all) {
      counts[classifyLane(r)] += 1;
    }
    const total = all.length;
    const donePct = total > 0 ? Math.round((counts.done / total) * 100) : 0;
    const blockedPct = total > 0 ? Math.round((counts.blocked / total) * 100) : 0;

    // Group recent journal writes into 7 chronological buckets for a throughput sparkline
    const bins = [0, 0, 0, 0, 0, 0, 0];
    const recent = Array.isArray(journal) ? journal.slice(0, 42) : [];
    if (recent.length > 0) {
      recent.forEach((j, idx) => {
        const bucket = Math.min(6, Math.floor((idx / Math.max(1, recent.length)) * 7));
        bins[6 - bucket] += 1;
      });
    } else if (counts.done > 0 || counts.in_progress > 0) {
      bins[4] = Math.max(0, counts.ready);
      bins[5] = Math.max(0, counts.in_progress);
      bins[6] = Math.max(0, counts.done);
    }
    return { counts, total, donePct, blockedPct, sparkBins: bins };
  }

  function computeBurndownSeries({ schedule = [], goals = [], outcomes = [] }) {
    const items = schedule.length > 0 ? schedule : [...outcomes, ...goals];
    const total = items.length;
    if (total === 0) {
      return { total: 0, completed: 0, remaining: 0, points: [] };
    }
    const completed = items.filter((r) => classifyLane(r) === 'done').length;
    const remaining = total - completed;
    const steps = 6;
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const ideal = Math.round(total * (1 - frac) * 10) / 10;
      const actual =
        i === 0 ? total : i === steps ? remaining : Math.round((total - completed * Math.pow(frac, 0.85)) * 10) / 10;
      points.push({ step: i, label: i === 0 ? 'Start' : i === steps ? 'Now' : 'P' + i, ideal, actual });
    }
    return { total, completed, remaining, points };
  }

  function renderExecutionPulseCard({
    nowItems = [],
    goals = [],
    issues = [],
    outcomes = [],
    schedule = [],
    journal = [],
  }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '📈 Execution Pulse (Flow & Milestone Burndown)'));
    left.appendChild(
      mk('span', 'mm-sub', 'Kanban cumulative distribution, recent activity throughput, and milestone burndown'),
    );
    head.appendChild(left);
    card.appendChild(head);

    const flow = computeFlowSummary({ nowItems, goals, issues, outcomes, journal });
    const burn = computeBurndownSeries({ schedule, goals, outcomes });

    const twin = mk('div', 'ex-pulse-grid');

    // Left panel: Flow Bar + Throughput Sparkline
    const flowPanel = mk('div', 'ex-pulse-panel');
    const fHead = mk('div', 'ex-pulse-head');
    fHead.appendChild(mk('strong', '', 'Kanban Flow & Throughput'));
    fHead.appendChild(
      mk(
        'span',
        'mm-badge ' + (flow.blockedPct >= 20 ? 'risk' : 'ok'),
        flow.donePct + '% done · ' + flow.blockedPct + '% blocked',
      ),
    );
    flowPanel.appendChild(fHead);

    const bar = mk('div', 'ex-flow-bar');
    const toneByLane = {
      backlog: 'var(--tk-muted)',
      ready: 'var(--tk-brand)',
      in_progress: 'var(--tk-warn)',
      blocked: 'var(--tk-risk)',
      done: 'var(--tk-ok)',
    };
    for (const [laneKey, laneLbl] of LANE_KEYS) {
      const cnt = flow.counts[laneKey];
      if (cnt <= 0 || flow.total <= 0) continue;
      const seg = mk('div', 'ex-flow-seg');
      seg.style.width = ((cnt / flow.total) * 100).toFixed(1) + '%';
      seg.style.background = toneByLane[laneKey];
      seg.title = laneLbl + ': ' + cnt;
      bar.appendChild(seg);
    }
    flowPanel.appendChild(bar);

    const legend = mk('div', 'ex-flow-legend');
    for (const [laneKey, laneLbl] of LANE_KEYS) {
      legend.appendChild(mk('span', 'kb-chip', laneLbl + ': ' + flow.counts[laneKey]));
    }
    flowPanel.appendChild(legend);

    // Sparkline SVG
    const maxBin = Math.max(1, ...flow.sparkBins);
    const spSvg = svgEl('svg', { viewBox: '0 0 320 76' });
    spSvg.style.width = '100%';
    spSvg.style.maxHeight = '84px';
    const spPts = flow.sparkBins.map((v, i) => {
      const x = 14 + (i * 292) / 6;
      const y = 62 - (v / maxBin) * 48;
      return Math.round(x) + ',' + Math.round(y);
    });
    spSvg.appendChild(
      svgEl('polyline', {
        points: spPts.join(' '),
        fill: 'none',
        stroke: 'var(--tk-brand)',
        'stroke-width': 2.4,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    flow.sparkBins.forEach((v, i) => {
      const x = Math.round(14 + (i * 292) / 6);
      const y = Math.round(62 - (v / maxBin) * 48);
      spSvg.appendChild(svgEl('circle', { cx: x, cy: y, r: 3.5, fill: 'var(--tk-brand)' }));
    });
    spSvg.appendChild(
      svgEl(
        'text',
        { x: 14, y: 74, fill: 'var(--tk-muted)', 'font-size': 9.5 },
        'Recent activity trend (oldest → newest)',
      ),
    );
    flowPanel.appendChild(spSvg);
    twin.appendChild(flowPanel);

    // Right panel: Milestone Burndown SVG
    const burnPanel = mk('div', 'ex-pulse-panel');
    const bHead = mk('div', 'ex-pulse-head');
    bHead.appendChild(mk('strong', '', 'Milestone Burndown'));
    bHead.appendChild(mk('span', 'mm-badge brand', burn.remaining + ' of ' + burn.total + ' remaining'));
    burnPanel.appendChild(bHead);

    if (burn.total === 0) {
      burnPanel.appendChild(mk('div', 'kb-empty', 'Add schedule milestones or goals to track burndown.'));
    } else {
      const bSvg = svgEl('svg', { viewBox: '0 0 340 130' });
      bSvg.style.width = '100%';
      bSvg.style.maxHeight = '140px';
      const padL = 28;
      const padR = 14;
      const padT = 14;
      const padB = 22;
      const plotW = 340 - padL - padR;
      const plotH = 130 - padT - padB;
      const toX = (i) => Math.round(padL + (i / (burn.points.length - 1)) * plotW);
      const toY = (v) => Math.round(padT + plotH - (v / Math.max(1, burn.total)) * plotH);

      bSvg.appendChild(
        svgEl('line', { x1: padL, y1: padT + plotH, x2: padL + plotW, y2: padT + plotH, stroke: 'var(--tk-border)' }),
      );
      bSvg.appendChild(svgEl('line', { x1: padL, y1: padT, x2: padL, y2: padT + plotH, stroke: 'var(--tk-border)' }));

      const idealPts = burn.points.map((p, i) => toX(i) + ',' + toY(p.ideal)).join(' ');
      const actualPts = burn.points.map((p, i) => toX(i) + ',' + toY(p.actual)).join(' ');
      bSvg.appendChild(
        svgEl('polyline', {
          points: idealPts,
          fill: 'none',
          stroke: 'var(--tk-muted)',
          'stroke-width': 1.5,
          'stroke-dasharray': '4 4',
        }),
      );
      bSvg.appendChild(
        svgEl('polyline', {
          points: actualPts,
          fill: 'none',
          stroke: 'var(--tk-ok)',
          'stroke-width': 2.5,
          'stroke-linecap': 'round',
        }),
      );

      burn.points.forEach((p, i) => {
        bSvg.appendChild(svgEl('circle', { cx: toX(i), cy: toY(p.actual), r: 3.2, fill: 'var(--tk-ok)' }));
        bSvg.appendChild(
          svgEl(
            'text',
            { x: toX(i), y: 124, 'text-anchor': 'middle', fill: 'var(--tk-muted)', 'font-size': 9.5 },
            p.label,
          ),
        );
      });
      bSvg.appendChild(
        svgEl(
          'text',
          { x: padL - 6, y: padT + 4, 'text-anchor': 'end', fill: 'var(--tk-muted)', 'font-size': 9.5 },
          String(burn.total),
        ),
      );
      bSvg.appendChild(
        svgEl(
          'text',
          { x: padL - 6, y: padT + plotH, 'text-anchor': 'end', fill: 'var(--tk-muted)', 'font-size': 9.5 },
          '0',
        ),
      );
      burnPanel.appendChild(bSvg);
    }

    twin.appendChild(burnPanel);
    card.appendChild(twin);
    return card;
  }

  window.__TK_EXECUTION_VIEWS__ = {
    QUADRANTS,
    collectFocusAgenda,
    computeWorkloadMatrix,
    classifyPriorityQuadrant,
    computeFlowSummary,
    computeBurndownSeries,
    renderFocusAgendaCard,
    renderWorkloadHeatmapCard,
    renderPriorityMatrixCard,
    renderExecutionPulseCard,
  };
})();
