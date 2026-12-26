#!/usr/bin/env node
// Rebuildable per-zone SQLite FTS5 indexer and cited JSON query CLI.
// Uses built-in node:sqlite (zero external dependencies). Canonical truth stays on disk.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { resolveZoneTier } from './intake.mjs';
import { isSafeRelativePath, validateEntity } from './schema-validate.mjs';

function indexDbPath(rootDir) {
  return path.join(rootDir, '.cache', 'index.sqlite');
}

function safeReadRelativeText(rootDir, relPath) {
  if (!isSafeRelativePath(relPath)) return '';
  const abs = path.resolve(rootDir, relPath);
  const resolvedRoot = path.resolve(rootDir);
  if (!abs.startsWith(resolvedRoot + path.sep)) return '';
  if (!fs.existsSync(abs)) return '';
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return '';
  }
}

function sanitizeFtsQuery(rawQuery) {
  const tokens = String(rawQuery || '').match(/[\p{L}\p{N}_-]+/gu);
  if (!tokens || tokens.length === 0) return '';
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' ');
}

function initSchema(db) {
  db.exec(`
    PRAGMA journal_mode = DELETE;
    CREATE TABLE entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      privacy_tier TEXT NOT NULL,
      status TEXT NOT NULL,
      goal_ids_json TEXT NOT NULL,
      topics_json TEXT NOT NULL,
      goal_ids_text TEXT NOT NULL,
      topics_text TEXT NOT NULL,
      entity_file TEXT NOT NULL,
      citation_file TEXT NOT NULL,
      span_id TEXT,
      start_line INTEGER,
      end_line INTEGER,
      box_json TEXT,
      body_text TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE entries_fts USING fts5(
      title,
      body_text,
      goal_ids_text,
      topics_text,
      content='entries',
      content_rowid='id'
    );
    CREATE TRIGGER entries_ai AFTER INSERT ON entries BEGIN
      INSERT INTO entries_fts(rowid, title, body_text, goal_ids_text, topics_text)
      VALUES (new.id, new.title, new.body_text, new.goal_ids_text, new.topics_text);
    END;
  `);
}

function countLines(text) {
  if (!text) return 1;
  return text.split(/\r?\n/).length;
}

export function rebuildIndex(options = {}) {
  const rootDir = path.resolve(options.root || '.');
  const tier = resolveZoneTier(rootDir, options.tier);
  const entitiesDir = path.join(rootDir, 'entities');
  const cacheDir = path.join(rootDir, '.cache');
  fs.mkdirSync(cacheDir, { recursive: true });

  const dbPath = indexDbPath(rootDir);
  const tmpDbPath = path.join(cacheDir, `.tmp-index-${process.pid}-${crypto.randomBytes(4).toString('hex')}.sqlite`);
  const db = new DatabaseSync(tmpDbPath);
  const warnings = [];
  let entityCount = 0;
  let rowCount = 0;

  try {
    initSchema(db);
    const insertStmt = db.prepare(`
      INSERT INTO entries (
        entity_id, kind, title, privacy_tier, status,
        goal_ids_json, topics_json, goal_ids_text, topics_text,
        entity_file, citation_file, span_id, start_line, end_line, box_json, body_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertRow = (row) => {
      insertStmt.run(
        row.entity_id,
        row.kind,
        row.title,
        row.privacy_tier,
        row.status,
        JSON.stringify(row.goal_ids),
        JSON.stringify(row.topics),
        row.goal_ids.join(' '),
        row.topics.join(' '),
        row.entity_file,
        row.citation_file,
        row.span_id ?? null,
        row.start_line ?? null,
        row.end_line ?? null,
        row.box ? JSON.stringify(row.box) : null,
        row.body_text,
      );
      rowCount++;
    };

    if (fs.existsSync(entitiesDir)) {
      const files = fs.readdirSync(entitiesDir).filter((f) => f.endsWith('.json') && !f.startsWith('.')).sort();
      for (const file of files) {
        const entityFileRel = `entities/${file}`;
        let entity;
        try {
          entity = JSON.parse(fs.readFileSync(path.join(entitiesDir, file), 'utf8'));
        } catch (err) {
          warnings.push(`skipped invalid JSON ${entityFileRel}: ${err.message}`);
          continue;
        }
        const check = validateEntity(entity, { expectedPrivacyTier: tier });
        if (!check.valid) {
          warnings.push(`skipped ${entityFileRel}: ${check.errors.join('; ')}`);
          continue;
        }

        entityCount++;
        const reps = entity.representations || {};
        const spans = Array.isArray(entity.spans) ? entity.spans : [];
        const goalIds = entity.classification.goal_ids;
        const topics = entity.classification.topics;

        const baseRow = {
          entity_id: entity.id,
          kind: entity.kind,
          title: entity.title,
          privacy_tier: entity.control.privacy_tier,
          status: entity.classification.status,
          goal_ids: goalIds,
          topics,
          entity_file: entityFileRel,
        };

        let primaryBody = '';
        let citationFile = entityFileRel;
        let primarySpanId = null;
        let startLine = null;
        let endLine = null;

        if (reps.markdown_body) {
          const mdText = safeReadRelativeText(rootDir, reps.markdown_body);
          if (mdText) {
            primaryBody = mdText;
            citationFile = reps.markdown_body;
            const matchingSpan = spans.find(
              (s) => s.type === 'text_block_range' && s.source_file === reps.markdown_body,
            );
            primarySpanId = matchingSpan?.span_id ?? null;
            startLine = matchingSpan?.start_line ?? 1;
            endLine = matchingSpan?.end_line ?? countLines(mdText);
          }
        } else if (reps.ocr_text_file) {
          const ocrText = safeReadRelativeText(rootDir, reps.ocr_text_file);
          if (ocrText) {
            primaryBody = ocrText;
            citationFile = reps.ocr_text_file;
            startLine = 1;
            endLine = countLines(ocrText);
          }
        }

        if (entity.kind === 'connector' && entity.connector?.label) {
          primaryBody = [entity.connector.relation_type, entity.connector.label, primaryBody].filter(Boolean).join('\n');
        }

        insertRow({
          ...baseRow,
          citation_file: citationFile,
          span_id: primarySpanId,
          start_line: startLine,
          end_line: endLine,
          box: null,
          body_text: primaryBody,
        });

        for (const span of spans) {
          if (span.type === 'region_box' && typeof span.ocr_text === 'string' && span.ocr_text.trim().length > 0) {
            insertRow({
              ...baseRow,
              citation_file: span.source_file,
              span_id: span.span_id,
              start_line: null,
              end_line: null,
              box: span.box,
              body_text: span.ocr_text,
            });
          }
        }

        if (entity.kind === 'connector' && entity.connector?.promoted_note_file) {
          const promotedText = safeReadRelativeText(rootDir, entity.connector.promoted_note_file);
          if (promotedText) {
            insertRow({
              ...baseRow,
              citation_file: entity.connector.promoted_note_file,
              span_id: null,
              start_line: 1,
              end_line: countLines(promotedText),
              box: null,
              body_text: promotedText,
            });
          }
        }
      }
    }
  } finally {
    db.close();
  }

  fs.renameSync(tmpDbPath, dbPath);
  if (tier === 'tier1_private') {
    fs.chmodSync(dbPath, 0o600);
  }

  return {
    root: rootDir,
    privacy_tier: tier,
    index_file: dbPath,
    entities_indexed: entityCount,
    rows_indexed: rowCount,
    warnings,
  };
}

export function queryIndex(options = {}) {
  const rootDir = path.resolve(options.root || '.');
  const tier = resolveZoneTier(rootDir, options.tier);
  const rawQuery = options.query || '';
  const ftsQuery = sanitizeFtsQuery(rawQuery);
  const goalFilter = options.goal || null;
  const topicFilter = options.topic || null;
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 20;

  const dbPath = indexDbPath(rootDir);
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Index not found at "${dbPath}". Run --rebuild first.`);
  }

  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    let rows;
    if (ftsQuery) {
      const stmt = db.prepare(`
        SELECT e.*, bm25(entries_fts) AS rank, snippet(entries_fts, 1, '[', ']', '...', 18) AS snippet
        FROM entries_fts
        JOIN entries e ON e.id = entries_fts.rowid
        WHERE entries_fts MATCH ? AND e.privacy_tier = ?
        ORDER BY rank ASC
        LIMIT ?
      `);
      rows = stmt.all(ftsQuery, tier, Math.max(limit * 4, 100));
    } else {
      const stmt = db.prepare(`
        SELECT e.*, 0 AS rank, substr(e.body_text, 1, 180) AS snippet
        FROM entries e
        WHERE e.privacy_tier = ?
        ORDER BY e.id DESC
        LIMIT ?
      `);
      rows = stmt.all(tier, Math.max(limit * 4, 100));
    }

    const filtered = [];
    for (const row of rows) {
      const goalIds = JSON.parse(row.goal_ids_json);
      const topics = JSON.parse(row.topics_json);
      if (goalFilter && !goalIds.includes(goalFilter)) continue;
      if (topicFilter && !topics.includes(topicFilter)) continue;
      filtered.push({
        entity_id: row.entity_id,
        kind: row.kind,
        title: row.title,
        privacy_tier: row.privacy_tier,
        status: row.status,
        goal_ids: goalIds,
        topics,
        entity_file: row.entity_file,
        citation: {
          file: row.citation_file,
          span_id: row.span_id,
          start_line: row.start_line,
          end_line: row.end_line,
          box: row.box_json ? JSON.parse(row.box_json) : null,
        },
        snippet: row.snippet || '',
        rank: row.rank,
      });
      if (filtered.length >= limit) break;
    }

    return {
      query: rawQuery,
      root: rootDir,
      privacy_tier: tier,
      count: filtered.length,
      results: filtered,
    };
  } finally {
    db.close();
  }
}

function parseCliArgs(argv) {
  const opts = { rebuild: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') opts.root = argv[++i];
    else if (arg === '--tier') opts.tier = argv[++i];
    else if (arg === '--rebuild') opts.rebuild = true;
    else if (arg === '--query') opts.query = argv[++i];
    else if (arg === '--goal') opts.goal = argv[++i];
    else if (arg === '--topic') opts.topic = argv[++i];
    else if (arg === '--limit') opts.limit = Number.parseInt(argv[++i], 10);
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help || !opts.root || (!opts.rebuild && opts.query === undefined)) {
      console.log(
        'Usage: node cli/index.mjs --root <dir> [--tier tier2_research|tier1_private] (--rebuild | --query "<text>") [--goal <id>] [--topic <t>] [--limit <n>] [--json]',
      );
      process.exit(opts.help ? 0 : 1);
    }
    const output = opts.rebuild ? rebuildIndex(opts) : queryIndex(opts);
    if (opts.json) {
      console.log(JSON.stringify(output, null, 2));
    } else if (opts.rebuild) {
      console.log(`Indexed ${output.entities_indexed} entities (${output.rows_indexed} rows) into ${output.index_file}`);
      for (const w of output.warnings) console.warn(`Warning: ${w}`);
    } else {
      console.log(`Found ${output.count} result(s) for "${output.query}"`);
      for (const r of output.results) {
        const spanLabel = r.citation.span_id ? `#${r.citation.span_id}` : '';
        console.log(`- [${r.entity_id}] ${r.title} (${r.citation.file}${spanLabel})`);
      }
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
