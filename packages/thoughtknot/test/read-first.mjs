// What an assistant does before it changes something: it reads it, and says which version it saw (#3521).

/** The arguments of a tool call, with the version that each record has now. */
export function readFirst(db, args) {
  const rows = ['nodes', 'edges', 'placements'].flatMap((table) =>
    db.prepare(`SELECT id, rev, properties_json FROM ${table} WHERE deleted_at IS NULL`).all(),
  );
  const revOf = (id) =>
    rows.find((row) => row.id === id || JSON.parse(row.properties_json || '{}')._legacy_id === id)?.rev;
  const said = (one, id = one.id) => {
    const rev = id && revOf(id);
    return rev ? { started_from: rev, ...one } : one;
  };
  const { records } = args;
  return {
    ...said(args, args.id ?? args.record?.id),
    ...(records ? { records: records.map((one) => said(one)) } : {}),
  };
}
