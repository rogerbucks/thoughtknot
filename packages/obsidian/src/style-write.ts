// Writing a card's style graph into its note (editor spec §6, §68 move_undo). A style change is written through the
// note's editor where it is open, else into the file, and confirmed in words. Each write gives the note before and
// after it. So a move's Undo takes back that move alone, and its Redo writes it again (move_undo_its_own). Each is
// written only while the note is still as the other left it.
import { styleEdit, word } from '@thoughtknot/core';
import type { GraphDrawing, NudgeWrite, StyleChange, StyleGraph } from '@thoughtknot/core';
import type { BoxMoving } from '@thoughtknot/core/display/graph-view/box-drag-view';
import { Notice, TFile } from 'obsidian';
import type ThoughtKnotPlugin from './main';
import { changeVaultNote } from './storage/plugin-notes';
import { replaceInEditor } from './block-editor/note-writing';

/** Writes a change to the style graph of `graph` into the note at `path`, against the note as it is when written. */
export async function writeStyle(
  plugin: ThoughtKnotPlugin,
  path: string,
  graph: string,
  change: StyleChange,
  done: string,
): Promise<Written | null> {
  const file = plugin.app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return null;
  let refused = '';
  const written: { before?: string; after?: string } = {};
  // a thing only suggested in the note as it is now is not styled until its name is written (§4)
  const edit = (note: string) => {
    const r = styleEdit(note, graph, change);
    if ('refused' in r) refused = r.refused;
    const next = 'note' in r ? r.note : note;
    Object.assign(written, { before: note, after: next });
    return next;
  };
  // a note open in the editing view is changed through its editor, so one Cmd+Z takes the change back (UX-5)
  const cm = plugin.editorFor(file.path);
  if (cm) {
    const now = cm.state.doc.toString(),
      next = edit(now);
    if (next !== now) replaceInEditor(cm, next);
  } else await changeVaultNote(plugin.app, file.path, edit);
  // each write is confirmed in words, as is each refusal
  new Notice(refused ? word('blocks.style-failed', { why: refused }) : done);
  // given back, so the card's Undo can take this write back (move_undo)
  const { before, after } = written;
  return before !== undefined && after !== undefined && before !== after ? { before, after } : null;
}

/** A style write: the note before it and after it. */
export interface Written {
  before: string;
  after: string;
}

/**
 * Writes note `path` as `to`, only while it is still `from`: through its editor where it is open, as it was written.
 * Resolves to whether it was written.
 */
async function swap(plugin: ThoughtKnotPlugin, path: string, from: string, to: string): Promise<boolean> {
  const cm = plugin.editorFor(path);
  if (cm) {
    if (cm.state.doc.toString() !== from) return false;
    replaceInEditor(cm, to);
    return true;
  }
  let wrote = false;
  await changeVaultNote(plugin.app, path, (note) => (note === from ? ((wrote = true), to) : note));
  return wrote;
}

/**
 * Takes back the style write that gave `wrote` (move_undo_its_own), or writes it again. Only while the note is still as
 * the write, or its undo, left it. Else nothing is changed, and why is given for the card's toast.
 */
export async function stepStyle(
  plugin: ThoughtKnotPlugin,
  path: string,
  wrote: unknown,
  which: 'undo' | 'redo',
): Promise<string | null> {
  const w = (await wrote) as Written | null | undefined;
  if (!w) return null;
  const done =
    which === 'undo' ? await swap(plugin, path, w.after, w.before) : await swap(plugin, path, w.before, w.after);
  if (!done) return word('move.step-changed');
  if (which === 'undo') new Notice(word('move.undone'));
  return null;
}

/**
 * How a card's boxes are moved (§6, drag_moves_box). Each place is written as a nudge in the style graph. The card's
 * Undo takes that one back, and Redo writes it again (move_undo_its_own). In a radial drawing, its centre is kept
 * (radial_spoke_order).
 */
export function movingFor(
  plugin: ThoughtKnotPlugin,
  path: string,
  graph: string,
  styling: { style: StyleGraph },
  drawing: GraphDrawing,
): BoxMoving {
  return {
    written: styling.style.nudges,
    ...(drawing.diagram?.type === 'radial' ? { centre: drawing.diagram.centre } : {}),
    move: (nudge: NudgeWrite, done: string) => writeStyle(plugin, path, graph, { nudge }, done),
    undo: (wrote) => stepStyle(plugin, path, wrote, 'undo'),
    redo: (wrote) => stepStyle(plugin, path, wrote, 'redo'),
  };
}
