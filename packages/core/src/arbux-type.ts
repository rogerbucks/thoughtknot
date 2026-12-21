// Arbux type: Arbux Sans and Arbux Mono, fonts made to be read at every zoom (editor spec §44, arbux_type).
// Host-free. The host turns it on or off (a setting), loads the fonts, and calls `zoomedType` as the view zooms.
// - Labels set in Helvetica are measured and drawn in Arbux Sans instead, so boxes are sized for its wider letters.
// - The fonts have an optical-size axis (opsz, 5 to 72 px). The browser picks it from the CSS font size. But a zooming
//   view resizes the drawing: 12 px words at a quarter of natural size are 3 px on screen. So `opticalSize` picks it
//   from the size on screen instead: the font size times the zoom.
import { labelFont, setLabelFont } from './layouts/text-width.ts';

export const ARBUX_SANS = 'Arbux Sans';
export const ARBUX_MONO = 'Arbux Mono';
/** The optical sizes Arbux has, in CSS pixels. */
export const OPSZ_MIN = 5;
export const OPSZ_MAX = 72;
/** Below this many pixels on screen words cannot be read; a view may thicken the frames round them. */
export const UNREADABLE_PX = 3;

/** Turns Arbux type on or off for every drawing laid out from now on. */
export function useArbux(on: boolean): void {
  setLabelFont(on ? ARBUX_SANS : undefined);
}

/** Whether Arbux type is on. */
export const arbuxOn = (): boolean => labelFont() === ARBUX_SANS;

/** The optical size for words of `fontPx` CSS pixels drawn at `scale` (1 is natural size), in quarter steps. */
export function opticalSize(fontPx: number, scale = 1): number {
  const onScreen = fontPx * scale;
  if (!(onScreen > 0)) return OPSZ_MIN;
  return Math.round(Math.min(OPSZ_MAX, Math.max(OPSZ_MIN, onScreen)) * 4) / 4;
}

/** What a zoomed drawing's type needs: its CSS font-variation-settings, and whether its words are too small to read. */
export function zoomedType(fontPx: number, scale: number): { variation: string; tiny: boolean } {
  return { variation: `"opsz" ${opticalSize(fontPx, scale)}`, tiny: fontPx * scale < UNREADABLE_PX };
}
