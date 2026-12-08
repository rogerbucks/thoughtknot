// The Lenses screen: ways of looking at the whole vault (editor spec §33, lenses_screen_opens). It opens full screen
// on the Now lens: what is overdue or due soon, open questions and what changed since the screen was last opened. The
// person narrows it with chips at the bottom, switches between a list and a board, and changes a note's status on its
// card. Save lens keeps the question as a small note that syncs. The screen reads the metadata cache only, and never
// calls an AI (never_in_background). It is a view of the plugin's own, not a Bases view.
import { ItemView, Notice, Platform, TFile } from 'obsidian';
import type { ViewStateResult } from 'obsidian';
import {
  LENS_FOLDER,
  LENS_VIEWS,
  blankLens,
  filterChoices,
  lensFromProps,
  lensNoteText,
  lensPath,
  nowLens,
  propertyKeys,
  runLens,
  withFilter,
  word,
} from '@thoughtknot/core';
import type { NoteIndex, VaultLens } from '@thoughtknot/core';
import { writeProperty } from '../reading-view-metadata';
import { closeChooser, drawChips, openChooser } from './lens-chips';
import { drawBoard, drawList } from './lens-cards';
import type { CardsHost, LensItem } from './lens-cards';
import { indexVault, watchNotes } from './vault-watch';

/** The Lenses screen's view type. */
export const LENSES_VIEW = 'thoughtknot-lenses';
/** Where the time the screen was last opened is kept, on this device. */
const OPENED_KEY = 'thoughtknot-lenses-opened';
/** How many cards are drawn at first, and how many more each Show more adds, so a big vault stays quick. */
export const PAGE = 50;
/** How long after a note changes the screen is drawn again, so a burst of changes draws once. */
const SETTLE_MS = 150;

/** A saved lens on the screen's list: the note that saves it, and the lens. */
interface SavedLens {
  path: string;
  lens: VaultLens;
}

/** The Lenses screen. */
export class LensesView extends ItemView {
  private index: NoteIndex | null = null;
  /** The lens shown: the Now lens's filters and view, or a saved lens. */
  private lens: VaultLens = blankLens('');
  /** The note of the saved lens shown, or null for the Now lens. */
  private saved: string | null = null;
  /** When the screen was opened before this time; null the first time. */
  private lastOpened: number | null = null;
  private shown = PAGE;
  private settle: number | null = null;

  getViewType(): string {
    return LENSES_VIEW;
  }
  getDisplayText(): string {
    return word('lenses.title');
  }
  override getIcon(): string {
    return 'glasses';
  }
  override getState(): Record<string, unknown> {
    return { lens: this.saved };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const lens = (state as { lens?: unknown } | null)?.lens;
    if (typeof lens === 'string' && lens !== this.saved) this.openSaved(lens);
    await super.setState(state, result);
  }

  override async onOpen(): Promise<void> {
    const kept: unknown = this.app.loadLocalStorage(OPENED_KEY);
    this.lastOpened = typeof kept === 'number' ? kept : null;
    this.app.saveLocalStorage(OPENED_KEY, Date.now());
    this.index = indexVault(this.app);
    watchNotes(this, this.app, this.index, () => this.later());
    this.draw();
    await Promise.resolve();
  }

  override onunload(): void {
    if (this.settle !== null) window.clearTimeout(this.settle);
  }

  /** Draws again once the notes stop changing for a moment. */
  private later(): void {
    if (this.settle !== null) window.clearTimeout(this.settle);
    this.settle = window.setTimeout(() => {
      this.settle = null;
      this.draw();
    }, SETTLE_MS);
  }

  /** Every saved lens in the vault, by name. */
  private savedLenses(): SavedLens[] {
    return (this.index?.all() ?? [])
      .flatMap((n) => {
        const lens = lensFromProps(n.title, n.props);
        return lens ? [{ path: n.path, lens }] : [];
      })
      .sort((a, b) => a.lens.name.localeCompare(b.lens.name));
  }

  /** Shows the saved lens whose note is at `path`, or the Now lens when it is none. */
  private openSaved(path: string | null): void {
    const found = path === null ? undefined : this.savedLenses().find((s) => s.path === path);
    this.saved = found ? found.path : null;
    this.lens = found ? { ...found.lens } : blankLens('');
    this.shown = PAGE;
    if (this.index) this.draw();
  }

  /** The notes the lens shows now, with why for the Now lens. */
  private items(): LensItem[] {
    const notes = this.index?.all() ?? [];
    if (this.saved !== null) return runLens(notes, this.lens).map((note) => ({ note }));
    return nowLens(notes, { now: Date.now(), lastOpened: this.lastOpened, filters: this.lens.filters });
  }

  /** Changes the lens shown and draws it, its place in the list kept. */
  private change(lens: VaultLens): void {
    this.lens = lens;
    this.shown = PAGE;
    this.draw();
  }

  /** The screen drawn afresh, the place it was scrolled to kept. */
  draw(): void {
    const root = this.contentEl,
      top = root.scrollTop;
    root.empty();
    root.addClass('thoughtknot', 'thoughtknot-lenses');
    root.toggleClass('is-phone', Platform.isPhone);
    this.drawHead(root.createDiv({ cls: 'thoughtknot-lenses-head' }));
    const items = this.items();
    const body = root.createDiv({ cls: 'thoughtknot-lenses-body' });
    body.createDiv({ cls: 'thoughtknot-lenses-count', text: word('lenses.count', { count: items.length }) });
    if (!items.length)
      body.createEl('p', {
        cls: 'thoughtknot-lenses-empty',
        text: word(this.saved === null ? 'lenses.now-empty' : 'lenses.empty'),
      });
    const cards = this.cardsHost(),
      some = items.slice(0, this.shown);
    if (this.lens.view === 'board') drawBoard(body, some, cards);
    else drawList(body, some, cards);
    if (items.length > this.shown) {
      const more = body.createEl('button', { cls: 'thoughtknot-lenses-more', text: word('lenses.more') });
      more.addEventListener('click', () => {
        this.shown += PAGE;
        this.draw();
      });
    }
    const holder = root.createDiv({ cls: 'thoughtknot-lenses-foot' });
    drawChips(holder.createDiv(), {
      lens: this.lens,
      notes: () => this.index?.all() ?? [],
      phone: Platform.isPhone,
      set: (kind, value) => this.change(withFilter(this.lens, kind, value)),
      holder,
    });
    root.scrollTop = top;
  }

  /** The top of the screen: which lens, list or board, what a board groups by, and Save lens. */
  private drawHead(head: HTMLElement): void {
    const pick = head.createEl('select', {
      cls: 'dropdown thoughtknot-lenses-pick',
      attr: { 'aria-label': word('lenses.lens') },
    });
    pick.createEl('option', { text: word('lenses.now'), attr: { value: '' } });
    for (const s of this.savedLenses()) pick.createEl('option', { text: s.lens.name, attr: { value: s.path } });
    pick.value = this.saved ?? '';
    pick.addEventListener('change', () => this.openSaved(pick.value || null));
    const views = head.createDiv({
      cls: 'thoughtknot-lenses-views',
      attr: { role: 'group', 'aria-label': word('lenses.view') },
    });
    for (const v of LENS_VIEWS) {
      const b = views.createEl('button', {
        cls: 'thoughtknot-lenses-view',
        text: word(`lenses.${v}`),
        attr: { type: 'button', 'data-view': v, 'aria-pressed': String(this.lens.view === v) },
      });
      b.toggleClass('is-active', this.lens.view === v);
      b.addEventListener('click', () => this.change({ ...this.lens, view: v }));
    }
    if (this.lens.view === 'board') {
      const by = head.createEl('select', {
        cls: 'dropdown thoughtknot-lenses-group-by',
        attr: { 'aria-label': word('lenses.group-by') },
      });
      const keys = [...new Set([this.lens.groupBy, ...propertyKeys(this.index?.all() ?? [])])];
      for (const k of keys) by.createEl('option', { text: k, attr: { value: k } });
      by.value = this.lens.groupBy;
      by.addEventListener('change', () => this.change({ ...this.lens, groupBy: by.value }));
    }
    const save = head.createEl('button', { cls: 'thoughtknot-lenses-save', text: word('lenses.save') });
    save.addEventListener('click', () => this.askName());
  }

  /** What the cards ask: the property to change, its values, and how to open and write a note. */
  private cardsHost(): CardsHost {
    const key = this.lens.groupBy;
    return {
      key,
      values: () => filterChoices(this.index?.all() ?? [], 'property', key),
      open: (path) => void this.app.workspace.openLinkText(path, '', false),
      write: (path, k, value) => {
        const file = this.app.vault.getFileByPath(path);
        if (file) void writeProperty(this.app, file, k, value);
      },
    };
  }

  /** Asks for the lens's name in a sheet or popover, then saves it. */
  private askName(): void {
    const holder = this.contentEl.querySelector<HTMLElement>('.thoughtknot-lenses-foot') ?? this.contentEl;
    openChooser(holder, Platform.isPhone, word('lenses.save'), [], (el, close) => {
      const name = el.createEl('input', {
        cls: 'thoughtknot-lenses-name',
        attr: { type: 'text', 'aria-label': word('lenses.save-name'), placeholder: word('lenses.save-name') },
      });
      if (this.saved !== null) name.value = this.lens.name;
      const go = el.createEl('button', { cls: 'mod-cta thoughtknot-lenses-save-go', text: word('lenses.save-go') });
      const save = () => {
        if (!name.value.trim()) return;
        close();
        void this.save(name.value.trim());
      };
      go.addEventListener('click', save);
      name.addEventListener('keydown', (e: KeyboardEvent) => e.key === 'Enter' && save());
      name.focus();
    });
  }

  /** Saves the lens shown as a note named `name` in the lenses folder, replacing one of that name. */
  private async save(name: string): Promise<void> {
    const { vault } = this.app;
    const path = lensPath(name),
      text = lensNoteText({ ...this.lens, name }, word('lenses.note-said'));
    try {
      if (!vault.getFolderByPath(LENS_FOLDER)) await vault.createFolder(LENS_FOLDER);
      const file = vault.getFileByPath(path);
      if (file instanceof TFile) await vault.process(file, () => text);
      else await vault.create(path, text);
      this.saved = path;
      this.lens = { ...this.lens, name };
      new Notice(word('lenses.saved', { name }));
    } catch (e) {
      new Notice(word('lenses.save-failed', { reason: e instanceof Error ? e.message : String(e) }));
    }
    this.draw();
  }

  /** Puts away an open sheet or popover. */
  override async onClose(): Promise<void> {
    closeChooser(this.contentEl);
    await Promise.resolve();
  }
}
