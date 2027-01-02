// The tabs of a note, one for each of its views (#3851), and the line that says when the open one was changed. On a wide screen
// they are under the title, and on a phone at the foot. What does not fit is under "more", and the open one always shows.

import { nameBox, watchPress } from './name-box.js';
import { barButton, isPhoneWide, mk, panelButton } from './note-screen-menus.js';
import { layoutPicture } from './layout-picker.js';
import { isScreen } from './app-screens.js';
import { copyScreen, putScreenBack } from './app-screen-copy.js';
import { canChangeViews, canHaveViews, draftRow, openView, viewsOf } from './note-views.js';
import { nameOf, putBack, renameView, saveAsNew, saveView, showView } from './note-view-jobs.js';
import { bindTabDrag } from './note-tab-drag.js';
import { takeAll } from './note-views-held.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTabs', {
  views: 'Views',
  more: '{count} more',
  moreLabel: '{count} more views',
  add: 'Add a view',
  menu: 'Change this view',
  isChanged: '{name}, changed',
  name: 'Name of the view',
  changed: 'You changed this view. It is kept for you.',
  changedOn: 'You changed this view on {date}. It is kept for you.',
  elsewhere: 'This view was changed in another window.',
  show: 'Show',
  save: 'Save view',
  saveNew: 'Save as new view',
  putBack: 'Put it back',
  own: 'This screen keeps itself up to date.',
  ownTried: 'You changed how this tab looks. It stays so until you close the app.',
  copy: 'Make my own copy',
});
const DAY_MS = 86_400_000;

/** What stands before the name of a view: the emoji that the user picked, or the picture of its layout. */
export function viewSign(doc, view) {
  if (!view.icon) return layoutPicture(doc, (view.draft ?? view.look).layout ?? view.look.layout);
  const sign = mk(doc, 'span', 'tk-view-emoji', view.icon);
  sign.setAttribute('aria-hidden', 'true');
  return sign;
}

export function bindTabs(ctx, add) {
  const { ui } = ctx;
  add('tabs', 'tk-views').hidden = true;
  add('tabRow', 'tk-view-row', ui.tabs);
  add('tabSaid', 'tk-view-said', ui.tabs);
  ui.tabRow.setAttribute('role', 'group');
  ui.tabRow.addEventListener?.('dblclick', (ev) => {
    const tab = ev.target.closest?.('[data-view]');
    if (tab && canChangeViews(ctx, ctx.local.activeContainerId)) nameView(ctx, tab.dataset.view);
  });
  ui.tabs.isPressed = watchPress(ctx.doc, ui.tabs);
  bindTabDrag(ctx, ui.tabRow, { isAcross: true });
}

/** Lets the user type another name in the tab. Enter and leaving it save, and Escape does not. */
export function nameView(ctx, viewId) {
  ctx.local.namingView = viewId;
  renderTabs(ctx);
}

function boxFor(ctx, view) {
  const end = (text) => {
    ctx.local.namingView = null;
    renderTabs(ctx);
    if (text !== null) void renameView(ctx, view.id, text);
  };
  const after = () => ctx.ui.tabRow.querySelector?.('.is-open .tk-view-tab')?.focus?.();
  const { isPressed } = ctx.ui.tabs;
  return nameBox(ctx.doc, { key: 'view-name', label: say('name'), value: nameOf(view), isPressed, end, after });
}

function tabOf(ctx, view, { isOpen, canChange }) {
  const { doc, local, screen } = ctx;
  const tab = mk(doc, 'div', `tk-view${isOpen ? ' is-open' : ''}`);
  tab.dataset.view = view.id;
  if (isOpen && canChange && local.namingView === view.id) {
    tab.append(viewSign(doc, view), boxFor(ctx, view));
    return tab;
  }
  const name = nameOf(view);
  const label = view.draft ? say('isChanged', { name }) : name;
  const run = () => showView(ctx, view.id);
  const button = barButton(doc, {
    key: `view-${view.id}`,
    label,
    text: name,
    cls: 'tk-view-tab',
    pressed: isOpen,
    run,
  });
  button.prepend(viewSign(doc, view));
  if (view.draft) button.append(mk(doc, 'span', 'tk-view-dot'));
  tab.append(button);
  if (isOpen && canChange)
    tab.append(
      panelButton(screen, doc, 'view-menu', 'view', { label: say('menu'), iconName: 'more', cls: 'tk-view-dots' }),
    );
  return tab;
}

/** Hides the tabs that do not fit, from the end, and never the open one. Returns how many. */
function fit(row, tabs, more) {
  const wide = row.clientWidth;
  if (!wide) return 0;
  const width = (el) => el.offsetWidth + 2;
  const fixed = [...row.children]
    .filter((el) => !tabs.includes(el) && el !== more)
    .reduce((sum, el) => sum + width(el), 0);
  const widths = tabs.map(width);
  const total = widths.reduce((sum, one) => sum + one, 0);
  if (total + fixed <= wide) return 0;
  more.hidden = false;
  const room = wide - fixed - width(more);
  const open = tabs.findIndex((el) => el.classList.contains('is-open'));
  let used = widths[open];
  let isFull = false;
  let hidden = 0;
  tabs.forEach((el, i) => {
    if (i === open) return;
    isFull ||= used + widths[i] > room;
    if (isFull) hidden += 1;
    else used += widths[i];
    el.hidden = isFull;
  });
  return hidden;
}

function drawRow(ctx, id, { canChange }) {
  const { doc, ui, screen } = ctx;
  const open = openView(ctx, id).id;
  const views = viewsOf(ctx, id);
  const row = ui.tabRow;
  row.textContent = '';
  row.setAttribute('aria-label', say('views'));
  const tabs = views.map((view) => tabOf(ctx, view, { isOpen: view.id === open, canChange }));
  const more = panelButton(screen, doc, 'views-more', 'views', {
    ...{ label: say('views'), text: say('more', { count: views.length }), cls: 'tk-view-more' },
  });
  const add = { label: say('add'), iconName: 'add', cls: 'tk-view-add' };
  more.hidden = true;
  row.append(...tabs, more, ...(canChange ? [panelButton(screen, doc, 'view-add', 'add-view', add)] : []));
  const count = fit(row, tabs, more);
  more.hidden = count === 0;
  more.querySelector('.tk-nb-text')?.replaceChildren?.(say('more', { count }));
  more.setAttribute('aria-label', say('moreLabel', { count }));
  more.title = say('moreLabel', { count });
  const box = row.querySelector?.('.tk-view-name');
  if (box && doc.activeElement !== box) {
    box.focus?.();
    box.select?.();
  }
}

/** The line that shows while the open view was changed, with the three things that can be done about it. */
function drawSaid(ctx, id, { canChange }) {
  const { doc, ui } = ctx;
  const view = openView(ctx, id);
  const { isHeld } = ctx.local;
  ui.tabSaid.textContent = '';
  ui.tabSaid.hidden = !canChange || !(view.draft || isHeld);
  if (ui.tabSaid.hidden) return;
  if (isHeld) {
    const show = () => (takeAll(ctx), ctx.loadStage());
    const button = barButton(doc, { key: 'view-show', label: say('show'), text: say('show'), run: show });
    return void ui.tabSaid.append(mk(doc, 'span', 'tk-view-told', say('elsewhere')), button);
  }
  const since = draftRow(ctx, id, view.id)?.updated_at;
  const isOld = since && Date.now() - Date.parse(since) > DAY_MS;
  const text = isOld ? say('changedOn', { date: region().dayOfInstant(since) }) : say('changed');
  const button = (key, label, run, cls = '') =>
    barButton(doc, { key, label, text: label, cls, run: () => void run(ctx) });
  ui.tabSaid.append(
    mk(doc, 'span', 'tk-view-told', text),
    button('view-save', say('save'), saveView, 'is-main'),
    button('view-save-new', say('saveNew'), saveAsNew),
    button('view-put-back', say('putBack'), putBack),
  );
}

/** The line of one of the app's own screens (#3930). It stays as it is, and a copy of it is the user's to change. */
function drawOwn(ctx, id) {
  const { doc, ui } = ctx;
  const isTried = Boolean(openView(ctx, id).draft);
  const button = (key, run) =>
    barButton(doc, { key: `screen-${key}`, label: say(key), text: say(key), run: () => void run(ctx, id) });
  ui.tabSaid.textContent = '';
  ui.tabSaid.hidden = !ctx.userApi() && !isTried;
  ui.tabSaid.append(
    mk(doc, 'span', 'tk-view-told', say(isTried ? 'ownTried' : 'own')),
    ...(ctx.userApi() ? [button('copy', copyScreen)] : []),
    ...(isTried ? [button('putBack', putScreenBack)] : []),
  );
}

/** On a phone they stand at the foot, above the bar, also for the keyboard. */
function place(ctx) {
  const { hostEl, ui } = ctx;
  const next = isPhoneWide(ctx) ? ui.phoneBar : ui.subline;
  if (ui.tabs.nextSibling !== next) hostEl.insertBefore?.(ui.tabs, next);
}

export function renderTabs(ctx) {
  const { doc, ui, local } = ctx;
  const id = local.activeContainerId;
  const isOn = canHaveViews(ctx, id);
  ui.tabs.hidden = !isOn;
  if (!isOn) return;
  // A name that is being typed stays where it is.
  const box = ui.tabRow.querySelector?.('.tk-view-name');
  const isNaming = Boolean(box) && doc.activeElement === box && local.namingView === openView(ctx, id).id;
  place(ctx);
  const can = { canChange: canChangeViews(ctx, id) };
  if (!isNaming) drawRow(ctx, id, can);
  if (isScreen(id)) drawOwn(ctx, id);
  else drawSaid(ctx, id, can);
}
