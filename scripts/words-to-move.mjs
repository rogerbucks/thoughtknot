// Screen files that still hold words outside a word list (#3470). ESLint skips `words-in-a-list` for them.
// Take a file off when its words have moved. Never add one: a new file starts with its words in a list.
export const WORDS_TO_MOVE = [
  'app.js',
  'mcp-app.js',
  'mcp-stage2-host.js',
  'note-markdown.js',
  'note-screen.js',
  'private-lock.js',
  'publisher-view.js',
];
