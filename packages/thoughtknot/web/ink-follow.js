// One effect that starts with another one, or after it (#3402). The rules are in docs/design/ink-effects.md. The start of
// an effect is always stored as a time. This works it out again when what it follows has moved.

export const FOLLOWS = Object.freeze(['with', 'after']);

export const isFollow = (raw) =>
  Boolean(raw) &&
  typeof raw === 'object' &&
  Object.keys(raw).length === 2 &&
  typeof raw.id === 'string' &&
  raw.id.length > 0 &&
  raw.id.length <= 100 &&
  FOLLOWS.includes(raw.how);

const followOf = ({ props }) => (isFollow(props?.ink?.follows) ? props.ink.follows : null);
const withId = (effects, id) => effects.find((one) => one.cues.some((cue) => cue.id === id)) ?? null;

/** What an effect follows, and which of its changes does so. The whole effect goes along, so one of them counts. */
function leaderOf(effects, effect) {
  for (const cue of effect.cues) {
    const follow = followOf(cue);
    const leader = follow && withId(effects, follow.id);
    if (leader && leader !== effect) return { cue, leader, how: follow.how };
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

/** When a change starts that follows this effect. */
export const startBy = (leader, how) => Math.round(how === 'with' ? leader.at : leader.end);

/** How far an effect is from where it should start. None can start before the timeline does. */
function offBy(effects, effect) {
  const its = leaderOf(effects, effect);
  if (!its || reaches(effects, effect, effect)) return 0;
  return Math.max(-effect.at, startBy(its.leader, its.how) - its.cue.at_ms);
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
  for (const cue of next) {
    const old = was.get(cue.id);
    const follow = followOf({ props: propsOf(cue) });
    const leader = follow && withId(effects, follow.id);
    if (!old || !leader || old.at_ms === cue.at_ms || cue.at_ms === startBy(leader, follow.how)) continue;
    const before = followOf({ props: propsOf(old) });
    const isSame = before?.id === follow.id && before.how === follow.how;
    if (isSame) patch(cue, { props_json: withoutFollow(propsOf(cue)) });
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
