// The word lists, for a test that runs an older screen file by itself: `window: { ...PAGE_WORDS }`.
import '../web/known-names.js';
import { wordsFor } from '../web/words.js';

export const PAGE_WORDS = { __TK_WORDS__: { wordsFor, names: globalThis.__TK_WORDS__.names } };
