// The page that says how to reach a private model on the person's Mac from an iPhone (ES§19, ai_reach_explained).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../docs/private-model-from-phone.md', import.meta.url), 'utf8');

test('the page covers both servers, tailscale serve, the tailnet and the https rule', () => {
  for (const must of [
    'LM Studio',
    'Ollama',
    'tailscale serve',
    'tailnet',
    'https://my-mac.example.ts.net',
    'Test connection',
  ])
    assert.ok(page.includes(must), must);
});

test('the page names no real machine', () => {
  const names = page.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net/gi) ?? [];
  for (const n of names) assert.match(n, /^my-mac\.example\.ts\.net$/i, n);
});
