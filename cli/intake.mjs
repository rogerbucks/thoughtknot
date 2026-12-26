#!/usr/bin/env node
// Deterministic open-file intake processor and watcher for ThoughtKnot vaults.
// Validates against backbone.v1.schema.json, enforces per-zone privacy routing,
// fails closed into inbox/_quarantine/, and writes AI suggestions strictly to proposals/.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVisionOcr } from './omlx-ocr.mjs';
import { validateEntity } from './schema-validate.mjs';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
const NOTE_EXTS = new Set(['.md', '.txt']);
const AUDIO_EXTS = new Set(['.m4a', '.wav', '.mp3', '.ogg', '.opus']);
const PDF_EXT = '.pdf';
const SKETCH_HINT_RE = /(sketch|draw|board|whiteboard|diagram)/i;
const VALID_TIERS = new Set(['tier1_private', 'tier2_research']);
const VALID_OCR_MODES = new Set(['none', 'mock', 'omlx']);

export function inferZoneTier(rootDir) {
  const base = path.basename(path.resolve(rootDir)).toLowerCase();
  if (base === 'private') return 'tier1_private';
  if (base === 'research') return 'tier2_research';
  return null;
}

export function resolveZoneTier(rootDir, explicitTier) {
  const inferred = inferZoneTier(rootDir);
  if (explicitTier && !VALID_TIERS.has(explicitTier)) {
    throw new Error(`Invalid --tier "${explicitTier}". Expected tier1_private or tier2_research.`);
  }
  if (inferred && explicitTier && inferred !== explicitTier) {
    throw new Error(
      `Zone/tier contradiction: root basename "${path.basename(path.resolve(rootDir))}" implies "${inferred}", but --tier is "${explicitTier}".`,
    );
  }
  const resolved = explicitTier || inferred;
  if (!resolved) {
    throw new Error(`Cannot infer privacy tier from "${rootDir}". Pass --tier tier1_private or --tier tier2_research.`);
  }
  return resolved;
}

function fileModeForTier(tier) {
  return tier === 'tier1_private' ? 0o600 : 0o644;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function atomicWriteFile(filePath, content, mode) {
  const dir = path.dirname(filePath);
  const tmpName = `.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  fs.writeFileSync(tmpPath, content, mode ? { mode } : undefined);
  fs.renameSync(tmpPath, filePath);
}

function slugify(rawName) {
  const cleaned = rawName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+/g, '-')
    .replace(/-$/, '');
  return cleaned || 'item';
}

function ensureVaultDirs(rootDir) {
  const dirs = [
    path.join(rootDir, 'inbox'),
    path.join(rootDir, 'inbox', '_quarantine'),
    path.join(rootDir, 'entities'),
    path.join(rootDir, 'media'),
    path.join(rootDir, 'ocr'),
    path.join(rootDir, 'proposals'),
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return {
    inboxDir: dirs[0],
    quarantineDir: dirs[1],
    entitiesDir: dirs[2],
    mediaDir: dirs[3],
    ocrDir: dirs[4],
    proposalsDir: dirs[5],
  };
}

function loadExistingHashes(entitiesDir) {
  const byHash = new Map();
  for (const entry of fs.readdirSync(entitiesDir)) {
    if (!entry.endsWith('.json') || entry.startsWith('.')) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(entitiesDir, entry), 'utf8'));
      const hash = parsed?.control?.sha256;
      if (typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)) {
        byHash.set(hash, parsed.id || entry);
      }
    } catch {
      // Ignore unreadable entity JSON during hash scan.
    }
  }
  return byHash;
}

function makeUniqueEntityId(baseSlug, hashHex, entitiesDir) {
  const shortHash = hashHex.slice(0, 8);
  const base = `${baseSlug}-${shortHash}`;
  if (!fs.existsSync(path.join(entitiesDir, `${base}.json`))) return base;
  let counter = 2;
  while (fs.existsSync(path.join(entitiesDir, `${base}-${counter}.json`))) {
    counter++;
  }
  return `${base}-${counter}`;
}

function moveToQuarantine(filePaths, quarantineDir, errors, mode) {
  const timestamp = new Date().toISOString();
  const stamp = timestamp.replace(/[:.]/g, '-');
  const primaryBase = path.basename(filePaths[0]);
  const movedNames = [];

  for (const srcPath of filePaths) {
    if (!fs.existsSync(srcPath)) continue;
    let targetName = path.basename(srcPath);
    if (fs.existsSync(path.join(quarantineDir, targetName))) {
      targetName = `${stamp}-${targetName}`;
    }
    fs.renameSync(srcPath, path.join(quarantineDir, targetName));
    movedNames.push(targetName);
  }

  const reportName = fs.existsSync(path.join(quarantineDir, `${primaryBase}.quarantine.json`))
    ? `${stamp}-${primaryBase}.quarantine.json`
    : `${primaryBase}.quarantine.json`;
  const reportPath = path.join(quarantineDir, reportName);
  const report = {
    quarantined_at: timestamp,
    original_file: primaryBase,
    moved_files: movedNames,
    reason: 'failed_closed_validation',
    errors,
  };
  atomicWriteFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, mode);
  return { file: primaryBase, report: path.join('inbox', '_quarantine', reportName), errors };
}

function tryExtractPdfText(pdfPath) {
  try {
    const res = spawnSync('pdftotext', ['-layout', pdfPath, '-'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    if (res.status === 0 && typeof res.stdout === 'string' && res.stdout.trim().length > 0) {
      return res.stdout;
    }
  } catch {
    // pdftotext unavailable; leave OCR status pending.
  }
  return null;
}

function toPosixRelative(parts) {
  return parts.join('/');
}

function countLines(text) {
  if (text.length === 0) return 1;
  return text.split(/\r?\n/).length;
}

function buildProposalSidecar(entityId, ocrResult) {
  const topics = Array.isArray(ocrResult?.suggested_topics) ? ocrResult.suggested_topics : [];
  const goalIds = Array.isArray(ocrResult?.suggested_goal_ids) ? ocrResult.suggested_goal_ids : [];
  const connectors = Array.isArray(ocrResult?.suggested_connectors) ? ocrResult.suggested_connectors : [];
  if (topics.length === 0 && goalIds.length === 0 && connectors.length === 0) return null;
  return {
    entity_id: entityId,
    generated_at: new Date().toISOString(),
    model: ocrResult?.model || 'unknown',
    review_status: 'pending',
    proposed: {
      topics,
      goal_ids: goalIds,
      connectors,
    },
  };
}

function classifyMedia(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  if (IMAGE_EXTS.has(ext)) {
    const isDrawing = ext === '.svg' || SKETCH_HINT_RE.test(path.basename(fileName, ext));
    return { kind: isDrawing ? 'drawing' : 'media', category: 'image', ext };
  }
  if (NOTE_EXTS.has(ext)) {
    return { kind: 'note', category: 'note', ext };
  }
  if (ext === PDF_EXT) {
    return { kind: 'media', category: 'pdf', ext };
  }
  if (AUDIO_EXTS.has(ext)) {
    return { kind: 'media', category: 'audio', ext };
  }
  return { kind: 'media', category: 'other', ext };
}

function titleFromFilename(fileName) {
  const stem = path.basename(fileName, path.extname(fileName));
  return stem.replace(/[_-]+/g, ' ').trim() || fileName;
}

export async function processInbox(options = {}) {
  const rootDir = path.resolve(options.root || '.');
  const tier = resolveZoneTier(rootDir, options.tier);
  const ocrMode = options.ocrMode || 'none';
  if (!VALID_OCR_MODES.has(ocrMode)) {
    throw new Error(`Invalid --ocr-mode "${ocrMode}". Expected none, mock, or omlx.`);
  }
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const mode = fileModeForTier(tier);
  const dirs = ensureVaultDirs(rootDir);
  const existingHashes = loadExistingHashes(dirs.entitiesDir);

  const summary = {
    root: rootDir,
    privacy_tier: tier,
    processed: [],
    skipped_duplicates: [],
    quarantined: [],
  };

  const entries = fs.readdirSync(dirs.inboxDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const pairedSidecars = new Set();
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.entity.json')) {
      pairedSidecars.add(entry.name);
    }
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name.startsWith('.') || entry.name === '_quarantine') continue;
    if (pairedSidecars.has(entry.name)) continue;

    const srcPath = path.join(dirs.inboxDir, entry.name);
    const sidecarPath = path.join(dirs.inboxDir, `${entry.name}.entity.json`);
    const hasSidecar = fs.existsSync(sidecarPath);
    const filesToMove = hasSidecar ? [srcPath, sidecarPath] : [srcPath];

    // Standalone entity JSON file in inbox/
    if (entry.name.endsWith('.json') && !entry.name.endsWith('.entity.json')) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
      } catch (err) {
        summary.quarantined.push(moveToQuarantine([srcPath], dirs.quarantineDir, [`invalid JSON: ${err.message}`], mode));
        continue;
      }
      const check = validateEntity(parsed, { expectedPrivacyTier: tier });
      if (!check.valid) {
        summary.quarantined.push(moveToQuarantine([srcPath], dirs.quarantineDir, check.errors, mode));
        continue;
      }
      const entityHash = parsed.control.sha256;
      if (entityHash && existingHashes.has(entityHash)) {
        summary.skipped_duplicates.push({ file: entry.name, existing_id: existingHashes.get(entityHash) });
        continue;
      }
      const destEntityPath = path.join(dirs.entitiesDir, `${parsed.id}.json`);
      if (fs.existsSync(destEntityPath)) {
        summary.quarantined.push(
          moveToQuarantine([srcPath], dirs.quarantineDir, [`entity id "${parsed.id}" already exists`], mode),
        );
        continue;
      }
      atomicWriteFile(destEntityPath, `${JSON.stringify(parsed, null, 2)}\n`, mode);
      fs.unlinkSync(srcPath);
      if (entityHash) existingHashes.set(entityHash, parsed.id);
      summary.processed.push({ id: parsed.id, entity_file: toPosixRelative(['entities', `${parsed.id}.json`]) });
      continue;
    }

    // Validate optional paired sidecar metadata before doing anything with the payload.
    let sidecar = null;
    if (hasSidecar) {
      try {
        sidecar = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
      } catch (err) {
        summary.quarantined.push(
          moveToQuarantine(filesToMove, dirs.quarantineDir, [`invalid sidecar JSON: ${err.message}`], mode),
        );
        continue;
      }
      const check = validateEntity(sidecar, { expectedPrivacyTier: tier });
      if (!check.valid) {
        summary.quarantined.push(moveToQuarantine(filesToMove, dirs.quarantineDir, check.errors, mode));
        continue;
      }
    }

    const rawBuf = fs.readFileSync(srcPath);
    const sha256 = sha256Buffer(rawBuf);
    if (existingHashes.has(sha256)) {
      summary.skipped_duplicates.push({ file: entry.name, existing_id: existingHashes.get(sha256) });
      continue;
    }

    const mediaInfo = classifyMedia(entry.name);
    const now = new Date().toISOString();
    const baseSlug = slugify(path.basename(entry.name, mediaInfo.ext));
    const entityId = sidecar?.id || makeUniqueEntityId(baseSlug, sha256, dirs.entitiesDir);
    const destMediaName = `${entityId}${mediaInfo.ext}`;
    const destMediaRel = toPosixRelative(['media', destMediaName]);
    const destMediaAbs = path.join(dirs.mediaDir, destMediaName);

    fs.renameSync(srcPath, destMediaAbs);
    if (tier === 'tier1_private') {
      fs.chmodSync(destMediaAbs, mode);
    }

    const representations = {
      ...(sidecar?.representations || {}),
      canonical_file: destMediaRel,
    };
    const spans = Array.isArray(sidecar?.spans) ? [...sidecar.spans] : [];
    const intakeMeta = {
      original_ext: mediaInfo.ext,
      byte_size: rawBuf.length,
      ingested_at: now,
      category: mediaInfo.category,
    };

    let ocrResult = null;
    if (mediaInfo.category === 'image') {
      if (mediaInfo.ext === '.svg') {
        representations.svg_file = destMediaRel;
      } else {
        representations.raster_preview = destMediaRel;
      }
      try {
        ocrResult = await runVisionOcr(destMediaAbs, {
          mode: ocrMode,
          privacyTier: tier,
          env,
          fetchImpl,
        });
      } catch (err) {
        intakeMeta.ocr_status = 'error';
        intakeMeta.ocr_error = err.message;
      }
      if (ocrResult) {
        const ocrRel = toPosixRelative(['ocr', `${entityId}.ocr.txt`]);
        atomicWriteFile(path.join(dirs.ocrDir, `${entityId}.ocr.txt`), `${ocrResult.text}\n`, mode);
        representations.ocr_text_file = ocrRel;
        intakeMeta.ocr_status = 'done';
        intakeMeta.ocr_model = ocrResult.model;

        if (Array.isArray(ocrResult.regions) && ocrResult.regions.length > 0) {
          ocrResult.regions.forEach((region, idx) => {
            spans.push({
              span_id: `region-${idx + 1}`,
              type: 'region_box',
              source_file: destMediaRel,
              box: region.box,
              ...(region.label ? { label: region.label } : {}),
              ...(region.ocr_text ? { ocr_text: region.ocr_text } : {}),
            });
          });
        }
      } else if (!intakeMeta.ocr_status) {
        intakeMeta.ocr_status = 'pending';
      }
    } else if (mediaInfo.category === 'note') {
      const noteText = rawBuf.toString('utf8');
      representations.markdown_body = destMediaRel;
      const lines = countLines(noteText);
      spans.push({
        span_id: 'full-note',
        type: 'text_block_range',
        source_file: destMediaRel,
        start_line: 1,
        end_line: lines,
        label: 'full_note',
        excerpt_sha256: sha256,
      });
      intakeMeta.ocr_status = 'not_required';
    } else if (mediaInfo.category === 'pdf') {
      const extracted = tryExtractPdfText(destMediaAbs);
      if (extracted) {
        const ocrRel = toPosixRelative(['ocr', `${entityId}.ocr.txt`]);
        atomicWriteFile(path.join(dirs.ocrDir, `${entityId}.ocr.txt`), extracted, mode);
        representations.ocr_text_file = ocrRel;
        intakeMeta.ocr_status = 'done';
        intakeMeta.ocr_model = 'pdftotext';
      } else {
        intakeMeta.ocr_status = 'pending';
      }
    } else if (mediaInfo.category === 'audio') {
      intakeMeta.stt_status = 'pending';
    }

    const baseDisplayKeys = Array.isArray(sidecar?.properties?.display_keys)
      ? sidecar.properties.display_keys
      : ['intake.category', 'intake.ocr_status'];

    const classification = {
      goal_ids: sidecar?.classification?.goal_ids || [],
      topics: sidecar?.classification?.topics || [],
      status: sidecar?.classification?.status || 'seed',
    };

    const entity = {
      id: entityId,
      kind: sidecar?.kind || mediaInfo.kind,
      title: sidecar?.title || titleFromFilename(entry.name),
      control: {
        privacy_tier: tier,
        created_at: sidecar?.control?.created_at || now,
        updated_at: now,
        source: sidecar?.control?.source || 'inbox',
        sha256,
        version: sidecar?.control?.version || '1.0.0',
      },
      classification,
      properties: {
        ...(sidecar?.properties || {}),
        display_keys: baseDisplayKeys,
        intake: intakeMeta,
      },
      representations,
      spans,
      ...(sidecar?.connector ? { connector: sidecar.connector } : {}),
    };

    const finalCheck = validateEntity(entity, { expectedPrivacyTier: tier });
    if (!finalCheck.valid) {
      fs.renameSync(destMediaAbs, srcPath);
      summary.quarantined.push(moveToQuarantine(filesToMove, dirs.quarantineDir, finalCheck.errors, mode));
      continue;
    }

    const entityRel = toPosixRelative(['entities', `${entityId}.json`]);
    atomicWriteFile(path.join(dirs.entitiesDir, `${entityId}.json`), `${JSON.stringify(entity, null, 2)}\n`, mode);

    const proposal = buildProposalSidecar(entityId, ocrResult);
    if (proposal) {
      atomicWriteFile(
        path.join(dirs.proposalsDir, `${entityId}.proposals.json`),
        `${JSON.stringify(proposal, null, 2)}\n`,
        mode,
      );
    }

    if (hasSidecar) {
      fs.unlinkSync(sidecarPath);
    }

    existingHashes.set(sha256, entityId);
    summary.processed.push({
      id: entityId,
      kind: entity.kind,
      entity_file: entityRel,
      ...(representations.ocr_text_file ? { ocr_text_file: representations.ocr_text_file } : {}),
      ...(proposal ? { proposals_file: toPosixRelative(['proposals', `${entityId}.proposals.json`]) } : {}),
    });
  }

  return summary;
}

export function watchInbox(options = {}) {
  const rootDir = path.resolve(options.root || '.');
  const inboxDir = path.join(rootDir, 'inbox');
  ensureVaultDirs(rootDir);
  let timer = null;
  let running = false;

  const trigger = async () => {
    if (running) return;
    running = true;
    try {
      const result = await processInbox(options);
      if (result.processed.length > 0 || result.quarantined.length > 0) {
        console.log(JSON.stringify(result));
      }
    } catch (err) {
      console.error(`intake error: ${err.message}`);
    } finally {
      running = false;
    }
  };

  void trigger();
  const watcher = fs.watch(inboxDir, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void trigger(), 250);
  });

  return watcher;
}

function parseCliArgs(argv) {
  const opts = { once: true, watch: false, ocrMode: 'none', json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') opts.root = argv[++i];
    else if (arg === '--tier') opts.tier = argv[++i];
    else if (arg === '--ocr-mode') opts.ocrMode = argv[++i];
    else if (arg === '--once') {
      opts.once = true;
      opts.watch = false;
    } else if (arg === '--watch') {
      opts.watch = true;
      opts.once = false;
    } else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help || !opts.root) {
      console.log('Usage: node cli/intake.mjs --root <dir> [--tier tier2_research|tier1_private] [--once|--watch] [--ocr-mode none|mock|omlx] [--json]');
      process.exit(opts.help ? 0 : 1);
    }
    if (opts.watch) {
      watchInbox(opts);
    } else {
      const result = await processInbox(opts);
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(
          `Processed: ${result.processed.length}, Duplicates skipped: ${result.skipped_duplicates.length}, Quarantined: ${result.quarantined.length}`,
        );
      }
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
