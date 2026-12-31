---
title: 'Ink that grows, shrinks, moves and changes: design rules'
status: design (not built)
issue: '#3402'
scope: how a drawing is animated on a note's timeline, and how it is presented
---

# Ink that grows, shrinks, moves and changes

One drawing can appear, disappear, change and move in parts, at the times the user picks. This page holds every rule
needed to build it as mocked up. It is built under #3402, on the timeline in #3345. Tidying (#3400) and painting (#3401) are separate.

**The rule above all others: an effect never changes the drawing.** Every stroke keeps its id, order, direction and
points. Take the effects off and the drawing is exactly as it was. The only edits that change ink are drawing, posing a
frame, and deleting.

## Decisions

"Roger" means he asked for it or ruled on it. "Proposed" means Claude chose it in the mock-up and he has not ruled on it.

| Decision                                                                                                | From     |
| ------------------------------------------------------------------------------------------------------- | -------- |
| A stroke, several strokes or a named part can appear and go at chosen times                             | Roger    |
| Draw on and Rub out can overlap, and work at different ends of the same stroke                          | Roger    |
| Faded travels along the stroke like Rub out, end first. It is not an all-over fade                      | Roger    |
| Restyle, Move, Morph and the timing options are included as well as Draw on and Rub out                 | Roger    |
| No **More** button. All settings for the pressed bar are in one place                                   | Roger    |
| That place is a side panel on a desktop, and under the bar's own row on a phone, where it scrolls       | Proposed |
| Presenting plays by itself or on each press, and either can loop                                        | Roger    |
| Those settings can be set before starting and changed while presenting                                  | Roger    |
| A quick **Restart** button goes back to the beginning                                                   | Roger    |
| Changes made while presenting last for that showing only                                                | Proposed |
| Several effects on the same strokes can be one bar                                                      | Roger    |
| An element can have frames, such as a running man                                                       | Roger    |
| Frames work as a flip-book: add a frame, change the pose, see the poses before and after faintly        | Proposed |
| Frames can be filled in between (**Smooth**), off by default                                            | Proposed |
| The mock-up of all of this, with combined bars and frames, on 31 December 2026 | Roger |
| Joints: bend points on a line and pins between lines, so a dragged hand bends the arm (being mocked up) | Proposed |

## Words used

| Word   | Meaning                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------- |
| Stroke | One line of ink, from pen down to pen up. Its **start** is where the pen went down                |
| Part   | A named list of strokes, such as "the arrow". A part made by adding an effect names itself        |
| Effect | One change to one part, with a start time and a length                                            |
| Bar    | What the timeline shows: one effect, or several effects on the same part joined together          |
| Frame  | One pose of a part. Only one frame of a part shows at a time                                      |
| Run    | One pass through an effect. Repeats and "there and back" add runs                                 |

## The six effects

| Effect   | What it does                                     | Own settings                                                                                                                   |
| -------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Draw on  | The strokes appear                               | Edge (Sharp, Faded, Even), how much (10% to 100%)                                                                              |
| Rub out  | The strokes go                                   | The same                                                                                                                       |
| Restyle  | Colour, thickness and strength change            | Colour or "its own colour", thickness (0.5× to 5×), strength (10% to 100%), Edge                                               |
| Move     | The part slides, changes size or turns           | Slide, size (10% to 400%), turn, straight or along a drawn path, face the path                                                 |
| Morph    | The part turns into another shape                | Circle, square, star, heart, tick, or another part of the drawing. For another part: goes there, or stays here                 |
| Flip     | Plays the part's frames                          | Poses a second (1 to 24), Smooth. Only for a part with frames, which can't also Morph                                          |

### Settings every effect has

| Setting        | Choices                                                                               | Starts as                                            |
| -------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Starts         | At a time, With another effect, After another effect                                  | At the playhead                                      |
| Takes          | Length of one run, 0.1 s or more                                                      | Draw on and Rub out: 0.5 s + 0.25 s a stroke, 0.8 to 2.5 s. Restyle, Move: 1.2 s. Morph: 1.4 s |
| Repeat         | 1 to 20 runs                                                                          | 1                                                    |
| There and back | Off or on. Not for Flip                                                               | Off                                                  |
| Pace           | Steady, Smooth. Also Springy for Move and Morph                                       | Steady for Draw on, Rub out and Flip. Smooth for the rest |
| Order          | As drawn, Last first, All at once, My order (press the strokes in turn)               | Draw on: As drawn. Rub out: Last first. The rest: All at once |
| Start from     | Start, Middle or End of each stroke. For Draw on, Rub out and Restyle                 | Rub out: End. The rest: Start                        |
| Pause between  | 0 to 1 s between strokes                                                              | 0                                                    |

Restyle starts with Edge set to Even. With another effect, and After it, follow that effect when it moves. An effect can
never follow itself through a chain. If the followed effect is taken off, the follower stays at its current time.
Dragging a follower to a new time stops it following.

### Ready-made effects

Each is built from the six and can be opened and changed. The first two, Pop in and Fly away come as one combined bar.

| Name             | Built from                                                                            |
| ---------------- | ------------------------------------------------------------------------------------- |
| Show for a while | Draw on, wait 2 s, Rub out                                                            |
| Travel through   | Draw on, and Rub out from the start in drawn order, beginning 40% of the way through  |
| Pulse            | Move to 125% size in 0.4 s, there and back, 3 times                                   |
| Wiggle           | A 10° rock each way, 0.6 s, 3 times                                                   |
| Highlight        | Restyle to a bright colour at 2× thickness, there and back                            |
| Pop in           | A fast Draw on, all at once, with a Springy Move from nothing to full size in 0.9 s   |
| Fly away         | Move off and turn 20° in 1.4 s, with an Even Rub out over the last second             |

## How each effect is worked out

The same time always gives the same picture, whether it was played to, jumped to or stepped back to. Nothing depends on
the frame before.

### One building block for Draw on, Rub out and Restyle: a pass

A **pass** is an edge that travels along the ink and leaves it showing, gone or restyled behind it.

1. Cut each stroke into 60 equal lengths, called cells.
2. Put the cells in the order the edge reaches them: from the start, from the end, or out from the middle both ways.
3. Keep only the share set by "how much". In turn, that is a share of the part's total length, so half of a two-stroke
   part may be all of one stroke and some of the next. All at once, it is that share of each stroke.
4. Share the time between strokes by length, so the pen moves at one speed. Take out the pauses first. Pauses together
   never use more than 70% of the time.
5. Give each cell a start and a length. Edge sets the softness, as a share of the run: Sharp 0, Faded 0.45, Even 1. With
   Even, every cell changes together. With Faded, the travel takes the other 55%.
6. Leave out cells that already have the wanted value, so no time is spent on ink that is already there or already gone.

A cell's value at a time is worked out by going through the passes in start order: `value += (target - value) × progress`.

**Before its first effect,** a stroke is hidden if its first show or hide effect is Draw on, and showing if it is Rub out.
A stroke with neither is always showing.

**When two passes meet.** If a later pass reaches a cell before the earlier one does, the earlier one skips that cell for
good. So with Draw on running from the start and Rub out from the end, the edges meet and the ink then goes. This does not
apply to an effect with repeats or there and back.

### Move

- Slides and turns from several moves add up. Sizes multiply. All of them work around the middle of the part, measured on
  the drawing as it was drawn.
- A stroke in two moving parts gets both. The larger part's move is applied outside the smaller part's.
- Along a path, the distance moved is measured from the start of the path, so the part never jumps to it. "Face the path"
  turns by the change in the path's direction since its start.
- Wiggle's turn is `angle × sin(2π × run progress)`. It ends where it began.

### Morph

- Each source stroke is matched to a target stroke in order. With too few source strokes, they are split. With too many,
  they share a target, each taking a stretch of it.
- Both sides are sampled at 97 points. The target is tried forwards and backwards, and for closed shapes at different
  starting points. The match that moves the ink least wins, so shapes do not twist inside out.
- A ready shape is sized to the part and sits at its middle. When the target is another part, its own strokes are hidden,
  so it is not drawn twice, and its colours are used.
- Morphs in a row start from where the last one ended.

### Pace, repeats and there and back

- Whole length = one run × repeats, × 2 for there and back.
- Steady is `p`. Smooth is `p²(3 - 2p)`. Springy is `1 - e^(-6p) × cos(9p)`, set to exactly 1 at the end.
- At the end an effect holds its result. There and back, and Wiggle, end where they began.

### Flip

- The frame showing is `floor(progress × number of frames)`. Before the bar, it is the first frame. After it, the last.
- With Smooth on, each stroke moves towards the stroke in the same place in the next frame. A stroke with no partner jumps.
- Changing poses a second keeps the bar about the same length by changing the repeats.
- Draw on, Rub out, Restyle and Move apply to whichever frame is showing. Each frame shares the time out on its own.

### Reduced motion

Each run goes straight to its end result when it starts. Flip shows its last pose. Nothing travels, springs or loops on
screen.

### Worked examples for tests

Two straight strokes drawn left to right in one part. A is 100 long and B is 300 long. Each number is the share showing.

| Effects                                                                           | Expected                                                              |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Draw on, 0 to 4 s, as drawn                                                       | A, B at 0.5 s: 0.5, 0. At 1 s: 1, 0. At 2.5 s: 1, 0.5. At 4 s: 1, 1    |
| The same, set to 50%                                                              | At 4 s: 1, 0.33                                                       |
| The same at 100%, pause between 1 s                                               | A done at 0.75 s. B starts at 1.75 s and is done at 4 s               |
| Draw on 0 to 2 s and Rub out 1 to 3 s, all at once, both from the start           | At 1 s the first half shows. At 2 s the second half. At 3 s nothing   |
| Draw on 0 to 2 s from the start, Rub out 1 to 3 s from the end, all at once       | At 1.2 s: first 60%. At 1.5 s: first 75%. At 2 s: first 50%. At 3 s: 0 |
| Rub out 0 to 2 s, Faded, all at once, from the end                                | At 1 s: start 1, middle 0.49, end 0                                   |
| Move 100 right, 0 to 1 s, Steady, there and back, twice                           | At 0.5 s: 50. 1 s: 100. 2 s: 0. 3 s: 100. 4 s: 0                      |
| Wiggle of 10°, 0 to 1 s                                                           | At 0.25 s: 10°. 0.5 s: 0°. 0.75 s: -10°. 1 s: 0°                      |

## Several effects in one bar

- Only effects on the same part can share a bar.
- The bar runs from the first start to the last end. Each effect is a thin coloured band inside it, at its own time, and
  the label joins their names, such as "Flip + Move".
- Moving the bar moves everything in it. Stretching it stretches every start and length in proportion. Drags stop at the
  ends of the timeline.
- The row of effect buttons at the top of the settings shows what is in the bar. Pressing one that is in it shows its
  settings. Pressing one that is not adds it: Draw on over the first 40%, Rub out at the end, the others across the bar.
- **X waits** sets how long after the start of the bar an effect begins. At least one effect always begins at once.
- **Only X** takes the others out. **Split apart** gives each effect its own bar at the same time as before.
- A lone bar offers **Join with**: the bars on that part that it overlaps or that are within 0.3 s, or else the nearest.
- The bin takes out only the effect being shown.
- Joining and splitting never change how anything plays.
- If one effect in a bar follows another bar, the whole bar moves with it.

## Frames

- **Flip-book** on any picked strokes makes them frame 1, copies them to frame 2 and opens frame 2.
- **Add frame** puts a copy after the current frame, so only the change needs drawing. **Delete** removes a frame, never
  the last one. **Preview** plays them at 10 a second. **Before, after** shows the neighbours faintly.
- Dragging near an end of a stroke moves that end, and the other end stays put. Closed shapes move as a whole, as does any
  stroke with Shift held. The pen adds to the frame being shown.
- **Play them on the timeline** adds a Flip bar at 10 poses a second.
- Picking a stroke in a frame picks the whole part.
- While a frame is being edited, moves are ignored, so the pose is where it was drawn.
- A running man is a Flip and a Move in one bar.

## The timeline screen

| Place                | Desktop                                                                       | Phone                                                  |
| -------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ |
| Nothing picked       | Side panel: the three steps, All strokes                                      | One line of help above the rows, All strokes           |
| Strokes picked       | Side panel: the effects, ready-made effects, name, pick more, flip-book       | The same above the rows. Ready-made opens as a menu    |
| A bar pressed        | Side panel: everything about that bar                                         | Only that bar's row shows, with its settings beneath, scrolling, and **Done** |

- One row for each part. A grey shape behind the bars shows how much of the part is showing. Bars that overlap stack.
- Each effect has its own colour and icon. Labels always go with colour.
- A first press on a stroke picks its part. A second picks the single stroke. A drag around strokes picks those with more
  than 60% of their length inside.
- **Hidden strokes** shows hidden ink faintly, so that it can be picked. It never shows while playing or presenting.
- A new or changed effect plays once straight away. The playhead then rests where its result shows. For Rub out that is
  just before it starts, so the ink is still there.
- A Move shows a box on the page: drag it to slide, its corner to size, its top to turn. Turns snap to 5° unless Shift is
  held.
- With a bar focused, arrow keys move it 0.1 s, and Shift with arrow keys stretches it. Delete takes it off. Space plays.
  Escape closes one thing at a time. Undo and redo cover every edit.

## Presenting

| Setting          | Choices                                     | Starts as     |
| ---------------- | ------------------------------------------- | ------------- |
| Plays            | On each press, By itself                    | On each press |
| Each press shows | Stroke, Effect, All. Only for On each press | Effect        |
| At the end       | Stop, Loop                                  | Stop          |
| Speed            | 0.5×, 1×, 2×                                | 1×            |

- They are set from the arrow beside **Present** and saved with the drawing. Setting them can be undone.
- The same settings are on the presenting screen, and changes there last for that showing. Changing how it plays keeps the
  place reached.
- The presenting bar holds Restart, then Play or Pause (or Back, "2 of 9" and Next), Loop, Settings and Exit. On a phone
  these are icons, and all of them fit across 390 px.
- **Restart** goes to the beginning at any time. If it plays by itself, it starts playing again.
- On each press, a press plays up to the next stop. A press during play finishes that step at once. Effects on one part
  that overlap share a stop, so a combined bar is one press. At the end with Loop on, Next becomes **Again**.
- By itself, playing ends 0.6 s after the last effect. With Loop on, it waits 1 s and starts again.
- Pressing the drawing means Next, or Pause and Play. Keys: arrows and Space for next, back, play and pause, R or Home for
  Restart, L for Loop, Escape to leave.

## Storing it

Proposed, and to be reviewed before it is built. No new table or column. The storage rules in #3337, section 15, apply.

| What                                              | Where                                                                             |
| ------------------------------------------------- | --------------------------------------------------------------------------------- |
| An effect                                         | One `timeline_cues` row. `at_ms` is its start and `duration_ms` is one run        |
| What it does, its part, its settings and its bar  | One new allowed key, `ink`, in that row's `props_json`, with a version number     |
| What it follows                                   | The other cue's id and "with" or "after", inside `ink`. `at_ms` holds the result  |
| Parts, their order of strokes, frames             | Lists of stroke ids in the note's saved `view_overrides` row (`deltas_json`)      |
| How it presents                                   | The same `view_overrides` row                                                     |
| Strokes in later frames                           | Ordinary `ink_strokes` rows                                                       |

This replaces the earlier plan in #3345 of one row per stroke with `stroke_progress`. One row per effect is needed because
an effect shares its time between strokes, so adding a stroke to a part must not mean rewriting many rows.

### What the code does today

Checked on `main` at `375e767`, 31 December 2026.

- `web/timeline-engine.js` keeps one `stroke_progress` number for each stroke, and a later cue replaces an earlier one. It
  can't hold two edges on one stroke. Nothing on screen draws `stroke_progress` yet.
- `normalizeCuePropsJson` in `src/core-repo-timelines.mjs` refuses any property outside a list of eight, so `ink` must be
  added there and checked field by field.
- `easing` accepts only five names. Pace therefore belongs inside `ink`.
- `target_node_id` is required, and a cue is left out while its target is deleted. When a part covers several ink items,
  the target is the note.

### Settle before building

1. **Later frames in an older app.** An app version that knows nothing of frames would draw every pose on top of the
   others. Mark the vault with the oldest version that can open it. Thumbnails, exports, search previews and any other
   place that draws ink must show frame 1 only.
2. **Older ink.** Each stroke drawn on a note today is an ink item of its own. Older strokes can be picked together as a
   part. Sketches in a quick note need ids for their strokes first (#3345).
3. **A stroke that is deleted or changed.** Take it out of its parts and frames. The effects stay while the part has any
   strokes, and undo brings it all back.
4. **Tidying a drawing (#3400)** must keep stroke ids, order and direction. **Painting (#3401)** must store front-to-back
   order apart from drawing order. Fill, background and layer changes would then be further effects.

## Speed

- A timeline with 17 effects on 32 strokes stayed under 20 ms a frame in the mock-up.
- Work out the plan once when something is edited, not on every frame. A frame only looks up values.
- Use plain dashes for sharp edges, and masks only for soft ones.

## Build order

Each part needs step 1 of #3345, the timeline itself. Each lands in the Antigravity app and the browser app together.

1. The engine: passes, timing, parts and storage, with the worked examples as tests. Draw on, Rub out and Restyle.
2. The editing screen: rows, bars, settings panel, picking, undo.
3. Presenting: both ways of playing, looping, live settings and Restart.
4. Move, Morph and the ready-made effects.
5. Combined bars.
6. Frames and Flip.
