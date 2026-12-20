/* ---------- Claude calls ---------- */
function parseJson(t) {
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch (e) {}
  var a = t.indexOf('{'),
    b = t.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try {
      return JSON.parse(t.slice(a, b + 1));
    } catch (e) {}
  }
  return null;
}
function handleErr(e) {
  if (e && e.code === 'not_granted') {
    S.sample = null;
    toast('Claude features are not available in this view.');
    render();
    return;
  }
  if (e && e.code === 'rate_limited') {
    toast('Rate limit reached. Wait a minute, then run it again.');
    return;
  }
  toast((e && e.message) || 'The request failed.');
}
function ask(prompt, opts) {
  if (!S.sample) return Promise.reject(new Error('Claude features are not available in this view.'));
  return S.sample(prompt, opts).then(function (res) {
    return { res: res, data: parseJson(res && res.text) };
  });
}
function str(x) {
  return typeof x === 'string' ? x : x == null ? '' : String(x);
}
function arr(x) {
  return Array.isArray(x) ? x : [];
}
function normResult(d, res) {
  d = d || {};
  var seen = {},
    srcs = [];
  arr(d.sources)
    .map(function (x) {
      return { url: str(x && x.url), title: str(x && x.title), owner: str(x && x.owner) };
    })
    .concat(
      arr(res && res.sources).map(function (x) {
        return { url: str(x && x.url), title: str(x && x.title), owner: '' };
      }),
    )
    .forEach(function (x) {
      if (/^https:\/\//.test(x.url) && !seen[x.url]) {
        seen[x.url] = 1;
        srcs.push(x);
      }
    });
  return {
    finding: str(d.finding) || trunc(str(res && res.text), 500),
    owner: str(d.owner),
    version: str(d.version),
    date: str(d.date),
    confidence: str(d.confidence),
    couldNot: str(d.couldNotConfirm),
    sources: srcs.slice(0, 8),
    items: arr(d.items)
      .slice(0, 8)
      .map(function (x) {
        var k = str(x && x.kind);
        return {
          kind: kindIds().indexOf(k) >= 0 ? k : 'document',
          name: str(x && x.name),
          code: str(x && x.code),
          owner: str(x && x.owner),
          version: str(x && x.version),
          asOf: str(x && x.asOf),
        };
      })
      .filter(function (x) {
        return x.name;
      }),
    raised: arr(d.newQuestions)
      .slice(0, 6)
      .map(function (x) {
        return { text: str(x && x.text), why: str(x && x.why), added: false };
      })
      .filter(function (x) {
        return x.text;
      }),
  };
}
var SCHEMA =
  '{"finding":"plain English, at most 60 words","owner":"who publishes the source","version":"","date":"publication or revision date","confidence":"high|medium|low","couldNotConfirm":"what you could not confirm","sources":[{"url":"https://...","title":"","owner":""}],"items":[{"kind":"document|framework|term","name":"name first","code":"","owner":"","version":"","asOf":""}],"newQuestions":[{"text":"","why":""}]}';
function runQuestion(q) {
  if (!S.sample) return Promise.resolve();
  S.running[q.id] = 1;
  render();
  var names = I.map(function (i) {
    return i.name;
  })
    .slice(0, 60)
    .join('; ');
  var p =
    'You research for a trusted board. Topic: ' +
    T.name +
    '. Scope: ' +
    ((T.w5 && T.w5.what) || '') +
    '. Audience: ' +
    ((T.w5 && T.w5.who) || '') +
    '.\nQuestion: ' +
    q.text +
    '\nWhy it matters: ' +
    (q.why || '') +
    "\nPrefer the owner's own source (standards body, regulator, vendor) over secondary articles. State only what search results support. Name versions and dates. Say what you could not confirm. Never call anything official: a person will verify it. Already on the board: " +
    names +
    '.\nReturn ONLY JSON in this shape: ' +
    SCHEMA +
    '. Give at most 4 items and 3 newQuestions.';
  return ask(p, { webSearch: true, modelTier: 'default', cache: false })
    .then(function (r) {
      var res = normResult(r.data, r.res);
      return patch('questions', q.id, { result: res, ranAt: now() }).then(function () {
        return Promise.all(
          res.sources.map(function (x) {
            return addSource(x.url, x.title, x.owner, 'search');
          }),
        );
      });
    })
    .catch(handleErr)
    .then(function () {
      delete S.running[q.id];
      render();
    });
}
function pool(list, n, fn) {
  var i = 0;
  return Promise.all(
    Array.from({ length: Math.min(n, list.length) }, function () {
      return (function loop() {
        if (i >= list.length) return Promise.resolve();
        var x = list[i++];
        return fn(x).then(loop);
      })();
    }),
  );
}
function addSource(url, title, owner, how) {
  if (!/^https:\/\//.test(url || '')) return Promise.resolve();
  if (
    SR.some(function (x) {
      return x.url === url;
    })
  )
    return Promise.resolve();
  var id = uid();
  SR.push({ id: id, url: url, topic: T.id });
  return put('sources', id, {
    topic: T.id,
    url: url,
    title: title || url,
    owner: owner || '',
    how: how || 'search',
    createdAt: now(),
  });
}
function verifyItem(it) {
  var body = h(
    'div',
    null,
    h('p', { class: 'mute', text: "Searching for the owner's own source. This can take a minute." }),
  );
  modal('Verify: ' + it.name, body);
  var p =
    "Verify these details against the owner's own published source, using search.\nItem: " +
    it.name +
    ' | code: ' +
    (it.code || '') +
    ' | owner: ' +
    (it.owner || '') +
    ' | version: ' +
    (it.version || '') +
    ' | date: ' +
    (it.asOf || '') +
    ' | link: ' +
    (it.url || '') +
    '.\nReturn ONLY JSON: {"found":true,"ownerName":"","ownerSourceUrl":"https://...","officialName":"","currentVersion":"","publishedDate":"","nameMatches":"yes|no|unclear","versionMatches":"yes|no|unclear","supersededBy":"","differences":"plain English","confidence":"high|medium|low","couldNotConfirm":""}';
  ask(p, { webSearch: true, modelTier: 'complex', cache: false })
    .then(function (r) {
      var d = r.data || {};
      var urls = arr(r.res && r.res.sources)
        .map(function (x) {
          return str(x.url);
        })
        .filter(function (u) {
          return /^https:\/\//.test(u);
        });
      var ourl = /^https:\/\//.test(str(d.ownerSourceUrl)) ? str(d.ownerSourceUrl) : urls[0] || '';
      var rows = [
        ['Name', it.name, str(d.officialName), str(d.nameMatches)],
        ['Owner', it.owner, str(d.ownerName), ''],
        ['Version', it.version, str(d.currentVersion), str(d.versionMatches)],
        ['Date', it.asOf, str(d.publishedDate), ''],
      ];
      body.replaceChildren(
        h('p', {
          text: str(d.differences) || (r.data ? 'No differences reported.' : trunc(str(r.res && r.res.text), 400)),
        }),
        h(
          'div',
          { class: 'scroll' },
          h(
            'table',
            { class: 'cmp' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                ['Field', 'Board says', 'Source says', 'Match'].map(function (x) {
                  return h('th', { text: x });
                }),
              ),
            ),
            h(
              'tbody',
              null,
              rows.map(function (x) {
                return h(
                  'tr',
                  null,
                  x.map(function (c) {
                    return h('td', { text: c || '\u2013' });
                  }),
                );
              }),
            ),
          ),
        ),
        h(
          'p',
          { class: 'small' },
          'Source found: ',
          ourl ? ext(ourl) : 'none. ',
          ' Confidence: ' + (str(d.confidence) || 'unknown') + '.',
        ),
        d.supersededBy ? h('p', { class: 'small', text: 'Superseded by: ' + str(d.supersededBy) }) : null,
        d.couldNotConfirm
          ? h('p', { class: 'small mute', text: 'Could not confirm: ' + str(d.couldNotConfirm) })
          : null,
        h('p', {
          class: 'small mute',
          text: "A search finds pages. It cannot open a given link. You decide whether this is the owner's page.",
        }),
        h(
          'div',
          { class: 'frow' },
          h('button', {
            class: 'btn',
            type: 'button',
            text: 'Apply source details',
            onclick: guard(function () {
              var f = {};
              if (str(d.ownerName)) f.owner = str(d.ownerName);
              if (str(d.currentVersion)) f.version = str(d.currentVersion);
              if (str(d.publishedDate)) f.asOf = str(d.publishedDate);
              if (ourl) f.url = ourl;
              f.status = 'not checked';
              f.verifiedAt = '';
              return patch('items', it.id, f).then(function () {
                dlg.close();
                toast('Details applied. Still not checked until you confirm.');
              });
            }),
          }),
          h('button', {
            class: 'btn primary',
            type: 'button',
            text: 'Review and confirm',
            onclick: function () {
              confirmItem(
                Object.assign({}, it, {
                  url: ourl || it.url,
                  owner: str(d.ownerName) || it.owner,
                  version: str(d.currentVersion) || it.version,
                  asOf: str(d.publishedDate) || it.asOf,
                }),
                it,
              );
            },
          }),
        ),
      );
    })
    .catch(function (e) {
      body.replaceChildren(h('p', { text: (e && e.message) || 'The search failed.' }));
      handleErr(e);
    });
}
function confirmItem(vals, orig) {
  openForm(
    'Confirm official: ' + vals.name,
    [
      { id: 'owner', label: 'Owner', value: vals.owner || '' },
      { id: 'version', label: 'Version', value: vals.version || '' },
      {
        id: 'asOf',
        label: 'Version date',
        type: 'date',
        value: /^\d{4}-\d{2}-\d{2}$/.test(vals.asOf || '') ? vals.asOf : '',
      },
      { id: 'url', label: "Owner's source link", type: 'url', value: vals.url || '', hint: 'Must start with https://' },
      { id: 'ok', type: 'check', label: "I opened this page today and it is the owner's own source." },
    ],
    'Mark official',
    function (v) {
      if (!v.ok) throw new Error('Tick the box once you have checked the source.');
      if (!v.owner || !v.version || !v.asOf) throw new Error('Owner, version and version date are all required.');
      if (!/^https:\/\//.test(v.url)) throw new Error('The source link must start with https://');
      return patch('items', orig.id, {
        owner: v.owner,
        version: v.version,
        asOf: v.asOf,
        url: v.url,
        status: 'official',
        verifiedAt: today(),
      })
        .then(function () {
          return addSource(v.url, vals.name, v.owner, 'confirmed');
        })
        .then(function () {
          return patch('topics', T.id, { asOf: today() });
        })
        .then(function () {
          toast('Marked official. As-of date set to today.');
        });
    },
  );
}
