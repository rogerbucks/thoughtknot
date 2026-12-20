/* ---------- data model (stream O, step 1: defaults as data, read only) ---------- */
// The kinds, relationship verbs and mapping strengths, with plain meanings, so a person
// and Claude read the same model. Per-topic editing comes after private storage (stream P).
var KIND_FIELDS = {
  document: {
    fields: ['name', 'code', 'owner', 'version', 'asOf', 'url', 'note'],
    required: ['name'],
    suggested: ['owner', 'version'],
    meaning: 'A published document or standard, owned by someone, with versions.',
  },
  framework: {
    fields: ['name', 'code', 'owner', 'version', 'asOf', 'url', 'note'],
    required: ['name'],
    suggested: ['owner'],
    meaning: 'A framework, regime or source that organises requirements or guidance.',
  },
  term: {
    fields: ['name', 'code', 'note'],
    required: ['name'],
    suggested: ['note'],
    meaning: 'A word or phrase the subject uses, with its plain-English meaning.',
  },
};
var VERB_MODEL = {
  contains: { inverse: 'is part of', meaning: 'The first holds the second as one of its parts.' },
  'is part of': { inverse: 'contains', meaning: 'The first is one of the parts of the second.' },
  'maps to': {
    inverse: 'is mapped from',
    meaning: 'The first corresponds to the second in another scheme. Say how closely with a strength.',
    strength: true,
  },
  implements: { inverse: 'is implemented by', meaning: 'The first puts the second into practice.' },
  supersedes: { inverse: 'is superseded by', meaning: 'The first replaces the second.', sameKind: true },
  'depends on': { inverse: 'is needed by', meaning: 'The first needs the second to work or make sense.' },
  references: { inverse: 'is referenced by', meaning: 'The first cites the second.' },
};
// The five SKOS mapping relations, in plain English.
var STRENGTHS = [
  ['exact', 'Exact match', 'Interchangeable: same meaning in both schemes.'],
  ['close', 'Close match', 'Close enough to use in place of each other in most cases.'],
  ['broader', 'Broader', 'The target is wider than the source.'],
  ['narrower', 'Narrower', 'The target is narrower than the source.'],
  ['related', 'Related', 'Linked in meaning, but neither covers the other.'],
];
function dataModel() {
  return {
    kinds: KINDS.map(function (k) {
      var m = KIND_FIELDS[k[0]] || {};
      return {
        kind: k[0],
        label: k[1],
        refPrefix: k[2],
        meaning: m.meaning || '',
        fields: m.fields || [],
        required: m.required || [],
        suggested: m.suggested || [],
      };
    }),
    verbs: VERBS.map(function (v) {
      var m = VERB_MODEL[v] || {};
      return {
        verb: v,
        inverse: m.inverse || '',
        meaning: m.meaning || '',
        sameKindOnly: !!m.sameKind,
        takesStrength: !!m.strength,
      };
    }),
    mappingStrengths: STRENGTHS.map(function (s) {
      return { id: s[0], label: s[1], meaning: s[2] };
    }),
    statuses: [
      ['official', 'Published by the owner and confirmed by the person'],
      ['my link', 'An unofficial link'],
      ['not checked', "Not yet verified at the owner's source"],
    ].map(function (s) {
      return { status: s[0], meaning: s[1] };
    }),
    rules: [
      "Only the person's Confirm makes anything official.",
      'Relationship labels never imply order.',
      'One fact lives in one place; every other place is a view.',
    ],
  };
}
// Warn (never block) when a relationship breaks the model. Returns '' when it fits.
function relCheck(a, b, label, strength) {
  var v = String(label || '')
      .toLowerCase()
      .trim(),
    m = VERB_MODEL[v];
  if (!m) return 'The verb "' + label + '" is not in the model. Known verbs: ' + VERBS.join(', ') + '.';
  if (m.sameKind && a && b && a.kind !== b.kind)
    return '"' + v + '" joins things of the same kind, but this joins a ' + a.kind + ' to a ' + b.kind + '.';
  if (a && b && a.id && a.id === b.id) return 'An item cannot relate to itself.';
  if (m.strength && !strengthOf(strength))
    return (
      '"' +
      v +
      '" should say how close the match is: ' +
      STRENGTHS.map(function (s) {
        return s[0];
      }).join(', ') +
      '.'
    );
  return '';
}
function modelTool() {
  return {
    name: 'get_model',
    description:
      'Read the data model: kinds of item and their fields, relationship verbs with meanings and inverses, the five mapping strengths, and the trust statuses. Read it before adding items or relationships.',
    inputSchema: { type: 'object', properties: {} },
    execute: function () {
      return JSON.stringify(dataModel());
    },
  };
}

/* ---------- vocabulary and relationship helpers (stream O, steps 2-4) ---------- */
function akaList(v) {
  return (Array.isArray(v) ? v : String(v || '').split(','))
    .map(function (x) {
      return String(x).trim();
    })
    .filter(Boolean)
    .slice(0, 12);
}
// Find an item by its name, then its synonyms, then its code, ignoring case.
function findItem(name) {
  var n = String(name || '')
    .toLowerCase()
    .trim();
  if (!n) return null;
  return (
    I.find(function (i) {
      return String(i.name || '').toLowerCase() === n;
    }) ||
    I.find(function (i) {
      return akaList(i.aka).some(function (a) {
        return a.toLowerCase() === n;
      });
    }) ||
    I.find(function (i) {
      return String(i.code || '').toLowerCase() === n;
    }) ||
    null
  );
}
function strengthOf(id) {
  return (
    STRENGTHS.filter(function (s) {
      return s[0] === id;
    })[0] || null
  );
}
// The text shown on an arrow: the verb, plus the strength for "maps to".
function relLabel(r) {
  var s = strengthOf(r && r.strength);
  return String((r && r.label) || '') + (s && String(r.label).toLowerCase() === 'maps to' ? ' (' + s[0] + ')' : '');
}
function whoMade(r) {
  return r && r.by === 'claude' ? 'Claude' : r && r.by === 'you' ? 'you' : '';
}

/* ---------- per-topic model (stream O, step 1b) ---------- */
// Each topic can add its own kinds and verbs on top of the defaults. They are kept on the
// topic record (topic.model), so they follow the topic's privacy and sharing.
var BASE_KINDS = KINDS.slice(),
  BASE_VERBS = VERBS.slice(),
  BASE_KF = Object.assign({}, KIND_FIELDS),
  BASE_VM = Object.assign({}, VERB_MODEL);
var GEN_FIELDS = ['name', 'code', 'owner', 'version', 'asOf', 'url', 'note'];
function kindIds() {
  return KINDS.map(function (k) {
    return k[0];
  });
}
function okKind(k) {
  return kindIds().indexOf(k) >= 0 ? k : 'document';
}
function topicModel(t) {
  var m = (t && t.model) || {};
  return { kinds: Array.isArray(m.kinds) ? m.kinds : [], verbs: Array.isArray(m.verbs) ? m.verbs : [] };
}
// Rebuild KINDS, VERBS and their meanings in place for the current topic.
function applyTopicModel(t) {
  var m = topicModel(t);
  KINDS.length = 0;
  BASE_KINDS.forEach(function (k) {
    KINDS.push(k);
  });
  VERBS.length = 0;
  BASE_VERBS.forEach(function (v) {
    VERBS.push(v);
  });
  Object.keys(KIND_FIELDS).forEach(function (k) {
    delete KIND_FIELDS[k];
  });
  Object.assign(KIND_FIELDS, BASE_KF);
  Object.keys(VERB_MODEL).forEach(function (k) {
    delete VERB_MODEL[k];
  });
  Object.assign(VERB_MODEL, BASE_VM);
  m.kinds.forEach(function (k) {
    if (!k || !k.id || BASE_KF[k.id]) return;
    KINDS.push([k.id, k.label || k.id, k.prefix || k.id.charAt(0).toUpperCase()]);
    KIND_FIELDS[k.id] = {
      fields: GEN_FIELDS,
      required: ['name'],
      suggested: [],
      meaning: k.meaning || '',
      custom: true,
    };
  });
  m.verbs.forEach(function (v) {
    if (!v || !v.verb || BASE_VM[v.verb]) return;
    VERBS.push(v.verb);
    VERB_MODEL[v.verb] = { inverse: v.inverse || '', meaning: v.meaning || '', sameKind: !!v.sameKind, custom: true };
    if (v.inverse && !VERB_MODEL[v.inverse]) {
      VERB_MODEL[v.inverse] = {
        inverse: v.verb,
        meaning: 'Reverse of "' + v.verb + '".',
        custom: true,
        inverseOnly: true,
      };
    }
  });
}
function saveTopicModel(m) {
  return patch('topics', T.id, { model: m });
}
function modelPanel() {
  if (!T) return;
  var m = topicModel(T),
    used = function (k) {
      return I.some(function (i) {
        return i.kind === k;
      });
    },
    usedV = function (v) {
      return R.some(function (r) {
        return String(r.label).toLowerCase() === v;
      });
    };
  var kinds = tbl(
    ['Kind', 'Ref', 'Meaning', ''],
    KINDS.map(function (k) {
      var kf = KIND_FIELDS[k[0]] || {};
      return h(
        'tr',
        null,
        td(h('b', { text: k[1] })),
        td(h('span', { class: 'mono', text: k[2] })),
        td(kf.meaning || ''),
        td(
          kf.custom
            ? btn(
                'Remove',
                guard(function () {
                  if (used(k[0])) throw new Error('Items still use this kind. Move or delete them first.');
                  return saveTopicModel({
                    kinds: m.kinds.filter(function (x) {
                      return x.id !== k[0];
                    }),
                    verbs: m.verbs,
                  }).then(modelPanel);
                }),
                'danger',
              )
            : h('span', { class: 'small mute', text: 'default' }),
        ),
      );
    }),
  );
  var verbs = tbl(
    ['Verb', 'Reverse', 'Meaning', ''],
    VERBS.concat(
      Object.keys(VERB_MODEL).filter(function (k) {
        return VERB_MODEL[k].inverseOnly && VERBS.indexOf(k) < 0;
      }),
    ).map(function (v) {
      var vm = VERB_MODEL[v] || {};
      return h(
        'tr',
        null,
        td(h('b', { text: v })),
        td(vm.inverse || ''),
        td(
          vm.meaning || '',
          vm.sameKind ? h('div', { class: 'small mute', text: 'Same kind only' }) : null,
          vm.strength ? h('div', { class: 'small mute', text: 'Takes a match strength' }) : null,
        ),
        td(
          vm.custom && !vm.inverseOnly
            ? btn(
                'Remove',
                guard(function () {
                  if (usedV(v)) throw new Error('Relationships still use this verb.');
                  return saveTopicModel({
                    kinds: m.kinds,
                    verbs: m.verbs.filter(function (x) {
                      return x.verb !== v;
                    }),
                  }).then(modelPanel);
                }),
                'danger',
              )
            : h('span', { class: 'small mute', text: vm.inverseOnly ? 'reverse of "' + vm.inverse + '"' : 'default' }),
        ),
      );
    }),
  );
  modal(
    'Data model for ' + T.name,
    h(
      'div',
      { class: 'stack' },
      h('p', {
        class: 'small',
        text: 'The kinds of thing this workspace tracks and the ways they connect. Claude reads this before it adds anything. Defaults apply to every workspace; what you add here applies to this one only.',
      }),
      h('h3', { text: 'Kinds' }),
      kinds,
      h('div', { class: 'row' }, btn('Add kind', kindForm)),
      h('h3', { text: 'Relationship verbs' }),
      verbs,
      h('div', { class: 'row' }, btn('Add verb', verbForm)),
      h('h3', { text: 'Match strengths for "maps to"' }),
      h(
        'ul',
        { class: 'small' },
        STRENGTHS.map(function (s) {
          return h('li', null, h('b', { text: s[1] + ': ' }), s[2]);
        }),
      ),
    ),
  );
}
function kindForm() {
  var m = topicModel(T);
  openForm(
    'Add a kind',
    [
      {
        id: 'label',
        label: 'Name (plural)',
        placeholder: 'Regulations',
        hint: 'For example Regulations, Controls, Processes, Roles.',
      },
      {
        id: 'prefix',
        label: 'Reference letter',
        placeholder: 'R',
        hint: 'One or two capital letters. Items get refs like R1, R2.',
      },
      { id: 'meaning', label: 'What it means', type: 'textarea' },
    ],
    'Add',
    function (v) {
      if (!v.label) throw new Error('Name the kind.');
      var id = v.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .replace(/s$/, '');
      var pre = String(v.prefix || v.label.charAt(0))
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 2);
      if (!id || !pre) throw new Error('Use letters in the name and the reference letter.');
      if (kindIds().indexOf(id) >= 0)
        throw new Error('A kind called "' + id + '" already exists. Singular and plural names count as the same kind.');
      if (
        KINDS.some(function (k) {
          return k[2] === pre;
        })
      )
        throw new Error('Another kind already uses ' + pre + '.');
      return saveTopicModel({
        kinds: m.kinds.concat([{ id: id, label: v.label, prefix: pre, meaning: v.meaning }]),
        verbs: m.verbs,
      }).then(function () {
        setTimeout(modelPanel, 50);
        return false;
      });
    },
  );
}
function verbForm() {
  var m = topicModel(T);
  openForm(
    'Add a relationship verb',
    [
      {
        id: 'verb',
        label: 'Verb',
        placeholder: 'is governed by',
        hint: 'Neutral words. No order words such as then, next or before.',
      },
      { id: 'inverse', label: 'Reverse', placeholder: 'governs' },
      { id: 'meaning', label: 'What it means', type: 'textarea' },
      { id: 'sameKind', type: 'check', label: 'Only between things of the same kind' },
    ],
    'Add',
    function (v) {
      var vb = v.verb.toLowerCase();
      if (!vb) throw new Error('Name the verb.');
      if (ORDER_WORDS.test(vb) || ORDER_WORDS.test(v.inverse))
        throw new Error('That implies an order. Use a neutral verb.');
      if (VERB_MODEL[vb]) throw new Error('That verb already exists.');
      return saveTopicModel({
        kinds: m.kinds,
        verbs: m.verbs.concat([
          { verb: vb, inverse: v.inverse.toLowerCase(), meaning: v.meaning, sameKind: v.sameKind },
        ]),
      }).then(function () {
        setTimeout(modelPanel, 50);
        return false;
      });
    },
  );
}
