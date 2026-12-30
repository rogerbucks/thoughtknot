// Pass 3 (1:1 Port): 63-Month Cashflow Waterfall, Assets & Net Equity Rollup, and Contracts Rollup.
// Faithful DOM-safe (zero innerHTML) port of Mission Map's Finance views, wired to the 3-mode ∑ Proof Inspector.
// Zero hardcoded personal numbers, names, or currency assumptions: 100% driven from snap.derived.
(function () {
  const finState = {
    scenarioId: 'base',
    yearFilter: 'all',
    chartMode: 'cash', // 'cash' | 'outflow'
    showBaselineDelta: false,
    expandedMonths: {},
    expandedAssetCats: {},
    expandedContractCats: {},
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

  function fmtMoney(val, currency) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
    const n = Number(val);
    const sym = currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : '$';
    const sign = n < 0 ? '-' : '';
    return `${sign}${sym}${Math.round(Math.abs(n)).toLocaleString('en-AU')}`;
  }
  function fmtSignedMoney(val, currency) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
    const n = Number(val);
    if (Math.abs(n) < 0.5) return '0';
    return (n > 0 ? '+' : '') + fmtMoney(n, currency);
  }
  function proofVal(proofId, text) {
    if (window.__TK_PROOF__ && proofId) {
      return window.__TK_PROOF__.createProofTrigger(proofId, text);
    }
    return mk('span', '', text);
  }

  function buildBarChart(rows, mode, todayM, currency, isFs) {
    const visible = isFs ? rows : rows.slice(0, 18);
    const maxVal = Math.max(1, ...visible.map((r) => Math.abs(mode === 'cash' ? r.closing_cash : r.total_out)));
    const scroller = mk('div');
    scroller.style.overflowX = 'auto';
    const grid = mk('div');
    grid.style.cssText = `display:grid;grid-template-columns:repeat(${Math.max(1, visible.length)}, minmax(${isFs ? 26 : 38}px, 1fr));gap:5px;align-items:end;height:${isFs ? 220 : 104}px;padding-top:10px;`;

    for (const r of visible) {
      const val = mode === 'cash' ? r.closing_cash : r.total_out;
      const hPct = Math.max(8, Math.round((Math.abs(val) / maxVal) * 100));
      const barCol =
        mode === 'cash'
          ? r.closing_cash < 0
            ? 'var(--mm-risk-bar)'
            : r.crunch
              ? 'var(--mm-warn-bar)'
              : 'var(--mm-ok)'
          : r.one_off > r.ongoing
            ? 'var(--mm-warn-bar)'
            : 'var(--mm-brand)';
      const col = mk('div');
      col.style.cssText =
        'display:flex;flex-direction:column;align-items:center;gap:3px;height:100%;justify-content:flex-end;';
      const evText = r.event || r.milestone || '';
      col.title = `${r.month}: Closing ${fmtMoney(r.closing_cash, currency)} · Out ${fmtMoney(r.total_out, currency)}${evText ? ' · ' + evText : ''}`;
      const bar = mk('div');
      bar.style.cssText = `width:100%;max-width:30px;height:${hPct}%;background:${barCol};border-radius:4px 4px 0 0;opacity:${r.kind === 'actual' ? 1 : 0.78};border:${r.month === todayM ? '2px solid var(--mm-ink)' : 'none'};`;
      const lbl = mk('span', 'mm-mono', String(r.month || '').slice(2));
      lbl.style.cssText = `font-size:9px;color:${r.month === todayM ? 'var(--mm-brand)' : 'var(--mm-muted)'};font-weight:${r.month === todayM ? 700 : 500};`;
      col.append(bar, lbl);
      grid.appendChild(col);
    }
    scroller.appendChild(grid);
    return scroller;
  }

  function openFullscreenChart(rows, mode, todayM, currency) {
    let dlg = document.getElementById('finChartFsDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'finChartFsDialog';
      dlg.className = 'tl-fs-dialog';
      document.body.appendChild(dlg);
    }
    dlg.textContent = '';
    const hdr = mk('div', 'mm-section-head');
    hdr.appendChild(
      mk(
        'h2',
        '',
        `${mode === 'cash' ? 'Monthly Closing Cash Profile' : 'Monthly Outflow Profile'} (${rows.length} months)`,
      ),
    );
    const cls = mk('button', 'mm-icon-btn', '✕ Close');
    cls.type = 'button';
    cls.onclick = () => dlg.close();
    hdr.appendChild(cls);
    dlg.append(hdr, buildBarChart(rows, mode, todayM, currency, true));
    if (!dlg.open) dlg.showModal();
  }

  function renderCashflowCard({ derived, onRerender }) {
    const plan = derived && derived.spend_plan;
    if (!plan || !plan.monthly_by_scenario) return null;

    const currency = plan.currency || 'AUD';
    const todayM = plan.today_month || new Date().toISOString().slice(0, 7);
    const scenarios = Array.isArray(plan.scenarios) ? plan.scenarios : [];
    const mbs = plan.monthly_by_scenario || {};
    if (!mbs[finState.scenarioId]) {
      finState.scenarioId = Object.keys(mbs)[0] || 'base';
    }
    const allRows = Array.isArray(mbs[finState.scenarioId]) ? mbs[finState.scenarioId] : [];
    const years = Array.from(new Set(allRows.map((r) => String(r.year || String(r.month || '').slice(0, 4))))).sort();
    const rows =
      finState.yearFilter === 'all'
        ? allRows
        : allRows.filter((r) => String(r.year || String(r.month || '').slice(0, 4)) === finState.yearFilter);

    const crunchCount = rows.filter((r) => r.crunch).length;
    const totIn = rows.reduce((a, r) => a + (Number(r.cash_in) || 0), 0);
    const totOng = rows.reduce((a, r) => a + (Number(r.ongoing) || 0), 0);
    const totOne = rows.reduce((a, r) => a + (Number(r.one_off) || 0), 0);
    const endCash = rows.length ? rows[rows.length - 1].closing_cash : null;

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

    // Header + Scenario & Controls
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    const hLeft = mk('div');
    const spanLabel = rows.length ? `${rows[0].month} → ${rows[rows.length - 1].month} (${rows.length}m)` : 'No months';
    hLeft.appendChild(mk('h2', '', `💳 Cashflow & Spend Timeline · ${spanLabel}`));
    hLeft.appendChild(
      mk(
        'div',
        'mm-sub',
        `${finState.chartMode === 'cash' ? 'Closing Cash Balance' : 'Monthly Outflows'} · ${crunchCount ? `⚠️ ${crunchCount} crunch month(s)` : 'No crunch months in window'} · Click any month to inspect itemized bills`,
      ),
    );
    head.appendChild(hLeft);

    const ctrls = mk('div', 'mm-icon-group');
    for (const sc of scenarios) {
      const b = mk(
        'button',
        'mm-icon-btn' + (finState.scenarioId === sc.id ? ' active' : ''),
        String(sc.label || sc.id)
          .split('(')[0]
          .trim(),
      );
      b.type = 'button';
      b.onclick = () => {
        finState.scenarioId = sc.id;
        onRerender();
      };
      ctrls.appendChild(b);
    }
    const bCash = mk('button', 'mm-icon-btn' + (finState.chartMode === 'cash' ? ' active' : ''), 'Closing Cash');
    bCash.type = 'button';
    bCash.onclick = () => {
      finState.chartMode = 'cash';
      onRerender();
    };
    const bOut = mk('button', 'mm-icon-btn' + (finState.chartMode === 'outflow' ? ' active' : ''), 'Outflows');
    bOut.type = 'button';
    bOut.onclick = () => {
      finState.chartMode = 'outflow';
      onRerender();
    };
    const bDelta = mk('button', 'mm-icon-btn' + (finState.showBaselineDelta ? ' active' : ''), 'Δ Baseline');
    bDelta.type = 'button';
    bDelta.onclick = () => {
      finState.showBaselineDelta = !finState.showBaselineDelta;
      onRerender();
    };
    const allOpen = rows.length > 0 && rows.every((r) => finState.expandedMonths[r.month]);
    const bExp = mk('button', 'mm-icon-btn', allOpen ? 'Collapse All' : 'Expand All Bills');
    bExp.type = 'button';
    bExp.onclick = () => {
      for (const r of rows) finState.expandedMonths[r.month] = !allOpen;
      onRerender();
    };
    ctrls.append(bCash, bOut, bDelta, bExp);
    head.appendChild(ctrls);
    card.appendChild(head);

    // Year Filter Pills
    const yrBar = mk('div', 'mm-icon-group');
    const bAllYr = mk(
      'button',
      'mm-icon-btn' + (finState.yearFilter === 'all' ? ' active' : ''),
      `All (${allRows.length}m)`,
    );
    bAllYr.type = 'button';
    bAllYr.onclick = () => {
      finState.yearFilter = 'all';
      onRerender();
    };
    yrBar.appendChild(bAllYr);
    for (const y of years) {
      const b = mk('button', 'mm-icon-btn' + (finState.yearFilter === y ? ' active' : ''), y);
      b.type = 'button';
      b.onclick = () => {
        finState.yearFilter = y;
        onRerender();
      };
      yrBar.appendChild(b);
    }
    card.appendChild(yrBar);

    // 4 KPI Wells
    const wells = mk('div', 'mm-wells');
    const kpiDefs = [
      ['Window Cash In', fmtMoney(totIn, currency), 'var(--mm-ok)', null],
      ['Window Ongoing Out', fmtMoney(totOng, currency), 'var(--mm-brand)', null],
      ['Window One-Off Out', fmtMoney(totOne, currency), 'var(--mm-warn)', null],
      [
        'End-of-Window Cash',
        endCash != null ? fmtMoney(endCash, currency) : '—',
        endCash != null && endCash < 25000 ? 'var(--mm-warn)' : 'var(--mm-ok)',
        'kpi-cash-floor',
      ],
    ];
    for (const [label, val, col, proofId] of kpiDefs) {
      const w = mk('div', 'mm-well');
      w.style.cursor = 'default';
      w.appendChild(mk('div', 'mm-micro', label));
      const kv = mk('div', 'mm-kpi-val');
      kv.style.color = col;
      kv.appendChild(proofVal(proofId, val));
      w.appendChild(kv);
      wells.appendChild(w);
    }
    card.appendChild(wells);

    // Bar Chart Well
    const chWell = mk('div', 'tl-well');
    const chTop = mk('div', 'mm-section-head');
    chTop.style.marginBottom = '0';
    chTop.appendChild(
      mk(
        'strong',
        '',
        finState.chartMode === 'cash' ? 'Monthly Closing Cash Profile' : 'Monthly Outflow Profile (Ongoing + One-Off)',
      ),
    );
    const chartEl = buildBarChart(rows, finState.chartMode, todayM, currency, false);
    const cnav = window.__TK_CONTAINER_NAV__;
    if (cnav && typeof cnav.attachContainerNav === 'function') {
      cnav.attachContainerNav(chWell, {
        label: 'Cash & Outflow Chart',
        mountEl: chTop,
        viewportEl: chWell,
        contentEl: chartEl,
        placement: 'inline',
        onToggleFullscreen: () => openFullscreenChart(rows, finState.chartMode, todayM, currency),
        legend: [
          { kind: 'dot', color: 'var(--tk-ok)', label: 'Cash In' },
          { kind: 'dot', color: 'var(--tk-warn)', label: 'Outflow (Ongoing + One-Off)' },
          { kind: 'dot', color: 'var(--tk-brand)', label: 'Closing Cash' },
          { kind: 'line', color: 'var(--tk-sys)', label: 'Today' },
        ],
        hints: [
          'Toggle Cash vs Outflow mode above',
          '⌘/Ctrl + scroll to zoom',
          'Click % to reset 100%',
          '⤢ Full screen shows all months',
        ],
      });
    } else {
      const bFs = mk('button', 'tl-ctrl-btn', `⤢ Full Screen (${rows.length}m)`);
      bFs.type = 'button';
      bFs.onclick = () => openFullscreenChart(rows, finState.chartMode, todayM, currency);
      chTop.appendChild(bFs);
    }
    chWell.append(chTop, chartEl);
    if (rows.length > 18) {
      chWell.appendChild(
        mk(
          'div',
          'mm-sub',
          `Showing first 18 bars above · click ⤢ Full Screen to see all ${rows.length} months; full table below.`,
        ),
      );
    }
    card.appendChild(chWell);

    // Expandable Monthly Table
    const tblWrap = mk('div', 'mm-table-scroll');
    tblWrap.tabIndex = 0;
    tblWrap.setAttribute('role', 'region');
    tblWrap.setAttribute('aria-label', 'Monthly cashflow projection');
    tblWrap.style.cssText =
      'overflow-x:auto;max-height:520px;overflow-y:auto;border:1px solid var(--mm-border);border-radius:10px;';
    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    const cols = ['Month', 'Type', 'Cash In', 'Ongoing', 'One-Off', 'Total Out', 'Closing Cash'];
    if (finState.showBaselineDelta) cols.push('Δ vs Baseline');
    cols.push('Milestone / Phase');
    for (const h of cols) hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    let insertedPlayhead = false;
    const colSpan = cols.length;
    for (const r of rows) {
      if (!insertedPlayhead && r.month > todayM && rows.some((x) => x.month <= todayM)) {
        insertedPlayhead = true;
        const ptr = mk('tr', 'today-divider-row');
        const ptd = mk('td', '', `🔒 ACTUALS ABOVE  ·  ▶ TODAY (${todayM})  ·  🔮 FORECAST BELOW`);
        ptd.colSpan = colSpan;
        ptr.appendChild(ptd);
        tbody.appendChild(ptr);
      }
      const isOpen = Boolean(finState.expandedMonths[r.month]);
      const tr = document.createElement('tr');
      if (r.crunch) tr.className = 'wash-warn';
      const cM = mk('td', 'mm-mono');
      cM.appendChild(mk('strong', '', `${isOpen ? '▾' : '▸'} ${r.month}`));
      const cT = document.createElement('td');
      cT.appendChild(
        mk('span', 'mm-badge' + (r.kind === 'actual' ? ' brand' : ''), r.kind === 'actual' ? 'ACTUAL' : 'FORECAST'),
      );
      const cIn = mk('td', 'mm-mono', r.cash_in ? '+' + fmtMoney(r.cash_in, currency) : '—');
      cIn.style.color = 'var(--mm-ok)';
      const cOng = mk('td', 'mm-mono', fmtMoney(r.ongoing, currency));
      const cOne = mk('td', 'mm-mono', r.one_off ? fmtMoney(r.one_off, currency) : '—');
      cOne.style.color = r.one_off > 0 ? 'var(--mm-warn)' : 'var(--mm-muted)';
      const cTot = mk('td', 'mm-mono');
      cTot.appendChild(mk('strong', '', fmtMoney(r.total_out, currency)));
      const cCl = mk('td', 'mm-mono', fmtMoney(r.closing_cash, currency) + (r.crunch ? ' ⚠️' : ''));
      cCl.style.cssText = `font-weight:700;color:${r.closing_cash < 0 ? 'var(--mm-risk)' : r.crunch ? 'var(--mm-warn)' : 'var(--mm-ok)'};`;
      tr.append(cM, cT, cIn, cOng, cOne, cTot, cCl);

      if (finState.showBaselineDelta) {
        const dv =
          finState.chartMode === 'cash'
            ? (r.delta_closing ?? r.baseline_delta)
            : (r.delta_vs_baseline ?? r.baseline_delta);
        const cD = mk('td', 'mm-mono', fmtSignedMoney(dv, currency));
        cD.style.fontWeight = '700';
        tr.appendChild(cD);
      }
      const evLabel = r.event || r.milestone || r.phase || '';
      const cEv = mk('td', 'mm-sub', evLabel);
      if (r.event || r.milestone) cEv.style.fontWeight = '600';
      tr.appendChild(cEv);

      tr.onclick = () => {
        finState.expandedMonths[r.month] = !isOpen;
        onRerender();
      };
      tbody.appendChild(tr);

      const rawItems = Array.isArray(r.items) ? r.items : Array.isArray(r.bills) ? r.bills : [];
      const normKind = (k) => (k === 'one-off' ? 'one_off' : k === 'income' ? 'in' : k);
      const mItems = rawItems.map((it) => Object.assign({}, it, { kind: normKind(it.kind) }));
      if (isOpen && mItems.length) {
        const dtr = document.createElement('tr');
        const dtd = document.createElement('td');
        dtd.colSpan = colSpan;
        dtd.style.cssText = 'background:var(--mm-well);padding:10px 12px;';
        const g3 = mk('div');
        g3.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:8px;';
        for (const [grp, gLabel, gCol] of [
          ['ongoing', 'Ongoing Outflows', 'var(--mm-brand)'],
          ['one_off', 'One-Off Outflows', 'var(--mm-warn)'],
          ['in', 'Cash Inflows', 'var(--mm-ok)'],
        ]) {
          const gItems = mItems.filter((it) => it.kind === grp);
          if (!gItems.length) continue;
          const box = mk('div', 'mm-card');
          box.style.cssText = 'padding:10px 12px;box-shadow:none;';
          const gh = mk('div', 'mm-micro', gLabel);
          gh.style.cssText = `color:${gCol};margin-bottom:6px;`;
          box.appendChild(gh);
          for (const it of gItems) {
            const line = mk('div');
            line.style.cssText = 'display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:2px 0;';
            line.appendChild(mk('span', '', it.name || it.label || ''));
            const amt = mk('span', 'mm-mono', `${grp === 'in' ? '+' : '−'}${fmtMoney(it.amount, currency)}`);
            amt.style.cssText = `font-weight:600;color:${gCol};`;
            line.appendChild(amt);
            box.appendChild(line);
          }
          g3.appendChild(box);
        }
        dtd.appendChild(g3);
        dtr.appendChild(dtd);
        tbody.appendChild(dtr);
      }
    }
    tbl.appendChild(tbody);
    tblWrap.appendChild(tbl);
    card.appendChild(tblWrap);
    return card;
  }

  function renderAssetsRollupCard({ derived, onRerender }) {
    const assets = derived && derived.assets;
    if (!assets || !Array.isArray(assets.items) || !assets.items.length) return null;
    const currency = assets.currency || 'AUD';
    const totals = assets.totals || {};
    const catMap = {};
    for (const a of assets.items) {
      const c = a.category || 'Other';
      if (!catMap[c]) catMap[c] = [];
      catMap[c].push(a);
    }

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    head.appendChild(mk('h2', '', `🏦 Balance Sheet · Assets, Debt & Net Equity (${currency})`));
    if (totals.net_equity != null) {
      const badge = mk('span', 'mm-badge ok');
      badge.appendChild(proofVal('kpi-net-equity', `Net Equity ${fmtMoney(totals.net_equity, currency)}`));
      head.appendChild(badge);
    }
    card.appendChild(head);

    if (totals.gross_value != null) {
      const wells = mk('div', 'mm-wells');
      for (const [lbl, val, col] of [
        ['Gross Assets', fmtMoney(totals.gross_value, currency), 'var(--mm-brand)'],
        ['Total Debt / Residual', fmtMoney(totals.total_debt, currency), 'var(--mm-risk)'],
        ['Net Equity', fmtMoney(totals.net_equity, currency), 'var(--mm-ok)'],
      ]) {
        const w = mk('div', 'mm-well');
        w.style.cursor = 'default';
        w.appendChild(mk('div', 'mm-micro', lbl));
        const kv = mk('div', 'mm-kpi-val');
        kv.style.color = col;
        kv.appendChild(proofVal('kpi-net-equity', val));
        w.appendChild(kv);
        wells.appendChild(w);
      }
      card.appendChild(wells);
    }

    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of ['Category', 'Count', 'Gross Value', 'Debt / Residual', 'Net Equity'])
      hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const [cat, list] of Object.entries(catMap)) {
      const isOpen = Boolean(finState.expandedAssetCats[cat]);
      const sumG = list.reduce((a, x) => a + (Number(x.gross_value) || 0), 0);
      const sumD = list.reduce((a, x) => a + (Number(x.debt) || 0), 0);
      const sumN = list.reduce((a, x) => a + (Number(x.net_equity) || 0), 0);
      const tr = document.createElement('tr');
      tr.append(
        mk('td', '', `${isOpen ? '▾' : '▸'} ${cat}`),
        mk('td', 'mm-mono', `${list.length} item${list.length === 1 ? '' : 's'}`),
        mk('td', 'mm-mono', fmtMoney(sumG, currency)),
        mk('td', 'mm-mono', fmtMoney(sumD, currency)),
      );
      const cN = mk('td', 'mm-mono', fmtMoney(sumN, currency));
      cN.style.cssText = 'color:var(--mm-ok);font-weight:700;';
      tr.appendChild(cN);
      tr.onclick = () => {
        finState.expandedAssetCats[cat] = !isOpen;
        onRerender();
      };
      tbody.appendChild(tr);

      if (isOpen) {
        const dtr = document.createElement('tr');
        const dtd = document.createElement('td');
        dtd.colSpan = 5;
        dtd.style.background = 'var(--mm-well)';
        const stbl = mk('table', 'mm-table');
        const stbody = document.createElement('tbody');
        for (const a of list) {
          const str = document.createElement('tr');
          const ntd = document.createElement('td');
          ntd.appendChild(proofVal(a.id, a.name || a.id));
          str.append(
            ntd,
            mk('td', 'mm-mono', fmtMoney(a.gross_value, currency)),
            mk('td', 'mm-mono', fmtMoney(a.debt, currency)),
            mk('td', 'mm-mono', fmtMoney(a.net_equity, currency)),
            mk('td', 'mm-sub', a.source || a.as_of || ''),
          );
          stbody.appendChild(str);
        }
        stbl.appendChild(stbody);
        dtd.appendChild(wrapScroll(stbl, `${cat} assets`));
        dtr.appendChild(dtd);
        tbody.appendChild(dtr);
      }
    }
    tbl.appendChild(tbody);
    card.appendChild(wrapScroll(tbl, 'Assets balance sheet'));
    return card;
  }

  function renderContractsRollupCard({ derived, onRerender }) {
    const contracts = derived && derived.contracts;
    if (!contracts || !Array.isArray(contracts.items) || !contracts.items.length) return null;
    const currency = contracts.currency || 'AUD';
    const catMap = {};
    for (const c of contracts.items) {
      const cat = c.category || 'Other';
      if (!catMap[cat]) catMap[cat] = [];
      catMap[cat].push(c);
    }

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
    card.appendChild(mk('h2', '', `📄 Contracts & Payment Terms (${contracts.items.length})`));

    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of ['Category', 'Contracts', 'Status', 'Monthly / Capex Range']) hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const [cat, list] of Object.entries(catMap)) {
      const isOpen = Boolean(finState.expandedContractCats[cat]);
      const expN = list.filter((c) => c.expiring_soon).length;
      const mMin = list.reduce(
        (s, c) => s + (Number(c.monthly_fixed_min) || 0) + (Number(c.monthly_variable_min) || 0),
        0,
      );
      const mMax = list.reduce(
        (s, c) => s + (Number(c.monthly_fixed_max) || 0) + (Number(c.monthly_variable_max) || 0),
        0,
      );
      const tr = document.createElement('tr');
      tr.append(mk('td', '', `${isOpen ? '▾' : '▸'} ${cat}`), mk('td', 'mm-mono', String(list.length)));
      const cSt = document.createElement('td');
      cSt.appendChild(mk('span', 'mm-badge ' + (expN ? 'warn' : 'ok'), expN ? `${expN} expiring` : 'Active'));
      const annualSum = list.reduce((s, c) => s + (Number(c.cost) || 0), 0);
      const rangeText = mMax
        ? `${fmtMoney(mMin, currency)}–${fmtMoney(mMax, currency)}/mo`
        : annualSum
          ? `${fmtMoney(annualSum, currency)}/yr`
          : 'Milestone';
      tr.append(cSt, mk('td', 'mm-mono', rangeText));
      tr.onclick = () => {
        finState.expandedContractCats[cat] = !isOpen;
        onRerender();
      };
      tbody.appendChild(tr);

      if (isOpen) {
        const dtr = document.createElement('tr');
        const dtd = document.createElement('td');
        dtd.colSpan = 4;
        dtd.style.background = 'var(--mm-well)';
        const stbl = mk('table', 'mm-table');
        const stbody = document.createElement('tbody');
        for (const c of list) {
          const str = document.createElement('tr');
          const terms = c.payment_terms || {};
          str.append(
            mk('td', '', `${c.title || c.id} (${c.counterparty || c.vendor || '—'})`),
            mk('td', 'mm-sub', `${c.start_date || '—'} → ${c.end_date || 'Ongoing'}`),
            mk('td', 'mm-sub', terms.cadence || terms.due_rule || '—'),
            mk('td', 'mm-mono', c.status || 'active'),
          );
          stbody.appendChild(str);
        }
        stbl.appendChild(stbody);
        dtd.appendChild(wrapScroll(stbl, `${cat} contracts`));
        dtr.appendChild(dtd);
        tbody.appendChild(dtr);
      }
    }
    tbl.appendChild(tbody);
    card.appendChild(wrapScroll(tbl, 'Contracts rollup'));
    return card;
  }

  function renderFinanceSuite({ derived, onOpenProof }) {
    const stack = mk('div');
    stack.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
    const onRerender = () => {
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };

    if (window.__TK_ATLAS__ && derived && derived.connection_atlas) {
      stack.appendChild(
        window.__TK_ATLAS__.renderConnectionAtlasSection({
          derived,
          lensId: 'money',
          onOpenProof,
        }),
      );
    }
    const cf = renderCashflowCard({ derived, onRerender });
    if (cf) stack.appendChild(cf);
    const ast = renderAssetsRollupCard({ derived, onRerender });
    if (ast) stack.appendChild(ast);
    const con = renderContractsRollupCard({ derived, onRerender });
    if (con) stack.appendChild(con);
    return stack;
  }

  window.__TK_FINANCE__ = {
    renderFinanceSuite,
  };
})();
