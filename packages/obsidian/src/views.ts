// The views the plugin adds to Obsidian. They are the edit pane, the details pane (ES§25) and the Graph view of Bases
// (ES§20). The board pane (ES§45) and the Lenses screen (ES§33) are here too.
import { GraphPane, PANE } from './pane';
import { DETAILS_PANE, DetailsPaneView } from './details-pane';
import { registerBaseView } from './bases/base-view';
import { BOARD_PANE, BoardPane, followNotes } from './board-pane';
import { registerLenses } from './lenses/lenses';
import type ThoughtKnotPlugin from './main';

/** Adds each view to Obsidian. The Graph view of Bases is added only where Bases is turned on. */
export function registerViews(plugin: ThoughtKnotPlugin): void {
  plugin.registerView(PANE, (leaf) => new GraphPane(leaf, plugin));
  plugin.registerView(DETAILS_PANE, (leaf) => new DetailsPaneView(leaf)); // a card's details, beside (ES§25)
  registerBaseView(plugin); // the notes a .base file picks, drawn as a graph
  plugin.registerView(BOARD_PANE, (leaf) => new BoardPane(leaf, plugin)); // the board as the main screen (ES§45)
  followNotes(plugin); // each note with graphs opens with its board beside it
  registerLenses(plugin); // ways of looking at the whole vault, full screen (ES§33)
}
