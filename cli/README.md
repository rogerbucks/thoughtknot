# ThoughtKnot Headless CLI (`cli/`)

Zero-dependency Node.js (`>=24`, built-in `node:sqlite` FTS5) tools for headless open-file intake, schema validation, Vision OCR, and cited recall. Designed to operate over bind-mounted vaults **outside** this public repository.

## Modules

| File | Purpose |
| :--- | :--- |
| `schema-validate.mjs` | Validates entity JSON against the 3-layer `backbone.v1` contract (`control`, `classification`, `properties`), safe relative paths, spans, and zone-to-tier matching. |
| `omlx-ocr.mjs` | Env-configured OpenAI-compatible Vision OCR HTTP adapter with a hard local-only egress guard (loopback or Tailscale) for `tier1_private`. |
| `intake.mjs` | Deterministic inbox processor/watcher (`--once` / `--watch`) with SHA-256 dedupe, fail-closed `inbox/_quarantine/`, companion OCR text files, `region_box` / `text_block_range` spans, and non-destructive `proposals/*.proposals.json` sidecars. |
| `index.mjs` | Rebuildable per-zone SQLite FTS5 index (`<root>/.cache/index.sqlite`) and read-only `--query --json` recall API. |

## Environment Variables (oMLX)

| Variable | Default | Notes |
| :--- | :--- | :--- |
| `OMLX_BASE_URL` | `http://127.0.0.1:8000/v1` | Must be loopback or Tailscale (`100.64.0.0/10` / `*.ts.net`) for `tier1_private`. |
| `OMLX_VISION_MODEL` | *(required for `--ocr-mode omlx`)* | Multimodal model name loaded in native oMLX. |
| `OMLX_ROUTER_MODEL` | *(optional)* | Fast router model name for future classification proposals. |
| `OMLX_API_KEY` | *(optional)* | Sent as bearer token if set. |

## Usage

```sh
# Process dropped files in a Tier 2 vault zone
node cli/intake.mjs --root /path/to/vault/research --once --ocr-mode omlx --json

# Rebuild the per-zone FTS5 index
node cli/index.mjs --root /path/to/vault/research --rebuild --json

# Query with citations (for Pre-Flight Recall or ThoughtKnot bridge integration)
node cli/index.mjs --root /path/to/vault/research --query "architecture" --goal goal-05 --json
```

## JSON Query Contract

`cli/index.mjs --query "<text>" --json` outputs:

```json
{
  "query": "architecture",
  "root": "/path/to/vault/research",
  "privacy_tier": "tier2_research",
  "count": 1,
  "results": [
    {
      "entity_id": "board-sketch-a1b2c3d4",
      "kind": "drawing",
      "title": "board sketch",
      "privacy_tier": "tier2_research",
      "status": "seed",
      "goal_ids": ["goal-05"],
      "topics": ["systems"],
      "entity_file": "entities/board-sketch-a1b2c3d4.json",
      "citation": {
        "file": "media/board-sketch-a1b2c3d4.png",
        "span_id": "region-1",
        "start_line": null,
        "end_line": null,
        "box": { "x": 0.05, "y": 0.05, "w": 0.9, "h": 0.25, "unit": "norm" }
      },
      "snippet": "...",
      "rank": -1.23
    }
  ]
}
```

## Privacy & Mobile Capture Notes

- Always run separate `--root` invocations per zone (`research/` vs. `private/`). Derived indexes stay isolated in `<root>/.cache/index.sqlite`.
- Invalid entities or zone/tier mismatches fail closed into `<root>/inbox/_quarantine/` with a `*.quarantine.json` report and are never indexed.
- Mobile capture (iOS/macOS): use ThoughtKnot PWA or an Apple Shortcut Share Sheet targeting a private Tailscale intake endpoint (or AirDrop into `inbox/`).
- Audio files (`.m4a`, `.wav`, `.mp3`, `.ogg`, `.opus`) are ingested cleanly as `kind: "media"` with `properties.intake.stt_status = "pending"` (transcription deferred to Phase 2).
