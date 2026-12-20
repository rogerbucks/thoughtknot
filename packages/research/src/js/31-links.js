/* ---------- links to other Claude artifacts, docs and the web ---------- */
function linkKind(u) {
  u = u || '';
  if (/^https:\/\/claude\.ai\/(code\/)?(artifact|public\/artifacts)s?\//.test(u)) return 'Claude artifact';
  if (/^https:\/\/claude\.ai\/(doc|docs)\//.test(u)) return 'Claude Doc';
  if (/^https:\/\/(www\.)?github\.com\//.test(u)) return 'GitHub';
  return 'Web page';
}
function isClaudeUrl(u) {
  return /^https:\/\/claude\.ai\//.test(u || '');
}
function showLive(url, title) {
  var box = h(
    'div',
    { class: 'embedbox', title: title || url },
    h('p', null, ext(url, 'Open ' + (title || 'the artifact') + ' in a new tab')),
  );
  modal(
    title || 'Linked artifact',
    h(
      'div',
      null,
      box,
      h('p', {
        class: 'small mute',
        text: 'Shown live, view-only. Each viewer needs their own access to the linked artifact.',
      }),
    ),
  );
  try {
    dlg.classList.add('wide');
  } catch (e) {}
  var C = window.claude;
  if (!C || !C.use) return;
  C.use('embed')
    .then(function (E) {
      if (E && E.render)
        return E.render(box, { server: 'Artifacts', tool: 'render_artifact', input: { slug: url }, editable: false });
    })
    .catch(function () {});
}
function linkForm(asNote, c) {
  openForm(
    'Link an artifact, doc or page',
    [
      { id: 'url', label: 'Link', type: 'url', placeholder: 'https://claude.ai/artifact/...' },
      { id: 'title', label: 'Title', placeholder: 'What it is' },
      { id: 'why', label: 'Why it matters here', type: 'textarea' },
    ],
    'Add link',
    function (v) {
      var u = (v.url || '').trim();
      if (!/^https:\/\//.test(u)) throw new Error('Paste a link that starts with https://');
      var k = linkKind(u),
        t = v.title || u;
      var jobs = [
        put('sources', uid(), {
          topic: T.id,
          url: u,
          title: t,
          owner: isClaudeUrl(u) ? 'Claude workspace' : '',
          how: 'linked',
          kind: k,
          why: v.why || '',
          createdAt: now(),
        }),
      ];
      if (asNote) {
        var p = freeSlot(allBoxes(null, c || MAIN), null);
        jobs.push(
          put('boardels', uid(), {
            topic: T.id,
            type: 'note',
            container: (c || MAIN).cid,
            text: t + (v.why ? ' \u2014 ' + v.why : ''),
            url: u,
            x: p.x,
            y: p.y,
            by: 'you',
            uid: S.me || '',
            createdAt: now(),
          }),
        );
      }
      return Promise.all(jobs).then(function () {
        bev('You linked ' + k + ' "' + t + '"' + (v.why ? ' because: ' + v.why : ''));
      });
    },
  );
}
function linksSec() {
  var ls = SR.filter(function (x) {
    return x.how === 'linked' || isClaudeUrl(x.url);
  });
  return sec(
    'Linked artifacts and pages (' + ls.length + ')',
    h('p', {
      class: 'sowhat',
      text: 'Other Claude artifacts, Claude Docs and pages this research leans on. Open one live without leaving the app.',
    }),
    ls.length
      ? h(
          'ul',
          { class: 'navl' },
          ls.map(function (x) {
            return h(
              'li',
              null,
              ext(x.url, x.title || x.url),
              h('span', { class: 'mute small', text: ' \u00b7 ' + (x.kind || linkKind(x.url)) + ' ' }),
              isClaudeUrl(x.url)
                ? h('button', {
                    class: 'linkbtn small',
                    type: 'button',
                    style: 'margin-left:8px',
                    onclick: function () {
                      showLive(x.url, x.title);
                    },
                    text: 'Show live',
                  })
                : null,
              x.why ? h('div', { class: 'small mute', text: x.why }) : null,
            );
          }),
        )
      : h('p', { class: 'empty', text: 'None yet.' }),
    h(
      'div',
      { class: 'row' },
      btn('Link an artifact or page', function () {
        linkForm(false);
      }),
      btn('Link it as a note on the Board', function () {
        linkForm(true, MAIN);
      }),
    ),
  );
}
