// Deterministic SSVC-style applicability and priority triage for ThoughtKnot Watchers.
// Matches captured advisories against logged Areas of Interest notes, `assets`, and stack keywords.
import { PRIORITY_ORDER } from './watcher-config.mjs';
import { buildDeterministicImplications, matchAreasOfInterest } from './watcher-interests.mjs';

const HIGH_SEVERITY_RE =
  /\b(?:critical|remote code execution|rce|zero[- ]day|0-day|cvss\s*(?:9|10)|actively exploited|ransomware)\b/i;
const MED_SEVERITY_RE =
  /\b(?:high|privilege escalation|authentication bypass|vulnerability|security update|patch now|advisory)\b/i;

function extractAssetTokens(assets = []) {
  const entries = [];
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (!asset || asset.deleted) continue;
    const label = String(asset.name || asset.title || asset.id || '').trim();
    if (!label) continue;
    const rawFields = [
      label,
      asset.vendor,
      asset.product,
      asset.category,
      asset.os,
      asset.platform,
      ...(Array.isArray(asset.tags) ? asset.tags : []),
      ...(Array.isArray(asset.properties?.tags) ? asset.properties.tags : []),
      asset.properties?.vendor,
      asset.properties?.product,
    ];
    const terms = [
      ...new Set(
        rawFields
          .map((s) =>
            String(s || '')
              .trim()
              .toLowerCase(),
          )
          .filter((s) => s.length >= 3),
      ),
    ];
    if (terms.length > 0) entries.push({ id: asset.id || label, label, terms });
  }
  return entries;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function containsTerm(haystack, term) {
  if (!term || term.length < 2) return false;
  return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(term)}(?:$|[^a-z0-9])`, 'i').test(haystack);
}

function inferBaseSeverity(item) {
  const explicit = String(item.severity || '').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(PRIORITY_ORDER, explicit) && explicit !== 'not_applicable') {
    return explicit;
  }
  if (typeof item.score === 'number') {
    if (item.score >= 9) return 'critical';
    if (item.score >= 7) return 'high';
    if (item.score >= 4) return 'medium';
    if (!item.exploited) return 'low';
  }
  const text = `${item.title || ''} ${item.summary || ''}`;
  if (item.exploited || HIGH_SEVERITY_RE.test(text)) return 'high';
  if ((Array.isArray(item.cve_ids) && item.cve_ids.length > 0) || MED_SEVERITY_RE.test(text)) return 'medium';
  return 'low';
}

export function assessItemApplicability(
  item,
  { assets = [], interests = [], keywords = [], minSeverity = 'medium', onlyExploited = false } = {},
) {
  const hay = [item.title, item.summary, item.body, item.vendor, item.product, ...(item.cve_ids || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const matchedAssets = [];
  for (const asset of extractAssetTokens(assets)) {
    if (asset.terms.some((t) => containsTerm(hay, t))) matchedAssets.push(asset.label);
  }
  const matchedInterests = matchAreasOfInterest(hay, interests, containsTerm);
  const matchedKeywords = [];
  for (const kw of Array.isArray(keywords) ? keywords : []) {
    const clean = String(kw || '')
      .trim()
      .toLowerCase();
    if (clean && containsTerm(hay, clean)) matchedKeywords.push(kw);
  }

  const baseSeverity = inferBaseSeverity(item);
  const hasScopeFilters =
    (assets && assets.length > 0) || (interests && interests.length > 0) || (keywords && keywords.length > 0);
  const hasMatch = matchedAssets.length > 0 || matchedInterests.length > 0 || matchedKeywords.length > 0;
  const exploited = Boolean(item.exploited);

  if (onlyExploited && !exploited) {
    return {
      applicable: false,
      priority: 'not_applicable',
      matched_assets: matchedAssets,
      matched_interests: matchedInterests,
      matched_keywords: matchedKeywords,
      implications: '',
      rationale: 'Skipped: watcher requires actively exploited advisories only.',
      recommended_action: '',
    };
  }
  if (hasScopeFilters && !hasMatch) {
    return {
      applicable: false,
      priority: 'not_applicable',
      matched_assets: [],
      matched_interests: [],
      matched_keywords: [],
      implications: '',
      rationale: 'No match against configured areas of interest, assets, or stack keywords.',
      recommended_action: '',
    };
  }

  const hasDirectInterest = matchedInterests.some((a) => a.action_tier !== 'executive-briefing');
  const hasDirectTarget = matchedAssets.length > 0 || hasDirectInterest;
  let priority = baseSeverity;
  if (exploited && (hasDirectTarget || baseSeverity === 'critical')) priority = 'critical';
  else if (exploited && (matchedInterests.length > 0 || matchedKeywords.length > 0)) priority = 'high';
  else if (hasDirectTarget && (baseSeverity === 'critical' || baseSeverity === 'high')) priority = baseSeverity;
  else if ((hasDirectTarget || matchedInterests.length > 0) && PRIORITY_ORDER[priority] < PRIORITY_ORDER.medium) {
    priority = 'medium';
  }

  const applicable = (PRIORITY_ORDER[priority] ?? 0) >= (PRIORITY_ORDER[minSeverity] ?? PRIORITY_ORDER.medium);
  const reasons = [
    exploited ? 'actively exploited' : '',
    typeof item.score === 'number' ? `CVSS ${item.score}` : '',
    matchedInterests.length > 0 ? `matches area(s): ${matchedInterests.map((a) => a.label).join(', ')}` : '',
    matchedAssets.length > 0 ? `matches asset(s): ${matchedAssets.join(', ')}` : '',
    matchedKeywords.length > 0 ? `matches keyword(s): ${matchedKeywords.join(', ')}` : '',
  ].filter(Boolean);
  if (reasons.length === 0) reasons.push(`general watch match (${baseSeverity} severity)`);
  if (!applicable) reasons.push(`below min severity "${minSeverity}"`);

  const actions = {
    critical: 'Patch or mitigate immediately and verify affected asset exposure.',
    high: 'Review vendor patch guidance within 24–48 hours.',
    medium: 'Schedule patch during the next maintenance window.',
    low: 'Log for awareness; no urgent change required.',
  };
  const implications = applicable
    ? buildDeterministicImplications(item, { matchedInterests, matchedAssets, exploited })
    : '';
  return {
    applicable,
    priority: applicable ? priority : 'not_applicable',
    matched_assets: matchedAssets,
    matched_interests: matchedInterests,
    matched_keywords: matchedKeywords,
    implications,
    rationale: `${reasons.join('; ')} → ${applicable ? priority.toUpperCase() : 'NOT APPLICABLE'}.`,
    recommended_action: applicable ? actions[priority] || '' : '',
  };
}
