// The words of the local MCP server, in UK English (editor spec §42, words_catalogue; §49, workstream Y2). Claude and the
// person read them in the chat: why a note or a call is refused, and what a tool did. cc-source-words.ts keeps them
// with the mod's other words.

/** The MCP server's words, by key, in UK English. */
export const MCP_SOURCE_WORDS = {
  'mcp.outside': 'Not read: {note} is not a note inside the folder this server was given.',
  'mcp.no-note': 'Not read: there is no note {note} in the folder this server was given.',
  'mcp.asked': 'The question is in front of the person. Their answer comes back in the conversation.',
  'mcp.no-tool': 'This server has no tool {name}.',
  'mcp.not-the-page': 'Refused: only the page, with the key it was given, answers a question or keeps a presentation.',
  'mcp.hidden':
    'Not read: {note} is in a hidden folder, such as the vault’s config folder or its .trash, which this server never opens.',
  'mcp.needs-page':
    'Refused: {name} needs the person’s own page to press in, and this client did not say it shows one. Only the person answers a question or keeps a presentation.',
  'mcp.failed': 'The server could not answer that call.',
  'mcp.no-board': 'Not drawn: {note} holds no board. A board is a gql block whose graph line says BOARD.',
  'mcp.no-such-board': 'Not drawn: {note} has no board named {board}. Its boards: {boards}.',
  'mcp.board-shown': 'Board {board} is drawn in the chat as it is laid out, {items} items and {links} links. {data}',
  'mcp.board-others': 'The note’s other boards: {boards}.',
  'mcp.board-problems': 'Parts of the board could not be read and are not drawn: {count}.',
} as const;
