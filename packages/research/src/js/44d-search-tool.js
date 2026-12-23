/* ---------- Claude searches the workspace (spec/04) ---------- */
/* The same exact search a person has, as a tool. Claude finds a few records by their words, so it need not read the
   whole canvas first. Records held back from Obsidian are out of view when it runs (82a). */
var STL = { few: 20, most: 50, text: 240 };

/* when no record has every word, those with the most of the words come first */
function stSome(recs, terms) {
  return recs
    .map(function (r) {
      var all = sqFold(r.label + ' ' + r.text);
      return {
        r: r,
        why: '',
        n: terms.filter(function (t) {
          return all.indexOf(t) >= 0;
        }).length,
      };
    })
    .filter(function (x) {
      return x.n;
    })
    .sort(function (a, b) {
      return b.n - a.n || sqFold(a.r.label).localeCompare(sqFold(b.r.label)) || a.r.id.localeCompare(b.r.id);
    });
}
function stRow(x) {
  var r = x.r,
    it = r.kind === 'item' && itemById(r.id),
    o = { type: SQ_KINDS[r.kind] || r.kind, name: r.label };
  if (it) {
    o.ref = it.ref || '';
    o.kind = it.kind;
    o.status = it.status || 'not checked';
    if (it.definition) o.definition = trunc(it.definition, STL.text);
    if (it.note) o.note = trunc(it.note, STL.text);
    if (it.owner) o.owner = it.owner;
    if (it.version) o.version = it.version;
    if (it.asOf) o.asOf = it.asOf;
    return Object.assign(o, validOut(it));
  }
  if (r.kind === 'note') o.id = r.id;
  if (r.text && r.text.trim() !== r.label) o.text = trunc(r.text.trim(), STL.text);
  return o;
}
function stRun(a) {
  var q = str(a && a.query).trim(),
    terms = sqTerms(q),
    one = {},
    want = arr(a && a.types).map(function (t) {
      return sqFold(t);
    }),
    most = Math.max(1, Math.min(STL.most, Math.round(+(a && a.limit)) || STL.few));
  if (!terms.length) throw new Error('Give the words to search for.');
  one[T.id] = 1;
  var recs = sqRecords(one).filter(function (r) {
      var it = r.kind === 'item' && itemById(r.id);
      return (
        !want.length ||
        want.indexOf(r.kind) >= 0 ||
        want.indexOf(sqFold(SQ_KINDS[r.kind])) >= 0 ||
        !!(it && want.indexOf(sqFold(it.kind)) >= 0)
      );
    }),
    hits = sqExact(recs, q),
    every = hits.length > 0 || terms.length < 2;
  if (!every) hits = stSome(recs, terms);
  return JSON.stringify({
    found: hits.length,
    shown: Math.min(hits.length, most),
    match: every ? 'every word' : 'some of the words, best first',
    results: hits.slice(0, most).map(stRow),
  });
}
regTool(function () {
  return T
    ? {
        name: 'search_workspace',
        description:
          'Find records in this workspace by their words: notes, pages, questions, findings, sources, comments, plans and outputs. ' +
          'Every word must appear; put a phrase in "quotes". When nothing has every word, it returns what has some of them. ' +
          'Changes nothing. types narrows it, for example ["document","question"].',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            types: { type: 'array', items: { type: 'string' } },
            limit: { type: 'number', description: 'At most ' + STL.most + '; ' + STL.few + ' if left out.' },
          },
          required: ['query'],
        },
        execute: stRun,
      }
    : [];
});
CHAT_PRE +=
  ' To find something by its words, call search_workspace; read the whole canvas with get_board only when you need all of it.';
