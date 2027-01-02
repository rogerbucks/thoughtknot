#!/usr/bin/env node
// Thin zero-dependency Tier 2 CLI for ThoughtKnot hot tools + optional local oMLX summary/diff review (#4007).
// Security invariants: routes strictly through space-plugin.mjs / space-router.mjs + mcp-handlers.mjs (never raw
// SQLite, never Tier 1 private.sqlite), enforces workspace permissions & Finance exclusions, keeps writes
// trust_status="not checked", and enforces OmlxClient local/Tailscale egress guard.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveMcpScope } from './mcp-scope.mjs';
import { OmlxClient, assertEgressAllowed } from './omlx-client.mjs';
import { Refusal } from './schema.mjs';
import { findConnection, spacesFor } from './space-access.mjs';
import { realPlace } from './space-files.mjs';
import { appPlaces, readPluginSecret } from './space-keys.mjs';
import { requireSpaceList, rootOf } from './space-list.mjs';
import { createPluginHandler } from './space-plugin.mjs';
import { hasListOrTraces } from './space-traces.mjs';
import { parseTkCliArgs, pickProjectedFields, projectReadResult } from './tk-cli-args.mjs';

export { parseTkCliArgs, pickProjectedFields, projectReadResult };

const MAX_DIFF_CHARS = 12_000;

/** Call OmlxClient (loopback/Tailscale only) and degrade cleanly offline unless egress is blocked. */
export async function runLocalOmlxAssist({ omlxClient, prompt, system, model }) {
  try {
    const out = await omlxClient.chat({
      privacyTier: 'tier2_research',
      model: model || omlxClient.defaultModel,
      maxTokens: 320,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    });
    return { ok: true, offline: false, text: out.text, model: out.model, trustStatus: out.trustStatus };
  } catch (err) {
    if (err instanceof Refusal && err.code === 'egress_blocked') throw err;
    return { ok: false, offline: true, reason: err?.message || 'oMLX unavailable' };
  }
}

function readGitDiff(baseRef) {
  try {
    const base = execFileSync('git', ['merge-base', baseRef, 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    const diff = execFileSync('git', ['diff', `${base}..HEAD`], { encoding: 'utf8', maxBuffer: 1 << 24 });
    if (diff) return diff;
  } catch {
    /* fallback to HEAD */
  }
  try {
    return execFileSync('git', ['diff', 'HEAD'], { encoding: 'utf8', maxBuffer: 1 << 24 });
  } catch {
    return '';
  }
}

function unwrapMcpResponse(resp) {
  if (resp?.error) throw new Refusal('forbidden', resp.error.message || 'MCP request refused.');
  if (resp?.result?.isError) {
    throw new Refusal('forbidden', resp.result.content?.map((c) => c.text).join(' ') || 'MCP tool failed.');
  }
  return resp?.result ?? {};
}

function assertSingleSpaceMatch(app, opts) {
  if (!opts.spaceCode) return;
  if (opts.devMode || !hasListOrTraces(app)) {
    throw new Refusal('not_found', 'There is no such workspace.');
  }
  const list = requireSpaceList(app);
  const secret = opts.isPlugin ? (readPluginSecret(app.configDir) ?? '') : null;
  const conn = findConnection(list, secret);
  let allowed = conn ? spacesFor(list, conn) : [];
  if (opts.vaultRoot) {
    const named = realPlace(opts.vaultRoot);
    allowed = allowed.filter((e) => realPlace(rootOf(e, app.spacesRoot)) === named);
  }
  if (allowed.length !== 1 || allowed[0].code !== opts.spaceCode) {
    throw new Refusal('not_found', 'There is no such workspace.');
  }
}

async function invokeDoorTool(handler, app, opts, baseToolName, toolArgs) {
  await handler.handleRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05', clientInfo: { name: 'tk-cli', version: '0.10.0' } },
  });
  const listResp = await handler.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const isMulti = (listResp?.result?.tools ?? []).some((t) => t.name === 'thoughtknot_workspaces');
  if (baseToolName === 'thoughtknot_workspaces') {
    if (!isMulti) {
      return {
        invokedTool: baseToolName,
        isMulti,
        result: { mode: 'single', workspaces: [] },
        textOutput: 'Single-workspace mode (no multi-workspace list active).',
      };
    }
    const res = unwrapMcpResponse(
      await handler.handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'thoughtknot_workspaces', arguments: {} },
      }),
    );
    return {
      invokedTool: 'thoughtknot_workspaces',
      isMulti,
      result: { mode: 'multi', ...(res.structuredContent ?? {}) },
      textOutput: res.content?.map((c) => c.text).join('\n') || '',
    };
  }
  if (isMulti && !opts.spaceCode) {
    throw new Refusal('schema', 'Say which workspace with --in <code>. Run "tk-cli spaces" to list workspaces.');
  }
  if (!isMulti && opts.spaceCode) assertSingleSpaceMatch(app, opts);
  const invokedTool = isMulti ? `${baseToolName}_in` : baseToolName;
  const callArgs = isMulti ? { in: opts.spaceCode, ...toolArgs } : toolArgs;
  const res = unwrapMcpResponse(
    await handler.handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: invokedTool, arguments: callArgs },
    }),
  );
  const result = projectReadResult(baseToolName, res.structuredContent ?? null, opts.fields);
  const textOutput = opts.fields ? JSON.stringify(result) : res.content?.map((c) => c.text).join('\n') || '';
  return { invokedTool, isMulti, result, textOutput };
}

/** Execute a parsed tk-cli invocation through ThoughtKnot's space-plugin / space-router door. */
export async function executeTkCli(argv, deps = {}) {
  const { opts, toolName, toolArgs } = parseTkCliArgs(argv);
  const omlxClient =
    deps.omlxClient ??
    new OmlxClient({
      ...(opts.omlxUrl ? { baseUrl: opts.omlxUrl } : {}),
      ...(opts.omlxModel ? { defaultModel: opts.omlxModel } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    });
  // Pre-flight local/Tailscale egress check before executing any write tool so bad URLs never half-apply.
  if (opts.summarize || opts.reviewDiff) assertEgressAllowed(omlxClient.baseUrl, 'tier2_research');

  let doorOut = { invokedTool: null, isMulti: false, result: null, textOutput: '' };
  if (toolName) {
    const configDir = opts.configDir
      ? path.resolve(opts.configDir)
      : opts.configPath
        ? path.dirname(path.resolve(opts.configPath))
        : undefined;
    const app = deps.app ?? appPlaces({ ...(configDir ? { configDir } : {}) });
    const hasList = !opts.devMode && hasListOrTraces(app);
    const effectiveConfigPath = opts.configPath || (configDir ? path.join(configDir, 'thoughtknot.json') : '');
    const effectiveVaultRoot =
      opts.vaultRoot ||
      (!hasList && configDir && !fs.existsSync(effectiveConfigPath) ? path.join(configDir, 'vault') : '');
    const scope = resolveMcpScope({
      isPlugin: opts.isPlugin,
      ...(effectiveVaultRoot ? { vaultRoot: effectiveVaultRoot } : {}),
      devMode: opts.devMode,
    });
    const handler =
      deps.handler ??
      createPluginHandler({
        app,
        scope,
        ...(effectiveVaultRoot ? { vaultRoot: effectiveVaultRoot } : {}),
        ...(effectiveConfigPath ? { configPath: effectiveConfigPath } : {}),
        devMode: opts.devMode,
        omlx: omlxClient,
      });
    try {
      doorOut = await invokeDoorTool(handler, app, opts, toolName, toolArgs);
    } finally {
      if (!deps.handler) handler.close();
    }
  }
  const summaryAssist =
    opts.summarize && (doorOut.textOutput || doorOut.result)
      ? await runLocalOmlxAssist({
          omlxClient,
          model: opts.omlxModel,
          system: 'Summarize this Tier 2 ThoughtKnot output in 3 concise bullet points. Never invent facts.',
          prompt: JSON.stringify(doorOut.result ?? doorOut.textOutput).slice(0, MAX_DIFF_CHARS),
        })
      : null;
  let diffAssist = null;
  if (opts.reviewDiff) {
    const diff = (deps.readDiff ? deps.readDiff(opts.baseRef) : readGitDiff(opts.baseRef)).slice(0, MAX_DIFF_CHARS);
    diffAssist = diff
      ? await runLocalOmlxAssist({
          omlxClient,
          model: opts.omlxModel,
          system: 'Review this git diff briefly for bugs, size caps, and missing tests.',
          prompt: diff,
        })
      : { ok: false, offline: false, reason: 'No git diff to review.' };
  }
  return { opts, toolName: doorOut.invokedTool || toolName, ...doorOut, summaryAssist, diffAssist };
}

function printReport({ status, summary, next, json, quiet, payload }) {
  if (json) return void process.stdout.write(`${JSON.stringify(payload ?? { status, summary })}\n`);
  if (quiet) return;
  process.stdout.write(
    `\n=== SCRIPT REPORT ===\nStatus: ${status}\nSummary: ${summary}\nConsider next (for Sara): ${next}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const json = process.argv.includes('--json');
  const quiet = process.argv.includes('--quiet');
  try {
    const out = await executeTkCli(process.argv.slice(2));
    if (!json && !quiet) {
      if (out.textOutput) console.log(out.textOutput);
      if (out.summaryAssist) {
        console.log(
          `\n[oMLX summary${out.summaryAssist.ok ? '' : ' skipped'}]\n${out.summaryAssist.text || out.summaryAssist.reason}`,
        );
      }
      if (out.diffAssist) {
        console.log(
          `\n[oMLX diff review${out.diffAssist.ok ? '' : ' skipped'}]\n${out.diffAssist.text || out.diffAssist.reason}`,
        );
      }
    }
    printReport({
      status: 'OK (exit 0)',
      summary: `${out.toolName || 'review-diff'} completed cleanly (Tier 2 research).`,
      next: 'Review any proposed changes in ThoughtKnot before confirming official.',
      json,
      quiet,
      payload: {
        status: 'OK',
        tool: out.toolName,
        ...(out.opts.spaceCode ? { in: out.opts.spaceCode } : {}),
        data: out.result,
        ...(out.summaryAssist ? { summary: out.summaryAssist } : {}),
        ...(out.diffAssist ? { diffReview: out.diffAssist } : {}),
      },
    });
  } catch (err) {
    const code = err instanceof Refusal ? err.code : 'error';
    printReport({
      status: 'FAIL (exit 1)',
      summary: `tk-cli refused/failed (${code}): ${err?.message || 'unknown error'}`,
      next: 'Verify Tier 2 command flags, workspace --in code, and local oMLX loopback settings.',
      json,
      quiet,
      payload: { status: 'FAIL', code, error: err?.message || 'unknown error' },
    });
    process.exitCode = 1;
  }
}
