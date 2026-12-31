// Putting drawings and items in a group on the timeline (#3402), so that they move, come and go as one. What goes in is
// picked in the panel, from a list of all that is on the note, so it works with a finger and with keys as well.

import { goInside, goOutside, ownOf } from './group-clocks.js';
import { groupOf, readGroups, takenApart, withMember, withoutMember } from './ink-groups.js';
import { renderClock } from './note-group-clock.js';
import { barButton, mk } from './note-screen-menus.js';
import { newId } from './note-timeline-data.js';
import { effectName } from './note-timeline-fx.js';
import { choose, drawingsHere, titleOf } from './note-timeline-ink.js';
import { bindTyping } from './note-timeline-typed.js';
import { parseCueProps } from './timeline-engine.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-groups', {
  start: 'Group with…',
  startLong: 'Put this in a group with something else',
  members: 'In the group',
  change: 'What is in it',
  added: '{name}: "{title}" at {time}.',
  about: 'What the effect is for',
  only: 'Only {title}',
  name: 'Name of the group',
  ungroup: 'Ungroup',
  done: 'Grouped. They move and change as one.',
  apart: 'Taken apart. Its effects stay.',
  taken: '{title} is in another group',
  none: 'There is nothing else on this note to group it with.',
});

/** What is said when an effect goes on a group. It is about more than ink there. */
export const groupDone = (name, { title, time }) => say('added', { name: effectName(name), title, time });

/** Puts new effects on a group. An effect always has a note, and here that is the one with the timeline. */
export const onGroup = (tl, group, create) => ({
  create: create.map((cue) => ({
    ...cue,
    target_node_id: tl.noteId,
    props_json: { ...cue.props_json, ink: { ...cue.props_json.ink, group } },
  })),
});

/** The groups that effects are about. */
const inUse = (cues) => new Set(cues.map((cue) => parseCueProps(cue.props_json).ink?.group).filter(Boolean));

/** What can be in a group: the items of the note itself, and the drawings on it. */
function membersHere(ctx) {
  const { local } = ctx;
  const items = local.placements
    .filter((p) => !p.deleted_at && p.parent_id === local.activeContainerId)
    .sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0))
    .map((p) => local.nodes.find((node) => node.id === p.child_id))
    .filter((node) => node && node.kind !== 'ink')
    .map((node) => node.id);
  return [...drawingsHere(ctx), ...new Set(items)].map((id) => ({ id, title: titleOf(ctx, id) || untitled() }));
}

function renderMembers(ctx, tl, { id, group }) {
  const { doc } = ctx;
  const all = membersHere(ctx).filter((one) => one.id !== id);
  const box = mk(doc, 'div', 'tk-tl-choices');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', say('members'));
  box.append(mk(doc, 'span', 'tk-tl-label', say('members')));
  if (all.length === 0) box.append(mk(doc, 'span', 'tk-tl-hint', say('none')));
  for (const one of all) {
    const isIn = Boolean(group?.of.includes(one.id));
    const other = isIn ? null : groupOf(tl.data.groups, one.id);
    const run = () => {
      // What is chosen stands for the group from now on.
      if (!isIn) tl.wants = null;
      void tl.change(
        (now) => {
          const { deltas, all: cues } = now;
          const own = groupOf(now.groups, isIn ? one.id : id);
          if (isIn) {
            const groups = withoutMember(deltas.groups, one.id, inUse(cues));
            if (!groups) return null;
            // What goes on alone has no time of the group to run on any more.
            const ids = own.of.length > 2 ? [one.id] : null;
            return { set: { groups }, cues: { update: goOutside(now, own.id, { now: tl.now(), ids }) } };
          }
          const groups = withMember(deltas.groups, { id, add: one.id, newId });
          const isInside = groups && own && ownOf(own);
          if (!isInside) return groups && { set: { groups } };
          const { from, update } = goInside({ ...now, groups: readGroups(groups) }, own.id, [one.id]);
          // It begins with what is first in it now.
          const isEarlier = ownOf(own).how !== 'press' && from < ownOf(own).at;
          const begun = (each) => (each.id === own.id ? { ...each, own: { ...each.own, at: from } } : each);
          return { set: { groups: isEarlier ? groups.map(begun) : groups }, cues: { update } };
        },
        isIn ? null : say('done'),
      );
    };
    const button = barButton(doc, {
      key: `tl-in-${one.id}`,
      label: other ? say('taken', { title: one.title }) : one.title,
      text: one.title,
      pressed: isIn,
      run,
    });
    button.disabled = Boolean(other);
    box.append(button);
  }
  return box;
}

/** The rows about groups for what is chosen. The button that starts a group goes with the other `buttons`. */
export function renderGroup(ctx, tl, item, buttons) {
  const { doc } = ctx;
  if (!ctx.userApi()) return [];
  const own = item.member ?? item;
  const group = tl.data.groups.get(item.isGroup ? item.id : groupOf(tl.data.groups, own.id)?.id);
  const row = mk(doc, 'div', 'tk-tl-part');
  const open = () => {
    tl.isGrouping = tl.isGrouping === own.id ? null : own.id;
    tl.redraw();
  };
  if (!group) {
    const isOpen = tl.isGrouping === own.id;
    const words = { label: say('startLong'), text: say('start') };
    buttons.append(barButton(doc, { key: 'tl-group', ...words, pressed: isOpen, run: open }));
    return isOpen ? [renderMembers(ctx, tl, { id: own.id, group: null })] : [];
  }
  const seg = mk(doc, 'div', 'tk-tl-choices');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('about'));
  const pick = (id) => () => {
    tl.picked = null;
    choose(ctx, id);
  };
  const button = (key, text, pressed, run) => barButton(doc, { key, label: text, text, pressed, run });
  seg.append(
    button('tl-group-all', titleOf(ctx, group.id), Boolean(item.isGroup), pick(group.id)),
    button('tl-group-one', say('only', { title: own.title }), !item.isGroup, pick(own.id)),
  );
  row.append(seg);
  if (!item.isGroup) return [row];
  const name = mk(doc, 'input', 'tk-tl-input');
  Object.assign(name, { placeholder: titleOf(ctx, group.id), dir: 'auto' });
  name.dataset.k = 'tl-group-name';
  name.setAttribute('aria-label', say('name'));
  bindTyping(ctx, tl, name, { what: 'group', id: group.id, saved: group.name ?? '' });
  name.onkeydown = (ev) => {
    if (ev.key === 'Enter') name.blur();
  };
  row.append(name);
  if (group.apart) return [row];
  const clockRows = renderClock(ctx, tl, group);
  const ungroup = () => {
    Object.assign(tl, { wants: null, isGrouping: null });
    void tl.change(
      (now) => ({
        set: { groups: takenApart(now.deltas.groups, group.id, inUse(now.all)) },
        cues: { update: goOutside(now, group.id, { now: tl.now() }) },
      }),
      say('apart'),
    );
  };
  row.append(
    button('tl-group-change', say('change'), tl.isGrouping === own.id, open),
    barButton(doc, { key: 'tl-ungroup', label: say('ungroup'), text: say('ungroup'), run: ungroup }),
  );
  return [row, ...clockRows, ...(tl.isGrouping === own.id ? [renderMembers(ctx, tl, { id: own.id, group })] : [])];
}
