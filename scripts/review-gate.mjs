#!/usr/bin/env node
// Which pull requests wait for Claude's review before they merge, and what that review said (#3294).
// Roger agreed on 30 Dec 2026 that only the risky areas below wait. Everything else merges as before.
//
// Usage: node scripts/review-gate.mjs scope    changed paths on stdin; prints true or false
//        node scripts/review-gate.mjs verdict  review JSON in $REVIEW; annotates the pull request, and fails on a
//                                              serious finding or when there is no review to read
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = 'packages/thoughtknot/src/';
const WEB = 'packages/thoughtknot/web/';

/** The risky areas. An entry that ends in `/` or `*` matches what starts with it; any other entry is one exact file. */
export const RISKY = {
  'workflows and this list': ['.github/', 'scripts/review-gate.mjs', 'scripts/check-*', 'scripts/code-scan.mjs'],
  'database upgrades': [`${SRC}migrations/`, `${SRC}sqlite-migrations.mjs`, `${SRC}sqlite-engine.mjs`],
  'the vault itself': [
    `${SRC}vault-store.mjs`,
    `${SRC}sqlite-vault-*`,
    `${SRC}core-repo*`,
    `${SRC}core-data*`,
    `${SRC}core-revisions.mjs`,
    `${SRC}who-writes.mjs`,
    `${SRC}baseline*`,
    `${SRC}merge-changes.mjs`,
    `${SRC}checked-records.mjs`,
    `${SRC}exit-hatch.mjs`,
    `${SRC}bundle-lines.mjs`,
    `${SRC}embed-privacy.mjs`,
    `${SRC}field-privacy.mjs`,
    `${WEB}field-*`,
    `${WEB}formula-*`,
    `${WEB}exact-*`,
    `${SRC}legacy-migrate*`,
  ],
  'encryption and keys': [
    `${SRC}crypto-vault.mjs`,
    `${SRC}key-ring.mjs`,
    `${SRC}recovery-key.mjs`,
    `${SRC}blob-store.mjs`,
    `${SRC}stored-files*`,
    `${SRC}media-files.mjs`,
    `${SRC}file-versions.mjs`,
    `${SRC}folder-load*`,
    `${SRC}export-*`,
    // The list of workspaces, their keys and the wall between them (#3553).
    `${SRC}space-*`,
    `${SRC}spaces.mjs`,
    `${SRC}server-spaces.mjs`,
    `${SRC}problem-routes.mjs`,
    `${SRC}private-lifecycle.mjs`,
    `${SRC}app-settings.mjs`,
    `${SRC}settings-*`,
    `${SRC}tls-setup.mjs`,
  ],
  'sign-in': [
    `${SRC}passkey-*`,
    `${SRC}http-guards.mjs`,
    `${SRC}server.mjs`,
    `${SRC}server-routes.mjs`,
    `${SRC}server-external-mcp.mjs`,
    `${SRC}external-*`,
  ],
  'AI write tools': [
    `${SRC}mcp-*`,
    `${SRC}app-window.mjs`,
    // What an AI may do, and what is left out for it (#3584).
    `${SRC}ai-*`,
    `${SRC}leave-out*`,
    `${SRC}assistant-store.mjs`,
    `${SRC}only-for-user.mjs`,
    `${SRC}user-views.mjs`,
    `${SRC}core-view-source.mjs`,
    `${SRC}last-views.mjs`,
    `${SRC}watcher-mcp.mjs`,
    `${SRC}publisher-mcp.mjs`,
    `${SRC}workback-mcp.mjs`,
    `${SRC}schema.mjs`,
    `${SRC}core-constraints.mjs`,
    `${SRC}core-security.mjs`,
    `${SRC}server-core-*`,
    `${SRC}typing-key.mjs`,
    `${SRC}kept-drafts.mjs`,
    `${SRC}reminders.mjs`,
    `${SRC}reminder-notices.mjs`,
    `${SRC}working-autorules.mjs`,
    `${SRC}sqlcipher-adapter.mjs`,
  ],
  // These used to wait only because each new screen file was listed in src/mcp-stage2-bundle.mjs. That list is gone
  // (#3384), and the review had found faults here that damaged a note's words, so they wait by name.
  'the note screen': [
    `${WEB}note-screen*`,
    `${WEB}item-size.js`,
    `${WEB}item-fold.js`,
    `${WEB}item-map.js`,
    `${WEB}item-place.js`,
    `${WEB}private-lock.js`,
    `${WEB}note-vault-change.js`,
    `${WEB}card-name.js`,
    `${WEB}new-cards.js`,
    `${WEB}note-escape.js`,
    `${WEB}note-field*`,
    `${WEB}note-table*`,
    `${WEB}note-options*`,
    `${WEB}note-rules*`,
    `${WEB}note-colours.js`,
    `${WEB}note-looks.js`,
    `${WEB}note-group*`,
    `${WEB}note-many.js`,
    `${WEB}note-dates.js`,
    `${WEB}note-totals.js`,
    `${WEB}note-formula*`,
    `${WEB}note-timeline*`,
    `${WEB}note-show*`,
    `${WEB}note-slide-choices.js`,
    `${WEB}timeline-engine.js`,
    `${WEB}note-column.js`,
    `${WEB}note-export.js`,
    `${WEB}note-files.js`,
    `${WEB}note-copy.js`,
    `${WEB}note-markdown.js`,
    `${WEB}note-picture.js`,
    `${WEB}note-words.js`,
    `${WEB}note-page.js`,
    `${WEB}save-state.js`,
    `${WEB}save-sign.js`,
    `${WEB}kept-typing.js`,
    `${WEB}kept-form.js`,
    `${WEB}vault-typing.js`,
    `${WEB}own-typing.js`,
    `${WEB}page-keeping.js`,
    // Which layout the note opens in, kept as soon as it is picked.
    `${WEB}note-layout-keep.js`,
    // Moves many items at once.
    `${WEB}note-screen-map-tidy.js`,
    `${WEB}note-screen-line-panel.js`,
    `${WEB}note-screen-lines.js`,
    `${WEB}note-screen-lines-away.js`,
    `${WEB}note-tree.js`,
    // Links two items, and takes a link away.
    `${WEB}note-links.js`,
    // Makes a note in a lane, and moves the rows of a data table.
    `${WEB}note-new-button.js`,
    `${WEB}data-table-drag.js`,
    // Sets how far an item is, and changes fields side by side.
    `${WEB}note-measures.js`,
    `${WEB}note-lane-rows.js`,
    `${WEB}note-compare.js`,
    // Ticks things off, and puts flashcards aside.
    `${WEB}note-done.js`,
    `${WEB}note-cards.js`,
    `${WEB}note-read-layouts.js`,
    // Puts items in boxes, and sets the two fields of a matrix.
    `${WEB}note-boxes.js`,
    `${WEB}note-box-sets.js`,
    // Sets tags on the items that are moved.
    `${WEB}note-overlap.js`,
    `${WEB}note-overlap-tags.js`,
    `${WEB}moving-marks.js`,
    `${WEB}drawn-words.js`,
  ],
  // A fault in one of these shows on every screen (#3854). The table in docs/design/ui-standard.md, section 3, names them.
  'shared parts': [
    `${WEB}window-parts.js`,
    `${WEB}step-window.js`,
    `${WEB}mm-chrome.js`,
    `${WEB}words.js`,
    `${WEB}region.js`,
    `${WEB}side-bar*`,
    `${WEB}save-this.js`,
    `${WEB}saved-here.js`,
    `${WEB}kept-copy.js`,
    `${WEB}settings-switch.js`,
    `${WEB}name-box.js`,
    `${WEB}note-overview-zoom.js`,
    `${WEB}note-phone.js`,
    `${WEB}note-navigate.js`,
    `${WEB}note-used-list.js`,
    `${WEB}note-tabs.js`,
    `${WEB}note-view*`,
    `${WEB}note-embed-view.js`,
    `${WEB}data-from.js`,
    `${WEB}live-search.js`,
    `${WEB}record-facts.js`,
    `${WEB}note-draft-goals.js`,
    `${WEB}kept-back.js`,
    `${WEB}work-back.js`,
    `${WEB}note-chart-style.js`,
    `${WEB}note-flow.js`,
    `${WEB}note-line.js`,
    `${WEB}note-add-source.js`,
    `${WEB}note-watchers.js`,
    `${WEB}record-kinds.js`,
    `${WEB}app-screens.js`,
    `${WEB}app-screen-copy.js`,
    `${WEB}start-page.js`,
    `${WEB}record-scores.js`,
  ],
  // It must never hold what a note says, and no assistant may read it (#3533).
  'the problem log': [`${SRC}problem-*`, `${WEB}problem-*`, `${SRC}app-check.mjs`, `${SRC}job-problems.mjs`],
  'backup and restore': [
    `${SRC}vault-backup.mjs`,
    `${SRC}backup-*`,
    `${SRC}safe-restore.mjs`,
    `${SRC}swap-files.mjs`,
    `${SRC}practice-restore.mjs`,
  ],
  // It can run anything a screen offers, deleting included (#3425).
  'the list of actions': [
    `${WEB}app-actions.js`,
    `${WEB}app-shell-actions.js`,
    `${WEB}app-palette.js`,
    `${WEB}app-shortcuts.js`,
    `${WEB}palette-sources.js`,
  ],
};

const matches = (path, entry) => (/[/*]$/.test(entry) ? path.startsWith(entry.replace(/\*$/, '')) : path === entry);

/** Words alone never wait: claude-review.yml does not run for a pull request that changes only Markdown. */
export function isRisky(paths) {
  const entries = Object.values(RISKY).flat();
  return paths.some((path) => !path.endsWith('.md') && entries.some((entry) => matches(path, entry)));
}

const escapeData = (text) => String(text).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (text) => escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** Turns the review's JSON into annotations, a summary page and pass or fail. No review counts as a fail. */
export function readVerdict(raw) {
  let review = null;
  try {
    review = JSON.parse(raw);
  } catch {
    // handled below, with a review that has the wrong shape
  }
  if (typeof review?.summary !== 'string' || !Array.isArray(review.findings)) {
    const text = 'The review left no result, so it does not count. Run this job again.';
    return { ok: false, summary: `### Claude review\n\n${text}\n`, annotations: [`::error::${text}`] };
  }
  const serious = review.findings.filter((f) => f.severity === 'serious').length;
  const annotations = review.findings.map((f) => {
    const level = f.severity === 'serious' ? 'error' : 'warning';
    const line = Number.isInteger(f.line) && f.line > 0 ? `,line=${f.line}` : '';
    return `::${level} file=${escapeProperty(f.path)}${line}::${escapeData(f.text)}`;
  });
  const list = review.findings.map((f) => `- **${f.severity}** \`${f.path}:${f.line}\` ${f.text}`).join('\n');
  const summary = `### Claude review: ${serious} serious, ${review.findings.length - serious} minor\n\n${review.summary}\n\n${list}\n`;
  return { ok: serious === 0, summary, annotations };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'scope') {
    console.log(isRisky(readFileSync(0, 'utf8').split('\n').filter(Boolean)));
  } else if (command === 'verdict') {
    const { ok, summary, annotations } = readVerdict(process.env.REVIEW ?? '');
    for (const line of annotations) console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    if (!ok) process.exitCode = 1;
  } else {
    console.error('Usage: node scripts/review-gate.mjs scope | verdict');
    process.exitCode = 2;
  }
}
