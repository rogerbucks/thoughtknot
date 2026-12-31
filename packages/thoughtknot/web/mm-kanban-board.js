// Kanban Board Map: Interactive multi-store execution board for Plan & Execute.
// Supports pivoting columns by curated fields (Status, Owner, Priority, Horizon,
// Trust Status, Store) OR any auto-detected categorical field on loaded records.
// Zero innerHTML; uses Mission Map CSS tokens; supports drag-and-drop, keyboard
// column moves, owner/store filters, swimlane grouping, WIP limits, and Full Screen.
// Zero hardcoded personal data: owners, columns, and cards come strictly from live records.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmKanbanBoard', {
    backlog: 'Backlog',
    upNext: 'Up Next',
    progress: 'In Progress',
    blocked: 'Blocked',
    done: 'Done',
    statusWorkflow: 'Status (Workflow)',
    owner: 'Owner',
    priority: 'Priority',
    horizonQuarter: 'Horizon / Quarter',
    trustStatus: 'Trust Status',
    storeTypeRead: 'Store / Type (read-only)',
    highCritical: 'High / Critical',
    medium: 'Medium',
    low: 'Low',
    unset: 'Unset',
    notChecked: 'Not Checked',
    myLink: 'My Link',
    workingTrusted: 'Working · Trusted',
    officialHumanConfirm: 'Official (Human Confirm)',
    now: 'Now',
    goal: 'Goal',
    issue: 'Issue',
    outcome: 'Outcome',
    unassigned: 'Unassigned',
    unscheduled: 'Unscheduled',
    closeEsc: '✕ Close (Esc)',
    move: 'Move to {label}',
    move2: 'Move {title} to {label}',
    projectKanbanBoard: 'Project Kanban Board',
    addCard: 'Add card in {label}',
    cardTitle: 'Card title',
    addCard2: 'Add Card',
    noCards: 'No cards',
    dropCardsHere: 'Drop cards here',
    projectKanbanBoard2: '📋 Project Kanban Board Map',
    pivotColumnsStatus:
      'Pivot columns by Status, Owner, Priority, Horizon, Trust, or any detected field · Drag or use ◀/▶ to update',
    kanbanColumnsField: 'Kanban columns field',
    columns: 'Columns By',
    columns2: 'Columns: {label}',
    detectedRecordFields: 'Detected Record Fields',
    field: 'Field: {label}',
    all: 'All ({count})',
    now2: '⚡ Now',
    goals: '🎯 Goals',
    issues: '🔥 Issues',
    outcomes: '🏁 Outcomes',
    filterKanbanOwner: 'Filter Kanban by owner',
    allOwners: 'All Owners',
    groupKanbanSwimlanes: 'Group Kanban swimlanes',
    swimlanesFlat: 'Swimlanes: Flat',
    swimlanesOwner: 'Swimlanes: By Owner',
    swimlanesStore: 'Swimlanes: By Store',
    cards: '{count} cards',
    kanbanBoard: 'Kanban Board',
    dragCardsSwitch: 'Drag cards or switch grouping above',
    ctrlScrollZoom: '⌘/Ctrl + scroll to zoom board',
    clickReset: 'Click % to reset 100%',
    fitFramesColumns: 'Fit frames columns in view',
    fullScreenEsc: '⤢ Full screen · Esc to exit',
    fullScreen: '⤢ Full Screen',
    untitled: 'Untitled',
  });
  const { choiceName } = window.__TK_WORDS__.names;

  /** Its label is asked for on each draw, so it follows a change of language. */
  const named = (id, word, more) => ({
    id,
    get label() {
      return say(word);
    },
    ...more,
  });
  const KANBAN_LANES = [
    named('backlog', 'backlog', { saveStatus: 'planned', tone: 'brand', wipLimit: 0 }),
    named('ready', 'upNext', { saveStatus: 'open', tone: 'brand', wipLimit: 0 }),
    named('in_progress', 'progress', { saveStatus: 'in_progress', tone: 'warn', wipLimit: 5 }),
    named('blocked', 'blocked', { saveStatus: 'blocked', tone: 'risk', wipLimit: 0 }),
    named('done', 'done', { saveStatus: 'done', tone: 'ok', wipLimit: 0 }),
  ];

  const CURATED_GROUP_FIELDS = [
    named('status', 'statusWorkflow'),
    named('owner', 'owner'),
    named('priority', 'priority'),
    named('horizon', 'horizonQuarter'),
    named('trust_status', 'trustStatus'),
    named('store', 'storeTypeRead'),
  ];

  const PRIORITY_COLUMNS = [
    named('high', 'highCritical', { tone: 'risk', patch: { priority: 'high' } }),
    named('medium', 'medium', { tone: 'warn', patch: { priority: 'medium' } }),
    named('low', 'low', { tone: 'ok', patch: { priority: 'low' } }),
    named('unset', 'unset', { tone: 'brand', patch: { priority: '' } }),
  ];

  const TRUST = { unchecked: 'not checked', mine: 'my link' };
  // eslint-disable-next-line thoughtknot/words-in-a-list -- how older records say so, compared and never shown
  const NONE = { owner: 'Unassigned', horizon: 'Unscheduled', other: 'Unset' };
  const TRUST_COLUMNS = [
    named(TRUST.unchecked, 'notChecked', { tone: 'warn', patch: { trust_status: TRUST.unchecked }, readOnly: false }),
    named(TRUST.mine, 'myLink', { tone: 'brand', patch: { trust_status: TRUST.mine }, readOnly: false }),
    named('working', 'workingTrusted', { tone: 'info', patch: { trust_status: 'working' }, readOnly: false }),
    named('official', 'officialHumanConfirm', { tone: 'ok', patch: null, readOnly: true }),
  ];

  const STORE_WORDS = { now: 'now', goals: 'goal', issues: 'issue', outcomes: 'outcome' };
  const storeLabel = (store) => (STORE_WORDS[store] ? say(STORE_WORDS[store]) : store);
  /** What a card has in a field, or '' for nothing. `none` is how older records say so. */
  const valueIn = (raw, none) => {
    const value = String(raw ?? '').trim();
    return value === none ? '' : value;
  };
  /** By name, with nothing at the end. */
  const byName = (a, b) => (a && b ? a.localeCompare(b) : a ? -1 : b ? 1 : 0);

  const IGNORED_DETECT_KEYS = new Set([
    'id',
    'rev',
    'etag',
    'topic',
    'store',
    'title',
    'name',
    'summary',
    'note',
    'why',
    'body',
    'text',
    'detail',
    'description',
    'mitigation',
    'rationale',
    'tradeoff',
    'tradeoffs',
    'status',
    'kanban_lane',
    'lifecycle_status',
    'owner',
    'priority',
    'severity',
    'horizon',
    'quarter',
    'timeframe',
    'trust_status',
    'spans',
    'pts',
    'x',
    'y',
    'due',
    'date',
    'target_date',
    'start_date',
    'end_date',
    'created_at',
    'updated_at',
    'decided_at',
    'renewal_date',
    'expires_at',
    'url',
    'href',
    'hill_pos',
    'progress',
    'outcome_id',
    'outcome_ids',
    'goal_ids',
  ]);

  const kbState = {
    groupBy: 'status', // curated id or auto-detected custom field key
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

  function classifyPriority(rec) {
    const raw = String((rec && (rec.priority || rec.severity)) || '')
      .trim()
      .toLowerCase();
    if (['high', 'critical', 'p0', 'p1', 'urgent'].includes(raw)) return 'high';
    if (['medium', 'med', 'p2', 'normal'].includes(raw)) return 'medium';
    if (['low', 'minor', 'p3', 'p4'].includes(raw)) return 'low';
    return 'unset';
  }

  function classifyTrust(rec) {
    const raw = String((rec && rec.trust_status) || '')
      .trim()
      .toLowerCase();
    if (raw === 'official') return 'official';
    if (raw === 'working') return 'working';
    return raw === TRUST.mine ? TRUST.mine : TRUST.unchecked;
  }

  function formatFieldLabel(key) {
    return String(key || '')
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  function detectKanbanFields(records) {
    const valueSets = new Map();
    for (const item of records || []) {
      const rec = item && item.rec ? item.rec : item;
      if (!rec || typeof rec !== 'object') continue;
      for (const [k, v] of Object.entries(rec)) {
        if (IGNORED_DETECT_KEYS.has(k) || k.startsWith('_')) continue;
        if (v === null || v === undefined || typeof v === 'object') continue;
        const str = String(v).trim();
        if (!str || str.length > 40) continue;
        if (/^https?:\/\//i.test(str) || /^\d{4}-\d{2}-\d{2}T/.test(str)) continue;
        if (!valueSets.has(k)) valueSets.set(k, new Set());
        valueSets.get(k).add(str);
      }
    }
    const detected = [];
    for (const [k, set] of valueSets.entries()) {
      if (set.size >= 1 && set.size <= 12) {
        detected.push({ id: k, label: formatFieldLabel(k) + ' (' + set.size + ')' });
      }
    }
    detected.sort((a, b) => a.id.localeCompare(b.id));
    return detected;
  }

  function buildKanbanColumns(cards, groupBy = 'status') {
    const field = String(groupBy || 'status');

    if (field === 'status') {
      return {
        field,
        columns: KANBAN_LANES.map((l) => ({
          id: l.id,
          label: l.label,
          tone: l.tone,
          wipLimit: l.wipLimit,
          readOnly: false,
          patch: { status: l.saveStatus, kanban_lane: l.id },
          cards: cards.filter((c) => c.lane === l.id),
        })),
      };
    }

    if (field === 'priority') {
      return {
        field,
        columns: PRIORITY_COLUMNS.map((p) => ({
          id: p.id,
          label: p.label,
          tone: p.tone,
          wipLimit: 0,
          readOnly: false,
          patch: p.patch,
          cards: cards.filter((c) => classifyPriority(c.rec) === p.id),
        })),
      };
    }

    if (field === 'trust_status') {
      return {
        field,
        columns: TRUST_COLUMNS.map((t) => ({
          id: t.id,
          label: t.label,
          tone: t.tone,
          wipLimit: 0,
          readOnly: t.readOnly,
          patch: t.patch,
          cards: cards.filter((c) => classifyTrust(c.rec) === t.id),
        })),
      };
    }

    if (field === 'store') {
      return {
        field,
        columns: ['now', 'goals', 'issues', 'outcomes'].map((st) => ({
          id: st,
          label: storeLabel(st),
          tone: st === 'issues' ? 'risk' : st === 'outcomes' ? 'ok' : 'brand',
          wipLimit: 0,
          readOnly: true,
          patch: null,
          cards: cards.filter((c) => c.store === st),
        })),
      };
    }

    // One column for each value that the cards have, and one for the cards without.
    const byValue = (valueOf, key, none) => {
      const values = Array.from(new Set(cards.map(valueOf))).sort(byName);
      if (values.length === 0) values.push('');
      return {
        field,
        columns: values.map((value) => ({
          id: value,
          label: value || say(none),
          tone: value ? 'brand' : 'warn',
          wipLimit: 0,
          readOnly: false,
          patch: { [key]: value },
          cards: cards.filter((c) => valueOf(c) === value),
        })),
      };
    };
    if (field === 'owner') return byValue((c) => c.owner, 'owner', 'unassigned');
    if (field === 'horizon') {
      const when = (c) => valueIn(c.rec && (c.rec.horizon || c.rec.quarter || c.rec.timeframe), NONE.horizon);
      return byValue(when, 'horizon', 'unscheduled');
    }
    // A field of the record that was found by itself.
    return byValue((c) => valueIn(c.rec && c.rec[field], NONE.other), field, 'unset');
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
      owner: valueIn(rec.owner, NONE.owner),
      title: String(rec.title || rec.name || rec.id || say('untitled')),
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
    const closeBtn = mk('button', 'mm-icon-btn', say('closeEsc'));
    closeBtn.type = 'button';
    closeBtn.onclick = () => dlg.close();
    head.appendChild(closeBtn);
    dlg.appendChild(head);
    dlg.appendChild(buildBoardFn());
    dlg.showModal();
  }

  function applyMove(targetCol, store, rec, { onMoveField, onMoveStatus }) {
    if (!targetCol || targetCol.readOnly || !targetCol.patch) return;
    if (onMoveField) {
      onMoveField(store, rec, targetCol.patch, targetCol.label);
    } else if (onMoveStatus && targetCol.patch.status) {
      onMoveStatus(store, rec, targetCol.patch.status, targetCol.id);
    }
  }

  function buildCardNode(cardItem, colIdx, columns, { onSelect, onMoveField, onMoveStatus }) {
    const col = columns[colIdx];
    const canDrag = !col.readOnly && Boolean(onMoveField || onMoveStatus);
    const art = mk('article', 'kb-card');
    art.setAttribute('role', 'listitem');
    art.draggable = canDrag;

    if (canDrag) {
      art.addEventListener('dragstart', (ev) => {
        kbState.dragPayload = { store: cardItem.store, rec: cardItem.rec, fromColId: col.id };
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
    }

    const top = mk('div', 'kb-card-top');
    top.appendChild(mk('span', 'mm-badge brand', storeLabel(cardItem.store)));
    if (cardItem.priority) {
      const pLow = cardItem.priority.toLowerCase();
      const pTone = ['high', 'critical', 'p0', 'p1'].includes(pLow)
        ? 'risk'
        : ['medium', 'p2'].includes(pLow)
          ? 'warn'
          : '';
      top.appendChild(mk('span', 'mm-badge' + (pTone ? ' ' + pTone : ''), choiceName(cardItem.priority)));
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
    meta.appendChild(mk('span', 'kb-chip', cardItem.owner || say('unassigned')));
    if (cardItem.due) meta.appendChild(mk('span', 'kb-chip', '📅 ' + cardItem.due));
    foot.appendChild(meta);

    if (canDrag) {
      const movers = mk('div', 'kb-card-movers');
      const prevCol = colIdx > 0 ? columns[colIdx - 1] : null;
      const nextCol = colIdx < columns.length - 1 ? columns[colIdx + 1] : null;
      if (prevCol && !prevCol.readOnly && prevCol.patch) {
        const prevBtn = mk('button', 'kb-move-btn', '◀');
        prevBtn.type = 'button';
        prevBtn.title = say('move', { label: prevCol.label });
        prevBtn.setAttribute('aria-label', say('move2', { title: cardItem.title, label: prevCol.label }));
        prevBtn.onclick = (ev) => {
          ev.stopPropagation();
          applyMove(prevCol, cardItem.store, cardItem.rec, { onMoveField, onMoveStatus });
        };
        movers.appendChild(prevBtn);
      }
      if (nextCol && !nextCol.readOnly && nextCol.patch) {
        const nextBtn = mk('button', 'kb-move-btn', '▶');
        nextBtn.type = 'button';
        nextBtn.title = say('move', { label: nextCol.label });
        nextBtn.setAttribute('aria-label', say('move2', { title: cardItem.title, label: nextCol.label }));
        nextBtn.onclick = (ev) => {
          ev.stopPropagation();
          applyMove(nextCol, cardItem.store, cardItem.rec, { onMoveField, onMoveStatus });
        };
        movers.appendChild(nextBtn);
      }
      foot.appendChild(movers);
    }

    art.appendChild(foot);
    return art;
  }

  function buildBoardColumns(cards, { onSelect, onMoveField, onMoveStatus, onAddCard }) {
    const { columns } = buildKanbanColumns(cards, kbState.groupBy);
    const board = mk('div', 'kb-board');
    board.setAttribute('role', 'region');
    board.setAttribute('aria-label', say('projectKanbanBoard'));
    board.style.setProperty('--kb-cols', String(Math.max(1, Math.min(6, columns.length))));

    columns.forEach((lane, colIdx) => {
      const laneCards = lane.cards;
      const overWip = lane.wipLimit > 0 && laneCards.length > lane.wipLimit;

      const col = mk('section', 'kb-col' + (overWip ? ' is-over-wip' : ''));
      col.dataset.lane = lane.id;

      if (!lane.readOnly && lane.patch) {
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
          if (!payload || payload.fromColId === lane.id) return;
          applyMove(lane, payload.store, payload.rec, { onMoveField, onMoveStatus });
        });
      }

      const colHead = mk('div', 'kb-col-head');
      const titleWrap = mk('div', 'kb-col-title-wrap');
      titleWrap.appendChild(mk('span', 'kb-lane-dot tone-' + lane.tone));
      titleWrap.appendChild(mk('h3', 'kb-col-title', lane.label));
      const countText = lane.wipLimit > 0 ? laneCards.length + '/' + lane.wipLimit : String(laneCards.length);
      titleWrap.appendChild(mk('span', 'mm-badge' + (overWip ? ' risk' : ''), countText));
      colHead.appendChild(titleWrap);

      if (onAddCard && !lane.readOnly) {
        const addBtn = mk('button', 'kb-add-btn', '+');
        addBtn.type = 'button';
        addBtn.title = say('addCard', { label: lane.label });
        addBtn.setAttribute('aria-label', say('addCard', { label: lane.label }));
        addBtn.onclick = async () => {
          if (!window.__TK_PROMPT__) return;
          const title = await window.__TK_PROMPT__({
            title: say('addCard', { label: lane.label }),
            placeholder: say('cardTitle'),
            confirmLabel: say('addCard2'),
            required: true,
          });
          if (title && title.trim()) onAddCard(title.trim(), lane.patch || { status: 'open' }, lane.label);
        };
        colHead.appendChild(addBtn);
      }
      col.appendChild(colHead);

      const list = mk('div', 'kb-col-list');
      list.setAttribute('role', 'list');
      if (laneCards.length === 0) {
        list.appendChild(mk('div', 'kb-empty', lane.readOnly ? say('noCards') : say('dropCardsHere')));
      } else {
        for (const item of laneCards) {
          list.appendChild(buildCardNode(item, colIdx, columns, { onSelect, onMoveField, onMoveStatus }));
        }
      }
      col.appendChild(list);
      board.appendChild(col);
    });

    return board;
  }

  function renderKanbanBoardCard({
    nowItems = [],
    goals = [],
    issues = [],
    outcomes = [],
    relations = [],
    onSelect,
    onMoveField,
    onMoveStatus,
    onAddCard,
  }) {
    const card = mk('section', 'mm-card kb-section');
    const allCards = collectCards({ nowItems, goals, issues, outcomes, relations });
    const detectedFields = detectKanbanFields(allCards);
    const validFieldIds = new Set([...CURATED_GROUP_FIELDS.map((f) => f.id), ...detectedFields.map((f) => f.id)]);
    if (!validFieldIds.has(kbState.groupBy)) kbState.groupBy = 'status';

    const owners = Array.from(new Set(allCards.map((c) => c.owner))).sort(byName);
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
    left.appendChild(mk('h2', '', say('projectKanbanBoard2')));
    left.appendChild(mk('span', 'mm-sub', say('pivotColumnsStatus')));
    head.appendChild(left);

    const ctrls = mk('div', 'mm-icon-group');

    // Columns-by field picker (Curated + Auto-detected)
    const groupSel = mk('select');
    groupSel.setAttribute('aria-label', say('kanbanColumnsField'));
    const curatedGrp = document.createElement('optgroup');
    curatedGrp.label = say('columns');
    for (const f of CURATED_GROUP_FIELDS) {
      const opt = mk('option', '', say('columns2', { label: f.label }));
      opt.value = f.id;
      opt.selected = kbState.groupBy === f.id;
      curatedGrp.appendChild(opt);
    }
    groupSel.appendChild(curatedGrp);
    if (detectedFields.length > 0) {
      const detGrp = document.createElement('optgroup');
      detGrp.label = say('detectedRecordFields');
      for (const f of detectedFields) {
        const opt = mk('option', '', say('field', { label: f.label }));
        opt.value = f.id;
        opt.selected = kbState.groupBy === f.id;
        detGrp.appendChild(opt);
      }
      groupSel.appendChild(detGrp);
    }
    groupSel.onchange = () => {
      kbState.groupBy = groupSel.value;
      if (window.__TK_RERENDER__) window.__TK_RERENDER__();
    };
    ctrls.appendChild(groupSel);

    // Store filter buttons
    for (const [key, lbl] of [
      ['all', say('all', { count: allCards.length })],
      ['now', say('now2')],
      ['goals', say('goals')],
      ['issues', say('issues')],
      ['outcomes', say('outcomes')],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (kbState.storeFilter === key ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        kbState.storeFilter = key;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      ctrls.appendChild(b);
    }

    // Owner filter select
    if (owners.length > 0) {
      const ownSel = mk('select');
      ownSel.setAttribute('aria-label', say('filterKanbanOwner'));
      const allOpt = mk('option', '', say('allOwners'));
      allOpt.value = 'all';
      ownSel.appendChild(allOpt);
      for (const o of owners) {
        const opt = mk('option', '', o || say('unassigned'));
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
    swimSel.setAttribute('aria-label', say('groupKanbanSwimlanes'));
    for (const [val, lbl] of [
      ['none', say('swimlanesFlat')],
      ['owner', say('swimlanesOwner')],
      ['store', say('swimlanesStore')],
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
        body.appendChild(buildBoardColumns(filtered, { onSelect, onMoveField, onMoveStatus, onAddCard }));
        return body;
      }
      const groups = new Map();
      for (const item of filtered) {
        const key = kbState.swimlane === 'owner' ? item.owner || say('unassigned') : storeLabel(item.store);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      }
      if (groups.size === 0) {
        body.appendChild(buildBoardColumns([], { onSelect, onMoveField, onMoveStatus, onAddCard }));
        return body;
      }
      for (const [groupName, groupCards] of groups.entries()) {
        const laneWrap = mk('div', 'kb-swimlane');
        const laneHead = mk('div', 'kb-swimlane-head');
        laneHead.appendChild(mk('strong', '', groupName));
        laneHead.appendChild(mk('span', 'mm-badge', say('cards', { count: groupCards.length })));
        laneWrap.appendChild(laneHead);
        laneWrap.appendChild(buildBoardColumns(groupCards, { onSelect, onMoveField, onMoveStatus, onAddCard }));
        body.appendChild(laneWrap);
      }
      return body;
    };

    const boardBody = buildBody();
    const boardWrap = mk('div', 'tk-cnav-host');
    boardWrap.appendChild(boardBody);
    const cnav = window.__TK_CONTAINER_NAV__;
    if (cnav && typeof cnav.attachContainerNav === 'function') {
      cnav.attachContainerNav(boardWrap, {
        label: say('kanbanBoard'),
        mountEl: ctrls,
        viewportEl: boardWrap,
        contentEl: boardBody,
        placement: 'inline',
        onToggleFullscreen: () => openFullScreen(say('projectKanbanBoard2'), buildBody),
        legend: KANBAN_LANES.map((lane) => ({ kind: 'dot', color: 'var(--tk-brand)', label: lane.label || lane.id })),
        hints: [
          say('dragCardsSwitch'),
          say('ctrlScrollZoom'),
          say('clickReset'),
          say('fitFramesColumns'),
          say('fullScreenEsc'),
        ],
      });
    } else {
      const fsBtn = mk('button', 'mm-icon-btn', say('fullScreen'));
      fsBtn.type = 'button';
      fsBtn.onclick = () => openFullScreen(say('projectKanbanBoard2'), buildBody);
      ctrls.appendChild(fsBtn);
    }

    head.appendChild(ctrls);
    card.appendChild(head);
    card.appendChild(boardWrap);
    return card;
  }

  window.__TK_KANBAN_BOARD__ = {
    KANBAN_LANES,
    CURATED_GROUP_FIELDS,
    classifyKanbanLane,
    detectKanbanFields,
    buildKanbanColumns,
    renderKanbanBoardCard,
  };
})();
