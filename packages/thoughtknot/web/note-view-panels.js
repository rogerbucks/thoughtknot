// The menus of the tabs (#3851): what can be done with the open view, all views in a list, the layouts for a new one, and the
// emoji that can stand in place of the picture of the layout.

import { bindDataFrom, dataFromRow } from './data-from.js';
import { TABLE_LAYOUTS } from './layout-list.js';
import { layoutName, renderLayoutPicker } from './layout-picker.js';
import { barButton, icon, menuRow, mk } from './note-screen-menus.js';
import { bindTabDrag } from './note-tab-drag.js';
import { saveViewRow } from './save-this.js';
import {
  addView,
  moveView,
  nameOf,
  putBack,
  removeView,
  saveAsNew,
  savedCount,
  saveView,
  setIcon,
  showView,
} from './note-view-jobs.js';
import { nameView, viewSign } from './note-tabs.js';
import { takeAll } from './note-views-held.js';
import { oneSign, region } from './region.js';
import { pinFor, togglePin } from './side-bar-pins.js';
import { startLine } from './start-page.js';
import { canChangeViews, canHaveViews, draftRow, isTable, openView, viewsOf } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteViewPanels', {
  rename: 'Rename',
  changeIcon: 'Change the icon',
  elsewhere: 'Show what another window changed',
  save: 'Save view',
  saveNew: 'Save as new view',
  putBack: 'Put it back',
  since: 'changed on {date}',
  nothing: 'nothing was changed',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  remove: 'Remove',
  alsoIn: { one: 'it is saved in {count} other place too', other: 'it is saved in {count} other places too' },
  pin: 'Pin to the side bar',
  unpin: 'Take it off the side bar',
  how: 'How should it look?',
  changed: 'changed',
  drag: 'Move “{name}”',
  useLayout: 'The picture of its layout',
  other: 'Any other emoji',
  use: 'Use it',
});
const DAY_MS = 86_400_000;
const EMOJI = '⭐ ❤️ 🔥 ✅ ⏰ 📅 💰 🧾 🏠 🌱 🔨 🎨 📌 📷 📦 🚚 👋 👩‍🔧 🎯 🧠 ⚠️ ❓ 🎉 🔒'.split(' ');

/** What can be done with a change. The rows are always there, so that nothing in the menu moves. */
function changeRows(ctx, id, view, row) {
  const isSame = !view.draft;
  const since = draftRow(ctx, id, view.id)?.updated_at;
  const isOld = since && Date.now() - Date.parse(since) > DAY_MS;
  const hint = isSame ? say('nothing') : isOld ? say('since', { date: region().dayOfInstant(since) }) : null;
  const show = () => (takeAll(ctx), ctx.loadStage());
  return [
    ...(ctx.local.isHeld ? [row('view-show', say('elsewhere'), show)] : []),
    row('view-save', say('save'), () => saveView(ctx), isSame, hint),
    row('view-save-new', say('saveNew'), () => saveAsNew(ctx)),
    row('view-put-back', say('putBack'), () => putBack(ctx), isSame),
  ];
}

function fillMenu(ctx, body) {
  const { doc, local, screen, ui } = ctx;
  const id = local.activeContainerId;
  const view = openView(ctx, id);
  const views = viewsOf(ctx, id);
  const at = views.indexOf(views.find((one) => one.id === view.id));
  const row = (key, label, run, disabled = false, hint = null) =>
    menuRow(doc, { key, label, hint, disabled, run: () => (screen.panels.close(), void run()) });
  const button = () => ui.tabRow.querySelector?.('[data-k="view-menu"]');
  // The row reads from the right in some languages, and then the next one is at the left.
  const isTurned = doc.defaultView?.getComputedStyle?.(ui.tabRow).direction === 'rtl';
  const [left, right] = isTurned ? [at + 1, at - 1] : [at - 1, at + 1];
  const count = savedCount(ctx, view);
  const usedIn = count > 0 ? say('alsoIn', { count }) : null;
  const isOut = (to) => to < 0 || to >= views.length;
  body.textContent = '';
  body.append(
    ...changeRows(ctx, id, view, row),
    row('view-rename', say('rename'), () => nameView(ctx, view.id)),
    row('view-icon', say('changeIcon'), () => screen.panels.open('view-icon', button())),
    ...(isTable(local.nodes.find((n) => n.id === id)) ? [] : [dataFromRow(ctx, button)]),
    saveViewRow(ctx, body, () => screen.panels.close()),
    row('view-start', ...startLine(ctx, id, view.id)),
    row('view-pin', say(pinFor(ctx, id, view.id) ? 'unpin' : 'pin'), () => togglePin(ctx, id, view.id)),
    row('view-left', say('moveLeft'), () => moveView(ctx, view.id, left), isOut(left)),
    row('view-right', say('moveRight'), () => moveView(ctx, view.id, right), isOut(right)),
    ...(view.isFirst ? [] : [row('view-remove', say('remove'), () => removeView(ctx), false, usedIn)]),
  );
}

function fillIcons(ctx, body) {
  const { doc, local, screen } = ctx;
  const { icon: now } = openView(ctx, local.activeContainerId);
  const set = (sign) => {
    screen.panels.close();
    void setIcon(ctx, sign);
  };
  const all = mk(doc, 'div', 'tk-view-signs');
  for (const sign of EMOJI)
    all.append(
      barButton(doc, { key: `sign-${sign}`, label: sign, text: sign, pressed: now === sign, run: () => set(sign) }),
    );
  const box = mk(doc, 'input', 'tk-nm-input');
  Object.assign(box, { type: 'text', maxLength: 16, autocomplete: 'off', placeholder: say('other') });
  box.dataset.k = 'sign-other';
  box.setAttribute('aria-label', say('other'));
  const take = () => oneSign(box.value) && set(oneSign(box.value));
  box.onkeydown = (ev) => ev.key === 'Enter' && !ev.isComposing && take();
  const line = mk(doc, 'div', 'tk-view-other');
  line.append(box, barButton(doc, { key: 'sign-use', label: say('use'), text: say('use'), run: take }));
  body.textContent = '';
  body.append(
    all,
    line,
    menuRow(doc, { key: 'sign-none', label: say('useLayout'), checked: !now, run: () => set(null) }),
  );
}

function fillList(ctx, body) {
  const { doc, local, screen } = ctx;
  const id = local.activeContainerId;
  const open = openView(ctx, id).id;
  body.textContent = '';
  for (const view of viewsOf(ctx, id)) {
    const name = nameOf(view);
    const line = mk(doc, 'div', 'tk-view-line');
    line.dataset.view = view.id;
    const layout = layoutName(view.draft?.layout ?? view.look.layout);
    const hint = [name === layout ? '' : layout, view.draft ? say('changed') : ''].filter(Boolean).join(', ');
    const run = () => (screen.panels.close(), showView(ctx, view.id));
    const row = menuRow(doc, { key: `views-${view.id}`, label: name, hint, checked: view.id === open, run });
    row.prepend(viewSign(doc, view));
    line.append(row);
    if (canChangeViews(ctx, id)) {
      const grip = mk(doc, 'span', 'tk-view-grip');
      grip.title = say('drag', { name });
      grip.append(icon(doc, 'move'));
      line.append(grip);
    }
    body.append(line);
  }
}

function fillAdd(ctx, body) {
  const { doc, local, screen } = ctx;
  const inside = new Set(
    local.placements.filter((p) => p.parent_id === local.activeContainerId && !p.deleted_at).map((p) => p.child_id),
  );
  const button = () => ctx.ui.tabRow.querySelector?.('[data-k="view-add"]');
  const isOfTable = isTable(local.nodes.find((n) => n.id === local.activeContainerId));
  if (!body.children.length)
    body.append(dataFromRow(ctx, button, { isNew: true }), mk(doc, 'p', 'tk-nm-note', say('how')));
  // A table always shows its own rows.
  body.children[0].hidden = isOfTable;
  renderLayoutPicker(ctx, body, {
    mode: null,
    only: isOfTable ? TABLE_LAYOUTS : null,
    nodes: local.nodes.filter((node) => inside.has(node.id)),
    choose: (layout) => {
      screen.panels.close();
      void addView(ctx, layout);
    },
  });
}

/** Each is filled when it opens, and again when the views change while it is open. */
export function bindViewPanels(ctx, screen) {
  const { body, fill } = screen;
  const when = (run) => () => canChangeViews(ctx, ctx.local.activeContainerId) && run();
  const whenAny = (run) => () => canHaveViews(ctx, ctx.local.activeContainerId) && run();
  Object.assign(fill, {
    view: when(() => fillMenu(ctx, body.view)),
    views: whenAny(() => fillList(ctx, body.views)),
    'view-icon': when(() => fillIcons(ctx, body['view-icon'])),
    'add-view': when(() => fillAdd(ctx, body['add-view'])),
  });
  bindDataFrom(ctx, screen);
  bindTabDrag(ctx, body.views, { isAcross: false, handle: '.tk-view-grip' });
}
