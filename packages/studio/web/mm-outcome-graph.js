// Shared generic outcome hierarchy classifier and parent resolver for ThoughtKnot Mission Studio.
// Zero hardcoded personal IDs, names, or labels; derives primary/sub roles, non-crossing Band 1 order,
// primary-to-primary feeds_into edges, and parent targets purely from record metadata.
(function () {
  function normFeeds(rec) {
    if (!rec || typeof rec !== 'object') return [];
    if (Array.isArray(rec.feeds_into)) return rec.feeds_into.map((x) => String(x || '').trim()).filter(Boolean);
    if (rec.feeds_into) return [String(rec.feeds_into).trim()].filter(Boolean);
    return [];
  }

  function normStrings(val) {
    if (!val) return [];
    const arr = Array.isArray(val) ? val : [val];
    return arr.map((x) => String(x || '').trim()).filter(Boolean);
  }

  function classifyOutcomes(outcomes = [], pillars = []) {
    const list = Array.isArray(outcomes) ? outcomes.filter((o) => o && typeof o === 'object') : [];
    const byId = new Map();
    for (const o of list) {
      if (o.id) byId.set(String(o.id), o);
    }

    // 1. Distinguish primary vs sub outcomes:
    //    Prefer explicit `level` ("primary" / "sub") when present; fall back to `feeds_into` only when no `level` is set.
    const hasExplicitLevel = list.some((o) => {
      const lv = String(o.level || '')
        .trim()
        .toLowerCase();
      return lv === 'primary' || lv === 'sub';
    });

    let primary;
    let sub;
    if (hasExplicitLevel) {
      primary = list.filter(
        (o) =>
          String(o.level || '')
            .trim()
            .toLowerCase() !== 'sub',
      );
      sub = list.filter(
        (o) =>
          String(o.level || '')
            .trim()
            .toLowerCase() === 'sub',
      );
    } else {
      const roots = list.filter((o) => normFeeds(o).length === 0);
      if (roots.length > 0 && roots.length < list.length) {
        primary = roots;
        sub = list.filter((o) => normFeeds(o).length > 0);
      } else {
        primary = list.slice();
        sub = [];
      }
    }

    const primaryIds = new Set(primary.map((o) => String(o.id || '')));
    const parentOf = new Map();
    for (const o of list) {
      const feeds = normFeeds(o);
      if (o.id && feeds.length) parentOf.set(String(o.id), feeds[0]);
    }

    const resolvePrimaryParent = (id) => {
      let cur = String(id || '');
      const seen = new Set();
      while (cur && !seen.has(cur)) {
        if (primaryIds.has(cur)) return cur;
        seen.add(cur);
        cur = parentOf.get(cur) || '';
      }
      return '';
    };

    // 2. Collect primary -> primary feeds_into edges and count sub-missions / pillar ownership per primary.
    const primaryEdges = [];
    const incomingPrimary = new Map();
    const outgoingPrimary = new Map();
    for (const o of primary) {
      const oid = String(o.id || '');
      for (const target of normFeeds(o)) {
        if (target && target !== oid && primaryIds.has(target)) {
          primaryEdges.push({ from: oid, to: target });
          if (!incomingPrimary.has(target)) incomingPrimary.set(target, []);
          incomingPrimary.get(target).push(oid);
          if (!outgoingPrimary.has(oid)) outgoingPrimary.set(oid, []);
          outgoingPrimary.get(oid).push(target);
        }
      }
    }

    const subTargetCounts = new Map();
    for (const sm of sub) {
      const pid = resolvePrimaryParent(parentOf.get(String(sm.id || '')) || '');
      if (pid) subTargetCounts.set(pid, (subTargetCounts.get(pid) || 0) + 1);
    }

    const pillarIds = new Set(
      (Array.isArray(pillars) ? pillars : []).map((p) => String((p && (p.id || p.pillar_id)) || '')).filter(Boolean),
    );
    const pillarOwners = new Set();
    for (const o of primary) {
      const lp = normStrings(o.linked_pillars);
      if (lp.length && (pillarIds.size === 0 || lp.some((pid) => pillarIds.has(pid)))) {
        pillarOwners.add(String(o.id || ''));
      }
    }

    // 3. Non-crossing Band 1 ordering:
    //    [standalone primaries] + [left feeders -> hub <- right feeders (with sub-missions/pillars)]
    //    Preserves input order within each bucket so layouts are deterministic and zero-crossing.
    const hubs = primary.filter((o) => (incomingPrimary.get(String(o.id || '')) || []).length > 0);
    const hubIds = new Set(hubs.map((o) => String(o.id || '')));
    const orderedPrimary = [];
    const placed = new Set();
    const pushUnique = (o) => {
      if (!o) return;
      const oid = String(o.id || '');
      if (placed.has(oid)) return;
      placed.add(oid);
      orderedPrimary.push(o);
    };

    if (hubs.length > 0) {
      // Standalone primaries (neither hub nor feeding a hub) go on the far left.
      for (const o of primary) {
        const oid = String(o.id || '');
        if (!hubIds.has(oid) && !(outgoingPrimary.get(oid) || []).length) {
          pushUnique(o);
        }
      }
      for (const hub of hubs) {
        const hid = String(hub.id || '');
        const feeders = (incomingPrimary.get(hid) || [])
          .map((fid) => byId.get(fid))
          .filter((f) => f && !placed.has(String(f.id || '')));
        const rightFeeders = feeders.filter((f) => {
          const fid = String(f.id || '');
          return (subTargetCounts.get(fid) || 0) > 0 || pillarOwners.has(fid);
        });
        const leftFeeders = feeders.filter((f) => !rightFeeders.includes(f));
        for (const lf of leftFeeders) pushUnique(lf);
        pushUnique(hub);
        for (const rf of rightFeeders) pushUnique(rf);
      }
      for (const o of primary) pushUnique(o);
    } else {
      for (const o of primary) pushUnique(o);
    }

    const subTargetIds = Array.from(subTargetCounts.keys());
    const pillarTargetIds = pillarOwners.size > 0 ? Array.from(pillarOwners) : subTargetIds.slice();

    return {
      primary,
      orderedPrimary,
      sub,
      primaryEdges,
      parentOf,
      resolvePrimaryParent,
      subTargetIds,
      pillarTargetIds,
    };
  }

  window.__TK_OUTCOME_GRAPH__ = {
    classifyOutcomes,
  };
})();
