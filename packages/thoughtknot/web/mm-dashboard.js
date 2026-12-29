// Compact current-state Dashboard view for ThoughtKnot (zero innerHTML, zero hardcoded personal data).
(function () {
  const CLOSED = new Set([
    'done',
    'complete',
    'completed',
    'closed',
    'resolved',
    'mitigated',
    'dismissed',
    'superseded',
  ]);
  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  };
  const isClosed = (r) => CLOSED.has(String(r?.status || r?.lifecycle_status || '').toLowerCase());
  const numVal = (r, keys) => Number(keys.map((k) => Number(r?.[k])).find(Number.isFinite) || 0);
  const row = (title, sub, badge, tone, onClick) => ({ title, sub, badge, tone, onClick });
  const fmtMoney = (val, cur) => {
    if (val == null || !Number.isFinite(Number(val))) return '—';
    const n = Number(val);
    const sym = cur === 'GBP' ? '£' : cur === 'EUR' ? '€' : '$';
    return `${n < 0 ? '-' : ''}${sym}${Math.round(Math.abs(n)).toLocaleString('en-AU')}`;
  };
  const defaultTone = (val) => {
    const s = String(val || '').toLowerCase();
    if (/^(official|done|green|ok|complete|completed|active|on_track|healthy)$/.test(s)) return 'ok';
    if (/^(high|critical|red|blocked|risk|slipped|open|overdue)$/.test(s)) return 'risk';
    if (/^(medium|amber|warn|watching|mitigating|not checked|in_progress|watch)$/.test(s)) return 'warn';
    return 'brand';
  };

  function buildFinanceSnapshot({ derived, spendOngoing = [], spendOneOff = [], assets = [], contracts = [] }) {
    const plan = derived?.spend_plan;
    const dAssets = derived?.assets;
    const dContracts = derived?.contracts;
    const cur = plan?.currency || dAssets?.currency || dContracts?.currency || 'AUD';
    const rows = [];
    if (plan?.monthly_by_scenario) {
      const mbs = plan.monthly_by_scenario;
      const list = mbs[mbs.base ? 'base' : Object.keys(mbs)[0]] || [];
      const curr = list.find((m) => m.month === (plan.today_month || new Date().toISOString().slice(0, 7))) || list[0];
      const last = list.at(-1);
      const crunches = list.filter((m) => m.crunch).length;
      if (curr) {
        const ct = curr.closing_cash < 0 ? 'risk' : curr.crunch ? 'warn' : 'ok';
        const ot = curr.one_off > curr.ongoing ? 'warn' : 'brand';
        rows.push({
          label: `Cash (${curr.month})`,
          value: fmtMoney(curr.closing_cash, cur),
          tone: ct,
          proofId: 'kpi-cash-floor',
        });
        rows.push({ label: `Outflow (${curr.month})`, value: fmtMoney(curr.total_out, cur), tone: ot });
      }
      if (last && last !== curr) {
        const lt = last.closing_cash < 0 ? 'risk' : crunches ? 'warn' : 'ok';
        rows.push({
          label: `Window End (${last.month})`,
          value: fmtMoney(last.closing_cash, cur),
          tone: lt,
          note: crunches ? `${crunches} crunch mo` : '',
        });
      }
    } else {
      const ong = spendOngoing.reduce((a, r) => a + numVal(r, ['monthly_aud', 'monthly', 'amount']), 0);
      const one = spendOneOff.reduce((a, r) => a + numVal(r, ['amount_aud', 'amount', 'cost']), 0);
      rows.push({ label: 'Ongoing Spend (/mo)', value: fmtMoney(ong, cur), tone: 'brand' });
      rows.push({ label: 'One-Off Spend', value: fmtMoney(one, cur), tone: one > 0 ? 'warn' : 'ok' });
    }
    if (dAssets?.totals?.net_equity != null) {
      const net = dAssets.totals.net_equity;
      rows.push({
        label: 'Net Equity',
        value: fmtMoney(net, cur),
        tone: net >= 0 ? 'ok' : 'risk',
        proofId: 'kpi-net-equity',
      });
    } else {
      const sumA = assets.reduce((a, r) => a + numVal(r, ['value_aud', 'gross_value', 'value']), 0);
      rows.push({ label: `Tracked Assets (${assets.length})`, value: fmtMoney(sumA, cur), tone: 'ok' });
    }
    const cItems = Array.isArray(dContracts?.items) ? dContracts.items : contracts;
    const exp = cItems.filter((c) => Boolean(c.expiring_soon)).length;
    rows.push({
      label: 'Contracts',
      value: exp ? `${cItems.length} (${exp} expiring)` : `${cItems.length}`,
      tone: exp ? 'warn' : 'brand',
    });
    return { currency: cur, hasDerived: Boolean(plan?.monthly_by_scenario || dAssets?.totals), rows };
  }

  function buildDashboardModel(inp = {}) {
    const arr = (k) => (Array.isArray(inp[k]) ? inp[k] : []);
    const derived = inp.derived || null;
    const openNow = arr('now').filter((r) => !isClosed(r));
    const openRisks = arr('risks').filter((r) => !isClosed(r));
    const openIssues = arr('issues').filter((r) => !isClosed(r));
    const openDecisions = arr('decisions').filter((r) =>
      ['proposed', 'revisited', 'reopened', ''].includes(String(r?.status || '').toLowerCase()),
    );
    const openQuestions = arr('questions').filter((q) => !q?.answer);
    const activeSituations = Array.isArray(derived?.situations?.active)
      ? derived.situations.active
      : arr('situations').filter((s) => s && s.active !== false && !isClosed(s));
    const dOut = derived?.strategic_outcomes?.length ? derived.strategic_outcomes : arr('outcomes');
    const primOut = dOut.filter((o) => String(o.level || '').toLowerCase() !== 'sub');
    const attentionSpecs = (derived?.outcome_specs || []).filter((s) => /watch|risk|red|amber/i.test(s.status || ''));
    const ag = window.__TK_EXECUTION_VIEWS__?.collectFocusAgenda?.({
      schedule: arr('schedule'),
      recurringItems: arr('recurringItems'),
      contracts: arr('contracts'),
      nowItems: arr('now'),
      nowMs: inp.nowMs ?? Date.now(),
    }) || { overdue: [], week1: [], week2: [] };
    const rv = window.__TK_REVIEW_INBOX__?.computeInboxSummary?.({
      feeds: arr('feeds'),
      items: arr('items'),
      files: arr('files'),
      relations: arr('relations'),
      comments: arr('comments'),
    }) || {
      openSignals: arr('feeds').filter((f) => f && f.status !== 'resolved' && f.status !== 'dismissed'),
      needsCheck: arr('items').filter((it) => it?.trust_status === 'not checked'),
      openComments: arr('comments').filter((c) => c && c.status !== 'resolved'),
    };
    const revTotal = rv.totalOpen || rv.openSignals.length + rv.needsCheck.length + rv.openComments.length;
    const orch = derived?.orchestrator || {};
    const goals = arr('goals');
    const watchers = arr('watchers');
    const finance = buildFinanceSnapshot({
      derived,
      spendOngoing: arr('spendOngoing'),
      spendOneOff: arr('spendOneOff'),
      assets: arr('assets'),
      contracts: arr('contracts'),
    });
    return {
      sqlcipherConnected: Boolean(inp.sqlcipherConnected),
      counts: {
        now: openNow.length,
        risks: openRisks.length,
        issues: openIssues.length,
        situations: activeSituations.length,
        review: revTotal,
        goals: goals.length,
        outcomes: dOut.length,
        decisions: openDecisions.length,
        questions: openQuestions.length,
        watchers: watchers.length,
      },
      exceptions: Array.isArray(derived?.exceptions) ? derived.exceptions : [],
      agendaItems: [...ag.overdue, ...ag.week1, ...ag.week2],
      openNow,
      primaryOutcomes: primOut.length ? primOut : dOut,
      goals,
      attentionSpecs,
      finance,
      activeSituations,
      openRisks,
      openIssues,
      reviewSummary: {
        signals: rv.openSignals.length,
        needsCheck: rv.needsCheck.length,
        comments: rv.openComments.length,
        total: revTotal,
      },
      openDecisions,
      openQuestions,
      projects: Array.isArray(orch.projects) ? orch.projects : [],
      tier1Unread: Number(orch.tier1_mailbox_notice?.unread_count) || 0,
      watchers,
    };
  }

  function makeCard(title, actionLabel, onAction) {
    const card = mk('section', 'mm-card mm-dash-card');
    const head = mk('div', 'mm-dash-card-head');
    head.appendChild(mk('h2', 'mm-dash-card-title', title));
    if (actionLabel && onAction) {
      const btn = mk('button', 'mm-dash-link', actionLabel);
      btn.type = 'button';
      btn.onclick = onAction;
      head.appendChild(btn);
    }
    card.appendChild(head);
    return card;
  }

  function addList(card, rows, emptyText) {
    if (!rows.length) {
      if (emptyText) card.appendChild(mk('p', 'mm-sub', emptyText));
      return;
    }
    const list = mk('div', 'mm-dash-list');
    for (const r of rows) {
      const el = mk('button', 'mm-dash-row');
      el.type = 'button';
      if (r.onClick) el.onclick = r.onClick;
      else el.disabled = true;
      const left = mk('div', 'mm-dash-row-main');
      left.appendChild(mk('span', 'mm-dash-row-title', r.title));
      if (r.sub) left.appendChild(mk('span', 'mm-dash-row-sub', r.sub));
      el.appendChild(left);
      if (r.badge) el.appendChild(mk('span', `mm-badge ${r.tone || 'brand'}`, r.badge));
      list.appendChild(el);
    }
    card.appendChild(list);
  }

  function addTags(card, tags) {
    if (!tags.length) return;
    const bar = mk('div', 'mm-dash-tags');
    for (const [text, tone] of tags) bar.appendChild(mk('span', tone ? `mm-badge ${tone}` : 'mm-badge', text));
    card.appendChild(bar);
  }

  function makeFinanceCard(fin, go, onOpenProof) {
    const card = makeCard('💳 Finance Snapshot', 'Open Finance →', () => go('finance'));
    const list = mk('div', 'mm-dash-kv-list');
    for (const r of fin.rows) {
      const line = mk('div', 'mm-dash-kv');
      line.appendChild(mk('span', 'mm-dash-kv-label', r.label));
      const wrap = mk('span', `mm-dash-kv-val tone-${r.tone || 'brand'}`);
      if (r.proofId && onOpenProof && fin.hasDerived) {
        const pb = mk('button', 'mm-dash-proof', `${r.value} ∑`);
        pb.type = 'button';
        pb.title = 'Inspect calculation proof';
        pb.onclick = () => onOpenProof(r.proofId);
        wrap.appendChild(pb);
      } else wrap.appendChild(mk('strong', 'mm-mono', r.value));
      if (r.note) wrap.appendChild(mk('span', 'mm-badge warn', r.note));
      line.appendChild(wrap);
      list.appendChild(line);
    }
    card.appendChild(list);
    return card;
  }

  function renderDashboardLens({ state, getStoreList, badgeTone, onSelect, onNavigate, onOpenProof }) {
    const toneOf = typeof badgeTone === 'function' ? badgeTone : defaultTone;
    const go = (t) => onNavigate?.(t);
    const pick = (st, rec) => onSelect?.(st, rec);
    const storeMap = {
      goals: 'goals',
      outcomes: 'outcomes',
      now: 'now',
      risks: 'risks',
      issues: 'issues',
      situations: 'situations',
      schedule: 'schedule',
      recurringItems: 'recurring_items',
      contracts: 'contracts',
      spendOngoing: 'spend_ongoing',
      spendOneOff: 'spend_one_off',
      assets: 'assets',
    };
    const inp = { derived: state.derived, sqlcipherConnected: state.sqlcipherConnected };
    for (const [k, s] of Object.entries(storeMap)) inp[k] = getStoreList(s);
    for (const k of ['decisions', 'questions', 'items', 'feeds', 'files', 'relations', 'comments', 'watchers'])
      inp[k] = state[k] || [];
    const m = buildDashboardModel(inp);
    const wrap = mk('div', 'mm-dash');
    const strip = mk('section', 'mm-card mm-dash-strip');
    strip.setAttribute('aria-label', 'Current state summary');
    const connCls = m.sqlcipherConnected ? 'ok' : 'warn';
    const connTxt = m.sqlcipherConnected ? '🔒 SQLCipher Live' : '⚠ Local Vault';
    strip.appendChild(mk('span', `mm-badge ${connCls}`, connTxt));
    for (const [lbl, tone, target] of [
      [`⚡ ${m.counts.now} Now`, m.counts.now ? 'brand' : '', 'plan'],
      [`⚠ ${m.counts.risks} Risks`, m.counts.risks ? 'warn' : '', 'governance'],
      [`🔥 ${m.counts.issues} Issues`, m.counts.issues ? 'risk' : '', 'governance'],
      [`📌 ${m.counts.situations} Situations`, m.counts.situations ? 'warn' : '', 'mission'],
      [`💬 ${m.counts.review} Review`, m.counts.review ? 'brand' : '', 'review'],
    ]) {
      const b = mk('button', `mm-dash-pill${tone ? ' tone-' + tone : ''}`, lbl);
      b.type = 'button';
      b.onclick = () => go(target);
      strip.appendChild(b);
    }
    wrap.appendChild(strip);

    const grid = mk('div', 'mm-dash-grid');
    const itemRow = (st, r, sub, fb) => {
      const title = `${r.icon ? r.icon + ' ' : ''}${r.title || r.short_label || r.name || r.question || r.id}`;
      const badge = r.severity || r.status || r.priority || fb;
      return row(title, sub, badge, toneOf(badge), () => pick(st, r));
    };

    const cNow = makeCard('⚡ Right Now & Upcoming', 'Open Plan →', () => go('plan'));
    addTags(
      cNow,
      m.exceptions.slice(0, 4).map((ex) => [ex.label || ex.kind, toneOf(ex.severity)]),
    );
    const agRows = m.agendaItems.slice(0, 3).map((a) => {
      const when = a.diffDays < 0 ? `${Math.abs(a.diffDays)}d late` : a.diffDays === 0 ? 'Today' : `in ${a.diffDays}d`;
      const tone = a.diffDays < 0 ? 'risk' : a.diffDays <= 7 ? 'warn' : 'brand';
      return row(a.title, `${a.source}${a.owner ? ' · ' + a.owner : ''}`, when, tone, () => pick(a.store, a.rec));
    });
    const nowRows = m.openNow
      .slice(0, Math.max(2, 5 - agRows.length))
      .map((n) => itemRow('now', n, n.owner ? `Owner: ${n.owner}` : '', 'open'));
    addList(cNow, [...agRows, ...nowRows], 'No open actions or upcoming deadlines.');
    grid.appendChild(cNow);

    const cStrat = makeCard('🧭 Strategy & Outcomes', 'Open Strategy →', () => go('mission'));
    const specRow = (sp) => {
      const sub = sp.current ? `Now: ${sp.current} (floor ${sp.threshold || '—'})` : 'Outcome spec floor';
      return row(sp.title || sp.code || sp.id, sub, sp.status || 'watch', toneOf(sp.status), () => go('mission'));
    };
    const stratRows = [
      ...m.primaryOutcomes
        .slice(0, 4)
        .map((o) => itemRow('outcomes', o, o.target_date ? `Target: ${o.target_date}` : o.code || '', 'active')),
      ...m.attentionSpecs.slice(0, 2).map(specRow),
    ];
    if (!stratRows.length)
      stratRows.push(
        ...m.goals.slice(0, 4).map((g) => itemRow('goals', g, g.owner ? `Owner: ${g.owner}` : '', 'active')),
      );
    addList(cStrat, stratRows, 'No active outcomes or goals yet.');
    grid.appendChild(cStrat);
    grid.appendChild(makeFinanceCard(m.finance, go, onOpenProof));

    const cGov = makeCard('⚠ Risks, Issues & Situations', 'Open Governance →', () => go('governance'));
    const govRows = [
      ...m.activeSituations.slice(0, 2).map((s) => itemRow('situations', s, 'Active situation', 'warn')),
      ...m.openRisks.slice(0, 2).map((r) => itemRow('risks', r, 'Risk', 'warn')),
      ...m.openIssues.slice(0, 2).map((i) => itemRow('issues', i, 'Issue', 'risk')),
    ];
    addList(cGov, govRows, 'No active risks, issues, or situations.');
    grid.appendChild(cGov);

    const cRes = makeCard('🔬 Review, Decisions & Research', 'Open Review →', () => go('review'));
    const rs = m.reviewSummary;
    addTags(cRes, [[`Signals: ${rs.signals}`], [`Needs Check: ${rs.needsCheck}`], [`Notes/Actions: ${rs.comments}`]]);
    const resRows = [
      ...m.openDecisions.slice(0, 2).map((d) => itemRow('decisions', d, 'Decision awaiting call', 'proposed')),
      ...m.openQuestions.slice(0, 2).map((q) => itemRow('questions', q, 'Open question', 'medium')),
    ];
    if (resRows.length) addList(cRes, resRows);
    else {
      const goRes = mk('button', 'mm-dash-link', 'Open Research Queue →');
      goRes.type = 'button';
      goRes.onclick = () => go('research');
      cRes.appendChild(goRes);
    }
    grid.appendChild(cRes);

    if (m.projects.length || m.watchers.length || m.tier1Unread > 0) {
      const cAreas = makeCard('📡 Active Areas & Watchers', 'Open Watchers →', () => go('watchers'));
      const pRow = (p) => {
        const badge = p.now_open_count
          ? `${p.now_open_count} open`
          : p.mailbox_unread
            ? `${p.mailbox_unread} unread`
            : 'active';
        const tone = p.now_open_count || p.mailbox_unread ? 'warn' : 'ok';
        return row(p.name || p.slug || p.id, 'Active area', badge, tone, () => go('mission'));
      };
      const wRow = (w) => {
        const active = w.enabled !== false;
        return row(w.name || w.title || w.id, 'Watcher', active ? 'active' : 'paused', active ? 'ok' : 'warn', () =>
          go('watchers'),
        );
      };
      const t1 = m.tier1Unread
        ? [row('Tier-1 Local Notice', 'Air-gapped mailbox', `${m.tier1Unread} unread`, 'risk')]
        : [];
      addList(cAreas, [...m.projects.slice(0, 4).map(pRow), ...t1, ...m.watchers.slice(0, 2).map(wRow)]);
      grid.appendChild(cAreas);
    }
    wrap.appendChild(grid);
    return wrap;
  }

  window.__TK_DASHBOARD__ = { buildDashboardModel, renderDashboardLens };
})();
