// The panels for how things look (#3380): the theme of a note with its roles, and the style of an item. Only what differs
// from the look around it is stored. Choosing what the theme already gives takes the change away again.

import { setOptions, optionsOf } from './note-options.js';
import { barButton, keepFocus, menuHeading, menuRow, mk, panelButton } from './note-screen-menus.js';
import { elOf, placeNow, sizable } from './note-screen-size.js';
import { lookAround, saveStyle } from './note-theme.js';
import { NONE, ROLES, THEMES, changed, lookFrom, lookName, ownOf } from './note-theme-values.js';
import { isPainting, togglePainter } from './note-theme-painter.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteThemePanel', {
  isChanged: '{name}, changed',
  backOf: '{name}: back to the theme',
  undoChange: 'Undo change',
  whatChange: 'What to change',
  plain: 'Plain',
  sample: 'Aa',
  inThisNote: 'Change in this note',
  back: 'Back to the theme',
  allInNote: 'all changes in this note',
  theme: 'Theme',
  notChanged: 'That was not changed. {message}',
  copyTo: 'Copy to other items',
  thenPress: 'then press them',
  allInItem: 'all changes to this item',
  style: 'Style',
  copyStyle: 'Copy this style to other items',
});

const NEEDS_COLOUR = ['plain', 'stripes', 'hatch', 'dots', 'grid'];
/** Only a fill with a pattern can be seen to drift. */
const CAN_DRIFT = ['stripes', 'hatch', 'dots', 'grid'];
/** What only says something together with another choice is there when that is made. */
function isShown(key, look) {
  const move = look['box.move'];
  if (key === 'box.pace') return move !== 'still';
  if (key !== 'box.color') return true;
  return NEEDS_COLOUR.includes(look['box.fill']) || look['box.edge'] === 'strong' || ['border', 'pulse'].includes(move);
}
const choicesFor = (key, choices, look) =>
  key === 'box.move' && !CAN_DRIFT.includes(look['box.fill']) && look[key] !== 'drift'
    ? choices.filter(([value]) => value !== 'drift')
    : choices;

/** A colour is a dot in the colours of the theme that it will show in, with its name for a screen reader. */
function colourButton(doc, { key, value, label, pressed, run }) {
  const button = barButton(doc, { key, label, pressed, run });
  const dot = mk(doc, 'span', 'tk-look-dot');
  dot.dataset.color = value;
  button.append(dot);
  return button;
}

/** One thing to set, with a way back when it was changed by hand. */
function setRow(doc, { key, set, now, isChanged, theme, save }) {
  const [what, choices] = set;
  const label = lookName(what);
  const head = mk(doc, 'div', 'tk-look-head');
  head.append(menuHeading(doc, isChanged ? say('isChanged', { name: label }) : label));
  if (isChanged) {
    head.append(
      barButton(doc, {
        key: `style-${key}-back`,
        label: say('backOf', { name: label }),
        text: say('undoChange'),
        run: () => save({ [key]: null }),
      }),
    );
  }
  const isColour = key.endsWith('.color');
  const row = mk(doc, 'div', `tk-nm-seg tk-look-set${isColour ? ' is-dots' : ''}`);
  if (isColour && theme) row.classList.add('has-theme', `look-${theme}`);
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  for (const [value, choice] of choices) {
    const one = { key: `style-${key}-${value}`, label: lookName(choice), run: () => save({ [key]: value }) };
    row.append(
      isColour
        ? colourButton(doc, { ...one, value, pressed: now === value })
        : menuRow(doc, { ...one, checked: now === value }),
    );
  }
  return [head, row];
}

/** The tabs of the roles, and what can be set for the one that is open. */
function fillRoles(ctx, body, { base, own, theme, save, again }) {
  const { doc, local } = ctx;
  const look = { ...base, ...own };
  local.styleRole ??= 'head';
  const strip = mk(doc, 'div', 'tk-nm-seg');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', say('whatChange'));
  for (const role of Object.keys(ROLES)) {
    const run = () => {
      local.styleRole = role;
      again();
    };
    strip.append(menuRow(doc, { key: `style-${role}`, label: lookName(role), checked: local.styleRole === role, run }));
  }
  body.append(strip);
  const keep = (change) =>
    save(Object.fromEntries(Object.entries(change).map(([key, value]) => [key, value === base[key] ? null : value])));
  for (const [name, set] of Object.entries(ROLES[local.styleRole].sets)) {
    const key = `${local.styleRole}.${name}`;
    if (!isShown(key, look)) continue;
    const [what, choices, ...rest] = set;
    const its = [what, choicesFor(key, choices, look), ...rest];
    body.append(
      ...setRow(doc, { key, set: its, theme, now: look[key], isChanged: Object.hasOwn(own, key), save: keep }),
    );
  }
}

const refill = (ctx, panel, fill) => {
  const { doc, screen } = ctx;
  const body = screen.body[panel];
  keepFocus(doc, body, () => {
    body.textContent = '';
    fill(body);
  });
  screen.panels.holdFocus();
};

/** The theme of the open note, and what the user changed for its headings, words and boxes. */
function fillTheme(ctx) {
  const { doc, local } = ctx;
  const id = local.activeContainerId;
  const { theme, roles } = optionsOf(ctx, id);
  const set = (change) => setOptions(ctx, id, () => change);
  refill(ctx, 'theme', (body) => {
    const list = mk(doc, 'div', 'tk-look-themes');
    for (const [key, name] of [[null, say('plain')], ...Object.keys(THEMES).map((one) => [one, lookName(one)])]) {
      const row = menuRow(doc, {
        key: `theme-${key ?? 'plain'}`,
        label: name,
        checked: theme === key,
        run: () => set({ theme: key }),
      });
      const sample = mk(doc, 'span', `tk-look-sample${key ? ` has-theme look-${key}` : ''}`, say('sample'));
      sample.setAttribute('aria-hidden', 'true');
      row.prepend(sample);
      list.append(row);
    }
    body.append(list, menuHeading(doc, say('inThisNote')));
    // From what is stored by then, because the change before this one may still be on its way.
    const save = (change) => setOptions(ctx, id, ({ allRoles }) => ({ roles: changed(allRoles, change) }));
    fillRoles(ctx, body, {
      base: lookFrom({ theme, roles: {} }),
      own: roles,
      theme,
      save,
      again: () => fillTheme(ctx),
    });
    if (Object.keys(roles).length > 0) {
      const run = () => save(NONE);
      body.append(menuRow(doc, { key: 'theme-reset', label: say('back'), hint: say('allInNote'), run }));
    }
  });
}

/** The row in the options of a note that opens its theme. */
export function themeRow(ctx, body) {
  const { doc, screen, local } = ctx;
  const { theme, roles } = optionsOf(ctx, local.activeContainerId);
  const name = Object.hasOwn(THEMES, theme) ? lookName(theme) : say('plain');
  const hint = Object.keys(roles).length > 0 ? say('isChanged', { name }) : name;
  const run = () => {
    screen.fill.theme = () => fillTheme(ctx);
    screen.panels.open('theme', ctx.hostEl.querySelector('[data-panel="options"][aria-expanded="true"]'));
  };
  body.append(menuRow(doc, { key: 'look-theme', label: say('theme'), hint, run }));
}

function fillStyle(ctx, what) {
  const { doc } = ctx;
  const el = elOf(ctx, what);
  if (!el) return;
  const around = lookAround(ctx, el);
  const owns = what.nodes.map((node) => ownOf(placeNow(ctx, what.from, node.id)));
  const [own] = owns;
  const save = async (change) => {
    try {
      await ctx.asStep(() => saveStyle(ctx, { what, el: elOf(ctx, what) }, change));
    } catch (err) {
      ctx.setStatus(say('notChanged', { message: err.message }));
    }
    fillStyle(ctx, what);
  };
  refill(ctx, 'style', (body) => {
    fillRoles(ctx, body, { base: lookFrom(around), own, theme: around.theme, save, again: () => fillStyle(ctx, what) });
    if (what.nodes.length === 1) {
      const run = () => {
        ctx.screen.panels.close();
        togglePainter(ctx, { style: own });
      };
      body.append(menuRow(doc, { key: 'style-paint', label: say('copyTo'), hint: say('thenPress'), run }));
    }
    if (owns.some((one) => Object.keys(one).length > 0)) {
      const run = () => save(NONE);
      body.append(menuRow(doc, { key: 'style-reset', label: say('back'), hint: say('allInItem'), run }));
    }
  });
}

/** The buttons in the bar of an item. A row of a table has no style of its own, and an assistant has no say in it. */
export function styleButtons(ctx, el) {
  const { doc, screen } = ctx;
  const it = sizable(ctx, el);
  if (!it) return [];
  const { what } = it;
  screen.fill.style = () => fillStyle(ctx, what);
  return [
    panelButton(screen, doc, 'item-style', 'style', { label: say('style'), text: say('style'), iconName: 'style' }),
    barButton(doc, {
      key: 'item-paint',
      label: say('copyStyle'),
      iconName: 'painter',
      pressed: isPainting(ctx),
      run: () => togglePainter(ctx, { style: ownOf(placeNow(ctx, what.from, what.nodes[0].id)) }),
    }),
  ];
}

/** The same panel for several items that are selected. */
export function styleRow(ctx, body, what) {
  const { doc, screen, ui } = ctx;
  const run = () => {
    screen.fill.style = () => fillStyle(ctx, what);
    screen.panels.open('style', ui.itemBar.querySelector('[aria-expanded="true"]'));
  };
  body.append(menuRow(doc, { key: 'pick-style', label: say('style'), run }));
}
