// The Lenses screen added to Obsidian (editor spec §33, lenses_screen_opens): its view, an icon in the ribbon and the
// command Open lenses. Each opens the screen full size in a tab of the main area, or shows the one already open. The
// screen is the plugin's own view, apart from the Graph view of Bases.
import { word } from '@thoughtknot/core';
import type ThoughtKnotPlugin from '../main';
import type { HostCommand } from '../host-commands';
import { LENSES_VIEW, LensesView } from './lenses-view';

/** The ribbon's icon for the screen. */
const ICON = 'glasses';

/** Opens the Lenses screen in a tab of its own, or brings the one open to the front. */
export async function openLenses(plugin: ThoughtKnotPlugin): Promise<void> {
  const ws = plugin.app.workspace;
  const leaf = ws.getLeavesOfType(LENSES_VIEW)[0] ?? ws.getLeaf('tab');
  await leaf.setViewState({ type: LENSES_VIEW, active: true });
  await ws.revealLeaf(leaf);
}

/** Adds the Lenses screen and its icon in the ribbon. */
export function registerLenses(plugin: ThoughtKnotPlugin): void {
  plugin.registerView(LENSES_VIEW, (leaf) => new LensesView(leaf));
  plugin.addRibbonIcon(ICON, word('lenses.open'), () => void openLenses(plugin));
}

/** The command Open lenses. */
export function lensesCommand(plugin: ThoughtKnotPlugin): HostCommand {
  return { id: 'open-lenses', title: word('lenses.open'), run: () => openLenses(plugin) };
}
