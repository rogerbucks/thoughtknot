// The theme's own font for drawings (editor spec §25, drawing_follows_theme_font). It is the font of Obsidian's
// interface, which a theme or the person's Appearance settings choose. Each letter is measured on the page, so the
// boxes are sized for it. When the theme, the font or its file changes, the drawings are drawn again.
import { FONT_LETTERS, type DrawingFont } from '@thoughtknot/core';
import type ThoughtKnotPlugin from './main';

/** The size letters are measured at, in pixels: about a name's, as a font may be wider when small. */
const AT = 16;

/** The letters given a width, from space to tilde. */
const LETTERS = Array.from({ length: FONT_LETTERS }, (_, i) => String.fromCharCode(32 + i));

let kept: { family: string; font: DrawingFont | undefined } | null = null;

/** The interface font of the window in use, measured, or undefined where it cannot be: Helvetica is then used. */
export function drawingFont(): DrawingFont | undefined {
  if (typeof activeWindow === 'undefined') return undefined; // a pane kept past its window
  const family = activeWindow.getComputedStyle?.(activeDocument.body).fontFamily;
  if (!family) return undefined;
  if (kept?.family !== family) kept = { family, font: measured(family) };
  return kept.font;
}

function measured(family: string): DrawingFont | undefined {
  const pen = activeDocument.createElement('canvas')?.getContext?.('2d');
  if (!pen) return undefined;
  pen.textRendering = 'geometricPrecision'; // no rounding to whole pixels
  const widths = (weight: string) => {
    pen.font = `${weight} ${AT}px ${family}`;
    return LETTERS.map((c) => Math.round((pen.measureText(c).width / AT) * 1e6));
  };
  return { family, plain: widths('400'), bold: widths('700') };
}

/** Draws every card again when the font they are drawn in is another, or its file has now loaded. */
export function watchDrawingFont(plugin: ThoughtKnotPlugin): void {
  const again = () => {
    const was = JSON.stringify(kept?.font);
    if (!kept) return; // nothing is drawn yet
    kept = null;
    if (JSON.stringify(drawingFont()) !== was) plugin.profiles.redraw();
  };
  plugin.registerEvent(plugin.app.workspace.on('css-change', again));
  const fonts = activeDocument.fonts as FontFaceSet | undefined;
  fonts?.addEventListener('loadingdone', again);
  plugin.register(() => fonts?.removeEventListener('loadingdone', again));
}
