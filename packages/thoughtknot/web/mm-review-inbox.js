// Unified Review Inbox v2: Clustered Queue (default) & Focus Deck (Next 3),
// anti-wall caps (max-2 auto-expand, 5/3 per open group, 3+ routine same-source bundling),
// and snooze presets persisted under properties.review.{snoozed_until, snooze_count}.
// Zero innerHTML/outerHTML/insertAdjacentHTML/window.prompt; respects human-only trust rules.
(function () {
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
  const TRUST_TIERS = new Set(['official', 'working', 'my link', 'not checked']);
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
    { id: 'tomorrow', label: 'Tomorrow', days: 1 },
    { id: '3d', label: '3 days', days: 3 },
    { id: 'week', label: 'Next week', days: 7 },
    { id: '30d', label: '30 days', days: 30 },
  ];

  const DEFAULT_LANES = [
    { key: 'conflicts', label: 'Conflicts & Checks', icon: '⚠' },
    { key: 'urgent', label: 'Urgent', icon: '🔥' },
    { key: 'goal_area', label: 'Goal / Area', icon: '🎯' },
    { key: 'routine', label: 'Routine Bundles', icon: '📦' },
  ];

  const URGENCY_LANES = [
    { key: 'u_critical', label: 'Critical / Conflicts', icon: '⚠' },
    { key: 'u_high', label: 'Urgent & High', icon: '🔥' },
    { key: 'u_medium', label: 'Medium', icon: '▪' },
    { key: 'u_low', label: 'Low / Routine', icon: '·' },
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
    if (typeof window !== 'undefined' && typeof window.__TK_RERENDER__ === 'function') {
      window.__TK_RERENDER__();
    }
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
    if (diff < 0) return 'upcoming';
    if (diff < HOUR_MS) {
      const mins = Math.max(1, Math.floor(diff / (60 * 1000)));
      return mins <= 1 ? 'just now' : `${mins}m ago`;
    }
    if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)}h ago`;
    const days = Math.floor(diff / DAY_MS);
    if (days < 14) return `${days}d ago`;
    if (days < 60) return `${Math.floor(days / 7)}w ago`;
    if (days < 365) return `${Math.floor(days / 30)}mo ago`;
    return `${Math.floor(days / 365)}y ago`;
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
    if (!Number.isFinite(ms)) return { label: `exp ${isoDate}`, title: `Expires ${str}`, expired: false };
    if (ms <= nowMs) return { label: `expired ${isoDate}`, title: `Expired ${str}`, expired: true };
    const days = Math.max(1, Math.ceil((ms - nowMs) / DAY_MS));
    return { label: `expires in ${days}d`, title: `Expires ${isoDate}`, expired: false };
  }

  function normaliseTrustBadge(entry, badgeTone, nowMs) {
    const rec = entry.rec || {};
    const explicit = typeof rec.trust_status === 'string' ? rec.trust_status.trim().toLowerCase() : '';
    const statusVal = typeof rec.status === 'string' ? rec.status.trim().toLowerCase() : '';
    const raw = explicit || (TRUST_TIERS.has(statusVal) ? statusVal : '');
    const expiry = formatExpiryCue(rec, nowMs);
    if (raw === 'working') return { label: 'Working · Trusted', tone: 'info', expiry };
    if (raw === 'official') return { label: 'Official', tone: 'ok', expiry };
    if (raw === 'my link') return { label: 'My Link', tone: 'brand', expiry };
    if (raw === 'not checked' || entry.itemType === 'needs_check') {
      return { label: 'Not Checked', tone: 'warn', expiry };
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
      return { verb: 'Resolve conflict', tone: 'risk' };
    }
    if (
      entry.collection === 'decisions' ||
      entry.collection === 'questions' ||
      (entry.itemType === 'comment' && (kind === 'proposal' || kind === 'action')) ||
      entry.sourceTag === 'workback proposal' ||
      entry.priority === 'urgent'
    ) {
      return { verb: 'Decide', tone: entry.priority === 'urgent' ? 'risk' : 'warn' };
    }
    if (entry.collection === 'relations' || hasUnanchored) {
      return { verb: 'Link', tone: 'brand' };
    }
    if (
      (entry.itemType === 'signal' && (entry.priority === 'low' || entry.priority === 'medium')) ||
      (entry.itemType === 'comment' && kind === 'note') ||
      (entry.collection === 'sources' && entry.priority === 'low')
    ) {
      return { verb: 'Read', tone: 'info' };
    }
    if (entry.itemType === 'needs_check') {
      return { verb: 'Verify', tone: entry.priority === 'high' ? 'warn' : 'brand' };
    }
    return { verb: 'Read', tone: 'info' };
  }

  function resolveUrgencyBadge(entry) {
    if (entry.isConflict) return { label: 'conflict', tone: 'risk' };
    if (entry.priority === 'urgent') return { label: 'urgent', tone: 'risk' };
    if (entry.priority === 'high') return { label: 'high', tone: 'warn' };
    if (entry.priority === 'medium') return { label: 'medium', tone: 'info' };
    return { label: 'low', tone: '' };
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
      ev && ev.target && typeof ev.target.closest === 'function' && ev.target.closest('a, button, summary'),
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
      return { snoozed_until: null, snooze_count: snoozeCount, preset: 'unsnooze', label: 'Unsnooze' };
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
      label: 'Custom',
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

  function titleFor(collection, rec) {
    if (collection === 'feeds') return String(rec.title || rec.name || rec.id || 'Signal');
    if (collection === 'comments') return String(rec.itemId || 'General');
    if (collection === 'relations') {
      return `${rec.from || '?'} → ${rec.to || '?'} (${rec.label || 'relates to'})`;
    }
    return String(
      rec.name ||
        rec.title ||
        rec.question ||
        rec.term ||
        rec.id ||
        (collection === 'files' ? 'Ingested file' : 'Untitled'),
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
  }) {
    const snooze = parseSnoozeState(rec, nowMs);
    const cls = classifyEntry(itemType, collection, rec, nowMs);
    const id = rec && rec.id ? String(rec.id) : titleFor(collection, rec);
    const key = `${itemType}:${collection}:${id}`;
    const sourceTag = sourceTagFor(collection, rec);

    let scoring = null;
    const scorer = typeof window !== 'undefined' ? window.__TK_REVIEW_SCORING__ : null;
    if (scorer && typeof scorer.scoreReviewRecord === 'function') {
      const extra = [];
      if (Array.isArray(semanticFindings)) {
        for (const f of semanticFindings) {
          if (f && (f.incomingId === id || f.incomingRef === `${collection}/${id}`)) extra.push(f);
        }
      }
      scoring = scorer.scoreReviewRecord({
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
            label: sourceTag,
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

  function indexParentsAndCitations(resolved) {
    const parentKeys = new Set();
    for (const [col, list] of Object.entries(resolved)) {
      if (col === 'relations') continue;
      for (const rec of list) {
        if (rec && rec.id) parentKeys.add(`${col}/${rec.id}`);
      }
    }
    const foldedEdgesByParent = {};
    const foldedSourceIds = new Set();
    const foldedEdgeIds = new Set();
    let foldedEdgeCount = 0;

    for (const rel of resolved.relations || []) {
      if (!isCitationEdge(rel)) continue;
      const fromKey = String(rel.from || '');
      const toKey = String(rel.to || '');
      if (!parentKeys.has(fromKey)) continue;
      foldedEdgeIds.add(rel.id);
      foldedEdgeCount += 1;
      if (!foldedEdgesByParent[fromKey]) foldedEdgesByParent[fromKey] = [];
      foldedEdgesByParent[fromKey].push(rel);
      if (toKey.startsWith('sources/')) foldedSourceIds.add(toKey.slice('sources/'.length));
    }
    return { foldedEdgesByParent, foldedSourceIds, foldedEdgeIds, foldedEdgeCount };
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
    const { foldedEdgesByParent, foldedSourceIds, foldedEdgeIds, foldedEdgeCount } = indexParentsAndCitations(resolved);
    const scoringContext = buildScoringContext(opts, resolved);
    const makeEntry = (itemType, collection, rec, foldedCitations = 0) =>
      makeNormalizedEntry({ itemType, collection, rec, foldedCitations, nowMs, scoringContext, semanticFindings });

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
        if (col === 'relations' && foldedEdgeIds.has(rec.id)) continue;
        if (col === 'sources' && foldedSourceIds.has(rec.id)) continue;
        const parentKey = `${col}/${rec.id}`;
        const foldedCitations = foldedEdgesByParent[parentKey] ? foldedEdgesByParent[parentKey].length : 0;
        const entry = makeEntry('needs_check', col, rec, foldedCitations);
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
    const scorer = typeof window !== 'undefined' ? window.__TK_REVIEW_SCORING__ : null;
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
        entry.sourceTag = `conflict alert · ${alert.origin}`;
        entry.alertKind = 'conflict_alert';
        entry.workingOrigin = alert.origin;
        if (entry.isSnoozed) snoozedItems.push(entry);
        else {
          workingConflictAlerts.push(entry);
          activeEntries.push(entry);
        }
      }
    }

    snoozedItems.sort((a, b) => (a.snoozedUntilMs || 0) - (b.snoozedUntilMs || 0));
    const clusters = buildClusters(activeEntries, groupBy);
    const actionableClusterCount = clusters.reduce((sum, c) => sum + c.units.length, 0);
    const handledCount = handledSignals.length + handledComments.length + handledNeedsCheck.length;

    return {
      openSignals,
      needsCheck,
      openComments,
      workingConflictAlerts,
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

  function renderSnoozeControl(entry, { onSnoozeReviewItem, nowMs }) {
    if (!onSnoozeReviewItem) return null;
    const menu = mk('details', 'mm-rv-snooze-menu');
    menu.open = false;
    const sum = mk('summary', 'mm-icon-btn mm-rv-snooze-trigger', '💤 Snooze ▾');
    setAttr(sum, 'aria-label', 'Snooze');
    sum.onclick = (ev) => ev.stopPropagation();
    menu.appendChild(sum);
    const list = mk('div', 'mm-rv-snooze-options');
    for (const preset of SNOOZE_PRESETS) {
      const b = mk('button', 'mm-icon-btn mm-rv-snooze-opt', preset.label);
      b.type = 'button';
      b.onclick = (ev) => {
        ev.stopPropagation();
        menu.open = false;
        onSnoozeReviewItem(entry.collection, entry.rec, computeSnoozePatch(entry.rec, preset.id, nowMs));
      };
      list.appendChild(b);
    }
    menu.appendChild(list);
    return menu;
  }

  function renderWhyItMattersLine(entry, contextState, onOpenRecord) {
    const nc = typeof window !== 'undefined' ? window.__TK_NOTE_CONTEXT__ : null;
    let anchors = [];
    if (nc && typeof nc.computeNoteContext === 'function') {
      const ctx = nc.computeNoteContext(entry.collection, entry.rec, contextState);
      const rawAnchors = Array.isArray(ctx && ctx.biggerPicture) ? ctx.biggerPicture : [];
      anchors = rawAnchors
        .filter((a) => a && a.roleLabel !== 'Topic')
        .concat(rawAnchors.filter((a) => a && a.roleLabel === 'Topic'));
    }
    const assets = getMatchedAssetLabels(entry.rec);
    if (anchors.length === 0 && assets.length === 0) {
      return mk('div', 'mm-rv-why-line is-unlinked', 'Unlinked — no goal yet');
    }
    const line = mk('div', 'mm-rv-why-line');
    line.appendChild(mk('span', 'mm-rv-why-label', 'Why it matters:'));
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
        ? ` · Asset: ${assets.slice(0, 2).join(', ')}`
        : `Asset: ${assets.slice(0, 2).join(', ')}`;
      line.appendChild(mk('span', 'mm-rv-why-assets', assetText));
    }
    return line;
  }

  function renderConflictRow(cf, contextState, onOpenRecord) {
    const line = mk('div', 'mm-rv-conflict-line');
    line.appendChild(mk('span', 'mm-rv-conflict-text', `⚠ ${cf.line}`));
    const target = cf.existingRef ? resolveConflictTarget(cf.existingRef, contextState) : null;
    if (target && onOpenRecord) {
      const navBtn = mk('button', 'mm-rv-conflict-link', 'Open clash →');
      navBtn.type = 'button';
      navBtn.title = `Open ${target.collection}/${target.rec.id}`;
      setAttr(navBtn, 'aria-label', `Open conflicting record ${target.label}`);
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
      wrap.appendChild(mk('div', 'mm-rv-conflict-line', '⚠ Marked as conflict — review before accepting.'));
      return wrap;
    }
    const row = renderConflictRow(conflicts[0], contextState, onOpenRecord);
    if (conflicts.length > 1) {
      const more = mk('span', 'mm-rv-conflict-more', `+${conflicts.length - 1} more`);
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
    const sum = mk('summary', `mm-badge ${tone} mm-rv-score-badge`, `${entry.confidenceBand} ${entry.confidence}`);
    sum.title = factors.map((f) => `${f.label} (${f.delta >= 0 ? '+' : ''}${f.delta}): ${f.explanation}`).join(' · ');
    setAttr(sum, 'aria-label', `Confidence ${entry.confidenceBand} ${entry.confidence} — click for breakdown`);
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
    const sourceLabel = age ? `${entry.sourceTag} · ${age}` : entry.sourceTag;
    row.appendChild(mk('span', 'mm-badge brand mm-rv-source-chip', sourceLabel));

    if (entry.foldedCitations > 0) {
      row.appendChild(
        mk(
          'span',
          'mm-badge mm-rv-refs-chip',
          `📎 ${entry.foldedCitations} ${entry.foldedCitations === 1 ? 'ref' : 'refs'}`,
        ),
      );
    }

    if (similar.count > 0) {
      row.appendChild(mk('span', 'mm-badge brand mm-rv-similar-chip', `+${similar.count} similar`));
    }
    return row;
  }

  function renderPreviewPanel(entry, { contextState, onOpenRecord, badgeTone }) {
    const details = mk('details', 'mm-rv-preview');
    details.open = false;
    const sum = mk('summary', 'mm-rv-preview-toggle', 'Preview');
    sum.onclick = (ev) => ev.stopPropagation();
    details.appendChild(sum);

    const body = mk('div', 'mm-rv-preview-body');
    if (entry.detail) appendDetailText(body, entry.detail);
    else body.appendChild(mk('p', 'mm-sub mm-rv-preview-empty', 'No additional detail.'));

    if (Array.isArray(entry.conflicts) && entry.conflicts.length > 1) {
      const allCf = mk('div', 'mm-rv-preview-conflicts');
      for (const cf of entry.conflicts) {
        allCf.appendChild(renderConflictRow(cf, contextState, onOpenRecord));
      }
      body.appendChild(allCf);
    }

    const nc = typeof window !== 'undefined' ? window.__TK_NOTE_CONTEXT__ : null;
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
      nowMs,
    } = handlers;
    const actions = mk('div', 'mm-icon-group mm-rv-card-actions');
    if (entry.itemType === 'signal') {
      if (onPromoteSignal) actions.appendChild(makeActionBtn('→ Promote to Note', () => onPromoteSignal(entry.rec)));
      if (onDismissSignal) actions.appendChild(makeActionBtn('✓ Dismiss', () => onDismissSignal(entry.rec)));
    } else if (entry.itemType === 'needs_check') {
      if (onAcceptNeedsCheck) {
        actions.appendChild(
          makeActionBtn('✓ Accept (My Link)', () => onAcceptNeedsCheck(entry.collection, entry.rec), {
            title: 'Accept as my link',
            ariaLabel: 'Accept (my link)',
          }),
        );
      }
      if (onMarkWorkingNeedsCheck) {
        actions.appendChild(
          makeActionBtn('⏱ Mark Working (30d)', () => onMarkWorkingNeedsCheck(entry.collection, entry.rec), {
            title: 'Trust as Working · Trusted for 30 days',
            ariaLabel: 'Working 30d',
          }),
        );
      }
      if (onRequestOfficialConfirm) {
        actions.appendChild(
          makeActionBtn('★ Official*', () => onRequestOfficialConfirm(entry.collection, entry.rec), {
            cls: 'mm-rv-official-btn',
            title: 'Queue local host Confirm bar to mark official (human-only)',
            ariaLabel: 'Official (requires local host Confirm)',
          }),
        );
      }
      if (onDismissNeedsCheck) {
        actions.appendChild(
          makeActionBtn('✕ Dismiss', () => onDismissNeedsCheck(entry.collection, entry.rec), {
            title: 'Dismiss (reversible in Handled)',
          }),
        );
      }
    } else if (onResolveComment) {
      actions.appendChild(makeActionBtn('✓ Mark Resolved', () => onResolveComment(entry.rec)));
    }
    const snoozeEl = renderSnoozeControl(entry, { onSnoozeReviewItem, nowMs });
    if (snoozeEl) actions.appendChild(snoozeEl);
    if (similar.count > 0 && onGroupReviewItem) {
      actions.appendChild(
        makeActionBtn('⇄ Group', () => onGroupReviewItem(entry.collection, entry.rec, similar.matches), {
          cls: 'mm-rv-group-btn',
          title: `Group with ${similar.count} similar ${similar.count === 1 ? 'record' : 'records'}`,
        }),
      );
    }
    return actions;
  }

  function renderEntryCard(entry, handlers) {
    const { badgeTone, contextState, onOpenRecord } = handlers;
    const row = mk('div', 'tk-pub-card mm-rv-card');
    row.style.marginBottom = '8px';

    // 1. Header line: verb-first action tag + urgency tone badge (+ repeat-snooze nudge)
    const head = mk('div', 'mm-rv-card-head');
    const actionTag = resolveActionTag(entry);
    head.appendChild(mk('span', `mm-badge ${actionTag.tone} mm-rv-action-tag`, actionTag.verb));
    const urgency = resolveUrgencyBadge(entry);
    const urgencyCls = urgency.tone ? `mm-badge ${urgency.tone} mm-rv-urgency-badge` : 'mm-badge mm-rv-urgency-badge';
    head.appendChild(mk('span', urgencyCls, urgency.label));
    if (entry.snoozeCount >= SNOOZE_NUDGE_THRESHOLD) {
      head.appendChild(mk('span', 'mm-badge warn mm-rv-nudge', `↻ ${entry.snoozeCount}× snoozed — decide?`));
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
    row.appendChild(renderWhyItMattersLine(entry, contextState, onOpenRecord));

    // 4. Optional 1-line conflict banner
    const conflictBanner = renderConflictBanner(entry, contextState, onOpenRecord);
    if (conflictBanner) row.appendChild(conflictBanner);

    // 5. Compact chip row
    const similar = getSimilarMatches(entry);
    row.appendChild(renderChipRow(entry, handlers, similar));

    // 6. Collapsed-by-default expandable Preview (safe Markdown + Note Context)
    row.appendChild(renderPreviewPanel(entry, { contextState, onOpenRecord, badgeTone }));

    // 7. 1-click actions bar
    const actions = buildEntryActions(entry, handlers, similar);
    if (actions.children.length > 0) row.appendChild(actions);

    row.onclick = (ev) => {
      if (isInteractiveClick(ev)) return;
      if (onOpenRecord) onOpenRecord(entry.collection, entry.rec);
    };
    return row;
  }

  function renderBundleCard(bundle, handlers, pageStep) {
    const details = mk('details', 'tk-pub-card mm-rv-bundle');
    details.open = inboxState.expandedBundles.has(bundle.key);
    const summary = mk('summary', 'mm-rv-bundle-summary');
    summary.appendChild(mk('strong', '', `📦 ${bundle.sourceTag} bundle (${bundle.count})`));
    const badges = mk('div', 'mm-icon-group');
    badges.appendChild(mk('span', 'mm-badge brand', `${bundle.count} routine items`));
    badges.appendChild(mk('span', 'mm-badge', bundle.priority));
    if (bundle.hasNudge) badges.appendChild(mk('span', 'mm-badge warn mm-rv-nudge', '↻ repeat snooze'));
    summary.appendChild(badges);
    summary.onclick = () => {
      if (inboxState.expandedBundles.has(bundle.key)) inboxState.expandedBundles.delete(bundle.key);
      else inboxState.expandedBundles.add(bundle.key);
    };
    details.appendChild(summary);

    const body = mk('div', 'mm-rv-bundle-body');
    const vis = inboxState.groupVisibleCounts[bundle.key] || pageStep;
    const shown = bundle.entries.slice(0, vis);
    for (const entry of shown) body.appendChild(renderEntryCard(entry, handlers));
    const remaining = bundle.entries.length - shown.length;
    if (remaining > 0) {
      const step = Math.min(pageStep, remaining);
      const moreBtn = mk('button', 'mm-icon-btn mm-rv-more-btn', `Show next ${step} of ${remaining}`);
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

  function renderClusterGroup(cluster, isExpanded, handlers, pageStep) {
    const details = mk('details', 'tk-pub-card mm-rv-group');
    details.open = isExpanded;
    const sum = mk('summary', 'mm-rv-group-summary');
    const left = mk('span', 'mm-rv-group-title', `${cluster.icon} ${cluster.label} (${cluster.itemCount})`);
    sum.appendChild(left);
    const meta = mk('span', 'mm-icon-group');
    if (cluster.units.length !== cluster.itemCount) {
      meta.appendChild(mk('span', 'mm-badge brand', `${cluster.units.length} cards`));
    }
    if (cluster.hasConflict) meta.appendChild(mk('span', 'mm-badge risk', 'needs check'));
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
      if (unit.kind === 'bundle') body.appendChild(renderBundleCard(unit, handlers, pageStep));
      else body.appendChild(renderEntryCard(unit.entry, handlers));
    }
    const remaining = cluster.units.length - shownUnits.length;
    if (remaining > 0) {
      const nextStep = Math.min(pageStep, remaining);
      const moreBtn = mk('button', 'mm-icon-btn mm-rv-more-btn', `Show next ${nextStep} of ${remaining}`);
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

  function renderFocusDeck(summary, handlers) {
    const allActive = sortEntriesByPriority(summary.clusters.flatMap((c) => c.entries));
    const top = allActive.slice(0, FOCUS_DECK_SIZE);
    const backlog = allActive.slice(FOCUS_DECK_SIZE);

    const wrap = mk('div', 'mm-rv-focus-deck');
    wrap.appendChild(
      mk('p', 'mm-sub', 'Focus Deck (Next 3) — top priority unsnoozed items. Switch back anytime for the full queue.'),
    );
    for (const entry of top) wrap.appendChild(renderEntryCard(entry, handlers));

    if (backlog.length > 0) {
      const details = mk('details', 'tk-pub-card mm-rv-backlog');
      details.open = false;
      const laneCounts = {};
      for (const e of backlog) laneCounts[e.lane] = (laneCounts[e.lane] || 0) + 1;
      const parts = DEFAULT_LANES.filter((l) => laneCounts[l.key] > 0).map((l) => `${laneCounts[l.key]} ${l.label}`);
      const label = `Backlog (${backlog.length} more waiting)${parts.length ? ' — ' + parts.join(' · ') : ''}`;
      details.appendChild(mk('summary', 'mm-sub', label));
      const inner = mk('div', 'mm-rv-backlog-body');
      const switchBtn = mk('button', 'mm-icon-btn', 'Open Clustered Queue');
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
    const sum = mk('summary', 'mm-sub', `Snoozed (${summary.snoozedCount}) — quiet until scheduled time`);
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
      badges.appendChild(mk('span', 'mm-badge brand', entry.sourceTag));
      if (entry.snoozedUntil) {
        badges.appendChild(mk('span', 'mm-badge', `until ${String(entry.snoozedUntil).slice(0, 10)}`));
      }
      if (entry.snoozeCount >= SNOOZE_NUDGE_THRESHOLD) {
        badges.appendChild(mk('span', 'mm-badge warn mm-rv-nudge', `↻ ${entry.snoozeCount}× snoozed — decide?`));
      }
      rh.appendChild(badges);
      row.appendChild(rh);
      if (onSnoozeReviewItem) {
        const ub = mk('button', 'mm-icon-btn', '↺ Unsnooze');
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
    const sum = mk('summary', 'mm-sub', `Handled (${summary.handledCount}) — resolved & dismissed`);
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
      badges.appendChild(mk('span', 'mm-badge brand', entry.sourceTag));
      badges.appendChild(mk('span', 'mm-badge', 'dismissed'));
      rh.appendChild(badges);
      row.appendChild(rh);
      if (onRestoreNeedsCheck) {
        const rb = mk('button', 'mm-icon-btn', '↺ Restore');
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
      rh.appendChild(mk('strong', '', '📡 ' + String(f.title || f.name || f.id || 'Signal')));
      rh.appendChild(mk('span', 'mm-badge ' + badgeTone(f.status || 'dismissed'), String(f.status || 'dismissed')));
      row.appendChild(rh);
      row.onclick = () => onOpenRecord && onOpenRecord('feeds', f);
      wrap.appendChild(row);
    }

    for (const c of summary.handledComments) {
      const row = mk('div', 'tk-pub-card');
      row.style.marginBottom = '6px';
      const rh = mk('div', 'tk-pub-block-head');
      rh.appendChild(mk('strong', '', (NOTE_ICON[c.kind] || 'ℹ') + ' ' + (c.itemId || 'General')));
      rh.appendChild(mk('span', 'mm-badge ' + badgeTone(c.status || 'resolved'), c.status || 'resolved'));
      row.appendChild(rh);
      row.onclick = () => onOpenRecord && onOpenRecord('comments', c);
      wrap.appendChild(row);
    }

    details.appendChild(wrap);
    return details;
  }

  function renderHeaderControls(card, summary, activeMode, activeGroupBy, opts) {
    const head = mk('div', 'mm-section-head');
    const titleWrap = mk('div');
    titleWrap.appendChild(mk('h2', '', 'Review Inbox'));
    const subParts = [
      'Incoming Signals · Needs Check · Notes & Actions — clustered by priority.',
      `${summary.actionableClusterCount} actionable ${summary.actionableClusterCount === 1 ? 'cluster' : 'clusters'}`,
    ];
    if (summary.foldedEdgeCount > 0) {
      subParts.push(`${summary.foldedEdgeCount} citation links folded.`);
    }
    if (summary.snoozedCount > 0) subParts.push(`${summary.snoozedCount} snoozed.`);
    titleWrap.appendChild(mk('span', 'mm-sub', subParts.join(' ')));
    head.appendChild(titleWrap);

    const bar = mk('div', 'mm-icon-group');
    if (opts.onRunLocalSemanticCheck) {
      const scBtn = mk('button', 'mm-icon-btn mm-rv-omlx-btn', '🧠 Check Conflicts (Local)');
      scBtn.type = 'button';
      scBtn.onclick = () => opts.onRunLocalSemanticCheck(summary);
      bar.appendChild(scBtn);
    }
    if (opts.onAddSignal) {
      const sb = mk('button', 'mm-icon-btn active', '+ 📡 Signal');
      sb.type = 'button';
      sb.onclick = () => opts.onAddSignal();
      bar.appendChild(sb);
    }
    for (const [kind, lbl] of [
      ['note', '+ ℹ Note'],
      ['action', '+ ⚡ Action'],
      ['proposal', '+ ✎ Proposal'],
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
      ['clustered', `Clustered Queue (${summary.actionableClusterCount})`],
      ['focus', `Focus Deck (Next ${FOCUS_DECK_SIZE})`],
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
      groupSwitch.appendChild(mk('span', 'mm-sub', 'Group:'));
      for (const [axisKey, lbl] of [
        ['default', 'Default'],
        ['urgency', 'Urgency'],
        ['source', 'Source'],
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
      onRestoreNeedsCheck,
      onResolveComment,
      onSnoozeReviewItem,
      onGroupReviewItem,
      onOpenRecord,
    } = opts;

    const activeMode = opts.mode === 'focus' || opts.mode === 'clustered' ? opts.mode : inboxState.mode;
    const activeGroupBy =
      opts.groupBy === 'urgency' || opts.groupBy === 'source' || opts.groupBy === 'default'
        ? opts.groupBy
        : inboxState.groupBy;
    const nowMs = resolveNowMs(opts);
    const pageStep = resolveCardCap(opts);

    const summary = computeInboxSummary({ ...opts, groupBy: activeGroupBy, nowMs });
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
    renderHeaderControls(card, summary, activeMode, activeGroupBy, opts);
    if (opts.semanticCheckStatus) {
      card.appendChild(mk('p', 'mm-sub mm-rv-omlx-status', String(opts.semanticCheckStatus)));
    }

    const handlers = {
      badgeTone,
      contextState: effectiveContextState,
      onOpenRecord,
      onPromoteSignal,
      onDismissSignal,
      onAcceptNeedsCheck,
      onMarkWorkingNeedsCheck,
      onRequestOfficialConfirm,
      onDismissNeedsCheck,
      onResolveComment,
      onSnoozeReviewItem,
      onGroupReviewItem,
      nowMs,
    };

    if (summary.totalOpen === 0) {
      card.appendChild(
        mk(
          'p',
          'mm-sub',
          summary.snoozedCount > 0
            ? 'Active queue clear. Snoozed items will re-surface automatically when due.'
            : 'Inbox clear. Incoming signals, unverified records across trusted collections, and review notes will appear here.',
        ),
      );
    } else if (activeMode === 'focus') {
      card.appendChild(renderFocusDeck(summary, handlers));
    } else {
      card.appendChild(
        mk(
          'p',
          'mm-sub mm-rv-trust-hint',
          'Accept marks "my link". Mark Working trusts for 30 days. Dismiss is reversible in Handled. Confirming "official" stays in the local host bar.',
        ),
      );
      const autoExpanded = resolveAutoExpandedKeys(summary.clusters);
      for (const cluster of summary.clusters) {
        const isExpanded = inboxState.collapsedGroups.has(cluster.key)
          ? false
          : inboxState.expandedGroups.has(cluster.key) || autoExpanded.has(cluster.key);
        card.appendChild(renderClusterGroup(cluster, isExpanded, handlers, pageStep));
      }
    }

    const snoozedEl = renderSnoozedSection(summary, { onSnoozeReviewItem, onOpenRecord, nowMs });
    if (snoozedEl) card.appendChild(snoozedEl);
    const handledEl = renderHandledSection(summary, { badgeTone, onRestoreNeedsCheck, onOpenRecord });
    if (handledEl) card.appendChild(handledEl);

    return card;
  }

  function resetViewState() {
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
  }

  window.__TK_REVIEW_INBOX__ = {
    computeInboxSummary,
    renderReviewInbox,
    computeSnoozePatch,
    SNOOZE_PRESETS,
    resetViewState,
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
