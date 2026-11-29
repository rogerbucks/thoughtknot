// A hand edit to a marked line changes its mark (editor spec ES§77, ai_mark_kept). A line an AI made carries
// `// by AI: <model>, <date>`. When a person edits the line it becomes `// edited, from AI: <model>, <date>`, so a reader
// can tell the line is no longer as the AI made it. It is its own step, so one undo takes back only it.
import { EditorView } from '@codemirror/view';
import { Transaction } from '@codemirror/state';
import { markEdited } from '@thoughtknot/core';

/** The steps of a person's own typing, which can edit a marked line. Everything else, such as an accepted offer, cannot. */
const BY_HAND = ['input.type', 'input.paste', 'input.complete', 'input.drop', 'delete'];

/**
 * Changes a mark to its edited form when a person edits the line it is on (ai_mark_kept). It is its own step, made after
 * the typing, so one undo takes back only it, and the typing is left as it was.
 */
export const aiMarkKeeper = () =>
  EditorView.updateListener.of((u) => {
    if (!u.docChanged || !u.transactions.some((t) => BY_HAND.some((e) => t.isUserEvent(e)))) return;
    const before = u.startState.doc.toString(),
      now = u.state.doc.toString();
    const kept = markEdited(before, now);
    if (kept === null) return;
    const view = u.view,
      doc = u.state.doc;
    // an editor may not be changed while it is updating: make the change straight after, if nothing else changed meanwhile
    window.setTimeout(() => {
      if (view.state.doc !== doc) return;
      const was = now.split('\n'),
        is = kept.split('\n');
      const changes = was.flatMap((text, i) => {
        if (text === is[i]) return [];
        const l = doc.line(i + 1);
        return [{ from: l.from, to: l.to, insert: is[i] ?? '' }];
      });
      view.dispatch({ changes, annotations: Transaction.userEvent.of('input.mark') });
    }, 0);
  });
