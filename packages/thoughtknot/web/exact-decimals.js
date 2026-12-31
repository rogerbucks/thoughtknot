// Sums with exact decimals (#3346). A number is its own digits, such as `0.335`, and never a floating point number, which
// can't hold most amounts of money.

const parse = (x) => {
  const [whole, part = ''] = x.split('.');
  return { n: BigInt(whole + part), scale: part.length };
};

function print(n, scale) {
  const digits = String(n < 0n ? -n : n).padStart(scale + 1, '0');
  const part = scale > 0 ? digits.slice(-scale).replace(/0+$/, '') : '';
  const whole = scale > 0 ? digits.slice(0, -scale) : digits;
  const text = part ? `${whole}.${part}` : whole;
  return n < 0n ? `-${text}` : text;
}

function lined(a, b) {
  const [x, y] = [parse(a), parse(b)];
  const scale = Math.max(x.scale, y.scale);
  return [x.n * 10n ** BigInt(scale - x.scale), y.n * 10n ** BigInt(scale - y.scale), scale];
}

export function plus(a, b) {
  const [x, y, scale] = lined(a, b);
  return print(x + y, scale);
}

/** The sum of a whole list, which is much quicker than one `plus` after another. */
export function sumOf(values) {
  const byScale = new Map();
  for (const value of values) {
    const { n, scale } = parse(value);
    byScale.set(scale, (byScale.get(scale) ?? 0n) + n);
  }
  return [...byScale].map(([scale, n]) => print(n, scale)).reduce(plus, '0');
}

/** Divides, and rounds to so many digits after the point, with halves away from zero. Null when dividing by nothing. */
export function over(a, b, digits) {
  const [x, y] = lined(a, b);
  if (y === 0n) return null;
  const size = (n) => (n < 0n ? -n : n);
  const top = size(x) * 10n ** BigInt(digits);
  const rounded = (top * 2n + size(y)) / (size(y) * 2n);
  return print(x < 0n !== y < 0n ? -rounded : rounded, digits);
}

/** Up to 15 digits, two different numbers are also different as floating point numbers, and in the same order. */
const SHORT = 15;

export function compareNumbers(a, b) {
  if (a.length <= SHORT && b.length <= SHORT) {
    const by = Number(a) - Number(b);
    if (by === 0) return 0;
    return by < 0 ? -1 : 1;
  }
  const [x, y] = lined(a, b);
  if (x === y) return 0;
  return x < y ? -1 : 1;
}
