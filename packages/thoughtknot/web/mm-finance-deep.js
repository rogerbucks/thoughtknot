// Pass 4 (Data Completeness): Finance Deep Suite
// Renders:
//   1. Cash Waterfall & Stage Milestones (spend_plan.cash_waterfall)
//   2. Ongoing Lines, One-Off Lines, Variance Tasks, Assumptions & Change Log (spend_plan.*)
//   3. 12-Month Observed Spend Themes, Bank Sources & Searchable Paginated 1,330-Transaction Explorer (spend_12m)
// Zero innerHTML; zero hardcoded personal figures; 100% driven from snap.derived.
(function () {
  const fdState = {
    planTab: 'ongoing', // 'ongoing' | 'one_off' | 'variance' | 'assumptions'
    txnTheme: 'all',
    txnSource: 'all',
    txnQuery: '',
    txnPage: 0,
  };
  const PAGE_SIZE = 50;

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
  function badgeCls(status) {
    const s = String(status || '').toLowerCase();
    if (s.includes('over') || s.includes('risk') || s.includes('slip') || s.includes('red')) return 'risk';
    if (s.includes('watch') || s.includes('warn') || s.includes('amber')) return 'warn';
    if (s.includes('ok') || s.includes('track') || s.includes('under') || s.includes('done')) return 'ok';
    return 'brand';
  }
  function proofVal(proofId, text) {
    if (window.__TK_PROOF__ && proofId) return window.__TK_PROOF__.createProofTrigger(proofId, text);
    return mk('span', '', text);
  }

  function renderWaterfallCard({ derived }) {
    const sp = derived && derived.spend_plan;
    const wf = sp && sp.cash_waterfall;
    if (!wf || typeof wf !== 'object') return null;
    const cur = sp.currency || 'AUD';
    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
    card.appendChild(mk('h2', '', '🌊 Cash Waterfall & Liquidity Stages'));

    const wells = mk('div', 'mm-wells');
    const secCur = wf.secondary_currency || cur;
    const topKpis = [
      ['Liquid Today', fmtMoney(wf.liquid_today_aud, cur), 'var(--mm-brand)', 'kpi-cash-floor'],
      ['Reserve Pool', fmtMoney(wf.reserve_pool, cur), 'var(--mm-ok)', 'kpi-net-equity'],
      ['Post-Milestone Reserve', fmtMoney(wf.post_milestone_reserve, cur), 'var(--mm-ok)', 'kpi-cash-floor'],
      [
        'Secondary Reserve',
        wf.secondary_reserve != null ? fmtMoney(wf.secondary_reserve, secCur) : '—',
        'var(--mm-brand)',
        'kpi-cash-floor',
      ],
    ];
    for (const [lbl, val, col, pid] of topKpis) {
      const w = mk('div', 'mm-well');
      w.style.cursor = 'default';
      w.appendChild(mk('div', 'mm-micro', lbl));
      const kv = mk('div', 'mm-kpi-val');
      kv.style.color = col;
      kv.appendChild(proofVal(pid, val));
      w.appendChild(kv);
      wells.appendChild(w);
    }
    card.appendChild(wells);

    const stages = Array.isArray(wf.stages) ? wf.stages : [];
    if (stages.length) {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Stage', 'Delta', 'Running Balance', 'Notes']) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const st of stages) {
        const tr = document.createElement('tr');
        tr.append(
          mk('td', '', st.label || st.title || st.stage || st.id || '—'),
          mk(
            'td',
            'mm-mono',
            st.delta != null ? fmtMoney(st.delta, cur) : st.amount != null ? fmtMoney(st.amount, cur) : '—',
          ),
          mk(
            'td',
            'mm-mono',
            st.balance != null
              ? fmtMoney(st.balance, cur)
              : st.running_aud != null
                ? fmtMoney(st.running_aud, cur)
                : '—',
          ),
          mk('td', 'mm-sub', st.note || st.detail || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, 'Cash waterfall stages'));
    }
    return card;
  }

  function renderBudgetLinesCard({ derived, onRerender }) {
    const sp = derived && derived.spend_plan;
    if (!sp) return null;
    const cur = sp.currency || 'AUD';
    const ongoing = Array.isArray(sp.ongoing_lines) ? sp.ongoing_lines : [];
    const oneOff = Array.isArray(sp.one_off_lines) ? sp.one_off_lines : [];
    const vTasks = Array.isArray(sp.variance_tasks) ? sp.variance_tasks : [];
    const assump = Array.isArray(sp.assumptions) ? sp.assumptions : [];
    const chLog = Array.isArray(sp.change_log) ? sp.change_log : [];
    if (!ongoing.length && !oneOff.length && !vTasks.length) return null;

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    head.appendChild(mk('h2', '', '📋 Budget Lines, Variance Tasks & Assumptions'));

    const tabs = mk('div', 'mm-icon-group');
    for (const [key, lbl] of [
      ['ongoing', `Ongoing (${ongoing.length})`],
      ['one_off', `One-Off (${oneOff.length})`],
      ['variance', `Variance Tasks (${vTasks.length})`],
      ['assumptions', `Assumptions & Log (${assump.length + chLog.length})`],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (fdState.planTab === key ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        fdState.planTab = key;
        onRerender();
      };
      tabs.appendChild(b);
    }
    head.appendChild(tabs);
    card.appendChild(head);

    if (fdState.planTab === 'ongoing' || fdState.planTab === 'one_off') {
      const list = fdState.planTab === 'ongoing' ? ongoing : oneOff;
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Line', 'Cadence', 'Budget', 'Forecast', 'Variance', 'Status', 'Note'])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const ln of list) {
        const tr = document.createElement('tr');
        const cSt = document.createElement('td');
        cSt.appendChild(mk('span', 'mm-badge ' + badgeCls(ln.status), ln.status || '—'));
        tr.append(
          mk('td', '', ln.name || ln.label || ln.id),
          mk('td', 'mm-sub', ln.cadence || ln.cost_type || '—'),
          mk('td', 'mm-mono', fmtMoney(ln.budget, cur)),
          mk('td', 'mm-mono', fmtMoney(ln.forecast, cur)),
          mk(
            'td',
            'mm-mono',
            `${fmtMoney(ln.variance, cur)}${ln.variance_pct != null ? ` (${ln.variance_pct}%)` : ''}`,
          ),
          cSt,
          mk('td', 'mm-sub', ln.note || ''),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, 'Budget lines'));
    } else if (fdState.planTab === 'variance') {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Line', 'Action / Variance Task', 'Variance', 'Owner']) hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const vt of vTasks) {
        const tr = document.createElement('tr');
        tr.append(
          mk('td', '', vt.line_name || vt.label || vt.line_id || '—'),
          mk('td', '', vt.title || vt.status || '—'),
          mk('td', 'mm-mono', fmtMoney(vt.variance, cur)),
          mk('td', 'mm-sub', vt.owner || '—'),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapScroll(tbl, 'Variance tasks'));
    } else {
      if (assump.length) {
        card.appendChild(mk('strong', '', 'Model Assumptions'));
        const atbl = mk('table', 'mm-table');
        const atb = document.createElement('tbody');
        for (const a of assump) {
          const valText =
            a.value !== undefined
              ? String(a.value)
              : [
                  a.ongoing_factor != null ? `${Math.round(a.ongoing_factor * 100)}% ongoing` : '',
                  a.one_off_factor != null ? `${Math.round(a.one_off_factor * 100)}% one-off` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
          const tr = document.createElement('tr');
          tr.append(
            mk('td', 'mm-mono', a.key || a.label || a.id || ''),
            mk('td', '', valText),
            mk('td', 'mm-sub', a.source || ''),
          );
          atb.appendChild(tr);
        }
        atbl.appendChild(atb);
        card.appendChild(wrapScroll(atbl, 'Model assumptions'));
      }
      if (chLog.length) {
        card.appendChild(mk('strong', '', 'Plan Change Log'));
        const ctbl = mk('table', 'mm-table');
        const ctb = document.createElement('tbody');
        for (const c of chLog) {
          const tr = document.createElement('tr');
          tr.append(
            mk('td', 'mm-mono', c.date || ''),
            mk('td', 'mm-sub', c.scope || ''),
            mk('td', '', c.change || ''),
            mk('td', 'mm-sub', c.impact || ''),
          );
          ctb.appendChild(tr);
        }
        ctbl.appendChild(ctb);
        card.appendChild(wrapScroll(ctbl, 'Plan change log'));
      }
    }
    return card;
  }

  function renderObservedSpend12mCard({ derived, onRerender }) {
    const s12 = derived && derived.spend_12m;
    if (!s12) return null;
    const cur = s12.currency || 'AUD';
    const themes = Array.isArray(s12.themes) ? s12.themes : [];
    const sources = Array.isArray(s12.sources) ? s12.sources : [];
    const txns = Array.isArray(s12.transactions) ? s12.transactions : [];

    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    head.appendChild(mk('h2', '', `🧾 12-Month Observed Spend (${txns.length.toLocaleString('en-AU')} Transactions)`));
    head.appendChild(mk('span', 'mm-badge brand mm-mono', `Total ${fmtMoney(s12.total_observed, cur)}`));
    card.appendChild(head);

    // Sources Strip
    if (sources.length) {
      const sBar = mk('div', 'mm-icon-group');
      const bAll = mk(
        'button',
        'mm-icon-btn' + (fdState.txnSource === 'all' ? ' active' : ''),
        `All Sources (${sources.length})`,
      );
      bAll.type = 'button';
      bAll.onclick = () => {
        fdState.txnSource = 'all';
        fdState.txnPage = 0;
        onRerender();
      };
      sBar.appendChild(bAll);
      for (const src of sources) {
        const b = mk(
          'button',
          'mm-icon-btn' + (fdState.txnSource === src.source ? ' active' : ''),
          `${src.source} (${src.txns})`,
        );
        b.type = 'button';
        b.title = `${src.date_min || ''} → ${src.date_max || ''} · Outflow ${fmtMoney(src.outflow, cur)}`;
        b.onclick = () => {
          fdState.txnSource = src.source;
          fdState.txnPage = 0;
          onRerender();
        };
        sBar.appendChild(b);
      }
      card.appendChild(sBar);
    }

    // Spend Themes Rollup Table (click to filter transactions)
    if (themes.length) {
      const ttbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Spend Theme (click to filter)', 'Txns', '12m Observed', 'Monthly Avg', 'Note'])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      ttbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const th of themes) {
        const isSel = fdState.txnTheme === th.theme;
        const tr = document.createElement('tr');
        if (isSel) tr.style.background = 'color-mix(in srgb, var(--mm-brand) 12%, var(--mm-card))';
        tr.append(
          mk('td', '', (isSel ? '✓ ' : '') + (th.theme || '—')),
          mk('td', 'mm-mono', String(th.txns || 0)),
          mk('td', 'mm-mono', fmtMoney(th.total_observed, cur)),
          mk('td', 'mm-mono', fmtMoney(th.monthly_avg, cur)),
          mk('td', 'mm-sub', th.note || ''),
        );
        tr.onclick = () => {
          fdState.txnTheme = isSel ? 'all' : th.theme;
          fdState.txnPage = 0;
          onRerender();
        };
        tbody.appendChild(tr);
      }
      ttbl.appendChild(tbody);
      card.appendChild(wrapScroll(ttbl, 'Spend themes'));
    }

    // Searchable & Paginated Transactions Explorer
    const q = fdState.txnQuery.trim().toLowerCase();
    const filtered = txns.filter((t) => {
      if (fdState.txnTheme !== 'all' && t.theme !== fdState.txnTheme) return false;
      if (fdState.txnSource !== 'all' && t.source !== fdState.txnSource) return false;
      if (q && !`${t.date} ${t.desc} ${t.theme} ${t.source}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(fdState.txnPage, totalPages - 1);
    const slice = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

    const searchBar = mk('div', 'mm-section-head');
    searchBar.style.marginBottom = '0';
    const inp = document.createElement('input');
    inp.type = 'search';
    inp.dataset.tkSearchId = 'finance-txns';
    inp.placeholder = `Search ${txns.length} transactions (merchant, theme, date)…`;
    inp.value = fdState.txnQuery;
    inp.style.minWidth = '260px';
    inp.oninput = () => {
      fdState.txnQuery = inp.value;
      fdState.txnPage = 0;
      onRerender();
    };
    searchBar.appendChild(inp);

    const pager = mk('div', 'mm-icon-group');
    pager.appendChild(mk('span', 'mm-sub mm-mono', `${filtered.length} matching · Page ${page + 1}/${totalPages}`));
    if (fdState.txnTheme !== 'all' || fdState.txnSource !== 'all' || fdState.txnQuery) {
      const clr = mk('button', 'mm-icon-btn', 'Clear');
      clr.type = 'button';
      clr.onclick = () => {
        fdState.txnTheme = 'all';
        fdState.txnSource = 'all';
        fdState.txnQuery = '';
        fdState.txnPage = 0;
        onRerender();
      };
      pager.appendChild(clr);
    }
    const prev = mk('button', 'mm-icon-btn', '◀ Prev');
    prev.type = 'button';
    prev.disabled = page <= 0;
    prev.onclick = () => {
      fdState.txnPage = Math.max(0, page - 1);
      onRerender();
    };
    const next = mk('button', 'mm-icon-btn', 'Next ▶');
    next.type = 'button';
    next.disabled = page >= totalPages - 1;
    next.onclick = () => {
      fdState.txnPage = Math.min(totalPages - 1, page + 1);
      onRerender();
    };
    pager.append(prev, next);
    searchBar.appendChild(pager);
    card.appendChild(searchBar);

    const wrap = mk('div', 'mm-table-scroll');
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Observed spend transactions');
    wrap.style.cssText =
      'overflow-x:auto;max-height:420px;overflow-y:auto;border:1px solid var(--mm-border);border-radius:10px;';
    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of ['Date', 'Source', 'Description', 'Theme', 'Type', 'Amount']) hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const t of slice) {
      const tr = document.createElement('tr');
      const amtTd = mk('td', 'mm-mono', fmtMoney(t.amount, cur));
      amtTd.style.fontWeight = '600';
      tr.append(
        mk('td', 'mm-mono', t.date || ''),
        mk('td', 'mm-sub', t.source || ''),
        mk('td', '', t.desc || ''),
        mk('td', 'mm-sub', t.theme || ''),
        mk('td', 'mm-sub', t.cost_type || ''),
        amtTd,
      );
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    card.appendChild(wrap);
    return card;
  }

  function renderFinanceDeepSection({ derived }) {
    const stack = mk('div');
    stack.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
    const onRerender = () => {
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    const wf = renderWaterfallCard({ derived });
    if (wf) stack.appendChild(wf);
    const bl = renderBudgetLinesCard({ derived, onRerender });
    if (bl) stack.appendChild(bl);
    const s12 = renderObservedSpend12mCard({ derived, onRerender });
    if (s12) stack.appendChild(s12);
    return stack;
  }

  window.__TK_FINANCE_DEEP__ = {
    renderFinanceDeepSection,
  };
})();
