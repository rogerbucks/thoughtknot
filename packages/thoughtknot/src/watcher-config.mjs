// Declarative Watcher definitions, starter templates, validation, and schedule helpers (recipes collection).
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { assertSafeFeedUrl } from './watcher-safety.mjs';
import { DEFAULT_WORKING_TTL_DAYS, MAX_WORKING_TTL_DAYS } from './working-trust.mjs';

export const WATCHER_TRUST_LEVELS = Object.freeze(['not checked', 'working']);

export const CADENCE_MINUTES = Object.freeze({
  hourly: 60,
  '6h': 360,
  daily: 1440,
  weekly: 10080,
});

export const SUPPORTED_ADAPTERS = Object.freeze(['cisa_kev', 'rss', 'atom', 'json_feed', 'fastmail']);
export const PRIORITY_ORDER = Object.freeze({
  not_applicable: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
});

export const DEFAULT_NOTIFICATIONS = Object.freeze({
  min_priority: 'high',
  macos_notify: false,
  email_to: '',
});

export const WATCHER_TEMPLATES = Object.freeze([
  {
    template_id: 'cyber-cisa-kev',
    name: 'Cyber Alerts · CISA Known Exploited (KEV)',
    description: 'Daily pull of actively exploited vulnerabilities from CISA KEV, matched against your Assets.',
    schedule: { cadence: 'daily', interval_minutes: 1440 },
    source: {
      adapter: 'cisa_kev',
      url: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
      allowed_hosts: ['www.cisa.gov'],
      mailbox: '',
      max_items: 25,
    },
    applicability: {
      use_assets: true,
      keywords: ['macos', 'apple', 'node', 'chrome', 'openssl', 'tailscale'],
      min_severity: 'medium',
      only_exploited: false,
      skip_empty: true,
    },
    analysis: {
      mode: 'deterministic',
      model: '',
      preset_id: 'tufte-doc',
      raise_risks_at: 'high',
      raise_signals_at: 'medium',
    },
    notifications: { ...DEFAULT_NOTIFICATIONS },
  },
  {
    template_id: 'cyber-acsc',
    name: 'Cyber Alerts · ACSC Advisories (Australia)',
    description: 'Daily pull of Australian Cyber Security Centre alerts into sources/ with asset triage.',
    schedule: { cadence: 'daily', interval_minutes: 1440 },
    source: {
      adapter: 'rss',
      url: 'https://www.cyber.gov.au/rss.xml',
      allowed_hosts: ['www.cyber.gov.au', 'cyber.gov.au'],
      mailbox: '',
      max_items: 20,
    },
    applicability: {
      use_assets: true,
      keywords: ['macos', 'apple', 'node', 'chrome', 'router', 'vpn'],
      min_severity: 'medium',
      only_exploited: false,
      skip_empty: true,
    },
    analysis: {
      mode: 'deterministic',
      model: '',
      preset_id: 'tufte-doc',
      raise_risks_at: 'high',
      raise_signals_at: 'medium',
    },
    notifications: { ...DEFAULT_NOTIFICATIONS },
  },
  {
    template_id: 'cyber-ncsc-uk',
    name: 'Cyber Alerts · UK NCSC Advisories',
    description: 'Daily pull of UK National Cyber Security Centre alerts into sources/ with asset triage.',
    schedule: { cadence: 'daily', interval_minutes: 1440 },
    source: {
      adapter: 'rss',
      url: 'https://www.ncsc.gov.uk/api/1/services/v1/all-rss-feed.xml',
      allowed_hosts: ['www.ncsc.gov.uk', 'ncsc.gov.uk'],
      mailbox: '',
      max_items: 20,
    },
    applicability: {
      use_assets: true,
      keywords: ['macos', 'apple', 'node', 'chrome', 'openssl', 'vpn'],
      min_severity: 'medium',
      only_exploited: false,
      skip_empty: true,
    },
    analysis: {
      mode: 'deterministic',
      model: '',
      preset_id: 'tufte-doc',
      raise_risks_at: 'high',
      raise_signals_at: 'medium',
    },
    notifications: { ...DEFAULT_NOTIFICATIONS },
  },
  {
    template_id: 'fastmail-alerts',
    name: 'Fastmail Mailbox · Security & Vendor Alerts',
    description: 'Scheduled Fastmail JMAP pull into sources/ with Tier 1 skip markers and applicability triage.',
    schedule: { cadence: 'hourly', interval_minutes: 60 },
    source: {
      adapter: 'fastmail',
      url: '',
      allowed_hosts: [],
      mailbox: 'Security',
      max_items: 25,
    },
    applicability: {
      use_assets: true,
      keywords: ['security', 'advisory', 'vulnerability', 'breach', 'patch'],
      min_severity: 'medium',
      only_exploited: false,
      skip_empty: true,
    },
    analysis: {
      mode: 'deterministic',
      model: '',
      preset_id: 'tufte-doc',
      raise_risks_at: 'high',
      raise_signals_at: 'medium',
    },
    notifications: { ...DEFAULT_NOTIFICATIONS },
  },
  {
    template_id: 'custom-https-feed',
    name: 'Custom HTTPS Feed Watcher',
    description: 'Any allowlisted HTTPS RSS, Atom, or JSON feed captured safely to sources/ and analysed.',
    schedule: { cadence: 'daily', interval_minutes: 1440 },
    source: {
      adapter: 'rss',
      url: '',
      allowed_hosts: [],
      mailbox: '',
      max_items: 20,
    },
    applicability: {
      use_assets: true,
      keywords: [],
      min_severity: 'low',
      only_exploited: false,
      skip_empty: true,
    },
    analysis: {
      mode: 'deterministic',
      model: '',
      preset_id: 'tufte-doc',
      raise_risks_at: 'high',
      raise_signals_at: 'medium',
    },
    notifications: { ...DEFAULT_NOTIFICATIONS },
  },
]);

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

const PUBLIC_ALERT_HOSTS = new Set(WATCHER_TEMPLATES.flatMap((t) => t.source.allowed_hosts));

/**
 * True for a feed that can only come from the government alert sites in the templates. What they publish is public, so
 * words such as "password reset" don't mark private data there. Mail and any other feed can hold private text.
 */
export function isPublicAlertFeed(source) {
  if (source.adapter === 'fastmail' || !source.url) return false;
  const hosts = [new URL(source.url).hostname, ...source.allowed_hosts].map((h) => String(h).toLowerCase());
  return hosts.every((h) => PUBLIC_ALERT_HOSTS.has(h));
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
      max_items: Math.max(1, Math.min(Number(srcIn.max_items) || 25, 100)),
    },
    applicability: {
      use_assets: appIn.use_assets !== false,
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
