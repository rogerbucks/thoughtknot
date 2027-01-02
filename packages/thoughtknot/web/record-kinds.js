// What the kinds of records are called, and the order that they are listed in. The server reads it too, so there is no screen
// in it.
import { kindName } from './known-names.js';

/* eslint-disable thoughtknot/words-in-a-list -- kindName() changes them when they are drawn */
/** The names of the kinds as the record types have them. A kind that is not here is listed under its own name. */
const KINDS = new Map([
  ['goals', 'Goals'],
  ['strategic_goals', 'Strategy'],
  ['outcomes', 'Outcomes'],
  ['objectives', 'Objectives'],
  ['outcome_specs', 'Outcome Specs'],
  ['now', 'Now'],
  ['plans', 'Plans'],
  ['schedule', 'Schedule'],
  ['recurring_items', 'Recurring'],
  ['decisions', 'Decisions'],
  ['questions', 'Questions'],
  ['risks', 'Risks'],
  ['issues', 'Issues'],
  ['situations', 'Situations'],
  ['spend_ongoing', 'Spend'],
  ['spend_one_off', 'One-Off Spend'],
  ['contracts', 'Contracts'],
  ['assets', 'Assets'],
  ['people', 'People'],
  ['glossary', 'Glossary'],
  ['sources', 'References'],
  ['feeds', 'Signals'],
  ['reviews', 'Reviews'],
  ['files', 'Files'],
  ['entities', 'Entities'],
]);
/* eslint-enable thoughtknot/words-in-a-list */

export const KINDS_IN_ORDER = Object.freeze([...KINDS.keys()]);
/** A kind of records, in the user's language. */
export const titleOfKind = (kind) => (KINDS.has(kind) ? kindName(KINDS.get(kind)) : kind.replaceAll('_', ' '));
