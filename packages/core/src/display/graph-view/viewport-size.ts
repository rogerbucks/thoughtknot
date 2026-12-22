// The size of a card's viewport (spec §3, §15, §25): how large the drawing's viewport is drawn, and the size the zoom is
// told. In a note it is as tall as the drawing fitted to its width, as a note sizes a drawing. It goes up to the share
// of the window the settings allow (note_height_capped). A taller drawing is fitted inside it, so what follows it stays
// in reach. Scrolled across, it is as tall as the drawing, up to a smaller part of the window. The page may have given
// a viewport no size yet, or no longer. The card may be hidden by display: none or another tab, or not yet laid out.
// Then it is drawn at the drawing's own size, but the zoom is told it has none. So it keeps its view, a zoom saved as
// shown among it, for when the card shows (zoom_fit_recomputed).
import { arbuxOn, opticalSize, zoomedType } from '@thoughtknot/core';
import type { Mode, Size } from '@thoughtknot/core';

/** A viewport as measured: an element, or its size read once and held (graph-view.ts). */
export type Measured = Pick<HTMLElement, 'clientWidth' | 'clientHeight'>;

/** How much of the window's height a drawing scrolled across may take, at most (§15, wide_types_phone). */
const ACROSS_HEIGHT = 0.6;

/** How much of the window's height a drawing in a note may take when the card is given no setting (§3). */
const NOTE_HEIGHT = 0.75;

/** The viewport's size to draw it at: the drawing's own size stands in for a size the page has not given it. */
export function viewportSize(
  viewport: Measured,
  drawn: Size,
  mode: Mode,
  across: boolean,
  tallest: number | null = NOTE_HEIGHT,
): Size {
  const width = viewport.clientWidth || drawn.width;
  if (mode !== 'note') return { width, height: viewport.clientHeight || drawn.height };
  const most = activeWindow.innerHeight * (tallest ?? Infinity);
  if (across) return { width, height: Math.min(drawn.height, activeWindow.innerHeight * ACROSS_HEIGHT, most) };
  return { width, height: Math.min(drawn.height * Math.min(1, width / drawn.width), most) };
}

/**
 * The viewport's size to tell the zoom: none at all while the page gives it none, so the zoom keeps its own view. Full
 * screen and the pane are as tall as the page makes them. A thing's details can squeeze them to no height. That is no
 * size too, so closing the details gives back the zoom and place the drawing had (details_keep_view).
 */
export function zoomSize(viewport: Measured, drawn: Size, mode: Mode, across: boolean, tallest?: number | null): Size {
  const squeezed = mode !== 'note' && !viewport.clientHeight;
  return viewport.clientWidth && !squeezed
    ? viewportSize(viewport, drawn, mode, across, tallest)
    : { width: 0, height: 0 };
}

/**
 * The viewport's size, read once while a view is applied (pan_measured_once). Reading an element's size makes the
 * browser lay the page out again if anything changed since. A drag applies a view many times a second. So the size is
 * read once, before anything changes, and the card, the mini-map and the selection's arrow all use that.
 */
export class Measuring {
  private held: Measured | null = null;
  private readonly viewport: () => HTMLElement;

  /** For the viewport, given late because the card builds it after. */
  constructor(viewport: () => HTMLElement) {
    this.viewport = viewport;
  }

  /** The size as read for the view being applied, or the viewport itself between views. */
  get box(): Measured {
    return this.held ?? this.viewport();
  }

  /** Runs `apply` with the viewport's size read once, first. */
  during(apply: () => void): void {
    const { clientWidth, clientHeight } = this.viewport();
    this.held = { clientWidth, clientHeight };
    try {
      apply();
    } finally {
      this.held = null;
    }
  }
}

/** A thing's name's size at natural size in CSS pixels: the style's 12.5 points (ES§44, arbux_type). */
const NAME_PX = 12.5 / 0.75;

/**
 * Marks the viewport for its zoom: zoomed in or not. With Arbux type on (ES§44, arbux_type), it also sets the names'
 * optical size from their size on screen. And it marks words too small to read, so their frames are drawn bolder.
 */
export function markZoom(viewport: HTMLElement, scale: number, zoomedIn: boolean): void {
  viewport.toggleClass('is-zoomed', zoomedIn);
  const on = arbuxOn();
  viewport.setCssProps({ '--thoughtknot-opsz': on ? String(opticalSize(NAME_PX, scale)) : '' });
  viewport.toggleClass('thoughtknot-tiny-words', on && zoomedType(NAME_PX, scale).tiny);
}
