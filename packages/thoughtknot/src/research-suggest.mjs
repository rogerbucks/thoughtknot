// What an assistant suggests for a step in research (#3573): `research_suggested` in the note. It counts for nothing until
// the user takes it over, part by part, which writes `research` as the user.
import { joinedTo } from './core-repo-groups.mjs';
import { heldIn, needMe, suggestedIn } from './research-guard.mjs';
import { settle } from './research-settle.mjs';
import { SUGGESTED, readSuggestion } from './research-shape.mjs';
import { Refusal } from './schema.mjs';

const without = (content, part) => {
  const { [SUGGESTED]: held, ...rest } = content;
  const { [part]: _gone, ...left } = readSuggestion(held) ?? {};
  return Object.keys(left).length > 0 ? { ...rest, [SUGGESTED]: left } : rest;
};

/** Takes one part of a suggestion over, or drops it. Taking it over and dropping it are one step for Undo. */
export function useSuggestion(repo, { id, rev, part, use }, ctx = {}) {
  needMe();
  if (typeof use !== 'boolean') throw new Refusal('schema', 'Take it over, or drop it.');
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    let node = joined.getNode(id);
    if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
    if (node.rev !== rev) throw new Refusal('conflict', 'This changed while you were reading it. Look again.');
    const found = readSuggestion(suggestedIn(node.content_json));
    if (!Object.hasOwn(found ?? {}, part)) throw new Refusal('not_found', 'That suggestion is no longer there.');
    if (use && part !== 'step' && part !== 'missing' && !heldIn(node.content_json))
      throw new Refusal('schema', 'Say first what step the note is.');
    // What is still missing is only to read, so there is nothing to take over.
    if (use && part !== 'missing') {
      node = settle(joined, { id, rev, change: { [part]: found[part] } }, ctx, { isSuggested: true });
      // A part that does not fit the step is dropped on the way. The refusal takes the whole change back.
      if (heldIn(node.content_json)?.[part] === undefined)
        throw new Refusal('schema', 'This does not fit the step of the note. Change the step first, or dismiss it.');
    }
    const content_json = without(JSON.parse(node.content_json), part);
    return joined.updateNode(id, node.rev, { content_json }, { ...ctx, coalesceWindowMs: 0 });
  }).result;
}
