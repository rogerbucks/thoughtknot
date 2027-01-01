// What is typed in a form of the research steps and not saved yet (#3573). It is kept like a comment or a reason, so it is
// still there after the app closes or the user switches workspace. It is locked with the key of the vault that it will be
// saved in, so what is typed for a private reason is never readable on the disk.

const KIND = 'research';
const zoneIn = (key) => key.split('/')[3];
const nameOf = (key) => `${KIND}/${key}`;

const mapOf = ({ local }) => (local.researchDrafts ??= new Map());

/** The drafts of one place, such as `/api/core/private/about/`. It starts with the address of its vault. */
export function draftsAt(ctx, base) {
  const all = mapOf(ctx);
  return {
    get: (key) => all.get(base + key),
    set(key, value) {
      all.set(base + key, value);
      void ctx.keep?.(zoneIn(base), nameOf(base + key), { kind: KIND, key: base + key, value });
    },
    delete(key) {
      all.delete(base + key);
      void ctx.unkeep?.(zoneIn(base), nameOf(base + key));
    },
  };
}

/** Puts one back that was kept, without keeping it again. What is in memory is newer. */
export function restoreDraft(ctx, { key, value }) {
  if (!mapOf(ctx).has(key)) mapOf(ctx).set(key, value);
}

/** For a vault whose notes are not on the screen, such as Private while a research note is open. */
export async function bringDraftsBack(ctx, zone) {
  if (!ctx.kept || !(await ctx.kept.ready(zone))) return;
  const { found } = await ctx.kept.claim(zone, (name) => name.startsWith(`${KIND}/`));
  for (const { data } of found) restoreDraft(ctx, data);
}

/** For Private when it locks: nothing of it stays in memory. What is kept stays locked on the disk. */
export function forgetDrafts({ local }, zone) {
  for (const key of [...(local.researchDrafts?.keys() ?? [])])
    if (zoneIn(key) === zone) local.researchDrafts.delete(key);
}
