// The filter chips of the Lenses screen, at the bottom where a thumb reaches on a phone (editor spec §33,
// lenses_filter_chips). A chip adds a filter by a tag, a folder or one property's value. An applied filter shows as a
// chip of its own with a way to remove it. Tapping a chip opens its choices: a sheet from the bottom on a phone, a
// small popover above the chips on a desktop. Escape or Close puts it away, and nothing changes until a choice is made.
import { FILTER_KINDS, filterChoices, propertyKeys, word } from '@thoughtknot/core';
import type { FilterKind, NoteFacts, VaultLens } from '@thoughtknot/core';

/** What the chips ask of the screen. */
export interface ChipsHost {
  lens: VaultLens;
  /** Every note of the vault, which the choices are read from. */
  notes: () => readonly NoteFacts[];
  phone: boolean;
  /** Sets the filter of `kind`, or takes it off with null. */
  set: (kind: FilterKind, value: string | { key: string; value: string } | null) => void;
  /** Where the sheet or popover is put. */
  holder: HTMLElement;
}

/** One choice in a sheet: its words and what picking it does. */
export interface Choice {
  label: string;
  pick: () => void;
}

/** The class of the open sheet or popover, so only one is open at a time. */
const CHOOSER = 'thoughtknot-lens-chooser';

/** Closes the sheet or popover open in `holder`, if any. */
export function closeChooser(holder: HTMLElement): void {
  holder.querySelectorAll(`.${CHOOSER}`).forEach((el) => el.remove());
}

/**
 * Opens a sheet (phone) or a popover (desktop) in `holder` titled `title`, listing `choices`. Each is a full-width
 * button. `extra` may add more, such as a name field. A choice closes it after it is picked.
 */
export function openChooser(
  holder: HTMLElement,
  phone: boolean,
  title: string,
  choices: readonly Choice[],
  extra?: (el: HTMLElement, close: () => void) => void,
): HTMLElement {
  closeChooser(holder);
  const el = holder.createDiv({
    cls: [CHOOSER, phone ? 'thoughtknot-lens-sheet' : 'thoughtknot-lens-popover'],
    attr: { role: 'dialog', 'aria-label': title },
  });
  const close = () => el.remove();
  el.createEl('h3', { cls: 'thoughtknot-lens-chooser-title', text: title });
  const list = el.createDiv({ cls: 'thoughtknot-lens-choices' });
  if (!choices.length && !extra) list.createEl('p', { text: word('lenses.none-to-pick') });
  for (const c of choices) {
    const b = list.createEl('button', { cls: 'thoughtknot-lens-choice', text: c.label, attr: { type: 'button' } });
    b.addEventListener('click', () => {
      close();
      c.pick();
    });
  }
  extra?.(el, close);
  const shut = el.createEl('button', {
    cls: 'thoughtknot-lens-close',
    text: word('lenses.close'),
    attr: { type: 'button' },
  });
  shut.addEventListener('click', close);
  el.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  });
  el.querySelector<HTMLElement>('button')?.focus();
  return el;
}

/** What an applied filter of `kind` says on its chip. */
function appliedSaid(lens: VaultLens, kind: FilterKind): string | null {
  const f = lens.filters;
  if (kind === 'tag' && f.tag) return word('lenses.chip.tag', { value: f.tag });
  if (kind === 'folder' && f.folder !== undefined) return word('lenses.chip.folder', { value: f.folder });
  if (kind === 'property' && f.property) return word('lenses.chip.property', f.property);
  return null;
}

/** Opens the choices of a chip of `kind`: a tag, a folder, or a property and then one of its values. */
function choose(host: ChipsHost, kind: FilterKind): void {
  const notes = host.notes();
  if (kind !== 'property') {
    const choices = filterChoices(notes, kind).map((v) => ({ label: v, pick: () => host.set(kind, v) }));
    openChooser(host.holder, host.phone, word(kind === 'tag' ? 'lenses.pick.tag' : 'lenses.pick.folder'), choices);
    return;
  }
  const keys = propertyKeys(notes).map((key) => ({
    label: key,
    pick: () =>
      openChooser(
        host.holder,
        host.phone,
        word('lenses.pick.value', { key }),
        filterChoices(notes, 'property', key).map((value) => ({
          label: value,
          pick: () => host.set(kind, { key, value }),
        })),
      ),
  }));
  openChooser(host.holder, host.phone, word('lenses.pick.property'), keys);
}

/** The chips bar in `bar`: each applied filter with a way to remove it, then a chip to add each kind not applied. */
export function drawChips(bar: HTMLElement, host: ChipsHost): void {
  bar.empty();
  bar.addClass('thoughtknot-lens-chips');
  for (const kind of FILTER_KINDS) {
    const said = appliedSaid(host.lens, kind);
    if (said === null) continue;
    const chip = bar.createDiv({ cls: 'thoughtknot-lens-chip is-applied', attr: { 'data-kind': kind } });
    const change = chip.createEl('button', {
      cls: 'thoughtknot-lens-chip-label',
      text: said,
      attr: { type: 'button' },
    });
    change.addEventListener('click', () => choose(host, kind));
    const off = chip.createEl('button', {
      cls: 'thoughtknot-lens-chip-remove',
      text: '×',
      attr: { type: 'button', 'aria-label': word('lenses.remove', { filter: said }) },
    });
    off.addEventListener('click', () => host.set(kind, null));
  }
  for (const kind of FILTER_KINDS) {
    if (appliedSaid(host.lens, kind) !== null) continue;
    const add = bar.createEl('button', {
      cls: 'thoughtknot-lens-chip is-add',
      text: `+ ${word(`lenses.add.${kind}`)}`,
      attr: { type: 'button', 'data-kind': kind },
    });
    add.addEventListener('click', () => choose(host, kind));
  }
}
