// Decision Log & Trade-off Cards (Option A) for the Governance lens.
// Reuses the existing `decisions` collection plus linked `situations` and `outcomes`.
// Zero innerHTML; zero hardcoded personal data.
(function () {
  const DECISION_STATUSES = [
    { id: 'proposed', label: 'Proposed', tone: 'warn' },
    { id: 'decided', label: 'Decided', tone: 'ok' },
    { id: 'revisited', label: 'Revisited', tone: 'brand' },
    { id: 'superseded', label: 'Superseded', tone: 'risk' },
  ];

  const dlState = {
    statusFilter: 'all',
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function normalizeDecisionStatus(rec) {
    const raw = String((rec && (rec.status || rec.state)) || '')
      .trim()
      .toLowerCase();
    if (['decided', 'approved', 'accepted', 'final', 'active'].includes(raw)) return 'decided';
    if (['revisited', 'review', 'reopened'].includes(raw)) return 'revisited';
    if (['superseded', 'deprecated', 'rejected', 'archived', 'closed'].includes(raw)) return 'superseded';
    return 'proposed';
  }

  function renderDecisionLogCard({
    decisions = [],
    situations = [],
    outcomes = [],
    onSelect,
    onAddDecision,
    onChangeStatus,
  }) {
    const card = mk('section', 'mm-card');

    const normalized = decisions.map((rec) => ({
      rec,
      status: normalizeDecisionStatus(rec),
      title: String(rec.title || rec.name || rec.decision || rec.id || 'Untitled Decision'),
      rationale: String(rec.why || rec.rationale || rec.summary || rec.note || '').trim(),
      tradeoff: String(rec.tradeoff || rec.tradeoffs || rec.consequences || rec.risk || '').trim(),
      owner: String(rec.owner || rec.decided_by || '').trim(),
      date: String(rec.decided_at || rec.date || rec.updated_at || '').slice(0, 10),
    }));

    const filtered =
      dlState.statusFilter === 'all' ? normalized : normalized.filter((d) => d.status === dlState.statusFilter);

    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '⚖️ Decision Log & Trade-off Register'));
    left.appendChild(
      mk(
        'span',
        'mm-sub',
        'Recorded architectural & project decisions with rationale and trade-offs · Click any card to edit',
      ),
    );
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');
    const filters = [['all', 'All (' + normalized.length + ')'], ...DECISION_STATUSES.map((s) => [s.id, s.label])];
    for (const [k, lbl] of filters) {
      const b = mk('button', 'mm-icon-btn' + (dlState.statusFilter === k ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        dlState.statusFilter = k;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(b);
    }
    if (onAddDecision) {
      const addBtn = mk('button', 'mm-icon-btn active', '+ Log Decision');
      addBtn.type = 'button';
      addBtn.onclick = async () => {
        if (!window.__TK_PROMPT__) return;
        const title = await window.__TK_PROMPT__({
          title: 'Log Decision',
          placeholder: 'Decision title',
          confirmLabel: 'Next',
          required: true,
        });
        if (!title || !title.trim()) return;
        const why = await window.__TK_PROMPT__({
          title: 'Rationale / Key Trade-off',
          message: 'Optional context explaining why this option was chosen.',
          placeholder: 'Rationale or trade-off (optional)',
          confirmLabel: 'Save Decision',
        });
        if (why === null) return;
        onAddDecision(title.trim(), why.trim());
      };
      ctrls.appendChild(addBtn);
    }
    head.appendChild(ctrls);
    card.appendChild(head);

    if (filtered.length === 0) {
      const hint =
        situations.length > 0
          ? 'No decisions logged for this filter yet (' +
            situations.length +
            ' situations tracked). Click "+ Log Decision" to record one.'
          : 'No decisions logged for this filter yet. Click "+ Log Decision" to record a key project choice.';
      card.appendChild(mk('p', 'mm-sub', hint));
      return card;
    }

    const outcomeIndex = new Map(outcomes.map((o) => [o.id, o.title || o.name || o.id]));
    const grid = mk('div', 'dl-grid');

    for (const item of filtered) {
      const statusMeta = DECISION_STATUSES.find((s) => s.id === item.status) || DECISION_STATUSES[0];
      const art = mk('article', 'dl-card');

      const top = mk('div', 'dl-card-top');
      top.appendChild(mk('span', 'mm-badge ' + statusMeta.tone, statusMeta.label));
      if (item.owner) top.appendChild(mk('span', 'kb-chip', item.owner));
      if (item.date) top.appendChild(mk('span', 'kb-chip', item.date));
      art.appendChild(top);

      const titleBtn = mk('button', 'kb-card-title', item.title);
      titleBtn.type = 'button';
      titleBtn.onclick = () => onSelect && onSelect('decisions', item.rec);
      art.appendChild(titleBtn);

      if (item.rationale) {
        art.appendChild(mk('p', 'kb-card-summary', item.rationale.slice(0, 180)));
      }
      if (item.tradeoff) {
        const trBox = mk('div', 'dl-tradeoff');
        trBox.appendChild(mk('strong', '', 'Trade-off: '));
        trBox.appendChild(document.createTextNode(item.tradeoff.slice(0, 140)));
        art.appendChild(trBox);
      }

      const linkedIds = []
        .concat(Array.isArray(item.rec.outcome_ids) ? item.rec.outcome_ids : [])
        .concat(item.rec.outcome_id ? [item.rec.outcome_id] : []);
      if (linkedIds.length > 0) {
        const links = mk('div', 'kb-card-meta');
        for (const oid of linkedIds.slice(0, 3)) {
          links.appendChild(mk('span', 'mm-badge brand', '🏁 ' + (outcomeIndex.get(oid) || oid)));
        }
        art.appendChild(links);
      }

      if (onChangeStatus) {
        const foot = mk('div', 'dl-card-foot');
        for (const st of DECISION_STATUSES) {
          if (st.id === item.status) continue;
          const sb = mk('button', 'kb-move-btn dl-status-btn', st.label);
          sb.type = 'button';
          sb.onclick = () => onChangeStatus(item.rec, st.id);
          foot.appendChild(sb);
        }
        art.appendChild(foot);
      }

      grid.appendChild(art);
    }

    card.appendChild(grid);
    return card;
  }

  window.__TK_DECISION_LOG__ = {
    DECISION_STATUSES,
    normalizeDecisionStatus,
    renderDecisionLogCard,
  };
})();
