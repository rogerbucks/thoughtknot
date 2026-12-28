// Kanban Board Map: Interactive multi-store execution board for Plan & Execute.
// Zero innerHTML; uses Mission Map CSS tokens; supports drag-and-drop, keyboard
// lane moves, owner/store filters, swimlane grouping, WIP limits, and Full Screen.
// Zero hardcoded personal data: owners and cards are derived strictly from live records.
(function () {
  const KANBAN_LANES = [
    { id: 'backlog', label: 'Backlog', saveStatus: 'planned', tone: 'brand', wipLimit: 0 },
    { id: 'ready', label: 'Up Next', saveStatus: 'open', tone: 'brand', wipLimit: 0 },
    { id: 'in_progress', label: 'In Progress', saveStatus: 'in_progress', tone: 'warn', wipLimit: 5 },
    { id: 'blocked', label: 'Blocked', saveStatus: 'blocked', tone: 'risk', wipLimit: 0 },
    { id: 'done', label: 'Done', saveStatus: 'done', tone: 'ok', wipLimit: 0 },
  ];

  const STORE_LABELS = {
    now: 'Now',
    goals: 'Goal',
    issues: 'Issue',
    outcomes: 'Outcome',
  };

  const kbState = {
    storeFilter: 'all', // 'all' | 'now' | 'goals' | 'issues' | 'outcomes'
    ownerFilter: 'all',
    swimlane: 'none', // 'none' | 'owner' | 'store'
    dragPayload: null,
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function classifyKanbanLane(rec) {
    const raw = String((rec && (rec.kanban_lane || rec.status || rec.lifecycle_status)) || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');

    if (['done', 'complete', 'completed', 'closed', 'resolved', 'archived', 'shipped'].includes(raw)) {
      return 'done';
    }
    if (['blocked', 'waiting', 'paused', 'slipped', 'at_risk', 'gated', 'on_hold', 'stalled'].includes(raw)) {
      return 'blocked';
    }
    if (['in_progress', 'active', 'doing', 'working', 'mitigating', 'watching', 'underway', 'on_track'].includes(raw)) {
      return 'in_progress';
    }
    if (['open', 'ready', 'up_next', 'next', 'todo', 'triage'].includes(raw)) {
      return 'ready';
    }
    if (['planned', 'seed', 'backlog', 'queued', 'not_started', 'draft', 'idea'].includes(raw)) {
      return 'backlog';
    }
    return 'ready';
  }

  function countLinks(recId, store, relations) {
    if (!recId || !Array.isArray(relations) || relations.length === 0) return 0;
    const qualified = store + '/' + recId;
    let count = 0;
    for (const r of relations) {
      const f = String(r.from || '');
      const t = String(r.to || '');
      if (f === recId || t === recId || f === qualified || t === qualified) count += 1;
    }
    return count;
  }

  function collectCards({ nowItems = [], goals = [], issues = [], outcomes = [], relations = [] }) {
    const raw = [
      ...nowItems.map((rec) => ({ store: 'now', rec })),
      ...goals.map((rec) => ({ store: 'goals', rec })),
      ...issues.map((rec) => ({ store: 'issues', rec })),
      ...outcomes.map((rec) => ({ store: 'outcomes', rec })),
    ];
    return raw.map(({ store, rec }) => ({
      store,
      rec,
      lane: classifyKanbanLane(rec),
      owner: String(rec.owner || '').trim() || 'Unassigned',
      title: String(rec.title || rec.name || rec.id || 'Untitled'),
      summary: String(rec.summary || rec.note || rec.why || rec.mitigation || '').trim(),
      due: String(rec.due || rec.target_date || rec.date || '').trim(),
      priority: String(rec.priority || rec.severity || '').trim(),
      linkCount: countLinks(rec.id, store, relations),
    }));
  }

  function openFullScreen(title, buildBoardFn) {
    let dlg = document.getElementById('mmKanbanFsDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'mmKanbanFsDialog';
      dlg.className = 'kb-fs-dialog';
      document.body.appendChild(dlg);
    }
    dlg.textContent = '';
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', title));
    const closeBtn = mk('button', 'mm-icon-btn', '✕ Close (Esc)');
    closeBtn.type = 'button';
    closeBtn.onclick = () => dlg.close();
    head.appendChild(closeBtn);
    dlg.appendChild(head);
    dlg.appendChild(buildBoardFn());
    dlg.showModal();
  }

  function buildCardNode(cardItem, { onSelect, onMoveStatus }) {
    const laneIdx = KANBAN_LANES.findIndex((l) => l.id === cardItem.lane);
    const art = mk('article', 'kb-card');
    art.setAttribute('role', 'listitem');
    art.draggable = true;

    art.addEventListener('dragstart', (ev) => {
      kbState.dragPayload = { store: cardItem.store, rec: cardItem.rec, fromLane: cardItem.lane };
      art.classList.add('is-dragging');
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', cardItem.store + '/' + cardItem.rec.id);
      }
    });
    art.addEventListener('dragend', () => {
      kbState.dragPayload = null;
      art.classList.remove('is-dragging');
    });

    const top = mk('div', 'kb-card-top');
    top.appendChild(mk('span', 'mm-badge brand', STORE_LABELS[cardItem.store] || cardItem.store));
    if (cardItem.priority) {
      const pLow = cardItem.priority.toLowerCase();
      const pTone = ['high', 'critical', 'p0', 'p1'].includes(pLow) ? 'risk' : ['medium', 'p2'].includes(pLow) ? 'warn' : '';
      top.appendChild(mk('span', 'mm-badge' + (pTone ? ' ' + pTone : ''), cardItem.priority));
    }
    if (cardItem.linkCount > 0) {
      top.appendChild(mk('span', 'mm-badge', '🔗 ' + cardItem.linkCount));
    }
    art.appendChild(top);

    const titleBtn = mk('button', 'kb-card-title', cardItem.title);
    titleBtn.type = 'button';
    titleBtn.onclick = () => onSelect && onSelect(cardItem.store, cardItem.rec);
    art.appendChild(titleBtn);

    if (cardItem.summary) {
      art.appendChild(mk('p', 'kb-card-summary', cardItem.summary.slice(0, 110)));
    }

    const foot = mk('div', 'kb-card-foot');
    const meta = mk('div', 'kb-card-meta');
    meta.appendChild(mk('span', 'kb-chip', cardItem.owner));
    if (cardItem.due) meta.appendChild(mk('span', 'kb-chip', '📅 ' + cardItem.due));
    foot.appendChild(meta);

    if (onMoveStatus) {
      const movers = mk('div', 'kb-card-movers');
      if (laneIdx > 0) {
        const prevLane = KANBAN_LANES[laneIdx - 1];
        const prevBtn = mk('button', 'kb-move-btn', '◀');
        prevBtn.type = 'button';
        prevBtn.title = 'Move to ' + prevLane.label;
        prevBtn.setAttribute('aria-label', 'Move ' + cardItem.title + ' to ' + prevLane.label);
        prevBtn.onclick = (ev) => {
          ev.stopPropagation();
          onMoveStatus(cardItem.store, cardItem.rec, prevLane.saveStatus, prevLane.id);
        };
        movers.appendChild(prevBtn);
      }
      if (laneIdx < KANBAN_LANES.length - 1) {
        const nextLane = KANBAN_LANES[laneIdx + 1];
        const nextBtn = mk('button', 'kb-move-btn', '▶');
        nextBtn.type = 'button';
        nextBtn.title = 'Move to ' + nextLane.label;
        nextBtn.setAttribute('aria-label', 'Move ' + cardItem.title + ' to ' + nextLane.label);
        nextBtn.onclick = (ev) => {
          ev.stopPropagation();
          onMoveStatus(cardItem.store, cardItem.rec, nextLane.saveStatus, nextLane.id);
        };
        movers.appendChild(nextBtn);
      }
      foot.appendChild(movers);
    }

    art.appendChild(foot);
    return art;
  }

  function buildBoardColumns(cards, { onSelect, onMoveStatus, onAddCard }) {
    const board = mk('div', 'kb-board');
    board.setAttribute('role', 'region');
    board.setAttribute('aria-label', 'Project Kanban Board');

    for (const lane of KANBAN_LANES) {
      const laneCards = cards.filter((c) => c.lane === lane.id);
      const overWip = lane.wipLimit > 0 && laneCards.length > lane.wipLimit;

      const col = mk('section', 'kb-col' + (overWip ? ' is-over-wip' : ''));
      col.dataset.lane = lane.id;

      col.addEventListener('dragover', (ev) => {
        if (!kbState.dragPayload) return;
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
        col.classList.add('is-drop');
      });
      col.addEventListener('dragleave', (ev) => {
        if (!col.contains(ev.relatedTarget)) col.classList.remove('is-drop');
      });
      col.addEventListener('drop', (ev) => {
        ev.preventDefault();
        col.classList.remove('is-drop');
        const payload = kbState.dragPayload;
        kbState.dragPayload = null;
        if (!payload || payload.fromLane === lane.id) return;
        if (onMoveStatus) onMoveStatus(payload.store, payload.rec, lane.saveStatus, lane.id);
      });

      const colHead = mk('div', 'kb-col-head');
      const titleWrap = mk('div', 'kb-col-title-wrap');
      titleWrap.appendChild(mk('span', 'kb-lane-dot tone-' + lane.tone));
      titleWrap.appendChild(mk('h3', 'kb-col-title', lane.label));
      const countText = lane.wipLimit > 0 ? laneCards.length + '/' + lane.wipLimit : String(laneCards.length);
      titleWrap.appendChild(mk('span', 'mm-badge' + (overWip ? ' risk' : ''), countText));
      colHead.appendChild(titleWrap);

      if (onAddCard) {
        const addBtn = mk('button', 'kb-add-btn', '+');
        addBtn.type = 'button';
        addBtn.title = 'Add card in ' + lane.label;
        addBtn.setAttribute('aria-label', 'Add card in ' + lane.label);
        addBtn.onclick = () => {
          const title = window.prompt('New card title for ' + lane.label + ':');
          if (title && title.trim()) onAddCard(title.trim(), lane.saveStatus, lane.id);
        };
        colHead.appendChild(addBtn);
      }
      col.appendChild(colHead);

      const list = mk('div', 'kb-col-list');
      list.setAttribute('role', 'list');
      if (laneCards.length === 0) {
        list.appendChild(mk('div', 'kb-empty', 'Drop cards here'));
      } else {
        for (const item of laneCards) {
          list.appendChild(buildCardNode(item, { onSelect, onMoveStatus }));
        }
      }
      col.appendChild(list);
      board.appendChild(col);
    }

    return board;
  }

  function renderKanbanBoardCard({
    nowItems = [],
    goals = [],
    issues = [],
    outcomes = [],
    relations = [],
    onSelect,
    onMoveStatus,
    onAddCard,
  }) {
    const card = mk('section', 'mm-card kb-section');
    const allCards = collectCards({ nowItems, goals, issues, outcomes, relations });

    const owners = Array.from(new Set(allCards.map((c) => c.owner))).sort((a, b) => a.localeCompare(b));
    if (kbState.ownerFilter !== 'all' && !owners.includes(kbState.ownerFilter)) {
      kbState.ownerFilter = 'all';
    }

    const filtered = allCards.filter((c) => {
      if (kbState.storeFilter !== 'all' && c.store !== kbState.storeFilter) return false;
      if (kbState.ownerFilter !== 'all' && c.owner !== kbState.ownerFilter) return false;
      return true;
    });

    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', '📋 Project Kanban Board Map'));
    left.appendChild(
      mk(
        'span',
        'mm-sub',
        'Drag cards across lanes or use ◀/▶ buttons to update status · Click any card to inspect',
      ),
    );
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');

    // Store filter buttons
    for (const [key, lbl] of [
      ['all', 'All (' + allCards.length + ')'],
      ['now', '⚡ Now'],
      ['goals', '🎯 Goals'],
      ['issues', '🔥 Issues'],
      ['outcomes', '🏁 Outcomes'],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (kbState.storeFilter === key ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        kbState.storeFilter = key;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(b);
    }

    // Owner select
    if (owners.length > 0) {
      const ownSel = mk('select');
      ownSel.setAttribute('aria-label', 'Filter Kanban by owner');
      const allOpt = mk('option', '', 'All Owners');
      allOpt.value = 'all';
      ownSel.appendChild(allOpt);
      for (const o of owners) {
        const opt = mk('option', '', o);
        opt.value = o;
        opt.selected = kbState.ownerFilter === o;
        ownSel.appendChild(opt);
      }
      ownSel.onchange = () => {
        kbState.ownerFilter = ownSel.value;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(ownSel);
    }

    // Swimlane grouping select
    const swimSel = mk('select');
    swimSel.setAttribute('aria-label', 'Group Kanban swimlanes');
    for (const [val, lbl] of [
      ['none', 'Swimlanes: Flat'],
      ['owner', 'Swimlanes: By Owner'],
      ['store', 'Swimlanes: By Store'],
    ]) {
      const opt = mk('option', '', lbl);
      opt.value = val;
      opt.selected = kbState.swimlane === val;
      swimSel.appendChild(opt);
    }
    swimSel.onchange = () => {
      kbState.swimlane = swimSel.value;
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    ctrls.appendChild(swimSel);

    const buildBody = () => {
      const body = mk('div', 'kb-body');
      if (kbState.swimlane === 'none') {
        body.appendChild(buildBoardColumns(filtered, { onSelect, onMoveStatus, onAddCard }));
        return body;
      }
      const groups = new Map();
      for (const item of filtered) {
        const key = kbState.swimlane === 'owner' ? item.owner : STORE_LABELS[item.store] || item.store;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      }
      if (groups.size === 0) {
        body.appendChild(buildBoardColumns([], { onSelect, onMoveStatus, onAddCard }));
        return body;
      }
      for (const [groupName, groupCards] of groups.entries()) {
        const laneWrap = mk('div', 'kb-swimlane');
        const laneHead = mk('div', 'kb-swimlane-head');
        laneHead.appendChild(mk('strong', '', groupName));
        laneHead.appendChild(mk('span', 'mm-badge', groupCards.length + ' cards'));
        laneWrap.appendChild(laneHead);
        laneWrap.appendChild(buildBoardColumns(groupCards, { onSelect, onMoveStatus, onAddCard }));
        body.appendChild(laneWrap);
      }
      return body;
    };

    const fsBtn = mk('button', 'mm-icon-btn', '⤢ Full Screen');
    fsBtn.type = 'button';
    fsBtn.onclick = () => openFullScreen('📋 Project Kanban Board Map', buildBody);
    ctrls.appendChild(fsBtn);

    head.appendChild(ctrls);
    card.appendChild(head);
    card.appendChild(buildBody());
    return card;
  }

  window.__TK_KANBAN_BOARD__ = {
    KANBAN_LANES,
    classifyKanbanLane,
    renderKanbanBoardCard,
  };
})();
