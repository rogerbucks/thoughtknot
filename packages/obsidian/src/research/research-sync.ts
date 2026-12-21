// Bring in notes from the ThoughtKnot research app (packages/research, spec/19). The app saves a workspace as a zip of
// notes. The person saves the zip in the vault, and this command puts each note in the ThoughtKnot folder. A note with
// edits the app has not read yet is never overwritten: it is kept and counted. The rules are the app's own, from the
// same core file, so a note means the same thing on both sides. Nothing is sent anywhere.
import { Modal, Notice, Setting } from 'obsidian';
import type { TFile } from 'obsidian';
import { readInHostDirection } from '@thoughtknot/core/display/host';
import { word } from '@thoughtknot/core';
import { vtPlan, vtSafePath, vtUnzip } from 'thoughtknot:vault-core';
import type ThoughtKnotPlugin from '../main';
import { vaultNotes } from '../storage/plugin-notes';

/** The command's id and name. */
export const RESEARCH_SYNC_COMMAND = {
  id: 'bring-in-research-notes',
  get name(): string {
    return word('research-sync.command');
  },
};

/** What a bring-in did, by what happened to each note. */
export type BroughtIn = { new: number; replace: number; same: number; keep: number; kept: string[] };

/**
 * Puts the notes of `bytes`, a zip the app wrote, into the vault's ThoughtKnot folder. Each is planned before any is
 * written, so a zip refused for any reason writes nothing.
 */
export async function bringIn(plugin: ThoughtKnotPlugin, bytes: Uint8Array): Promise<BroughtIn> {
  const notes = vtUnzip(bytes).map((f) => ({ path: vtSafePath(f.path), text: f.text }));
  if (notes.some((n) => !n.path)) throw new Error(word('research-sync.outside'));
  const store = vaultNotes(plugin.app);
  const done: BroughtIn = { new: 0, replace: 0, same: 0, keep: 0, kept: [] };
  const plans = [];
  for (const n of notes) {
    const have = await store.read(n.path as string);
    plans.push({ path: n.path as string, text: n.text, plan: vtPlan(have?.text ?? null, n.text) });
  }
  for (const p of plans) {
    done[p.plan] += 1;
    if (p.plan === 'keep') done.kept.push(p.path);
    if (p.plan === 'new' || p.plan === 'replace') await store.write(p.path, p.text);
  }
  return done;
}

/** The notice for a bring-in: what came in, what was replaced, the same, and kept with the person's edits. */
export const broughtInSaying = (d: BroughtIn): string =>
  word('research-sync.done', { added: d.new, replaced: d.replace, same: d.same, kept: d.keep });

/** Opens the dialog on the zips in the vault; or says why not: there is none. */
export function bringInResearchNotes(plugin: ThoughtKnotPlugin): void {
  const zips = plugin.app.vault
    .getFiles()
    .filter((f) => /\.zip$/i.test(f.path))
    .sort((a, b) => a.path.localeCompare(b.path));
  if (!zips.length) {
    new Notice(word('research-sync.none'));
    return;
  }
  new BringInDialog(plugin, zips).open();
}

/** The dialog: the zip, then Bring in. Only Bring in writes, and it runs once at a time. */
class BringInDialog extends Modal {
  private chosen: string;
  private running = false;

  constructor(
    private readonly plugin: ThoughtKnotPlugin,
    private readonly zips: TFile[],
  ) {
    super(plugin.app);
    this.chosen = zips[0]?.path ?? '';
  }

  override onOpen(): void {
    readInHostDirection(this.modalEl);
    this.setTitle(word('research-sync.command'));
    this.contentEl.createEl('p', { text: word('research-sync.sentence') });
    new Setting(this.contentEl).setName(word('research-sync.file')).addDropdown((d) => {
      for (const z of this.zips) d.addOption(z.path, z.path);
      d.setValue(this.chosen).onChange((v) => (this.chosen = v));
    });
    new Setting(this.contentEl).addButton((b) =>
      b
        .setButtonText(word('research-sync.bring'))
        .setCta()
        .onClick(() => void this.run()),
    );
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  /** Brings in the zip chosen, and says what happened; or why nothing was. */
  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const file = this.zips.find((z) => z.path === this.chosen);
      if (!file) return;
      const done = await bringIn(this.plugin, new Uint8Array(await this.plugin.app.vault.readBinary(file)));
      new Notice(broughtInSaying(done));
      this.close();
    } catch (e) {
      new Notice(word('research-sync.refused', { why: e instanceof Error ? e.message : String(e) }));
    } finally {
      this.running = false;
    }
  }
}
