// Host-only adapter binding ThoughtKnot's unified tabbed, searchable Settings dialog (/, /app, and MCP App).
// Delegates rendering, ARIA tab navigation, cross-tab search, and /api/host/settings saves to settings-dialog.js.

export function bindSettingsScreen({ dialog, btnOpen, api, setStatus }) {
  if (!dialog || !btnOpen) return null;
  const mod = window.__TK_SETTINGS_DIALOG__;
  if (!mod || typeof mod.createSettingsDialog !== 'function') {
    throw new Error('ThoughtKnot settings-dialog.js module failed to load.');
  }
  return mod.createSettingsDialog({
    dialog,
    openTrigger: btnOpen,
    titleText: 'ThoughtKnot Settings',
    hostApi: api,
    setStatus,
  });
}
