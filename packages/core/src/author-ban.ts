// The one check of what a model may never write (editor spec §77, author_ban_one_check). The editor declares who
// proposed a change and who decided it. So a model's line may not declare an author kind, or a link that records a
// plan or an attribution. Every path a model writes through asks this check. Those are an AI answer, a text graph and
// an edit through the Cowork script. So are the changes that code made from an export sends back.
// - Names are folded before they are compared: case, and any mark between letters. So `Soft_Ware_Agent` is judged as
//   `SoftwareAgent`.
// - Each part of a name with a source prefix is judged, such as `tk:Person`.
// - Not yet: a kind declared under an author kind in the kind tree, and name identity's full folding. They wait on
//   their own requirements.

/** A name as the check compares it: its letters and digits alone, in lower case. */
const fold = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

import { blankText } from './block-items.ts';

/** The kinds that say who made something: only the editor declares them. */
const AUTHOR_KINDS = new Set(['Person', 'Organization', 'Organisation', 'SoftwareAgent', 'Model', 'Step'].map(fold));

/** The link types that record a plan or an attribution: the engine's and the editor's alone. */
const PROVENANCE_TYPES = new Set(['HAD_PLAN', 'ASSOCIATED_WITH', 'WAS_ATTRIBUTED_TO'].map(fold));

/** The parts of a name, split at a source prefix or between kinds, such as `tk:Person`. */
const parts = (name: string): string[] => name.split(/[:&|]/).filter(Boolean);

/** Whether a kind, as a model wrote it, declares an author. */
export function declaresAuthor(kind: string): boolean {
  return parts(kind).some((p) => AUTHOR_KINDS.has(fold(p)));
}

/** Whether a link type, as a model wrote it, records a plan or an attribution. */
export function declaresProvenance(type: string): boolean {
  return parts(type).some((p) => PROVENANCE_TYPES.has(fold(p)));
}

/**
 * Whether an addition, written as GQL, declares an author kind or a provenance link. Every name after a `:`, `&` or
 * `|` outside a text is judged. So a kind, a link's type and a bare value all count. That may refuse more than it
 * must, never less.
 */
export function additionDeclaresAuthor(gql: string): boolean {
  const names = [...blankText(gql).matchAll(/[:&|]\s*`?([\p{L}\p{N}_]+)/gu)].map((m) => m[1] ?? '');
  return names.some((n) => declaresAuthor(n) || declaresProvenance(n));
}
