// Where the mesh's local store keeps its rows (mesh-index.ts): in memory, or in SQLite inside the process through an
// engine the host hands in. Both answer each read alike, in the order the rows were put (embedded_backends).
import type { GroupedBy } from './scale-groups.ts';
import type { LinkRow, MeshBackend, NoteRows, Span, ThingRow } from './mesh-index-rows.ts';

/** Each note's things by group, in order, made the first time a group is asked for. */
const grouped = new WeakMap<NoteRows, Map<string, ThingRow[]>>();
function byGroup(rows: NoteRows): Map<string, ThingRow[]> {
  let made = grouped.get(rows);
  if (made) return made;
  made = new Map();
  for (const t of rows.things) {
    const list = made.get(t.group);
    if (list) list.push(t);
    else made.set(t.group, [t]);
  }
  grouped.set(rows, made);
  return made;
}

/** The index kept in memory. */
export function memoryBackend(): MeshBackend {
  const kept = new Map<string, NoteRows>();
  return {
    kind: 'memory',
    put: (rows) => void kept.set(rows.note, rows),
    drop: (note) => void kept.delete(note),
    version: (note) => kept.get(note)?.version ?? null,
    notes: () => [...kept.keys()].sort(),
    groups: (note) => ({ groups: kept.get(note)?.groups ?? [], between: kept.get(note)?.between ?? [] }),
    things: (note, groups) => {
      const rows = kept.get(note);
      if (!rows) return [];
      // one group's things are found by its index, so reading a huge note a group at a time never scans every thing
      if (groups.length === 1) return byGroup(rows).get(groups[0] ?? '') ?? [];
      const wanted = new Set(groups);
      return rows.things.filter((t) => wanted.has(t.group));
    },
    links: (note) => kept.get(note)?.links ?? [],
    inside: (note, group) => (kept.get(note)?.links ?? []).filter((l) => l.fromGroup === group && l.toGroup === group),
  };
}

/** A SQLite engine in the process: runs one statement with its parameters and gives back its rows. */
export interface SqlEngine {
  run(sql: string, params?: readonly (string | number | null)[]): Record<string, unknown>[];
  /** Runs `fn` inside one SQLite transaction when the host engine wraps transactions itself. */
  transaction?<T>(fn: () => T): T;
}

const MESH_SCHEMA_VERSION = 1;

const TABLES = [
  'CREATE TABLE IF NOT EXISTS notes (note TEXT PRIMARY KEY, version TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS things (note TEXT NOT NULL, graph TEXT NOT NULL, place INTEGER NOT NULL,
     key TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, grp TEXT NOT NULL, props TEXT NOT NULL,
     line INTEGER, end_line INTEGER)`,
  `CREATE TABLE IF NOT EXISTS links (note TEXT NOT NULL, graph TEXT NOT NULL, n INTEGER NOT NULL,
     place INTEGER NOT NULL, src TEXT NOT NULL, type TEXT NOT NULL, reading TEXT NOT NULL, dst TEXT NOT NULL,
     src_grp TEXT NOT NULL, dst_grp TEXT NOT NULL, line INTEGER, end_line INTEGER)`,
  `CREATE TABLE IF NOT EXISTS thing_groups (note TEXT NOT NULL, graph TEXT NOT NULL, place INTEGER NOT NULL,
     id TEXT NOT NULL, label TEXT NOT NULL, by TEXT NOT NULL, things INTEGER NOT NULL, links INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS group_links (note TEXT NOT NULL, graph TEXT NOT NULL, place INTEGER NOT NULL,
     src TEXT NOT NULL, dst TEXT NOT NULL, links INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS things_by_group ON things (note, grp, place)',
  'CREATE INDEX IF NOT EXISTS things_by_note_place ON things (note, place, graph, key, kind, text, grp)',
  'CREATE INDEX IF NOT EXISTS things_by_key ON things (note, key, graph, place)',
  'CREATE INDEX IF NOT EXISTS things_by_text ON things (note, text, place)',
  'CREATE INDEX IF NOT EXISTS links_by_group ON links (note, src_grp, dst_grp, place)',
  'CREATE INDEX IF NOT EXISTS links_by_note_place ON links (note, place)',
  'CREATE INDEX IF NOT EXISTS links_by_graph_n ON links (note, graph, n, place)',
  'CREATE INDEX IF NOT EXISTS links_by_src ON links (note, src)',
  'CREATE INDEX IF NOT EXISTS links_by_dst ON links (note, dst)',
  'CREATE INDEX IF NOT EXISTS thing_groups_by_note ON thing_groups (note, place)',
  'CREATE INDEX IF NOT EXISTS group_links_by_note ON group_links (note, place)',
];

const NOTE_TABLES = ['notes', 'things', 'links', 'thing_groups', 'group_links'] as const;

const str = (v: unknown): string => String(typeof v === 'string' || typeof v === 'number' ? v : '');
const num = (v: unknown): number => Number(v ?? 0);
const span = (r: Record<string, unknown>): Span | null =>
  r['line'] === null || r['line'] === undefined ? null : { line: num(r['line']), end: num(r['end_line']) };

/** Runs `fn` inside one SQLite write transaction so multi-row updates stay atomic and fast. */
function inTransaction<T>(engine: SqlEngine, fn: () => T): T {
  if (engine.transaction) return engine.transaction(fn);
  engine.run('BEGIN IMMEDIATE');
  try {
    const out = fn();
    engine.run('COMMIT');
    return out;
  } catch (err) {
    try {
      engine.run('ROLLBACK');
    } catch {
      // Ignore rollback failures when SQLite already rolled back.
    }
    throw err;
  }
}

/** Creates or upgrades the mesh index schema atomically using PRAGMA user_version. */
function ensureSchema(engine: SqlEngine): void {
  const version = num(engine.run('PRAGMA user_version')[0]?.['user_version']);
  if (version >= MESH_SCHEMA_VERSION) return;
  inTransaction(engine, () => {
    for (const ddl of TABLES) engine.run(ddl);
    engine.run(`PRAGMA user_version = ${MESH_SCHEMA_VERSION}`);
  });
  engine.run('PRAGMA analysis_limit = 400');
  engine.run('PRAGMA optimize');
}

/** Removes all rows belonging to `note` inside the caller's transaction. */
function deleteNoteRows(engine: SqlEngine, note: string): void {
  for (const t of NOTE_TABLES) engine.run(`DELETE FROM ${t} WHERE note = ?`, [note]);
}

/** Writes all rows of `rows` inside the caller's transaction, putting `notes` (version) last. */
function insertNoteRows(engine: SqlEngine, rows: NoteRows): void {
  rows.things.forEach((t, i) =>
    engine.run('INSERT INTO things VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      t.note,
      t.graph,
      i,
      t.key,
      t.kind,
      t.text,
      t.group,
      t.props,
      t.span?.line ?? null,
      t.span?.end ?? null,
    ]),
  );
  rows.links.forEach((l, i) =>
    engine.run('INSERT INTO links VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      l.note,
      l.graph,
      l.n,
      i,
      l.from,
      l.type,
      l.reading,
      l.to,
      l.fromGroup,
      l.toGroup,
      l.span?.line ?? null,
      l.span?.end ?? null,
    ]),
  );
  rows.groups.forEach((g, i) =>
    engine.run('INSERT INTO thing_groups VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      g.note,
      g.graph,
      i,
      g.id,
      g.label,
      g.by,
      g.things,
      g.links,
    ]),
  );
  rows.between.forEach((b, i) =>
    engine.run('INSERT INTO group_links VALUES (?, ?, ?, ?, ?, ?)', [b.note, b.graph, i, b.from, b.to, b.links]),
  );
  // version is written last so a partial write can never look fresh
  engine.run('INSERT INTO notes VALUES (?, ?)', [rows.note, rows.version]);
}

/** The index kept in SQLite, through `engine`. Rows come back in the order they were put. */
export function sqliteBackend(engine: SqlEngine): MeshBackend {
  ensureSchema(engine);
  return {
    kind: 'sqlite',
    put(rows) {
      inTransaction(engine, () => {
        deleteNoteRows(engine, rows.note);
        insertNoteRows(engine, rows);
      });
    },
    drop(note) {
      inTransaction(engine, () => deleteNoteRows(engine, note));
    },
    version: (note) => {
      const [r] = engine.run('SELECT version FROM notes WHERE note = ?', [note]);
      return r ? str(r['version']) : null;
    },
    notes: () => engine.run('SELECT note FROM notes ORDER BY note').map((r) => str(r['note'])),
    groups: (note) => ({
      groups: engine.run('SELECT * FROM thing_groups WHERE note = ? ORDER BY place', [note]).map((r) => ({
        note: str(r['note']),
        graph: str(r['graph']),
        id: str(r['id']),
        label: str(r['label']),
        by: str(r['by']) as GroupedBy,
        things: num(r['things']),
        links: num(r['links']),
      })),
      between: engine.run('SELECT * FROM group_links WHERE note = ? ORDER BY place', [note]).map((r) => ({
        note: str(r['note']),
        graph: str(r['graph']),
        from: str(r['src']),
        to: str(r['dst']),
        links: num(r['links']),
      })),
    }),
    things: (note, groups) =>
      groups.length === 0
        ? []
        : engine
            .run(
              `SELECT * FROM things WHERE note = ? AND grp IN (${groups.map(() => '?').join(', ')}) ORDER BY place`,
              [note, ...groups],
            )
            .map(thingRow),
    briefs: (note) =>
      engine.run('SELECT graph, key, kind, text, grp FROM things WHERE note = ? ORDER BY place', [note]).map((r) => ({
        graph: str(r['graph']),
        key: str(r['key']),
        kind: str(r['kind']),
        text: str(r['text']),
        group: str(r['grp']),
      })),
    links: (note) => engine.run('SELECT * FROM links WHERE note = ? ORDER BY place', [note]).map(linkRow),
    inside: (note, group) => engine.run(INSIDE, [note, group, group]).map(linkRow),
    touching: (note, keys) => touchingIn(engine, note, keys),
    span: (note, graph, what) => spanIn(engine, note, graph, what),
    findByName: (note, name) => findByNameIn(engine, note, name),
  };
}

/** The links with both ends in one group. */
const INSIDE = 'SELECT * FROM links WHERE note = ? AND src_grp = ? AND dst_grp = ? ORDER BY place';

/** The most keys one query of the links touching some things names. */
const TOUCHING_MOST = 400;

/** The links of `note` with an end among `keys`, each once, in order: two indexed seeks per chunk so SQLite never scans. */
function touchingIn(engine: SqlEngine, note: string, keys: readonly string[]): LinkRow[] {
  const places = new Map<number, Record<string, unknown>>();
  for (let i = 0; i < keys.length; i += TOUCHING_MOST) {
    const some = keys.slice(i, i + TOUCHING_MOST),
      marks = some.map(() => '?').join(', ');
    for (const r of engine.run(`SELECT * FROM links WHERE note = ? AND src IN (${marks})`, [note, ...some]))
      places.set(num(r['place']), r);
    for (const r of engine.run(`SELECT * FROM links WHERE note = ? AND dst IN (${marks})`, [note, ...some]))
      places.set(num(r['place']), r);
  }
  return [...places].sort(([a], [b]) => a - b).map(([, r]) => linkRow(r));
}

/** The note lines a single thing or link was read from, looked up directly by index. */
function spanIn(engine: SqlEngine, note: string, graph: string, what: string | number): Span | null {
  const [r] =
    typeof what === 'number'
      ? engine.run('SELECT line, end_line FROM links WHERE note = ? AND graph = ? AND n = ? ORDER BY place LIMIT 1', [
          note,
          graph,
          what,
        ])
      : engine.run(
          'SELECT line, end_line FROM things WHERE note = ? AND graph = ? AND key = ? ORDER BY place LIMIT 1',
          [note, graph, what],
        );
  return r ? span(r) : null;
}

/** Things whose text or key matches `name`, found through two indexed lookups merged in original note order. */
function findByNameIn(engine: SqlEngine, note: string, name: string): { graph: string; key: string; group: string }[] {
  const seen = new Map<number, Record<string, unknown>>();
  for (const r of engine.run('SELECT place, graph, key, grp FROM things WHERE note = ? AND text = ?', [note, name]))
    seen.set(num(r['place']), r);
  for (const r of engine.run('SELECT place, graph, key, grp FROM things WHERE note = ? AND key = ?', [note, name]))
    seen.set(num(r['place']), r);
  return [...seen]
    .sort(([a], [b]) => a - b)
    .map(([, r]) => ({ graph: str(r['graph']), key: str(r['key']), group: str(r['grp']) }));
}

/** A thing as SQLite gives it back. */
function thingRow(r: Record<string, unknown>): ThingRow {
  return {
    note: str(r['note']),
    graph: str(r['graph']),
    key: str(r['key']),
    kind: str(r['kind']),
    text: str(r['text']),
    group: str(r['grp']),
    props: str(r['props']),
    span: span(r),
  };
}

/** A link as SQLite gives it back. */
function linkRow(r: Record<string, unknown>): LinkRow {
  return {
    note: str(r['note']),
    graph: str(r['graph']),
    n: num(r['n']),
    from: str(r['src']),
    type: str(r['type']),
    reading: str(r['reading']),
    to: str(r['dst']),
    fromGroup: str(r['src_grp']),
    toGroup: str(r['dst_grp']),
    span: span(r),
  };
}
