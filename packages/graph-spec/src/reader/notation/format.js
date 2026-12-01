// The format a block names on its first line (decision D-03), read with the notation header's separator rule.
// Part of the plain notation's reader: see ../notation.js.
'use strict';

const { trim } = require('../whitespace.js');
const { NOTATION_FORMAT, GRAPH_LINE, FORMAT } = require('./text.js');

/**
 * The format a block is written in, read from its first line with the notation header's separator rule (grammar file,
 * notation.header.format_of): 2 for format 2 and 2.N, 1 for format 1 or none named, and the number for a newer one. It
 * judges the format alone, so a block with another fault in its header still has the format it names.
 * @param {string} block @returns {number}
 */
function formatOf(block) {
  const first = block.split('\n').find((l) => trim(l));
  const m = first === undefined ? null : GRAPH_LINE.exec(first);
  if (!m) return 1;
  let format = 1;
  for (const part of m[1].split(/[·|]/).slice(1)) {
    const f = FORMAT.exec(trim(part));
    if (!f) continue;
    format = +f[1];
    if (format > NOTATION_FORMAT) break;
  }
  return format;
}

module.exports = { formatOf };
