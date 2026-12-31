// Exact numbers for formulas (#3346). A number is a fraction of two whole numbers, so 1 / 3 * 3 is 1, and nothing is
// rounded before the answer is shown.

const MOST = 10n ** 200n;
/** An answer that never ends, such as 1 / 3, is shown with this many digits after the point. */
const ENDLESS = 6;
const LONGEST = 20;

const size = (n) => (n < 0n ? -n : n);
function common(a, b) {
  let [x, y] = [size(a), size(b)];
  while (y > 0n) [x, y] = [y, x % y];
  return x;
}

/** A fraction in its lowest terms. One that is too big to go on with throws a RangeError. */
export class Fraction {
  constructor(n, d = 1n) {
    const by = (common(n, d) || 1n) * (d < 0n ? -1n : 1n);
    this.n = n / by;
    this.d = d / by;
    if (size(this.n) > MOST || this.d > MOST) throw new RangeError('too big');
  }

  /** From exact digits, such as `0.335`. */
  static of(digits) {
    const [whole, part = ''] = digits.split('.');
    return new Fraction(BigInt(whole + part), 10n ** BigInt(part.length));
  }

  plus(x) {
    return new Fraction(this.n * x.d + x.n * this.d, this.d * x.d);
  }

  minus(x) {
    return this.plus(new Fraction(-x.n, x.d));
  }

  times(x) {
    return new Fraction(this.n * x.n, this.d * x.d);
  }

  /** Null when dividing by nothing. */
  over(x) {
    return x.n === 0n ? null : new Fraction(this.n * x.d, this.d * x.n);
  }

  compare(x) {
    const by = this.n * x.d - x.n * this.d;
    return by === 0n ? 0 : by > 0n ? 1 : -1;
  }

  get isWhole() {
    return this.d === 1n;
  }

  /** Rounded to so many digits after the point, with halves away from zero. */
  rounded(digits) {
    const top = 10n ** BigInt(digits);
    const n = (size(this.n) * top * 2n + this.d) / (this.d * 2n);
    return new Fraction(this.n < 0n ? -n : n, top);
  }

  /** Exact digits, or rounded when it has no end. */
  toString() {
    const isShort = (this.n * 10n ** BigInt(LONGEST)) % this.d === 0n;
    const { n, d } = isShort ? this : this.rounded(ENDLESS);
    const all = String((size(n) * 10n ** BigInt(LONGEST)) / d).padStart(LONGEST + 1, '0');
    const part = all.slice(-LONGEST).replace(/0+$/, '');
    return `${n < 0n ? '-' : ''}${all.slice(0, -LONGEST)}${part ? `.${part}` : ''}`;
  }
}
