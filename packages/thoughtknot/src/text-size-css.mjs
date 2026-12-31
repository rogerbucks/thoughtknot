// Lets the user's text size (#3475) and corners (#3595) reach every screen. Style files keep plain px sizes, and each one
// is multiplied by the choice in Settings (set in web/ui-access.js) as the file is sent. So no style file has to be
// written another way. The base look is in web/mission-theme.css.
const SCALE = 'var(--tk-text-scale, 1)';
const CORNER = 'var(--tk-corner, 1)';
const PILL = 'var(--tk-pill, 999px)';
const COMMENT_OR_DECLARATION = /\/\*[\s\S]*?\*\/|(?<![\w-])(font-size|font)(\s*:\s*)([^;{}]+)/g;
const COMMENT_OR_CORNER = /\/\*[\s\S]*?\*\/|(?<![\w-])(border-(?:[a-z]+-){0,2}radius\s*:\s*)([^;{}]+)/g;
const FIXED = /\d*\.?\d+px\b|var\(--mm-(?:font|small)-size\b/;

/** One size, multiplied. It never gets smaller than 11px, or than it was if that is less. */
function scaled(size) {
  const px = /^(\d*\.?\d+)px$/.exec(size);
  const own = px ? `${Math.min(16, Number(px[1]))}px` : size;
  return `max(min(${own}, var(--tk-text-least, 11px)), calc(${size} * ${SCALE}))`;
}

/** Style text with each fixed text size multiplied by the user's own. Sizes in em, % or inherit follow by themselves. */
export function scaleTextSizes(css) {
  return String(css || '').replace(COMMENT_OR_DECLARATION, (whole, name, colon, raw) => {
    if (!name || !FIXED.test(raw) || raw.includes('--tk-text-scale')) return whole;
    // Only the first px size in `font: 600 12px/1.4 Arbux` is the text size.
    if (name === 'font') return `font${colon}${raw.replace(/\d*\.?\d+px\b/, scaled)}`;
    const [, value, important] = /^([\s\S]*?)(\s*(?:!important\s*)?)$/.exec(raw);
    return `font-size${colon}${scaled(value)}${important}`;
  });
}

/** Style text whose corners follow the user's choice. A pill (999px) has its own size, and a circle (50%) stays one. */
export function scaleCorners(css) {
  return String(css || '').replace(COMMENT_OR_CORNER, (whole, name, value) => {
    if (!name || value.includes('--tk-')) return whole;
    return (
      name + value.replace(/\d*\.?\d+px\b/g, (size) => (parseFloat(size) >= 999 ? PILL : `calc(${size} * ${CORNER})`))
    );
  });
}

/** Everything the user can change about the look, in one go. Both apps send their styles through this. */
export const applyLook = (css) => scaleCorners(scaleTextSizes(css));
