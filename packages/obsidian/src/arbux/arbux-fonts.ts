// The Arbux fonts for Arbux type (editor spec §44, arbux_type), carried inside main.js. A community plug-in ships only
// main.js, manifest.json and styles.css. So a font file beside them would never reach the person. These are subsets
// of Arbux Sans, its italic and Arbux Mono to the characters ThoughtKnot draws (SIL Open Font License 1.1, from
// rogerbucks/arbux-font). Each window gets them only once Arbux type is on, so nothing is decoded until then.
import { ARBUX_MONO, ARBUX_SANS } from '@thoughtknot/core';
import { arbuxFonts } from 'thoughtknot:arbux-fonts';

/** Adds the fonts to each page marked while Arbux type is on, for WindowMarks. */
export const arbuxFontsFor =
  (settings: () => { arbuxType: string }) =>
  (doc: Document): void => {
    if (settings().arbuxType === 'on') addArbuxFonts(doc);
  };

/** The pages that already have the fonts. */
const added = new WeakSet<Document>();

/** Adds the Arbux fonts to a window's page, once. Each is variable: weights 200 to 800, optical sizes 5 to 72. */
export function addArbuxFonts(doc: Document): void {
  if (added.has(doc) || typeof FontFace === 'undefined') return;
  added.add(doc);
  const fonts = arbuxFonts();
  const faces: [string, Uint8Array, FontFaceDescriptors][] = [
    [ARBUX_SANS, fonts.sans, { style: 'normal', weight: '200 800' }],
    [ARBUX_SANS, fonts.sansItalic, { style: 'italic', weight: '200 800' }],
    [ARBUX_MONO, fonts.mono, { style: 'normal', weight: '200 800' }],
  ];
  for (const [family, data, how] of faces) {
    const face = new FontFace(family, data as Uint8Array<ArrayBuffer>, { ...how, display: 'swap' });
    doc.fonts.add(face);
    void face.load().catch(() => doc.fonts.delete(face)); // a font that will not load leaves Obsidian's own in place
  }
}
