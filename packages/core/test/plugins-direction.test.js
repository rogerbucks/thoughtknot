// Every plug-in works in a right-to-left language (editor spec §43, plugin_rtl). The words it adds, the titles of its
// exports, storage, commands and panels, force no direction of their own. So each reads in the host's direction, and a
// host shows each isolated, so a name keeps its own direction beside it. A panel drawn right to left keeps that
// direction, forces none but auto, and styles with logical sides only. Each point's contract suite checks it, and the
// built-ins pass.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { commandContract, exporterContract, storageBackendContract } from '../src/plugins-contract.ts';
import { pluginRegistry } from '../src/plugins.ts';
import { CORE_EXPORTS } from '../src/export-data.ts';
import { CORE_STORAGE } from '../src/core-storage.ts';

const CHECK = 'its title reads in the host’s direction, forcing none of its own';

/** The direction check among `checks`, run: undefined when it passes, else what it said. */
const direction = async (checks) => {
  const check = checks.find((c) => c.name === CHECK);
  assert.ok(check, 'the point’s contract checks the direction of its title');
  try {
    await check.run();
    return undefined;
  } catch (err) {
    return err.message;
  }
};

describe('a plug-in in a right-to-left language', () => {
  test('every built-in’s titles read in the host’s direction', async () => {
    const registry = pluginRegistry();
    registry.register(CORE_EXPORTS);
    registry.register(CORE_STORAGE);
    for (const e of registry.exporters()) assert.equal(await direction(exporterContract(e)), undefined, e.title);
    for (const b of registry.storages()) assert.equal(await direction(storageBackendContract(b)), undefined, b.title);
  });
});
