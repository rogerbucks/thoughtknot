// Builds src/fonts/, the fonts the app's own screens use: Latin subsets of the pinned files in ui-fonts.json, one
// static file per weight. build.mjs puts them into the page, so it never loads a font from elsewhere.
//
// Usage: node ui-font-pack.mjs    downloads each pinned font once into a cache, checks its SHA-256 and writes
//                                 src/fonts/<id>-<weight>.ttf. Run it again after a pin changes, then commit.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harfbuzz } from './pdf-pack.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PINS = JSON.parse(readFileSync(join(HERE, 'ui-fonts.json'), 'utf8'));
const CACHE = process.env.PDF_FONT_CACHE || join(homedir(), '.cache', 'thoughtknot-pdf-fonts');

/** The characters kept: Latin with its common extensions, dashes, quotes, the euro, arrows and the minus sign. */
export function uiText() {
  const ranges = [
    [0x20, 0x7e],
    [0xa0, 0x17f],
    [0x2010, 0x2027],
    [0x2030, 0x203a],
    [0x20ac, 0x20ac],
    [0x2122, 0x2122],
    [0x2190, 0x2193],
    [0x2212, 0x2212],
  ];
  return ranges.map(([a, b]) => String.fromCodePoint(...Array.from({ length: b - a + 1 }, (_, i) => a + i))).join('');
}

async function source(font) {
  const file = join(CACHE, `${font.sha256}.ttf`);
  if (!existsSync(file)) {
    mkdirSync(CACHE, { recursive: true });
    const url = `${PINS.source}/${PINS.commit}/${font.path.split('/').map(encodeURIComponent).join('/')}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const bytes = readFileSync(file);
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (sum !== font.sha256) throw new Error(`${font.path}: checksum ${sum} is not the pinned one`);
  return bytes;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const hb = await harfbuzz();
  mkdirSync(join(HERE, 'src', 'fonts'), { recursive: true });
  for (const font of PINS.fonts) {
    const bytes = await source(font);
    for (const w of font.weights) {
      const out = hb.subset(bytes, { weight: w, text: uiText() });
      writeFileSync(join(HERE, 'src', 'fonts', `${font.id}-${w}.ttf`), out);
      console.log(`${font.id}-${w}.ttf: ${out.length} bytes`);
    }
  }
}
