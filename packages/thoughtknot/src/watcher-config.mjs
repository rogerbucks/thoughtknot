// Declarative Watcher definitions, validation, and schedule helpers (recipes collection).
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { assertSafeFeedUrl } from './watcher-safety.mjs';
import { DEFAULT_NOTIFICATIONS, PUBLIC_GOVERNMENT_ALERT_HOSTS, WATCHER_TEMPLATES } from './watcher-templates.mjs';
import { DEFAULT_WORKING_TTL_DAYS, MAX_WORKING_TTL_DAYS } from './working-trust.mjs';

export { DEFAULT_NOTIFICATIONS, WATCHER_TEMPLATES };

export const WATCHER_TRUST_LEVELS = Object.freeze(['not checked', 'working']);

export const CADENCE_MINUTES = Object.freeze({
  '15m': 15,
  hourly: 60,
  '6h': 360,
  daily: 1440,
  weekly: 10080,
});

export const SUPPORTED_ADAPTERS = Object.freeze(['cisa_kev', 'cve_delta', 'rss', 'atom', 'json_feed', 'fastmail']);
export const PRIORITY_ORDER = Object.freeze({
  not_applicable: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
});

export function resolveIntervalMinutes(schedule = {}) {
  const cadence = String(schedule?.cadence || 'daily').toLowerCase();
  if (Number.isFinite(Number(schedule?.interval_minutes)) && Number(schedule.interval_minutes) >= 5) {
    return Math.min(Math.round(Number(schedule.interval_minutes)), 43200);
  }
  return CADENCE_MINUTES[cadence] || CADENCE_MINUTES.daily;
}

export function computeNextRunIso(fromIso, schedule = {}) {
  const baseMs = Date.parse(fromIso || '') || Date.now();
  const mins = resolveIntervalMinutes(schedule);
  return new Date(baseMs + mins * 60 * 1000).toISOString();
}

export function isWatcherDue(watcher, nowMs = Date.now()) {
  if (!watcher || watcher.kind !== 'watcher' || !watcher.enabled) return false;
  const nextIso = watcher.schedule?.next_run_at;
  if (!nextIso) return true;
  const nextMs = Date.parse(nextIso);
  return !Number.isFinite(nextMs) || nowMs >= nextMs;
}

function cleanStringList(input) {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\n,]+/) : [];
  return [...new Set(raw.map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 100);
}

const SAFE_ALERT_EMAIL_RE = /^[^\s@<>,;"'\\]+@[^\s@<>,;"'\\]+\.[^\s@<>,;"'\\]{2,}$/;

export function normaliseAlertEmail(val) {
  const email = String(val ?? '').trim();
  if (!email) return '';
  if (email.length > 254 || !SAFE_ALERT_EMAIL_RE.test(email)) {
    throw new Refusal('schema', `Invalid notification email address: "${email.slice(0, 64)}".`);
  }
  return email;
}

/** Checks the `watcherAllowedEmails` setting: the extra addresses that may receive Watcher alerts. */
export function normaliseAlertEmailList(value) {
  if (!Array.isArray(value)) throw new Refusal('schema', 'watcherAllowedEmails must be a list of email addresses.');
  return [...new Set(value.map((s) => normaliseAlertEmail(s).toLowerCase()).filter(Boolean))].slice(0, 20);
}

function normaliseNotifications(notifIn, existingNotif) {
  const src = isPlainObject(notifIn) ? notifIn : {};
  const prev = isPlainObject(existingNotif) ? existingNotif : DEFAULT_NOTIFICATIONS;
  const rawMin = src.min_priority !== undefined ? src.min_priority : prev.min_priority;
  const level = normalisePriorityLevel(rawMin, 'high');
  const minPriority = level === 'not_applicable' ? 'high' : level;
  const rawEmail = src.email_to !== undefined ? src.email_to : prev.email_to;
  const out = {
    min_priority: minPriority,
    macos_notify: Boolean(src.macos_notify ?? prev.macos_notify ?? false),
    email_to: normaliseAlertEmail(rawEmail),
  };
  if (
    src.include_matched_assets === true ||
    (src.include_matched_assets === undefined && prev.include_matched_assets)
  ) {
    out.include_matched_assets = true;
  }
  return out;
}

function normalisePriorityLevel(val, fallback) {
  const k = String(val || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(PRIORITY_ORDER, k) ? k : fallback;
}

function normaliseWatcherTrustLevel(val, fallback = 'not checked') {
  if (val === undefined || val === null || val === '') return fallback;
  const s = String(val).trim().toLowerCase();
  if (!WATCHER_TRUST_LEVELS.includes(s)) {
    throw new Refusal('schema', `Unsupported watcher trust_level: "${String(val)}". Use "not checked" or "working".`);
  }
  return s;
}

function normaliseWorkingTtlDays(val, fallback = DEFAULT_WORKING_TTL_DAYS) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1 || n > MAX_WORKING_TTL_DAYS) {
    throw new Refusal('schema', `watcher working_ttl_days must be an integer between 1 and ${MAX_WORKING_TTL_DAYS}.`);
  }
  return n;
}

function assertFeedUrlOrThrow(id, adapter, url, allowedHosts) {
  if (!url) throw new Refusal('schema', `Watcher "${id}" (${adapter}) requires an https:// source.url.`);
  return assertSafeFeedUrl(url, allowedHosts);
}

const PUBLIC_ALERT_HOSTS = new Set(PUBLIC_GOVERNMENT_ALERT_HOSTS);
const OFFICIAL_CVE_HOSTS = new Set(['raw.githubusercontent.com', 'www.cisa.gov']);

/**
 * True only for government alert feeds or the official CVEProject/cvelistV5 delta stream. Arbitrary GitHub raw URLs,
 * mail, and custom feeds can hold private text and keep full Tier 1 marker checks.
 */
export function isPublicAlertFeed(source) {
  if (!source || source.adapter === 'fastmail' || !source.url) return false;
  let parsed;
  try {
    parsed = new URL(source.url);
  } catch {
    return false;
  }
  const hosts = [parsed.hostname, ...(source.allowed_hosts || [])].map((h) => String(h).toLowerCase());
  if (source.adapter === 'cve_delta') {
    return (
      parsed.hostname.toLowerCase() === 'raw.githubusercontent.com' &&
      parsed.pathname.startsWith('/CVEProject/cvelistV5/') &&
      hosts.every((h) => OFFICIAL_CVE_HOSTS.has(h))
    );
  }
  return hosts.every((h) => PUBLIC_ALERT_HOSTS.has(h));
}

const CVE_CURSOR_ID_RE = /^CVE-\d{4}-\d{4,12}$/;

function normaliseWatcherProperties(propIn, existingProps) {
  const prev = isPlainObject(existingProps) ? existingProps : {};
  if (!isPlainObject(propIn)) return Object.keys(prev).length ? { ...prev } : undefined;
  const out = { ...prev };
  if (propIn.cve_delta_cursor === null || typeof propIn.cve_delta_cursor === 'string') {
    const raw = propIn.cve_delta_cursor;
    out.cve_delta_cursor = raw && Number.isFinite(Date.parse(raw)) ? new Date(Date.parse(raw)).toISOString() : null;
  }
  if (propIn.cve_delta_cursor_offset !== undefined) {
    const offset = Number(propIn.cve_delta_cursor_offset);
    out.cve_delta_cursor_offset = Number.isInteger(offset) && offset >= 0 ? offset : 0;
  }
  if (Array.isArray(propIn.cve_delta_cursor_seen)) {
    out.cve_delta_cursor_seen = propIn.cve_delta_cursor_seen
      .map((s) => String(s || '').trim())
      .filter((s) => CVE_CURSOR_ID_RE.test(s))
      .slice(0, 400);
  }
  if (isPlainObject(propIn.cve_delta_skipped)) {
    const skipped = {};
    for (const [id, iso] of Object.entries(propIn.cve_delta_skipped).slice(0, 60)) {
      if (CVE_CURSOR_ID_RE.test(id) && typeof iso === 'string' && Number.isFinite(Date.parse(iso))) {
        skipped[id] = new Date(Date.parse(iso)).toISOString();
      }
    }
    out.cve_delta_skipped = skipped;
  }
  return out;
}

export function normaliseWatcherRecord(input = {}, existing = null) {
  if (!isPlainObject(input)) throw new Refusal('schema', 'Watcher payload must be an object.');
  const id = String(input.id || existing?.id || '').trim();
  if (!isSafeId(id)) throw new Refusal('schema', `Invalid watcher id: "${id}".`);
  const topic = String(input.topic || existing?.topic || 'workspace-main').trim();
  if (!isSafeId(topic)) throw new Refusal('schema', `Invalid watcher topic: "${topic}".`);

  const srcIn = isPlainObject(input.source) ? input.source : existing?.source || {};
  const adapter = String(srcIn.adapter || 'rss').toLowerCase();
  if (!SUPPORTED_ADAPTERS.includes(adapter)) {
    throw new Refusal('schema', `Unsupported watcher adapter: "${adapter}".`);
  }
  const url = String(srcIn.url || '').trim();
  const allowedHosts = cleanStringList(srcIn.allowed_hosts);
  const mailbox = String(srcIn.mailbox || '').trim();
  const safeUrl = adapter === 'fastmail' ? url : assertFeedUrlOrThrow(id, adapter, url, allowedHosts);

  const schedIn = isPlainObject(input.schedule) ? input.schedule : existing?.schedule || {};
  const intervalMinutes = resolveIntervalMinutes(schedIn);
  const cadence = Object.keys(CADENCE_MINUTES).includes(String(schedIn.cadence || '').toLowerCase())
    ? String(schedIn.cadence).toLowerCase()
    : 'custom';

  const appIn = isPlainObject(input.applicability) ? input.applicability : existing?.applicability || {};
  const anaIn = isPlainObject(input.analysis) ? input.analysis : existing?.analysis || {};
  const notifIn = isPlainObject(input.notifications) ? input.notifications : existing?.notifications || {};
  const mode = String(anaIn.mode || 'deterministic').toLowerCase() === 'omlx' ? 'omlx' : 'deterministic';
  const trustLevel = normaliseWatcherTrustLevel(input.trust_level, existing?.trust_level || 'not checked');
  const hasTtl =
    input.working_ttl_days !== undefined || trustLevel === 'working' || existing?.working_ttl_days !== undefined;
  const workingTtlDays = hasTtl
    ? normaliseWorkingTtlDays(input.working_ttl_days, existing?.working_ttl_days ?? DEFAULT_WORKING_TTL_DAYS)
    : undefined;
  const maxCap = adapter === 'cve_delta' ? 400 : 100;

  const nextProperties = normaliseWatcherProperties(input.properties, existing?.properties);

  return {
    ...(existing || {}),
    id,
    topic,
    kind: 'watcher',
    name: String(input.name || existing?.name || id).trim(),
    description: String(input.description ?? existing?.description ?? '').trim(),
    enabled: Boolean(input.enabled ?? existing?.enabled ?? false),
    trust_level: trustLevel,
    ...(workingTtlDays !== undefined ? { working_ttl_days: workingTtlDays } : {}),
    schedule: {
      cadence,
      interval_minutes: intervalMinutes,
      last_run_at: schedIn.last_run_at ?? existing?.schedule?.last_run_at ?? null,
      last_ok_at: schedIn.last_ok_at ?? existing?.schedule?.last_ok_at ?? null,
      next_run_at: schedIn.next_run_at ?? existing?.schedule?.next_run_at ?? null,
    },
    source: {
      adapter,
      url: safeUrl,
      allowed_hosts: allowedHosts,
      mailbox,
      max_items: Math.max(1, Math.min(Number(srcIn.max_items) || 25, maxCap)),
    },
    applicability: {
      use_assets: appIn.use_assets !== false,
      use_interests: Boolean(appIn.use_interests),
      keywords: cleanStringList(appIn.keywords),
      min_severity: normalisePriorityLevel(appIn.min_severity, 'medium'),
      only_exploited: Boolean(appIn.only_exploited),
      skip_empty: appIn.skip_empty !== false,
    },
    analysis: {
      mode,
      model: String(anaIn.model || '').trim(),
      preset_id: String(anaIn.preset_id || 'tufte-doc').trim(),
      raise_risks_at: normalisePriorityLevel(anaIn.raise_risks_at, 'high'),
      raise_signals_at: normalisePriorityLevel(anaIn.raise_signals_at, 'medium'),
    },
    notifications: normaliseNotifications(notifIn, existing?.notifications),
    ...(nextProperties !== undefined ? { properties: nextProperties } : {}),
    last_status: String(input.last_status ?? existing?.last_status ?? 'idle'),
    last_summary: input.last_summary !== undefined ? input.last_summary : (existing?.last_summary ?? null),
    rev: existing && typeof existing.rev === 'number' ? existing.rev + 1 : 1,
  };
}

export function createWatcherFromTemplate(templateId, overrides = {}) {
  const tpl = WATCHER_TEMPLATES.find((t) => t.template_id === templateId);
  if (!tpl) throw new Refusal('not_found', `Unknown watcher template: "${String(templateId)}".`);
  return normaliseWatcherRecord({
    id: overrides.id || `watch-${tpl.template_id}`,
    topic: overrides.topic || 'workspace-main',
    name: overrides.name || tpl.name,
    description: overrides.description ?? tpl.description,
    enabled: Boolean(overrides.enabled ?? false),
    ...(overrides.trust_level !== undefined ? { trust_level: overrides.trust_level } : {}),
    ...(overrides.working_ttl_days !== undefined ? { working_ttl_days: overrides.working_ttl_days } : {}),
    schedule: { ...tpl.schedule, ...(overrides.schedule || {}) },
    source: { ...tpl.source, ...(overrides.source || {}) },
    applicability: { ...tpl.applicability, ...(overrides.applicability || {}) },
    analysis: { ...tpl.analysis, ...(overrides.analysis || {}) },
    notifications: { ...(tpl.notifications || DEFAULT_NOTIFICATIONS), ...(overrides.notifications || {}) },
  });
}
