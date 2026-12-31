// Pass 1 (1:1 Port): Adaptive 2-Tier Program Schedule Timeline and Rollup Table.
// Faithful DOM-safe (zero innerHTML) port of Mission Map's Plan Timeline.
// Supports 5-granularity adaptive scales, dual Baseline/Tracking bars, and Full Screen.
// Includes inline live blockers drawer, floating hover card, and wheel/swipe zoom.
// Zero hardcoded personal data: driven from snap.derived or raw schedule records.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmPlanTimeline', {
    monthsWeeks: 'Months · Weeks',
    yearsMonths: 'Years · Months',
    yearsQuarters: 'Years · Quarters',
    yearsHalfYears: 'Years · Half-Years',
    years: 'Years',
    clickFocusMonth: '{monthName} {yr} — click to focus this month',
    clickZoomInto: '{y} ({rangeText}) — click to zoom into {y}',
    week: 'Week {week} · {monthName} {yr}',
    clickZoomAround: '{monthName} {yr} — click to zoom around {monthName}',
    qClickZoom: 'Q{qNum} {yr} ({rangeText}) — click to zoom into Q{qNum} {yr}',
    hClickZoom: 'H{hNum} {yr} ({rangeText}) — click to zoom into H{hNum} {yr}',
    timelineScale: 'Timeline scale: {scaleLabel}',
    track: 'On track',
    unassigned: 'Unassigned',
    issue: 'Issue: {title}',
    risk: 'Risk: {title}',
    openDorItems: { one: '{count} open DoR item', other: '{count} open DoR items' },
    cashCrunch: '🔥 Cash Crunch {month} ({amount})',
    programScheduleMilestones: '📅 Program Schedule & Milestones ({horizonLabel})',
    baselineVsCurrent: 'Baseline vs. Current Tracking',
    liveSqlcipherDerived: 'Live SQLCipher + Derived Engine',
    localStore: 'Local Store',
    milestones: 'Milestones',
    firmedDates: '◆ Firmed Dates',
    timeframeRanges: '░ Timeframe Ranges',
    slippedRebaselined: 'Slipped / Rebaselined',
    filterTimeline: 'Filter timeline by {label}',
    timeline: 'Timeline ({windowLabel})',
    m: '{months}m · {scale}',
    panEarlier: 'Pan earlier',
    zoomOutWider: 'Zoom out (wider window)',
    zoomFinerTime: 'Zoom in (finer time periods)',
    panLater: 'Pan later',
    today: 'Today',
    todayPin: 'TODAY',
    centreTimelineAround: 'Centre timeline around TODAY ({month})',
    planTimeline: 'Plan Timeline',
    baseline: 'Baseline',
    tracking: 'Tracking',
    slipped: 'Slipped',
    firmedPin: 'Firmed Pin',
    clickYearQuarter: 'Click Year/Quarter header to zoom',
    clickAnyTask: 'Click any task row for live blockers',
    ctrlScrollZoom: '⌘/Ctrl + scroll to zoom',
    fitResetsFull: 'Fit / % resets full horizon',
    fullScreenEsc: '⤢ Full screen · Esc to exit',
    fit: 'Fit',
    fitFullHorizon: 'Fit full horizon ({horizonLabel})',
    close: '✕ Close',
    fullScreen: '⤢ Full Screen',
    toggleFullScreen: 'Toggle Full Screen Timeline',
    baselineTrackingSlipped: '━━ Baseline   ━━ Tracking   ━━ Slipped   ◆ Firmed Pin   │ TODAY',
    clickAnyYear: 'Click any Year/Quarter header to zoom · Click any task row for live blockers · ⌘+scroll to zoom',
    milestone: 'Milestone',
    variance: 'Variance',
    noMilestonesMatch: 'No milestones match this filter.',
    earlier: '← Earlier ({month})',
    later: 'Later ({month}) →',
    baseTrack: 'Base: {from} → {to} · Track: {track}',
    ownerProgress: 'Owner: {owner} · Progress: {percent}%',
    clickRowExpand: 'Click row to expand live blockers & actions',
    baselineTrackingOwner: 'Baseline: {from} → {to} · Tracking: {track} · Owner: {owner}',
    noOpenIssues: 'No open Issues, Risks, or Cash Crunch linked',
    zoomTask: '🔍 Zoom to Task',
    editDrawer: '✎ Edit in Drawer →',
    mission: 'Mission',
    trackingFirmDate: 'Tracking / Firm Date',
    progress: 'Progress',
    collapse: 'Collapse milestone {title}',
    expand: 'Expand milestone {title}',
    type: 'Type: {type}',
    ownedBy: 'Owner: {owner}',
    firmedGate: '◆ Firmed Gate',
    timeframeRange: '░ Timeframe Range',
    editMilestone: '✎ Edit Milestone →',
    scheduleMilestonesRollup: 'Schedule milestones rollup',
    recurringCadenceCeremonies: '🔁 Recurring Cadence & Ceremonies ({count})',
    code: 'Code',
    title: 'Title',
    cadence: 'Cadence',
    owner: 'Owner',
    why: 'Why',
    inspectRecurringItem: 'Inspect recurring item {title}',
    recurringCadenceCeremonies2: 'Recurring cadence and ceremonies',
  });
  const { choiceName } = window.__TK_WORDS__.names;

  const monthName = (index) => window.__TK_REGION__.region().months('short')[index % 12];

  const tlState = {
    viewStart: null,
    viewEnd: null,
    expandedId: null,
    rollupExpandedId: null,
    kindFilter: 'all', // 'all' | 'firm' | 'range' | 'slipped'
    fullscreen: false,
  };

  const makeAct = (node, label, fn) =>
    window.__TK_A11Y__ && typeof window.__TK_A11Y__.makeActivatable === 'function'
      ? window.__TK_A11Y__.makeActivatable(node, label, fn)
      : (node.onclick = fn);

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function ymToIdx(ym) {
    const parts = String(ym || '2026-10')
      .split('-')
      .map(Number);
    return (parts[0] || 2026) * 12 + ((parts[1] || 1) - 1);
  }
  function idxToYm(idx) {
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    return `${y}-${String(m).padStart(2, '0')}`;
  }
  function fmtYmShort(ym) {
    const parts = String(ym || '')
      .split('-')
      .map(Number);
    if (!parts[0] || !parts[1]) return String(ym || '');
    return `${monthName(parts[1] - 1)} ${parts[0]}`;
  }
  function fmtFirmShort(d) {
    const parts = String(d || '')
      .split('-')
      .map(Number);
    if (parts.length >= 3 && parts[0] && parts[1] && parts[2]) {
      return `${parts[2]} ${monthName(parts[1] - 1)}`;
    }
    return fmtYmShort(d);
  }
  function dateToFloatIdx(d) {
    const parts = String(d || '')
      .split('-')
      .map(Number);
    if (!parts[0] || !parts[1]) return null;
    const base = parts[0] * 12 + (parts[1] - 1);
    if (parts.length >= 3 && parts[2]) {
      return base + Math.max(0, Math.min(0.96, (parts[2] - 1) / 30));
    }
    return base + 0.5;
  }
  function pctInRange(idx, sIdx, span) {
    return ((idx - sIdx) / span) * 100;
  }
  function fmtCurrencyShort(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return String(val || '');
    const sign = n < 0 ? '-' : '';
    const a = Math.abs(n);
    if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `${sign}${(a / 1e3).toFixed(1)}k`;
    return `${sign}${Math.round(a)}`;
  }

  function statusColor(status) {
    const s = String(status || '');
    if (s === 'Slipped') return 'var(--mm-risk-bar)';
    if (s === 'Rebaselined') return 'var(--mm-warn-bar)';
    if (s === 'Ahead' || s === 'Done' || s === 'Completed') return 'var(--mm-ok)';
    return 'var(--mm-brand)';
  }
  function statusBadgeCls(status) {
    const s = String(status || '').toLowerCase();
    if (s.includes('slip') || s.includes('block') || s.includes('risk')) return 'risk';
    if (s.includes('rebaselin') || s.includes('warn') || s.includes('watch')) return 'warn';
    if (s.includes('ahead') || s.includes('on track') || s.includes('done') || s.includes('ok')) return 'ok';
    return 'brand';
  }

  function ensureHoverCard() {
    let card = document.getElementById('tlHoverCard');
    if (!card) {
      card = mk('div', 'tl-hover-card');
      card.id = 'tlHoverCard';
      card.hidden = true;
      document.body.appendChild(card);
    }
    return card;
  }
  function hideHoverCard() {
    const card = document.getElementById('tlHoverCard');
    if (card) card.hidden = true;
  }
  function positionHoverCard(card, ev) {
    const pad = 10;
    const rect = card.getBoundingClientRect();
    const w = rect.width || 300;
    const h = rect.height || 110;
    let x = ev.clientX + 14;
    let y = ev.clientY + 14;
    if (x + w + pad > window.innerWidth) x = Math.max(pad, ev.clientX - w - 14);
    if (y + h + pad > window.innerHeight) y = Math.max(pad, ev.clientY - h - 14);
    card.style.left = `${Math.round(x)}px`;
    card.style.top = `${Math.round(y)}px`;
  }

  function buildTimelineScale(sIdx, eIdx, fullStartIdx, fullEndIdx, isWide) {
    const span = Math.max(1, eIdx - sIdx + 1);
    const granularity =
      span <= 4 || (isWide && span <= 6)
        ? 'week'
        : span <= 12 || (isWide && span <= 30)
          ? 'month'
          : span <= 36 || (isWide && span <= 60)
            ? 'quarter'
            : span <= 72 || (isWide && span <= 120)
              ? 'half'
              : 'year';
    const scaleLabel =
      granularity === 'week'
        ? say('monthsWeeks')
        : granularity === 'month'
          ? say('yearsMonths')
          : granularity === 'quarter'
            ? say('yearsQuarters')
            : granularity === 'half'
              ? say('yearsHalfYears')
              : say('years');

    const majorSegs = [];
    if (granularity === 'week') {
      for (let m = sIdx; m <= eIdx; m += 1) {
        const yr = Math.floor(m / 12);
        const mo = m % 12;
        majorSegs.push({
          sIdx: m,
          eIdx: m,
          leftPct: ((m - sIdx) / span) * 100,
          widthPct: (1 / span) * 100,
          label: `${monthName(mo)} ${yr}`,
          title: say('clickFocusMonth', { monthName: monthName(mo), yr: String(yr) }),
          bandAlt: (m - sIdx) % 2 === 1,
          isYearEdge: mo === 0 && m > sIdx,
        });
      }
    } else {
      const startYr = Math.floor(sIdx / 12);
      const endYr = Math.floor(eIdx / 12);
      for (let y = startYr; y <= endYr; y += 1) {
        const segS = Math.max(sIdx, y * 12);
        const segE = Math.min(eIdx, y * 12 + 11);
        const months = segE - segS + 1;
        const widthPct = (months / span) * 100;
        const leftPct = ((segS - sIdx) / span) * 100;
        const label = months >= 2 || widthPct >= 6 ? String(y) : `'${String(y).slice(2)}`;
        const rangeText = `${monthName(segS)}–${monthName(segE)} ${y}`;
        majorSegs.push({
          sIdx: segS,
          eIdx: segE,
          leftPct,
          widthPct,
          label,
          title: say('clickZoomInto', { y: String(y), rangeText }),
          bandAlt: (y - startYr) % 2 === 1,
          isYearEdge: segS > sIdx,
        });
      }
    }

    const minorSegs = [];
    if (granularity === 'week') {
      for (let m = sIdx; m <= eIdx; m += 1) {
        const yr = Math.floor(m / 12);
        const mo = m % 12;
        const mLeft = ((m - sIdx) / span) * 100;
        const mW = (1 / span) * 100;
        for (let w = 0; w < 4; w += 1) {
          minorSegs.push({
            sIdx: m,
            eIdx: m,
            leftPct: mLeft + (w * mW) / 4,
            widthPct: mW / 4,
            label: `W${w + 1}`,
            title: say('week', { week: w + 1, monthName: monthName(mo), yr: String(yr) }),
            isYearEdge: w === 0 && m > sIdx,
            bandAlt: (m - sIdx) % 2 === 1,
          });
        }
      }
    } else if (granularity === 'month') {
      for (let m = sIdx; m <= eIdx; m += 1) {
        const yr = Math.floor(m / 12);
        const mo = m % 12;
        minorSegs.push({
          sIdx: Math.max(fullStartIdx, m - 1),
          eIdx: Math.min(fullEndIdx, m + 1),
          leftPct: ((m - sIdx) / span) * 100,
          widthPct: (1 / span) * 100,
          label: monthName(mo),
          title: say('clickZoomAround', { monthName: monthName(mo), yr: String(yr) }),
          isYearEdge: mo === 0 && m > sIdx,
          bandAlt: Math.floor(mo / 3) % 2 === 1,
        });
      }
    } else if (granularity === 'quarter') {
      const startQ = Math.floor(sIdx / 3);
      const endQ = Math.floor(eIdx / 3);
      for (let q = startQ; q <= endQ; q += 1) {
        const qS = Math.max(sIdx, q * 3);
        const qE = Math.min(eIdx, q * 3 + 2);
        const months = qE - qS + 1;
        const leftPct = ((qS - sIdx) / span) * 100;
        const widthPct = (months / span) * 100;
        const qNum = (q % 4) + 1;
        const yr = Math.floor(q / 4);
        const label = months === 1 && widthPct < 4.5 ? monthName(qS) : `Q${qNum}`;
        const rangeText = qS === qE ? `${monthName(qS)} ${yr}` : `${monthName(qS)}–${monthName(qE)} ${yr}`;
        minorSegs.push({
          sIdx: qS,
          eIdx: qE,
          leftPct,
          widthPct,
          label,
          title: say('qClickZoom', { qNum, yr: String(yr), rangeText }),
          isYearEdge: qS % 12 === 0 && qS > sIdx,
          bandAlt: (q - startQ) % 2 === 1,
        });
      }
    } else if (granularity === 'half') {
      const startH = Math.floor(sIdx / 6);
      const endH = Math.floor(eIdx / 6);
      for (let h = startH; h <= endH; h += 1) {
        const hS = Math.max(sIdx, h * 6);
        const hE = Math.min(eIdx, h * 6 + 5);
        const months = hE - hS + 1;
        const leftPct = ((hS - sIdx) / span) * 100;
        const widthPct = (months / span) * 100;
        const hNum = (h % 2) + 1;
        const yr = Math.floor(h / 2);
        const rangeText = `${monthName(hS)}–${monthName(hE)} ${yr}`;
        minorSegs.push({
          sIdx: hS,
          eIdx: hE,
          leftPct,
          widthPct,
          label: `H${hNum}`,
          title: say('hClickZoom', { hNum, yr: String(yr), rangeText }),
          isYearEdge: hS % 12 === 0 && hS > sIdx,
          bandAlt: (h - startH) % 2 === 1,
        });
      }
    }

    const gridSegs = minorSegs.length ? minorSegs : majorSegs;
    return { granularity, scaleLabel, majorSegs, minorSegs, gridSegs };
  }

  function appendGridSegs(parent, scale) {
    for (const seg of scale.gridSegs) {
      const cls = 'tl-grid-seg' + (seg.isYearEdge ? ' tl-year-edge' : '') + (seg.bandAlt ? ' tl-band-alt' : '');
      const d = mk('div', cls);
      d.style.left = `${seg.leftPct.toFixed(4)}%`;
      d.style.width = `${seg.widthPct.toFixed(4)}%`;
      parent.appendChild(d);
    }
  }

  function buildAxisTrack(scale, todayPctVal, showToday, todayYm, clickable, onRangeSelect) {
    const track = mk('div', 'tl-axis-track');
    track.dataset.tlScale = scale.granularity;
    track.setAttribute('aria-label', say('timelineScale', { scaleLabel: scale.scaleLabel }));

    const major = mk('div', 'tl-tier-major');
    for (const seg of scale.majorSegs) {
      const d = mk('div', 'tl-seg tl-seg-major' + (clickable ? ' tl-seg-clickable' : ''), seg.label);
      d.style.left = `${seg.leftPct.toFixed(4)}%`;
      d.style.width = `${seg.widthPct.toFixed(4)}%`;
      d.title = seg.title;
      if (clickable && onRangeSelect) {
        d.setAttribute('role', 'button');
        d.tabIndex = 0;
        const act = (e) => {
          e.stopPropagation();
          onRangeSelect(seg.sIdx, seg.eIdx);
        };
        d.onclick = act;
        d.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            act(e);
          }
        };
      }
      major.appendChild(d);
    }
    if (showToday) {
      const pin = mk('div', 'tl-today-pin', say('todayPin'));
      pin.style.left = `clamp(24px, ${todayPctVal.toFixed(2)}%, calc(100% - 24px))`;
      pin.title = `TODAY (${fmtYmShort(todayYm)})`;
      major.appendChild(pin);
    }
    track.appendChild(major);

    if (scale.minorSegs.length) {
      const minor = mk('div', 'tl-tier-minor');
      for (const seg of scale.minorSegs) {
        const cls =
          'tl-seg tl-seg-minor' +
          (seg.isYearEdge ? ' tl-year-edge' : '') +
          (seg.bandAlt ? ' tl-band-alt' : '') +
          (clickable ? ' tl-seg-clickable' : '');
        const d = mk('div', cls, seg.label);
        d.style.left = `${seg.leftPct.toFixed(4)}%`;
        d.style.width = `${seg.widthPct.toFixed(4)}%`;
        d.title = seg.title;
        if (clickable && onRangeSelect) {
          d.setAttribute('role', 'button');
          d.tabIndex = 0;
          const act = (e) => {
            e.stopPropagation();
            onRangeSelect(seg.sIdx, seg.eIdx);
          };
          d.onclick = act;
          d.onkeydown = (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              act(e);
            }
          };
        }
        minor.appendChild(d);
      }
      track.appendChild(minor);
    }

    if (showToday) {
      const ln = mk('div', 'tl-today-line');
      ln.style.left = `${todayPctVal.toFixed(2)}%`;
      track.appendChild(ln);
    }
    return track;
  }

  function buildProgressBar(ms) {
    const pct = Math.max(0, Math.min(100, Number(ms.progress_pct || 0)));
    const wrap = mk('div', 'tl-prog-wrap');
    const tr = mk('div', 'tl-prog-track');
    const fl = mk('div', 'tl-prog-fill');
    fl.style.width = `${pct}%`;
    fl.style.background = statusColor(ms.status);
    tr.appendChild(fl);
    wrap.appendChild(tr);
    wrap.appendChild(mk('span', 'mm-mono', `${pct}%`));
    return wrap;
  }

  function normalizeMilestones(derived, rawSchedule) {
    if (
      derived &&
      derived.schedule &&
      Array.isArray(derived.schedule.milestones) &&
      derived.schedule.milestones.length
    ) {
      return {
        horizonStart: derived.schedule.horizon_start || '2026-10',
        horizonEnd: derived.schedule.horizon_end || '2028-12',
        milestones: derived.schedule.milestones,
        fromDerived: true,
      };
    }
    const list = Array.isArray(rawSchedule) ? rawSchedule : [];
    const mapped = list.map((m) => {
      const start = String(
        m.forecast_start || m.baseline_start || m.start || m.start_date || m.date || '2026-10',
      ).slice(0, 7);
      const end = String(m.forecast_end || m.baseline_end || m.end || m.end_date || m.target_date || start).slice(0, 7);
      return {
        id: m.id,
        title: m.title || m.name || m.id,
        mission_id: m.mission_id || m.outcome_id || '',
        kind: m.kind || (m.firm_date || m.firmed ? 'firm' : 'range'),
        baseline_start: String(m.baseline_start || start).slice(0, 7),
        baseline_end: String(m.baseline_end || end).slice(0, 7),
        forecast_start: start,
        forecast_end: end,
        firm_date: m.firm_date || (m.firmed ? m.target_date : null) || null,
        // eslint-disable-next-line thoughtknot/words-in-a-list -- compared for its colour. What is shown is variance_label
        status: m.status || 'On track',
        variance_label: m.variance_label || m.status || say('track'),
        progress_pct: Number(m.progress_pct || m.progress || 0),
        owner: m.owner || say('unassigned'),
        note: m.note || m.summary || '',
        _raw: m,
      };
    });
    const yms = mapped
      .flatMap((m) => [m.baseline_start, m.baseline_end, m.forecast_start, m.forecast_end])
      .filter(Boolean)
      .sort();
    return {
      horizonStart: yms[0] || '2026-10',
      horizonEnd: yms[yms.length - 1] || '2028-12',
      milestones: mapped,
      fromDerived: false,
    };
  }

  function renderTimelineWidget({
    derived,
    rawSchedule,
    outcomes = [],
    onSelect,
    onRerender,
    isWide = false,
    onToggleFullscreen,
  }) {
    hideHoverCard();
    const { horizonStart, horizonEnd, milestones: allRawMs, fromDerived } = normalizeMilestones(derived, rawSchedule);
    const derivedOutcomes =
      derived && Array.isArray(derived.strategic_outcomes) && derived.strategic_outcomes.length
        ? derived.strategic_outcomes
        : outcomes;
    const mCode = (id) => {
      const o = derivedOutcomes.find((x) => x.id === id);
      return o ? o.code || o.id : id || '—';
    };

    const allMs = allRawMs.filter((ms) => {
      if (tlState.kindFilter === 'firm') return ms.kind === 'firm';
      if (tlState.kindFilter === 'range') return ms.kind !== 'firm';
      if (tlState.kindFilter === 'slipped') {
        const s = String(ms.status || '').toLowerCase();
        return s.includes('slip') || s.includes('rebaselin');
      }
      return true;
    });

    const fullStartIdx = ymToIdx(horizonStart);
    const fullEndIdx = Math.max(fullStartIdx + 1, ymToIdx(horizonEnd));
    const fullSpan = Math.max(1, fullEndIdx - fullStartIdx + 1);
    const viewStart =
      tlState.viewStart != null ? Math.max(fullStartIdx, Math.min(fullEndIdx, tlState.viewStart)) : fullStartIdx;
    const viewEnd = tlState.viewEnd != null ? Math.max(viewStart, Math.min(fullEndIdx, tlState.viewEnd)) : fullEndIdx;
    const viewSpan = Math.max(1, viewEnd - viewStart + 1);
    const isZoomed = viewStart > fullStartIdx || viewEnd < fullEndIdx;

    const horizonLabel = `${fmtYmShort(horizonStart)} → ${fmtYmShort(horizonEnd)}`;
    const windowLabel = `${fmtYmShort(idxToYm(viewStart))} → ${fmtYmShort(idxToYm(viewEnd))}`;
    const todayYm =
      (derived && derived.spend_plan && derived.spend_plan.today_month) || new Date().toISOString().slice(0, 7);
    const todayIdx = ymToIdx(todayYm);
    const viewTodayRaw = pctInRange(todayIdx + 0.5, viewStart, viewSpan);
    const viewTodayVisible = viewTodayRaw >= 0 && viewTodayRaw <= 100;
    const fullTodayPct = Math.max(0, Math.min(100, pctInRange(todayIdx + 0.5, fullStartIdx, fullSpan)));

    const applyWindow = (s, e) => {
      const span = Math.max(2, Math.min(fullSpan, e - s + 1));
      let ns = Math.max(fullStartIdx, Math.min(fullEndIdx - span + 1, s));
      let ne = Math.min(fullEndIdx, ns + span - 1);
      ns = Math.max(fullStartIdx, ne - span + 1);
      if (ns <= fullStartIdx && ne >= fullEndIdx) {
        tlState.viewStart = null;
        tlState.viewEnd = null;
      } else {
        tlState.viewStart = ns;
        tlState.viewEnd = ne;
      }
      hideHoverCard();
      onRerender();
    };
    const stepZoom = (dir) => {
      const stops = [fullSpan, 18, 12, 6, 3, 2]
        .filter((v, i, arr) => v <= fullSpan && arr.indexOf(v) === i)
        .sort((a, b) => b - a);
      const center = (viewStart + viewEnd) / 2;
      if (dir === 'in') {
        const nextSpan = stops.find((v) => v < viewSpan) || Math.max(2, Math.floor(viewSpan / 2));
        if (nextSpan >= viewSpan) return;
        const half = (nextSpan - 1) / 2;
        applyWindow(Math.round(center - half), Math.round(center + half));
      } else {
        const nextSpan = [...stops].reverse().find((v) => v > viewSpan) || fullSpan;
        if (nextSpan >= fullSpan) {
          tlState.viewStart = null;
          tlState.viewEnd = null;
          hideHoverCard();
          onRerender();
          return;
        }
        const half = (nextSpan - 1) / 2;
        applyWindow(Math.round(center - half), Math.round(center + half));
      }
    };
    const panBy = (delta) => {
      if (!delta) return;
      const maxShift = delta < 0 ? -(viewStart - fullStartIdx) : fullEndIdx - viewEnd;
      const shift = delta < 0 ? Math.max(delta, maxShift) : Math.min(delta, maxShift);
      if (!shift) return;
      applyWindow(viewStart + shift, viewEnd + shift);
    };

    const mainScale = buildTimelineScale(viewStart, viewEnd, fullStartIdx, fullEndIdx, isWide);
    const compactScale = buildTimelineScale(fullStartIdx, fullEndIdx, fullStartIdx, fullEndIdx, false);

    // Cross-linked live blockers from derived state
    const mCashRows =
      (derived &&
        derived.spend_plan &&
        derived.spend_plan.monthly_by_scenario &&
        (derived.spend_plan.monthly_by_scenario.base || Object.values(derived.spend_plan.monthly_by_scenario)[0])) ||
      [];
    const derivedIssues = (derived && derived.lenses && derived.lenses.issues) || [];
    const derivedRisks = (derived && derived.lenses && derived.lenses.risks) || [];
    const getMilestoneBlockers = (ms) => {
      const blockers = [];
      const o = derivedOutcomes.find((x) => x.id === ms.mission_id);
      derivedIssues
        .filter((i) => i.mission_id === ms.mission_id && String(i.status || '').toLowerCase() !== 'resolved')
        .slice(0, 2)
        .forEach((i) => blockers.push({ tone: 'risk', label: say('issue', { title: i.title }) }));
      derivedRisks
        .filter((r) => r.mission_id === ms.mission_id && r.status !== 'Mitigated')
        .slice(0, 2)
        .forEach((r) => blockers.push({ tone: 'warn', label: say('risk', { title: r.title }) }));
      const openDor = o && Array.isArray(o.dor) ? o.dor.filter((x) => !x.done) : [];
      if (openDor.length) {
        blockers.push({ tone: 'brand', label: say('openDorItems', { count: openDor.length }) });
      }
      const crunchHits = mCashRows.filter(
        (r) => r.crunch && r.month >= ms.forecast_start && r.month <= ms.forecast_end,
      );
      if (crunchHits.length) {
        const minC = crunchHits.reduce((a, b) => (a.closing_cash < b.closing_cash ? a : b));
        blockers.push({
          tone: 'risk',
          label: say('cashCrunch', { month: minC.month, amount: fmtCurrencyShort(minC.closing_cash) }),
        });
      }
      return blockers;
    };

    const renderBarSpan = (sYm, eYm) => {
      const sI = ymToIdx(sYm);
      const eI = ymToIdx(eYm);
      if (eI < viewStart || sI > viewEnd) return null;
      const rawL = pctInRange(sI, viewStart, viewSpan);
      const rawR = pctInRange(eI + 1, viewStart, viewSpan);
      const cL = Math.max(0, rawL);
      const cR = Math.min(100, rawR);
      const w = Math.max(2.2, cR - cL);
      return { left: cL, width: Math.min(100 - cL, w) };
    };

    const card = mk('section', 'mm-card');
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.gap = '12px';

    // Header
    const head = mk('div', 'mm-section-head');
    head.style.marginBottom = '0';
    const hLeft = mk('div');
    hLeft.appendChild(mk('h2', '', say('programScheduleMilestones', { horizonLabel })));
    hLeft.appendChild(
      mk('div', 'mm-sub', `${say('baselineVsCurrent')} · ${say(fromDerived ? 'liveSqlcipherDerived' : 'localStore')}`),
    );
    head.appendChild(hLeft);
    card.appendChild(head);

    // 4 Clickable KPI Filter Wells
    const firmN = allRawMs.filter((m) => m.kind === 'firm').length;
    const rangeN = allRawMs.length - firmN;
    const slippedN = allRawMs.filter((m) => {
      const s = String(m.status || '').toLowerCase();
      return s.includes('slip') || s.includes('rebaselin');
    }).length;
    const wells = mk('div', 'mm-wells');
    const kpiDefs = [
      ['all', say('milestones'), allRawMs.length, 'var(--mm-ink)'],
      ['firm', say('firmedDates'), firmN, 'var(--mm-ok)'],
      ['range', say('timeframeRanges'), rangeN, 'var(--mm-brand)'],
      ['slipped', say('slippedRebaselined'), slippedN, slippedN ? 'var(--mm-warn)' : 'var(--mm-ok)'],
    ];
    for (const [key, label, val, col] of kpiDefs) {
      const w = mk('div', 'mm-well');
      if (tlState.kindFilter === key) w.style.borderColor = 'var(--mm-brand)';
      w.appendChild(mk('div', 'mm-micro', label));
      const kv = mk('div', 'mm-kpi-val', val);
      kv.style.color = col;
      w.appendChild(kv);
      makeAct(w, say('filterTimeline', { label }), () => {
        tlState.kindFilter = tlState.kindFilter === key ? 'all' : key;
        onRerender();
      });
      wells.appendChild(w);
    }
    card.appendChild(wells);

    // Interactive Timeline Well
    const tlWell = mk('div', 'tl-well');

    // Toolbar Row
    const tbRow = mk('div', 'mm-section-head');
    tbRow.style.marginBottom = '0';
    const tbLeft = mk('div', 'mm-icon-group');
    tbLeft.appendChild(mk('strong', '', say('timeline', { windowLabel })));
    tbLeft.appendChild(mk('span', 'tl-window-pill', say('m', { months: viewSpan, scale: mainScale.scaleLabel })));
    tbRow.appendChild(tbLeft);

    const ctrls = mk('div', 'tl-controls');
    const mkBtn = (label, title, disabled, fn) => {
      const b = mk('button', 'tl-ctrl-btn', label);
      b.type = 'button';
      b.title = title;
      b.disabled = Boolean(disabled);
      b.onclick = (e) => {
        e.stopPropagation();
        fn();
      };
      return b;
    };
    const panStep = Math.max(1, Math.round(viewSpan / 3));
    const cnav = window.__TK_CONTAINER_NAV__;
    ctrls.appendChild(mkBtn('◀', say('panEarlier'), viewStart <= fullStartIdx, () => panBy(-panStep)));
    if (!cnav) {
      ctrls.appendChild(mkBtn('−', say('zoomOutWider'), !isZoomed, () => stepZoom('out')));
      ctrls.appendChild(mkBtn('+', say('zoomFinerTime'), viewSpan <= 2, () => stepZoom('in')));
    }
    ctrls.appendChild(mkBtn('▶', say('panLater'), viewEnd >= fullEndIdx, () => panBy(panStep)));
    ctrls.appendChild(
      mkBtn(say('today'), say('centreTimelineAround', { month: fmtYmShort(todayYm) }), false, () => {
        const targetSpan = viewSpan >= fullSpan ? Math.min(12, fullSpan) : viewSpan;
        const half = Math.floor((targetSpan - 1) / 2);
        applyWindow(todayIdx - half, todayIdx - half + targetSpan - 1);
      }),
    );
    const resetToFullHorizon = () => {
      tlState.viewStart = null;
      tlState.viewEnd = null;
      hideHoverCard();
      onRerender();
    };
    if (cnav && typeof cnav.createContainerNavBar === 'function') {
      const tlNav = cnav.createContainerNavBar({
        label: say('planTimeline'),
        placement: 'inline',
        initialZoom: fullSpan / Math.max(1, viewSpan),
        isFullscreen: isWide,
        legend: [
          { kind: 'line', color: '#94a3b8', label: say('baseline') },
          { kind: 'line', color: 'var(--tk-brand)', label: say('tracking') },
          { kind: 'line', color: '#e11d48', label: say('slipped') },
          { kind: 'badge', symbol: '◆', color: 'var(--tk-warn)', label: say('firmedPin') },
          { kind: 'line', color: 'var(--tk-ok)', label: say('todayPin') },
        ],
        hints: [
          say('clickYearQuarter'),
          say('clickAnyTask'),
          say('ctrlScrollZoom'),
          say('fitResetsFull'),
          say('fullScreenEsc'),
        ],
        onZoomIn: () => stepZoom('in'),
        onZoomOut: () => stepZoom('out'),
        onResetZoom: resetToFullHorizon,
        onFit: resetToFullHorizon,
        ...(onToggleFullscreen ? { onToggleFullscreen } : {}),
      });
      tlNav.setDisabled({ zoomIn: viewSpan <= 2, zoomOut: !isZoomed, fit: !isZoomed });
      ctrls.appendChild(tlNav.el);
      (document.body || tlWell).appendChild(tlNav.popoverEl);
    } else {
      ctrls.appendChild(mkBtn(say('fit'), say('fitFullHorizon', { horizonLabel }), !isZoomed, resetToFullHorizon));
      if (onToggleFullscreen) {
        ctrls.appendChild(
          mkBtn(isWide ? say('close') : say('fullScreen'), say('toggleFullScreen'), false, onToggleFullscreen),
        );
      }
    }
    tbRow.appendChild(ctrls);
    tlWell.appendChild(tbRow);

    // Legend Row
    const legRow = mk('div', 'mm-section-head');
    legRow.style.marginBottom = '0';
    legRow.appendChild(mk('span', 'mm-sub', say('baselineTrackingSlipped')));
    legRow.appendChild(mk('span', 'mm-sub', say('clickAnyYear')));
    tlWell.appendChild(legRow);

    // 2-Tier Axis Header Row
    const axisRow = mk('div', 'tl-row-btn tl-axis-row');
    axisRow.style.cursor = 'default';
    axisRow.appendChild(mk('span', 'mm-micro', say('milestone')));
    axisRow.appendChild(buildAxisTrack(mainScale, viewTodayRaw, viewTodayVisible, todayYm, true, applyWindow));
    const varHead = mk('span', 'mm-micro', say('variance'));
    varHead.style.textAlign = 'end';
    axisRow.appendChild(varHead);
    tlWell.appendChild(axisRow);

    // Milestone Rows
    if (allMs.length === 0) {
      tlWell.appendChild(mk('p', 'mm-sub', say('noMilestonesMatch')));
    } else {
      for (const ms of allMs) {
        const bSpan = renderBarSpan(ms.baseline_start, ms.baseline_end);
        const fSpan = renderBarSpan(ms.forecast_start, ms.forecast_end);
        const barCol = statusColor(ms.status);
        const isExp = tlState.expandedId === ms.id;
        const fStartIdx = ymToIdx(ms.forecast_start);
        const fEndIdx = ymToIdx(ms.forecast_end);
        const isBefore = !fSpan && !bSpan && fEndIdx < viewStart;
        const isAfter = !fSpan && !bSpan && fStartIdx > viewEnd;
        const taskZoomS = Math.max(fullStartIdx, Math.min(ymToIdx(ms.baseline_start), fStartIdx) - 1);
        const taskZoomE = Math.min(fullEndIdx, Math.max(ymToIdx(ms.baseline_end), fEndIdx) + 1);
        const firmFloat = ms.firm_date ? dateToFloatIdx(ms.firm_date) : null;
        const firmPct = firmFloat != null ? pctInRange(firmFloat, viewStart, viewSpan) : null;
        const showFirmPin = firmPct != null && firmPct >= 0 && firmPct <= 100;
        const progPct = Number(ms.progress_pct || 0);
        const barTag = fSpan
          ? fSpan.width >= 26
            ? `${ms.firm_date ? `◆ ${fmtFirmShort(ms.firm_date)}` : fmtYmShort(ms.forecast_end)} · ${progPct}%`
            : fSpan.width >= 14
              ? `${progPct}%`
              : ''
          : '';

        const wrap = mk('div', 'tl-row-wrap' + (isExp ? ' tl-row-active' : ''));
        const rowBtn = mk('div', 'tl-row-btn');
        rowBtn.setAttribute('role', 'button');
        rowBtn.tabIndex = 0;
        rowBtn.setAttribute('aria-expanded', isExp ? 'true' : 'false');

        // Left label
        const lblWrap = mk('span');
        lblWrap.style.cssText = 'display:flex;align-items:center;gap:4px;min-width:0;font-size:12px;';
        lblWrap.appendChild(mk('span', 'tl-chev', isExp ? '▾' : '▸'));
        const txt = mk('span');
        txt.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        const codeStrong = mk('strong', 'mm-mono', mCode(ms.mission_id));
        txt.appendChild(codeStrong);
        txt.appendChild(document.createTextNode(` · ${ms.kind === 'firm' ? '◆' : '░'} ${ms.title}`));
        lblWrap.appendChild(txt);
        rowBtn.appendChild(lblWrap);

        // Centre Track
        const track = mk('div', 'tl-track');
        appendGridSegs(track, mainScale);
        if (viewTodayVisible) {
          const tLn = mk('div', 'tl-today-line');
          tLn.style.left = `${viewTodayRaw.toFixed(2)}%`;
          track.appendChild(tLn);
        }
        if (bSpan) {
          const bBar = mk('div', 'tl-bar');
          bBar.style.cssText = `left:${bSpan.left.toFixed(2)}%;width:${bSpan.width.toFixed(2)}%;top:3px;height:6px;background:var(--mm-line);opacity:0.65;`;
          track.appendChild(bBar);
        }
        if (fSpan) {
          const fBar = mk('div', 'tl-bar');
          fBar.style.cssText = `left:${fSpan.left.toFixed(2)}%;width:${fSpan.width.toFixed(2)}%;top:11px;height:10px;background:${barCol};opacity:${ms.kind === 'range' ? 0.84 : 1};`;
          track.appendChild(fBar);
        }
        if (barTag) {
          const tag = mk('div', 'tl-bar-tag', barTag);
          tag.style.left = `${fSpan.left.toFixed(2)}%`;
          tag.style.maxWidth = `${fSpan.width.toFixed(2)}%`;
          track.appendChild(tag);
        }
        if (showFirmPin) {
          const pin = mk('div', 'tl-firm-pin');
          pin.style.left = `${firmPct.toFixed(2)}%`;
          pin.style.background = barCol;
          track.appendChild(pin);
        }
        if (isBefore) {
          const ob = mk('button', 'tl-offscreen-btn', say('earlier', { month: fmtYmShort(ms.forecast_end) }));
          ob.type = 'button';
          ob.style.left = '6px';
          ob.onclick = (e) => {
            e.stopPropagation();
            applyWindow(taskZoomS, taskZoomE);
          };
          track.appendChild(ob);
        }
        if (isAfter) {
          const ob = mk('button', 'tl-offscreen-btn', say('later', { month: fmtYmShort(ms.forecast_start) }));
          ob.type = 'button';
          ob.style.right = '6px';
          ob.onclick = (e) => {
            e.stopPropagation();
            applyWindow(taskZoomS, taskZoomE);
          };
          track.appendChild(ob);
        }
        rowBtn.appendChild(track);

        // Right Variance
        const varEl = mk('span', 'mm-mono', choiceName(ms.variance_label || ms.status));
        varEl.style.cssText = `text-align:right;color:${barCol};font-weight:700;font-size:11.5px;`;
        rowBtn.appendChild(varEl);

        // Toggle inline blockers drawer
        const toggleRow = (e) => {
          if (e.target && e.target.closest('button, a')) return;
          e.stopPropagation();
          tlState.expandedId = tlState.expandedId === ms.id ? null : ms.id;
          hideHoverCard();
          onRerender();
        };
        rowBtn.onclick = toggleRow;
        rowBtn.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleRow(e);
          }
        };

        // Hover Peek Card
        rowBtn.addEventListener('mouseenter', (ev) => {
          if (tlState.expandedId === ms.id) {
            hideHoverCard();
            return;
          }
          const hc = ensureHoverCard();
          hc.textContent = '';
          const r1 = mk('div');
          r1.style.cssText = 'display:flex;justify-content:space-between;gap:8px;align-items:center;';
          r1.appendChild(mk('span', 'mm-badge brand mm-mono', mCode(ms.mission_id)));
          r1.appendChild(
            mk('span', 'mm-badge ' + statusBadgeCls(ms.status), choiceName(ms.variance_label || ms.status)),
          );
          hc.appendChild(r1);
          hc.appendChild(mk('strong', '', `${ms.kind === 'firm' ? '◆' : '░'} ${ms.title}`));
          hc.appendChild(
            mk(
              'div',
              'mm-mono',
              say('baseTrack', {
                from: ms.baseline_start,
                to: ms.baseline_end,
                track: ms.firm_date || `${ms.forecast_start} → ${ms.forecast_end}`,
              }),
            ),
          );
          hc.appendChild(mk('div', 'mm-sub', say('ownerProgress', { owner: ms.owner, percent: progPct })));
          if (ms.note) hc.appendChild(mk('div', '', ms.note));
          hc.appendChild(mk('div', 'mm-sub', say('clickRowExpand')));
          hc.hidden = false;
          positionHoverCard(hc, ev);
        });
        rowBtn.addEventListener('mousemove', (ev) => {
          const hc = document.getElementById('tlHoverCard');
          if (hc && !hc.hidden) positionHoverCard(hc, ev);
        });
        rowBtn.addEventListener('mouseleave', hideHoverCard);

        wrap.appendChild(rowBtn);

        // Inline Live Blockers Drawer
        if (isExp) {
          const dr = mk('div', 'tl-inline-drawer');
          const drTop = mk('div', 'mm-section-head');
          drTop.style.marginBottom = '0';
          const drTitle = mk('div', 'mm-icon-group');
          drTitle.appendChild(mk('span', 'mm-badge brand mm-mono', mCode(ms.mission_id)));
          drTitle.appendChild(mk('strong', '', ms.title));
          drTop.appendChild(drTitle);
          drTop.appendChild(
            mk('span', 'mm-badge ' + statusBadgeCls(ms.status), choiceName(ms.variance_label || ms.status)),
          );
          dr.appendChild(drTop);

          if (ms.note) dr.appendChild(mk('div', '', ms.note));

          const metaRow = mk('div', 'mm-section-head');
          metaRow.style.marginBottom = '0';
          metaRow.appendChild(
            mk(
              'span',
              'mm-sub',
              say('baselineTrackingOwner', {
                from: ms.baseline_start,
                to: ms.baseline_end,
                track: ms.firm_date || `${ms.forecast_start} → ${ms.forecast_end}`,
                owner: ms.owner,
              }),
            ),
          );
          metaRow.appendChild(buildProgressBar(ms));
          dr.appendChild(metaRow);

          const blockers = getMilestoneBlockers(ms);
          const bList = mk('div', 'tl-blocker-list');
          if (blockers.length) {
            for (const b of blockers) bList.appendChild(mk('span', 'mm-badge ' + b.tone, b.label));
          } else {
            bList.appendChild(mk('span', 'mm-badge ok', say('noOpenIssues')));
          }
          dr.appendChild(bList);

          const actRow = mk('div', 'mm-section-head');
          actRow.style.marginBottom = '0';
          const actL = mk('div', 'mm-icon-group');
          const zBtn = mk('button', 'mm-icon-btn', say('zoomTask'));
          zBtn.type = 'button';
          zBtn.onclick = (e) => {
            e.stopPropagation();
            applyWindow(taskZoomS, taskZoomE);
          };
          actL.appendChild(zBtn);
          actRow.appendChild(actL);

          const editBtn = mk('button', 'mm-icon-btn active', say('editDrawer'));
          editBtn.type = 'button';
          editBtn.onclick = (e) => {
            e.stopPropagation();
            if (onSelect) onSelect('schedule', ms._raw || ms);
          };
          actRow.appendChild(editBtn);
          dr.appendChild(actRow);
          wrap.appendChild(dr);
        }

        tlWell.appendChild(wrap);
      }
    }

    // Ctrl/Cmd+wheel zooms; Shift+wheel or horizontal swipe pans
    let wheelCooldown = 0;
    tlWell.addEventListener(
      'wheel',
      (e) => {
        const isZoom = e.ctrlKey || e.metaKey;
        const isPan = e.shiftKey || (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 12);
        if (!isZoom && !isPan) return;
        e.preventDefault();
        const now = Date.now();
        if (now - wheelCooldown < 140) return;
        wheelCooldown = now;
        if (isZoom) {
          stepZoom(e.deltaY < 0 ? 'in' : 'out');
        } else {
          const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          panBy(d > 0 ? Math.max(1, Math.round(viewSpan / 4)) : -Math.max(1, Math.round(viewSpan / 4)));
        }
      },
      { passive: false },
    );

    card.appendChild(tlWell);

    // Expandable Milestone Rollup Table (only in normal view, not cluttering fullscreen)
    if (!isWide && allMs.length > 0) {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [
        say('milestone'),
        say('mission'),
        say('baseline'),
        say('trackingFirmDate'),
        say('variance'),
        say('progress'),
      ]) {
        hr.appendChild(mk('th', '', h));
      }
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tbody = document.createElement('tbody');
      const fullPctX = (ym) => Math.max(0, Math.min(100, pctInRange(ymToIdx(ym), fullStartIdx, fullSpan)));

      for (const ms of allMs) {
        const isOpen = tlState.rollupExpandedId === ms.id;
        const tr = document.createElement('tr');
        const c1 = document.createElement('td');
        c1.appendChild(mk('strong', '', `${isOpen ? '▾' : '▸'} ${ms.kind === 'firm' ? '◆' : '░'} ${ms.title}`));
        const c2 = document.createElement('td');
        c2.appendChild(mk('span', 'mm-badge brand mm-mono', mCode(ms.mission_id)));
        const c3 = mk('td', 'mm-mono', `${ms.baseline_start} → ${ms.baseline_end}`);
        const c4 = mk('td', 'mm-mono', ms.firm_date || `${ms.forecast_start} → ${ms.forecast_end}`);
        const c5 = document.createElement('td');
        c5.appendChild(mk('span', 'mm-badge ' + statusBadgeCls(ms.status), choiceName(ms.variance_label || ms.status)));
        const c6 = document.createElement('td');
        c6.appendChild(buildProgressBar(ms));
        tr.append(c1, c2, c3, c4, c5, c6);
        makeAct(tr, say(isOpen ? 'collapse' : 'expand', { title: ms.title }), () => {
          tlState.rollupExpandedId = isOpen ? null : ms.id;
          onRerender();
        });
        tbody.appendChild(tr);

        if (isOpen) {
          const dtr = document.createElement('tr');
          const dtd = document.createElement('td');
          dtd.colSpan = 6;
          dtd.style.background = 'var(--mm-well)';
          const box = mk('div');
          box.style.cssText = 'display:flex;flex-direction:column;gap:8px;padding:6px 4px;';
          if (ms.note) box.appendChild(mk('div', '', ms.note));
          box.appendChild(buildAxisTrack(compactScale, fullTodayPct, true, todayYm, false, null));
          const miniTrack = mk('div', 'tl-track');
          miniTrack.style.height = '28px';
          appendGridSegs(miniTrack, compactScale);
          const tLn = mk('div', 'tl-today-line');
          tLn.style.left = `${fullTodayPct.toFixed(2)}%`;
          miniTrack.appendChild(tLn);
          const bL = fullPctX(ms.baseline_start);
          const bW = Math.max(3, fullPctX(ms.baseline_end) - bL + 100 / fullSpan);
          const fL = fullPctX(ms.forecast_start);
          const fW = Math.max(3, fullPctX(ms.forecast_end) - fL + 100 / fullSpan);
          const bBar = mk('div', 'tl-bar');
          bBar.style.cssText = `left:${bL.toFixed(2)}%;width:${Math.min(100 - bL, bW).toFixed(2)}%;top:4px;height:7px;background:var(--mm-line);opacity:0.65;`;
          const fBar = mk('div', 'tl-bar');
          fBar.style.cssText = `left:${fL.toFixed(2)}%;width:${Math.min(100 - fL, fW).toFixed(2)}%;top:15px;height:8px;background:${statusColor(ms.status)};opacity:${ms.kind === 'range' ? 0.78 : 1};`;
          miniTrack.append(bBar, fBar);
          box.appendChild(miniTrack);
          const foot = mk('div', 'mm-section-head');
          foot.style.marginBottom = '0';
          foot.appendChild(
            mk(
              'span',
              'mm-sub',
              [
                say('type', { type: say(ms.kind === 'firm' ? 'firmedGate' : 'timeframeRange') }),
                say('ownedBy', { owner: ms.owner }),
              ].join(' · '),
            ),
          );
          const eb = mk('button', 'mm-icon-btn', say('editMilestone'));
          eb.type = 'button';
          eb.onclick = (e) => {
            e.stopPropagation();
            if (onSelect) onSelect('schedule', ms._raw || ms);
          };
          foot.appendChild(eb);
          box.appendChild(foot);
          dtd.appendChild(box);
          dtr.appendChild(dtd);
          tbody.appendChild(dtr);
        }
      }
      tbl.appendChild(tbody);
      const tScroll = mk('div', 'mm-table-scroll');
      tScroll.tabIndex = 0;
      tScroll.setAttribute('role', 'region');
      tScroll.setAttribute('aria-label', say('scheduleMilestonesRollup'));
      tScroll.appendChild(tbl);
      card.appendChild(tScroll);
    }

    // Recurring Items Card (from derived.recurring_items)
    const recurring = derived && Array.isArray(derived.recurring_items) ? derived.recurring_items : [];
    if (!isWide && recurring.length > 0) {
      const rHead = mk('div', 'mm-section-head');
      rHead.style.marginBottom = '0';
      rHead.appendChild(mk('h3', '', say('recurringCadenceCeremonies', { count: recurring.length })));
      card.appendChild(rHead);
      const rtbl = mk('table', 'mm-table');
      const rthead = document.createElement('thead');
      const rhr = document.createElement('tr');
      for (const h of [say('code'), say('title'), say('cadence'), say('owner'), say('why')])
        rhr.appendChild(mk('th', '', h));
      rthead.appendChild(rhr);
      rtbl.appendChild(rthead);
      const rtbody = document.createElement('tbody');
      for (const r of recurring) {
        const tr = document.createElement('tr');
        const c1 = document.createElement('td');
        c1.appendChild(mk('span', 'mm-badge brand mm-mono', r.code || r.id));
        const c2 = document.createElement('td');
        c2.appendChild(mk('strong', '', r.title || r.id));
        const c3 = document.createElement('td');
        c3.appendChild(mk('span', 'mm-badge', choiceName(r.cadence_label || r.cadence) || '—'));
        const c4 = mk('td', '', r.owner || '—');
        const c5 = mk('td', 'mm-sub', r.why || r.note || '—');
        tr.append(c1, c2, c3, c4, c5);
        makeAct(
          tr,
          say('inspectRecurringItem', { title: r.title || r.id }),
          () => onSelect && onSelect('recurring_items', r),
        );
        rtbody.appendChild(tr);
      }
      rtbl.appendChild(rtbody);
      const rtScroll = mk('div', 'mm-table-scroll');
      rtScroll.tabIndex = 0;
      rtScroll.setAttribute('role', 'region');
      rtScroll.setAttribute('aria-label', say('recurringCadenceCeremonies2'));
      rtScroll.appendChild(rtbl);
      card.appendChild(rtScroll);
    }

    return card;
  }

  function openFullscreenTimeline(opts) {
    let dlg = document.getElementById('tlFsDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'tlFsDialog';
      dlg.className = 'tl-fs-dialog';
      document.body.appendChild(dlg);
      dlg.addEventListener('close', () => {
        tlState.fullscreen = false;
        hideHoverCard();
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      });
    }
    const renderInside = () => {
      dlg.textContent = '';
      dlg.appendChild(
        renderTimelineWidget({
          ...opts,
          isWide: true,
          onRerender: renderInside,
          onToggleFullscreen: () => dlg.close(),
        }),
      );
    };
    tlState.fullscreen = true;
    renderInside();
    if (!dlg.open) dlg.showModal();
  }

  function renderPlanTimelineSection(opts) {
    const onRerender = () => {
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    return renderTimelineWidget({
      ...opts,
      isWide: false,
      onRerender,
      onToggleFullscreen: () => openFullscreenTimeline(opts),
    });
  }

  window.__TK_PLAN_TIMELINE__ = {
    renderPlanTimelineSection,
    buildTimelineScale,
  };
})();
