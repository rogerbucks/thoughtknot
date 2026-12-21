// Arbux type: Arbux Sans and Arbux Mono, fonts made to be read at every zoom (editor spec ES§44, arbux_type).
// Host-free. The host turns it on or off (a setting), loads the fonts, and calls `zoomedType` as the view zooms.
// - Labels set in Helvetica are measured and drawn in Arbux Sans instead, so boxes are sized for its wider letters.
// - The fonts have an optical-size axis (opsz, 5 to 72 px). The browser picks it from the CSS font size. But a zooming
//   view resizes the drawing: 12 px words at a quarter of natural size are 3 px on screen. So `opticalSize` picks it
//   from the size on screen instead: the font size times the zoom.

/** The family of Arbux's text font. */
export const ARBUX_SANS = 'Arbux Sans';
/** The family of Arbux's monospaced font, for code. */
export const ARBUX_MONO = 'Arbux Mono';
/** The smallest optical size Arbux has, in CSS pixels. */
export const OPSZ_MIN = 5;
/** The largest optical size Arbux has, in CSS pixels. */
export const OPSZ_MAX = 72;
/** Below this many pixels on screen words cannot be read; a view may thicken the frames round them. */
export const UNREADABLE_PX = 3;

/** The family labels set in Helvetica are drawn and measured in instead, while Arbux type is on. */
let labelFace: string | undefined;

/** The family labels set in Helvetica are drawn in, when it is not Helvetica (layouts/text-width.ts measures it). */
export const labelFont = (): string | undefined => labelFace;

/** Turns Arbux type on or off for every drawing laid out from now on. */
export function useArbux(on: boolean): void {
  labelFace = on ? ARBUX_SANS : undefined;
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
