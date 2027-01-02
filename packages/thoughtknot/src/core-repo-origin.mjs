// Where something from a loaded folder came from (#3589). That is how the same folder adds nothing twice, and how a load is
// undone, so no change to an item rewrites it: not one by an assistant, and not one from a page that read the item earlier.
import { putBackText } from './research-guard.mjs';

const NAMES = ['loaded', 'loads'];
const WORDS = { questions: 'question', glossary: 'term' };

/**
 * A question and a word of the glossary say their own name once more in the record (#3930). When the row gets another name, the
 * record says the same, as long as the two were the same before.
 */
function keepWord(existing, updates) {
  if (!updates.title || updates.title === existing.title || 'content_json' in updates) return;
  const { _mission_store: store, _legacy_collection: kind } = JSON.parse(existing.properties_json || '{}');
  const key = WORDS[store ?? kind];
  const content = key && JSON.parse(existing.content_json || '{}');
  if (content?.[key] !== existing.title) return;
  updates.content_json = JSON.stringify({ ...content, [key]: updates.title });
}

/**
 * Puts back what an importer said about the item, when a change to its properties leaves that out or alters it. The step
 * that the user gave a note goes back in the same way, when someone else saves the note without it.
 */
export function keepOrigin(existing, updates) {
  keepWord(existing, updates);
  if (updates.content_json) updates.content_json = putBackText(existing.content_json, updates.content_json);
  if (existing.created_by_kind !== 'importer' || !('properties_json' in updates)) return;
  const [was, next] = [existing, updates].map((row) => JSON.parse(row.properties_json || '{}'));
  if (!NAMES.some((name) => name in was)) return;
  for (const name of NAMES) {
    if (name in was) next[name] = was[name];
    else delete next[name];
  }
  updates.properties_json = JSON.stringify(next);
}
