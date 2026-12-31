// Pass 2 (1:1 Port): 5-Lens Connection Atlas (Strategy, Rhythm, Money Sankey, Risk, People).
// Faithful DOM-safe (zero innerHTML) port of Mission Map's renderConnectionAtlas.
// Supports multi-hop chain spotlighting, Swimlane and Sankey SVGs, and Matrix view.
// Includes diagnostic gap chips, Spotlight Inspector, and Full Screen dialog.
// Uses superscript ∑ (never fx) for proof inspector triggers.
// Zero hardcoded personal data: mission bands derive from derived.strategic_outcomes.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmConnectionAtlas', {
    portfolioCrossCutting: 'Portfolio / Cross-Cutting',
    rows: 'Rows',
    columns: 'Columns',
    requiredDesiredOutcomes: 'Required & Desired Outcomes',
    missionsOngoing: 'Missions & Ongoing',
    milestonesRecurringChecks: 'Milestones & Recurring Checks',
    assetsEquitySources: 'Assets & Equity Sources',
    targetMissions: 'Target Missions',
    requiredFloorsNon: 'Required Floors (Non-Negotiable)',
    risksSituations: 'Risks & Situations',
    contractsTerms: 'Contracts & Terms',
    matrix: '{rowLabel} by {colLabel} matrix',
    inspectCalculationProof: 'Inspect calculation proof',
    gap: 'Gap',
    link: {
      one: '{from} ↔ {to} ({count} link)',
      other: '{from} ↔ {to} ({count} links)',
    },
    connectionAtlas: '🕸 Connection Atlas',
    connectLocalSqlcipher: 'Connect to the local SQLCipher daemon to view the 5-Lens Connection Atlas.',
    clickAnyBox: 'Click any box to spotlight its full upstream/downstream chain.',
    sankey: '🌊 Sankey',
    diagram: '🕸 Diagram',
    matrix2: '▦ Matrix',
    flipAxes: '⇄ Flip Axes',
    gaps: '⚠️ Gaps ({count})',
    close: '✕ Close',
    fullScreen: '⤢ Full Screen',
    diagnosticGaps: 'Diagnostic Gaps:',
    matrixCell: 'Matrix cell',
    flowNode: 'Flow node',
    connectedLink: 'Connected link',
    diagnosticGaps2: 'Diagnostic gaps ({count})',
    connectionAtlas2: 'Connection Atlas',
    clickAnyNode: 'Click any node or cell to spotlight',
    useMatrixDiagram: 'Use Matrix/Diagram & Flip Axes above',
    ctrlScrollZoom: '⌘/Ctrl + scroll to zoom',
    fullScreenEsc: '⤢ Full screen · Esc to exit',
    howSMade: '∑ How It’s Made Up',
    clearSpotlight: '✕ Clear Spotlight',
    noneBoundaryColumn: 'None (boundary column)',
    crossLink: '★ Cross-Link',
    upstream: '← Upstream',
    downstream: '→ Downstream',
    nodesEdges: '{nodes} nodes · {edges} edges · Hover to preview · Click to lock',
    nodesEdgesCross: {
      one: '{nodes} nodes · {edges} edges ({count} ★ explicit cross-link) · Hover to preview · Click to lock',
      other: '{nodes} nodes · {edges} edges ({count} ★ explicit cross-links) · Hover to preview · Click to lock',
    },
    sameMissionCross: '━━ Same Mission · ╌╌ Cross-Mission / ★ Cross-Link',
  });
  const { dataName } = window.__TK_WORDS__.names;

  const atlasState = {
    mode: {}, // lensId -> 'diagram' | 'matrix'
    gapsOnly: {}, // lensId -> boolean
    spotlight: {}, // lensId -> nodeId | null
    flip: {}, // lensId -> boolean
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

  const ATLAS_PALETTE = [
    'var(--atlas-cat-0, #3b6fd4)',
    'var(--atlas-cat-1, #0f8b8d)',
    'var(--atlas-cat-2, #c4712b)',
    'var(--atlas-cat-3, #7c5cbf)',
    'var(--atlas-cat-4, #2e8b57)',
    'var(--atlas-cat-5, #c25478)',
    'var(--atlas-cat-6, #9a8128)',
    'var(--atlas-cat-7, #1e81b0)',
    'var(--atlas-cat-8, #9b4d8a)',
    'var(--atlas-cat-9, #4f7d3a)',
  ];

  function buildAtlasColorMap(nodes, orderedIdsByCol) {
    const map = {};
    const groups =
      orderedIdsByCol ||
      (() => {
        const cols = Array.from(new Set(nodes.map((n) => Number(n.col) || 0))).sort((a, b) => a - b);
        return cols.map((ci) => nodes.filter((n) => (Number(n.col) || 0) === ci).map((n) => n.id));
      })();
    groups.forEach((ids, cIdx) => {
      ids.forEach((id, i) => {
        map[id] = ATLAS_PALETTE[(i + cIdx * 3) % ATLAS_PALETTE.length];
      });
    });
    nodes.forEach((n, idx) => {
      if (!map[n.id]) map[n.id] = ATLAS_PALETTE[idx % ATLAS_PALETTE.length];
    });
    return map;
  }

  function toneCol(t) {
    if (t === 'risk') return 'var(--mm-risk-bar)';
    if (t === 'warn') return 'var(--mm-warn-bar)';
    if (t === 'ok') return 'var(--mm-ok)';
    return 'var(--mm-brand)';
  }
  function trunc(s, n) {
    const str = String(s || '');
    return str.length > n ? str.slice(0, n - 1) + '…' : str;
  }

  function computeHitChain(spotId, edges) {
    const hitNodes = new Set([spotId]);
    const hitEdges = new Set();
    const fwd = new Set([spotId]);
    const bwd = new Set([spotId]);
    let changed = true;
    while (changed) {
      changed = false;
      edges.forEach((e, idx) => {
        if (fwd.has(e.from) && !fwd.has(e.to)) {
          fwd.add(e.to);
          hitEdges.add(idx);
          changed = true;
        } else if (fwd.has(e.from) && fwd.has(e.to)) {
          hitEdges.add(idx);
        }
        if (bwd.has(e.to) && !bwd.has(e.from)) {
          bwd.add(e.from);
          hitEdges.add(idx);
          changed = true;
        } else if (bwd.has(e.to) && bwd.has(e.from)) {
          hitEdges.add(idx);
        }
      });
    }
    fwd.forEach((id) => hitNodes.add(id));
    bwd.forEach((id) => hitNodes.add(id));
    return { hitNodes, hitEdges };
  }

  function buildMissionBands(derived, nodes) {
    const outcomes = derived && Array.isArray(derived.strategic_outcomes) ? derived.strategic_outcomes : [];
    const palette = ['var(--mm-warn-bar)', 'var(--mm-brand)', 'var(--mm-ok)', 'var(--tk-sys, var(--mm-brand))'];
    let topOutcomes = [];
    let resolveParent = null;
    if (window.__TK_OUTCOME_GRAPH__ && typeof window.__TK_OUTCOME_GRAPH__.classifyOutcomes === 'function') {
      const graph = window.__TK_OUTCOME_GRAPH__.classifyOutcomes(outcomes);
      topOutcomes = graph.primary;
      resolveParent = graph.resolvePrimaryParent;
    } else {
      const hasLv = outcomes.some((o) => {
        const lv = String(o?.level || '').toLowerCase();
        return lv === 'primary' || lv === 'sub';
      });
      const parentOf = {};
      for (const o of outcomes) {
        if (Array.isArray(o.feeds_into) && o.feeds_into.length) parentOf[o.id] = o.feeds_into[0];
        const isSub = hasLv
          ? String(o.level || '').toLowerCase() === 'sub'
          : Array.isArray(o.feeds_into) && o.feeds_into.length > 0;
        if (!isSub) topOutcomes.push(o);
      }
      const topIds = new Set(topOutcomes.map((o) => o.id));
      resolveParent = (id) => {
        let cur = id;
        const seen = new Set();
        while (cur && !seen.has(cur)) {
          if (topIds.has(cur)) return cur;
          seen.add(cur);
          cur = parentOf[cur] || '';
        }
        return '';
      };
    }
    const bands = topOutcomes.map((o, idx) => ({
      id: o.id,
      label: `${o.code || 'M' + (idx + 1)} · ${o.short_title || o.title || o.id}`,
      accent: palette[idx % palette.length],
    }));
    // If no derived strategic_outcomes exist, derive bands from distinct mission_id values
    if (bands.length === 0) {
      const seen = new Set();
      for (const n of nodes) {
        if (n.mission_id && !seen.has(n.mission_id)) {
          seen.add(n.mission_id);
          bands.push({ id: n.mission_id, label: n.mission_id, accent: palette[bands.length % palette.length] });
        }
      }
    }
    bands.push({ id: '__other__', label: say('portfolioCrossCutting'), accent: 'var(--mm-muted)' });
    const bandIds = new Set(bands.map((b) => b.id));
    const bandOf = (n) => {
      const mid = n.mission_id || '';
      if (bandIds.has(mid)) return mid;
      const pid = resolveParent ? resolveParent(mid) : '';
      if (pid && bandIds.has(pid)) return pid;
      return '__other__';
    };
    return { bands, bandOf };
  }

  function wireHoverPreview(svg, locked) {
    if (locked) return;
    const edgeEls = Array.from(svg.querySelectorAll('.atlas-edge'));
    const nodeEls = Array.from(svg.querySelectorAll('.atlas-node'));
    const edgesMeta = edgeEls.map((eEl) => ({
      from: eEl.getAttribute('data-edge-from'),
      to: eEl.getAttribute('data-edge-to'),
    }));
    const clearHover = () => {
      svg.classList.remove('atlas-hover-active');
      nodeEls.forEach((x) => x.classList.remove('atlas-hover-hit'));
      edgeEls.forEach((x) => x.classList.remove('atlas-hover-hit'));
    };
    nodeEls.forEach((nEl) => {
      nEl.addEventListener('mouseenter', () => {
        const nid = nEl.getAttribute('data-atlas-node');
        if (!nid) return;
        const { hitNodes, hitEdges } = computeHitChain(nid, edgesMeta);
        svg.classList.add('atlas-hover-active');
        nodeEls.forEach((x) => x.classList.toggle('atlas-hover-hit', hitNodes.has(x.getAttribute('data-atlas-node'))));
        edgeEls.forEach((x, idx) => x.classList.toggle('atlas-hover-hit', hitEdges.has(idx)));
      });
      nEl.addEventListener('mouseleave', clearHover);
    });
    edgeEls.forEach((eEl, eIdx) => {
      eEl.addEventListener('mouseenter', () => {
        const from = eEl.getAttribute('data-edge-from');
        const to = eEl.getAttribute('data-edge-to');
        const hitNodes = new Set([from, to].filter(Boolean));
        svg.classList.add('atlas-hover-active');
        nodeEls.forEach((x) => x.classList.toggle('atlas-hover-hit', hitNodes.has(x.getAttribute('data-atlas-node'))));
        edgeEls.forEach((x, idx) => x.classList.toggle('atlas-hover-hit', idx === eIdx));
      });
      eEl.addEventListener('mouseleave', clearHover);
    });
  }

  function buildMatrixEl({ lensId, lens, nodes, edges, isFocusMode, hitNodes, proofRegistry, onSpot, onOpenProof }) {
    const colIndices = Array.from(new Set(nodes.map((n) => Number(n.col) || 0))).sort((a, b) => a - b);
    const firstCol = colIndices[0] ?? 0;
    const lastCol = colIndices[colIndices.length - 1] ?? 0;
    const col0 = nodes.filter((n) => (Number(n.col) || 0) === firstCol);
    const col1 = nodes.filter((n) => (Number(n.col) || 0) === 1);
    const col2 = nodes.filter((n) => (Number(n.col) || 0) === 2);
    const colLast = nodes.filter((n) => (Number(n.col) || 0) === lastCol);

    let rowItems = col0;
    let colItems = colLast.length && lastCol !== firstCol ? colLast : col1;
    let rowLabel = (lens.columns && lens.columns[0]) || say('rows');
    let colLabel = (lens.columns && (lens.columns[colIndices.length - 1] || lens.columns[1])) || say('columns');
    if (lensId === 'strategy') {
      rowItems = col2;
      colItems = col0;
      rowLabel = say('requiredDesiredOutcomes');
      colLabel = say('missionsOngoing');
    } else if (lensId === 'rhythm') {
      rowItems = col1.concat(col2);
      colItems = col0;
      rowLabel = say('milestonesRecurringChecks');
      colLabel = say('missionsOngoing');
    } else if (lensId === 'money') {
      rowItems = col0;
      colItems = colLast.length && lastCol !== firstCol ? colLast : col2;
      rowLabel = (lens.columns && lens.columns[0]) || say('assetsEquitySources');
      colLabel = (lens.columns && lens.columns[colIndices.length - 1]) || say('targetMissions');
    } else if (lensId === 'risk') {
      rowItems = col1;
      colItems = col0;
      rowLabel = say('requiredFloorsNon');
      colLabel = say('risksSituations');
    } else if (lensId === 'people') {
      rowItems = col1;
      colItems = col2;
      rowLabel = say('contractsTerms');
      colLabel = say('missionsOngoing');
    }
    if (atlasState.flip[lensId]) {
      [rowItems, colItems] = [colItems, rowItems];
      [rowLabel, colLabel] = [colLabel, rowLabel];
    }

    const adj = {};
    edges.forEach((e) => {
      if (!adj[e.from]) adj[e.from] = [];
      if (!adj[e.to]) adj[e.to] = [];
      adj[e.from].push({ to: e.to, explicit: e.explicit });
      adj[e.to].push({ to: e.from, explicit: e.explicit });
    });
    const maxHops = Math.max(2, colIndices.length);
    const countPaths = (aId, bId) => {
      let c = 0;
      let xl = false;
      const visited = new Set([aId]);
      const dfs = (cur, depth, hasExplicit) => {
        if (depth > maxHops || c >= 99) return;
        for (const edge of adj[cur] || []) {
          const nextXl = hasExplicit || Boolean(edge.explicit);
          if (edge.to === bId) {
            c += 1;
            if (nextXl) xl = true;
          } else if (depth < maxHops && !visited.has(edge.to)) {
            visited.add(edge.to);
            dfs(edge.to, depth + 1, nextXl);
            visited.delete(edge.to);
          }
        }
      };
      dfs(aId, 1, false);
      return { count: c, explicit: xl };
    };

    const nodeColors = buildAtlasColorMap(nodes);
    const wrap = mk('div', 'atlas-matrix-wrap mm-table-scroll');
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', say('matrix', { rowLabel, colLabel }));
    const tbl = mk('table', 'atlas-matrix');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    hr.appendChild(mk('th', '', `${rowLabel} ↓ / ${colLabel} →`));
    for (const t of colItems) {
      const th = document.createElement('th');
      th.title = t.label || '';
      th.appendChild(mk('div', 'mm-mono', trunc(t.code, 12)));
      const sub = mk('div', 'mm-sub', trunc(t.label, 18));
      sub.style.fontWeight = '400';
      th.appendChild(sub);
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const src of rowItems) {
      const rowHit = isFocusMode && hitNodes.has(src.id);
      const rowDim = isFocusMode && !hitNodes.has(src.id);
      const rowTotal = colItems.reduce((acc, dst) => acc + countPaths(src.id, dst.id).count, 0);
      const tr = document.createElement('tr');
      if (rowDim) tr.className = 'atlas-row-dim';
      else if (rowHit) tr.className = 'atlas-row-hit';
      tr.style.cursor = 'pointer';
      tr.onclick = () => onSpot(src.id);

      const td0 = document.createElement('td');
      const rbox = mk('div');
      rbox.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;';
      const lbl = mk('span');
      lbl.appendChild(mk('strong', 'mm-mono', src.code || ''));
      lbl.appendChild(document.createTextNode(' ' + trunc(src.label, 34)));
      rbox.appendChild(lbl);
      const tags = mk('span');
      tags.style.cssText = 'display:inline-flex;align-items:center;gap:4px;';
      if (proofRegistry && proofRegistry[src.id]) {
        const pb = mk('span', 'mm-calc-trigger', '∑');
        pb.title = say('inspectCalculationProof');
        pb.onclick = (e) => {
          e.stopPropagation();
          if (onOpenProof) onOpenProof(src.id);
        };
        tags.appendChild(pb);
      }
      if (rowTotal === 0) tags.appendChild(mk('span', 'mm-badge warn', say('gap')));
      rbox.appendChild(tags);
      td0.appendChild(rbox);
      tr.appendChild(td0);

      for (const dst of colItems) {
        const res = countPaths(src.id, dst.id);
        const td = document.createElement('td');
        if (!res.count) {
          td.textContent = '·';
          td.style.cssText = 'color:var(--mm-muted);opacity:0.35;';
        } else {
          const bg = res.explicit ? 'var(--mm-warn-bar)' : nodeColors[src.id] || toneCol(src.tone);
          td.title = say('link', { from: src.label, to: dst.label, count: res.count });
          const dot = mk('span', 'atlas-dot', res.explicit ? '★' : String(res.count));
          dot.style.cssText = `background:color-mix(in srgb, ${bg} 20%, var(--mm-card));color:${bg};border:1px solid ${bg};`;
          td.appendChild(dot);
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    return wrap;
  }

  function computeSankeyLayout({ nodes, edges }) {
    const colIndices = Array.from(new Set(nodes.map((n) => Number(n.col) || 0))).sort((a, b) => a - b);
    const numCols = Math.max(1, colIndices.length);
    const padX = 36;
    const minColGap = 110;
    const colW = numCols <= 3 ? 270 : numCols === 4 ? 220 : 200;
    const svgW = Math.max(1120, padX * 2 + numCols * colW + Math.max(0, numCols - 1) * minColGap);
    const colSpan = numCols > 1 ? (svgW - padX * 2 - colW) / (numCols - 1) : 0;
    const colXMap = {};
    colIndices.forEach((ci, idx) => {
      colXMap[ci] = Math.round(padX + idx * colSpan);
    });

    const topY = 44;
    const gapPx = 14;
    const minBoxH = 28;
    const minBandH = 3;
    const targetFlowH = 440;

    const nodeById = {};
    nodes.forEach((n) => {
      nodeById[n.id] = n;
    });

    // Keep only edges whose endpoints exist and compute clean positive weights
    const validEdges = [];
    edges.forEach((e, idx) => {
      if (!nodeById[e.from] || !nodeById[e.to]) return;
      const rawW = Number(e.weight);
      const w = Number.isFinite(rawW) && rawW > 0 ? rawW : 1;
      validEdges.push({ edge: e, idx, from: e.from, to: e.to, w });
    });

    // Compute per-node incoming / outgoing flow sums
    const inFlow = {};
    const outFlow = {};
    nodes.forEach((n) => {
      inFlow[n.id] = 0;
      outFlow[n.id] = 0;
    });
    validEdges.forEach((ve) => {
      outFlow[ve.from] += ve.w;
      inFlow[ve.to] += ve.w;
    });
    const nodeFlow = {};
    nodes.forEach((n) => {
      const linkFlow = Math.max(inFlow[n.id], outFlow[n.id]);
      const fallback = Number(n.value);
      nodeFlow[n.id] = linkFlow > 0 ? linkFlow : Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
    });

    // Global scale: pixels per unit flow, shared across all columns and all links
    const colBuckets = colIndices.map((ci) => nodes.filter((n) => (Number(n.col) || 0) === ci));
    const maxColFlow = Math.max(1, ...colBuckets.map((b) => b.reduce((sum, n) => sum + nodeFlow[n.id], 0)));
    const pxPerUnit = targetFlowH / maxColFlow;

    // Exact band height per edge (same scale everywhere)
    validEdges.forEach((ve) => {
      ve.h = Math.max(minBandH, ve.w * pxPerUnit);
    });

    // Exact total incoming and outgoing link heights per node
    const inH = {};
    const outH = {};
    nodes.forEach((n) => {
      inH[n.id] = 0;
      outH[n.id] = 0;
    });
    validEdges.forEach((ve) => {
      outH[ve.from] += ve.h;
      inH[ve.to] += ve.h;
    });

    // Node box height equals max(inH, outH) (with minBoxH floor only for tiny/orphan nodes)
    const nodeH = {};
    nodes.forEach((n) => {
      const portH = Math.max(inH[n.id], outH[n.id]);
      nodeH[n.id] = portH > 0 ? Math.max(minBoxH, portH) : Math.max(38, Math.min(64, nodeFlow[n.id] * pxPerUnit));
    });

    // Build virtual waypoint corridors for skip-level edges (for example col 0 -> col 2 bypassing col 1)
    // so long-span ribbons never pass through intermediate-column nodes.
    const colPosMap = {};
    colIndices.forEach((ci, idx) => {
      colPosMap[ci] = idx;
    });

    const virtualItemsByCol = colIndices.map(() => []);
    const allItemH = { ...nodeH };
    const allItemFlow = { ...nodeFlow };
    const layoutInEdges = {};
    const layoutOutEdges = {};
    nodes.forEach((n) => {
      layoutInEdges[n.id] = [];
      layoutOutEdges[n.id] = [];
    });

    const inEdgesOf = {};
    const outEdgesOf = {};
    nodes.forEach((n) => {
      inEdgesOf[n.id] = [];
      outEdgesOf[n.id] = [];
    });
    validEdges.forEach((ve) => {
      outEdgesOf[ve.from].push(ve);
      inEdgesOf[ve.to].push(ve);

      const cFrom = colPosMap[Number(nodeById[ve.from].col) || 0];
      const cTo = colPosMap[Number(nodeById[ve.to].col) || 0];
      ve.waypointIds = [];
      if (cTo > cFrom + 1) {
        let prevId = ve.from;
        for (let m = cFrom + 1; m < cTo; m++) {
          const wpId = `__wp_${ve.idx}_${m}`;
          ve.waypointIds.push({ id: wpId, colIdx: m, col: colIndices[m] });
          virtualItemsByCol[m].push({ id: wpId, col: colIndices[m], isVirtual: true });
          allItemH[wpId] = ve.h;
          allItemFlow[wpId] = ve.w;
          layoutInEdges[wpId] = [{ from: prevId, w: ve.w }];
          layoutOutEdges[wpId] = [];
          layoutOutEdges[prevId].push({ to: wpId, w: ve.w });
          prevId = wpId;
        }
        layoutOutEdges[prevId].push({ to: ve.to, w: ve.w });
        layoutInEdges[ve.to].push({ from: prevId, w: ve.w });
      } else {
        layoutOutEdges[ve.from].push({ to: ve.to, w: ve.w });
        layoutInEdges[ve.to].push({ from: ve.from, w: ve.w });
      }
    });

    // Order nodes + virtual corridors in each column through weighted barycenter passes
    const orderedCols = colBuckets.map((b, cIdx) =>
      [...b, ...virtualItemsByCol[cIdx]].sort(
        (a, c) => allItemFlow[c.id] - allItemFlow[a.id] || String(a.id).localeCompare(String(c.id)),
      ),
    );
    const centerY = {};
    const placeColumns = () => {
      const colHeights = orderedCols.map(
        (b) => b.reduce((s, n) => s + allItemH[n.id], 0) + Math.max(0, b.length - 1) * gapPx,
      );
      const maxColH = Math.max(180, ...colHeights);
      orderedCols.forEach((b, cIdx) => {
        let y = topY + (maxColH - colHeights[cIdx]) / 2;
        b.forEach((n) => {
          centerY[n.id] = y + allItemH[n.id] / 2;
          y += allItemH[n.id] + gapPx;
        });
      });
      return maxColH;
    };

    placeColumns();
    for (let pass = 0; pass < 4; pass++) {
      // Forward pass
      for (let cIdx = 1; cIdx < orderedCols.length; cIdx++) {
        orderedCols[cIdx].sort((a, b) => {
          const avg = (n) => {
            const ins = layoutInEdges[n.id] || [];
            if (!ins.length) return centerY[n.id];
            let num = 0;
            let den = 0;
            ins.forEach((le) => {
              num += centerY[le.from] * le.w;
              den += le.w;
            });
            return den ? num / den : centerY[n.id];
          };
          return avg(a) - avg(b) || allItemFlow[b.id] - allItemFlow[a.id];
        });
        placeColumns();
      }
      // Backward pass
      for (let cIdx = orderedCols.length - 2; cIdx >= 0; cIdx--) {
        orderedCols[cIdx].sort((a, b) => {
          const avg = (n) => {
            const outs = layoutOutEdges[n.id] || [];
            if (!outs.length) return centerY[n.id];
            let num = 0;
            let den = 0;
            outs.forEach((le) => {
              num += centerY[le.to] * le.w;
              den += le.w;
            });
            return den ? num / den : centerY[n.id];
          };
          return avg(a) - avg(b) || allItemFlow[b.id] - allItemFlow[a.id];
        });
        placeColumns();
      }
    }

    // Final coordinates for real nodes and virtual corridors
    const maxColH = placeColumns();
    const pos = {};
    const wpPos = {};
    orderedCols.forEach((b, cIdx) => {
      const ci = colIndices[cIdx];
      const colH = b.reduce((s, n) => s + allItemH[n.id], 0) + Math.max(0, b.length - 1) * gapPx;
      let y = topY + (maxColH - colH) / 2;
      b.forEach((n) => {
        const h = allItemH[n.id];
        if (n.isVirtual) {
          wpPos[n.id] = { x: colXMap[ci], y, w: colW, h, col: ci };
        } else {
          pos[n.id] = {
            x: colXMap[ci],
            y,
            w: colW,
            h,
            col: ci,
            inH: inH[n.id],
            outH: outH[n.id],
            outCur: y + (h - outH[n.id]) / 2,
            inCur: y + (h - inH[n.id]) / 2,
          };
        }
        y += h + gapPx;
      });
    });

    // Attach resolved waypoint rectangles to each ribbon
    validEdges.forEach((ve) => {
      ve.waypoints = ve.waypointIds.map((wp) => wpPos[wp.id]).filter(Boolean);
    });

    // Assign exact non-overlapping vertical port intervals on every node, sorted by immediate next/prev hop Y
    nodes.forEach((n) => {
      const p = pos[n.id];
      if (!p) return;
      outEdgesOf[n.id].sort((a, b) => {
        const nextA = a.waypoints.length ? a.waypoints[0] : pos[a.to];
        const nextB = b.waypoints.length ? b.waypoints[0] : pos[b.to];
        const ya = nextA.y + nextA.h / 2;
        const yb = nextB.y + nextB.h / 2;
        return ya - yb || String(a.to).localeCompare(String(b.to));
      });
      outEdgesOf[n.id].forEach((ve) => {
        ve.y1Top = p.outCur;
        ve.y1Bot = p.outCur + ve.h;
        p.outCur = ve.y1Bot;
      });

      inEdgesOf[n.id].sort((a, b) => {
        const prevA = a.waypoints.length ? a.waypoints[a.waypoints.length - 1] : pos[a.from];
        const prevB = b.waypoints.length ? b.waypoints[b.waypoints.length - 1] : pos[b.from];
        const ya = prevA.y + prevA.h / 2;
        const yb = prevB.y + prevB.h / 2;
        return ya - yb || String(a.from).localeCompare(String(b.from));
      });
      inEdgesOf[n.id].forEach((ve) => {
        ve.y2Top = p.inCur;
        ve.y2Bot = p.inCur + ve.h;
        p.inCur = ve.y2Bot;
      });
    });

    const svgH = Math.ceil(topY + maxColH + 24);
    return { svgW, svgH, colIndices, colXMap, colW, pos, ribbons: validEdges };
  }

  function buildSankeySvg({ lensId, lens, nodes, edges, gapNodeIds, isFocusMode, hitNodes, hitEdges, spotId, onSpot }) {
    const { svgW, svgH, colIndices, colXMap, colW, pos, ribbons } = computeSankeyLayout({ nodes, edges });
    const svg = svgEl('svg', {
      class: 'atlas-svg atlas-sankey',
      'data-atlas-svg': lensId,
      viewBox: `0 0 ${svgW} ${svgH}`,
      role: 'img',
      'aria-label': dataName(lens.title) || lensId,
    });
    if (svgW > 1120) svg.style.minWidth = `${svgW}px`;

    (lens.columns || []).forEach((c, ci) => {
      const x = colXMap[ci] !== undefined ? colXMap[ci] : colXMap[colIndices[ci]] || 36;
      svg.appendChild(
        svgEl(
          'text',
          {
            x: x + 4,
            y: 24,
            fill: 'var(--mm-muted)',
            'font-size': 11,
            'font-weight': 700,
            'letter-spacing': '0.06em',
          },
          String(c).toUpperCase(),
        ),
      );
    });

    const nodeById = {};
    nodes.forEach((n) => {
      nodeById[n.id] = n;
    });
    const orderedIdsByCol = colIndices.map((ci) =>
      nodes
        .filter((n) => (Number(n.col) || 0) === ci && pos[n.id])
        .sort((a, b) => pos[a.id].y - pos[b.id].y)
        .map((n) => n.id),
    );
    const nodeColors = buildAtlasColorMap(nodes, orderedIdsByCol);

    ribbons.forEach((r) => {
      const e = r.edge;
      const p1 = pos[r.from];
      const p2 = pos[r.to];
      if (!p1 || !p2) return;
      const forward = p1.x <= p2.x;
      const x1 = forward ? p1.x + p1.w : p1.x;
      const x2 = forward ? p2.x : p2.x + p2.w;
      const wps = r.waypoints || [];
      let d;
      if (forward && wps.length) {
        const topSegs = [`M ${x1} ${r.y1Top.toFixed(2)}`];
        let prevX = x1;
        let prevY = r.y1Top;
        for (const wp of wps) {
          const mx = (prevX + wp.x) / 2;
          topSegs.push(`C ${mx} ${prevY.toFixed(2)}, ${mx} ${wp.y.toFixed(2)}, ${wp.x} ${wp.y.toFixed(2)}`);
          topSegs.push(`L ${wp.x + wp.w} ${wp.y.toFixed(2)}`);
          prevX = wp.x + wp.w;
          prevY = wp.y;
        }
        const mxEnd = (prevX + x2) / 2;
        topSegs.push(`C ${mxEnd} ${prevY.toFixed(2)}, ${mxEnd} ${r.y2Top.toFixed(2)}, ${x2} ${r.y2Top.toFixed(2)}`);
        topSegs.push(`L ${x2} ${r.y2Bot.toFixed(2)}`);

        let revX = x2;
        let revY = r.y2Bot;
        for (let wi = wps.length - 1; wi >= 0; wi--) {
          const wp = wps[wi];
          const wpBot = wp.y + wp.h;
          const mx = (revX + (wp.x + wp.w)) / 2;
          topSegs.push(`C ${mx} ${revY.toFixed(2)}, ${mx} ${wpBot.toFixed(2)}, ${wp.x + wp.w} ${wpBot.toFixed(2)}`);
          topSegs.push(`L ${wp.x} ${wpBot.toFixed(2)}`);
          revX = wp.x;
          revY = wpBot;
        }
        const mxStart = (revX + x1) / 2;
        topSegs.push(`C ${mxStart} ${revY.toFixed(2)}, ${mxStart} ${r.y1Bot.toFixed(2)}, ${x1} ${r.y1Bot.toFixed(2)}`);
        topSegs.push('Z');
        d = topSegs.join(' ');
      } else {
        const mx = (x1 + x2) / 2;
        d = [
          `M ${x1} ${r.y1Top.toFixed(2)}`,
          `C ${mx} ${r.y1Top.toFixed(2)}, ${mx} ${r.y2Top.toFixed(2)}, ${x2} ${r.y2Top.toFixed(2)}`,
          `L ${x2} ${r.y2Bot.toFixed(2)}`,
          `C ${mx} ${r.y2Bot.toFixed(2)}, ${mx} ${r.y1Bot.toFixed(2)}, ${x1} ${r.y1Bot.toFixed(2)}`,
          'Z',
        ].join(' ');
      }
      const isHit = !isFocusMode || hitEdges.has(r.idx);
      const fromCol = nodeColors[e.from] || toneCol(e.tone);
      const pathAttrs = {
        class: `atlas-edge ${isHit ? 'atlas-edge-hit' : 'atlas-edge-dim'}`,
        'data-edge-from': e.from,
        'data-edge-to': e.to,
        d,
        fill: fromCol,
        'fill-opacity': isHit ? (isFocusMode ? '0.68' : '0.30') : '0.24',
        stroke: e.explicit ? 'var(--mm-warn-bar)' : 'var(--mm-card)',
        'stroke-width': e.explicit ? '1.3' : '0.75',
        'stroke-opacity': e.explicit ? '0.9' : '0.75',
        'stroke-dasharray': e.explicit ? '5 3' : '',
      };
      const path = svgEl('path', pathAttrs);
      const srcLbl = (nodeById[e.from] && nodeById[e.from].label) || e.from;
      const dstLbl = (nodeById[e.to] && nodeById[e.to].label) || e.to;
      path.appendChild(
        svgEl('title', {}, `${srcLbl} → ${dstLbl}${e.label ? ' · ' + e.label : ''}${e.why ? ' — ' + e.why : ''}`),
      );
      svg.appendChild(path);
    });

    nodes.forEach((n) => {
      const p = pos[n.id];
      if (!p) return;
      const isHit = !isFocusMode || hitNodes.has(n.id);
      const isSpot = spotId === n.id;
      const accent = nodeColors[n.id] || toneCol(n.tone);
      const g = svgEl('g', {
        class: `atlas-node ${isHit ? (isSpot ? 'atlas-node-hit' : '') : 'atlas-node-dim'}`,
        'data-atlas-node': n.id,
      });
      g.appendChild(svgEl('title', {}, `${n.code || n.id} · ${n.label || ''}${n.sub ? ' — ' + n.sub : ''}`));
      g.appendChild(
        svgEl('rect', {
          class: 'atlas-box',
          x: p.x,
          y: p.y,
          width: p.w,
          height: p.h,
          rx: 4,
          fill: 'var(--mm-card)',
          stroke: accent,
          'stroke-width': isSpot ? 2.6 : 1.6,
          'stroke-dasharray': n.kind === 'ongoing' ? '6 3' : '',
        }),
      );
      g.appendChild(svgEl('rect', { x: p.x, y: p.y, width: 5, height: p.h, rx: 2, fill: accent }));

      const cy = p.y + p.h / 2;
      const gapTag = gapNodeIds.has(n.id) ? ' · ⚠️' : '';
      const maxCode = Math.max(12, Math.floor((colW - 28) / 10));
      const maxLbl = Math.max(18, Math.floor((colW - 28) / 7.6));
      const maxSub = Math.max(20, Math.floor((colW - 28) / 6.7));
      if (p.h >= 54 && n.sub) {
        g.appendChild(
          svgEl(
            'text',
            { x: p.x + 14, y: cy - 11, fill: accent, 'font-size': 10, 'font-weight': 700 },
            `${trunc(n.code, maxCode)}${gapTag}`,
          ),
        );
        g.appendChild(
          svgEl(
            'text',
            { x: p.x + 14, y: cy + 4, fill: 'var(--mm-ink)', 'font-size': 11.8, 'font-weight': 700 },
            trunc(n.label, maxLbl),
          ),
        );
        g.appendChild(
          svgEl('text', { x: p.x + 14, y: cy + 18, fill: 'var(--mm-muted)', 'font-size': 10 }, trunc(n.sub, maxSub)),
        );
      } else if (p.h >= 38) {
        g.appendChild(
          svgEl(
            'text',
            { x: p.x + 14, y: cy - 4, fill: accent, 'font-size': 10, 'font-weight': 700 },
            `${trunc(n.code, maxCode)}${gapTag}`,
          ),
        );
        g.appendChild(
          svgEl(
            'text',
            { x: p.x + 14, y: cy + 11, fill: 'var(--mm-ink)', 'font-size': 11.5, 'font-weight': 700 },
            trunc(n.label, maxLbl),
          ),
        );
      } else {
        const line = svgEl('text', { x: p.x + 12, y: cy + 4, 'font-size': 10.8, 'font-weight': 700 });
        line.appendChild(svgEl('tspan', { fill: accent }, `${trunc(n.code, 9)} `));
        line.appendChild(
          svgEl('tspan', { fill: 'var(--mm-ink)' }, `${trunc(n.label, Math.max(12, maxLbl - 8))}${gapTag}`),
        );
        g.appendChild(line);
      }
      g.onclick = () => onSpot(n.id);
      svg.appendChild(g);
    });

    wireHoverPreview(svg, isFocusMode);
    return svg;
  }

  function buildSwimlaneSvg({
    lensId,
    lens,
    derived,
    nodes,
    edges,
    gapNodeIds,
    isFocusMode,
    hitNodes,
    hitEdges,
    spotId,
    onSpot,
  }) {
    const svgW = 1120;
    const colX = [28, 412, 796];
    const colW = 296;
    const nodeH = 52;
    const gapY = 9;
    const bandPadTop = 24;
    const bandPadBot = 12;
    const bandGap = 12;
    const topY = 38;

    const { bands, bandOf } = buildMissionBands(derived, nodes);
    const parentsMap = {};
    edges.forEach((e) => {
      if (!parentsMap[e.to]) parentsMap[e.to] = [];
      parentsMap[e.to].push(e.from);
    });

    const pos = {};
    const bandRects = [];
    let curY = topY;

    bands.forEach((band) => {
      const bNodes = nodes.filter((n) => bandOf(n) === band.id);
      if (!bNodes.length) return;
      const bCols = [0, 1, 2].map((ci) => bNodes.filter((n) => n.col === ci));
      bCols[0].sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
      const rankIdx = {};
      bCols[0].forEach((n, i) => {
        rankIdx[n.id] = i;
      });
      [1, 2].forEach((ci) => {
        bCols[ci].sort((a, b) => {
          const pa = (parentsMap[a.id] || []).map((pid) => rankIdx[pid]).filter((v) => v != null);
          const pb = (parentsMap[b.id] || []).map((pid) => rankIdx[pid]).filter((v) => v != null);
          const avgA = pa.length ? pa.reduce((s, v) => s + v, 0) / pa.length : 999;
          const avgB = pb.length ? pb.reduce((s, v) => s + v, 0) / pb.length : 999;
          if (avgA !== avgB) return avgA - avgB;
          return String(a.code || '').localeCompare(String(b.code || ''));
        });
        bCols[ci].forEach((n, i) => {
          rankIdx[n.id] = i;
        });
      });

      const rowsInBand = Math.max(1, bCols[0].length, bCols[1].length, bCols[2].length);
      const innerH = rowsInBand * nodeH + Math.max(0, rowsInBand - 1) * gapY;
      const bandH = bandPadTop + innerH + bandPadBot;
      bandRects.push({ y: curY, h: bandH, band });

      bCols.forEach((colList, ci) => {
        const colH = colList.length * nodeH + Math.max(0, colList.length - 1) * gapY;
        const yOff = Math.max(0, Math.round((innerH - colH) / 2));
        colList.forEach((n, ri) => {
          pos[n.id] = {
            x: colX[ci],
            y: curY + bandPadTop + yOff + ri * (nodeH + gapY),
            w: colW,
            h: nodeH,
            col: ci,
            band: band.id,
          };
        });
      });
      curY += bandH + bandGap;
    });

    const svgH = Math.max(200, curY + 8);
    const svg = svgEl('svg', {
      class: 'atlas-svg',
      'data-atlas-svg': lensId,
      viewBox: `0 0 ${svgW} ${svgH}`,
      role: 'img',
      'aria-label': dataName(lens.title) || lensId,
    });

    (lens.columns || []).forEach((c, ci) => {
      svg.appendChild(
        svgEl(
          'text',
          {
            x: colX[ci] + 4,
            y: 22,
            fill: 'var(--mm-muted)',
            'font-size': 11,
            'font-weight': 700,
            'letter-spacing': '0.06em',
          },
          String(c).toUpperCase(),
        ),
      );
    });

    for (const br of bandRects) {
      svg.appendChild(
        svgEl('rect', {
          x: 14,
          y: br.y,
          width: svgW - 28,
          height: br.h,
          rx: 12,
          fill: `color-mix(in srgb, ${br.band.accent} 4%, var(--mm-card))`,
          stroke: `color-mix(in srgb, ${br.band.accent} 28%, var(--mm-border))`,
          'stroke-width': 1,
        }),
      );
      svg.appendChild(
        svgEl(
          'text',
          {
            x: 28,
            y: br.y + 16,
            fill: br.band.accent,
            'font-size': 10.2,
            'font-weight': 700,
            'letter-spacing': '0.05em',
          },
          String(br.band.label).toUpperCase(),
        ),
      );
    }

    const swimOrderedByCol = [0, 1, 2].map((ci) =>
      nodes
        .filter((n) => (Number(n.col) || 0) === ci && pos[n.id])
        .sort((a, b) => pos[a.id].y - pos[b.id].y)
        .map((n) => n.id),
    );
    const nodeColors = buildAtlasColorMap(nodes, swimOrderedByCol);

    edges.forEach((e, idx) => {
      const p1 = pos[e.from];
      const p2 = pos[e.to];
      if (!p1 || !p2) return;
      const x1 = p1.col <= p2.col ? p1.x + p1.w : p1.x;
      const y1 = p1.y + p1.h / 2;
      const x2 = p1.col <= p2.col ? p2.x : p2.x + p2.w;
      const y2 = p2.y + p2.h / 2;
      const mx = (x1 + x2) / 2;
      const crossBand = p1.band !== p2.band;
      const isHit = !isFocusMode || hitEdges.has(idx);
      const fromCol = nodeColors[e.from] || toneCol(e.tone);
      const sw = isFocusMode && isHit ? 2.6 : e.explicit || crossBand ? 2.1 : 1.6;
      const path = svgEl('path', {
        class: `atlas-edge ${isHit ? 'atlas-edge-hit' : 'atlas-edge-dim'}`,
        'data-edge-from': e.from,
        'data-edge-to': e.to,
        d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
        fill: 'none',
        stroke: fromCol,
        'stroke-width': sw,
        'stroke-opacity': isHit ? (isFocusMode ? '0.92' : crossBand ? '0.78' : '0.52') : '0.06',
        'stroke-dasharray': e.explicit || crossBand ? '6 4' : '',
      });
      path.appendChild(svgEl('title', {}, `${e.label || ''}${e.why ? ' — ' + e.why : ''}`));
      svg.appendChild(path);
    });

    nodes.forEach((n) => {
      const p = pos[n.id];
      if (!p) return;
      const isHit = !isFocusMode || hitNodes.has(n.id);
      const isSpot = spotId === n.id;
      const accent = nodeColors[n.id] || toneCol(n.tone);
      const g = svgEl('g', {
        class: `atlas-node ${isHit ? (isSpot ? 'atlas-node-hit' : '') : 'atlas-node-dim'}`,
        'data-atlas-node': n.id,
      });
      g.appendChild(
        svgEl('rect', {
          class: 'atlas-box',
          x: p.x,
          y: p.y,
          width: p.w,
          height: p.h,
          rx: 9,
          fill: 'var(--mm-card)',
          stroke: accent,
          'stroke-width': isSpot ? 2.8 : 1.6,
          'stroke-dasharray': n.kind === 'ongoing' ? '6 3' : '',
        }),
      );
      g.appendChild(svgEl('rect', { x: p.x, y: p.y, width: 4, height: p.h, rx: 2, fill: accent }));
      g.appendChild(
        svgEl(
          'text',
          { x: p.x + 12, y: p.y + 16, fill: accent, 'font-size': 9.8, 'font-weight': 700 },
          `${trunc(n.code, 26)}${gapNodeIds.has(n.id) ? ' · ⚠️ GAP' : ''}`,
        ),
      );
      g.appendChild(
        svgEl(
          'text',
          { x: p.x + 12, y: p.y + 32, fill: 'var(--mm-ink)', 'font-size': 11.8, 'font-weight': 700 },
          trunc(n.label, 35),
        ),
      );
      g.appendChild(
        svgEl('text', { x: p.x + 12, y: p.y + 45, fill: 'var(--mm-muted)', 'font-size': 9.8 }, trunc(n.sub, 40)),
      );
      g.onclick = () => onSpot(n.id);
      svg.appendChild(g);
    });

    wireHoverPreview(svg, isFocusMode);
    return svg;
  }

  function renderAtlasWidget({ derived, lensId, onRerender, onOpenProof, onToggleFullscreen, isWide = false }) {
    const atlas = (derived && derived.connection_atlas) || {};
    const lens = (atlas.lenses || {})[lensId];
    const card = mk('section', 'mm-card');
    card.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

    if (!lens) {
      card.appendChild(mk('h2', '', say('connectionAtlas')));
      card.appendChild(mk('p', 'mm-sub', say('connectLocalSqlcipher')));
      return card;
    }

    const mode = atlasState.mode[lensId] || 'diagram';
    const gapsOnly = Boolean(atlasState.gapsOnly[lensId]);
    const spotId = atlasState.spotlight[lensId] || null;
    const nodes = lens.nodes || [];
    const edges = lens.edges || [];
    const gaps = lens.gaps || [];
    const gapNodeIds = new Set(gaps.map((g) => g.node_id).filter(Boolean));
    const nodeById = {};
    nodes.forEach((n) => {
      nodeById[n.id] = n;
    });

    const spotActive = Boolean(spotId && nodeById[spotId]);
    let hitNodes = new Set();
    let hitEdges = new Set();
    if (spotActive) {
      const chain = computeHitChain(spotId, edges);
      hitNodes = chain.hitNodes;
      hitEdges = chain.hitEdges;
    } else if (gapsOnly && gapNodeIds.size) {
      gapNodeIds.forEach((id) => hitNodes.add(id));
      edges.forEach((e, idx) => {
        if (gapNodeIds.has(e.from) || gapNodeIds.has(e.to)) {
          hitNodes.add(e.from);
          hitNodes.add(e.to);
          hitEdges.add(idx);
        }
      });
    }
    const isFocusMode = spotActive || (gapsOnly && gapNodeIds.size > 0);
    const onSpot = (nid) => {
      if (!nid) return;
      atlasState.spotlight[lensId] = atlasState.spotlight[lensId] === nid ? null : nid;
      onRerender();
    };

    // Header + Mode Controls
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    const hLeft = mk('div');
    hLeft.appendChild(mk('h2', '', `${lens.icon || '🕸'} ${dataName(lens.title) || lensId}`));
    hLeft.appendChild(mk('div', 'mm-sub', [dataName(lens.subtitle), say('clickAnyBox')].filter(Boolean).join(' ')));
    head.appendChild(hLeft);

    const ctrls = mk('div', 'mm-icon-group');
    const bDiag = mk(
      'button',
      'mm-icon-btn' + (mode === 'diagram' ? ' active' : ''),
      lens.kind === 'sankey' ? say('sankey') : say('diagram'),
    );
    bDiag.type = 'button';
    bDiag.onclick = () => {
      atlasState.mode[lensId] = 'diagram';
      onRerender();
    };
    const bMat = mk('button', 'mm-icon-btn' + (mode === 'matrix' ? ' active' : ''), say('matrix2'));
    bMat.type = 'button';
    bMat.onclick = () => {
      atlasState.mode[lensId] = 'matrix';
      onRerender();
    };
    ctrls.append(bDiag, bMat);

    if (mode === 'matrix') {
      const bFlip = mk('button', 'mm-icon-btn' + (atlasState.flip[lensId] ? ' active' : ''), say('flipAxes'));
      bFlip.type = 'button';
      bFlip.onclick = () => {
        atlasState.flip[lensId] = !atlasState.flip[lensId];
        onRerender();
      };
      ctrls.appendChild(bFlip);
    }
    if (gaps.length) {
      const bGaps = mk('button', 'mm-icon-btn' + (gapsOnly ? ' active' : ''), say('gaps', { count: gaps.length }));
      bGaps.type = 'button';
      bGaps.onclick = () => {
        atlasState.gapsOnly[lensId] = !atlasState.gapsOnly[lensId];
        atlasState.spotlight[lensId] = null;
        onRerender();
      };
      ctrls.appendChild(bGaps);
    }
    const cnav = window.__TK_CONTAINER_NAV__;
    if (onToggleFullscreen && !cnav) {
      const bFs = mk('button', 'mm-icon-btn', isWide ? say('close') : say('fullScreen'));
      bFs.type = 'button';
      bFs.onclick = onToggleFullscreen;
      ctrls.appendChild(bFs);
    }
    head.appendChild(ctrls);
    card.appendChild(head);

    // Diagnostic Gap Chips
    if (gaps.length) {
      const gapBar = mk('div', 'mm-icon-group');
      gapBar.appendChild(mk('span', 'mm-micro', say('diagnosticGaps')));
      for (const g of gaps) {
        const chip = mk('button', 'atlas-gap-chip');
        chip.type = 'button';
        chip.title = g.detail || dataName(g.label) || '';
        chip.appendChild(mk('span', '', g.severity === 'risk' ? '🔴' : g.severity === 'warn' ? '🟡' : 'ℹ️'));
        chip.appendChild(mk('span', '', dataName(g.label) || say('gap')));
        chip.onclick = () => {
          if (g.node_id) onSpot(g.node_id);
        };
        gapBar.appendChild(chip);
      }
      card.appendChild(gapBar);
    }

    // Main Visual (Matrix / Sankey / Swimlane)
    const visWrap = mk('div');
    visWrap.style.overflowX = 'auto';
    const proofRegistry = (derived && derived.proof_registry) || {};
    if (mode === 'matrix') {
      visWrap.appendChild(
        buildMatrixEl({ lensId, lens, nodes, edges, isFocusMode, hitNodes, proofRegistry, onSpot, onOpenProof }),
      );
    } else if (lens.kind === 'sankey') {
      visWrap.appendChild(
        buildSankeySvg({ lensId, lens, nodes, edges, gapNodeIds, isFocusMode, hitNodes, hitEdges, spotId, onSpot }),
      );
    } else {
      visWrap.appendChild(
        buildSwimlaneSvg({
          lensId,
          lens,
          derived,
          nodes,
          edges,
          gapNodeIds,
          isFocusMode,
          hitNodes,
          hitEdges,
          spotId,
          onSpot,
        }),
      );
    }
    if (cnav && typeof cnav.attachContainerNav === 'function') {
      const atlasLegend = [
        { kind: 'dot', color: 'var(--tk-brand)', label: mode === 'matrix' ? say('matrixCell') : say('flowNode') },
        { kind: 'line', color: 'var(--tk-sys)', label: say('connectedLink') },
      ];
      if (gaps.length) {
        atlasLegend.push({ kind: 'dot', color: '#e11d48', label: say('diagnosticGaps2', { count: gaps.length }) });
      }
      cnav.attachContainerNav(visWrap, {
        label: dataName(lens.title) || say('connectionAtlas2'),
        contentEl: visWrap.firstChild,
        isFullscreen: isWide,
        ...(onToggleFullscreen ? { onToggleFullscreen } : {}),
        legend: atlasLegend,
        hints: [say('clickAnyNode'), say('useMatrixDiagram'), say('ctrlScrollZoom'), say('fullScreenEsc')],
      });
    }
    card.appendChild(visWrap);

    // Spotlight Inspector Strip
    if (spotActive) {
      const sn = nodeById[spotId];
      const inEdges = edges.filter((e) => e.to === spotId);
      const outEdges = edges.filter((e) => e.from === spotId);
      const ins = mk('div', 'atlas-inspector');
      const top = mk('div', 'mm-section-head');
      top.style.marginBottom = '0';
      const tL = mk('div', 'mm-icon-group');
      tL.appendChild(mk('span', 'mm-badge brand mm-mono', sn.code || sn.id));
      tL.appendChild(mk('strong', '', sn.label || sn.id));
      if (sn.sub) tL.appendChild(mk('span', 'mm-sub', sn.sub));
      top.appendChild(tL);

      const tR = mk('div', 'mm-icon-group');
      if (proofRegistry[spotId] && onOpenProof) {
        const pb = mk('button', 'mm-icon-btn active', say('howSMade'));
        pb.type = 'button';
        pb.onclick = () => onOpenProof(spotId);
        tR.appendChild(pb);
      }
      const clr = mk('button', 'mm-icon-btn', say('clearSpotlight'));
      clr.type = 'button';
      clr.onclick = () => {
        atlasState.spotlight[lensId] = null;
        onRerender();
      };
      tR.appendChild(clr);
      top.appendChild(tR);
      ins.appendChild(top);

      const grid = mk('div', 'atlas-inspector-grid');
      const buildEdgeList = (heading, list, key) => {
        const col = mk('div');
        col.appendChild(mk('strong', '', `${heading} (${list.length}):`));
        if (!list.length) {
          col.appendChild(mk('div', 'mm-sub', say('noneBoundaryColumn')));
        } else {
          for (const e of list) {
            const target = nodeById[e[key]] || {};
            const row = mk('div', 'mm-sub');
            row.style.marginTop = '3px';
            row.appendChild(document.createTextNode('• '));
            row.appendChild(mk('strong', 'mm-mono', target.code || e[key]));
            row.appendChild(document.createTextNode(` ${target.label || ''}`));
            if (e.explicit) {
              row.appendChild(document.createTextNode(' '));
              row.appendChild(mk('span', 'mm-badge warn', say('crossLink')));
            }
            if (e.why) row.appendChild(document.createTextNode(` — ${e.why}`));
            col.appendChild(row);
          }
        }
        return col;
      };
      grid.appendChild(buildEdgeList(say('upstream'), inEdges, 'from'));
      grid.appendChild(buildEdgeList(say('downstream'), outEdges, 'to'));
      ins.appendChild(grid);
      card.appendChild(ins);
    }

    // Footer
    const foot = mk('div', 'mm-section-head');
    foot.style.marginBottom = '0';
    foot.appendChild(
      mk(
        'span',
        'mm-sub',
        lens.explicit_links_count
          ? say('nodesEdgesCross', { nodes: nodes.length, edges: edges.length, count: lens.explicit_links_count })
          : say('nodesEdges', { nodes: nodes.length, edges: edges.length }),
      ),
    );
    foot.appendChild(mk('span', 'mm-sub', say('sameMissionCross')));
    card.appendChild(foot);
    return card;
  }

  function openFullscreenAtlas(opts) {
    let dlg = document.getElementById('atlasFsDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'atlasFsDialog';
      dlg.className = 'tl-fs-dialog';
      document.body.appendChild(dlg);
      dlg.addEventListener('close', () => {
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      });
    }
    const renderInside = () => {
      dlg.textContent = '';
      dlg.appendChild(
        renderAtlasWidget({
          ...opts,
          isWide: true,
          onRerender: renderInside,
          onToggleFullscreen: () => dlg.close(),
        }),
      );
    };
    renderInside();
    if (!dlg.open) dlg.showModal();
  }

  function renderConnectionAtlasSection(opts) {
    const onRerender = () => {
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    return renderAtlasWidget({
      ...opts,
      isWide: false,
      onRerender,
      onToggleFullscreen: () => openFullscreenAtlas(opts),
    });
  }

  window.__TK_ATLAS__ = {
    renderConnectionAtlasSection,
    computeHitChain,
    computeSankeyLayout,
    buildAtlasColorMap,
  };
})();
