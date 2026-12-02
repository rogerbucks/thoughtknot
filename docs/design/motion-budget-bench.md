---
status: a tool and its method; the figures it made are in semantic-layers-motion.md
date: 2 Dec 2026
---

# The motion budget bench

`scripts/motion-budget.mjs` times the frames of one move for each painter, at growing sizes, in a headless Chrome. It
gives the median and the 95th percentile of each time, and the size at which a painter first misses the budget. It is
the measurement that decision 14 of [semantic-layers-motion.md](semantic-layers-motion.md) asks for (ES§77,
`motion_budget`). It changes no painter and sets no rule.

## Run it

- `npm run bench:motion` runs every painter at its sizes and prints a table. It needs Chrome, found on the path or in
  its usual place. `--chrome PATH` names one.
- `npm run bench:motion -- --only svg,gpu --sizes 100,1000` runs fewer painters or sizes. `--json` prints records.
- `--gpu real` paints on the device's graphics chip, the default. `--gpu software` paints in software, as the test
  suite does. The two give very different figures for the graphics painters.
- Run it with no test suite or build going. A busy machine slows every frame, and the report prints the load.
- It takes a few minutes. Its own test, `test/motion-budget-bench.test.js`, needs no browser and runs in the suite.

## The budget

The design takes 16 ms for a frame and 10 ms to make it from web.dev's RAIL. The bench adds a third test, as a frame can
miss its slot while its script is quick. A painter misses at a size when any of these holds:

- **Make.** The 95th percentile of make is over 10 ms.
- **Work.** The 95th percentile of work is over 16 ms.
- **Dropped.** More than 5% of the frames were dropped.

## The three times of a frame

- **Make.** The script that makes the frame. For the SVG moves it includes the style and layout the browser is forced
  to do. That is what the page spends before it can paint.
- **Work.** Make, plus the wait for the graphics chip to finish, for the painters that draw on it. For the others it is
  make.
- **Gap.** The time from this frame's start to the next frame's, on the browser's clock. It includes the browser's own
  paint. A frame is dropped when its gap passes 1.5 refresh intervals. The interval is measured on an idle page.

Each move is played for 90 frames after 10 that are not counted. A percentile is the nearest rank.

## The moves

| Painter | The move | Sizes counted in |
|---|---|---|
| `svg` | The layout glide: boxes ease to new spots, links fade in. Written as `layout-glide-svg.ts` does it each frame. | things |
| `focus` | `DrawingMarks.all` marks a different third as kept each frame, with the real `styles.css`. | things |
| `untangle` | `untangledMarks` fades marks to a changing set, then `paintCanvas` paints them. | items |
| `gl` | The WebGL 2 painter, boxes and links, the camera panning. | boxes |
| `gpu` | The WebGPU painter, the same pan. | boxes |
| `canvas` | The 2D canvas painter, the same pan. It is the fallback, so it is counted too. | boxes |
| `3d-gl`, `3d-gpu`, `3d-canvas` | The 3D painters, the camera turning round a city of blocks. | groups |

A group in the 3D city holds 50 to 500 things, drawn as one block. The 3D moves time the camera turning only, as the
view sends its blocks to the graphics chip once.

## What it does not measure

- **A phone.** The bench runs on the machine it is on. A phone is measured by running the same page in the phone's own
  browser, which this script does not do.
- **Text.** The graphics painters paint shapes only. The 2D canvas paints the words over them, and is not in the move.
- **The editor's own work.** A move in a real card also lays out, reads the graph and announces the change.
- **Culling.** The 2D painters are given every mark each frame. The real overview gives them only what is on screen.
- **Real drawings.** The drawings are made by the page, in a grid. Real ones differ in how marks overlap.
- **Other displays.** The refresh interval is the browser's. A 120 Hz display has a tighter frame.

## Figures from a Mac, 2 Dec 2026

The second of two runs, which agreed on every verdict. Apple M1 Pro, Chrome 158, its own graphics chip, 60 Hz. Load average 7 at the start. Times are milliseconds. `Dropped` is the share of frames dropped. The design reads them in [semantic-layers-motion.md](semantic-layers-motion.md).

| Painter | Size | Make p50 | Make p95 | Work p50 | Work p95 | Dropped | Budget |
|---|---|---|---|---|---|---|---|
| svg | 100 things | 2.1 | 3.2 | 2.1 | 3.2 | 0% | holds |
| svg | 250 things | 2.5 | 4.8 | 2.5 | 4.8 | 0% | holds |
| svg | 500 things | 8 | 14.3 | 8 | 14.3 | 22% | misses |
| svg | 1,000 things | 17.1 | 28.5 | 17.1 | 28.5 | 54% | misses |
| svg | 1,500 things | 16.1 | 39.1 | 16.1 | 39.1 | 56% | misses |
| svg | 3,000 things | 27.7 | 74.8 | 27.7 | 74.8 | 69% | misses |
| svg | 5,000 things | 61.4 | 127.5 | 61.4 | 127.5 | 100% | misses |
| focus | 100 things | 2.2 | 2.6 | 2.2 | 2.6 | 0% | holds |
| focus | 250 things | 5.6 | 6.7 | 5.6 | 6.7 | 0% | holds |
| focus | 500 things | 9.9 | 12.2 | 9.9 | 12.2 | 1% | misses |
| focus | 1,000 things | 20.5 | 27.3 | 20.5 | 27.3 | 77% | misses |
| focus | 2,000 things | 40.8 | 47.6 | 40.8 | 47.6 | 100% | misses |
| focus | 5,000 things | 102.3 | 124.5 | 102.3 | 124.5 | 100% | misses |
| untangle | 500 items | 0.8 | 1 | 0.8 | 1 | 1% | holds |
| untangle | 2,000 items | 3 | 3.2 | 3 | 3.2 | 0% | holds |
| untangle | 5,000 items | 7.4 | 8 | 7.4 | 8 | 0% | holds |
| untangle | 20,000 items | 30.5 | 33 | 30.5 | 33 | 100% | misses |
| untangle | 50,000 items | 102.6 | 119.6 | 102.6 | 119.6 | 100% | misses |
| gl | 1,000 boxes | 1 | 2.9 | 1 | 2.9 | 0% | holds |
| gl | 10,000 boxes | 3.1 | 3.2 | 3.1 | 3.3 | 0% | holds |
| gl | 50,000 boxes | 14.4 | 15 | 14.4 | 15.1 | 1% | misses |
| gl | 100,000 boxes | 29.6 | 36.8 | 29.6 | 36.8 | 81% | misses |
| gl | 200,000 boxes | 62.2 | 74.7 | 62.2 | 74.8 | 100% | misses |
| gpu | 1,000 boxes | 0.5 | 2.5 | 1.9 | 5.9 | 0% | holds |
| gpu | 10,000 boxes | 3.6 | 4.3 | 5.6 | 6.6 | 0% | holds |
| gpu | 50,000 boxes | 16.8 | 17.4 | 19.8 | 20.5 | 100% | misses |
| gpu | 100,000 boxes | 33.6 | 35.1 | 37.2 | 38.8 | 100% | misses |
| gpu | 200,000 boxes | 72.3 | 116 | 78.5 | 122 | 100% | misses |
| canvas | 500 boxes | 0.3 | 1.4 | 0.3 | 1.4 | 0% | holds |
| canvas | 1,000 boxes | 1.3 | 2.2 | 1.3 | 2.2 | 0% | holds |
| canvas | 5,000 boxes | 1.8 | 2.4 | 1.8 | 2.4 | 0% | holds |
| canvas | 10,000 boxes | 3.3 | 3.6 | 3.3 | 3.6 | 0% | holds |
| canvas | 50,000 boxes | 15.7 | 16.1 | 15.7 | 16.1 | 0% | misses |
| 3d-gl | 10 groups | 0.1 | 0.3 | 0.1 | 0.3 | 0% | holds |
| 3d-gl | 50 groups | 0.1 | 0.2 | 0.1 | 0.2 | 0% | holds |
| 3d-gl | 200 groups | 0.1 | 0.2 | 0.1 | 0.2 | 0% | holds |
| 3d-gl | 1,000 groups | 0.1 | 0.3 | 0.1 | 0.4 | 0% | holds |
| 3d-gl | 5,000 groups | 0.1 | 0.3 | 0.1 | 0.3 | 0% | holds |
| 3d-gl | 10,000 groups | 0.1 | 0.3 | 0.1 | 0.3 | 0% | holds |
| 3d-gpu | 10 groups | 0.2 | 0.4 | 3.2 | 4.7 | 0% | holds |
| 3d-gpu | 50 groups | 0.1 | 0.3 | 1.5 | 4.5 | 0% | holds |
| 3d-gpu | 200 groups | 0.2 | 0.4 | 2.8 | 5 | 0% | holds |
| 3d-gpu | 1,000 groups | 0.2 | 0.5 | 3.5 | 4.8 | 0% | holds |
| 3d-gpu | 5,000 groups | 0.1 | 0.3 | 2.8 | 5 | 0% | holds |
| 3d-gpu | 10,000 groups | 0.2 | 0.3 | 4.1 | 5.6 | 0% | holds |
| 3d-canvas | 10 groups | 0.3 | 0.6 | 0.3 | 0.6 | 0% | holds |
| 3d-canvas | 50 groups | 0.7 | 1.7 | 0.8 | 1.7 | 0% | holds |
| 3d-canvas | 200 groups | 2.2 | 4.4 | 2.2 | 4.4 | 0% | holds |
| 3d-canvas | 1,000 groups | 3.2 | 3.5 | 3.2 | 3.5 | 0% | holds |
| 3d-canvas | 5,000 groups | 16.8 | 17.4 | 16.8 | 17.4 | 33% | misses |
| 3d-canvas | 10,000 groups | 39.9 | 63.1 | 39.9 | 63.1 | 100% | misses |
