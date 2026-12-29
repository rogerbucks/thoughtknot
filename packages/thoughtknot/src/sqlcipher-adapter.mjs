// Server-side StoragePort adapter talking to the local Tier 2 SQLCipher daemon (:8788).
// Security invariants:
// - Strictly Tier 2 ("research") only: refuses zone === "private" before any network call.
// - Loopback / Tailscale endpoint only (rejects public remote hosts).
// - Runs server-side in Node; the daemon Bearer token never reaches the browser.

import { Refusal, isSafeId } from './schema.mjs';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function assertLocalDaemonUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Refusal('network', `Invalid SQLCipher daemon URL: ${String(rawUrl)}`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(host);
  const isTailscale =
    host.endsWith('.ts.net') || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(host);
  if (!isLoopback && !isTailscale) {
    throw new Refusal('network', `Refused non-local SQLCipher daemon host: ${host}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Refusal('network', `Unsupported SQLCipher daemon protocol: ${parsed.protocol}`);
  }
  return parsed.origin;
}

function assertTier2Zone(zone) {
  if (zone !== 'research') {
    throw new Refusal('privacy', `SqlCipherHttpAdapter is strictly Tier 2 (research); refused zone "${String(zone)}".`);
  }
}

export class SqlCipherHttpAdapter {
  constructor({ baseUrl = 'http://127.0.0.1:8788', token = '', fetchImpl = globalThis.fetch } = {}) {
    this.baseUrl = assertLocalDaemonUrl(baseUrl);
    this.token = String(token || '').trim();
    this.fetchImpl = fetchImpl;
  }

  async _request(method, route, { body, query } = {}) {
    if (!this.token) {
      throw new Refusal('auth', 'SQLCipher daemon Bearer token is not configured.');
    }
    const url = new URL(route, this.baseUrl);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json',
    };
    const init = { method, headers, redirect: 'error' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await this.fetchImpl(url.toString(), init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code =
        res.status === 409
          ? 'conflict'
          : res.status === 428
            ? 'precondition'
            : res.status === 403
              ? 'forbidden'
              : 'daemon_error';
      const err = new Refusal(code, data.message || `SQLCipher daemon returned HTTP ${res.status}`);
      err.status = res.status;
      err.currentItem = data.currentItem;
      throw err;
    }
    return data;
  }

  async capabilities() {
    return this._request('GET', '/v1/capabilities');
  }

  async list({ zone = 'research', store }) {
    assertTier2Zone(zone);
    if (!isSafeId(store)) throw new Refusal('schema', `Invalid store: ${String(store)}`);
    const out = await this._request('GET', `/v1/stores/${encodeURIComponent(store)}/items`);
    return out.items || [];
  }

  async get({ zone = 'research', store, id }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    const out = await this._request('GET', `/v1/stores/${encodeURIComponent(store)}/items/${encodeURIComponent(id)}`);
    return out.item || null;
  }

  async create({ zone = 'research', store, payload, reason = '' }) {
    assertTier2Zone(zone);
    if (!isSafeId(store)) throw new Refusal('schema', `Invalid store: ${String(store)}`);
    return this._request('POST', `/v1/stores/${encodeURIComponent(store)}/items`, {
      body: { payload, reason },
    });
  }

  async patch({ zone = 'research', store, id, patch, expectedEtag, reason = '' }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    if (!expectedEtag || typeof expectedEtag !== 'string') {
      throw new Refusal('precondition', 'expectedEtag is required for patch.');
    }
    return this._request('PATCH', `/v1/stores/${encodeURIComponent(store)}/items/${encodeURIComponent(id)}`, {
      body: { patch, expectedEtag, reason },
    });
  }

  async remove({ zone = 'research', store, id, expectedEtag, reason = '' }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    if (!expectedEtag || typeof expectedEtag !== 'string') {
      throw new Refusal('precondition', 'expectedEtag is required for delete.');
    }
    return this._request('DELETE', `/v1/stores/${encodeURIComponent(store)}/items/${encodeURIComponent(id)}`, {
      body: { expectedEtag, reason },
    });
  }

  async search({ zone = 'research', query, store, limit = 50 }) {
    assertTier2Zone(zone);
    return this._request('GET', '/v1/search', { query: { q: query, store, limit } });
  }

  async backupStatus() {
    return this._request('GET', '/v1/admin/backup-status');
  }

  async backupNow() {
    return this._request('POST', '/v1/admin/backup', { body: {} });
  }

  async derived() {
    return this._request('GET', '/v1/derived');
  }
}

export function resolveConfiguredSqlCipherAdapter({
  userCfg = {},
  appSettings = null,
  readKeychainSecret = null,
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) {
  let savedCfg = {};
  if (appSettings) {
    try {
      savedCfg = appSettings.getSettings() || {};
    } catch {
      savedCfg = {};
    }
  }
  const scUrl =
    env.THOUGHTKNOT_SQLCIPHER_URL || env.STUDIO_SQLCIPHER_URL || userCfg.sqlcipherUrl || savedCfg.sqlcipherUrl || '';
  if (!scUrl) return null;
  let sealedScTok = '';
  if (appSettings) {
    try {
      sealedScTok = appSettings.getSecret('sqlcipherToken') || '';
    } catch {
      sealedScTok = '';
    }
  }
  const kcService = userCfg.sqlcipherKeychainService || savedCfg.sqlcipherKeychainService || '';
  const kcAccount = userCfg.sqlcipherKeychainAccount || savedCfg.sqlcipherKeychainAccount || '';
  const scTok =
    sealedScTok ||
    env.THOUGHTKNOT_SQLCIPHER_TOKEN ||
    env.STUDIO_SQLCIPHER_TOKEN ||
    (typeof readKeychainSecret === 'function' ? readKeychainSecret(kcService, kcAccount) : '');
  return scTok ? new SqlCipherHttpAdapter({ baseUrl: scUrl, token: scTok, fetchImpl }) : null;
}
