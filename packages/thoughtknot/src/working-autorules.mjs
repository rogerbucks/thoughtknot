// Host-gated declarative working auto-rules for repeat trusted non-watcher sources (#3250).
// Stored in `recipes` as kind = 'working_autorule' (zero SQLite migration).
// Invariants: human host approval required; never sets 'official'; disabled by default; no wildcard-all patterns.
import fs from 'node:fs';
import path from 'node:path';
import { Refusal, isPlainObject, isSafeId, tierForZone } from './schema.mjs';
import { DEFAULT_WORKING_TTL_DAYS, MAX_WORKING_TTL_DAYS, computeWorkingExpiryIso } from './working-trust.mjs';

export const AUTORULE_KIND = 'working_autorule';
export const AUTORULE_SOURCES = Object.freeze(['fastmail', 'intake']);

const EXACT_EMAIL_RE = /^[^\s@*<>?,;"'\\]+@[^\s@*<>?,;"'\\]+\.[^\s@*<>?,;"'\\]{2,}$/;
const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const ANGLE_EMAIL_RE = /<([^<>]+)>/g;
const lowerTrim = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase();
const gatherList = (obj, keys) =>
  keys.flatMap((k) => (Array.isArray(obj[k]) ? obj[k] : typeof obj[k] === 'string' && obj[k].trim() ? [obj[k]] : []));

function clampWorkingTtlDays(val, fallback = DEFAULT_WORKING_TTL_DAYS) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(Math.max(1, Math.round(n)), MAX_WORKING_TTL_DAYS) : fallback;
}

function assertNotWildcardOrEmpty(raw, label) {
  const s = String(raw ?? '').trim();
  if (!s) throw new Refusal('schema', `Auto-rule ${label} pattern must not be empty.`);
  if (s === '*' || s === '@' || s.includes('*') || s.includes('?')) {
    throw new Refusal('schema', `Auto-rule ${label} pattern must not use wildcards: "${s.slice(0, 64)}".`);
  }
  return s;
}

function normaliseSenderList(input) {
  const senders = new Set();
  const domains = new Set();
  for (const item of input) {
    const clean = assertNotWildcardOrEmpty(item, 'sender').toLowerCase();
    if (clean.startsWith('@')) {
      const dom = clean.slice(1);
      if (!DOMAIN_RE.test(dom)) throw new Refusal('schema', `Invalid auto-rule domain pattern: "${clean}".`);
      domains.add(dom);
    } else if (EXACT_EMAIL_RE.test(clean)) senders.add(clean);
    else if (DOMAIN_RE.test(clean)) domains.add(clean);
    else throw new Refusal('schema', `Invalid auto-rule sender/domain pattern: "${clean}".`);
  }
  return { senders: [...senders].sort(), domains: [...domains].sort() };
}

function normaliseFolderPattern(raw) {
  const clean = assertNotWildcardOrEmpty(raw, 'folder')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (!clean || clean.includes('\0') || /^[A-Za-z]:/.test(clean)) {
    throw new Refusal('schema', `Invalid auto-rule intake folder pattern: "${String(raw)}".`);
  }
  const segs = clean.split('/');
  if (segs.some((seg) => !seg || seg === '.' || seg === '..' || seg.startsWith('.'))) {
    throw new Refusal('schema', `Invalid auto-rule intake folder segment: "${clean}".`);
  }
  return segs.join('/');
}

function extractEmailAddresses(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  const angled = [...s.matchAll(ANGLE_EMAIL_RE)].map((m) => lowerTrim(m[1])).filter((a) => EXACT_EMAIL_RE.test(a));
  if (angled.length > 0) return [...new Set(angled)];
  return [
    ...new Set(
      s
        .split(',')
        .map(lowerTrim)
        .filter((a) => EXACT_EMAIL_RE.test(a)),
    ),
  ];
}

export function assertHostApprovedAutoRule(ctx = {}) {
  if (ctx?.actorKind === 'human' && ctx?.hostApproved === true) return;
  throw new Refusal(
    'trust',
    'Creating, enabling, or modifying working auto-rules requires human approval in the local ThoughtKnot host UI.',
  );
}

function assertWorkingOnlyTrust(input) {
  for (const rawTrust of [input.trust_status, input.trust_level]) {
    if (rawTrust === undefined || rawTrust === null || rawTrust === '') continue;
    const t = lowerTrim(rawTrust);
    if (t === 'official') throw new Refusal('trust', 'Working auto-rules can never set trust_status to "official".');
    if (t !== 'working') {
      throw new Refusal('schema', `Working auto-rules must use trust_status "working", got "${String(rawTrust)}".`);
    }
  }
}

export function normaliseAutoRule(input = {}, existing = null) {
  if (!isPlainObject(input)) throw new Refusal('schema', 'Auto-rule payload must be an object.');
  const id = String(input.id || existing?.id || '').trim();
  if (!isSafeId(id)) throw new Refusal('schema', `Invalid auto-rule id: "${id}".`);
  const topic = String(input.topic || existing?.topic || 'workspace-main').trim();
  if (!isSafeId(topic)) throw new Refusal('schema', `Invalid auto-rule topic: "${topic}".`);
  assertWorkingOnlyTrust(input);

  const source = lowerTrim(input.source || existing?.source || '');
  if (!AUTORULE_SOURCES.includes(source)) {
    throw new Refusal('schema', `Unsupported auto-rule source: "${source}". Use "fastmail" or "intake".`);
  }
  const matchIn = isPlainObject(input.match) ? input.match : isPlainObject(existing?.match) ? existing.match : {};
  let match;
  if (source === 'fastmail') {
    const { senders, domains } = normaliseSenderList(gatherList(matchIn, ['senders', 'sender', 'domains', 'domain']));
    if (senders.length === 0 && domains.length === 0) {
      throw new Refusal('schema', 'Fastmail auto-rule requires at least one allowlisted sender or domain.');
    }
    const mailbox = String(matchIn.mailbox ?? '').trim();
    match = { senders, domains, ...(mailbox ? { mailbox } : {}) };
  } else {
    const folders = [...new Set(gatherList(matchIn, ['folders', 'folder']).map(normaliseFolderPattern))].sort();
    if (folders.length === 0) throw new Refusal('schema', 'Intake auto-rule requires at least one named subfolder.');
    match = { folders };
  }

  const ttl = clampWorkingTtlDays(input.working_ttl_days, existing?.working_ttl_days ?? DEFAULT_WORKING_TTL_DAYS);
  return {
    ...(existing || {}),
    id,
    topic,
    kind: AUTORULE_KIND,
    name: String(input.name || existing?.name || id).trim(),
    description: String(input.description ?? existing?.description ?? '').trim(),
    enabled: Boolean(input.enabled ?? existing?.enabled ?? false),
    source,
    trust_status: 'working',
    trust_level: 'working',
    working_ttl_days: ttl,
    match,
    rev: existing && typeof existing.rev === 'number' ? existing.rev + 1 : 1,
  };
}

export function listWorkingAutoRules(store, zone = 'research') {
  tierForZone(zone);
  if (zone === 'private' && store?.keyRing?.requireKey) store.keyRing.requireKey();
  return store.list(zone, 'recipes').filter((r) => r && r.kind === AUTORULE_KIND);
}

export function saveWorkingAutoRule(
  store,
  { zone = 'research', rule, actorKind, hostApproved, source = 'working_autorule_config' } = {},
) {
  assertHostApprovedAutoRule({ actorKind, hostApproved });
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  const existing = rule?.id ? store.get(zone, 'recipes', String(rule.id)) : null;
  if (existing && existing.kind !== AUTORULE_KIND) {
    throw new Refusal('schema', `Record recipes/${String(rule.id)} is not a working auto-rule.`);
  }
  const normalised = normaliseAutoRule(rule, existing);
  return store.save({ zone, collection: 'recipes', id: normalised.id, record: normalised, source }).record;
}

function normaliseIncomingFolder(folder, sourcePath) {
  const candidate = String(folder || '').trim()
    ? String(folder)
    : sourcePath && String(sourcePath).includes('/')
      ? path.posix.dirname(String(sourcePath).replace(/\\/g, '/'))
      : '';
  const clean = candidate.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!clean || clean === '.' || clean.includes('..') || clean.includes('\0') || clean.includes('*')) return '';
  return clean;
}

function ruleMatchesFastmail(rule, { from, sender, mailbox }) {
  const ruleMb = lowerTrim(rule.match?.mailbox);
  if (ruleMb && ruleMb !== lowerTrim(mailbox)) return false;
  const emails = extractEmailAddresses(from ?? sender);
  if (emails.length === 0) return false;
  const senders = new Set((rule.match?.senders || []).map(lowerTrim));
  const domains = new Set((rule.match?.domains || []).map(lowerTrim));
  if (senders.size === 0 && domains.size === 0) return false;
  return emails.every((addr) => {
    const at = addr.lastIndexOf('@');
    return senders.has(addr) || (at > 0 && domains.has(addr.slice(at + 1)));
  });
}

function ruleMatchesIntake(rule, { folder, sourcePath }) {
  const norm = normaliseIncomingFolder(folder, sourcePath).toLowerCase();
  if (!norm) return false;
  return (Array.isArray(rule.match?.folders) ? rule.match.folders : []).some((raw) => {
    const f = lowerTrim(raw);
    return Boolean(f && f !== '*' && f !== '.' && (norm === f || norm.startsWith(`${f}/`)));
  });
}

export function matchWorkingAutoRule(storeOrRules, opts = {}) {
  const rules = Array.isArray(storeOrRules)
    ? storeOrRules
    : storeOrRules && typeof storeOrRules.list === 'function'
      ? listWorkingAutoRules(storeOrRules, opts.zone || 'research')
      : [];
  const src = lowerTrim(opts.source);
  if (!AUTORULE_SOURCES.includes(src)) return null;
  const nowIso = opts.nowIso || new Date().toISOString();
  const sorted = rules
    .filter((r) => r && r.kind === AUTORULE_KIND && r.enabled === true && r.source === src)
    .sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
  for (const rule of sorted) {
    if (!(src === 'fastmail' ? ruleMatchesFastmail(rule, opts) : ruleMatchesIntake(rule, opts))) continue;
    const ttl = clampWorkingTtlDays(rule.working_ttl_days, DEFAULT_WORKING_TTL_DAYS);
    return {
      rule,
      rule_id: rule.id,
      trust_status: 'working',
      working_ttl_days: ttl,
      working_expires_at: computeWorkingExpiryIso(nowIso, ttl),
    };
  }
  return null;
}

export function autoRuleMetaFields(match) {
  if (!match) return {};
  return {
    trust_status: 'working',
    working_autorule_id: match.rule_id,
    working_expires_at: match.working_expires_at,
  };
}

export function applyWorkingAutoRule(store, { zone = 'research', collection = 'sources', record, match, source }) {
  if (!match || !record) return record;
  const props = isPlainObject(record.properties) ? record.properties : {};
  const next = {
    ...record,
    trust_status: 'working',
    status: 'working',
    expires_at: match.working_expires_at,
    working_expires_at: match.working_expires_at,
    properties: { ...props, working_autorule_id: match.rule_id },
    rev: (record.rev || 1) + 1,
  };
  return store.save({ zone, collection, id: record.id, record: next, source }).record;
}

export function listIntakeEntries(inboxDir, shouldSkipEntry, relFolder = '') {
  const dir = relFolder ? path.join(inboxDir, relFolder) : inboxDir;
  const out = [];
  const names = fs
    .readdirSync(dir)
    .filter((n) => !shouldSkipEntry(n))
    .sort();
  for (const name of names) {
    const full = path.join(dir, name);
    const stat = fs.lstatSync(full);
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      out.push(...listIntakeEntries(inboxDir, shouldSkipEntry, relFolder ? `${relFolder}/${name}` : name));
    } else out.push({ filePath: full, name, folder: relFolder });
  }
  return out;
}
