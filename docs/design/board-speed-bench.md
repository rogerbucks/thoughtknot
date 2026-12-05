---
status: a tool and its figures from a Mac; the phone is not yet measured
date: 5 Dec 2026
---

# The board speed benchmark

`scripts/benchmarks/board-speed.mjs` times how fast a board of 5,000 items opens, and how fast it pans and zooms. It
checks the requirement `board_speed` (ES§45): open within a second, and 60 frames a second, on a recent phone. It
changes no board code and sets no rule.

## Run it

- `npm run bench:board` runs the 5,000-item board and prints the times. It exits 1 when a budget is missed.
- `-- --items 1000 --frames 120` runs another size. `-- --json` prints a record.
- Run it with no test suite or build going. A busy machine slows every frame, and the report prints the load.
- Its own test, `test/board-speed-bench.test.js`, runs 400 items and 12 frames in the suite. It checks the sums, and
  that a frame draws only what is in view.

## What it times

- **Open.** Reading the board's text, finding its frame, and drawing the first view with `boardSvg`.
- **A frame.** The core's own `Zoom` zooms by 3% about the middle and pans a few pixels. Then `boardSvg` draws the box
  now in view. It is played for 180 frames after 20 that are not counted. The first half zooms in, the second zooms out.
- **The whole board.** One read and one draw of every item. The board view does this as it opens today
  (`board-view.ts`, `draw`), so it is the figure a person waits for now.

The script makes the board on a grid of 220 by 160 units. Stickies, cards, text and shapes take turns, and there is
a connector for about every item. The phone's viewport is taken as 390 by 640 pixels.

## The budget

- **Open.** At most 1,000 ms.
- **A frame.** The 95th percentile of the frame is at most a 60th of a second, 16.7 ms.

## What it does not measure

- **A phone.** It runs on the machine it is on. A phone needs the same board run in the phone's own browser. So the
  test `test_board_speed` is `partial`, not `done`.
- **The browser.** The parse, style, layout and paint of the picture are not timed. They come on top of these times.
- **A pan by the board view.** The view pans by moving the picture with CSS and draws no frame at all. This times the
  harder case, a redraw for each frame, which only drawing what is in view makes possible.
- **Text and images.** The items are plain text. Real boards also hold pictures, ink and nested boards.

## Figures from a Mac, 5 Dec 2026

Apple M1 Pro, 10 cores, Node 26.13.1. The machine was busy with other work: the load average was 177 to 193 at the start
of each run, on 10 cores. So the 95th percentile is not trustworthy here. Even a board of 500 items showed a 95th
percentile of 27 ms with a median of 0.6 ms. The median is the better read. Times are milliseconds.

| Run | Open, first view | Open, whole board | Frame median | Frame 95th percentile | Frame most |
|---|---|---|---|---|---|
| 1 | 618 | 1,473 | 5.8 | 109.8 | 185.5 |
| 2 | 652 | 1,399 | 7.2 | 79.0 | 183.6 |
| 3 | 663 | 1,236 | 6.8 | 110.6 | 202.4 |

Another run showed how the cost grows with size. The frame median was 0.6 ms at 500 items and 0.9 at 1,000. It was
2.2 at 2,500 and 10.2 at 5,000. A frame draws 2 to 8 items on a phone's screen at the zoom played.

## What the figures say

- **Open holds, drawing only the view.** 618 to 663 ms is within a second on a busy Mac. A phone is slower, so this is no
  proof for it.
- **Open misses, drawing the whole board.** 1.2 to 1.5 seconds. The board view draws the whole board today, so the
  requirement's "only what is on screen is drawn" is not yet true of it.
- **A frame costs more as the board grows.** The median is under 1 ms at 500 items and about 7 to 10 ms at 5,000. Each
  frame measures every item's box, though it draws only a few. That is the cost to cut first, with a box index.
- **The frame budget is not shown to hold.** The median is inside it. The 95th percentile missed in every run, and the
  busy machine is the likelier cause. A run on a quiet Mac, and one on a phone, are still to do.
