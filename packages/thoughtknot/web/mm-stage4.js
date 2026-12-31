// Stage 4 Widgets: Risk Appetite Heatmap, Connection Atlas, and Glossary Explorer.
// Uses superscript ∑ for calculation proofs so it never collides with FX Rate.
// Also includes parameterised Finance Summary and Slide Deck Present Modal.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmStage4', {
    riskAppetiteHeatmap: '⚠ 4×4 Risk Appetite Heatmap',
    likelihoodImpactClick: 'Likelihood × Impact (1–16) · Click any cell to filter the risk register',
    clearCellFilter: '✕ Clear Cell Filter',
    lIScore: 'L{lik} × I{imp} · Score {score}',
    filterRisksLikelihood: 'Filter risks likelihood {lik} impact {imp} ({count})',
    inspectRisk: 'Inspect risk {title}',
    connectionAtlasSwimlanes: '🕸️ Connection Atlas (Swimlanes & Proportional Flows)',
    strategy: 'Strategy',
    moneySankey: 'Money Sankey',
    risk: 'Risk',
    people: 'People',
    inspect: 'Inspect {title}',
    glossaryTermsClick: '📖 Glossary ({count} Terms · Click any term for inline ELI12 popover)',
    filterGlossary: 'Filter glossary…',
    noDefinitionYet: 'No definition yet.',
    example: 'Example: {example}',
    glossary: 'Glossary',
    financeOverviewClick: '💳 Finance Overview (Click ∑ on any metric to inspect calculation)',
    ongoingSpendMo: 'Ongoing Spend (/mo)',
    oneOffSpend: 'One-Off Spend',
    trackedAssets: 'Tracked Assets ({count})',
    activeContracts: 'Active Contracts',
    inspectCalculationBreakdown: 'Inspect calculation breakdown',
    calculationProof: '{label} — Calculation Proof',
    noRowsRecorded: 'No rows recorded.',
    proof: '∑ Proof',
    executivePosture: 'Executive Posture',
    goalsTracked: 'Goals tracked: {count}',
    outcomes: 'Outcomes: {count}',
    openRisks: 'Open Risks: {count}',
    activeSituations: 'Active Situations: {count}',
    goal: 'Goal · {title}',
    activeMissionGoal: 'Active mission goal.',
    status: 'Status: {status}',
    active: 'active',
    open: 'open',
    owner: 'Owner: {owner}',
    topRisks: 'Top Risks',
    slide: 'Slide {number} / {count}',
    prev: '← Prev',
    next: 'Next →',
    closeEsc: '✕ Close (Esc)',
  });
  const { choiceName } = window.__TK_WORDS__.names;

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const makeAct = (node, label, fn) =>
    window.__TK_A11Y__ && typeof window.__TK_A11Y__.makeActivatable === 'function'
      ? window.__TK_A11Y__.makeActivatable(node, label, fn)
      : (node.onclick = fn);

  const svgEl = (tag, attrs = {}) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  const st4 = {
    atlasLens: 'strategy',
    riskCellFilter: null,
    glossaryQuery: '',
    slideIdx: 0,
  };

  /** Anchored Popover (shared by ∑ Calculation Proof Inspector & Inline Glossary Popover) */
  function openAnchoredPeek(anchorEl, title, lines, badgeText) {
    let pop = document.getElementById('mmAnchoredPeek');
    if (!pop) {
      pop = mk('div', 'theme-popover');
      pop.id = 'mmAnchoredPeek';
      document.body.appendChild(pop);
      document.addEventListener('click', (ev) => {
        if (!pop.hidden && !pop.contains(ev.target) && !ev.target.closest('.mm-calc-trigger,.mm-gloss-term')) {
          pop.hidden = true;
        }
      });
    }
    pop.textContent = '';
    const head = mk('div', 'tp-row');
    head.appendChild(mk('strong', '', title));
    if (badgeText) head.appendChild(mk('span', 'mm-badge brand', badgeText));
    const cls = mk('button', 'tp-chip', '✕');
    cls.type = 'button';
    cls.onclick = () => {
      pop.hidden = true;
    };
    head.appendChild(cls);
    pop.appendChild(head);

    for (const line of lines) {
      const p = mk('div', 'mm-sub', line);
      p.style.paddingTop = '4px';
      pop.appendChild(p);
    }

    pop.hidden = false;
    if (anchorEl && anchorEl.getBoundingClientRect) {
      const r = anchorEl.getBoundingClientRect();
      pop.style.top = Math.min(window.innerHeight - 240, Math.max(16, r.bottom + 8)) + 'px';
      pop.style.right = Math.max(16, window.innerWidth - Math.min(window.innerWidth - 16, r.right + 120)) + 'px';
    }
  }

  function numVal(rec, keys) {
    for (const k of keys) {
      const n = Number(rec?.[k]);
      if (Number.isFinite(n)) return n;
    }
    return 0;
  }

  const LIKELIHOOD_WORDS = {
    rare: 1,
    'very low': 1,
    minimal: 1,
    unlikely: 2,
    possible: 2,
    low: 2,
    moderate: 3,
    medium: 3,
    likely: 3,
    probable: 3,
    high: 4,
    'very high': 4,
    'almost certain': 4,
    certain: 4,
    critical: 4,
  };

  const IMPACT_WORDS = {
    minimal: 1,
    'very low': 1,
    insignificant: 1,
    negligible: 1,
    low: 2,
    minor: 2,
    medium: 3,
    moderate: 3,
    major: 3,
    high: 4,
    'very high': 4,
    severe: 4,
    critical: 4,
    catastrophic: 4,
  };

  /** Parse a numeric or word risk scale value into an integer between 1 and 4. */
  function parseRiskScale(raw, wordMap, fallback) {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(1, Math.min(4, Math.round(raw)));
    }
    if (typeof raw === 'string') {
      const trimmed = raw.trim().toLowerCase();
      if (trimmed) {
        const asNum = Number(trimmed);
        if (Number.isFinite(asNum)) return Math.max(1, Math.min(4, Math.round(asNum)));
        if (Object.prototype.hasOwnProperty.call(wordMap, trimmed)) return wordMap[trimmed];
      }
    }
    return Math.max(1, Math.min(4, fallback));
  }

  /** Score one risk into a valid 4x4 heatmap coordinate (1..4 x 1..4). */
  function scoreRiskCell(r, index = 0) {
    const rec = r || {};
    const likelihood = parseRiskScale(rec.likelihood ?? rec.probability, LIKELIHOOD_WORDS, (index % 4) + 1);
    const impact = parseRiskScale(rec.impact_score ?? rec.impact ?? rec.severity, IMPACT_WORDS, 2);
    return { likelihood, impact, key: likelihood + 'x' + impact };
  }

  /** Group risks into 4x4 heatmap buckets keyed by "<likelihood>x<impact>". */
  function bucketRisksForHeatmap(risks = []) {
    const buckets = new Map();
    (Array.isArray(risks) ? risks : []).forEach((r, i) => {
      const { key } = scoreRiskCell(r, i);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(r);
    });
    return buckets;
  }

  /** Widget 1: 4x4 Risk Appetite Heatmap */
  function renderRiskHeatmapCard({ risks = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', say('riskAppetiteHeatmap')));
    left.appendChild(mk('span', 'mm-sub', say('likelihoodImpactClick')));
    head.appendChild(left);
    if (st4.riskCellFilter) {
      const clr = mk('button', 'mm-icon-btn', say('clearCellFilter'));
      clr.onclick = () => {
        st4.riskCellFilter = null;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      head.appendChild(clr);
    }
    card.appendChild(head);

    const grid = mk('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:12px;';
    const buckets = bucketRisksForHeatmap(risks);

    for (let imp = 4; imp >= 1; imp--) {
      for (let lik = 1; lik <= 4; lik++) {
        const score = lik * imp;
        const key = lik + 'x' + imp;
        const items = buckets.get(key) || [];
        const tone = score >= 12 ? 'var(--tk-risk)' : score >= 6 ? 'var(--tk-warn)' : 'var(--tk-ok)';
        const cell = mk('button', 'mm-well');
        cell.type = 'button';
        cell.style.textAlign = 'start';
        cell.style.borderColor = st4.riskCellFilter === key ? 'var(--tk-brand)' : tone;
        cell.style.borderWidth = st4.riskCellFilter === key ? '2px' : '1px';
        cell.appendChild(mk('div', 'mm-micro', say('lIScore', { lik, imp, score }) + (score <= 6 ? ' ✓' : '')));
        const val = mk('div', 'mm-kpi-val', items.length);
        val.style.color = tone;
        val.style.fontSize = '18px';
        cell.appendChild(val);
        makeAct(cell, say('filterRisksLikelihood', { lik, imp, count: items.length }), () => {
          st4.riskCellFilter = st4.riskCellFilter === key ? null : key;
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
        });
        grid.appendChild(cell);
      }
    }
    card.appendChild(grid);

    const visible = st4.riskCellFilter ? buckets.get(st4.riskCellFilter) || [] : risks;
    const tbl = mk('table', 'mm-table');
    const tbody = document.createElement('tbody');
    for (const r of visible) {
      const tr = document.createElement('tr');
      tr.appendChild(mk('td', '', r.title || r.id));
      const c2 = document.createElement('td');
      c2.appendChild(mk('span', 'mm-badge warn', choiceName(r.status) || say('open')));
      tr.appendChild(c2);
      tr.appendChild(mk('td', 'mm-sub', String(r.mitigation || r.summary || '').slice(0, 120)));
      makeAct(tr, say('inspectRisk', { title: r.title || r.id }), () => onSelect && onSelect('risks', r));
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    const tblScroll = mk('div', 'mm-table-scroll');
    tblScroll.appendChild(tbl);
    card.appendChild(tblScroll);
    return card;
  }

  /** Widget 2: Connection Atlas (3-Column Swimlane + Proportional Sankey SVG) */
  function renderConnectionAtlasCard({ goals = [], outcomes = [], risks = [], people = [], spend = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', say('connectionAtlasSwimlanes')));
    const bar = mk('div', 'mm-icon-group');
    for (const [id, lbl] of [
      ['strategy', say('strategy')],
      ['money', say('moneySankey')],
      ['risk', say('risk')],
      ['people', say('people')],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (st4.atlasLens === id ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        st4.atlasLens = id;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      bar.appendChild(b);
    }
    head.appendChild(bar);
    card.appendChild(head);

    const leftList =
      st4.atlasLens === 'money'
        ? spend.slice(0, 6)
        : st4.atlasLens === 'people'
          ? people.slice(0, 6)
          : outcomes.slice(0, 6);
    const rightList = st4.atlasLens === 'risk' ? risks.slice(0, 6) : goals.slice(0, 6);
    const leftStore = st4.atlasLens === 'money' ? 'spend_ongoing' : st4.atlasLens === 'people' ? 'people' : 'outcomes';
    const rightStore = st4.atlasLens === 'risk' ? 'risks' : 'goals';

    const maxRows = Math.max(1, leftList.length, rightList.length);
    const h = 44 + maxRows * 46;
    const svg = svgEl('svg', { viewBox: `0 0 960 ${h}` });
    svg.style.width = '100%';

    const catCol = (idx) => `var(--atlas-cat-${idx % 10}, var(--tk-brand))`;

    leftList.forEach((l, i) => {
      const y = 24 + i * 44;
      const srcCol = catCol(i);
      const g = svgEl('g');
      g.style.cursor = 'pointer';
      g.appendChild(
        svgEl('rect', {
          x: 20,
          y,
          width: 290,
          height: 34,
          rx: 8,
          fill: 'var(--tk-card)',
          stroke: srcCol,
          'stroke-width': 1.6,
        }),
      );
      g.appendChild(svgEl('rect', { x: 20, y, width: 4, height: 34, rx: 2, fill: srcCol }));
      const t = svgEl('text', { x: 32, y: y + 21, fill: 'var(--tk-ink)', 'font-size': 11.5, 'font-weight': 600 });
      t.textContent = String(l.title || l.name || l.vendor || l.id).slice(0, 34);
      g.appendChild(t);
      makeAct(
        g,
        say('inspect', { title: l.title || l.name || l.vendor || l.id }),
        () => onSelect && onSelect(leftStore, l),
      );
      svg.appendChild(g);

      if (rightList.length > 0) {
        const ti = i % rightList.length;
        const ty = 24 + ti * 44 + 17;
        const weight =
          st4.atlasLens === 'money'
            ? Math.max(2, Math.min(14, Math.round(numVal(l, ['monthly_aud', 'amount', 'monthly']) / 200)))
            : 2.5;
        svg.appendChild(
          svgEl('path', {
            d: `M 310 ${y + 17} C 460 ${y + 17}, 490 ${ty}, 640 ${ty}`,
            fill: 'none',
            stroke: srcCol,
            'stroke-width': weight,
            opacity: 0.48,
          }),
        );
      }
    });

    rightList.forEach((r, i) => {
      const y = 24 + i * 44;
      const dstCol = catCol(i + 3);
      const g = svgEl('g');
      g.style.cursor = 'pointer';
      g.appendChild(
        svgEl('rect', {
          x: 640,
          y,
          width: 290,
          height: 34,
          rx: 8,
          fill: 'var(--tk-card)',
          stroke: dstCol,
          'stroke-width': 1.6,
        }),
      );
      g.appendChild(svgEl('rect', { x: 640, y, width: 4, height: 34, rx: 2, fill: dstCol }));
      const t = svgEl('text', { x: 652, y: y + 21, fill: 'var(--tk-ink)', 'font-size': 11.5, 'font-weight': 600 });
      t.textContent = String(r.title || r.name || r.id).slice(0, 34);
      g.appendChild(t);
      makeAct(g, say('inspect', { title: r.title || r.name || r.id }), () => onSelect && onSelect(rightStore, r));
      svg.appendChild(g);
    });

    const wrap = mk('div', 'mm-hill-wrap');
    wrap.appendChild(svg);
    card.appendChild(wrap);
    return card;
  }

  /** Widget 3: Inline Glossary Popovers + A-Z Explorer */
  function renderGlossaryCard({ glossary = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', say('glossaryTermsClick', { count: glossary.length })));
    const inp = mk('input');
    inp.type = 'search';
    inp.dataset.tkSearchId = 'glossary-filter';
    inp.placeholder = say('filterGlossary');
    inp.value = st4.glossaryQuery;
    inp.oninput = () => {
      st4.glossaryQuery = inp.value;
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    head.appendChild(inp);
    card.appendChild(head);

    const q = st4.glossaryQuery.trim().toLowerCase();
    const list = glossary.filter((g) => !q || JSON.stringify(g).toLowerCase().includes(q)).slice(0, 40);
    const chips = mk('div', 'mm-icon-group');
    for (const g of list) {
      const chip = mk(
        'button',
        'mm-icon-btn mm-gloss-term',
        (g.acronym ? g.acronym + ' · ' : '') + (g.term || g.title || g.id),
      );
      chip.type = 'button';
      chip.onclick = (ev) => {
        ev.stopPropagation();
        openAnchoredPeek(
          chip,
          (g.acronym ? g.acronym + ' — ' : '') + (g.term || g.title || g.id),
          [
            g.definition || g.summary || say('noDefinitionYet'),
            g.example ? say('example', { example: g.example }) : '',
          ].filter(Boolean),
          say('glossary'),
        );
      };
      chip.ondblclick = () => onSelect && onSelect('glossary', g);
      chips.appendChild(chip);
    }
    card.appendChild(chips);
    return card;
  }

  /** Widget 4: Parameterized Finance Summary with subtle ∑ Calculation Proof triggers (Zero hardcoded personal numbers) */
  function renderFinanceSummaryCard({ spendOngoing = [], spendOneOff = [], assets = [], contracts = [] }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', say('financeOverviewClick')));
    card.appendChild(head);

    const sumOngoing = spendOngoing.reduce((a, r) => a + numVal(r, ['monthly_aud', 'monthly', 'amount']), 0);
    const sumOneOff = spendOneOff.reduce((a, r) => a + numVal(r, ['amount_aud', 'amount', 'cost']), 0);
    const sumAssets = assets.reduce((a, r) => a + numVal(r, ['value_aud', 'gross_value', 'value']), 0);
    const fmt = (n) => window.__TK_REGION__.region().number(Math.round(n));

    const wells = mk('div', 'mm-wells');
    const kpis = [
      [
        say('ongoingSpendMo'),
        fmt(sumOngoing),
        'var(--tk-brand)',
        spendOngoing.map(
          (r) => (r.title || r.vendor || r.id) + ': ' + fmt(numVal(r, ['monthly_aud', 'monthly', 'amount'])),
        ),
      ],
      [
        say('oneOffSpend'),
        fmt(sumOneOff),
        'var(--tk-warn)',
        spendOneOff.map((r) => (r.title || r.vendor || r.id) + ': ' + fmt(numVal(r, ['amount_aud', 'amount', 'cost']))),
      ],
      [
        say('trackedAssets', { count: assets.length }),
        fmt(sumAssets),
        'var(--tk-ok)',
        assets.map((r) => (r.title || r.name || r.id) + ': ' + fmt(numVal(r, ['value_aud', 'gross_value', 'value']))),
      ],
      [
        say('activeContracts'),
        String(contracts.length),
        'var(--tk-sys)',
        contracts.map((r) => (r.title || r.vendor || r.id) + ' (' + choiceName(r.status || 'active') + ')'),
      ],
    ];

    for (const [label, val, color, proofLines] of kpis) {
      const w = mk('div', 'mm-well');
      w.appendChild(mk('div', 'mm-micro', label));
      const vRow = mk('div', 'mm-kpi-val');
      vRow.style.color = color;
      vRow.appendChild(document.createTextNode(val));
      const trig = mk('span', 'mm-calc-trigger', '∑');
      trig.title = say('inspectCalculationBreakdown');
      trig.onclick = (ev) => {
        ev.stopPropagation();
        openAnchoredPeek(
          trig,
          say('calculationProof', { label }),
          proofLines.length ? proofLines : [say('noRowsRecorded')],
          say('proof'),
        );
      };
      vRow.appendChild(trig);
      w.appendChild(vRow);
      wells.appendChild(w);
    }
    card.appendChild(wells);
    return card;
  }

  /** Widget 5: Slide Deck Full-Screen Present Modal */
  function openSlideDeckModal({ goals = [], outcomes = [], risks = [], situations = [] }) {
    const slides = [
      {
        title: say('executivePosture'),
        bullets: [
          say('goalsTracked', { count: goals.length }),
          say('outcomes', { count: outcomes.length }),
          say('openRisks', { count: risks.length }),
          say('activeSituations', { count: situations.length }),
        ],
      },
      ...goals.slice(0, 6).map((g) => ({
        title: say('goal', { title: g.title || g.id }),
        bullets: [
          g.summary || g.why || say('activeMissionGoal'),
          [
            say('status', { status: choiceName(g.status) || say('active') }),
            g.owner && say('owner', { owner: g.owner }),
          ]
            .filter(Boolean)
            .join(' · '),
        ],
      })),
      {
        title: say('topRisks'),
        bullets: risks
          .slice(0, 6)
          .map((r) => (r.title || r.id) + ' — ' + (r.mitigation || choiceName(r.status) || say('open'))),
      },
    ];
    st4.slideIdx = 0;

    let dlg = document.getElementById('mmSlideDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'mmSlideDialog';
      dlg.style.cssText =
        'width:94vw;height:88vh;padding:28px;border-radius:calc(16px * var(--tk-corner, 1));border:1.5px solid var(--tk-border);background:var(--tk-card);color:var(--tk-ink);';
      document.body.appendChild(dlg);
    }

    function drawSlide() {
      const s = slides[st4.slideIdx] || slides[0];
      dlg.textContent = '';
      const head = mk('div', 'mm-section-head');
      head.appendChild(mk('span', 'mm-badge brand', say('slide', { number: st4.slideIdx + 1, count: slides.length })));
      const ctrls = mk('div', 'mm-icon-group');
      const prev = mk('button', 'mm-icon-btn', say('prev'));
      const next = mk('button', 'mm-icon-btn', say('next'));
      const cls = mk('button', 'mm-icon-btn', say('closeEsc'));
      prev.onclick = () => {
        st4.slideIdx = (st4.slideIdx - 1 + slides.length) % slides.length;
        drawSlide();
      };
      next.onclick = () => {
        st4.slideIdx = (st4.slideIdx + 1) % slides.length;
        drawSlide();
      };
      cls.onclick = () => dlg.close();
      ctrls.appendChild(prev);
      ctrls.appendChild(next);
      ctrls.appendChild(cls);
      head.appendChild(ctrls);
      dlg.appendChild(head);

      const h1 = mk('h1', '', s.title);
      h1.style.cssText = 'font-size:28px;margin:24px 0 18px;';
      dlg.appendChild(h1);
      const ul = document.createElement('ul');
      ul.style.fontSize = '16px';
      ul.style.lineHeight = '1.7';
      for (const b of s.bullets) ul.appendChild(mk('li', '', b));
      dlg.appendChild(ul);
    }
    drawSlide();
    dlg.showModal();
  }

  window.__TK_STAGE4__ = {
    scoreRiskCell,
    bucketRisksForHeatmap,
    renderRiskHeatmapCard,
    renderConnectionAtlasCard,
    renderGlossaryCard,
    renderFinanceSummaryCard,
    openSlideDeckModal,
    openAnchoredPeek,
  };
})();
