// The names that come with the data (#3470): of screens, of kinds of records with their fields and choices, and of the money
// calculations. The registries and the server keep them in English, for storing, for comparing and for assistants. Here
// they get the user's language when they are drawn. A name that is not one of the app's own comes back as it was.
//
//   kindName('Goals')      choiceName('in_progress')      withSign(screenName, '🧭 Strategy')
import { wordsFor } from './words.js';

const screens = wordsFor('screens', {
  dashboard: 'Dashboard',
  strategy: 'Strategy',
  planExecute: 'Plan & Execute',
  finance: 'Finance',
  governance: 'Governance',
  research: 'Research',
  references: 'References',
  watchers: 'Watchers',
  publish: 'Publish',
  review: 'Review',
  history: 'History',
  allNotesContainers: 'All Notes & Containers',
  fullMission: 'Full Mission',
});

const kinds = wordsFor('kinds', {
  topics: 'Topics',
  notesItems: 'Notes & Items',
  relations: 'Relations',
  questions: 'Questions',
  plans: 'Plans',
  references: 'References',
  reviews: 'Reviews',
  boardElements: 'Board Elements',
  layout: 'Layout',
  pages: 'Pages',
  containers: 'Containers',
  comments: 'Comments',
  outputs: 'Outputs',
  decisions: 'Decisions',
  feedback: 'Feedback',
  signals: 'Signals',
  provenance: 'Provenance',
  placements: 'Placements',
  sections: 'Sections',
  liveLists: 'Live Lists',
  recipes: 'Recipes',
  layouts: 'Layouts',
  templates: 'Templates',
  captures: 'Captures',
  highlights: 'Highlights',
  copies: 'Copies',
  missions: 'Missions',
  now: 'Now',
  outcomes: 'Outcomes',
  objectives: 'Objectives',
  strategy: 'Strategy',
  outcomeSpecs: 'Outcome Specs',
  recurring: 'Recurring',
  schedule: 'Schedule',
  spend: 'Spend',
  oneOffSpend: 'One-Off Spend',
  assets: 'Assets',
  contracts: 'Contracts',
  people: 'People',
  glossary: 'Glossary',
  risks: 'Risks',
  issues: 'Issues',
  situations: 'Situations',
  pagePresets: 'Page Presets',
  files: 'Files',
  journal: 'Journal',
  goals: 'Goals',
  entities: 'Entities',
});

const fields = wordsFor('kindFields', {
  name: 'Name',
  description: 'Description',
  status: 'Status',
  layout: 'Layout',
  chrome: 'Chrome',
  nesting: 'Nesting',
  tags: 'Tags',
  kind: 'Kind',
  note: 'Note',
  trust: 'Trust',
  sourceUrl: 'Source URL',
  label: 'Label',
  from: 'From',
  to: 'To',
  why: 'Why',
  routing: 'Routing',
  question: 'Question',
  answer: 'Answer',
  priority: 'Priority',
  title: 'Title',
  owner: 'Owner',
  summary: 'Summary',
  targetDate: 'Target Date',
  refType: 'Ref Type',
  issuer: 'Issuer',
  documentDate: 'Document Date',
  extractedText: 'Extracted Text',
  reviewer: 'Reviewer',
  preset: 'Preset',
  body: 'Body',
  assignee: 'Assignee',
  targetId: 'Target ID',
  result: 'Result',
  decidedDate: 'Decided Date',
  rationale: 'Rationale',
  feedback: 'Feedback',
  channel: 'Channel',
  promotedTo: 'Promoted To',
  detail: 'Detail',
  x: 'X',
  y: 'Y',
  templateBody: 'Template Body',
  capturedText: 'Captured Text',
  highlight: 'Highlight',
  sourceId: 'Source ID',
  goal: 'Goal',
  dueDate: 'Due Date',
  impact: 'Impact',
  effort: 'Effort',
  metric: 'Metric',
  target: 'Target',
  horizon: 'Horizon',
  area: 'Area',
  baseline: 'Baseline',
  now: 'Now',
  hasToBe: 'Has to Be',
  whatCanGive: 'What Can Give',
  mustOrWish: 'Must or Wish',
  score: 'Score',
  cadence: 'Cadence',
  nextDue: 'Next Due',
  startDate: 'Start Date',
  phase: 'Phase',
  progress: 'Progress',
  vendor: 'Vendor',
  monthly: 'Monthly',
  currency: 'Currency',
  startMonth: 'Start Month',
  endMonth: 'End Month',
  incomeInflow: 'Income / Inflow',
  category: 'Category',
  notes: 'Notes',
  amount: 'Amount',
  plannedMonthDate: 'Planned Month / Date',
  value: 'Value',
  debtResidual: 'Debt / Residual',
  liquidCash: 'Liquid Cash',
  details: 'Details',
  counterparty: 'Counterparty',
  counterpartyAlt: 'Counterparty (Alt)',
  endDate: 'End Date',
  renewalDate: 'Renewal Date',
  annualCost: 'Annual Cost',
  monthlyFixedMin: 'Monthly Fixed Min',
  monthlyFixedMax: 'Monthly Fixed Max',
  autoRenew: 'Auto-Renew',
  keyTerms: 'Key Terms',
  role: 'Role',
  teamLead: 'Team / Lead',
  term: 'Term',
  definition: 'Definition',
  severity: 'Severity',
  likelihood: 'Likelihood',
  mitigation: 'Mitigation',
  resolution: 'Resolution',
  presetId: 'Preset ID',
  filename: 'Filename',
  mimeType: 'MIME Type',
  size: 'Size',
  action: 'Action',
  collection: 'Collection',
  hillPosition: 'Hill Position',
  dependsOn: 'Depends On',
  promotedMission: 'Promoted Mission',
});

/** Stored values, such as a status. Money codes are the same everywhere, so they are not here. */
const choices = wordsFor('kindChoices', {
  atRisk: 'at risk',
  milestone: 'milestone',
  cashflow: 'cashflow',
  unknown: 'unknown',
  seed: 'seed',
  active: 'active',
  paused: 'paused',
  planned: 'planned',
  reference: 'reference',
  archived: 'archived',
  unbounded: 'unbounded',
  whisper: 'whisper',
  boxed: 'boxed',
  flush: 'flush',
  indented: 'indented',
  notChecked: 'not checked',
  myLink: 'my link',
  working: 'working',
  official: 'official',
  autoOrthogonal: 'auto orthogonal',
  autoCurved: 'auto curved',
  manual: 'manual',
  low: 'low',
  medium: 'medium',
  high: 'high',
  critical: 'critical',
  open: 'open',
  answered: 'answered',
  deferred: 'deferred',
  inProgress: 'in progress',
  blocked: 'blocked',
  watching: 'watching',
  mitigating: 'mitigating',
  done: 'done',
  closed: 'closed',
  approved: 'approved',
  changesRequested: 'changes requested',
  resolved: 'resolved',
  dismissed: 'dismissed',
  proposed: 'proposed',
  accepted: 'accepted',
  superseded: 'superseded',
  rejected: 'rejected',
  addressed: 'addressed',
  daily: 'daily',
  weekly: 'weekly',
  fortnightly: 'fortnightly',
  monthly: 'monthly',
  quarterly: 'quarterly',
  annual: 'annual',
  semiAnnual: 'semi-annual',
  retired: 'retired',
  renewing: 'renewing',
  expired: 'expired',
  terminated: 'terminated',
  draft: 'draft',
  watch: 'watch',
  spec: 'spec',
  required: 'required',
  desired: 'desired',
  onTrack: 'on track',
  slipped: 'slipped',
  waiting: 'waiting',
  ready: 'ready',
  promoted: 'promoted',
});

/** The ready-made watchers. A watcher keeps the English name that it was made with, as any name that is stored. */
const watchers = wordsFor('watcherTemplates', {
  immediateCveKevStream: 'Immediate CVE & KEV Stream',
  '15MinuteCveDeltaAndCisaKevStreamMatchedAgainstYourAreasOfInterestAndAssets':
    '15-minute CVE delta and CISA KEV stream matched against your Areas of Interest and Assets.',
  cisaKnownExploitedKev: 'CISA Known Exploited (KEV)',
  acscAdvisoriesAustralia: 'ACSC Advisories (Australia)',
  ukNcscAdvisories: 'UK NCSC Advisories',
  securityVendorAlerts: 'Security & Vendor Alerts',
  customHttpsFeedWatcher: 'Custom HTTPS Feed Watcher',
  dailyPullOfActivelyExploitedVulnerabilitiesFromCisaKevMatchedAgainstYourAssets:
    'Daily pull of actively exploited vulnerabilities from CISA KEV, matched against your Assets.',
  dailyPullOfAustralianCyberSecurityCentreAlertsIntoSourcesWithAssetTriage:
    'Daily pull of Australian Cyber Security Centre alerts into sources/ with asset triage.',
  dailyPullOfUkNationalCyberSecurityCentreAlertsIntoSourcesWithAssetTriage:
    'Daily pull of UK National Cyber Security Centre alerts into sources/ with asset triage.',
  scheduledFastmailJmapPullIntoSourcesWithTier1SkipMarkersAndApplicabilityTriage:
    'Scheduled Fastmail JMAP pull into sources/ with Tier 1 skip markers and applicability triage.',
  anyAllowlistedHttpsRssAtomOrJsonFeedCapturedSafelyToSourcesAndAnalysed:
    'Any allowlisted HTTPS RSS, Atom, or JSON feed captured safely to sources/ and analysed.',
});

/** What the server works out: money, gaps and the maps of connections. A gap in the words takes the value that is there. */
const worked = wordsFor('workedOut', {
  netEquity: 'Net Equity',
  grossAssets: 'Gross Assets',
  totalDebt: 'Total Debt',
  projectedCashFloor: 'Projected Cash Floor',
  openingLiquidCash: 'Opening Liquid Cash',
  thresholdFloor: 'Threshold Floor',
  crunchMonths: 'Crunch Months',
  monthlyOngoingSpend: 'Monthly Ongoing Spend',
  plannedOneOffSpend: 'Planned One-Off Spend',
  none: 'None',
  liquidCashToday: 'Liquid Cash Today',
  '12mOngoingOutflow': '12m Ongoing Outflow',
  plannedOneOffs: 'Planned One-Offs',
  strategyOutcomes: 'Strategy & Outcomes',
  strategicGoalsOutcomesAndActiveWorkstreams: 'Strategic goals, outcomes, and active workstreams.',
  scheduleRhythm: 'Schedule & Rhythm',
  upcomingMilestonesAndLinkedWorkstreams: 'Upcoming milestones and linked workstreams.',
  moneyCashflow: 'Money & Cashflow',
  assetsOngoingCommitmentsAndOneOffSpend: 'Assets, ongoing commitments, and one-off spend.',
  risksIssues: 'Risks & Issues',
  trackedRisksActiveIssuesAndImpactedGoals: 'Tracked risks, active issues, and impacted goals.',
  peopleOwnership: 'People & Ownership',
  peopleConnectedToWorkstreamsAndMilestones: 'People connected to workstreams and milestones.',
  strategy: 'strategy',
  rhythm: 'rhythm',
  money: 'money',
  risk: 'risk',
  people: 'people',
  active: 'Active',
  cashCrunch: 'Cash crunch in {month}',
  liquidityCrunch: 'Liquidity crunch ({month})',
  closingBelow: 'Projected closing cash below {amount}',
  cashFloor: 'Cash floor {amount}',
  ongoingShare: '{percent} ongoing',
  oneOffShare: '{percent} one-off',
  requiredFloor: 'Required floor',
  base: 'Base',
  stress: 'Stress',
  lean: 'Lean',
  stressBy: 'Stress (+{percent})',
  leanBy: 'Lean (-{percent})',
});

/** The key of a name: 'Due Date' and 'due_date' are dueDate. */
const keyOf = (text) => text.toLowerCase().replace(/[^a-z0-9]+([a-z0-9])?/g, (_, next) => (next ?? '').toUpperCase());

const nameIn = (say) => (text) => {
  const key = keyOf(String(text ?? ''));
  return say.has(key) && say.everywhere(key)[0] === text ? say(key) : text;
};

export const screenName = nameIn(screens);
export const kindName = nameIn(kinds);
export const fieldName = nameIn(fields);
export const watcherName = nameIn(watchers);

/** A user's own value, such as "Active" with a capital, stays as it was typed. */
export function choiceName(value) {
  if (typeof value !== 'string' || value !== value.toLowerCase()) return value;
  const key = keyOf(value);
  return choices.has(key) &&
    [choices.everywhere(key)[0], choices.everywhere(key)[0].replaceAll(' ', '_')].includes(value)
    ? choices(key)
    : value;
}

const workedName = nameIn(worked);
/** The words with a gap, such as 'Cash floor {amount}', each with what finds it. */
const withGap = worked.keys.flatMap((key) => {
  const parts = /^(.*)\{(\w+)\}(.*)$/.exec(worked.everywhere(key)[0]);
  return parts ? [{ key, start: parts[1], gap: parts[2], end: parts[3] }] : [];
});
/** A name or a short text that the server worked out. */
export function dataName(text) {
  const own = String(text ?? '');
  for (const { key, start, gap, end } of withGap) {
    const value = own.slice(start.length, own.length - end.length);
    // Each value is an amount, a share or a month, and a name that a user typed is seldom that.
    if (own === start + value + end && /^[^\s{]*\d[^\s{]*$|^[A-Z]{3} \S*\d$/.test(value))
      return worked(key, { [gap]: value });
  }
  return workedName(text);
}

/** For a name with a sign before it. */
export function withSign(nameOf, text) {
  const at = text.indexOf(' ');
  return `${text.slice(0, at + 1)}${nameOf(text.slice(at + 1))}`;
}

// For the plain scripts, which can't import it.
(globalThis.window ?? globalThis).__TK_WORDS__.names = {
  screenName,
  kindName,
  fieldName,
  watcherName,
  choiceName,
  dataName,
  withSign,
};
