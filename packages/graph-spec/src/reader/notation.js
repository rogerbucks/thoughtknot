// The plain notation's reader (editor spec §77, notation_read_directly). It reads one block written in the notation to
// its reading: the things, links, uses and problems both readers give alike. The rules are said once, in the notation
// part of requirements/graph-spec-grammar.json. python/graph_spec/src/graphspec/reader/notation.py follows the same
// steps, function for function. python/graph_spec/tests/notation/agreement.json holds both to the same readings.
// Its parts are in ./notation/, each in its own file.
'use strict';

const {
  NOTATION_FORMAT,
  BLOCKS,
  OLD_WORDS,
  RETIRED,
  ROUTES,
  SENTENCE_LINKS,
  NOTATION_LIMITS,
  GQL_START,
  nameKey,
} = require('./notation/text.js');
const { formatOf } = require('./notation/format.js');
const { ReaderState, notationHeader, nearestBlock } = require('./notation/state.js');
const { linesOf, readLine } = require('./notation/lines.js');
const { trim } = require('./whitespace.js');
/** @typedef {import('./notation/text.js').Reading} Reading */

/**
 * One block in the plain notation, read to its reading (grammar file, notation.reading). A line that cannot be read
 * adds nothing and gives its problem; every other line is still read (decision D-13).
 * @param {string} block @returns {Reading}
 */
function readNotation(block) {
  const raws = block.split('\n');
  const at = raws.findIndex((l) => trim(l));
  const head = notationHeader(at < 0 ? '' : raws[at]);
  /** @type {Reading} */
  const reading = {
    graph: head.graph,
    block: head.block,
    format: head.format,
    things: [],
    links: [],
    uses: [],
    problems: [],
  };
  if (head.problem) {
    const line = at < 0 ? 1 : at + 1;
    reading.problems.push(head.near ? { line, code: head.problem, block: head.near } : { line, code: head.problem });
    return reading;
  }
  const st = new ReaderState(head.block);
  if (head.format === null) st.problems.push({ line: at + 1, code: 'GN551' });
  for (const line of linesOf(raws, at + 1, st)) readLine(line, st, 0, null);
  reading.things = [...st.things.values()].map(({ name, kinds, props, line }) => ({
    name,
    kinds,
    props: { ...props },
    line,
  }));
  reading.links = st.links.map((l) => ({
    ...l,
    from: st.nameOf(l.from),
    to: st.nameOf(l.to),
    props: { ...l.props },
  }));
  reading.uses = st.uses;
  reading.problems = st.problems.sort((a, b) => a.line - b.line);
  return reading;
}

module.exports = {
  readNotation,
  formatOf,
  nameKey,
  nearestBlock,
  NOTATION_FORMAT,
  NOTATION_LIMITS,
  BLOCKS,
  OLD_WORDS,
  RETIRED,
  ROUTES,
  SENTENCE_LINKS,
  GQL_START,
};
