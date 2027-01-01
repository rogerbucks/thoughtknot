// The rows of Back and Up at the top of the side bar (#3851), and the same two as signs on the slim strip. When there is
// nowhere to go they are grey and stay in their place.

import { barButton, mk } from './note-screen-menus.js';
import { goBack, goTo, placesUp, wayHere } from './side-bar-way.js';
import { wordsFor } from './words.js';

const say = wordsFor('sideWay', {
  back: 'Back',
  backTo: 'Back to {title}',
  way: 'The way you came',
  here: 'You are here',
  up: 'Up',
  upTo: 'Up to {title}',
  places: { one: 'Up, {count} place', other: 'Up, {count} places' },
});
/** So many steps of the way back are listed. */
const STEPS = 8;

/** What the two buttons say and do. Each `run` is null when there is nowhere to go. */
export function wayButtons(ctx, { openPlaces }) {
  const way = wayHere(ctx);
  const ups = placesUp(ctx);
  const last = way.at(-1);
  const up =
    ups.length > 1 ? say('places', { count: ups.length }) : ups[0] ? say('upTo', { title: ups[0].title }) : say('up');
  return {
    way,
    ups,
    back: {
      label: last ? say('backTo', { title: last.title }) : say('back'),
      run: last ? () => goBack(ctx, last) : null,
    },
    up: { label: up, run: ups.length > 1 ? openPlaces : ups[0] ? () => goTo(ctx, ups[0].id) : null },
  };
}

export function wayButton(doc, key, iconName, { label, run }, more = {}) {
  const button = barButton(doc, { key, label, iconName, run, ...more });
  button.disabled = !run;
  return button;
}

function rowsOfWay(ctx, way) {
  const { doc, local } = ctx;
  const list = mk(doc, 'ol', 'tk-side-steps');
  const steps = way.slice(-STEPS);
  const line = (nth, el) => {
    const item = mk(doc, 'li', '');
    item.style.setProperty?.('--depth', nth);
    item.append(el);
    list.append(item);
  };
  steps.forEach((step, nth) => {
    const key = `side-step-${way.length - steps.length + nth}`;
    line(nth, barButton(doc, { key, label: step.title, text: step.title, run: () => goBack(ctx, step) }));
  });
  const open = ctx.screen.lastView?.activeNode;
  const here = mk(doc, 'span', 'tk-side-here', open?.id === local.activeContainerId ? open.title : '');
  here.append(mk(doc, 'small', '', say('here')));
  line(steps.length, here);
  return list;
}

/** Draws both rows. `again` draws the side bar again after a list was opened or closed. */
export function drawWay(ctx, again) {
  const { doc, side, local } = ctx;
  const host = side.way;
  // The lists belong to the note that was open when they were opened.
  if (side.listsFor !== local.activeContainerId) Object.assign(side, { showsWay: false, showsPlaces: false });
  const toggle = (name) => () => {
    Object.assign(side, { [name]: !side[name], listsFor: local.activeContainerId });
    again();
  };
  const { way, ups, back, up } = wayButtons(ctx, { openPlaces: toggle('showsPlaces') });
  host.textContent = '';
  const row = mk(doc, 'div', 'tk-side-go');
  row.append(wayButton(doc, 'side-back', 'back', back, { text: back.label, cls: 'tk-side-name' }));
  if (way.length > 1) {
    const arrow = { label: say('way'), iconName: side.showsWay ? 'opened' : 'closed', cls: 'tk-side-arrow' };
    const more = barButton(doc, { key: 'side-way', ...arrow, run: toggle('showsWay') });
    more.setAttribute('aria-expanded', String(Boolean(side.showsWay)));
    row.append(more);
  }
  host.append(row);
  if (side.showsWay && way.length > 1) host.append(rowsOfWay(ctx, way));
  const above = wayButton(doc, 'side-up', 'up', up, { text: up.label, cls: 'tk-side-name' });
  host.append(above);
  if (ups.length < 2) return;
  above.setAttribute('aria-expanded', String(Boolean(side.showsPlaces)));
  if (!side.showsPlaces) return;
  const places = mk(doc, 'div', 'tk-side-places');
  for (const { id, title, path } of ups) {
    const place = barButton(doc, { key: `side-place-${id}`, label: path, text: title, run: () => goTo(ctx, id) });
    place.append(mk(doc, 'small', '', path));
    places.append(place);
  }
  host.append(places);
}
