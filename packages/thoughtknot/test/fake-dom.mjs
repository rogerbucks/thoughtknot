// A small stand-in for the browser's document, enough to build and press the note screen's controls.

function makeClassList(el) {
  const tokens = () => new Set((el.className || '').split(/\s+/).filter(Boolean));
  const save = (set) => {
    el.className = [...set].join(' ');
  };
  return {
    add: (...names) => {
      const s = tokens();
      for (const n of names) if (n) s.add(n);
      save(s);
    },
    remove: (...names) => {
      const s = tokens();
      for (const n of names) s.delete(n);
      save(s);
    },
    contains: (name) => tokens().has(name),
    toggle: (name, force) => {
      const s = tokens();
      const next = typeof force === 'boolean' ? force : !s.has(name);
      if (next) s.add(name);
      else s.delete(name);
      save(s);
      return next;
    },
  };
}

function matchesSelector(el, sel) {
  if (!el || !sel) return false;
  if (sel.includes(', ')) return sel.split(', ').some((one) => matchesSelector(el, one));
  if (sel.includes(' > ')) {
    const [outer, inner] = sel.split(' > ');
    return matchesSelector(el, inner) && matchesSelector(el.parentNode, outer);
  }
  if (sel === '[dir]') return el.hasAttribute('dir');
  if (sel.startsWith('.')) {
    const names = (el.className || '').split(/\s+/);
    return sel
      .slice(1)
      .split('.')
      .every((name) => names.includes(name));
  }
  const [, data, wanted] = /^\[data-([a-z-]+)(?:="([^"]*)")?\]$/.exec(sel) || [];
  if (data) {
    const value = el.dataset?.[data.replace(/-(.)/g, (_, c) => c.toUpperCase())];
    return wanted === undefined ? Boolean(value) : value === wanted;
  }
  const [, attr] = /^\[([a-z-]+)\]$/.exec(sel) || [];
  if (attr) return el.hasAttribute?.(attr) ?? false;
  return el.tagName === sel.toUpperCase();
}

export function makeFakeDoc() {
  const doc = { activeElement: null };
  function makeEl(tag) {
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      value: '',
      type: '',
      placeholder: '',
      title: '',
      dataset: {},
      style: {},
      attrs: {},
      children: [],
      parentNode: null,
      selectionStart: 0,
      selectionEnd: 0,
      focused: false,
      get textContent() {
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        if (v !== '') return;
        // Chrome counts being taken away as losing the focus.
        const at = doc.activeElement;
        if (at && at !== el && el.contains(at)) {
          doc.activeElement = null;
          at.onblur?.();
        }
        el.children = [];
      },
      get parentElement() {
        return el.parentNode ?? null;
      },
      get isConnected() {
        return Boolean(el.parentNode);
      },
      get firstChild() {
        return el.children[0] ?? null;
      },
      get nextSibling() {
        const row = el.parentNode?.children ?? [];
        return row[row.indexOf(el) + 1] ?? null;
      },
      get nextElementSibling() {
        return el.nextSibling;
      },
      after(...nodes) {
        const next = el.nextSibling;
        for (const n of nodes) el.parentNode.insertBefore(n, next);
      },
      /** Without what is in it. As in a browser, `dataset` goes along only as attributes. */
      cloneNode() {
        const copy = makeEl(el.tagName ?? el.localName);
        for (const [name, value] of Object.entries(el.attrs)) copy.setAttribute(name, value);
        return copy;
      },
      insertBefore(child, next) {
        el.appendChild(child);
        if (next) {
          el.children.pop();
          el.children.splice(el.children.indexOf(next), 0, child);
        }
        return child;
      },
      get lastChild() {
        return el.children.length > 0 ? el.children[el.children.length - 1] : null;
      },
      setAttribute(k, v) {
        el.attrs[k] = String(v);
        if (k === 'class') el.className = String(v);
        if (k.startsWith('data-')) el.dataset[k.slice(5).replace(/-(.)/g, (_, c) => c.toUpperCase())] = String(v);
      },
      getAttribute(k) {
        return el.attrs[k] ?? null;
      },
      hasAttribute: (k) => k in el.attrs,
      removeAttribute(k) {
        delete el.attrs[k];
      },
      appendChild(child) {
        if (child.parentNode && child.parentNode !== el) {
          child.parentNode.removeChild(child);
        } else if (child.parentNode === el) {
          el.children = el.children.filter((c) => c !== child);
        }
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      before(...nodes) {
        for (const n of nodes) el.parentNode.insertBefore(n, el);
      },
      prepend(...nodes) {
        for (const n of nodes) el.insertBefore(n, el.children[0]);
      },
      append(...nodes) {
        const asNode = (n) => (typeof n === 'string' ? Object.assign(makeEl('#text'), { textContent: n }) : n);
        for (const n of nodes) el.appendChild(asNode(n));
      },
      removeChild(child) {
        el.children = el.children.filter((c) => c !== child);
        if (child.parentNode === el) child.parentNode = null;
        return child;
      },
      remove() {
        el.parentNode?.removeChild(el);
      },
      replaceWith(...next) {
        const parent = el.parentNode;
        if (!parent) return;
        const idx = parent.children.indexOf(el);
        if (idx >= 0) {
          for (const one of next) one.parentNode = parent;
          parent.children.splice(idx, 1, ...next);
          el.parentNode = null;
        }
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const c of node.children || []) {
            if (matchesSelector(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        listeners.set(
          type,
          arr.filter((f) => f !== fn),
        );
      },
      dispatch(type, ev = {}) {
        let isStopped = false;
        const payload = { target: el, preventDefault() {}, stopPropagation() {}, ...ev };
        payload.stopImmediatePropagation = () => {
          isStopped = true;
          ev.stopImmediatePropagation?.();
        };
        for (const fn of listeners.get(type) || []) if (!isStopped) fn(payload);
      },
      focus() {
        el.focused = true;
        doc.activeElement = el;
      },
      blur() {
        if (doc.activeElement === el) doc.activeElement = null;
        el.onblur?.();
      },
      contains(other) {
        for (let cur = other; cur; cur = cur.parentNode) if (cur === el) return true;
        return false;
      },
      setSelectionRange(start, end) {
        el.selectionStart = start;
        el.selectionEnd = end;
      },
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 50 }),
      ownerDocument: doc,
      clientWidth: 100,
      clientLeft: 0,
      clientTop: 0,
      offsetWidth: 100,
      offsetHeight: 50,
    };
    el.classList = makeClassList(el);
    return el;
  }
  doc.defaultView = {
    getComputedStyle: () => ({
      fontSize: '15px',
      paddingLeft: '0px',
      paddingRight: '0px',
      paddingTop: '0px',
      paddingBottom: '0px',
    }),
  };
  doc.createElement = (tag) => makeEl(tag);
  doc.createElementNS = (_ns, tag) => makeEl(tag);
  return doc;
}
