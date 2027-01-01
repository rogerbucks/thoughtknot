// Unified Review Inbox v2: Clustered Queue (default) & Focus Deck (Next 3),
// anti-wall caps (max-2 auto-expand, 5/3 per open group, 3+ routine same-source bundling),
// and snooze presets persisted under properties.review.{snoozed_until, snooze_count}.
// Zero innerHTML/outerHTML/insertAdjacentHTML/window.prompt; respects human-only trust rules.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmReviewInbox', {
    upcoming: 'upcoming',
    untitled: 'Untitled',
    tomorrow: 'Tomorrow',
    threeDays: '3 days',
    nextWeek: 'Next week',
    thirtyDays: '30 days',
    conflictsChecks: 'Conflicts & Checks',
    urgent: 'Urgent',
    goalArea: 'Goal / topic',
    routineBundles: 'Routine Bundles',
    criticalConflicts: 'Critical / Conflicts',
    urgentHigh: 'Urgent & High',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
    lowRoutine: 'Low / Routine',
    conflict: 'Conflict',
    updatedItemS: 'Updated item(s).',
    justNow: 'just now',
    mAgo: '{mins}m ago',
    hAgo: '{hours}h ago',
    dAgo: '{days}d ago',
    wAgo: '{weeks}w ago',
    moAgo: '{months}mo ago',
    yAgo: '{years}y ago',
    expires: 'Expires {date}',
    expired: 'Expired {date}',
    expShort: 'exp {date}',
    expiredShort: 'expired {date}',
    expiresD: 'expires in {days}d',
    workingTrusted: 'Working · Trusted',
    official: 'Official',
    myLink: 'My Link',
    notChecked: 'Not Checked',
    resolveConflict: 'Resolve conflict',
    decide: 'Decide',
    link: 'Link',
    read: 'Read',
    verify: 'Verify',
    unsnooze: 'Unsnooze',
    custom: 'Custom',
    fromSignal: 'signal',
    fromComment: 'comment',
    fromFile: 'intake file',
    fromConnector: 'connector',
    fromReference: 'reference',
    fromWorkback: 'workback proposal',
    fromWatcher: 'watcher',
    fromIntake: 'intake',
    fromAi: 'ai proposal',
    fromNote: 'note',
    signal: 'Signal',
    general: 'General',
    relates: 'relates to',
    citedOn: '"{source}", cited on "{note}"',
    ingestedFile: 'Ingested file',
    conflictAlert: 'conflict alert · {origin}',
    snooze: '💤 Snooze ▾',
    snooze2: 'Snooze',
    snoozed: 'Snoozed "{title}" ({label}).',
    unlinkedNoGoal: 'Unlinked — no goal yet',
    whyMatters: 'Why it matters:',
    asset: 'Asset: {names}',
    openClash: 'Open clash →',
    open: 'Open {collection}/{id}',
    openConflictingRecord: 'Open conflicting record {label}',
    markedConflictReview: '⚠ Marked as conflict — review before accepting.',
    more: '+{count} more',
    confidenceClickBreakdown: 'Confidence {band} {score} — click for breakdown',
    similar: '+{count} similar',
    preview: 'Preview',
    officialStar: '★ Official*',
    untilDate: 'until {date}',
    dismissedTag: 'dismissed',
    and: 'and',
    isConflict: 'conflict',
    isUrgent: 'urgent',
    isHigh: 'high',
    isMedium: 'medium',
    isLow: 'low',
    refs: { one: '📎 {count} ref', other: '📎 {count} refs' },
    actionableClusters: { one: '{count} actionable cluster', other: '{count} actionable clusters' },
    noAdditionalDetail: 'No additional detail.',
    acceptedMyLink: 'Accepted "{title}" as my link.',
    markedWorkingD: 'Marked "{title}" Working (30d).',
    dismissedReversible: 'Dismissed "{title}" (reversible).',
    resolvedReversible: 'Resolved "{title}" (reversible).',
    promoteNote: '→ Promote to Note',
    dismiss: '✓ Dismiss',
    acceptMyLink: '✓ Accept (My Link)',
    acceptMyLink2: 'Accept as my link',
    acceptMyLink3: 'Accept (my link)',
    markWorkingD: '⏱ Mark Working (30d)',
    trustWorkingTrusted: 'Trust as Working · Trusted for 30 days',
    workingD: 'Working 30d',
    queueLocalHost: 'Queue local host Confirm bar to mark official (human-only)',
    officialRequiresLocal: 'Official (requires local host Confirm)',
    dismiss2: '✕ Dismiss',
    dismissReversibleHandled: 'Dismiss (reversible in Handled)',
    markResolved: '✓ Mark Resolved',
    group: '⇄ Group',
    groupedSimilar: 'Grouped "{title}" with {count} similar.',
    groupSimilar: { one: 'Group with {count} similar record', other: 'Group with {count} similar records' },
    select: 'Select {title}',
    snoozedDecide: '↻ {count}× snoozed — decide?',
    bundle: '📦 {source} bundle ({count})',
    routineItems: '{count} routine items',
    repeatSnooze: '↻ repeat snooze',
    showNext: 'Show next {step} of {remaining}',
    cards: '{count} cards',
    needsCheck: 'needs check',
    focusDeckNext: 'Focus Deck (Next 3) — top priority unsnoozed items. Switch back anytime for the full queue.',
    backlogMoreWaiting: 'Backlog ({count} more waiting)',
    openClusteredQueue: 'Open Clustered Queue',
    snoozedQuietUntil: 'Snoozed ({count}) — quiet until scheduled time',
    unsnooze2: '↺ Unsnooze',
    handledResolvedDismissed: 'Handled ({count}) — resolved & dismissed',
    restore: '↺ Restore',
    review: { one: 'Review {count} change', other: 'Review {count} changes' },
    assistantsMadeChanges: 'Assistants made changes that wait for you.',
    look: { one: 'Look at {count} item', other: 'Look at {count} items' },
    warningsToo: 'Changes by assistants, or warnings about your notes, wait for you.',
    somethingDisagreesThese: 'Something disagrees with these',
    youTrustThem: 'You trust them, and nothing about them was changed. Look at both sides.',
    reviewInbox: 'Review Inbox',
    incomingSignalsNeeds: 'Incoming Signals · Needs Check · Notes & Actions — clustered by priority.',
    citationLinksFolded: '{count} citation links folded.',
    snoozed2: '{count} snoozed.',
    checkConflictsLocal: '🧠 Check Conflicts (Local)',
    signal2: '+ 📡 Signal',
    note: '+ ℹ Note',
    action: '+ ⚡ Action',
    proposal: '+ ✎ Proposal',
    clusteredQueue: 'Clustered Queue ({count})',
    focusDeckNext2: 'Focus Deck (Next {count})',
    group2: 'Group:',
    default: 'Default',
    urgency: 'Urgency',
    source: 'Source',
    workingD2: 'Working (30d)',
    blockedBatchSelected:
      'Blocked batch {action}: {count} selected card(s) have hard conflicts ({reasons}). Resolve each conflict 1-by-1.',
    noSelectedCards:
      'No selected cards are eligible for batch {action} (only unverified Needs Check cards can be accepted).',
    markedCardS: 'Marked {count} card(s) Working (30d).',
    acceptedCardS: 'Accepted {count} card(s) as my link.',
    skippedCardS: 'Skipped {count} card(s) with hard conflict ({reasons}) — resolve 1-by-1.',
    skippedNonNeeds: 'Skipped {count} non-Needs-Check card(s).',
    snoozedCardS: 'Snoozed {count} card(s) ({label}).',
    dismissedCardS: 'Dismissed {count} card(s) (reversible in Handled).',
    selectLeastCards: 'Select at least 2 cards to group duplicates.',
    groupedDuplicateS: 'Grouped {count} duplicate(s) under "{title}".',
    batchTriageActions: 'Batch triage actions',
    selected: '{count} selected',
    selectAllVisible: 'Select all visible',
    clear: 'Clear',
    acceptMyLink4: '✓ Accept (my link)',
    acceptNonConflicting: 'Accept non-conflicting Needs Check cards as my link (never Official)',
    workingD3: '⏱ Working (30d)',
    markNonConflicting: 'Mark non-conflicting Needs Check cards Working · Trusted for 30 days',
    batchSnooze: 'Batch snooze',
    reversibleDismissMoves: 'Reversible dismiss (moves to Handled — never permanently deletes)',
    keepHighestConfidence: 'Keep highest-confidence card as primary and link the rest',
    selectLeastCards2: 'Select at least 2 cards to group',
    undoU: 'Undo (u)',
    undoLastReview: 'Undo last review action',
    dismissUndoToast: 'Dismiss undo toast',
    nothingElseWaiting: 'Nothing else is waiting.',
    activeQueueClear: 'Active queue clear. Snoozed items will re-surface automatically when due.',
    inboxClearIncoming:
      'Inbox clear. Incoming signals, unverified records across trusted collections, and review notes will appear here.',
    acceptMarksMy:
      'Accept marks "my link". Mark Working trusts for 30 days. Dismiss is reversible in Handled. Confirming "official" stays in the local host bar.',
    keysJK:
      'Keys: j/k move · x select · a accept · w working 30d · s snooze 3d · d dismiss · o/Enter preview · e open · u undo',
  });
  const { choiceName } = window.__TK_WORDS__.names;
  /** Where an item came from is a name in the code, and it groups the items. This is how it is shown. */
  const SOURCE_WORDS = {
    signal: 'fromSignal',
    comment: 'fromComment',
    'intake file': 'fromFile',
    connector: 'fromConnector',
    reference: 'fromReference',
    'workback proposal': 'fromWorkback',
    watcher: 'fromWatcher',
    intake: 'fromIntake',
    'ai proposal': 'fromAi',
    note: 'fromNote',
  };
  const shownSource = (tag) => (Object.hasOwn(SOURCE_WORDS, tag) ? say(SOURCE_WORDS[tag]) : tag);
  const BAND_WORDS = { High: 'high', Medium: 'medium', Low: 'low' };

  const NOTE_ICON = { note: 'ℹ', action: '⚡', proposal: '✎' };
  const CLOSED_SIGNAL_STATES = new Set(['resolved', 'dismissed', 'archived']);
  const CLOSED_COMMENT_STATES = new Set(['resolved', 'dismissed', 'archived']);
  const DEFAULT_TRUSTED_COLS = ['items', 'files', 'relations', 'sources', 'risks', 'now'];
  const DAY_MS = 24 * 60 * 60 * 1000;
  const DEFAULT_MAX_AUTO_EXPAND = 2;
  const FOCUS_DECK_SIZE = 3;
  const BUNDLE_THRESHOLD = 3;
  const SNOOZE_NUDGE_THRESHOLD = 3;
  const NARROW_PANE_WIDTH = 640;
  const DESKTOP_CARD_CAP = 5;
  const NARROW_CARD_CAP = 3;
  const TITLE_MAX_CHARS = 90;
  const HOUR_MS = 60 * 60 * 1000;
  const UNDO_TOAST_MS = 6000;
  const TRUST_TIERS = new Set(['official', 'working', 'my link', 'not checked']);
  const HARD_BATCH_CONFLICT_KINDS = new Set(['contradiction', 'date_clash', 'budget_collision', 'budget_clash']);
  const CONFLICT_LOOKUP_COLS = [
    'items',
    'files',
    'sources',
    'feeds',
    'goals',
    'outcomes',
    'strategic_goals',
    'decisions',
    'risks',
    'issues',
    'schedule',
    'spend_ongoing',
    'spend_one_off',
    'contracts',
    'watchers',
    'assets',
    'now',
    'relations',
    'comments',
  ];

  const SNOOZE_PRESETS = [
    {
      id: 'tomorrow',
      get label() {
        return say('tomorrow');
      },
      days: 1,
    },
    {
      id: '3d',
      get label() {
        return say('threeDays');
      },
      days: 3,
    },
    {
      id: 'week',
      get label() {
        return say('nextWeek');
      },
      days: 7,
    },
    {
      id: '30d',
      get label() {
        return say('thirtyDays');
      },
      days: 30,
    },
  ];

  const DEFAULT_LANES = [
    {
      key: 'conflicts',
      get label() {
        return say('conflictsChecks');
      },
      icon: '⚠',
    },
    {
      key: 'urgent',
      get label() {
        return say('urgent');
      },
      icon: '🔥',
    },
    {
      key: 'goal_area',
      get label() {
        return say('goalArea');
      },
      icon: '🎯',
    },
    {
      key: 'routine',
      get label() {
        return say('routineBundles');
      },
      icon: '📦',
    },
  ];

  const URGENCY_LANES = [
    {
      key: 'u_critical',
      get label() {
        return say('criticalConflicts');
      },
      icon: '⚠',
    },
    {
      key: 'u_high',
      get label() {
        return say('urgentHigh');
      },
      icon: '🔥',
    },
    {
      key: 'u_medium',
      get label() {
        return say('medium');
      },
      icon: '▪',
    },
    {
      key: 'u_low',
      get label() {
        return say('lowRoutine');
      },
      icon: '·',
    },
  ];

  const inboxState = {
    mode: 'clustered', // 'clustered' | 'focus'
    groupBy: 'default', // 'default' | 'urgency' | 'source'
    filter: 'all', // kept for backward compatibility
    expandedCols: new Set(),
    expandedGroups: new Set(),
    collapsedGroups: new Set(),
    groupVisibleCounts: {},
    expandedBundles: new Set(),
    snoozedOpen: false,
    handledOpen: false,
    selectedKeys: new Set(),
    focusedKey: null,
    batchNotice: null, // { tone: 'warn'|'risk'|'info', text: string } | null
    undoToast: null, // { id, label, snapshots, customUndo, onUndoAction, expiresAt, timerId } | null
    lastNowMs: null,
    visibleEntries: [],
    activeRerender: null,
    activeHandlers: null,
    undoSeq: 0,
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  const setAttr = (el, k, v) => {
    if (el && typeof el.setAttribute === 'function') el.setAttribute(k, String(v));
  };

  function rerender() {
    if (typeof inboxState.activeRerender === 'function') {
      inboxState.activeRerender();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.__TK_RERENDER__ === 'function') {
      window.__TK_RERENDER__();
    }
  }

  function cloneRecordSnapshot(rec) {
    if (!rec || typeof rec !== 'object') return rec;
    try {
      return JSON.parse(JSON.stringify(rec));
    } catch {
      return Object.assign({}, rec);
    }
  }

  function getHardConflictReasons(entry) {
    if (!entry || typeof entry !== 'object') return [];
    const reasons = [];
    const seen = new Set();
    const conflicts = Array.isArray(entry.conflicts) ? entry.conflicts : [];
    for (const c of conflicts) {
      if (c && HARD_BATCH_CONFLICT_KINDS.has(c.kind) && !seen.has(c.kind)) {
        seen.add(c.kind);
        reasons.push(c.kindLabel || String(c.kind).replace(/_/g, ' '));
      }
    }
    if (reasons.length === 0) {
      const explicitHard = entry.itemType === 'working_conflict' || hasConflictMarker(entry.collection, entry.rec);
      const hasOnlySoft = conflicts.length > 0 && conflicts.every((c) => c && !HARD_BATCH_CONFLICT_KINDS.has(c.kind));
      if (explicitHard || (entry.isConflict && !hasOnlySoft)) reasons.push(say('conflict'));
    }
    return reasons;
  }

  function hasHardConflictForBatch(entry) {
    return getHardConflictReasons(entry).length > 0;
  }

  function clearUndoTimer() {
    if (inboxState.undoToast && inboxState.undoToast.timerId !== null) {
      if (typeof clearTimeout === 'function') clearTimeout(inboxState.undoToast.timerId);
      inboxState.undoToast.timerId = null;
    }
  }

  function clearUndoToast(shouldRerender = false) {
    clearUndoTimer();
    inboxState.undoToast = null;
    if (shouldRerender) rerender();
  }

  function pushUndoToast({ label, snapshots = [], customUndo = null, onUndoAction = null, nowMs }) {
    clearUndoTimer();
    const baseNow = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
    const id = ++inboxState.undoSeq;
    const toast = {
      id,
      label: String(label || say('updatedItemS')),
      snapshots: snapshots.map((s) => ({
        collection: s.collection,
        rec: cloneRecordSnapshot(s.rec),
      })),
      customUndo: typeof customUndo === 'function' ? customUndo : null,
      onUndoAction: typeof onUndoAction === 'function' ? onUndoAction : null,
      expiresAt: baseNow + UNDO_TOAST_MS,
      timerId: null,
    };
    if (typeof setTimeout === 'function') {
      const tid = setTimeout(() => {
        if (inboxState.undoToast && inboxState.undoToast.id === id) {
          inboxState.undoToast = null;
          rerender();
        }
      }, UNDO_TOAST_MS);
      if (tid && typeof tid.unref === 'function') tid.unref();
      toast.timerId = tid;
    }
    inboxState.undoToast = toast;
  }

  function triggerUndo(nowMs = null) {
    const toast = inboxState.undoToast;
    if (!toast) return false;
    const checkNow =
      typeof nowMs === 'number' && Number.isFinite(nowMs)
        ? nowMs
        : typeof inboxState.lastNowMs === 'number' && Number.isFinite(inboxState.lastNowMs)
          ? inboxState.lastNowMs
          : Date.now();
    if (checkNow >= toast.expiresAt) {
      clearUndoToast(true);
      return false;
    }
    clearUndoTimer();
    inboxState.undoToast = null;
    const payload = {
      label: toast.label,
      snapshots: toast.snapshots,
      actionId: toast.id,
    };
    if (toast.customUndo) {
      toast.customUndo(payload);
    } else if (toast.onUndoAction) {
      toast.onUndoAction(toast.snapshots, payload);
    } else {
      rerender();
      return false;
    }
    rerender();
    return true;
  }

  function isEditableTarget(target) {
    if (!target) return false;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable === true) return true;
    if (typeof target.getAttribute === 'function') {
      const ce = target.getAttribute('contenteditable');
      if (ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false') return true;
    }
    if (typeof target.closest === 'function') {
      if (
        target.closest(
          'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
        )
      ) {
        return true;
      }
    }
    return false;
  }

  function resolveScorer(opts) {
    if (opts && opts.scorer) return opts.scorer;
    return typeof window !== 'undefined' ? window.__TK_REVIEW_SCORING__ : null;
  }

  function resolveNoteContext(opts) {
    if (opts && opts.noteContext) return opts.noteContext;
    return typeof window !== 'undefined' ? window.__TK_NOTE_CONTEXT__ : null;
  }

  function resolveNowMs(opts) {
    return opts && typeof opts.nowMs === 'number' && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  }

  function resolveViewportWidth(opts) {
    if (opts && typeof opts.viewportWidth === 'number' && Number.isFinite(opts.viewportWidth)) {
      return opts.viewportWidth;
    }
    if (opts && typeof opts.paneWidth === 'number' && Number.isFinite(opts.paneWidth)) {
      return opts.paneWidth;
    }
    if (typeof window !== 'undefined' && typeof window.innerWidth === 'number' && Number.isFinite(window.innerWidth)) {
      return window.innerWidth;
    }
    return 1024;
  }

  function resolveCardCap(opts) {
    if (opts && typeof opts.cardCap === 'number' && opts.cardCap > 0) return Math.floor(opts.cardCap);
    return resolveViewportWidth(opts) < NARROW_PANE_WIDTH ? NARROW_CARD_CAP : DESKTOP_CARD_CAP;
  }

  function appendDetailText(container, text) {
    if (!text) return;
    if (
      typeof window !== 'undefined' &&
      window.__TK_MARKDOWN__ &&
      typeof window.__TK_MARKDOWN__.renderMarkdown === 'function'
    ) {
      const mdEl = window.__TK_MARKDOWN__.renderMarkdown(text, { compact: true });
      if (mdEl && mdEl.classList && typeof mdEl.classList.add === 'function') mdEl.classList.add('tk-pub-prose');
      else if (mdEl) mdEl.className = (mdEl.className ? mdEl.className + ' ' : '') + 'tk-pub-prose';
      container.appendChild(mdEl);
      return;
    }
    container.appendChild(mk('p', 'tk-pub-prose', text));
  }

  function clampTitleText(raw, maxLen = TITLE_MAX_CHARS) {
    const clean = String(raw == null ? '' : raw)
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length <= maxLen) return clean;
    if (maxLen <= 1) return clean.slice(0, Math.max(0, maxLen));
    const hard = clean.slice(0, maxLen - 1);
    const spaceIdx = hard.lastIndexOf(' ');
    const cut = spaceIdx >= Math.floor(maxLen * 0.65) ? hard.slice(0, spaceIdx) : hard;
    return cut.trimEnd() + '…';
  }

  function formatRelativeAge(updatedMs, nowMs) {
    if (!Number.isFinite(updatedMs) || updatedMs <= 0) return '';
    const diff = nowMs - updatedMs;
    if (diff < 0) return say('upcoming');
    if (diff < HOUR_MS) {
      const mins = Math.max(1, Math.floor(diff / (60 * 1000)));
      return mins <= 1 ? say('justNow') : say('mAgo', { mins });
    }
    if (diff < DAY_MS) return say('hAgo', { hours: Math.floor(diff / HOUR_MS) });
    const days = Math.floor(diff / DAY_MS);
    if (days < 14) return say('dAgo', { days });
    if (days < 60) return say('wAgo', { weeks: Math.floor(days / 7) });
    if (days < 365) return say('moAgo', { months: Math.floor(days / 30) });
    return say('yAgo', { years: Math.floor(days / 365) });
  }

  function formatExpiryCue(rec, nowMs) {
    if (!rec || typeof rec !== 'object') return null;
    const props = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
    const rv = props.review && typeof props.review === 'object' ? props.review : {};
    const raw = rec.working_expires_at || rec.expires_at || props.working_expires_at || rv.working_expires_at || '';
    const str = String(raw || '').trim();
    if (!str) return null;
    const isoDate = str.slice(0, 10);
    const ms = Date.parse(str);
    if (!Number.isFinite(ms))
      return { label: say('expShort', { date: isoDate }), title: say('expires', { date: str }), expired: false };
    if (ms <= nowMs)
      return { label: say('expiredShort', { date: isoDate }), title: say('expired', { date: str }), expired: true };
    const days = Math.max(1, Math.ceil((ms - nowMs) / DAY_MS));
    return { label: say('expiresD', { days }), title: say('expires', { date: isoDate }), expired: false };
  }

  function normaliseTrustBadge(entry, badgeTone, nowMs) {
    const rec = entry.rec || {};
    const explicit = typeof rec.trust_status === 'string' ? rec.trust_status.trim().toLowerCase() : '';
    const statusVal = typeof rec.status === 'string' ? rec.status.trim().toLowerCase() : '';
    const raw = explicit || (TRUST_TIERS.has(statusVal) ? statusVal : '');
    const expiry = formatExpiryCue(rec, nowMs);
    if (raw === 'working') return { label: say('workingTrusted'), tone: 'info', expiry };
    if (raw === 'official') return { label: say('official'), tone: 'ok', expiry };
    if (raw === 'my link') return { label: say('myLink'), tone: 'brand', expiry };
    if (raw === 'not checked' || entry.itemType === 'needs_check') {
      return { label: say('notChecked'), tone: 'warn', expiry };
    }
    const fallback = String(rec.status || 'open');
    return { label: fallback, tone: badgeTone(fallback), expiry };
  }

  function resolveActionTag(entry) {
    const conflicts = Array.isArray(entry.conflicts) ? entry.conflicts : [];
    const hasUnanchored = conflicts.some((c) => c && c.kind === 'unanchored_claim');
    const hasHardConflict = conflicts.some((c) => c && c.kind !== 'unanchored_claim');
    const kind = String((entry.rec && entry.rec.kind) || '').toLowerCase();
    if (hasHardConflict || (entry.isConflict && !hasUnanchored)) {
      return { verb: say('resolveConflict'), tone: 'risk' };
    }
    if (
      entry.collection === 'decisions' ||
      entry.collection === 'questions' ||
      (entry.itemType === 'comment' && (kind === 'proposal' || kind === 'action')) ||
      entry.sourceTag === 'workback proposal' ||
      entry.priority === 'urgent'
    ) {
      return { verb: say('decide'), tone: entry.priority === 'urgent' ? 'risk' : 'warn' };
    }
    if (entry.collection === 'relations' || hasUnanchored) {
      return { verb: say('link'), tone: 'brand' };
    }
    if (
      (entry.itemType === 'signal' && (entry.priority === 'low' || entry.priority === 'medium')) ||
      (entry.itemType === 'comment' && kind === 'note') ||
      (entry.collection === 'sources' && entry.priority === 'low')
    ) {
      return { verb: say('read'), tone: 'info' };
    }
    if (entry.itemType === 'needs_check') {
      return { verb: say('verify'), tone: entry.priority === 'high' ? 'warn' : 'brand' };
    }
    return { verb: say('read'), tone: 'info' };
  }

  function resolveUrgencyBadge(entry) {
    if (entry.isConflict) return { label: say('isConflict'), tone: 'risk' };
    if (entry.priority === 'urgent') return { label: say('isUrgent'), tone: 'risk' };
    if (entry.priority === 'high') return { label: say('isHigh'), tone: 'warn' };
    if (entry.priority === 'medium') return { label: say('isMedium'), tone: 'info' };
    return { label: say('isLow'), tone: '' };
  }

  function getMatchedAssetLabels(rec) {
    if (!rec || typeof rec !== 'object') return [];
    const props = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
    const raw = []
      .concat(Array.isArray(rec.matched_assets) ? rec.matched_assets : [])
      .concat(Array.isArray(props.matched_assets) ? props.matched_assets : []);
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      const lbl =
        typeof item === 'string'
          ? item.trim()
          : item && typeof item === 'object'
            ? String(item.name || item.title || item.label || item.id || '').trim()
            : '';
      if (!lbl || seen.has(lbl)) continue;
      seen.add(lbl);
      out.push(lbl);
    }
    return out;
  }

  function gatherLookupLists(contextState) {
    const out = [];
    if (!contextState || typeof contextState !== 'object') return out;
    const addPool = (pool) => {
      if (!pool || typeof pool !== 'object') return;
      for (const col of Object.keys(pool)) {
        if (Array.isArray(pool[col])) out.push([col, pool[col]]);
      }
    };
    for (const col of CONFLICT_LOOKUP_COLS) {
      if (Array.isArray(contextState[col])) out.push([col, contextState[col]]);
    }
    addPool(contextState.collections);
    addPool(contextState.missionStores);
    return out;
  }

  function resolveConflictTarget(existingRef, contextState) {
    const ref = String(existingRef || '').trim();
    if (!ref || !contextState) return null;
    const slash = ref.indexOf('/');
    const explicitCol = slash > 0 ? ref.slice(0, slash) : '';
    const bareId = slash > 0 ? ref.slice(slash + 1) : ref;
    const lists = gatherLookupLists(contextState);
    if (explicitCol) {
      for (const [col, list] of lists) {
        if (col !== explicitCol) continue;
        const hit = list.find((r) => r && String(r.id || '') === bareId);
        if (hit) return { collection: col, rec: hit, label: titleFor(col, hit) };
      }
    }
    for (const [col, list] of lists) {
      const hit = list.find((r) => r && String(r.id || '') === bareId);
      if (hit) return { collection: col, rec: hit, label: titleFor(col, hit) };
    }
    return null;
  }

  function getSimilarMatches(entry) {
    const rec = entry.rec || {};
    const selfId = String(rec.id || '');
    const seen = new Set();
    const matches = [];
    const add = (val) => {
      const id = String(val || '').trim();
      if (!id || id === selfId || seen.has(id)) return;
      seen.add(id);
      matches.push(id);
    };
    for (const cf of Array.isArray(entry.conflicts) ? entry.conflicts : []) {
      if (cf && cf.kind === 'duplicate') add(cf.existingRef || cf.existingLabel);
    }
    for (const key of ['similar_ids', 'duplicate_ids', 'duplicates', 'cluster_ids']) {
      if (!Array.isArray(rec[key])) continue;
      for (const item of rec[key]) {
        if (typeof item === 'string') add(item);
        else if (item && typeof item === 'object') add(item.id || item.ref);
      }
    }
    const explicitCount = Math.max(Number(rec.similar_count || 0) || 0, Number(rec.duplicate_count || 0) || 0);
    return { count: Math.max(matches.length, explicitCount), matches };
  }

  function isInteractiveClick(ev) {
    return Boolean(
      ev &&
      ev.target &&
      typeof ev.target.closest === 'function' &&
      ev.target.closest('a, button, summary, input, label, details'),
    );
  }

  function getReviewMeta(rec) {
    const rv = rec && rec.properties && rec.properties.review;
    return rv && typeof rv === 'object' ? rv : {};
  }

  function isReviewDismissed(rec) {
    return String(getReviewMeta(rec).state || '').toLowerCase() === 'dismissed';
  }

  function parseSnoozeState(rec, nowMs) {
    const rv = getReviewMeta(rec);
    const rawUntil = rv.snoozed_until ? String(rv.snoozed_until).trim() : '';
    const untilMs = rawUntil ? Date.parse(rawUntil) : NaN;
    const rawCount = Number(rv.snooze_count || 0);
    const snoozeCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
    const isSnoozed = Number.isFinite(untilMs) && untilMs > nowMs;
    return {
      snoozedUntil: rawUntil || null,
      snoozedUntilMs: Number.isFinite(untilMs) ? untilMs : null,
      snoozeCount,
      isSnoozed,
    };
  }

  function computeSnoozePatch(rec, presetOrIso, nowMs = Date.now()) {
    const { snoozeCount } = parseSnoozeState(rec, nowMs);
    if (!presetOrIso || presetOrIso === 'unsnooze') {
      return { snoozed_until: null, snooze_count: snoozeCount, preset: 'unsnooze', label: say('unsnooze') };
    }
    const preset = SNOOZE_PRESETS.find((p) => p.id === presetOrIso);
    if (preset) {
      return {
        snoozed_until: new Date(nowMs + preset.days * DAY_MS).toISOString(),
        snooze_count: snoozeCount + 1,
        preset: preset.id,
        label: preset.label,
      };
    }
    return {
      snoozed_until: String(presetOrIso),
      snooze_count: snoozeCount + 1,
      preset: 'custom',
      label: say('custom'),
    };
  }

  function isSignalOpen(rec) {
    const s = String((rec && rec.status) || 'open')
      .trim()
      .toLowerCase();
    return !CLOSED_SIGNAL_STATES.has(s) && !isReviewDismissed(rec);
  }

  function isCommentOpen(rec) {
    const s = String((rec && rec.status) || 'open')
      .trim()
      .toLowerCase();
    return !CLOSED_COMMENT_STATES.has(s) && !isReviewDismissed(rec);
  }

  function isNeedsCheck(rec) {
    const t = String((rec && (rec.trust_status || rec.status)) || 'not checked')
      .trim()
      .toLowerCase();
    return t === 'not checked';
  }

  function isCitationEdge(rel) {
    if (!rel) return false;
    const kind = String(rel.kind || '').toLowerCase();
    const label = String(rel.label || '').toLowerCase();
    return kind === 'cites' || label === 'cites reference';
  }

  /* eslint-disable thoughtknot/words-in-a-list -- names that group the items. shownSource() has the words */
  function sourceTagFor(collection, rec) {
    if (collection === 'feeds') {
      return (
        String((rec && (rec.channel || rec.source)) || 'signal')
          .trim()
          .toLowerCase() || 'signal'
      );
    }
    if (collection === 'comments') return 'comment';
    if (collection === 'files') return 'intake file';
    if (collection === 'relations') return 'connector';
    if (collection === 'sources') return 'reference';
    const src = String((rec && rec.control && rec.control.source) || (rec && rec.source) || '').toLowerCase();
    if (src === 'workback_proposal') return 'workback proposal';
    if (src === 'watcher_artefact' || src === 'watcher_capture') return 'watcher';
    if (src === 'intake') return 'intake';
    if (src === 'ai') return 'ai proposal';
    return collection === 'items' ? 'note' : collection;
  }
  /* eslint-enable thoughtknot/words-in-a-list */

  function titleFor(collection, rec) {
    if (collection === 'feeds') return String(rec.title || rec.name || rec.id || say('signal'));
    if (collection === 'comments') return String(rec.itemId || say('general'));
    if (collection === 'relations') {
      return `${rec.from || '?'} → ${rec.to || '?'} (${rec.label || say('relates')})`;
    }
    return String(
      rec.name ||
        rec.title ||
        rec.question ||
        rec.term ||
        rec.id ||
        (collection === 'files' ? say('ingestedFile') : say('untitled')),
    );
  }

  function detailFor(collection, rec) {
    if (collection === 'feeds') return String(rec.summary || rec.body || rec.note || '').trim();
    if (collection === 'comments') return String(rec.body || '').trim();
    if (collection === 'relations') return String(rec.why || '').trim();
    if (collection === 'files') {
      return String(
        rec.note || (rec.properties && rec.properties.intake && rec.properties.intake.original_name) || '',
      ).trim();
    }
    return String(rec.note || rec.summary || rec.why || rec.definition || '').trim();
  }

  function hasConflictMarker(collection, rec) {
    if (!rec || typeof rec !== 'object') return false;
    const rv = getReviewMeta(rec);
    if (rec.conflict === true || rec.has_conflict === true || rv.conflict === true) return true;
    if (rec.properties && rec.properties.conflict) return true;
    if (Array.isArray(rec.conflict_with) && rec.conflict_with.length > 0) return true;
    if (Array.isArray(rec.conflicts_with) && rec.conflicts_with.length > 0) return true;
    if (typeof rec.conflict_with === 'string' && rec.conflict_with.trim()) return true;
    if (typeof rec.conflicts_with === 'string' && rec.conflicts_with.trim()) return true;
    const statusText = `${rec.status || ''} ${rec.trust_status || ''} ${rec.check_status || ''} ${rv.check_status || ''}`;
    if (/conflict|contradict|mismatch|check_fail|broken/i.test(statusText)) return true;
    if (/conflict|contradict|check_fail/i.test(String(rec.kind || ''))) return true;
    if (collection === 'relations') {
      const relText = `${rec.kind || ''} ${rec.label || ''}`;
      if (/conflict|contradict|supersede|dispute/i.test(relText)) return true;
    }
    if (Array.isArray(rec.tags) && rec.tags.some((t) => /^(?:conflict|check-failed)$/i.test(String(t)))) return true;
    return false;
  }

  function goalOrAreaFor(collection, rec) {
    if (!rec || typeof rec !== 'object') return '';
    const props = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
    const direct = rec.goal || rec.goal_id || rec.area || rec.project || rec.outcome_id || props.goal || props.area;
    if (direct) return String(direct).trim();
    if (collection === 'now') return 'now';
    return '';
  }

  function rawPriorityFor(rec) {
    const props = rec && rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
    return String(rec.priority || rec.urgency || rec.severity || rec.level || props.priority || props.urgency || '')
      .trim()
      .toLowerCase();
  }

  function isDueSoon(rec, nowMs) {
    const raw = rec && (rec.due_date || rec.due_at || rec.deadline);
    if (!raw) return false;
    const ms = Date.parse(String(raw));
    return Number.isFinite(ms) && ms <= nowMs + 2 * DAY_MS;
  }

  function classifyEntry(itemType, collection, rec, nowMs) {
    const isConflict = hasConflictMarker(collection, rec);
    const rawP = rawPriorityFor(rec);
    const goalOrArea = goalOrAreaFor(collection, rec);
    const dueSoon = isDueSoon(rec, nowMs);

    let priority = 'low';
    let lane = 'routine';
    if (isConflict) {
      priority = 'conflict';
      lane = 'conflicts';
    } else if (
      /^(?:urgent|critical|p0|p1|blocker)$/.test(rawP) ||
      (collection === 'risks' && /^(?:high|critical|blocker)$/.test(rawP)) ||
      dueSoon
    ) {
      priority = 'urgent';
      lane = 'urgent';
    } else if (
      rawP === 'high' ||
      (itemType === 'signal' && rawP !== 'low' && rawP !== 'medium') ||
      (itemType === 'comment' && String(rec.kind || '').toLowerCase() === 'action' && rawP !== 'low') ||
      collection === 'risks'
    ) {
      priority = 'high';
      lane = 'urgent';
    } else if (
      rawP === 'medium' ||
      Boolean(goalOrArea) ||
      (itemType === 'comment' && String(rec.kind || '').toLowerCase() === 'proposal') ||
      sourceTagFor(collection, rec) === 'workback proposal'
    ) {
      priority = 'medium';
      lane = 'goal_area';
    }

    const urgencyRankMap = { conflict: 0, urgent: 1, high: 2, medium: 3, low: 4 };
    const urgencyRank = urgencyRankMap[priority];
    const updatedRaw = rec && (rec.updated_at || rec.created_at || rec.ts || rec.date);
    const updatedMs =
      updatedRaw && Number.isFinite(Date.parse(String(updatedRaw))) ? Date.parse(String(updatedRaw)) : 0;
    return { isConflict, priority, lane, urgencyRank, goalOrArea, updatedMs };
  }

  function buildScoringContext(opts, resolved) {
    const pick = (k) => (Array.isArray(opts[k]) ? opts[k] : Array.isArray(resolved[k]) ? resolved[k] : []);
    return {
      feeds: pick('feeds'),
      items: pick('items'),
      files: pick('files'),
      relations: pick('relations'),
      sources: pick('sources'),
      comments: pick('comments'),
      goals: pick('goals'),
      outcomes: pick('outcomes'),
      decisions: pick('decisions'),
      risks: pick('risks'),
      issues: pick('issues'),
      schedule: pick('schedule'),
      spend_ongoing: pick('spend_ongoing'),
      spend_one_off: pick('spend_one_off'),
      contracts: pick('contracts'),
      watchers: pick('watchers'),
      derived: opts.derived || null,
    };
  }

  function makeNormalizedEntry({
    itemType,
    collection,
    rec,
    foldedCitations = 0,
    nowMs,
    scoringContext = null,
    semanticFindings = null,
    scorer = null,
  }) {
    const snooze = parseSnoozeState(rec, nowMs);
    const cls = classifyEntry(itemType, collection, rec, nowMs);
    const id = rec && rec.id ? String(rec.id) : titleFor(collection, rec);
    const key = `${itemType}:${collection}:${id}`;
    const sourceTag = sourceTagFor(collection, rec);

    let scoring = null;
    const activeScorer = scorer || (typeof window !== 'undefined' ? window.__TK_REVIEW_SCORING__ : null);
    if (activeScorer && typeof activeScorer.scoreReviewRecord === 'function') {
      const extra = [];
      if (Array.isArray(semanticFindings)) {
        for (const f of semanticFindings) {
          if (f && (f.incomingId === id || f.incomingRef === `${collection}/${id}`)) extra.push(f);
        }
      }
      scoring = activeScorer.scoreReviewRecord({
        collection,
        rec,
        context: scoringContext || {},
        extraConflicts: extra,
        nowMs,
      });
      if (scoring && scoring.hasHardConflict) {
        cls.isConflict = true;
        cls.priority = 'conflict';
        cls.lane = 'conflicts';
        cls.urgencyRank = 0;
      }
    }

    const sortScore =
      (cls.isConflict ? 1000 : 0) +
      (cls.priority === 'urgent' ? 500 : cls.priority === 'high' ? 300 : cls.priority === 'medium' ? 100 : 0) +
      (itemType === 'signal' ? 40 : itemType === 'comment' ? 20 : 0) +
      Math.min(foldedCitations * 5, 25) +
      (snooze.snoozeCount >= SNOOZE_NUDGE_THRESHOLD ? 15 : 0);

    return {
      key,
      itemType,
      collection,
      rec,
      sourceTag,
      title: titleFor(collection, rec),
      detail: detailFor(collection, rec),
      foldedCitations,
      scoring,
      confidence: scoring ? scoring.score : null,
      confidenceBand: scoring ? scoring.band : null,
      conflicts: scoring ? scoring.conflicts : [],
      ...cls,
      ...snooze,
      sortScore,
    };
  }

  function sortEntriesByPriority(entries) {
    return entries.slice().sort((a, b) => {
      if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
      if (a.sortScore !== b.sortScore) return b.sortScore - a.sortScore;
      if (a.updatedMs !== b.updatedMs) return b.updatedMs - a.updatedMs;
      return a.key.localeCompare(b.key);
    });
  }

  function bundleGroupEntries(groupKey, entries) {
    const sorted = sortEntriesByPriority(entries);
    const bySource = new Map();
    const standalone = [];
    for (const entry of sorted) {
      const bundleable = !entry.isConflict && (entry.priority === 'low' || entry.priority === 'medium');
      if (!bundleable) {
        standalone.push(entry);
        continue;
      }
      const list = bySource.get(entry.sourceTag) || [];
      list.push(entry);
      bySource.set(entry.sourceTag, list);
    }

    const units = [];
    for (const entry of standalone) units.push({ kind: 'item', key: entry.key, entry });
    for (const [sourceTag, list] of bySource.entries()) {
      if (list.length >= BUNDLE_THRESHOLD) {
        const topPriority = list.some((e) => e.priority === 'medium') ? 'medium' : 'low';
        units.push({
          kind: 'bundle',
          key: `bundle:${groupKey}:${sourceTag}`,
          sourceTag,
          entries: list,
          count: list.length,
          priority: topPriority,
          hasNudge: list.some((e) => e.snoozeCount >= SNOOZE_NUDGE_THRESHOLD),
        });
      } else {
        for (const entry of list) units.push({ kind: 'item', key: entry.key, entry });
      }
    }
    return units;
  }

  function buildClusters(entries, groupBy = 'default') {
    const axis = groupBy === 'urgency' || groupBy === 'source' ? groupBy : 'default';
    if (axis === 'source') {
      const bySource = new Map();
      for (const e of entries) {
        const list = bySource.get(e.sourceTag) || [];
        list.push(e);
        bySource.set(e.sourceTag, list);
      }
      return Array.from(bySource.entries())
        .map(([sourceTag, list]) => {
          const sorted = sortEntriesByPriority(list);
          const hasConflict = sorted.some((e) => e.isConflict);
          const minUrgency = sorted[0] ? sorted[0].urgencyRank : 4;
          const groupKey = `source:${sourceTag}`;
          return {
            key: groupKey,
            label: shownSource(sourceTag),
            icon: '🏷',
            axis,
            hasConflict,
            minUrgency,
            itemCount: sorted.length,
            entries: sorted,
            units: bundleGroupEntries(groupKey, sorted),
          };
        })
        .sort((a, b) => {
          if (a.hasConflict !== b.hasConflict) return a.hasConflict ? -1 : 1;
          if (a.minUrgency !== b.minUrgency) return a.minUrgency - b.minUrgency;
          if (b.itemCount !== a.itemCount) return b.itemCount - a.itemCount;
          return a.label.localeCompare(b.label);
        });
    }

    const defs = axis === 'urgency' ? URGENCY_LANES : DEFAULT_LANES;
    const keyFn = (e) => {
      if (axis === 'urgency') {
        if (e.priority === 'conflict') return 'u_critical';
        if (e.priority === 'urgent' || e.priority === 'high') return 'u_high';
        if (e.priority === 'medium') return 'u_medium';
        return 'u_low';
      }
      return e.lane;
    };

    const buckets = new Map();
    for (const e of entries) {
      const k = keyFn(e);
      const list = buckets.get(k) || [];
      list.push(e);
      buckets.set(k, list);
    }

    const clusters = [];
    for (const def of defs) {
      const list = buckets.get(def.key);
      if (!list || list.length === 0) continue;
      const sorted = sortEntriesByPriority(list);
      clusters.push({
        key: def.key,
        label: def.label,
        icon: def.icon,
        axis,
        hasConflict: sorted.some((e) => e.isConflict),
        minUrgency: sorted[0] ? sorted[0].urgencyRank : 4,
        itemCount: sorted.length,
        entries: sorted,
        units: bundleGroupEntries(def.key, sorted),
      });
    }
    return clusters;
  }

  function resolveAutoExpandedKeys(clusters) {
    const auto = new Set();
    const conflictCluster = clusters.find((c) => c.hasConflict || c.key === 'conflicts' || c.key === 'u_critical');
    if (conflictCluster) auto.add(conflictCluster.key);
    for (const c of clusters) {
      if (auto.size >= DEFAULT_MAX_AUTO_EXPAND) break;
      auto.add(c.key);
    }
    return auto;
  }

  function resolveTrustedCollections(collectionsMap, baseInputs) {
    const reg = typeof window !== 'undefined' && window.__TK_TYPE_REGISTRY__;
    const regCols =
      reg && typeof reg.listTypes === 'function'
        ? reg
            .listTypes({ trusted: true })
            .map((d) => d.id)
            .filter(Boolean)
        : [];
    const ordered = [];
    const seen = new Set();
    const push = (c) => {
      if (c && !seen.has(c)) {
        seen.add(c);
        ordered.push(c);
      }
    };
    for (const c of ['items', 'files', 'relations', 'sources', ...DEFAULT_TRUSTED_COLS, ...regCols]) push(c);
    if (collectionsMap && typeof collectionsMap === 'object') {
      for (const c of Object.keys(collectionsMap)) push(c);
    }
    const resolved = {};
    for (const col of ordered) {
      const fromMap = collectionsMap && Array.isArray(collectionsMap[col]) ? collectionsMap[col] : null;
      const fromBase = Array.isArray(baseInputs[col]) ? baseInputs[col] : null;
      const list = fromMap || fromBase || [];
      if (list.length > 0) resolved[col] = list;
    }
    return { ordered, resolved };
  }

  /** What is cited on a note shows with it while the note waits. After that, only what the user has not seen shows. */
  function indexParentsAndCitations(resolved, nowMs) {
    const parents = new Map();
    const ownNotes = new Set();
    const names = new Map();
    const isWaiting = (col, rec) =>
      isNeedsCheck(rec) &&
      !(col === 'items' && rec.is_own_note) &&
      !isReviewDismissed(rec) &&
      !parseSnoozeState(rec, nowMs).isSnoozed;
    for (const [col, list] of Object.entries(resolved)) {
      if (col === 'relations') continue;
      for (const rec of list) {
        if (!rec || !rec.id) continue;
        parents.set(`${col}/${rec.id}`, isWaiting(col, rec));
        if (col === 'items' && rec.is_own_note) ownNotes.add(`${col}/${rec.id}`);
        names.set(`${col}/${rec.id}`, clampTitleText(titleFor(col, rec), 44));
      }
    }
    /** A citation by the names of its two ends. When one of them is not here, it keeps the title that any link has. */
    const citationTitle = (rel) => {
      const [note, source] = [names.get(String(rel.from || '')), names.get(String(rel.to || ''))];
      return isCitationEdge(rel) && note && source ? say('citedOn', { note, source }) : null;
    };
    const foldedEdgesByParent = {};
    const foldedSourceIds = new Set();
    const foldedEdgeIds = new Set();
    let foldedEdgeCount = 0;

    for (const rel of resolved.relations || []) {
      if (!isCitationEdge(rel)) continue;
      const fromKey = String(rel.from || '');
      const toKey = String(rel.to || '');
      // The user's own note never waited, so nothing cited on it was counted when they decided about it.
      const isCounted = ['decided', 'changed'].includes(rel.seen_by_user);
      const seen = ownNotes.has(fromKey) && isCounted ? null : rel.seen_by_user;
      if (!parents.has(fromKey) || !(parents.get(fromKey) || seen)) continue;
      foldedEdgeIds.add(rel.id);
      foldedEdgeCount += 1;
      if (!foldedEdgesByParent[fromKey]) foldedEdgesByParent[fromKey] = [];
      foldedEdgesByParent[fromKey].push(rel);
      // A source that the user only linked to, or that an assistant changed since, can be one that they never looked at.
      const isSeen =
        parents.get(fromKey) || seen === 'decided' || seen === 'own' || (seen === 'linked' && !ownNotes.has(fromKey));
      if (isSeen && toKey.startsWith('sources/')) foldedSourceIds.add(toKey.slice('sources/'.length));
    }
    return { foldedEdgesByParent, foldedSourceIds, foldedEdgeIds, foldedEdgeCount, citationTitle };
  }

  function computeInboxSummary(opts = {}) {
    const {
      feeds = [],
      items = [],
      files = [],
      relations = [],
      sources = [],
      comments = [],
      collections = null,
      groupBy = 'default',
      semanticFindings = null,
      nowMs = Date.now(),
    } = opts;
    const handledSignals = feeds.filter((f) => !isSignalOpen(f));
    const handledComments = comments.filter((c) => !isCommentOpen(c));
    const rawOpenSignals = feeds.filter(isSignalOpen);
    const rawOpenComments = comments.filter(isCommentOpen);

    const { ordered, resolved } = resolveTrustedCollections(collections, { items, files, relations, sources });
    const cited = indexParentsAndCitations(resolved, nowMs);
    const { foldedEdgesByParent, foldedSourceIds, foldedEdgeIds, foldedEdgeCount } = cited;
    const scoringContext = buildScoringContext(opts, resolved);
    const activeScorer = resolveScorer(opts);
    const makeEntry = (itemType, collection, rec, foldedCitations = 0) =>
      makeNormalizedEntry({
        itemType,
        collection,
        rec,
        foldedCitations,
        nowMs,
        scoringContext,
        semanticFindings,
        scorer: activeScorer,
      });

    const openSignals = [];
    const openComments = [];
    const needsCheck = [];
    const handledNeedsCheck = [];
    const snoozedItems = [];
    const perCollectionCounts = {};
    const activeEntries = [];

    for (const f of rawOpenSignals) {
      const entry = makeEntry('signal', 'feeds', f);
      if (entry.isSnoozed) snoozedItems.push(entry);
      else {
        openSignals.push(f);
        activeEntries.push(entry);
      }
    }

    for (const col of ordered) {
      const list = resolved[col];
      if (!list) continue;
      for (const rec of list) {
        if (!rec || !isNeedsCheck(rec)) continue;
        // The user had written the links of a loaded folder already (#3589), and drew what they drew.
        if (col === 'relations' && (foldedEdgeIds.has(rec.id) || rec.is_loaded || rec.is_own_drawing)) continue;
        if (col === 'items' && rec.is_own_note) continue;
        if (col === 'sources' && foldedSourceIds.has(rec.id)) continue;
        const parentKey = `${col}/${rec.id}`;
        const foldedCitations = foldedEdgesByParent[parentKey] ? foldedEdgesByParent[parentKey].length : 0;
        const entry = makeEntry('needs_check', col, rec, foldedCitations);
        if (col === 'relations') entry.title = cited.citationTitle(rec) ?? entry.title;
        if (isReviewDismissed(rec)) {
          handledNeedsCheck.push(entry);
        } else if (entry.isSnoozed) {
          snoozedItems.push(entry);
        } else {
          needsCheck.push(entry);
          activeEntries.push(entry);
          perCollectionCounts[col] = (perCollectionCounts[col] || 0) + 1;
        }
      }
    }

    for (const c of rawOpenComments) {
      const entry = makeEntry('comment', 'comments', c);
      if (entry.isSnoozed) snoozedItems.push(entry);
      else {
        openComments.push(c);
        activeEntries.push(entry);
      }
    }

    const workingConflictAlerts = [];
    const scorer = activeScorer;
    if (scorer && typeof scorer.collectWorkingConflictAlerts === 'function') {
      const alerts = scorer.collectWorkingConflictAlerts({
        collections: resolved,
        ordered,
        context: scoringContext,
        nowMs,
      });
      for (const alert of alerts) {
        const entry = makeEntry('working_conflict', alert.collection, alert.rec);
        if (isReviewDismissed(alert.rec)) {
          handledNeedsCheck.push(entry);
          continue;
        }
        entry.isConflict = true;
        entry.priority = 'conflict';
        entry.lane = 'conflicts';
        entry.urgencyRank = 0;
        entry.conflicts = alert.conflicts;
        entry.sourceTag = say('conflictAlert', { origin: alert.origin });
        entry.alertKind = 'conflict_alert';
        entry.workingOrigin = alert.origin;
        if (entry.isSnoozed) snoozedItems.push(entry);
        else {
          workingConflictAlerts.push(entry);
          activeEntries.push(entry);
        }
      }
    }

    const disagreements =
      scorer?.collectDisagreements?.({
        found: activeEntries.map(({ collection, rec, conflicts }) => ({ collection, rec, conflicts })),
        context: scoringContext || {},
      }) ?? [];
    // What is in the queue already is not counted twice, and neither is a pair that marks both of its sides.
    const inQueue = new Set(activeEntries.map(({ collection, rec }) => `${collection}/${rec.id}`));
    const pairs = disagreements.flatMap(({ ref, by }) =>
      by.filter((one) => !inQueue.has(one.ref)).map((one) => [ref, one.ref].sort().join(' ')),
    );

    snoozedItems.sort((a, b) => (a.snoozedUntilMs || 0) - (b.snoozedUntilMs || 0));
    const clusters = buildClusters(activeEntries, groupBy);
    const actionableClusterCount = clusters.reduce((sum, c) => sum + c.units.length, 0);
    const handledCount = handledSignals.length + handledComments.length + handledNeedsCheck.length;

    return {
      openSignals,
      needsCheck,
      openComments,
      workingConflictAlerts,
      disagreements,
      toLookAt: actionableClusterCount + new Set(pairs).size,
      totalOpen: openSignals.length + needsCheck.length + openComments.length + workingConflictAlerts.length,
      foldedEdgeCount,
      foldedEdgesByParent,
      handledCount,
      handledSignals,
      handledComments,
      handledNeedsCheck,
      perCollectionCounts,
      clusters,
      snoozedCount: snoozedItems.length,
      snoozedItems,
      actionableClusterCount,
    };
  }

  function renderSnoozeControl(entry, { onSnoozeReviewItem, onUndoAction, nowMs }) {
    if (!onSnoozeReviewItem) return null;
    const menu = mk('details', 'mm-rv-snooze-menu');
    menu.open = false;
    const sum = mk('summary', 'mm-icon-btn mm-rv-snooze-trigger', say('snooze'));
    setAttr(sum, 'aria-label', say('snooze2'));
    sum.onclick = (ev) => ev.stopPropagation();
    menu.appendChild(sum);
    const list = mk('div', 'mm-rv-snooze-options');
    for (const preset of SNOOZE_PRESETS) {
      const b = mk('button', 'mm-icon-btn mm-rv-snooze-opt', preset.label);
      b.type = 'button';
      b.onclick = (ev) => {
        ev.stopPropagation();
        menu.open = false;
        const snap = [{ collection: entry.collection, rec: entry.rec }];
        pushUndoToast({
          label: say('snoozed', { title: clampTitleText(entry.title, 44), label: preset.label }),
          snapshots: snap,
          onUndoAction,
          nowMs,
        });
        onSnoozeReviewItem(entry.collection, entry.rec, computeSnoozePatch(entry.rec, preset.id, nowMs));
      };
      list.appendChild(b);
    }
    menu.appendChild(list);
    return menu;
  }

  function renderWhyItMattersLine(entry, contextState, onOpenRecord, noteContext = null) {
    const nc = noteContext || (typeof window !== 'undefined' ? window.__TK_NOTE_CONTEXT__ : null);
    let anchors = [];
    if (nc && typeof nc.computeNoteContext === 'function') {
      const ctx = nc.computeNoteContext(entry.collection, entry.rec, contextState);
      const rawAnchors = Array.isArray(ctx && ctx.biggerPicture) ? ctx.biggerPicture : [];
      anchors = rawAnchors.filter((a) => a && !a.isTopic).concat(rawAnchors.filter((a) => a && a.isTopic));
    }
    const assets = getMatchedAssetLabels(entry.rec);
    if (anchors.length === 0 && assets.length === 0) {
      return mk('div', 'mm-rv-why-line is-unlinked', say('unlinkedNoGoal'));
    }
    const line = mk('div', 'mm-rv-why-line');
    line.appendChild(mk('span', 'mm-rv-why-label', say('whyMatters')));
    const primary = anchors[0] || null;
    if (primary) {
      const text = `${primary.roleLabel}: ${primary.title}`;
      if (primary.rec && onOpenRecord) {
        const btn = mk('button', 'mm-rv-why-anchor is-link', text);
        btn.type = 'button';
        btn.onclick = (ev) => {
          ev.stopPropagation();
          onOpenRecord(primary.collection, primary.rec);
        };
        line.appendChild(btn);
      } else {
        line.appendChild(mk('span', 'mm-rv-why-anchor', text));
      }
    }
    if (assets.length > 0) {
      const assetText = primary
        ? ` · ${say('asset', { names: assets.slice(0, 2).join(', ') })}`
        : say('asset', { names: assets.slice(0, 2).join(', ') });
      line.appendChild(mk('span', 'mm-rv-why-assets', assetText));
    }
    return line;
  }

  function renderConflictRow(cf, contextState, onOpenRecord) {
    const line = mk('div', 'mm-rv-conflict-line');
    line.appendChild(mk('span', 'mm-rv-conflict-text', `⚠ ${cf.line}`));
    const target = cf.existingRef ? resolveConflictTarget(cf.existingRef, contextState) : null;
    if (target && onOpenRecord) {
      const navBtn = mk('button', 'mm-rv-conflict-link', say('openClash'));
      navBtn.type = 'button';
      navBtn.title = say('open', { collection: target.collection, id: target.rec.id });
      setAttr(navBtn, 'aria-label', say('openConflictingRecord', { label: target.label }));
      navBtn.onclick = (ev) => {
        ev.stopPropagation();
        onOpenRecord(target.collection, target.rec);
      };
      line.appendChild(navBtn);
    }
    return line;
  }

  function renderConflictBanner(entry, contextState, onOpenRecord) {
    const conflicts = Array.isArray(entry.conflicts) ? entry.conflicts : [];
    if (conflicts.length === 0 && !entry.isConflict) return null;
    const wrap = mk('div', 'mm-rv-conflict-lines');
    setAttr(wrap, 'role', 'note');
    if (conflicts.length === 0) {
      wrap.appendChild(mk('div', 'mm-rv-conflict-line', say('markedConflictReview')));
      return wrap;
    }
    const row = renderConflictRow(conflicts[0], contextState, onOpenRecord);
    if (conflicts.length > 1) {
      const more = mk('span', 'mm-rv-conflict-more', say('more', { count: conflicts.length - 1 }));
      more.title = conflicts
        .slice(1)
        .map((c) => c.line)
        .join(' | ');
      row.appendChild(more);
    }
    wrap.appendChild(row);
    return wrap;
  }

  function renderConfidenceChip(entry) {
    if (!entry.scoring || typeof entry.confidence !== 'number') return null;
    const tone = entry.confidenceBand === 'High' ? 'ok' : entry.confidenceBand === 'Medium' ? 'warn' : 'risk';
    const factors = Array.isArray(entry.scoring.factors) ? entry.scoring.factors : [];
    const details = mk('details', 'mm-rv-conf-details');
    details.open = false;
    const sum = mk(
      'summary',
      `mm-badge ${tone} mm-rv-score-badge`,
      `${say(BAND_WORDS[entry.confidenceBand])} ${entry.confidence}`,
    );
    sum.title = factors.map((f) => `${f.label} (${f.delta >= 0 ? '+' : ''}${f.delta}): ${f.explanation}`).join(' · ');
    setAttr(
      sum,
      'aria-label',
      say('confidenceClickBreakdown', { band: say(BAND_WORDS[entry.confidenceBand]), score: entry.confidence }),
    );
    sum.onclick = (ev) => ev.stopPropagation();
    details.appendChild(sum);
    if (factors.length > 0) {
      const panel = mk('div', 'mm-rv-conf-breakdown');
      for (const f of factors) {
        const fRow = mk('div', 'mm-rv-conf-factor');
        const head = mk('div', 'mm-rv-conf-factor-head');
        head.appendChild(mk('span', 'mm-rv-conf-factor-label', f.label));
        const signed = f.delta >= 0 ? `+${f.delta}` : String(f.delta);
        head.appendChild(
          mk('span', `mm-rv-conf-factor-delta ${f.delta > 0 ? 'is-pos' : f.delta < 0 ? 'is-neg' : ''}`, signed),
        );
        fRow.appendChild(head);
        if (f.explanation) fRow.appendChild(mk('div', 'mm-rv-conf-factor-exp', f.explanation));
        panel.appendChild(fRow);
      }
      details.appendChild(panel);
    }
    return details;
  }

  function renderChipRow(entry, handlers, similar) {
    const { badgeTone, nowMs } = handlers;
    const row = mk('div', 'mm-rv-chip-row');

    const confChip = renderConfidenceChip(entry);
    if (confChip) row.appendChild(confChip);

    const trust = normaliseTrustBadge(entry, badgeTone, nowMs);
    row.appendChild(mk('span', `mm-badge ${trust.tone} mm-rv-trust-chip`, trust.label));
    if (trust.expiry) {
      const expEl = mk('span', `mm-badge ${trust.expiry.expired ? 'risk' : ''} mm-rv-expiry-chip`, trust.expiry.label);
      expEl.title = trust.expiry.title;
      row.appendChild(expEl);
    }

    const age = formatRelativeAge(entry.updatedMs, nowMs);
    const sourceLabel = age ? `${shownSource(entry.sourceTag)} · ${age}` : shownSource(entry.sourceTag);
    row.appendChild(mk('span', 'mm-badge brand mm-rv-source-chip', sourceLabel));

    if (entry.foldedCitations > 0) {
      row.appendChild(mk('span', 'mm-badge mm-rv-refs-chip', say('refs', { count: entry.foldedCitations })));
    }

    if (similar.count > 0) {
      row.appendChild(mk('span', 'mm-badge brand mm-rv-similar-chip', say('similar', { count: similar.count })));
    }
    return row;
  }

  function renderPreviewPanel(entry, { contextState, onOpenRecord, badgeTone, noteContext = null }) {
    const details = mk('details', 'mm-rv-preview');
    details.open = false;
    const sum = mk('summary', 'mm-rv-preview-toggle', say('preview'));
    sum.onclick = (ev) => ev.stopPropagation();
    details.appendChild(sum);

    const body = mk('div', 'mm-rv-preview-body');
    if (entry.detail) appendDetailText(body, entry.detail);
    else body.appendChild(mk('p', 'mm-sub mm-rv-preview-empty', say('noAdditionalDetail')));

    if (Array.isArray(entry.conflicts) && entry.conflicts.length > 1) {
      const allCf = mk('div', 'mm-rv-preview-conflicts');
      for (const cf of entry.conflicts) {
        allCf.appendChild(renderConflictRow(cf, contextState, onOpenRecord));
      }
      body.appendChild(allCf);
    }

    const nc = noteContext || (typeof window !== 'undefined' ? window.__TK_NOTE_CONTEXT__ : null);
    if (nc && typeof nc.renderNoteContextCard === 'function') {
      const ctxCard = nc.renderNoteContextCard({
        collection: entry.collection,
        rec: entry.rec,
        state: contextState,
        onNavigate: onOpenRecord,
        badgeTone,
      });
      if (ctxCard) body.appendChild(ctxCard);
    }

    details.appendChild(body);
    return details;
  }

  function makeActionBtn(label, onClick, opts = {}) {
    const cls = opts.cls ? `mm-icon-btn ${opts.cls}` : 'mm-icon-btn';
    const btn = mk('button', cls, label);
    btn.type = 'button';
    if (opts.title) btn.title = opts.title;
    if (opts.ariaLabel) setAttr(btn, 'aria-label', opts.ariaLabel);
    btn.onclick = (ev) => {
      ev.stopPropagation();
      onClick();
    };
    return btn;
  }

  function runSingleAccept(entry, handlers) {
    if (!entry || !handlers) return false;
    if (entry.itemType === 'needs_check' && handlers.onAcceptNeedsCheck) {
      pushUndoToast({
        label: say('acceptedMyLink', { title: clampTitleText(entry.title, 44) }),
        snapshots: [{ collection: entry.collection, rec: entry.rec }],
        onUndoAction: handlers.onUndoAction,
        nowMs: handlers.nowMs,
      });
      handlers.onAcceptNeedsCheck(entry.collection, entry.rec);
      return true;
    }
    return false;
  }

  function runSingleWorking(entry, handlers) {
    if (!entry || !handlers) return false;
    if (entry.itemType === 'needs_check' && handlers.onMarkWorkingNeedsCheck) {
      pushUndoToast({
        label: say('markedWorkingD', { title: clampTitleText(entry.title, 44) }),
        snapshots: [{ collection: entry.collection, rec: entry.rec }],
        onUndoAction: handlers.onUndoAction,
        nowMs: handlers.nowMs,
      });
      handlers.onMarkWorkingNeedsCheck(entry.collection, entry.rec);
      return true;
    }
    return false;
  }

  function runSingleDismiss(entry, handlers) {
    if (!entry || !handlers) return false;
    const snap = [{ collection: entry.collection, rec: entry.rec }];
    if (entry.itemType === 'signal' && handlers.onDismissSignal) {
      pushUndoToast({
        label: say('dismissedReversible', { title: clampTitleText(entry.title, 44) }),
        snapshots: snap,
        onUndoAction: handlers.onUndoAction,
        nowMs: handlers.nowMs,
      });
      handlers.onDismissSignal(entry.rec);
      return true;
    }
    if ((entry.itemType === 'needs_check' || entry.itemType === 'working_conflict') && handlers.onDismissNeedsCheck) {
      pushUndoToast({
        label: say('dismissedReversible', { title: clampTitleText(entry.title, 44) }),
        snapshots: snap,
        onUndoAction: handlers.onUndoAction,
        nowMs: handlers.nowMs,
      });
      handlers.onDismissNeedsCheck(entry.collection, entry.rec);
      return true;
    }
    if (entry.itemType === 'comment') {
      const fn = handlers.onDismissComment || handlers.onResolveComment;
      if (fn) {
        pushUndoToast({
          label: say('resolvedReversible', { title: clampTitleText(entry.title, 44) }),
          snapshots: snap,
          onUndoAction: handlers.onUndoAction,
          nowMs: handlers.nowMs,
        });
        fn(entry.rec);
        return true;
      }
    }
    return false;
  }

  function runSingleSnooze(entry, presetId, handlers) {
    if (!entry || !handlers || !handlers.onSnoozeReviewItem) return false;
    const patch = computeSnoozePatch(entry.rec, presetId, handlers.nowMs);
    pushUndoToast({
      label: say('snoozed', { title: clampTitleText(entry.title, 44), label: patch.label }),
      snapshots: [{ collection: entry.collection, rec: entry.rec }],
      onUndoAction: handlers.onUndoAction,
      nowMs: handlers.nowMs,
    });
    handlers.onSnoozeReviewItem(entry.collection, entry.rec, patch);
    return true;
  }

  function buildEntryActions(entry, handlers, similar = { count: 0, matches: [] }) {
    const {
      onPromoteSignal,
      onDismissSignal,
      onAcceptNeedsCheck,
      onMarkWorkingNeedsCheck,
      onRequestOfficialConfirm,
      onDismissNeedsCheck,
      onResolveComment,
      onSnoozeReviewItem,
      onGroupReviewItem,
      onUndoAction,
      nowMs,
    } = handlers;
    const actions = mk('div', 'mm-icon-group mm-rv-card-actions');
    if (entry.itemType === 'signal') {
      if (onPromoteSignal) actions.appendChild(makeActionBtn(say('promoteNote'), () => onPromoteSignal(entry.rec)));
      if (onDismissSignal) actions.appendChild(makeActionBtn(say('dismiss'), () => runSingleDismiss(entry, handlers)));
    } else if (entry.itemType === 'needs_check') {
      if (onAcceptNeedsCheck) {
        actions.appendChild(
          makeActionBtn(say('acceptMyLink'), () => runSingleAccept(entry, handlers), {
            title: say('acceptMyLink2'),
            ariaLabel: say('acceptMyLink3'),
          }),
        );
      }
      if (onMarkWorkingNeedsCheck) {
        actions.appendChild(
          makeActionBtn(say('markWorkingD'), () => runSingleWorking(entry, handlers), {
            title: say('trustWorkingTrusted'),
            ariaLabel: say('workingD'),
          }),
        );
      }
      if (onRequestOfficialConfirm) {
        actions.appendChild(
          makeActionBtn(say('officialStar'), () => onRequestOfficialConfirm(entry.collection, entry.rec), {
            cls: 'mm-rv-official-btn',
            title: say('queueLocalHost'),
            ariaLabel: say('officialRequiresLocal'),
          }),
        );
      }
      if (onDismissNeedsCheck) {
        actions.appendChild(
          makeActionBtn(say('dismiss2'), () => runSingleDismiss(entry, handlers), {
            title: say('dismissReversibleHandled'),
          }),
        );
      }
    } else if (onResolveComment) {
      actions.appendChild(makeActionBtn(say('markResolved'), () => runSingleDismiss(entry, handlers)));
    }
    const snoozeEl = renderSnoozeControl(entry, { onSnoozeReviewItem, onUndoAction, nowMs });
    if (snoozeEl) actions.appendChild(snoozeEl);
    if (similar.count > 0 && onGroupReviewItem) {
      actions.appendChild(
        makeActionBtn(
          say('group'),
          () => {
            pushUndoToast({
              label: say('groupedSimilar', { title: clampTitleText(entry.title, 44), count: similar.count }),
              snapshots: [{ collection: entry.collection, rec: entry.rec }],
              onUndoAction,
              nowMs,
            });
            onGroupReviewItem(entry.collection, entry.rec, similar.matches);
          },
          {
            cls: 'mm-rv-group-btn',
            title: say('groupSimilar', { count: similar.count }),
          },
        ),
      );
    }
    return actions;
  }

  function renderEntryCard(entry, handlers) {
    const { badgeTone, contextState, onOpenRecord, noteContext } = handlers;
    const isSelected = inboxState.selectedKeys.has(entry.key);
    const isFocused = inboxState.focusedKey === entry.key;
    // Preserve exact base className when unselected/unfocused for existing snapshot checks.
    const clsParts = ['tk-pub-card mm-rv-card'];
    if (isSelected) clsParts.push('is-selected');
    if (isFocused) clsParts.push('is-focused');
    const row = mk('div', clsParts.join(' '));
    row.style.marginBottom = '8px';
    setAttr(row, 'data-rv-key', entry.key);
    if (isFocused) setAttr(row, 'aria-current', 'true');

    // 1. Header line: selection checkbox + verb-first action tag + urgency tone badge (+ repeat-snooze nudge)
    const head = mk('div', 'mm-rv-card-head');
    const cbWrap = mk('label', 'mm-rv-select-wrap');
    cbWrap.onclick = (ev) => ev.stopPropagation();
    const cb = mk('input', 'mm-rv-select-cb');
    cb.type = 'checkbox';
    cb.checked = isSelected;
    setAttr(cb, 'data-rv-key', entry.key);
    setAttr(cb, 'aria-label', say('select', { title: clampTitleText(entry.title, 60) }));
    const toggleSel = (ev) => {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const nextChecked =
        ev && ev.target && typeof ev.target.checked === 'boolean'
          ? ev.target.checked
          : !inboxState.selectedKeys.has(entry.key);
      if (nextChecked) inboxState.selectedKeys.add(entry.key);
      else inboxState.selectedKeys.delete(entry.key);
      cb.checked = nextChecked;
      inboxState.focusedKey = entry.key;
      rerender();
    };
    cb.onclick = (ev) => {
      ev.stopPropagation();
    };
    cb.onchange = toggleSel;
    cbWrap.appendChild(cb);
    head.appendChild(cbWrap);

    const actionTag = resolveActionTag(entry);
    head.appendChild(mk('span', `mm-badge ${actionTag.tone} mm-rv-action-tag`, actionTag.verb));
    const urgency = resolveUrgencyBadge(entry);
    const urgencyCls = urgency.tone ? `mm-badge ${urgency.tone} mm-rv-urgency-badge` : 'mm-badge mm-rv-urgency-badge';
    head.appendChild(mk('span', urgencyCls, urgency.label));
    if (entry.snoozeCount >= SNOOZE_NUDGE_THRESHOLD) {
      head.appendChild(mk('span', 'mm-badge warn mm-rv-nudge', say('snoozedDecide', { count: entry.snoozeCount })));
    }
    row.appendChild(head);

    // 2. Clamped 2-line title (<= 90 chars)
    const titlePrefix =
      entry.itemType === 'signal'
        ? '📡 '
        : entry.itemType === 'comment'
          ? (NOTE_ICON[entry.rec.kind] || 'ℹ') + ' '
          : '';
    const fullTitle = titlePrefix + entry.title;
    const clampedTitle = clampTitleText(fullTitle, TITLE_MAX_CHARS);
    const titleWrap = mk('div', 'mm-rv-card-title');
    const titleEl = mk('strong', 'mm-rv-title-text', clampedTitle);
    if (clampedTitle !== fullTitle.replace(/\s+/g, ' ').trim()) titleEl.title = entry.title;
    titleWrap.appendChild(titleEl);
    row.appendChild(titleWrap);

    // 3. 1-line "Why it matters" anchor
    row.appendChild(renderWhyItMattersLine(entry, contextState, onOpenRecord, noteContext));

    // 4. Optional 1-line conflict banner
    const conflictBanner = renderConflictBanner(entry, contextState, onOpenRecord);
    if (conflictBanner) row.appendChild(conflictBanner);

    // 5. Compact chip row
    const similar = getSimilarMatches(entry);
    row.appendChild(renderChipRow(entry, handlers, similar));

    // 6. Collapsed-by-default expandable Preview (safe Markdown + Note Context)
    row.appendChild(renderPreviewPanel(entry, { contextState, onOpenRecord, badgeTone, noteContext }));

    // 7. 1-click actions bar
    const actions = buildEntryActions(entry, handlers, similar);
    if (actions.children.length > 0) row.appendChild(actions);

    row.onclick = (ev) => {
      if (isInteractiveClick(ev)) return;
      inboxState.focusedKey = entry.key;
      if (onOpenRecord) onOpenRecord(entry.collection, entry.rec);
    };
    return row;
  }

  function renderBundleCard(bundle, handlers, pageStep, visibleOut) {
    const details = mk('details', 'tk-pub-card mm-rv-bundle');
    const isOpen = inboxState.expandedBundles.has(bundle.key);
    details.open = isOpen;
    const summary = mk('summary', 'mm-rv-bundle-summary');
    summary.appendChild(
      mk('strong', '', say('bundle', { source: shownSource(bundle.sourceTag), count: bundle.count })),
    );
    const badges = mk('div', 'mm-icon-group');
    badges.appendChild(mk('span', 'mm-badge brand', say('routineItems', { count: bundle.count })));
    badges.appendChild(mk('span', 'mm-badge', choiceName(bundle.priority)));
    if (bundle.hasNudge) badges.appendChild(mk('span', 'mm-badge warn mm-rv-nudge', say('repeatSnooze')));
    summary.appendChild(badges);
    summary.onclick = () => {
      if (inboxState.expandedBundles.has(bundle.key)) inboxState.expandedBundles.delete(bundle.key);
      else inboxState.expandedBundles.add(bundle.key);
    };
    details.appendChild(summary);

    const body = mk('div', 'mm-rv-bundle-body');
    const vis = inboxState.groupVisibleCounts[bundle.key] || pageStep;
    const shown = bundle.entries.slice(0, vis);
    for (const entry of shown) {
      if (isOpen && visibleOut) visibleOut.push(entry);
      body.appendChild(renderEntryCard(entry, handlers));
    }
    const remaining = bundle.entries.length - shown.length;
    if (remaining > 0) {
      const step = Math.min(pageStep, remaining);
      const moreBtn = mk('button', 'mm-icon-btn mm-rv-more-btn', say('showNext', { step, remaining }));
      moreBtn.type = 'button';
      moreBtn.onclick = (ev) => {
        ev.stopPropagation();
        inboxState.groupVisibleCounts[bundle.key] = vis + pageStep;
        inboxState.expandedBundles.add(bundle.key);
        rerender();
      };
      body.appendChild(moreBtn);
    }
    details.appendChild(body);
    return details;
  }

  function renderClusterGroup(cluster, isExpanded, handlers, pageStep, visibleOut) {
    const details = mk('details', 'tk-pub-card mm-rv-group');
    details.open = isExpanded;
    const sum = mk('summary', 'mm-rv-group-summary');
    const left = mk('span', 'mm-rv-group-title', `${cluster.icon} ${cluster.label} (${cluster.itemCount})`);
    sum.appendChild(left);
    const meta = mk('span', 'mm-icon-group');
    if (cluster.units.length !== cluster.itemCount) {
      meta.appendChild(mk('span', 'mm-badge brand', say('cards', { count: cluster.units.length })));
    }
    if (cluster.hasConflict) meta.appendChild(mk('span', 'mm-badge risk', say('needsCheck')));
    sum.appendChild(meta);
    sum.onclick = () => {
      if (isExpanded) {
        inboxState.expandedGroups.delete(cluster.key);
        inboxState.collapsedGroups.add(cluster.key);
      } else {
        inboxState.collapsedGroups.delete(cluster.key);
        inboxState.expandedGroups.add(cluster.key);
      }
    };
    details.appendChild(sum);

    const body = mk('div', 'mm-rv-group-body');
    const visibleLimit = inboxState.groupVisibleCounts[cluster.key] || pageStep;
    const shownUnits = cluster.units.slice(0, visibleLimit);
    for (const unit of shownUnits) {
      if (unit.kind === 'bundle') body.appendChild(renderBundleCard(unit, handlers, pageStep, visibleOut));
      else {
        if (isExpanded && visibleOut) visibleOut.push(unit.entry);
        body.appendChild(renderEntryCard(unit.entry, handlers));
      }
    }
    const remaining = cluster.units.length - shownUnits.length;
    if (remaining > 0) {
      const nextStep = Math.min(pageStep, remaining);
      const moreBtn = mk('button', 'mm-icon-btn mm-rv-more-btn', say('showNext', { step: nextStep, remaining }));
      moreBtn.type = 'button';
      moreBtn.onclick = (ev) => {
        ev.stopPropagation();
        inboxState.groupVisibleCounts[cluster.key] = visibleLimit + pageStep;
        inboxState.collapsedGroups.delete(cluster.key);
        inboxState.expandedGroups.add(cluster.key);
        rerender();
      };
      body.appendChild(moreBtn);
    }
    details.appendChild(body);
    return details;
  }

  function renderFocusDeck(summary, handlers, visibleOut) {
    const allActive = sortEntriesByPriority(summary.clusters.flatMap((c) => c.entries));
    const top = allActive.slice(0, FOCUS_DECK_SIZE);
    const backlog = allActive.slice(FOCUS_DECK_SIZE);

    const wrap = mk('div', 'mm-rv-focus-deck');
    wrap.appendChild(mk('p', 'mm-sub', say('focusDeckNext')));
    for (const entry of top) {
      if (visibleOut) visibleOut.push(entry);
      wrap.appendChild(renderEntryCard(entry, handlers));
    }

    if (backlog.length > 0) {
      const details = mk('details', 'tk-pub-card mm-rv-backlog');
      details.open = false;
      const laneCounts = {};
      for (const e of backlog) laneCounts[e.lane] = (laneCounts[e.lane] || 0) + 1;
      const parts = DEFAULT_LANES.filter((l) => laneCounts[l.key] > 0).map((l) => `${laneCounts[l.key]} ${l.label}`);
      const label =
        say('backlogMoreWaiting', { count: backlog.length }) + (parts.length ? ' — ' + parts.join(' · ') : '');
      details.appendChild(mk('summary', 'mm-sub', label));
      const inner = mk('div', 'mm-rv-backlog-body');
      const switchBtn = mk('button', 'mm-icon-btn', say('openClusteredQueue'));
      switchBtn.type = 'button';
      switchBtn.onclick = () => {
        inboxState.mode = 'clustered';
        rerender();
      };
      inner.appendChild(switchBtn);
      details.appendChild(inner);
      wrap.appendChild(details);
    }
    return wrap;
  }

  function renderSnoozedSection(summary, { onSnoozeReviewItem, onOpenRecord, nowMs }) {
    if (!summary.snoozedCount) return null;
    const details = mk('details', 'tk-pub-card mm-rv-snoozed');
    details.open = inboxState.snoozedOpen;
    const sum = mk('summary', 'mm-sub', say('snoozedQuietUntil', { count: summary.snoozedCount }));
    sum.onclick = () => {
      inboxState.snoozedOpen = !inboxState.snoozedOpen;
    };
    details.appendChild(sum);

    const wrap = mk('div', 'mm-rv-snoozed-body');
    for (const entry of summary.snoozedItems) {
      const row = mk('div', 'tk-pub-card');
      row.style.marginBottom = '6px';
      const rh = mk('div', 'tk-pub-block-head');
      rh.appendChild(mk('strong', '', entry.title));
      const badges = mk('div', 'mm-icon-group');
      badges.appendChild(mk('span', 'mm-badge brand', shownSource(entry.sourceTag)));
      if (entry.snoozedUntil) {
        badges.appendChild(mk('span', 'mm-badge', say('untilDate', { date: String(entry.snoozedUntil).slice(0, 10) })));
      }
      if (entry.snoozeCount >= SNOOZE_NUDGE_THRESHOLD) {
        badges.appendChild(mk('span', 'mm-badge warn mm-rv-nudge', say('snoozedDecide', { count: entry.snoozeCount })));
      }
      rh.appendChild(badges);
      row.appendChild(rh);
      if (onSnoozeReviewItem) {
        const ub = mk('button', 'mm-icon-btn', say('unsnooze2'));
        ub.type = 'button';
        ub.style.marginTop = '6px';
        ub.onclick = (ev) => {
          ev.stopPropagation();
          onSnoozeReviewItem(entry.collection, entry.rec, computeSnoozePatch(entry.rec, 'unsnooze', nowMs));
        };
        row.appendChild(ub);
      }
      row.onclick = (ev) => {
        if (isInteractiveClick(ev)) return;
        if (onOpenRecord) onOpenRecord(entry.collection, entry.rec);
      };
      wrap.appendChild(row);
    }
    details.appendChild(wrap);
    return details;
  }

  function renderHandledSection(summary, { badgeTone, onRestoreNeedsCheck, onOpenRecord }) {
    if (summary.handledCount === 0) return null;
    const details = mk('details', 'tk-pub-card mm-rv-handled');
    details.open = inboxState.handledOpen;
    const sum = mk('summary', 'mm-sub', say('handledResolvedDismissed', { count: summary.handledCount }));
    sum.onclick = () => {
      inboxState.handledOpen = !inboxState.handledOpen;
    };
    details.appendChild(sum);

    const wrap = mk('div', 'mm-rv-handled-body');
    for (const entry of summary.handledNeedsCheck) {
      const row = mk('div', 'tk-pub-card');
      row.style.marginBottom = '6px';
      const rh = mk('div', 'tk-pub-block-head');
      rh.appendChild(mk('strong', '', entry.title));
      const badges = mk('div', 'mm-icon-group');
      badges.appendChild(mk('span', 'mm-badge brand', shownSource(entry.sourceTag)));
      badges.appendChild(mk('span', 'mm-badge', say('dismissedTag')));
      rh.appendChild(badges);
      row.appendChild(rh);
      if (onRestoreNeedsCheck) {
        const rb = mk('button', 'mm-icon-btn', say('restore'));
        rb.type = 'button';
        rb.style.marginTop = '6px';
        rb.onclick = (ev) => {
          ev.stopPropagation();
          onRestoreNeedsCheck(entry.collection, entry.rec);
        };
        row.appendChild(rb);
      }
      row.onclick = () => onOpenRecord && onOpenRecord(entry.collection, entry.rec);
      wrap.appendChild(row);
    }

    for (const f of summary.handledSignals) {
      const row = mk('div', 'tk-pub-card');
      row.style.marginBottom = '6px';
      const rh = mk('div', 'tk-pub-block-head');
      rh.appendChild(mk('strong', '', '📡 ' + String(f.title || f.name || f.id || say('signal'))));
      rh.appendChild(
        mk('span', 'mm-badge ' + badgeTone(f.status || 'dismissed'), choiceName(String(f.status || 'dismissed'))),
      );
      row.appendChild(rh);
      row.onclick = () => onOpenRecord && onOpenRecord('feeds', f);
      wrap.appendChild(row);
    }

    for (const c of summary.handledComments) {
      const row = mk('div', 'tk-pub-card');
      row.style.marginBottom = '6px';
      const rh = mk('div', 'tk-pub-block-head');
      rh.appendChild(mk('strong', '', (NOTE_ICON[c.kind] || 'ℹ') + ' ' + (c.itemId || say('general'))));
      rh.appendChild(mk('span', 'mm-badge ' + badgeTone(c.status || 'resolved'), choiceName(c.status || 'resolved')));
      row.appendChild(rh);
      row.onclick = () => onOpenRecord && onOpenRecord('comments', c);
      wrap.appendChild(row);
    }

    details.appendChild(wrap);
    return details;
  }

  /** What others changed in notes that the user ticked is decided in the note itself, one change at a time (#3457). */
  async function showChanges(card, { readChanges, openChange }) {
    if (!readChanges) return;
    const box = card.appendChild(mk('div', 'mm-rv-changes'));
    box.hidden = true;
    const { changes = [], count = 0 } = await readChanges().catch(() => ({}));
    if (count === 0) return;
    // A warning can come from what the user wrote, so it is not called a change by an assistant.
    const isWarned = changes.some(({ kind }) => kind === 'challenge' || kind === 'recheck' || kind === 'suggestion');
    const b = mk('button', 'mm-icon-btn active', say(isWarned ? 'look' : 'review', { count }));
    b.type = 'button';
    b.onclick = () => openChange(changes[0]);
    box.append(mk('span', 'mm-sub', say(isWarned ? 'warningsToo' : 'assistantsMadeChanges')), b);
    box.hidden = false;
  }

  /** What the user trusts and something disagrees with (#3573). It is only shown: its check and its score stay. */
  function renderDisagreements(card, { disagreements = [] }, onOpenRecord) {
    if (disagreements.length === 0) return;
    const box = mk('section', 'mm-rv-disagreements');
    setAttr(box, 'aria-label', say('somethingDisagreesThese'));
    box.appendChild(mk('h3', '', say('somethingDisagreesThese')));
    box.appendChild(mk('p', 'mm-sub', say('youTrustThem')));
    for (const { collection, rec, by } of disagreements) {
      const row = mk('div', 'mm-rv-disagreement');
      const link = (at, one, text) => {
        const b = mk('button', 'mm-rv-conflict-link', text);
        b.type = 'button';
        b.onclick = () => onOpenRecord && onOpenRecord(at, one);
        return b;
      };
      row.appendChild(link(collection, rec, titleFor(collection, rec)));
      for (const other of by) {
        row.appendChild(mk('span', 'mm-sub', say('and')));
        row.appendChild(link(other.collection, other.rec, other.title));
        if (other.reason) row.appendChild(mk('span', 'mm-sub', `(${other.reason})`));
      }
      box.appendChild(row);
    }
    card.appendChild(box);
  }

  function renderHeaderControls(card, summary, activeMode, activeGroupBy, opts) {
    const head = mk('div', 'mm-section-head');
    const titleWrap = mk('div');
    titleWrap.appendChild(mk('h2', '', say('reviewInbox')));
    const subParts = [
      say('incomingSignalsNeeds'),
      say('actionableClusters', { count: summary.actionableClusterCount }),
    ];
    if (summary.foldedEdgeCount > 0) {
      subParts.push(say('citationLinksFolded', { count: summary.foldedEdgeCount }));
    }
    if (summary.snoozedCount > 0) subParts.push(say('snoozed2', { count: summary.snoozedCount }));
    titleWrap.appendChild(mk('span', 'mm-sub', subParts.join(' ')));
    head.appendChild(titleWrap);

    const bar = mk('div', 'mm-icon-group');
    if (opts.onRunLocalSemanticCheck) {
      const scBtn = mk('button', 'mm-icon-btn mm-rv-omlx-btn', say('checkConflictsLocal'));
      scBtn.type = 'button';
      scBtn.onclick = () => opts.onRunLocalSemanticCheck(summary);
      bar.appendChild(scBtn);
    }
    if (opts.onAddSignal) {
      const sb = mk('button', 'mm-icon-btn active', say('signal2'));
      sb.type = 'button';
      sb.onclick = () => opts.onAddSignal();
      bar.appendChild(sb);
    }
    for (const [kind, lbl] of [
      ['note', say('note')],
      ['action', say('action')],
      ['proposal', say('proposal')],
    ]) {
      const b = mk('button', 'mm-icon-btn', lbl);
      b.type = 'button';
      b.onclick = () => opts.onAddComment && opts.onAddComment(kind);
      bar.appendChild(b);
    }
    head.appendChild(bar);
    card.appendChild(head);

    const modeBar = mk('div', 'mm-rv-toolbar');
    const modes = mk('div', 'mm-icon-group');
    for (const [modeKey, lbl] of [
      ['clustered', say('clusteredQueue', { count: summary.actionableClusterCount })],
      ['focus', say('focusDeckNext2', { count: FOCUS_DECK_SIZE })],
    ]) {
      const mb = mk('button', 'mm-icon-btn' + (activeMode === modeKey ? ' active' : ''), lbl);
      mb.type = 'button';
      mb.onclick = () => {
        inboxState.mode = modeKey;
        if (opts.onModeChange) opts.onModeChange(modeKey);
        rerender();
      };
      modes.appendChild(mb);
    }
    modeBar.appendChild(modes);

    if (activeMode === 'clustered') {
      const groupSwitch = mk('div', 'mm-icon-group mm-rv-group-switch');
      groupSwitch.appendChild(mk('span', 'mm-sub', say('group2')));
      for (const [axisKey, lbl] of [
        ['default', say('default')],
        ['urgency', say('urgency')],
        ['source', say('source')],
      ]) {
        const gb = mk('button', 'mm-icon-btn' + (activeGroupBy === axisKey ? ' active' : ''), lbl);
        gb.type = 'button';
        gb.onclick = () => {
          inboxState.groupBy = axisKey;
          if (opts.onGroupByChange) opts.onGroupByChange(axisKey);
          rerender();
        };
        groupSwitch.appendChild(gb);
      }
      modeBar.appendChild(groupSwitch);
    }
    card.appendChild(modeBar);
  }

  function collectActiveEntryMap(summary) {
    const map = new Map();
    for (const c of summary.clusters || []) {
      for (const e of c.entries || []) map.set(e.key, e);
    }
    return map;
  }

  function formatBlockedReasons(blockedEntries) {
    const kinds = [];
    const seen = new Set();
    for (const b of blockedEntries) {
      for (const r of b.reasons) {
        if (!seen.has(r)) {
          seen.add(r);
          kinds.push(r);
        }
      }
    }
    return kinds.length > 0 ? kinds.join(', ') : say('conflict');
  }

  function executeBatchTrustAction(mode, selectedEntries, handlers) {
    const isWorking = mode === 'working';
    const actionLabel = isWorking ? say('workingD2') : say('acceptMyLink3');
    const cb = isWorking ? handlers.onBatchWorking : handlers.onBatchAccept;
    const perItem = isWorking ? handlers.onMarkWorkingNeedsCheck : handlers.onAcceptNeedsCheck;
    if (!cb && !perItem) return;

    const blocked = [];
    const eligible = [];
    const skippedType = [];
    for (const entry of selectedEntries) {
      const reasons = getHardConflictReasons(entry);
      if (reasons.length > 0) {
        blocked.push({ entry, reasons });
        continue;
      }
      if (entry.itemType !== 'needs_check') {
        skippedType.push(entry);
        continue;
      }
      eligible.push(entry);
    }

    if (eligible.length === 0) {
      if (blocked.length > 0) {
        inboxState.batchNotice = {
          tone: 'risk',
          text: say('blockedBatchSelected', {
            action: actionLabel,
            count: blocked.length,
            reasons: formatBlockedReasons(blocked),
          }),
        };
      } else {
        inboxState.batchNotice = {
          tone: 'warn',
          text: say('noSelectedCards', { action: actionLabel }),
        };
      }
      rerender();
      return;
    }

    const snapshots = eligible.map((e) => ({ collection: e.collection, rec: e.rec }));
    const pastVerb = isWorking
      ? say('markedCardS', { count: eligible.length })
      : say('acceptedCardS', { count: eligible.length });
    pushUndoToast({ label: pastVerb, snapshots, onUndoAction: handlers.onUndoAction, nowMs: handlers.nowMs });

    if (cb) {
      cb(eligible, { mode: isWorking ? 'working' : 'my link', skippedBlocked: blocked.map((b) => b.entry) });
    } else {
      for (const entry of eligible) perItem(entry.collection, entry.rec);
    }

    for (const entry of eligible) inboxState.selectedKeys.delete(entry.key);
    if (blocked.length > 0 || skippedType.length > 0) {
      const parts = [pastVerb];
      if (blocked.length > 0) {
        parts.push(say('skippedCardS', { count: blocked.length, reasons: formatBlockedReasons(blocked) }));
      }
      if (skippedType.length > 0) parts.push(say('skippedNonNeeds', { count: skippedType.length }));
      inboxState.batchNotice = { tone: 'warn', text: parts.join(' ') };
    } else {
      inboxState.batchNotice = null;
    }
    rerender();
  }

  function executeBatchSnooze(selectedEntries, presetId, handlers) {
    if (selectedEntries.length === 0) return;
    if (!handlers.onBatchSnooze && !handlers.onSnoozeReviewItem) return;
    const presetObj = SNOOZE_PRESETS.find((p) => p.id === presetId);
    const label = presetObj ? presetObj.label : presetId;
    const snapshots = selectedEntries.map((e) => ({ collection: e.collection, rec: e.rec }));
    pushUndoToast({
      label: say('snoozedCardS', { count: selectedEntries.length, label }),
      snapshots,
      onUndoAction: handlers.onUndoAction,
      nowMs: handlers.nowMs,
    });
    if (handlers.onBatchSnooze) {
      handlers.onBatchSnooze(selectedEntries, presetId, handlers.nowMs);
    } else {
      for (const entry of selectedEntries) {
        handlers.onSnoozeReviewItem(
          entry.collection,
          entry.rec,
          computeSnoozePatch(entry.rec, presetId, handlers.nowMs),
        );
      }
    }
    for (const entry of selectedEntries) inboxState.selectedKeys.delete(entry.key);
    inboxState.batchNotice = null;
    rerender();
  }

  function executeBatchDismiss(selectedEntries, handlers) {
    if (selectedEntries.length === 0) return;
    const eligible = selectedEntries.filter((entry) => {
      if (handlers.onBatchDismiss) return true;
      if (entry.itemType === 'signal') return Boolean(handlers.onDismissSignal);
      if (entry.itemType === 'needs_check' || entry.itemType === 'working_conflict') {
        return Boolean(handlers.onDismissNeedsCheck);
      }
      return Boolean(handlers.onDismissComment || handlers.onResolveComment);
    });
    if (eligible.length === 0) return;
    const snapshots = eligible.map((e) => ({ collection: e.collection, rec: e.rec }));
    pushUndoToast({
      label: say('dismissedCardS', { count: eligible.length }),
      snapshots,
      onUndoAction: handlers.onUndoAction,
      nowMs: handlers.nowMs,
    });
    if (handlers.onBatchDismiss) {
      handlers.onBatchDismiss(eligible);
    } else {
      for (const entry of eligible) {
        if (entry.itemType === 'signal' && handlers.onDismissSignal) handlers.onDismissSignal(entry.rec);
        else if (
          (entry.itemType === 'needs_check' || entry.itemType === 'working_conflict') &&
          handlers.onDismissNeedsCheck
        ) {
          handlers.onDismissNeedsCheck(entry.collection, entry.rec);
        } else if (entry.itemType === 'comment') {
          const fn = handlers.onDismissComment || handlers.onResolveComment;
          if (fn) fn(entry.rec);
        }
      }
    }
    for (const entry of eligible) inboxState.selectedKeys.delete(entry.key);
    inboxState.batchNotice = null;
    rerender();
  }

  function pickPrimaryForGroup(entries) {
    return entries.slice().sort((a, b) => {
      const ca = typeof a.confidence === 'number' ? a.confidence : -1;
      const cb = typeof b.confidence === 'number' ? b.confidence : -1;
      if (cb !== ca) return cb - ca;
      if (b.sortScore !== a.sortScore) return b.sortScore - a.sortScore;
      if (b.updatedMs !== a.updatedMs) return b.updatedMs - a.updatedMs;
      return a.key.localeCompare(b.key);
    });
  }

  function executeBatchGroup(selectedEntries, handlers) {
    if (selectedEntries.length < 2) {
      inboxState.batchNotice = { tone: 'info', text: say('selectLeastCards') };
      rerender();
      return;
    }
    if (!handlers.onBatchGroup && !handlers.onGroupReviewItem) return;
    const ranked = pickPrimaryForGroup(selectedEntries);
    const primary = ranked[0];
    const duplicates = ranked.slice(1);
    const dupRefs = duplicates.map((d) => `${d.collection}/${d.rec && d.rec.id ? d.rec.id : d.title}`);
    pushUndoToast({
      label: say('groupedDuplicateS', { count: duplicates.length, title: clampTitleText(primary.title, 36) }),
      snapshots: [{ collection: primary.collection, rec: primary.rec }],
      onUndoAction: handlers.onUndoAction,
      nowMs: handlers.nowMs,
    });
    if (handlers.onBatchGroup) {
      handlers.onBatchGroup(primary, duplicates);
    } else {
      handlers.onGroupReviewItem(primary.collection, primary.rec, dupRefs);
    }
    for (const entry of selectedEntries) inboxState.selectedKeys.delete(entry.key);
    inboxState.batchNotice = null;
    rerender();
  }

  function renderBatchActionBar(selectedEntries, visibleEntries, handlers) {
    const notice = inboxState.batchNotice;
    if (selectedEntries.length === 0 && !notice) return null;

    const bar = mk('div', 'mm-rv-batch-bar');
    setAttr(bar, 'role', 'region');
    setAttr(bar, 'aria-label', say('batchTriageActions'));

    if (selectedEntries.length > 0) {
      const row = mk('div', 'mm-rv-batch-row');
      row.appendChild(
        mk('span', 'mm-badge brand mm-rv-batch-count', say('selected', { count: selectedEntries.length })),
      );

      const selCtrl = mk('div', 'mm-icon-group mm-rv-batch-sel-controls');
      const allBtn = makeActionBtn(say('selectAllVisible'), () => {
        for (const e of visibleEntries) inboxState.selectedKeys.add(e.key);
        rerender();
      });
      allBtn.className = 'mm-icon-btn mm-rv-batch-select-all';
      selCtrl.appendChild(allBtn);

      const clearBtn = makeActionBtn(say('clear'), () => {
        inboxState.selectedKeys.clear();
        inboxState.batchNotice = null;
        rerender();
      });
      clearBtn.className = 'mm-icon-btn mm-rv-batch-clear';
      selCtrl.appendChild(clearBtn);
      row.appendChild(selCtrl);

      const actCtrl = mk('div', 'mm-icon-group mm-rv-batch-actions');
      if (handlers.onBatchAccept || handlers.onAcceptNeedsCheck) {
        actCtrl.appendChild(
          makeActionBtn(say('acceptMyLink4'), () => executeBatchTrustAction('accept', selectedEntries, handlers), {
            cls: 'mm-rv-batch-accept',
            title: say('acceptNonConflicting'),
          }),
        );
      }
      if (handlers.onBatchWorking || handlers.onMarkWorkingNeedsCheck) {
        actCtrl.appendChild(
          makeActionBtn(say('workingD3'), () => executeBatchTrustAction('working', selectedEntries, handlers), {
            cls: 'mm-rv-batch-working',
            title: say('markNonConflicting'),
          }),
        );
      }
      if (handlers.onBatchSnooze || handlers.onSnoozeReviewItem) {
        const snoozeMenu = mk('details', 'mm-rv-snooze-menu mm-rv-batch-snooze');
        snoozeMenu.open = false;
        const sSum = mk('summary', 'mm-icon-btn mm-rv-snooze-trigger', say('snooze'));
        setAttr(sSum, 'aria-label', say('batchSnooze'));
        sSum.onclick = (ev) => ev.stopPropagation();
        snoozeMenu.appendChild(sSum);
        const sList = mk('div', 'mm-rv-snooze-options');
        for (const preset of SNOOZE_PRESETS) {
          const b = mk('button', 'mm-icon-btn mm-rv-snooze-opt mm-rv-batch-snooze-opt', preset.label);
          b.type = 'button';
          b.onclick = (ev) => {
            ev.stopPropagation();
            snoozeMenu.open = false;
            executeBatchSnooze(selectedEntries, preset.id, handlers);
          };
          sList.appendChild(b);
        }
        snoozeMenu.appendChild(sList);
        actCtrl.appendChild(snoozeMenu);
      }
      if (
        handlers.onBatchDismiss ||
        handlers.onDismissNeedsCheck ||
        handlers.onDismissSignal ||
        handlers.onDismissComment ||
        handlers.onResolveComment
      ) {
        actCtrl.appendChild(
          makeActionBtn(say('dismiss2'), () => executeBatchDismiss(selectedEntries, handlers), {
            cls: 'mm-rv-batch-dismiss',
            title: say('reversibleDismissMoves'),
          }),
        );
      }
      if (handlers.onBatchGroup || handlers.onGroupReviewItem) {
        const gBtn = makeActionBtn(say('group'), () => executeBatchGroup(selectedEntries, handlers), {
          cls: 'mm-rv-batch-group',
          title: selectedEntries.length >= 2 ? say('keepHighestConfidence') : say('selectLeastCards2'),
        });
        if (selectedEntries.length < 2) gBtn.disabled = true;
        actCtrl.appendChild(gBtn);
      }
      row.appendChild(actCtrl);
      bar.appendChild(row);
    }

    if (notice && notice.text) {
      const nEl = mk('div', `mm-rv-batch-notice is-${notice.tone || 'warn'}`, notice.text);
      setAttr(nEl, 'role', 'status');
      setAttr(nEl, 'aria-live', 'polite');
      bar.appendChild(nEl);
    }
    return bar;
  }

  function renderUndoToast(nowMs) {
    const toast = inboxState.undoToast;
    if (!toast) return null;
    if (nowMs >= toast.expiresAt) {
      clearUndoTimer();
      inboxState.undoToast = null;
      return null;
    }
    const wrap = mk('div', 'mm-rv-undo-toast');
    setAttr(wrap, 'role', 'status');
    setAttr(wrap, 'aria-live', 'polite');
    wrap.appendChild(mk('span', 'mm-rv-undo-text', toast.label));
    const btns = mk('div', 'mm-icon-group');
    const uBtn = makeActionBtn(say('undoU'), () => triggerUndo(), {
      cls: 'mm-rv-undo-btn',
      ariaLabel: say('undoLastReview'),
    });
    btns.appendChild(uBtn);
    const closeBtn = makeActionBtn('×', () => clearUndoToast(true), {
      cls: 'mm-rv-undo-close',
      ariaLabel: say('dismissUndoToast'),
    });
    btns.appendChild(closeBtn);
    wrap.appendChild(btns);
    return wrap;
  }

  function findCardElByKey(root, key) {
    if (!root || !key || typeof root.querySelectorAll !== 'function') return null;
    const cards = root.querySelectorAll('.mm-rv-card');
    for (const c of cards) {
      if (c && typeof c.getAttribute === 'function' && c.getAttribute('data-rv-key') === key) return c;
    }
    return null;
  }

  function syncFocusDom(root, focusedKey) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const cards = root.querySelectorAll('.mm-rv-card');
    for (const c of cards) {
      const isHit = Boolean(
        focusedKey && typeof c.getAttribute === 'function' && c.getAttribute('data-rv-key') === focusedKey,
      );
      if (c.classList && typeof c.classList.toggle === 'function') c.classList.toggle('is-focused', isHit);
      if (isHit) {
        setAttr(c, 'aria-current', 'true');
        if (typeof c.scrollIntoView === 'function') c.scrollIntoView({ block: 'nearest' });
      } else if (typeof c.removeAttribute === 'function') {
        c.removeAttribute('aria-current');
      }
    }
  }

  function createInboxKeyHandler(card) {
    return (ev) => {
      if (!ev || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      if (isEditableTarget(ev.target) || isEditableTarget(activeEl)) return;

      const rawKey = String(ev.key || '');
      // eslint-disable-next-line thoughtknot/words-in-a-list -- the name of a key
      const k = rawKey === 'Enter' ? 'Enter' : rawKey.toLowerCase();
      const areLettersOff = typeof document !== 'undefined' && document.documentElement?.dataset?.letterKeys === 'off';
      if (areLettersOff && k !== 'Enter') return;
      const prevent = () => {
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
      };

      if (k === 'u') {
        if (inboxState.undoToast) {
          prevent();
          triggerUndo();
        }
        return;
      }

      const list = inboxState.visibleEntries;
      if (!Array.isArray(list) || list.length === 0) return;

      const curIdx = list.findIndex((e) => e.key === inboxState.focusedKey);
      if (k === 'j' || k === 'k') {
        prevent();
        const nextIdx =
          k === 'j'
            ? curIdx < 0
              ? 0
              : Math.min(list.length - 1, curIdx + 1)
            : curIdx < 0
              ? list.length - 1
              : Math.max(0, curIdx - 1);
        inboxState.focusedKey = list[nextIdx].key;
        syncFocusDom(card, inboxState.focusedKey);
        rerender();
        return;
      }

      if (curIdx < 0) return;
      const entry = list[curIdx];
      const handlers = inboxState.activeHandlers;
      if (!handlers) return;

      if (k === 'x') {
        prevent();
        if (inboxState.selectedKeys.has(entry.key)) inboxState.selectedKeys.delete(entry.key);
        else inboxState.selectedKeys.add(entry.key);
        rerender();
      } else if (k === 'a') {
        if (runSingleAccept(entry, handlers)) {
          prevent();
          rerender();
        }
      } else if (k === 'w') {
        if (runSingleWorking(entry, handlers)) {
          prevent();
          rerender();
        }
      } else if (k === 's') {
        if (runSingleSnooze(entry, '3d', handlers)) {
          prevent();
          rerender();
        }
      } else if (k === 'd') {
        if (runSingleDismiss(entry, handlers)) {
          prevent();
          rerender();
        }
      } else if (k === 'o' || k === 'Enter') {
        const cardEl = findCardElByKey(card, entry.key);
        const previewEl =
          cardEl && typeof cardEl.querySelector === 'function' ? cardEl.querySelector('.mm-rv-preview') : null;
        if (previewEl) {
          prevent();
          previewEl.open = !previewEl.open;
        }
      } else if (k === 'e') {
        if (handlers.onOpenRecord) {
          prevent();
          handlers.onOpenRecord(entry.collection, entry.rec);
        }
      }
    };
  }

  function renderReviewInbox(opts = {}) {
    const {
      feeds = [],
      items = [],
      files = [],
      relations = [],
      sources = [],
      comments = [],
      collections = null,
      contextState = null,
      badgeTone = () => 'brand',
      onPromoteSignal,
      onDismissSignal,
      onAcceptNeedsCheck,
      onMarkWorkingNeedsCheck,
      onRequestOfficialConfirm,
      onDismissNeedsCheck,
      onDismissComment,
      onRestoreNeedsCheck,
      onResolveComment,
      onSnoozeReviewItem,
      onGroupReviewItem,
      onBatchAccept,
      onBatchWorking,
      onBatchSnooze,
      onBatchDismiss,
      onBatchGroup,
      onUndoAction,
      onRerender,
      onOpenRecord,
    } = opts;

    const activeMode = opts.mode === 'focus' || opts.mode === 'clustered' ? opts.mode : inboxState.mode;
    const activeGroupBy =
      opts.groupBy === 'urgency' || opts.groupBy === 'source' || opts.groupBy === 'default'
        ? opts.groupBy
        : inboxState.groupBy;
    const nowMs = resolveNowMs(opts);
    const pageStep = resolveCardCap(opts);
    inboxState.lastNowMs = nowMs;
    inboxState.activeRerender = typeof onRerender === 'function' ? onRerender : null;

    const summary = computeInboxSummary({ ...opts, groupBy: activeGroupBy, nowMs });
    const activeMap = collectActiveEntryMap(summary);
    for (const k of Array.from(inboxState.selectedKeys)) {
      if (!activeMap.has(k)) inboxState.selectedKeys.delete(k);
    }
    if (inboxState.focusedKey && !activeMap.has(inboxState.focusedKey)) {
      inboxState.focusedKey = null;
    }

    const effectiveContextState = contextState || {
      ...opts,
      items,
      files,
      relations,
      sources,
      feeds,
      comments,
      collections,
    };
    const card = mk('section', 'mm-card mm-rv-inbox');
    setAttr(card, 'tabindex', '0');
    setAttr(card, 'aria-label', say('reviewInbox'));
    renderHeaderControls(card, summary, activeMode, activeGroupBy, opts);
    void showChanges(card, opts);
    renderDisagreements(card, summary, onOpenRecord);
    if (opts.semanticCheckStatus) {
      card.appendChild(mk('p', 'mm-sub mm-rv-omlx-status', String(opts.semanticCheckStatus)));
    }

    const handlers = {
      badgeTone,
      contextState: effectiveContextState,
      noteContext: resolveNoteContext(opts),
      onOpenRecord,
      onPromoteSignal,
      onDismissSignal,
      onAcceptNeedsCheck,
      onMarkWorkingNeedsCheck,
      onRequestOfficialConfirm,
      onDismissNeedsCheck,
      onDismissComment,
      onResolveComment,
      onSnoozeReviewItem,
      onGroupReviewItem,
      onBatchAccept,
      onBatchWorking,
      onBatchSnooze,
      onBatchDismiss,
      onBatchGroup,
      onUndoAction,
      nowMs,
    };
    inboxState.activeHandlers = handlers;

    const bodyNodes = [];
    const visibleEntries = [];
    if (summary.totalOpen === 0) {
      bodyNodes.push(
        mk(
          'p',
          'mm-sub',
          summary.disagreements.length > 0
            ? say('nothingElseWaiting')
            : summary.snoozedCount > 0
              ? say('activeQueueClear')
              : say('inboxClearIncoming'),
        ),
      );
    } else if (activeMode === 'focus') {
      bodyNodes.push(renderFocusDeck(summary, handlers, visibleEntries));
    } else {
      bodyNodes.push(mk('p', 'mm-sub mm-rv-trust-hint', say('acceptMarksMy')));
      const autoExpanded = resolveAutoExpandedKeys(summary.clusters);
      for (const cluster of summary.clusters) {
        const isExpanded = inboxState.collapsedGroups.has(cluster.key)
          ? false
          : inboxState.expandedGroups.has(cluster.key) || autoExpanded.has(cluster.key);
        bodyNodes.push(renderClusterGroup(cluster, isExpanded, handlers, pageStep, visibleEntries));
      }
    }

    inboxState.visibleEntries = visibleEntries;
    const selectedEntries = [];
    for (const k of inboxState.selectedKeys) {
      const e = activeMap.get(k);
      if (e) selectedEntries.push(e);
    }

    const batchBar = renderBatchActionBar(selectedEntries, visibleEntries, handlers);
    if (batchBar) card.appendChild(batchBar);

    const undoToast = renderUndoToast(nowMs);
    if (undoToast) card.appendChild(undoToast);

    for (const n of bodyNodes) card.appendChild(n);

    if (summary.totalOpen > 0) {
      card.appendChild(mk('p', 'mm-sub mm-rv-kbd-hint', say('keysJK')));
    }

    const snoozedEl = renderSnoozedSection(summary, { onSnoozeReviewItem, onOpenRecord, nowMs });
    if (snoozedEl) card.appendChild(snoozedEl);
    const handledEl = renderHandledSection(summary, { badgeTone, onRestoreNeedsCheck, onOpenRecord });
    if (handledEl) card.appendChild(handledEl);

    card.onkeydown = createInboxKeyHandler(card);
    return card;
  }

  function resetViewState() {
    clearUndoTimer();
    inboxState.mode = 'clustered';
    inboxState.groupBy = 'default';
    inboxState.filter = 'all';
    inboxState.expandedCols.clear();
    inboxState.expandedGroups.clear();
    inboxState.collapsedGroups.clear();
    inboxState.groupVisibleCounts = {};
    inboxState.expandedBundles.clear();
    inboxState.snoozedOpen = false;
    inboxState.handledOpen = false;
    inboxState.selectedKeys.clear();
    inboxState.focusedKey = null;
    inboxState.batchNotice = null;
    inboxState.undoToast = null;
    inboxState.lastNowMs = null;
    inboxState.visibleEntries = [];
    inboxState.activeRerender = null;
    inboxState.activeHandlers = null;
  }

  window.__TK_REVIEW_INBOX__ = {
    computeInboxSummary,
    renderReviewInbox,
    computeSnoozePatch,
    hasHardConflictForBatch,
    getHardConflictReasons,
    SNOOZE_PRESETS,
    UNDO_TOAST_MS,
    resetViewState,
    getSelectedKeys: () => Array.from(inboxState.selectedKeys),
    setSelectedKeys: (keys) => {
      inboxState.selectedKeys = new Set(Array.isArray(keys) ? keys : []);
    },
    getFocusedKey: () => inboxState.focusedKey,
    setFocusedKey: (k) => {
      inboxState.focusedKey = k || null;
    },
    getUndoToast: () =>
      inboxState.undoToast ? { label: inboxState.undoToast.label, expiresAt: inboxState.undoToast.expiresAt } : null,
    triggerUndo,
    getBatchNotice: () => inboxState.batchNotice,
    getMode: () => inboxState.mode,
    setMode: (m) => {
      if (m === 'clustered' || m === 'focus') inboxState.mode = m;
    },
    getGroupBy: () => inboxState.groupBy,
    setGroupBy: (g) => {
      if (g === 'default' || g === 'urgency' || g === 'source') inboxState.groupBy = g;
    },
    getFilter: () => inboxState.filter,
    setFilter: (f) => {
      inboxState.filter = f;
    },
  };
})();
