// Checks list text before it is stored, because an AI can read it later. Text that looks like orders to an AI, or that
// hides characters, is held back; the id, score and link stay, so the entry can still be found and opened.
import { detectPromptInjection, hasDisallowedHiddenChars } from './core-security.mjs';

const HELD_BACK = 'Text held back by a safety check. Open the link to read it.';
const isUnsafe = (value) => hasDisallowedHiddenChars(value) || detectPromptInjection(value);

export function screenFeedText(record) {
  const out = { ...record };
  let held = false;
  for (const field of ['title', 'vendor', 'product', 'summary']) {
    if (!isUnsafe(String(out[field] || ''))) continue;
    out[field] = field === 'summary' ? HELD_BACK : '';
    held = true;
  }
  if (held) out.details = { ...out.details, held_back: true };
  return out;
}
