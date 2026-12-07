// The one check of what a model may never write (editor spec §77, author_ban_one_check). The editor declares who
// proposed a change and who decided it. So a model's line may not declare an author kind, or a link that records a
// plan, an attribution or who decided (DECIDED_BY). Every path a model writes through asks this check. Those are an
// AI answer, a text graph and an edit through the Cowork script. So are the changes that code made from an export
// sends back.
// - Names are folded before they are compared: case, and any mark between letters. So `Soft_Ware_Agent` is judged as
//   `SoftwareAgent`.
// - Look-alike letters are folded too. Compatibility forms, such as fullwidth or mathematical letters, become plain
//   ones. Accents are dropped. A Cyrillic, Greek or Armenian letter that looks like a Latin one counts as that letter.
// - In a name that mixes plain Latin letters with any other letter, the other letter matches any letter. So a mixed
//   spelling cannot slip past the table. A word wholly in another script is judged by the table alone.
// - Each part of a name with a source prefix is judged, such as `tk:Person`.
// - A kind declared under an author kind is refused: a SUBKIND_OF link with an author kind at either end. A kind that
//   the graph already holds under an author kind is found by the `broader` lookup the caller gives.
// - A kind is declared in a graph by an ElementType, `(t_person:ElementType {name: 'Person'})`, and a link joins the ids,
//   `(t_emp)-[:SUBKIND_OF]->(t_person)`. So the ElementType's `name` is what is judged, not its id: each caller gives the
//   names the graph and the addition hold (`KindNames`). A model never adds an ElementType whose name reads as an author
//   kind, and never renames one to it (author_ban_one_check).

import gs from '@thoughtknot/graph-spec';
import { blankText } from './block-items.ts';
import { S } from './whitespace.ts';

/** Letters of other scripts, and Latin variants, that look like a plain Latin letter, in lower case. */
const LOOK_ALIKE: Readonly<Record<string, string>> = Object.fromEntries(
  [
    // Cyrillic
    'а a,в b,с c,е e,һ h,і i,ј j,к k,м m,н h,о o,р p,ѕ s,т t,у y,х x,ԁ d,ԛ q,ԝ w,ӏ l,ү y,ь b',
    // Greek
    'α a,β b,ε e,ι i,κ k,ν v,ο o,ρ p,τ t,υ u,χ x,γ y,μ u,η hn',
    // Armenian, and Latin variants that keep no mark to drop
    'օ o,ս u,հ h,ո n,զ q,ց g,ı i,ł l,ø o,đ d,ħ h,ɑ a,ɡ g,ɩ i,ʀ r',
  ]
    .join(',')
    .split(',')
    .map((pair) => pair.split(' ') as [string, string]),
);

/** A name as the check compares it: its letters and digits alone, in lower case, in their plain forms. */
const letters = (name: string): string[] =>
  [...name.normalize('NFKD').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')].filter((c) =>
    /[\p{L}\p{N}]/u.test(c),
  );

const PLAIN = /^[a-z0-9]$/;

/** Whether a name, as folded, reads as `target` (plain lower-case Latin). */
function readsAs(name: string[], target: string): boolean {
  if (name.length !== target.length) return false;
  const mixed = name.some((c) => /^[a-z]$/.test(c));
  return name.every((c, i) => {
    const t = target[i] as string;
    if (c === t) return true;
    if (LOOK_ALIKE[c]?.includes(t)) return true;
    return mixed && !PLAIN.test(c);
  });
}

/** The kinds that say who made something: only the editor declares them. */
const AUTHOR_KINDS = ['person', 'organization', 'organisation', 'softwareagent', 'model', 'step'];

/** The link types that record a plan, an attribution or who decided: the engine's and the editor's alone. */
const PROVENANCE_TYPES = ['hadplan', 'associatedwith', 'wasattributedto', 'decidedby'];

/** The parts of a name, split at a source prefix or between kinds, such as `tk:Person`. */
const parts = (name: string): string[] => name.normalize('NFKC').split(/[:&|]/).filter(Boolean);

const among = (name: string, names: readonly string[]): boolean =>
  parts(name).some((p) => {
    const folded = letters(p);
    return names.some((n) => readsAs(folded, n));
  });

/** The most SUBKIND_OF links one walk up the kind tree follows (notation_limits). */
const TREE_DEPTH = 32;

/** The kinds a kind is narrower than, by the SUBKIND_OF links the graph holds. */
export type BroaderKinds = (kind: string) => readonly string[];

/** Whether a kind, as a model wrote it, declares an author, itself or through a broader kind of the tree. */
export function declaresAuthor(kind: string, broader?: BroaderKinds): boolean {
  if (among(kind, AUTHOR_KINDS)) return true;
  if (!broader) return false;
  const seen = new Set<string>([kind]);
  let level = [kind];
  for (let depth = 0; depth < TREE_DEPTH && level.length; depth++) {
    const next: string[] = [];
    for (const k of level)
      for (const b of broader(k)) {
        if (seen.has(b)) continue;
        if (among(b, AUTHOR_KINDS)) return true;
        seen.add(b);
        next.push(b);
      }
    level = next;
  }
  // a tree deeper than the limit is not walked to its end: refuse rather than allow
  return level.length > 0;
}

/** Whether a link type, as a model wrote it, records a plan or an attribution. */
export function declaresProvenance(type: string): boolean {
  return among(type, PROVENANCE_TYPES);
}

/** Whether a link type is SUBKIND_OF, the link that builds the kind tree. */
const isSubkind = (type: string): boolean => among(type, ['subkindof']);

/** Whether a link of this type joins a kind to an author kind, so it would declare a kind under one. */
export function declaresUnderAuthor(type: string, ...ends: string[]): boolean {
  return isSubkind(type) && ends.some((e) => declaresAuthor(e));
}

/** The names of the ElementTypes a graph and an addition hold, by the id each is declared under. */
export type KindNames = ReadonlyMap<string, string>;

/** Whether a kind label is `ElementType`, the kind that declares a kind. */
export const isElementType = (kind: string): boolean => among(kind, ['elementtype']);

/** The names of the ElementTypes among `things`: those with an ElementType label, by id; a missing name is empty. */
export function elementTypeNames(
  things: Iterable<{ id: string; kinds: Iterable<string>; name: unknown }>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of things) if ([...t.kinds].some(isElementType)) out.set(t.id, typeof t.name === 'string' ? t.name : '');
  return out;
}

/** Whether a thing of this kind with this name declares an author kind: an ElementType whose name reads as one. */
export function declaresAuthorName(kind: string, name: unknown): boolean {
  return isElementType(kind) && typeof name === 'string' && declaresAuthor(name);
}

/** Whether setting `key` of `thing` to `value` renames an ElementType, held in `names`, to an author kind. */
export function renamesToAuthor(names: KindNames | undefined, thing: string, key: string, value: unknown): boolean {
  return !!names?.has(thing) && key === 'name' && typeof value === 'string' && declaresAuthor(value);
}

/**
 * Whether a link of this type joins a kind to an author kind. Each end is judged by its id, and by the name of the
 * ElementType it is the id of, from `names`. So `(t_emp)-[:SUBKIND_OF]->(t_person)` is judged by `Employee` and `Person`.
 */
export function declaresUnderAuthorBy(names: KindNames | undefined, type: string, ...ends: string[]): boolean {
  const named = ends.flatMap((e) => (names?.has(e) ? [names.get(e) as string] : []));
  return declaresUnderAuthor(type, ...ends, ...named);
}

/** A name after a `:`, `&`, `|` or a link's `[`, with whitespace as GQL names it between (GS§3). */
const AFTER_MARK = new RegExp(`[:&|\\[]${S}*\`?([\\p{L}\\p{N}\\p{M}\\p{Cf}_]+)`, 'gu');

/** The names the reader reads after a `:` or a link's `[`: kinds, link types, a bare type. Empty when it cannot read it. */
function readerNames(gql: string): string[] {
  try {
    const t = gs.tokens(gql);
    return t.flatMap((tok, i) => (tok[0] === 'id' && /^[:[]$/.test(t[i - 1]?.[1] ?? '') ? [tok[3]] : []));
  } catch {
    return [];
  }
}

/**
 * Whether an addition, written as GQL, declares an author kind or a provenance link. The names the reader itself reads
 * are judged, and every name after a `:`, `&`, `|` or `[` outside a text too. So a kind, a link's type, a type written
 * without its colon and a bare value all count. A mark or an invisible format character inside a name stays part of it.
 * That may refuse more than it must, never less.
 */
export function additionDeclaresAuthor(gql: string, held?: KindNames): boolean {
  const blanked = blankText(gql.normalize('NFKC'));
  const names = [...readerNames(gql.normalize('NFKC')), ...[...blanked.matchAll(AFTER_MARK)].map((m) => m[1] ?? '')];
  if (names.some((n) => declaresAuthor(n) || declaresProvenance(n))) return true;
  // an ElementType the addition declares, named as an author kind: `(t:ElementType {name: 'Person'})`
  const declared = new Map(held);
  for (const [id, name] of elementTypesDeclared(gql.normalize('NFKC'))) {
    if (declaresAuthor(name)) return true;
    declared.set(id, name);
  }
  // a SUBKIND_OF link in the addition is refused when any name in it reads as an author kind, whichever end it is.
  // It is refused too when any id in it is named as one by an ElementType, of the addition or the graph
  if (!names.some(isSubkind)) return false;
  const all = blanked.match(/[\p{L}\p{N}\p{M}\p{Cf}_]+/gu) ?? [];
  return all.some((n) => declaresAuthor(n) || (declared.has(n) && declaresAuthor(declared.get(n) as string)));
}

/** How far past an ElementType label its `name` is looked for, so the scan stays short on any input. */
const NAME_REACH = 500;

/** The id written just before a position, in the node `(id:Label …` it is in; empty when there is none. */
const nodeIdBefore = (gql: string, at: number): string => {
  const near = gql.slice(Math.max(0, at - NAME_REACH), at);
  const open = near.lastIndexOf('(');
  return open < 0 ? '' : (/^\(\s*([\p{L}\p{N}_]+)/u.exec(near.slice(open))?.[1] ?? '');
};

/** The `name` text just after a label, in the node's `{…}`; null when the node gives none there. */
const nameAfter = (gql: string, at: number): string | null => {
  const m = /^[^{}()]*\{[^{}]*?\bname\s*:\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/u.exec(
    gql.slice(at, at + NAME_REACH),
  );
  return m ? (m[1] ?? m[2] ?? '') : null;
};

/** The ElementTypes the reader reads in an addition, by id, with their names as it decodes them; none when it cannot. */
function elementTypesRead(gql: string): [string, string][] {
  try {
    const g = Object.values(gs.worldFromStore(gs.read([`// graph: g\n${gql}\n`])))[0];
    return [
      ...elementTypeNames([...(g?.nodes ?? [])].map(([id, [kinds, props]]) => ({ id, kinds, name: props.name }))),
    ];
  } catch {
    return [];
  }
}

/**
 * The ElementTypes an addition declares, by id, with their names: `(t_person:ElementType {name: 'Person'})`. Both the
 * name as the reader decodes it (so an escape such as `\u006f` is read) and the name as it is written are given.
 */
function elementTypesDeclared(gql: string): [string, string][] {
  const out: [string, string][] = elementTypesRead(gql);
  for (const m of gql.matchAll(/ElementType/g)) {
    const [id, name] = [nodeIdBefore(gql, m.index), nameAfter(gql, m.index + m[0].length)];
    if (id && name !== null) out.push([id, name]);
  }
  return out;
}
