// The phone's control sheet (editor spec §25, controls_sheet). Roger, 1 Nov 2026: each screen size gets controls that
// suit it. On a phone they sit in one sheet at the foot of the drawing, in reach of a thumb, and never shrink it.
//
// The sheet starts shut, so the drawing has the whole card (phone_drawing_first, Roger 22 Dec 2026). Controls in the
// bar's More list opens it at half height. Shut, it still shows a line that must not be missed, such as a filter's banner.
//
// The sheet has two tabs. Controls holds the types and ways to show the drawing, the chip and the docks. Details holds
// what is chosen. It has three heights: peek, a strip of about a sixth of the drawing; half; and full. Its handle steps
// through them, then shuts it, as Escape does. Choosing a thing opens Details at peek, so the thing stays in sight above
// it. Closing the details goes back to Controls, and shuts a sheet that was shut before. Each target is 44 px. The
// height the person chose is kept for the session, so a card drawn again opens the same way.
// The Filter panel lies in the Controls tab, not over the drawing. Opened, it turns the sheet to Controls, at half
// height at least, so its queries can be read (ES§75, AQ6).
import { word } from '@thoughtknot/core';

/** How tall the sheet stands: shut, a strip, half the drawing, or all of it. */
export type SheetHeight = 'shut' | 'peek' | 'half' | 'full';
const HEIGHTS: SheetHeight[] = ['shut', 'peek', 'half', 'full'];

/** The sheet's two tabs. */
type SheetTab = 'controls' | 'details';

/** The event the details send as they are shown or closed, which the sheet hears to change its tab. */
const SHOWN = 'thoughtknot-details-shown';

/** The event a panel in the sheet sends as it is shown or hidden; shown, it turns the sheet to its Controls tab. */
const PANEL = 'thoughtknot-sheet-panel-shown';

/** The class of the sheet, which the details look for to know they are in it. */
const SHEET = 'thoughtknot-phone-sheet';

/** How tall the person left the sheet in this session; shut at first, so the drawing comes first. */
let keptHeight: SheetHeight = 'shut';

/** Shows (`shown`) or hides the details `el`, and tells the sheet they are in, if any. */
export function detailsShown(el: HTMLElement, shown: boolean): void {
  el.hidden = !shown;
  el.dispatchEvent(new CustomEvent(SHOWN, { bubbles: true, detail: shown }));
}

/** Shows (`shown`) or hides the panel `el`. In a phone's sheet, the sheet turns to it, and shuts again after it. */
export function panelShown(el: HTMLElement, shown: boolean): void {
  el.hidden = !shown;
  el.dispatchEvent(new CustomEvent(PANEL, { bubbles: true, detail: shown }));
}

/** Whether the panel `el` is out of sight, so its button shows it: hidden, or in a phone's sheet the person shut. */
export const panelOut = (el: HTMLElement): boolean => el.hidden !== false || !!el.closest?.(`.${SHEET}.is-shut`);

/** Whether the details `el` are in a phone's sheet: then they are not pinned to the screen on their own. */
export const inPhoneSheet = (el: HTMLElement): boolean => !!el.closest?.(`.${SHEET}`);

/** The phone's sheet: its card, its panes, and how to choose a tab or a height. */
export interface ControlSheet {
  el: HTMLElement;
  controls: HTMLElement;
  details: HTMLElement;
  tab: (to: SheetTab) => void;
  height: (to: SheetHeight) => void;
}

/**
 * Builds the sheet in `layer`, the layer over the drawing of the card `root`, and puts the `corner` in its Controls
 * tab. The card's details go in its Details tab the first time they are shown. `shut` hears the person shut it, so the
 * focus has somewhere to go.
 */
export function renderSheet(
  layer: HTMLElement,
  root: HTMLElement,
  corner: HTMLElement,
  shut: () => void = () => undefined,
): ControlSheet {
  const el = layer.createDiv({ cls: SHEET, attr: { role: 'region', 'aria-label': word('sheet.name') } });
  const handle = el.createEl('button', { cls: 'thoughtknot-phone-sheet-handle', text: '━━', attr: { type: 'button' } });
  const strip = el.createDiv({ cls: 'thoughtknot-phone-sheet-tabs', attr: { role: 'tablist' } });
  const panes = { controls: el.createDiv(), details: el.createDiv() };
  const tabs = {} as Record<SheetTab, HTMLButtonElement>;
  for (const name of ['controls', 'details'] as SheetTab[]) {
    panes[name].addClass('thoughtknot-phone-sheet-pane');
    panes[name].setAttribute('role', 'tabpanel');
    panes[name].setAttribute('aria-label', word(`sheet.${name}`));
    tabs[name] = strip.createEl('button', {
      cls: 'thoughtknot-phone-sheet-tab',
      text: word(`sheet.${name}`),
      attr: { type: 'button', role: 'tab' },
    });
    tabs[name].addEventListener('click', () => tab(name));
  }
  panes.controls.appendChild(corner);
  let open: SheetTab = 'controls',
    tall = keptHeight,
    raised = false; // opened by the details or a panel, not by the person: it shuts again after them
  const tab = (to: SheetTab) => {
    open = to;
    for (const name of ['controls', 'details'] as SheetTab[]) {
      tabs[name].setAttribute('aria-selected', String(name === open));
      panes[name].hidden = name !== open;
    }
  };
  const stand = (to: SheetHeight) => {
    tall = to;
    for (const h of HEIGHTS) el.toggleClass(`is-${h}`, h === tall);
    handle.setAttribute('aria-label', word('sheet.height', { height: word(`sheet.${tall}`) }));
  };
  const height = (to: SheetHeight) => {
    raised = false;
    keptHeight = to;
    stand(to);
  };
  const raise = (to: SheetHeight) => {
    raised ||= tall === 'shut';
    stand(to);
  };
  const lower = () => {
    if (raised) stand('shut');
    raised = false;
  };
  // the handle steps up through the heights, then shuts the sheet
  handle.addEventListener('click', () => {
    height(HEIGHTS[(HEIGHTS.indexOf(tall) + 1) % HEIGHTS.length] ?? 'shut');
    if (tall === 'shut') shut();
  });
  // Escape shuts the controls. The details, a list and a panel each hear their own Escape first
  el.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || open !== 'controls' || tall === 'shut') return;
    e.preventDefault();
    e.stopPropagation();
    height('shut');
    shut();
  });
  // the details, shown, come into the sheet and open at peek. Closed, the sheet goes back to its controls.
  root.addEventListener(SHOWN, (e: Event) => {
    const details = e.target as HTMLElement,
      shown = (e as CustomEvent<boolean>).detail;
    if (shown && details.parentElement !== panes.details) panes.details.appendChild(details);
    if (shown && tabs.details.hidden) raise('peek'); // only as they open: a thing chosen after keeps the height
    tabs.details.hidden = !shown;
    tab(shown ? 'details' : 'controls');
    if (!shown) lower();
  });
  // a panel shown in the Controls tab turns the sheet to it, risen from the strip so it can be read
  root.addEventListener(PANEL, (e: Event) => {
    if (!panes.controls.contains(e.target as Node)) return;
    if (!(e as CustomEvent<boolean>).detail) return lower();
    tab('controls');
    if (tall === 'peek' || tall === 'shut') raise('half');
  });
  tabs.details.hidden = true;
  tab('controls');
  height(tall);
  return { el, controls: panes.controls, details: panes.details, tab, height };
}
