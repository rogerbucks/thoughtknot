// ThoughtKnot — Authentic Mission Map Executive UI + Canvas/Ink + Publisher + Research.
// Disk-backed hot-reload, zero innerHTML, 100%-width floating cards. A record opens as a page over them.
(function () {
  // The name of a mailbox at the mail service, so it stays as it is.
  // eslint-disable-next-line thoughtknot/words-in-a-list
  const DEFAULT_MAILBOX = 'References';
  const say = window.__TK_WORDS__.wordsFor('mcpApp', {
    figuringCaps: 'FIGURING THINGS OUT',
    makingCaps: 'MAKING IT HAPPEN',
    expiresOn: 'expires {date}',
    allStores: 'All Stores',
    working: 'Working · Trusted',
    testTitle: 'TEST · ThoughtKnot',
    setupNeeded: '⚠ Setup Required',
    setupNeededHow: 'Setup & Repair required before opening your notes',
    sqlcipherOffline: '⚠ SQLCipher Offline',
    sqlcipherOfflineHow: 'SQLCipher is configured but offline',
    localOnly: '⚠ Local workspace',
    localOnlyHow: 'SQLCipher daemon disconnected — using the local workspace',
    vaultLive: 'SQLCipher AES-256 · Live',
    vaultOffline: 'SQLCipher Offline',
    vaultOfflineWhy: 'SQLCipher Offline — {reason}',
    vaultLocal: 'Local workspace (disconnected)',
    snapshots: '{vault} · Snapshots: {number} · Latest: {latest}',
    none: 'none',
    isConfigured: '{service}: Configured ✓',
    isNotSet: '{service}: Not set',
    omlxKeySet: 'oMLX: Key set ✓',
    omlxLocal: 'oMLX: Local',
    mailbox: 'Mailbox: {name}',
    review: '💬 Review ({number})',
    toReviewSnoozed: {
      one: '{count} actionable cluster · {snoozed} snoozed',
      other: '{count} actionable clusters · {snoozed} snoozed',
    },
    toReview: { one: '{count} actionable review cluster', other: '{count} actionable review clusters' },
    history: '🕒 History ({number})',
    counts: '{vault} · {goals} · {outcomes} · {risks} · {issues} · {glossary}',
    live: 'Live encrypted SQLCipher',
    offlineWhy: 'SQLCipher Offline ({reason})',
    localTier: 'Local Tier 2',
    goals: { one: '{count} goal', other: '{count} goals' },
    outcomes: { one: '{count} outcome', other: '{count} outcomes' },
    risks: { one: '{count} risk', other: '{count} risks' },
    issues: { one: '{count} issue', other: '{count} issues' },
    glossary: '{number} glossary',
    tufteDoc: 'Tufte Doc (Margin Notes)',
    magazine: '2-Col Magazine Wrap',
    executiveGrid: 'Executive Grid',
    hill: 'Shape Up Progress Hill',
    hillHow: 'Figuring things out (left) → Making it happen (right) · Click any dot to inspect',
    inspectGoal: 'Inspect goal {name}',
    workBackHow: 'Trace prerequisites backwards from active goals to today.',
    workBack: '⏪ Work-Back Plan',
    hillInkSaved: 'Saved Ink-on-Hill stroke.',
    promotedObjective: 'Promoted objective to mission {id}.',
    addRecord: '+ Add Record',
    newRecord: 'New {kind}',
    noneInTopic: 'No records in this topic yet. Select a store above to add one.',
    noneInStore: 'No records in this store yet. Click "+ Add Record" above to create one.',
    store: 'Store',
    titleName: 'Title / Name',
    statusOwner: 'Status / Owner',
    summaryDetail: 'Summary / Detail',
    inspect: 'Inspect {store} {name}',
    tableRecords: 'Table of records',
    curatedPage: 'Curated Page',
    pickPage: 'Curated Publisher page',
    livePage: 'As it is now',
    privatePart: '🔒 Private dependency — open in Local PWA',
    owner: 'Owner: {owner}',
    inkPoints: { one: 'Canvas Ink ({count} pt)', other: 'Canvas Ink ({count} pts)' },
    inkStrokes: { one: 'Canvas Ink ({count} stroke)', other: 'Canvas Ink ({count} strokes)' },
    item: 'Item',
    trustStatus: 'Trust / Status',
    emptyPage: 'No resolved blocks on this curated page yet.',
    target: 'Target: {date}',
    monthly: 'Monthly: {monthly}',
    amount: 'Amount: {amount}',
    oneOff: 'One-off: {amount}',
    openQuestion: 'Open research question',
    nothingToPublish:
      'No publishable records in this context yet. Add records or switch Context above to Full Mission.',
    loading: 'Loading your notes…',
    queue: 'Research Queue ({open} Open) & Findings ({findings})',
    queueOf: 'Research Queue ({open} / {most} Open) & Findings ({findings})',
    addQuestion: '+ Add Question',
    questionsFull: 'Max 12 open questions reached.',
    newQuestion: 'New research question…',
    noQuestions: 'No research questions or findings yet. Add a question above or sketch on Canvas & Ink.',
    question: 'Question',
    inspectQuestion: 'Inspect question {name}',
    finding: 'Finding',
    inspectFinding: 'Inspect finding {name}',
    questionsTable: 'Research questions and findings table',
    checking: 'Running local oMLX semantic check…',
    checked: 'Local semantic check finished.',
    newSignal: 'New Signal…',
    newComment: 'New {kind}…',
    promotedSignal: 'Promoted signal to note {noteId} (not checked).',
    accepted: 'Accepted {collection}/{id} as my link.',
    markedWorking: 'Marked {collection}/{id} as Working · Trusted (expires {date}).',
    needsHost: 'Official promotion requires the local ThoughtKnot host bar (Confirm dialog).',
    waitsForConfirm: 'Pending confirmation created — click "Confirm" in the host bar to mark official.',
    needsConfirm: 'Local host Confirm dialog required to mark {collection}/{id} official.',
    queueFailed: 'Official confirm queue failed: {reason}',
    grouped: {
      one: 'Grouped {collection}/{id} with {count} similar record.',
      other: 'Grouped {collection}/{id} with {count} similar records.',
    },
    groupFailed: 'Group failed: {reason}',
    dismissed: 'Dismissed {collection}/{id} (reversible in Handled).',
    dismissFailed: 'Dismiss failed: {reason}',
    backInInbox: 'Restored {collection}/{id} to Review Inbox.',
    restoreFailed: 'Restore failed: {reason}',
    unsnoozed: 'Unsnoozed {collection}/{id} back to Review Inbox.',
    snoozed: 'Snoozed {collection}/{id} until {date}.',
    snoozedAgain: 'Snoozed {collection}/{id} until {date} (snoozed {times}× — consider deciding or dismissing).',
    snoozeFailed: 'Snooze failed: {reason}',
    undidReview: 'Undid last review action.',
    reviewInbox: 'Review Inbox',
    noInbox: 'Review Inbox module not loaded.',
    versions: 'Version History & Semantic Diffs',
    noVersions: 'Edits made in this session appear here with field-level diffs and 1-click forward-logged Restore.',
    restoreThis: '↩ Restore Prior Version',
    restoredInVault: 'Restored {collection}/{recordId} in SQLCipher.',
    restored: 'Restored {collection}/{recordId}.',
    pickTarget: 'Click target card to connect.',
    relatesTo: 'relates to',
    preview: 'Formatted Preview',
    nothingYet: 'Nothing to preview yet.',
    expiresHow: 'Expires (optional, fades to archive)',
    expires: 'Expires',
    save: '💾 Save to SQLCipher',
    saved: 'Saved {collection}/{id} cleanly.',
    saveFailed: 'Save failed: {reason}',
    delete: 'Delete',
    deleteAsk: 'Delete record?',
    deleteAskHow: 'Delete {collection}/{id}? You can put it back from the Bin.',
    deleted: 'Deleted {collection}/{id}.',
    deleteFailed: 'Delete failed: {reason}',
    converted: 'Converted "{name}" to {layout} container.',
    convertedAndAdded: 'Converted "{name}" to {layout} container and added element.',
    convertFailed: 'Convert to container failed: {reason}',
    addedTo: 'Added element to container "{name}".',
    addFailed: 'Add element failed: {reason}',
    annotation: 'Change as Meant / Annotation',
    annotationHow: 'Describe the intended change, reader note (ℹ), or action (⚡)…',
    annotated: 'Added {kind} annotation on {id}.',
    addNote: '+ ℹ Note',
    addAction: '+ ⚡ Action',
    addProposal: '+ ✎ Proposal',
    kind: 'Kind',
    attachedNotes: 'Attached Notes',
    noNotes: 'No contextual notes attached to this record yet.',
    adding: 'Adding "{name}"...',
    savedNote: 'Saved note "{name}".',
    savedInTopic: 'Saved note "{name}" in its topic, because the note it was for can’t hold it.',
    omitted: {
      one: '{saved} {count} Tier 1 attachment was left out.',
      other: '{saved} {count} Tier 1 attachments were left out.',
    },
    workBackAdded: 'Added work-back proposal to Now (not checked).',
    moved: 'Moved {name} → {place}.',
    added: 'Added "{title}" to {place}.',
    prioritised: 'Prioritised {name} → {place}.',
    finance: '💳 Finance',
    financeLeftOut:
      "Finance isn't included here. To allow it, open ThoughtKnot in your browser and go to Workspaces, then Assistants.",
    financeHow: 'Add your first spend line, asset, or contract to power cashflow and net-equity rollups.',
    addOngoing: '+ Ongoing Spend',
    addOneOff: '+ One-Off Spend',
    addAsset: '+ Asset',
    addContract: '+ Contract',
    decided: 'Logged decision "{title}".',
    decisionStatus: 'Updated decision status → {status}.',
    screenNotes: 'Notes on this Screen',
    savedSettings: 'Saved settings',
    test: 'Test',
    testOne: 'Test {label} connection',
    cancel: 'Cancel',
    cancelOne: 'Cancel {label} connection test',
    testingOne: 'Testing {label} connection',
    waiting: 'Waiting for startup… {seconds}s / {most}s',
    testing: 'Testing… {seconds}s',
    connected: '{label} connected.',
    testOneFailed: '{label} test failed.',
    testCancelled: 'Connection test cancelled.',
    testFailed: 'Test failed: {reason}',
    keySet: 'Key set ✓',
    local: 'Local',
    startupWait: '{address} · Startup wait: {seconds}s',
    configured: 'Configured ✓',
    notSet: 'Not set',
    signInCancelled: 'Sign-in cancelled.',
    signOut: '🚪 Sign Out',
    signIn: '🔑 Sign In',
    privateUnlocked: '🔓 Private Unlocked',
    unlockPrivate: '🔓 Unlock Private',
    confirms: '✅ Confirm ({number})',
    signedOut: 'Signed out.',
    lockedPrivate: 'Private vault locked (key and in-memory search index cleared).',
    signInAgain: 'Sign in again to open your private notes.',
    passphraseShort: 'Passphrase must be at least 14 characters.',
    nowUnlocked: 'Private vault unlocked.',
    didNotWork: 'That did not work.',
    confirmed: 'Confirmed {collection}/{id} as official.',
    confirmFailed: 'Confirm failed: {reason}',
    notConfirmed: 'Cancelled official promotion for {collection}/{id}.',
    customPreset: 'Custom Preset ({presetId})',
    backingUp: 'Running encrypted SQLCipher VACUUM INTO backup…',
    backedUp: {
      one: 'Encrypted backup saved: {name} ({count} snapshot).',
      other: 'Encrypted backup saved: {name} ({count} snapshots).',
    },
    backupFailed: 'Backup failed: {reason}',
    topicFailed: 'Could not change the topic: {reason}',
    drafted: 'Drafted Mission items from official research.',
    attached: 'Attached "{label}" to chat.',
    lassoEmpty: 'No ink strokes inside lasso box.',
    fromInk: 'Extracted from Ink ({id})',
    goalFromInk: 'Spawned Goal linked to raw ink {id} (raw ink untouched).',
    canvas: 'Quick Ideate Canvas',
    legendSelect: 'Select / move nodes',
    legendAdd: 'Add note on click',
    legendConnect: 'Connect From → To',
    legendInk: 'Freehand Ink',
    legendLasso: 'Lasso → Spawn Goal',
    hintPan: 'Two fingers, right-drag or Space and drag to move',
    hintZoom: '⌘/Ctrl + scroll to zoom',
    hintReset: 'Click % to reset 100%',
    hintFit: 'Fit frames notes in view',
    hintFull: '⤢ Full screen · Esc to exit',
  });
  const { choiceName, fieldName, kindName, screenName } = window.__TK_WORDS__.names;

  const NOTE_ICON = { note: 'ℹ', action: '⚡', proposal: '✎' };
  const TYPE_REG = window.__TK_TYPE_REGISTRY__ || null;
  const VIEW_REG = window.__TK_VIEW_REGISTRY__ || null;
  const SCOPE = window.__TK_RESEARCH_SCOPE__;
  const getViewList = () => (VIEW_REG ? VIEW_REG.listViews() : []);
  /** A new record of a kind. Its first name is in the user's language, as it is for a new note. */
  const emptyRecord = (kind, more) => {
    const record = TYPE_REG.buildDefaultRecord(kind, more);
    const label = TYPE_REG.getTypeDef(kind)?.label ?? kind;
    for (const key of ['title', 'name', 'term', 'question', 'body']) {
      if (record[key] === `New ${label}`) record[key] = say('newRecord', { kind: kindName(label) });
    }
    return record;
  };
  const storeChoices = () =>
    TYPE_REG
      ? [
          ['all', say('allStores')],
          ...TYPE_REG.listTypes({ liveMission: true })
            .slice()
            .sort((a, b) => (a.liveOrder ?? 999) - (b.liveOrder ?? 999))
            .map((d) => [d.id, d.icon + ' ' + kindName(d.label)]),
        ]
      : [['all', say('allStores')]];

  const state = {
    lens: 'dashboard',
    lastWorkspaceLens: 'dashboard',
    publishContext: 'dashboard',
    presetId: 'tufte-doc',
    presetOverridden: false,
    activePageId: null,
    missionStore: 'goals',
    tool: 'select',
    researchScope: '*', // the area chosen for every research screen; '*' is All research
    activeTopic: null, // the area new records are saved in
    topics: [],
    items: [],
    relations: [],
    boardels: [],
    goals: [],
    outcomes: [],
    objectives: [],
    now: [],
    risks: [],
    issues: [],
    questions: [],
    sources: [],
    allSources: [],
    allRelations: [],
    comments: [],
    feeds: [],
    files: [],
    decisions: [],
    pagePresets: [],
    watchers: [],
    watcherTemplates: [],
    pages: [],
    containers: [],
    sections: [],
    placements: [],
    livelists: [],
    layouts: [],
    journal: [],
    missionStores: {},
    derived: null,
    sqlcipherConfigured: false,
    sqlcipherConnected: false,
    sqlcipherError: '',
    backupStatus: null,
    appSettingsStatus: null,
    runtime: null,
    selected: null,
    connectFrom: null,
    stroke: null,
    lasso: null,
    canAttach: false,
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    researchAreaWrap: $('researchAreaWrap'),
    topicSelect: $('topicSelect'),
    presetSelect: $('presetSelect'),
    btnSavePreset: $('btnSavePreset'),
    btnPresentSlides: $('btnPresentSlides'),
    btnDraftMission: $('btnDraftMission'),
    btnPrint: $('btnPrint'),
    btnBackup: $('btnBackup'),
    btnRefresh: $('btnRefresh'),
    btnAttach: $('btnAttach'),
    appVersionBadge: $('appVersionBadge'),
    dbBadge: $('dbBadge'),
    settingsAlertDot: $('settingsAlertDot'),
    settingsVaultMeta: $('settingsVaultMeta'),
    settingsAppMeta: $('settingsAppMeta'),
    settingsConnList: $('settingsConnList'),
    settingsDialog: $('settingsDialog'),
    themeMenuBtn: $('themeMenuBtn'),
    settingsSystemSection: $('settingsSystemSection'),
    settingsDisplaySection: $('settingsDisplaySection'),
    canvasToolbar: $('canvasToolbar'),
    stage: $('stage'),
    setupRepairOverlay: $('setupRepairOverlay'),
    lensStage: $('lensStage'),
    edges: $('edges'),
    ink: $('ink'),
    nodes: $('nodes'),
    lassoBox: $('lassoBox'),
    drawer: $('drawer'),
    btnCloseDrawer: $('btnCloseDrawer'),
    insHead: $('insHead'),
    insBody: $('insBody'),
    activeViewHeading: $('activeViewHeading'),
    hostAuthBar: $('hostAuthBar'),
    hostVaultBtn: $('hostVaultBtn'),
    hostConfirmsBtn: $('hostConfirmsBtn'),
    hostAuthBtn: $('hostAuthBtn'),
    hostVaultDialog: $('hostVaultDialog'),
    hostVaultForm: $('hostVaultForm'),
    hostVaultTitle: $('hostVaultTitle'),
    hostVaultPass: $('hostVaultPass'),
    hostVaultError: $('hostVaultError'),
    hostVaultCancel: $('hostVaultCancel'),
    hostConfirmDialog: $('hostConfirmDialog'),
    hostConfirmPreview: $('hostConfirmPreview'),
    hostConfirmAccept: $('hostConfirmAccept'),
    hostConfirmReject: $('hostConfirmReject'),
    status: $('status'),
    btnReview: $('btnReview'),
    btnHistory: $('btnHistory'),
    btnPasskeys: $('btnPasskeys'),
    passkeysDialog: $('passkeysDialog'),
    passkeysDialogBody: $('passkeysDialogBody'),
    btnGlobalInk: $('btnFloatingInk') || $('btnGlobalInk'),
    btnFloatingNote: $('btnFloatingNote'),
    floatingNoteDialog: $('floatingNoteDialog'),
    notesOverlayDialog: $('notesOverlayDialog'),
    btnCloseNotesOverlay: $('btnCloseNotesOverlay'),
    btnOverlayNewNote: $('btnOverlayNewNote'),
    globalInkBar: $('globalInkBar'),
    btnGlobalInkVis: $('btnGlobalInkVis'),
    btnGlobalInkDone: $('btnGlobalInkDone'),
    globalInkOverlay: $('globalInkOverlay'),
    canvasModeBar: $('canvasModeBar'),
    btnCanvasStage2: $('btnCanvasStage2'),
    btnCanvasQuick: $('btnCanvasQuick'),
    stage2Wrap: $('mcpStage2Wrap'),
    stage2Main: $('mcpStage2Main'),
    stage2Inspector: $('mcpStage2Inspector'),
    stage2Side: $('mcpStage2Side'),
    btnCloseStage2Side: $('btnCloseStage2Side'),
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
  const wrapTableScroll = (tbl, label) => {
    const wrap = mk('div', 'mm-table-scroll');
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    if (label) wrap.setAttribute('aria-label', label);
    wrap.appendChild(tbl);
    return wrap;
  };
  const setStatus = (m) => {
    el.status.textContent = m;
    // The page of a record lies over the line at the bottom.
    const said = el.drawer && !el.drawer.hidden ? $('recordSaid') : null;
    if (said) said.textContent = m;
  };
  const uid = (p) => p + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);

  async function askTool(name, args) {
    if (typeof window.__tkStudioCallTool !== 'function') throw new Error('MCP bridge not connected yet.');
    // Says that this is the user's window and not an assistant (src/app-window.mjs).
    const pass = window.__TK_WINDOW_PASS__;
    const isWrite =
      name === 'thoughtknot_core_request' ? (args?.method || 'GET') !== 'GET' : /_app_(?!snap)/.test(name);
    try {
      const answer = await window.__tkStudioCallTool(name, pass ? { ...args, window_pass: pass } : args || {});
      window.__TK_PROBLEMS__?.saw(answer, isWrite);
      return answer;
    } catch (err) {
      window.__TK_PROBLEMS__?.saw(err, isWrite);
      throw err;
    }
  }

  // What is saved, and the keeping of what is typed (#3497).
  const askCore = window.__TK_MCP_STAGE2_HOST__?.createMcpCoreApi(askTool);
  const keeping = window.__TK_STAGE2_MODULES__?.['./page-keeping.js']?.createPageKeeping({
    doc: document,
    userApi: () => (typeof window.__tkHostApi === 'function' ? window.__tkHostApi : null),
    bridge: askCore,
    getZone: () => 'research',
    ping: () => askCore('/api/core/research/tags?limit=1'),
    tell: (text) => setStatus(text),
  });
  const forms = keeping?.forms ?? null;
  const CHANGES = /_(?:save|save_watcher|delete|restore|capture_reference|cite_reference)$/;
  const askAndNotice = keeping?.saving.listen((name, { args }) => askTool(name, args));

  async function callTool(name, args) {
    const isChange = CHANGES.test(name);
    const run = async () => {
      const method = isChange ? 'POST' : 'GET';
      const answer = await (keeping ? askAndNotice(name, { args, method }) : askTool(name, args));
      // Beside an assistant, a refusal can come back as an answer. It must not be taken for a save, or the words would go.
      if (isChange && answer?.isError) throw new Error(answer.content?.[0]?.text || 'It was not saved.');
      return answer;
    };
    return isChange && keeping ? keeping.change(run) : run();
  }

  function scopeLabel() {
    const hit = SCOPE.buildAreaOptions(state.topics).find(([value]) => value === state.researchScope);
    return hit ? hit[1] : '';
  }

  function byTopic(arr) {
    return (Array.isArray(arr) ? arr : []).filter((x) => SCOPE.inScope(x, state.researchScope));
  }

  function getStoreList(key) {
    if (Array.isArray(state.missionStores[key]) && state.missionStores[key].length > 0) return state.missionStores[key];
    return Array.isArray(state[key]) ? state[key] : [];
  }

  function badgeTone(val) {
    const s = String(val || '').toLowerCase();
    if (['official', 'done', 'green', 'ok', 'complete', 'completed', 'active', 'on_track'].includes(s)) return 'ok';
    if (s === 'working') return 'info';
    if (['high', 'critical', 'red', 'blocked', 'risk', 'slipped', 'open'].includes(s)) return 'risk';
    if (['medium', 'amber', 'warn', 'watching', 'mitigating', 'not checked', 'in_progress'].includes(s)) return 'warn';
    return 'brand';
  }

  function formatTrustLabel(val) {
    const s = String(val || 'not checked').trim();
    return s.toLowerCase() === 'working' ? say('working') : choiceName(s);
  }

  function formatExpiryCue(rec) {
    const raw = rec && rec.expires_at ? String(rec.expires_at).slice(0, 10) : '';
    return raw ? say('expiresOn', { date: formats().day(raw) }) : '';
  }

  const LIVE_MISSION_SET = new Set(TYPE_REG ? TYPE_REG.listTypes({ liveMission: true }).map((d) => d.id) : []);

  function clearSessionData() {
    state.topics = [];
    state.items = [];
    state.relations = [];
    state.boardels = [];
    state.goals = [];
    state.outcomes = [];
    state.objectives = [];
    state.now = [];
    state.risks = [];
    state.issues = [];
    state.questions = [];
    state.sources = [];
    state.allSources = [];
    state.allRelations = [];
    state.comments = [];
    state.feeds = [];
    state.files = [];
    state.decisions = [];
    state.pagePresets = [];
    state.watchers = [];
    state.watcherTemplates = [];
    state.pages = [];
    state.containers = [];
    state.sections = [];
    state.placements = [];
    state.livelists = [];
    state.layouts = [];
    state.activePageId = null;
    state.journal = [];
    state.missionStores = {};
    state.derived = null;
    state.selected = null;
    if (window.__TK_PROOF__) window.__TK_PROOF__.setRegistry({});
    closeDrawer({ restoreFocus: false });
  }

  /** Asked for once the app is connected and the user is signed in, which the first snapshot shows. */
  function askLanguage() {
    window.__TK_LANGUAGE__?.connect({
      call: async (change) => {
        const res = await callTool('thoughtknot_app_language', change);
        if (res?.isError) throw new Error(res.content?.[0]?.text || 'No answer from ThoughtKnot.');
        return res?.structuredContent;
      },
      redraw: () => {
        showHostBar();
        showBar();
        showSettingsLines();
        syncPresetOptions();
        nameConnectionRows();
        syncConnectionRows(state.appSettingsStatus);
        canvasNav?.rename();
        renderAll();
        // Something else may have been said since.
        if (el.status?.textContent === counts) sayCounts();
        stage2Host?.reloadIfActive?.();
      },
    });
  }

  /** Made once, so these get their words again when the language changes. */
  let canvasNav = null;
  let showHostBar = () => {};

  /** What the settings say about the workspace and the connections, from what was last read. */
  function showSettingsLines() {
    const sqlcipherOffline = state.sqlcipherConfigured && !state.sqlcipherConnected;
    const vaultConn = state.sqlcipherConnected
      ? say('vaultLive')
      : sqlcipherOffline
        ? say(state.sqlcipherError ? 'vaultOfflineWhy' : 'vaultOffline', { reason: state.sqlcipherError })
        : say('vaultLocal');
    const vaultLine = state.backupStatus ? withSnapshots(vaultConn, state.backupStatus) : vaultConn;
    if (el.settingsVaultMeta) {
      el.settingsVaultMeta.textContent = vaultLine;
    }
    if (el.settingsAppMeta && state.appSettingsStatus) {
      const as = state.appSettingsStatus;
      const fm = as.fastmailConfigured
        ? say('isConfigured', { service: FASTMAIL })
        : say('isNotSet', { service: FASTMAIL });
      const ox = as.omlxConfigured ? say('omlxKeySet') : say('omlxLocal');
      const parts = [ox, fm];
      if (as.sqlcipherUrl || as.sqlcipherConfigured) {
        parts.push(
          as.sqlcipherConfigured
            ? say('isConfigured', { service: 'SQLCipher' })
            : say('isNotSet', { service: 'SQLCipher' }),
        );
      }
      parts.push(say('mailbox', { name: as.fastmailMailbox || DEFAULT_MAILBOX }));
      el.settingsAppMeta.textContent = parts.join(' · ');
    }
    if (el.btnBackup) {
      el.btnBackup.title = vaultLine;
    }
  }

  /** The badge of the workspace, Review and History in the top bar, from what was last read. */
  function showBar() {
    const sqlcipherOffline = state.sqlcipherConfigured && !state.sqlcipherConnected;

    if (el.dbBadge) {
      el.dbBadge.hidden = state.sqlcipherConnected && !state.setupStatus?.needsSetup;
      if (state.setupStatus?.needsSetup) {
        el.dbBadge.textContent = say('setupNeeded');
        el.dbBadge.className = 'mm-badge warn';
        el.dbBadge.title = say('setupNeededHow');
      } else if (sqlcipherOffline) {
        el.dbBadge.textContent = say('sqlcipherOffline');
        el.dbBadge.className = 'mm-badge risk';
        el.dbBadge.title = state.sqlcipherError || say('sqlcipherOfflineHow');
      } else if (!state.sqlcipherConnected) {
        el.dbBadge.textContent = say('localOnly');
        el.dbBadge.className = 'mm-badge warn';
        el.dbBadge.title = say('localOnlyHow');
      }
    }

    const { reviewSummary, openReviewCount } = readReviewCount();
    if (el.btnReview) {
      el.btnReview.textContent = say('review', { number: openReviewCount });
      el.btnReview.title =
        reviewSummary && reviewSummary.snoozedCount > 0
          ? say('toReviewSnoozed', { count: openReviewCount, snoozed: reviewSummary.snoozedCount })
          : say('toReview', { count: openReviewCount });
    }
    if (el.btnHistory) el.btnHistory.textContent = say('history', { number: state.journal.length });
  }

  let counts = '';
  function sayCounts() {
    const sqlcipherOffline = state.sqlcipherConfigured && !state.sqlcipherConnected;
    const offline = state.sqlcipherError ? say('offlineWhy', { reason: state.sqlcipherError }) : say('vaultOffline');
    counts = say('counts', {
      vault: state.sqlcipherConnected ? say('live') : sqlcipherOffline ? offline : say('localTier'),
      goals: say('goals', { count: getStoreList('goals').length }),
      outcomes: say('outcomes', { count: getStoreList('outcomes').length }),
      risks: say('risks', { count: getStoreList('risks').length }),
      issues: say('issues', { count: getStoreList('issues').length }),
      glossary: say('glossary', { number: getStoreList('glossary').length }),
    });
    setStatus(counts);
  }

  function applySnapshot(snap) {
    askLanguage();
    if (!snap || typeof snap !== 'object') return;
    // Only an assistant's window with more than this one is told. In the browser the button in the top bar knows it.
    const { workspace } = snap;
    if (workspace) window.__TK_STAGE2_MODULES__?.['./space-name.js']?.showSpaceName(document, workspace);
    // The vault answers, so what an earlier window left behind can be read.
    if (forms) setTimeout(() => void forms.load(), 0);
    void keeping?.look.load();
    state.isFinanceLeftOut = snap.isFinanceLeftOut === true;
    state.topics = Array.isArray(snap.topics) ? snap.topics : [];
    if (!state.topics.some((t) => t.id === state.researchScope)) state.researchScope = SCOPE.ALL_AREAS;
    state.activeTopic = SCOPE.saveAreaFor(state.researchScope, state.topics);
    state.items = byTopic(snap.items);
    state.relations = byTopic(snap.relations);
    state.boardels = byTopic(snap.boardels);
    state.goals = Array.isArray(snap.goals) ? snap.goals : [];
    state.outcomes = Array.isArray(snap.outcomes) ? snap.outcomes : [];
    state.objectives = Array.isArray(snap.objectives) ? snap.objectives : [];
    state.now = Array.isArray(snap.now) ? snap.now : [];
    state.risks = Array.isArray(snap.risks) ? snap.risks : [];
    state.issues = Array.isArray(snap.issues) ? snap.issues : [];
    state.questions = byTopic(snap.questions);
    state.sources = byTopic(snap.sources);
    state.allSources = Array.isArray(snap.sources) ? snap.sources : [];
    state.allRelations = Array.isArray(snap.relations) ? snap.relations : [];
    state.comments = byTopic(snap.comments);
    state.feeds = byTopic(snap.feeds);
    state.files = Array.isArray(snap.files) ? snap.files : [];
    state.decisions = Array.isArray(snap.decisions) ? snap.decisions : [];
    state.pagePresets = Array.isArray(snap.pagePresets) ? snap.pagePresets : [];
    state.watchers = byTopic(snap.watchers);
    state.watcherTemplates = Array.isArray(snap.watcherTemplates) ? snap.watcherTemplates : [];
    state.pages = Array.isArray(snap.pages) ? snap.pages : [];
    state.containers = Array.isArray(snap.containers) ? snap.containers : [];
    state.sections = Array.isArray(snap.sections) ? snap.sections : [];
    state.placements = Array.isArray(snap.placements) ? snap.placements : [];
    state.livelists = Array.isArray(snap.livelists) ? snap.livelists : [];
    state.layouts = Array.isArray(snap.layouts) ? snap.layouts : [];
    state.journal = Array.isArray(snap.journal) ? snap.journal : [];
    state.missionStores = snap.missionStores && typeof snap.missionStores === 'object' ? snap.missionStores : {};
    state.derived = snap.derived && typeof snap.derived === 'object' ? snap.derived : null;
    if (window.__TK_PROOF__) {
      window.__TK_PROOF__.setRegistry(
        state.derived && state.derived.proof_registry ? state.derived.proof_registry : {},
      );
    }
    state.sqlcipherConfigured = Boolean(snap.sqlcipherConfigured);
    state.sqlcipherConnected = Boolean(snap.sqlcipherConnected);
    state.sqlcipherError = snap.sqlcipherError || '';
    state.backupStatus = snap.backupStatus || null;
    state.appSettingsStatus = snap.appSettingsStatus || null;
    state.setupStatus = snap.setupStatus || null;
    state.runtime = snap.runtime && typeof snap.runtime === 'object' ? snap.runtime : null;
    window.__TK_STAGE2_MODULES__?.['./app-version.js']?.showVersion(el.appVersionBadge, state.runtime);
    if (state.runtime?.mode === 'test') document.title = say('testTitle');
    if (el.settingsAlertDot) {
      el.settingsAlertDot.hidden = state.sqlcipherConnected && !state.setupStatus?.needsSetup;
    }
    showSettingsLines();
    syncConnectionRows(snap.appSettingsStatus);
    if (settingsCtrl) settingsCtrl.refreshReadOnlyStatus();

    showBar();
    syncPresetOptions();
    renderAll();
    sayCounts();
  }

  function syncPresetOptions() {
    const builtins = [
      ['tufte-doc', say('tufteDoc')],
      ['magazine-brief', say('magazine')],
      ['dashboard-grid', say('executiveGrid')],
    ];
    const seen = new Set(builtins.map((b) => b[0]));
    el.presetSelect.textContent = '';
    for (const [id, name] of builtins) {
      const o = mk('option', '', name);
      o.value = id;
      o.selected = id === state.presetId;
      el.presetSelect.appendChild(o);
    }
    for (const p of state.pagePresets) {
      const pid = p.preset_id || p.id;
      if (!pid || seen.has(pid)) continue;
      const o = mk('option', '', p.name || pid);
      o.value = pid;
      o.selected = pid === state.presetId;
      el.presetSelect.appendChild(o);
    }
  }

  function buildHillChartCard(goals) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    head.appendChild(mk('h2', '', say('hill')));
    head.appendChild(mk('span', 'mm-sub', say('hillHow')));
    card.appendChild(head);

    const wrap = mk('div', 'mm-hill-wrap');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 860 190');
    svg.style.width = '100%';
    svg.style.maxHeight = '190px';

    // Baseline + divider + smooth bell curve
    const base = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    base.setAttribute('x1', '30');
    base.setAttribute('y1', '156');
    base.setAttribute('x2', '830');
    base.setAttribute('y2', '156');
    base.setAttribute('stroke', 'var(--tk-border)');
    base.setAttribute('stroke-width', '1.5');
    svg.appendChild(base);

    const mid = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    mid.setAttribute('x1', '430');
    mid.setAttribute('y1', '22');
    mid.setAttribute('x2', '430');
    mid.setAttribute('y2', '156');
    mid.setAttribute('stroke', 'var(--tk-border)');
    mid.setAttribute('stroke-dasharray', '4 4');
    svg.appendChild(mid);

    const hillY = (t) => 154 - 118 * Math.exp(-Math.pow((t - 0.5) / 0.23, 2));
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      pts.push(Math.round(40 + t * 780) + ',' + Math.round(hillY(t)));
    }
    const curve = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    curve.setAttribute('points', pts.join(' '));
    curve.setAttribute('fill', 'none');
    curve.setAttribute('stroke', 'var(--tk-brand)');
    curve.setAttribute('stroke-width', '2.6');
    svg.appendChild(curve);

    const lblL = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    lblL.setAttribute('x', '220');
    lblL.setAttribute('y', '176');
    lblL.setAttribute('text-anchor', 'middle');
    lblL.setAttribute('fill', 'var(--tk-muted)');
    lblL.setAttribute('font-size', '11');
    lblL.textContent = say('figuringCaps');
    svg.appendChild(lblL);
    const lblR = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    lblR.setAttribute('x', '640');
    lblR.setAttribute('y', '176');
    lblR.setAttribute('text-anchor', 'middle');
    lblR.setAttribute('fill', 'var(--tk-muted)');
    lblR.setAttribute('font-size', '11');
    lblR.textContent = say('makingCaps');
    svg.appendChild(lblR);

    goals.forEach((g, i) => {
      const rawPos = Number(g.hill_pos ?? g.progress ?? 25 + ((i * 17) % 65));
      const t = Math.max(0.06, Math.min(0.94, rawPos / 100));
      const cx = Math.round(40 + t * 780);
      const cy = Math.round(hillY(t));
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', String(cx));
      c.setAttribute('cy', String(cy));
      c.setAttribute('r', '7');
      c.setAttribute('fill', t >= 0.5 ? 'var(--tk-ok)' : 'var(--tk-brand)');
      c.setAttribute('stroke', 'var(--tk-card)');
      c.setAttribute('stroke-width', '2');
      c.style.cursor = 'pointer';
      makeAct(c, say('inspectGoal', { name: g.title || g.name || g.id }), () => openRecord('goals', g));
      svg.appendChild(c);

      const tx = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      tx.setAttribute('x', String(cx));
      tx.setAttribute('y', String(cy - 12));
      tx.setAttribute('text-anchor', 'middle');
      tx.setAttribute('fill', 'var(--tk-ink)');
      tx.setAttribute('font-size', '10.5');
      tx.setAttribute('font-weight', '600');
      tx.textContent = String(g.title || g.name || g.id).slice(0, 18);
      tx.style.cursor = 'pointer';
      makeAct(tx, say('inspectGoal', { name: g.title || g.name || g.id }), () => openRecord('goals', g));
      svg.appendChild(tx);
    });

    wrap.appendChild(svg);
    card.appendChild(wrap);
    return card;
  }

  function renderMissionLens(root) {
    const stack = mk('div');
    stack.style.display = 'flex';
    stack.style.flexDirection = 'column';
    stack.style.gap = '14px';

    if (state.lens === 'mission' && window.__TK_WORKBACK__) {
      const wbBar = mk('div', 'mm-card wb-strategy-bar');
      wbBar.appendChild(mk('span', 'mm-sub', say('workBackHow')));
      const wbBtn = mk('button', 'mm-icon-btn active', say('workBack'));
      wbBtn.type = 'button';
      wbBtn.onclick = () => {
        state.lens = 'plan';
        state.lastWorkspaceLens = 'plan';
        state.publishContext = 'plan';
        renderAll();
        const card = document.getElementById('workbackPlannerCard');
        if (card && typeof card.scrollIntoView === 'function') {
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };
      wbBar.appendChild(wbBtn);
      stack.appendChild(wbBar);
    }

    // 1. Real Pan/Zoom Portfolio Map + 5-Lens Connection Atlas Switcher + Shape Up Hill + Situations
    const goalsList = getStoreList('goals');
    const st2 = window.__TK_STAGE2__;
    const portMap = window.__TK_PORTFOLIO_MAP__;
    if (portMap && state.lens === 'mission') {
      stack.appendChild(
        portMap.renderPortfolioAndAtlasSection({
          derived: state.derived,
          outcomes: getStoreList('outcomes'),
          goals: goalsList,
          onSelect: (storeName, rec) => openRecord(storeName, rec),
          onOpenProof: (pid) => window.__TK_PROOF__ && window.__TK_PROOF__.openProof(pid),
        }),
      );
    } else if (st2 && state.lens === 'mission') {
      stack.appendChild(
        st2.renderPortfolioMapCard({
          strategicGoals: getStoreList('strategic_goals'),
          outcomes: getStoreList('outcomes'),
          goals: goalsList,
          onSelect: (storeName, rec) => openRecord(storeName, rec),
        }),
      );
    }
    const objShelf = window.__TK_STAGE2_MODULES__?.['./objectives-shelf.js'];
    if (objShelf && state.lens === 'mission') {
      stack.appendChild(
        objShelf.renderObjectivesShelf({
          doc: document,
          objectives: getStoreList('objectives'),
          outcomes: getStoreList('outcomes'),
          strategicGoals: getStoreList('strategic_goals'),
          goals: goalsList,
          schedule: getStoreList('schedule'),
          onSelect: (storeName, rec) => openRecord(storeName, rec),
          onAddObjective: async () => {
            try {
              const id = uid('obj');
              const record = makeRecord('objectives', id, state.activeTopic);
              const res = await callTool('thoughtknot_app_save', { collection: 'objectives', record });
              applySnapshot(res.structuredContent);
              const created = getStoreList('objectives').find((r) => r.id === id) || record;
              void openRecord('objectives', created);
            } catch (err) {
              setStatus(err?.message || String(err));
            }
          },
          onToggleDependency: async (rawObj, depId) => {
            try {
              const clean = objShelf.stripObjectiveDisplayFields(rawObj);
              const depStores = {
                outcomes: getStoreList('outcomes'),
                strategicGoals: getStoreList('strategic_goals'),
                goals: goalsList,
                schedule: getStoreList('schedule'),
                objectives: getStoreList('objectives'),
              };
              const next = objShelf.toggleObjectiveDependency(clean, depId, depStores);
              const revNum = Number(clean.rev ?? clean.current_version ?? 0);
              const etag = clean.etag || (revNum > 0 ? `rev:${revNum}` : undefined);
              const res = await callTool('thoughtknot_app_save', {
                collection: 'objectives',
                record: { ...clean, depends_on: next, ...(etag ? { etag } : {}) },
              });
              applySnapshot(res.structuredContent);
            } catch (err) {
              setStatus(err?.message || String(err));
            }
          },
          onPromoteObjective: async (rawObj) => {
            try {
              const depStores = {
                outcomes: getStoreList('outcomes'),
                strategicGoals: getStoreList('strategic_goals'),
                goals: goalsList,
                schedule: getStoreList('schedule'),
                objectives: getStoreList('objectives'),
              };
              const { outcomeRecord, updatedObjective, alreadyExists } = objShelf.buildPromotedOutcome(rawObj, {
                activeTopic: state.activeTopic,
                existingOutcomes: depStores.outcomes,
                stores: depStores,
              });
              if (!alreadyExists) {
                const outRes = await callTool('thoughtknot_app_save', {
                  collection: 'outcomes',
                  record: outcomeRecord,
                });
                applySnapshot(outRes.structuredContent);
              }
              const res = await callTool('thoughtknot_app_save', {
                collection: 'objectives',
                record: updatedObjective,
              });
              applySnapshot(res.structuredContent);
              setStatus(say('promotedObjective', { id: outcomeRecord.id }));
            } catch (err) {
              setStatus(err?.message || String(err));
            }
          },
        }),
      );
    }
    if (st2 && state.lens === 'mission') {
      if (goalsList.length > 0) {
        stack.appendChild(
          st2.renderHillWithInkCard({
            goals: goalsList,
            onSelect: (storeName, rec) => openRecord(storeName, rec),
            onSaveHillInk: (pts) => {
              callTool('thoughtknot_app_save', {
                collection: 'boardels',
                record: { id: uid('hill-ink'), topic: state.activeTopic, kind: 'ink', pts, rev: 1 },
              }).then((res) => {
                applySnapshot(res.structuredContent);
                setStatus(say('hillInkSaved'));
              });
            },
          }),
        );
      }
      stack.appendChild(
        st2.renderSituationsAndWhatIfCard({
          situations: getStoreList('situations'),
          onSelect: (storeName, rec) => openRecord(storeName, rec),
        }),
      );
    } else if (goalsList.length > 0 && (state.missionStore === 'goals' || state.missionStore === 'all')) {
      stack.appendChild(buildHillChartCard(goalsList));
    }
    const govDeep = window.__TK_GOV_DEEP__;
    if (govDeep && state.lens === 'mission' && state.derived) {
      const osCard = govDeep.renderOutcomeSpecsCard({ derived: state.derived });
      if (osCard) stack.appendChild(osCard);
      const sitCard = govDeep.renderRichSituationsCard({ derived: state.derived });
      if (sitCard) stack.appendChild(sitCard);
      const orchCard = govDeep.renderOrchestratorCard({ derived: state.derived });
      if (orchCard) stack.appendChild(orchCard);
    }

    // 3. Executive Store Switcher + Structured Table Card
    const tblCard = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const storeBar = mk('div', 'mm-icon-group');
    for (const [key, label] of storeChoices()) {
      const cnt = key === 'all' ? '' : ' (' + getStoreList(key).length + ')';
      const b = mk('button', 'mm-icon-btn' + (state.missionStore === key ? ' active' : ''), label + cnt);
      b.type = 'button';
      b.onclick = () => {
        state.missionStore = key;
        renderAll();
      };
      storeBar.appendChild(b);
    }
    head.appendChild(storeBar);
    if (state.missionStore !== 'all') {
      const addBtn = mk('button', 'mm-icon-btn active', say('addRecord'));
      addBtn.type = 'button';
      addBtn.onclick = async () => {
        const id = uid(state.missionStore.slice(0, 3));
        const record = TYPE_REG
          ? emptyRecord(state.missionStore, { id, topic: state.activeTopic })
          : {
              id,
              topic: state.activeTopic,
              title: say('newRecord', { kind: state.missionStore.replace(/_/g, ' ') }),
              status: 'active',
              trust_status: 'not checked',
              rev: 1,
            };
        const res = await callTool('thoughtknot_app_save', {
          collection: state.missionStore,
          record,
        });
        applySnapshot(res.structuredContent);
      };
      head.appendChild(addBtn);
    }
    tblCard.appendChild(head);

    const keysToShow =
      state.missionStore === 'all'
        ? ['goals', 'outcomes', 'strategic_goals', 'now', 'risks', 'issues', 'situations']
        : [state.missionStore];
    const rows = keysToShow.flatMap((k) => getStoreList(k).map((r) => [k, r]));

    if (rows.length === 0) {
      tblCard.appendChild(mk('p', 'mm-sub', state.missionStore === 'all' ? say('noneInTopic') : say('noneInStore')));
    } else {
      const tbl = mk('table', 'mm-table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of [say('store'), say('titleName'), say('statusOwner'), say('summaryDetail')])
        hr.appendChild(mk('th', '', h));
      thead.appendChild(hr);
      tbl.appendChild(thead);

      const tbody = document.createElement('tbody');
      for (const [st, rec] of rows) {
        const tr = document.createElement('tr');
        const c1 = document.createElement('td');
        c1.appendChild(mk('span', 'mm-badge brand', st));
        const c2 = document.createElement('td');
        c2.appendChild(mk('strong', '', rec.title || rec.name || rec.term || rec.vendor || rec.id));
        const c3 = document.createElement('td');
        const stVal = rec.status || rec.lifecycle_status || rec.severity || rec.trust_status || 'active';
        c3.appendChild(mk('span', 'mm-badge ' + badgeTone(stVal), choiceName(stVal)));
        if (rec.owner) {
          c3.appendChild(document.createTextNode(' '));
          c3.appendChild(mk('span', 'mm-badge', rec.owner));
        }
        const c4 = mk(
          'td',
          'mm-sub',
          String(rec.summary || rec.definition || rec.mitigation || rec.impact || rec.why || rec.note || '').slice(
            0,
            140,
          ),
        );
        tr.appendChild(c1);
        tr.appendChild(c2);
        tr.appendChild(c3);
        tr.appendChild(c4);
        makeAct(
          tr,
          say('inspect', { store: st, name: rec.title || rec.name || rec.term || rec.vendor || rec.id }),
          () => openRecord(st, rec),
        );
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      tblCard.appendChild(wrapTableScroll(tbl, say('tableRecords')));
    }
    stack.appendChild(tblCard);
    root.appendChild(stack);
  }

  function evalCuratedLiveList(queryStr, recordsByStore) {
    const filters = {};
    const terms = [];
    for (const tok of String(queryStr || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)) {
      const idx = tok.indexOf(':');
      if (idx > 0 && idx < tok.length - 1) {
        filters[tok.slice(0, idx).toLowerCase()] = tok.slice(idx + 1).toLowerCase();
      } else {
        terms.push(tok.toLowerCase());
      }
    }
    const storeNames = filters.store ? [filters.store] : Object.keys(recordsByStore);
    const matches = [];
    for (const store of storeNames) {
      const list = Array.isArray(recordsByStore[store]) ? recordsByStore[store] : [];
      for (const rec of list) {
        if (!rec || rec.deleted) continue;
        let ok = true;
        for (const [k, want] of Object.entries(filters)) {
          if (k === 'store') continue;
          const val =
            k === 'trust'
              ? (rec.trust_status ?? rec.status)
              : k === 'lifecycle'
                ? (rec.lifecycle_status ?? rec.status)
                : (rec[k] ?? rec.properties?.[k]);
          if (String(val ?? '').toLowerCase() !== want) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        if (terms.length > 0) {
          const hay = JSON.stringify(rec).toLowerCase();
          if (!terms.every((t) => hay.includes(t))) continue;
        }
        matches.push({ store, record: rec });
      }
    }
    return matches;
  }

  function buildMcpRecordsByStore() {
    const out = {
      items: state.items,
      relations: state.allRelations.length > 0 ? state.allRelations : state.relations,
      boardels: state.boardels,
      questions: state.questions,
      sources: state.allSources.length > 0 ? state.allSources : state.sources,
      comments: state.comments,
      feeds: state.feeds,
      files: state.files,
      decisions: state.decisions,
      pages: state.pages,
      livelists: state.livelists,
      layouts: state.layouts,
    };
    for (const key of LIVE_MISSION_SET) {
      out[key] = getStoreList(key);
    }
    for (const [key, list] of Object.entries(state.missionStores || {})) {
      if (Array.isArray(list) && (!out[key] || out[key].length === 0)) out[key] = list;
    }
    return out;
  }

  function renderPublisherLens(root) {
    const ctx = state.publishContext || state.lastWorkspaceLens || 'mission';
    // A record in no topic is in each of them.
    const listHere = (key) => byTopic(getStoreList(key));
    const stack = mk('div');
    stack.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
    if (window.__TK_STAGE6__) {
      stack.appendChild(
        window.__TK_STAGE6__.renderPublishControlsCard({
          goals: listHere('goals'),
          outcomes: listHere('outcomes'),
          risks: listHere('risks'),
          schedule: listHere('schedule'),
          publishContext: ctx,
          backLens: state.lastWorkspaceLens || 'mission',
          onContextChange: (nextCtx) => {
            state.publishContext = nextCtx;
            state.activePageId = '__live__';
            renderAll();
          },
          onBack: () => {
            state.lens = state.lastWorkspaceLens || 'mission';
            renderAll();
          },
          onSelect: (s, r) => openRecord(s, r),
        }),
      );
    }

    const topicPages = state.pages.filter((p) => p && SCOPE.inScope(p, state.researchScope));
    const activePage = SCOPE.pageToShow(state.pages, state.researchScope, state.activePageId);
    const activePresetId = state.presetOverridden
      ? state.presetId
      : activePage?.preset_id || state.presetId || 'tufte-doc';

    const card = mk('section', 'mm-card');
    if (topicPages.length > 0) {
      const pageBar = mk('div', 'tk-pub-page-bar tk-pub-edit-chrome');
      const lbl = mk('label', 'mm-sub', `${say('curatedPage')} `);
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', say('pickPage'));
      for (const p of topicPages) {
        const opt = mk('option', '', p.title || p.id);
        opt.value = p.id;
        opt.selected = activePage && activePage.id === p.id;
        sel.appendChild(opt);
      }
      const liveOpt = mk('option', '', say('livePage'));
      liveOpt.value = '__live__';
      liveOpt.selected = !activePage;
      sel.appendChild(liveOpt);
      sel.onchange = () => {
        state.activePageId = sel.value;
        state.presetOverridden = false;
        renderAll();
      };
      lbl.appendChild(sel);
      pageBar.appendChild(lbl);
      if (activePage) {
        pageBar.appendChild(
          mk(
            'span',
            'mm-badge ' + badgeTone(activePage.trust_status || 'not checked'),
            choiceName(activePage.trust_status || 'not checked'),
          ),
        );
      }
      card.appendChild(pageBar);
    }

    const art = mk('article', 'tk-pub-page');
    art.dataset.preset = activePresetId;
    const flow = mk('div', 'tk-pub-flow');
    const isMag = activePresetId === 'magazine-brief';
    const isDash = activePresetId === 'dashboard-grid';

    const mkMarkdown = (text, cls) => {
      if (typeof window.__TK_MARKDOWN__?.renderMarkdown !== 'function') return mk('p', cls, text);
      const mdEl = window.__TK_MARKDOWN__.renderMarkdown(text, { compact: true });
      mdEl.classList.add(cls);
      return mdEl;
    };

    const appendRecordBlock = (store, rec, { title, badge, body, metaNote, layoutOverride } = {}) => {
      const sec = mk('section', 'tk-pub-block tk-pub-card');
      const defaultSpan = isMag ? 'half' : isDash ? 'third' : 'full';
      const defaultWrap = isMag ? 'around' : 'break';
      sec.dataset.span = layoutOverride?.span || defaultSpan;
      sec.dataset.wrap = layoutOverride?.wrap || defaultWrap;
      const head = mk('div', 'tk-pub-block-head');
      head.appendChild(
        mk('h4', 'tk-pub-block-title', title || rec.title || rec.name || rec.question || rec.term || rec.id),
      );
      const statusText = badge || rec.status || rec.priority || rec.trust_status || 'active';
      head.appendChild(mk('span', 'mm-badge ' + badgeTone(statusText), choiceName(statusText)));
      sec.appendChild(head);
      const prose = body || rec.summary || rec.why || rec.note || rec.description || rec.answer || rec.definition || '';
      if (prose) {
        sec.appendChild(mkMarkdown(prose, 'tk-pub-prose'));
      }
      if (rec.private_ref_id) {
        sec.appendChild(mk('div', 'tk-pub-private-stub', say('privatePart')));
      }
      const notes = state.comments.filter((c) => c.itemId === rec.id);
      if (notes.length > 0 || activePresetId === 'tufte-doc') {
        const rail = mk('aside', 'tk-pub-margin-notes');
        for (const n of notes)
          rail.appendChild(mk('div', 'tk-pub-note', (NOTE_ICON[n.kind] || 'ℹ') + ' ' + (n.body || '')));
        if (notes.length === 0 && (metaNote || rec.owner)) {
          rail.appendChild(mk('div', 'tk-pub-note', 'ℹ ' + (metaNote || say('owner', { owner: rec.owner }))));
        }
        sec.appendChild(rail);
      }
      sec.onclick = (ev) => {
        if (ev && ev.target && typeof ev.target.closest === 'function' && ev.target.closest('a, button')) return;
        openRecord(store, rec);
      };
      flow.appendChild(sec);
    };

    const appendInkBlock = (singleStroke = null, layoutOverride = null) => {
      const inkStrokes = singleStroke
        ? [singleStroke].filter((b) => b && Array.isArray(b.pts) && b.pts.length > 1)
        : onCanvas(state.boardels).filter((b) => b.kind === 'ink' && Array.isArray(b.pts) && b.pts.length > 1);
      if (inkStrokes.length === 0) return;
      const sec = mk('section', 'tk-pub-block tk-pub-card');
      sec.dataset.span = layoutOverride?.span || (isMag ? 'float-right' : isDash ? 'half' : 'full');
      sec.dataset.wrap = layoutOverride?.wrap || (isMag ? 'around' : 'break');
      sec.appendChild(
        mk(
          'h4',
          'tk-pub-block-title',
          singleStroke
            ? singleStroke.name || singleStroke.title || say('inkPoints', { count: singleStroke.pts.length })
            : say('inkStrokes', { count: inkStrokes.length }),
        ),
      );
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 600 280');
      svg.classList.add('tk-pub-ink-svg');
      for (const s of inkStrokes) {
        const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        poly.setAttribute('points', s.pts.map((p) => p[0] + ',' + p[1]).join(' '));
        poly.setAttribute('fill', 'none');
        poly.setAttribute('stroke', 'var(--tk-brand)');
        poly.setAttribute('stroke-width', '2.5');
        svg.appendChild(poly);
      }
      sec.appendChild(svg);
      if (singleStroke) sec.onclick = () => openRecord('boardels', singleStroke);
      flow.appendChild(sec);
    };

    if (activePage) {
      const pHead = mk('div', 'tk-pub-header');
      pHead.appendChild(mk('h2', 'tk-pub-title', activePage.title || activePage.id));
      if (activePage.summary) pHead.appendChild(mkMarkdown(activePage.summary, 'tk-pub-summary'));
      art.appendChild(pHead);

      const recordsByStore = buildMcpRecordsByStore();
      const livelistById = new Map(state.livelists.map((l) => [l.id, l]));
      const layoutByEl = new Map();
      for (const lay of state.layouts) {
        if (lay && lay.page === activePage.id && lay.el?.id) {
          layoutByEl.set(lay.el.c + ':' + lay.el.id, lay);
        }
      }
      const pagePlacements = state.placements
        .filter((p) => p && p.page === activePage.id && !p.in)
        .slice()
        .sort((a, b) => (a.at || 0) - (b.at || 0));

      let lastSection = null;
      for (const plc of pagePlacements) {
        const store = plc.el?.c;
        const elId = plc.el?.id;
        if (!store || !elId) continue;
        const secLabel = plc.section ? String(plc.section).trim() || null : null;
        if (secLabel && secLabel !== lastSection) {
          flow.appendChild(mk('h3', 'tk-pub-section-head', secLabel));
        }
        lastSection = secLabel;
        const layoutOverride = layoutByEl.get(store + ':' + elId) || null;
        if (store === 'livelists') {
          const ll = livelistById.get(elId);
          if (!ll) continue;
          const matches = evalCuratedLiveList(ll.query, recordsByStore);
          const sec = mk('section', 'tk-pub-block tk-pub-card');
          sec.dataset.span = layoutOverride?.span || 'full';
          sec.dataset.wrap = layoutOverride?.wrap || 'break';
          sec.appendChild(mk('h4', 'tk-pub-block-title', ll.title || ll.query || elId));
          const tbl = mk('table', 'tk-pub-table');
          const thead = document.createElement('thead');
          const hr = document.createElement('tr');
          for (const col of [say('store'), say('item'), say('trustStatus')]) hr.appendChild(mk('th', '', col));
          thead.appendChild(hr);
          tbl.appendChild(thead);
          const tbody = document.createElement('tbody');
          for (const m of matches) {
            const tr = document.createElement('tr');
            tr.className = 'tk-pub-row-clickable';
            tr.appendChild(mk('td', '', m.store));
            tr.appendChild(mk('td', '', m.record.title || m.record.name || m.record.question || m.record.id));
            tr.appendChild(
              mk('td', '', choiceName(m.record.trust_status || m.record.status || m.record.severity || 'not checked')),
            );
            tr.onclick = () => openRecord(m.store, m.record);
            tbody.appendChild(tr);
          }
          tbl.appendChild(tbody);
          sec.appendChild(tbl);
          flow.appendChild(sec);
          continue;
        }
        const list = Array.isArray(recordsByStore[store]) ? recordsByStore[store] : [];
        const rec = list.find((r) => r && (r.id === elId || r.itemId === elId));
        if (!rec) continue;
        if (store === 'boardels' && rec.kind === 'ink') {
          appendInkBlock(rec, layoutOverride);
        } else {
          appendRecordBlock(store, rec, {
            badge: rec.trust_status || rec.status || rec.priority || 'not checked',
            layoutOverride,
          });
        }
      }
      if (flow.children.length === 0) {
        flow.appendChild(mk('p', 'mm-sub', say('emptyPage')));
      }
    } else {
      if (ctx === 'dashboard') {
        for (const n of listHere('now').slice(0, 8)) appendRecordBlock('now', n);
        for (const o of listHere('outcomes').slice(0, 6)) appendRecordBlock('outcomes', o);
        for (const g of listHere('goals').slice(0, 6)) appendRecordBlock('goals', g);
        for (const r of listHere('risks').slice(0, 6))
          appendRecordBlock('risks', r, { badge: r.severity || r.status || 'risk' });
        for (const iss of listHere('issues').slice(0, 6)) appendRecordBlock('issues', iss);
      }
      if (ctx === 'canvas' || ctx === 'all') {
        appendInkBlock();
        for (const it of state.items) appendRecordBlock('items', it, { badge: it.trust_status || 'not checked' });
      }
      if (ctx === 'mission' || ctx === 'all') {
        for (const g of listHere('goals')) appendRecordBlock('goals', g);
        for (const o of listHere('outcomes')) appendRecordBlock('outcomes', o);
      }
      if (ctx === 'plan' || ctx === 'all') {
        for (const s of listHere('schedule')) {
          appendRecordBlock('schedule', s, {
            metaNote: s.target_date
              ? say('target', { date: formats().day(s.target_date) })
              : s.owner
                ? say('owner', { owner: s.owner })
                : '',
          });
        }
        for (const n of listHere('now')) appendRecordBlock('now', n);
      }
      if (ctx === 'finance' || ctx === 'all') {
        for (const sp of listHere('spend_ongoing')) {
          appendRecordBlock('spend_ongoing', sp, {
            metaNote: sp.monthly
              ? say('monthly', { monthly: sp.monthly })
              : sp.amount
                ? say('amount', { amount: sp.amount })
                : '',
          });
        }
        for (const sp of listHere('spend_one_off')) {
          appendRecordBlock('spend_one_off', sp, { metaNote: sp.amount ? say('oneOff', { amount: sp.amount }) : '' });
        }
        for (const c of listHere('contracts')) appendRecordBlock('contracts', c);
        for (const a of listHere('assets')) appendRecordBlock('assets', a);
      }
      if (ctx === 'governance' || ctx === 'all') {
        for (const r of listHere('risks')) appendRecordBlock('risks', r, { badge: r.severity || r.status || 'risk' });
        for (const iss of listHere('issues')) appendRecordBlock('issues', iss);
      }
      if (ctx === 'research' || ctx === 'all') {
        for (const q of state.questions) {
          appendRecordBlock('questions', q, {
            title: q.question || q.id,
            badge: q.priority || 'medium',
            body: q.answer || say('openQuestion'),
          });
        }
        if (ctx === 'research') {
          for (const it of state.items) appendRecordBlock('items', it, { badge: it.trust_status || 'not checked' });
        }
      }

      if (flow.children.length === 0) {
        flow.appendChild(mk('p', 'mm-sub', say('nothingToPublish')));
      }
    }

    art.appendChild(flow);
    card.appendChild(art);
    stack.appendChild(card);
    root.appendChild(stack);
  }

  let areNotesRead = false;
  let isReadingNotes = false;
  /** Nothing is read then, because it would ask to sign in again. */
  let isSignedOut = false;
  /** The notes are read when the first one opens, or when a screen lists them. Says whether that is still going on. */
  function readNotesFirst() {
    if (areNotesRead || isSignedOut || !stage2Host?.loadNotes) return false;
    if (stage2Host.getCachedNodes().length > 0) return !(areNotesRead = true);
    if (isReadingNotes) return true;
    isReadingNotes = true;
    void Promise.resolve(stage2Host.loadNotes())
      .catch(() => {})
      .then(() => {
        areNotesRead = true;
        isReadingNotes = false;
        if (state.lens === 'research') renderAll();
      });
    return true;
  }

  function renderResearchLens(root) {
    const stack = mk('div');
    stack.style.display = 'flex';
    stack.style.flexDirection = 'column';
    stack.style.gap = '14px';

    const ctrUi = window.__TK_CONTAINERS_UI__;
    if (ctrUi && typeof ctrUi.collectTopicContainers === 'function') {
      const isReading = readNotesFirst();
      const mergedPlacements = [...state.placements, ...(stage2Host?.getCachedPlacements?.() || [])];
      const topicContainers = ctrUi.collectTopicContainers({
        activeTopic: SCOPE.isAllAreas(state.researchScope) ? '' : state.researchScope,
        containers: state.containers,
        pages: state.pages,
        sections: state.sections,
        items: state.items,
        nodes: stage2Host?.getCachedNodes?.() || [],
        placements: mergedPlacements,
      });
      stack.appendChild(
        ctrUi.renderContainersAndNarrativesSection({
          doc: document,
          loading: isReading ? say('loading') : null,
          containers: topicContainers,
          areaName: scopeLabel(),
          areaNameOf: SCOPE.isAllAreas(state.researchScope)
            ? (id) => SCOPE.areaLabel(state.topics.find((t) => t.id === id))
            : null,
          onOpenContainer: (entry) => stage2Host?.openContainer?.(entry.id),
          onInspectContainer: (entry) => {
            if (entry.collection && entry.record) openForm(entry.collection, entry.record);
          },
        }),
      );
    }

    const card = mk('section', 'mm-card');
    const openQs = state.questions.filter((q) => !q.answer);
    // The limit of 12 is for each area, so All research shows no limit and checks the area it saves to.
    const openInArea = openQs.filter((q) => SCOPE.inScope(q, state.activeTopic)).length;
    const head = mk('div', 'mm-section-head');
    head.appendChild(
      mk(
        'h2',
        '',
        say(SCOPE.isAllAreas(state.researchScope) ? 'queue' : 'queueOf', {
          open: openQs.length,
          most: 12,
          findings: state.items.length,
        }),
      ),
    );
    const addQ = mk('button', 'mm-icon-btn active', say('addQuestion'));
    addQ.type = 'button';
    addQ.onclick = async () => {
      if (openInArea >= 12) {
        setStatus(say('questionsFull'));
        return;
      }
      const id = uid('q');
      const res = await callTool('thoughtknot_app_save', {
        collection: 'questions',
        record: { id, topic: state.activeTopic, question: say('newQuestion'), priority: 'medium', rev: 1 },
      });
      applySnapshot(res.structuredContent);
    };
    head.appendChild(addQ);
    card.appendChild(head);

    if (state.questions.length === 0 && state.items.length === 0) {
      card.appendChild(mk('p', 'mm-sub', say('noQuestions')));
    } else {
      const tbl = mk('table', 'mm-table');
      const tbody = document.createElement('tbody');
      for (const q of state.questions) {
        const tr = document.createElement('tr');
        tr.appendChild(mk('td', '', say('question')));
        tr.appendChild(mk('td', '', q.question || q.id));
        const c3 = document.createElement('td');
        c3.appendChild(mk('span', 'mm-badge warn', choiceName(q.priority || 'medium')));
        tr.appendChild(c3);
        makeAct(tr, say('inspectQuestion', { name: q.question || q.id }), () => openRecord('questions', q));
        tbody.appendChild(tr);
      }
      for (const it of state.items) {
        const tr = document.createElement('tr');
        tr.appendChild(mk('td', '', say('finding')));
        tr.appendChild(mk('td', '', it.name || it.id));
        const c3 = document.createElement('td');
        const trustRaw = it.trust_status || 'not checked';
        const trustLbl = formatTrustLabel(trustRaw);
        const expiryCue = trustRaw === 'working' ? formatExpiryCue(it) : '';
        c3.appendChild(
          mk('span', 'mm-badge ' + badgeTone(trustRaw), expiryCue ? `${trustLbl} · ${expiryCue}` : trustLbl),
        );
        tr.appendChild(c3);
        makeAct(tr, say('inspectFinding', { name: it.name || it.id }), () => openRecord('items', it));
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      card.appendChild(wrapTableScroll(tbl, say('questionsTable')));
    }
    stack.appendChild(card);
    root.appendChild(stack);
  }

  /** What waits in Review. The button at the top and the Dashboard both show this number. */
  function readReviewCount() {
    const reviewCols = collectReviewCollections();
    const reviewSummary = window.__TK_REVIEW_INBOX__
      ? window.__TK_REVIEW_INBOX__.computeInboxSummary({
          feeds: state.feeds,
          items: state.items,
          files: state.files,
          relations: state.relations,
          sources: state.sources,
          comments: state.comments,
          goals: getStoreList('goals'),
          outcomes: getStoreList('outcomes'),
          decisions: getStoreList('decisions'),
          risks: getStoreList('risks'),
          issues: getStoreList('issues'),
          schedule: getStoreList('schedule'),
          spend_ongoing: getStoreList('spend_ongoing'),
          spend_one_off: getStoreList('spend_one_off'),
          contracts: getStoreList('contracts'),
          watchers: state.watchers,
          derived: state.derived,
          collections: reviewCols,
        })
      : null;
    const openReviewCount = reviewSummary
      ? (reviewSummary.toLookAt ?? reviewSummary.totalOpen)
      : state.comments.filter((c) => c.status !== 'resolved').length;
    return { reviewSummary, openReviewCount };
  }

  function collectReviewCollections() {
    const out = {
      items: state.items,
      files: state.files,
      relations: state.relations,
      sources: state.sources,
    };
    const trustedDefs = TYPE_REG ? TYPE_REG.listTypes({ trusted: true }) : [];
    for (const def of trustedDefs) {
      if (out[def.id]) continue;
      const list = getStoreList(def.id);
      if (Array.isArray(list) && list.length > 0) out[def.id] = list;
    }
    return out;
  }

  const reviewSemanticState = { findings: [], statusNote: '', running: false };

  function renderReviewLens(root) {
    if (window.__TK_REVIEW_INBOX__) {
      const scorer = window.__TK_REVIEW_SCORING__;
      const hasLocalOmlx =
        scorer &&
        typeof scorer.runLocalSemanticCheck === 'function' &&
        typeof window.__tkHostApi === 'function' &&
        Boolean(state.appSettingsStatus && state.appSettingsStatus.omlxUrl);
      const card = window.__TK_REVIEW_INBOX__.renderReviewInbox({
        feeds: state.feeds,
        items: state.items,
        files: state.files,
        relations: state.relations,
        sources: state.sources,
        comments: state.comments,
        goals: getStoreList('goals'),
        outcomes: getStoreList('outcomes'),
        decisions: getStoreList('decisions'),
        risks: getStoreList('risks'),
        issues: getStoreList('issues'),
        schedule: getStoreList('schedule'),
        spend_ongoing: getStoreList('spend_ongoing'),
        spend_one_off: getStoreList('spend_one_off'),
        contracts: getStoreList('contracts'),
        watchers: state.watchers,
        derived: state.derived,
        collections: collectReviewCollections(),
        contextState: state,
        // Beside an assistant there is no door of the user's own, so nothing of it is shown.
        readChanges:
          typeof window.__tkHostApi === 'function' ? () => window.__tkHostApi('/api/core/research/review') : null,
        openChange: ({ id, note }) => stage2Host?.openContainer(note.id, `review:${id}`),
        semanticFindings: reviewSemanticState.findings,
        semanticCheckStatus: reviewSemanticState.statusNote,
        onRunLocalSemanticCheck: hasLocalOmlx
          ? async (summary) => {
              if (reviewSemanticState.running) return;
              reviewSemanticState.running = true;
              reviewSemanticState.statusNote = say('checking');
              renderAll();
              const incoming = []
                .concat((summary && summary.openSignals) || [])
                .concat(((summary && summary.needsCheck) || []).map((e) => e.rec));
              const existing = []
                .concat(getStoreList('decisions'), getStoreList('goals'), getStoreList('outcomes'), state.sources)
                .filter((r) => r && (r.trust_status === 'official' || r.trust_status === 'working'));
              const out = await scorer.runLocalSemanticCheck({
                incoming,
                existing,
                baseUrl: state.appSettingsStatus.omlxUrl,
                privacyTier: 'tier2_research',
                omlxChatFn: ({ messages, model }) =>
                  window.__tkHostApi('/api/ai/chat', {
                    method: 'POST',
                    body: { messages, model, zone: 'research' },
                  }),
              });
              reviewSemanticState.running = false;
              reviewSemanticState.findings = Array.isArray(out.findings) ? out.findings : [];
              reviewSemanticState.statusNote = out.note || '';
              setStatus(reviewSemanticState.statusNote || say('checked'));
              renderAll();
            }
          : null,
        badgeTone,
        onAddSignal: async () => {
          const id = uid('sig');
          const res = await callTool('thoughtknot_app_save', {
            collection: 'feeds',
            record: {
              id,
              topic: state.activeTopic,
              title: say('newSignal'),
              channel: 'manual',
              status: 'open',
              summary: '',
              rev: 1,
            },
          });
          applySnapshot(res.structuredContent);
          const created = state.feeds.find((f) => f.id === id);
          if (created) openRecord('feeds', created);
        },
        onAddComment: async (kind) => {
          const id = uid('ann');
          const targetId = state.selected ? state.selected.rec.id : getStoreList('goals')[0]?.id || 'workspace';
          const res = await callTool('thoughtknot_app_save', {
            collection: 'comments',
            record: {
              id,
              topic: state.activeTopic,
              itemId: targetId,
              kind,
              status: 'open',
              body: say('newComment', { kind }),
              assignee: '',
              rev: 1,
            },
          });
          applySnapshot(res.structuredContent);
        },
        onPromoteSignal: async (sig) => {
          const noteId = uid('note');
          await callTool('thoughtknot_app_save', {
            collection: 'items',
            record: {
              id: noteId,
              topic: sig.topic || state.activeTopic,
              kind: 'note',
              name: sig.title || sig.name || sig.id,
              note: sig.summary || sig.body || sig.note || '',
              properties: { copied_from: `feeds/${sig.id}` },
              trust_status: 'not checked',
              status: 'not checked',
              rev: 1,
            },
          });
          const res = await callTool('thoughtknot_app_save', {
            collection: 'feeds',
            record: Object.assign({}, sig, { status: 'resolved', promoted_to: noteId, rev: (sig.rev || 0) + 1 }),
          });
          applySnapshot(res.structuredContent);
          setStatus(say('promotedSignal', { noteId }));
        },
        onDismissSignal: async (sig) => {
          const res = await callTool('thoughtknot_app_save', {
            collection: 'feeds',
            record: Object.assign({}, sig, { status: 'dismissed', rev: (sig.rev || 0) + 1 }),
          });
          applySnapshot(res.structuredContent);
        },
        onAcceptNeedsCheck: async (collection, rec) => {
          const next = Object.assign({}, rec, { trust_status: 'my link', rev: (rec.rev || 0) + 1 });
          if (next.status === 'not checked') next.status = 'my link';
          const res = await callTool('thoughtknot_app_save', { collection, record: next });
          applySnapshot(res.structuredContent);
          setStatus(say('accepted', { collection, id: rec.id }));
        },
        onMarkWorkingNeedsCheck: async (collection, rec) => {
          const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
          const next = Object.assign({}, rec, {
            trust_status: 'working',
            expires_at: expiresAt,
            rev: (rec.rev || 0) + 1,
          });
          if (next.status === 'not checked') next.status = 'working';
          const res = await callTool('thoughtknot_app_save', { collection, record: next });
          applySnapshot(res.structuredContent);
          setStatus(say('markedWorking', { collection, id: rec.id, date: formats().day(expiresAt.slice(0, 10)) }));
        },
        onRequestOfficialConfirm: async (collection, rec) => {
          if (typeof window.__tkHostApi !== 'function') {
            setStatus(say('needsHost'));
            return;
          }
          const next = Object.assign({}, rec, { trust_status: 'official', rev: (rec.rev || 0) + 1 });
          if (next.status === 'not checked' || next.status === 'my link' || next.status === 'working') {
            next.status = 'official';
          }
          try {
            const resp = await window.__tkHostApi(
              `/api/zones/research/collections/${encodeURIComponent(collection)}/${encodeURIComponent(rec.id)}`,
              { method: 'PUT', body: next },
            );
            if (typeof window.__TK_REFRESH_HOST_STATUS__ === 'function') {
              await window.__TK_REFRESH_HOST_STATUS__();
            }
            if (resp && resp.status === 'confirm_required') {
              setStatus(say('waitsForConfirm'));
              return;
            }
            setStatus(say('needsConfirm', { collection, id: rec.id }));
          } catch (err) {
            setStatus(say('queueFailed', { reason: err?.message || err }));
          }
        },
        onGroupReviewItem: async (collection, rec, matches) => {
          const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
          const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
          const prevGroup = Array.isArray(prevReview.grouped_with) ? prevReview.grouped_with : [];
          const incoming = Array.isArray(matches) ? matches.map((m) => String(m || '').trim()).filter(Boolean) : [];
          const merged = Array.from(new Set([...prevGroup, ...incoming]));
          const next = Object.assign({}, rec, {
            properties: Object.assign({}, prevProps, {
              review: Object.assign({}, prevReview, {
                grouped_with: merged,
                grouped_at: new Date().toISOString(),
              }),
            }),
            rev: (rec.rev || 0) + 1,
          });
          try {
            const res = await callTool('thoughtknot_app_save', { collection, record: next });
            applySnapshot(res.structuredContent);
            setStatus(say('grouped', { collection, id: rec.id, count: merged.length }));
          } catch (err) {
            setStatus(say('groupFailed', { reason: err?.message || err }));
          }
        },
        onDismissNeedsCheck: async (collection, rec) => {
          const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
          const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
          const next = Object.assign({}, rec, {
            properties: Object.assign({}, prevProps, {
              review: Object.assign({}, prevReview, {
                state: 'dismissed',
                dismissed_at: new Date().toISOString(),
              }),
            }),
            rev: (rec.rev || 0) + 1,
          });
          try {
            const res = await callTool('thoughtknot_app_save', { collection, record: next });
            applySnapshot(res.structuredContent);
            setStatus(say('dismissed', { collection, id: rec.id }));
          } catch (err) {
            setStatus(say('dismissFailed', { reason: err?.message || err }));
          }
        },
        onRestoreNeedsCheck: async (collection, rec) => {
          const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
          const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
          const next = Object.assign({}, rec, {
            properties: Object.assign({}, prevProps, {
              review: Object.assign({}, prevReview, {
                state: 'open',
                dismissed_at: null,
              }),
            }),
            rev: (rec.rev || 0) + 1,
          });
          try {
            const res = await callTool('thoughtknot_app_save', { collection, record: next });
            applySnapshot(res.structuredContent);
            setStatus(say('backInInbox', { collection, id: rec.id }));
          } catch (err) {
            setStatus(say('restoreFailed', { reason: err?.message || err }));
          }
        },
        onResolveComment: async (c) => {
          const res = await callTool('thoughtknot_app_save', {
            collection: 'comments',
            record: Object.assign({}, c, { status: 'resolved', rev: (c.rev || 0) + 1 }),
          });
          applySnapshot(res.structuredContent);
        },
        onSnoozeReviewItem: async (collection, rec, info) => {
          const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
          const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
          const isUnsnooze = !info || !info.snoozed_until;
          const prevCount = Number(prevReview.snooze_count || 0) || 0;
          const nextCount = isUnsnooze ? prevCount : Math.max(prevCount + 1, Number(info.snooze_count || 0) || 0);
          const nextReview = Object.assign({}, prevReview, {
            snoozed_until: isUnsnooze ? null : String(info.snoozed_until),
            snooze_count: nextCount,
          });
          const next = Object.assign({}, rec, {
            properties: Object.assign({}, prevProps, { review: nextReview }),
            rev: (rec.rev || 0) + 1,
          });
          try {
            const res = await callTool('thoughtknot_app_save', { collection, record: next });
            applySnapshot(res.structuredContent);
            if (isUnsnooze) {
              setStatus(say('unsnoozed', { collection, id: rec.id }));
            } else {
              const date = formats().day(String(info.snoozed_until).slice(0, 10));
              const said = { collection, id: rec.id, date, times: nextCount };
              setStatus(say(nextCount >= 3 ? 'snoozedAgain' : 'snoozed', said));
            }
          } catch (err) {
            setStatus(say('snoozeFailed', { reason: err?.message || err }));
          }
        },
        onRerender: () => renderAll(),
        onUndoAction: async (snapshots) => {
          let lastSnap = null;
          for (const snap of Array.isArray(snapshots) ? snapshots : []) {
            if (!snap || !snap.collection || !snap.rec || !snap.rec.id) continue;
            const list = getStoreList(snap.collection);
            const cur = Array.isArray(list) ? list.find((r) => r && r.id === snap.rec.id) : null;
            const nextRev = Math.max(Number(cur?.rev || 0), Number(snap.rec.rev || 0)) + 1;
            const res = await callTool('thoughtknot_app_save', {
              collection: snap.collection,
              record: Object.assign({}, snap.rec, { rev: nextRev }),
            });
            lastSnap = res.structuredContent;
          }
          if (lastSnap) applySnapshot(lastSnap);
          setStatus(say('undidReview'));
        },
        onOpenRecord: (collection, rec) => openRecord(collection, rec),
      });
      root.appendChild(card);
      return;
    }
    const card = mk('section', 'mm-card');
    card.appendChild(mk('h2', '', say('reviewInbox')));
    card.appendChild(mk('p', 'mm-sub', say('noInbox')));
    root.appendChild(card);
  }

  function renderHistoryLens(root) {
    const card = mk('section', 'mm-card');
    card.appendChild(mk('h2', '', say('versions')));
    const st6 = window.__TK_STAGE6__;
    if (st6) card.appendChild(st6.renderHistoryControlsBar());
    const visibleJournal = st6 ? st6.filterJournalByPreset(state.journal) : state.journal;
    if (visibleJournal.length === 0) {
      card.appendChild(mk('p', 'mm-sub', say('noVersions')));
    }
    for (const v of visibleJournal) {
      const box = mk('div', 'tk-pub-card');
      box.style.marginTop = '10px';
      const rh = mk('div', 'tk-pub-block-head');
      rh.appendChild(mk('strong', '', v.summary || v.action + ' ' + v.collection + '/' + v.recordId));
      rh.appendChild(mk('span', 'mm-badge', (v.ts || '').slice(0, 19).replace('T', ' ')));
      box.appendChild(rh);
      if (st6 && st6.isRawJson()) {
        box.appendChild(mk('pre', 'mm-mono', JSON.stringify({ before: v.before, after: v.after }, null, 2)));
      } else {
        const keys = new Set([...Object.keys(v.before || {}), ...Object.keys(v.after || {})]);
        for (const k of keys) {
          if (k === 'control' || k === 'rev') continue;
          const a = JSON.stringify((v.before || {})[k]);
          const b = JSON.stringify((v.after || {})[k]);
          if (a === b) continue;
          if (a === undefined) box.appendChild(mk('div', 'diff-add', '+ ' + k + ': ' + b));
          else if (b === undefined) box.appendChild(mk('div', 'diff-del', '− ' + k + ': ' + a));
          else box.appendChild(mk('div', 'diff-mod', '~ ' + k + ': ' + a + ' → ' + b));
        }
      }
      if (v.before) {
        const rb = mk('button', 'mm-icon-btn', say('restoreThis'));
        rb.style.marginTop = '8px';
        rb.onclick = async () => {
          try {
            if (state.sqlcipherConnected && LIVE_MISSION_SET.has(v.collection)) {
              const current = getStoreList(v.collection).find((r) => r && r.id === v.recordId) || null;
              const restored = Object.assign({}, v.before, {
                id: v.recordId,
                rev: Math.max(Number(current?.rev || 0), Number(v.before.rev || 0)) + 1,
                ...(current?.etag ? { etag: current.etag } : {}),
              });
              if (restored.trust_status === 'official') restored.trust_status = 'not checked';
              if (restored.status === 'official') restored.status = 'not checked';
              const res = await callTool('thoughtknot_app_save', {
                collection: v.collection,
                record: restored,
                // This is kept in the history of the record.
                // eslint-disable-next-line thoughtknot/words-in-a-list
                reason: `Restored ${v.collection}/${v.recordId} from ${v.id}`,
              });
              applySnapshot(res.structuredContent);
              setStatus(say('restoredInVault', { collection: v.collection, recordId: v.recordId }));
            } else {
              const res = await callTool('thoughtknot_app_restore', { versionId: v.id });
              applySnapshot(res.structuredContent);
              setStatus(say('restored', { collection: v.collection, recordId: v.recordId }));
            }
          } catch (err) {
            setStatus(say('restoreFailed', { reason: err?.message || err }));
          }
        };
        box.appendChild(rb);
      }
      card.appendChild(box);
    }
    root.appendChild(card);
  }

  function rectFor(item, idx) {
    return {
      x: typeof item.x === 'number' ? item.x : 40 + (idx % 3) * 240,
      y: typeof item.y === 'number' ? item.y : 40 + Math.floor(idx / 3) * 120,
      w: item.w || 210,
      h: item.h || 84,
    };
  }

  let liveStrokeEl = null;

  function renderLiveStroke() {
    if (!state.stroke || state.stroke.length < 2) {
      if (liveStrokeEl && liveStrokeEl.parentNode) liveStrokeEl.parentNode.removeChild(liveStrokeEl);
      liveStrokeEl = null;
      return;
    }
    if (!liveStrokeEl || liveStrokeEl.parentNode !== el.ink) {
      liveStrokeEl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      liveStrokeEl.setAttribute('data-live-stroke', 'true');
      liveStrokeEl.setAttribute('fill', 'none');
      liveStrokeEl.setAttribute('stroke', 'var(--tk-warn)');
      liveStrokeEl.setAttribute('stroke-width', '2.5');
      liveStrokeEl.setAttribute('stroke-linecap', 'round');
      el.ink.appendChild(liveStrokeEl);
    }
    liveStrokeEl.setAttribute('points', state.stroke.map((p) => p[0] + ',' + p[1]).join(' '));
  }

  /** The canvas is one drawing surface, so it shows one area: General while All research is chosen. */
  const onCanvas = (records) => records.filter((r) => SCOPE.inScope(r, state.activeTopic));

  function renderCanvas() {
    el.nodes.textContent = '';
    el.edges.textContent = '';
    el.ink.textContent = '';
    liveStrokeEl = null;
    const rects = new Map();
    onCanvas(state.items).forEach((item, idx) => {
      const r = rectFor(item, idx);
      rects.set(item.id, r);
      const d = mk('div', 'canvas-card' + (state.selected?.rec?.id === item.id ? ' selected' : ''));
      d.style.left = r.x + 'px';
      d.style.top = r.y + 'px';
      d.appendChild(mk('strong', '', item.name || item.id));
      d.appendChild(mk('div', 'mm-sub', choiceName(item.trust_status || 'not checked')));
      d.onpointerdown = (ev) => {
        if (state.tool === 'ink' || state.tool === 'lasso') return;
        ev.stopPropagation();
        if (state.tool === 'connect') {
          if (!state.connectFrom) {
            state.connectFrom = item.id;
            setStatus(say('pickTarget'));
          } else if (state.connectFrom !== item.id) {
            const from = state.connectFrom;
            state.connectFrom = null;
            callTool('thoughtknot_app_save', {
              collection: 'relations',
              record: {
                id: uid('rel'),
                topic: state.activeTopic,
                from,
                to: item.id,
                label: say('relatesTo'),
                trust_status: 'not checked',
                routing_mode: 'auto_orthogonal',
                rev: 1,
              },
            }).then((res) => {
              setTool('select');
              applySnapshot(res.structuredContent);
            });
          }
          return;
        }
        openRecord('items', item);
      };
      el.nodes.appendChild(d);
    });
    for (const r of state.relations) {
      const f = rects.get(r.from),
        t = rects.get(r.to);
      if (!f || !t) continue;
      const routed = routeConnector({
        fromRect: f,
        toRect: t,
        obstacles: [],
        mode: r.routing_mode || 'auto_orthogonal',
      });
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', routed.svgPath);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', 'var(--tk-brand)');
      p.setAttribute('stroke-width', '2.2');
      el.edges.appendChild(p);
    }
    for (const b of onCanvas(state.boardels)) {
      if (!Array.isArray(b.pts) || b.pts.length < 2) continue;
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute('points', b.pts.map((p) => p[0] + ',' + p[1]).join(' '));
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', 'var(--tk-warn)');
      poly.setAttribute('stroke-width', '2.5');
      poly.setAttribute('stroke-linecap', 'round');
      el.ink.appendChild(poly);
    }
    if (state.stroke && state.stroke.length >= 2) renderLiveStroke();
  }

  function buildTypedFieldControl(field, rec) {
    const labelText = fieldName(field.label) + (field.unit ? ' (' + field.unit + ')' : '');
    const wrap = mk('label', '', labelText);
    const val = rec[field.key];
    let control;
    let read;

    if (field.type === 'textarea') {
      control = mk('textarea');
      control.rows = 4;
      control.value = val === undefined || val === null ? '' : String(val);
      read = () => control.value;
    } else if (field.type === 'number') {
      control = mk('input');
      control.type = 'number';
      control.step = 'any';
      control.value = val === undefined || val === null || val === '' ? '' : String(val);
      read = () => (control.value === '' ? undefined : Number(control.value));
    } else if (field.type === 'date') {
      control = mk('input');
      control.type = 'date';
      control.value = typeof val === 'string' ? val.slice(0, 10) : '';
      read = () => control.value || undefined;
    } else if (field.type === 'select') {
      control = mk('select');
      const opts = Array.isArray(field.enum) ? field.enum.slice() : [];
      const names = {
        trust_status: formatTrustLabel,
        default_layout: window.__TK_CONTAINERS_UI__?.formatContainerLayoutLabel,
      };
      const nameOf = names[field.key] ?? choiceName;
      if (val !== undefined && val !== null && val !== '' && !opts.includes(String(val))) {
        opts.unshift(String(val));
      }
      if (!field.required) {
        const emptyOpt = mk('option', '', '—');
        emptyOpt.value = '';
        control.appendChild(emptyOpt);
      }
      for (const opt of opts) {
        // A name from an older app that is not offered any more can read like one that is.
        const isOlder = field.key === 'default_layout' && !field.enum?.includes(opt);
        const o = mk('option', '', isOlder ? `${nameOf(opt)} (${opt})` : nameOf(opt));
        o.value = opt;
        o.selected = val !== undefined && val !== null && String(val) === opt;
        control.appendChild(o);
      }
      read = () => control.value || undefined;
    } else if (field.type === 'boolean') {
      wrap.style.flexDirection = 'row';
      wrap.style.alignItems = 'center';
      wrap.style.gap = '8px';
      control = mk('input');
      control.type = 'checkbox';
      control.checked = Boolean(val);
      read = () => Boolean(control.checked);
    } else if (field.type === 'tags') {
      control = mk('input');
      control.type = 'text';
      control.placeholder = 'tag1, tag2';
      control.value = Array.isArray(val) ? val.join(', ') : typeof val === 'string' ? val : '';
      read = () =>
        control.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    } else {
      control = mk('input');
      control.type = 'text';
      control.value = val === undefined || val === null ? '' : String(val);
      read = () => control.value;
    }

    control.dataset.fieldKey = field.key;
    control.dataset.fieldType = field.type;
    if (field.required) control.required = true;
    wrap.appendChild(control);
    return { wrap, key: field.key, label: labelText, control, read };
  }

  let lastDrawerOpener = null;

  const PAGE = window.__TK_STAGE2_MODULES__?.['./record-page.js'];
  /** The rest of the page, which the open record lies over. */
  const underPage = () => [document.querySelector?.('.mm-wrap'), $('floatingActionStack')];
  let pageLens = null;
  let reopenNote = null;

  function closeDrawer({ restoreFocus = true } = {}) {
    if (!el.drawer || el.drawer.hidden) return;
    el.drawer.hidden = true;
    PAGE?.showAsPage(document, underPage(), false);
    const goBack = reopenNote;
    reopenNote = null;
    if (goBack && restoreFocus) return void goBack();
    const opener = lastDrawerOpener;
    lastDrawerOpener = null;
    if (restoreFocus && opener && opener.isConnected && typeof opener.focus === 'function') {
      try {
        opener.focus();
      } catch (_) {}
    }
  }

  function buildMarkdownPreview(textarea, initialText) {
    const details = mk('details', 'tk-md-preview-details');
    details.open = Boolean(String(initialText || '').trim());
    details.appendChild(mk('summary', '', say('preview')));
    const preview = mk('div', 'tk-md-preview');
    const sync = () => {
      preview.textContent = '';
      const text = String(textarea.value || '');
      if (!text.trim()) {
        preview.appendChild(mk('span', 'mm-sub', say('nothingYet')));
        return;
      }
      if (window.__TK_MARKDOWN__ && typeof window.__TK_MARKDOWN__.renderMarkdown === 'function') {
        preview.appendChild(window.__TK_MARKDOWN__.renderMarkdown(text, { compact: true }));
      } else {
        preview.appendChild(mk('p', 'tk-pub-prose', text));
      }
    };
    sync();
    if (typeof textarea.addEventListener === 'function') {
      textarea.addEventListener('input', sync);
    }
    details.appendChild(preview);
    return details;
  }

  const makeRecord = (col, id, topic) =>
    TYPE_REG ? emptyRecord(col, { id, topic }) : { id, topic, title: say('newRecord', { kind: col }), rev: 1 };

  let opening = 0;
  /** A note opens in the note screen, front and centre. Anything else opens as a page of its fields (#3675). */
  async function openRecord(collection, rec) {
    const nth = (opening += 1);
    const { lens } = state;
    const isInNotes = collection === 'items' && stage2Host && (await PAGE?.isNote(collection, rec, stage2Host.coreApi));
    // Another one was pressed, or another screen was chosen meanwhile.
    if (nth !== opening || lens !== state.lens) return;
    if (!isInNotes) return openForm(collection, rec);
    // It can be pressed on the page of another record, which must not stay under it.
    closeDrawer({ restoreFocus: false });
    stage2Host.openContainer(rec.id);
  }

  /** Every field of the note that is open, for those that the note screen does not show. */
  function openFieldsOfNote(id, nodes = []) {
    const { collection, id: at } = PAGE.recordAt(nodes.find((one) => one.id === id)) ?? { collection: 'items', id };
    const find = () => getStoreList(collection).find((one) => one.id === at);
    if (!find()) return [];
    // The note may have been changed since the last reading, and an older copy must not be saved over it.
    const run = async () => {
      await stage2Host.readAgain().catch(() => {});
      if (find()) openForm(collection, find());
    };
    return [{ label: PAGE.recordWords('allFields'), wide: true, run }];
  }

  /** `isNew` is for a record that is not stored yet. */
  function openForm(collection, rec, { isNew = false } = {}) {
    opening += 1;
    // Notes lie over everything else, so they step aside, and come back afterwards.
    if (stage2Host?.isOverlayOpen()) {
      stage2Host.closeNotesOverlay();
      reopenNote = () => stage2Host.openNotesOverlay({ isBack: true });
    }
    const active = document.activeElement;
    if (el.drawer.hidden && active && (!el.drawer.contains || !el.drawer.contains(active))) {
      lastDrawerOpener = active;
    }
    state.selected = { collection, rec };
    el.drawer.hidden = false;
    pageLens = state.lens;
    PAGE?.showAsPage(document, underPage(), true);
    el.drawer.scrollTop = 0;
    if ($('recordSaid')) $('recordSaid').textContent = '';
    const typeDef = TYPE_REG ? TYPE_REG.getTypeDef(collection) : null;
    el.insHead.textContent =
      (typeDef ? typeDef.icon + ' ' + kindName(typeDef.label) : collection) +
      ' · ' +
      (rec.title || rec.name || rec.question || rec.term || rec.id);
    el.insBody.textContent = '';

    const ctxMod = window.__TK_NOTE_CONTEXT__;
    if (ctxMod && typeof ctxMod.renderNoteContextCard === 'function') {
      const ctxCard = ctxMod.renderNoteContextCard({
        collection,
        rec,
        state,
        badgeTone,
        onNavigate: (targetStore, targetRec) => {
          if (targetStore && targetRec) openRecord(targetStore, targetRec);
        },
      });
      if (ctxCard) el.insBody.appendChild(ctxCard);
    }

    const appendFieldWithPreview = (b, fieldType) => {
      el.insBody.appendChild(b.wrap);
      if (fieldType === 'textarea') {
        const ta = b.wrap.querySelector ? b.wrap.querySelector('textarea') : null;
        if (ta) el.insBody.appendChild(buildMarkdownPreview(ta, ta.value));
      }
    };

    const bindings = [];
    if (typeDef && Array.isArray(typeDef.fields) && typeDef.fields.length > 0) {
      for (const field of typeDef.fields) {
        const b = buildTypedFieldControl(field, rec);
        bindings.push(b);
        appendFieldWithPreview(b, field.type);
      }
    } else {
      const titleKey =
        rec.question !== undefined
          ? 'question'
          : rec.body !== undefined
            ? 'body'
            : rec.title !== undefined
              ? 'title'
              : rec.term !== undefined
                ? 'term'
                : 'name';
      const bodyKey =
        rec.answer !== undefined
          ? 'answer'
          : rec.definition !== undefined
            ? 'definition'
            : rec.summary !== undefined
              ? 'summary'
              : rec.mitigation !== undefined
                ? 'mitigation'
                : 'note';
      const b1 = buildTypedFieldControl({ key: titleKey, label: titleKey, type: 'text' }, rec);
      const b2 = buildTypedFieldControl({ key: bodyKey, label: bodyKey, type: 'textarea' }, rec);
      bindings.push(b1, b2);
      el.insBody.appendChild(b1.wrap);
      appendFieldWithPreview(b2, 'textarea');
    }

    const hasTrustControl = bindings.some((b) => b.key === 'trust_status');
    const hasExpiresControl = bindings.some((b) => b.key === 'expires_at');
    if ((hasTrustControl || rec.trust_status === 'working' || rec.expires_at) && !hasExpiresControl) {
      const expWrap = mk('label', '', say('expiresHow'));
      const expRow = mk('div', 'mm-icon-group');
      const expInput = mk('input');
      expInput.type = 'date';
      expInput.dataset.fieldKey = 'expires_at';
      expInput.value = typeof rec.expires_at === 'string' ? rec.expires_at.slice(0, 10) : '';
      const expBtn = mk('button', 'mm-icon-btn', '+30d');
      expBtn.type = 'button';
      expBtn.onclick = () => {
        expInput.value = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        form?.typed();
      };
      expRow.append(expInput, expBtn);
      expWrap.appendChild(expRow);
      if (rec.expires_at) {
        expWrap.appendChild(mk('span', 'mm-sub', formatExpiryCue(rec)));
      }
      el.insBody.appendChild(expWrap);
      bindings.push({
        wrap: expWrap,
        key: 'expires_at',
        label: say('expires'),
        control: expInput,
        read: () => {
          const v = expInput.value.trim();
          if (!v) return null;
          if (typeof rec.expires_at === 'string' && rec.expires_at.startsWith(v)) return rec.expires_at;
          return `${v}T00:00:00.000Z`;
        },
      });
    }

    const row = mk('div', 'mm-icon-group');
    const bSave = mk('button', 'mm-icon-btn active', say('save'));
    bSave.type = 'button';
    let base = rec;
    /** The values that are stored now, as they would stand in the boxes. */
    const readLatest = async () => {
      const { structuredContent: snap } = await callTool('thoughtknot_app_snapshot', {
        topic: rec.topic || state.activeTopic,
      });
      const lists = [snap?.missionStores?.[collection], snap?.[collection]];
      const same = lists.flatMap((list) => (Array.isArray(list) ? list : [])).filter((one) => one.id === rec.id);
      // A new note is stored in two forms with one id, and only one of them has an area.
      const found = same.find((one) => one.topic === rec.topic) ?? same[0];
      if (!found) return null;
      base = found;
      const now = {};
      for (const b of bindings) {
        const { fieldType } = b.control.dataset;
        const field = typeDef?.fields?.find((f) => f.key === b.key) ?? { key: b.key, label: '', type: fieldType };
        const { control } = buildTypedFieldControl(b.key === 'expires_at' ? { ...field, type: 'date' } : field, found);
        now[b.key] = control.type === 'checkbox' ? Boolean(control.checked) : String(control.value ?? '');
      }
      return now;
    };
    const saveDrawer = async ({ changed = null, hasMore = () => false } = {}) => {
      const next = Object.assign({}, base, { rev: (base.rev || 0) + 1 });
      for (const b of bindings) {
        // Something that someone else changed meanwhile, and the user did not, stays as it is now.
        if (base !== rec && changed && !changed.includes(b.key)) continue;
        const v = b.read();
        if (v === undefined) {
          if (base[b.key] !== undefined) delete next[b.key];
        } else if (v === '' && base[b.key] === undefined) {
          continue;
        } else {
          next[b.key] = v;
        }
      }
      const alreadyOfficial = (base.trust_status ?? base.status) === 'official';
      const incomingOfficial = next.trust_status === 'official' || next.status === 'official';
      // Words that came while it was being saved stay on the screen.
      const closeThis = () => (state.selected?.rec === rec && !hasMore() ? closeDrawer() : undefined);
      if (incomingOfficial && !alreadyOfficial) {
        if (typeof window.__tkHostApi !== 'function') {
          throw new Error('Official promotion requires the local ThoughtKnot host bar (Confirm dialog).');
        }
        const resp = await window.__tkHostApi(
          `/api/zones/research/collections/${encodeURIComponent(collection)}/${encodeURIComponent(rec.id)}`,
          { method: 'PUT', body: next },
        );
        closeThis();
        if (typeof window.__TK_REFRESH_HOST_STATUS__ === 'function') {
          await window.__TK_REFRESH_HOST_STATUS__();
        }
        if (resp?.status === 'confirm_required') {
          setStatus(say('waitsForConfirm'));
          return;
        }
        const snapRes = await callTool('thoughtknot_app_snapshot', { topic: state.activeTopic });
        applySnapshot(snapRes.structuredContent);
        setStatus(say('saved', { collection, id: rec.id }));
        return;
      }
      const res = await callTool('thoughtknot_app_save', { collection, record: next });
      closeThis();
      applySnapshot(res.structuredContent);
      setStatus(say('saved', { collection, id: rec.id }));
    };
    const form = forms?.open({
      // One that is not stored is in no list, so its name has what it takes to make it again.
      name: isNew
        ? `new-record/${collection}/${encodeURIComponent(rec.topic ?? '')}/${rec.id}`
        : `record/${collection}/${rec.id}`,
      isNew,
      title: String(rec.title || rec.name || rec.question || rec.term || rec.id),
      host: el.insBody,
      fields: bindings,
      latest: readLatest,
      save: saveDrawer,
      isShown: () => !el.drawer.hidden && state.selected?.rec === rec,
    });
    bSave.onclick = async () => {
      try {
        await (form ? form.save() : saveDrawer());
      } catch (err) {
        setStatus(say('saveFailed', { reason: err?.message || err }));
      }
    };
    const bDel = mk('button', 'mm-icon-btn danger', say('delete'));
    bDel.type = 'button';
    bDel.onclick = async () => {
      const confirmFn = window.__TK_CONFIRM__;
      if (typeof confirmFn === 'function') {
        const ok = await confirmFn({
          title: say('deleteAsk'),
          message: say('deleteAskHow', { collection, id: rec.id }),
          confirmLabel: say('delete'),
          danger: true,
        });
        if (!ok) return;
      }
      try {
        const res = await callTool('thoughtknot_app_delete', { collection, id: rec.id, expectedEtag: rec.etag });
        // The note is gone, so there is none to go back to.
        reopenNote = null;
        closeDrawer();
        state.selected = null;
        forms?.forget(`record/${collection}/${rec.id}`);
        applySnapshot(res.structuredContent);
        setStatus(say('deleted', { collection, id: rec.id }));
      } catch (err) {
        setStatus(say('deleteFailed', { reason: err?.message || err }));
      }
    };
    row.appendChild(bSave);
    row.appendChild(bDel);
    el.insBody.appendChild(row);

    const ctrUi = window.__TK_CONTAINERS_UI__;
    const showContainerActions =
      ctrUi &&
      (collection === 'items' || rec.role === 'container' || ['containers', 'pages', 'sections'].includes(collection));
    if (showContainerActions) {
      const allPlcs = [...state.placements, ...(stage2Host?.getCachedPlacements?.() || [])];
      const candidates = ctrUi.listPlaceableElements({
        containerId: rec.id,
        items: state.items,
        placements: allPlcs,
        activeTopic: SCOPE.hasNoArea(rec) ? '' : rec.topic,
      });
      const placeChild = async (parentId, childId) => {
        const orderIdx = ctrUi.nextChildOrderIndex(allPlcs, parentId);
        return callTool('thoughtknot_app_save', {
          collection: 'placements',
          record: {
            id: uid('plc'),
            topic: rec.topic || state.activeTopic,
            parent_id: parentId,
            child_id: childId,
            order_idx: orderIdx,
            rev: 1,
          },
        });
      };
      el.insBody.appendChild(
        ctrUi.renderNoteContainerActions({
          doc: document,
          rec,
          collection,
          candidateElements: candidates,
          placements: allPlcs,
          onPromoteNote:
            collection === 'items'
              ? async (target, layoutMode, childId) => {
                  try {
                    const promoted = ctrUi.buildPromotedNoteRecord(target, layoutMode);
                    let res = await callTool('thoughtknot_app_save', { collection: 'items', record: promoted });
                    if (childId && childId !== target.id) {
                      res = await placeChild(target.id, childId);
                    }
                    applySnapshot(res.structuredContent);
                    stage2Host?.reloadIfActive?.();
                    const refreshed = state.items.find((x) => x.id === target.id) || promoted;
                    openForm('items', refreshed);
                    setStatus(
                      say(childId ? 'convertedAndAdded' : 'converted', {
                        name: target.name || target.id,
                        layout: ctrUi.formatContainerLayoutLabel(layoutMode),
                      }),
                    );
                  } catch (err) {
                    setStatus(say('convertFailed', { reason: err?.message || err }));
                  }
                }
              : null,
          onAddElement: async (target, childId) => {
            try {
              const res = await placeChild(target.id, childId);
              applySnapshot(res.structuredContent);
              stage2Host?.reloadIfActive?.();
              const list = Array.isArray(state[collection]) ? state[collection] : [];
              const refreshed = list.find((x) => x.id === target.id) || target;
              openForm(collection, refreshed);
              setStatus(say('addedTo', { name: target.name || target.title || target.id }));
            } catch (err) {
              setStatus(say('addFailed', { reason: err?.message || err }));
            }
          },
          onOpenContainer: (target) => {
            closeDrawer({ restoreFocus: false });
            stage2Host?.openContainer?.(target.id);
          },
        }),
      );
    }

    // Stage 6: Change-as-Meant / Annotation Quick-Box on the page of a record
    const sep = mk('div', 'tp-section');
    sep.appendChild(mk('div', 'tp-title', say('annotation')));
    const intentInp = mk('textarea');
    intentInp.rows = 2;
    intentInp.placeholder = say('annotationHow');
    // Which button was pressed, so that a save that is sent again later is of the same kind.
    const kindInp = { value: '' };
    let intentId = uid('ann');
    let tries = 0;
    const saveIntent = async ({ hasMore = () => false } = {}) => {
      const kind = kindInp.value || 'note';
      const res = await callTool('thoughtknot_app_save', {
        collection: 'comments',
        record: {
          id: intentId,
          topic: state.activeTopic,
          itemId: rec.id,
          kind,
          status: 'open',
          body: intentInp.value.trim(),
          assignee: '',
          // The answer to an earlier try may have been lost, and the words may be other ones now.
          rev: (tries += 1),
        },
      });
      if (!hasMore()) {
        intentInp.value = '';
        kindInp.value = '';
        intentId = uid('ann');
        tries = 0;
        intentForm?.restart();
      }
      applySnapshot(res.structuredContent);
      setStatus(say('annotated', { kind, id: rec.id }));
    };
    const intentRow = mk('div', 'mm-icon-group');
    for (const [kind, lbl] of [
      ['note', say('addNote')],
      ['action', say('addAction')],
      ['proposal', say('addProposal')],
    ]) {
      const ab = mk('button', 'mm-icon-btn', lbl);
      ab.type = 'button';
      ab.onclick = async () => {
        if (!intentInp.value.trim()) return;
        kindInp.value = kind;
        try {
          await (intentForm ? intentForm.save() : saveIntent());
        } catch (err) {
          setStatus(say('saveFailed', { reason: err?.message || err }));
        }
      };
      intentRow.appendChild(ab);
    }
    sep.appendChild(intentInp);
    sep.appendChild(intentRow);
    el.insBody.appendChild(sep);
    const intentForm = forms?.open({
      name: `annotate/${collection}/${rec.id}`,
      title: String(rec.title || rec.name || rec.question || rec.term || rec.id),
      host: sep,
      fields: [
        { key: 'body', label: say('annotation'), control: intentInp },
        { key: 'kind', label: say('kind'), control: kindInp },
      ],
      // It keeps its id when it is sent again, also after the app was closed, so it is never there twice.
      extra: {
        read: () => (intentInp.value ? { intentId, tries } : null),
        write: (one) => {
          intentId = one?.intentId ?? uid('ann');
          tries = one?.tries ?? 0;
        },
      },
      save: saveIntent,
      isShown: () => !el.drawer.hidden && state.selected?.rec === rec,
    });

    // Inline saved contextual notes attached to this record (#3174)
    const notesSlot = mk('div', 'tk-drawer-notes-slot');
    notesSlot.id = 'drawerNotesSection';
    el.insBody.appendChild(notesSlot);
    renderDrawerNotesSlot(collection, rec, notesSlot);
    const firstCtrl =
      (el.insBody.querySelector && el.insBody.querySelector('input, textarea, select, button')) || el.btnCloseDrawer;
    if (firstCtrl && typeof firstCtrl.focus === 'function') {
      try {
        firstCtrl.focus();
      } catch (_) {}
    }
  }

  function renderDrawerNotesSlot(collection, rec, slot = $('drawerNotesSection')) {
    const fnMod = window.__TK_FLOATING_NOTE__;
    if (!slot || !fnMod || !rec) return;
    slot.textContent = '';
    const attached = fnMod.filterContextualNotes({
      items: state.items,
      targetId: rec.id,
      targetCollection: collection,
      activeZone: 'research',
    });
    slot.appendChild(
      fnMod.renderInlineNotesSection({
        doc: document,
        notes: attached,
        title: say('attachedNotes'),
        emptyText: say('noNotes'),
        activeZone: 'research',
        compact: true,
        onOpenNote: (n) => openRecord('items', n),
        onAddNote: () => floatingNoteComposer?.open(),
      }),
    );
  }

  const stage2Host = window.__TK_MCP_STAGE2_HOST__
    ? window.__TK_MCP_STAGE2_HOST__.createUnifiedStage2Host({
        doc: document,
        callTool,
        getLens: () => state.lens,
        getTopic: () => state.activeTopic,
        getScope: () => state.researchScope,
        onScopeChange: (scope) => setResearchScope(scope),
        isFinanceLeftOut: () => Boolean(state.isFinanceLeftOut),
        keeping,
        getAppAddress: () => state.runtime?.appAddress,
        getFrom: () => screenName(VIEW_REG?.getLensLabels?.()[state.lens]) ?? PAGE?.recordWords('lastScreen'),
        menuFor: openFieldsOfNote,
        onSnapshot: (snap) => applySnapshot(snap),
        setStatus,
        onNewNote: (note) =>
          floatingNoteComposer?.open(
            note?._virtual || !note?.id
              ? null
              : { mode: 'manual', topic: note.topic, lens: state.lens, containerId: note.id },
          ),
        els: {
          btnGlobalInk: el.btnGlobalInk,
          globalInkBar: el.globalInkBar,
          btnGlobalInkVis: el.btnGlobalInkVis,
          btnGlobalInkDone: el.btnGlobalInkDone,
          globalInkOverlay: el.globalInkOverlay,
          notesOverlayDialog: el.notesOverlayDialog,
          canvasModeBar: el.canvasModeBar,
          btnCanvasStage2: el.btnCanvasStage2,
          btnCanvasQuick: el.btnCanvasQuick,
          stage2Wrap: el.stage2Wrap,
          stage2Main: el.stage2Main,
          stage2Inspector: el.stage2Inspector,
          stage2Side: el.stage2Side,
          btnCloseStage2Side: el.btnCloseStage2Side,
          canvasToolbar: el.canvasToolbar,
          stage: el.stage,
        },
      })
    : null;
  window.__TK_RENDER_QUICK_CANVAS__ = () => {
    // The user comes back to it from somewhere else, so the pen is not in hand any more.
    if (state.tool === 'ink') setTool('select');
    renderCanvas();
  };

  const openNotesOverlay = () => {
    if (stage2Host && typeof stage2Host.openNotesOverlay === 'function') {
      stage2Host.openNotesOverlay();
    } else if (el.notesOverlayDialog && !el.notesOverlayDialog.open) {
      el.stage.hidden = false;
      el.canvasToolbar.hidden = false;
      renderCanvas();
      if (typeof el.notesOverlayDialog.showModal === 'function') el.notesOverlayDialog.showModal();
    }
  };

  // Files go through the user's own door, which an assistant's window doesn't have.
  const noteFiles = () => window.__TK_STAGE2_MODULES__?.['./note-files.js'];
  const keepsFiles = () => typeof window.__tkHostApi === 'function' && Boolean(noteFiles());
  const addFiles = async (note, files) => {
    if (files.length === 0) return [];
    const onFile = (file) => setStatus(say('adding', { name: file.name }));
    return noteFiles().addToNote({ door: window.__tkHostApi, base: '/api/core/research', note, onFile }, files);
  };

  const floatingNoteComposer = window.__TK_FLOATING_NOTE__
    ? window.__TK_FLOATING_NOTE__.createFloatingNoteComposer({
        doc: document,
        dialogEl: el.floatingNoteDialog,
        getContextInput: () => ({
          selected: el.drawer && !el.drawer.hidden ? state.selected : null,
          lens: state.lens,
          activeTopic: state.activeTopic,
        }),
        getAvailableTopics: () => state.topics,
        getActiveZone: () => 'research',
        keeping,
        fileCheck: () => (keepsFiles() ? noteFiles().whyNot : null),
        onSave: async (payload) => {
          const { res, isInArea } = await window.__TK_FLOATING_NOTE__.saveNewNote(payload, callTool);
          const { id, topic } = payload.itemRecord;
          const failed = await addFiles({ id, topic }, payload.files || []);
          if (res?.structuredContent) applySnapshot(res.structuredContent);
          if (el.drawer && !el.drawer.hidden && state.selected) {
            renderDrawerNotesSlot(state.selected.collection, state.selected.rec);
          }
          if (stage2Host) stage2Host.reloadIfActive();
          const saved = say(isInArea ? 'savedInTopic' : 'savedNote', { name: payload.itemRecord.name });
          setStatus(payload.blockedCount > 0 ? say('omitted', { saved, count: payload.blockedCount }) : saved);
          return { failed };
        },
        onOpenAllNotes: () => openNotesOverlay(),
        onStatus: setStatus,
      })
    : null;

  /** Opens the form that has something in it that is not saved. */
  forms?.onReopen((name) => {
    const [kind, collection, ...id] = name.split('/');
    if (kind === 'new-note') return floatingNoteComposer ? void floatingNoteComposer.open() : false;
    if (kind === 'reference' || kind === 'watcher') {
      const mod = kind === 'reference' ? window.__TK_REFERENCES__ : window.__TK_WATCHERS__;
      if (!mod) return false;
      mod.showForm(name);
      state.lens = kind === 'reference' ? 'references' : 'watchers';
      state.lastWorkspaceLens = state.lens;
      return void renderAll();
    }
    if (kind === 'new-record') {
      const [topic, ...rest] = id;
      openForm(collection, makeRecord(collection, rest.join('/'), decodeURIComponent(topic) || state.activeTopic), {
        isNew: true,
      });
      return true;
    }
    const rec = [...getStoreList(collection), ...(state[collection] ?? [])].find((one) => one.id === id.join('/'));
    if (!rec) return false;
    openForm(collection, rec);
    return true;
  });
  if (keeping) {
    $('saveSignSlot')?.append(keeping.makeSign());
    // On a phone the panel covers the page, and its sign with it.
    el.insHead?.after?.(keeping.makeSign());
  }
  window.__TK_FORMS__ = forms;

  window.__TK_STAGE2_MODULES__?.['./app-shell-actions.js']?.startShell({
    doc: document,
    setStatus,
    // There is none in the Antigravity app, which has only tools.
    api: typeof window.__tkHostApi === 'function' ? window.__tkHostApi : null,
    callTool,
    saving: keeping?.saving,
    readNotes: (page) => stage2Host?.coreApi(`/nodes?${page}`),
    openNote: (id) => stage2Host?.openContainer(id),
    openSpot: (id, at) => stage2Host?.openContainer(id, at),
    leaveNotes: () => stage2Host?.closeNotesOverlay(),
    isOverNotes: () => Boolean(stage2Host?.isOverlayOpen()),
    isReady: () => Boolean(state.runtime && !state.setupStatus?.needsSetup),
    // Private notes are never in this app, so their reminders are not either.
    research: {
      ask: typeof window.__tkHostApi === 'function' ? (at, options) => window.__tkHostApi(at, options) : null,
      changed: () => stage2Host?.reloadIfActive(),
    },
    reminders: {
      isInside: typeof window.__tkHostApi !== 'function',
      remind: (_vault, body) => stage2Host?.coreApi('/reminders', body ? { method: 'POST', body } : {}),
    },
  });
  if (el.btnFloatingNote) el.btnFloatingNote.onclick = () => floatingNoteComposer?.open();
  if (el.btnOverlayNewNote) el.btnOverlayNewNote.onclick = () => floatingNoteComposer?.open();
  if (el.btnCloseNotesOverlay) el.btnCloseNotesOverlay.onclick = () => stage2Host?.closeNotesOverlay();
  window.__TK_OPEN_NOTES_OVERLAY__ = openNotesOverlay;
  // A link can name the note to open, and the spot in it.
  const linked = new URLSearchParams(window.location?.search || '');
  const linkedNote = linked.get('note');
  if (linkedNote)
    window.addEventListener('DOMContentLoaded', () => stage2Host?.openContainer(linkedNote, linked.get('at')));
  window.__TK_OPEN_NOTE_COMPOSER__ = (override) => floatingNoteComposer?.open(override || null);

  const latestNotes =
    stage2Host &&
    window.__TK_STAGE2_MODULES__?.['./dashboard-notes.js']?.createDashboardNotes({
      doc: document,
      read: (at) => stage2Host.coreApi(at),
      open: (id) => stage2Host.openContainer(id),
      openAll: () => openNotesOverlay(),
    });

  function renderAll() {
    // Another screen was chosen, so the record that lay over the last one goes.
    if (el.drawer && !el.drawer.hidden && pageLens !== state.lens) closeDrawer({ restoreFocus: false });
    const activeSearch = document.activeElement;
    const savedSearch =
      activeSearch && activeSearch.dataset && activeSearch.dataset.tkSearchId
        ? {
            id: activeSearch.dataset.tkSearchId,
            start: activeSearch.selectionStart,
            end: activeSearch.selectionEnd,
          }
        : null;
    if (state.setupStatus?.needsSetup && el.setupRepairOverlay && window.__TK_SETUP_REPAIR__) {
      if (stage2Host) stage2Host.hideCanvasChrome();
      el.stage.hidden = true;
      el.canvasToolbar.hidden = true;
      el.lensStage.hidden = true;
      el.setupRepairOverlay.hidden = false;
      const hostApi = typeof window.__tkHostApi === 'function' ? window.__tkHostApi : null;
      window.__TK_SETUP_REPAIR__.renderSetupRepairPanel(el.setupRepairOverlay, {
        doc: document,
        setupStatus: state.setupStatus,
        hostApiAvailable: Boolean(hostApi),
        onMigrate: hostApi ? () => hostApi('/api/host/setup/migrate', { method: 'POST', body: {} }) : null,
        onPointFolder: hostApi
          ? (vaultRoot) => hostApi('/api/host/setup/point-folder', { method: 'POST', body: { vaultRoot } })
          : null,
        onStartFresh: hostApi
          ? () => hostApi('/api/host/setup/start-fresh', { method: 'POST', body: { confirm: true } })
          : null,
        onRecheck: () => callTool('thoughtknot_app_snapshot', {}).then((r) => applySnapshot(r.structuredContent)),
      });
      return;
    }
    if (el.setupRepairOverlay) el.setupRepairOverlay.hidden = true;
    el.topicSelect.textContent = '';
    for (const [value, label] of SCOPE.buildAreaOptions(state.topics)) {
      const o = mk('option', '', label);
      o.value = value;
      o.selected = value === state.researchScope;
      el.topicSelect.appendChild(o);
    }
    if (state.lens === 'canvas') {
      state.lens = state.lastWorkspaceLens || 'dashboard';
      openNotesOverlay();
    }
    for (const v of getViewList()) {
      const btn = $(v.buttonId);
      if (btn) btn.classList.toggle('active', v.id === state.lens);
    }
    if (el.btnReview) el.btnReview.classList.toggle('active', state.lens === 'review');
    if (el.btnHistory) el.btnHistory.classList.toggle('active', state.lens === 'history');
    const isPub = state.lens === 'publisher';
    const activeViewDef = VIEW_REG ? VIEW_REG.getViewDef(state.lens) : null;
    const isResearchScoped = Boolean(
      activeViewDef?.group === 'research' ||
      state.lens === 'review' ||
      // The page is of the chosen topic in every context, so the choice is there too.
      isPub,
    );
    if (el.researchAreaWrap) el.researchAreaWrap.hidden = !isResearchScoped;
    el.lensStage.hidden = false;
    el.presetSelect.hidden = !isPub;
    el.btnSavePreset.hidden = !isPub;
    if (el.btnPresentSlides) el.btnPresentSlides.hidden = !isPub;
    if (el.btnPrint) el.btnPrint.hidden = !isPub;

    if (!stage2Host || !stage2Host.isOverlayOpen()) {
      el.stage.hidden = true;
      el.canvasToolbar.hidden = true;
      if (stage2Host) stage2Host.hideCanvasChrome();
    }
    if (el.activeViewHeading) {
      const labels = VIEW_REG && typeof VIEW_REG.getLensLabels === 'function' ? VIEW_REG.getLensLabels() : {};
      const heading =
        screenName(labels[state.lens]) ||
        (state.lens ? state.lens.charAt(0).toUpperCase() + state.lens.slice(1) : 'ThoughtKnot');
      el.activeViewHeading.textContent = heading;
    }
    el.lensStage.textContent = '';
    if (state.lens === 'dashboard' && window.__TK_DASHBOARD__) {
      el.lensStage.appendChild(
        window.__TK_DASHBOARD__.renderDashboardLens({
          state,
          openReviews: readReviewCount().openReviewCount,
          getStoreList,
          badgeTone,
          onSelect: (storeName, rec) => openRecord(storeName, rec),
          onNavigate: (targetLens, missionStore) => {
            state.lens = targetLens;
            if (targetLens !== 'review' && targetLens !== 'history' && targetLens !== 'publisher') {
              state.lastWorkspaceLens = targetLens;
              state.publishContext = targetLens;
            }
            if (missionStore) state.missionStore = missionStore;
            renderAll();
          },
          onOpenProof: (pid) => window.__TK_PROOF__ && window.__TK_PROOF__.openProof(pid),
        }),
      );
      // Asking for them while signed out would open the sign-in box.
      if (isSignedOut) latestNotes?.forget();
      else if (latestNotes && state.runtime)
        el.lensStage.querySelector?.('.mm-dash-grid')?.prepend(latestNotes.card().box);
    } else if (state.lens === 'mission' || state.lens === 'dashboard') renderMissionLens(el.lensStage);
    else if (state.lens === 'plan') {
      const st3 = window.__TK_STAGE3__;
      const planTl = window.__TK_PLAN_TIMELINE__;
      if (st3 || planTl || window.__TK_WORKBACK__) {
        const stack = mk('div');
        stack.style.display = 'flex';
        stack.style.flexDirection = 'column';
        stack.style.gap = '14px';
        if (window.__TK_EXECUTION_VIEWS__) {
          stack.appendChild(
            window.__TK_EXECUTION_VIEWS__.renderFocusAgendaCard({
              schedule: getStoreList('schedule'),
              recurringItems: getStoreList('recurring_items'),
              contracts: getStoreList('contracts'),
              nowItems: getStoreList('now'),
              onSelect: (s, r) => openRecord(s, r),
            }),
          );
        }
        if (window.__TK_WORKBACK__) {
          const wbStores = {};
          for (const k of [
            'goals',
            'strategic_goals',
            'outcomes',
            'outcome_specs',
            'now',
            'schedule',
            'risks',
            'issues',
          ]) {
            wbStores[k] = getStoreList(k);
          }
          wbStores.decisions = state.decisions;
          wbStores.items = state.items;
          stack.appendChild(
            window.__TK_WORKBACK__.renderWorkbackCard({
              stores: wbStores,
              relations: state.allRelations.length > 0 ? state.allRelations : state.relations,
              derived: state.derived,
              activeTopic: state.activeTopic,
              onSelect: (s, r) => openRecord(s, r),
              onAcceptProposal: async (proposal) => {
                const res = await callTool('thoughtknot_app_save', {
                  collection: 'now',
                  record: {
                    id: uid('wb'),
                    proposal_id: proposal.id || '',
                    target_id: proposal.target_id || '',
                    topic: state.activeTopic,
                    title: proposal.title,
                    summary: proposal.why || proposal.summary || '',
                    why: proposal.why || '',
                    owner: proposal.owner || '',
                    due: proposal.due || '',
                    goal_ids: Array.isArray(proposal.goal_ids) ? proposal.goal_ids : [],
                    status: 'open',
                    trust_status: 'not checked',
                    source: 'workback_proposal',
                    rev: 1,
                  },
                });
                applySnapshot(res.structuredContent);
                setStatus(say('workBackAdded'));
              },
            }),
          );
        }
        if (planTl) {
          if (window.__TK_ATLAS__ && state.derived && state.derived.connection_atlas) {
            stack.appendChild(
              window.__TK_ATLAS__.renderConnectionAtlasSection({
                derived: state.derived,
                lensId: 'rhythm',
                onOpenProof: (pid) => window.__TK_PROOF__ && window.__TK_PROOF__.openProof(pid),
              }),
            );
          }
          stack.appendChild(
            planTl.renderPlanTimelineSection({
              derived: state.derived,
              rawSchedule: getStoreList('schedule'),
              outcomes: getStoreList('outcomes'),
              onSelect: (s, r) => openRecord(s, r),
            }),
          );
        } else if (st3) {
          stack.appendChild(
            st3.renderGanttPlanCard({ schedule: getStoreList('schedule'), onSelect: (s, r) => openRecord(s, r) }),
          );
        }
        if (window.__TK_GOV_DEEP__ && state.derived) {
          stack.appendChild(window.__TK_GOV_DEEP__.renderPlanDeepCards({ derived: state.derived }));
        }
        if (window.__TK_KANBAN_BOARD__) {
          stack.appendChild(
            window.__TK_KANBAN_BOARD__.renderKanbanBoardCard({
              nowItems: getStoreList('now'),
              goals: getStoreList('goals'),
              issues: getStoreList('issues'),
              outcomes: getStoreList('outcomes'),
              relations: state.relations,
              onSelect: (s, r) => openRecord(s, r),
              onMoveField: (store, rec, patch, targetLabel) => {
                const next = Object.assign({}, rec, patch, { rev: (rec.rev || 0) + 1 });
                callTool('thoughtknot_app_save', { collection: store, record: next }).then((res) => {
                  applySnapshot(res.structuredContent);
                  setStatus(say('moved', { name: rec.title || rec.name || rec.id, place: targetLabel }));
                });
              },
              onAddCard: (title, patch, targetLabel) => {
                const base = {
                  id: uid('now'),
                  topic: state.activeTopic,
                  title,
                  status: 'open',
                  trust_status: 'not checked',
                  rev: 1,
                };
                callTool('thoughtknot_app_save', {
                  collection: 'now',
                  record: Object.assign(base, patch && typeof patch === 'object' ? patch : {}),
                }).then((res) => {
                  applySnapshot(res.structuredContent);
                  setStatus(say('added', { title, place: targetLabel }));
                });
              },
            }),
          );
        }
        if (window.__TK_EXECUTION_VIEWS__) {
          stack.appendChild(
            window.__TK_EXECUTION_VIEWS__.renderExecutionPulseCard({
              nowItems: getStoreList('now'),
              goals: getStoreList('goals'),
              issues: getStoreList('issues'),
              outcomes: getStoreList('outcomes'),
              schedule: getStoreList('schedule'),
              journal: state.journal,
            }),
          );
          stack.appendChild(
            window.__TK_EXECUTION_VIEWS__.renderPriorityMatrixCard({
              goals: getStoreList('goals'),
              nowItems: getStoreList('now'),
              issues: getStoreList('issues'),
              onSelect: (s, r) => openRecord(s, r),
              onSetQuadrant: (store, rec, impact, effort, label) => {
                const next = Object.assign({}, rec, { impact, effort, rev: (rec.rev || 0) + 1 });
                callTool('thoughtknot_app_save', { collection: store, record: next }).then((res) => {
                  applySnapshot(res.structuredContent);
                  setStatus(say('prioritised', { name: rec.title || rec.name || rec.id, place: label }));
                });
              },
            }),
          );
          stack.appendChild(
            window.__TK_EXECUTION_VIEWS__.renderWorkloadHeatmapCard({
              people: getStoreList('people'),
              nowItems: getStoreList('now'),
              goals: getStoreList('goals'),
              issues: getStoreList('issues'),
              outcomes: getStoreList('outcomes'),
              onSelect: (s, r) => openRecord(s, r),
            }),
          );
        }
        if (st3) {
          stack.appendChild(
            st3.renderMasterTasksCard({
              nowItems: getStoreList('now'),
              issues: getStoreList('issues'),
              goals: getStoreList('goals'),
              onSelect: (s, r) => openRecord(s, r),
              onAddNow: (title) => {
                callTool('thoughtknot_app_save', {
                  collection: 'now',
                  record: {
                    id: uid('now'),
                    topic: state.activeTopic,
                    title,
                    owner: '',
                    status: 'open',
                    trust_status: 'not checked',
                    rev: 1,
                  },
                }).then((res) => applySnapshot(res.structuredContent));
              },
            }),
          );
          stack.appendChild(
            st3.renderDepsGraphCard({
              goals: getStoreList('goals'),
              outcomes: getStoreList('outcomes'),
              nowItems: getStoreList('now'),
              issues: getStoreList('issues'),
              relations: state.relations,
              derived: state.derived,
              onSelect: (s, r) => openRecord(s, r),
            }),
          );
        }
        el.lensStage.appendChild(stack);
      } else {
        state.missionStore = 'schedule';
        renderMissionLens(el.lensStage);
      }
    } else if (state.lens === 'finance') {
      const fin = window.__TK_FINANCE__;
      const st4 = window.__TK_STAGE4__;
      const st5 = window.__TK_STAGE5__;
      const stack = mk('div');
      stack.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
      const hasFinanceRows =
        getStoreList('spend_ongoing').length > 0 ||
        getStoreList('spend_one_off').length > 0 ||
        getStoreList('assets').length > 0 ||
        getStoreList('contracts').length > 0;
      if (state.isFinanceLeftOut) {
        const card = mk('section', 'mm-card');
        card.appendChild(mk('h2', '', say('finance')));
        card.appendChild(mk('p', 'mm-sub', say('financeLeftOut')));
        stack.appendChild(card);
      } else if (!hasFinanceRows) {
        const emptyCard = mk('section', 'mm-card');
        emptyCard.appendChild(mk('h2', '', say('finance')));
        emptyCard.appendChild(mk('p', 'mm-sub', say('financeHow')));
        const addRow = mk('div', 'mm-icon-group');
        for (const [col, lbl] of [
          ['spend_ongoing', say('addOngoing')],
          ['spend_one_off', say('addOneOff')],
          ['assets', say('addAsset')],
          ['contracts', say('addContract')],
        ]) {
          const btn = mk('button', 'mm-icon-btn active', lbl);
          btn.type = 'button';
          btn.onclick = () => {
            openForm(col, makeRecord(col, uid(col.slice(0, 3)), state.activeTopic), { isNew: true });
          };
          addRow.appendChild(btn);
        }
        emptyCard.appendChild(addRow);
        stack.appendChild(emptyCard);
      }
      if (fin && state.derived && (state.derived.spend_plan || state.derived.assets)) {
        stack.appendChild(
          fin.renderFinanceSuite({
            derived: state.derived,
            onOpenProof: (pid) => window.__TK_PROOF__ && window.__TK_PROOF__.openProof(pid),
          }),
        );
        if (window.__TK_FINANCE_DEEP__) {
          stack.appendChild(window.__TK_FINANCE_DEEP__.renderFinanceDeepSection({ derived: state.derived }));
        }
      } else {
        if (window.__TK_DECISION_LOG__) {
          stack.appendChild(
            window.__TK_DECISION_LOG__.renderDecisionLogCard({
              decisions: state.decisions,
              situations: getStoreList('situations'),
              outcomes: getStoreList('outcomes'),
              onSelect: (s, r) => openRecord(s, r),
              onAddDecision: (title, why) => {
                callTool('thoughtknot_app_save', {
                  collection: 'decisions',
                  record: {
                    id: uid('dec'),
                    topic: state.activeTopic,
                    title,
                    why,
                    status: 'proposed',
                    decided_at: new Date().toISOString().slice(0, 10),
                    rev: 1,
                  },
                }).then((res) => {
                  applySnapshot(res.structuredContent);
                  setStatus(say('decided', { title }));
                });
              },
              onChangeStatus: (rec, nextStatus) => {
                const next = Object.assign({}, rec, { status: nextStatus, rev: (rec.rev || 0) + 1 });
                callTool('thoughtknot_app_save', { collection: 'decisions', record: next }).then((res) => {
                  applySnapshot(res.structuredContent);
                  setStatus(say('decisionStatus', { status: nextStatus }));
                });
              },
            }),
          );
        }
        if (st4 && !state.isFinanceLeftOut) {
          stack.appendChild(
            st4.renderFinanceSummaryCard({
              spendOngoing: getStoreList('spend_ongoing'),
              spendOneOff: getStoreList('spend_one_off'),
              assets: getStoreList('assets'),
              contracts: getStoreList('contracts'),
            }),
          );
        }
        if (st5 && !state.isFinanceLeftOut) {
          stack.appendChild(
            st5.renderFinanceChartCard({
              spendOngoing: getStoreList('spend_ongoing'),
              spendOneOff: getStoreList('spend_one_off'),
              onSelect: (s, r) => openRecord(s, r),
            }),
          );
        }
      }
      el.lensStage.appendChild(stack);
    } else if (state.lens === 'governance') {
      const st4 = window.__TK_STAGE4__;
      const st5 = window.__TK_STAGE5__;
      const stack = mk('div');
      stack.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
      if (window.__TK_DECISION_LOG__) {
        stack.appendChild(
          window.__TK_DECISION_LOG__.renderDecisionLogCard({
            decisions: state.decisions,
            situations: getStoreList('situations'),
            outcomes: getStoreList('outcomes'),
            onSelect: (s, r) => openRecord(s, r),
            onAddDecision: (title, why) => {
              callTool('thoughtknot_app_save', {
                collection: 'decisions',
                record: {
                  id: uid('dec'),
                  topic: state.activeTopic,
                  title,
                  why,
                  status: 'proposed',
                  decided_at: new Date().toISOString().slice(0, 10),
                  rev: 1,
                },
              }).then((res) => {
                applySnapshot(res.structuredContent);
                setStatus(say('decided', { title }));
              });
            },
            onChangeStatus: (rec, nextStatus) => {
              const next = Object.assign({}, rec, { status: nextStatus, rev: (rec.rev || 0) + 1 });
              callTool('thoughtknot_app_save', { collection: 'decisions', record: next }).then((res) => {
                applySnapshot(res.structuredContent);
                setStatus(say('decisionStatus', { status: nextStatus }));
              });
            },
          }),
        );
      }
      if (st4) {
        stack.appendChild(
          st4.renderRiskHeatmapCard({ risks: getStoreList('risks'), onSelect: (s, r) => openRecord(s, r) }),
        );
        if (window.__TK_ATLAS__ && state.derived && state.derived.connection_atlas) {
          stack.appendChild(
            window.__TK_ATLAS__.renderConnectionAtlasSection({
              derived: state.derived,
              lensId: 'risk',
              onOpenProof: (pid) => window.__TK_PROOF__ && window.__TK_PROOF__.openProof(pid),
            }),
          );
        } else {
          stack.appendChild(
            st4.renderConnectionAtlasCard({
              goals: getStoreList('goals'),
              outcomes: getStoreList('outcomes'),
              risks: getStoreList('risks'),
              people: getStoreList('people'),
              spend: getStoreList('spend_ongoing'),
              onSelect: (s, r) => openRecord(s, r),
            }),
          );
        }
        stack.appendChild(
          st4.renderGlossaryCard({ glossary: getStoreList('glossary'), onSelect: (s, r) => openRecord(s, r) }),
        );
      }
      if (st5) {
        stack.appendChild(
          st5.renderResilienceSimulatorCard({
            backupStatus: state.backupStatus,
            sqlcipherConnected: state.sqlcipherConnected,
          }),
        );
      }
      if (window.__TK_GOV_DEEP__ && state.derived) {
        stack.appendChild(window.__TK_GOV_DEEP__.renderGovernanceDeepCards({ derived: state.derived }));
        const expCard = window.__TK_GOV_DEEP__.renderDerivedDataExplorer({ derived: state.derived });
        if (expCard) stack.appendChild(expCard);
      }
      el.lensStage.appendChild(stack);
    } else if (state.lens === 'publisher') renderPublisherLens(el.lensStage);
    else if (state.lens === 'research') renderResearchLens(el.lensStage);
    else if (state.lens === 'references' && window.__TK_REFERENCES__) {
      window.__TK_REFERENCES__.renderReferencesLens(el.lensStage, {
        activeTopic: state.activeTopic,
        sources: SCOPE.sourcesInScope({
          sources: state.allSources,
          relations: state.allRelations,
          records: [...state.items, ...state.questions],
          scope: state.researchScope,
        }),
        relations: state.allRelations,
        items: state.items,
        questions: state.questions,
        decisions: state.decisions,
        goals: getStoreList('goals'),
        contracts: getStoreList('contracts'),
        risks: getStoreList('risks'),
        spendOngoing: getStoreList('spend_ongoing'),
        callTool,
        setStatus,
        onSelect: (c, r) => openRecord(c, r),
        onRerender: renderAll,
        onSnapshot: () =>
          callTool('thoughtknot_app_snapshot', { topic: state.activeTopic }).then((r) =>
            applySnapshot(r.structuredContent),
          ),
      });
    } else if (state.lens === 'watchers' && window.__TK_WATCHERS__) {
      window.__TK_WATCHERS__.renderWatchersLens(el.lensStage, {
        activeTopic: state.activeTopic,
        watchers: state.watchers,
        templates: state.watcherTemplates,
        items: state.items,
        sources: state.allSources,
        risks: getStoreList('risks'),
        callTool,
        setStatus,
        onSelect: (c, r) => openRecord(c, r),
        onOpenReferences: () => {
          state.lens = 'references';
          state.lastWorkspaceLens = 'references';
          renderAll();
        },
        onOpenPublisher: () => {
          state.publishContext = 'research';
          state.lens = 'publisher';
          renderAll();
        },
        onRerender: renderAll,
        onSnapshot: () =>
          callTool('thoughtknot_app_snapshot', { topic: state.activeTopic }).then((r) =>
            applySnapshot(r.structuredContent),
          ),
      });
    } else if (state.lens === 'review') renderReviewLens(el.lensStage);
    else if (state.lens === 'history') renderHistoryLens(el.lensStage);

    // Inline contextual notes strip on active screen when matching saved notes exist (#3174)
    const fnMod = window.__TK_FLOATING_NOTE__;
    const supportsNotes = activeViewDef
      ? activeViewDef.supportsNotes
      : !['publisher', 'review', 'history'].includes(state.lens);
    if (fnMod && supportsNotes) {
      const screenNotes = fnMod.filterContextualNotes({
        items: state.items,
        lens: state.lens,
        topic: SCOPE.isAllAreas(state.researchScope) ? null : state.researchScope,
        activeZone: 'research',
      });
      if (screenNotes.length > 0) {
        const strip = fnMod.renderInlineNotesSection({
          doc: document,
          notes: screenNotes,
          title: say('screenNotes'),
          activeZone: 'research',
          onOpenNote: (n) => openRecord('items', n),
          onAddNote: () => floatingNoteComposer?.open(),
        });
        strip.style.marginTop = '14px';
        el.lensStage.appendChild(strip);
      }
    }
    if (stage2Host) stage2Host.syncGlobalInkForLens(state.lens, state.boardels);
    if (typeof window.__TK_REFRESH_FILTER__ === 'function') window.__TK_REFRESH_FILTER__();
    if (savedSearch && el.lensStage && typeof el.lensStage.querySelector === 'function') {
      const restoredInp = el.lensStage.querySelector(`[data-tk-search-id="${savedSearch.id}"]`);
      if (restoredInp && typeof restoredInp.focus === 'function') {
        try {
          restoredInp.focus();
          if (typeof savedSearch.start === 'number' && typeof restoredInp.setSelectionRange === 'function') {
            restoredInp.setSelectionRange(savedSearch.start, savedSearch.end ?? savedSearch.start);
          }
        } catch (_) {}
      }
    }
  }

  const withSnapshots = (vault, { count, latest }) =>
    say('snapshots', { vault, number: count || 0, latest: latest || say('none') });

  const formats = () => window.__TK_REGION__.region();
  const toolButton = (name) => $('tool' + name[0].toUpperCase() + name.slice(1));

  function setTool(t) {
    state.tool = t;
    state.connectFrom = null;
    ['select', 'note', 'connect', 'ink', 'lasso'].forEach((k) => toolButton(k).classList.toggle('active', k === t));
    el.ink.classList.toggle('drawing', t === 'ink' || t === 'lasso');
  }

  if ($('lensNotes')) $('lensNotes').onclick = () => openNotesOverlay();
  for (const v of getViewList()) {
    const b = $(v.buttonId);
    if (b) {
      b.onclick = () => {
        const next = v.id;
        if (next === 'publisher') {
          if (state.lens === 'publisher') {
            state.lens = state.lastWorkspaceLens || 'mission';
          } else {
            state.publishContext = state.lastWorkspaceLens || 'mission';
            state.lens = 'publisher';
          }
        } else {
          state.lens = next;
          state.lastWorkspaceLens = next;
          state.publishContext = next;
          if (state.lens === 'mission') state.missionStore = 'goals';
        }
        renderAll();
      };
    }
  }
  if (el.btnReview) {
    el.btnReview.onclick = () => {
      state.lens = state.lens === 'review' ? state.lastWorkspaceLens || 'mission' : 'review';
      renderAll();
    };
  }
  let settingsCtrl = null;

  if (el.btnHistory) {
    el.btnHistory.onclick = () => {
      if (settingsCtrl) settingsCtrl.close();
      state.lens = state.lens === 'history' ? state.lastWorkspaceLens || 'mission' : 'history';
      renderAll();
    };
  }
  // The name of a service is the same in every language.
  // eslint-disable-next-line thoughtknot/words-in-a-list
  const FASTMAIL = 'Fastmail';
  const CONN_DEFS = [
    { key: 'omlx', label: 'oMLX', startupAware: true },
    { key: 'fastmail', label: FASTMAIL, startupAware: false },
    { key: 'sqlcipher', label: 'SQLCipher', startupAware: false },
  ];
  const connRows = new Map();

  function nameConnectionRows() {
    for (const { def, testBtn, cancelBtn, progress } of connRows.values()) {
      testBtn.textContent = say('test');
      testBtn.setAttribute('aria-label', say('testOne', { label: def.label }));
      cancelBtn.textContent = say('cancel');
      cancelBtn.setAttribute('aria-label', say('cancelOne', { label: def.label }));
      progress.setAttribute('aria-label', say('testingOne', { label: def.label }));
    }
  }

  function ensureConnectionRows() {
    if (!el.settingsConnList || connRows.size > 0) return;
    for (const def of CONN_DEFS) {
      const row = mk('div', 'conn-test-row');
      if (def.key === 'sqlcipher') row.hidden = true;
      const head = mk('div', 'conn-test-head');
      const meta = mk('div', 'conn-test-meta');
      const name = mk('span', 'conn-test-name', def.label);
      const badge = mk('span', 'mm-sub conn-test-badge', say('savedSettings'));
      meta.append(name, badge);
      const actions = mk('div', 'conn-test-actions');
      const testBtn = mk('button', 'tp-chip conn-test-btn');
      testBtn.type = 'button';
      const cancelBtn = mk('button', 'tp-chip conn-test-btn');
      cancelBtn.type = 'button';
      cancelBtn.hidden = true;
      actions.append(testBtn, cancelBtn);
      head.append(meta, actions);

      const progRow = mk('div', 'conn-test-prog-row');
      progRow.hidden = true;
      const progress = mk('progress', 'conn-test-progress');
      const elapsed = mk('span', 'mm-sub conn-test-elapsed', '');
      progRow.append(progress, elapsed);

      const statusEl = mk('div', 'mm-sub conn-test-status', '');
      statusEl.setAttribute('role', 'status');
      statusEl.setAttribute('aria-live', 'polite');
      statusEl.setAttribute('aria-atomic', 'true');

      row.append(head, progRow, statusEl);
      el.settingsConnList.appendChild(row);

      const entry = {
        def,
        row,
        badge,
        testBtn,
        cancelBtn,
        progress,
        progRow,
        elapsed,
        statusEl,
        activeCtrl: null,
        waitSec: 30,
      };
      connRows.set(def.key, entry);

      cancelBtn.onclick = (ev) => {
        ev.stopPropagation();
        if (entry.activeCtrl) entry.activeCtrl.abort();
      };

      testBtn.onclick = async (ev) => {
        ev.stopPropagation();
        if (entry.activeCtrl) return;
        const hasHostApi = typeof window.__tkHostApi === 'function';
        const ctrl = new AbortController();
        entry.activeCtrl = ctrl;
        testBtn.disabled = true;
        cancelBtn.hidden = !hasHostApi;
        progRow.hidden = false;
        statusEl.className = 'mm-sub conn-test-status';
        statusEl.textContent = '';

        const startedAt = Date.now();
        const tick = () => {
          const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
          elapsed.textContent =
            def.startupAware && entry.waitSec > 0
              ? say('waiting', { seconds: sec, most: entry.waitSec })
              : say('testing', { seconds: sec });
        };
        tick();
        const timer = setInterval(tick, 1000);

        try {
          const res = hasHostApi
            ? await window.__tkHostApi('/api/host/settings/test-connection', {
                method: 'POST',
                body: { connector: def.key },
                signal: ctrl.signal,
              })
            : (await callTool('thoughtknot_test_connection', { connector: def.key }))?.structuredContent;
          const msg =
            res?.message ||
            (res?.ok ? say('connected', { label: def.label }) : say('testOneFailed', { label: def.label }));
          statusEl.textContent = msg;
          if (res?.ok) statusEl.className = 'mm-sub conn-test-status is-ok';
          else if (res?.state === 'not_configured' || res?.state === 'cancelled') {
            statusEl.className = 'mm-sub conn-test-status is-warn';
          } else {
            statusEl.className = 'mm-sub conn-test-status is-err';
          }
          setStatus(msg);
        } catch (err) {
          const cancelled = err?.name === 'AbortError';
          const msg = cancelled ? say('testCancelled') : say('testFailed', { reason: err?.message || err });
          statusEl.textContent = msg;
          statusEl.className = cancelled ? 'mm-sub conn-test-status is-warn' : 'mm-sub conn-test-status is-err';
          setStatus(msg);
        } finally {
          clearInterval(timer);
          entry.activeCtrl = null;
          progRow.hidden = true;
          cancelBtn.hidden = true;
          testBtn.disabled = false;
        }
      };
    }
    nameConnectionRows();
  }

  function syncConnectionRows(as) {
    ensureConnectionRows();
    if (!as || connRows.size === 0) return;
    const omlx = connRows.get('omlx');
    if (omlx) {
      omlx.waitSec = Number.isFinite(Number(as.omlxStartupWaitSec)) ? Number(as.omlxStartupWaitSec) : 30;
      omlx.badge.textContent = as.omlxConfigured ? say('keySet') : say('local');
      omlx.badge.title = say('startupWait', {
        address: as.omlxUrl || 'http://127.0.0.1:8080/v1',
        seconds: omlx.waitSec,
      });
    }
    const fm = connRows.get('fastmail');
    if (fm) {
      fm.badge.textContent = as.fastmailConfigured ? say('configured') : say('notSet');
      fm.badge.title = say('mailbox', { name: as.fastmailMailbox || DEFAULT_MAILBOX });
    }
    const sc = connRows.get('sqlcipher');
    if (sc) {
      sc.row.hidden = !(as.sqlcipherUrl || as.sqlcipherConfigured);
      sc.badge.textContent = as.sqlcipherConfigured ? say('configured') : say('notSet');
      sc.badge.title = as.sqlcipherUrl || '';
    }
  }

  function syncPasskeysButtonVisibility() {
    if (!el.btnPasskeys) return;
    el.btnPasskeys.hidden = typeof window.__tkHostApi !== 'function';
  }
  if (el.btnPasskeys && el.passkeysDialog && el.passkeysDialogBody) {
    el.btnPasskeys.onclick = () => {
      if (settingsCtrl) settingsCtrl.close();
      if (typeof window.__tkHostApi !== 'function') return;
      if (!el.passkeysDialog.open) el.passkeysDialog.showModal();
      if (window.__TK_PASSKEYS__?.mountPasskeyManager) {
        void window.__TK_PASSKEYS__.mountPasskeyManager(el.passkeysDialogBody, {
          apiCall: (url, opts) => window.__tkHostApi(url, opts),
          onStatus: setStatus,
        });
      }
    };
    window.addEventListener('DOMContentLoaded', syncPasskeysButtonVisibility);
    syncPasskeysButtonVisibility();
  }

  /** Gives what opens the setting up of private notes, or null when there is nothing to set up. */
  let openPrivateSetup = () => null;
  function initSettingsDialog() {
    if (!el.settingsDialog || !window.__TK_SETTINGS_DIALOG__?.createSettingsDialog) return;
    const hostApi = typeof window.__tkHostApi === 'function' ? (url, opts) => window.__tkHostApi(url, opts) : null;
    settingsCtrl = window.__TK_SETTINGS_DIALOG__.createSettingsDialog({
      dialog: el.settingsDialog,
      openTrigger: el.themeMenuBtn,
      hostApi,
      setStatus,
      existingNodes: {
        systemSection: el.settingsSystemSection,
        displaySection: el.settingsDisplaySection,
        appMeta: el.settingsAppMeta,
        connList: el.settingsConnList,
      },
      getReadOnlyStatus: () => state.appSettingsStatus,
      getPrivateSetup: () => openPrivateSetup(),
      onSignInRequest:
        hostApi && window.__TK_PASSKEYS__?.openNativeAuthDialog
          ? async () => {
              try {
                await window.__TK_PASSKEYS__.openNativeAuthDialog();
                await settingsCtrl?.reloadHost();
              } catch (err) {
                setStatus(err?.message || say('signInCancelled'));
              }
            }
          : null,
    });
  }
  initSettingsDialog();

  function initHostAuthBar() {
    if (!el.hostAuthBar || typeof window.__tkHostApi !== 'function') return;
    el.hostAuthBar.hidden = false;
    const hostState = {
      signedIn: false,
      privateStatus: { initialised: false, unlocked: false },
      pendingConfirms: [],
    };
    const setVaultErr = (msg) => {
      if (!el.hostVaultError) return;
      el.hostVaultError.textContent = msg || '';
      el.hostVaultError.hidden = !msg;
    };
    /** There are no private notes yet, and there can be. */
    const canSetUpPrivate = () => {
      const { isOff, unlocked, initialised, keyMissing } = hostState.privateStatus;
      return hostState.signedIn && !(isOff || unlocked || initialised || keyMissing);
    };
    openPrivateSetup = () => (canSetUpPrivate() ? () => el.hostVaultBtn?.onclick() : null);
    const renderHostBar = () => {
      if (el.hostAuthBtn) el.hostAuthBtn.textContent = hostState.signedIn ? say('signOut') : say('signIn');
      if (el.hostVaultBtn) {
        // Setting it up is in Settings (#3884).
        el.hostVaultBtn.hidden = !hostState.signedIn || hostState.privateStatus.isOff === true || canSetUpPrivate();
        if (hostState.signedIn) {
          el.hostVaultBtn.textContent = hostState.privateStatus.unlocked
            ? say('privateUnlocked')
            : say('unlockPrivate');
        }
      }
      if (el.hostConfirmsBtn) {
        const n = hostState.pendingConfirms.length;
        el.hostConfirmsBtn.hidden = !hostState.signedIn || n === 0;
        el.hostConfirmsBtn.textContent = say('confirms', { number: n });
      }
    };
    showHostBar = renderHostBar;
    const refreshHostStatus = async () => {
      try {
        const st = await window.__tkHostApi('/api/status', { skipAuthPrompt: true });
        hostState.signedIn = true;
        const isBack = isSignedOut;
        isSignedOut = false;
        if (isBack && state.lens === 'research') renderAll();
        hostState.privateStatus = st.privateVault || { initialised: false, unlocked: false };
        if (Number(st.pendingConfirms || 0) > 0) {
          const cf = await window
            .__tkHostApi('/api/host/confirms', { skipAuthPrompt: true })
            .catch(() => ({ pending: [] }));
          hostState.pendingConfirms = Array.isArray(cf.pending) ? cf.pending : [];
        } else {
          hostState.pendingConfirms = [];
        }
      } catch (_) {
        hostState.signedIn = false;
        hostState.privateStatus = { initialised: false, unlocked: false };
        hostState.pendingConfirms = [];
      }
      window.__TK_STAGE2_MODULES__?.['./unsent-files.js']?.unsent.privateIs(hostState.privateStatus.unlocked);
      renderHostBar();
    };
    window.__TK_STAGE2_MODULES__?.['./unsent-files.js']?.unsent.lookFirst(refreshHostStatus);
    // Saving asks for the sign-in too, and not only the button.
    window.addEventListener?.('tk-signed-in', () => void refreshHostStatus());
    if (el.hostAuthBtn) {
      const signOut = async ({ isSure = false } = {}) => {
        const files = window.__TK_STAGE2_MODULES__?.['./unsent-files.js'];
        // The same check as in the browser app. This window writes only Research so far, so it finds nothing here.
        if (!isSure && stage2Host?.getNotes?.()?.unsavedIn?.('/api/core/private/', 'toDoDrafts').length)
          return void files?.unsent.askToDrop(document, () => signOut({ isSure: true }));
        // The notes go out of sight at the press, however long storing takes.
        const uncover = files?.unsent.cover(document, 'signOut');
        const notes = stage2Host?.getNotes?.();
        await notes?.leaveVault();
        await files?.unsent.finish(20_000);
        try {
          await window.__tkHostApi('/api/auth/logout', { method: 'POST', skipAuthPrompt: true });
        } catch (err) {
          // Still signed in, and the page says so, unless the session had ended already.
          if (err.code !== 'auth') {
            setStatus(err.message);
            return void uncover?.failed(err, signOut);
          }
        }
        hostState.signedIn = false;
        hostState.privateStatus = { initialised: false, unlocked: false };
        window.__TK_STAGE2_MODULES__?.['./unsent-files.js']?.unsent.privateIs(false);
        hostState.pendingConfirms = [];
        clearSessionData();
        // The open note goes as well, and is read again after the next sign-in.
        stage2Host?.closeNotesOverlay();
        notes?.enterVault();
        areNotesRead = false;
        isSignedOut = true;
        renderHostBar();
        renderAll();
        uncover?.();
        setStatus(say('signedOut'));
      };
      el.hostAuthBtn.onclick = async () => {
        if (hostState.signedIn) return void (await signOut());
        if (window.__TK_PASSKEYS__?.openNativeAuthDialog) {
          try {
            await window.__TK_PASSKEYS__.openNativeAuthDialog();
            await refreshHostStatus();
            await callTool('thoughtknot_app_snapshot', { topic: state.activeTopic }).then((r) =>
              applySnapshot(r.structuredContent),
            );
          } catch (err) {
            setStatus(err?.message || say('signInCancelled'));
          }
        }
      };
    }
    const recover = window.__TK_STAGE2_MODULES__?.['./private-recover.js']?.createRecover({
      doc: document,
      api: window.__tkHostApi,
      onOpened: () => refreshHostStatus(),
      tell: setStatus,
    });
    const privateSetup = window.__TK_STAGE2_MODULES__?.['./private-setup.js']?.createPrivateSetup({
      doc: document,
      api: window.__tkHostApi,
      onOpened: () => refreshHostStatus(),
      isResearchOnly: true,
      onShown: (title) =>
        void window.__TK_STAGE2_MODULES__?.['./private-one-open.js']?.sayWhatLocks({
          doc: document,
          title,
          api: window.__tkHostApi,
        }),
      tell: setStatus,
    });
    const showRecoverButton = el.hostVaultDialog ? recover?.addTo(el.hostVaultDialog, 'mm-icon-btn') : null;
    if (el.hostVaultBtn) {
      // `isAgain` is when the page was covered already. Nothing private is ever on this page.
      const lockPrivate = async ({ isAgain = false } = {}) => {
        // A recording is stored first, or stays in the page to send again.
        const unsent = window.__TK_STAGE2_MODULES__?.['./unsent-files.js']?.unsent;
        let uncover = isAgain ? unsent?.cover(document, 'lock') : null;
        await unsent?.finish(20_000, { isPrivate: true });
        try {
          await window.__tkHostApi('/api/host/vault/lock', { method: 'POST' });
          setStatus(say('lockedPrivate'));
        } catch (err) {
          setStatus(err.message);
          // It can be locked all the same, or the session can have ended.
          const now = await window.__tkHostApi('/api/status', { skipAuthPrompt: true }).catch((no) => no);
          if (now.code !== 'auth' && now.privateVault?.unlocked !== false) {
            uncover ??= unsent?.cover(document, 'lock');
            return void uncover?.failed(err, () => lockPrivate({ isAgain: true }));
          }
        }
        uncover?.();
        await refreshHostStatus();
      };
      el.hostVaultBtn.onclick = async () => {
        if (hostState.privateStatus.unlocked) return void (await lockPrivate());
        // The file may have been put back since the last look.
        if (hostState.privateStatus.keyMissing) await refreshHostStatus();
        if (!hostState.signedIn) return void setStatus(say('signInAgain'));
        if (hostState.privateStatus.keyMissing) return void recover?.open({ isKeyFileLost: true });
        if (!hostState.privateStatus.initialised) return void privateSetup?.open();
        setVaultErr('');
        if (el.hostVaultPass) el.hostVaultPass.value = '';
        showRecoverButton?.(true);
        if (el.hostVaultDialog && !el.hostVaultDialog.open) el.hostVaultDialog.showModal();
        void window.__TK_STAGE2_MODULES__?.['./private-one-open.js']?.sayWhatLocks({
          doc: document,
          title: el.hostVaultTitle,
          api: window.__tkHostApi,
        });
      };
    }
    if (el.hostVaultCancel && el.hostVaultDialog) {
      el.hostVaultCancel.onclick = () => {
        setVaultErr('');
        el.hostVaultDialog.close();
      };
    }
    if (el.hostVaultPass) el.hostVaultPass.addEventListener('input', () => setVaultErr(''));
    if (el.hostVaultForm) {
      el.hostVaultForm.onsubmit = async (ev) => {
        ev.preventDefault();
        setVaultErr('');
        const passphrase = el.hostVaultPass ? el.hostVaultPass.value : '';
        if (passphrase.length < 14) {
          setVaultErr(say('passphraseShort'));
          el.hostVaultPass?.focus();
          return;
        }
        try {
          await window.__tkHostApi('/api/host/vault/unlock', { method: 'POST', body: { passphrase } });
          el.hostVaultDialog?.close();
          await refreshHostStatus();
          setStatus(say('nowUnlocked'));
        } catch (err) {
          setVaultErr(err?.message || say('didNotWork'));
        }
      };
    }
    if (el.hostConfirmsBtn && el.hostConfirmDialog) {
      el.hostConfirmsBtn.onclick = () => {
        const first = hostState.pendingConfirms[0];
        if (!first) return;
        if (el.hostConfirmPreview) el.hostConfirmPreview.textContent = JSON.stringify(first, null, 2);
        if (!el.hostConfirmDialog.open) el.hostConfirmDialog.showModal();
      };
    }
    if (el.hostConfirmAccept) {
      el.hostConfirmAccept.onclick = async () => {
        const first = hostState.pendingConfirms[0];
        if (!first) return;
        try {
          await window.__tkHostApi(`/api/host/confirms/${encodeURIComponent(first.confirmId)}`, {
            method: 'POST',
            body: { action: 'confirm', digest: first.proposedDigest },
          });
          el.hostConfirmDialog?.close();
          await refreshHostStatus();
          await callTool('thoughtknot_app_snapshot', { topic: state.activeTopic }).then((r) =>
            applySnapshot(r.structuredContent),
          );
          setStatus(say('confirmed', { collection: first.collection, id: first.id }));
        } catch (err) {
          setStatus(say('confirmFailed', { reason: err?.message || err }));
        }
      };
    }
    if (el.hostConfirmReject) {
      el.hostConfirmReject.onclick = async () => {
        const first = hostState.pendingConfirms[0];
        if (!first) return;
        await window
          .__tkHostApi(`/api/host/confirms/${encodeURIComponent(first.confirmId)}`, {
            method: 'POST',
            body: { action: 'cancel' },
          })
          .catch(() => {});
        el.hostConfirmDialog?.close();
        await refreshHostStatus();
        setStatus(say('notConfirmed', { collection: first.collection, id: first.id }));
      };
    }
    void refreshHostStatus();
    window.__TK_REFRESH_HOST_STATUS__ = refreshHostStatus;
  }
  initHostAuthBar();

  ['select', 'note', 'connect', 'ink', 'lasso'].forEach((k) => {
    toolButton(k).onclick = () => setTool(k);
  });

  el.btnCloseDrawer.onclick = () => closeDrawer();
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && el.drawer && !el.drawer.hidden) {
      if (document.querySelector('dialog[open]')) return;
      ev.preventDefault();
      closeDrawer();
    }
  });
  el.presetSelect.onchange = () => {
    state.presetId = el.presetSelect.value;
    state.presetOverridden = true;
    renderAll();
  };
  el.btnSavePreset.onclick = async () => {
    const pid = uid('preset');
    const res = await callTool('thoughtknot_app_save', {
      collection: 'page_presets',
      record: {
        id: pid,
        preset_id: pid,
        topic: state.activeTopic,
        name: say('customPreset', { presetId: state.presetId }),
        version: '1.0.0',
        grid: { columns: 2, gap: '18px', max_width: '1200px', margin_rail: false },
        rev: 1,
      },
    });
    state.presetId = pid;
    applySnapshot(res.structuredContent);
  };
  if (el.btnPresentSlides) {
    el.btnPresentSlides.onclick = () => {
      if (window.__TK_STAGE4__) {
        window.__TK_STAGE4__.openSlideDeckModal({
          goals: getStoreList('goals'),
          outcomes: getStoreList('outcomes'),
          risks: getStoreList('risks'),
          situations: getStoreList('situations'),
        });
      }
    };
  }
  if (el.btnPrint) {
    el.btnPrint.onclick = () => {
      if (state.lens !== 'publisher') {
        state.publishContext = state.lastWorkspaceLens || 'mission';
        state.lens = 'publisher';
      }
      renderAll();
      window.print();
    };
  }
  el.btnBackup.onclick = async () => {
    el.btnBackup.disabled = true;
    setStatus(say('backingUp'));
    try {
      const res = await callTool('thoughtknot_backup_now', {});
      const st = res?.structuredContent?.backupStatus;
      if (st) {
        state.backupStatus = st;
        const conn = state.sqlcipherConnected
          ? say('vaultLive')
          : state.sqlcipherConfigured
            ? say(state.sqlcipherError ? 'vaultOfflineWhy' : 'vaultOffline', { reason: state.sqlcipherError })
            : say('vaultLocal');
        const summary = withSnapshots(conn, st);
        el.btnBackup.title = summary;
        if (el.settingsVaultMeta) el.settingsVaultMeta.textContent = summary;
      }
      setStatus(say('backedUp', { name: st?.latest || 'ok', count: st?.count || 1 }));
    } catch (e) {
      setStatus(say('backupFailed', { reason: e.message || e }));
    } finally {
      el.btnBackup.disabled = false;
    }
  };
  el.btnRefresh.onclick = () => {
    window.__TK_REFRESH_HOST_STATUS__?.();
    return callTool('thoughtknot_app_snapshot', { topic: state.activeTopic }).then((r) =>
      applySnapshot(r.structuredContent),
    );
  };
  // Topic: one choice, made here or in a container, for every research screen (#3336).
  function setResearchScope(scope) {
    if (scope !== state.researchScope && state.activePageId !== '__live__') state.activePageId = null;
    state.researchScope = scope;
    state.activeTopic = SCOPE.saveAreaFor(scope, state.topics);
    return callTool('thoughtknot_app_snapshot', { topic: state.activeTopic })
      .then((r) => {
        applySnapshot(r.structuredContent);
        stage2Host?.reloadIfActive?.();
      })
      .catch((err) => setStatus(say('topicFailed', { reason: err?.message || err })));
  }
  el.topicSelect.onchange = () => void setResearchScope(el.topicSelect.value);
  el.btnDraftMission.onclick = () => {
    callTool('thoughtknot_draft_mission', { topic: state.activeTopic, save: true })
      .then(() => callTool('thoughtknot_app_snapshot', { topic: state.activeTopic }))
      .then((res) => {
        state.lens = 'mission';
        applySnapshot(res.structuredContent);
        setStatus(say('drafted'));
      });
  };
  el.btnAttach.onclick = async () => {
    if (typeof window.__tkStudioAttach !== 'function') return;
    const rec = state.selected?.rec;
    const label = rec ? 'ThoughtKnot: ' + (rec.title || rec.name || rec.id) : 'ThoughtKnot';
    await window.__tkStudioAttach(label, JSON.stringify(rec || { goals: getStoreList('goals').length }, null, 2));
    setStatus(say('attached', { label }));
  };

  el.stage.onclick = (ev) => {
    if (state.tool !== 'note') return;
    const r = el.stage.getBoundingClientRect();
    const x = Math.round(ev.clientX - r.left + el.stage.scrollLeft);
    const y = Math.round(ev.clientY - r.top + el.stage.scrollTop);
    callTool('thoughtknot_app_save', {
      collection: 'items',
      record: {
        id: uid('note'),
        topic: state.activeTopic,
        kind: 'note',
        name: window.__TK_WORDS__.newTitle('note'),
        note: '',
        trust_status: 'not checked',
        x,
        y,
        rev: 1,
      },
    }).then((res) => {
      setTool('select');
      applySnapshot(res.structuredContent);
    });
  };
  el.ink.onpointerdown = (ev) => {
    if (state.tool !== 'ink' && state.tool !== 'lasso') return;
    ev.preventDefault();
    ev.stopPropagation();
    const r = el.ink.getBoundingClientRect();
    const x = Math.round(ev.clientX - r.left),
      y = Math.round(ev.clientY - r.top);
    if (state.tool === 'lasso') {
      state.lasso = { sx: x, sy: y, x, y, w: 1, h: 1 };
      el.lassoBox.hidden = false;
    } else state.stroke = [[x, y]];
    el.ink.setPointerCapture(ev.pointerId);
  };
  el.ink.onpointermove = (ev) => {
    const r = el.ink.getBoundingClientRect();
    const x = Math.round(ev.clientX - r.left),
      y = Math.round(ev.clientY - r.top);
    if (state.lasso) {
      state.lasso.x = Math.min(state.lasso.sx, x);
      state.lasso.y = Math.min(state.lasso.sy, y);
      state.lasso.w = Math.max(1, Math.abs(x - state.lasso.sx));
      state.lasso.h = Math.max(1, Math.abs(y - state.lasso.sy));
      el.lassoBox.style.left = state.lasso.x + 'px';
      el.lassoBox.style.top = state.lasso.y + 'px';
      el.lassoBox.style.width = state.lasso.w + 'px';
      el.lassoBox.style.height = state.lasso.h + 'px';
      return;
    }
    if (!state.stroke) return;
    state.stroke.push([x, y]);
    renderLiveStroke();
  };
  el.ink.onpointerup = async () => {
    if (state.lasso) {
      const box = state.lasso;
      state.lasso = null;
      el.lassoBox.hidden = true;
      const hit = onCanvas(state.boardels).find(
        (b) =>
          b.kind === 'ink' &&
          Array.isArray(b.pts) &&
          b.pts.some(([px, py]) => px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h),
      );
      if (!hit) {
        setStatus(say('lassoEmpty'));
        return;
      }
      const gid = uid('goal');
      const res = await callTool('thoughtknot_app_save', {
        collection: 'goals',
        record: {
          id: gid,
          topic: state.activeTopic,
          title: say('fromInk', { id: hit.id }),
          status: 'active',
          trust_status: 'not checked',
          spans: [
            {
              span_id: uid('sp'),
              type: 'region_box',
              source_file: 'record:boardels/' + hit.id,
              box: { x: box.x, y: box.y, w: box.w, h: box.h, unit: 'px' },
            },
          ],
          rev: 1,
        },
      });
      setTool('select');
      state.lens = 'mission';
      applySnapshot(res.structuredContent);
      setStatus(say('goalFromInk', { id: hit.id }));
      return;
    }
    if (!state.stroke || state.stroke.length < 2) {
      state.stroke = null;
      renderLiveStroke();
      return;
    }
    const pts = state.stroke;
    state.stroke = null;
    renderLiveStroke();
    callTool('thoughtknot_app_save', {
      collection: 'boardels',
      record: { id: uid('ink'), topic: state.activeTopic, kind: 'ink', pts, rev: 1 },
    }).then((res) => applySnapshot(res.structuredContent));
  };

  if (el.stage && window.__TK_CONTAINER_NAV__?.attachContainerNav) {
    canvasNav = window.__TK_CONTAINER_NAV__.attachContainerNav(el.stage, {
      contentEl: el.nodes,
      pan: true,
      layers: () => [el.nodes, el.ink, el.edges],
      onZoomChange: (z) => {
        const val = z === 1 ? '' : `scale(${z})`;
        const orig = z === 1 ? '' : '0 0';
        for (const layer of [el.edges, el.ink, el.nodes]) {
          if (layer && layer.style) {
            layer.style.transform = val;
            layer.style.transformOrigin = orig;
          }
        }
      },
      words: () => ({
        label: say('canvas'),
        legend: [
          { kind: 'badge', symbol: '↖', color: '#38bdf8', label: say('legendSelect') },
          { kind: 'badge', symbol: '+', color: '#10b981', label: say('legendAdd') },
          { kind: 'badge', symbol: '⤢', color: '#94a3b8', label: say('legendConnect') },
          { kind: 'badge', symbol: '✏', color: '#e11d48', label: say('legendInk') },
          { kind: 'badge', symbol: '⬚', color: '#f59e0b', label: say('legendLasso') },
        ],
        hints: [say('hintPan'), say('hintZoom'), say('hintReset'), say('hintFit'), say('hintFull')],
      }),
    });
  }

  window.__TK_RERENDER__ = renderAll;
  window.__tkStudioUpdate = applySnapshot;
  window.__tkStudioSetCapabilities = (caps) => {
    state.canAttach = Boolean(caps && caps.canAttach);
    el.btnAttach.hidden = !state.canAttach;
  };
})();
