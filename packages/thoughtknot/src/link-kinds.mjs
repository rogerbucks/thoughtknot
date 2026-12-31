// The kinds of links that only the rules of data tables may write (#3542). Nothing else, and no assistant, can make a link of
// such a kind, because it would not be shown among the links of a note.
import { LINK_FIELD, ROW_LINK } from '../web/row-links.js';
import { Refusal } from './schema.mjs';

const OWN_KINDS = new Set([ROW_LINK, LINK_FIELD]);
export const isOwnKind = (kind) => OWN_KINDS.has(kind);
/** Says that a link is written by those rules. A symbol can't come in with a request. */
export const BY_THE_TABLE = Symbol('by the table');

/** Refuses such a kind, or gives back what is written. The words are the same whether there is a data table or not. */
export function checkLinkKind(next, mark, before = {}) {
  if (mark?.[BY_THE_TABLE] || ![next.kind, before.kind].some((kind) => OWN_KINDS.has(kind))) return next;
  throw new Refusal('schema', 'That kind of link is made by the app itself.');
}
