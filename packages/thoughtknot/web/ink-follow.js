// One effect that starts with another one, or after it (#3402). The rules are in docs/design/ink-effects.md. The start of
// an effect is always stored as a time. This works it out again when what it follows has moved.

import { isFollow, takesIn } from './ink-effect.js';

const endOf = (cue) => cue.at_ms + takesIn(cue, cue.props);
const followOf = ({ props }) => (isFollow(props?.ink?.follows) ? props.ink.follows : null);
const withId = (effects, id) => effects.find((one) => one.cues.some((cue) => cue.id === id)) ?? null;
const cueWith = (effect, id) => effect.cues.find((cue) => cue.id === id);

/** What an effect follows, and which of its changes does so. The whole effect goes along, so one of them counts. */
export function leaderOf(effects, effect) {
  for (const cue of effect.cues) {
    const follow = followOf(cue);
    const leader = follow && withId(effects, follow.id);
    if (leader && leader !== effect) return { cue, leader, ...follow };
  }
  return null;
}

/** Whether an effect gets to another one, or to itself, by what it follows. */
function reaches(effects, from, to) {
  const seen = new Set();
  let at = leaderOf(effects, from)?.leader;
  while (at && !seen.has(at)) {
    if (at === to) return true;
    seen.add(at);
    at = leaderOf(effects, at)?.leader;
  }
  return false;
}

/** The effects that this one can follow: not itself, and none that follows it. */
export const canFollow = (effects, effect) => effects.filter((one) => one !== effect && !reaches(effects, one, effect));

/** The change in an effect that counts for one that follows it: its first, or the one that is done last. */
export const leadOf = (effect, how) =>
  how === 'with' ? effect.cues[0] : effect.cues.reduce((last, cue) => (endOf(cue) > endOf(last) ? cue : last));

/** When a change starts that follows this one. */
export const startBy = (cue, how) => Math.round(how === 'with' ? cue.at_ms : endOf(cue));

/** How far an effect is from where it should start. None can start before the timeline does. */
function offBy(effects, effect) {
  const its = leaderOf(effects, effect);
  if (!its || reaches(effects, effect, effect)) return 0;
  return Math.max(-effect.at, startBy(cueWith(its.leader, its.id), its.how) - its.cue.at_ms);
}

/** Whether it, or anything that it follows in turn, has still to be put right. */
const isLate = (effects, effect) =>
  offBy(effects, effect) !== 0 ||
  (!reaches(effects, effect, effect) &&
    Boolean(leaderOf(effects, effect)) &&
    isLate(effects, leaderOf(effects, effect).leader));

const withoutFollow = ({ ink, ...props }) => {
  const { follows: _follows, ...rest } = ink;
  return { ...props, ink: rest };
};

/** Lets an effect start with another one or after it, or at a time of its own when `leader` is null. All of it goes along. */
export const follows = (effect, leader, how) =>
  effect.cues
    .map((cue, i) => {
      const { ink, ...props } = withoutFollow(cue.props);
      const its = leader && i === 0 ? { follows: { id: leadOf(leader, how).id, how } } : {};
      return { cue, props_json: { ...props, ink: { ...ink, ...its } } };
    })
    .map(({ cue, props_json }) => ({ id: cue.id, expected_rev: cue.rev, patch: { props_json } }));

/**
 * What to save for the changes on a timeline, with everything that has to go along. One that is moved to another time by
 * hand follows nothing any more, and neither does a copy. One whose leader is gone stays where it is.
 */
export function withFollowers(cues, change, effectsIn) {
  const gone = new Set((change.delete ?? []).map((one) => one.id));
  const patches = new Map((change.update ?? []).map((one) => [one.id, one.patch]));
  const propsOf = (cue) => effectsIn([cue])[0].cues[0].props;
  const create = change.create?.map((cue) => {
    const props = propsOf({ id: '', ...cue });
    return props.ink?.follows ? { ...cue, props_json: withoutFollow(props) } : cue;
  });
  const next = [
    ...cues.filter((cue) => !gone.has(cue.id)).map((cue) => ({ ...cue, ...patches.get(cue.id) })),
    ...(create ?? []).map((cue, i) => ({ ...cue, id: `new-${i}` })),
  ];
  const patch = (cue, more) => {
    Object.assign(cue, more);
    patches.set(cue.id, { ...patches.get(cue.id), ...more });
  };
  const was = new Map(cues.map((cue) => [cue.id, cue]));

  let effects = effectsIn(next);
  // All of an effect counts for one that follows it. So when another of its changes is the first or the last one now, that
  // is the one to follow. Bars that are only joined or split move nothing.
  const before = effectsIn(cues);
  for (const cue of next) {
    const follow = followOf({ props: propsOf(cue) });
    const bar = follow && withId(before, follow.id);
    const now = bar && effects.find((one) => one.id === bar.id);
    if (!now || !now.cues.every(({ id }) => cueWith(bar, id))) continue;
    const { id, how } = follow;
    const wasLead = startBy(cueWith(bar, id), how) === startBy(leadOf(bar, how), how);
    const lead = leadOf(now, how);
    if (!wasLead || (cueWith(now, id) && startBy(cueWith(now, id), how) === startBy(lead, how))) continue;
    const props = propsOf(cue);
    patch(cue, { props_json: { ...props, ink: { ...props.ink, follows: { id: lead.id, how } } } });
  }
  effects = effectsIn(next);
  for (const cue of next) {
    const old = was.get(cue.id);
    const follow = followOf({ props: propsOf(cue) });
    const leader = follow && withId(effects, follow.id);
    if (!old || !leader || old.at_ms === cue.at_ms || cue.at_ms === startBy(cueWith(leader, follow.id), follow.how))
      continue;
    const before = followOf({ props: propsOf(old) });
    const isSame = before?.id === follow.id && before.how === follow.how;
    if (isSame) patch(cue, { props_json: withoutFollow(propsOf(cue)) });
  }

  // An effect goes along as a whole, so only one of its changes can follow, and none can follow one beside it. The one that
  // was chosen just now stays.
  effects = effectsIn(next);
  for (const effect of effects.filter((one) => one.cues.length > 1)) {
    const all = effect.cues.filter((cue) => followOf(cue));
    const isNew = (cue) => JSON.stringify(followOf({ props: was.has(cue.id) && propsOf(was.get(cue.id)) })) !== JSON.stringify(followOf(cue)); // prettier-ignore
    const isOut = (cue) => withId(effects, followOf(cue).id) !== effect;
    const kept = all.find((cue) => isNew(cue) && isOut(cue)) ?? all.find(isOut);
    for (const { id } of all.filter((cue) => cue !== kept)) {
      const cue = next.find((one) => one.id === id);
      patch(cue, { props_json: withoutFollow(propsOf(cue)) });
    }
  }

  // Each round puts one effect right, from the leaders on. What goes round in a circle is left alone.
  for (let round = 0; round <= next.length; round++) {
    effects = effectsIn(next);
    const late = effects.find((one) => offBy(effects, one) !== 0 && !isLate(effects, leaderOf(effects, one).leader));
    if (!late) break;
    const by = offBy(effects, late);
    for (const { id } of late.cues) {
      const cue = next.find((one) => one.id === id);
      patch(cue, { at_ms: cue.at_ms + by });
    }
  }
  const update = [...patches]
    .filter(([id]) => was.has(id))
    .map(([id, one]) => ({ id, expected_rev: was.get(id).rev, patch: one }));
  return { ...change, ...(create && { create }), ...(update.length > 0 && { update }) };
}
