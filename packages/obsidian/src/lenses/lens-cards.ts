// The notes a lens finds, drawn as cards in a list or on a board (editor spec §33, lenses_list_board and
// lenses_card_edit). A card names its note, its folder and why the Now lens shows it. It holds one property, such as
// status, that can be changed in place without opening the note. A tap anywhere else on the card opens the note. On a
// board the same cards sit in a column for each value of the chosen property.
import { boardColumns, valueSaid, word } from '@thoughtknot/core';
import type { NoteFacts, NowReason } from '@thoughtknot/core';

/** A note the screen shows, and, for the Now lens, why. */
export interface LensItem {
  note: NoteFacts;
  why?: readonly NowReason[];
}

/** What the cards ask of the screen. */
export interface CardsHost {
  /** The property a card lets the person change, and a board groups by. */
  key: string;
  /** The values that property may be set to. */
  values: () => string[];
  open: (path: string) => void;
  write: (path: string, key: string, value: string) => void;
}

/** The values offered when a vault has written none yet for a status. */
const STATUSES = ['open', 'in progress', 'done'];

/** The values a card of `key` offers: those the vault uses, and for a status the usual three. */
export const valuesFor = (key: string, used: readonly string[]): string[] => [
  ...new Set([...used, ...(key === 'status' ? STATUSES : [])]),
];

/** The property's control on a card: a list to pick its value, which never opens the note. */
function propertyPick(card: HTMLElement, item: LensItem, host: CardsHost): void {
  const now = valueSaid(item.note.props[host.key]);
  const pick = card.createEl('select', {
    cls: 'dropdown thoughtknot-lens-card-value',
    attr: { 'aria-label': word('lenses.change', { key: host.key, note: item.note.title }), 'data-key': host.key },
  });
  if (!now) pick.createEl('option', { text: word('lenses.no-value'), attr: { value: '', disabled: true } });
  for (const v of valuesFor(host.key, [now, ...host.values()].filter(Boolean)))
    pick.createEl('option', { text: v, attr: { value: v } });
  pick.value = now;
  const stop = (e: Event) => e.stopPropagation();
  pick.addEventListener('click', stop);
  pick.addEventListener('keydown', stop);
  pick.addEventListener('change', () => {
    if (pick.value && pick.value !== now) host.write(item.note.path, host.key, pick.value);
  });
}

/** One card in `el`: the note's name, its folder and why it is shown, and its property to change. */
export function drawCard(el: HTMLElement, item: LensItem, host: CardsHost): HTMLElement {
  const card = el.createDiv({
    cls: 'thoughtknot-lens-card',
    attr: { role: 'button', tabindex: '0', 'data-path': item.note.path },
  });
  card.createDiv({ cls: 'thoughtknot-lens-card-title', text: item.note.title });
  const meta = card.createDiv({ cls: 'thoughtknot-lens-card-meta' });
  if (item.note.folder) meta.createSpan({ cls: 'thoughtknot-lens-card-folder', text: item.note.folder });
  for (const why of item.why ?? [])
    meta.createSpan({ cls: `thoughtknot-lens-why is-${why}`, text: word(`lenses.why.${why}`) });
  propertyPick(card, item, host);
  card.addEventListener('click', () => host.open(item.note.path));
  card.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      host.open(item.note.path);
    }
  });
  return card;
}

/** The items as a list of cards in `el`. */
export function drawList(el: HTMLElement, items: readonly LensItem[], host: CardsHost): void {
  const list = el.createDiv({ cls: 'thoughtknot-lens-list' });
  for (const item of items) drawCard(list, item, host);
}

/** The items on a board in `el`: a column for each value of the chosen property, those with none last. */
export function drawBoard(el: HTMLElement, items: readonly LensItem[], host: CardsHost): void {
  const board = el.createDiv({ cls: 'thoughtknot-lens-board' });
  const byPath = new Map(items.map((i) => [i.note.path, i]));
  for (const column of boardColumns(
    items.map((i) => i.note),
    host.key,
  )) {
    const col = board.createDiv({ cls: 'thoughtknot-lens-column', attr: { 'data-value': column.value } });
    const head = col.createDiv({ cls: 'thoughtknot-lens-column-head' });
    head.createSpan({ text: column.value || word('lenses.no-value') });
    head.createSpan({ cls: 'thoughtknot-lens-count', text: String(column.notes.length) });
    for (const n of column.notes) drawCard(col, byPath.get(n.path) ?? { note: n }, host);
  }
}
