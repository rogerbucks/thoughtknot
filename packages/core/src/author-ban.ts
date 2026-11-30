// The one check of what a model may never write (editor spec §77, author_ban_one_check). The editor declares who
// proposed a change and who decided it. So a model's line may not declare an author kind, or a link that records a
// plan or an attribution. Every path a model writes through asks this check. Those are an AI answer, a text graph and
// an edit through the Cowork script. So are the changes that code made from an export sends back.
// - Names are folded before they are compared: case, and any mark between letters. So `Soft_Ware_Agent` is judged as
//   `SoftwareAgent`.
// - Look-alike letters are folded too. Compatibility forms, such as fullwidth or mathematical letters, become plain
//   ones. Accents are dropped. A Cyrillic, Greek or Armenian letter that looks like a Latin one counts as that letter.
// - In a name that mixes plain Latin letters with any other letter, the other letter matches any letter. So a mixed
//   spelling cannot slip past the table. A word wholly in another script is judged by the table alone.
// - Each part of a name with a source prefix is judged, such as `tk:Person`.
// - Not yet: a kind declared under an author kind in the kind tree. It waits on its own requirement.

import { blankText } from './block-items.ts';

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

/** The link types that record a plan or an attribution: the engine's and the editor's alone. */
const PROVENANCE_TYPES = ['hadplan', 'associatedwith', 'wasattributedto'];

/** The parts of a name, split at a source prefix or between kinds, such as `tk:Person`. */
const parts = (name: string): string[] => name.normalize('NFKC').split(/[:&|]/).filter(Boolean);

const among = (name: string, names: readonly string[]): boolean =>
  parts(name).some((p) => {
    const folded = letters(p);
    return names.some((n) => readsAs(folded, n));
  });

/** Whether a kind, as a model wrote it, declares an author. */
export function declaresAuthor(kind: string): boolean {
  return among(kind, AUTHOR_KINDS);
}

/** Whether a link type, as a model wrote it, records a plan or an attribution. */
export function declaresProvenance(type: string): boolean {
  return among(type, PROVENANCE_TYPES);
}

/**
 * Whether an addition, written as GQL, declares an author kind or a provenance link. Every name after a `:`, `&` or
 * `|` outside a text is judged. So a kind, a link's type and a bare value all count. A mark or an invisible format
 * character inside a name stays part of it. That may refuse more than it must, never less.
 */
export function additionDeclaresAuthor(gql: string): boolean {
  const names = [...blankText(gql.normalize('NFKC')).matchAll(/[:&|]\s*`?([\p{L}\p{N}\p{M}\p{Cf}_]+)/gu)].map(
    (m) => m[1] ?? '',
  );
  return names.some((n) => declaresAuthor(n) || declaresProvenance(n));
}
