// What an outside connection sees of the open notes: only the research zone, and nothing that it could close or unlock.
import { Refusal } from './schema.mjs';

function assertResearchZone(zone) {
  if (zone !== 'research') {
    throw new Refusal('forbidden', 'External MCP access is strictly limited to Tier 2 research/.');
  }
}

function assertWritable(scope) {
  if (scope?.readOnly) {
    throw new Refusal('forbidden', 'External MCP token is read-only.');
  }
}

function denyPrivateAccess() {
  throw new Refusal('forbidden', 'Private vault access is forbidden on /mcp/external.');
}

/** Wraps the live coordinator without exposing Tier 1 private/ or Mission adapters. */
export function createScopedCoordinatorView(coordinator, scope) {
  if (!coordinator) return null;
  return Object.freeze({
    researchDb: coordinator.researchDb || null,
    researchRepo: scope?.readOnly ? null : coordinator.researchRepo || null,
    privateDb: null,
    privateRepo: null,
    missionAdapter: null,
    openPrivate: denyPrivateAccess,
    lockPrivate: denyPrivateAccess,
    mirrorVaultChange: () => {},
    startDataVersionPolling: () => {},
    close: () => {},
  });
}

/** Wraps the live VaultStore/SqliteVaultStore strictly to zone="research" and scope readOnly. */
export function createScopedStoreView(store, scope) {
  const scopedCoordinator = createScopedCoordinatorView(store?.coordinator || null, scope);
  return Object.freeze({
    vaultRoot: store?.vaultRoot || '',
    researchRoot: store?.researchRoot || '',
    isSqliteBacked: Boolean(store?.isSqliteBacked),
    disablePrivate: true,
    readOnly: Boolean(scope?.readOnly),
    keyRing: null,
    coordinator: scopedCoordinator,
    zoneDir(zone) {
      assertResearchZone(zone);
      return store.zoneDir('research');
    },
    get(zone, collection, id) {
      assertResearchZone(zone);
      return store.get('research', collection, id);
    },
    list(zone, collection, filter = null) {
      assertResearchZone(zone);
      return store.list('research', collection, filter);
    },
    listRecent(zone, collection, limit = 60) {
      assertResearchZone(zone);
      if (typeof store.listRecent === 'function') return store.listRecent('research', collection, limit);
      return store
        .list('research', collection)
        .slice()
        .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
        .slice(0, limit);
    },
    search(zone, rawQuery, opts = {}) {
      assertResearchZone(zone);
      return store.search('research', rawQuery, opts);
    },
    summary(zone) {
      assertResearchZone(zone);
      return store.summary('research');
    },
    save(params) {
      assertResearchZone(params?.zone);
      assertWritable(scope);
      return store.save({ ...params, zone: 'research' });
    },
    delete(zone, collection, id) {
      assertResearchZone(zone);
      assertWritable(scope);
      return store.delete('research', collection, id, { actorKind: 'ai' });
    },
    remove(zone, collection, id, ...rest) {
      assertResearchZone(zone);
      assertWritable(scope);
      if (typeof store.remove !== 'function') throw new Refusal('unavailable', 'Store does not support remove.');
      return store.remove('research', collection, id, ...rest);
    },
    patch(zone, collection, id, ...rest) {
      assertResearchZone(zone);
      assertWritable(scope);
      if (typeof store.patch !== 'function') throw new Refusal('unavailable', 'Store does not support patch.');
      return store.patch('research', collection, id, ...rest);
    },
    rebuildIndex(zone) {
      assertResearchZone(zone);
      assertWritable(scope);
      return store.rebuildIndex('research');
    },
    onChange() {
      return () => {};
    },
    listPendingConfirms: denyPrivateAccess,
    resolveConfirm: denyPrivateAccess,
    lockPrivate: denyPrivateAccess,
    close() {
      // Never close the server's shared store.
    },
  });
}
