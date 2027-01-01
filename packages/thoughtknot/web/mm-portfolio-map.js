// Pass 2 (1:1 Port): Interactive Pan/Zoom Top-Down Portfolio Hierarchy Map.
// Faithful DOM-safe (zero innerHTML) port of Mission Map's renderOverviewMap.
// Renders top-level outcomes, active areas, sub-missions, pillars, and engine metrics.
// Includes drag pan, wheel/pinch zoom, Fit, ResizeObserver, and Full Screen dialog.
// Zero hardcoded personal IDs, names, or currency figures.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmPortfolioMap', {
    ongoing: '🧭 ONGOING',
    goalCount: { one: '{count} goal', other: '{count} goals' },
    mission: '🎯 MISSION',
    activeAreas: 'ACTIVE AREAS & PROJECTS',
    subMissions: 'SUB-MISSIONS & PRECEDENTS',
    sub: 'SUB',
    action: { one: '{count} action', other: '{count} actions' },
    unread: '{count} unread',
    tier: 'Tier 2',
    tierLocal: 'Tier-1 Local',
    localNotice: '{count} local notice',
    airGapped: 'Air-gapped',
    activeGoals: 'Active Goals',
    progress: 'In Progress',
    enablingWork: 'Enabling Work',
    additional: 'Additional',
    strategicMissionMap: 'Strategic Mission Map',
    portfolioAllMissions: '🌐 Portfolio · All Missions',
    inspectOutcome: 'Inspect outcome {title}',
    inspectGoal: 'Inspect goal {title}',
    openActions: 'Open Actions ({count})',
    actionsOpenDecisions: '{actions} actions · {decisions} open decisions',
    workspacesThreads: 'Topics & threads',
    pinnedHubsActive: '{hubs} pinned hubs · {threads} active threads',
    localRuntimeSpend: 'Local Runtime & Spend',
    runtimeSpend: '{amount}/mo · runtime {status}',
    localEncryptedSqlite: 'Local encrypted SQLite · {status}',
    outcomes: 'Outcomes',
    goals: 'Goals',
    pillarsStrategy: 'Pillars / Strategy',
    feedsIntoConnection: 'Feeds-into connection',
    dragPan: 'Drag to pan',
    pinchCtrlScroll: 'Pinch or ⌘/Ctrl + scroll to zoom',
    clickAnyBox: 'Click any box to edit',
    doubleClickCanvas: 'Double-click canvas or Fit to frame',
    fullScreenEsc: '⤢ Full screen · Esc to exit',
    mapControls: 'Map controls',
    zoom: 'Zoom in',
    zoomOut: 'Zoom out',
    fit: 'Fit',
    resetPanZoom: 'Reset pan & zoom (Fit)',
    exitFullScreen: 'Exit full screen',
    expandMapFull: 'Expand map to full screen',
    showHideMap: 'Show / hide map instructions',
    dragPanPinch: 'Drag to pan · Pinch or ⌘/Ctrl+scroll to zoom · Click any box to edit · Double-click to Fit',
    strategicMissionMap2: '🗺 Strategic Mission Map (Full Screen)',
    close: '✕ Close',
    portfolioHierarchy: '🗺 Portfolio Hierarchy',
    strategicMissionMap3: '🗺 Strategic Mission Map',
    activeDone: '● Active / Done',
    waitingGated: '● Waiting / Gated',
    paused: '● Paused',
    timeBoundMission: '━━ Time-Bound Mission',
    ongoingVision: '╌╌ Ongoing Vision',
  });
  const { choiceName, dataName } = window.__TK_WORDS__.names;

  const mapState = {
    activeLens: 'portfolio', // 'portfolio' | 'strategy' | 'rhythm' | 'money' | 'risk' | 'people'
    transform: { x: 0, y: 0, k: 1 },
    fitK: 1,
    userMoved: false,
    hintOpen: false,
  };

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

  const svgEl = (tag, attrs = {}, text) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null && v !== '') n.setAttribute(k, String(v));
    }
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function trunc(s, max) {
    const str = String(s || '');
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
  }
  function dotColor(status, openCount) {
    const k = String(status || '').toLowerCase();
    if (k.includes('paused')) return 'var(--mm-muted)';
    if (k.includes('gated') || k.includes('block') || openCount > 0) return 'var(--mm-warn-bar)';
    return 'var(--mm-ok)';
  }

  function buildHierarchySvg({ derived, outcomes = [], goals = [], onSelect }) {
    const dOutcomes =
      derived && Array.isArray(derived.strategic_outcomes) && derived.strategic_outcomes.length
        ? derived.strategic_outcomes
        : outcomes;
    const dWorkstreams =
      derived && Array.isArray(derived.workstreams) && derived.workstreams.length ? derived.workstreams : goals;
    const dPillars = derived && Array.isArray(derived.pillars) && derived.pillars.length ? derived.pillars : [];
    const orch = (derived && derived.orchestrator) || {};
    const projects = Array.isArray(orch.projects) ? orch.projects : [];
    const t1Count = (orch.tier1_mailbox_notice && orch.tier1_mailbox_notice.unread_count) || 0;
    const metrics = (derived && derived.metrics) || {};
    const spend = (derived && derived.spend) || {};
    const probes = (derived && derived.probes) || {};

    const classify =
      window.__TK_OUTCOME_GRAPH__ && typeof window.__TK_OUTCOME_GRAPH__.classifyOutcomes === 'function'
        ? window.__TK_OUTCOME_GRAPH__.classifyOutcomes
        : (list) => {
            const arr = Array.isArray(list) ? list : [];
            const hasLv = arr.some((o) => {
              const lv = String(o?.level || '').toLowerCase();
              return lv === 'primary' || lv === 'sub';
            });
            const primary = hasLv
              ? arr.filter((o) => String(o?.level || '').toLowerCase() !== 'sub')
              : arr.filter((o) => !Array.isArray(o?.feeds_into) || o.feeds_into.length === 0);
            const sub = hasLv
              ? arr.filter((o) => String(o?.level || '').toLowerCase() === 'sub')
              : arr.filter((o) => Array.isArray(o?.feeds_into) && o.feeds_into.length > 0);
            return {
              primary,
              orderedPrimary: primary,
              sub,
              primaryEdges: [],
              subTargetIds: [],
              pillarTargetIds: [],
            };
          };

    const graph = classify(dOutcomes, dPillars);
    const subOutcomes = graph.sub;
    const missionList = graph.orderedPrimary.length ? graph.orderedPrimary.slice(0, 5) : dOutcomes.slice(0, 4);
    const primaryEdges = graph.primaryEdges || [];

    const svgW = 1120;
    const portX = 560;
    const portY = 38;
    const portW = 256;
    const portH = 44;
    const portBusY = 82;
    const missionY = 148;
    const missionH = 78;
    const mCount = Math.max(1, missionList.length);
    const mGap = primaryEdges.length > 0 ? 36 : 20;
    const missionW = Math.min(238, Math.floor((svgW - 80 - (mCount - 1) * mGap) / mCount));
    const totalMW = mCount * missionW + (mCount - 1) * mGap;
    const mStartX = (svgW - totalMW) / 2 + missionW / 2;
    const mXs = missionList.map((_, i) => mStartX + i * (missionW + mGap));
    const missionIdxById = new Map();
    const missionXById = new Map();
    missionList.forEach((o, i) => {
      if (o && o.id) {
        missionIdxById.set(String(o.id), i);
        missionXById.set(String(o.id), mXs[i]);
      }
    });
    const palette = [
      'var(--tk-sys, var(--mm-brand))',
      'var(--mm-warn-bar)',
      'var(--mm-brand)',
      'var(--mm-ok)',
      'var(--mm-brand)',
    ];

    // Band 2: Left = Active Areas/Projects, Right = Sub-Missions
    const lifeItems = projects.map((p) => ({
      slug: p.slug || p.name || p.id,
      sub: p.now_open_count
        ? say('action', { count: p.now_open_count })
        : p.mailbox_unread
          ? say('unread', { count: p.mailbox_unread })
          : say('tier'),
      dot: p.now_open_count || p.mailbox_unread ? 'var(--mm-warn-bar)' : 'var(--mm-brand)',
      rec: p,
    }));
    if (projects.length || t1Count) {
      lifeItems.push({
        slug: say('tierLocal'),
        sub: t1Count ? say('localNotice', { count: t1Count }) : say('airGapped'),
        dot: 'var(--mm-risk-bar)',
        rec: null,
      });
    }

    const subBoxX = 770;
    const subBoxW = 310;
    const subBoxY = 250;
    const subRowH = 56;
    const subBoxH = subOutcomes.length ? Math.max(110, 40 + subOutcomes.length * subRowH) : 0;

    const lifeBoxX = 48;
    const lifeBoxW = subBoxH ? 680 : 1024;
    const lifeBoxY = 250;
    const lifeCols = subBoxH ? 3 : 4;
    const lifeRows = Math.ceil(lifeItems.length / lifeCols);
    const lifeBoxH = lifeItems.length ? Math.max(subBoxH || 110, 46 + lifeRows * 58) : 0;

    const hasBand2 = Boolean(lifeBoxH || subBoxH);
    const band2Bottom = hasBand2 ? 250 + Math.max(subBoxH, lifeBoxH) : missionY + missionH / 2;

    // Band 3: Pillars & Goals (3 columns)
    const eaBusY = band2Bottom + 40;
    const themeY = eaBusY + 52;
    const colX = [200, 560, 920];
    const colW = 304;
    const childStartY = themeY + 82;
    const childGap = 62;

    let eaCols;
    if (dPillars.length) {
      const pPalette = ['var(--mm-ok)', 'var(--mm-brand)', 'var(--tk-sys, var(--mm-brand))'];
      eaCols = dPillars.slice(0, 3).map((p, idx) => ({
        title: p.title || p.name || p.id,
        accent: pPalette[idx % pPalette.length],
        items: dWorkstreams.filter((g) => g.pillarId === p.id || g.pillar_id === p.id),
      }));
    } else {
      eaCols = [
        { title: say('activeGoals'), accent: 'var(--mm-ok)', items: dWorkstreams.filter((_, i) => i % 3 === 0) },
        { title: say('progress'), accent: 'var(--mm-brand)', items: dWorkstreams.filter((_, i) => i % 3 === 1) },
        {
          title: say('enablingWork'),
          accent: 'var(--tk-sys, var(--mm-brand))',
          items: dWorkstreams.filter((_, i) => i % 3 === 2),
        },
      ];
    }
    while (eaCols.length < 3) eaCols.push({ title: say('additional'), accent: 'var(--mm-muted)', items: [] });

    const maxGoalRows = Math.max(1, ...eaCols.map((c) => c.items.length));
    const baseY = childStartY + maxGoalRows * childGap + 40;
    const svgH = baseY + 44;

    const svg = svgEl('svg', {
      class: 'map-svg',
      viewBox: `0 0 ${svgW} ${svgH}`,
      // eslint-disable-next-line thoughtknot/words-in-a-list -- for the browser
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': say('strategicMissionMap'),
    });

    // Arrowhead markers
    const defs = svgEl('defs');
    for (const [id, fill] of [
      ['mm-arrow', 'var(--mm-brand)'],
      ['mm-arrow-ok', 'var(--mm-ok)'],
      ['mm-arrow-warn', 'var(--mm-warn-bar)'],
    ]) {
      const mkEl = svgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 8,
        refY: 5,
        markerWidth: 6,
        markerHeight: 6,
        orient: 'auto-start-reverse',
      });
      mkEl.appendChild(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill }));
      defs.appendChild(mkEl);
    }
    svg.appendChild(defs);

    const vp = svgEl('g', { class: 'map-viewport' });
    const linesG = svgEl('g');
    const nodesG = svgEl('g');

    // Band 0 -> Band 1 bus
    linesG.appendChild(
      svgEl('line', {
        x1: portX,
        y1: portY + portH / 2,
        x2: portX,
        y2: portBusY,
        stroke: 'var(--mm-line)',
        'stroke-width': 2,
      }),
    );
    if (mXs.length > 1) {
      linesG.appendChild(
        svgEl('line', {
          x1: mXs[0],
          y1: portBusY,
          x2: mXs[mXs.length - 1],
          y2: portBusY,
          stroke: 'var(--mm-line)',
          'stroke-width': 2,
        }),
      );
    }
    mXs.forEach((mx) => {
      linesG.appendChild(
        svgEl('line', {
          x1: mx,
          y1: portBusY,
          x2: mx,
          y2: missionY - missionH / 2 - 4,
          stroke: 'var(--mm-line)',
          'stroke-width': 2,
        }),
      );
    });

    // Band 0 Root Node
    const rootG = svgEl('g', { class: 'm-node' });
    rootG.appendChild(
      svgEl('rect', {
        class: 'm-box',
        x: portX - portW / 2,
        y: portY - portH / 2,
        width: portW,
        height: portH,
        rx: 12,
        fill: 'var(--mm-card)',
        stroke: 'var(--mm-brand)',
        'stroke-width': 2.4,
      }),
    );
    rootG.appendChild(
      svgEl(
        'text',
        {
          class: 'm-title',
          x: portX,
          y: portY + 5,
          'text-anchor': 'middle',
          fill: 'var(--mm-ink)',
          'font-size': 13.5,
          'font-weight': 700,
        },
        say('portfolioAllMissions'),
      ),
    );
    nodesG.appendChild(rootG);

    // Band 1: Strategic Outcomes
    missionList.forEach((o, idx) => {
      const mx = mXs[idx];
      const accent = palette[idx % palette.length];
      const isOngoing = String(o.mission_type || '').toLowerCase() === 'ongoing';
      const kindTag = isOngoing ? say('ongoing') : o.target_date ? `🎯 ${o.target_date}` : say('mission');
      const g = svgEl('g', { class: 'm-node', 'data-outcome-id': o.id || '' });
      g.appendChild(
        svgEl('rect', {
          class: 'm-box',
          x: mx - missionW / 2,
          y: missionY - missionH / 2,
          width: missionW,
          height: missionH,
          rx: 13,
          fill: 'var(--mm-card)',
          stroke: accent,
          'stroke-width': 2.5,
          'stroke-dasharray': isOngoing ? '6 3' : '',
        }),
      );
      g.appendChild(
        svgEl(
          'text',
          {
            x: mx,
            y: missionY - 17,
            'text-anchor': 'middle',
            fill: accent,
            'font-size': 10,
            'font-weight': 700,
            'letter-spacing': '0.05em',
          },
          `${String(o.code || 'M' + (idx + 1)).toUpperCase()} · ${kindTag}`,
        ),
      );
      g.appendChild(
        svgEl(
          'text',
          {
            class: 'm-title',
            x: mx,
            y: missionY + 4,
            'text-anchor': 'middle',
            fill: 'var(--mm-ink)',
            'font-size': 13.5,
            'font-weight': 700,
          },
          trunc(o.short_title || o.title || o.id, 26),
        ),
      );
      g.appendChild(
        svgEl(
          'text',
          {
            x: mx,
            y: missionY + 23,
            'text-anchor': 'middle',
            fill: 'var(--mm-muted)',
            'font-size': 10.2,
          },
          trunc(o.summary || choiceName(o.status) || '', 30),
        ),
      );
      makeAct(g, say('inspectOutcome', { title: o.title || o.id }), () => onSelect && onSelect('outcomes', o));
      nodesG.appendChild(g);
    });

    // Band 1 horizontal/curved feeds_into arrows between primary outcomes (data-driven)
    for (const edge of primaryEdges) {
      const fi = missionIdxById.get(edge.from);
      const ti = missionIdxById.get(edge.to);
      if (fi === undefined || ti === undefined || fi === ti) continue;
      const fx = mXs[fi];
      const tx = mXs[ti];
      if (Math.abs(fi - ti) === 1) {
        const dir = tx > fx ? 1 : -1;
        const x1 = fx + dir * (missionW / 2 + 4);
        const x2 = tx - dir * (missionW / 2 + 6);
        linesG.appendChild(
          svgEl('line', {
            x1,
            y1: missionY,
            x2,
            y2: missionY,
            stroke: 'var(--mm-brand)',
            'stroke-width': 2.2,
            'marker-end': 'url(#mm-arrow)',
            'data-edge-from': edge.from,
            'data-edge-to': edge.to,
          }),
        );
      } else {
        const arcY = missionY + missionH / 2 + 18;
        linesG.appendChild(
          svgEl('path', {
            d: `M ${fx} ${missionY + missionH / 2 + 2} Q ${(fx + tx) / 2} ${arcY + 18} ${tx} ${missionY + missionH / 2 + 6}`,
            fill: 'none',
            stroke: 'var(--mm-brand)',
            'stroke-width': 2,
            'marker-end': 'url(#mm-arrow)',
            'data-edge-from': edge.from,
            'data-edge-to': edge.to,
          }),
        );
      }
    }

    // Band 2 Left: Active Areas / Projects
    if (lifeBoxH) {
      nodesG.appendChild(
        svgEl('rect', {
          x: lifeBoxX,
          y: lifeBoxY,
          width: lifeBoxW,
          height: lifeBoxH,
          rx: 14,
          fill: 'color-mix(in srgb, var(--mm-brand) 5%, var(--mm-card))',
          stroke: 'var(--mm-line)',
          'stroke-width': 1.6,
          'stroke-dasharray': '5 4',
        }),
      );
      nodesG.appendChild(
        svgEl(
          'text',
          {
            x: lifeBoxX + 16,
            y: lifeBoxY + 24,
            fill: 'var(--mm-muted)',
            'font-size': 11,
            'font-weight': 700,
            'letter-spacing': '0.06em',
          },
          say('activeAreas'),
        ),
      );
      const itemW = Math.floor((lifeBoxW - 32 - (lifeCols - 1) * 14) / lifeCols);
      lifeItems.forEach((it, idx) => {
        const r = Math.floor(idx / lifeCols);
        const c = idx % lifeCols;
        const gx = lifeBoxX + 16 + c * (itemW + 14);
        const gy = lifeBoxY + 42 + r * 58;
        const g = svgEl('g', { class: 'm-node' });
        g.appendChild(
          svgEl('rect', {
            class: 'm-box',
            x: gx,
            y: gy,
            width: itemW,
            height: 46,
            rx: 9,
            fill: 'var(--mm-card)',
            stroke: it.dot === 'var(--mm-risk-bar)' ? 'var(--mm-risk-bar)' : 'var(--mm-border)',
            'stroke-width': 1.5,
          }),
        );
        g.appendChild(svgEl('circle', { cx: gx + 13, cy: gy + 19, r: 4.2, fill: it.dot }));
        g.appendChild(
          svgEl(
            'text',
            { class: 'm-title', x: gx + 24, y: gy + 22, fill: 'var(--mm-ink)', 'font-size': 12, 'font-weight': 600 },
            trunc(it.slug, 20),
          ),
        );
        g.appendChild(
          svgEl('text', { x: gx + 24, y: gy + 37, fill: 'var(--mm-muted)', 'font-size': 10.2 }, trunc(it.sub, 24)),
        );
        nodesG.appendChild(g);
      });
    }

    // Band 2 Right: Sub-Missions / Precedents
    if (subBoxH) {
      const resolvedSubTargets = (graph.subTargetIds || []).filter((tid) => missionXById.has(tid));
      const subTargets = resolvedSubTargets.length
        ? resolvedSubTargets
        : missionList.length && missionList[missionList.length - 1].id
          ? [String(missionList[missionList.length - 1].id)]
          : [];
      for (const tid of subTargets) {
        const targetX = missionXById.get(tid);
        if (targetX === undefined) continue;
        const inSubSpan = targetX >= subBoxX + 12 && targetX <= subBoxX + subBoxW - 12;
        if (inSubSpan) {
          linesG.appendChild(
            svgEl('line', {
              x1: targetX,
              y1: subBoxY,
              x2: targetX,
              y2: missionY + missionH / 2 + 6,
              stroke: 'var(--mm-ok)',
              'stroke-width': 2.2,
              'marker-end': 'url(#mm-arrow-ok)',
              'data-edge-from': 'sub-missions',
              'data-edge-to': tid,
            }),
          );
        } else {
          const startX = subBoxX + subBoxW / 2;
          const midY = Math.round((subBoxY + missionY + missionH / 2) / 2);
          linesG.appendChild(
            svgEl('path', {
              d: `M ${startX} ${subBoxY} L ${startX} ${midY} L ${targetX} ${midY} L ${targetX} ${missionY + missionH / 2 + 6}`,
              fill: 'none',
              stroke: 'var(--mm-ok)',
              'stroke-width': 2.2,
              'marker-end': 'url(#mm-arrow-ok)',
              'data-edge-from': 'sub-missions',
              'data-edge-to': tid,
            }),
          );
        }
      }
      nodesG.appendChild(
        svgEl('rect', {
          x: subBoxX,
          y: subBoxY,
          width: subBoxW,
          height: subBoxH,
          rx: 14,
          fill: 'color-mix(in srgb, var(--mm-ok) 6%, var(--mm-card))',
          stroke: 'var(--mm-ok)',
          'stroke-width': 1.6,
          'stroke-dasharray': '5 4',
        }),
      );
      nodesG.appendChild(
        svgEl(
          'text',
          {
            x: subBoxX + 16,
            y: subBoxY + 24,
            fill: 'var(--mm-ok)',
            'font-size': 11,
            'font-weight': 700,
            'letter-spacing': '0.06em',
          },
          say('subMissions'),
        ),
      );
      subOutcomes.forEach((sm, idx) => {
        const sy = subBoxY + 38 + idx * subRowH;
        const smOngoing = String(sm.mission_type || '').toLowerCase() === 'ongoing';
        const g = svgEl('g', { class: 'm-node' });
        g.appendChild(
          svgEl('rect', {
            class: 'm-box',
            x: subBoxX + 14,
            y: sy,
            width: subBoxW - 28,
            height: 46,
            rx: 9,
            fill: 'var(--mm-card)',
            stroke: 'var(--mm-ok)',
            'stroke-width': 1.5,
            'stroke-dasharray': smOngoing ? '5 3' : '',
          }),
        );
        g.appendChild(
          svgEl(
            'text',
            { x: subBoxX + 28, y: sy + 17, fill: 'var(--mm-ok)', 'font-size': 9.8, 'font-weight': 700 },
            `${String(sm.code || say('sub')).toUpperCase()}${smOngoing ? ` · ${say('ongoing')}` : ''}`,
          ),
        );
        g.appendChild(
          svgEl(
            'text',
            {
              class: 'm-title',
              x: subBoxX + 28,
              y: sy + 34,
              fill: 'var(--mm-ink)',
              'font-size': 12.2,
              'font-weight': 700,
            },
            trunc(sm.short_title || sm.title || sm.id, 30),
          ),
        );
        makeAct(
          g,
          say('inspectOutcome', { title: sm.short_title || sm.title || sm.id }),
          () => onSelect && onSelect('outcomes', sm),
        );
        nodesG.appendChild(g);
      });
    }

    // Band 3: Enabling Pillars & Goals
    linesG.appendChild(
      svgEl('line', {
        x1: colX[0],
        y1: eaBusY,
        x2: colX[2],
        y2: eaBusY,
        stroke: 'var(--mm-line)',
        'stroke-width': 2,
        'stroke-dasharray': '5 4',
      }),
    );
    const resolvedPillarTargets = (graph.pillarTargetIds || []).filter((tid) => missionXById.has(tid));
    if (resolvedPillarTargets.length) {
      for (const tid of resolvedPillarTargets) {
        const busUpX = missionXById.get(tid);
        if (busUpX === undefined) continue;
        const underSub = subBoxH && busUpX >= subBoxX + 12 && busUpX <= subBoxX + subBoxW - 12;
        const endY = underSub ? subBoxY + subBoxH + 4 : hasBand2 ? band2Bottom + 4 : missionY + missionH / 2 + 6;
        linesG.appendChild(
          svgEl('line', {
            x1: busUpX,
            y1: eaBusY,
            x2: busUpX,
            y2: endY,
            stroke: 'var(--mm-ok)',
            'stroke-width': 2.2,
            'stroke-dasharray': '5 3',
            'marker-end': 'url(#mm-arrow-ok)',
            'data-edge-from': 'pillars-bus',
            'data-edge-to': tid,
          }),
        );
      }
    } else if (subBoxH) {
      const busUpX = subBoxX + subBoxW / 2;
      linesG.appendChild(
        svgEl('line', {
          x1: busUpX,
          y1: eaBusY,
          x2: busUpX,
          y2: subBoxY + subBoxH + 4,
          stroke: 'var(--mm-ok)',
          'stroke-width': 2.2,
          'stroke-dasharray': '5 3',
          'marker-end': 'url(#mm-arrow-ok)',
          'data-edge-from': 'pillars-bus',
          'data-edge-to': 'sub-missions',
        }),
      );
    }
    colX.forEach((cx) => {
      linesG.appendChild(
        svgEl('line', { x1: cx, y1: eaBusY, x2: cx, y2: themeY - 26, stroke: 'var(--mm-line)', 'stroke-width': 2 }),
      );
    });

    eaCols.forEach((col, ci) => {
      const cx = colX[ci];
      const thG = svgEl('g', { class: 'm-node' });
      thG.appendChild(
        svgEl('rect', {
          class: 'm-box',
          x: cx - colW / 2,
          y: themeY - 26,
          width: colW,
          height: 52,
          rx: 11,
          fill: 'var(--mm-card)',
          stroke: col.accent,
          'stroke-width': 2,
        }),
      );
      thG.appendChild(
        svgEl(
          'text',
          {
            class: 'm-title',
            x: cx,
            y: themeY - 4,
            'text-anchor': 'middle',
            fill: 'var(--mm-ink)',
            'font-size': 13.5,
            'font-weight': 700,
          },
          trunc(col.title, 28),
        ),
      );
      thG.appendChild(
        svgEl(
          'text',
          { x: cx, y: themeY + 15, 'text-anchor': 'middle', fill: 'var(--mm-muted)', 'font-size': 11 },
          say('goalCount', { count: col.items.length }),
        ),
      );
      nodesG.appendChild(thG);

      if (col.items.length) {
        const lastY = childStartY + (col.items.length - 1) * childGap;
        linesG.appendChild(
          svgEl('line', { x1: cx, y1: themeY + 26, x2: cx, y2: lastY, stroke: 'var(--mm-line)', 'stroke-width': 2 }),
        );
      }
      col.items.forEach((gItem, ri) => {
        const gy = childStartY + ri * childGap;
        const dc = dotColor(gItem.status, gItem.open_count);
        /* eslint-disable thoughtknot/words-in-a-list -- as they are stored */
        const codeShort = String(gItem.code || gItem.id || '')
          .replace('Thread ', 'T')
          .replace('Goal ', 'G');
        /* eslint-enable thoughtknot/words-in-a-list */
        const g = svgEl('g', { class: 'm-node' });
        g.appendChild(
          svgEl('rect', {
            class: 'm-box',
            x: cx - colW / 2,
            y: gy - 24,
            width: colW,
            height: 48,
            rx: 9,
            fill: 'var(--mm-card)',
            stroke: 'color-mix(in srgb, var(--mm-line) 60%, var(--mm-border))',
            'stroke-width': 1.5,
          }),
        );
        g.appendChild(svgEl('circle', { cx: cx - colW / 2 + 16, cy: gy - 4, r: 4.5, fill: dc }));
        g.appendChild(
          svgEl(
            'text',
            {
              class: 'm-title',
              x: cx - colW / 2 + 28,
              y: gy - 1,
              fill: 'var(--mm-ink)',
              'font-size': 12.2,
              'font-weight': 600,
            },
            trunc(`${codeShort} · ${gItem.title || gItem.name || gItem.id}`, 34),
          ),
        );
        const freshLbl = gItem.freshness && gItem.freshness.label ? ` · ${gItem.freshness.label}` : '';
        g.appendChild(
          svgEl(
            'text',
            { x: cx - colW / 2 + 28, y: gy + 15, fill: 'var(--mm-muted)', 'font-size': 10.5 },
            trunc(`${choiceName(gItem.status || 'active')}${freshLbl}`, 38),
          ),
        );
        makeAct(
          g,
          say('inspectGoal', { title: gItem.title || gItem.name || gItem.id }),
          () => onSelect && onSelect('goals', gItem),
        );
        nodesG.appendChild(g);
      });
    });

    // Band 4: Engine Room Foundation Cards (100% data-driven)
    const openActions = Number(metrics.now_open || 0);
    const openDecs = Number(metrics.open_decisions || 0);
    const hubsN = (orch.hubs || []).length;
    const threadsN = (orch.live_threads || []).length;
    const probeStatus = (probes.omlx && probes.omlx.status) || 'local';
    const targetMo = Number(spend.target_monthly || 0);
    const botNodes = [
      {
        x: 200,
        stroke: openActions + openDecs ? 'var(--mm-warn-bar)' : 'var(--mm-ok)',
        title: say('openActions', { count: openActions + openDecs }),
        sub: say('actionsOpenDecisions', { actions: openActions, decisions: openDecs }),
      },
      {
        x: 560,
        stroke: 'var(--mm-brand)',
        title: say('workspacesThreads'),
        sub: say('pinnedHubsActive', { hubs: hubsN, threads: threadsN }),
      },
      {
        x: 920,
        stroke: 'var(--tk-sys, var(--mm-brand))',
        title: say('localRuntimeSpend'),
        sub: targetMo
          ? say('runtimeSpend', { amount: targetMo.toFixed(2), status: probeStatus })
          : say('localEncryptedSqlite', { status: probeStatus }),
      },
    ];
    for (const bn of botNodes) {
      const g = svgEl('g', { class: 'm-node' });
      g.appendChild(
        svgEl('rect', {
          class: 'm-box',
          x: bn.x - 152,
          y: baseY - 24,
          width: 304,
          height: 52,
          rx: 11,
          fill: 'var(--mm-card)',
          stroke: bn.stroke,
          'stroke-width': 1.8,
        }),
      );
      g.appendChild(
        svgEl(
          'text',
          {
            class: 'm-title',
            x: bn.x,
            y: baseY - 2,
            'text-anchor': 'middle',
            fill: 'var(--mm-ink)',
            'font-size': 13,
            'font-weight': 700,
          },
          bn.title,
        ),
      );
      g.appendChild(
        svgEl(
          'text',
          { x: bn.x, y: baseY + 17, 'text-anchor': 'middle', fill: 'var(--mm-muted)', 'font-size': 11 },
          bn.sub,
        ),
      );
      nodesG.appendChild(g);
    }

    vp.append(linesG, nodesG);
    svg.appendChild(vp);
    return { svg, vp };
  }

  function computeMapFit(rect, vb, tbRect, pad = 4, gap = 8) {
    if (!rect || !vb || !rect.width || !rect.height || !vb.width || !vb.height) {
      return { x: 0, y: 0, k: 1 };
    }
    const baseScale = Math.min(rect.width / vb.width, rect.height / vb.height);
    const offX = (rect.width - vb.width * baseScale) / 2;
    const offY = (rect.height - vb.height * baseScale) / 2;
    const fullW = Math.max(120, rect.width - pad * 2);
    const fullH = Math.max(120, rect.height - pad * 2);

    // Start with a full top-to-bottom centered fit.
    let targetPixScale = Math.min(fullW / vb.width, fullH / vb.height);
    const drawW = vb.width * targetPixScale;
    const drawH = vb.height * targetPixScale;
    let pixLeft = pad + (fullW - drawW) / 2;
    let pixTop = pad + (fullH - drawH) / 2;

    // Only shift or shrink if the zoom/fit toolbar actually overlaps the diagram.
    if (tbRect && tbRect.width > 0 && tbRect.height > 0) {
      const tbLeft = tbRect.left - (rect.left || 0) - gap;
      const tbRight = tbRect.right - (rect.left || 0) + gap;
      const tbTop = tbRect.top - (rect.top || 0) - gap;
      const tbBottom = tbRect.bottom - (rect.top || 0) + gap;
      const overlaps = pixLeft + drawW > tbLeft && pixLeft < tbRight && pixTop + drawH > tbTop && pixTop < tbBottom;

      if (overlaps) {
        // Candidate A: keep full top-to-bottom height in the region left of the vertical toolbar.
        const availWLeft = Math.max(120, tbLeft - pad);
        const scaleA = Math.min(availWLeft / vb.width, fullH / vb.height);
        const leftA = pad + (availWLeft - vb.width * scaleA) / 2;
        const topA = pad + (fullH - vb.height * scaleA) / 2;

        // Candidate B: place below the toolbar across the full width (helps on narrow portrait screens).
        const availHBelow = Math.max(120, rect.height - pad - tbBottom);
        const scaleB = Math.min(fullW / vb.width, availHBelow / vb.height);
        const leftB = pad + (fullW - vb.width * scaleB) / 2;
        const topB = tbBottom + (availHBelow - vb.height * scaleB) / 2;

        if (scaleA >= scaleB) {
          targetPixScale = scaleA;
          pixLeft = leftA;
          pixTop = topA;
        } else {
          targetPixScale = scaleB;
          pixLeft = leftB;
          pixTop = topB;
        }
      }
    }

    const k = targetPixScale / baseScale;
    return { x: (pixLeft - offX) / baseScale, y: (pixTop - offY) / baseScale, k };
  }

  function attachPanZoom(wrap, svg, vp, readoutEl, tb, localState, onZoomRatio) {
    const applyTransform = () => {
      const t = localState.transform;
      vp.setAttribute('transform', `translate(${t.x.toFixed(1)}, ${t.y.toFixed(1)}) scale(${t.k.toFixed(3)})`);
      const ratio = t.k / (localState.fitK || 1);
      if (readoutEl) readoutEl.textContent = `${Math.round(ratio * 100)}%`;
      if (onZoomRatio) onZoomRatio(ratio);
    };
    const computeFitTransform = () =>
      computeMapFit(svg.getBoundingClientRect(), svg.viewBox.baseVal, tb ? tb.getBoundingClientRect() : null);
    const fitToSafeArea = () => {
      const fit = computeFitTransform();
      localState.fitK = fit.k || 1;
      localState.transform = fit;
      localState.userMoved = false;
      applyTransform();
    };
    const clampK = (k) => Math.max(0.45, Math.min(2.6, k));
    const zoomBy = (factor, clientX, clientY) => {
      const rect = svg.getBoundingClientRect();
      const vb = svg.viewBox.baseVal;
      if (!rect.width || !vb.width) return;
      const baseScale = Math.min(rect.width / vb.width, rect.height / vb.height);
      const offX = (rect.width - vb.width * baseScale) / 2;
      const offY = (rect.height - vb.height * baseScale) / 2;
      const svgPtX = (clientX - rect.left - offX) / baseScale;
      const svgPtY = (clientY - rect.top - offY) / baseScale;
      const oldK = localState.transform.k;
      const newK = clampK(oldK * factor);
      const ratio = newK / oldK;
      localState.transform.x = svgPtX - (svgPtX - localState.transform.x) * ratio;
      localState.transform.y = svgPtY - (svgPtY - localState.transform.y) * ratio;
      localState.transform.k = newK;
      localState.userMoved = true;
      applyTransform();
    };

    if (!localState.userMoved) requestAnimationFrame(fitToSafeArea);
    else applyTransform();

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (!wrap.isConnected) {
          ro.disconnect();
          return;
        }
        if (!localState.userMoved) fitToSafeArea();
      });
      ro.observe(wrap);
    }

    // Ctrl/Cmd + wheel zoom
    wrap.addEventListener(
      'wheel',
      (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        e.stopPropagation();
        const raw = Math.exp(-e.deltaY * 0.0045);
        zoomBy(Math.max(0.88, Math.min(1.13, raw)), e.clientX, e.clientY);
      },
      { passive: false },
    );

    // Safari / WKWebView trackpad pinch
    let gPinch = null;
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => {
      wrap.addEventListener(
        t,
        (e) => {
          e.preventDefault();
          if (navigator.maxTouchPoints > 0) return;
          if (t === 'gestureend') {
            gPinch = null;
            return;
          }
          if (t === 'gesturestart' || !gPinch) {
            gPinch = { lastScale: e.scale || 1 };
            return;
          }
          const cur = e.scale || 1;
          const factor = cur / (gPinch.lastScale || 1);
          gPinch.lastScale = cur;
          if (Number.isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 0.0005) {
            zoomBy(factor, e.clientX, e.clientY);
          }
        },
        { passive: false },
      );
    });

    wrap.addEventListener('dblclick', (e) => {
      if (e.target.closest('.m-node') || e.target.closest('.map-toolbar') || e.target.closest('.map-hint-toast'))
        return;
      fitToSafeArea();
    });

    let dragging = false;
    let dragId = null;
    let startX = 0;
    let startY = 0;
    let startTx = 0;
    let startTy = 0;
    let moved = 0;
    const touches = new Map();
    let pinch = null;

    wrap.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.map-toolbar') || e.target.closest('.map-hint-toast')) return;
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) {
          const pts = Array.from(touches.values());
          const rect = svg.getBoundingClientRect();
          const vb = svg.viewBox.baseVal;
          const baseScale = Math.min(rect.width / vb.width, rect.height / vb.height) || 1;
          const offX = (rect.width - vb.width * baseScale) / 2;
          const offY = (rect.height - vb.height * baseScale) / 2;
          const mx = (pts[0].x + pts[1].x) / 2;
          const my = (pts[0].y + pts[1].y) / 2;
          const svgPtX = (mx - rect.left - offX) / baseScale;
          const svgPtY = (my - rect.top - offY) / baseScale;
          const fromK = localState.transform.k;
          pinch = {
            rect,
            baseScale,
            offX,
            offY,
            d0: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
            fromK,
            worldX: (svgPtX - localState.transform.x) / fromK,
            worldY: (svgPtY - localState.transform.y) / fromK,
          };
          dragging = false;
          wrap.classList.add('dragging');
          return;
        }
      } else if (e.button !== 0) return;
      dragging = true;
      dragId = e.pointerId;
      moved = 0;
      startX = e.clientX;
      startY = e.clientY;
      startTx = localState.transform.x;
      startTy = localState.transform.y;
    });

    wrap.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && touches.size >= 2) {
          const pts = Array.from(touches.values());
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
          const mx = (pts[0].x + pts[1].x) / 2;
          const my = (pts[0].y + pts[1].y) / 2;
          const svgPtX = (mx - pinch.rect.left - pinch.offX) / pinch.baseScale;
          const svgPtY = (my - pinch.rect.top - pinch.offY) / pinch.baseScale;
          const newK = clampK(pinch.fromK * (d / pinch.d0));
          localState.transform.k = newK;
          localState.transform.x = svgPtX - pinch.worldX * newK;
          localState.transform.y = svgPtY - pinch.worldY * newK;
          localState.userMoved = true;
          applyTransform();
          return;
        }
      }
      if (!dragging || e.pointerId !== dragId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      moved = Math.hypot(dx, dy);
      if (moved > 5) {
        if (!wrap.classList.contains('dragging')) wrap.classList.add('dragging');
        const rect = svg.getBoundingClientRect();
        const vb = svg.viewBox.baseVal;
        const baseScale = Math.min(rect.width / vb.width, rect.height / vb.height) || 1;
        localState.transform.x = startTx + dx / baseScale;
        localState.transform.y = startTy + dy / baseScale;
        localState.userMoved = true;
        applyTransform();
      }
    });

    const endDrag = (e) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
      if (e.pointerId === dragId) {
        dragging = false;
        dragId = null;
      }
      wrap.classList.remove('dragging');
    };
    wrap.addEventListener('pointerup', endDrag);
    wrap.addEventListener('pointercancel', endDrag);

    return {
      zoomIn: () => {
        const r = svg.getBoundingClientRect();
        zoomBy(1.15, r.left + r.width / 2, r.top + r.height / 2);
      },
      zoomOut: () => {
        const r = svg.getBoundingClientRect();
        zoomBy(1 / 1.15, r.left + r.width / 2, r.top + r.height / 2);
      },
      fit: fitToSafeArea,
    };
  }

  function buildPortfolioStage({ derived, outcomes, goals, onSelect, isFs = false, onToggleFs }) {
    const outer = mk('div', 'map-stage-outer');
    const wrap = mk('div', 'map-canvas-wrap' + (isFs ? ' is-fs' : ''));
    const { svg, vp } = buildHierarchySvg({ derived, outcomes, goals, onSelect });
    const localSt = isFs ? { transform: { x: 0, y: 0, k: 1 }, fitK: 1, userMoved: false } : mapState;
    const cnav = window.__TK_CONTAINER_NAV__;

    if (cnav && typeof cnav.createContainerNavBar === 'function') {
      let ctrl = null;
      const nav = cnav.createContainerNavBar({
        label: say('strategicMissionMap'),
        placement: 'floating',
        isFullscreen: isFs,
        legend: [
          { kind: 'dot', color: 'var(--tk-ok)', label: say('outcomes') },
          { kind: 'dot', color: 'var(--tk-brand)', label: say('goals') },
          { kind: 'dot', color: 'var(--tk-sys)', label: say('pillarsStrategy') },
          { kind: 'line', color: 'var(--tk-line)', label: say('feedsIntoConnection') },
        ],
        hints: [
          say('dragPan'),
          say('pinchCtrlScroll'),
          say('clickAnyBox'),
          say('doubleClickCanvas'),
          say('fullScreenEsc'),
        ],
        onZoomIn: () => ctrl && ctrl.zoomIn(),
        onZoomOut: () => ctrl && ctrl.zoomOut(),
        onResetZoom: () => ctrl && ctrl.fit(),
        onFit: () => ctrl && ctrl.fit(),
        onToggleFullscreen: () => {
          if (onToggleFs) onToggleFs();
        },
      });
      wrap.append(nav.el, svg);
      (document.body || wrap).appendChild(nav.popoverEl);
      outer.appendChild(wrap);
      ctrl = attachPanZoom(wrap, svg, vp, null, nav.el, localSt, (ratio) => nav.setZoom(ratio));
      return outer;
    }

    const tb = mk('div', 'map-toolbar');
    tb.setAttribute('role', 'toolbar');
    tb.setAttribute('aria-label', say('mapControls'));
    tb.setAttribute('aria-orientation', 'vertical');
    const bIn = mk('button', 'map-ctrl-btn', '+');
    bIn.type = 'button';
    bIn.title = say('zoom');
    const ro = mk('span', 'map-zoom-val mm-mono', '100%');
    const bOut = mk('button', 'map-ctrl-btn', '−');
    bOut.type = 'button';
    bOut.title = say('zoomOut');
    const bFit = mk('button', 'map-ctrl-btn', say('fit'));
    bFit.type = 'button';
    bFit.title = say('resetPanZoom');
    const bFs = mk('button', 'map-ctrl-btn' + (isFs ? ' map-ctrl-btn-active' : ''), isFs ? '✕' : '⤢');
    bFs.type = 'button';
    bFs.title = isFs ? say('exitFullScreen') : say('expandMapFull');
    const bInfo = mk('button', 'map-ctrl-btn' + (mapState.hintOpen ? ' map-ctrl-btn-active' : ''), 'i');
    bInfo.type = 'button';
    bInfo.title = say('showHideMap');
    tb.append(bIn, ro, bOut, bFit, bFs, bInfo);

    const toast = mk('div', 'map-hint-toast' + (mapState.hintOpen ? '' : ' is-hidden'));
    toast.appendChild(mk('span', '', say('dragPanPinch')));
    const tClose = mk('button', 'map-ctrl-btn', '✕');
    tClose.type = 'button';
    tClose.style.cssText =
      'height:20px;min-width:20px;padding:0 5px;font-size:10px;border-radius:var(--tk-pill, 999px);';
    tClose.onclick = (e) => {
      e.stopPropagation();
      mapState.hintOpen = false;
      toast.classList.add('is-hidden');
      bInfo.classList.remove('map-ctrl-btn-active');
    };
    toast.appendChild(tClose);

    wrap.append(tb, toast, svg);
    outer.appendChild(wrap);

    const ctrl = attachPanZoom(wrap, svg, vp, ro, tb, localSt);
    bIn.onclick = (e) => {
      e.stopPropagation();
      ctrl.zoomIn();
    };
    bOut.onclick = (e) => {
      e.stopPropagation();
      ctrl.zoomOut();
    };
    bFit.onclick = (e) => {
      e.stopPropagation();
      ctrl.fit();
    };
    bFs.onclick = (e) => {
      e.stopPropagation();
      if (onToggleFs) onToggleFs();
    };
    bInfo.onclick = (e) => {
      e.stopPropagation();
      mapState.hintOpen = !mapState.hintOpen;
      toast.classList.toggle('is-hidden', !mapState.hintOpen);
      bInfo.classList.toggle('map-ctrl-btn-active', mapState.hintOpen);
    };
    return outer;
  }

  function openFullscreenMap(opts) {
    let dlg = document.getElementById('mapFsDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'mapFsDialog';
      dlg.className = 'tl-fs-dialog';
      document.body.appendChild(dlg);
    }
    dlg.textContent = '';
    const hdr = mk('div', 'mm-section-head');
    hdr.appendChild(mk('h2', '', say('strategicMissionMap2')));
    const cls = mk('button', 'mm-icon-btn', say('close'));
    cls.type = 'button';
    cls.onclick = () => dlg.close();
    hdr.appendChild(cls);
    dlg.appendChild(hdr);
    dlg.appendChild(buildPortfolioStage({ ...opts, isFs: true, onToggleFs: () => dlg.close() }));
    if (!dlg.open) dlg.showModal();
  }

  function renderPortfolioAndAtlasSection({ derived, outcomes = [], goals = [], onSelect, onOpenProof }) {
    const wrap = mk('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

    // Top 5-Lens + Portfolio Switcher Bar
    const atlas = (derived && derived.connection_atlas) || {};
    const order = Array.isArray(atlas.order) ? atlas.order : [];
    const lenses = atlas.lenses || {};
    if (order.length) {
      const bar = mk('div', 'mm-icon-group');
      const bPort = mk(
        'button',
        'mm-icon-btn' + (mapState.activeLens === 'portfolio' ? ' active' : ''),
        say('portfolioHierarchy'),
      );
      bPort.type = 'button';
      bPort.onclick = () => {
        mapState.activeLens = 'portfolio';
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      bar.appendChild(bPort);

      for (const lid of order) {
        const L = lenses[lid];
        if (!L) continue;
        const gapN = (L.gaps || []).length;
        const b = mk(
          'button',
          'mm-icon-btn' + (mapState.activeLens === lid ? ' active' : ''),
          `${L.icon || '🕸'} ${L.short || dataName(lid)}`,
        );
        b.type = 'button';
        if (gapN) {
          const pill = mk('span', 'mm-badge warn', String(gapN));
          pill.style.marginLeft = '4px';
          b.appendChild(pill);
        }
        b.onclick = () => {
          mapState.activeLens = lid;
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
        };
        bar.appendChild(b);
      }
      wrap.appendChild(bar);
    }

    // If user selected one of the 5 Connection Atlas lenses, render the 1:1 Atlas here!
    if (mapState.activeLens !== 'portfolio' && lenses[mapState.activeLens] && window.__TK_ATLAS__) {
      wrap.appendChild(
        window.__TK_ATLAS__.renderConnectionAtlasSection({
          derived,
          lensId: mapState.activeLens,
          onOpenProof,
        }),
      );
      return wrap;
    }

    // Otherwise render the 1:1 Pan/Zoom Top-Down Portfolio Map
    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    head.appendChild(mk('h2', '', say('strategicMissionMap3')));
    head.appendChild(mk('span', 'mm-sub', say('dragPanPinch')));
    card.appendChild(head);

    card.appendChild(
      buildPortfolioStage({
        derived,
        outcomes,
        goals,
        onSelect,
        isFs: false,
        onToggleFs: () => openFullscreenMap({ derived, outcomes, goals, onSelect }),
      }),
    );

    const legend = mk('div', 'mm-icon-group');
    legend.style.justifyContent = 'center';
    for (const txt of [
      say('activeDone'),
      say('waitingGated'),
      say('paused'),
      say('timeBoundMission'),
      say('ongoingVision'),
    ]) {
      legend.appendChild(mk('span', 'mm-sub', txt));
    }
    card.appendChild(legend);
    wrap.appendChild(card);
    return wrap;
  }

  window.__TK_PORTFOLIO_MAP__ = {
    renderPortfolioAndAtlasSection,
    buildHierarchySvg,
    computeMapFit,
  };
})();
