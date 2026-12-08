// Presets for an AI model (editor spec §19, user_models). Each fills a name and an address requests can go to.
// The person gives the model's name and key. Until then nothing is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_PRESETS } from '../src/settings/ai-presets.ts';
import { endpointProblem, usable } from '../../core/src/ai-choice.ts';
import { word } from '../../core/src/words.ts';
import { aiModel } from '../../core/src/ai-model.ts';
import { privateProblem } from '../../core/src/ai-reviewers.ts';

test('every preset address is one requests can go to', () => {
  for (const p of AI_PRESETS) assert.equal(endpointProblem(p.endpoint), null, p.id);
});

test('a model made from a preset has no model name and no key, so it is not yet usable', () => {
  const p = AI_PRESETS.find((x) => x.id === 'grok');
  const m = aiModel({ name: word(p?.name), endpoint: p?.endpoint }, ['Public', 'Internal']);
  assert.equal(m.name, 'Grok');
  assert.equal(m.ceiling, 'Public');
  assert.equal(m.keyName, '');
  assert.equal(usable(m), false);
  assert.equal(usable({ ...m, model: 'a-model' }), true);
});

test('LM Studio is offered, on this device by default, and starts as a private reviewer', () => {
  const p = AI_PRESETS.find((x) => x.id === 'lmstudio');
  assert.equal(p?.endpoint, 'http://localhost:1234/v1');
  assert.equal(p?.reach, 'private');
  assert.equal(word(p?.name), 'LM Studio (your own, private)');
});

// a private model on another of the user's machines (ai_private_remote_presets, ai_private_is_own)
for (const id of ['lmstudio-remote', 'ollama-remote']) {
  test(`${id} is offered, private, and at an https address the person replaces`, () => {
    const p = AI_PRESETS.find((x) => x.id === id);
    assert.ok(p, `${id} is a preset`);
    assert.equal(p.reach, 'private');
    assert.match(p.endpoint, /^https:\/\/my-mac\.example\.ts\.net\//);
    assert.equal(privateProblem(p.endpoint), null);
    assert.match(word(p.name), /another of your machines/);
  });
}

test('no preset names a real machine: every address is localhost, a service, or the example placeholder', () => {
  for (const p of AI_PRESETS) {
    const host = new URL(p.endpoint).hostname;
    const ok = host === 'localhost' || host === 'my-mac.example.ts.net' || !host.endsWith('.ts.net');
    assert.ok(ok, `${p.id}: ${host}`);
  }
});

test('plain http to another machine on the home network is refused, with the reason', () => {
  const why = endpointProblem('http://192.168.1.20:1234/v1');
  assert.match(why ?? '', /https/);
  assert.match(why ?? '', /cannot be read on the way/);
  assert.equal(endpointProblem('http://localhost:11434/v1'), null);
});

test('the settings say in words how to reach a model on your Mac from a phone', () => {
  const help = word('models.reach.help');
  assert.match(help, /tailscale serve/);
  assert.match(help, /same tailnet/);
  assert.match(help, /private-model-from-phone/);
  for (const s of help.split(/(?<=\.)\s+/)) assert.ok(s.split(/\s+/).length <= 25, s);
});
