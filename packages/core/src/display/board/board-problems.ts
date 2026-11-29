// What is wrong in a board's block, listed under the board (ES§45, board_view and board_checked; GS§8).
// A board with a line that cannot be read refuses every edit, so nothing in it is lost. It says to fix the problems
// listed under it. So they are listed there, as a drawing's problems are (problems-list.ts). Each has its line of
// the block, what is wrong and its fix.
// The board is checked against the things of its graph when the host gives them. They are read from the note, so they
// may come later; the list is then made again, and the board is drawn all the while.
import { readBoard } from '../../board.ts';
import { renderProblems } from '../graph-view/problems-list.ts';

/** Lists in `box` what is wrong in the board block `source`, checked against `things` where given. */
function fill(box: HTMLElement, source: string, things?: Set<string>): void {
  box.empty();
  const problems = readBoard(source, things).problems.filter((p) => p.severity !== 'hint');
  if (!problems.length) return;
  renderProblems(
    box,
    problems.map((p) => ({ ...p, noteLine: p.line })),
    false,
  );
}

/**
 * Lists in `root` what is wrong in the board block `source`. A block with nothing wrong gets no list. With `things`,
 * the list is made again once they come, so a link to a thing that is gone is listed too.
 */
export function listProblems(root: HTMLElement, source: string, things?: () => Promise<Set<string> | undefined>): void {
  const box = root.createDiv({ cls: 'thoughtknot-board-problems' });
  fill(box, source);
  // a note that cannot be read leaves the list as it was: nothing is said to be gone that cannot be checked
  void things?.().then(
    (t) => t && fill(box, source, t),
    () => undefined,
  );
}
