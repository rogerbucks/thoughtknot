// A block's header line and its tokens, as the document profile (§3) reads them.
'use strict';

const { ProfileError } = require('./profile-error.js');
const { withinSize } = require('./limits.js');
const { S, N, isSpace, trim } = require('./whitespace.js');

const KEYWORDS = new Set(['INSERT', 'MATCH', 'SET', 'DATE', 'DATETIME', 'TRUE', 'FALSE']);
// [^\n] where Python's reader has `.`: JavaScript's `.` also stops at CR, U+2028 and U+2029
const TOKEN = new RegExp(
  `${S}*(?:('(?:[^'\\\\]|\\\\[^\\n])*')|(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(->)|([()[\\]{}:,.=-]))`,
  'y',
);
const EXCERPT = new RegExp(`^${S}*//${S}*excerpt\\b`, 'i'),
  GRAPH = new RegExp(`^${S}*//${S}*graph:${S}*(${N}+)([^\\n]*)$`),
  SCHEMA = new RegExp(`·${S}*SCHEMA${S}+${N}+`),
  EXCERPT_OF = new RegExp(`·${S}*excerpt\\b`, 'i'),
  QUERY = new RegExp(`·${S}*QUERY\\b`),
  CHANGE_SET = new RegExp(`·${S}*CHANGE SET\\b`),
  FORMAT = new RegExp(`·${S}*format${S}+(\\d+(?:\\.\\d+)?)\\b`),
  SPEC = new RegExp(`·${S}*spec${S}+(\\d+(?:\\.\\d+)?)\\b`);
// The newest major format this reader reads (§3). A block that names a newer one is refused plainly, its text kept.
const FORMAT_READ = 1;
// The newest major Graph Spec this reader implements (editor spec §51, spec_version_in_files). A block names the spec
// it is written to as '· spec 1.0'. One that names a newer major is refused with a fix that says to upgrade.
const SPEC_READ = 1;
// A block's graph and its kind, 'data', 'schema', 'query', 'changeset' or 'excerpt', read from its first line (§3);
// an excerpt need name no graph. Throws a ProfileError when the line names no graph, or a graph name that is not one
// word.
/** @param {string} block @returns {[string | null, 'data' | 'schema' | 'query' | 'changeset' | 'excerpt']} */
function header(block) {
  const first = block.split('\n').find((line) => trim(line)) || '';
  if (EXCERPT.test(first)) return [null, 'excerpt']; // an illustration, said to be one (§3)
  const m = GRAPH.exec(first);
  if (!m) throw new ProfileError(1, 'the block names no graph', "start it with '// graph: <name>'", undefined, 'GN101');
  const kind = SCHEMA.test(m[2])
    ? 'schema'
    : EXCERPT_OF.test(m[2])
      ? 'excerpt'
      : QUERY.test(m[2])
        ? 'query'
        : CHANGE_SET.test(m[2])
          ? 'changeset'
          : 'data';
  if (kind !== 'excerpt' && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(m[1]))
    // a GQL engine names a graph by an identifier — 'reader-choice' cannot be loaded
    throw new ProfileError(
      1,
      `the graph name '${m[1]}' is not one word`,
      'use letters, digits and underscores only, such as reader_choice, not reader-choice',
      undefined,
      'GN102',
    );
  const format = FORMAT.exec(m[2]);
  if (format && Number(format[1].split('.')[0]) > FORMAT_READ)
    throw new ProfileError(
      1,
      `the block is written in format ${format[1]}, newer than this reader, which reads format ${FORMAT_READ}`,
      'read it with a newer reader: its text is kept as written',
      undefined,
      'GN106',
    );
  const spec = SPEC.exec(m[2]);
  if (spec && Number(spec[1].split('.')[0]) > SPEC_READ)
    throw new ProfileError(
      1,
      `the block is written to Graph Spec ${spec[1]}, newer than this reader, which implements Graph Spec ${SPEC_READ}`,
      'upgrade ThoughtKnot to read it: its text is kept as written',
      undefined,
      'GN107',
    );
  return [m[1], kind];
}
// §3 and comment_after_space: // starts a comment at a line's start or after a space, never straight after code
const COMMENT_RULE =
  'a comment after code needs a space before it: // also occurs inside values, such as ni:/// hashes';
// The fix COMMENT_RULE's refusal gives, exported with it so a host that warns of the same comment says the same.
const COMMENT_FIX = 'add a space before //';
// the start of a text, cut at n UTF-16 units and never inside an emoji, as Python's reader cuts it too
/** @param {string} s */
function excerpt(s, n = 20) {
  return s.slice(0, s.length > n && /[\uD800-\uDBFF]/.test(s[n - 1]) ? n - 1 : n);
}
// [kind, text, line, raw, end] for every token, whole-line comments removed. raw is the token as written. end is where
// it ends in the block.
/** @typedef {[kind: string, text: string, line: number, raw: string, end: number]} Token */
/** @param {string} block @returns {Token[]} */
function tokens(block) {
  withinSize(block);
  /** @type {Token[]} */
  const out = [];
  // offsets count UTF-16 units, as JavaScript strings index; the Python reader counts code points. Each is used only on
  // the text it was counted in (Store.corrected), so both write the same corrected text
  let begins = 0; // where the line begins in the block
  block.split('\n').forEach((raw, i) => {
    const n = i + 1;
    const lineBegins = begins;
    begins += raw.length + 1;
    if (trim(raw).startsWith('//')) return;
    let pos = 0;
    while (pos < raw.length) {
      // whether only whitespace is left. It is told without cutting the rest of the line out and trimming it before
      // every token. That cost a 137 kB line 20% of its reading time (10 Oct 2026)
      let at = pos;
      while (at < raw.length && isSpace(raw[at])) at++;
      if (at === raw.length) break;
      // a comment after a space ends the line's code (comment_after_space)
      if (raw.startsWith('//', at) && at > 0 && isSpace(raw[at - 1])) break;
      TOKEN.lastIndex = pos;
      const m = TOKEN.exec(raw);
      if (!m && raw.startsWith('//', at) && raw[at - 1] !== ':')
        throw new ProfileError(n, COMMENT_RULE, COMMENT_FIX, undefined, 'GN103'); // // straight after code (§3)
      if (!m)
        throw new ProfileError(
          n,
          `cannot read '${excerpt(trim(raw.slice(pos)))}'`,
          'a data block holds only things, links and plain values',
          undefined,
          'GN104',
        );
      let kind =
        m[1] !== undefined
          ? 'str'
          : m[2] !== undefined
            ? 'num'
            : m[3] !== undefined
              ? 'id'
              : m[4] !== undefined
                ? 'arrow'
                : 'p';
      const rawText = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5];
      const bad = kind === 'str' ? badEscape(rawText.slice(1, -1)) : null;
      if (bad)
        // req:3.gql-escapes: refused at its backslash, whose fix doubles it
        throw new ProfileError(
          n,
          `'${bad[1]}' is not an escape GQL names`,
          `double the backslash to write a backslash: \\${bad[1]}`,
          TOKEN.lastIndex - rawText.length + 1 + bad[0],
          'GN105',
        );
      let text = rawText;
      if (kind === 'id' && KEYWORDS.has(text.toUpperCase())) {
        kind = 'kw';
        text = text.toUpperCase();
      }
      out.push([kind, text, n, rawText, lineBegins + TOKEN.lastIndex]);
      pos = TOKEN.lastIndex;
    }
  });
  return out;
}
// req:3.gql-escapes: the escapes ISO GQL names. Each is a character after a backslash, or \uXXXX and \UXXXXXX for a
// character by its code point.
/** @type {Record<string, string>} */
const ESCAPES = { '\\': '\\', "'": "'", '"': '"', '`': '`', t: '\t', b: '\b', n: '\n', r: '\r', f: '\f' };
/** @type {Record<string, number>} */
const HEX = { u: 4, U: 6 };
/** The character a \u or \U escape at s[i] names, or null when it names none. */
/** @param {string} s @param {number} i */
function codePoint(s, i) {
  const n = HEX[s[i + 1]],
    digits = s.slice(i + 2, i + 2 + n);
  if (digits.length !== n || !/^[0-9A-Fa-f]+$/.test(digits)) return null;
  const cp = parseInt(digits, 16);
  return cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? null : cp;
}
/**
 * The first escape GQL does not name in a quoted text (quotes off). It gives where its backslash is, and the escape
 * as written. For \u and \U, that includes the digits that follow. null when every escape is one GQL names.
 * @param {string} s
 * @returns {[number, string] | null}
 */
function badEscape(s) {
  let i = s.indexOf('\\');
  while (i !== -1) {
    const c = s.slice(i + 1, i + 2);
    if (c in HEX) {
      if (codePoint(s, i) === null) return [i, s.slice(i, i + 2 + HEX[c])];
      i = s.indexOf('\\', i + 2 + HEX[c]);
    } else if (Object.hasOwn(ESCAPES, c)) i = s.indexOf('\\', i + 2);
    else return [i, s.slice(i, i + 2)];
  }
  return null;
}
/** @type {Record<string, string>} */
const WRITTEN = { '\\': '\\\\', "'": "\\'", '\n': '\\n', '\t': '\\t', '\r': '\\r', '\b': '\\b', '\f': '\\f' };
// a text quoted as the profile writes it. A backslash, a quote and each control character GQL has an escape for are
// written as that escape. So the text reads back on one line, as itself
const quote = (/** @type {string} */ s) => "'" + [...s].map((c) => WRITTEN[c] ?? c).join('') + "'";
// a quoted text's text, its escapes read as GQL reads them (tokens has refused any GQL does not name)
const unquote = (/** @type {string} */ s) =>
  s
    .slice(1, -1)
    .replace(/\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{6}|[^])/g, (_, /** @type {string} */ e) =>
      e[0] in HEX && e.length > 1 ? String.fromCodePoint(parseInt(e.slice(1), 16)) : ESCAPES[e],
    );
// A time in UTC from its parts, the month from 0. Date.UTC would read a year below 100 as one in the 1900s.
/** @param {number} y @param {number} mo @param {number} d @param {number} [h] @param {number} [mi] @param {number} [s] */
function utc(y, mo, d, h = 0, mi = 0, s = 0) {
  const t = new Date(0);
  t.setUTCFullYear(y, mo, d);
  t.setUTCHours(h, mi, s, 0);
  return t;
}
/** The days of a month (1 to 12) of a year. @param {number} y @param {number} mo */
const daysIn = (y, mo) => utc(y, mo, 0).getUTCDate();

// A DATETIME's text as its UTC time, YYYY-MM-DDTHH:MM:SS, as Python's isoformat() writes it and Grafeo returns it.
// Microseconds are written only when they are not 0. Throws a ProfileError for a text that is no instant, or one
// without its offset (§9, principle 11).
/** @param {string} s @param {number} line */
function utcNaive(s, line) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,6}))?)?(Z|[+-]\d\d:?\d\d)?$/.exec(s);
  const [y, mo, d, h, mi, sec] = m ? m.slice(1, 7).map((x) => +(x || 0)) : [];
  const offset = m && m[8] && m[8] !== 'Z' ? m[8].slice(1).replace(':', '') : '0000';
  // each part in its range, as Python's datetime holds it: 25:00 or 30 February is no instant, never the next day
  if (
    !m ||
    y < 1 ||
    mo < 1 ||
    mo > 12 ||
    d < 1 ||
    d > daysIn(y, mo) ||
    h > 23 ||
    mi > 59 ||
    sec > 59 ||
    +offset.slice(0, 2) > 23 ||
    +offset.slice(2) > 59
  )
    throw new ProfileError(
      line,
      `'${s}' is not an instant`,
      "write DATETIME 'YYYY-MM-DDTHH:MM:SS+HH:MM'",
      undefined,
      'GN204',
    );
  if (!m[8])
    throw new ProfileError(line, `'${s}' has no offset`, 'add its offset from UTC, such as +10:00', undefined, 'GN205');
  const off = (m[8][0] === '-' ? -1 : 1) * (Number(offset.slice(0, 2)) * 60 + Number(offset.slice(2)));
  const t = utc(y, mo - 1, d, h, mi, sec);
  t.setTime(t.getTime() - off * 60000);
  if (t.getUTCFullYear() < 1 || t.getUTCFullYear() > 9999)
    throw new ProfileError(
      line,
      `'${s}' is not an instant: in UTC it falls outside years 1 to 9999`,
      "write DATETIME 'YYYY-MM-DDTHH:MM:SS+HH:MM' within years 1 to 9999",
      undefined,
      'GN206',
    );
  const p = (/** @type {number} */ x) => String(x).padStart(2, '0');
  const micro = m[7] ? m[7].padEnd(6, '0') : '';
  return (
    `${t.getUTCFullYear().toString().padStart(4, '0')}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}T${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}` +
    (micro && Number(micro) ? '.' + micro : '')
  );
}

module.exports = { header, COMMENT_RULE, COMMENT_FIX, tokens, quote, unquote, utcNaive };
