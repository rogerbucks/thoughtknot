// Pure CLI argument parsing, strict flag allowlists, Tier 2 input guards, and --fields projection for tk-cli.mjs (#4007).
import fs from 'node:fs';
import { Refusal, isPlainObject } from './schema.mjs';

const PRIVATE_PATH_RE = /(?:^|[\\/])private(?:\.sqlite)?(?:[\\/]|$)/i;

export const COMMAND_TO_TOOL = new Map([
  ['spaces', 'thoughtknot_workspaces'],
  ['search', 'thoughtknot_search'],
  ['list', 'thoughtknot_list'],
  ['get', 'thoughtknot_get'],
  ['propose-note', 'thoughtknot_propose_note'],
  ['propose-record', 'thoughtknot_propose_record'],
  ['intake-run', 'thoughtknot_intake_run'],
  ['link', 'thoughtknot_link'],
]);

const COMMON_CMD_FLAGS = ['why', 'job', 'started-from', 'trust-status', 'topic'];
const ALLOWED_CMD_FLAGS = {
  spaces: new Set(COMMON_CMD_FLAGS),
  search: new Set([...COMMON_CMD_FLAGS, 'query', 'collection', 'goal-id', 'limit', 'pieces']),
  list: new Set([...COMMON_CMD_FLAGS, 'collection', 'limit', 'offset']),
  get: new Set([...COMMON_CMD_FLAGS, 'collection', 'id']),
  'propose-note': new Set([
    ...COMMON_CMD_FLAGS,
    'name',
    'id',
    'note',
    'parent-id',
    'goal-ids',
    'properties',
    'spans',
    'x',
    'y',
    'order-idx',
  ]),
  'propose-record': new Set([...COMMON_CMD_FLAGS, 'collection', 'id', 'reason', 'record', 'records']),
  'intake-run': new Set([...COMMON_CMD_FLAGS, 'collection', 'ocr-mode', 'goal-id']),
  link: new Set([...COMMON_CMD_FLAGS, 'note', 'words', 'at']),
  'review-diff': new Set([]),
};

function readJsonOrStdin(raw, label, { expectArray = false } = {}) {
  const text = raw === '-' ? fs.readFileSync(0, 'utf8') : raw;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') throw new Error('expected JSON object or array');
    if (expectArray && !Array.isArray(parsed)) throw new Error('expected JSON array');
    return parsed;
  } catch (err) {
    throw new Refusal('schema', `Invalid JSON for ${label}: ${err.message}`);
  }
}

export function assertTier2Inputs(opts, toolArgs) {
  if (opts.zone && opts.zone !== 'research') {
    throw new Refusal('privacy', `tk-cli is strictly Tier 2 (research); refused zone "${opts.zone}".`);
  }
  if (opts.vaultRoot && PRIVATE_PATH_RE.test(opts.vaultRoot)) {
    throw new Refusal('privacy', 'Tier 1 private/ and private.sqlite are unreachable from tk-cli.');
  }
  const checkOfficial = (obj) => {
    if (!isPlainObject(obj)) return;
    if (obj.trust_status === 'official' || obj.status === 'official') {
      throw new Refusal('trust', 'AI/CLI proposals cannot set trust_status="official" (stays "not checked").');
    }
    if (obj.zone !== undefined && obj.zone !== 'research') {
      throw new Refusal('privacy', `tk-cli is strictly Tier 2 (research); refused zone "${String(obj.zone)}".`);
    }
  };
  checkOfficial(toolArgs);
  checkOfficial(toolArgs.record);
  if (Array.isArray(toolArgs.records)) toolArgs.records.forEach(checkOfficial);
}

/** Pick requested top-level or dotted fields from a record without mutating it. */
export function pickProjectedFields(record, fields) {
  if (!isPlainObject(record) || !fields?.length) return record;
  const out = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(record, field)) {
      out[field] = record[field];
      continue;
    }
    if (!field.includes('.')) continue;
    let cur = record;
    let ok = true;
    for (const part of field.split('.')) {
      if (!isPlainObject(cur) || !Object.prototype.hasOwnProperty.call(cur, part)) {
        ok = false;
        break;
      }
      cur = cur[part];
    }
    if (ok) out[field] = cur;
  }
  return out;
}

/** Project read structuredContent (get/list/search) when --fields is given. */
export function projectReadResult(baseToolName, sc, fields) {
  if (!fields?.length || !isPlainObject(sc)) return sc;
  if (baseToolName === 'thoughtknot_get' && isPlainObject(sc.record)) {
    return { ...sc, record: pickProjectedFields(sc.record, fields) };
  }
  if (baseToolName === 'thoughtknot_list' && Array.isArray(sc.records)) {
    return { ...sc, records: sc.records.map((r) => pickProjectedFields(r, fields)) };
  }
  if (baseToolName === 'thoughtknot_search' && Array.isArray(sc.results)) {
    return { ...sc, results: sc.results.map((r) => pickProjectedFields(r, fields)) };
  }
  return sc;
}

const copyDefined = (dst, pairs) => {
  for (const [k, v] of pairs) if (v !== undefined) dst[k] = v;
};

/** The version that a change starts from. The tools take only a number. */
function versionOf(given) {
  if (given === undefined) return undefined;
  if (!/^[1-9]\d{0,14}$/.test(given)) throw new Refusal('schema', '--started-from must be a whole number, 1 or more.');
  return Number(given);
}

function buildToolArgs(command, rest, flags) {
  const allowed = ALLOWED_CMD_FLAGS[command];
  for (const key of Object.keys(flags)) {
    if (!allowed?.has(key)) throw new Refusal('schema', `Unknown CLI flag for ${command}: --${key}`);
  }
  const args = {};
  copyDefined(args, [
    ['why', flags.why],
    ['job', flags.job],
    ['started_from', versionOf(flags['started-from'])],
    ['trust_status', flags['trust-status']],
    ['topic', flags.topic],
  ]);
  if (command === 'spaces') return args;
  if (command === 'search') {
    args.query = flags.query ?? rest.join(' ');
    if (!args.query) throw new Refusal('schema', 'search requires a query.');
    copyDefined(args, [
      ['collection', flags.collection],
      ['goalId', flags['goal-id']],
      ['limit', flags.limit !== undefined ? Number(flags.limit) : undefined],
      ['pieces', flags.pieces || undefined],
    ]);
  } else if (command === 'list') {
    args.collection = flags.collection ?? rest[0];
    if (!args.collection) throw new Refusal('schema', 'list requires a collection.');
    copyDefined(args, [
      ['limit', flags.limit !== undefined ? Number(flags.limit) : undefined],
      ['offset', flags.offset !== undefined ? Number(flags.offset) : undefined],
    ]);
  } else if (command === 'get') {
    args.collection = flags.collection ?? rest[0];
    args.id = flags.id ?? rest[1];
    if (!args.collection || !args.id) throw new Refusal('schema', 'get requires <collection> <id>.');
  } else if (command === 'propose-note') {
    args.name = flags.name ?? rest[0];
    if (!args.name) throw new Refusal('schema', 'propose-note requires --name <title>.');
    copyDefined(args, [
      ['id', flags.id],
      ['note', flags.note === '-' ? fs.readFileSync(0, 'utf8') : flags.note],
      ['parent_id', flags['parent-id']],
      [
        'goal_ids',
        flags['goal-ids']
          ?.split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ],
      ['properties', flags.properties ? readJsonOrStdin(flags.properties, '--properties') : undefined],
      ['spans', flags.spans ? readJsonOrStdin(flags.spans, '--spans', { expectArray: true }) : undefined],
      ['x', flags.x !== undefined ? Number(flags.x) : undefined],
      ['y', flags.y !== undefined ? Number(flags.y) : undefined],
      ['order_idx', flags['order-idx'] !== undefined ? Number(flags['order-idx']) : undefined],
    ]);
  } else if (command === 'propose-record') {
    args.collection = flags.collection ?? rest[0];
    if (!args.collection) throw new Refusal('schema', 'propose-record requires --collection <name>.');
    copyDefined(args, [
      ['id', flags.id],
      ['reason', flags.reason],
      ['record', flags.record ? readJsonOrStdin(flags.record, '--record') : undefined],
      ['records', flags.records ? readJsonOrStdin(flags.records, '--records', { expectArray: true }) : undefined],
    ]);
  } else if (command === 'intake-run') {
    copyDefined(args, [
      ['collection', flags.collection],
      ['ocrMode', flags['ocr-mode']],
      ['goalId', flags['goal-id']],
    ]);
  } else if (command === 'link') {
    args.note = flags.note ?? rest[0];
    if (!args.note) throw new Refusal('schema', 'link requires --note <id>.');
    copyDefined(args, [
      ['words', flags.words],
      ['at', flags.at],
    ]);
  }
  return args;
}

const OPT_MAP = {
  in: 'spaceCode',
  vault: 'vaultRoot',
  'config-dir': 'configDir',
  config: 'configPath',
  zone: 'zone',
  base: 'baseRef',
  'omlx-model': 'omlxModel',
};
const BOOL_MAP = {
  '--dev': 'devMode',
  '--json': 'json',
  '--quiet': 'quiet',
  '--summarize': 'summarize',
  '--review-diff': 'reviewDiff',
};

/** Parse CLI arguments for tk-cli into global options, tool name, and arguments. */
export function parseTkCliArgs(argv = []) {
  const opts = {
    command: '',
    spaceCode: '',
    fields: null,
    vaultRoot: '',
    configDir: '',
    configPath: '',
    devMode: false,
    zone: 'research',
    json: false,
    quiet: false,
    summarize: false,
    reviewDiff: false,
    baseRef: 'origin/main',
    omlxModel: '',
  };
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const raw = String(argv[i] ?? '');
    if (Object.hasOwn(BOOL_MAP, raw)) opts[BOOL_MAP[raw]] = true;
    else if (raw === '--pieces') flags.pieces = true;
    else if (raw.startsWith('--')) {
      const eq = raw.indexOf('=');
      const key = eq > 0 ? raw.slice(2, eq) : raw.slice(2);
      const val = eq > 0 ? raw.slice(eq + 1) : argv[++i];
      if (val === undefined || (eq < 0 && String(val).startsWith('--'))) {
        throw new Refusal('schema', `Missing value for --${key}`);
      }
      if (key === 'fields') {
        opts.fields = String(val)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (!opts.fields.length) throw new Refusal('schema', '--fields must list at least one field name.');
      } else if (Object.hasOwn(OPT_MAP, key)) opts[OPT_MAP[key]] = val;
      else flags[key] = val;
    } else if (raw.startsWith('-')) {
      throw new Refusal('schema', `Unknown CLI flag: ${raw}`);
    } else positional.push(raw);
  }
  opts.command = positional[0] || (opts.reviewDiff ? 'review-diff' : '');
  const rest = positional.slice(1);
  if (opts.command === 'review-diff') {
    for (const key of Object.keys(flags)) throw new Refusal('schema', `Unknown CLI flag for review-diff: --${key}`);
    opts.reviewDiff = true;
    if (rest[0]) opts.baseRef = rest[0];
    return { opts, toolName: null, toolArgs: {} };
  }
  const toolName = COMMAND_TO_TOOL.get(opts.command);
  if (!toolName) throw new Refusal('schema', `Unknown or missing command "${opts.command}".`);
  const toolArgs = buildToolArgs(opts.command, rest, flags);
  assertTier2Inputs(opts, toolArgs);
  return { opts, toolName, toolArgs };
}
