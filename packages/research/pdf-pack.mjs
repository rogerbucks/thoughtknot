// Builds app/pdf/, the files the accessible PDF export loads beside the page (spec/33): Noto fonts as static
// regular and bold instances with the characters each covers, HarfBuzz (shaping and subsetting) and bidi-js.
// Nothing is loaded from elsewhere when the app runs. A primary font named in pdf-fonts.json goes first.
//
// Usage:
//   node pdf-pack.mjs                writes app/pdf/, downloading the pinned fonts once into a cache.
//                                    It writes nothing unless every file matches pdf-pack-sums.json.
//   node pdf-pack.mjs --update-sums  writes app/pdf/ and records its sums, after a pin changes.
//   node pdf-pack.mjs --fixture      writes tests/fixtures/pdf-pack.json, small fonts for the scenario.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const MODULES = join(ROOT, 'node_modules');
const PINS = JSON.parse(readFileSync(join(HERE, 'pdf-fonts.json'), 'utf8'));
const CACHE = process.env.PDF_FONT_CACHE || join(homedir(), '.cache', 'thoughtknot-pdf-fonts');

const tag = (s) => [...s].reduce((n, c) => (n << 8) | c.charCodeAt(0), 0) >>> 0;

/** HarfBuzz from its wasm files, called through the C API with plain memory. */
export async function harfbuzz() {
  let mem;
  const grow = (size) => {
    const need = Math.ceil((size - mem.buffer.byteLength) / 65536);
    try {
      if (need > 0) mem.grow(need);
      return 1;
    } catch {
      return 0;
    }
  };
  const env = {
    _emscripten_runtime_keepalive_clear() {},
    _abort_js() {
      throw new Error('HarfBuzz stopped');
    },
    _setitimer_js() {
      return 0;
    },
    emscripten_resize_heap: (s) => grow(s),
  };
  const shape = (
    await WebAssembly.instantiate(readFileSync(join(MODULES, 'harfbuzzjs/dist/harfbuzz.wasm')), {
      env,
      wasi_snapshot_preview1: {
        proc_exit() {},
      },
    })
  ).instance.exports;
  mem = shape.memory;
  shape.__wasm_call_ctors();
  const sub = (await WebAssembly.instantiate(readFileSync(join(MODULES, 'harfbuzzjs/dist/harfbuzz-subset.wasm')), {}))
    .instance.exports;
  sub._initialize();
  const put = (x, bytes) => {
    const p = x.malloc(bytes.length);
    new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes);
    return p;
  };
  const face = (x, bytes) => {
    const p = put(x, bytes);
    const blob = x.hb_blob_create(p, bytes.length, 0, 0, 0);
    const f = x.hb_face_create(blob, 0);
    x.hb_blob_destroy(blob);
    x.free(p);
    return f;
  };
  return {
    /** the code points a font maps, as [first, last] ranges */
    ranges(bytes) {
      const f = face(shape, bytes),
        set = shape.hb_set_create();
      shape.hb_face_collect_unicodes(f, set);
      const n = shape.hb_set_get_population(set),
        out = shape.malloc(n * 4);
      shape.hb_set_next_many(set, 0xffffffff, out, n);
      const cps = [...new Uint32Array(shape.memory.buffer, out, n)];
      shape.free(out);
      shape.hb_set_destroy(set);
      shape.hb_face_destroy(f);
      const r = [];
      for (const c of cps) {
        const last = r[r.length - 1];
        if (last && last[1] === c - 1) last[1] = c;
        else r.push([c, c]);
      }
      return r;
    },
    /** a subset: everything, or only `text`, with variable axes pinned (`wght` and the rest at their defaults) */
    subset(bytes, { weight, text } = {}) {
      const f = face(sub, bytes),
        input = sub.hb_subset_input_create_or_fail();
      if (text) {
        const u = sub.hb_subset_input_unicode_set(input);
        for (const ch of text) sub.hb_set_add(u, ch.codePointAt(0));
      } else sub.hb_subset_input_keep_everything(input);
      sub.hb_subset_input_set_flags(input, sub.hb_subset_input_get_flags(input) | 0x1); // no hinting
      sub.hb_subset_input_pin_all_axes_to_default(input, f);
      if (weight) sub.hb_subset_input_pin_axis_location(input, f, tag('wght'), weight);
      const out = sub.hb_subset_or_fail(f, input);
      if (!out) throw new Error('subset failed');
      const blob = sub.hb_face_reference_blob(out),
        lenP = sub.malloc(4),
        data = sub.hb_blob_get_data(blob, lenP),
        len = new Uint32Array(sub.memory.buffer, lenP, 1)[0],
        bytesOut = new Uint8Array(sub.memory.buffer, data, len).slice();
      sub.free(lenP);
      sub.hb_blob_destroy(blob);
      sub.hb_face_destroy(out);
      sub.hb_subset_input_destroy(input);
      sub.hb_face_destroy(f);
      return bytesOut;
    },
  };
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

/** The scenario's own small fonts: these characters only, from the same pinned files. */
const FIXTURE_TEXT = {
  latin: String.fromCharCode(...Array.from({ length: 95 }, (_, i) => 32 + i)) + '·•—–“”‘’…ÜÏÖÉüïöé', // printable ASCII and more
  arabic: 'مرحبا بالعالم ١٢٣',
  hebrew: 'שלום עולם',
  devanagari: 'नमस्ते दुनिया',
  thai: 'สวัสดีชาวโลก',
  cjk: '日本中文研究报告',
  symbols: '→←↑↓✓✗',
};

/**
 * The primary font, when pdf-fonts.json names one: {name, licence, files: {"400": {path, sha256}, "700": …}}, each
 * path inside this package. It goes first, so it draws every character it has; the Noto fonts draw the rest.
 */
function primaryFont() {
  const P = PINS.primary;
  if (!P) return null;
  if (!P.name || !P.files?.['400']) throw new Error('pdf-fonts.json primary needs a name and a 400 file');
  const files = {};
  for (const [w, f] of Object.entries(P.files)) {
    const bytes = readFileSync(join(HERE, f.path));
    const sum = createHash('sha256').update(bytes).digest('hex');
    if (sum !== f.sha256) throw new Error(`${f.path}: sha256 ${sum} is not the one pinned`);
    files[w] = bytes;
  }
  return { name: P.name, files };
}

const SUMS = join(HERE, 'pdf-pack-sums.json');
const SUMS_ABOUT =
  'The SHA-256 of every file pdf-pack.mjs writes to app/pdf/, except NOTICES.md (a copy of THIRD_PARTY_NOTICES.md). ' +
  'The pack is rebuilt from pinned sources, so a publisher can rebuild it and match these. Run with --update-sums after changing a pin.';

/** The SHA-256 of each file, by name, in name order. */
export function packSums(files) {
  return Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((k) => [k, createHash('sha256').update(files[k]).digest('hex')]),
  );
}

/** Each file whose sum differs from the one recorded, is missing, or is not recorded. */
export function sumProblems(got, want) {
  const names = [...new Set([...Object.keys(got), ...Object.keys(want)])].sort();
  return names
    .filter((n) => got[n] !== want[n])
    .map((n) => (!got[n] ? `${n}: not built` : !want[n] ? `${n}: not recorded` : `${n}: sha256 differs`));
}

async function main(argv) {
  const hb = await harfbuzz();
  const fixture = argv.includes('--fixture');
  const fonts = PINS.fonts.filter((f) => !fixture || FIXTURE_TEXT[f.id]);
  const manifest = { commit: PINS.commit, fonts: [] },
    files = {};
  for (const font of fonts) {
    const bytes = await source(font);
    const weights = font.bold ? [400, 700] : [400];
    const entry = { id: font.id, files: {} };
    for (const w of weights) {
      const out = hb.subset(bytes, { weight: w, text: fixture ? FIXTURE_TEXT[font.id] : undefined });
      const name = `fonts/${font.id}-${w}.ttf`;
      files[name] = out;
      entry.files[w] = name;
      if (w === 400) entry.ranges = hb.ranges(out);
    }
    manifest.fonts.push(entry);
    console.log(`${font.id}: ${weights.map((w) => `${w} ${files[entry.files[w]].length} bytes`).join(', ')}`);
  }
  const primary = fixture ? null : primaryFont();
  if (primary) {
    const entry = { id: 'primary', name: primary.name, files: {} };
    for (const [w, bytes] of Object.entries(primary.files)) {
      const name = `fonts/primary-${w}.ttf`;
      files[name] = hb.subset(bytes, { weight: Number(w) });
      entry.files[w] = name;
      if (w === '400') entry.ranges = hb.ranges(files[name]);
    }
    manifest.fonts.unshift(entry);
    manifest.primary = primary.name;
    console.log(`primary ${primary.name}: ${Object.keys(entry.files).join(', ')}`);
  }
  if (fixture) {
    const out = {
      manifest,
      files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString('base64')])),
    };
    writeFileSync(join(HERE, 'tests', 'fixtures', 'pdf-pack.json'), JSON.stringify(out) + '\n');
    return;
  }
  files['fonts.json'] = Buffer.from(JSON.stringify(manifest) + '\n');
  for (const f of ['harfbuzz.wasm', 'harfbuzz-subset.wasm'])
    files[f] = readFileSync(join(MODULES, 'harfbuzzjs', 'dist', f));
  files['bidi.min.js'] = readFileSync(join(MODULES, 'bidi-js', 'dist', 'bidi.min.js'));
  const sums = packSums(files);
  if (argv.includes('--update-sums'))
    writeFileSync(SUMS, JSON.stringify({ about: SUMS_ABOUT, files: sums }, null, 2) + '\n');
  else {
    const wrong = sumProblems(sums, JSON.parse(readFileSync(SUMS, 'utf8')).files);
    if (wrong.length)
      throw new Error(`app/pdf/ differs from pdf-pack-sums.json, so nothing was written:\n${wrong.join('\n')}`);
  }
  const dir = join(HERE, 'app', 'pdf');
  mkdirSync(join(dir, 'fonts'), { recursive: true });
  for (const [name, b] of Object.entries(files)) writeFileSync(join(dir, name), b);
  copyFileSync(join(ROOT, 'THIRD_PARTY_NOTICES.md'), join(dir, 'NOTICES.md'));
  console.log(`app/pdf/: ${Object.keys(files).length} files, each matching pdf-pack-sums.json`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
