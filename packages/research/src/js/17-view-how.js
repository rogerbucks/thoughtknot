VIEWS.how = function () {
  var root = h('div', { class: 'stack' });
  root.append(
    sec(
      'How it works',
      h('p', {
        class: 'sowhat',
        text: 'One app for the whole research whiteboard standard. The data lives here; the whiteboard becomes an optional picture of it.',
      }),
      loopSvg(null),
    ),
  );
  (function () {
    var box = h('div', null, stdView(false)),
      inp = h('input', {
        type: 'search',
        placeholder: 'Find in the standard',
        value: S.stdq || '',
        'aria-label': 'Find in the standard',
      });
    inp.addEventListener('input', function () {
      S.stdq = inp.value;
      box.replaceChildren(stdView(false));
    });
    root.append(
      sec(
        'The standard, version ' + STD_VERSION,
        h('p', {
          class: 'sowhat',
          text: 'The full research board standard lives here now. Claude in this app reads it whenever it advises you. Open a section, or search.',
        }),
        inp,
        box,
      ),
    );
  })();
  var cells = [
    ['Who', 'You, and anyone you share the app with.'],
    ['What', 'Facts with trust labels, a relationship map, a research queue, a review and a plan.'],
    ['When', 'Every research pass. Gate before you share.'],
    ['Where', 'Inside this app. Copy report gives the shareable part.'],
    ['Why', 'Keep one fact in one place, and never present a guess as official.'],
    ['How', 'Ask, search, find, you confirm, raise new questions. Repeat.'],
  ];
  root.append(
    sec(
      'Who, what, when, where, why, how',
      h(
        'div',
        { class: 'w5' },
        cells.map(function (c) {
          return h('div', null, h('b', { text: c[0] }), h('span', { text: c[1] }));
        }),
      ),
    ),
  );
  function d(t, body) {
    return h('details', null, h('summary', { text: t }), body);
  }
  root.append(
    sec(
      'The standard in plain English',
      d(
        'Trust labels',
        h(
          'div',
          null,
          h('p', {
            text: "Every item and relationship is Official (the owner published it), My link (your own mapping) or Not checked. New things always start as Not checked. Only you can make something Official, by confirming it at the owner's source. Changing the details of an official item drops it back to Not checked.",
          }),
          h('p', { text: 'Colour means one thing: green official, blue my link, orange not checked or still to do.' }),
        ),
      ),
      d(
        'Master data and the map',
        h('p', {
          text: 'Documents, frameworks and terms live once in Master data, each with an owner, version and date. Relationships are drawn as named arrows on the Map. Tables list attributes; the Map shows how things connect. About nine boxes per picture; use Focus to split.',
        }),
      ),
      d(
        'The research loop',
        h('p', {
          text:
            'Orange questions are the queue, capped at ' +
            CAP +
            '. Run a search, read the finding, save any items it found, accept the answer, and add the questions it raised. Searches run up to four at a time. Every result arrives as Not checked, with its sources recorded.',
        }),
      ),
      d(
        'Cheap and strong models',
        h('p', {
          text: 'Sweeps run on the default tier. Verifying a fact and the adversarial review run on the complex tier. The quick tier is too weak for research and is not used. Nothing a model returns reaches Official without your click.',
        }),
      ),
      d(
        'Review and the gate',
        h('p', {
          text: 'Local checks run instantly: unchecked High-impact items, incomplete official items, stale as-of date, queue cap, order words, broken relationships, and whether a review is newer than your last change. The review itself is a hostile pass whose findings must carry a test. Findings without a test are labelled opinion.',
        }),
      ),
      d(
        'Visibility',
        h('p', {
          text: 'Everything is private to you. Copy report includes the Overview, Master data, relationships, findings and sources. It leaves out .Plan, .Rules and Review. There is no per-page access control, so anything that must not leave should not be put in the app.',
        }),
      ),
    ),
  );
  root.append(
    sec(
      'What changed from the whiteboard version (standard 2026-12-20.6)',
      tbl(
        ['Whiteboard rule', 'In the app'],
        [
          ['Claims, ifVersion, 50-op limit, order array', 'Gone. The database handles writes.'],
          [
            'Top bars, minimap, drill-down cards, page links (\u00a73)',
            'Gone. Tabs are generated from the page list, so they cannot fall out of step.',
          ],
          ['Count line, as-of line, source list', 'Computed from the data, so they cannot go stale.'],
          [
            'Visual check, geometry check, measuring text, no truncation (\u00a76, \u00a79)',
            'Mostly gone. Layout is automatic and text wraps instead of being cut. Look at the Map after renaming many items.',
          ],
          ['Sub-agent fan-out', 'Parallel searches, four at a time, written by one page.'],
          [
            'Whiteboard diagrams',
            'The Board draws items and relationships from the data. Your notes, links and positions are kept exactly where you put them.',
          ],
          [
            'Pages, containers and elements (\u00a719)',
            'Pages are threads of thought. Containers (boards, tables, lists, a Kanban) can sit on several pages. Views hold no data, so a fact is never copied.',
          ],
          [
            'Working together',
            'Share the app with colleagues: Contributors can edit, everyone sees who else is here, and notes and comments show who wrote them.',
          ],
          [
            'Hand edits not reaching Claude',
            'Claude follows the Board: each change you make is sent to it, and it turns notes into items and questions beside them.',
          ],
        ].map(function (r) {
          return h('tr', null, td(r[0]), td(r[1]));
        }),
      ),
    ),
  );
  root.append(
    sec(
      'Assumptions and limits',
      h(
        'ul',
        null,
        h('li', {
          text: "Search finds pages. It cannot open a link you give it. So the app proposes the owner's source and you confirm it. A chat session that can fetch pages is still the stronger check for legal or compliance use.",
        }),
        h('li', {
          text:
            'The as-of date is stale after ' +
            FRESH_DAYS +
            " days. That is this app's default; the standard only says current.",
        }),
        h('li', { text: 'Searches and reviews use your own Claude limits. If you hit a limit, wait and run again.' }),
        h('li', { text: 'Private and single user. Sharing and team editing are not set up.' }),
      ),
    ),
  );
  return root;
};
