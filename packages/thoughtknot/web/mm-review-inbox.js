// Unified Review Inbox: Incoming Signals (feeds), Needs Check (all TRUSTED_COLLECTIONS),
// and Reader Notes / Actions / Proposals (comments) in one clean, folded triage queue.
// Zero innerHTML; respects trust rules (my link / working 30d in Side Pane, official only via local host Confirm).
(function () {
  const NOTE_ICON = { note: 'ℹ', action: '⚡', proposal: '✎' };
  const CLOSED_SIGNAL_STATES = new Set(['resolved', 'dismissed', 'archived']);
  const CLOSED_COMMENT_STATES = new Set(['resolved', 'dismissed', 'archived']);
  const DEFAULT_TRUSTED_COLS = ['items', 'files', 'relations', 'sources', 'risks', 'now'];
  const PER_COLLECTION_CAP = 20;

  const inboxState = {
    filter: 'all', // 'all' | 'signals' | 'needs_check' | 'comments'
    expandedCols: new Set(),
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function appendDetailText(container, text) {
    if (!text) return;
    if (window.__TK_MARKDOWN__ && typeof window.__TK_MARKDOWN__.renderMarkdown === 'function') {
      const mdEl = window.__TK_MARKDOWN__.renderMarkdown(text, { compact: true });
      mdEl.classList.add('tk-pub-prose');
      container.appendChild(mdEl);
      return;
    }
    container.appendChild(mk('p', 'tk-pub-prose', text));
  }

  function appendContextChips(row, collection, rec, { contextState, onOpenRecord }) {
    if (!window.__TK_NOTE_CONTEXT__ || typeof window.__TK_NOTE_CONTEXT__.renderCompactContextChips !== 'function') {
      return;
    }
    const chips = window.__TK_NOTE_CONTEXT__.renderCompactContextChips({
      collection,
      rec,
      state: contextState,
      onNavigate: onOpenRecord,
    });
    if (chips) row.appendChild(chips);
  }

  function isInteractiveClick(ev) {
    return Boolean(ev && ev.target && typeof ev.target.closest === 'function' && ev.target.closest('a, button'));
  }

  function isReviewDismissed(rec) {
    const rv = rec && rec.properties && rec.properties.review;
    return String((rv && rv.state) || '').toLowerCase() === 'dismissed';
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
    if (collection === 'relations') return String(rec.why || '').trim();
    if (collection === 'files') {
      return String(
        rec.note || (rec.properties && rec.properties.intake && rec.properties.intake.original_name) || '',
      ).trim();
    }
    return String(rec.note || rec.summary || rec.why || rec.definition || '').trim();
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

  function computeInboxSummary({
    feeds = [],
    items = [],
    files = [],
    relations = [],
    sources = [],
    comments = [],
    collections = null,
  } = {}) {
    const openSignals = feeds.filter(isSignalOpen);
    const handledSignals = feeds.filter((f) => !isSignalOpen(f));
    const openComments = comments.filter(isCommentOpen);
    const handledComments = comments.filter((c) => !isCommentOpen(c));

    const { ordered, resolved } = resolveTrustedCollections(collections, { items, files, relations, sources });
    const { foldedEdgesByParent, foldedSourceIds, foldedEdgeIds, foldedEdgeCount } = indexParentsAndCitations(resolved);

    const needsCheck = [];
    const handledNeedsCheck = [];
    const perCollectionCounts = {};

    for (const col of ordered) {
      const list = resolved[col];
      if (!list) continue;
      for (const rec of list) {
        if (!rec || !isNeedsCheck(rec)) continue;
        if (col === 'relations' && foldedEdgeIds.has(rec.id)) continue;
        if (col === 'sources' && foldedSourceIds.has(rec.id)) continue;

        const parentKey = `${col}/${rec.id}`;
        const entry = {
          collection: col,
          rec,
          sourceTag: sourceTagFor(col, rec),
          title: titleFor(col, rec),
          detail: detailFor(col, rec),
          foldedCitations: foldedEdgesByParent[parentKey] ? foldedEdgesByParent[parentKey].length : 0,
        };
        if (isReviewDismissed(rec)) {
          handledNeedsCheck.push(entry);
        } else {
          needsCheck.push(entry);
          perCollectionCounts[col] = (perCollectionCounts[col] || 0) + 1;
        }
      }
    }

    const handledCount = handledSignals.length + handledComments.length + handledNeedsCheck.length;
    return {
      openSignals,
      needsCheck,
      openComments,
      totalOpen: openSignals.length + needsCheck.length + openComments.length,
      foldedEdgeCount,
      foldedEdgesByParent,
      handledCount,
      handledSignals,
      handledComments,
      handledNeedsCheck,
      perCollectionCounts,
    };
  }

  function renderNeedsCheckRow(entry, handlers) {
    const { onAcceptNeedsCheck, onMarkWorkingNeedsCheck, onDismissNeedsCheck, onOpenRecord, contextState } = handlers;
    const row = mk('div', 'tk-pub-card');
    row.style.marginBottom = '8px';
    const rh = mk('div', 'tk-pub-block-head');
    rh.appendChild(mk('strong', '', entry.title));
    const badges = mk('div', 'mm-icon-group');
    badges.appendChild(mk('span', 'mm-badge brand', entry.sourceTag));
    if (entry.foldedCitations > 0) {
      badges.appendChild(
        mk('span', 'mm-badge', `📎 ${entry.foldedCitations} ${entry.foldedCitations === 1 ? 'ref' : 'refs'}`),
      );
    }
    badges.appendChild(mk('span', 'mm-badge warn', 'not checked'));
    rh.appendChild(badges);
    row.appendChild(rh);
    appendDetailText(row, entry.detail);
    appendContextChips(row, entry.collection, entry.rec, { contextState, onOpenRecord });
    const actions = mk('div', 'mm-icon-group');
    actions.style.marginTop = '6px';
    if (onAcceptNeedsCheck) {
      const ab = mk('button', 'mm-icon-btn', '✓ Accept (My Link)');
      ab.type = 'button';
      ab.onclick = (ev) => {
        ev.stopPropagation();
        onAcceptNeedsCheck(entry.collection, entry.rec);
      };
      actions.appendChild(ab);
    }
    if (onMarkWorkingNeedsCheck) {
      const wb = mk('button', 'mm-icon-btn', '⏱ Mark Working (30d)');
      wb.type = 'button';
      wb.onclick = (ev) => {
        ev.stopPropagation();
        onMarkWorkingNeedsCheck(entry.collection, entry.rec);
      };
      actions.appendChild(wb);
    }
    if (onDismissNeedsCheck) {
      const db = mk('button', 'mm-icon-btn', '✕ Dismiss');
      db.type = 'button';
      db.onclick = (ev) => {
        ev.stopPropagation();
        onDismissNeedsCheck(entry.collection, entry.rec);
      };
      actions.appendChild(db);
    }
    row.appendChild(actions);
    row.onclick = (ev) => {
      if (isInteractiveClick(ev)) return;
      if (onOpenRecord) onOpenRecord(entry.collection, entry.rec);
    };
    return row;
  }

  function renderHandledSection(summary, { badgeTone, onRestoreNeedsCheck, onOpenRecord }) {
    if (summary.handledCount === 0) return null;
    const details = mk('details', 'tk-pub-card');
    details.style.marginTop = '14px';
    details.open = false;
    details.appendChild(mk('summary', 'mm-sub', `Handled (${summary.handledCount}) — resolved & dismissed`));

    const wrap = mk('div');
    wrap.style.marginTop = '8px';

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

  function renderReviewInbox(opts) {
    const {
      feeds = [],
      items = [],
      files = [],
      relations = [],
      sources = [],
      comments = [],
      collections = null,
      contextState = null,
      perCollectionCap = PER_COLLECTION_CAP,
      badgeTone = () => 'brand',
      onAddSignal,
      onAddComment,
      onPromoteSignal,
      onDismissSignal,
      onAcceptNeedsCheck,
      onMarkWorkingNeedsCheck,
      onDismissNeedsCheck,
      onRestoreNeedsCheck,
      onResolveComment,
      onOpenRecord,
    } = opts || {};

    const summary = computeInboxSummary({ feeds, items, files, relations, sources, comments, collections });
    const effectiveContextState = contextState || { items, files, relations, sources, feeds, comments, collections };
    const card = mk('section', 'mm-card');

    const head = mk('div', 'mm-section-head');
    const titleWrap = mk('div');
    titleWrap.appendChild(mk('h2', '', 'Review Inbox (📡 Signals · 🔍 Needs Check · 💬 Notes & Actions)'));
    const subParts = [
      'One triage queue for incoming signals, unverified records across trusted collections, and notes.',
    ];
    if (summary.foldedEdgeCount > 0) {
      subParts.push(`${summary.foldedEdgeCount} citation links folded into parent cards.`);
    }
    titleWrap.appendChild(mk('span', 'mm-sub', subParts.join(' ')));
    head.appendChild(titleWrap);

    const bar = mk('div', 'mm-icon-group');
    if (onAddSignal) {
      const sb = mk('button', 'mm-icon-btn active', '+ 📡 Signal');
      sb.type = 'button';
      sb.onclick = () => onAddSignal();
      bar.appendChild(sb);
    }
    for (const [kind, lbl] of [
      ['note', '+ ℹ Note'],
      ['action', '+ ⚡ Action'],
      ['proposal', '+ ✎ Proposal'],
    ]) {
      const b = mk('button', 'mm-icon-btn', lbl);
      b.type = 'button';
      b.onclick = () => onAddComment && onAddComment(kind);
      bar.appendChild(b);
    }
    head.appendChild(bar);
    card.appendChild(head);

    // Filter tabs
    const filterRow = mk('div', 'mm-icon-group');
    filterRow.style.marginBottom = '12px';
    const filters = [
      ['all', `All (${summary.totalOpen})`],
      ['signals', `📡 Signals (${summary.openSignals.length})`],
      ['needs_check', `🔍 Needs Check (${summary.needsCheck.length})`],
      ['comments', `💬 Notes & Actions (${summary.openComments.length})`],
    ];
    for (const [k, lbl] of filters) {
      const fb = mk('button', 'mm-icon-btn' + (inboxState.filter === k ? ' active' : ''), lbl);
      fb.type = 'button';
      fb.onclick = () => {
        inboxState.filter = k;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      filterRow.appendChild(fb);
    }
    card.appendChild(filterRow);

    const showSignals = inboxState.filter === 'all' || inboxState.filter === 'signals';
    const showNeedsCheck = inboxState.filter === 'all' || inboxState.filter === 'needs_check';
    const showComments = inboxState.filter === 'all' || inboxState.filter === 'comments';

    let renderedAny = false;

    // 1. Incoming Signals (open only)
    if (showSignals && summary.openSignals.length > 0) {
      renderedAny = true;
      const sh = mk('h3', 'mm-sub', '📡 Incoming Signals');
      sh.style.margin = '10px 0 6px';
      card.appendChild(sh);
      for (const f of summary.openSignals) {
        const row = mk('div', 'tk-pub-card');
        row.style.marginBottom = '8px';
        const rh = mk('div', 'tk-pub-block-head');
        rh.appendChild(mk('strong', '', '📡 ' + String(f.title || f.name || f.id || 'Signal')));
        const badges = mk('div', 'mm-icon-group');
        if (f.channel || f.source) badges.appendChild(mk('span', 'mm-badge brand', String(f.channel || f.source)));
        badges.appendChild(mk('span', 'mm-badge ' + badgeTone(f.status || 'open'), String(f.status || 'open')));
        rh.appendChild(badges);
        row.appendChild(rh);
        const bodyText = String(f.summary || f.body || f.note || '').trim();
        appendDetailText(row, bodyText);
        appendContextChips(row, 'feeds', f, { contextState: effectiveContextState, onOpenRecord });
        const actions = mk('div', 'mm-icon-group');
        actions.style.marginTop = '6px';
        if (onPromoteSignal) {
          const pb = mk('button', 'mm-icon-btn', '→ Promote to Note');
          pb.type = 'button';
          pb.onclick = (ev) => {
            ev.stopPropagation();
            onPromoteSignal(f);
          };
          actions.appendChild(pb);
        }
        if (onDismissSignal) {
          const db = mk('button', 'mm-icon-btn', '✓ Dismiss');
          db.type = 'button';
          db.onclick = (ev) => {
            ev.stopPropagation();
            onDismissSignal(f);
          };
          actions.appendChild(db);
        }
        row.appendChild(actions);
        row.onclick = (ev) => {
          if (isInteractiveClick(ev)) return;
          if (onOpenRecord) onOpenRecord('feeds', f);
        };
        card.appendChild(row);
      }
    }

    // 2. Needs Check (all TRUSTED_COLLECTIONS, per-collection capped, citations folded)
    if (showNeedsCheck && summary.needsCheck.length > 0) {
      renderedAny = true;
      const nh = mk('h3', 'mm-sub', '🔍 Needs Check — Unverified Records');
      nh.style.margin = '12px 0 4px';
      card.appendChild(nh);
      card.appendChild(
        mk(
          'p',
          'mm-sub',
          'Accept marks "my link". Mark Working trusts for discussion with 30-day fade-to-archive. Dismiss is reversible (permanent Delete stays in the record drawer). Confirming "official" stays in the local host bar (127.0.0.1:8787).',
        ),
      );
      const shownByCol = {};
      const skippedByCol = {};
      const handlers = {
        onAcceptNeedsCheck,
        onMarkWorkingNeedsCheck,
        onDismissNeedsCheck,
        onOpenRecord,
        contextState: effectiveContextState,
      };
      for (const entry of summary.needsCheck) {
        const col = entry.collection;
        const cap = inboxState.expandedCols.has(col) ? Infinity : perCollectionCap;
        const count = shownByCol[col] || 0;
        if (count >= cap) {
          skippedByCol[col] = (skippedByCol[col] || 0) + 1;
          continue;
        }
        shownByCol[col] = count + 1;
        card.appendChild(renderNeedsCheckRow(entry, handlers));
      }
      for (const [col, hidden] of Object.entries(skippedByCol)) {
        const moreBtn = mk('button', 'mm-icon-btn', `Show ${hidden} more in ${col}`);
        moreBtn.type = 'button';
        moreBtn.style.marginBottom = '8px';
        moreBtn.onclick = () => {
          inboxState.expandedCols.add(col);
          if (window.__TK_RERENDER__) window.__TK_RERENDER__();
        };
        card.appendChild(moreBtn);
      }
    }

    // 3. Reader Notes, Actions & Proposals (open only)
    if (showComments && summary.openComments.length > 0) {
      renderedAny = true;
      const ch = mk('h3', 'mm-sub', '💬 Reader Notes, Actions & Proposals');
      ch.style.margin = '12px 0 6px';
      card.appendChild(ch);
      for (const c of summary.openComments) {
        const row = mk('div', 'tk-pub-card');
        row.style.marginBottom = '8px';
        const rh = mk('div', 'tk-pub-block-head');
        rh.appendChild(mk('strong', '', (NOTE_ICON[c.kind] || 'ℹ') + ' ' + (c.itemId || 'General')));
        rh.appendChild(mk('span', 'mm-badge ' + badgeTone(c.status), c.status || 'open'));
        row.appendChild(rh);
        appendDetailText(row, c.body || '');
        appendContextChips(row, 'comments', c, { contextState: effectiveContextState, onOpenRecord });
        if (onResolveComment) {
          const rb = mk('button', 'mm-icon-btn', '✓ Mark Resolved');
          rb.type = 'button';
          rb.style.marginTop = '6px';
          rb.onclick = (ev) => {
            ev.stopPropagation();
            onResolveComment(c);
          };
          row.appendChild(rb);
        }
        row.onclick = (ev) => {
          if (isInteractiveClick(ev)) return;
          if (onOpenRecord) onOpenRecord('comments', c);
        };
        card.appendChild(row);
      }
    }

    if (!renderedAny) {
      card.appendChild(
        mk(
          'p',
          'mm-sub',
          'Inbox clear. Incoming signals, unverified records across trusted collections, and review notes will appear here.',
        ),
      );
    }

    const handledEl = renderHandledSection(summary, { badgeTone, onRestoreNeedsCheck, onOpenRecord });
    if (handledEl) card.appendChild(handledEl);

    return card;
  }

  window.__TK_REVIEW_INBOX__ = {
    computeInboxSummary,
    renderReviewInbox,
    getFilter: () => inboxState.filter,
    setFilter: (f) => {
      inboxState.filter = f;
    },
  };
})();
