// The MCP App's board tool (editor spec §49, mcp_app_board). A whiteboard kept in a note is drawn in the chat with
// every item where it was put. It passes the same gate as every note and writes nothing. The model is told only the
// board's outline, fenced as data (tool_result_is_data).
import { boardOf, boardOutline, boardSvg, gqlBlocks, readBoard, word } from '@thoughtknot/core';
import { gated, noteData } from './claude-present.ts';
import type { StagePorts } from './claude-present.ts';

/** The tool as the model is offered it, linked to the one page. */
export const BOARD_TOOL = {
  name: 'board',
  description: 'Draw a whiteboard kept in a note (a BOARD block) as laid out; name one when there are several.',
  inputSchema: {
    type: 'object',
    properties: {
      note: { type: 'string', description: 'The note, as a path inside the folder.' },
      board: { type: 'string' },
    },
    required: ['note'],
  },
  _meta: { ui: { resourceUri: 'ui://thoughtknot/stage.html' } },
} as const;

/** The view a board is drawn as on the page: the same shape as a graph's, so the page draws it the same way. */
export interface BoardView {
  title: string;
  svg: string;
  alt: string;
  lines: string[];
  label: string;
}

/**
 * `board` (mcp_app_board): a note's board, past the same gate as every note, drawn as laid out. It moves nothing and
 * writes nothing. What reaches the model is the board's outline, fenced as data (tool_result_is_data).
 */
export async function boardThrough(ports: StagePorts, input: unknown): Promise<{ text: string; view?: BoardView }> {
  const i = (input ?? {}) as Record<string, unknown>;
  if (typeof i.note !== 'string' || !i.note.trim()) return { text: word('cc.usage') };
  const path = i.note.trim();
  const got = await gated(ports, path);
  if ('text' in got) return got;
  const boards = gqlBlocks(got.note)
    .map((b) => ({ text: b.text, head: boardOf(b.text) }))
    .filter((b): b is { text: string; head: { name: string; on: string | null } } => b.head !== null);
  if (!boards.length) return { text: word('mcp.no-board', { note: path }) };
  const names = boards.map((b) => b.head.name);
  const wanted = typeof i.board === 'string' && i.board.trim() ? i.board.trim() : null;
  const picked = wanted === null ? boards[0] : boards.find((b) => b.head.name === wanted);
  if (!picked)
    return { text: word('mcp.no-such-board', { note: path, board: wanted ?? '', boards: names.join(', ') }) };
  const read = readBoard(picked.text);
  const board = read.board;
  const lines = boardOutline(board).map((l) => `${'  '.repeat(l.depth)}${l.said}`);
  const label = word('board.title', { name: board.name });
  const said = [
    word('mcp.board-shown', {
      board: board.name,
      items: board.items.length,
      links: board.connectors.length,
      data: noteData(lines.join('\n')),
    }),
    read.problems.length ? word('mcp.board-problems', { count: read.problems.length }) : '',
    names.length > 1 ? word('mcp.board-others', { boards: names.filter((n) => n !== board.name).join(', ') }) : '',
  ];
  return {
    text: said.filter(Boolean).join(' '),
    view: { title: board.name, svg: boardSvg(board, ports.palette), alt: lines.join('. '), lines, label },
  };
}
