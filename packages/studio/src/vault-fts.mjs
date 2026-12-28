// Atomic file writes and SQLite FTS5 indexing/search helpers for VaultStore.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_COLLECTIONS } from './schema.mjs';

export function atomicWriteText(filePath, text, mode) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: mode === 0o600 ? 0o700 : 0o755 });
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, filePath);
}

export function sanitizeFtsQuery(raw) {
  const tokens = String(raw || '').match(/[\p{L}\p{N}_-]+/gu);
  if (!tokens || tokens.length === 0) return '';
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' ');
}

export function searchableTextFor(record) {
  const chunks = [];
  for (const key of [
    'name',
    'title',
    'label',
    'text',
    'note',
    'why',
    'definition',
    'summary',
    'body',
    'detail',
    'ocrText',
  ]) {
    if (typeof record[key] === 'string' && record[key].trim()) chunks.push(record[key].trim());
  }
  if (Array.isArray(record.spans)) {
    for (const s of record.spans) {
      if (typeof s.label === 'string') chunks.push(s.label);
      if (typeof s.ocr_text === 'string') chunks.push(s.ocr_text);
    }
  }
  if (record.properties && typeof record.properties === 'object') {
    chunks.push(JSON.stringify(record.properties));
  }
  return chunks.join('\n');
}

export function createFtsSchema(db) {
  db.exec(`
    CREATE TABLE docs (
      rowid INTEGER PRIMARY KEY AUTOINCREMENT,
      collection TEXT NOT NULL,
      record_id TEXT NOT NULL,
      title TEXT NOT NULL,
      topic TEXT NOT NULL,
      status TEXT NOT NULL,
      goal_ids TEXT NOT NULL,
      body TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE docs_fts USING fts5(
      title, body, topic, goal_ids,
      content='docs', content_rowid='rowid'
    );
  `);
}

export function populateFtsIndex(db, listFn, zone) {
  const ins = db.prepare(
    'INSERT INTO docs (collection, record_id, title, topic, status, goal_ids, body) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  let indexed = 0;
  for (const collection of ALL_COLLECTIONS) {
    for (const rec of listFn(zone, collection)) {
      const title = String(rec.name || rec.title || rec.label || rec.id || '');
      const topic = String(rec.topic || '');
      const status = String(rec.trust_status || rec.status || rec.classification?.status || '');
      const goalList = Array.isArray(rec.classification?.goal_ids) ? rec.classification.goal_ids.map(String) : [];
      const paddedGoals = goalList.length > 0 ? ` ${goalList.join(' ')} ` : '';
      ins.run(collection, String(rec.id), title, topic, status, paddedGoals, searchableTextFor(rec));
      indexed += 1;
    }
  }
  db.exec("INSERT INTO docs_fts(docs_fts) VALUES('rebuild');");
  return indexed;
}

export function runFtsQuery(db, fts, { collection = null, goalId = null, limit = 25 } = {}) {
  const clauses = ['docs_fts MATCH ?'];
  const params = [fts];
  if (collection) {
    clauses.push('d.collection = ?');
    params.push(collection);
  }
  if (goalId) {
    clauses.push('INSTR(d.goal_ids, ?) > 0');
    params.push(` ${String(goalId)} `);
  }
  params.push(Math.max(1, Math.min(Number(limit) || 25, 100)));
  const sql = `
    SELECT d.collection, d.record_id, d.title, d.topic, d.status,
           snippet(docs_fts, 1, '[', ']', '...', 14) AS snippet,
           bm25(docs_fts) AS rank
    FROM docs_fts
    JOIN docs d ON d.rowid = docs_fts.rowid
    WHERE ${clauses.join(' AND ')}
    ORDER BY rank
    LIMIT ?
  `;
  return db.prepare(sql).all(...params);
}
