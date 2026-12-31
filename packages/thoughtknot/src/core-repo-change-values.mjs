// The two versions that a row of the log has of something (#3457, #3509).

/** The two versions that one row of the log has of the fields it changed. */
export function twoVersions(row) {
  const diff = JSON.parse(row.diff_json);
  if (!Array.isArray(diff)) return row.op === 'insert' ? [{}, diff] : null;
  if (!diff[0]?.path || diff[0].path === '/') return [diff[0]?.before ?? {}, diff[0]?.after ?? {}];
  const of = (which) => Object.fromEntries(diff.map((one) => [one.path.slice(1), one[which]]));
  return [of('before'), of('after')];
}
