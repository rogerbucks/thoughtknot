// What is behind all of a note (#3401): nothing, one paint, or a fade from one to another. And whether its colours follow
// the app, or stay dark or light. It is a setting of the note, like its theme, so the note itself is not changed.

import { paintOf } from './ink-style.js';
import { optionsOf, setOptions } from './note-options.js';
import { dotsIn, paintName, refill } from './note-pens.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { classesFor } from './note-theme.js';
import { PAINTS, readGround } from './note-theme-values.js';
import { wordsFor } from './words.js';

const say = wordsFor('ground', {
  title: 'Background',
  none: 'None',
  plain: 'Plain',
  fade: 'Fade',
  colour: 'Colour',
  top: 'Top colour',
  bottom: 'Bottom colour',
  tones: 'Colours of this note',
  follow: 'Follow the app',
  dark: 'Always dark',
  light: 'Always light',
});

function choices(doc, title, rows) {
  const seg = mk(doc, 'div', 'tk-nm-seg tk-look-set');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', title);
  seg.append(...rows.map((row) => menuRow(doc, row)));
  return [menuHeading(doc, title), seg];
}

function fillGround(ctx) {
  const { doc, local } = ctx;
  const id = local.activeContainerId;
  const now = optionsOf(ctx, id);
  const { ground, tones } = now;
  // From what is stored by then, because the change before this one may still be on its way.
  const set = (change) =>
    void setOptions(ctx, id, (was) => ({ ground: change && readGround({ ...was.ground, ...change }) }));
  const { row, dotButton } = dotsIn(doc);
  /** The paints as they will come out in this note. */
  const paints = (end, title) => {
    const dots = row(
      title,
      PAINTS.map((paint) =>
        dotButton({
          ...{ key: `ground-${end}-${paint}`, label: paintName(paint), colour: paintOf(paint) },
          ...{ pressed: ground[end] === paint, run: () => set({ [end]: paint }) },
        }),
      ),
    );
    dots.classList.add(...classesFor({ ...now, ground: null }));
    return [menuHeading(doc, title), dots];
  };
  refill(ctx, 'ground', (body) => {
    const kinds = ['none', 'plain', 'fade'].map((kind) => ({
      ...{ key: `ground-${kind}`, label: say(kind), checked: (ground?.kind ?? 'none') === kind },
      run: () => set(kind === 'none' ? null : { kind }),
    }));
    body.append(...choices(doc, say('title'), kinds));
    if (ground) body.append(...paints('top', say(ground.kind === 'fade' ? 'top' : 'colour')));
    if (ground?.kind === 'fade') body.append(...paints('bottom', say('bottom')));
    const ways = [null, 'dark', 'light'].map((way) => ({
      ...{ key: `ground-tones-${way ?? 'follow'}`, label: say(way ?? 'follow'), checked: tones === way },
      run: () => void setOptions(ctx, id, () => ({ tones: way })),
    }));
    body.append(...choices(doc, say('tones'), ways));
  });
}

/** The row in the options of a note that opens this. */
export function groundRow(ctx, body) {
  const { doc, screen, local } = ctx;
  const { ground, tones } = optionsOf(ctx, local.activeContainerId);
  const hint = [say(ground?.kind ?? 'none'), ...(tones ? [say(tones)] : [])].join(', ');
  const run = () => {
    screen.fill.ground = () => fillGround(ctx);
    screen.panels.open('ground', ctx.hostEl.querySelector('[data-panel="options"][aria-expanded="true"]'));
  };
  body.append(menuRow(doc, { key: 'look-ground', label: say('title'), hint, run }));
}
