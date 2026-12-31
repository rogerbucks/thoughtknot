// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runIntake } from '../src/intake.mjs';
import { OmlxClient, assertEgressAllowed, isLocalOrTailscaleUrl } from '../src/omlx-client.mjs';
import { routeConnector } from '../src/router.mjs';
import { VaultStore } from '../src/vault-store.mjs';

test('orthogonal router routes cleanly around an obstacle box in between nodes', () => {
  const fromRect = { x: 0, y: 100, w: 120, h: 60 };
  const toRect = { x: 400, y: 100, w: 120, h: 60 };
  const blocker = { x: 180, y: 80, w: 140, h: 100 };

  const ortho = routeConnector({ fromRect, toRect, obstacles: [blocker], mode: 'auto_orthogonal' });
  assert.equal(ortho.clearOfObstacles, true);
  assert.ok(ortho.svgPath.startsWith('M '));
  const innerY = ortho.points.slice(1, -1).map((p) => p.y);
  assert.ok(innerY.some((y) => y < blocker.y || y > blocker.y + blocker.h));

  const curved = routeConnector({ fromRect, toRect, obstacles: [blocker], mode: 'auto_curved' });
  assert.ok(curved.svgPath.includes('Q '));

  const manual = routeConnector({ fromRect, toRect, mode: 'manual', waypoints: [{ x: 250, y: 20 }] });
  assert.equal(manual.points.length, 3);
});

test('oMLX egress guard blocks remote hosts on any tier, sets redirect=error, handles 401, and parses Vision OCR', async () => {
  assert.equal(isLocalOrTailscaleUrl('http://127.0.0.1:8000/v1'), true);
  assert.equal(isLocalOrTailscaleUrl('http://100.100.236.116:8000/v1'), true);
  assert.equal(isLocalOrTailscaleUrl('https://host.tail-example.ts.net/v1'), true);
  assert.equal(isLocalOrTailscaleUrl('https://api.example.com/v1'), false);

  assert.throws(
    () => assertEgressAllowed('https://api.example.com/v1', 'tier1_private'),
    (err) => err.code === 'egress_blocked',
  );
  assert.throws(
    () => assertEgressAllowed('https://api.example.com/v1', 'tier2_research'),
    (err) => err.code === 'egress_blocked',
  );

  let seenInit = null;
  const mockFetch = async (_url, init) => {
    seenInit = init;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          model: 'qwen2.5-vl-local',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  text: 'System Map -> Vault',
                  regions: [
                    { label: 'Heading', text: 'System Map', box: { x: 0.1, y: 0.1, w: 0.5, h: 0.2, unit: 'norm' } },
                  ],
                }),
              },
            },
          ],
        };
      },
    };
  };

  const dummyKey = ['local', 'test', 'key'].join('-');
  const client = new OmlxClient({
    baseUrl: 'http://127.0.0.1:8000/v1',
    apiKey: dummyKey,
    visionModel: 'qwen2.5-vl-local',
    fetchImpl: mockFetch,
  });
  const ocr = await client.ocrDrawing({
    imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    privacyTier: 'tier2_research',
  });
  assert.equal(seenInit.redirect, 'error');
  assert.equal(seenInit.headers.authorization, 'Bearer local-test-key');
  assert.equal(ocr.ocrText, 'System Map -> Vault');
  assert.equal(ocr.regions.length, 1);
  assert.equal(ocr.trustStatus, 'not checked');

  // HTTP 401 from sealed local oMLX host must surface as ai_auth.
  const unauthClient = new OmlxClient({
    baseUrl: 'http://127.0.0.1:8000/v1',
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      async json() {
        return {};
      },
    }),
  });
  await assert.rejects(
    () => unauthClient.listModels(),
    (err) => err.code === 'ai_auth',
  );
});

test('private notes and private pictures are sent to no model, also not one on this Mac', async (t) => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
  };
  for (const baseUrl of ['http://127.0.0.1:8000/v1', 'https://my-mac.example.ts.net/v1']) {
    const client = new OmlxClient({ baseUrl, defaultModel: 'm', fetchImpl });
    const messages = [{ role: 'user', content: 'x' }];
    for (const privacyTier of ['tier1_private', undefined, '', null, 'other']) {
      await assert.rejects(client.chat({ messages, privacyTier }), { code: 'ai_private' });
    }
    await assert.rejects(
      client.ocrDrawing({ imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=', privacyTier: 'tier1_private' }),
      { code: 'ai_private' },
    );
    assert.equal(calls, 0);
    assert.equal((await client.chat({ messages, privacyTier: 'tier2_research' })).text, 'ok');
    calls = 0;
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-no-private-ai-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new VaultStore(dir);
  store.keyRing.init('no-private-to-a-model-14');
  const omlxClient = new OmlxClient({ baseUrl: 'http://127.0.0.1:8000/v1', visionModel: 'm', fetchImpl });
  await assert.rejects(runIntake(store, { zone: 'private', ocrMode: 'omlx', omlxClient }), { code: 'ai_private' });
  assert.equal(calls, 0);
});
