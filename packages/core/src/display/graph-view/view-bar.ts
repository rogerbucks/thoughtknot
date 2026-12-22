// A drawing's bar (spec §3). In sight are Find a thing, View (§25), Fit and Full screen. The diagram types (§15) and
// 2D, 2.5D, 3D and the globe (§53) sit in the side rail down the drawing's start edge (type_rail).
// On a phone, Fit waits behind More (bar_one_row_phone).
// Then come More and last the problems badge (bar_kept_short). More opens the rest: zoom out and zoom in,
// Filter by kind or link and Export. Where the note is edited, it holds Edit here and Edit in pane; in reading view,
// Source. The badge is calm unless there is an error. Each control says what it is in words as well as by its icon.
import { button } from '../button';
import { renderRail } from './type-rail';
import type { SpaceMode } from './space-view-options.ts';
import { CHIP_LINES, renderChip } from './controls-chip';
import { renderSheet, type ControlSheet } from './controls-sheet';
import { keepPlace } from './controls-place';
import { watchEdges } from './controls-edges';
import { isPhone, setIcon } from '../host';
import { parkedCount, word } from '@thoughtknot/core';
import type { PictureStatus, ViewOptions } from './view-options';

/** A number of things, in words: "1 problem", "2 problems". */
export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** How the badge says what is parked for later (§8): ", 2 parked, 1 overdue", or nothing when nothing is. */
const parkedWords = (count: { parked: number; overdue: number } | undefined): string[] =>
  count?.parked
    ? [
        word('bar.parked', { count: count.parked }),
        ...(count.overdue ? [word('bar.overdue', { count: count.overdue })] : []),
      ]
    : [];

/** What the bar's buttons do. */
export interface BarActions {
  /** The badge: shows or hides the problems behind it, and says which. */
  toggleProblems: (badge: HTMLButtonElement) => void;
  fit: () => void;
  zoomOut: () => void;
  zoomIn: () => void;
  /** Find a thing: opens or closes the search row, and says which (§25). */
  find: (b: HTMLButtonElement) => void;
  /** Filter by kind or link: opens or closes the legend that untangles, and says which (§25). */
  legend: (b: HTMLButtonElement) => void;
  /** View: opens or closes the View menu's switches, and says which (§25). */
  view: (b: HTMLButtonElement) => void;
  /** Opens full screen; in zen, with every panel hidden (controls_zen). */
  fullScreen: (zen?: boolean) => void;
  /** 2D, 2.5D, 3D or the globe: shows the drawing that way, flat (null) or in space (§53, type_rail). */
  space: (mode: SpaceMode | null) => void;
  editHere: () => void;
  toggleSource: (b: HTMLButtonElement) => void;
  /** Export: shows or hides the Export form. */
  export: () => void;
}

/** The bar's buttons that depend on where the card is: the edit buttons, and Source. */
export interface BarPlaced {
  /** Edit here, which shows whether the card is being edited. */
  editButton: HTMLButtonElement | null;
  /** The buttons that edit, taken away in reading view. */
  editing: HTMLElement[];
  /** Source, taken away where the note is edited. */
  source: HTMLButtonElement | null;
  /** The rail's four ways, which say how the drawing is shown now; none for a table. */
  space: HTMLElement | null;
  /** The bar's More list on a phone, where Draw waits; none elsewhere. */
  more: HTMLElement | null;
  /** The bar, and the side rail the type strip puts its groups of types in (§15, type_rail). */
  types: { bar: HTMLElement; before: HTMLElement; rail: HTMLElement };
}

/** The badge: problems and gaps counted, and what is parked (§8). Calm unless one is an error (bar_kept_short). */
function badgeOf(bar: HTMLElement, o: ViewOptions, on: BarActions): void {
  const { problems } = o;
  const gaps = o.completeness?.gaps ?? 0;
  // a hint only offers a fix, so it is listed behind the badge but never counted in it
  const counted = problems.filter((p) => p.severity !== 'hint').length;
  // things parked for later are counted apart from problems, and those past their revisit date as overdue (§8)
  const found = [
    ...(counted ? [word('bar.problems', { count: counted })] : []),
    ...(gaps ? [word('bar.gaps', { count: gaps })] : []),
  ];
  const label = [
    ...(found.length ? found : [word('bar.no-problems')]),
    ...parkedWords(o.parked && parkedCount(o.parked)),
  ].join(', ');
  const errors = problems.some((p) => p.severity === 'error');
  const icon = errors ? 'alert-triangle' : counted || gaps ? 'info' : 'check-circle';
  const badge = button(bar, label, icon, () => on.toggleProblems(badge), label);
  badge.addClass('thoughtknot-badge', errors ? 'is-error' : 'is-calm');
  badge.setAttribute('aria-expanded', 'false');
  if (o.picture) pictureWords(badge, label, o.picture);
}

/** The badge says whether the picture for readers is up to date, asked again each time it may have changed (§62). */
function pictureWords(badge: HTMLButtonElement, label: string, picture: PictureStatus): void {
  const say = async () => {
    const state = await picture.state();
    const said = state ? `${label}, ${word(state === 'current' ? 'bar.picture-current' : 'bar.picture-stale')}` : label;
    badge.setAttribute('aria-label', said);
    const text = badge.querySelector('.thoughtknot-badge-text');
    if (text) text.textContent = said;
  };
  // a badge no longer on the page stops asking
  const stop = picture.watch(() => (badge.isConnected ? void say() : stop()));
  void say();
}

/** More in the bar, and the list it opens: hidden until pressed, closed by Escape or once a control in it is chosen. */
function moreMenu(bar: HTMLElement): HTMLElement {
  const wrap = bar.createDiv({ cls: 'thoughtknot-bar-more' });
  const list = wrap.createDiv({ cls: 'thoughtknot-bar-more-list', attr: { role: 'group' } });
  const toggle = button(wrap, word('bar.more'), 'more-horizontal', () => shut(list.hidden !== false));
  wrap.insertBefore(toggle, list);
  list.setAttribute('aria-label', word('bar.more'));
  const shut = (open = false) => {
    list.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  shut();
  list.addEventListener('click', (e: Event) => {
    if (!(e.target as Element | null)?.closest?.('button')) return;
    shut();
    // the button chosen is hidden now: the focus goes to More, unless what it opened took the focus into itself
    if (list.contains(list.ownerDocument.activeElement)) toggle.focus();
  });
  wrap.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || list.hidden) return;
    e.preventDefault();
    shut();
    toggle.focus();
  });
  return list;
}

/** Builds the bar of a drawing at the top of its card. */
export function renderBar(root: HTMLElement, o: ViewOptions, on: BarActions): BarPlaced {
  const { mode } = o;
  const bar = root.createDiv({
    cls: 'thoughtknot-bar',
    attr: { role: 'toolbar', 'aria-label': word('bar.name', { graph: o.graph }) },
  });
  // finding a thing and filtering by kind only change the picture, never the note. So they are offered wherever it is
  // (§25). A graph drawn as a table (§15) has nothing to fade or hide, so there it is found but never filtered
  const find = button(bar, word('bar.find'), 'search', () => on.find(find));
  find.setAttribute('aria-expanded', 'false');
  // the View menu's switches change the drawing alone, so it is offered wherever the drawing is (§25)
  if (o.switches) {
    const view = button(bar, word('bar.view'), 'layers', () => on.view(view));
    view.setAttribute('aria-expanded', 'false');
  }
  // the view in space only looks, so it is offered wherever the drawing is; a table has no depth to show (§53). Its four
  // ways sit at the top of the side rail, each in sight, the types below them (type_rail)
  const { rail, ways } = renderRail(root, o.diagram?.table ? null : on.space);
  // on a phone Fit waits behind More, so the bar keeps to one row; a pinch fits there too (bar_one_row_phone)
  const phone = isPhone();
  if (!phone) button(bar, word('bar.fit'), 'maximize', () => on.fit());
  const full =
    mode === 'full'
      ? button(bar, word('bar.close-full-screen'), 'minimize', () => o.onClose?.())
      : button(bar, word('bar.full-screen'), 'expand', () => on.fullScreen());
  button(bar, word('bar.zen'), 'eye-off', () => on.fullScreen(true)); // every panel hidden but one button (controls_zen)
  // the rest, used less, wait behind More, which opens over the drawing and closes once one is chosen
  const more = moreMenu(bar);
  if (phone) button(more, word('bar.fit'), 'maximize', () => on.fit(), word('bar.fit'));
  button(more, word('bar.zoom-out'), 'zoom-out', () => on.zoomOut(), word('bar.zoom-out'));
  button(more, word('bar.zoom-in'), 'zoom-in', () => on.zoomIn(), word('bar.zoom-in'));
  if (!o.diagram?.table) {
    const legend = button(more, word('bar.filter'), 'filter', () => on.legend(legend), word('bar.filter'));
    legend.setAttribute('aria-expanded', 'false');
  }
  // Export writes a new file, never the note, so it is offered wherever the drawing is (spec §16)
  if (o.exporting) button(more, word('bar.export'), 'download', () => on.export(), word('bar.export'));
  // Compare with only looks, so it is offered wherever the drawing is (§41, changes_view_obsidian)
  if (o.compare) button(more, word('changes.compare'), 'history', () => o.compare?.(), word('changes.compare'));
  const editing: HTMLElement[] = [];
  let editButton: HTMLButtonElement | null = null;
  if (mode !== 'pane' && o.onEditHere) {
    editButton = button(more, word('bar.edit-here'), 'pencil', () => on.editHere(), word('bar.edit-here'));
    editing.push(editButton);
  }
  const pane = word('bar.edit-in-pane');
  if (mode !== 'pane') editing.push(button(more, pane, 'panel-right-open', () => o.onEdit(), pane));
  const source: HTMLButtonElement | null =
    mode === 'note'
      ? button(more, word('bar.show-source'), 'code', () => source && on.toggleSource(source), word('bar.show-source'))
      : null;
  badgeOf(bar, o, on);
  return { editButton, editing, source, more: phone ? more : null, space: ways, types: { bar, before: full, rail } };
}

/** The panels the bar opens, by their class: each lies over the drawing (panels_over_drawing). */
const OVER = ['thoughtknot-problems', 'thoughtknot-find', 'thoughtknot-filter'];
/** The panels that go in the phone's sheet instead, in reach of a thumb: the filter and its queries (ES§75). */
const IN_SHEET = ['thoughtknot-filter'];

/** The phone's sheet in `layer`, shut until Controls, first in the bar's More list, opens it (phone_drawing_first). */
function sheetFrom(root: HTMLElement, layer: HTMLElement, corner: HTMLElement): ControlSheet {
  const more = root.querySelector<HTMLElement>('.thoughtknot-bar-more');
  const sheet = renderSheet(layer, root, corner, () => more?.querySelector('button')?.focus());
  const list = more?.querySelector<HTMLElement>('.thoughtknot-bar-more-list');
  if (!list) return sheet;
  const name = word('sheet.controls');
  const open = () => {
    sheet.tab('controls');
    sheet.height('half');
    sheet.el.querySelector('button')?.focus();
  };
  list.insertBefore(button(list, name, 'sliders-horizontal', open, name), list.firstChild);
  return sheet;
}

/**
 * Puts the panels the bar opens in one layer just above the card's drawing, `viewport`. Export opens there too
 * (export-form.ts). It stops watching the drawing's size as the `card` goes. The layer takes no room, so a panel opened moves nothing. It lies over the drawing, and
 * scrolls inside it when longer (Roger, 25 Oct 2026: "Suggest panels overlay the main view and do not move other
 * elements around"). Gives back the drawing.
 */
export function overDrawing(
  root: HTMLElement,
  viewport: HTMLElement,
  card: { register: (stop: () => void) => void },
): HTMLElement {
  const layer = root.createDiv({ cls: 'thoughtknot-over' });
  root.insertBefore(layer, viewport);
  // the top start corner: the chip of what the drawing shows, then the docks, under any panel opened (§25)
  const corner = layer.createDiv({ cls: 'thoughtknot-corner' }),
    chip = renderChip(corner);
  const sheet = isPhone() ? sheetFrom(root, layer, corner) : null; // on a phone, at the foot of the drawing (controls_sheet)
  const panels = layer.createDiv({ cls: 'thoughtknot-over-panels' });
  const is = (el: Element, classes: string[]) => classes.some((cls) => el.classList.contains(cls));
  for (const el of Array.from(root.children))
    if (is(el, OVER)) (sheet && is(el, IN_SHEET) ? sheet.controls : panels).appendChild(el);
    else if (is(el, ['thoughtknot-dock'])) {
      corner.appendChild(el); // controls_dock
      keepPlace(el as HTMLElement, el.getAttribute('aria-label') ?? ''); // where it was left (controls_panels)
    } else if (is(el, CHIP_LINES))
      chip.body.appendChild(el); // controls_chip
    else if (is(el, ['thoughtknot-rail']))
      // the side rail, at the start edge; on a phone, at the top of the sheet's controls (type_rail)
      if (sheet) sheet.controls.insertBefore(el, corner);
      else layer.insertBefore(el, layer.firstChild);
  // as tall as the drawing at most, kept as it changes size
  const room = () =>
    viewport.clientHeight > 0 && layer.setCssProps({ '--thoughtknot-room': `${viewport.clientHeight}px` });
  room();
  if (typeof ResizeObserver !== 'undefined') {
    const watch = new ResizeObserver(room);
    watch.observe(viewport);
    card.register(() => watch.disconnect());
  }
  card.register(watchEdges(root, viewport)); // the cards down each side stack, never overlap (panels_stack)
  return viewport;
}

/** The edit button as the card stands: a pencil to edit here, or, while edited (`on`), a view icon to finish (§4). */
export function editButtonAs(b: HTMLElement, on: boolean): void {
  b.empty();
  setIcon(b, on ? 'book-open' : 'pencil');
  b.setAttribute('aria-label', word(on ? 'bar.done-editing' : 'bar.edit-here'));
  b.createSpan({ cls: 'thoughtknot-badge-text', text: b.getAttribute('aria-label') ?? '' }); // named in More
}
