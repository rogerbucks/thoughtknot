#!/usr/bin/env node
// Deterministic zero-dependency Fastmail (JMAP RFC 8620/8621) reference capture client and CLI.
// Reads the Fastmail token from Studio's encrypted AppSettingsStore (`secrets.sealed.json`) — never env vars.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppSettingsStore } from './app-settings.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
import { assertCliSetupReady } from './setup-repair.mjs';
import { hasDisallowedHiddenChars, screenRawEmailBuffer } from './core-security.mjs';
import {
  DEFAULT_FASTMAIL_SESSION_URL,
  DEFAULT_TIER1_MARKERS,
  JMAP_USING,
  assertAllowedJmapUrl,
  detectTier1Marker,
  extractInlineAttachments,
  fillDownloadTemplate,
  findMethodResponse,
  formatAddressList,
  jmapDownloadBlob,
  jmapFetchJson,
  resolveFastmailMailbox,
} from './fastmail-jmap.mjs';
import { detectEmailHeaderZoneMismatch, sha256Hex } from './intake-validate.mjs';
import { captureReference, findExistingReference } from './references.mjs';
import { Refusal, isSafeId, tierForZone } from './schema.mjs';
import { extractEmailEml } from './statement-extract.mjs';
import { StudioSqliteCoordinator, hasLocalResearchSqlite } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { VaultStore } from './vault-store.mjs';
import {
  applyWorkingAutoRule,
  autoRuleMetaFields,
  listWorkingAutoRules,
  matchWorkingAutoRule,
} from './working-autorules.mjs';

export { DEFAULT_FASTMAIL_SESSION_URL, DEFAULT_TIER1_MARKERS };

const DEFAULT_MAX_EMAILS = 50;
const DEFAULT_MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

function linkAttachmentToParent(store, { zone, topic, emailRefId, attachmentRefId }) {
  const relId = `rel-att-${sha256Hex(`${attachmentRefId}->${emailRefId}`).slice(0, 12)}`;
  if (store.get(zone, 'relations', relId)) return;
  store.save({
    zone,
    collection: 'relations',
    id: relId,
    record: {
      id: relId,
      topic,
      from: `sources/${attachmentRefId}`,
      to: `sources/${emailRefId}`,
      kind: 'derived_from',
      label: 'attachment of email',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
    },
    source: 'fastmail_intake',
  });
}

async function captureAttachmentSafe(store, ctx, em, att) {
  const attUrl = fillDownloadTemplate(ctx.downloadUrl, {
    accountId: ctx.accountId,
    blobId: att.blobId,
    name: att.name,
    type: att.type,
  });
  const attBuf = await jmapDownloadBlob(ctx.fetchImpl, attUrl, ctx.token, ctx.maxAttachmentBytes, ctx.jmapOpts);
  try {
    return captureReference(store, {
      zone: ctx.zone,
      topic: ctx.topic,
      filename: att.name,
      mime: att.type,
      rawBase64: attBuf.toString('base64'),
      issuer: formatAddressList(em.from),
      docDate: em.receivedAt ? String(em.receivedAt).slice(0, 10) : null,
      parentRefId: ctx._emailRefId,
      goalIds: ctx.goalIds,
      screenPromptInjection: ctx.screenPromptInjection,
      tier1Markers: ctx.tier1Markers,
      maxBytes: ctx.maxAttachmentBytes,
      source: 'fastmail_intake',
    });
  } catch (err) {
    if (err instanceof Refusal && (err.code === 'security' || err.code === 'zone_mismatch'))
      return { blocked: err.code };
    throw err;
  }
}

async function processFastmailEmail(store, ctx, em) {
  const { zone, topic, summary, tier1Markers, jmapOpts } = ctx;
  const fromStr = formatAddressList(em.from);
  const autoMatch = matchWorkingAutoRule(ctx.autoRules, {
    source: 'fastmail',
    from: fromStr,
    mailbox: ctx.mailbox,
    nowIso: ctx.nowIso,
  });
  const messageId = Array.isArray(em.messageId) ? em.messageId[0] : em.messageId || `jmap:${em.id}`;
  const attList = ctx.includeAttachments ? extractInlineAttachments(em) : [];
  const headerFields = [em.subject, fromStr, formatAddressList(em.to), formatAddressList(em.cc)];
  if (zone === 'research' && detectTier1Marker([...headerFields, ...attList.map((a) => a.name)], tier1Markers)) {
    summary.skipped_tier1 += 1;
    summary.items.push({ status: 'skipped_tier1', jmap_id: em.id, reason: 'tier1_marker_detected' });
    return;
  }
  if (hasDisallowedHiddenChars([...headerFields, ...attList.map((a) => a.name)].join('\n'))) {
    summary.quarantined = (summary.quarantined || 0) + 1;
    summary.items.push({ status: 'quarantined', jmap_id: em.id, reason: 'hidden_unicode_chars' });
    return;
  }
  const existing = findExistingReference(store, zone, { emailMessageId: messageId });
  let emailRefId = existing?.record?.id || null;
  if (existing) {
    summary.duplicates += 1;
    summary.items.push({ status: 'duplicate', jmap_id: em.id, reference_id: emailRefId });
  } else {
    const emlUrl = fillDownloadTemplate(ctx.downloadUrl, {
      accountId: ctx.accountId,
      blobId: em.blobId,
      name: `${em.id}.eml`,
      type: 'message/rfc822',
    });
    const emlBuf = await jmapDownloadBlob(ctx.fetchImpl, emlUrl, ctx.token, ctx.maxAttachmentBytes, jmapOpts);
    const blocked = screenRawEmailBuffer(emlBuf, {
      zone,
      tier1Markers,
      screenPromptInjection: ctx.screenPromptInjection,
      detectHeaderMismatch: detectEmailHeaderZoneMismatch,
      detectTier1: detectTier1Marker,
      parseEmail: extractEmailEml,
    });
    if (blocked) {
      const isTier1 = blocked === 'tier1_marker_detected' || blocked === 'zone_mismatch';
      if (isTier1) summary.skipped_tier1 += 1;
      else summary.quarantined = (summary.quarantined || 0) + 1;
      summary.items.push({ status: isTier1 ? 'skipped_tier1' : 'quarantined', jmap_id: em.id, reason: blocked });
      return;
    }
    const cap = captureReference(store, {
      zone,
      topic,
      title: em.subject || `Email ${em.id}`,
      filename: `${em.id}.eml`,
      mime: 'message/rfc822',
      rawBase64: emlBuf.toString('base64'),
      emailMessageId: messageId,
      subject: em.subject || '',
      from: fromStr,
      to: formatAddressList(em.to),
      docDate: em.receivedAt ? String(em.receivedAt).slice(0, 10) : null,
      goalIds: ctx.goalIds,
      screenPromptInjection: ctx.screenPromptInjection,
      tier1Markers,
      maxBytes: ctx.maxAttachmentBytes,
      source: 'fastmail_intake',
    });
    // One that the user deleted has nothing to attach to.
    emailRefId = store.get(zone, 'sources', cap.record.id) ? cap.record.id : null;
    const isCap = cap.status === 'captured';
    if (isCap && autoMatch)
      applyWorkingAutoRule(store, { zone, record: cap.record, match: autoMatch, source: 'fastmail_intake' });
    if (isCap) summary.captured_emails += 1;
    else summary.duplicates += 1;
    const meta = isCap ? autoRuleMetaFields(autoMatch) : {};
    summary.items.push({ status: cap.status, kind: 'email', jmap_id: em.id, reference_id: emailRefId, ...meta });
  }
  for (const att of attList) {
    const capAtt = await captureAttachmentSafe(store, { ...ctx, _emailRefId: emailRefId }, em, att);
    if (capAtt.blocked) {
      summary.quarantined = (summary.quarantined || 0) + 1;
      summary.items.push({ status: 'quarantined', kind: 'attachment', filename: att.name, reason: capAtt.blocked });
      continue;
    }
    if (emailRefId && store.get(zone, 'sources', capAtt.record.id))
      linkAttachmentToParent(store, { zone, topic, emailRefId, attachmentRefId: capAtt.record.id });
    if (capAtt.status === 'captured') {
      if (autoMatch)
        applyWorkingAutoRule(store, { zone, record: capAtt.record, match: autoMatch, source: 'fastmail_intake' });
      summary.captured_attachments += 1;
    } else summary.duplicates += 1;
    summary.items.push({
      status: capAtt.status,
      kind: 'attachment',
      filename: att.name,
      reference_id: capAtt.record.id,
      parent_ref_id: emailRefId,
    });
  }
}

export async function pullFastmailReferences(store, opts = {}) {
  const settingsStore = opts.settingsStore || null;
  const savedCfg = settingsStore ? settingsStore.getSettings() : {};
  const zone = opts.zone || 'research';
  const topic = opts.topic || 'workspace-main';
  const mailbox = opts.mailbox !== undefined ? opts.mailbox : savedCfg.fastmailMailbox || 'References';
  const sessionUrl = opts.sessionUrl || savedCfg.fastmailSessionUrl || DEFAULT_FASTMAIL_SESSION_URL;
  const customMarkers = Array.isArray(savedCfg.tier1Markers) ? savedCfg.tier1Markers : [];
  const tier1Markers = opts.tier1Markers || [...DEFAULT_TIER1_MARKERS, ...customMarkers];
  const token = String(opts.token || (settingsStore ? settingsStore.getSecret('fastmailToken') : '') || '').trim();
  const fetchImpl = opts.fetchImpl || globalThis.fetch;

  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  if (!isSafeId(topic)) throw new Refusal('schema', `Invalid topic id: ${String(topic)}`);
  if (!token) {
    throw new Refusal(
      'auth',
      'Fastmail API token not configured. Save it in ThoughtKnot App Settings (secrets.sealed.json) or pass --token-stdin.',
    );
  }

  const jmapOpts = { allowLoopbackForTest: Boolean(opts.allowLoopbackForTest) };
  const session = await jmapFetchJson(fetchImpl, sessionUrl, token, null, jmapOpts);
  const accountId = session?.primaryAccounts?.['urn:ietf:params:jmap:mail'];
  if (!accountId || !session.apiUrl || !session.downloadUrl) {
    throw new Refusal('network', 'Fastmail JMAP session is missing mail accountId, apiUrl, or downloadUrl.');
  }
  assertAllowedJmapUrl(session.apiUrl, jmapOpts);
  assertAllowedJmapUrl(session.downloadUrl, jmapOpts);
  const mailboxId = await resolveFastmailMailbox(fetchImpl, session.apiUrl, token, accountId, mailbox, jmapOpts);
  const filter = {};
  if (mailboxId) filter.inMailbox = mailboxId;
  if (opts.query) filter.text = String(opts.query);
  if (opts.since) filter.after = String(opts.since);

  const clampedLimit = Math.max(1, Math.min(Number(opts.limit) || DEFAULT_MAX_EMAILS, 200));
  const methodCalls = [
    [
      'Email/query',
      { accountId, filter, sort: [{ property: 'receivedAt', isAscending: false }], limit: clampedLimit },
      'q0',
    ],
    [
      'Email/get',
      {
        accountId,
        '#ids': { resultOf: 'q0', name: 'Email/query', path: '/ids' },
        properties: ['id', 'blobId', 'messageId', 'subject', 'from', 'to', 'cc', 'receivedAt', 'attachments'],
      },
      'g0',
    ],
  ];
  const qResp = await jmapFetchJson(fetchImpl, session.apiUrl, token, { using: JMAP_USING, methodCalls }, jmapOpts);
  const emails = findMethodResponse(qResp, 'Email/get', 'g0').list || [];
  const summary = {
    zone,
    mailbox: mailbox || null,
    scanned: emails.length,
    captured_emails: 0,
    captured_attachments: 0,
    duplicates: 0,
    skipped_tier1: 0,
    quarantined: 0,
    items: [],
  };
  const ctx = {
    zone,
    topic,
    mailbox: mailbox || null,
    autoRules: listWorkingAutoRules(store, zone),
    nowIso: opts.nowIso || new Date().toISOString(),
    goalIds: opts.goalIds || [],
    includeAttachments: opts.includeAttachments !== false,
    tier1Markers,
    accountId,
    downloadUrl: session.downloadUrl,
    token,
    maxAttachmentBytes: opts.maxAttachmentBytes || DEFAULT_MAX_ATTACHMENT_BYTES,
    fetchImpl,
    jmapOpts,
    screenPromptInjection: Boolean(opts.screenPromptInjection),
    summary,
  };
  for (const em of emails) await processFastmailEmail(store, ctx, em);
  return summary;
}

const FM_VAL_FLAGS = {
  '--config-dir': 'configDir',
  '--vault': 'vault',
  '--zone': 'zone',
  '--topic': 'topic',
  '--mailbox': 'mailbox',
  '--query': 'query',
  '--since': 'since',
  '--passphrase-env': 'passphraseEnv',
};

function parseFastmailArgs(argv) {
  const opts = {
    configDir: path.join(os.homedir(), '.config', 'thoughtknot'),
    vault: '',
    zone: 'research',
    topic: 'workspace-main',
    mailbox: undefined,
    query: '',
    since: '',
    limit: DEFAULT_MAX_EMAILS,
    goalIds: [],
    tokenStdin: false,
    json: false,
    passphraseEnv: 'THOUGHTKNOT_VAULT_PASSPHRASE',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (FM_VAL_FLAGS[arg]) opts[FM_VAL_FLAGS[arg]] = argv[++i];
    else if (arg === '--limit') opts.limit = Number(argv[++i]);
    else if (arg === '--goal') opts.goalIds.push(argv[++i]);
    else if (arg === '--token-stdin') opts.tokenStdin = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Refusal('schema', `Unknown option: ${arg}`);
  }
  return opts;
}

export async function runFastmailCli(argv) {
  const opts = parseFastmailArgs(argv);
  if (opts.help) {
    console.error(
      'Usage: node src/fastmail-intake.mjs [--config-dir <dir>] [--vault <dir>] [--zone research|private] [--mailbox References] [--query "<text>"] [--since <iso>] [--limit <n>] [--goal <id>] [--token-stdin] [--json]',
    );
    return 0;
  }
  const settingsStore = new AppSettingsStore({ configDir: opts.configDir });
  const savedCfg = settingsStore.getSettings();
  const vaultRoot = opts.vault || savedCfg.resolvedVaultRoot || resolveDefaultVaultRoot();
  try {
    assertCliSetupReady({ vaultRoot, configDir: settingsStore.configDir });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const token = opts.tokenStdin ? fs.readFileSync(0, 'utf8').trim() : '';
  const coordinator = hasLocalResearchSqlite(vaultRoot)
    ? new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'fastmail-intake' })
    : null;
  const store = coordinator?.researchDb
    ? new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 30 * 60 * 1000 })
    : new VaultStore(vaultRoot, { autoLockMs: 30 * 60 * 1000 });
  if (opts.zone === 'private') {
    const pass = process.env[opts.passphraseEnv];
    if (!pass) {
      coordinator?.close();
      console.error('Private zone capture requires the configured vault unlock environment variable.');
      return 2;
    }
    store.keyRing.unlockWithPassphrase(pass);
  }
  try {
    const res = await pullFastmailReferences(store, { ...opts, token, settingsStore });
    console.log(
      opts.json
        ? JSON.stringify(res, null, 2)
        : `Fastmail capture (${res.zone}): scanned=${res.scanned} emails=${res.captured_emails} attachments=${res.captured_attachments} duplicates=${res.duplicates} skipped_tier1=${res.skipped_tier1}`,
    );
    return 0;
  } finally {
    store.lockPrivate();
    coordinator?.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runFastmailCli(process.argv.slice(2))
    .then((code) => {
      if (code) process.exit(code);
    })
    .catch((err) => {
      console.error(
        err instanceof Refusal ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err),
      );
      process.exit(1);
    });
}
