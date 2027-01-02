// HTTP routes for live `*calc:*` finance calculation views. User-only, closed to AI assistants.
import { readCalc } from '../web/calc-source.js';
import { agreeWithRow, named } from './checked-records.mjs';
import { isByUser } from './core-data-log.mjs';
import { primaryFinanceCurrency } from './language-settings.mjs';
import { computeFinanceCalcView } from './mission-derived-finance-views.mjs';
import { Refusal } from './schema.mjs';
import { sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const FINANCE_STORES = Object.freeze(['assets', 'spend_ongoing', 'spend_one_off', 'contracts']);
const VALID_PRESETS = new Set(['base', 'stress', 'lean', 'custom']);
const PCT_MAX = 500;

function parseJsonObject(raw) {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function parseOptionalPct(searchParams, key) {
  const raw = searchParams.get(key);
  if (raw === null || raw.trim() === '') return null;
  const val = Number(raw);
  if (!Number.isFinite(val) || val < 0 || val > PCT_MAX) {
    throw new Refusal('schema', `${key} must be a finite number between 0 and ${PCT_MAX}.`);
  }
  return val;
}

function loadFinanceStores(db) {
  const stores = { assets: [], spend_ongoing: [], spend_one_off: [], contracts: [] };
  const rows = db
    .prepare(
      `SELECT id, kind, title, content_json, properties_json, trust_status, verified_at
       FROM nodes WHERE deleted_at IS NULL
         AND (LOWER(kind) IN ('assets', 'spend_ongoing', 'spend_one_off', 'contracts')
           OR LOWER(json_extract(properties_json, '$._legacy_collection')) IN ('assets', 'spend_ongoing', 'spend_one_off', 'contracts')
           OR LOWER(json_extract(properties_json, '$._mission_store')) IN ('assets', 'spend_ongoing', 'spend_one_off', 'contracts'))
       ORDER BY id ASC`,
    )
    .all();
  for (const row of rows) {
    const [content, props] = [parseJsonObject(row.content_json), parseJsonObject(row.properties_json)];
    const storeName = FINANCE_STORES.find((s) =>
      [props._mission_store, props._legacy_collection, row.kind]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase() === s),
    );
    if (!storeName) continue;
    const agreed = agreeWithRow(named(content, row), row);
    stores[storeName].push({
      ...agreed,
      id: row.id,
      trust_status: agreed.trust_status ?? row.trust_status ?? 'not checked',
    });
  }
  return stores;
}

/** Handles `GET /finance/calc` for the signed-in user or App window only. */
export async function handleCoreFinanceRoutes({ req, res, method, rest, url, studioDb, appSettings, actorCtxFrom }) {
  if (rest !== '/finance/calc') return false;
  const { actorKind, actorId } = actorCtxFrom(req);
  if (!isByUser(actorKind, actorId)) assertActorAllowed(actorKind, { privileged: true });
  if (method !== 'GET') return false;
  const rawKind = url.searchParams.get('kind');
  const parsedCalc = typeof rawKind === 'string' && rawKind ? readCalc(`*calc:${rawKind}`) : null;
  if (!parsedCalc) throw new Refusal('schema', 'kind must be one of cashflow, spend_12m, assets, contracts.');
  const preset = url.searchParams.get('preset')?.trim() || null;
  if (preset !== null && !VALID_PRESETS.has(preset))
    throw new Refusal('schema', 'preset must be one of base, stress, lean, custom.');
  const ongoingPct = parseOptionalPct(url.searchParams, 'ongoingPct');
  const oneOffPct = parseOptionalPct(url.searchParams, 'oneOffPct');
  const rawFloor = url.searchParams.get('cashFloor');
  const cashFloor = rawFloor ? Number(rawFloor) : 0;
  if (rawFloor && !Number.isFinite(cashFloor)) throw new Refusal('schema', 'cashFloor must be a finite number.');
  const today = url.searchParams.get('today')?.trim() || null;
  const stores = loadFinanceStores(studioDb.db);
  const pf = primaryFinanceCurrency(appSettings);
  const calc = computeFinanceCalcView({
    kind: parsedCalc.kind,
    stores,
    primaryCurrency: pf.currency,
    fallbackCurrency: pf.fallback,
    preset,
    ongoingPct,
    oneOffPct,
    today,
    cashFloor,
  });
  sendJson(res, 200, { ok: true, calc });
  return true;
}
