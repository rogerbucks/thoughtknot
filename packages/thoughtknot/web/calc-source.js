// Shared definition of live calculation views (`*calc:<kind>`) for server and client.

export const CALC_KINDS = Object.freeze(['cashflow', 'spend_12m', 'assets', 'contracts']);

export const CALC_PRESETS = Object.freeze([
  Object.freeze({ id: 'base', ongoingPct: 100, oneOffPct: 100 }),
  Object.freeze({ id: 'stress', ongoingPct: 115, oneOffPct: 110 }),
  Object.freeze({ id: 'lean', ongoingPct: 85, oneOffPct: 100 }),
]);

const CALC = '*calc:';
const SHAPE = /^\*calc:([a-z0-9_]+)$/;

/** Whether `from` names a live finance calculation view. */
export const isCalc = (from) => typeof from === 'string' && from.startsWith(CALC);

/** Parses `*calc:<kind>` strictly, returning `{ kind }` when valid or `null` otherwise. */
export function readCalc(from) {
  const [, kind = null] = SHAPE.exec(isCalc(from) ? from : '') ?? [];
  return kind && CALC_KINDS.includes(kind) ? { kind } : null;
}

/** Formats a valid calculation kind into its canonical `*calc:<kind>` source string. */
export const calcOf = (kind) => (CALC_KINDS.includes(kind) ? `${CALC}${kind}` : null);
