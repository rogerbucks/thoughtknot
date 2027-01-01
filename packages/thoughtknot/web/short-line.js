// The first line that differs between two versions of a text, short enough for a list (#3938).
const MOST_LETTERS = 80;
const BEFORE = 20;

/** The same line of both versions, cut to just before they first differ. */
export function shortLine(was, now) {
  const [a, b] = [was, now].map((text) => String(text ?? '').split('\n'));
  let row = 0;
  while (row < a.length - 1 && row < b.length - 1 && a[row] === b[row]) row += 1;
  const [x, y] = [a[row], b[row]].map((line) => [...line.trim()]);
  let at = 0;
  while (at < x.length && at < y.length && x[at] === y[at]) at += 1;
  const from = at > BEFORE * 2 ? at - BEFORE : 0;
  const cut = (line) => {
    const part = line.slice(from, from + MOST_LETTERS).join('');
    return part && `${from > 0 ? '…' : ''}${part}${line.length > from + MOST_LETTERS ? '…' : ''}`;
  };
  return { was: cut(x), now: cut(y) };
}
