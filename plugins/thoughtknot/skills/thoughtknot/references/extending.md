# Extending ThoughtKnot

## Add a new data type

1. Add one entry to `BUILTIN_TYPES` in `packages/thoughtknot/src/type-registry-defs.mjs` using `mkType(id, label, icon, group, opts, fields)` and field helpers (`txt`, `area`, `num`, `dt`, `sel`, `bool`, `tags`).
2. `packages/thoughtknot/src/type-registry.mjs` derives allowlists, trust gating (default-on for user-facing stores), search text extraction, queryable keys, and UI metadata from that single definition.
3. Add or update unit tests covering validation and CRUD behavior for the new type.

## Add a new top-level view (all touchpoints)

Adding a view is not a 1-file change — update all of these together:

1. **Registry:** Add an entry to `BUILTIN_VIEWS` in `packages/thoughtknot/src/view-registry.mjs` (`id`, `buttonId`, `label`, `icon`, `researchScoped`, `publishable`, `supportsNotes`, `stores`, `group`).
2. **Renderer module:** Add `packages/thoughtknot/web/mm-<view>.js` (DOM-safe, zero `innerHTML`, scoped to `--tk-*` tokens and `@container mm-shell`).
3. **HTML bundler slots:** Register the script slot in `SCRIPT_SLOTS` inside `packages/thoughtknot/src/mcp-html.mjs` (and add any new standalone stylesheet to `STATIC_CSS_FILES`).
4. **Unified shell markup:** Add the nav tab button (`id` matching `buttonId`) and `{{MM_<VIEW>_JS}}` script tag inside `packages/thoughtknot/web/mcp-shell.html`, keeping `{{BRIDGE_JS}}` immediately before `{{APP_JS}}` so host bridge hooks exist before app init.
5. **App controller wiring:** Update `packages/thoughtknot/web/mcp-app.js` for state initialization, snapshot hydration, and `state.lens === '<view>'` render dispatch.
6. **Shared CSS/JS modules (when reusing Stage 2–4 components):** Register any new stylesheet in `STAGE2_CSS_FILES` inside `packages/thoughtknot/src/mcp-stage2-bundle.mjs`; new ES modules need no line there because the bundler follows imports (alongside shared styles such as `mission-theme.css`, `mm-chrome.css`, or `publisher.css`).
7. **Antigravity parity & tests:** Always update the Antigravity MCP App (`web/mcp-shell.html`, `web/mcp-app.js`, `src/mcp-html.mjs`) in the same PR — never update `web/index.html` alone. Add/update unit tests and smoke checks covering the new tab and `buildMcpAppHtml`.

## Keep docs in sync

Update `packages/thoughtknot/README.md`, `packages/thoughtknot/GUIDE.md`, `docs/agents/HANDBOOK.md`, and the `thoughtknot` skill files whenever MCP tool names, collection rules, watcher policies, or CLI flags change.
