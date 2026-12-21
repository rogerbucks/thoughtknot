// The research app's sync core, loaded by esbuild.config.mjs as 'thoughtknot:vault-core' (packages/research, spec/19).
declare module 'thoughtknot:vault-core' {
  /** A note from the app, read back: its item id, workspace and sync mark; null when it carries no item id. */
  export function vtRead(text: string): { id: string; ws: string; sync: string } | null;
  /** The files of a zip the app wrote. Throws, saying why, on a zip it did not write. */
  export function vtUnzip(bytes: Uint8Array | ArrayBuffer): { path: string; text: string }[];
  /** The path when it names a Markdown note inside the ThoughtKnot folder; null otherwise. */
  export function vtSafePath(path: string): string | null;
  /** What to do with a note from the app, given the vault's note at its place (null when there is none). */
  export function vtPlan(have: string | null, incoming: string): 'new' | 'same' | 'replace' | 'keep';
}
