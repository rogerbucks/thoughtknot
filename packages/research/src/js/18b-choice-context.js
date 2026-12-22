/* ---------- The context of a choice (spec/42). ---------- */
/* A choice about items shows those items, and why the choice is there, so nobody has to leave the screen to decide.
   Claude gets the same facts when the choice is talked over (18a). */
var CTX_LINKS = 3;

/* A short list. What does not fit opens in place, so "and 2 more" always shows the two. */
function ctxList(texts, name) {
  var line = function (t) {
      return h('li', { text: t });
    },
    more = texts.slice(CTX_LINKS);
  if (!texts.length) return null;
  return h(
    'div',
    { class: 'small' },
    h('ul', { class: 'ctx-links', 'aria-label': name }, texts.slice(0, CTX_LINKS).map(line)),
    more.length
      ? h(
          'details',
          null,
          h('summary', { text: 'and ' + more.length + ' more' }),
          h('ul', { class: 'ctx-links' }, more.map(line)),
        )
      : null,
  );
}

/* The kind, code, owner and version, in one line. */
function ctxWhat(i) {
  return [T ? kindName(i.kind) : i.kind, i.code, i.owner, i.version ? 'version ' + i.version : '']
    .filter(Boolean)
    .join(' \u00b7 ');
}
/* An item's links, read in its own direction. A link whose other end is gone is left out. */
function ctxLinks(i) {
  var out = [];
  (S.rels || []).forEach(function (r) {
    if (r.from !== i.id && r.to !== i.id) return;
    var o = conceptById(r.from === i.id ? r.to : r.from);
    if (!o) return;
    var verb = r.label || 'relates to';
    out.push({ item: o, text: r.from === i.id ? verb + ' ' + vLabel(o) : vLabel(o) + ' ' + verb + ' this' });
  });
  return out;
}
/* Where it sits. An item of another workspace names that workspace. */
function ctxWhere(i, where) {
  if (where) return where;
  if (T && i.topic === T.id) return '';
  var t = (S.topics || []).filter(function (x) {
    return x.id === i.topic;
  })[0];
  return t ? 'In ' + t.name : '';
}
/* One item as a small block. where: an optional line on where it sits. */
function ctxItem(i, where) {
  var links = ctxLinks(i),
    at = ctxWhere(i, where),
    said = i.definition || i.note;
  return h(
    'div',
    { class: 'ctx-item', 'data-ctx': i.id },
    h('div', { class: 'ctx-name' }, h('strong', { text: vLabel(i) }), ' ', pill(i.status)),
    h('div', { class: 'small mute', text: ctxWhat(i) }),
    at ? h('div', { class: 'small', text: at }) : null,
    h('div', { class: 'small' + (said ? '' : ' mute'), text: said ? trunc(said, 240) : 'No definition yet.' }),
    h('div', {
      class: 'small mute',
      text: links.length ? links.length + (links.length === 1 ? ' link' : ' links') : 'No links yet.',
    }),
    ctxList(
      links.map(function (l) {
        return l.text;
      }),
      'Links of ' + i.name,
    ),
  );
}
/* Several items side by side. They stack where there is no room. */
function ctxRow(items) {
  items = items.filter(Boolean);
  if (!items.length) return null;
  return h(
    'div',
    { class: 'ctx-row' },
    items.map(function (i) {
      return ctxItem(i);
    }),
  );
}
/* The same facts as lines for Claude. An item held back from Obsidian gives none, also as another item's link. */
function ctxFacts(i, where) {
  if (!i || shareBlocked(i)) return [];
  var links = ctxLinks(i).filter(function (l) {
    return !shareBlocked(l.item);
  });
  var at = ctxWhere(i, where);
  return [
    vLabel(i) +
      ' [' +
      ctxWhat(i) +
      ', status: ' +
      (i.status || 'not checked') +
      ']' +
      (at ? '. ' + at : '') +
      (i.definition ? '. Definition: ' + i.definition : '') +
      (i.note ? '. Note: ' + i.note : ''),
    links.length
      ? 'Links of ' +
        vLabel(i) +
        ': ' +
        links
          .slice(0, 8)
          .map(function (l) {
            return l.text;
          })
          .join('; ')
      : '',
  ].filter(Boolean);
}
function ctxAllFacts(items) {
  return items.filter(Boolean).reduce(function (out, i) {
    return out.concat(ctxFacts(i));
  }, []);
}
/* The items a text names, by whole name or code, longest name first. */
function itemsNamed(text, most) {
  var t = ' ' + String(text || '').toLowerCase() + ' ',
    edge = /[a-z0-9]/,
    has = function (n) {
      n = String(n || '')
        .toLowerCase()
        .trim();
      var at = n.length > 1 ? t.indexOf(n) : -1;
      return at > 0 && !edge.test(t[at - 1]) && !edge.test(t[at + n.length]);
    };
  return I.filter(function (i) {
    return has(i.name) || has(i.code);
  })
    .sort(function (a, b) {
      return b.name.length - a.name.length;
    })
    .slice(0, most || 3);
}

/* ---------- A suggested link, the same card on every screen. ---------- */
/* a, b: the two items. why: the reason. acts: as suggestActs takes them (18c). Optional: about, details, whereA, whereB, key,
   title, effect, evidence, sure and keepAs (18c). Effect says what accepting changes. Evidence is lines, such as words quoted from both. */
function linkSuggestion(spec) {
  var a = spec.a,
    b = spec.b,
    evidence = spec.evidence || [],
    title = spec.title || vLabel(a) + ' \u2194 ' + vLabel(b);
  return h(
    'div',
    { class: 'ctx-link', role: 'group', 'aria-label': title },
    h('div', { class: 'ctx-row' }, ctxItem(a, spec.whereA), ctxItem(b, spec.whereB)),
    spec.why ? h('p', { class: 'small ctx-why' }, h('strong', { text: 'Why it is suggested: ' }), spec.why) : null,
    evidence.length ? ctxList(evidence, 'What it is based on') : null,
    spec.sure ? h('p', { class: 'small' }, h('strong', { text: 'How sure: ' }), spec.sure) : null,
    spec.effect ? h('p', { class: 'small' }, h('strong', { text: 'If you accept: ' }), spec.effect) : null,
    h(
      'div',
      { class: 'acts' },
      suggestActs(spec.key || 'link' + [a.id, b.id].sort().join('|'), spec.acts, function () {
        return {
          title: title,
          why: spec.why,
          keepAs: spec.keepAs,
          about: spec.about || 'A suggested link',
          items: [a, b],
          details: [
            'Why it is suggested: ' + (spec.why || 'not given'),
            spec.sure ? 'How sure: ' + spec.sure : '',
            spec.effect ? 'If accepted: ' + spec.effect : '',
          ]
            .concat(evidence)
            .concat(spec.details || [])
            .concat(ctxFacts(a, spec.whereA), ctxFacts(b, spec.whereB)),
        };
      }),
    ),
  );
}

/* ---------- Context at the top of the open form. ---------- */
/* node: what to show. spec: what Claude also gets when a dropdown of the form is talked over: {details, items}. With
   spec.title the form also gets the talk button, whose choices are the form's own buttons. */
function formContext(node, spec) {
  var f = dlg.querySelector('form.frm');
  if (!f) return;
  if (node) f.prepend(h('div', { class: 'ctx-form' }, node));
  f.talkCtx = spec;
  if (!spec.title) return;
  var row = f.querySelector(':scope > .frow'),
    own = [].slice.call(row.querySelectorAll('button'));
  add(row, [
    talkBtn(function () {
      return Object.assign({}, spec, {
        choices: own
          .slice()
          .reverse()
          .map(function (b) {
            return {
              label: b.textContent,
              run: function () {
                b.click();
              },
            };
          }),
      });
    }),
  ]);
}
