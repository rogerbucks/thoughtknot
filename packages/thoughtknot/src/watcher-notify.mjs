// Opt-in external push alerts for high/critical ThoughtKnot Watcher findings.
// Supports native macOS notifications (safe osascript argv, zero shell interpolation)
// and Fastmail JMAP self-alerts (strictly refused for the private Tier 1 zone).
import { execFileSync } from 'node:child_process';
import { DEFAULT_FASTMAIL_SESSION_URL, findMethodResponse, jmapFetchJson } from './fastmail-jmap.mjs';
import { Refusal } from './schema.mjs';
import { PRIORITY_ORDER, normaliseAlertEmail } from './watcher-config.mjs';

const JMAP_ALERT_USING = Object.freeze([
  'urn:ietf:params:jmap:core',
  'urn:ietf:params:jmap:mail',
  'urn:ietf:params:jmap:submission',
]);

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]+/g;

function sanitiseSingleLine(value, maxLen = 200) {
  return String(value ?? '')
    .replace(CONTROL_CHAR_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function selectAlertFindings(assessed, minPriority) {
  const threshold = PRIORITY_ORDER[minPriority] ?? PRIORITY_ORDER.high;
  return (Array.isArray(assessed) ? assessed : [])
    .filter((row) => row && row.applicable && (PRIORITY_ORDER[row.priority] ?? 0) >= threshold)
    .sort((a, b) => (PRIORITY_ORDER[b.priority] ?? 0) - (PRIORITY_ORDER[a.priority] ?? 0));
}

function stripNoteLinks(value) {
  return String(value ?? '').replace(/\[([^\]]+)\]\(tk:note\/[^)]+\)/g, '$1');
}

function collectProtectedAssets(assessed = [], hiddenAssetLabels = []) {
  const out = new Set();
  for (const label of Array.isArray(hiddenAssetLabels) ? hiddenAssetLabels : []) {
    const s = String(label || '')
      .trim()
      .toLowerCase();
    if (s.length >= 3) out.add(s);
  }
  for (const row of Array.isArray(assessed) ? assessed : []) {
    for (const asset of row?.matched_assets || []) {
      const s = String(asset || '')
        .trim()
        .toLowerCase();
      if (s.length >= 3) out.add(s);
    }
  }
  return [...out];
}

function mentionsProtectedAsset(text, protectedAssets) {
  const low = String(text || '').toLowerCase();
  if (!low || !protectedAssets.length) return false;
  return protectedAssets.some((asset) => low.includes(asset));
}

function buildAlertSummaryText(watcher, eligible, artefactId, executiveSummary = '', protectedAssets = []) {
  const top = eligible[0];
  const topTitle = sanitiseSingleLine(top?.item?.title || 'Advisory', 120);
  const topPrio = String(top?.priority || 'high').toUpperCase();
  const title = sanitiseSingleLine(
    `ThoughtKnot Watcher: ${eligible.length} ${topPrio} alert${eligible.length === 1 ? '' : 's'}`,
    120,
  );
  const suffix = eligible.length > 1 ? ` (+${eligible.length - 1} more)` : '';
  const body = sanitiseSingleLine(`${watcher?.name || watcher?.id || 'Watcher'}: ${topTitle}${suffix}`, 240);
  const includeAssets = Boolean(watcher?.notifications?.include_matched_assets);
  const cleanSummary = executiveSummary ? sanitiseSingleLine(stripNoteLinks(executiveSummary), 360) : '';
  const safeExec =
    cleanSummary && (includeAssets || !mentionsProtectedAsset(cleanSummary, protectedAssets)) ? cleanSummary : '';
  const lines = [
    `ThoughtKnot Watcher Alert: ${sanitiseSingleLine(watcher?.name || watcher?.id || 'Watcher', 120)}`,
    `Matching findings: ${eligible.length}`,
    artefactId ? `Analysis Artefact: items/${artefactId}` : '',
    'Trust status: not checked (review in ThoughtKnot before confirming)',
    ...(safeExec ? ['', `Summary: ${safeExec}`] : []),
    '',
    ...eligible.slice(0, 10).map((row) => {
      const prio = String(row.priority || 'high').toUpperCase();
      const itemTitle = sanitiseSingleLine(row.item?.title || row.reference_id || 'Advisory', 160);
      const cves = row.item?.cve_ids?.length ? ` [${row.item.cve_ids.join(', ')}]` : '';
      const assets = includeAssets && row.matched_assets?.length ? ` — assets: ${row.matched_assets.join(', ')}` : '';
      const safeAreaLabels = (row.matched_interests || [])
        .map((a) => sanitiseSingleLine(a.label, 60))
        .filter((lbl) => lbl && (includeAssets || !mentionsProtectedAsset(lbl, protectedAssets)));
      const areas = safeAreaLabels.length ? ` — areas: ${safeAreaLabels.join(', ')}` : '';
      const rawImp = row.implications ? sanitiseSingleLine(stripNoteLinks(row.implications), 280) : '';
      const showImp =
        rawImp &&
        (safeAreaLabels.length > 0 || includeAssets) &&
        (includeAssets || !mentionsProtectedAsset(rawImp, protectedAssets));
      const impLine = showImp ? `\n  Implications: ${rawImp}` : '';
      return `- [${prio}] ${itemTitle}${cves}${areas}${assets}${impLine}`;
    }),
    eligible.length > 10 ? `- ...and ${eligible.length - 10} more finding(s)` : '',
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));
  return { title, body, subject: title, textBody: lines.join('\n') };
}

export function sendMacOsNotification({ title, body, execFileImpl, platform }) {
  if (platform !== 'darwin') {
    return { sent: false, skipped: 'unsupported_platform' };
  }
  execFileImpl(
    'osascript',
    [
      '-e',
      'on run argv',
      '-e',
      'display notification (item 2 of argv) with title (item 1 of argv)',
      '-e',
      'end run',
      '--',
      sanitiseSingleLine(title, 120),
      sanitiseSingleLine(body, 240),
    ],
    { stdio: 'ignore', timeout: 10_000 },
  );
  return { sent: true };
}

/** Alerts go only to the person's own Fastmail addresses, or to one listed in watcherAllowedEmails. */
function assertAlertRecipientAllowed(toEmail, allowedEmails, identities) {
  const allowed = new Set(
    [...(Array.isArray(allowedEmails) ? allowedEmails : []), ...identities.map((i) => i.email)].map((e) =>
      String(e || '')
        .trim()
        .toLowerCase(),
    ),
  );
  if (!allowed.has(toEmail)) {
    throw new Refusal(
      'trust',
      'Alert email_to address is not one of your Fastmail addresses or in the watcherAllowedEmails setting.',
    );
  }
}

async function sendFastmailAlert({ toEmail, subject, textBody, settingsStore, fetchImpl }) {
  const token = String(settingsStore ? settingsStore.getSecret('fastmailToken') : '').trim();
  if (!token) {
    throw new Refusal('auth', 'Fastmail API token is not configured in App Settings.');
  }
  const savedCfg = settingsStore ? settingsStore.getSettings() : {};
  const sessionUrl = savedCfg.fastmailSessionUrl || DEFAULT_FASTMAIL_SESSION_URL;
  const session = await jmapFetchJson(fetchImpl, sessionUrl, token);
  const mailAccountId = session?.primaryAccounts?.['urn:ietf:params:jmap:mail'];
  const subAccountId = session?.primaryAccounts?.['urn:ietf:params:jmap:submission'] || mailAccountId;
  if (!mailAccountId || !session.apiUrl) {
    throw new Refusal('network', 'Fastmail JMAP session is missing mail accountId or apiUrl.');
  }

  const metaResp = await jmapFetchJson(fetchImpl, session.apiUrl, token, {
    using: JMAP_ALERT_USING,
    methodCalls: [
      ['Mailbox/get', { accountId: mailAccountId, properties: ['id', 'name', 'role'] }, 'mb0'],
      ['Identity/get', { accountId: subAccountId, properties: ['id', 'email', 'name'] }, 'id0'],
    ],
  });
  const mailboxes = findMethodResponse(metaResp, 'Mailbox/get', 'mb0').list || [];
  const draftBox =
    mailboxes.find((m) => String(m.role || '').toLowerCase() === 'drafts') ||
    mailboxes.find((m) => String(m.role || '').toLowerCase() === 'inbox') ||
    mailboxes[0];
  if (!draftBox?.id) {
    throw new Refusal('network', 'No Fastmail mailbox available to stage alert email.');
  }
  const sentBox = mailboxes.find((m) => String(m.role || '').toLowerCase() === 'sent') || null;
  const identities = findMethodResponse(metaResp, 'Identity/get', 'id0').list || [];
  const want = toEmail.toLowerCase();
  assertAlertRecipientAllowed(want, savedCfg.watcherAllowedEmails, identities);
  const identity =
    identities.find(
      (i) =>
        String(i.email || '')
          .trim()
          .toLowerCase() === want,
    ) || identities[0];
  if (!identity?.id) {
    throw new Refusal('network', 'No Fastmail sending identity found for alert email.');
  }

  const fromEmail = normaliseAlertEmail(identity.email || toEmail) || toEmail;
  const onSuccessUpdateEmail = sentBox?.id
    ? {
        '#alertSub': {
          [`mailboxIds/${draftBox.id}`]: null,
          [`mailboxIds/${sentBox.id}`]: true,
        },
      }
    : undefined;
  const submissionArgs = {
    accountId: subAccountId,
    create: { alertSub: { identityId: identity.id, emailId: '#alertEmail' } },
    ...(onSuccessUpdateEmail ? { onSuccessUpdateEmail } : {}),
  };

  const sendResp = await jmapFetchJson(fetchImpl, session.apiUrl, token, {
    using: JMAP_ALERT_USING,
    methodCalls: [
      [
        'Email/set',
        {
          accountId: mailAccountId,
          create: {
            alertEmail: {
              mailboxIds: { [draftBox.id]: true },
              from: [{ name: 'ThoughtKnot Watcher', email: fromEmail }],
              to: [{ email: toEmail }],
              subject: sanitiseSingleLine(subject, 200),
              textBody: [{ partId: 'body', type: 'text/plain' }],
              bodyValues: { body: { value: textBody } },
              keywords: { $seen: true },
            },
          },
        },
        'em0',
      ],
      ['EmailSubmission/set', submissionArgs, 'sub0'],
    ],
  });
  const emailRes = findMethodResponse(sendResp, 'Email/set', 'em0');
  if (emailRes.notCreated?.alertEmail) {
    throw new Refusal('network', emailRes.notCreated.alertEmail.description || 'Fastmail Email/set rejected alert.');
  }
  const subRes = findMethodResponse(sendResp, 'EmailSubmission/set', 'sub0');
  if (subRes.notCreated?.alertSub) {
    throw new Refusal(
      'network',
      subRes.notCreated.alertSub.description || 'Fastmail EmailSubmission/set rejected alert.',
    );
  }
  return {
    sent: true,
    email_id: emailRes.created?.alertEmail?.id || null,
    submission_id: subRes.created?.alertSub?.id || null,
  };
}

export async function dispatchWatcherNotifications({
  zone = 'research',
  watcher,
  assessed = [],
  artefactId = null,
  executiveSummary = '',
  hiddenAssetLabels = [],
  settingsStore = null,
  fetchImpl = globalThis.fetch,
  execFileImpl = execFileSync,
  platform = process.platform,
}) {
  const cfg = watcher?.notifications || {};
  const rawMin = String(cfg.min_priority || 'high').toLowerCase();
  const minPriority =
    Object.prototype.hasOwnProperty.call(PRIORITY_ORDER, rawMin) && rawMin !== 'not_applicable' ? rawMin : 'high';
  const eligible = selectAlertFindings(assessed, minPriority);
  const result = {
    sent: false,
    min_priority: minPriority,
    matching_count: eligible.length,
    channels: { macos: { sent: false }, email: { sent: false } },
    errors: [],
  };
  if (eligible.length === 0) {
    result.skipped = 'below_threshold';
    return result;
  }

  const protectedAssets = collectProtectedAssets(assessed, hiddenAssetLabels);
  const msg = buildAlertSummaryText(watcher, eligible, artefactId, executiveSummary, protectedAssets);
  // macOS keeps what a notification said, so one from the private vault doesn't say what was found.
  if (settingsStore?.hidesWords) {
    // Mail goes through other computers too.
    const words = 'A watcher found something.';
    const textBody = `${words} Open ThoughtKnot to see it.`;
    Object.assign(msg, { title: 'ThoughtKnot', body: words, subject: `ThoughtKnot: ${words}`, textBody });
  }
  if (zone === 'private') msg.body = 'Open ThoughtKnot to see what a private watcher found.';

  if (cfg.macos_notify) {
    try {
      result.channels.macos = sendMacOsNotification({ title: msg.title, body: msg.body, execFileImpl, platform });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      result.channels.macos = { sent: false, error };
      result.errors.push(`macos: ${error}`);
    }
  }

  const rawEmail = String(cfg.email_to || '').trim();
  if (rawEmail) {
    if (zone === 'private') {
      const error = 'External email alerts are strictly refused for the private Tier 1 zone.';
      result.channels.email = { sent: false, skipped: 'private_zone_refused', error };
      result.errors.push(`email: ${error}`);
    } else {
      try {
        const toEmail = normaliseAlertEmail(rawEmail);
        result.channels.email = await sendFastmailAlert({
          toEmail,
          subject: msg.subject,
          textBody: msg.textBody,
          settingsStore,
          fetchImpl,
        });
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        result.channels.email = { sent: false, error };
        result.errors.push(`email: ${error}`);
      }
    }
  }

  result.sent = Boolean(result.channels.macos.sent || result.channels.email.sent);
  return result;
}
