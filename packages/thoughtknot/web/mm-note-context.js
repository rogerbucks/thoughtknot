// Zero-dependency, safe DOM Note Context & Provenance card for ThoughtKnot.
// Shows Origin, Related links (with rationale), and Bigger-picture anchors across /app and /.
// Uses strictly document.createElement and textContent — never parses raw HTML strings.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmNoteContext', {
    untitled: 'Untitled',
    watcher: 'Watcher',
    workBackProposal: 'Work-back proposal',
    intake: 'Intake',
    human: 'Human',
    workspace: 'In the app',
    ai: 'AI',
    mcp: 'MCP',
    fastmail: 'Fastmail',
    manual: 'Manual',
    relates: 'relates to',
    workingTrusted: 'Working · Trusted',
    official: 'Official',
    myLink: 'My Link',
    notChecked: 'Not Checked',
    promotedFrom: 'Promoted from: {title}',
    goal: 'Goal',
    area: 'Topic',
    decision: 'Decision',
    milestone: 'Milestone',
    outcome: 'Outcome',
    parent: 'Parent',
    container: 'Container',
    target: 'Target',
    supports: 'Supports',
    topic: 'Topic',
    noteContextProvenance: 'Note context and provenance',
    contextProvenance: 'Context & Provenance',
    noOriginRelated: 'No origin, related links, or parent anchors linked yet.',
    origin: 'Origin',
    open: 'Open {collection}/{id}',
    links: 'Links ({count})',
    biggerPicture: 'Bigger picture',
    from: 'From: {source}',
    source: 'Source: {label}',
    originIs: 'Origin: {source}',
    expires: 'expires {date}',
    linkCount: { one: '{count} link', other: '{count} links' },
    expiryDate: 'Expiry date: {date}',
    viewContextCard: 'View {links} in context card',
    recordContext: 'Record context',
  });

  const SAFE_HTTPS_RE = /^https:\/\/[^\s<>]+$/i;
  const TRUST_TIERS = new Set(['official', 'working', 'my link', 'not checked']);

  const ACTOR_WORDS = {
    watcher_artefact: 'watcher',
    watcher_capture: 'watcher',
    workback_proposal: 'workBackProposal',
    intake: 'intake',
    ai: 'ai',
    agent: 'ai',
    human: 'human',
    user: 'human',
    page: 'workspace',
    ui: 'workspace',
    mcp: 'mcp',
    fastmail: 'fastmail',
    manual: 'manual',
  };
  const actorLabel = (key) => (Object.hasOwn(ACTOR_WORDS, key) ? say(ACTOR_WORDS[key]) : '');

  const HIGHER_LEVEL_COLS = new Set(['goals', 'strategic_goals', 'outcomes', 'decisions', 'milestones', 'areas']);
  /* eslint-disable thoughtknot/words-in-a-list -- compared with what is stored */
  const UPWARD_EDGE_KINDS = new Set([
    'supports',
    'part_of',
    'part of',
    'belongs_to',
    'belongs to',
    'informs',
    'enables',
    'depends_on',
    'depends on',
    'child_of',
    'child of',
  ]);
  /* eslint-enable thoughtknot/words-in-a-list */

  const COLLECTION_KEYS = [
    'topics',
    'items',
    'sources',
    'relations',
    'goals',
    'strategic_goals',
    'outcomes',
    'outcome_specs',
    'now',
    'risks',
    'issues',
    'questions',
    'decisions',
    'files',
    'feeds',
    'comments',
    'schedule',
    'recurring_items',
    'areas',
    'milestones',
    'situations',
    'contracts',
    'assets',
    'people',
    'glossary',
    'plans',
    'pages',
    'containers',
    'placements',
    'workback',
    'nodes',
    'edges',
  ];

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  const setAttr = (el, k, v) => {
    if (el && typeof el.setAttribute === 'function') el.setAttribute(k, String(v));
  };

  const stopEv = (ev) => {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  };

  function escapeHrefMeta(href) {
    return String(href || '')
      .replace(/"/g, '%22')
      .replace(/'/g, '%27')
      .replace(/</g, '%3C')
      .replace(/>/g, '%3E');
  }

  function safeHttpsUrl(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || !SAFE_HTTPS_RE.test(trimmed)) return '';
    if (typeof URL === 'function') {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return '';
        return escapeHrefMeta(parsed.href);
      } catch {
        return '';
      }
    }
    return escapeHrefMeta(trimmed);
  }

  function displayTitle(collection, rec) {
    if (!rec || typeof rec !== 'object') return '';
    if (collection === 'relations' || collection === 'edges') {
      return String(rec.label || rec.kind || rec.id || say('relates'));
    }
    return String(
      rec.title || rec.name || rec.question || rec.term || rec.vendor || rec.id || collection || say('untitled'),
    );
  }

  function defaultBadgeTone(val) {
    const s = String(val || '').toLowerCase();
    if (s === 'official') return 'ok';
    if (s === 'working') return 'info';
    if (s === 'my link') return 'brand';
    if (s === 'not checked') return 'warn';
    return 'brand';
  }

  function normaliseTrust(rec) {
    if (!rec || typeof rec !== 'object') return null;
    const explicit = typeof rec.trust_status === 'string' ? rec.trust_status.trim().toLowerCase() : '';
    const statusVal = typeof rec.status === 'string' ? rec.status.trim().toLowerCase() : '';
    const raw = explicit || (TRUST_TIERS.has(statusVal) ? statusVal : '');
    if (!raw) return null;
    if (raw === 'working') return { raw, label: say('workingTrusted'), tone: 'info' };
    if (raw === 'official') return { raw, label: say('official'), tone: 'ok' };
    if (raw === 'my link') return { raw, label: say('myLink'), tone: 'brand' };
    if (raw === 'not checked') return { raw, label: say('notChecked'), tone: 'warn' };
    return { raw, label: rec.trust_status || raw, tone: 'brand' };
  }

  function formatActor(raw) {
    if (!raw) return { raw: '', label: '' };
    const text =
      typeof raw === 'string'
        ? raw.trim()
        : typeof raw === 'object'
          ? String(raw.name || raw.label || raw.adapter || '').trim()
          : '';
    if (!text) return { raw: '', label: '' };
    const key = text.toLowerCase();
    return { raw: text, label: actorLabel(key) || text };
  }

  function mergeList(target, key, list) {
    if (!Array.isArray(list) || list.length === 0) return;
    if (!target[key]) {
      target[key] = list.slice();
      return;
    }
    const seen = new Set(target[key].map((r) => (r && r.id ? r.id : null)).filter(Boolean));
    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      if (r.id && seen.has(r.id)) continue;
      if (r.id) seen.add(r.id);
      target[key].push(r);
    }
  }

  function gatherCollections(state) {
    const out = {};
    if (!state || typeof state !== 'object') return out;
    for (const key of COLLECTION_KEYS) {
      if (key === 'sources' && Array.isArray(state.allSources) && state.allSources.length > 0) {
        mergeList(out, 'sources', state.allSources);
      }
      if (key === 'relations' && Array.isArray(state.allRelations) && state.allRelations.length > 0) {
        mergeList(out, 'relations', state.allRelations);
      }
      if (Array.isArray(state[key])) mergeList(out, key, state[key]);
    }
    if (state.missionStores && typeof state.missionStores === 'object') {
      for (const [k, list] of Object.entries(state.missionStores)) {
        if (Array.isArray(list)) mergeList(out, k, list);
      }
    }
    if (state.collections && typeof state.collections === 'object') {
      for (const [k, list] of Object.entries(state.collections)) {
        if (Array.isArray(list)) mergeList(out, k, list);
      }
    }
    return out;
  }

  function buildIndex(collections) {
    const byKey = new Map();
    const byId = new Map();
    for (const [col, list] of Object.entries(collections)) {
      if (!Array.isArray(list)) continue;
      for (const rec of list) {
        if (!rec || typeof rec !== 'object' || !rec.id) continue;
        const entry = { collection: col, rec };
        byKey.set(`${col}/${rec.id}`, entry);
        if (!byId.has(rec.id) || (byId.get(rec.id).collection === 'nodes' && col !== 'nodes')) {
          byId.set(rec.id, entry);
        }
      }
    }
    return { byKey, byId };
  }

  function resolveRef(raw, index, preferredCols = []) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (index.byKey.has(trimmed)) {
      const hit = index.byKey.get(trimmed);
      return {
        collection: hit.collection,
        id: hit.rec.id,
        rec: hit.rec,
        title: displayTitle(hit.collection, hit.rec),
      };
    }
    const slashIdx = trimmed.indexOf('/');
    const bareId = slashIdx > 0 ? trimmed.slice(slashIdx + 1) : trimmed;
    const explicitCol = slashIdx > 0 ? trimmed.slice(0, slashIdx) : '';
    for (const col of explicitCol ? [explicitCol] : preferredCols) {
      const hit = index.byKey.get(`${col}/${bareId}`);
      if (hit) {
        return {
          collection: hit.collection,
          id: hit.rec.id,
          rec: hit.rec,
          title: displayTitle(hit.collection, hit.rec),
        };
      }
    }
    if (index.byId.has(bareId)) {
      const hit = index.byId.get(bareId);
      return {
        collection: hit.collection,
        id: hit.rec.id,
        rec: hit.rec,
        title: displayTitle(hit.collection, hit.rec),
      };
    }
    return {
      collection: explicitCol || preferredCols[0] || null,
      id: bareId,
      rec: null,
      title: bareId,
    };
  }

  function collectOrigin(collection, rec, index) {
    const actorRawCandidate = (rec.control && rec.control.source) || rec.created_by_kind || rec.source || '';
    const actorObj = formatActor(actorRawCandidate);

    const references = [];
    const seenRef = new Set();
    const addRef = (ref) => {
      if (!ref) return;
      const dedupKey = `${ref.collection || ''}:${ref.id || ''}:${ref.url || ''}:${ref.label || ''}`;
      if (seenRef.has(dedupKey)) return;
      seenRef.add(dedupKey);
      references.push(ref);
    };

    if (typeof rec.source_id === 'string' && rec.source_id.trim()) {
      const resolved = resolveRef(rec.source_id, index, ['sources', 'files', 'items']);
      if (resolved) {
        const refUrl = resolved.rec ? safeHttpsUrl(resolved.rec.url || resolved.rec.source_url || '') : '';
        addRef({ ...resolved, label: resolved.title, url: refUrl });
      }
    }

    const derivedList = Array.isArray(rec.derived_from)
      ? rec.derived_from
      : typeof rec.derived_from === 'string' && rec.derived_from.trim()
        ? [rec.derived_from]
        : [];
    for (const d of derivedList) {
      if (typeof d !== 'string' || !d.trim()) continue;
      const resolved = resolveRef(d, index, ['sources', 'items', 'files', 'decisions']);
      if (resolved) {
        const refUrl = resolved.rec ? safeHttpsUrl(resolved.rec.url || resolved.rec.source_url || '') : '';
        addRef({ ...resolved, label: resolved.title, url: refUrl });
      }
    }

    const propRef = rec.properties && typeof rec.properties.reference === 'object' ? rec.properties.reference : null;
    if (propRef) {
      const propRefId = propRef.source_id || propRef.id || '';
      const propRefUrl = safeHttpsUrl(propRef.url || propRef.href || '');
      if (propRefId) {
        const resolved = resolveRef(String(propRefId), index, ['sources', 'files', 'items']);
        if (resolved) {
          addRef({
            ...resolved,
            label: String(propRef.title || propRef.name || resolved.title || propRefId),
            url: propRefUrl || (resolved.rec ? safeHttpsUrl(resolved.rec.url || '') : ''),
          });
        }
      } else if (propRef.title || propRef.name || propRef.issuer || propRefUrl) {
        addRef({
          collection: null,
          id: '',
          rec: null,
          label: String(propRef.title || propRef.name || propRef.issuer || propRefUrl),
          url: propRefUrl,
        });
      }
    }

    const promotedRelId = rec.properties && rec.properties.promoted_from_relation;
    if (typeof promotedRelId === 'string' && promotedRelId.trim()) {
      const resolved = resolveRef(promotedRelId, index, ['relations', 'edges']);
      if (resolved) {
        addRef({ ...resolved, label: say('promotedFrom', { title: resolved.title }), url: '' });
      }
    }

    const primaryUrl = safeHttpsUrl(
      rec.url ||
        rec.source_url ||
        rec.reference_url ||
        (rec.properties && rec.properties.url) ||
        (propRef && propRef.url) ||
        '',
    );

    const trust = normaliseTrust(rec);
    const expiresAt = typeof rec.expires_at === 'string' ? rec.expires_at.trim() : '';
    const expiresCue = expiresAt ? say('expires', { date: expiresAt.slice(0, 10) }) : '';
    const hasData = Boolean(actorObj.label || references.length > 0 || primaryUrl || trust || expiresCue);

    return {
      actor: actorObj.label,
      actorRaw: actorObj.raw,
      references,
      url: primaryUrl,
      trust,
      expiresAt,
      expiresCue,
      hasData,
    };
  }

  function matchesRecord(rawRef, collection, recId) {
    if (!rawRef || typeof rawRef !== 'string' || !recId) return false;
    const t = rawRef.trim();
    return t === recId || (collection ? t === `${collection}/${recId}` : false);
  }

  function collectLinks(collection, rec, collections, index) {
    const links = [];
    const seen = new Set();
    const addLink = (entry) => {
      const dedup = entry.id
        ? `edge:${entry.id}:${entry.direction}:${entry.targetId}`
        : `${entry.direction}:${entry.targetCollection || ''}:${entry.targetId}:${entry.label}`;
      if (seen.has(dedup)) return;
      seen.add(dedup);
      links.push(entry);
    };

    const allEdges = [];
    if (Array.isArray(collections.relations)) allEdges.push(...collections.relations);
    if (Array.isArray(collections.edges)) allEdges.push(...collections.edges);

    if (collection === 'relations' || collection === 'edges') {
      const fromRaw = rec.from || rec.from_id || '';
      const toRaw = rec.to || rec.to_id || '';
      if (fromRaw) {
        const resolved = resolveRef(fromRaw, index, ['items', 'sources', 'goals']);
        if (resolved) {
          addLink({
            id: rec.id || '',
            direction: 'in',
            arrow: '←',
            label: 'from',
            why: String(rec.why || rec.rationale || '').trim(),
            targetCollection: resolved.collection,
            targetId: resolved.id,
            targetRec: resolved.rec,
            targetTitle: resolved.title,
          });
        }
      }
      if (toRaw) {
        const resolved = resolveRef(toRaw, index, ['items', 'sources', 'goals']);
        if (resolved) {
          addLink({
            id: rec.id || '',
            direction: 'out',
            arrow: '→',
            label: 'to',
            why: String(rec.why || rec.rationale || '').trim(),
            targetCollection: resolved.collection,
            targetId: resolved.id,
            targetRec: resolved.rec,
            targetTitle: resolved.title,
          });
        }
      }
      return links;
    }

    for (const edge of allEdges) {
      if (!edge || typeof edge !== 'object') continue;
      const fromRaw = edge.from || edge.from_id || '';
      const toRaw = edge.to || edge.to_id || '';
      const isOut = matchesRecord(fromRaw, collection, rec.id);
      const isIn = matchesRecord(toRaw, collection, rec.id);
      if (!isOut && !isIn) continue;

      const label = String(edge.label || edge.kind || say('relates')).trim();
      const why = String(edge.why || edge.rationale || edge.note || '').trim();

      if (isOut && toRaw) {
        const target = resolveRef(toRaw, index, ['items', 'sources', 'goals', 'outcomes', 'decisions']);
        if (target) {
          addLink({
            id: edge.id || '',
            direction: 'out',
            arrow: '→',
            label,
            why,
            targetCollection: target.collection,
            targetId: target.id,
            targetRec: target.rec,
            targetTitle: target.title,
          });
        }
      }
      if (isIn && fromRaw && !(isOut && fromRaw === toRaw)) {
        const target = resolveRef(fromRaw, index, ['items', 'sources', 'goals', 'outcomes', 'decisions']);
        if (target) {
          addLink({
            id: edge.id || '',
            direction: 'in',
            arrow: '←',
            label,
            why,
            targetCollection: target.collection,
            targetId: target.id,
            targetRec: target.rec,
            targetTitle: target.title,
          });
        }
      }
    }
    return links;
  }

  function listContainsId(arr, collection, recId) {
    if (!Array.isArray(arr)) return false;
    return arr.some((v) => typeof v === 'string' && matchesRecord(v, collection, recId));
  }

  function collectBiggerPicture(collection, rec, collections, index, links) {
    const anchors = [];
    const seen = new Set();
    const addAnchor = (roleLabel, resolved, isTopic = false) => {
      if (!resolved || (!resolved.id && !resolved.title)) return;
      if (resolved.id === rec.id && resolved.collection === collection) return;
      const key = `${resolved.collection || roleLabel}:${resolved.id || resolved.title}`;
      if (seen.has(key)) return;
      seen.add(key);
      anchors.push({
        roleLabel,
        isTopic,
        collection: resolved.collection,
        id: resolved.id,
        rec: resolved.rec,
        title: resolved.title,
      });
    };

    const singleFields = [
      ['goal_id', say('goal'), ['goals', 'strategic_goals']],
      ['area_id', say('area'), ['areas', 'topics']],
      ['decision_id', say('decision'), ['decisions']],
      ['milestone_id', say('milestone'), ['milestones', 'schedule']],
      ['outcome_id', say('outcome'), ['outcomes']],
      ['parent_id', say('parent'), ['containers', 'goals', 'outcomes', 'items']],
      ['context_container_id', say('container'), ['containers']],
      ['container_id', say('container'), ['containers']],
      ['target_id', say('target'), ['goals', 'outcomes', 'milestones', 'schedule', 'items']],
    ];
    for (const [field, roleLabel, pref] of singleFields) {
      if (typeof rec[field] === 'string' && rec[field].trim()) {
        addAnchor(roleLabel, resolveRef(rec[field], index, pref));
      }
    }

    const arrayFields = [
      [rec.goal_ids, say('goal'), ['goals', 'strategic_goals']],
      [rec.classification && rec.classification.goal_ids, say('goal'), ['goals', 'strategic_goals']],
      [rec.outcome_ids, say('outcome'), ['outcomes']],
    ];
    for (const [arr, roleLabel, pref] of arrayFields) {
      if (!Array.isArray(arr)) continue;
      for (const id of arr) {
        if (typeof id === 'string' && id.trim()) {
          addAnchor(roleLabel, resolveRef(id, index, pref));
        }
      }
    }

    // Placements linking this record inside a container
    if (Array.isArray(collections.placements)) {
      for (const p of collections.placements) {
        if (!p || typeof p !== 'object') continue;
        const childMatch = matchesRecord(p.child_id, collection, rec.id) || matchesRecord(p.refId, collection, rec.id);
        if (childMatch && typeof p.parent_id === 'string' && p.parent_id.trim()) {
          addAnchor(say('container'), resolveRef(p.parent_id, index, ['containers', 'items', 'nodes']));
        }
      }
    }

    // Higher-level records that link to or depend on this item
    const parentPools = [
      ['goals', say('goal')],
      ['strategic_goals', say('goal')],
      ['outcomes', say('outcome')],
      ['milestones', say('milestone')],
      ['schedule', say('milestone')],
      ['decisions', say('decision')],
    ];
    for (const [poolCol, roleLabel] of parentPools) {
      const list = collections[poolCol];
      if (!Array.isArray(list)) continue;
      for (const p of list) {
        if (!p || typeof p !== 'object' || !p.id || (p.id === rec.id && poolCol === collection)) continue;
        const linked =
          matchesRecord(p.target_id, collection, rec.id) ||
          listContainsId(p.depends_on, collection, rec.id) ||
          listContainsId(p.item_ids, collection, rec.id) ||
          listContainsId(p.goal_ids, collection, rec.id) ||
          listContainsId(p.outcome_ids, collection, rec.id) ||
          listContainsId(p.supports, collection, rec.id) ||
          listContainsId(p.children, collection, rec.id);
        if (linked) {
          addAnchor(roleLabel, {
            collection: poolCol,
            id: p.id,
            rec: p,
            title: displayTitle(poolCol, p),
          });
        }
      }
    }

    // Related edges pointing upward into higher-level records
    for (const link of links) {
      const labelLower = String(link.label || '').toLowerCase();
      if (
        HIGHER_LEVEL_COLS.has(link.targetCollection) ||
        (link.direction === 'out' && UPWARD_EDGE_KINDS.has(labelLower))
      ) {
        const roleLabel =
          link.targetCollection === 'goals' || link.targetCollection === 'strategic_goals'
            ? say('goal')
            : link.targetCollection === 'outcomes'
              ? say('outcome')
              : link.targetCollection === 'decisions'
                ? say('decision')
                : link.targetCollection === 'milestones'
                  ? say('milestone')
                  : link.targetCollection === 'areas'
                    ? say('area')
                    : say('supports');
        addAnchor(roleLabel, {
          collection: link.targetCollection,
          id: link.targetId,
          rec: link.targetRec,
          title: link.targetTitle,
        });
      }
    }

    if (typeof rec.topic === 'string' && rec.topic.trim() && collection !== 'topics') {
      const topicResolved = resolveRef(rec.topic, index, ['topics']);
      addAnchor(
        say('topic'),
        topicResolved || { collection: 'topics', id: rec.topic, rec: null, title: rec.topic },
        true,
      );
    }

    return anchors;
  }

  function computeNoteContext(collection, rec, state) {
    if (!rec || typeof rec !== 'object') {
      return {
        collection: collection || '',
        id: '',
        origin: {
          actor: '',
          actorRaw: '',
          references: [],
          url: '',
          trust: null,
          expiresAt: '',
          expiresCue: '',
          hasData: false,
        },
        links: [],
        biggerPicture: [],
        isEmpty: true,
      };
    }
    const collections = gatherCollections(state);
    const index = buildIndex(collections);
    const origin = collectOrigin(collection, rec, index);
    const links = collectLinks(collection, rec, collections, index);
    const biggerPicture = collectBiggerPicture(collection, rec, collections, index, links);
    const isEmpty = !origin.hasData && links.length === 0 && biggerPicture.length === 0;
    return {
      collection: collection || '',
      id: rec.id || '',
      origin,
      links,
      biggerPicture,
      isEmpty,
    };
  }

  function makeChipOrButton({ label, title, cls, onClick }) {
    if (onClick) {
      const btn = mk('button', cls || 'tk-note-ctx-chip', label);
      btn.type = 'button';
      if (title) btn.title = title;
      btn.onclick = (ev) => {
        stopEv(ev);
        onClick();
      };
      return btn;
    }
    const span = mk('span', cls || 'tk-note-ctx-chip', label);
    if (title) span.title = title;
    return span;
  }

  function renderNoteContextCard({ collection, rec, state, onNavigate, badgeTone = defaultBadgeTone } = {}) {
    const ctx = computeNoteContext(collection, rec, state);
    const card = mk('section', 'tk-note-ctx');
    setAttr(card, 'aria-label', say('noteContextProvenance'));

    const head = mk('div', 'tk-note-ctx-head');
    head.appendChild(mk('span', 'tk-note-ctx-title', say('contextProvenance')));
    card.appendChild(head);

    if (ctx.isEmpty) {
      card.appendChild(mk('p', 'tk-note-ctx-empty', say('noOriginRelated')));
      return card;
    }

    // 1. Origin row
    if (ctx.origin.hasData) {
      const row = mk('div', 'tk-note-ctx-row');
      row.appendChild(mk('span', 'tk-note-ctx-label', say('origin')));
      const val = mk('div', 'tk-note-ctx-values');

      if (ctx.origin.actor) {
        val.appendChild(mk('span', 'mm-badge tk-note-ctx-badge', ctx.origin.actor));
      }
      if (ctx.origin.trust) {
        const tone = typeof badgeTone === 'function' ? badgeTone(ctx.origin.trust.raw) : ctx.origin.trust.tone;
        val.appendChild(mk('span', `mm-badge ${tone} tk-note-ctx-badge`, ctx.origin.trust.label));
      }
      if (ctx.origin.expiresCue) {
        val.appendChild(mk('span', 'mm-badge tk-note-ctx-expiry', ctx.origin.expiresCue));
      }
      for (const ref of ctx.origin.references) {
        if (ref.rec && onNavigate) {
          val.appendChild(
            makeChipOrButton({
              label: ref.label || ref.id,
              title: say('open', { collection: ref.collection, id: ref.id }),
              cls: 'tk-note-ctx-chip is-link',
              onClick: () => onNavigate(ref.collection, ref.rec),
            }),
          );
        } else if (ref.url) {
          const a = mk('a', 'tk-note-ctx-ext-link', ref.label || ref.url);
          setAttr(a, 'href', ref.url);
          setAttr(a, 'target', '_blank');
          setAttr(a, 'rel', 'noopener noreferrer');
          a.onclick = (ev) => stopEv(ev);
          val.appendChild(a);
        } else if (ref.label) {
          val.appendChild(mk('span', 'tk-note-ctx-chip', ref.label));
        }
      }
      if (ctx.origin.url && !ctx.origin.references.some((r) => r.url === ctx.origin.url)) {
        let hostLabel = ctx.origin.url;
        if (typeof URL === 'function') {
          try {
            hostLabel = new URL(ctx.origin.url).hostname;
          } catch {
            hostLabel = ctx.origin.url;
          }
        }
        const a = mk('a', 'tk-note-ctx-ext-link', hostLabel);
        setAttr(a, 'href', ctx.origin.url);
        setAttr(a, 'target', '_blank');
        setAttr(a, 'rel', 'noopener noreferrer');
        a.onclick = (ev) => stopEv(ev);
        val.appendChild(a);
      }

      row.appendChild(val);
      card.appendChild(row);
    }

    // 2. Related links row
    if (ctx.links.length > 0) {
      const row = mk('div', 'tk-note-ctx-row');
      row.appendChild(mk('span', 'tk-note-ctx-label', say('links', { count: ctx.links.length })));
      const list = mk('div', 'tk-note-ctx-link-list');
      for (const link of ctx.links) {
        const item = mk('div', 'tk-note-ctx-link-item');
        const main = mk('div', 'tk-note-ctx-link-main');
        main.appendChild(mk('span', 'tk-note-ctx-arrow', link.arrow));
        main.appendChild(mk('span', 'tk-note-ctx-rel-label', link.label));
        const canNav = Boolean(link.targetRec && onNavigate);
        main.appendChild(
          makeChipOrButton({
            label: link.targetTitle,
            title: canNav ? say('open', { collection: link.targetCollection, id: link.targetId }) : link.targetId,
            cls: canNav ? 'tk-note-ctx-chip is-link' : 'tk-note-ctx-chip',
            onClick: canNav ? () => onNavigate(link.targetCollection, link.targetRec) : null,
          }),
        );
        item.appendChild(main);
        if (link.why) {
          item.appendChild(mk('span', 'tk-note-ctx-why', link.why));
        }
        list.appendChild(item);
      }
      row.appendChild(list);
      card.appendChild(row);
    }

    // 3. Bigger picture row
    if (ctx.biggerPicture.length > 0) {
      const row = mk('div', 'tk-note-ctx-row');
      row.appendChild(mk('span', 'tk-note-ctx-label', say('biggerPicture')));
      const val = mk('div', 'tk-note-ctx-values');
      for (const anchor of ctx.biggerPicture) {
        const canNav = Boolean(anchor.rec && onNavigate);
        val.appendChild(
          makeChipOrButton({
            label: `${anchor.roleLabel}: ${anchor.title}`,
            title: canNav ? say('open', { collection: anchor.collection, id: anchor.id }) : anchor.title,
            cls: canNav ? 'tk-note-ctx-chip is-anchor is-link' : 'tk-note-ctx-chip is-anchor',
            onClick: canNav ? () => onNavigate(anchor.collection, anchor.rec) : null,
          }),
        );
      }
      row.appendChild(val);
      card.appendChild(row);
    }

    return card;
  }

  function renderCompactContextChips({ collection, rec, state, onNavigate } = {}) {
    const ctx = computeNoteContext(collection, rec, state);
    const chips = [];

    // Origin chip (actor or first reference or expiry)
    const firstRef = ctx.origin.references[0] || null;
    if (ctx.origin.actor) {
      chips.push(
        makeChipOrButton({
          label: say('from', { source: ctx.origin.actor }),
          title: firstRef ? say('source', { label: firstRef.label }) : say('originIs', { source: ctx.origin.actor }),
          cls: firstRef && firstRef.rec && onNavigate ? 'tk-ctx-chip is-origin is-link' : 'tk-ctx-chip is-origin',
          onClick: firstRef && firstRef.rec && onNavigate ? () => onNavigate(firstRef.collection, firstRef.rec) : null,
        }),
      );
    } else if (firstRef) {
      chips.push(
        makeChipOrButton({
          label: say('from', { source: firstRef.label }),
          title: firstRef.rec ? say('open', { collection: firstRef.collection, id: firstRef.id }) : firstRef.label,
          cls: firstRef.rec && onNavigate ? 'tk-ctx-chip is-origin is-link' : 'tk-ctx-chip is-origin',
          onClick: firstRef.rec && onNavigate ? () => onNavigate(firstRef.collection, firstRef.rec) : null,
        }),
      );
    }

    if (ctx.origin.expiresCue) {
      chips.push(
        makeChipOrButton({
          label: ctx.origin.expiresCue,
          title: say('expiryDate', { date: ctx.origin.expiresAt || ctx.origin.expiresCue }),
          cls: 'tk-ctx-chip is-expiry',
        }),
      );
    }

    // Bigger picture chip (prefer non-topic anchor over topic)
    const primaryAnchor = ctx.biggerPicture.find((a) => !a.isTopic) || ctx.biggerPicture[0] || null;
    if (primaryAnchor) {
      const canNav = Boolean(primaryAnchor.rec && onNavigate);
      chips.push(
        makeChipOrButton({
          label: `${primaryAnchor.roleLabel}: ${primaryAnchor.title}`,
          title: canNav
            ? say('open', { collection: primaryAnchor.collection, id: primaryAnchor.id })
            : primaryAnchor.title,
          cls: canNav ? 'tk-ctx-chip is-anchor is-link' : 'tk-ctx-chip is-anchor',
          onClick: canNav ? () => onNavigate(primaryAnchor.collection, primaryAnchor.rec) : null,
        }),
      );
    }

    // Link count chip
    if (ctx.links.length > 0) {
      const countText = say('linkCount', { count: ctx.links.length });
      chips.push(
        makeChipOrButton({
          label: `🔗 ${countText}`,
          title: say('viewContextCard', { links: countText }),
          cls: onNavigate && rec ? 'tk-ctx-chip is-links is-link' : 'tk-ctx-chip is-links',
          onClick: onNavigate && rec ? () => onNavigate(collection, rec) : null,
        }),
      );
    }

    if (chips.length === 0) return null;
    const strip = mk('div', 'tk-ctx-chips');
    setAttr(strip, 'aria-label', say('recordContext'));
    for (const chip of chips) strip.appendChild(chip);
    return strip;
  }

  window.__TK_NOTE_CONTEXT__ = {
    computeNoteContext,
    renderNoteContextCard,
    renderCompactContextChips,
  };
})();
