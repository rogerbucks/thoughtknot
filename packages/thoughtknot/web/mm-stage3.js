// Stage 3 Widgets: 2-Tier Adaptive Gantt Plan Timeline (with TODAY playhead & hover card),
// Master Tasks (Owner/Source filters + Quick Add-Now), and Layered Dependency Graph SVG (upstream/downstream trace).
// Zero innerHTML; reuses Mission Map's exact CSS tokens.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmStage3', {
    today: '▶ TODAY',
    adaptivePlanTimeline: '📅 Adaptive Plan Timeline (Baseline vs. Current)',
    firmedDatesSolid: 'Firmed dates (solid) vs. timeframe ranges (striped) · Click any bar to edit',
    span: '− Span',
    span2: '+ Span',
    noScheduleMilestones: 'No schedule milestones in this topic yet.',
    masterTasksActions: '⚡ Master Tasks & Actions',
    now: 'Now',
    issue: 'Issue',
    blockedGoal: 'Blocked Goal',
    allOwners: 'All Owners',
    addAction: '+ Add Action',
    newActionItem: 'New Action Item',
    actionItemTitle: 'Action item title',
    addAction2: 'Add Action',
    noMatchingOpen: 'No matching open tasks for this filter. Click "+ Add Action" to log one.',
    source: 'Source',
    actionBlocker: 'Action / Blocker',
    owner: 'Owner',
    status: 'Status',
    unassigned: 'Unassigned',
    masterTasksActions2: 'Master tasks and actions',
    outcome: 'Outcome',
    goal: 'Goal',
    action: 'Action',
    untitled: 'Untitled',
    feedsInto: 'feeds into',
    needs: 'needs',
    unlocksIt: 'unlocks',
    required: 'required by',
    dependency: 'Dependency',
    prerequisite: 'Prerequisite',
    unlock: 'Unlock',
    dependencyGraph: '🔗 Dependency Graph',
    nodesLinks: '{nodes} nodes · {links} links',
    clickNodeTrace:
      'Click a node to trace multi-hop upstream prerequisites (amber) and downstream unlocks (green). Double-click to edit.',
    all: 'All ({count})',
    linked: 'Linked ({count})',
    risk: 'At Risk ({count})',
    clearTrace: '✕ Clear Trace',
    upstreamPrerequisite: 'Upstream Prerequisite',
    selectedNode: 'Selected Node',
    downstreamUnlock: 'Downstream Unlock',
    blockedRisk: 'Blocked / At Risk',
    whichOne: 'Which one?',
    whichWhy:
      'These links name a title that several items have, so they are not drawn yet. What you pick here lasts until you reload the page.',
    whichNeeds: '“{from}” needs “{name}”',
    whichUnlocks: '“{from}” unlocks “{name}”',
    whichLinks: 'The links of “{name}”',
    noDependencyNodes: 'No dependency nodes yet. Add outcomes or goals to map dependencies.',
    outcomes: 'Outcomes ({count})',
    goals: 'Goals ({count})',
    actions: 'Actions ({count})',
    issues: 'Issues ({count})',
    dependencys: 'Dependencies ({count})',
    prerequisites: 'Prerequisites ({count})',
    unlocks: 'Unlocks ({count})',
    upstreamRoots: 'Upstream / Roots ({count})',
    downstreamUnlocks: 'Downstream / Unlocks ({count})',
    stage: 'Stage {number} ({count})',
    dependencyGraphNodes: 'Dependency graph with {nodes} nodes and {links} links',
    upstreamDownstream: '{kind}: {title}. {inCount} upstream, {outCount} downstream.',
    withStatus: '{kind}: {title}, status {status}. {inCount} upstream, {outCount} downstream.',
    type: 'Type: {kind}',
    withThisStatus: 'Status: {status}',
    linksUpstreamPrerequisite: 'Links: {inCount} upstream prerequisite(s), {outCount} downstream unlock(s)',
    clickTraceChain: 'Click to trace chain · Double-click to edit',
    dependencyGraph2: 'Dependency Graph',
    clickNodeTrace2: 'Click a node to trace chain',
    doubleClickNode: 'Double-click node to edit',
    ctrlScrollZoom: '⌘/Ctrl + scroll to zoom',
    fullScreenEsc: '⤢ Full screen · Esc to exit',
    noDependencyLinks:
      'No dependency links connect these nodes yet. Add relations between outcomes and goals to trace upstream/downstream impact.',
    withOwner: 'Owner: {owner}',
    openDetails: 'Open Details →',
    clear: '✕ Clear',
    none: 'None',
    upstreamPrerequisites: '← Upstream Prerequisites',
    downstreamUnlocks2: 'Downstream Unlocks →',
  });
  const { choiceName } = window.__TK_WORDS__.names;

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const svgEl = (tag, attrs = {}) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  const st3 = {
    taskOwner: 'all',
    selectedDepId: null,
    depFilter: 'all', // 'all' | 'connected' | 'blocked'
    ganttZoom: 1,
    depPicks: new Map(), // Which item the user meant by a name that several have
  };

  function parseDateMs(raw) {
    if (!raw) return null;
    const ms = Date.parse(String(raw));
    return Number.isFinite(ms) ? ms : null;
  }

  /** Widget 1: 2-Tier Adaptive Gantt Plan Timeline (Baseline vs. Current + TODAY playhead) */
  function renderGanttPlanCard({ schedule = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', say('adaptivePlanTimeline')));
    left.appendChild(mk('span', 'mm-sub', say('firmedDatesSolid')));
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');
    const zOut = mk('button', 'mm-icon-btn', say('span'));
    const zIn = mk('button', 'mm-icon-btn', say('span2'));
    zOut.onclick = () => {
      st3.ganttZoom = Math.max(0.5, st3.ganttZoom - 0.25);
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    zIn.onclick = () => {
      st3.ganttZoom = Math.min(2, st3.ganttZoom + 0.25);
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    ctrls.appendChild(zOut);
    ctrls.appendChild(zIn);
    head.appendChild(ctrls);
    card.appendChild(head);

    if (schedule.length === 0) {
      card.appendChild(mk('p', 'mm-sub', say('noScheduleMilestones')));
      return card;
    }

    const nowMs = Date.now();
    const dates = [];
    for (const m of schedule) {
      const s = parseDateMs(m.start || m.start_date || m.date || m.target_date);
      const e = parseDateMs(m.end || m.end_date || m.target_date || m.date);
      if (s) dates.push(s);
      if (e) dates.push(e);
    }
    const minMs = dates.length ? Math.min(nowMs - 30 * 86400e3, ...dates) : nowMs - 30 * 86400e3;
    const maxMs = dates.length ? Math.max(nowMs + 180 * 86400e3, ...dates) : nowMs + 180 * 86400e3;
    const spanMs = Math.max(86400e3 * 30, (maxMs - minMs) / st3.ganttZoom);

    const w = 1040;
    const labelW = 240;
    const trackW = w - labelW - 24;
    const rowH = 38;
    const h = 44 + schedule.length * rowH;
    const toX = (ms) => Math.round(labelW + Math.max(0, Math.min(1, (ms - minMs) / spanMs)) * trackW);

    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}` });
    svg.style.width = '100%';

    // Month gridlines
    for (let i = 0; i <= 6; i++) {
      const tMs = minMs + (spanMs * i) / 6;
      const gx = toX(tMs);
      svg.appendChild(
        svgEl('line', { x1: gx, y1: 24, x2: gx, y2: h - 6, stroke: 'var(--tk-border)', 'stroke-dasharray': '3 3' }),
      );
      const dt = new Date(tMs);
      svg.appendChild(
        svgEl('text', { x: gx, y: 16, 'text-anchor': 'middle', fill: 'var(--tk-muted)', 'font-size': 10 }),
      ).textContent = dt.toISOString().slice(0, 7);
    }

    // TODAY playhead
    const todayX = toX(nowMs);
    svg.appendChild(
      svgEl('line', { x1: todayX, y1: 22, x2: todayX, y2: h - 4, stroke: 'var(--tk-risk)', 'stroke-width': 2 }),
    );
    svg.appendChild(
      svgEl('text', { x: todayX + 4, y: 34, fill: 'var(--tk-risk)', 'font-size': 10, 'font-weight': 700 }),
    ).textContent = say('today');

    schedule.forEach((m, idx) => {
      const y = 40 + idx * rowH;
      const g = svgEl('g');
      g.style.cursor = 'pointer';
      const title = svgEl('text', { x: 8, y: y + 18, fill: 'var(--tk-ink)', 'font-size': 11.5, 'font-weight': 600 });
      title.textContent = String(m.title || m.name || m.id || '').slice(0, 30);
      g.appendChild(title);

      const sMs = parseDateMs(m.start || m.start_date || m.date || m.target_date) || nowMs + idx * 14 * 86400e3;
      const eMs = parseDateMs(m.end || m.end_date || m.target_date || m.date) || sMs + 21 * 86400e3;
      const x1 = toX(sMs);
      const x2 = Math.max(x1 + 18, toX(eMs));
      const isSlipped = String(m.status || '')
        .toLowerCase()
        .includes('slip');
      const fill = isSlipped ? 'var(--tk-warn)' : m.firmed ? 'var(--tk-ok)' : 'var(--tk-brand)';

      g.appendChild(svgEl('rect', { x: x1, y: y + 4, width: x2 - x1, height: 20, rx: 6, fill, opacity: 0.88 }));
      const lbl = svgEl('text', { x: x2 + 6, y: y + 18, fill: 'var(--tk-muted)', 'font-size': 10 });
      lbl.textContent = String(m.target_date || m.date || choiceName(m.status) || '');
      g.appendChild(lbl);
      g.onclick = () => onSelect && onSelect('schedule', m);
      svg.appendChild(g);
    });

    const wrap = mk('div', 'mm-hill-wrap');
    wrap.appendChild(svg);
    card.appendChild(wrap);
    return card;
  }

  /** Widget 2: Master Tasks (Owner filter + Quick Add-Now) */
  function renderMasterTasksCard({ nowItems = [], issues = [], goals = [], onSelect, onAddNow }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', say('masterTasksActions')));

    const unifiedAll = [
      ...nowItems.map((r) => ({ store: 'now', source: say('now'), rec: r })),
      ...issues
        .filter((i) => String(i.status || 'open').toLowerCase() !== 'closed')
        .map((r) => ({ store: 'issues', source: say('issue'), rec: r })),
      ...goals
        .filter((g) => String(g.status || '').toLowerCase() === 'blocked')
        .map((r) => ({ store: 'goals', source: say('blockedGoal'), rec: r })),
    ];
    const ownerNames = Array.from(
      new Set(unifiedAll.map((x) => String(x.rec.owner || '').trim()).filter(Boolean)),
    ).sort();
    const ctrls = mk('div', 'mm-icon-group');
    for (const [own, lbl] of [['all', say('allOwners')], ...ownerNames.map((o) => [o, o])]) {
      const b = mk('button', 'mm-icon-btn' + (st3.taskOwner === own ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        st3.taskOwner = own;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(b);
    }
    const addBtn = mk('button', 'mm-icon-btn active', say('addAction'));
    addBtn.type = 'button';
    addBtn.onclick = async () => {
      if (!window.__TK_PROMPT__) return;
      const title = await window.__TK_PROMPT__({
        title: say('newActionItem'),
        placeholder: say('actionItemTitle'),
        confirmLabel: say('addAction2'),
        required: true,
      });
      if (title && title.trim() && onAddNow) onAddNow(title.trim());
    };
    ctrls.appendChild(addBtn);
    head.appendChild(ctrls);
    card.appendChild(head);

    const unified = unifiedAll.filter(
      (x) => st3.taskOwner === 'all' || String(x.rec.owner || '').toLowerCase() === st3.taskOwner.toLowerCase(),
    );

    if (unified.length === 0) {
      card.appendChild(mk('p', 'mm-sub', say('noMatchingOpen')));
      return card;
    }
    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of [say('source'), say('actionBlocker'), say('owner'), say('status')]) hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const item of unified) {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      c1.appendChild(mk('span', 'mm-badge brand', item.source));
      const c2 = document.createElement('td');
      c2.appendChild(mk('strong', '', item.rec.title || item.rec.name || item.rec.id));
      const c3 = document.createElement('td');
      c3.appendChild(mk('span', 'mm-badge', item.rec.owner || say('unassigned')));
      const c4 = document.createElement('td');
      c4.appendChild(mk('span', 'mm-badge warn', choiceName(item.rec.status || 'open')));
      tr.appendChild(c1);
      tr.appendChild(c2);
      tr.appendChild(c3);
      tr.appendChild(c4);
      tr.onclick = () => onSelect && onSelect(item.store, item.rec);
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    const tScroll = mk('div', 'mm-table-scroll');
    tScroll.tabIndex = 0;
    tScroll.setAttribute('role', 'region');
    tScroll.setAttribute('aria-label', say('masterTasksActions2'));
    tScroll.appendChild(tbl);
    card.appendChild(tScroll);
    return card;
  }

  let depSvgSeq = 0;

  function normDepId(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    return s.includes('/') ? s.split('/').pop() : s;
  }

  function depStatusTone(rec) {
    const raw = String((rec && (rec.status || rec.kanban_lane || rec.lifecycle_status)) || '').toLowerCase();
    if (/block|risk|slip|overdue|critical|fail|stuck|red/.test(raw)) return 'risk';
    if (/warn|wait|hold|pause|watch|amber|pending|review/.test(raw)) return 'warn';
    if (/done|complete|closed|ok|green|ship|active|track|ready/.test(raw)) return 'ok';
    return 'brand';
  }

  function wrapLines(text, maxChars, maxLines = 2) {
    const words = String(text || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!words.length) return [say('untitled')];
    const lines = [];
    let cur = '';
    for (const w of words) {
      const candidate = cur ? `${cur} ${w}` : w;
      if (candidate.length <= maxChars) {
        cur = candidate;
      } else if (!cur) {
        lines.push(w.slice(0, Math.max(1, maxChars - 1)) + '…');
      } else {
        lines.push(cur);
        cur = w;
      }
      if (lines.length === maxLines) {
        cur = '';
        break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length === maxLines) {
      const joined = lines.join(' ');
      const full = words.join(' ');
      if (joined.length < full.length && !lines[maxLines - 1].endsWith('…')) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = (last.length >= maxChars ? last.slice(0, maxChars - 1) : last) + '…';
      }
    }
    return lines;
  }

  function traceDepChain(startId, adjOut, adjIn) {
    const upstream = new Set();
    const downstream = new Set();
    const upEdges = new Set();
    const downEdges = new Set();
    if (!startId) return { upstream, downstream, upEdges, downEdges };

    const qUp = [startId];
    const seenUp = new Set([startId]);
    while (qUp.length) {
      const cur = qUp.shift();
      for (const edge of adjIn.get(cur) || []) {
        upEdges.add(edge.idx);
        if (!seenUp.has(edge.from)) {
          seenUp.add(edge.from);
          upstream.add(edge.from);
          qUp.push(edge.from);
        }
      }
    }

    const qDn = [startId];
    const seenDn = new Set([startId]);
    while (qDn.length) {
      const cur = qDn.shift();
      for (const edge of adjOut.get(cur) || []) {
        downEdges.add(edge.idx);
        if (!seenDn.has(edge.to)) {
          seenDn.add(edge.to);
          downstream.add(edge.to);
          qDn.push(edge.to);
        }
      }
    }
    return { upstream, downstream, upEdges, downEdges };
  }

  /** The links that name an item by a title that several items have. Each asks which one is meant, and none is drawn. */
  function whichOneBox(unsure, nodeMap) {
    const box = mk('div', 'dep-which');
    box.appendChild(mk('strong', '', say('whichOne')));
    box.appendChild(mk('p', 'mm-sub', say('whichWhy')));
    for (const { key, name, by, isBefore, ids } of unsure) {
      const from = by && nodeMap.get(by).title;
      const text = from ? say(isBefore ? 'whichNeeds' : 'whichUnlocks', { from, name }) : say('whichLinks', { name });
      const row = mk('div', 'dep-insp-col');
      row.appendChild(mk('div', '', text));
      const list = mk('div', 'dep-chip-list');
      for (const id of ids) {
        const { title, kindLabel, status, owner } = nodeMap.get(id);
        const label = [title, kindLabel, status, owner, id].filter(Boolean).join(' · ');
        const chip = mk('button', 'atlas-gap-chip', label);
        chip.type = 'button';
        chip.setAttribute('aria-label', `${text}: ${label}`);
        chip.onclick = () => {
          st3.depPicks.set(key, id);
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
        };
        list.appendChild(chip);
      }
      row.appendChild(list);
      box.appendChild(row);
    }
    return box;
  }

  /** Widget 3: Layered Dependency Graph SVG (Left-to-right DAG with multi-hop upstream amber / downstream green trace) */
  function renderDepsGraphCard({
    goals = [],
    outcomes = [],
    nowItems = [],
    issues = [],
    relations = [],
    derived = null,
    onSelect,
  }) {
    const card = mk('section', 'mm-card dep-card');

    // 1. Build unified node map from outcomes + goals (falling back to derived strategic_outcomes / workstreams),
    //    plus any now/issues referenced by relations and derived.lenses.dependencies
    const nodeMap = new Map();
    let autoNodeSeq = 0;
    const resolveRecId = (store, rec) => {
      if (!rec || typeof rec !== 'object') return '';
      const raw =
        rec.id ||
        rec.itemId ||
        rec.item_id ||
        rec.goal_id ||
        rec.outcome_id ||
        rec.code ||
        rec.slug ||
        rec.title ||
        rec.name ||
        rec.label;
      const clean = normDepId(raw);
      return clean || `${store}-${++autoNodeSeq}`;
    };
    const makeNode = (id, store, kind, rec, baseCol) => ({
      id,
      store,
      kind,
      kindLabel: say(kind),
      baseCol,
      rec,
      title: String(rec.title || rec.name || rec.label || rec.short_title || id),
      status: String(rec.status || rec.kanban_lane || rec.lifecycle_status || '').trim(),
      owner: String(rec.owner || '').trim(),
      tone: depStatusTone(rec),
    });
    const addNode = (store, kind, rec, baseCol) => {
      if (!rec || typeof rec !== 'object') return '';
      const id = resolveRecId(store, rec);
      if (id && !nodeMap.has(id)) nodeMap.set(id, makeNode(id, store, kind, rec, baseCol));
      return id;
    };

    const effectiveOutcomes =
      Array.isArray(outcomes) && outcomes.length > 0
        ? outcomes
        : derived && Array.isArray(derived.strategic_outcomes)
          ? derived.strategic_outcomes
          : [];
    const effectiveGoals =
      Array.isArray(goals) && goals.length > 0
        ? goals
        : derived && Array.isArray(derived.workstreams)
          ? derived.workstreams
          : [];

    for (const o of effectiveOutcomes) addNode('outcomes', 'outcome', o, 0);
    for (const g of effectiveGoals) addNode('goals', 'goal', g, 1);

    const extraIndex = new Map();
    for (const n of Array.isArray(nowItems) ? nowItems : []) {
      if (n && typeof n === 'object')
        extraIndex.set(resolveRecId('now', n), { store: 'now', kind: 'action', rec: n, baseCol: 2 });
    }
    for (const is of Array.isArray(issues) ? issues : []) {
      if (is && typeof is === 'object')
        extraIndex.set(resolveRecId('issues', is), { store: 'issues', kind: 'issue', rec: is, baseCol: 2 });
    }

    // Collect edges from explicit relations + record feeds_into / depends_on + derived.lenses.dependencies
    const edgeKeySet = new Set();
    const rawEdges = [];
    const pushEdge = (fromRaw, toRaw, label = '') => {
      const from = normDepId(fromRaw);
      const to = normDepId(toRaw);
      if (!from || !to || from === to) return;
      if (!nodeMap.has(from) && extraIndex.has(from)) {
        const ex = extraIndex.get(from);
        addNode(ex.store, ex.kind, ex.rec, ex.baseCol);
      }
      if (!nodeMap.has(to) && extraIndex.has(to)) {
        const ex = extraIndex.get(to);
        addNode(ex.store, ex.kind, ex.rec, ex.baseCol);
      }
      if (!nodeMap.has(from) || !nodeMap.has(to)) return;
      const key = `${from}=>${to}`;
      if (edgeKeySet.has(key)) return;
      edgeKeySet.add(key);
      rawEdges.push({ idx: rawEdges.length, from, to, label: String(label || '').trim() });
    };

    for (const r of Array.isArray(relations) ? relations : []) {
      if (r) pushEdge(r.from, r.to, r.label || r.kind || '');
    }
    for (const n of Array.from(nodeMap.values())) {
      const feeds = Array.isArray(n.rec.feeds_into) ? n.rec.feeds_into : n.rec.feeds_into ? [n.rec.feeds_into] : [];
      for (const target of feeds) pushEdge(n.id, target, say('feedsInto'));
      const depsOn = Array.isArray(n.rec.depends_on) ? n.rec.depends_on : n.rec.depends_on ? [n.rec.depends_on] : [];
      for (const req of depsOn) pushEdge(req, n.id, say('required'));
    }
    // Synthesize derived program dependency links (and materialize dependency nodes when needed)
    const derivedDeps =
      derived && derived.lenses && Array.isArray(derived.lenses.dependencies) ? derived.lenses.dependencies : [];
    const unsure = [];
    // The actions and issues that nothing on the map is linked to yet.
    const waiting = new Map();
    if (derivedDeps.length) {
      const idsByName = new Map();
      const indexName = (n) => {
        for (const name of [n?.title, n?.rec?.code]) {
          const key = String(name ?? '')
            .trim()
            .toLowerCase();
          if (key) idsByName.set(key, (idsByName.get(key) ?? new Set()).add(n.id));
        }
      };
      for (const [id, { store, kind, rec, baseCol }] of extraIndex)
        if (!nodeMap.has(id)) waiting.set(id, makeNode(id, store, kind, rec, baseCol));
      for (const n of [...nodeMap.values(), ...waiting.values()]) indexName(n);
      const putOnMap = (id) => {
        if (!nodeMap.has(id)) nodeMap.set(id, waiting.get(id));
        return id;
      };
      // An item without an id of its own goes by its name, which is no surer than any other name.
      const goesByName = ({ title, id }) => normDepId(title) === id;
      const hasOwnId = ({ rec, id }) =>
        ['id', 'itemId', 'item_id', 'goal_id', 'outcome_id', 'code', 'slug'].some((key) => normDepId(rec[key]) === id);
      /** The item that a link means. Several with that name are never guessed between: the link waits in `unsure`. */
      const resolveRef = (ref, { by = null, isBefore = false, create = null } = {}) => {
        const str = String(ref || '').trim();
        if (!str) return '';
        const clean = normDepId(str);
        const own = nodeMap.get(clean) ?? waiting.get(clean);
        if (own && (hasOwnId(own) || !goesByName(own))) return putOnMap(clean);
        const ids = [...(idsByName.get(str.toLowerCase()) ?? [])];
        if (ids.length > 1) {
          const key = JSON.stringify([by, str, isBefore]);
          const picked = st3.depPicks.get(key);
          if (ids.includes(picked)) return putOnMap(picked);
          if (!unsure.some((one) => one.key === key)) unsure.push({ key, name: str, by, isBefore, ids });
          return null;
        }
        if (ids.length === 1) return putOnMap(ids[0]);
        if (!create) return '';
        const nid = addNode('dependencies', create.kind, { id: clean, title: str, status: '' }, create.col);
        indexName(nodeMap.get(nid));
        return nid;
      };
      const listOf = (value) => (Array.isArray(value) ? value : value ? [value] : []);
      for (const d of derivedDeps) {
        if (!d || typeof d !== 'object') continue;
        const depLabel = String(d.label || d.title || d.id || '').trim();
        let dId = resolveRef(d.id || depLabel);
        if (dId === '' && depLabel) {
          dId = addNode(
            'dependencies',
            'dependency',
            { id: d.id || depLabel, title: depLabel, status: d.status || '', owner: d.owner || '' },
            1,
          );
          indexName(nodeMap.get(dId));
        }
        if (!dId) continue;
        for (const req of listOf(d.needs)) {
          const rId = resolveRef(req, { by: dId, isBefore: true, create: { kind: 'prerequisite', col: 0 } });
          if (rId) pushEdge(rId, dId, say('needs'));
        }
        for (const ulk of listOf(d.unlocks)) {
          const uId = resolveRef(ulk, { by: dId, create: { kind: 'unlock', col: 2 } });
          if (uId) pushEdge(dId, uId, say('unlocksIt'));
        }
      }
    }

    const allNodes = Array.from(nodeMap.values());
    const connectedIds = new Set();
    for (const e of rawEdges) {
      connectedIds.add(e.from);
      connectedIds.add(e.to);
    }
    const blockedCount = allNodes.filter((n) => n.tone === 'risk').length;

    // Header + Controls
    const head = mk('div', 'mm-section-head dep-head');
    const headLeft = mk('div', 'dep-head-title');
    const titleRow = mk('div', 'dep-title-row');
    titleRow.appendChild(mk('h2', '', say('dependencyGraph')));
    titleRow.appendChild(mk('span', 'mm-badge', say('nodesLinks', { nodes: allNodes.length, links: rawEdges.length })));
    headLeft.appendChild(titleRow);
    headLeft.appendChild(mk('span', 'mm-sub', say('clickNodeTrace')));
    head.appendChild(headLeft);

    const ctrls = mk('div', 'mm-icon-group dep-controls');
    const filters = [
      ['all', say('all', { count: allNodes.length })],
      ...(connectedIds.size > 0 && connectedIds.size < allNodes.length
        ? [['connected', say('linked', { count: connectedIds.size })]]
        : []),
      ...(blockedCount > 0 ? [['blocked', say('risk', { count: blockedCount })]] : []),
    ];
    if (st3.depFilter === 'connected' && connectedIds.size === 0) st3.depFilter = 'all';
    if (st3.depFilter === 'blocked' && blockedCount === 0) st3.depFilter = 'all';
    for (const [fId, fLbl] of filters) {
      const btn = mk('button', 'mm-icon-btn' + (st3.depFilter === fId ? ' active' : ''), fLbl);
      btn.type = 'button';
      btn.onclick = () => {
        st3.depFilter = fId;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(btn);
    }
    if (st3.selectedDepId && nodeMap.has(st3.selectedDepId)) {
      const clr = mk('button', 'mm-icon-btn', say('clearTrace'));
      clr.type = 'button';
      clr.onclick = () => {
        st3.selectedDepId = null;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(clr);
    }
    head.appendChild(ctrls);
    card.appendChild(head);

    // Legend strip
    const legend = mk('div', 'dep-legend');
    const addLegend = (cls, text) => {
      const item = mk('span', 'dep-legend-item');
      item.appendChild(mk('span', `dep-legend-dot ${cls}`));
      item.appendChild(mk('span', '', text));
      legend.appendChild(item);
    };
    addLegend('is-up', say('upstreamPrerequisite'));
    addLegend('is-sel', say('selectedNode'));
    addLegend('is-dn', say('downstreamUnlock'));
    addLegend('is-risk', say('blockedRisk'));
    card.appendChild(legend);
    if (unsure.length > 0) card.appendChild(whichOneBox(unsure, new Map([...waiting, ...nodeMap])));

    if (allNodes.length === 0) {
      card.appendChild(mk('p', 'mm-sub', say('noDependencyNodes')));
      return card;
    }

    // Apply filter
    let visibleNodes = allNodes;
    if (st3.depFilter === 'connected') {
      visibleNodes = allNodes.filter((n) => connectedIds.has(n.id));
    } else if (st3.depFilter === 'blocked') {
      const blockedChain = new Set();
      const tmpOut = new Map();
      const tmpIn = new Map();
      for (const e of rawEdges) {
        if (!tmpOut.has(e.from)) tmpOut.set(e.from, []);
        if (!tmpIn.has(e.to)) tmpIn.set(e.to, []);
        tmpOut.get(e.from).push(e);
        tmpIn.get(e.to).push(e);
      }
      for (const n of allNodes) {
        if (n.tone === 'risk') {
          blockedChain.add(n.id);
          const tr = traceDepChain(n.id, tmpOut, tmpIn);
          tr.upstream.forEach((id) => blockedChain.add(id));
          tr.downstream.forEach((id) => blockedChain.add(id));
        }
      }
      visibleNodes = allNodes.filter((n) => blockedChain.has(n.id));
    }

    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const edges = rawEdges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to));

    // Build adjacency maps for visible subgraph
    const adjOut = new Map();
    const adjIn = new Map();
    for (const n of visibleNodes) {
      adjOut.set(n.id, []);
      adjIn.set(n.id, []);
    }
    for (const e of edges) {
      adjOut.get(e.from).push(e);
      adjIn.get(e.to).push(e);
    }

    // 2. Topological left-to-right column assignment (cycle-safe)
    const colOf = new Map();
    for (const n of visibleNodes) colOf.set(n.id, n.baseCol);

    if (edges.length > 0) {
      // Relax edges up to 5 passes so prerequisites stay left of dependents
      const maxCol = 4;
      for (let pass = 0; pass < 5; pass++) {
        let changed = false;
        for (const e of edges) {
          const fc = colOf.get(e.from);
          const tc = colOf.get(e.to);
          if (tc <= fc && fc < maxCol) {
            colOf.set(e.to, fc + 1);
            changed = true;
          }
        }
        if (!changed) break;
      }
    }

    // Compact used columns to 0..K-1
    const usedCols = Array.from(new Set(visibleNodes.map((n) => colOf.get(n.id)))).sort((a, b) => a - b);
    const colRemap = new Map(usedCols.map((c, idx) => [c, idx]));
    const columns = usedCols.map(() => []);
    for (const n of visibleNodes) {
      const ci = colRemap.get(colOf.get(n.id));
      n.col = ci;
      columns[ci].push(n);
    }

    // Sort each column: connected nodes first (by degree desc), then isolated alphabetically
    columns.forEach((col) => {
      col.sort((a, b) => {
        const aDeg = adjIn.get(a.id).length + adjOut.get(a.id).length;
        const bDeg = adjIn.get(b.id).length + adjOut.get(b.id).length;
        if (aDeg > 0 !== bDeg > 0) return aDeg > 0 ? -1 : 1;
        if (bDeg !== aDeg) return bDeg - aDeg;
        return a.title.localeCompare(b.title);
      });
    });

    // Barycenter crossing-reduction passes (connected nodes only, preserving isolated at bottom)
    const rowIdx = new Map();
    const syncRowIdx = () => columns.forEach((col) => col.forEach((n, i) => rowIdx.set(n.id, i)));
    syncRowIdx();
    for (let pass = 0; pass < 3; pass++) {
      for (let ci = 1; ci < columns.length; ci++) {
        columns[ci].sort((a, b) => {
          const aConn = adjIn.get(a.id).length + adjOut.get(a.id).length > 0;
          const bConn = adjIn.get(b.id).length + adjOut.get(b.id).length > 0;
          if (aConn !== bConn) return aConn ? -1 : 1;
          const avg = (n) => {
            const ins = adjIn.get(n.id);
            if (!ins.length) return rowIdx.get(n.id);
            return ins.reduce((s, e) => s + (rowIdx.get(e.from) ?? 0), 0) / ins.length;
          };
          return avg(a) - avg(b) || a.title.localeCompare(b.title);
        });
        syncRowIdx();
      }
      for (let ci = columns.length - 2; ci >= 0; ci--) {
        columns[ci].sort((a, b) => {
          const aConn = adjIn.get(a.id).length + adjOut.get(a.id).length > 0;
          const bConn = adjIn.get(b.id).length + adjOut.get(b.id).length > 0;
          if (aConn !== bConn) return aConn ? -1 : 1;
          const avg = (n) => {
            const outs = adjOut.get(n.id);
            if (!outs.length) return rowIdx.get(n.id);
            return outs.reduce((s, e) => s + (rowIdx.get(e.to) ?? 0), 0) / outs.length;
          };
          return avg(a) - avg(b) || a.title.localeCompare(b.title);
        });
        syncRowIdx();
      }
    }

    // 3. Compute crisp SVG geometry
    const colCount = Math.max(1, columns.length);
    const cardW = colCount <= 2 ? 270 : colCount === 3 ? 240 : 216;
    const cardH = 62;
    const colGap = colCount <= 2 ? 120 : colCount === 3 ? 96 : 82;
    const rowGap = 16;
    const padX = 24;
    const headerH = 38;
    const padBot = 24;

    const maxRows = Math.max(1, ...columns.map((c) => c.length));
    const naturalW = padX * 2 + colCount * cardW + Math.max(0, colCount - 1) * colGap;
    const svgW = Math.max(760, naturalW);
    // Distribute columns evenly if svgW > naturalW
    const extraW = svgW - naturalW;
    const startX = padX + (colCount === 1 ? extraW / 2 : 0);
    const effColGap = colCount > 1 ? colGap + extraW / (colCount - 1) : 0;
    const bodyH = maxRows * cardH + Math.max(0, maxRows - 1) * rowGap;
    const svgH = headerH + bodyH + padBot;

    const colHeaderLabel = (col, ci) => {
      const kinds = new Set(col.map((n) => n.kind));
      if (kinds.size === 1) {
        return say(`${col[0].kind}s`, { count: col.length });
      }
      if (ci === 0) return say('upstreamRoots', { count: col.length });
      if (ci === colCount - 1) return say('downstreamUnlocks', { count: col.length });
      return say('stage', { number: ci + 1, count: col.length });
    };

    // Position nodes (vertically centered per column when sparse) & assign varied muted categorical colours
    const DEP_PALETTE = [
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
    const pos = new Map();
    const nodeColorIdx = new Map();
    columns.forEach((col, ci) => {
      const colH = col.length * cardH + Math.max(0, col.length - 1) * rowGap;
      const yOffset = headerH + Math.round((bodyH - colH) / 2);
      const x = Math.round(startX + ci * (cardW + effColGap));
      col.forEach((n, ri) => {
        const y = yOffset + ri * (cardH + rowGap);
        pos.set(n.id, { x, y, w: cardW, h: cardH, col: ci });
        nodeColorIdx.set(n.id, (ri + ci * 3) % DEP_PALETTE.length);
      });
    });
    const nodeCatColor = (id) => DEP_PALETTE[nodeColorIdx.get(id) ?? 0];

    // Active selection trace
    const selId = st3.selectedDepId && visibleIds.has(st3.selectedDepId) ? st3.selectedDepId : null;
    const trace = traceDepChain(selId, adjOut, adjIn);
    const hasSel = Boolean(selId);

    // 4. Build SVG with <defs> arrowheads, column headers, edges layer (BEHIND), and nodes layer (FRONT)
    const seq = ++depSvgSeq;
    const svg = svgEl('svg', {
      class: 'dep-svg',
      viewBox: `0 0 ${svgW} ${svgH}`,
      role: 'img',
      'aria-label': say('dependencyGraphNodes', { nodes: visibleNodes.length, links: edges.length }),
    });
    svg.style.minWidth = `${Math.min(svgW, 720)}px`;

    const defs = svgEl('defs');
    const addMarker = (id, fill) => {
      const m = svgEl('marker', {
        id,
        viewBox: '0 0 10 8',
        refX: '8.5',
        refY: '4',
        markerWidth: '7',
        markerHeight: '6',
        orient: 'auto-start-reverse',
      });
      m.appendChild(svgEl('path', { d: 'M0,0.8 L9,4 L0,7.2 Z', fill }));
      defs.appendChild(m);
    };
    addMarker(`dep-arr-muted-${seq}`, 'var(--tk-line)');
    addMarker(`dep-arr-brand-${seq}`, 'var(--tk-brand)');
    addMarker(`dep-arr-up-${seq}`, 'var(--tk-warn)');
    addMarker(`dep-arr-dn-${seq}`, 'var(--tk-ok)');
    DEP_PALETTE.forEach((col, cIdx) => addMarker(`dep-arr-cat-${cIdx}-${seq}`, col));
    svg.appendChild(defs);

    // Subtle column backdrop bands & headers
    const bgLayer = svgEl('g', { class: 'dep-cols' });
    columns.forEach((col, ci) => {
      const x = Math.round(startX + ci * (cardW + effColGap));
      bgLayer.appendChild(
        svgEl('rect', {
          x: x - 8,
          y: 4,
          width: cardW + 16,
          height: svgH - 12,
          rx: 12,
          fill: 'var(--tk-well)',
          opacity: 0.45,
        }),
      );
      const hdr = svgEl('text', {
        x: x + 4,
        y: 24,
        fill: 'var(--tk-muted)',
        'font-size': 11,
        'font-weight': 700,
        'letter-spacing': '0.04em',
      });
      hdr.textContent = colHeaderLabel(col, ci).toUpperCase();
      bgLayer.appendChild(hdr);
    });
    svg.appendChild(bgLayer);

    // Edges layer (drawn BEFORE nodes so lines never obscure cards)
    const edgeLayer = svgEl('g', { class: 'dep-edges' });
    const edgeEls = new Map();

    // Compute per-node port offsets so multiple edges fan cleanly instead of stacking
    const outPortIdx = new Map();
    const inPortIdx = new Map();
    edges.forEach((e) => {
      const fp = pos.get(e.from);
      const tp = pos.get(e.to);
      if (!fp || !tp) return;
      const outTotal = adjOut.get(e.from).length;
      const inTotal = adjIn.get(e.to).length;
      const oIdx = outPortIdx.get(e.from) || 0;
      const iIdx = inPortIdx.get(e.to) || 0;
      outPortIdx.set(e.from, oIdx + 1);
      inPortIdx.set(e.to, iIdx + 1);

      const fanSpread = (idx, total) => (total <= 1 ? 0 : (idx / (total - 1) - 0.5) * Math.min(26, (total - 1) * 8));
      const y1 = fp.y + fp.h / 2 + fanSpread(oIdx, outTotal);
      const y2 = tp.y + tp.h / 2 + fanSpread(iIdx, inTotal);

      let d;
      let isBackward = false;
      if (fp.col < tp.col) {
        const x1 = fp.x + fp.w;
        const x2 = tp.x - 2;
        const dx = Math.max(36, (x2 - x1) * 0.48);
        d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      } else if (fp.col === tp.col) {
        const x1 = fp.x + fp.w;
        const x2 = tp.x + tp.w + 2;
        const bow = 32 + Math.min(30, Math.abs(y2 - y1) * 0.12);
        d = `M ${x1} ${y1} C ${x1 + bow} ${y1}, ${x2 + bow} ${y2}, ${x2} ${y2}`;
      } else {
        isBackward = true;
        const x1 = fp.x;
        const x2 = tp.x + tp.w + 2;
        const midY = Math.max(fp.y + fp.h, tp.y + tp.h) + 26;
        d = `M ${x1} ${y1} C ${x1 - 36} ${midY}, ${x2 + 36} ${midY}, ${x2} ${y2}`;
      }

      const isUp = trace.upEdges.has(e.idx);
      const isDn = trace.downEdges.has(e.idx);
      const isHit = isUp || isDn;
      const fromCatIdx = nodeColorIdx.get(e.from) ?? 0;
      const stroke = DEP_PALETTE[fromCatIdx];
      const markerId = `dep-arr-cat-${fromCatIdx}-${seq}`;

      const pathCls = [
        'dep-edge',
        hasSel && !isHit ? 'dep-edge-dim' : '',
        isHit ? 'dep-edge-hit' : '',
        isUp ? 'is-up' : '',
        isDn ? 'is-dn' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const path = svgEl('path', {
        class: pathCls,
        d,
        fill: 'none',
        stroke,
        'stroke-width': isHit ? 2.4 : 1.7,
        'stroke-opacity': hasSel ? (isHit ? 0.95 : 0.1) : 0.65,
        'marker-end': `url(#${markerId})`,
        ...(isBackward ? { 'stroke-dasharray': '5 4' } : {}),
      });
      if (e.label) {
        const tip = svgEl('title');
        tip.textContent = `${nodeMap.get(e.from)?.title || e.from} → ${nodeMap.get(e.to)?.title || e.to} (${e.label})`;
        path.appendChild(tip);
      }
      edgeLayer.appendChild(path);
      edgeEls.set(e.idx, path);
    });
    svg.appendChild(edgeLayer);

    // Nodes layer (drawn IN FRONT of edges)
    const nodeLayer = svgEl('g', { class: 'dep-nodes' });
    const nodeEls = new Map();
    const maxChars = Math.max(18, Math.floor((cardW - 30) / 6.7));

    visibleNodes.forEach((n) => {
      const p = pos.get(n.id);
      if (!p) return;
      const isSel = selId === n.id;
      const isUp = trace.upstream.has(n.id);
      const isDn = trace.downstream.has(n.id);
      const isHit = isSel || isUp || isDn;
      const inCount = adjIn.get(n.id).length;
      const outCount = adjOut.get(n.id).length;

      const nodeCls = [
        'dep-node',
        hasSel && !isHit ? 'dep-node-dim' : '',
        isSel ? 'is-sel' : '',
        isUp ? 'is-up' : '',
        isDn ? 'is-dn' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const g = svgEl('g', {
        class: nodeCls,
        tabindex: '0',
        role: 'button',
        'aria-pressed': isSel ? 'true' : 'false',
        'aria-label': say(n.status ? 'withStatus' : 'upstreamDownstream', {
          kind: n.kindLabel,
          title: n.title,
          inCount,
          outCount,
          status: choiceName(n.status),
        }),
      });

      const catCol = nodeCatColor(n.id);
      const borderStroke = isSel ? 'var(--tk-brand)' : catCol;
      const borderWidth = isSel ? 2.6 : isUp || isDn ? 2.2 : 1.4;
      const accentColor = catCol;

      // Card body
      g.appendChild(
        svgEl('rect', {
          class: 'dep-box',
          x: p.x,
          y: p.y,
          width: p.w,
          height: p.h,
          rx: 10,
          fill: 'var(--tk-card)',
          stroke: borderStroke,
          'stroke-width': borderWidth,
        }),
      );

      // Left status/trace accent bar
      g.appendChild(
        svgEl('rect', {
          x: p.x + 1,
          y: p.y + 8,
          width: 4,
          height: p.h - 16,
          rx: 2,
          fill: accentColor,
        }),
      );

      // Connection port dots (subtle visual anchor points where Bezier curves attach)
      if (inCount > 0) {
        g.appendChild(
          svgEl('circle', {
            cx: p.x,
            cy: p.y + p.h / 2,
            r: 3.2,
            fill: isUp ? 'var(--tk-warn)' : isDn ? 'var(--tk-ok)' : isSel ? 'var(--tk-brand)' : 'var(--tk-border)',
            stroke: 'var(--tk-card)',
            'stroke-width': 1.2,
          }),
        );
      }
      if (outCount > 0) {
        g.appendChild(
          svgEl('circle', {
            cx: p.x + p.w,
            cy: p.y + p.h / 2,
            r: 3.2,
            fill: catCol,
            stroke: 'var(--tk-card)',
            'stroke-width': 1.2,
          }),
        );
      }

      // Top metadata row: kind + status (left), degree pill (right)
      const metaLeft = svgEl('text', {
        x: p.x + 13,
        y: p.y + 17,
        fill: isSel ? 'var(--tk-brand)' : isUp ? 'var(--tk-warn)' : isDn ? 'var(--tk-ok)' : 'var(--tk-muted)',
        'font-size': 9.5,
        'font-weight': 700,
        'letter-spacing': '0.03em',
      });
      const statusPart = n.status ? ` · ${choiceName(n.status).slice(0, 14)}` : '';
      metaLeft.textContent = `${n.kindLabel.toUpperCase()}${statusPart}`;
      g.appendChild(metaLeft);

      if (inCount > 0 || outCount > 0) {
        const degText = svgEl('text', {
          x: p.x + p.w - 10,
          y: p.y + 17,
          'text-anchor': 'end',
          fill: 'var(--tk-muted)',
          'font-size': 9.5,
          'font-weight': 600,
        });
        degText.textContent = `${inCount ? '←' + inCount : ''}${inCount && outCount ? ' ' : ''}${outCount ? outCount + '→' : ''}`;
        g.appendChild(degText);
      }

      // Wrapped 2-line title (never overflows card width)
      const lines = wrapLines(n.title, maxChars, 2);
      const titleEl = svgEl('text', {
        x: p.x + 13,
        y: lines.length === 1 ? p.y + 39 : p.y + 33,
        fill: 'var(--tk-ink)',
        'font-size': 11.5,
        'font-weight': 600,
      });
      lines.forEach((line, idx) => {
        const ts = svgEl('tspan', { x: p.x + 13, dy: idx === 0 ? 0 : 14 });
        ts.textContent = line;
        titleEl.appendChild(ts);
      });
      g.appendChild(titleEl);

      // Native hover tooltip with full context
      const tip = svgEl('title');
      tip.textContent = [
        n.title,
        [
          say('type', { kind: n.kindLabel }),
          n.status && say('withThisStatus', { status: choiceName(n.status) }),
          n.owner && say('withOwner', { owner: n.owner }),
        ]
          .filter(Boolean)
          .join(' · '),
        say('linksUpstreamPrerequisite', { inCount, outCount }),
        say('clickTraceChain'),
      ].join('\n');
      g.appendChild(tip);

      // Hover spotlight (only when no node is locked through click)
      g.onmouseenter = () => {
        if (hasSel) return;
        const hTrace = traceDepChain(n.id, adjOut, adjIn);
        svg.classList.add('dep-hover-active');
        g.classList.add('dep-hover-hit');
        hTrace.upstream.forEach((id) => {
          const el = nodeEls.get(id);
          if (el) el.classList.add('dep-hover-hit', 'dep-hover-up');
        });
        hTrace.downstream.forEach((id) => {
          const el = nodeEls.get(id);
          if (el) el.classList.add('dep-hover-hit', 'dep-hover-dn');
        });
        hTrace.upEdges.forEach((idx) => {
          const el = edgeEls.get(idx);
          if (el) el.classList.add('dep-hover-hit', 'dep-hover-up');
        });
        hTrace.downEdges.forEach((idx) => {
          const el = edgeEls.get(idx);
          if (el) el.classList.add('dep-hover-hit', 'dep-hover-dn');
        });
      };
      g.onmouseleave = () => {
        if (hasSel) return;
        svg.classList.remove('dep-hover-active');
        svg.querySelectorAll('.dep-hover-hit, .dep-hover-up, .dep-hover-dn').forEach((el) => {
          el.classList.remove('dep-hover-hit', 'dep-hover-up', 'dep-hover-dn');
        });
      };

      const toggleSelect = () => {
        st3.selectedDepId = st3.selectedDepId === n.id ? null : n.id;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      g.onclick = toggleSelect;
      g.ondblclick = (ev) => {
        ev.stopPropagation();
        if (onSelect) onSelect(n.store, n.rec);
      };
      g.onkeydown = (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          toggleSelect();
        }
      };

      nodeLayer.appendChild(g);
      nodeEls.set(n.id, g);
    });
    svg.appendChild(nodeLayer);

    const wrap = mk('div', 'mm-hill-wrap dep-canvas-wrap');
    wrap.appendChild(svg);
    const cnav = window.__TK_CONTAINER_NAV__;
    if (cnav && typeof cnav.attachContainerNav === 'function') {
      cnav.attachContainerNav(wrap, {
        label: say('dependencyGraph2'),
        contentEl: svg,
        fullscreenEl: wrap,
        legend: [
          { kind: 'dot', color: '#f59e0b', label: say('upstreamPrerequisite') },
          { kind: 'dot', color: 'var(--tk-brand)', label: say('selectedNode') },
          { kind: 'dot', color: '#10b981', label: say('downstreamUnlock') },
          { kind: 'dot', color: '#e11d48', label: say('blockedRisk') },
        ],
        hints: [say('clickNodeTrace2'), say('doubleClickNode'), say('ctrlScrollZoom'), say('fullScreenEsc')],
      });
    }
    card.appendChild(wrap);

    if (edges.length === 0) {
      card.appendChild(mk('p', 'mm-sub dep-empty-hint', say('noDependencyLinks')));
    }

    // 5. Selection Trace Inspector Bar (only when a node is selected)
    if (selId && nodeMap.has(selId)) {
      const selNode = nodeMap.get(selId);
      const insp = mk('div', 'atlas-inspector dep-inspector');

      const top = mk('div', 'dep-insp-head');
      const topLeft = mk('div', 'dep-insp-title');
      topLeft.appendChild(mk('span', 'mm-badge brand', selNode.kindLabel));
      topLeft.appendChild(mk('strong', '', selNode.title));
      if (selNode.status)
        topLeft.appendChild(
          mk('span', `mm-badge ${selNode.tone === 'brand' ? '' : selNode.tone}`, choiceName(selNode.status)),
        );
      if (selNode.owner) topLeft.appendChild(mk('span', 'mm-sub', say('withOwner', { owner: selNode.owner })));
      top.appendChild(topLeft);

      const topBtns = mk('div', 'mm-icon-group');
      if (onSelect) {
        const openBtn = mk('button', 'mm-icon-btn active', say('openDetails'));
        openBtn.type = 'button';
        openBtn.onclick = () => onSelect(selNode.store, selNode.rec);
        topBtns.appendChild(openBtn);
      }
      const closeBtn = mk('button', 'mm-icon-btn', say('clear'));
      closeBtn.type = 'button';
      closeBtn.onclick = () => {
        st3.selectedDepId = null;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      topBtns.appendChild(closeBtn);
      top.appendChild(topBtns);
      insp.appendChild(top);

      const grid = mk('div', 'atlas-inspector-grid');
      const mkChainBox = (heading, cls, ids) => {
        const box = mk('div', 'dep-insp-col');
        box.appendChild(mk('div', `dep-insp-label ${cls}`, `${heading} (${ids.size})`));
        const list = mk('div', 'dep-chip-list');
        if (ids.size === 0) {
          list.appendChild(mk('span', 'mm-sub', say('none')));
        } else {
          for (const id of ids) {
            const target = nodeMap.get(id);
            if (!target) continue;
            const chip = mk('button', `atlas-gap-chip dep-chain-chip ${cls}`, target.title);
            chip.type = 'button';
            chip.onclick = () => {
              st3.selectedDepId = target.id;
              if (window.__TK_RERENDER__) window.__TK_RERENDER__();
            };
            list.appendChild(chip);
          }
        }
        box.appendChild(list);
        return box;
      };

      grid.appendChild(mkChainBox(say('upstreamPrerequisites'), 'is-up', trace.upstream));
      grid.appendChild(mkChainBox(say('downstreamUnlocks2'), 'is-dn', trace.downstream));
      insp.appendChild(grid);
      card.appendChild(insp);
    }

    return card;
  }

  window.__TK_STAGE3__ = {
    renderGanttPlanCard,
    renderMasterTasksCard,
    renderDepsGraphCard,
  };
})();
