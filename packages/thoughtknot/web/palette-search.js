// How the command palette finds and orders things (#3425). Three parts, and each can be added to on its own:
//   MATCHERS  ways to compare what was typed with a result. Each gives 0 to 1, and the best one counts
//   SIGNALS   what else moves a result up or down, each with its weight
//   createSearch puts them together, so that other ways can be tried without changing the palette
// test/app-palette.test.mjs holds what people type and what must come first. Add to it with every change here.

/** Words that say nothing about what is wanted. */
const FILLERS = new Set(['the', 'a', 'an', 'to', 'of', 'by', 'my', 'this', 'please', 'in', 'on']);

export const wordsOf = (text) =>
  String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Whether two words differ by one letter: another one, one more, one less, or two that changed places. */
export function isNear(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const rest = (x, y) => a.slice(i + x) === b.slice(i + y);
  const isSwapped = a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2);
  return isSwapped || rest(1, 1) || rest(1, 0) || rest(0, 1);
}

const starts = (words, typed) => words.some((word) => word.startsWith(typed));
const isAlmost = (words, typed) => typed.length > 3 && words.some((word) => isNear(word, typed));
/** The same for a word that is not finished yet. */
const startsAlmost = (words, typed) =>
  typed.length > 3 && words.some((word) => isNear(word.slice(0, typed.length), typed));

/* eslint-disable thoughtknot/words-in-a-list -- these names are for whoever reads the code, and are never shown */
/** `typed` has the text and its words. `about` has the words of the title, all words, and the first letters. */
export const MATCHERS = [
  { name: 'the whole name', score: (typed, about) => Number(about.title.join(' ') === typed.text) },
  { name: 'the start of the name', score: (typed, about) => 0.9 * about.title.join(' ').startsWith(typed.text) },
  { name: 'words of the name', score: (typed, about) => 0.8 * typed.words.every((one) => starts(about.title, one)) },
  { name: 'first letters', score: (typed, about) => 0.7 * (typed.text.length > 1 && about.letters === typed.text) },
  { name: 'other words for it', score: (typed, about) => 0.55 * typed.words.every((one) => starts(about.all, one)) },
  {
    name: 'a typing mistake',
    score: (typed, about) => 0.4 * typed.words.every((one) => starts(about.all, one) || isAlmost(about.all, one)),
  },
  {
    name: 'a typing mistake in the start of a word',
    score: (typed, about) => 0.25 * typed.words.every((one) => starts(about.all, one) || startsAlmost(about.all, one)),
  },
];

/**
 * `result` comes from a source. `context` says what is going on: `recent` and `counts` hold the ids of what was used.
 * A small weight only decides between results that match about as well.
 */
export const SIGNALS = [
  { name: 'suits what is being done', weight: 0.12, of: (result) => result.fit ?? 0 },
  {
    name: 'used lately',
    weight: 0.06,
    of: (result, { recent = [] }) => {
      const at = recent.indexOf(result.id);
      return at < 0 ? 0 : 1 - at / recent.length;
    },
  },
  { name: 'used often', weight: 0.04, of: (result, { counts = {} }) => Math.min(1, (counts[result.id] || 0) / 10) },
  { name: "can't be done now", weight: -0.3, of: (result) => Number(Boolean(result.off)) },
  { name: 'only one of a list', weight: -0.04, of: (result) => Number(result.choice !== undefined) },
];

/* eslint-enable thoughtknot/words-in-a-list */

const readAbout = (result) => {
  const title = wordsOf(result.title);
  return { title, all: [...title, ...wordsOf(result.words)], letters: title.map((word) => word[0]).join('') };
};

export function createSearch({ matchers = MATCHERS, signals = SIGNALS } = {}) {
  const readTyped = (query) => {
    const all = wordsOf(query);
    const said = all.filter((word) => !FILLERS.has(word));
    // All of it stays when nothing else was typed, as in the first letters of a longer word.
    return { text: all.join(' '), words: said.length > 0 ? said : all };
  };
  return {
    /** The results that match, best first. With nothing typed, all of them in their own order. */
    rank(results, query, context = {}) {
      const typed = readTyped(query);
      if (typed.words.length === 0) return query.trim() ? [] : [...results];
      const scored = results.map((result, place) => {
        const about = readAbout(result);
        // `isLast` is for what always helps when nothing else is meant.
        const match = Math.max(
          result.isLast ? 0.01 : 0,
          ...matchers.map(({ score }) => Number(score(typed, about)) || 0),
        );
        const more = signals.reduce((sum, { weight, of }) => sum + weight * of(result, context), 0);
        return { result, place, match, total: match + more };
      });
      return scored
        .filter(({ match }) => match > 0)
        .sort(
          (a, b) =>
            Number(Boolean(a.result.isLast)) - Number(Boolean(b.result.isLast)) ||
            b.total - a.total ||
            a.place - b.place,
        )
        .map(({ result }) => result);
    },
  };
}
