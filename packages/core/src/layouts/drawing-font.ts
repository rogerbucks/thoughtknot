// The font a drawing's words are drawn and measured in (editor spec §25, drawing_follows_theme_font). The layout source
// always names Helvetica, so it stays the same on every machine, as graph_svg.py writes it. A host may hand over the
// font of its own page, with the width of each letter. The boxes are then sized for that font, and the words drawn in
// it. With none, both are Helvetica's, as in every export. Host-free.

/** A font as a host measured it. Each width is in millionths of an em, for the letters from space (32) to tilde (126). */
export interface DrawingFont {
  /** The family, as a style sheet writes it: `"Inter", sans-serif`. */
  family: string;
  plain: number[];
  bold: number[];
}

/** How many letters have a width of their own. */
export const FONT_LETTERS = 95;
/** The widest a letter may be said to be, so a wrong measure never makes a huge box. */
const WIDEST = 3_000_000;

const sound = (widths: unknown): boolean =>
  Array.isArray(widths) &&
  widths.length === FONT_LETTERS &&
  widths.every((w) => typeof w === 'number' && w >= 0 && w <= WIDEST) &&
  widths.some((w) => w > 0);

let now: DrawingFont | undefined;

/** Measures and draws in `font` from here on; in Helvetica when there is none, or its widths make no sense. */
export function useFont(font: DrawingFont | undefined): void {
  now = font && font.family.trim() && sound(font.plain) && sound(font.bold) ? font : undefined;
}

/** `useFont`, and the same in `engine`, which may be a copy of this code of its own. Gives `font` back. */
export function fontIn(
  engine: { font?(font: DrawingFont | undefined): void },
  font: DrawingFont | undefined,
): DrawingFont | undefined {
  useFont(font);
  engine.font?.(font);
  return font;
}

/** The font in use, or undefined for Helvetica. */
export const fontNow = (): DrawingFont | undefined => now;

/** What a drawing laid out from `source` in `font` is kept by, so one in another font is never shown for it. */
export const keptAs = (source: string, font: DrawingFont | undefined): string =>
  font ? `${JSON.stringify(font)}\n${source}` : source;
