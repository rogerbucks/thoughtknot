// Finds the words in a screen's code that a person reads but no word list holds (#3470), so they can't be translated.
// ESLint runs it on every file in `web/` that is not in `scripts/words-to-move.mjs`.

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

const GAP = '\u0000';
const TAGS = /^(?:a|audio|button|canvas|iframe|img|input|select|summary|svg|textarea|video)$/;
/** Whether text reads as words: a capital with small letters, or several words. Class names and selectors don't. */
export function isWords(text) {
  const words = text.replaceAll(GAP, ' ').replace(/\s+/g, ' ').trim();
  if (!/\p{Ll}/u.test(words) && words !== 'OK') return false;
  // An address, a selector, a style, a piece of code or a name such as CustomEvent.
  if (/^(?:https?:|data:|\/|\.\/|#|@|--)|[[{};<>]|=>|\w\((?!s\))|\w:\w|\w=\w/.test(words)) return false;
  if (text.includes(`:${GAP}`)) return false;
  if (/^[A-Z][a-z]+(?:[A-Z][a-z]*)+$|^[\d.\s]*(?:px|em|rem|ms|deg|KB|MB)\b/.test(words)) return false;
  const parts = words.split(' ');
  if (parts.length === 1) {
    if (/^\p{Lu}\p{Ll}+(?:['’-]\p{L}+)*[.…:!?,]*$/u.test(words)) return true;
    // `3 items` are words, and `row 3` and `items-3` are names in the code.
    return new RegExp(`${GAP}\\s+\\p{Ll}{3,}[.,:]?$`, 'u').test(text);
  }
  if (parts.every((part) => TAGS.test(part.replace(',', '')))) return false;
  if (parts.some((part) => /^\.?(?:tk|mm|is|has|btn|stage|ui)-/.test(part))) return false;
  const read = parts.filter(
    (part) => /^["“(·]?\p{L}[\p{L}'’-]*["”).,:;!?…]*$/u.test(part) && !/^[a-z]+(?:-[a-z0-9]+)+$/.test(part),
  );
  return read.length >= Math.max(1, parts.filter((part) => /[\p{L}\p{N}]/u.test(part)).length / 2);
}

const nameOf = (node) => (node.type === 'MemberExpression' ? nameOf(node.property) : (node.name ?? node.value));

/** The words outside a list, each with its place in the code. */
export function looseWords(tree) {
  const found = [];
  /** What `wordsFor()` gave. The first thing it is asked for is a key. */
  const lists = new Set();
  const see = (node, text) => isWords(text) && found.push({ node, text: text.replaceAll(GAP, '…').trim() });
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return void node.forEach(walk);
    if (/^(?:Import|Export(?:All|Named))/.test(node.type) && node.source) return;
    if (node.type === 'Literal') return void (typeof node.value === 'string' && see(node, node.value));
    if (node.type === 'TemplateLiteral') {
      see(node, node.quasis.map((q) => q.value.cooked).join(GAP));
      return void walk(node.expressions);
    }
    if (node.type === 'BinaryExpression' && /^[!=]=/.test(node.operator)) return;
    if (node.type === 'VariableDeclarator' && nameOf(node.init?.callee ?? {}) === 'wordsFor') lists.add(node.id.name);
    if (node.type === 'SwitchCase') return void walk(node.consequent);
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
      // So are names that are split into a list.
      if (!(name === 'split' || (name === 'includes' && node.callee.object.type === 'ArrayExpression')))
        walk(node.callee);
      if (name === 'setAttribute' && !READ_ATTRIBUTES.test(node.arguments[0]?.value)) return;
      // The words stand after the document, the tag and the class.
      if (name === 'mk' || name === 'el') return void walk(node.arguments.slice(name === 'mk' ? 3 : 2));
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
