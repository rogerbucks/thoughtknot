// sql.js as the mesh index's SQLite engine, for the tests: caches prepared statements by SQL text so batch writes stay fast.
import initSqlJs from 'sql.js';

const MAX_CACHED = 64;

/** A new, empty SQLite database in the process, and the engine the index runs it through. */
export async function sqlEngine() {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  const cached = new Map();
  const stmtFor = (sql) => {
    let st = cached.get(sql);
    if (st) return st;
    if (cached.size >= MAX_CACHED) {
      for (const old of cached.values()) old.free();
      cached.clear();
    }
    st = db.prepare(sql);
    cached.set(sql, st);
    return st;
  };
  return {
    db,
    run(sql, params = []) {
      const trimmed = sql.trimStart();
      if (/^(BEGIN|COMMIT|ROLLBACK|CREATE|DROP|ALTER)\b/i.test(trimmed) && params.length === 0) {
        db.exec(sql);
        return [];
      }
      const st = stmtFor(sql);
      try {
        st.bind(params);
        const rows = [];
        while (st.step()) rows.push(st.getAsObject());
        return rows;
      } finally {
        st.reset();
      }
    },
  };
}
