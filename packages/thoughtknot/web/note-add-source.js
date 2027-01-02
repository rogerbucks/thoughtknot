// "Add a source" in References (#3930): a letter, a statement or a page, with its words, so that notes can point to them. The
// server checks the words first, knows one that is there already, and keeps it as not checked. Only the user can add one here.

import { barButton, mk } from './note-screen-menus.js';
import { objectOf } from './record-facts.js';
import { draftsAt } from './research-drafts.js';
import { areaLabel } from './research-scope.js';
import { topicToAdd } from './stage2-slash-actions.js';
import { liveOf } from './live-search.js';
import { wordsFor } from './words.js';

const say = wordsFor('addSource', {
  about: 'Paste the words of a letter, a statement or a page. What you type stays here until you add it.',
  goesIn: 'It goes in the topic {name}.',
  title: 'Title',
  refType: 'What it is, such as a letter',
  issuer: 'Who it is from',
  docDate: 'Date on it',
  bodyText: 'The words in it',
  add: 'Add',
  adding: 'Adding it',
  needs: 'It needs a title, and the words in it.',
  added: 'Added the source "{name}". It is not checked yet.',
  had: 'This one is there already, as "{name}".',
  failed: 'It was not added. {reason}',
});
const FIELDS = ['title', 'refType', 'issuer', 'docDate', 'bodyText'];

const KEY = 'new';
/** What was typed stays in its own vault, also when the panel is closed or the app is. */
const draftsOf = (ctx) => draftsAt(ctx, `${ctx.coreBase()}/source/`);

async function add(ctx, { base, kept, draft, topic }, tell) {
  if (ctx.coreBase() !== base) return undefined;
  const given = Object.fromEntries(
    FIELDS.map((key) => [key, String(draft[key] ?? '').trim()]).filter(([, text]) => text),
  );
  if (!given.title || !given.bodyText) return tell(say('needs'));
  tell(say('adding'));
  try {
    const body = { ...given, topic };
    const url = `/api/zones/${base.split('/').at(-1)}/references/capture`;
    const { status, record } = await ctx.userApi()(url, { method: 'POST', body });
    for (const key of FIELDS) delete draft[key];
    kept.delete(KEY);
    // Another vault can be open by now.
    if (ctx.coreBase() !== base) return undefined;
    ctx.screen.panels.close();
    await ctx.loadStage();
    const name = record?.title || record?.name || given.title;
    ctx.setStatus(say(status === 'duplicate' ? 'had' : 'added', { name }));
  } catch (err) {
    // The words stay, to change them or try again.
    tell(say('failed', { reason: err.message }));
  }
}

export function openAddSource(ctx, button) {
  const { doc, screen } = ctx;
  const body = screen.body['add-source'];
  const base = ctx.coreBase();
  const kept = draftsOf(ctx);
  const draft = { ...kept.get(KEY) };
  const topic = topicToAdd(ctx.local, liveOf(['sources']));
  body.textContent = '';
  const told = mk(doc, 'p', 'tk-nm-note', '');
  told.setAttribute('role', 'status');
  const home = ctx.local.nodes.find(
    (node) => node.topic === topic && objectOf(node.properties_json)._legacy_collection === 'topics',
  );
  const name = areaLabel({ id: topic, title: home?.title });
  body.append(mk(doc, 'p', 'tk-nm-note', say('about')), mk(doc, 'p', 'tk-nm-note', say('goesIn', { name })));
  for (const key of FIELDS) {
    const label = mk(doc, 'label', 'tk-nm-note', say(key));
    const box = mk(doc, key === 'bodyText' ? 'textarea' : 'input', 'tk-nm-input');
    if (key === 'bodyText') box.rows = 6;
    else box.type = key === 'docDate' ? 'date' : 'text';
    box.dataset.k = `source-${key}`;
    if (key === 'title') box.dataset.first = '1';
    box.value = draft[key] ?? '';
    box.setAttribute('aria-label', say(key));
    box.oninput = () => {
      draft[key] = box.value;
      // `text` is what the list of words that are not saved shows.
      kept.set(KEY, { ...draft, text: [draft.title, draft.bodyText].filter(Boolean).join('. ') });
    };
    label.append(box);
    body.append(label);
  }
  const run = async (el) => {
    el.disabled = true;
    await add(ctx, { base, kept, draft, topic }, (words) => (told.textContent = words));
    el.disabled = false;
  };
  body.append(told, barButton(doc, { key: 'source-add', label: say('add'), text: say('add'), cls: 'is-main', run }));
  screen.panels.open('add-source', button);
}
