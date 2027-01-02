// The bar at the foot of a phone (#3851): Navigate says where to go, Tools what can be done here, and Search opens the
// palette. Only what shows on a phone is drawn here. What each button opens is a panel like all others.

import { helpItem } from './app-help.js';
import { openPalette } from './app-palette.js';
import { layoutName } from './layout-picker.js';
import { everythingButton } from './less-on-screen.js';
import { makeNewNote } from './note-new-button.js';
import { bindKept } from './kept-copy.js';
import { bindNavigate } from './note-navigate.js';
import { canHoldItems } from './note-page.js';
import { barButton, menuHeading, menuRow, panelButton } from './note-screen-menus.js';
import { both, say } from './note-screen-words.js';
import { bindSwipes } from './note-swipes.js';
import { canHaveViews, showsRows } from './note-views.js';

export function bindPhone(ctx, screen) {
  bindNavigate(ctx, screen);
  bindKept(ctx, screen);
  bindSwipes(ctx, screen);
}

/** The three buttons. They are the same in every note, so that each stays in its place. */
export function drawPhoneBar(ctx, screen) {
  const { doc, ui } = ctx;
  const bar = ui.phoneBar;
  bar.textContent = '';
  bar.append(
    panelButton(screen, doc, 'p-navigate', 'navigate', { ...both('navigate'), iconName: 'menu' }),
    panelButton(screen, doc, 'p-more', 'more', { ...both('tools'), iconName: 'tools' }),
    barButton(doc, {
      key: 'p-search',
      ...both('search'),
      iconName: 'search',
      run: () => openPalette() || screen.find.toggle(),
    }),
    everythingButton(doc, 'p-everything'),
  );
}

/** What the app around the notes offers. In a wide window only some of it is here, and on a phone all of it. */
export function drawHostMenu(ctx, screen, leaving) {
  const { doc, ui } = ctx;
  const items = [...(screen.host.menu?.() || []), ...helpItem()];
  const fill = (target, prefix, list) => {
    target.textContent = '';
    for (const [i, it] of list.entries()) {
      const run = () => screen.run(() => leaving(ctx, it.run));
      target.append(menuRow(doc, { key: `${prefix}-${i}`, label: it.label, checked: it.current || undefined, run }));
    }
  };
  fill(
    ui.hostMenu,
    'host',
    items.filter((it) => it.wide),
  );
  fill(screen.body.screens, 'm-host', items);
}

/** The top of Tools: how the note looks, and what can be added. In a wide window these are in the toolbar. */
export function drawTools(ctx, screen, view) {
  const { doc, ui } = ctx;
  const body = ui.phoneMore;
  const anchor = () => ui.phoneBar.querySelector?.('[data-k="p-more"]');
  const opens = (panel) => () => screen.panels.open(panel, anchor());
  const row = (key, label, run, hint = null) => menuRow(doc, { key, label, hint, run });
  const closing = (run) => () => (screen.panels.close({ refocus: false }), void run());
  body.textContent = '';
  const isOfRows = showsRows(ctx, view.activeNode);
  if (canHoldItems(view.activeNode) && !isOfRows)
    body.append(
      row('p-layout', say('layout'), opens('layout'), layoutName(view.eff.layout_mode)),
      row('p-options', say('options'), opens('options'), say('optionsHave')),
      row('p-present', say('present'), opens('present'), say('presentHas')),
    );
  else if (isOfRows) body.append(row('p-layout', say('layout'), opens('layout'), layoutName(view.eff.layout_mode)));
  const isDrawing = Boolean(ctx.inkController?.getState().drawMode);
  const canHold = screen.canHoldHere();
  const { activeContainerId: id } = ctx.local;
  const draw = closing(() => ctx.toggleDraw(undefined, { picks: true }));
  body.append(
    menuHeading(doc, say('add')),
    row('p-pen', say(isDrawing ? 'stopDrawing' : 'draw'), draw),
    ...(canHold
      ? [
          row(
            'p-note',
            say('newNote'),
            closing(() => makeNewNote(ctx, screen)),
          ),
          row('p-add', say('addOther'), opens('add'), say('addHas')),
        ]
      : []),
    ...(ctx.userApi() && canHaveViews(ctx, id) ? [row('p-view', say('newView'), opens('add-view'))] : []),
    menuHeading(doc, say('thisNote')),
  );
}
