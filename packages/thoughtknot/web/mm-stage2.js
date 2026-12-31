// Stage 2 Widgets: Portfolio Map SVG, Shape Up Hill Chart + Ink-on-Hill, Situation Briefs, and What-If Composer.
// Modular zero-innerHTML renderer matching Mission Map's exact visual aesthetic.
(function () {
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

  const stage2State = {
    inkOnHill: false,
    hillStrokes: [],
    activeHillStroke: null,
    activeLevers: {},
    whatIfOpen: false,
    whatIfTitle: 'Custom What-If Scenario',
    whatIfParams: [
      { id: 'p1', label: 'Buffer Target', base: 100, value: 100, step: 10, weight: 1 },
      { id: 'p2', label: 'Monthly Delta', base: 0, value: 0, step: 5, weight: 12 },
    ],
  };

  function openSvgFullScreen(title, svgNode) {
    let dlg = document.getElementById('mmFsDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'mmFsDialog';
      dlg.style.cssText =
        'width:min(94vw,1480px);height:min(88vh,920px);padding:16px;border-radius:calc(16px * var(--tk-corner, 1));border:1.5px solid var(--tk-border);background:var(--tk-card);color:var(--tk-ink);';
      document.body.appendChild(dlg);
    }
    dlg.textContent = '';
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', title));
    const close = mk('button', 'mm-icon-btn', '✕ Close (Esc)');
    close.type = 'button';
    close.onclick = () => dlg.close();
    head.appendChild(close);
    dlg.appendChild(head);
    const clone = svgNode.cloneNode(true);
    clone.style.width = '100%';
    clone.style.height = 'calc(100% - 48px)';
    dlg.appendChild(clone);
    dlg.showModal();
  }

  /** Widget 1: Portfolio Map SVG (Strategy -> Outcomes -> Goals) */
  function renderPortfolioMapCard({ strategicGoals = [], outcomes = [], goals = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '🗺️ Portfolio Map'));
    left.appendChild(mk('span', 'mm-sub', 'Strategy → Outcomes → Active Goals · Click any box to inspect'));
    head.appendChild(left);

    const cols = [
      { key: 'strategic_goals', label: '🧭 Strategy', items: strategicGoals.slice(0, 7), color: 'var(--tk-sys)' },
      { key: 'outcomes', label: '🏁 Outcomes', items: outcomes.slice(0, 7), color: 'var(--tk-ok)' },
      { key: 'goals', label: '🎯 Goals', items: goals.slice(0, 9), color: 'var(--tk-brand)' },
    ];
    const maxRows = Math.max(1, ...cols.map((c) => c.items.length));
    const h = 64 + maxRows * 56;
    const svg = svgEl('svg', { viewBox: `0 0 1100 ${h}` });
    svg.style.width = '100%';
    svg.style.maxHeight = '420px';

    cols.forEach((col, ci) => {
      const x = 24 + ci * 362;
      svg.appendChild(
        svgEl('text', { x: x + 4, y: 24, fill: 'var(--tk-muted)', 'font-size': 11, 'font-weight': 700 }),
      ).textContent = col.label.toUpperCase() + ' (' + col.items.length + ')';

      col.items.forEach((rec, ri) => {
        const y = 38 + ri * 54;
        const g = svgEl('g');
        g.style.cursor = 'pointer';
        g.appendChild(
          svgEl('rect', {
            x,
            y,
            width: 326,
            height: 44,
            rx: 10,
            fill: 'var(--tk-card)',
            stroke: col.color,
            'stroke-width': 1.6,
          }),
        );
        const t = svgEl('text', { x: x + 12, y: y + 20, fill: 'var(--tk-ink)', 'font-size': 12, 'font-weight': 600 });
        t.textContent = String(rec.title || rec.name || rec.id || '').slice(0, 40);
        g.appendChild(t);
        const sub = svgEl('text', { x: x + 12, y: y + 35, fill: 'var(--tk-muted)', 'font-size': 10.5 });
        sub.textContent = String(rec.status || rec.lifecycle_status || 'active') + (rec.owner ? ' · ' + rec.owner : '');
        g.appendChild(sub);
        makeAct(g, `Inspect ${col.key} ${rec.title || rec.name || rec.id}`, () => onSelect && onSelect(col.key, rec));
        svg.appendChild(g);

        if (ci < 2 && cols[ci + 1].items.length > 0) {
          const targetIdx = Math.min(ri, cols[ci + 1].items.length - 1);
          const tx = 24 + (ci + 1) * 362;
          const ty = 38 + targetIdx * 54 + 22;
          svg.appendChild(
            svgEl('path', {
              d: `M ${x + 326} ${y + 22} C ${x + 344} ${y + 22}, ${tx - 18} ${ty}, ${tx} ${ty}`,
              fill: 'none',
              stroke: 'var(--tk-border)',
              'stroke-width': 1.4,
            }),
          );
        }
      });
    });

    const cnav = window.__TK_CONTAINER_NAV__;
    if (!cnav) {
      const fsBtn = mk('button', 'mm-icon-btn', '⤢ Full Screen');
      fsBtn.type = 'button';
      fsBtn.onclick = () => openSvgFullScreen('🗺️ Portfolio Map', svg);
      head.appendChild(fsBtn);
    }
    card.appendChild(head);

    const wrap = mk('div', 'mm-hill-wrap');
    wrap.appendChild(svg);
    if (cnav && typeof cnav.attachContainerNav === 'function') {
      cnav.attachContainerNav(wrap, {
        label: 'Portfolio Map',
        contentEl: svg,
        fullscreenEl: wrap,
        legend: [
          { kind: 'dot', color: 'var(--tk-sys)', label: 'Strategy' },
          { kind: 'dot', color: 'var(--tk-ok)', label: 'Outcomes' },
          { kind: 'dot', color: 'var(--tk-brand)', label: 'Goals' },
        ],
        hints: ['Click any box to inspect', '⌘/Ctrl + scroll to zoom', 'Click % to reset 100%', '⤢ Full screen · Esc'],
      });
    }
    card.appendChild(wrap);
    return card;
  }

  /** Widget 2: Shape Up Progress Hill + Ink-on-Hill Overlay */
  function renderHillWithInkCard({ goals = [], onSelect, onSaveHillInk }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '⛰️ Shape Up Progress Hill'));
    left.appendChild(
      mk(
        'span',
        'mm-sub',
        'Figuring things out (left) → Making it happen (right) · Toggle Ink-on-Hill to circle/annotate',
      ),
    );
    head.appendChild(left);

    const tools = mk('div', 'mm-icon-group');
    const inkBtn = mk(
      'button',
      'mm-icon-btn' + (stage2State.inkOnHill ? ' active' : ''),
      stage2State.inkOnHill ? '✏ Inking Hill (On)' : '✏ Ink on Hill',
    );
    inkBtn.type = 'button';
    inkBtn.onclick = () => {
      stage2State.inkOnHill = !stage2State.inkOnHill;
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    tools.appendChild(inkBtn);
    if (stage2State.hillStrokes.length > 0) {
      const clearBtn = mk('button', 'mm-icon-btn', 'Clear Hill Ink');
      clearBtn.type = 'button';
      clearBtn.onclick = () => {
        stage2State.hillStrokes = [];
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      tools.appendChild(clearBtn);
    }

    const wrap = mk('div', 'mm-hill-wrap');
    const svg = svgEl('svg', { viewBox: '0 0 860 196' });
    svg.style.width = '100%';
    svg.style.maxHeight = '205px';
    svg.style.touchAction = stage2State.inkOnHill ? 'none' : 'auto';
    svg.style.cursor = stage2State.inkOnHill ? 'crosshair' : 'default';

    svg.appendChild(
      svgEl('line', { x1: 30, y1: 158, x2: 830, y2: 158, stroke: 'var(--tk-border)', 'stroke-width': 1.5 }),
    );
    svg.appendChild(
      svgEl('line', { x1: 430, y1: 20, x2: 430, y2: 158, stroke: 'var(--tk-border)', 'stroke-dasharray': '4 4' }),
    );

    const hillY = (t) => 156 - 120 * Math.exp(-Math.pow((t - 0.5) / 0.23, 2));
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64;
      pts.push(Math.round(40 + t * 780) + ',' + Math.round(hillY(t)));
    }
    svg.appendChild(
      svgEl('polyline', { points: pts.join(' '), fill: 'none', stroke: 'var(--tk-brand)', 'stroke-width': 2.6 }),
    );
    svg.appendChild(
      svgEl('text', { x: 220, y: 180, 'text-anchor': 'middle', fill: 'var(--tk-muted)', 'font-size': 11 }),
    ).textContent = 'FIGURING THINGS OUT';
    svg.appendChild(
      svgEl('text', { x: 640, y: 180, 'text-anchor': 'middle', fill: 'var(--tk-muted)', 'font-size': 11 }),
    ).textContent = 'MAKING IT HAPPEN';

    goals.forEach((g, i) => {
      const raw = Number(g.hill_pos ?? g.progress ?? 22 + ((i * 17) % 66));
      const t = Math.max(0.06, Math.min(0.94, raw / 100));
      const cx = Math.round(40 + t * 780);
      const cy = Math.round(hillY(t));
      const dot = svgEl('circle', {
        cx,
        cy,
        r: 7.5,
        fill: t >= 0.5 ? 'var(--tk-ok)' : 'var(--tk-brand)',
        stroke: 'var(--tk-card)',
        'stroke-width': 2,
      });
      dot.style.cursor = 'pointer';
      makeAct(dot, `Inspect goal ${g.title || g.name || g.id}`, (ev) => {
        if (stage2State.inkOnHill) return;
        ev.stopPropagation();
        onSelect && onSelect('goals', g);
      });
      svg.appendChild(dot);

      const tx = svgEl('text', {
        x: cx,
        y: cy - 12,
        'text-anchor': 'middle',
        fill: 'var(--tk-ink)',
        'font-size': 10.5,
        'font-weight': 600,
      });
      tx.textContent = String(g.title || g.name || g.id).slice(0, 18);
      tx.style.cursor = 'pointer';
      makeAct(tx, `Inspect goal ${g.title || g.name || g.id}`, (ev) => {
        if (stage2State.inkOnHill) return;
        ev.stopPropagation();
        onSelect && onSelect('goals', g);
      });
      svg.appendChild(tx);
    });

    const inkLayer = svgEl('g');
    function drawHillInk() {
      inkLayer.textContent = '';
      for (const st of [
        ...stage2State.hillStrokes,
        ...(stage2State.activeHillStroke ? [stage2State.activeHillStroke] : []),
      ]) {
        if (!st || st.length < 2) continue;
        inkLayer.appendChild(
          svgEl('polyline', {
            points: st.map((p) => p[0] + ',' + p[1]).join(' '),
            fill: 'none',
            stroke: 'var(--tk-warn)',
            'stroke-width': 2.6,
            'stroke-linecap': 'round',
          }),
        );
      }
    }
    svg.appendChild(inkLayer);
    drawHillInk();

    if (stage2State.inkOnHill) {
      const toSvg = (ev) => {
        // On a wide screen there is room beside the hill, because it keeps its proportions.
        // By its box, because in Firefox getScreenCTM leaves out how large the app shows.
        const r = svg.getBoundingClientRect();
        const scale = Math.min(r.width / 860, r.height / 196);
        const [left, top] = [r.left + (r.width - 860 * scale) / 2, r.top + (r.height - 196 * scale) / 2];
        return [Math.round((ev.clientX - left) / scale), Math.round((ev.clientY - top) / scale)];
      };
      svg.onpointerdown = (ev) => {
        ev.preventDefault();
        svg.setPointerCapture(ev.pointerId);
        stage2State.activeHillStroke = [toSvg(ev)];
      };
      svg.onpointermove = (ev) => {
        if (!stage2State.activeHillStroke) return;
        stage2State.activeHillStroke.push(toSvg(ev));
        drawHillInk();
      };
      svg.onpointerup = () => {
        if (stage2State.activeHillStroke && stage2State.activeHillStroke.length >= 2) {
          const finished = stage2State.activeHillStroke;
          stage2State.hillStrokes.push(finished);
          if (onSaveHillInk) onSaveHillInk(finished);
        }
        stage2State.activeHillStroke = null;
        drawHillInk();
      };
    }

    const cnav = window.__TK_CONTAINER_NAV__;
    if (!cnav) {
      const fsBtn = mk('button', 'mm-icon-btn', '⤢ Full Screen');
      fsBtn.type = 'button';
      fsBtn.onclick = () => openSvgFullScreen('⛰️ Shape Up Progress Hill', svg);
      tools.appendChild(fsBtn);
    }
    head.appendChild(tools);
    card.appendChild(head);
    wrap.appendChild(svg);
    if (cnav && typeof cnav.attachContainerNav === 'function') {
      cnav.attachContainerNav(wrap, {
        label: 'Progress Hill',
        contentEl: svg,
        fullscreenEl: wrap,
        legend: [
          { kind: 'dot', color: 'var(--tk-brand)', label: 'Figuring things out (left)' },
          { kind: 'dot', color: 'var(--tk-ok)', label: 'Making it happen (right)' },
          { kind: 'line', color: 'var(--tk-warn)', label: 'Ink on Hill annotation' },
        ],
        hints: [
          'Toggle Ink on Hill to annotate',
          'Click any dot to inspect goal',
          '⌘/Ctrl + scroll to zoom',
          '⤢ Full screen · Esc to exit',
        ],
      });
    }
    card.appendChild(wrap);
    return card;
  }

  /** Widget 3 & 4: Situation Briefs + Interactive What-If Parameter Composer */
  function renderSituationsAndWhatIfCard({ situations = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '📌 Active Situations & What-If Sandbox'));
    left.appendChild(mk('span', 'mm-sub', 'Toggle levers or open the parameter sandbox to test deterministic deltas'));
    head.appendChild(left);

    const wiBtn = mk(
      'button',
      'mm-icon-btn' + (stage2State.whatIfOpen ? ' active' : ''),
      stage2State.whatIfOpen ? '✕ Close What-If' : '🧪 What-If Composer',
    );
    wiBtn.type = 'button';
    wiBtn.onclick = () => {
      stage2State.whatIfOpen = !stage2State.whatIfOpen;
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    head.appendChild(wiBtn);
    card.appendChild(head);

    if (situations.length > 0) {
      const grid = mk('div', 'mm-wells');
      grid.style.marginBottom = stage2State.whatIfOpen ? '14px' : '0';
      for (const s of situations) {
        const box = mk('div', 'mm-well');
        box.appendChild(mk('div', 'mm-micro', s.short_label || s.id));
        box.appendChild(mk('strong', '', s.title || s.id));
        if (s.summary) box.appendChild(mk('p', 'mm-sub', String(s.summary).slice(0, 120)));
        makeAct(box, `Inspect situation ${s.title || s.id}`, () => onSelect && onSelect('situations', s));
        grid.appendChild(box);
      }
      card.appendChild(grid);
    } else if (!stage2State.whatIfOpen) {
      card.appendChild(
        mk('p', 'mm-sub', 'No active situation briefs triggered. Open What-If Composer to model parameters.'),
      );
    }

    if (stage2State.whatIfOpen) {
      const box = mk('div', 'tk-pub-card');
      const totalDelta = stage2State.whatIfParams.reduce((acc, p) => acc + (p.value - p.base) * p.weight, 0);
      const top = mk('div', 'mm-section-head');
      top.appendChild(mk('strong', '', '🧪 ' + stage2State.whatIfTitle));
      const resBadge = mk(
        'span',
        'mm-badge ' + (totalDelta >= 0 ? 'ok' : 'risk'),
        'Projected Delta: ' + (totalDelta >= 0 ? '+' : '') + totalDelta + ' ∑',
      );
      top.appendChild(resBadge);
      box.appendChild(top);

      for (const p of stage2State.whatIfParams) {
        const row = mk('div', 'tp-row');
        row.style.marginBottom = '8px';
        row.appendChild(mk('span', '', p.label + ' (base ' + p.base + ', ×' + p.weight + ')'));
        const ctrls = mk('div', 'mm-icon-group');
        const minus = mk('button', 'mm-icon-btn', '−' + p.step);
        const val = mk('span', 'mm-badge brand', String(p.value));
        const plus = mk('button', 'mm-icon-btn', '+' + p.step);
        minus.onclick = () => {
          p.value -= p.step;
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
        };
        plus.onclick = () => {
          p.value += p.step;
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
        };
        ctrls.appendChild(minus);
        ctrls.appendChild(val);
        ctrls.appendChild(plus);
        row.appendChild(ctrls);
        box.appendChild(row);
      }
      const addP = mk('button', 'mm-icon-btn', '+ Add Parameter');
      addP.onclick = () => {
        stage2State.whatIfParams.push({
          id: 'p' + Date.now(),
          label: 'Custom Lever ' + (stage2State.whatIfParams.length + 1),
          base: 0,
          value: 0,
          step: 10,
          weight: 1,
        });
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      box.appendChild(addP);
      card.appendChild(box);
    }
    return card;
  }

  window.__TK_STAGE2__ = {
    renderPortfolioMapCard,
    renderHillWithInkCard,
    renderSituationsAndWhatIfCard,
  };
})();
