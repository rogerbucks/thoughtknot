// The names the core's entry exports for the view preset a vault chooses (editor spec ES§69, view_presets_scoped). Kept
// apart from index-late.ts so each file stays short.
export {
  VAULT_PRESET_PLACE,
  presetIn,
  presetInUse,
  vaultPresetFile,
  vaultPresetId,
  type PresetScope,
} from './vault-preset.ts';
export { vaultChoice } from './own-vault-preset.ts';
export { PresetPanel, type PanelOwner, type PanelRow } from './preset-panel.ts';
export { ROUTINE_KEYS, routinesLost, routinesLostSaid, type RoutineKey } from './settings-kept.ts';
export {
  CHAIN_LINKS,
  firstOnly,
  linkName,
  mixPresets,
  type ChainLink,
  type MixChoice,
  type MixSide,
} from './preset-mix.ts';
// Arbux type (ES§44, arbux_type): the fonts' names, the switch the settings turn, and the optical size for a zoom.
export {
  ARBUX_MONO,
  ARBUX_SANS,
  OPSZ_MAX,
  OPSZ_MIN,
  UNREADABLE_PX,
  arbuxOn,
  opticalSize,
  useArbux,
  zoomedType,
} from './arbux-type.ts';
