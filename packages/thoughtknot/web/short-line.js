// The first line that differs between two versions of a text, short enough for a list (#3938).
const MOST_LETTERS = 80;
const BEFORE = 20;

/** The first line with words, of those that the other version doesn't have in the same place from the start or the end. */
function changedLines(was, now) {
  const [a, b] = [was, now].map((text) => String(text ?? '').split('\n'));
  const least = Math.min(a.length, b.length);
  let from = 0;
  while (from < least && a[from] === b[from]) from += 1;
  let end = 0;
  while (end < least - from && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  return [a, b].map((lines) => lines.slice(from, lines.length - end).find((line) => line.trim()) ?? '');
}

/** One line of each version, cut to just before they first differ. A line that only one of them has is empty in the other. */
export function shortLine(was, now) {
  const [x, y] = changedLines(was, now).map((line) => [...line.trim()]);
  let at = 0;
  while (at < x.length && at < y.length && x[at] === y[at]) at += 1;
  const from = at > BEFORE * 2 ? at - BEFORE : 0;
  const cut = (line) => {
    const part = line.slice(from, from + MOST_LETTERS).join('');
    return part && `${from > 0 ? '…' : ''}${part}${line.length > from + MOST_LETTERS ? '…' : ''}`;
  };
  return { was: cut(x), now: cut(y) };
}
