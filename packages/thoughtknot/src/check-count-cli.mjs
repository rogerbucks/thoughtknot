#!/usr/bin/env node
// Counts checked notes and any whose check the vault can't account for. Reads only, and prints numbers, never notes.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AppSettingsStore } from './app-settings.mjs';
import { saysChecked } from './checked-records.mjs';
import { isCopyMarkedPrivate, isMarkedPrivate } from './marked-private.mjs';
import { resolveConfigDir, resolveDefaultVaultRoot } from './mcp-html.mjs';
import { Refusal } from './schema.mjs';
import { StudioSqliteCoordinator, hasLocalResearchSqlite } from './sqlite-mission-adapter.mjs';

const parse = (raw) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) || {};
  } catch {
    return {};
  }
};

/** Whether the copy of the check inside a stored note says it is checked. */
function copySaysChecked(contentJson, propertiesJson) {
  const content = parse(contentJson);
  return [content, parse(parse(content.properties)._lens_meta), parse(parse(propertiesJson)._lens_meta)].some(
    (copy) => saysChecked(copy.trust_status) || saysChecked(copy.status),
  );
}

/** Whether a history entry wrote a copy that says checked. */
function entrySaysChecked(entry) {
  const diff = parse(entry.diff_json);
  if (!Array.isArray(diff)) return copySaysChecked(diff.content_json, diff.properties_json);
  const after = (name) => diff.find((d) => d.path === `/${name}`)?.after;
  return copySaysChecked(after('content_json'), after('properties_json'));
}

/** Whether an assistant could have written a history entry: by itself, or through the app inside its chat. */
const mayBeAssistant = (entry) => entry.actor_kind === 'ai' || /^(ai|mcp)/.test(entry.source);

/** Counts from an open research database. */
export function countChecks(db) {
  const out = { notes: 0, checked: 0, copyByAssistant: 0, copyByOther: 0, afterAssistant: 0, noHistory: 0 };
  const history = db.prepare(
    "SELECT op, source, actor_kind, trust_status, diff_json FROM revisions WHERE table_name = 'nodes' AND record_id = ? ORDER BY rev_id",
  );
  const rows = db.prepare('SELECT id, trust_status, content_json, properties_json FROM nodes WHERE deleted_at IS NULL');
  for (const row of rows.all()) {
    out.notes += 1;
    const isChecked = row.trust_status === 'official';
    if (!isChecked && !copySaysChecked(row.content_json, row.properties_json)) continue;
    const entries = history.all(row.id);
    const byAssistant = entries.some((e) => mayBeAssistant(e) && e.trust_status !== 'official' && entrySaysChecked(e));
    if (!isChecked) {
      out[byAssistant ? 'copyByAssistant' : 'copyByOther'] += 1;
      continue;
    }
    out.checked += 1;
    if (byAssistant) out.afterAssistant += 1;
    else if (!entries.some((e) => e.op === 'insert')) out.noHistory += 1;
  }
  return { ...out, marked: countMarked(db) };
}

const NAMES = { nodes: 'notes', edges: 'links', placements: 'places', revisions: 'history' };
const COPIES = 'frozen copies and other';

/** Counts the rows that hold a private mark, by kind. What is in the Bin has a count of its own. The search index holds copies. */
function countMarked(db) {
  const found = {};
  const columns = db
    .prepare(
      `SELECT t.name AS "table", c.name AS "column" FROM sqlite_master t, pragma_table_info(t.name) c
       WHERE t.type = 'table' AND t.sql NOT LIKE 'CREATE VIRTUAL%'
         AND (c.name LIKE '%\\_json' ESCAPE '\\' OR c.name IN ('representations', 'inspector_hint', 'deleted_at'))`,
    )
    .all();
  for (const table of new Set(columns.map((one) => one.table))) {
    const own = columns.filter((one) => one.table === table).map(({ column }) => `"${column}"`);
    const name = NAMES[table] ?? COPIES;
    // A copy keeps the columns of a note as texts inside its JSON. In a note itself such a text is only an example.
    const isMarked = name === 'history' || name === COPIES ? isCopyMarkedPrivate : isMarkedPrivate;
    for (const { deleted_at: gone, ...texts } of db.prepare(`SELECT ${own.join(', ')} FROM "${table}"`).iterate()) {
      if (!Object.values(texts).some((text) => /privacy_tier|\\u/.test(text) && isMarked(text))) continue;
      const kind = gone ? 'in the Bin' : name;
      found[kind] = (found[kind] ?? 0) + 1;
    }
  }
  return found;
}

export function runCheckCount(argv, { env = process.env, homeDir = os.homedir() } = {}) {
  const { values } = parseArgs({ args: argv, options: { vault: { type: 'string' } } });
  const settings = new AppSettingsStore({ configDir: resolveConfigDir(homeDir, env), homeDir });
  const vaultRoot = values.vault || settings.getSettings().resolvedVaultRoot || resolveDefaultVaultRoot(homeDir);
  if (!hasLocalResearchSqlite(vaultRoot)) throw new Refusal('not_found', `No research.sqlite in ${vaultRoot}.`);
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'cli', env, readOnly: true });
  try {
    const n = countChecks(coordinator.researchDb.db);
    const marked = Object.values(n.marked).reduce((sum, count) => sum + count, 0);
    const where = Object.entries(n.marked).map(([name, count]) => `${name} ${count}`);
    return [
      `Vault: ${vaultRoot} (read only, no notes were changed)`,
      `Notes: ${n.notes}, of which checked: ${n.checked}`,
      `A. Checked, but an assistant may have written a check into them first: ${n.afterAssistant}`,
      `B. Not checked, but an assistant may have written a check into them: ${n.copyByAssistant}`,
      `C. Not checked, but an older copy inside says so: ${n.copyByOther}`,
      `D. Checked, with no record of how they were added: ${n.noHistory}`,
      `E. Marked private, but in the research notes: ${marked}${marked ? ` (${where.join(', ')})` : ''}`,
      n.afterAssistant + n.copyByAssistant + n.copyByOther + n.noHistory + marked === 0
        ? 'Result: nothing needs a look.'
        : 'Result: some notes need a look.',
    ].join('\n');
  } finally {
    coordinator.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(runCheckCount(process.argv.slice(2)));
  } catch (err) {
    console.error(err?.message || String(err));
    process.exitCode = 1;
  }
}
