// Putting drawings and items in a group on the timeline (#3402), so that they move, come and go as one. What goes in is
// picked in the panel, from a list of all that is on the note, so it works with a finger and with keys as well.

import { canHaveClock, clockFor, goInside, goOutside, ownOf } from './group-clocks.js';
import { groupOf, groupsRound, insideGroup, readGroups, takenApart, withMember, withoutMember } from './ink-groups.js';
import { renderClock } from './note-group-clock.js';
import { barButton, mk } from './note-screen-menus.js';
import { newId } from './note-timeline-data.js';
import { effectName } from './note-timeline-fx.js';
import { choose, drawingsHere, titleOf } from './note-timeline-ink.js';
import { showsOthers } from './note-views.js';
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
  const items = (showsOthers(local, local.activeContainerId) ? [] : local.placements)
    .filter((p) => !p.deleted_at && p.parent_id === local.activeContainerId)
    .sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0))
    .map((p) => local.nodes.find((node) => node.id === p.child_id))
    .filter((node) => node && node.kind !== 'ink')
    .map((node) => node.id);
  return [...drawingsHere(ctx), ...new Set(items)].map((id) => ({ id, title: titleOf(ctx, id) || untitled() }));
}

const withInside = (groups, id) => [id, ...(groups.has(id) ? insideGroup(groups, id) : [])];

/** What is in `group`, and what else can go in it. Something in another group goes in with all of that group. */
function choicesFor(ctx, { id, group }) {
  const { groups } = ctx.timeline.data;
  const isIn = (one) => Boolean(group?.has.includes(one));
  const round = groupsRound(groups, id).map((one) => one.id);
  const isTimed = ownOf(group) !== null || clockFor(groups, id) !== null;
  const hasTime = (one) => [one, ...insideGroup(groups, one)].some((each) => ownOf(groups.get(each)));
  const others = [...groups.values()]
    .filter((one) => !one.apart && !round.includes(one.id))
    .filter((one) => isIn(one.id) || (!groupOf(groups, one.id) && !(isTimed && hasTime(one.id))))
    .map((one) => ({ id: one.id, title: titleOf(ctx, one.id) }));
  const loose = membersHere(ctx).filter((one) => isIn(one.id) || !groupOf(groups, one.id));
  return [...others, ...loose].filter((one) => one.id !== id).map((one) => ({ ...one, isIn: isIn(one.id) }));
}

/** `id` is what stays in the group, or what the new group is for. */
function renderMembers(ctx, tl, { id, group }) {
  const { doc } = ctx;
  const all = choicesFor(ctx, { id, group });
  const box = mk(doc, 'div', 'tk-tl-choices');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', say('members'));
  box.append(mk(doc, 'span', 'tk-tl-label', say('members')));
  if (all.length === 0) box.append(mk(doc, 'span', 'tk-tl-hint', say('none')));
  for (const one of all) {
    const { isIn } = one;
    const run = () => {
      // What is chosen stands for the group from now on.
      if (!isIn) tl.wants = null;
      void tl.change(
        (now) => {
          const { deltas, all: cues } = now;
          const own = groupOf(now.groups, isIn ? one.id : id);
          // The time that it runs on is that of this group, or of one round it.
          const timed = own && now.groups.get(ownOf(own) ? own.id : clockFor(now.groups, own.id));
          if (isIn) {
            const groups = withoutMember(deltas.groups, one.id, inUse(cues));
            if (!groups || !timed) return groups && { set: { groups } };
            // What is not in there any more has no time of the group to run on.
            const after = readGroups(groups);
            const left = new Set(after.has(timed.id) && !after.get(timed.id).apart ? withInside(after, timed.id) : []);
            // Effects on a group that is no more stay with what is left of it.
            const isLeft = (each) => left.has(each) || after.get(each)?.of.every((its) => left.has(its));
            // One that was ungrouped before can still have effects on that time.
            const apart = [...now.groups.values()].filter((each) => each.apart).map((each) => each.id);
            const ids =
              left.size > 0 ? [...withInside(now.groups, timed.id), ...apart].filter((each) => !isLeft(each)) : null;
            return { set: { groups }, cues: { update: goOutside(now, timed.id, { now: tl.now(), ids }) } };
          }
          const groups = withMember(deltas.groups, { id, add: one.id, newId });
          if (!groups || !timed) return groups && { set: { groups } };
          const next = { ...now, groups: readGroups(groups) };
          const { from, update } = goInside(next, timed.id, withInside(now.groups, one.id));
          // It begins with what is first in it now.
          const isEarlier = ownOf(timed).how !== 'press' && from < ownOf(timed).at;
          const begun = (each) => (each.id === timed.id ? { ...each, own: { ...each.own, at: from } } : each);
          return { set: { groups: isEarlier ? groups.map(begun) : groups }, cues: { update } };
        },
        isIn ? null : say('done'),
      );
    };
    const button = barButton(doc, {
      key: `tl-in-${one.id}`,
      label: one.title,
      text: one.title,
      pressed: isIn,
      run,
    });
    box.append(button);
  }
  return box;
}

/** The rows about groups for what is chosen. The button that starts a group goes with the other `buttons`. */
export function renderGroup(ctx, tl, item, buttons) {
  const { doc } = ctx;
  if (!ctx.userApi()) return [];
  const own = item.member ?? item;
  const { groups } = tl.data;
  const group = groups.get(item.isGroup ? item.id : groupOf(groups, own.id)?.id);
  const row = mk(doc, 'div', 'tk-tl-part');
  const open = (id) => () => {
    tl.isGrouping = tl.isGrouping === id ? null : id;
    tl.redraw();
  };
  /** The button that starts a group round something, and what can go in it. */
  const start = (id) => {
    const isOpen = tl.isGrouping === id;
    const words = { label: say('startLong'), text: say('start') };
    buttons.append(barButton(doc, { key: 'tl-group', ...words, pressed: isOpen, run: open(id) }));
    return isOpen ? [renderMembers(ctx, tl, { id, group: null })] : [];
  };
  if (!group) return start(own.id);
  const seg = mk(doc, 'div', 'tk-tl-choices');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('about'));
  const pick = (id) => () => {
    tl.picked = null;
    choose(ctx, id);
  };
  const button = (key, text, pressed, run) => barButton(doc, { key, label: text, text, pressed, run });
  // The one round all of it comes first.
  const round = group.apart ? [group] : groupsRound(groups, own.id).reverse();
  seg.append(
    ...round.map((one, i) =>
      button(i === 0 ? 'tl-group-all' : `tl-group-${i}`, titleOf(ctx, one.id), item.id === one.id, pick(one.id)),
    ),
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
  const clockRows = canHaveClock(groups, group.id) ? renderClock(ctx, tl, group) : [];
  const change = `in/${group.id}`;
  // What is chosen stays in it, or the group that has it.
  const stays = [own.id, ...round.map((one) => one.id)].find((id) => group.has.includes(id)) ?? group.has[0];
  // It stays open when the first thing makes it a group.
  const isOpen = [change, stays].includes(tl.isGrouping);
  const starts = round[0] === group ? start(group.id) : [];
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
    button('tl-group-change', say('change'), isOpen, () => {
      tl.isGrouping = isOpen ? null : change;
      tl.redraw();
    }),
    barButton(doc, { key: 'tl-ungroup', label: say('ungroup'), text: say('ungroup'), run: ungroup }),
  );
  const inIt = isOpen ? [renderMembers(ctx, tl, { id: stays, group })] : [];
  return [row, ...clockRows, ...inIt, ...starts];
}
