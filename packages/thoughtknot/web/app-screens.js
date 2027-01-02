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
  dashboard: 'Dashboard',
  rightNow: 'Right now',
  dueNext: 'Due next',
  inNumbers: 'In numbers',
  plan: 'Plan',
  timeline: 'Timeline',
  board: 'Board',
  calendar: 'Calendar',
  priorities: 'Priorities',
  workload: 'Workload',
  overTime: 'Targets over time',
  links: 'What needs what',
  tasks: 'All work',
  governance: 'Governance',
  decisions: 'Decisions',
  riskMatrix: 'Risks',
  riskLinks: 'What they touch',
  limits: 'Limits',
  questions: 'Questions',
  log: 'Risks and issues',
  references: 'References',
  sources: 'Sources',
  byKind: 'By kind',
  terms: 'Terms',
  people: 'People',
  watchers: 'Watchers',
  latest: 'Latest',
  byStatus: 'By status',
});

const SCREEN = '*screen:';
export const isScreen = (id) => String(id ?? '').startsWith(SCREEN);
export const STRATEGY = `${SCREEN}strategy`;
/** These show in the side bar also with nothing in them. */
export const ALWAYS = Object.freeze([STRATEGY, `${SCREEN}references`, `${SCREEN}watchers`]);

const by = (field, part = null) => ({ field: `*fact:${field}`, part });
const down = (field) => ({ ...by(field), down: true });

/** What people do from day to day. */
const WORK = ['now', 'goals', 'issues'];
const table = (kinds, facts, sort = []) => ({
  ...{ layout: 'table', from: liveOf(kinds), sort },
  columns: facts.map((key) => `*fact:${key}`),
});

/** What can need the user today. */
const DAY = ['now', 'recurring_items', 'goals', 'risks', 'issues', 'situations', 'decisions', 'questions'];
const OVER = ['done', 'closed', 'resolved', 'accepted', 'superseded', 'rejected', 'answered', 'archived'];
/** What is not finished. One without a status counts as open. */
const OPEN = { any: false, rules: OVER.map((value) => ({ ...by('status'), op: 'isnot', value })) };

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
  [`${SCREEN}dashboard`]: {
    name: 'dashboard',
    icon: 'board',
    tools: [],
    views: {
      rightNow: {
        layout: 'board',
        from: liveOf(DAY),
        group: by('kind'),
        sort: [{ ...by('due'), down: false }],
        filter: OPEN,
      },
      dueNext: {
        // A goal has a target date, and the work for it a due date.
        ...table(
          DAY,
          ['due', 'target_date', 'kind', 'status', 'owner', 'priority', 'severity'],
          [
            { ...by('due'), down: false },
            { ...by('target_date'), down: false },
          ],
        ),
        filter: OPEN,
      },
      inNumbers: {
        layout: 'pivot',
        from: liveOf(DAY),
        pivot: { down: '*fact:kind', across: '*fact:status', of: 'items', how: 'count' },
      },
    },
  },
  [`${SCREEN}plan`]: {
    name: 'plan',
    icon: 'schedule',
    tools: ['workBack'],
    views: {
      timeline: {
        ...{ layout: 'schedule', from: liveOf(['schedule', 'plans', 'goals']) },
        dates: { start: '*fact:start_date', end: '*fact:target_date' },
      },
      board: { layout: 'board', from: liveOf(WORK), group: by('status') },
      calendar: {
        ...{ layout: 'calendar', from: liveOf(['now', 'recurring_items']) },
        dates: { start: '*fact:due', end: null },
      },
      priorities: {
        ...{ layout: 'matrix', from: liveOf(['now', 'goals']) },
        matrix: { kind: 'fields', x: '*fact:effort', y: '*fact:impact' },
      },
      workload: {
        ...{ layout: 'pivot', from: liveOf(WORK) },
        pivot: { down: '*fact:owner', across: '*fact:status', of: 'items', how: 'count' },
      },
      overTime: {
        ...{ layout: 'chart', from: liveOf(['goals', 'schedule', 'plans']) },
        measures: { style: 'line', size: 'items', by: '*fact:target_date', how: 'sofar' },
      },
      links: { layout: 'network', from: liveOf(['outcomes', 'schedule', ...WORK]) },
      tasks: table(WORK, ['status', 'owner', 'due', 'priority', 'kind'], [{ ...by('due'), down: false }]),
    },
  },
  [`${SCREEN}governance`]: {
    name: 'governance',
    icon: 'steps',
    tools: [],
    views: {
      decisions: table(['decisions'], ['status', 'decided_at', 'owner', 'why'], [down('decided_at')]),
      riskMatrix: {
        ...{ layout: 'matrix', from: liveOf(['risks']) },
        matrix: { kind: 'fields', x: '*fact:likelihood', y: '*fact:severity' },
      },
      riskLinks: { layout: 'network', from: liveOf(['risks', 'issues', 'goals', 'outcomes']) },
      log: table(['risks', 'issues'], ['kind', 'severity', 'status', 'owner', 'mitigation'], [down('severity')]),
      limits: table(['outcome_specs'], ['kind.need', 'threshold', 'current', 'status', 'flex_lever']),
      questions: { layout: 'board', from: liveOf(['questions']), group: by('status') },
    },
  },
  [`${SCREEN}references`]: {
    name: 'references',
    icon: 'list',
    tools: ['addSource'],
    views: {
      sources: table(['sources'], ['ref_type', 'issuer', 'doc_date'], [down('doc_date')]),
      byKind: { layout: 'board', from: liveOf(['sources']), group: by('ref_type') },
      terms: table(['glossary'], ['category', 'definition']),
      people: table(['people'], ['role', 'summary']),
    },
  },
  [`${SCREEN}watchers`]: {
    name: 'watchers',
    icon: 'bell',
    tools: ['watchers'],
    views: {
      latest: table(['feeds'], ['status', 'channel', 'summary'], [{ ...by('status'), down: false }]),
      byStatus: { layout: 'board', from: liveOf(['feeds']), group: by('status') },
    },
  },
};

export const SCREEN_IDS = Object.freeze(Object.keys(SCREENS));
export const screenTitle = (id) => (Object.hasOwn(SCREENS, id) ? say(SCREENS[id].name) : null);
/** Every kind that a screen shows, for whether there is anything to show in it. */
export const screenSources = (id) => Object.values(SCREENS[id]?.views ?? {}).map(({ from }) => from);
/** The name of its picture in the side bar. */
export const screenIcon = (id) => SCREENS[id]?.icon ?? 'hierarchy';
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
