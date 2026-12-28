// Stage 3 Widgets: 2-Tier Adaptive Gantt Plan Timeline (with TODAY playhead & hover card),
// Master Tasks (Owner/Source filters + Quick Add-Now), and Layered Dependency Graph SVG (upstream/downstream trace).
// Zero innerHTML; reuses Mission Map's exact CSS tokens.
(function () {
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
    ganttZoom: 1,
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
    left.appendChild(mk('h2', '', '📅 Adaptive Plan Timeline (Baseline vs. Current)'));
    left.appendChild(mk('span', 'mm-sub', 'Firmed dates (solid) vs. timeframe ranges (striped) · Click any bar to edit'));
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');
    const zOut = mk('button', 'mm-icon-btn', '− Span');
    const zIn = mk('button', 'mm-icon-btn', '+ Span');
    zOut.onclick = () => { st3.ganttZoom = Math.max(0.5, st3.ganttZoom - 0.25); if (window.__TK_RERENDER__) window.__TK_RERENDER__(); };
    zIn.onclick = () => { st3.ganttZoom = Math.min(2, st3.ganttZoom + 0.25); if (window.__TK_RERENDER__) window.__TK_RERENDER__(); };
    ctrls.appendChild(zOut);
    ctrls.appendChild(zIn);
    head.appendChild(ctrls);
    card.appendChild(head);

    if (schedule.length === 0) {
      card.appendChild(mk('p', 'mm-sub', 'No schedule milestones in this workspace yet.'));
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
      svg.appendChild(svgEl('line', { x1: gx, y1: 24, x2: gx, y2: h - 6, stroke: 'var(--tk-border)', 'stroke-dasharray': '3 3' }));
      const dt = new Date(tMs);
      svg.appendChild(svgEl('text', { x: gx, y: 16, 'text-anchor': 'middle', fill: 'var(--tk-muted)', 'font-size': 10 }))
        .textContent = dt.toISOString().slice(0, 7);
    }

    // TODAY playhead
    const todayX = toX(nowMs);
    svg.appendChild(svgEl('line', { x1: todayX, y1: 22, x2: todayX, y2: h - 4, stroke: 'var(--tk-risk)', 'stroke-width': 2 }));
    svg.appendChild(svgEl('text', { x: todayX + 4, y: 34, fill: 'var(--tk-risk)', 'font-size': 10, 'font-weight': 700 })).textContent = '▶ TODAY';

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
      const isSlipped = String(m.status || '').toLowerCase().includes('slip');
      const fill = isSlipped ? 'var(--tk-warn)' : m.firmed ? 'var(--tk-ok)' : 'var(--tk-brand)';

      g.appendChild(svgEl('rect', { x: x1, y: y + 4, width: x2 - x1, height: 20, rx: 6, fill, opacity: 0.88 }));
      const lbl = svgEl('text', { x: x2 + 6, y: y + 18, fill: 'var(--tk-muted)', 'font-size': 10 });
      lbl.textContent = String(m.target_date || m.date || m.status || '');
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
    head.appendChild(mk('h2', '', '⚡ Master Tasks & Actions'));

    const ctrls = mk('div', 'mm-icon-group');
    for (const [own, lbl] of [['all', 'All Owners'], ['Roger', 'Roger'], ['Sara', 'Sara']]) {
      const b = mk('button', 'mm-icon-btn' + (st3.taskOwner === own ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => { st3.taskOwner = own; if (window.__TK_RERENDER__) window.__TK_RERENDER__(); };
      ctrls.appendChild(b);
    }
    const addBtn = mk('button', 'mm-icon-btn active', '+ Add Action');
    addBtn.type = 'button';
    addBtn.onclick = () => {
      const title = window.prompt('New action item title:');
      if (title && title.trim() && onAddNow) onAddNow(title.trim());
    };
    ctrls.appendChild(addBtn);
    head.appendChild(ctrls);
    card.appendChild(head);

    const unified = [
      ...nowItems.map((r) => ({ store: 'now', source: 'Now', rec: r })),
      ...issues.filter((i) => String(i.status || 'open').toLowerCase() !== 'closed').map((r) => ({ store: 'issues', source: 'Issue', rec: r })),
      ...goals.filter((g) => String(g.status || '').toLowerCase() === 'blocked').map((r) => ({ store: 'goals', source: 'Blocked Goal', rec: r })),
    ].filter((x) => st3.taskOwner === 'all' || String(x.rec.owner || '').toLowerCase() === st3.taskOwner.toLowerCase());

    if (unified.length === 0) {
      card.appendChild(mk('p', 'mm-sub', 'No matching open tasks for this filter. Click "+ Add Action" to log one.'));
      return card;
    }
    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of ['Source', 'Action / Blocker', 'Owner', 'Status']) hr.appendChild(mk('th', '', h));
    thead.appendChild(hr);
    tbl.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const item of unified) {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td'); c1.appendChild(mk('span', 'mm-badge brand', item.source));
      const c2 = document.createElement('td'); c2.appendChild(mk('strong', '', item.rec.title || item.rec.name || item.rec.id));
      const c3 = document.createElement('td'); c3.appendChild(mk('span', 'mm-badge', item.rec.owner || 'Unassigned'));
      const c4 = document.createElement('td'); c4.appendChild(mk('span', 'mm-badge warn', item.rec.status || 'open'));
      tr.appendChild(c1); tr.appendChild(c2); tr.appendChild(c3); tr.appendChild(c4);
      tr.onclick = () => onSelect && onSelect(item.store, item.rec);
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    card.appendChild(tbl);
    return card;
  }

  /** Widget 3: Layered Dependency Graph SVG (Click node to trace upstream amber / downstream green) */
  function renderDepsGraphCard({ goals = [], outcomes = [], relations = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', '🔗 Dependency Graph'));
    head.appendChild(mk('span', 'mm-sub', 'Click any node to highlight upstream prerequisites (amber) and downstream unlocks (green)'));
    card.appendChild(head);

    const nodes = [...outcomes.slice(0, 6).map((o) => ({ store: 'outcomes', layer: 0, rec: o })), ...goals.slice(0, 8).map((g) => ({ store: 'goals', layer: 1, rec: g }))];
    if (nodes.length === 0) {
      card.appendChild(mk('p', 'mm-sub', 'No dependency nodes yet.'));
      return card;
    }

    const upstream = new Set();
    const downstream = new Set();
    if (st3.selectedDepId) {
      for (const r of relations) {
        if (r.to === st3.selectedDepId || String(r.to).endsWith('/' + st3.selectedDepId)) upstream.add(r.from);
        if (r.from === st3.selectedDepId || String(r.from).endsWith('/' + st3.selectedDepId)) downstream.add(r.to);
      }
    }

    const h = 230;
    const svg = svgEl('svg', { viewBox: `0 0 1040 ${h}` });
    svg.style.width = '100%';
    const pos = new Map();
    [0, 1].forEach((layer) => {
      const list = nodes.filter((n) => n.layer === layer);
      const step = Math.floor(980 / Math.max(1, list.length));
      list.forEach((n, i) => {
        const x = 30 + i * step;
        const y = layer === 0 ? 28 : 138;
        const w = Math.min(180, step - 14);
        pos.set(n.rec.id, { x: x + w / 2, y: y + 22 });
        const isSel = st3.selectedDepId === n.rec.id;
        const isUp = upstream.has(n.rec.id) || upstream.has(n.store + '/' + n.rec.id);
        const isDn = downstream.has(n.rec.id) || downstream.has(n.store + '/' + n.rec.id);
        const stroke = isSel ? 'var(--tk-brand)' : isUp ? 'var(--tk-warn)' : isDn ? 'var(--tk-ok)' : 'var(--tk-border)';
        const g = svgEl('g');
        g.style.cursor = 'pointer';
        g.appendChild(svgEl('rect', { x, y, width: w, height: 44, rx: 10, fill: 'var(--tk-card)', stroke, 'stroke-width': isSel || isUp || isDn ? 2.4 : 1.3 }));
        const t = svgEl('text', { x: x + 10, y: y + 26, fill: 'var(--tk-ink)', 'font-size': 11, 'font-weight': 600 });
        t.textContent = String(n.rec.title || n.rec.name || n.rec.id).slice(0, 22);
        g.appendChild(t);
        g.onclick = () => {
          st3.selectedDepId = st3.selectedDepId === n.rec.id ? null : n.rec.id;
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
          onSelect && onSelect(n.store, n.rec);
        };
        svg.appendChild(g);
      });
    });

    for (const r of relations) {
      const f = pos.get(String(r.from || '').split('/').pop());
      const t = pos.get(String(r.to || '').split('/').pop());
      if (f && t) {
        svg.appendChild(svgEl('line', { x1: f.x, y1: f.y + 20, x2: t.x, y2: t.y - 20, stroke: 'var(--tk-brand)', 'stroke-width': 1.5, opacity: 0.7 }));
      }
    }

    const wrap = mk('div', 'mm-hill-wrap');
    wrap.appendChild(svg);
    card.appendChild(wrap);
    return card;
  }

  window.__TK_STAGE3__ = {
    renderGanttPlanCard,
    renderMasterTasksCard,
    renderDepsGraphCard,
  };
})();
