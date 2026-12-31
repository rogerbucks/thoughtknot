// Lets the user's text size reach every screen (#3475). Style files keep plain px sizes, and each one is multiplied by
// --tk-text-scale (set in web/ui-access.js) as the file is sent. So no style file has to be written another way.
const SCALE = 'var(--tk-text-scale, 1)';
const COMMENT_OR_DECLARATION = /\/\*[\s\S]*?\*\/|(?<![\w-])(font-size|font)(\s*:\s*)([^;{}]+)/g;
const FIXED = /\d*\.?\d+px\b|var\(--mm-(?:font|small)-size\b/;

function scaleShorthand(value) {
  // Only the first px size in `font: 600 12px/1.4 Arbux` is the text size.
  return value.replace(/\d*\.?\d+px\b/, (size) => `calc(${size} * ${SCALE})`);
}

/** Style text with each fixed text size multiplied by the user's own. Sizes in em, % or inherit follow by themselves. */
export function scaleTextSizes(css) {
  return String(css || '').replace(COMMENT_OR_DECLARATION, (whole, name, colon, raw) => {
    if (!name || !FIXED.test(raw) || raw.includes('--tk-text-scale')) return whole;
    if (name === 'font') return `font${colon}${scaleShorthand(raw)}`;
    const [, value, important] = /^([\s\S]*?)(\s*(?:!important\s*)?)$/.exec(raw);
    return `font-size${colon}calc(${value} * ${SCALE})${important}`;
  });
}
