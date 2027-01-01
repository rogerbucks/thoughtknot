// The kinds of links that only the rules of data tables may write (#3542). Nothing else, and no assistant, can make a link of
// such a kind, because it would not be shown among the links of a note.
import { LINK_FIELD, ROW_LINK } from '../web/row-links.js';
import { Refusal } from './schema.mjs';

const OWN_KINDS = new Set([ROW_LINK, LINK_FIELD]);
export const isOwnKind = (kind) => OWN_KINDS.has(kind);
/** For a list of the links that people and assistants make and check: these are part of a note and a table, and are not in it. */
export const NOT_OWN_KINDS = `kind NOT IN ('${ROW_LINK}', '${LINK_FIELD}')`;
/**
 * The names of fields that link notes to a table, so an ordinary field doesn't get one of them. An assistant may not know
 * that there is such a field, so nothing is refused to it for that.
 */
export const linkFields = (db, { actorKind }) =>
  actorKind === 'ai'
    ? []
    : db
        .prepare(
          `SELECT f.id, json_extract(f.properties_json, '$.name') AS name FROM edges f
           WHERE f.kind = '${LINK_FIELD}' AND f.deleted_at IS NULL AND EXISTS (SELECT 1 FROM edges e
             WHERE e.kind = '${ROW_LINK}' AND e.deleted_at IS NULL AND json_extract(e.properties_json, '$.field') = f.id)`,
        )
        .all();
/** Says that a link is written by those rules. A symbol can't come in with a request. */
export const BY_THE_TABLE = Symbol('by the table');

/** Refuses such a kind, or gives back what is written. The words are the same whether there is a data table or not. */
export function checkLinkKind(next, mark, before = {}) {
  if (mark?.[BY_THE_TABLE] || ![next.kind, before.kind].some((kind) => OWN_KINDS.has(kind))) return next;
  throw new Refusal('schema', 'That kind of link is made by the app itself.');
}
