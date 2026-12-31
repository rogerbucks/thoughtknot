// The colours of a drawing as buttons, for its bar and its full view (#3382).

import { barButton, mk } from './note-screen-menus.js';

export const INK_COLORS = Object.freeze({
  yellow: '#facc15',
  green: '#22c55e',
  blue: '#3b82f6',
  pink: '#ec4899',
  orange: '#f97316',
});

/** A button for each colour. `now` is the one it has, or null when it has several. */
export const inkDots = (doc, { now, run, start = 'ink' }) =>
  Object.entries(INK_COLORS).map(([name, color]) => {
    const label = `${name[0].toUpperCase()}${name.slice(1)}`;
    const pressed = now?.toLowerCase() === color;
    const button = barButton(doc, { key: `${start}-${name}`, label, pressed, run: () => pressed || run(name, color) });
    const dot = mk(doc, 'span', 'tk-hl-dot');
    dot.style.background = color;
    button.append(dot);
    button.dataset.color = name;
    return button;
  });

/** The colour that these lines have, or null when they have several. */
export const colorOf = (colors) => (new Set(colors.map((one) => one?.toLowerCase())).size === 1 ? colors[0] : null);
