// Finds the words in a screen's code that a person reads but no word list holds (#3470), so they can't be translated.
// ESLint runs it on every file in `web/`.

/** Where words are for the computer, or for the next programmer. */
const NOT_SHOWN = new Set(
  `Error TypeError RangeError querySelector querySelectorAll closest matches addEventListener removeEventListener
  getElementById createElement createElementNS getItem setItem removeItem includes startsWith endsWith indexOf split
  hasAttribute getAttribute removeAttribute setProperty getPropertyValue RegExp warn info debug error log api fetch
  prepare matchMedia dispatchEvent CustomEvent Event`.split(/\s+/),
);
/** Attributes that a person reads or hears. The others, such as `role`, are for the browser. */
const READ_ATTRIBUTES =
  /^(?:aria-(?:label|description|valuetext|roledescription|placeholder)|title|placeholder|alt|label)$/;
const CODE_NAMES =
  /^(?:class(?:Name)?|id|type|key|kind|role|style|cssText|dataset|href|src|rel|method|headers|font|fill|stroke|transition|transform|d|k)$/;

/** How sure a record is, as it is stored and compared. A screen that shows one has it in its list. */
const STORED = new Set(['not checked', 'my link']);

const GAP = '\u0000';
const TAGS = /^(?:a|audio|button|canvas|iframe|img|input|select|summary|svg|textarea|video)$/;
/** Whether text reads as words: a capital with small letters, or several words. Class names and selectors don't. */
export function isWords(text) {
  const words = text.replaceAll(GAP, ' ').replace(/\s+/g, ' ').trim();
  // Words in capitals are for a person when there are a few of them. One by itself is mostly a name such as SUM.
  const isLoud = /(?:^|[^\p{L}_-])\p{Lu}{3,}(?:[^\p{L}\p{N}_-]+\p{Lu}{2,})+(?![\p{L}_-])/u.test(words);
  if (!/\p{Ll}/u.test(words) && words !== 'OK' && !isLoud) return false;
  // An address, a selector, a style, a piece of code or a name such as CustomEvent.
  if (/^(?:https?:|data:|\/(?!\s)|\.\/|#|@|--)|[[{}]|=>|\w\((?!s\))|\w:\w|\w=\w/.test(words)) return false;
  // Keys that are pressed one after the other, such as `g f`.
  if (/^\p{L}(?: \p{L})+$/u.test(words)) return false;
  // A sentence can have these as well.
  if (/[;<>]/.test(words) && !/^[^<>]*\p{Lu}\p{Ll}+ [^:=]*\p{Ll} \p{Ll}[^:=]*$|^< \d/u.test(words)) return false;
  if (text.includes(`:${GAP}`)) return false;
  // A name in the code that ends in a number, such as `arrow-3`.
  if (new RegExp(`^[\\p{Ll}-]+-${GAP}\\S*$`, 'u').test(text)) return false;
  if (/^[A-Z][a-z]+(?:[A-Z][a-z]*)+$|^[\d.\s]*(?:px|em|rem|ms|deg|KB|MB)\b/.test(words)) return false;
  const parts = words.split(' ');
  if (parts.length === 1) {
    if (/^\p{Lu}\p{Ll}+(?:['’-]\p{L}+)*[.…:!?,]*$/u.test(words)) return true;
    // `3 items` are words, and `row 3` and `items-3` are names in the code.
    return new RegExp(`${GAP}\\s+\\p{Ll}{3,}[.,:]?$|^\\p{Ll}{4,} ${GAP}$`, 'u').test(text);
  }
  if (parts.every((part) => TAGS.test(part.replace(',', '')))) return false;
  if (parts.some((part) => /^\.?(?:tk|mm|is|has|btn|stage|ui)-/.test(part))) return false;
  const read = parts.filter(
    (part) => /^["“(·]?\p{L}[\p{L}'’-]*["”).,:;!?…]*$/u.test(part) && !/^[a-z]+(?:-[a-z0-9]+)+$/.test(part),
  );
  return read.length >= Math.max(1, parts.filter((part) => /[\p{L}\p{N}]/u.test(part)).length / 2);
}

/** The parts of `'a ' + b + ' c'` in their order, or null for a sum that has no text. */
function joined(node) {
  if (node.type !== 'BinaryExpression' || node.operator !== '+') return null;
  const parts = [...(joined(node.left) ?? [node.left]), ...(joined(node.right) ?? [node.right])];
  return parts.some((part) => typeof part.value === 'string' || part.type === 'TemplateLiteral') ? parts : null;
}
/** The text of joined parts, with a gap for each value. */
const textOf = (part) =>
  typeof part.value === 'string'
    ? part.value
    : part.type === 'TemplateLiteral'
      ? part.quasis.map((one) => one.value.cooked).join(GAP)
      : GAP;

const nameOf = (node) => (node.type === 'MemberExpression' ? nameOf(node.property) : (node.name ?? node.value));

/** The words outside a list, each with its place in the code. */
export function looseWords(tree) {
  const found = [];
  /** What `wordsFor()` gave. The first thing it is asked for is a key. */
  const lists = new Set();
  const see = (node, text) =>
    !STORED.has(text) && isWords(text) && found.push({ node, text: text.replaceAll(GAP, '…').trim() });
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return void node.forEach(walk);
    if (/^(?:Import|Export(?:All|Named))/.test(node.type) && node.source) return;
    if (node.type === 'Literal') return void (typeof node.value === 'string' && see(node, node.value));
    if (node.type === 'TemplateLiteral') {
      see(node, node.quasis.map((q) => q.value.cooked).join(GAP));
      return void walk(node.expressions);
    }
    const parts = joined(node);
    if (parts) {
      see(node, parts.map(textOf).join(''));
      const values = parts.filter((part) => typeof part.value !== 'string');
      return void walk(values.map((part) => (part.type === 'TemplateLiteral' ? part.expressions : part)));
    }
    if (node.type === 'BinaryExpression' && /^[!=]=/.test(node.operator)) return;
    if (node.type === 'VariableDeclarator' && nameOf(node.init?.callee ?? {}) === 'wordsFor') lists.add(node.id.name);
    if (node.type === 'SwitchCase') return void walk(node.consequent);
    // An action names its group in English. `groupName()` changes it when it is drawn.
    if (node.type === 'ObjectExpression' && node.properties.some(({ key }) => key && nameOf(key) === 'scope'))
      return void walk(node.properties.filter(({ key }) => !key || nameOf(key) !== 'group'));
    if (node.type === 'Property') {
      if (node.computed) walk(node.key);
      return void (CODE_NAMES.test(nameOf(node.key)) && node.value.type !== 'ArrowFunctionExpression'
        ? null
        : walk(node.value));
    }
    if (node.type === 'AssignmentExpression' && CODE_NAMES.test(nameOf(node.left) ?? '')) return;
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
      const name = nameOf(node.callee);
      if (name === 'wordsFor') return;
      if (lists.has(name)) return void walk(node.arguments.slice(1));
      // Keys, such as ['Enter', 'Home'].includes(ev.key).
      // So are names in small letters that are split into a list. With a capital, they may be words to show.
      const { object } = node.callee;
      const isKeys = name === 'includes' && object?.type === 'ArrayExpression';
      if (!isKeys && !(name === 'split' && !/\p{Lu}/u.test(object?.value ?? 'A'))) walk(node.callee);
      if (name === 'setAttribute' && !READ_ATTRIBUTES.test(node.arguments[0]?.value)) return;
      if (name === 'setAttr' && !READ_ATTRIBUTES.test(node.arguments[1]?.value)) return;
      // The words stand after the tag and the class, and in newer screens the document is before those.
      if (name === 'mk' || name === 'el') {
        const hasDoc = name === 'mk' && nameOf(node.arguments[0] ?? {}) === 'doc';
        return void walk(node.arguments.slice(hasDoc ? 3 : 2));
      }
      // The second one is the names of keys, as the browser has them.
      if (name === 'withKeys') return void walk(node.arguments.filter((_, i) => i !== 1));
      if (!NOT_SHOWN.has(name)) return void walk(node.arguments);
      return void walk(node.arguments.filter((one) => /Function/.test(one.type)));
    }
    if (node.type === 'MemberExpression')
      return void (walk(node.object), node.computed && node.property.type !== 'Literal' && walk(node.property));
    for (const [key, value] of Object.entries(node))
      if (key !== 'loc' && key !== 'parent' && value && typeof value === 'object') walk(value);
  };
  walk(tree.body);
  return found;
}

/** The rule for ESLint. */
export const wordsInAList = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { loose: 'Put "{{text}}" in a word list with wordsFor(), so it can be translated.' },
  },
  create: (context) => ({
    Program(tree) {
      for (const { node, text } of looseWords(tree)) context.report({ node, messageId: 'loose', data: { text } });
    },
  }),
};

const isList = ({ defs }) => defs.some(({ node }) => nameOf(node.init?.callee ?? {}) === 'wordsFor');

/** The rule for ESLint that a variable of the same name does not hide a word list where the list is asked for words. */
export const wordListInSight = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { hidden: 'Another "{{name}}" hides the word list here. Give one of them another name.' },
  },
  create: (context) => ({
    Program() {
      const { scopes } = context.sourceCode.scopeManager;
      const names = new Set(scopes.flatMap(({ variables }) => variables.filter(isList).map(({ name }) => name)));
      for (const { identifier, resolved } of scopes.flatMap(({ references }) => references)) {
        const { name, parent } = identifier;
        if (!names.has(name) || parent.type !== 'CallExpression' || parent.callee !== identifier) continue;
        if (!resolved || !isList(resolved)) context.report({ node: identifier, messageId: 'hidden', data: { name } });
      }
    },
  }),
};

/** The keys that a call can ask a list for, where the code says them. */
const keysIn = (node) =>
  node?.type === 'ConditionalExpression'
    ? [...keysIn(node.consequent), ...keysIn(node.alternate)]
    : typeof node?.value === 'string'
      ? [node.value]
      : [];

/** What is wrong with a call: a key that the list does not have, or a gap in its words that gets no value. */
function faultOf(words, key, given) {
  const entry = words.find((one) => one.type === 'Property' && nameOf(one.key) === key)?.value;
  if (!entry) return 'noKey';
  const texts = (entry.type === 'ObjectExpression' ? entry.properties.map((one) => one.value) : [entry]).map((one) =>
    String(one.value ?? one.quasis?.map((part) => part.value.cooked).join('') ?? ''),
  );
  const gaps = texts.flatMap((text) => [...text.matchAll(/\{([a-z][a-zA-Z0-9]*)\}/g)].map(([, name]) => name));
  return gaps.some((name) => !given.includes(name)) ? 'noValue' : null;
}

/** The rule for ESLint that a word list has each key it is asked for, and gets a value for each gap in the words. */
export const wordListFilled = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      noKey: 'This word list has no "{{key}}".',
      noValue: 'The words of "{{key}}" have a gap, such as {name}, that gets no value here.',
    },
  },
  create: (context) => ({
    Program() {
      for (const { variables } of context.sourceCode.scopeManager.scopes)
        for (const list of variables.filter(isList)) {
          const words = list.defs[0].node.init.arguments[1]?.properties;
          for (const { identifier } of words ? list.references : []) {
            const { parent } = identifier;
            if (parent.type !== 'CallExpression' || parent.callee !== identifier) continue;
            const [asked, values] = parent.arguments;
            const given = values?.properties ?? [];
            if ((values && !values.properties) || given.some((one) => one.type !== 'Property')) continue;
            for (const key of keysIn(asked)) {
              const messageId = faultOf(
                words,
                key,
                given.map((one) => nameOf(one.key)),
              );
              if (messageId) context.report({ node: asked, messageId, data: { key } });
            }
          }
        }
    },
  }),
};
