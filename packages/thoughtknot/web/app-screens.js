// The screens of the app that are made of its own parts (#3930), such as Strategy: a note that the app keeps up to date, with a
// tab for each way to look. It is written here and stored nowhere, so nobody has to set it up, and a newer app brings a newer
// one. What the user tries in it stays while the app is open. "Make my own copy" makes a note of it, with the same tabs.

import { liveOf } from './live-search.js';
import { wordsFor } from './words.js';

const say = wordsFor('appScreens', {
  strategy: 'Strategy',
  map: 'Map',
  hill: 'Hill',
  situations: 'Situations',
  connections: 'Connections',
  scores: 'Scores',
  records: 'Records',
});

const SCREEN = '*screen:';
export const isScreen = (id) => String(id ?? '').startsWith(SCREEN);
export const STRATEGY = `${SCREEN}strategy`;

const by = (field, part = null) => ({ field: `*fact:${field}`, part });
const down = (field) => ({ ...by(field), down: true });

/** Each with its tabs, by the key of the name. The first tab is the one that opens. */
const SCREENS = {
  [STRATEGY]: {
    name: 'strategy',
    tools: ['workBack', 'draftGoals', 'whatIf'],
    views: {
      map: {
        layout: 'hierarchy',
        from: liveOf(['strategic_goals', 'outcomes', 'outcome_specs', 'goals']),
      },
      hill: { layout: 'hill', from: liveOf(['goals']), measures: { hill: '*fact:hill_pos' } },
      situations: {
        ...{ layout: 'board', from: liveOf(['situations', 'issues', 'risks']) },
        ...{ group: by('severity'), sort: [down('severity')] },
      },
      connections: {
        layout: 'network',
        from: liveOf(['strategic_goals', 'outcomes', 'goals', 'schedule', 'risks', 'issues', 'people']),
      },
      scores: {
        layout: 'table',
        from: liveOf(['strategic_goals', 'outcomes', 'outcome_specs']),
        columns: ['score', 'kind', 'kind.need', 'baseline', 'current', 'threshold', 'status', 'flex_lever'].map(
          (key) => `*fact:${key}`,
        ),
        sort: [{ ...by('score'), down: false }],
      },
      records: {
        layout: 'table',
        from: liveOf([
          ...['strategic_goals', 'outcomes', 'objectives', 'goals'],
          ...['now', 'risks', 'issues', 'situations'],
        ]),
        columns: ['kind', 'status', 'owner', 'priority', 'severity', 'summary'].map((key) => `*fact:${key}`),
        sort: [{ ...by('kind'), down: false }],
      },
    },
  },
};

export const SCREEN_IDS = Object.freeze(Object.keys(SCREENS));
export const screenTitle = (id) => (Object.hasOwn(SCREENS, id) ? say(SCREENS[id].name) : null);
/** What can be done from a screen, as the keys of its buttons. */
export const screenTools = (id) => SCREENS[id]?.tools ?? [];
/** A screen as a place to go back to, or null. */
export const screenPlace = (id) => (screenTitle(id) ? { id, title: screenTitle(id) } : null);

/** A screen as a note. It is no stored one, so nothing that changes a note can change it. */
export const screenNote = (id) =>
  Object.hasOwn(SCREENS, id)
    ? { id, role: 'container', kind: 'app_screen', title: screenTitle(id), default_layout: 'flow', _virtual: true }
    : null;

/** The note that is open, also where that is a screen, which is in no list of stored notes. */
export const noteOpen = ({ nodes, activeContainerId: id }) => nodes.find((n) => n.id === id) ?? screenNote(id);

/** Adds the screens to the notes that can be opened. */
export function addScreens(nodesById) {
  for (const id of SCREEN_IDS) nodesById.set(id, screenNote(id));
}

/** The tabs of a screen, as `note-views.js` reads those of a note. The first has the id that the first one of any note has. */
export function screenViews(id, first) {
  return Object.entries(SCREENS[id]?.views ?? {}).map(([key, look], nth) => ({
    ...{ id: nth === 0 ? first : `${id}|${key}`, row: null, isFirst: nth === 0, isBuiltIn: true },
    ...{ name: say(key), icon: null, at: nth, nth, look },
  }));
}
