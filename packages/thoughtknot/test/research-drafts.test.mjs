import assert from 'node:assert/strict';
import test from 'node:test';

import { createOwnTyping } from '../web/own-typing.js';
import { bringDraftsBack, draftsAt, forgetDrafts } from '../web/research-drafts.js';

const BASE = '/api/core/private/about/';
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A window whose kept typing is a map, as web/kept-typing.js is for one browser. */
function open() {
  const disk = new Map();
  const kept = createOwnTyping({
    ready: async () => true,
    hold: () => () => {},
    put: async (zone, id, data) => void disk.set(`${zone}/${id}`, data),
    drop: async (zone, id) => void disk.delete(`${zone}/${id}`),
    all: async (zone) =>
      [...disk]
        .filter(([at]) => at.startsWith(`${zone}/`))
        .map(([at, data]) => ({ id: at.slice(zone.length + 1), data })),
    take: async () => () => {},
    forget: () => {},
  });
  const ctx = { local: {}, kept, keep: (zone, name, data) => kept.put(zone, name, data) };
  return { ctx, kept };
}

test('a private reason typed before Private locks is there after the next unlock', async () => {
  const { ctx, kept } = open();
  draftsAt(ctx, BASE).set('note/why', 'A long thought');
  await tick();
  // The lock: nothing of it stays in memory, and this window lets go of what it kept.
  forgetDrafts(ctx, 'private');
  kept.forget('private');
  assert.equal(draftsAt(ctx, BASE).get('note/why'), undefined);
  await bringDraftsBack(ctx, 'private');
  assert.equal(draftsAt(ctx, BASE).get('note/why'), 'A long thought');
});
