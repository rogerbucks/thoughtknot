// Text size, corners and Accessibility view (#3475, #3595). The rules are in docs/design/ui-standard.md.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { renderExpander } from '../web/container-render-views.js';
import { watchBar } from '../web/note-screen-item.js';
import { icon } from '../web/note-screen-menus.js';
import { draw, splitSign } from '../web/plain-signs.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { serveStaticOrStudio } from '../src/server-static.mjs';
import { scaleCorners, scaleTextSizes } from '../src/text-size-css.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const read = (name) => fs.readFileSync(path.join(WEB, name), 'utf8');
const sized = (size, own = size) =>
  `max(min(${own}, var(--tk-text-least, 11px)), calc(${size} * var(--tk-text-scale, 1)))`;
const corner = (size) => `calc(${size} * var(--tk-corner, 1))`;

function serve(pathname) {
  let body = '';
  const res = { writeHead() {}, end: (b) => (body = String(b)) };
  assert.equal(serveStaticOrStudio('GET', pathname, res), true);
  return body;
}

test('a fixed text size is multiplied by the chosen one, and nothing else changes', () => {
  assert.equal(scaleTextSizes('a{font-size: 12px;}'), `a{font-size: ${sized('12px')};}`);
  assert.equal(scaleTextSizes('a{font-size: 12px !important}'), `a{font-size: ${sized('12px')} !important}`);
  assert.equal(scaleTextSizes('a{font: 600 12px/18px X}'), `a{font: 600 ${sized('12px')}/18px X}`);
  assert.equal(scaleTextSizes('a{font-size: 34px}'), `a{font-size: ${sized('34px', '16px')}}`);
  assert.equal(scaleTextSizes('a{font-size: var(--mm-small-size)}'), `a{font-size: ${sized('var(--mm-small-size)')}}`);
  for (const same of [
    'a{font-size: 0.9em}',
    'a{font: inherit}',
    'a{font-family: X; width: 12px}',
    'a{--mm-font-size: 13px}',
    '/* font-size: 12px; */',
  ]) {
    assert.equal(scaleTextSizes(same), same);
  }
  const once = scaleTextSizes('a{font-size: 12px}');
  assert.equal(scaleTextSizes(once), once);
});

test('a fixed corner follows the choice, a pill has its own size, and a circle stays one', () => {
  assert.equal(scaleCorners('a{border-radius: 10px;}'), `a{border-radius: ${corner('10px')};}`);
  assert.equal(
    scaleCorners('a{border-radius: 18px 18px 0 0}'),
    `a{border-radius: ${corner('18px')} ${corner('18px')} 0 0}`,
  );
  assert.equal(scaleCorners('a{border-start-end-radius: 6px}'), `a{border-start-end-radius: ${corner('6px')}}`);
  assert.equal(scaleCorners('a{border-radius: 999px}'), 'a{border-radius: var(--tk-pill, 999px)}');
  for (const same of ['a{border-radius: 50%}', 'a{border-radius: 0}', 'a{--x-radius: 4px}', '/* border-radius: 4px */'])
    assert.equal(scaleCorners(same), same);
  const once = scaleCorners('a{border-radius: 10px}');
  assert.equal(scaleCorners(once), once);
});

test('both apps send every style with text sizes and corners that the user can change', () => {
  const fixed = /(?<![\w-])(?:font-size|border-(?:[a-z]+-){0,2}radius)\s*:\s*[\d.]+px/;
  const styles = /<style>([\s\S]*?)<\/style>/.exec(buildMcpAppHtml())[1].replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(styles, fixed);
  assert.match(styles, /html\[data-tk-access\]/);
  const linked = [...read('index.html').matchAll(/href="(\/[\w-]+\.css)"/g)].map((m) => m[1]);
  assert.ok(linked.includes('/ui-access.css'));
  for (const file of linked) assert.doesNotMatch(serve(file).replace(/\/\*[\s\S]*?\*\//g, ''), fixed, file);
});

/** Runs web/ui-access.js on a page that is only what it touches. */
function load(saved, { browserText = 16 } = {}) {
  const attrs = new Set();
  const style = new Map();
  const buttons = [];
  const documentElement = {
    style: { setProperty: (k, v) => style.set(k, v) },
    setAttribute: (k) => attrs.add(k),
    removeAttribute: (k) => attrs.delete(k),
    appendChild() {},
  };
  const document = {
    documentElement,
    readyState: 'loading',
    hidden: false,
    addEventListener() {},
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    querySelectorAll: (q) => (q === '[data-tk-words]' ? buttons.filter((b) => b.words) : buttons),
  };
  const window = {
    ...PAGE_WORDS,
    localStorage: { getItem: () => JSON.stringify(saved) },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ fontSize: `${browserText}px` }),
  };
  class MutationObserver {
    observe() {}
    disconnect() {}
  }
  vm.runInNewContext(read('ui-access.js'), { window, document, MutationObserver, setTimeout() {} });
  const button = (name, text, picture = false) => {
    const b = {
      words: '',
      textContent: text,
      getAttribute: (k) => (k === 'aria-label' ? name : k === 'data-tk-words' ? b.words : null),
      setAttribute: (_k, v) => (b.words = v),
      hasAttribute: () => Boolean(b.words),
      removeAttribute: () => (b.words = ''),
      closest: () => null,
      querySelector: () => (picture ? {} : null),
    };
    buttons.push(b);
    return b;
  };
  const corners = () => [style.get('--tk-corner'), style.get('--tk-button-corner'), style.get('--tk-pill')].join(' ');
  return {
    attrs,
    corners,
    scale: () => Number(style.get('--tk-text-scale')),
    apply: window.__TK_ACCESS__.apply,
    button,
  };
}

test('a new user gets the base look: small words, slightly rounded corners, and the view is off', () => {
  const page = load({});
  assert.equal(page.scale(), 0.9);
  assert.equal(page.corners(), '0.6 1 6px');
  // The style file says the same, for the moment before the script runs.
  const css = read('mission-theme.css');
  assert.match(css, /--tk-text-scale: 0\.9;\s+--tk-corner: 0\.6;\s+--tk-button-corner: 1;\s+--tk-pill: 6px;/);
  assert.match(css, /:where\(button, select, \[role='button'\]\) \{\s+--tk-corner: var\(--tk-button-corner\);/);
  assert.deepEqual([...page.attrs], []);
});

test('text takes the chosen size or the size set in the browser, whichever is bigger, up to 200%', () => {
  assert.equal(load({ textSize: 1.5 }).scale(), 1.5);
  assert.equal(load({ textSize: 1 }).scale(), 1);
  assert.equal(load({ textSize: 0.8 }).scale(), 0.8);
  assert.equal(load({}, { browserText: 20 }).scale(), 1.25);
  assert.equal(load({ textSize: 1.5 }, { browserText: 20 }).scale(), 1.5);
  assert.equal(load({ textSize: 2 }, { browserText: 40 }).scale(), 2);
  assert.equal(load({ textSize: 'big' }, { browserText: 9 }).scale(), 0.9);
  // Accessibility view starts at full size, and a size that was picked still wins.
  assert.equal(load({ access: true }).scale(), 1);
  assert.equal(load({ access: true, textSize: 0.9 }).scale(), 0.9);
});

test('corners can be square, slightly rounded or round', () => {
  assert.equal(load({ corners: 'square' }).corners(), '0.2 0.2 2px');
  assert.equal(load({ corners: 'round' }).corners(), '1 1.3 999px');
  assert.equal(load({ corners: 'toString' }).corners(), '0.6 1 6px');
});

test('the base look has Arbux, emoji in the menus and plain icons elsewhere, and both can be changed', () => {
  const marks = (saved) => [...load(saved).attrs].sort();
  assert.deepEqual(marks({}), []);
  assert.deepEqual(marks({ letters: 'arbux' }), []);
  assert.deepEqual(marks({ letters: 'system', signs: 'colour' }), ['data-tk-colour-signs', 'data-tk-device-letters']);
  assert.deepEqual(marks({ letters: 'other', signs: 'other' }), []);
  const css = read('mission-theme.css');
  assert.match(css.split('html[data-tk-device-letters]')[0], /--font: 'ArbuxSans', .+\n\s+--mono: 'ArbuxMono', /);
  assert.match(css, /html\[data-tk-device-letters\] \{\s+--font: var\(--font-sans, system-ui/);
  assert.deepEqual(marks({ signs: 'plain' }), ['data-tk-plain-signs']);
  assert.match(
    css,
    /:is\(html\[data-tk-colour-signs\], html:not\(\[data-tk-plain-signs\]\) \[data-tk-menu\]\) \.tk-sign-line \{\s+display: none/,
  );
});

test('both browser pages load Arbux from the app itself, and may load a font from nowhere else', () => {
  for (const at of ['/app', '/']) {
    let rule = '';
    let html = '';
    const res = {
      writeHead: (_code, h) => (rule = h['content-security-policy']),
      end: (body) => (html = String(body)),
    };
    serveStaticOrStudio('GET', at, res);
    const fonts = /font-src ([^;]+)/.exec(rule)?.[1] ?? /default-src ([^;]+)/.exec(rule)[1];
    assert.equal(fonts, "'self'");
    assert.match(html, /url\('\/fonts\/ArbuxSans-Variable\.woff2'\)|href="\/?fonts\.css"/);
    assert.doesNotMatch(html, /data:font/);
  }
  for (const [, file] of read('fonts.css').matchAll(/url\('\/([^']+)'\)/g))
    assert.ok(fs.existsSync(path.join(WEB, file)), file);
});

test('a sign at the start of a label is found, and other words are left alone', () => {
  const parts = splitSign('⚠️ Gaps (3)');
  assert.deepEqual([parts.before, parts.sign, parts.rest], ['', '⚠️', ' Gaps (3)']);
  assert.equal(splitSign('+ ⚡ Action').before, '+ ');
  assert.equal(splitSign('🔍').rest, '');
  for (const text of ['Gaps ⚠ here', 'Dashboard', '✓ Enable', '✕ Close', '👩‍🔬 Ann', '', null])
    assert.equal(splitSign(text), null, text);
});

/** Puts words in an element as a text node, runs the icons over them, and gives back all that is in it. */
function drawIn(el, doc, data) {
  const words = {
    data,
    ownerDocument: doc,
    parentElement: el,
    parentNode: el,
    before: (...n) => n.forEach((x) => el.insertBefore(x, words)),
  };
  el.children = [words];
  draw(words);
  const text = (n) => n.data ?? (n.children.length ? n.children.map(text).join('') : n.textContent);
  return { icon: el.children.find((n) => n.className === 'tk-sign'), text: text(el) };
}

test('the round buttons have the same drawing as in Notes, never an emoji, whatever Icons is set to', () => {
  const doc = makeFakeDoc();
  doc.createTextNode = (data) => ({ data });
  for (const [cls, sign, name] of [
    ['fab-circle-btn', '✏️', 'pen'],
    ['fab-circle-btn', '➕', 'add'],
    ['fab-circle-btn', '❓', 'help'],
    ['filter-trigger-btn', '🔍', 'search'],
  ]) {
    const button = doc.createElement('button');
    button.className = cls;
    const drawn = drawIn(button, doc, sign);
    assert.equal(drawn.icon, undefined, 'no emoji that a setting could bring back');
    const svg = button.children.find((n) => n.getAttribute?.('class') === 'tk-i');
    assert.equal(svg.firstChild.getAttribute('d'), icon(doc, name).firstChild.getAttribute('d'));
  }
});

test('a button gets a plain icon and keeps its text', () => {
  const doc = makeFakeDoc();
  doc.createTextNode = (data) => ({ data });
  const button = drawIn(doc.createElement('button'), doc, '+ ⚡ Action');
  assert.equal(button.text, '+ ⚡ Action');
  assert.ok(button.icon.children[1].firstChild.getAttribute('d'));
  assert.equal(drawIn(doc.createElement('p'), doc, '🔥 Hot').icon, undefined);
});

test('a heading and a link that a user wrote in a note keep their emoji', () => {
  const doc = makeFakeDoc();
  doc.createTextNode = (data) => Object.assign(doc.createElement('#text'), { data });
  const window = { ...PAGE_WORDS };
  vm.runInNewContext(read('mm-markdown.js'), { window, document: doc, globalThis: { window, document: doc }, URL });
  for (const compact of [false, true]) {
    const note = window.__TK_MARKDOWN__.renderMarkdown('## 🔥 Urgent\n\n[🔥 Hot](https://example.com)', {
      doc,
      compact,
    });
    for (const tag of ['h4', 'a']) {
      const own = note.querySelector(tag);
      assert.ok(own, tag);
      assert.equal(drawIn(own, doc, '🔥 Urgent').icon, undefined, tag);
    }
  }
});

test('every emoji before the words of a screen has a plain icon', () => {
  const lead = /(['"`>])((?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F))\uFE0F? \p{L}/gu;
  const missing = new Set();
  for (const file of fs.readdirSync(WEB).filter((f) => /\.(js|html)$/.test(f) && f !== 'plain-signs.js'))
    for (const [, , sign] of read(file).matchAll(lead)) if (!splitSign(`${sign} Word`)) missing.add(`${file} ${sign}`);
  assert.deepEqual([...missing], []);
});

/** The buttons in the menus of a page, each with its id and its words. */
function menuItems(file) {
  const html = read(file).replace(/\{\{\w+\}\}/g, '');
  const found = new Map();
  for (const [, tag, rest] of html.matchAll(/<(div|nav)([^>]*data-tk-menu[\s\S]*?)\n {6,8}<\/\1>/g))
    for (const [, id, words] of rest.matchAll(/<(?:button|a)\s[^>]*?id="([\w-]+)"[^>]*>\s*([^<]*)/g))
      found.set(id, { tag, words: words.trim() });
  return found;
}

test('each item in the menus has its own emoji and words, and one screen has the same emoji on both pages', () => {
  const pages = ['index.html', 'mcp-shell.html'].map(menuItems);
  // The arrows belong to the button before them, and have a name of their own instead of words (#3938).
  const wordless = ['zoomOutBtn', 'zoomResetBtn', 'zoomInBtn', 'btnSavePreset', 'btn-undo-list', 'btn-redo-list'];
  for (const [i, items] of pages.entries()) {
    assert.ok(items.size > 15, `${items.size} on page ${i}`);
    const seen = new Map();
    for (const [id, { words }] of items) {
      if (wordless.includes(id)) continue;
      const parts = splitSign(words);
      assert.ok(parts && /\p{L}{2}/u.test(parts.rest), `${id}: ${words}`);
      // Without the mark after it, a sign that is also a letter shows with no colour.
      assert.match(parts.sign, /^\p{Emoji_Presentation}$|\uFE0F$/u, id);
      assert.equal(seen.get(parts.sign), undefined, `${id} and ${seen.get(parts.sign)} look the same`);
      seen.set(parts.sign, id);
    }
  }
  const [main, app] = pages;
  for (const [one, other] of [
    ['btn-view-research', 'lensResearch'],
    ['btn-view-publisher', 'lensPublisher'],
    ['btn-view-review', 'btnReview'],
    ['btn-settings', 'themeMenuBtn'],
    ['btn-print-pdf', 'btnPrint'],
    ['btn-auth', 'hostAuthBtn'],
    ['btnHelp', 'btnHelp'],
  ])
    assert.equal(splitSign(main.get(one).words).sign, splitSign(app.get(other).words).sign, one);
});

test('no script sets a corner that the user cannot change', () => {
  for (const file of fs.readdirSync(WEB).filter((f) => f.endsWith('.js')))
    assert.doesNotMatch(read(file), /border-radius:\s*[\d.]+px|borderRadius\s*=\s*['"`][\d.]+px/, file);
});

test('the view puts words beside pictures only, and takes them away again', () => {
  const page = load({});
  const zoom = page.button('Zoom in (⌘+)', '+');
  const icon = page.button('Search', '', true);
  const worded = page.button('Close Settings', '✕ Close');
  const handle = page.button('Size of Tulips', '');
  page.apply({ access: true });
  assert.ok(page.attrs.has('data-tk-access'));
  assert.deepEqual(
    [zoom, icon, worded, handle].map((b) => b.words),
    ['Zoom in', 'Search', '', ''],
  );
  page.apply({ access: false });
  assert.equal(page.attrs.has('data-tk-access'), false);
  assert.deepEqual([zoom.words, icon.words], ['', '']);
});

test('the button that folds a note gets no words, because the name of the note is beside it', () => {
  const button = renderExpander(makeFakeDoc(), { node: { id: 'beds', title: 'Garden beds' }, isShut: false });
  assert.equal(button.dataset.tkNoWords, '');
  assert.match(read('ui-access.js'), /closest\('svg, \[data-tk-no-words\]'\)/);
});

const light = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const colours = (css) =>
  Object.fromEntries([...css.matchAll(/--tk-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));

test('in the view, every theme has 7:1 for words and 4.5:1 for edges', () => {
  const css = read('mission-theme.css');
  const strong = colours(read('ui-access.css'));
  const usual = colours(/:root \{[\s\S]*?\n\}/.exec(css)[0]);
  const themes = [...css.matchAll(/html\[data-(light|dark)-theme='([\w-]+)'\] \{([\s\S]*?)\n\}/g)];
  assert.ok(themes.length >= 4);
  for (const [side, name, own] of [
    ['light', 'blue-white', ''],
    ['dark', 'midnight-slate', ''],
    ...themes.map(([, side, name, body]) => [side, name, body]),
  ]) {
    const all = { ...usual, ...colours(own), ...strong };
    for (const back of ['base', 'card', 'well']) {
      for (const word of ['ink', 'muted', 'brand', 'sys', 'ok', 'warn', 'risk']) {
        const got = contrast(all[`${word}-${side}`], all[`${back}-${side}`]);
        assert.ok(got >= 7, `${name}: ${word} on ${back} is ${got.toFixed(1)}:1`);
      }
      const edge = contrast(all[`border-${side}`], all[`${back}-${side}`]);
      assert.ok(edge >= 4.5, `${name}: edge on ${back} is ${edge.toFixed(1)}:1`);
    }
    assert.ok(contrast(all[`on-brand-${side}`], all[`brand-${side}`]) >= 7, `${name}: words on the main button`);
  }
});

test('in every theme, tabs, the open screen and the hint in an empty box can be read', () => {
  const tabs = /\.tk-tab-btn \{[\s\S]*?\.tk-tab-badge \{[\s\S]*?\n\}/.exec(read('stage2.css'))[0];
  const screen = /\.tool\.active \{[\s\S]*?\n\}/.exec(read('styles.css'))[0];
  const pairs = [
    ...(tabs + screen).matchAll(/background: var\(--tk-([\w-]+)\);[^}]*?\n {2}color: var\(--tk-([\w-]+)\);/g),
  ];
  assert.equal(pairs.length, 4, 'a tab, the open one, how many were found, and the open screen');
  assert.match(read('ui-access.css'), /\n::placeholder \{\s*color: var\(--tk-muted\);\s*opacity: 1;/);
  for (const back of ['base', 'card', 'well']) pairs.push(['', back, 'muted']);
  const css = read('mission-theme.css');
  const usual = colours(/:root \{[\s\S]*?\n\}/.exec(css)[0]);
  const themes = [...css.matchAll(/html\[data-(light|dark)-theme='([\w-]+)'\] \{([\s\S]*?)\n\}/g)];
  for (const [side, name, own] of [
    ['light', 'blue-white', ''],
    ['dark', 'midnight-slate', ''],
    ...themes.map(([, side, name, body]) => [side, name, body]),
  ]) {
    const all = { ...usual, ...colours(own) };
    for (const [, back, word] of pairs) {
      const got = contrast(all[`${word}-${side}`], all[`${back}-${side}`]);
      assert.ok(got >= 4.5, `${name}: ${word} on ${back} is ${got.toFixed(1)}:1`);
    }
  }
});

/** One colour laid thinly over another, as the style files do with `color-mix`. */
const over = (top, under, part) => {
  const of = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = [of(top), of(under)];
  const both = a.map((x, i) => Math.round(x * part + b[i] * (1 - part)));
  return `#${both.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
};

test('in every theme, words in a colour with a meaning can be read, also on a panel tinted with it', () => {
  const css = read('mission-theme.css');
  const usual = colours(/:root \{[\s\S]*?\n\}/.exec(css)[0]);
  const ofApp = [...css.matchAll(/html\[data-(light|dark)-theme='([\w-]+)'\] \{([\s\S]*?)\n\}/g)].map((m) =>
    m.slice(1),
  );
  const ofNotes = [...css.matchAll(/\n\.(look-[\w-]+) \{([^}]*--tk-base: [^}]*)\}/g)].map(([, name, body]) => [
    name,
    colours(body),
  ]);
  // One that leaves out a colour has that of the app.
  const isWhole = ([, its]) => ['card', 'well', 'brand', 'sys', 'ok', 'warn', 'risk'].every((key) => its[key]);
  assert.ok(ofNotes.filter(isWhole).length >= 3);
  const inApp = [['light', 'blue-white', ''], ['dark', 'midnight-slate', ''], ...ofApp].map(([side, name, own]) => {
    const all = { ...usual, ...colours(own) };
    const keys = ['base', 'card', 'well', 'brand', 'sys', 'ok', 'warn', 'risk'];
    return [name, Object.fromEntries(keys.map((key) => [key, all[`${key}-${side}`]]))];
  });
  for (const [name, theme] of [...inApp, ...ofNotes.filter(isWhole)]) {
    for (const word of ['brand', 'sys', 'ok', 'warn', 'risk']) {
      const backs = {
        ...{ base: theme.base, card: theme.card, well: theme.well },
        'its tint': over(theme[word], theme.card, 0.16),
        'its tint on a well': over(theme[word], theme.well, 0.1),
      };
      for (const [back, colour] of Object.entries(backs)) {
        const got = contrast(theme[word], colour);
        assert.ok(got >= 4.5, `${name}: ${word} on ${back} is ${got.toFixed(2)}:1`);
      }
    }
  }
});

// Colours written in a style file instead of taken from the theme. They ignore themes and Accessibility view, so each
// count may only go down. A style file that is not here may have none. note-timeline.css comes with #3345.
const FIXED_COLOURS = {
  'container-nav-bar.css': 22,
  'mm-chrome.css': 34,
  'mm-markdown.css': 21,
  'note-screen.css': 5,
  'note-timeline.css': 8,
  'publisher.css': 6,
  'review-inbox.css': 55,
  'settings-dialog.css': 13,
  'stage2-slice5.css': 18,
  'stage2.css': 13,
  'stage3-search-groupings.css': 6,
  'stage4-multimedia-ink.css': 4,
  'styles.css': 13,
};

test('a message has its place under the bar of the note, however high bigger words make that bar', () => {
  const watched = new Map();
  const set = {};
  globalThis.ResizeObserver = class {
    constructor(run) {
      this.run = run;
    }
    observe(el) {
      watched.set(el, this.run);
    }
  };
  try {
    const ui = { itemBar: { hidden: true }, toolbar: { offsetHeight: 116 } };
    const hostEl = { style: { setProperty: (name, value) => (set[name] = value) } };
    watchBar({ ui, hostEl, local: {} });
    watched.get(ui.toolbar)();
  } finally {
    delete globalThis.ResizeObserver;
  }
  assert.deepEqual(set, { '--note-bar': '116px' });
  // The message gets its place from the foot (web/toast-place.js). With a top as well it would fill the note.
  const rules = ['note-screen.css', 'note-views.css', 'note-ink-full.css'].flatMap(
    (name) => read(name).match(/[^{}]*\.tk-undo-toast \{[^}]*\}/g) ?? [],
  );
  assert.ok(rules.length > 0);
  for (const rule of rules) assert.doesNotMatch(rule, /[\s;{]top:/);
});

test('the name of a note and its tick box get a row of their own once the buttons beside them grow', () => {
  const css = read('ui-access.css');
  const rows = [...css.matchAll(/@container note-screen \(max-width: (\d+)px\) \{\n((?: {2}.*\n|\n)+)\}/g)];
  const widest = (part) =>
    Math.max(
      ...rows.filter(([, , rules]) => rules.includes(`${part} .tk-note-where {\n    flex: 1 0 100%`)).map((r) => r[1]),
    );
  assert.ok(widest('html:is([data-tk-big-text], [data-tk-access])') >= 1024);
  assert.ok(widest('html[data-tk-big-text]') >= 1440);
});

test('no style file gains a colour of its own', () => {
  for (const file of fs.readdirSync(WEB).filter((f) => f.endsWith('.css'))) {
    if (file === 'mission-theme.css' || file === 'ui-access.css') continue;
    const found = (
      read(file)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .match(/#[0-9a-f]{3,8}\b/gi) || []
    ).length;
    const allowed = FIXED_COLOURS[file] || 0;
    assert.ok(
      found <= allowed,
      `${file} has ${found} fixed colours, and may have ${allowed}. Use a --tk- name instead.`,
    );
  }
});

test('a text size set from a script grows too, apart from the ones that are there today', () => {
  const fixed = /font-size:\s*[\d.]+px|fontSize\s*=\s*['"`][\d.]+px/g;
  let found = 0;
  for (const file of fs.readdirSync(WEB).filter((f) => f.endsWith('.js')))
    found += (read(file).match(fixed) || []).length;
  assert.ok(found <= 13, `${found} fixed text sizes in scripts. Use calc(12px * var(--tk-text-scale, 1)).`);
});
