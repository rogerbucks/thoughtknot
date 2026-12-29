#!/usr/bin/env node
// Deterministic zero-dependency Fastmail (JMAP RFC 8620/8621) reference capture client and CLI.
// Pulls emails and PDF/CSV attachments from a chosen mailbox into ThoughtKnot Studio's `sources` library.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_FASTMAIL_SESSION_URL,
  DEFAULT_TIER1_MARKERS,
  JMAP_USING,
  detectTier1Marker,
  extractInlineAttachments,
  fillDownloadTemplate,
  findMethodResponse,
  formatAddressList,
  jmapDownloadBlob,
  jmapFetchJson,
} from './fastmail-jmap.mjs';
import { sha256Hex } from './intake-validate.mjs';
import { captureReference, findExistingReference } from './references.mjs';
import { Refusal, isSafeId, tierForZone } from './schema.mjs';
import { VaultStore } from './vault-store.mjs';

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

async function processFastmailEmail(store, ctx, em) {
  const {
    zone,
    topic,
    goalIds,
    includeAttachments,
    tier1Markers,
    accountId,
    downloadUrl,
    token,
    maxAttachmentBytes,
    fetchImpl,
    summary,
  } = ctx;
  const messageId = Array.isArray(em.messageId) ? em.messageId[0] : em.messageId || `jmap:${em.id}`;
  const attList = includeAttachments ? extractInlineAttachments(em) : [];
  if (zone === 'research') {
    const hit = detectTier1Marker(
      [em.subject, formatAddressList(em.from), ...attList.map((a) => a.name)],
      tier1Markers,
    );
    if (hit) {
      summary.skipped_tier1 += 1;
      summary.items.push({ status: 'skipped_tier1', jmap_id: em.id, reason: 'tier1_marker_detected' });
      return;
    }
  }
  const existing = findExistingReference(store, zone, { emailMessageId: messageId });
  let emailRefId = existing?.record?.id || null;
  if (existing) {
    summary.duplicates += 1;
    summary.items.push({ status: 'duplicate', jmap_id: em.id, reference_id: emailRefId });
  } else {
    const emlUrl = fillDownloadTemplate(downloadUrl, {
      accountId,
      blobId: em.blobId,
      name: `${em.id}.eml`,
      type: 'message/rfc822',
    });
    const emlBuf = await jmapDownloadBlob(fetchImpl, emlUrl, token, maxAttachmentBytes);
    const cap = captureReference(store, {
      zone,
      topic,
      title: em.subject || `Email ${em.id}`,
      filename: `${em.id}.eml`,
      mime: 'message/rfc822',
      rawBase64: emlBuf.toString('base64'),
      emailMessageId: messageId,
      subject: em.subject || '',
      from: formatAddressList(em.from),
      to: formatAddressList(em.to),
      docDate: em.receivedAt ? String(em.receivedAt).slice(0, 10) : null,
      goalIds,
      source: 'fastmail_intake',
    });
    emailRefId = cap.record.id;
    if (cap.status === 'captured') summary.captured_emails += 1;
    else summary.duplicates += 1;
    summary.items.push({ status: cap.status, kind: 'email', jmap_id: em.id, reference_id: emailRefId });
  }
  for (const att of attList) {
    const attUrl = fillDownloadTemplate(downloadUrl, { accountId, blobId: att.blobId, name: att.name, type: att.type });
    const attBuf = await jmapDownloadBlob(fetchImpl, attUrl, token, maxAttachmentBytes);
    const capAtt = captureReference(store, {
      zone,
      topic,
      filename: att.name,
      mime: att.type,
      rawBase64: attBuf.toString('base64'),
      issuer: formatAddressList(em.from),
      docDate: em.receivedAt ? String(em.receivedAt).slice(0, 10) : null,
      parentRefId: emailRefId,
      goalIds,
      source: 'fastmail_intake',
    });
    if (emailRefId) linkAttachmentToParent(store, { zone, topic, emailRefId, attachmentRefId: capAtt.record.id });
    if (capAtt.status === 'captured') summary.captured_attachments += 1;
    else summary.duplicates += 1;
    summary.items.push({
      status: capAtt.status,
      kind: 'attachment',
      filename: att.name,
      reference_id: capAtt.record.id,
      parent_ref_id: emailRefId,
    });
  }
}

export async function pullFastmailReferences(
  store,
  {
    zone = 'research',
    topic = 'workspace-main',
    mailbox = 'References',
    query = '',
    since = '',
    limit = DEFAULT_MAX_EMAILS,
    goalIds = [],
    includeAttachments = true,
    sessionUrl = DEFAULT_FASTMAIL_SESSION_URL,
    token = process.env.STUDIO_FASTMAIL_TOKEN || process.env.FASTMAIL_API_TOKEN || '',
    tier1Markers = DEFAULT_TIER1_MARKERS,
    maxAttachmentBytes = DEFAULT_MAX_ATTACHMENT_BYTES,
    fetchImpl = globalThis.fetch,
  } = {},
) {
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  if (!isSafeId(topic)) throw new Refusal('schema', `Invalid topic id: ${String(topic)}`);
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    throw new Refusal('auth', 'Fastmail API token is required (set STUDIO_FASTMAIL_TOKEN or FASTMAIL_API_TOKEN).');
  }

  const session = await jmapFetchJson(fetchImpl, sessionUrl, cleanToken);
  const accountId = session?.primaryAccounts?.['urn:ietf:params:jmap:mail'];
  if (!accountId || !session.apiUrl || !session.downloadUrl) {
    throw new Refusal('network', 'Fastmail JMAP session is missing mail accountId, apiUrl, or downloadUrl.');
  }

  let mailboxId = null;
  if (mailbox) {
    const mbResp = await jmapFetchJson(fetchImpl, session.apiUrl, cleanToken, {
      using: JMAP_USING,
      methodCalls: [['Mailbox/get', { accountId, properties: ['id', 'name', 'role'] }, 'mb0']],
    });
    const list = findMethodResponse(mbResp, 'Mailbox/get', 'mb0').list || [];
    const want = String(mailbox).trim().toLowerCase();
    const found = list.find(
      (m) =>
        String(m.name || '')
          .trim()
          .toLowerCase() === want ||
        String(m.role || '')
          .trim()
          .toLowerCase() === want,
    );
    if (!found) throw new Refusal('not_found', `Fastmail mailbox "${mailbox}" not found.`);
    mailboxId = found.id;
  }

  const filter = {};
  if (mailboxId) filter.inMailbox = mailboxId;
  if (query) filter.text = String(query);
  if (since) filter.after = String(since);

  const clampedLimit = Math.max(1, Math.min(Number(limit) || DEFAULT_MAX_EMAILS, 200));
  const qResp = await jmapFetchJson(fetchImpl, session.apiUrl, cleanToken, {
    using: JMAP_USING,
    methodCalls: [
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
          properties: ['id', 'blobId', 'messageId', 'subject', 'from', 'to', 'receivedAt', 'attachments'],
        },
        'g0',
      ],
    ],
  });
  const emails = findMethodResponse(qResp, 'Email/get', 'g0').list || [];
  const summary = {
    zone,
    mailbox: mailbox || null,
    scanned: emails.length,
    captured_emails: 0,
    captured_attachments: 0,
    duplicates: 0,
    skipped_tier1: 0,
    items: [],
  };
  const ctx = {
    zone,
    topic,
    goalIds,
    includeAttachments,
    tier1Markers,
    accountId,
    downloadUrl: session.downloadUrl,
    token: cleanToken,
    maxAttachmentBytes,
    fetchImpl,
    summary,
  };
  for (const em of emails) await processFastmailEmail(store, ctx, em);
  return summary;
}

function parseFastmailArgs(argv) {
  const opts = {
    vault: process.env.STUDIO_VAULT_ROOT || path.join(os.homedir(), '.thoughtknot', 'studio-vault'),
    zone: 'research',
    topic: 'workspace-main',
    mailbox: 'References',
    query: '',
    since: '',
    limit: DEFAULT_MAX_EMAILS,
    goalIds: [],
    json: false,
    passphraseEnv: 'STUDIO_VAULT_PASSPHRASE',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--vault') opts.vault = argv[++i];
    else if (arg === '--zone') opts.zone = argv[++i];
    else if (arg === '--topic') opts.topic = argv[++i];
    else if (arg === '--mailbox') opts.mailbox = argv[++i];
    else if (arg === '--query') opts.query = argv[++i];
    else if (arg === '--since') opts.since = argv[++i];
    else if (arg === '--limit') opts.limit = Number(argv[++i]);
    else if (arg === '--goal') opts.goalIds.push(argv[++i]);
    else if (arg === '--passphrase-env') opts.passphraseEnv = argv[++i];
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
      'Usage: STUDIO_FASTMAIL_TOKEN=... node src/fastmail-intake.mjs [--vault <dir>] [--zone research|private] [--mailbox References] [--query "<text>"] [--since <iso>] [--limit <n>] [--goal <id>] [--json]',
    );
    return 0;
  }
  const store = new VaultStore(opts.vault, { autoLockMs: 30 * 60 * 1000 });
  if (opts.zone === 'private') {
    const pass = process.env[opts.passphraseEnv];
    if (!pass) {
      console.error('Private zone capture requires the configured vault unlock environment variable.');
      return 2;
    }
    store.keyRing.unlockWithPassphrase(pass);
  }
  try {
    const res = await pullFastmailReferences(store, opts);
    console.log(
      opts.json
        ? JSON.stringify(res, null, 2)
        : `Fastmail capture (${res.zone}): scanned=${res.scanned} emails=${res.captured_emails} attachments=${res.captured_attachments} duplicates=${res.duplicates} skipped_tier1=${res.skipped_tier1}`,
    );
    return 0;
  } finally {
    store.lockPrivate();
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
