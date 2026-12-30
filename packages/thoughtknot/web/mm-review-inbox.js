// Unified Review Inbox: Incoming Signals (feeds), Needs Check (intake files & AI proposals),
// and Reader Notes / Actions / Proposals (comments) in one triage queue.
// Zero innerHTML; respects trust rules (my link in Side Pane, official only through local host Confirm).
(function () {
  const NOTE_ICON = { note: 'ℹ', action: '⚡', proposal: '✎' };
  const CLOSED_SIGNAL_STATES = new Set(['resolved', 'dismissed', 'archived']);

  const inboxState = {
    filter: 'all', // 'all' | 'signals' | 'needs_check' | 'comments'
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

  function isInteractiveClick(ev) {
    return Boolean(ev && ev.target && typeof ev.target.closest === 'function' && ev.target.closest('a, button'));
  }

  function isSignalOpen(rec) {
    const s = String((rec && rec.status) || 'open')
      .trim()
      .toLowerCase();
    return !CLOSED_SIGNAL_STATES.has(s);
  }

  function isNeedsCheck(rec) {
    const t = String((rec && (rec.trust_status || rec.status)) || 'not checked')
      .trim()
      .toLowerCase();
    return t === 'not checked';
  }

  function sourceTagFor(collection, rec) {
    if (collection === 'files') return 'intake file';
    if (collection === 'relations') return 'connector';
    const src = String((rec && rec.control && rec.control.source) || '').toLowerCase();
    if (src === 'intake') return 'intake';
    if (src === 'ai') return 'ai proposal';
    return 'note';
  }

  function computeInboxSummary({ feeds = [], items = [], files = [], relations = [], comments = [] } = {}) {
    const openSignals = feeds.filter(isSignalOpen);
    const needsCheck = [];
    for (const it of items) {
      if (isNeedsCheck(it)) {
        needsCheck.push({
          collection: 'items',
          rec: it,
          sourceTag: sourceTagFor('items', it),
          title: String(it.name || it.title || it.id || 'Untitled note'),
          detail: String(it.note || it.summary || '').trim(),
        });
      }
    }
    for (const f of files) {
      if (isNeedsCheck(f)) {
        needsCheck.push({
          collection: 'files',
          rec: f,
          sourceTag: 'intake file',
          title: String(f.name || f.title || f.id || 'Ingested file'),
          detail: String(
            f.note || (f.properties && f.properties.intake && f.properties.intake.original_name) || '',
          ).trim(),
        });
      }
    }
    for (const r of relations) {
      if (isNeedsCheck(r)) {
        needsCheck.push({
          collection: 'relations',
          rec: r,
          sourceTag: 'connector',
          title: `${r.from || '?'} → ${r.to || '?'} (${r.label || 'relates to'})`,
          detail: String(r.why || '').trim(),
        });
      }
    }
    const openComments = comments.filter((c) => c.status !== 'resolved');
    return {
      openSignals,
      needsCheck,
      openComments,
      totalOpen: openSignals.length + needsCheck.length + openComments.length,
    };
  }

  function renderReviewInbox(opts) {
    const {
      feeds = [],
      items = [],
      files = [],
      relations = [],
      comments = [],
      badgeTone = () => 'brand',
      onAddSignal,
      onAddComment,
      onPromoteSignal,
      onDismissSignal,
      onAcceptNeedsCheck,
      onMarkWorkingNeedsCheck,
      onDismissNeedsCheck,
      onResolveComment,
      onOpenRecord,
    } = opts || {};

    const summary = computeInboxSummary({ feeds, items, files, relations, comments });
    const card = mk('section', 'mm-card');

    const head = mk('div', 'mm-section-head');
    const titleWrap = mk('div');
    titleWrap.appendChild(mk('h2', '', 'Review Inbox (📡 Signals · 🔍 Needs Check · 💬 Notes & Actions)'));
    titleWrap.appendChild(
      mk('span', 'mm-sub', 'One triage queue for incoming signals, unverified intake/AI proposals, and review notes.'),
    );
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

    // 1. Incoming Signals (feeds)
    if (showSignals && feeds.length > 0) {
      renderedAny = true;
      const sh = mk('h3', 'mm-sub', '📡 Incoming Signals');
      sh.style.margin = '10px 0 6px';
      card.appendChild(sh);
      for (const f of feeds) {
        const row = mk('div', 'tk-pub-card');
        row.style.marginBottom = '8px';
        const rh = mk('div', 'tk-pub-block-head');
        const label = '📡 ' + String(f.title || f.name || f.id || 'Signal');
        rh.appendChild(mk('strong', '', label));
        const badges = mk('div', 'mm-icon-group');
        if (f.channel || f.source) badges.appendChild(mk('span', 'mm-badge brand', String(f.channel || f.source)));
        badges.appendChild(mk('span', 'mm-badge ' + badgeTone(f.status || 'open'), String(f.status || 'open')));
        rh.appendChild(badges);
        row.appendChild(rh);
        const bodyText = String(f.summary || f.body || f.note || '').trim();
        appendDetailText(row, bodyText);
        if (isSignalOpen(f)) {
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
        }
        row.onclick = (ev) => {
          if (isInteractiveClick(ev)) return;
          if (onOpenRecord) onOpenRecord('feeds', f);
        };
        card.appendChild(row);
      }
    }

    // 2. Needs Check (not checked intake files, notes, and connectors)
    if (showNeedsCheck && summary.needsCheck.length > 0) {
      renderedAny = true;
      const nh = mk('h3', 'mm-sub', '🔍 Needs Check — Intake Files & AI Proposals');
      nh.style.margin = '12px 0 4px';
      card.appendChild(nh);
      card.appendChild(
        mk(
          'p',
          'mm-sub',
          'Accepting marks an item "my link". Marking "working" trusts it for discussion with a 30-day fade-to-archive expiry. Confirming "official" stays in the local ThoughtKnot host bar (127.0.0.1:8787).',
        ),
      );
      for (const entry of summary.needsCheck) {
        const row = mk('div', 'tk-pub-card');
        row.style.marginBottom = '8px';
        const rh = mk('div', 'tk-pub-block-head');
        rh.appendChild(mk('strong', '', entry.title));
        const badges = mk('div', 'mm-icon-group');
        badges.appendChild(mk('span', 'mm-badge brand', entry.sourceTag));
        badges.appendChild(mk('span', 'mm-badge warn', 'not checked'));
        rh.appendChild(badges);
        row.appendChild(rh);
        appendDetailText(row, entry.detail);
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
        card.appendChild(row);
      }
    }

    // 3. Reader Notes, Actions & Proposals (comments)
    if (showComments && comments.length > 0) {
      renderedAny = true;
      const ch = mk('h3', 'mm-sub', '💬 Reader Notes, Actions & Proposals');
      ch.style.margin = '12px 0 6px';
      card.appendChild(ch);
      for (const c of comments) {
        const row = mk('div', 'tk-pub-card');
        row.style.marginBottom = '8px';
        const rh = mk('div', 'tk-pub-block-head');
        rh.appendChild(mk('strong', '', (NOTE_ICON[c.kind] || 'ℹ') + ' ' + (c.itemId || 'General')));
        rh.appendChild(mk('span', 'mm-badge ' + badgeTone(c.status), c.status || 'open'));
        row.appendChild(rh);
        appendDetailText(row, c.body || '');
        if (c.status !== 'resolved' && onResolveComment) {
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
          'Inbox clear. Incoming signals, unverified intake/AI proposals, and review notes will appear here.',
        ),
      );
    }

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
