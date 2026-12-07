// The settings the mod hands the editor server in its environment (spec §26, cc_settings_shared).
// - The gate's, as the launcher makes them (`settingsForServer`). Those are classifications and the level for
//   unlabelled notes. Also each model's name and ceiling or matrix row, never its address or key.
// - Now also the ones the page shows with: how it indents, draws and folds, and what the viewer's aids are.
// The server reads them back with the core's `settingsFrom`, so a missing one is its default. It answers them to the
// page read only.
import { allowedFrom } from '@thoughtknot/core';
import type { PlaceLimits } from '@thoughtknot/core';
import type { GateSettings, Settings } from '@thoughtknot/core';

/**
 * What the mod reads from its settings file: the gate's, and any of the editor's own that were saved. `outside` is the
 * plug-ins turned on on this device (device-settings.ts), as saved: the server checks each one again.
 */
export type LaunchSettings = GateSettings &
  Partial<Omit<Settings, keyof GateSettings>> & {
    outside?: unknown;
    places?: unknown;
  };

/** The settings the page shows with, beside the gate's. */
const SHOWN = [
  'strictness',
  'allowed',
  'indent',
  'direction',
  'focusDepth',
  'labelsByZoom',
  'foldHubs',
  'foldGroups',
  'mergeLinks',
  'kindLanes',
  'noteCallouts',
  'miniMap',
  'detailsOpen',
  'drawingHeight',
  'easierReading',
  // who decides on the card: the name written into each Decision (proposals-judgement.ts)
  'decider',
  // the plug-ins turned on on this device, each with its SHA-256: the vault never sets these (gate_settings_per_device)
  'outside',
  // the places this device allows, a folder or a web address (allowed_places_setting)
  'places',
] as const;

/** The settings as the server is given them, in its environment: no key, only what its gate reads. */
export function settingsForServer(settings: GateSettings): string {
  return JSON.stringify({
    classifications: settings.classifications,
    aiUnlabelled: settings.aiUnlabelled,
    ...(settings.aiRepoUnlabelled ? { aiRepoUnlabelled: settings.aiRepoUnlabelled } : {}),
    // each model's row and switches go too, so the server holds Claude to the same row as the mod
    aiModels: settings.aiModels.map((m) => ({
      name: m.name,
      ceiling: m.ceiling,
      ...(m.matrixRow ? { matrixRow: m.matrixRow, matrixOn: m.matrixOn ?? [] } : {}),
    })),
    aiClassMap: settings.aiClassMap ?? {},
    // the rows the mod read from the matrix note; none given are none, and a row picked then clears nothing
    matrix: settings.matrix ?? [],
    ...(settings.matrixProblem ? { matrixProblem: settings.matrixProblem } : {}),
  });
}

/** The JSON for `THOUGHTKNOT_EDITOR_SETTINGS`: the gate's own JSON (`gateJson`) with the page's settings beside it. */
export function settingsEnvironment(settings: LaunchSettings, gateJson: string, limits?: PlaceLimits): string {
  // the places go only as a well-formed list, read as strictly as the device reads it (allowed_places_setting)
  const shown = Object.fromEntries(
    SHOWN.filter((k) => settings[k] !== undefined).map((k) => [
      k,
      k === 'places' ? allowedFrom(settings[k], limits) : settings[k],
    ]),
  );
  return JSON.stringify({ ...shown, ...(JSON.parse(gateJson) as Record<string, unknown>) });
}
