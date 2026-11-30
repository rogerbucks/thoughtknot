// The lines of a block, as a tree by indent, and the reading of each: a GQL line or a notation line.
// Part of the plain notation's reader: see ../notation.js.
'use strict';

const { ProfileError } = require('../profile-error.js');
const { Parser } = require('../parser.js');
const { tokens } = require('../tokens.js');
const { trim, trimStart, trimEnd } = require('../whitespace.js');
const {
  ROUTES,
  UNDER,
  NOTATION_LIMITS,
  GQL_START,
  GQL_MARK,
  MARKER,
  USE,
  USE_VERSION,
  USE_ADDRESS,
  USE_NAME,
  ENDS_IN_ARROW,
  Unread,
  nameKey,
  indentOf,
  codeOf,
  scan,
  splitAt,
  topColon,
} = require('./text.js');
/** @typedef {import('./state.js').ReaderState} ReaderState */
const { readItem, pieces } = require('./words.js');
/** @typedef {import('./text.js').Scan} Scan */

/** @typedef {import('./text.js').NValue} NValue */

/** @typedef {import('./text.js').Desc} Desc */

/** @typedef {import('./text.js').NUse} NUse */

/** @typedef {import('./text.js').Op} Op */

/** @typedef {import('./text.js').Line} Line */

/**
 * The block's lines after its header, each run-on line joined, as a tree by indent. A GQL line takes no lines under it.
 * @param {string[]} raws @param {number} from @param {ReaderState} st @returns {Line[]}
 */
function linesOf(raws, from, st) {
  /** @type {Line[]} */
  const logical = [];
  /** @type {{ line: Line, scan: Scan } | null} */
  let pending = null;
  let gqlUnder = -1;
  /** @param {Line} line @param {string} fault */
  const close = (line, fault) => {
    line.fault = line.fault || fault;
    logical.push(line);
  };
  for (let j = from; j < raws.length; j++) {
    const raw = raws[j],
      n = j + 1;
    if (pending) {
      const { code, touching } = codeOf(raw, false);
      const body = trim(code);
      const opened = pending.scan.stack.length > 0;
      if (
        opened &&
        body &&
        indentOf(raw) <= pending.line.indent &&
        !(body[0] === '}' || body[0] === ')' || body[0] === ']')
      ) {
        close(pending.line, 'GN555');
        pending = null;
      } else {
        if (touching && !pending.line.fault) pending.line.fault = 'GN103';
        if (!body) continue;
        const joined = opened ? ',' : ' ';
        let piece = body;
        const ends = piece.endsWith('\\') && !pending.scan.q;
        if (ends) piece = trimEnd(piece.slice(0, -1));
        pending.line.text += joined + piece;
        pending.scan = scan(joined + piece, pending.scan);
        if (
          !pending.scan.stack.length &&
          !ends &&
          (pending.scan.q || !ENDS_IN_ARROW.test(trimEnd(pending.line.text)))
        ) {
          close(pending.line, pending.scan.fault || (pending.scan.q ? 'GN561' : ''));
          pending = null;
        }
        continue;
      }
    }
    const start = trimStart(raw);
    if (!start || start.startsWith('//')) continue;
    const indent = indentOf(raw);
    if (gqlUnder >= 0 && indent <= gqlUnder) gqlUnder = -1;
    const gql = gqlUnder >= 0 || GQL_START.test(start);
    const { code, touching } = codeOf(raw, gql);
    let body = trim(code);
    if (!body) continue;
    if (gql) {
      if (body === 'gql:') {
        gqlUnder = indent;
        continue;
      }
      logical.push({ n, indent, gql, text: body, order: null, fault: touching ? 'GN103' : '', children: [] });
      continue;
    }
    let order = null;
    const marker = MARKER.exec(body);
    if (marker) {
      if (marker[1] !== undefined) order = Number(marker[1]);
      body = body.slice(marker[0].length);
    }
    const ends = body.endsWith('\\');
    if (ends) body = trimEnd(body.slice(0, -1));
    /** @type {Line} */
    const line = { n, indent, gql, text: body, order, fault: touching ? 'GN103' : '', children: [] };
    const state = scan(body, { stack: [], q: '', prev: '', fault: '' });
    if (state.stack.length || ends || (!state.q && ENDS_IN_ARROW.test(body))) pending = { line, scan: state };
    else close(line, state.fault || (state.q ? 'GN561' : ''));
  }
  if (pending) close(pending.line, pending.scan.stack.length ? 'GN555' : pending.scan.fault);
  /** @type {Line[]} */
  const roots = [];
  /** @type {Line[]} */
  const stack = [];
  for (const line of logical) {
    while (stack.length && stack[stack.length - 1].indent >= line.indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(line);
    else roots.push(line);
    if (!line.gql) stack.push(line);
  }
  // uses first, so a name with a prefix reads wherever its use line sits in the block. A use line with lines under
  // it is unread, and gives no prefix.
  for (const line of logical) {
    const u = !line.gql && !line.fault && !line.children.length ? USE.exec(line.text) : null;
    if (u && (st.block === 'Kinds' || st.block === 'Lists')) {
      const name = useName(trim(u[1]));
      if (name) st.prefixes.add(nameKey(name));
    }
  }
  return roots;
}

/** The name a use line's text gives its source, or null. @param {string} rest */
function useName(rest) {
  const m = USE_VERSION.exec(rest) ?? USE_ADDRESS.exec(rest);
  if (m) return m[1];
  return USE_NAME.test(rest) ? rest : null;
}

/** A GQL parser whose numbers keep the text they were written with. */
class LineParser extends Parser {
  value() {
    const tok = this.peek();
    const v = super.value();
    return tok[0] === 'num' ? /** @type {any} */ ({ num: tok[1] }) : v;
  }
}

/** A value the GQL reader read, as the notation's reading gives it. @param {any} v @returns {NValue} */
function fromGql(v) {
  if (typeof v === 'string') return ['text', v];
  if (typeof v === 'boolean') return ['boolean', v];
  if (v && typeof v === 'object' && 'num' in v) return ['number', v.num];
  return [v.kind, v.s];
}

/** A GQL line, read on its own by the GQL reader as the data shortcut reads it. @param {Line} line @param {ReaderState} st */
function readGql(line, st) {
  let text = trim(line.text.replace(GQL_MARK, ''));
  if (text.endsWith(',')) text = trimEnd(text.slice(0, -1));
  if (text === 'INSERT') return;
  if (/^(?:MATCH|SET)(?![A-Za-z0-9_])/.test(text)) throw new Unread(line.n, 'GN563');
  let parsed;
  try {
    const p = new LineParser(tokens(text));
    parsed = p.statement();
  } catch (e) {
    if (e instanceof ProfileError) throw new Unread(line.n, e.code ?? 'GN554');
    throw e;
  }
  const [matches, paths, sets] = parsed;
  if (matches.length || sets.length) throw new Unread(line.n, 'GN563');
  /** @type {Op[]} */
  const ops = [];
  /** @type {Record<string, string>} */
  const names = Object.create(null);
  for (const [nodes, rels] of paths) {
    const named = nodes.map((node) => {
      const id = node.props.id;
      if (!(node.v in names)) names[node.v] = typeof id === 'string' ? id : node.v;
      const props = Object.create(null);
      for (const [k, v] of Object.entries(node.props)) if (k !== 'id') props[k] = fromGql(v);
      ops.push({ op: 'thing', name: names[node.v], kinds: node.labels.slice(), props });
      return names[node.v];
    });
    rels.forEach((r, i) => {
      const props = Object.create(null);
      for (const [k, v] of Object.entries(r.props)) props[k] = fromGql(v);
      ops.push({
        op: 'link',
        link: { from: named[i], type: r.type, to: named[i + 1], direction: 'one', props, order: null },
      });
    });
  }
  st.apply(ops, line.n);
}

/**
 * Reads one line of the notation and the lines under it. `parent` is what a header above gives each of its items: a
 * link from it, its bracket, or an entry under it. Returns the first things of the line, or null when it is unread.
 * @param {Line} line @param {ReaderState} st @param {number} level
 * @param {{ from?: string, type?: string | null, desc?: Desc, under?: string } | null} parent
 * @returns {string[] | null}
 */
function readLine(line, st, level, parent) {
  try {
    if (line.fault) throw new Unread(line.n, line.fault);
    if (level > NOTATION_LIMITS.group_nesting) throw new Unread(line.n, 'GN565');
    if (line.gql) {
      readGql(line, st);
      return [];
    }
    const u = USE.exec(line.text);
    if (u) {
      readUse(u[1], line, st);
      return [];
    }
    /** @type {Op[]} */
    const ops = [];
    /** @type {string[]} */
    const heads = [];
    /** @type {{ role: string, name?: string, type?: string | null, desc?: Desc, empty?: string } | null} */
    let lastRole = null;
    const segments = splitAt(line.text, ';');
    for (const seg of segments) {
      if (!trim(seg)) continue;
      for (const piece of st.block === 'Lists' && topColon(seg) >= 0 ? [seg] : pieces(seg)) {
        if (!trim(piece)) continue;
        // only the line's last item takes the lines under it: a colon item before it gives a kind
        if (lastRole) earlier(lastRole, ops, st, line.n);
        const r = readItem(piece, line, st, level);
        ops.push(...r.ops);
        heads.push(...r.heads);
        lastRole = r.role;
      }
    }
    if (parent) fromParent(parent, heads, line, ops);
    // the lines under this one: text for a key with no value or a route, else items under a header or a list entry
    const kids = line.children;
    /** @type {{ from?: string, type?: string | null, desc?: Desc, under?: string } | null} */
    let spec = null;
    if (lastRole?.role === 'empty' || (lastRole?.role === 'thing' && kids.length && ROUTES[st.block])) {
      const key = lastRole.role === 'empty' ? /** @type {string} */ (lastRole.empty) : ROUTES[st.block];
      ops.push({
        op: 'thing',
        name: /** @type {string} */ (lastRole.name),
        kinds: [],
        props: { [key]: ['list', textsUnder(kids)] },
      });
      st.apply(ops, line.n);
      return heads;
    }
    if (lastRole?.role === 'header') {
      if (st.block === 'Lists') spec = { under: lastRole.name };
      else if (!kids.length) {
        // a colon line with nothing under it gives a kind: Alice: Person
        ops.push({
          op: 'thing',
          name: /** @type {string} */ (lastRole.name),
          kinds: [/** @type {string} */ (lastRole.type)],
          props: Object.create(null),
        });
      } else spec = { from: lastRole.name, type: lastRole.type };
    } else if (lastRole?.role === 'bare_header') {
      if (st.block === 'Lists') spec = { under: lastRole.name };
      else throw new Unread(line.n, 'GN559');
    } else if (lastRole?.role === 'bracket_header') spec = { desc: lastRole.desc };
    else if (st.block === 'Lists' && kids.length && heads.length) spec = { under: heads[0] };
    if (!spec && kids.length) {
      st.apply(ops, line.n);
      st.problems.push({ line: kids[0].n, code: 'GN560' });
      return heads;
    }
    st.apply(ops, line.n);
    if (spec)
      for (const kid of kids) {
        const kidSpec = { ...spec };
        if (kidSpec.from !== undefined) kidSpec.from = st.nameOf(kidSpec.from);
        if (kidSpec.under !== undefined) kidSpec.under = st.nameOf(kidSpec.under);
        readLine(kid, st, level + 1, kidSpec);
      }
    return heads;
  } catch (e) {
    if (!(e instanceof Unread)) throw e;
    st.problems.push({ line: e.line, code: e.code });
    return null;
  }
}

/**
 * A use line, from the text after the word use. It is read only in Kinds or Lists, and takes no lines under it.
 * @param {string} text @param {Line} line @param {ReaderState} st
 */
function readUse(text, line, st) {
  if (st.block !== 'Kinds' && st.block !== 'Lists') throw new Unread(line.n, 'GN564');
  const rest = trim(text);
  const mv = USE_VERSION.exec(rest),
    ma = USE_ADDRESS.exec(rest);
  /** @type {Omit<NUse, 'line'>} */
  let use;
  if (mv) use = { name: mv[1], version: mv[2], address: null };
  else if (ma) use = { name: ma[1], version: null, address: ma[2] };
  else if (USE_NAME.test(rest)) use = { name: rest, version: null, address: null };
  else throw new Unread(line.n, 'GN554');
  if (line.children.length) throw new Unread(line.children[0].n, 'GN560');
  st.apply([{ op: 'use', use }], line.n);
}

/**
 * What a header above gives each first thing of a line under it: a link from it, its bracket, or an entry under it.
 * @param {{ from?: string, type?: string | null, desc?: Desc, under?: string }} parent @param {string[]} heads
 * @param {Line} line @param {Op[]} ops
 */
function fromParent(parent, heads, line, ops) {
  const none = () => Object.create(null);
  for (const h of heads) {
    if (parent.from !== undefined) {
      const link = { from: parent.from, type: parent.type ?? null, to: h, direction: 'one', props: none() };
      ops.push({ op: 'link', link: { ...link, order: line.order } });
    }
    if (parent.desc) {
      const d = parent.desc;
      ops.push({ op: 'thing', name: h, kinds: d.kind === null ? [] : [d.kind], props: { ...d.props } });
    }
    if (parent.under !== undefined) {
      const link = { from: h, type: UNDER, to: parent.under, direction: 'one', props: none() };
      ops.push({ op: 'link', link: { ...link, order: line.order } });
    }
  }
}

/**
 * An item that is not its line's last, so takes no lines under it: a colon item gives its thing a kind, Alice: Person,
 * and one with no type is GN559 outside Lists.
 * @param {{ role: string, name?: string, type?: string | null }} role @param {Op[]} ops @param {ReaderState} st
 * @param {number} line
 */
function earlier(role, ops, st, line) {
  if (st.block === 'Lists') return;
  if (role.role === 'bare_header') throw new Unread(line, 'GN559');
  if (role.role === 'header')
    ops.push({
      op: 'thing',
      name: /** @type {string} */ (role.name),
      kinds: [/** @type {string} */ (role.type)],
      props: Object.create(null),
    });
}

/** The text of each line under a line, and of the lines under those, in order. @param {Line[]} kids @returns {NValue[]} */
function textsUnder(kids) {
  /** @type {NValue[]} */
  const out = [];
  for (const kid of kids) {
    out.push(['text', kid.text]);
    out.push(...textsUnder(kid.children));
  }
  return out;
}

module.exports = { linesOf, useName, LineParser, fromGql, readGql, readLine, earlier, textsUnder };
