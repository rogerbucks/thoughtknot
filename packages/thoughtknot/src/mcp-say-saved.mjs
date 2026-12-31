// What an assistant is told of its change, when others may be changing the same notes (#3521).
import { SEEN } from './who-writes.mjs';

/** Tells an assistant which version each thing has that it saved, so that it can change it again without reading it. */
function sayVersions(answer, { saved, merged }) {
  if (saved.size === 0 || !answer?.result || answer.result.isError) return answer;
  const some = [...saved].map(([id, rev]) => `${id} ${rev}`);
  // What is there now is not what this assistant sent, so its next change can't start from its own copy.
  const text =
    merged.size > 0
      ? `Others changed ${[...saved.keys()].join(', ')} too, and your change was put on top of theirs. Read it again before you change it again.`
      : `${SEEN} after this change: ${some.join(', ')}.`;
  return {
    ...answer,
    result: { ...answer.result, content: [...(answer.result.content ?? []), { type: 'text', text }] },
  };
}

/** Tells an assistant that someone else changed the same words, so that it does not think its own are in the note. */
function sayClashes(answer, clashes) {
  if (clashes.length === 0 || !answer?.result) return answer;
  const ids = [...new Set(clashes.map((one) => one.id))].join(', ');
  const text = `Someone else changed the same words since the version you started from (${ids}). Theirs are in the note, yours are kept beside them, and the user picks. The rest of your change is saved. Don't send it again.`;
  return {
    ...answer,
    result: { ...answer.result, content: [...(answer.result.content ?? []), { type: 'text', text }] },
  };
}

/** The answer of a tool, with what came of the change that this writer made with it. */
export const saySaved = (answer, who) => sayClashes(sayVersions(answer, who), who.clashes);
