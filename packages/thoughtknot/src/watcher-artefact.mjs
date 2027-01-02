// Flow 2A Artefact Publisher for ThoughtKnot Watchers.
// Writes dated Analysis Artefacts (items/ + Publisher pages/) citing immutable sources/,
// raises High/Critical items to risks/ (also citing sources/) and Review Inbox signals (feeds/).
// Always stamps trust_status = "not checked" so human Confirm remains the only official gate.
import { ensureTopicExists } from './intake-spans.mjs';
import { sha256Hex } from './intake-validate.mjs';
import { citeReference } from './references.mjs';
import { PRIORITY_ORDER } from './watcher-config.mjs';

const PRIORITY_BADGE = Object.freeze({
  critical: 'CRITICAL',
  high: 'HIGH',
  medium: 'MEDIUM',
  low: 'LOW',
  not_applicable: 'NOT APPLICABLE',
});

function countByPriority(assessed) {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, not_applicable: 0 };
  for (const row of assessed) {
    const k = Object.prototype.hasOwnProperty.call(counts, row.priority) ? row.priority : 'not_applicable';
    counts[k] += 1;
  }
  return counts;
}

function buildArtefactMarkdown({ watcher, assessed, quarantined, capturedCount, nowIso, executiveSummary }) {
  const counts = countByPriority(assessed);
  const applicable = assessed.filter((r) => r.applicable);
  const lines = [
    `# ${watcher.name} — Analysis Brief (${nowIso.slice(0, 10)})`,
    '',
    `- **Run time:** ${nowIso}`,
    `- **Captured to \`sources/\`:** ${capturedCount} new`,
    `- **Assessed:** ${assessed.length} · **Applicable:** ${applicable.length} (Critical: ${counts.critical}, High: ${counts.high}, Medium: ${counts.medium}, Low: ${counts.low})`,
    `- **Quarantined by Clean-Room gate:** ${quarantined.length}`,
    `- **Trust status:** \`not checked\` (review in ThoughtKnot before confirming official)`,
    '',
  ];
  if (executiveSummary) {
    lines.push('## Summary', '', executiveSummary, '');
  }
  if (applicable.length > 0) {
    lines.push('## Applicable Findings (Prioritised)', '');
    lines.push('| Priority | Title | Matched Areas / Assets / Stack | Source |');
    lines.push('| --- | --- | --- | --- |');
    for (const row of applicable) {
      const areaLinks = (row.matched_interests || []).map((a) => (a.id ? `[${a.label}](tk:note/${a.id})` : a.label));
      const rawMatched = [...areaLinks, ...row.matched_assets, ...row.matched_keywords].join(', ') || 'General scope';
      const matched = rawMatched.replace(/\|/g, '/').replace(/\s+/g, ' ');
      const safeTitle = String(row.item.title || '')
        .replace(/\|/g, '/')
        .replace(/\s+/g, ' ');
      lines.push(
        `| **${PRIORITY_BADGE[row.priority] || row.priority}** | ${safeTitle} | ${matched} | \`sources/${row.reference_id}\` |`,
      );
    }
    lines.push('');
    for (const row of applicable) {
      const areaLinks = (row.matched_interests || []).map((a) => (a.id ? `[${a.label}](tk:note/${a.id})` : a.label));
      lines.push(`### [${PRIORITY_BADGE[row.priority] || row.priority}] ${row.item.title}`);
      lines.push(
        `- **Source:** \`sources/${row.reference_id}\` (${row.item.issuer || 'Feed'} · ${row.item.published_date || ''})`,
      );
      if (row.item.cve_ids?.length) lines.push(`- **CVEs:** ${row.item.cve_ids.join(', ')}`);
      if (areaLinks.length) lines.push(`- **Matched areas:** ${areaLinks.join(', ')}`);
      lines.push(`- **Why it applies:** ${row.rationale}`);
      if (row.implications) lines.push(`- **Likely implications:** ${row.implications}`);
      if (row.recommended_action) lines.push(`- **Suggested action:** ${row.recommended_action}`);
      if (row.item.summary) lines.push(`- **Excerpt:** ${row.item.summary}`);
      lines.push('');
    }
  } else {
    lines.push('## Applicable Findings', '', 'No newly captured items matched your configured assets or keywords.', '');
  }
  if (quarantined.length > 0) {
    lines.push('## Quarantined Items (Blocked Before Analysis)', '');
    for (const q of quarantined) {
      const safeId =
        String(q.external_id || '')
          .replace(/[^A-Za-z0-9._:-]+/g, '-')
          .slice(0, 80) || 'untrusted-item';
      lines.push(`- **${q.code}:** ${q.reason} (${safeId})`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function savePublisherPageAndPlacements(store, { zone, topic, watcher, artefactId, nowIso }) {
  const pageId = `page-watcher-${watcher.id}`.slice(0, 120);
  const existingPage = store.get(zone, 'pages', pageId);
  const pageRecord = {
    ...(existingPage || {}),
    id: pageId,
    topic,
    title: `${watcher.name} — Analysis Artefact`,
    preset_id: watcher.analysis?.preset_id || 'tufte-doc',
    updated_at: nowIso,
    properties: {
      ...(existingPage?.properties || {}),
      watcher_id: watcher.id,
      latest_artefact_id: artefactId,
    },
    rev: existingPage && typeof existingPage.rev === 'number' ? existingPage.rev + 1 : 1,
  };
  const savedPage = store.save({
    zone,
    collection: 'pages',
    id: pageId,
    record: pageRecord,
    source: 'watcher_artefact',
  });
  if (savedPage.status === 'left_out') return null;

  const plcId = `plc-${sha256Hex(`${pageId}:${artefactId}`).slice(0, 12)}`;
  const existingPlc = store.get(zone, 'placements', plcId);
  const existingPlacements = store.list(zone, 'placements').filter((p) => p && p.page === pageId);
  const maxAt = existingPlacements.reduce((m, p) => Math.max(m, Number(p.at) || 0), 0);
  const plcRecord = {
    ...(existingPlc || {}),
    id: plcId,
    topic,
    page: pageId,
    section: 'analysis',
    at: existingPlc ? existingPlc.at : maxAt + 1,
    el: { c: 'items', id: artefactId },
    rev: existingPlc && typeof existingPlc.rev === 'number' ? existingPlc.rev + 1 : 1,
  };
  store.save({ zone, collection: 'placements', id: plcId, record: plcRecord, source: 'watcher_artefact' });

  const llId = `ll-risks-${watcher.id}`.slice(0, 120);
  const existingLl = store.get(zone, 'livelists', llId);
  const savedLl = store.save({
    zone,
    collection: 'livelists',
    id: llId,
    record: {
      ...(existingLl || {}),
      id: llId,
      topic,
      title: `${watcher.name} — Raised Risks`,
      view: 'table',
      query: `store:risks watcher_id:${watcher.id}`,
      rev: existingLl && typeof existingLl.rev === 'number' ? existingLl.rev + 1 : 1,
    },
    source: 'watcher_artefact',
  });
  const llPlcId = `plc-ll-${sha256Hex(`${pageId}:${llId}`).slice(0, 12)}`;
  const existingLlPlc = store.get(zone, 'placements', llPlcId);
  if (!existingLlPlc && savedLl.status !== 'left_out') {
    store.save({
      zone,
      collection: 'placements',
      id: llPlcId,
      record: {
        id: llPlcId,
        topic,
        page: pageId,
        section: 'risks',
        at: 9999,
        el: { c: 'livelists', id: llId },
        rev: 1,
      },
      source: 'watcher_artefact',
    });
  }
  return savedPage.record;
}

function raiseRiskAndSignal(store, { zone, topic, watcher, row }) {
  const riskThreshold = PRIORITY_ORDER[watcher.analysis?.raise_risks_at || 'high'] ?? PRIORITY_ORDER.high;
  const signalThreshold = PRIORITY_ORDER[watcher.analysis?.raise_signals_at || 'medium'] ?? PRIORITY_ORDER.medium;
  const score = PRIORITY_ORDER[row.priority] ?? 0;
  let risk = null;
  let signal = null;

  if (row.applicable && score >= riskThreshold) {
    const riskId = `risk-${sha256Hex(`${watcher.id}:${row.reference_id}`).slice(0, 12)}`;
    const existingRisk = store.get(zone, 'risks', riskId);
    const savedRisk = store.save({
      zone,
      collection: 'risks',
      id: riskId,
      record: {
        ...(existingRisk || {}),
        id: riskId,
        topic,
        title: `[${PRIORITY_BADGE[row.priority]}] ${row.item.title}`.slice(0, 220),
        name: `[${PRIORITY_BADGE[row.priority]}] ${row.item.title}`.slice(0, 220),
        severity: row.priority,
        status: existingRisk?.status || 'open',
        trust_status: 'not checked',
        watcher_id: watcher.id,
        note: [row.rationale, row.implications || '', row.recommended_action || ''].filter(Boolean).join('\n').trim(),
        properties: {
          ...(existingRisk?.properties || {}),
          watcher_id: watcher.id,
          source_ref_id: row.reference_id,
          cve_ids: row.item.cve_ids || [],
          matched_assets: row.matched_assets,
          matched_interests: (row.matched_interests || []).map((a) => ({
            id: a.id,
            label: a.label,
            action_tier: a.action_tier,
          })),
          ...(row.implications ? { implications: row.implications } : {}),
        },
      },
      source: 'watcher_artefact',
    });
    if (savedRisk.status !== 'left_out') {
      citeReference(store, {
        zone,
        referenceId: row.reference_id,
        targetCollection: 'risks',
        targetId: riskId,
        topic,
        quote: String(row.item.summary || '').slice(0, 400),
        why: row.rationale,
        source: 'watcher_artefact',
      });
      risk = savedRisk.record;
    }
  }

  if (row.applicable && score >= signalThreshold) {
    const sigId = `sig-${sha256Hex(`${watcher.id}:${row.reference_id}`).slice(0, 12)}`;
    const existingSig = store.get(zone, 'feeds', sigId);
    const savedSig = store.save({
      zone,
      collection: 'feeds',
      id: sigId,
      record: {
        ...(existingSig || {}),
        id: sigId,
        topic,
        title: `[${PRIORITY_BADGE[row.priority]}] ${row.item.title}`.slice(0, 220),
        channel: watcher.name,
        source: `sources/${row.reference_id}`,
        status: existingSig?.status || 'open',
        summary: `${row.rationale} (sources/${row.reference_id})`,
        properties: {
          ...(existingSig?.properties || {}),
          watcher_id: watcher.id,
          priority: row.priority,
          source_ref_id: row.reference_id,
        },
        rev: existingSig && typeof existingSig.rev === 'number' ? existingSig.rev + 1 : 1,
      },
      source: 'watcher_artefact',
    });
    if (savedSig.status !== 'left_out') signal = savedSig.record;
  }

  return { risk, signal };
}

export function publishWatcherArtefact(
  store,
  {
    zone = 'research',
    watcher,
    assessed = [],
    quarantined = [],
    capturedCount = 0,
    nowIso = new Date().toISOString(),
    executiveSummary = '',
  },
) {
  const topic = watcher.topic || 'workspace-main';
  ensureTopicExists(store, zone, topic);
  const sorted = assessed.slice().sort((a, b) => (PRIORITY_ORDER[b.priority] || 0) - (PRIORITY_ORDER[a.priority] || 0));
  const counts = countByPriority(sorted);
  const dateStamp = nowIso.slice(0, 10).replace(/-/g, '');
  const fingerprint = sha256Hex(
    `${watcher.id}:${dateStamp}:${sorted.map((r) => r.reference_id).join(',')}:${quarantined.length}`,
  ).slice(0, 8);
  const artefactId = `artefact-${watcher.id.slice(0, 40)}-${dateStamp}-${fingerprint}`;
  const existing = store.get(zone, 'items', artefactId);
  const note = buildArtefactMarkdown({
    watcher,
    assessed: sorted,
    quarantined,
    capturedCount,
    nowIso,
    executiveSummary,
  });

  const savedArtefact = store.save({
    zone,
    collection: 'items',
    id: artefactId,
    record: {
      ...(existing || {}),
      id: artefactId,
      topic,
      kind: 'analysis_artefact',
      name: `${watcher.name} — Analysis (${nowIso.slice(0, 10)})`,
      title: `${watcher.name} — Analysis (${nowIso.slice(0, 10)})`,
      note,
      trust_status: 'not checked',
      status: 'not checked',
      rev: existing && typeof existing.rev === 'number' ? existing.rev + 1 : 1,
      properties: {
        display_keys: ['artefact.watcher_id', 'artefact.applicable_count', 'artefact.quarantined_count'],
        artefact: {
          watcher_id: watcher.id,
          watcher_name: watcher.name,
          run_at: nowIso,
          analysis_mode: watcher.analysis?.mode || 'deterministic',
          captured_count: capturedCount,
          assessed_count: sorted.length,
          applicable_count: sorted.filter((r) => r.applicable).length,
          quarantined_count: quarantined.length,
          priority_counts: counts,
          source_ids: sorted.map((r) => r.reference_id),
        },
      },
    },
    source: 'watcher_artefact',
  });

  if (savedArtefact.status === 'left_out') return null;

  let citedCount = 0;
  const risksCreated = [];
  const signalsCreated = [];
  for (const row of sorted) {
    if (!row.reference_id) continue;
    citeReference(store, {
      zone,
      referenceId: row.reference_id,
      targetCollection: 'items',
      targetId: artefactId,
      topic,
      quote: String(row.item.summary || '').slice(0, 400),
      why: `${PRIORITY_BADGE[row.priority] || row.priority}: ${row.rationale}`,
      source: 'watcher_artefact',
    });
    citedCount += 1;
    const raised = raiseRiskAndSignal(store, { zone, topic, watcher, row });
    if (raised.risk) risksCreated.push(raised.risk.id);
    if (raised.signal) signalsCreated.push(raised.signal.id);
  }

  const page = savePublisherPageAndPlacements(store, { zone, topic, watcher, artefactId, nowIso });
  if (zone === 'research') store.rebuildIndex('research');

  return {
    artefact: savedArtefact.record,
    page,
    cited_count: citedCount,
    risks_created: risksCreated,
    signals_created: signalsCreated,
    priority_counts: counts,
  };
}
