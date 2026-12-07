// An edit the Cowork script writes, as a waiting proposal beside the graph (editor spec §77, outside_write_needs_press).
// The script cannot prove the person pressed anything, so it never writes into the graph. It writes the change as a
// change set, which the person accepts or rejects on the card in ThoughtKnot. Who proposed it is set here, never taken
// from what the model sends.
import {
  basisOf,
  declaresAuthor,
  declaresProvenance,
  declaresUnderAuthorBy,
  elementTypeNames,
  gqlBlocks,
  holdsGraph,
  linkChange,
  makeProposal,
  noteWithProposal,
  readNote,
  valueGql,
  word,
} from '@thoughtknot/core';
import type { ChangeInput } from '@thoughtknot/core';
import type { Applied } from './cowork.ts';

/** Who a proposal written through the skill is from: set here, never taken from what the model sends. */
const COWORK_PROPOSER = { name: 'Cowork', kind: 'model' } as const;

type Value = string | number | boolean;
type Graph = { nodes: Map<string, [Set<string>, Record<string, unknown>]>; edges: [string, string, string, unknown][] };

/** A thing's or link's properties as plain values, or null when one is not text, a number, true or false. */
function plainValues(props: unknown): Record<string, Value> | null {
  const out: Record<string, Value> = {};
  for (const [k, v] of Object.entries((props ?? {}) as Record<string, unknown>)) {
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return null;
    out[k] = v;
  }
  return out;
}

const graphIn = (note: string, graph: string): Graph | undefined =>
  (readNote(gqlBlocks(note).map((b) => b.text)).world as Record<string, Graph | undefined>)[graph];

/**
 * The changes that take graph `graph` of `before` to that of `after`, as a proposal holds them. Things and links
 * are taken out, values set, then things and links added. Or why an edit cannot be said so, such as a value taken away.
 */
function changesBetween(
  before: string,
  after: string,
  graph: string,
): ChangeInput[] | { why: string } | { why: ''; author: true } {
  const was = graphIn(before, graph);
  const now = graphIn(after, graph);
  if (!now) return { why: word('cowork.no-graph') };
  const wasNodes = was?.nodes ?? new Map<string, [Set<string>, Record<string, unknown>]>();
  // the kinds the graph declares, by id: a link's ends are judged by their names, and so is a kind's own name
  const kinds = elementTypeNames(
    [...now.nodes].map(([id, [labels, props]]) => ({ id, kinds: labels, name: props.name })),
  );
  const wasKinds = elementTypeNames(
    [...wasNodes].map(([id, [labels, props]]) => ({ id, kinds: labels, name: props.name })),
  );
  for (const [id, name] of kinds)
    if (wasKinds.get(id) !== name && declaresAuthor(name)) return { why: '', author: true };
  const changes: ChangeInput[] = [];
  const adds: ChangeInput[] = [];
  for (const id of wasNodes.keys()) if (!now.nodes.has(id)) changes.push({ op: 'remove-thing', thing: id });
  for (const [id, [labels, props]] of now.nodes) {
    const values = plainValues(props);
    if (!values) return { why: `a value of ${id}` };
    const old = wasNodes.get(id);
    // the one check every path a model writes through asks (author_ban_one_check)
    if (!old && [...labels].some((l) => declaresAuthor(l))) return { why: '', author: true };
    if (!old) {
      const map = Object.entries(values).map(([k, v]) => `${k}: ${valueGql(v)}`);
      const kinds = [...labels].map((l) => `:${l}`).join('');
      adds.push({ op: 'add', gql: `(${id}${kinds}${map.length ? ` {${map.join(', ')}}` : ''})` });
      continue;
    }
    const oldValues = plainValues(old[1]);
    if (!oldValues || [...old[0]].join(':') !== [...labels].join(':')) return { why: `the kind of ${id}` };
    if (Object.keys(oldValues).some((k) => !(k in values))) return { why: `a value taken from ${id}` };
    for (const [key, v] of Object.entries(values))
      if (oldValues[key] !== v) changes.push({ op: 'set', thing: id, key, value: valueGql(v) });
  }
  const edgeKey = (e: [string, string, string, unknown]) => JSON.stringify(e);
  const wasEdges = new Set((was?.edges ?? []).map(edgeKey));
  const nowEdges = new Set(now.edges.map(edgeKey));
  for (const e of was?.edges ?? []) {
    // a link whose end is taken out goes with it
    if (!nowEdges.has(edgeKey(e)) && now.nodes.has(e[0]) && now.nodes.has(e[2]))
      changes.push({ op: 'remove-link', from: e[0], type: e[1], to: e[2] });
  }
  for (const e of now.edges) {
    if (wasEdges.has(edgeKey(e))) continue;
    if (declaresProvenance(e[1]) || declaresUnderAuthorBy(kinds, e[1], e[0], e[2])) return { why: '', author: true };
    const values = plainValues(e[3]);
    if (!values) return { why: `a value of the ${e[1]} link` };
    adds.push(linkChange(e[0], e[1], e[2], values));
  }
  return [...changes, ...adds];
}

/** A waiting proposal for `after`, written beside the graph of `note`; or why it cannot be. Who proposed it is set here. */
export function proposedBeside(note: string, after: string, graph: string, approved: string): Applied {
  // a proposal waits beside a graph the note holds: a new graph is made in ThoughtKnot, where each part is shown
  if (!holdsGraph(note, graph)) return { refused: word('cowork.text-graph.new-graph', { graph }) };
  const changes = changesBetween(note, after, graph);
  if ('author' in changes) return { refused: word('cowork.apply.author') };
  if ('why' in changes) return { refused: word('cowork.apply.cannot', { why: changes.why }) };
  const made = makeProposal({
    id: `cowork-${approved.slice(0, 12)}`,
    graph,
    by: COWORK_PROPOSER,
    basis: basisOf(note, graph),
    changes,
  });
  if ('refused' in made) return { refused: word('cowork.apply.cannot', { why: made.refused }) };
  const written = noteWithProposal(note, made);
  if (typeof written !== 'string') return { refused: word('cowork.apply.cannot', { why: written.refused }) };
  return { write: written, said: word('cowork.apply.written') };
}
