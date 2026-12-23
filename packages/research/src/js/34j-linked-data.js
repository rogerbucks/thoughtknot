/* ---------- links and provenance as linked data (spec/33). ----------
   One JSON-LD file with W3C PROV for who changed what and from which source. SKOS says how closely things match, and
   Dublin Core gives titles and dates. A link is a statement of its own with its trust label. It is also a plain fact only
   when a person made it official, so a tool that reads the plain facts reads nothing unchecked.
   People are "Person 1", "Person 2": the file holds no name and no account id. It names the fields a change touched
   and never what they said before. */
var LD_CONTEXT = {
  prov: 'http://www.w3.org/ns/prov#',
  skos: 'http://www.w3.org/2004/02/skos/core#',
  dct: 'http://purl.org/dc/terms/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  foaf: 'http://xmlns.com/foaf/0.1/',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  tk: 'urn:thoughtknot:terms#',
};
/* the verbs that have a term everyone knows; any other verb is this app's own */
var LD_VERBS = {
  'is a kind of': 'skos:broader',
  'has kind': 'skos:narrower',
  'is part of': 'dct:isPartOf',
  contains: 'dct:hasPart',
  references: 'dct:references',
  supersedes: 'dct:replaces',
  'depends on': 'dct:requires',
};
function ldVerb(r) {
  var l = String(r.label || '')
    .toLowerCase()
    .trim();
  if (l === 'maps to') return SKOS_MATCH[r.strength] || 'skos:closeMatch';
  return LD_VERBS[l] || (l ? 'tk:' + ttlId(l) : 'dct:relation');
}
/* A concept has the address the SKOS file gives it (73a), so the two files join up. */
function ldId(rec) {
  var base = rec.kind && vocabById(rec.topic) ? SKOS_BASE : 'urn:thoughtknot:workspace:';
  return base + ttlId(rec.topic) + '#' + ttlId(rec.id);
}
function ldAt(v) {
  var d = new Date(v);
  return v && !isNaN(d) ? { '@type': 'xsd:dateTime', '@value': d.toISOString() } : null;
}
function ldRef(id) {
  return id ? { '@id': id } : null;
}
/* only what is there */
function ldNode(o) {
  Object.keys(o).forEach(function (k) {
    if (o[k] == null || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k];
  });
  return o;
}

/* ---------- the graph ---------- */
function ldGraph(X) {
  /* ids: the address of each record in the file. shut: web addresses that held content points to. told: what is
     described already. */
  var G = { out: [], ids: {}, srcs: {}, shut: {}, people: {}, told: {} },
    recs = X.items.concat(X.notes, X.rels, X.links, X.qs);
  S.items.forEach(function (i) {
    if ((vpHeld(i) || shareBlocked(i)) && i.url) G.shut[i.url] = 1;
  });
  recs.forEach(function (r) {
    G.ids[r.id] = ldId(r);
  });
  X.srcs.forEach(function (s0) {
    G.srcs[ocUrl(s0.url)] = s0;
  });
  X.items.forEach(function (i) {
    ldElement(G, i, 'items', {
      '@type': vocabById(i.topic) ? ['prov:Entity', 'skos:Concept'] : 'prov:Entity',
      'dct:title': i.name,
      'dct:type': kindName(i.kind),
      'dct:identifier': i.code,
      'dct:description': i.definition,
      'dct:publisher': i.owner,
      'tk:version': i.version,
      'tk:status': i.status || 'not checked',
      'prov:wasDerivedFrom': ldSources(G, [i.url]),
    });
  });
  X.notes.forEach(function (n) {
    ldElement(G, n, 'boardels', {
      '@type': 'prov:Entity',
      'dct:type': 'note',
      'prov:value': noteWhole(n),
      'prov:wasDerivedFrom': ldSources(G, [n.url]),
    });
  });
  X.rels.forEach(function (r) {
    ldLink(G, r, 'relations');
  });
  X.links.forEach(function (l) {
    ldLink(G, l, 'boardels');
  });
  X.qs.forEach(function (q) {
    var res = q.result || {};
    ldElement(G, q, 'questions', {
      '@type': 'prov:Entity',
      'dct:type': 'finding',
      'dct:title': q.text,
      'prov:value': res.finding,
      'tk:status': q.fstatus || 'not checked',
      'prov:wasDerivedFrom': ldSources(
        G,
        arr(res.sources).map(function (x) {
          return x && x.url;
        }),
      ),
    });
  });
  return G.out;
}
/* sources as references; each one is described once, the first time it is used */
function ldSources(G, urls) {
  var seen = {};
  return urls
    .map(function (u) {
      return G.shut[u] || !/^https:\/\//.test(u || '') ? '' : ocUrl(u);
    })
    .filter(function (u) {
      return u && !seen[u] && (seen[u] = 1);
    })
    .map(function (u) {
      ldSource(G, u);
      return ldRef(u);
    });
}
function ldSource(G, u) {
  if (G.told[u]) return;
  G.told[u] = 1;
  var s0 = G.srcs[u] || {},
    known = !!G.srcs[u];
  G.out.push(
    ldNode({
      '@id': u,
      '@type': 'prov:Entity',
      'dct:type': 'source',
      'dct:title': known ? s0.title : null,
      'dct:creator': known ? ctAuthors(s0).map(ctGiven) : null,
      'dct:issued': known ? str(ctOut(s0)) : null,
      'dct:publisher': known ? s0.owner : null,
      'dct:identifier': s0.doi ? 'doi:' + normDoi(s0.doi) : null,
      'tk:status': known ? s0.status : 'not checked',
      'tk:retracted': s0.retracted ? true : null,
    }),
  );
}
function ldElement(G, rec, c, node) {
  node = Object.assign({ '@id': G.ids[rec.id] }, node);
  G.out.push(ldNode(node));
  ldHistory(G, rec, c, node);
  return node;
}
function ldLink(G, r, c) {
  var verb = ldVerb(r),
    ends = { from: ldRef(G.ids[r.from]), to: ldRef(G.ids[r.to]) };
  ldElement(G, r, c, {
    '@type': ['prov:Entity', 'rdf:Statement'],
    'rdf:subject': ends.from,
    'rdf:predicate': ldRef(verb),
    'rdf:object': ends.to,
    'dct:title': r.label,
    'tk:direction': linkArrow(r) || null,
    'tk:status': r.status || 'my link',
    'prov:wasDerivedFrom': ldSources(G, [r.sourceUrl]),
  });
  if (r.status !== 'official') return;
  var fact = { '@id': ends.from['@id'] };
  fact[verb] = ends.to;
  G.out.push(fact);
}

/* ---------- provenance ---------- */
function ldAgent(G, by) {
  if (!by || by === 'you') by = S.me || 'you';
  var who = by === 'claude' ? 'claude' : by === 'sync' || /^import/.test(by || '') ? 'sync' : '',
    id = who || (G.people[by] = G.people[by] || 'person-' + (Object.keys(G.people).length + 1)),
    iri = 'urn:thoughtknot:agent:' + id;
  if (!G.told[iri]) {
    G.told[iri] = 1;
    G.out.push({
      '@id': iri,
      '@type': who ? 'prov:SoftwareAgent' : 'prov:Person',
      'foaf:name': { claude: 'Claude', sync: 'Sync' }[who] || 'Person ' + id.slice(7),
    });
  }
  return ldRef(iri);
}
/* An activity, and what it made: that version of the record. */
function ldAct(G, node, key, x) {
  var act = node['@id'] + '/' + key,
    used = ldSources(G, x.urls || []).concat(
      (x.from || [])
        .map(function (id) {
          return ldRef(G.ids[id]);
        })
        .filter(Boolean),
    );
  G.out.push(
    ldNode({
      '@id': act,
      '@type': x.sign ? ['prov:Activity', 'tk:SignOff'] : 'prov:Activity',
      'dct:title': x.act,
      'prov:endedAtTime': ldAt(x.at),
      'prov:wasAssociatedWith': (x.by || []).map(function (b) {
        return ldAgent(G, b);
      }),
      'prov:used': used,
      'tk:changedField': x.fields,
      'tk:changes': x.changes,
    }),
    ldNode({
      '@id': act + '/version',
      '@type': 'prov:Entity',
      'prov:specializationOf': ldRef(node['@id']),
      'prov:wasGeneratedBy': ldRef(act),
      'prov:generatedAtTime': ldAt(x.at),
      'tk:revision': x.rev,
    }),
  );
}
/* The log of a record (72): what was signed off, as its summary, and each change since. */
function ldHistory(G, rec, c, node) {
  var d = provDoc(c, rec.id);
  if (!d) return;
  (d.signed || []).forEach(function (s0, i) {
    var m = s0.summary || {};
    if (!i && m.created)
      ldAct(G, node, 'created', { act: m.created.act || 'create', at: m.created.at, by: [m.created.by] });
    ldAct(G, node, 'signed-' + (i + 1), {
      sign: true,
      act: s0.how || 'Signed off',
      at: s0.at,
      by: [s0.by],
      rev: s0.rev,
      urls: m.urls,
      from: m.from,
      fields: m.fields,
      changes: m.changes,
    });
  });
  (d.entries || []).forEach(function (e, i) {
    ldAct(G, node, 'change-' + (i + 1), {
      act: e.act,
      at: e.at,
      by: [e.by],
      rev: e.rev,
      urls: e.urls,
      from: e.from,
      fields: Object.keys(e.f || {}),
    });
  });
}

/* ---------- the file ---------- */
function ldOf(scope) {
  var X = xRecords(scope),
    graph = ldGraph(X);
  return {
    X: X,
    data: {
      '@context': LD_CONTEXT,
      '@graph': [
        ldNode({
          '@id': 'urn:thoughtknot:export:' + ttlId(T.id),
          '@type': 'prov:Collection',
          'dct:title': X.name,
          'dct:created': ldAt(Date.now()),
          'dct:description': X.left.join(' '),
          'prov:hadMember': X.items.concat(X.notes, X.rels, X.links, X.qs).map(function (r) {
            return ldRef(ldId(r));
          }),
        }),
      ].concat(graph),
    },
  };
}
function ldSave(scope) {
  var L = ldOf(scope),
    X = L.X,
    n = X.items.length + X.notes.length + X.qs.length,
    k = X.rels.length + X.links.length;
  if (!n) return toast('There is nothing here to export yet.');
  return xSaveText(
    xName(scope) + ' linked data.json',
    JSON.stringify(L.data, null, 1),
    ['Saved ' + nOf(n, 'thing', 'things') + ' and ' + nOf(k, 'link', 'links') + ' with their history.']
      .concat(X.left)
      .join(' '),
  );
}
if (window.__calls && window.__store)
  window.__linked = function (scope) {
    return ldOf(scope).data;
  };
