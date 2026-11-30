// The AI mark in the note's own editor (editor spec ES§77, ai_mark_chip and ai_mark_kept). In Source mode a line an AI
// made carries a comment, `// by AI: <model>, <date>`. Here it is drawn as a small calm chip: a sign and words, never
// colour alone, with a bar beside the lines it covers. On the line the caret is on, the comment is shown as typed, so it
// can be read and edited.
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { StateField } from '@codemirror/state';
import type { EditorState, Extension, Range } from '@codemirror/state';
import { editorLivePreviewField } from 'obsidian';
import { markChip, marksOfNote } from '@thoughtknot/core';
import type { AiMark } from '@thoughtknot/core';

/** The chip: the sign, the words, and the model and day. It is read as one sentence, so a screen reader hears it all. */
class AiChip extends WidgetType {
  constructor(readonly mark: AiMark) {
    super();
  }

  override eq(other: AiChip): boolean {
    return other.mark.text === this.mark.text;
  }

  override toDOM(): HTMLElement {
    const { sign, words, detail, said } = markChip(this.mark);
    const chip = createSpan({ cls: `thoughtknot-ai-chip is-${this.mark.kind}` });
    chip.setAttribute('role', 'note');
    chip.setAttribute('aria-label', said);
    chip.setAttribute('title', said);
    chip.createSpan({ cls: 'thoughtknot-ai-chip-sign', text: sign, attr: { 'aria-hidden': 'true' } });
    chip.createSpan({ cls: 'thoughtknot-ai-chip-words', text: words });
    chip.createSpan({ cls: 'thoughtknot-ai-chip-detail', text: detail });
    return chip;
  }
}

/** The decorations of the note's marks: a chip for each, a bar on the lines each covers. None in Live Preview. */
function chipsOf(state: EditorState): DecorationSet {
  if (state.field(editorLivePreviewField, false)) return Decoration.none;
  const doc = state.doc;
  const caret = doc.lineAt(state.selection.main.head).number;
  const out: Range<Decoration>[] = [];
  for (const { line, mark, covers } of marksOfNote(doc.toString())) {
    const at = doc.line(line + 1);
    const bar = Decoration.line({ class: 'thoughtknot-ai-group' });
    for (const n of new Set([line, ...covers])) out.push(bar.range(doc.line(n + 1).from));
    if (at.number === caret) continue;
    out.push(
      Decoration.replace({ widget: new AiChip(mark) }).range(at.from + mark.at, at.from + mark.at + mark.text.length),
    );
  }
  return Decoration.set(out, true);
}

/** The chips and bars of the AI marks, as the editor draws them. */
export const aiMarkChips = (): Extension =>
  StateField.define<DecorationSet>({
    create: chipsOf,
    update: (deco, tr) => (tr.docChanged || tr.selection ? chipsOf(tr.state) : deco),
    provide: (f) => EditorView.decorations.from(f),
  });
