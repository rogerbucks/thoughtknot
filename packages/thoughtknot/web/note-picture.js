// The open note on paper or as one picture (#3337, section 14). Both are made from a copy of what is on the page, so ink,
// colours and the layout come along, and both are made on this device.

import { showAsKept } from './ink-line.js';
import { mk } from './note-screen-menus.js';
import { noteOpen } from './app-screens.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const words = wordsFor('notePicture', {
  photo: 'Photo',
  soundVideo: 'Sound or video',
});

/** As wide as A4 paper has room for, and as a wide note on a screen. */
export const WIDE = Object.freeze({ paper: 718, picture: 1000 });
/** The most that a browser can draw, on one side and in all. */
const SIDE = 16_000;
const AREA = 100_000_000;
const TOKENS = 'base card well border line ink muted brand on-brand sys ok warn risk on-risk note-bg note-border'.split(
  ' ',
);
/** What is only for working with the note. */
const TOOLS =
  '.tk-note-none, .tk-expander, .tk-slot-add, .tk-fit-zoom, .tk-altitude-pill, .tk-ink-box, .tk-drag-handle, [data-k="add-field"], .tk-t-new-row, .tk-t-new, .tk-embed-head button, [data-k="add-column"], .tk-dates-btn';
const FRAME = 'http://www.w3.org/2000/svg';

const rowsOf = (el, what) => [...(el.querySelectorAll?.(what) ?? [])];

/** Boxes that something was typed in show it as words, because a copy of a box is empty. */
export function fillIn(doc, from, to) {
  const [was, now] = [from, to].map((el) => rowsOf(el, 'input, textarea, select, canvas'));
  for (const [i, box] of was.entries()) {
    const copy = now[i];
    if (!copy) continue;
    if (box.tagName === 'CANVAS') {
      const picture = mk(doc, 'img');
      picture.src = box.toDataURL();
      picture.style.width = `${box.offsetWidth}px`;
      copy.replaceWith(picture);
    } else if (['checkbox', 'radio'].includes(box.type)) copy.toggleAttribute('checked', box.checked);
    else {
      const words = box.tagName === 'SELECT' ? (box.selectedOptions[0]?.textContent ?? '') : box.value;
      copy.replaceWith(mk(doc, 'span', 'tk-copy-value', words));
    }
  }
}

/** A copy of the open note with its title, in light colours, out of sight. */
export function copyOf(ctx, wide) {
  const { doc, ui, local } = ctx;
  const all = mk(doc, 'div', 'tk-note-screen tk-copy');
  all.setAttribute('aria-hidden', 'true');
  all.inert = true;
  const styles = doc.defaultView.getComputedStyle(doc.documentElement);
  for (const name of TOKENS) all.style.setProperty(`--tk-${name}`, styles.getPropertyValue(`--tk-${name}-light`));
  all.style.setProperty('--tk-base', '#fff');
  all.style.width = `${wide}px`;
  all.style.fontFamily = doc.defaultView.getComputedStyle(ui.treeHost).fontFamily;
  all.classList.toggle('has-edge', wide === WIDE.picture);
  const body = mk(doc, 'div', 'tk-stage2-body');
  const tree = ui.treeHost.cloneNode(true);
  fillIn(doc, ui.treeHost, tree);
  // A timeline can be showing only a part of the ink.
  showAsKept(tree);
  for (const el of rowsOf(tree, TOOLS)) el.remove();
  for (const el of rowsOf(tree, 'details')) el.open = true;
  for (const el of rowsOf(tree, '[id], [contenteditable], [data-tl], .is-selected')) {
    for (const name of ['id', 'contenteditable', 'data-tl']) el.removeAttribute(name);
    el.classList.remove('is-selected');
  }
  const note = noteOpen(local);
  // The theme of the open note is on the box around it.
  const looks = String(ui.scroll?.className ?? '').split(' ');
  body.classList.add(...looks.filter((name) => /^(?:has-theme$|look-)/.test(name)));
  body.append(mk(doc, 'h1', 'tk-copy-title', note?.title || untitled()), tree);
  all.append(body);
  doc.body.append(all);
  // An item that keeps its shape for a drawing is made smaller by itself, so the rest stays easy to read.
  for (const slot of rowsOf(all, '.holds-shape')) {
    const item = [...slot.children].find((el) => el.classList.contains('has-kept-ink'));
    const own = Number.parseFloat(item?.style.width);
    // On a canvas it can be scaled to more than its own size.
    const most = Math.max(1, Number(item?.style.zoom) || 1);
    if (own > 0) item.style.zoom = String(Math.min(most, slot.clientWidth / own));
  }
  // Something wider than the paper, such as a map, is made smaller until it fits.
  const most = Math.max(tree.scrollWidth, ...rowsOf(tree, '.tk-container').map((el) => el.scrollWidth));
  if (most > tree.clientWidth + 1) tree.style.zoom = String(Math.max(0.2, tree.clientWidth / most));
  return all;
}

const loaded = (el) =>
  Promise.all(
    rowsOf(el, 'img').map((img) => {
      // The copy is out of sight, where a photo that loads when it is reached never would.
      img.loading = 'eager';
      return img.decode?.().catch(() => {});
    }),
  );

/** Opens the print window of the browser, where the user can also choose PDF. False where a window may not print. */
export async function printNote(ctx) {
  const { doc } = ctx;
  const view = doc.defaultView;
  const copy = copyOf(ctx, WIDE.paper);
  const root = doc.documentElement;
  let isAsked = false;
  let isOver = false;
  const begun = () => (isAsked = true);
  const done = () => {
    isOver = true;
    for (const [name, run] of Object.entries(heard)) view.removeEventListener(name, run, true);
    root.classList.remove('is-printing-note');
    copy.remove();
  };
  // Some browsers go on before the page is taken, and need the copy until they say so, or until the user is back here.
  const heard = { beforeprint: begun, afterprint: done, pointerdown: () => isAsked && done() };
  try {
    await loaded(copy);
    root.classList.add('is-printing-note');
    for (const [name, run] of Object.entries(heard)) view.addEventListener(name, run, true);
    view.print();
    for (let i = 0; i < 10 && !isAsked; i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  } catch (err) {
    done();
    throw err;
  }
  if (!isAsked && !isOver) done();
  return isAsked;
}

const asData = async (view, url) => {
  const answer = await view.fetch(url);
  if (!answer.ok) throw new Error('It is not there.');
  const blob = await answer.blob();
  return new Promise((resolve, reject) => {
    const reader = new view.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

/** All styles of the page as one text. A picture can't fetch anything, so the letters it uses go in as well. */
async function stylesOf(doc) {
  const view = doc.defaultView;
  const parts = [];
  for (const sheet of doc.styleSheets) {
    let rules = [];
    try {
      rules = [...sheet.cssRules];
    } catch {
      // A style sheet from elsewhere can't be read, and the app has none.
    }
    for (const rule of rules) {
      const src = rule instanceof view.CSSFontFaceRule && /url\("?([^")]+)"?\)/.exec(rule.cssText)?.[1];
      if (!src || src.startsWith('data:')) parts.push(rule.cssText);
      else {
        const at = new URL(src, sheet.href ?? doc.baseURI);
        const font = at.origin === view.location.origin ? await asData(view, at).catch(() => null) : null;
        if (font) parts.push(rule.cssText.replace(/url\([^)]*\)/, `url("${font}")`));
      }
    }
  }
  return parts.join('\n');
}

/** How much larger than usual the picture can be, for sharp letters. */
export const sharpness = (wide, high) => Math.min(2, SIDE / Math.max(wide, high), Math.sqrt(AREA / (wide * high)));

/** Puts the photos themselves in the copy, and words for what a picture can't show. Returns how many photos are missing. */
export async function putMediaIn(doc, view, copy) {
  let missing = 0;
  for (const img of rowsOf(copy, 'img')) {
    const data = img.src.startsWith('data:') ? img.src : await asData(view, img.src).catch(() => null);
    if (data) img.src = data;
    else {
      missing += 1;
      img.replaceWith(mk(doc, 'span', 'tk-copy-value', img.alt || words('photo')));
    }
  }
  for (const el of rowsOf(copy, 'video, audio, iframe'))
    el.replaceWith(mk(doc, 'span', 'tk-copy-value', words('soundVideo')));
  return missing;
}

/** The note as one PNG picture, with how many photos could not be put in it. */
export async function pictureOf(ctx) {
  const { doc } = ctx;
  const view = doc.defaultView;
  const copy = copyOf(ctx, WIDE.picture);
  try {
    await loaded(copy);
    const missing = await putMediaIn(doc, view, copy);
    const { width, height } = copy.getBoundingClientRect();
    const svg = doc.createElementNS(FRAME, 'svg');
    svg.setAttribute('width', width);
    svg.setAttribute('height', Math.ceil(height));
    const style = doc.createElementNS(FRAME, 'style');
    style.textContent = await stylesOf(doc);
    const inside = doc.createElementNS(FRAME, 'foreignObject');
    inside.setAttribute('width', '100%');
    inside.setAttribute('height', '100%');
    copy.classList.add('is-in-picture');
    inside.append(copy);
    svg.append(style, inside);
    const text = new view.XMLSerializer().serializeToString(svg);
    const picture = new view.Image();
    picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    await picture.decode();
    const by = sharpness(width, height);
    const canvas = mk(doc, 'canvas');
    Object.assign(canvas, { width: Math.round(width * by), height: Math.round(height * by) });
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.scale(by, by);
    pen.drawImage(picture, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('This browser could not draw it.');
    return { blob, missing };
  } finally {
    copy.remove();
  }
}
