// The app's words in other languages (#3472): one file for each in `translations/`. The words are made by AI, and a
// language stays a draft until a fluent speaker has checked it. Rules: docs/design/language-and-region.md.
import fs from 'node:fs';
import path from 'node:path';
import { languageSteps } from '../web/region.js';

const DIR = path.join(import.meta.dirname, '..', 'translations');

export const translatedLanguages = (dir = DIR) =>
  fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length));

/** The words for a language, or for its parent such as `pt`. Null when there are none, and then the app is in English. */
export function translationFor(language, dir = DIR) {
  const known = translatedLanguages(dir);
  const found = languageSteps(language).find((tag) => known.includes(tag));
  if (!found) return null;
  try {
    const { checkedOn, words } = JSON.parse(fs.readFileSync(path.join(dir, `${found}.json`), 'utf8'));
    return { language: found, isDraft: !checkedOn, words };
  } catch {
    return null;
  }
}
