// Shows how a note looks (#3380): its theme, what is behind it (#3401), the changes to one role in it, and the changes to one item.

import { isShownInWords } from './note-embed-line.js';
import { optionsOf } from './note-options.js';
import { ITEM, holderOf, placeOf } from './note-screen-pick.js';
import { savePlaces } from './note-screen-size.js';
import { PAINTS, THEMES, USUAL, changed, lookFrom, ownOf, within } from './note-theme-values.js';

const CLASSES = [
  ...Object.keys(THEMES).map((id) => `look-${id}`),
  ...['dark', 'light'].map((tones) => `look-always-${tones}`),
  ...[
    'look-app-words',
    'look-ground',
    'look-fade',
    ...PAINTS.flatMap((paint) => [`look-top-${paint}`, `look-bottom-${paint}`]),
  ],
];

/** The classes for how a note looks. All that is in it follows, up to a note that has a look of its own. */
export function classesFor({ theme, tones, ground }) {
  if (!theme && !tones && !ground) return [];
  const out = ['has-theme'];
  if (theme) out.push(`look-${theme}`);
  if (tones) out.push(`look-always-${tones}`);
  if (ground) out.push('look-ground', `look-top-${ground.top}`);
  if (ground?.kind === 'fade') out.push('look-fade', `look-bottom-${ground.bottom}`);
  return out;
}

/** The themes with colours for words that stand out on every paint. */
const OWN_WORDS = ['chalk', 'notebook', 'blueprint'].map((id) => `look-${id}`);
const FROM_APP = ['look-always-dark', 'look-always-light'];
const SETS_WORDS = [...Object.keys(THEMES).map((id) => `look-${id}`), ...FROM_APP];

/** Whether the words have the app's own colours, by the nearest note that says so. */
function hasAppWords(el, names) {
  let worn = names;
  for (let at = el; at; at = at.parentElement) {
    if (at !== el) worn = SETS_WORDS.filter((name) => at.classList?.contains(name));
    if (FROM_APP.some((name) => worn.includes(name))) return true;
    if (SETS_WORDS.some((name) => worn.includes(name))) return !OWN_WORDS.some((name) => worn.includes(name));
  }
  return true;
}

function dress(el, look) {
  el?.classList?.remove(...CLASSES, 'has-theme');
  const now = classesFor(look);
  if (el && look.ground && hasAppWords(el, now)) now.splice(1, 0, 'look-app-words');
  if (now.length > 0) el.classList.add(...now);
}

const kindOf = (name) =>
  /^look-(always|top|bottom)-|^look-(ground|fade|app)(-words)?$/.exec(name) ? name.split('-')[1] : 'theme';
const isBehind = (name) => !['theme', 'always'].includes(kindOf(name));

/** Gives `el` the look that is round something on the note, for where that is shown outside the note. */
export function wearLookAt(el, from) {
  el.classList.remove(...CLASSES, 'has-theme');
  // A note can have a part of a look, such as only a background. The rest comes from the notes round it, up to a theme.
  let hasTheme = false;
  for (let at = from?.closest?.('.has-theme'); at && !hasTheme; at = at.parentElement?.closest('.has-theme')) {
    const worn = CLASSES.filter((name) => el.classList.contains(name));
    const more = CLASSES.filter((name) => at.classList.contains(name)).filter((name) =>
      isBehind(name) ? !worn.some(isBehind) : !worn.some((one) => kindOf(one) === kindOf(name)),
    );
    el.classList.add('has-theme', ...more);
    hasTheme = more.some((name) => kindOf(name) === 'theme');
  }
}

/** Only what differs from the plain look is put on an element, so a note without a look is drawn as before. */
function show(el, look) {
  for (const [key, value] of Object.entries(look)) {
    const name = `look${key.replace(/(?:^|\.)(.)/g, (_, c) => c.toUpperCase())}`;
    if (value !== USUAL[key]) el.dataset[name] = String(value);
    else delete el.dataset[name];
  }
}

/** The look around the items of a note that is on the screen, with the notes outside it. */
export function lookAround(ctx, el) {
  const id = el ? holderOf(el) : null;
  const { theme, roles } = optionsOf(ctx, id ?? ctx.local.activeContainerId);
  const outer = id && el.parentElement.closest(ITEM);
  return within(outer && !outer.classList.contains('is-root') ? lookAround(ctx, outer) : null, { theme, roles });
}

/** Gives the open note and all that is in it their looks. */
export function showLooks(ctx) {
  const { ui, local } = ctx;
  const looks = new Map();
  dress(ui.scroll, optionsOf(ctx, local.activeContainerId));
  // An item comes after the note that holds it, so the look around it is known by then.
  for (const el of ui.treeHost.querySelectorAll?.(ITEM) ?? []) {
    const id = el.dataset.nodeId;
    const outer = el.parentElement?.closest(ITEM);
    const isRoot = el.classList.contains('is-root');
    const around = looks.get(outer) ?? { theme: null, roles: {} };
    if (el.classList.contains('tk-container')) {
      const own = optionsOf(ctx, id);
      looks.set(el, within(around, own));
      if (!isRoot) dress(el, own);
    }
    show(
      el,
      isRoot
        ? lookFrom(looks.get(el))
        : lookFrom(around, isShownInWords(el) ? ownOf(null) : ownOf(placeOf(local, holderOf(el), id))),
    );
  }
}

/** Changes the style of items in their places. */
export async function saveStyle(ctx, it, change) {
  await savePlaces(ctx, it, (place) => {
    const props = typeof place.properties_json === 'string' ? JSON.parse(place.properties_json) : place.properties_json;
    const { style, ...rest } = props ?? {};
    const next = changed(style, change);
    return { properties_json: Object.keys(next).length > 0 ? { ...rest, style: next } : rest };
  });
}
