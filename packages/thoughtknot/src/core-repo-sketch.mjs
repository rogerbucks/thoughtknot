// The sketch of the New note box, which is kept with the words of its note (#3532), when it becomes a drawing like any other.
import { Refusal, isPlainObject } from './schema.mjs';
import { safeJson } from './sqlite-vault-helpers.mjs';

const MOST_ROOM = 5000;

/** Takes the sketch out of a note in the same step that makes a drawing of it. The room it took stays free. */
export function leaveSketch(repo, target, sketch, ctx) {
  const { expected_rev: rev, room } = isPlainObject(sketch) ? sketch : {};
  if (!Number.isInteger(rev) || !Number.isInteger(room) || room < 1 || room > MOST_ROOM)
    throw new Refusal('schema', 'sketch must say which version of the note it is in, and how high it is.');
  const { ink_strokes: lines, ...content } = safeJson(target.content_json);
  if (!Array.isArray(lines) || lines.length === 0) throw new Refusal('conflict', 'This sketch is a drawing already.');
  repo.updateNode(target.id, rev, { content_json: { ...content, sketch_room: room } }, ctx);
}
