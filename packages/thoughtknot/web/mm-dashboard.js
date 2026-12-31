// Compact current-state Dashboard view for ThoughtKnot (zero innerHTML, zero hardcoded personal data).
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmDashboard', {
    financeSnapshot: '💳 Finance Snapshot',
    openFinance: 'Open Finance →',
    inspectCalculationProof: 'Inspect calculation proof',
    currentStateSummary: 'Current state summary',
    sqlcipherLive: '🔒 SQLCipher Live',
    localVault: '⚠ Local workspace',
    now: '⚡ {count} Now',
    risks: '⚠ {count} Risks',
    issues: '🔥 {count} Issues',
    situations: '📌 {count} Situations',
    review: '💬 {count} Review',
    rightNowUpcoming: '⚡ Right Now & Upcoming',
    openPlan: 'Open Plan →',
    dLate: '{count}d late',
    today: 'Today',
    inDays: 'in {count}d',
    owner: 'Owner: {owner}',
    noOpenActions: 'No open actions or upcoming deadlines.',
    strategyOutcomes: '🧭 Strategy & Outcomes',
    openStrategy: 'Open Strategy →',
    nowFloor: 'Now: {current} (floor {floor})',
    outcomeSpecFloor: 'Outcome spec floor',
    target: 'Target: {date}',
    noActiveOutcomes: 'No active outcomes or goals yet.',
    risksIssuesSituations: '⚠ Risks, Issues & Situations',
    openGovernance: 'Open Governance →',
    activeSituation: 'Active situation',
    risk: 'Risk',
    issue: 'Issue',
    noActiveRisks: 'No active risks, issues, or situations.',
    reviewDecisionsResearch: '🔬 Review, Decisions & Research',
    openReview: 'Open Review →',
    notesActions: 'Notes/Actions: {count}',
    signals: 'Signals: {count}',
    needsCheck: 'Needs Check: {count}',
    decisionAwaitingCall: 'Decision awaiting call',
    openQuestion: 'Open question',
    openResearchQueue: 'Open Research Queue →',
    activeAreasWatchers: '📡 Active topics & watchers',
    openWatchers: 'Open Watchers →',
    open: '{count} open',
    unread: '{count} unread',
    activeArea: 'Active topic',
    watcher: 'Watcher',
    active: 'active',
    paused: 'paused',
    tierLocalNotice: 'Tier-1 Local Notice',
    airGappedMailbox: 'Air-gapped mailbox',
  });
  const { choiceName } = window.__TK_WORDS__.names;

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
  const row = (title, sub, badge, tone, onClick) => ({ title, sub, badge, tone, onClick });
  const defaultTone = (val) => {
    const s = String(val || '').toLowerCase();
    if (/^(official|done|green|ok|complete|completed|active|on_track|healthy)$/.test(s)) return 'ok';
    if (/^(high|critical|red|blocked|risk|slipped|open|overdue)$/.test(s)) return 'risk';
    if (/^(medium|amber|warn|watching|mitigating|not checked|in_progress|watch)$/.test(s)) return 'warn';
    return 'brand';
  };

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
    // The app counts more kinds than are given here, and its button in the top bar has to show the same number.
    const own = rv.totalOpen || rv.openSignals.length + rv.needsCheck.length + rv.openComments.length;
    const revTotal = inp.openReviews ?? own;
    const orch = derived?.orchestrator || {};
    const goals = arr('goals');
    const watchers = arr('watchers');
    const finance = window.__TK_DASHBOARD_MONEY__.buildFinanceSnapshot({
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
      if (r.badge) el.appendChild(mk('span', `mm-badge ${r.tone || 'brand'}`, choiceName(r.badge)));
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
    const card = makeCard(say('financeSnapshot'), say('openFinance'), () => go('finance'));
    const list = mk('div', 'mm-dash-kv-list');
    for (const r of fin.rows) {
      const line = mk('div', 'mm-dash-kv');
      line.appendChild(mk('span', 'mm-dash-kv-label', r.label));
      const wrap = mk('span', `mm-dash-kv-val tone-${r.tone || 'brand'}`);
      if (r.proofId && onOpenProof && fin.hasDerived) {
        const pb = mk('button', 'mm-dash-proof', `${r.value} ∑`);
        pb.type = 'button';
        pb.title = say('inspectCalculationProof');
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

  function renderDashboardLens({ state, openReviews, getStoreList, badgeTone, onSelect, onNavigate, onOpenProof }) {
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
    const inp = { derived: state.derived, sqlcipherConnected: state.sqlcipherConnected, openReviews };
    for (const [k, s] of Object.entries(storeMap)) inp[k] = getStoreList(s);
    for (const k of ['decisions', 'questions', 'items', 'feeds', 'files', 'relations', 'comments', 'watchers'])
      inp[k] = state[k] || [];
    const m = buildDashboardModel(inp);
    const wrap = mk('div', 'mm-dash');
    const strip = mk('section', 'mm-card mm-dash-strip');
    strip.setAttribute('aria-label', say('currentStateSummary'));
    const connCls = m.sqlcipherConnected ? 'ok' : 'warn';
    const connTxt = m.sqlcipherConnected ? say('sqlcipherLive') : say('localVault');
    strip.appendChild(mk('span', `mm-badge ${connCls}`, connTxt));
    for (const [lbl, tone, target] of [
      [say('now', { count: m.counts.now }), m.counts.now ? 'brand' : '', 'plan'],
      [say('risks', { count: m.counts.risks }), m.counts.risks ? 'warn' : '', 'governance'],
      [say('issues', { count: m.counts.issues }), m.counts.issues ? 'risk' : '', 'governance'],
      [say('situations', { count: m.counts.situations }), m.counts.situations ? 'warn' : '', 'mission'],
      [say('review', { count: m.counts.review }), m.counts.review ? 'brand' : '', 'review'],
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

    const cNow = makeCard(say('rightNowUpcoming'), say('openPlan'), () => go('plan'));
    addTags(
      cNow,
      m.exceptions.slice(0, 4).map((ex) => [ex.label || ex.kind, toneOf(ex.severity)]),
    );
    const agRows = m.agendaItems.slice(0, 3).map((a) => {
      const when =
        a.diffDays < 0
          ? say('dLate', { count: Math.abs(a.diffDays) })
          : a.diffDays === 0
            ? say('today')
            : say('inDays', { count: a.diffDays });
      const tone = a.diffDays < 0 ? 'risk' : a.diffDays <= 7 ? 'warn' : 'brand';
      return row(a.title, `${a.source}${a.owner ? ' · ' + a.owner : ''}`, when, tone, () => pick(a.store, a.rec));
    });
    const nowRows = m.openNow
      .slice(0, Math.max(2, 5 - agRows.length))
      .map((n) => itemRow('now', n, n.owner ? say('owner', { owner: n.owner }) : '', 'open'));
    addList(cNow, [...agRows, ...nowRows], say('noOpenActions'));
    grid.appendChild(cNow);

    const cStrat = makeCard(say('strategyOutcomes'), say('openStrategy'), () => go('mission'));
    const specRow = (sp) => {
      const sub = sp.current
        ? say('nowFloor', { current: sp.current, floor: sp.threshold || '—' })
        : say('outcomeSpecFloor');
      return row(sp.title || sp.code || sp.id, sub, sp.status || 'watch', toneOf(sp.status), () => go('mission'));
    };
    const stratRows = [
      ...m.primaryOutcomes
        .slice(0, 4)
        .map((o) =>
          itemRow('outcomes', o, o.target_date ? say('target', { date: o.target_date }) : o.code || '', 'active'),
        ),
      ...m.attentionSpecs.slice(0, 2).map(specRow),
    ];
    if (!stratRows.length)
      stratRows.push(
        ...m.goals
          .slice(0, 4)
          .map((g) => itemRow('goals', g, g.owner ? say('owner', { owner: g.owner }) : '', 'active')),
      );
    addList(cStrat, stratRows, say('noActiveOutcomes'));
    grid.appendChild(cStrat);
    grid.appendChild(makeFinanceCard(m.finance, go, onOpenProof));

    const cGov = makeCard(say('risksIssuesSituations'), say('openGovernance'), () => go('governance'));
    const govRows = [
      ...m.activeSituations.slice(0, 2).map((s) => itemRow('situations', s, say('activeSituation'), 'warn')),
      ...m.openRisks.slice(0, 2).map((r) => itemRow('risks', r, say('risk'), 'warn')),
      ...m.openIssues.slice(0, 2).map((i) => itemRow('issues', i, say('issue'), 'risk')),
    ];
    addList(cGov, govRows, say('noActiveRisks'));
    grid.appendChild(cGov);

    const cRes = makeCard(say('reviewDecisionsResearch'), say('openReview'), () => go('review'));
    const rs = m.reviewSummary;
    addTags(cRes, [
      [say('signals', { count: rs.signals })],
      [say('needsCheck', { count: rs.needsCheck })],
      [say('notesActions', { count: rs.comments })],
    ]);
    const resRows = [
      ...m.openDecisions.slice(0, 2).map((d) => itemRow('decisions', d, say('decisionAwaitingCall'), 'proposed')),
      ...m.openQuestions.slice(0, 2).map((q) => itemRow('questions', q, say('openQuestion'), 'medium')),
    ];
    if (resRows.length) addList(cRes, resRows);
    else {
      const goRes = mk('button', 'mm-dash-link', say('openResearchQueue'));
      goRes.type = 'button';
      goRes.onclick = () => go('research');
      cRes.appendChild(goRes);
    }
    grid.appendChild(cRes);

    if (m.projects.length || m.watchers.length || m.tier1Unread > 0) {
      const cAreas = makeCard(say('activeAreasWatchers'), say('openWatchers'), () => go('watchers'));
      const pRow = (p) => {
        const badge = p.now_open_count
          ? say('open', { count: p.now_open_count })
          : p.mailbox_unread
            ? say('unread', { count: p.mailbox_unread })
            : say('active');
        const tone = p.now_open_count || p.mailbox_unread ? 'warn' : 'ok';
        return row(p.name || p.slug || p.id, say('activeArea'), badge, tone, () => go('mission'));
      };
      const wRow = (w) => {
        const active = w.enabled !== false;
        return row(
          w.name || w.title || w.id,
          say('watcher'),
          say(active ? 'active' : 'paused'),
          active ? 'ok' : 'warn',
          () => go('watchers'),
        );
      };
      const t1 = m.tier1Unread
        ? [row(say('tierLocalNotice'), say('airGappedMailbox'), say('unread', { count: m.tier1Unread }), 'risk')]
        : [];
      addList(cAreas, [...m.projects.slice(0, 4).map(pRow), ...t1, ...m.watchers.slice(0, 2).map(wRow)]);
      grid.appendChild(cAreas);
    }
    wrap.appendChild(grid);
    return wrap;
  }

  window.__TK_DASHBOARD__ = { buildDashboardModel, renderDashboardLens };
})();
