// The tool that gives an assistant a link to an exact spot in a note, so that it can say where to check (#3506). It
// gives an address and nothing else. What is private, missing or hidden gets one answer.
import { findWords, hasPlace, makeSpot } from './core-repo-spots.mjs';
import { resolveLiveNode } from './mcp-container-tools-helpers.mjs';
import { Refusal } from './schema.mjs';

const AI = Object.freeze({ actorKind: 'ai', actorId: 'mcp', source: 'mcp_link' });
const NOT_THERE = 'There is no such note or spot.';
const MAX_WORDS = 2000;

export const LINK_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_link',
    title: 'Link to a Spot in a Note',
    description:
      'Get a link that opens a note in ThoughtKnot at an exact spot. Use it whenever you ask the user to check, decide or look at something in a note. For a paragraph, a to-do or part of one, pass its exact words as stored. For an item, a table row, a drawing, a highlight or a comment, pass its id as at. With neither, the link opens the note. The link opens only for the signed-in user, and changes nothing.',
    inputSchema: {
      type: 'object',
      required: ['note'],
      properties: {
        note: { type: 'string', description: 'Id of the note.' },
        words: { type: 'string', maxLength: MAX_WORDS, description: 'Exact words in the note, there only once.' },
        at: { type: 'string', description: 'Id of an item, table row, drawing, highlight or comment.' },
      },
    },
  },
]);

function spotFor({ researchDb, researchRepo }, node, { words, at }) {
  if (words && at) throw new Refusal('schema', 'Pass words or at, not both.');
  if (words) {
    const text = String(words).trim();
    if (!text || text.length > MAX_WORDS) throw new Refusal('schema', `Pass 1 to ${MAX_WORDS} characters of words.`);
    const found = findWords(node, text, researchDb.privacyTier);
    if (found.length === 0) throw new Refusal('not_found', NOT_THERE);
    if (found.length > 1)
      throw new Refusal('conflict', 'These words are in the note more than once. Pass more of them.');
    return makeSpot(researchRepo, { node_id: node.id, words: text, ...found[0] }, AI).id;
  }
  if (!at) return null;
  const item = resolveLiveNode(researchDb.db, String(at));
  if (item) return item.id;
  if (hasPlace(researchDb, String(at), node.id)) return String(at);
  throw new Refusal('not_found', NOT_THERE);
}

export function handleLinkToolCall(id, toolName, args, { coordinator, appAddress }) {
  if (toolName !== 'thoughtknot_link') return null;
  if (!coordinator?.researchDb?.isOpen?.()) throw new Refusal('unavailable', 'The notes are not open.');
  if (!appAddress) throw new Refusal('unavailable', 'This copy of ThoughtKnot has no page that a link can open.');
  const node = resolveLiveNode(coordinator.researchDb.db, String(args.note ?? ''));
  if (!node) throw new Refusal('not_found', NOT_THERE);
  const at = spotFor(coordinator, node, args);
  const more = at && at !== node.id ? `&at=${encodeURIComponent(at)}` : '';
  const link = `${appAddress}/app?note=${encodeURIComponent(node.id)}${more}`;
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: link }], structuredContent: { link } } };
}
