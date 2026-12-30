// Stage 6 Widgets: Document View (Brief/Dossier + Auto TOC + Expandable ∑ Proofs + Tufte Margins),
// Compare Split-Pane (Side-by-Side 2-Pane Views), and History Time-Range Presets + Raw JSON Toggle.
// Zero innerHTML; integrates seamlessly with Publisher Presets and Print/PDF.
(function () {
  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  const st6 = {
    docMode: 'brief',
    compareMode: false,
    comparePreset: 'goals_vs_risks',
    historyRange: 'all',
    historyRawJson: false,
  };

  function getContextModes() {
    const reg = window.__TK_VIEW_REGISTRY__;
    if (reg && typeof reg.getContextModes === 'function') return reg.getContextModes();
    return [
      ['dashboard', '📊 Dashboard'],
      ['all', '🌐 Full Mission'],
    ];
  }

  /** Widget 1: Document Brief/Dossier Toolbar + In-Context Scope + Auto TOC + Compare Split-Pane */
  function renderPublishControlsCard({
    goals = [],
    outcomes = [],
    risks = [],
    schedule = [],
    publishContext = 'mission',
    backLens = 'mission',
    onContextChange,
    onBack,
    onSelect,
  }) {
    const contextModes = getContextModes();
    const ctxMeta = contextModes.find((c) => c[0] === publishContext) || contextModes[0];
    const lensLabels =
      window.__TK_VIEW_REGISTRY__ && typeof window.__TK_VIEW_REGISTRY__.getLensLabels === 'function'
        ? window.__TK_VIEW_REGISTRY__.getLensLabels()
        : {};
    const backMeta = contextModes.find((c) => c[0] === backLens) || null;
    const backLabel = backMeta
      ? backMeta[1].replace(/^[^\s]+\s+/, '')
      : lensLabels[backLens] || (backLens ? backLens.charAt(0).toUpperCase() + backLens.slice(1) : 'Dashboard');
    const card = mk('section', 'mm-card tk-pub-edit-chrome');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '📑 Publish — ' + ctxMeta[1]));
    left.appendChild(
      mk('span', 'mm-sub', 'Publishing in context · switch scope, Brief/Dossier depth, or compare side-by-side'),
    );
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');
    if (onBack) {
      const backBtn = mk('button', 'mm-icon-btn', '← Back to ' + backLabel);
      backBtn.type = 'button';
      backBtn.onclick = () => onBack();
      ctrls.appendChild(backBtn);
    }
    const modePill = mk('div', 'mm-mode-pill');
    for (const [m, lbl] of [
      ['brief', 'Brief'],
      ['dossier', 'Full Dossier'],
    ]) {
      const b = mk('button', st6.docMode === m ? 'active' : '', lbl);
      b.type = 'button';
      b.onclick = () => {
        st6.docMode = m;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      modePill.appendChild(b);
    }
    ctrls.appendChild(modePill);

    const cmpBtn = mk(
      'button',
      'mm-icon-btn' + (st6.compareMode ? ' active' : ''),
      st6.compareMode ? '✕ Close Compare' : '⚖️ Compare Split',
    );
    cmpBtn.type = 'button';
    cmpBtn.onclick = () => {
      st6.compareMode = !st6.compareMode;
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    ctrls.appendChild(cmpBtn);
    head.appendChild(ctrls);
    card.appendChild(head);

    // Context scope selector strip
    const ctxRow = mk('div', 'mm-icon-group');
    ctxRow.style.marginBottom = '10px';
    ctxRow.appendChild(mk('span', 'mm-micro', 'Context:'));
    const ctxPill = mk('div', 'mm-mode-pill');
    for (const [cid, clbl] of contextModes) {
      const b = mk('button', publishContext === cid ? 'active' : '', clbl);
      b.type = 'button';
      b.onclick = () => {
        if (onContextChange) onContextChange(cid);
      };
      ctxPill.appendChild(b);
    }
    ctxRow.appendChild(ctxPill);
    card.appendChild(ctxRow);

    // Auto-generated TOC strip
    const toc = mk('div', 'mm-icon-group');
    toc.style.marginBottom = st6.compareMode ? '12px' : '0';
    toc.appendChild(mk('span', 'mm-micro', 'TOC:'));
    for (const [lbl, cnt] of [
      ['Goals', goals.length],
      ['Outcomes', outcomes.length],
      ['Risks', risks.length],
      ['Schedule', schedule.length],
    ]) {
      toc.appendChild(mk('span', 'mm-badge', lbl + ' (' + cnt + ')'));
    }
    card.appendChild(toc);

    // Dossier expandable ∑ proof summary
    if (st6.docMode === 'dossier') {
      const det = document.createElement('details');
      det.style.marginTop = '10px';
      const sum = document.createElement('summary');
      sum.textContent =
        '∑ Inline Dossier Proof & Coverage Summary (' +
        goals.length +
        ' Goals · ' +
        outcomes.length +
        ' Outcomes · ' +
        risks.length +
        ' Risks)';
      sum.style.cursor = 'pointer';
      sum.style.fontWeight = '600';
      det.appendChild(sum);
      const pre = mk(
        'pre',
        'mm-mono',
        JSON.stringify(
          { goals: goals.length, outcomes: outcomes.length, risks: risks.length, milestones: schedule.length },
          null,
          2,
        ),
      );
      pre.style.marginTop = '6px';
      det.appendChild(pre);
      card.appendChild(det);
    }

    // Compare Split-Pane (2-column side-by-side)
    if (st6.compareMode) {
      const pairBar = mk('div', 'mm-icon-group');
      pairBar.style.margin = '10px 0';
      for (const [pid, lbl] of [
        ['goals_vs_risks', 'Goals ⇄ Risks'],
        ['outcomes_vs_schedule', 'Outcomes ⇄ Schedule'],
      ]) {
        const b = mk('button', 'mm-icon-btn' + (st6.comparePreset === pid ? ' active' : ''), lbl);
        b.type = 'button';
        b.onclick = () => {
          st6.comparePreset = pid;
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
        };
        pairBar.appendChild(b);
      }
      card.appendChild(pairBar);

      const grid = mk('div');
      grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;';
      const [lTitle, lStore, lRows, rTitle, rStore, rRows] =
        st6.comparePreset === 'outcomes_vs_schedule'
          ? ['🏁 Outcomes', 'outcomes', outcomes, '📅 Schedule', 'schedule', schedule]
          : ['🎯 Goals', 'goals', goals, '⚠ Risks', 'risks', risks];

      for (const [t, store, rows] of [
        [lTitle, lStore, lRows],
        [rTitle, rStore, rRows],
      ]) {
        const pane = mk('div', 'tk-pub-card');
        pane.appendChild(mk('h4', 'tk-pub-block-title', t + ' (' + rows.length + ')'));
        for (const rec of rows.slice(0, 12)) {
          const item = mk('div', 'mm-sub', '• ' + (rec.title || rec.name || rec.id));
          item.style.cursor = 'pointer';
          item.style.padding = '3px 0';
          item.onclick = () => onSelect && onSelect(store, rec);
          pane.appendChild(item);
        }
        grid.appendChild(pane);
      }
      card.appendChild(grid);
    }

    return card;
  }

  /** Widget 2: History Time-Range Presets (Last Save, 24h, 7d, 30d, All) + Raw JSON Toggle */
  function filterJournalByPreset(journal) {
    if (!Array.isArray(journal)) return [];
    if (st6.historyRange === 'last') return journal.slice(0, 1);
    const hours =
      st6.historyRange === '24h' ? 24 : st6.historyRange === '7d' ? 168 : st6.historyRange === '30d' ? 720 : 0;
    if (!hours) return journal;
    const cutoff = Date.now() - hours * 3600e3;
    return journal.filter((v) => Date.parse(v.ts || 0) >= cutoff);
  }

  function renderHistoryControlsBar() {
    const bar = mk('div', 'mm-section-head');
    const presets = mk('div', 'mm-icon-group');
    for (const [id, lbl] of [
      ['all', 'All'],
      ['last', 'Last Save'],
      ['24h', '24h'],
      ['7d', '7d'],
      ['30d', '30d'],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (st6.historyRange === id ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        st6.historyRange = id;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      presets.appendChild(b);
    }
    const rawBtn = mk(
      'button',
      'mm-icon-btn' + (st6.historyRawJson ? ' active' : ''),
      st6.historyRawJson ? 'Semantic Diff' : '{ } Raw JSON',
    );
    rawBtn.type = 'button';
    rawBtn.onclick = () => {
      st6.historyRawJson = !st6.historyRawJson;
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    presets.appendChild(rawBtn);
    bar.appendChild(presets);
    return bar;
  }

  window.__TK_STAGE6__ = {
    renderPublishControlsCard,
    renderHistoryControlsBar,
    filterJournalByPreset,
    isRawJson: () => st6.historyRawJson,
  };
})();
