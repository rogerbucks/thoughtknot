// Pure deterministic work-back planning engine (zero external deps, zero Node built-ins).
// Safe for both Node ESM imports and direct browser/MCP App HTML inlining.
import {
  WB_GOAL_STORES,
  WB_MET,
  buildWorkbackGraph,
  classifyWorkbackReadiness,
  wbAddDays,
  wbAddTo,
  wbDiffDays,
  wbIsoDate,
  wbNormNode,
  wbStr,
} from './workback-graph.mjs';

export { buildWorkbackGraph, classifyWorkbackReadiness };

function traceGoalChain(goal, graph, deadline) {
  const [visited, stack, reach] = [new Set(), new Set(), new Set([goal.id])];
  const [lf, ls] = [new Map(), new Map()];
  const [edges, cycles] = [[], []];
  if (deadline) {
    lf.set(goal.id, deadline);
    ls.set(goal.id, wbAddDays(deadline, -goal.durationDays));
  }
  const walk = (id) => {
    visited.add(id);
    stack.add(id);
    const pStart = ls.get(id) || '';
    for (const pid of graph.prereqsOf.get(id) || []) {
      edges.push({ from: pid, to: id });
      if (stack.has(pid)) {
        cycles.push({ from: pid, to: id });
        continue;
      }
      reach.add(pid);
      const pn = graph.nodesById.get(pid);
      if (pStart && (!lf.has(pid) || pStart < lf.get(pid))) {
        lf.set(pid, pStart);
        ls.set(pid, wbAddDays(pStart, -(pn?.durationDays || 1)));
      } else if (!pStart && pn?.due && !lf.has(pid)) {
        lf.set(pid, pn.due);
        ls.set(pid, wbAddDays(pn.due, -pn.durationDays));
      }
      if (!visited.has(pid)) walk(pid);
    }
    stack.delete(id);
  };
  walk(goal.id);

  const memo = new Map();
  const longest = (id, on) => {
    if (memo.has(id)) return memo.get(id);
    const n = graph.nodesById.get(id);
    if (!n || WB_MET.has(n.status)) return { days: 0, path: [], cyc: false };
    on.add(id);
    let best = { days: 0, path: [], cyc: false };
    let cyc = false;
    for (const pid of graph.prereqsOf.get(id) || []) {
      if (on.has(pid)) {
        cyc = true;
        continue;
      }
      const sub = longest(pid, on);
      if (sub.cyc) cyc = true;
      if (sub.days > best.days || (sub.days === best.days && sub.path.length > best.path.length)) best = sub;
    }
    on.delete(id);
    const res = { days: best.days + n.durationDays, path: [...best.path, id], cyc };
    if (!cyc) memo.set(id, res);
    return res;
  };
  const crit = longest(goal.id, new Set());
  return {
    goalId: goal.id,
    deadline: deadline || '',
    nodeIds: [...reach],
    edges,
    cycles,
    criticalPath: crit.path,
    criticalDays: crit.days,
    lf,
    ls,
  };
}

function findMultiGoalFindings(targets, chains, graph, nodeMap, criticalIds, derived) {
  const targetSet = new Set(targets.map((t) => t.id));
  const goalUsers = new Map();
  for (const ch of chains) for (const nid of ch.nodeIds) if (!targetSet.has(nid)) wbAddTo(goalUsers, nid, ch.goalId);
  const titleOf = (id) => graph.nodesById.get(id)?.title || id;

  const sharedPrerequisites = [...goalUsers.entries()]
    .filter(([nid, gs]) => gs.size >= 2 && nodeMap.get(nid)?.readiness.state !== 'met')
    .map(([nid, gs]) => {
      const n = nodeMap.get(nid);
      const ids = [...gs];
      return {
        id: nid,
        store: n.store,
        title: n.title,
        readiness: n.readiness.state,
        unlocksGoalIds: ids,
        unlocksCount: ids.length,
        label: `Unlocks ${ids.length} goals: ${ids.map(titleOf).join(', ')}`,
      };
    })
    .sort((a, b) => b.unlocksCount - a.unlocksCount || Number(criticalIds.has(b.id)) - Number(criticalIds.has(a.id)));

  const conflicts = graph.contradictEdges
    .filter((ce) => nodeMap.has(ce.from) || nodeMap.has(ce.to))
    .map((ce) => ({
      kind: 'contradiction',
      nodeIds: [ce.from, ce.to],
      label: `Conflict: "${titleOf(ce.from)}" contradicts "${titleOf(ce.to)}"${ce.why ? ` (${ce.why})` : ''}`,
    }));

  const byOwner = new Map();
  for (const n of nodeMap.values()) {
    const anchor = n.latestStart || n.due || n.latestFinish;
    if (
      n.readiness.state !== 'met' &&
      n.owner &&
      anchor &&
      (n.effort === 'high' || n.durationDays >= 5 || criticalIds.has(n.id))
    ) {
      wbAddTo(byOwner, n.owner, n);
    }
  }
  for (const [owner, set] of byOwner) {
    const list = [...set].sort((a, b) => (a.latestStart || a.due).localeCompare(b.latestStart || b.due));
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const dA = list[i].latestStart || list[i].due || list[i].latestFinish;
        const dB = list[j].latestStart || list[j].due || list[j].latestFinish;
        const gap = Math.abs(wbDiffDays(dA, dB) ?? 999);
        if (gap <= 6) {
          conflicts.push({
            kind: 'owner_clash',
            owner,
            nodeIds: [list[i].id, list[j].id],
            windowDays: gap,
            label: `Owner crunch: ${owner} has "${list[i].title}" and "${list[j].title}" within ${gap + 1} day(s)`,
          });
        }
      }
    }
  }

  const crunches = new Set();
  for (const e of Array.isArray(derived?.spend_plan?.crunch_months) ? derived.spend_plan.crunch_months : []) {
    const m = /^(\d{4}-\d{2})/.exec(typeof e === 'string' ? e : wbStr(e?.month || e?.period || e?.date));
    if (m) crunches.add(m[1]);
  }
  for (const n of nodeMap.values()) {
    if (!crunches.size || n.readiness.state === 'met') continue;
    for (const mo of new Set([n.latestFinish, n.due, n.latestStart].map((d) => (d || '').slice(0, 7)))) {
      if (mo && crunches.has(mo))
        conflicts.push({
          kind: 'cashflow_crunch',
          month: mo,
          nodeIds: [n.id],
          label: `Cashflow crunch overlap: "${n.title}" falls in ${mo}`,
        });
    }
  }

  const reinforcements = graph.supportsEdges
    .filter((e) => targetSet.has(e.from) && targetSet.has(e.to))
    .map((e) => ({
      kind: 'reinforcement',
      from: e.from,
      to: e.to,
      type: e.type,
      label: `"${titleOf(e.from)}" ${e.type} "${titleOf(e.to)}"`,
    }));

  return { sharedPrerequisites, conflicts, reinforcements };
}

function buildAdviceAndProposals(nodes, sharedPrereqs, criticalIds, goalUsers, today) {
  const sharedById = new Map(sharedPrereqs.map((s) => [s.id, s]));
  const adviceByCategory = { unblock_first: [], high_leverage: [], critical_path: [], clarify_unknowns: [] };
  const proposals = [];
  const pushAdv = (cat, categoryLabel, n, reason, goalIds) =>
    adviceByCategory[cat].push({
      id: n.id,
      store: n.store,
      title: n.title,
      reason,
      category: cat,
      categoryLabel,
      goalIds,
    });
  const pushProp = (n, kind, title, why) =>
    proposals.push({
      id: `wb-prop-${kind}-${n.id}`,
      store: 'now',
      proposal_kind: kind,
      target_id: n.id,
      goal_ids: goalUsers.get(n.id) || [],
      title,
      summary: why,
      why,
      owner: n.owner || '',
      due: n.latestStart || n.due || '',
      status: 'open',
      trust_status: 'not checked',
      source: 'workback_proposal',
    });

  for (const n of nodes) {
    const gIds = goalUsers.get(n.id) || [];
    const st = n.readiness.state;
    const reason = n.readiness.reasons.join('; ');
    if (st === 'blocked') {
      pushAdv('unblock_first', 'Unblock First', n, reason, gIds);
      pushProp(n, 'unblock', `Unblock: ${n.title}`, `Resolve blocker so backward path stays clear (${reason}).`);
    } else if (sharedById.has(n.id)) {
      pushAdv('high_leverage', 'High-Leverage', n, sharedById.get(n.id).label, sharedById.get(n.id).unlocksGoalIds);
    } else if (st === 'unknown') {
      pushAdv('clarify_unknowns', 'Clarify Unknowns', n, reason, gIds);
      pushProp(n, 'clarify', `Clarify: ${n.title}`, `Confirm missing facts, owner, or target date (${reason}).`);
    } else if (criticalIds.has(n.id) && (st === 'actionable' || st === 'gap')) {
      const when = n.overdue
        ? `Overdue since ${n.latestStart || n.due}`
        : n.latestStart
          ? `Start by ${n.latestStart}`
          : 'On critical path';
      pushAdv('critical_path', 'Critical Path', n, `${when} (${n.readiness.label})`, gIds);
    }
    if (st !== 'met' && WB_GOAL_STORES.includes(n.store) && !n.due) {
      pushAdv('clarify_unknowns', 'Clarify Unknowns', n, 'Goal has no target date for backward scheduling', [n.id]);
      pushProp(
        n,
        'set_deadline',
        `Set target date for: ${n.title}`,
        `Add a target date as of ${today} to compute latest-start windows.`,
      );
    }
  }
  return { adviceByCategory, nextSteps: Object.values(adviceByCategory).flat(), proposals };
}

function enrichReachableNodes(reach, graph, targets, gFin, gStart, criticalIds, todayIso) {
  const nodeMap = new Map();
  const readiness = { met: [], actionable: [], gap: [], blocked: [], unknown: [] };
  const gaps = { missingDates: [], missingOwners: [], missingPrereqs: [] };
  for (const nid of reach) {
    const base = graph.nodesById.get(nid) || targets.find((t) => t.id === nid);
    if (!base) continue;
    const blockerIds = [...(graph.blockersOf.get(nid) || [])];
    const prereqIds = [...(graph.prereqsOf.get(nid) || [])];
    const unmetPrereqIds = prereqIds.filter((pid) => !WB_MET.has(graph.nodesById.get(pid)?.status));
    const cls = classifyWorkbackReadiness(base, { blockerIds, unmetPrereqIds, today: todayIso });
    const latestFinish = gFin.get(nid) || base.due || '';
    const latestStart = gStart.get(nid) || (latestFinish ? wbAddDays(latestFinish, -base.durationDays) : '');
    const slackDays = latestStart ? wbDiffDays(todayIso, latestStart) : null;
    const overdue = Boolean(
      cls.state !== 'met' && ((latestStart && latestStart < todayIso) || (latestFinish && latestFinish < todayIso)),
    );
    nodeMap.set(nid, {
      ...base,
      prereqIds,
      blockerIds,
      unmetPrereqIds,
      readiness: cls,
      latestFinish,
      latestStart,
      slackDays,
      overdue,
      tightWindow: Boolean(cls.state !== 'met' && !overdue && slackDays !== null && slackDays <= 3),
      onCriticalPath: criticalIds.has(nid),
    });
    readiness[cls.state].push(nid);
    if (cls.state !== 'met') {
      if (!base.due && !latestFinish) gaps.missingDates.push(nid);
      if (!base.owner) gaps.missingOwners.push(nid);
      if (unmetPrereqIds.length) gaps.missingPrereqs.push(nid);
    }
  }
  return { nodeMap, readiness, gaps };
}

export function computeWorkbackPlan({
  goalIds = [],
  stores = {},
  relations = [],
  targetDates = {},
  today = new Date().toISOString().slice(0, 10),
  derived = null,
} = {}) {
  const todayIso = wbIsoDate(today) || new Date().toISOString().slice(0, 10);
  const graph = buildWorkbackGraph({ stores, relations });
  const explicit =
    Array.isArray(goalIds) && goalIds.length
      ? goalIds.map((id) => graph.nodesById.get(wbStr(id))).filter(Boolean)
      : null;
  const active = graph.nodes.filter((n) => WB_GOAL_STORES.includes(n.store) && !WB_MET.has(n.status));
  const areaFallback = [...graph.areaGroups.keys()].map((area) =>
    wbNormNode({ id: `area:${area}`, title: area, status: 'active', area }, 'area'),
  );
  const targets = explicit || (active.length ? active : areaFallback);
  const chains = [];
  const cycles = [];
  const criticalIds = new Set();
  const edgeMap = new Map();
  const [gFin, gStart, goalUsers] = [new Map(), new Map(), new Map()];
  for (const g of targets) {
    const ch = traceGoalChain(g, graph, wbIsoDate(targetDates?.[g.id]) || g.due || '');
    const { goalId, deadline, nodeIds, edges, criticalPath, criticalDays } = ch;
    chains.push({ goalId, deadline, nodeIds, edges, criticalPath, criticalDays });
    for (const e of edges) edgeMap.set(`${e.from}->${e.to}`, e);
    cycles.push(...ch.cycles);
    for (const cid of criticalPath) criticalIds.add(cid);
    for (const nid of nodeIds) wbAddTo(goalUsers, nid, g.id);
    for (const [k, v] of ch.lf) if (!gFin.has(k) || v < gFin.get(k)) gFin.set(k, v);
    for (const [k, v] of ch.ls) if (!gStart.has(k) || v < gStart.get(k)) gStart.set(k, v);
  }
  const reach = new Set(chains.flatMap((c) => c.nodeIds));
  for (const nid of [...reach]) for (const bid of graph.blockersOf.get(nid) || []) reach.add(bid);
  const { nodeMap, readiness, gaps } = enrichReachableNodes(reach, graph, targets, gFin, gStart, criticalIds, todayIso);
  const nodes = [...nodeMap.values()];
  const goalUserArrays = new Map([...goalUsers.entries()].map(([k, s]) => [k, [...s]]));
  const align =
    targets.length >= 2
      ? findMultiGoalFindings(targets, chains, graph, nodeMap, criticalIds, derived)
      : { sharedPrerequisites: [], conflicts: [], reinforcements: [] };
  const advice = buildAdviceAndProposals(nodes, align.sharedPrerequisites, criticalIds, goalUserArrays, todayIso);
  const mappedTargets = targets.map((t) => ({
    id: t.id,
    store: t.store,
    title: t.title,
    due: wbIsoDate(targetDates?.[t.id]) || t.due || '',
  }));
  const counts = Object.fromEntries(Object.entries(readiness).map(([k, v]) => [k, v.length]));
  return {
    today: todayIso,
    targets: mappedTargets,
    goals: targets.map((t) => t.id),
    chains,
    nodes,
    edges: [...edgeMap.values()],
    cycles,
    criticalPathIds: [...criticalIds],
    ...align,
    readiness: { counts, ...readiness },
    gaps,
    ...advice,
  };
}

export function formatWorkbackSummary(plan) {
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  const c = plan.readiness.counts;
  const targetText = plan.targets.map((t) => `${t.title}${t.due ? ` (due ${t.due})` : ''}`).join(', ') || 'none';
  const lines = [
    `# Work-Back Plan (as of ${plan.today})`,
    `**Targets (${plan.targets.length}):** ${targetText}`,
    `**Readiness:** ${c.met} met · ${c.actionable} ready now · ${c.gap} gap · ${c.blocked} blocked · ${c.unknown} unknown`,
  ];
  const pushSec = (head, items) => items.length && lines.push('', head, ...items);
  if (plan.criticalPathIds.length)
    lines.push(`**Critical Path:** ${plan.criticalPathIds.map((id) => byId.get(id)?.title || id).join(' → ')}`);
  pushSec(
    '## Shared Prerequisites (High Leverage)',
    plan.sharedPrerequisites.map((s) => `- ${s.title} — ${s.label}`),
  );
  pushSec(
    '## Conflicts & Clashes',
    plan.conflicts.map((cf) => `- ${cf.label}`),
  );
  pushSec(
    '## Reinforcements',
    plan.reinforcements.map((rf) => `- ${rf.label}`),
  );
  pushSec(
    '## Recommended Next Steps',
    plan.nextSteps.slice(0, 12).map((ns) => `- [${ns.categoryLabel}] ${ns.title}: ${ns.reason}`),
  );
  if (plan.proposals.length)
    lines.push(
      '',
      `_Generated ${plan.proposals.length} reviewable proposal(s) (trust_status: "not checked" — not applied automatically)._`,
    );
  return lines.join('\n');
}
