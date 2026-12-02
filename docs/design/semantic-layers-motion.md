---
status: a proposal for the owner to decide on, nothing built
date: 1 Dec 2026
---

# Semantic layers, part 4: motion to traverse the views and edit the data

A proposal, not decisions. The owner, rogerbucks, asked for this on 1 Dec 2026.

> "In addition the research already done, there should be animations and motion control to traverse the view and edit
> the data."

Nothing here is built, and no rule is changed.

- **Where it follows from.** The terms are in [semantic-layers.md](semantic-layers.md). Parts 1 to 3 are the file
  semantic-layers-next.md on [pull request 2613](https://github.com/rogerbucks/thoughtknot/pull/2613), not yet on
  main.
- **What Parts 1 to 3 decided.** One named seam, the found graph, that every view reads. A view may place, bend and
  paint. It never filters or groups by itself.
- **Part 4.** How motion fits that model: to traverse, to edit, and under the person's control.

## The short answer

- **Most of the motion is already built. The shared part is not.** Close to 80 rules touch motion, and nearly all have
  written tests. But the timings sit in about 20 constants across 15 files. Confidence: confident.
- **Motion is the picture of a difference.** The found graph is data and never moves. Motion shows the step from one
  found graph to the next, or from one placing to the next. Confidence: fairly sure.
- **Define it once.** Add one motion table beside the shared table of views, one driver and one set of controls. Every
  view then gets play, pause, step, scrub, speed and replay. Confidence: fairly sure.
- **An edit shows at once, then leaves a trace.** The result is never delayed by an animation. A fading mark and one
  spoken line say what changed and where. Confidence: fairly sure.
- **Every motion has a still equal.** Reduced motion swaps travel for a fade and a trace. It does not swap it for
  nothing, as it does today. Confidence: fairly sure.

## How this was researched

- **Sources.** Published sources were read on 1 Dec 2026: papers, W3C pages and vendor documents. The "Sources"
  section marks each one as full, part, summary or memory.
- **Confidence words.** Each finding says confident, fairly sure or guessing. A number is given only as its source
  states it.
- **The repo.** The inventory comes from the code and the spec on main at commit 1f5ca0a10.
- **By search.** The inventory was made by search for motion words. A rule or a file under a word not searched could
  be missing.
- **Vendor tests.** A test run by a vendor on its own product is marked "vendor-run".
- **Not reached.** Some papers could be read only as an abstract. Those lines say "numbers not read".

## The inventory: what the spec asks for

The file `requirements/editor-requirements.md` matches "animat" or "motion" on 66 lines. Those lines hold 29 rules, 13
tests and 24 links between them. Wider words, such as glide, zoom and undo, find many more.

### How a rule shows it is built

- **The marker.** Each rule names a test. Each test says planned, partial or written. A test only moves forward.
- **The finding.** Every rule named below has a written test, except three. `things_stay_put` and
  `render_one_camera` each have one partial test. The test of `view_says_layer` is planned.
- **A limit.** "Written" says a test exists and passes. It does not say every host shows the motion alike. That was
  not checked.

### Rules on reduced motion and safety

- **The device's setting wins.** `view_presets_os_wins`: reduced motion, more contrast and forced colours beat any
  preset, with one line saying so.
- **Nothing plays by itself.** `view_motion_safe`: anything moving past five seconds has a pause. Zoom or parallax
  motion stops under reduced motion.
- **Start still.** `motion_reduced_respected`: every animated image and moving link starts still under reduced
  motion.
- **Instant or still.** `cc_reduced_motion`: every animation on the editor page.
- **Never the only signal.** `motion_not_alone`: a moving link also carries words or an icon.
- **The floor.** `view_presets_floor`: no preset goes below WCAG 2.2 AA, with every action by keyboard and without
  dragging.
- **Checked on a real browser.** `a11y_states_auto` covers reduced motion.
- **Animated images.** `animated_image_shown`, `animation_pause_play` and `animated_image_limited`.

### Rules on staying put

These are the rules behind principle 8 of the ethos, "Never disorient the user", in `requirements/ethos.gql`.

- **Things stay where they are.** `things_stay_put`: nothing is laid out again unless the person asks. Then it
  glides.
- **A redraw keeps the place.** `redraw_keeps_place`: zoom and pan are kept as the block is typed.
- **Cues stay.** `orientation_cues`: the mini-map and the marked selection, also after a new layout.
- **A drag moves one thing.** `layout_drag_saves`: nothing else moves.
- **Focus fades, and moves nothing.** `focus_neighbours` and `focus_link`.
- **A branch opens in place.** `explore_stays_put` and `cluster_in_place`.
- **A preset is previewed.** `view_presets_predictable`: a preview first, and one step to undo.

### Rules on moving between pictures

- **A new layout glides.** `layout_glide`: each thing glides from where it was, lined up first so nothing spins.
- **A new diagram type morphs.** `render_type_morph` and `type_change_keeps_size`.
- **Flat to depth glides.** `space_glide`, `render_one_camera` and `space_turn_round_pick`. A move by the person stops
  the glide at once.
- **Centre here.** `radial_centre_pick`, `radial_centre_anywhere` and `explore_recentre`.
- **Regrouping glides.** `untangle_regroup`, `scale_filter_live`, `discover_group_by` and `intent_poles_massive`.
- **The move to a chosen thing.** `details_move_motion` and `scale_search_fly`.
- **Detail by zoom.** `projection_semantic_zoom`, `level_one_step`, `level_clouds` and `render_detail`.
- **Bends.** `projection_fisheye`, `projection_hyperbolic` and `links_attached_lensed`.
- **Hover.** `calm_hover`: a highlight waits, then fades in.

### Rules on zoom, pan, touch and keys

- **Zoom and pan.** `pinch_to_zoom`, `wheel_and_trackpad` and `note_still_scrolls`.
- **Phone.** `phone_gestures`, `gestures_stay_in_drawing`, `hold_to_drag_touch` and `bar_one_row_phone`.
- **Depth.** `space_two_finger_tilt` and `rail_turn_knob`.
- **Keys.** `keyboard_reach`, `untangle_keyboard`, `move_box_keyboard`, `table_grid_navigation` and
  `radial_centre_menu`.
- **Dials.** `explore_controls_accessible`: click, wheel and keys, with no dragging, and each value announced.
- **Spoken.** `problems_announced`, `board_keyboard` and `sketch_keyboard`.

### Rules on play, time and change

- **Paths.** `record_and_play`, `path_autoplay`, `path_animation_export` and `animation_export_fits`.
- **Boards.** `board_slides`: a board plays as a slide show and glides from frame to frame.
- **A process run.** `process_debugger` steps a test run. `drawing_follows_engine` scrubs through past states.
- **Back and Next.** `explore_back` steps through every change to an exploration.
- **Undo.** `undo_everything`, `edit_undo` and `move_undo`: a toast offers Undo for a few seconds.
- **Changes.** `changes_view` draws what changed between two versions, not by colour alone.
- **Proposals.** `proposal_shown_not_applied`: shown over the graph, with nothing written.
- **Saved choices.** `view_presets_saved` keeps motion as one of a view's eight choices. `presets_mix` lets "calm
  motion" come from one preset.
- **Tokens.** `ui_theme_tokens` asks for one set of design tokens, motion among them.

### What no rule asks for

- **Motion when an edit lands.** No rule says how an added thing, a new link or a changed value is shown arriving.
- **Motion when a proposal is accepted.** The proposal is marked. Nothing says what the person sees on accept.
- **Motion when undo runs.** The toast names the move. Nothing shows what went back.
- **One set of controls.** Play, pause and pace exist for paths. No rule gives them to every moving thing.
- **Speed.** A path has a pace. Nothing else has a speed the person sets.
- **Replay.** No rule lets a person see the last change again.
- **A move between screens.** A graph to a table, or a matrix to a board. Only a change of layout or type is covered.
- **A move between layers.** From a thing to its kind, its list entry or its measure.
- **A budget.** `scale_filter_live` has one figure. No rule says when motion is dropped.
- **Confidence.** Fairly sure. Each was looked for by search and not found.

## The inventory: what the code does

Paths are from the repo root. Tests are in `packages/core/test/` unless said.

### Glides and camera moves

- **Layout glide.** `packages/core/src/layout-glide.ts` lines the new layout up with the old (`lineUp`), then eases
  each thing (`easeGlide`). `LAYOUT_GLIDE_MS` is 420 and `GLIDE_MOST` is 1500. The class `LayoutGlide` in
  `packages/core/src/display/graph-view/layout-glide-svg.ts` drives it.
- **Depth.** `packages/core/src/space-glide.ts` and `packages/core/src/display/graph-view/space-view-glide.ts`. Its
  pad, `packages/core/src/display/graph-view/space-view-pad.ts`, has `GLIDE_MS` at 700 and `FADE_MS` at 200.
- **The move to a thing.** `MOVE_MS` is 240 in `packages/core/src/details-nav.ts`. The class `Glide` runs it.
- **Search and fly.** `flyPath` in `packages/core/src/search-fly.ts`, with `FLY_MS` at 700.
- **A simple change of view.** `packages/core/src/display/graph-view/stage-glide.ts`, at 260 ms.
- **Regroup.** `packages/core/src/display/graph-view/regroup.ts`, at 360 ms, with the browser's own animation call.
- **Live filter.** `packages/core/src/filter-live.ts`, at 320 ms.
- **Type morph.** `packages/core/src/render/render-morph.ts`, with `MORPH_MS` at 400.

### Zoom, bends and detail

- **Zoom and pan.** The class `Zoom` in `packages/core/src/zoom.ts` takes the wheel, a pinch, a double click and the
  keys. `packages/core/src/zoom-fit.ts` fits and limits.
- **Bends.** `packages/core/src/lenses.ts` holds `fisheye`, `hyperbolic` and `sphere`. It is maths only, with no
  timing. `LensSvg` in `packages/core/src/display/graph-view/lens-svg.ts` follows the pointer.
- **Detail by zoom.** `SemanticZoom` in `packages/core/src/display/graph-view/semantic-zoom-view.ts`.
- **Hover.** `StageFocus` in `packages/core/src/display/graph-view/stage-focus.ts`, with `HOVER_MS` at 400.
- **No view type animates.** The files in `packages/core/src/view-types/` hold no timing code. Each only places
  marks. That already fits the decided model.

### Play, images and flow

- **Path play.** `PathAutoplay` in `packages/core/src/path-play.ts` has play, pause, stop, next and previous. Its
  paces are `PATH_PACES`: 500, 1000, 2000 and 4000 ms.
- **A second player.** `PlaybackController` in `packages/core/src/playback.ts` has play, pause, forward, back and
  stop, for the process debugger.
- **Path export.** `packages/core/src/path-animation.ts` writes an animated SVG.
- **Moving links.** `packages/core/src/link-flow.ts` and `packages/core/src/display/graph-view/flow-marks.ts`, with a
  pause beside the legend.
- **Animated images.** `packages/core/src/display/graph-view/animated-images.ts`.
- **Board slides.** `packages/core/src/display/board/board-present.ts`.

### Keys, touch and speech

- **Touch and pointer.** `bindViewportEvents` in `packages/core/src/display/graph-view/viewport-events.ts`, and
  `packages/core/src/display/graph-view/edit-gestures.ts`.
- **Move by keys.** `BoxMoveKeys` in `packages/core/src/display/graph-view/box-move-keys.ts`.
- **Table keys.** `packages/core/src/display/graph-view/table-keys.ts`.
- **Focus ring.** `ringFocus` in `packages/core/src/display/graph-view/focus-ring.ts`.
- **Undo.** `MoveUndo` in `packages/core/src/display/graph-view/move-undo.ts`, with its toast held for `UNDO_MS`,
  8000 ms.
- **Proposals.** `packages/core/src/display/proposals/proposal-strip.ts`.
- **Speech.** No shared announce function was found. About 60 places set a polite live region of their own.

### What is shared, and what is not

- **One reader of reduced motion, nearly.** `reducedMotion` in `packages/core/src/display/graph-view/details-nav.ts`
  is used by about 15 files. It also reads the class `STILL_CLASS`, which a still preset sets.
- **Two that skip it.** `packages/core/src/display/graph-view/stage-glide.ts` asks the browser itself, so it misses a
  still preset. `packages/core/src/display/graph-view/layout-step-line.ts` asks again for its one line.
- **No motion module.** There is no one file for motion. The shared reader lives in a file about the details panel.
- **About 20 timings, each in its own file.** From 160 ms to 1500 ms. None is read from a token.
- **Tokens exist, half used.** `packages/core/src/theme-tokens.ts` names five motion tokens, such as
  `--gn-motion-fade`. Only `packages/core/src/export-motion.ts` reads one.
- **A preset's glide time is not the glide's.** `ViewChain` in `packages/core/src/view-presets.ts` has a motion mode
  and `glideMs`, 300 by default. The glides use their own constants.
- **Four easing curves.** One each in the details move, the layout glide, the live filter and the type morph.
- **Two players.** `PathAutoplay` and `PlaybackController` do the same job under different words.
- **Under reduced motion, the end shows at once.** That is what the rules ask. But `layout_glide` exists "so a person
  always sees what moved". With the glide off, nothing else says what moved.
- **Confidence.** Confident on what was found. Fairly sure nothing was missed. Seven of these files had no test found
  by name.

## What the research says: motion to traverse

### When animation helps, and when it does not

- **Tversky, Morrison and Betrancourt (2002).** Two principles. Congruence: the picture's structure matches the idea.
  Apprehension: it can be "readily and accurately perceived".
  - **Their warning.** Where animation beat a still picture, it often showed more, or was interactive.
  - **Where it fits.** They name "real-time changes and reorientations in time and space" as the most promising use.
- **Heer and Robertson (2007).** 24 people tracked objects through chart changes. Animation beat a sudden change in
  every condition.
  - **Staging.** Staged motion beat direct motion in some cases. In one it was worse, with two changes in a short
    time. They say simple staging helped, and heavy staging raised errors.
  - **Their rules.** Keep each frame a valid picture. Group like moves. Prefer a slide or a spread to a turn. Make a
    transition "as long as needed, but no longer".
  - **Their timing.** About one second, and less where little moves.
- **Robertson and others (2008).** For showing a trend to an audience, animation was fastest and liked. For analysis
  it was the worst of three. Read as an abstract.
- **Fisher (2010).** If the person must compare before and after, animation is "less likely to be of use". If
  everything moves, perhaps switch at once.
- **What it means here.** Motion is for keeping a person's place across a change. It is weak for comparing. So a
  still way to compare must always be there, such as the changes view.
- **Confidence.** Confident.

### Timing and pacing

- **Slow in and slow out.** Dragicevic and others (2011) tested four pacings at one second. Slow in and slow out gave
  the least error. They put it down to being predictable.
- **Staggering does little.** Chevalier, Dragicevic and Franconeri (2014) found that starting things one after
  another has "a negligible, or even negative" effect on tracking.
- **Common fate.** Chalbi and others (2020) found that things moving together read as a group. Motion grouped more
  strongly than size or brightness. Read as an abstract.
- **One second, as a habit.** Card, Robertson and Mackinlay (1991) aimed such moves at "about a second". Shorter, and
  the person loses track. Longer, and they get bored.
- **Shorter in products.** Nielsen Norman Group gives 100 to 500 ms for most interface motion. It calls 400 ms "very
  slow", for big moves only.
- **A range for charts.** The Chartability workbook says changes should animate "no faster than 250ms or longer than
  2s".
- **The gap.** Studies of tracking use about one second. Products use a quarter to a half of that. ThoughtKnot's
  glides run from 240 to 700 ms.
- **What it means here.** Keep person-started moves short. Let a move grow with its distance, as the layout glide
  does, up to `GLIDE_MOST`. Give a played story a slower pace.
- **Confidence.** Fairly sure. No study was found on graphs at product speeds.

### Graph layout and the mental map

- **The idea.** Misue, Eades, Lai and Sugiyama (1995) named the mental map: keep order, nearness and shape when a
  layout changes. Read from secondary sources.
- **Graph drawing in motion.** Friedrich and Eades (2002) give four steps. Hide what leaves. Move the whole graph as
  one rigid body. Move the rest. Show what arrives.
  - **Already here.** `lineUp` in `packages/core/src/layout-glide.ts` is their rigid step.
- **GraphDiaries.** Bach, Pietriga and Fekete (2014) stage a change as remove, move, then add, with marks on what
  changed. It beat a flip-book and plain motion on several tasks. Read from summaries.
- **Radial graphs.** Yee and others (2001) move things along their rings, not in straight lines, and keep the order
  of neighbours.
- **The evidence is mixed.** Archambault, Purchase and Pinaud (2011) found small multiples faster than animation.
  Animation made fewer errors at spotting what was added. Keeping the mental map "had little effect".
- **Where stability helps.** A later paper by Archambault and Purchase found it helped people follow one thing or a
  long path. Read as abstracts.
- **What it means here.** `things_stay_put` rests on principle 8 more than on test results. The research supports it
  most for following a chosen thing. So keep the selected thing fixed first, as `placeKept` does.
- **Confidence.** Fairly sure.

### Zoom, pan and fly

- **Space and scale.** Furnas and Bederson (1995) drew zoom and pan as paths through a stack of scales.
- **The best path.** Van Wijk and Nuij (2003) worked out a smooth path for a far move: zoom out, pan, zoom in.
  - **Their test.** People chose a curve value of 1.42 on average. The authors say it should be the person's to set.
  - **In use.** D3 and MapLibre both build their fly on this paper. MapLibre scales the time by distance.
- **Interrupting.** Reach and North (2018) show that the path jolts if its target changes midway. They give one that
  does not.
- **Animated zoom helps people learn a space.** Bederson and Boltman (1999): 20 people rebuilt a tree with fewer
  errors after animated moves. It cost no time. Each move took one second.
- **What it means here.** `flyPath` is the place for the zoom-out, pan, zoom-in path. Any move must stop cleanly when
  the person acts, as `space_glide` already asks.
- **Confidence.** Confident on the papers. Fairly sure on the fit.

### Focus, context and bends

- **Four ways.** Cockburn, Karlson and Bederson (2008) sort the field into overview with detail, zooming, focus with
  context, and cues.
- **The trouble with a fisheye.** A thing under a fisheye is not where the pointer must go to reach it. They list
  fixes: a lock, and flattening the bend as the pointer speeds up.
- **Semantic zoom.** In Pad, things change "not just their size but also their appearance" as they grow.
- **SpaceTree.** Plaisant, Grosjean and Bederson (2002) open a branch in three steps: trim, move, grow. The focus
  keeps its mark through the move.
- **Aggregates.** Elmqvist and Fekete (2010) give rules for a group drawn as one mark. It must look unlike an item,
  and show that detail was lost.
- **What it means here.** A bend is steered by hand, so it needs no timing. It needs a lock, and a key to move its
  focus. A group opens in place, in steps, with its mark kept.
- **Confidence.** Fairly sure. The fisheye studies were read through the survey.

### Moving between views, layers and steps

- **Object constancy.** Bostock's note on it gives the rule D3 uses. Each mark is keyed by its datum. A mark that
  stays moves. One that arrives fades in. One that leaves fades out.
  - **His limit.** Use motion only between related pictures. Unrelated ones should cross-fade or cut.
- **Between two views of one found graph.** The things are the same, by name. So the key exists already
  (`name_identity`).
- **Between layers.** A thing and its kind are different things. No source was found on motion between such
  pictures. Confidence: guessing.
- **Along a story.** Tversky and others name control as the cure for an animation's faults: speed, stop and start,
  and view again.
- **Dragging through time.** Kondo and Collins (2014) let a person drag a mark along its own path through time.
  People liked it more than a slider. Read as a summary.

## What the research says: motion to edit

### Show the result at once

- **Phosphor.** Baudisch and others (2006) show a change at once, then explain it with an afterglow that fades.
  - **Their case against waiting.** Animated transitions "force users to wait".
  - **Their test.** 12 people fixed changes faster with the afterglow: a median of 7.17 s against 9.35 s. The glow
    lasted 4000 ms.
- **Cartoon rules for interfaces.** Chang and Ungar (1993) say the person should never feel they wait. A person who
  acts again is given control at once.
- **Apple.** Its guidelines say "Let people cancel motion", and to avoid motion on actions done often.
- **What it means here.** An edit lands on the picture in the same frame. Motion and marks come after, and never
  hold up the next edit.
- **Confidence.** Confident.

### Why a sudden change is missed

- **Change blindness.** Rensink, O'Regan and Clark (1997) found large changes go unseen when a blank flash hides the
  moment of change. Read as an abstract.
- **In visualisation.** Nowell, Hetzler and Tanasse (2001) found the same when comparing two pictures of documents.
  Read as a summary.
- **A redraw is such a flash.** A card that redraws whole hides what the edit changed.
- **Sound and motion.** Schlienger and others (2007) found that animation or sound each helped people grasp a change.
  Numbers not read.
- **What it means here.** A change needs a cue at its place, and a second cue that does not depend on looking there.
  The second is words.

### Others' edits, and an AI's

- **Feedthrough.** Gutwin and Greenberg use the word for what an action shows to those watching. A change made by
  another cannot be foreseen, so it needs more of a cue.
- **Suggesting, in Google Docs.** A suggested change is shown in a new colour, with deletions struck out. Each is
  accepted or rejected alone, or all at once.
- **Next edit, in VS Code.** An arrow in the margin points to a suggested edit. One key goes to it. A second accepts
  it.
- **No research found.** No published study was found on motion for accepting an AI's change. Confidence: fairly
  sure, as the search was short.
- **What it means here.** An AI's change set is like another person's edit. It should be stepped through, one change
  at a time, before it is accepted.

### Undo and history

- **Apple on undo.** "Show the results of an undo or redo", and scroll to them if they are off screen.
- **History as a task.** Shneiderman (1996) lists history among seven tasks: "undo, replay, and progressive
  refinement".
- **Animated history of a text.** Chevalier and others (2010) found smooth motion between versions helped people
  follow changes. Read as a summary.
- **Products.** Obsidian's graph has "Animate", which shows notes arriving in the order they were made. Figma keeps
  versions to view and restore.
- **Already here.** `drawing_follows_engine` scrubs a process through past states. `changes_view` draws two versions.
  Neither plays the steps between.

## What the research says: motion control

### The person holds the controls

- **The standard set.** The browser's own animation object has play, pause, reverse, finish, a current time and a
  playback rate. A scrubber can drive any motion built on it.
- **A speed for everything.** tldraw keeps one speed setting that multiplies every duration. It is 0 under reduced
  motion.
- **Stop on input.** tldraw's camera stops when the person pans or zooms.
- **A shared definition.** Gemini (Kim and Heer, 2021) and Animated Vega-Lite (2022) write a transition as data, not
  code. Canis does the same for charts. Read as abstracts.
- **Tokens.** Material and Carbon each keep durations and curves as named tokens. Carbon's run from 70 to 700 ms.
- **What it means here.** One table of named moves, one driver, and one set of controls. That is how others get the
  same controls everywhere.

### WCAG 2.2

- **2.2.2 Pause, Stop, Hide (level A).** Anything that moves by itself for more than five seconds, beside other
  content, needs a way to pause, stop or hide it.
  - **No five-second let-off for updates.** Content that updates by itself needs a control whatever its length.
- **2.3.3 Animation from Interactions (level AAA).** Motion started by an action can be turned off, unless it is
  essential.
  - **Above the floor.** The product's floor is AA. `view_motion_safe` already cites this AAA rule, so the product
    goes further.
- **2.3.1 Three Flashes (level A).** Nothing flashes more than three times in a second.
- **2.5.1 Pointer Gestures (level A) and 2.5.7 Dragging Movements (level AA).** A pinch, a path or a drag needs a way
  with one pointer and no drag. The keyboard alone does not meet either.
- **4.1.3 Status Messages (level AA).** A status can be spoken without taking the focus.
- **1.4.1 Use of Color (level A).** Colour is never the only cue.
- **Confidence.** Confident. The W3C pages were read.

### Reduced motion and vestibular safety

- **What the setting means.** The CSS draft says the person asked to "minimize the amount of non-essential motion".
  An interface should remove or replace the motion.
- **Not the same as none.** Chrome's guidance says reduced motion "doesn't mean the user wants no motion". It
  suggests a quieter cue.
- **What sets people off.** WebKit lists scaling and zooming, spinning, layers at different speeds, and motion at the
  edge of sight.
- **What is unlikely to.** Val Head writes that "opacity, color, and blurs" are unlikely to be a problem.
- **What may stay.** WebKit says effects the person steers by hand, "such as pinch-to-zoom", may be kept.
- **How many people.** One page gives over 35% of adults by age 40 as having had some vestibular trouble. Its source
  was not checked.
- **What it means here.** Three levels, not two. Full motion. Calm: fades and traces, with no travel and no zoom.
  Still: no change over time at all.
- **A tension to settle.** `view_motion_safe` says zoom motion "must stop" under reduced motion. A pinch by the
  person should stay. See question 4.

### Keyboard and screen reader

- **A chart as a tree.** Zong and others (2022) let a screen reader walk a chart by structure, by place, or by a jump.
  Thirteen blind and low-vision people took part.
- **Data Navigator (2023).** One structure of nodes and edges serves keys, touch, voice and switch input.
- **Chartability.** One tab stop for a chart, not one for each mark. Custom keys must not override the screen
  reader's.
- **Live regions.** A polite region speaks a change without moving the focus. An assertive one is wrong for a plain
  status.
- **View transitions.** MDN warns that old and new content together can cause "strange live region announcement
  behavior".
- **What it means here.** One sentence for each change, from one function, in one polite region for each card. Motion
  never moves the focus.

## What the research says: performance

- **The frame budget.** web.dev's RAIL gives 16 ms for a frame, and asks for each to be made in 10 ms or less. An
  action should be answered within 100 ms.
- **What is cheap to move.** The browser can move and fade a layer without a new layout. Those are transform and
  opacity.
- **How many marks.** yWorks tested its own product. Vendor-run. Plain SVG held 60 frames a second at 1,000 nodes on a
  desktop, and 23 at 5,000. A 2013 tablet gave 17 at 1,000.
- **When others turn motion off.** ECharts stops animating above 2,000 marks by default. Highcharts stops a column
  chart above 250 points. Cytoscape's guide says "You will get better performance without animations."
- **Layout off the screen.** D3's force guide says a large graph's layout belongs in a worker.
- **Already here.** `scale_filter_live` asks for under 100 ms for 10,000 kept things. The layout glide fades links in
  after the boxes move.
- **What it means here.** Decide by count before a move starts. Then measure while it runs. No published threshold
  fits every device.
- **Confidence.** Fairly sure. The only numbers are vendor-run.

## How it fits the decided model

### Motion is the picture of a difference

~~~mermaid
flowchart LR
  before["Found graph, before"]
  after["Found graph, after"]
  diff["The difference<br/>stays, arrives, leaves, changes"]
  table["Motion table<br/>named moves, one for each kind of change"]
  driver["One driver<br/>clock, budget, level of motion"]
  controls["One set of controls<br/>play, pause, step, scrub, speed, replay"]
  views["Every view<br/>places, bends and paints"]
  still["The still equal<br/>marks and one spoken line"]

  before --> diff
  after --> diff
  diff --> driver
  table --> driver
  controls --> driver
  driver --> views
  diff --> still

  classDef data fill:#e6f4ea,stroke:#2e7d32,color:#1b3d1f
  classDef shown fill:#fff4e0,stroke:#b26a00,color:#3d2a00
  classDef plain fill:#eef1f6,stroke:#4a5a78,color:#1f2a3d
  class before,after,diff data
  class table,driver,controls,still shown
  class views plain
~~~

- **Green.** Data, worked out at the seam. It is the same for every view.
- **Amber.** Presentation, defined once.
- **Grey-blue.** The views, which only place, bend and paint.

### The found graph does not move

- **It is data.** A found graph holds things, links, groups, their order and totals. It has no places and no time.
- **A change gives a new one.** An edit, a new lens or a step in a story each give a second found graph.
- **The difference is data too.** Which things stay, arrive, leave or change. It is worked out by name, once, at the
  seam.
- **One difference, many uses.** An edit, an undo, an accepted proposal, the changes view and a history step are all
  one thing: two found graphs and their difference.
- **Why this matters.** The table, the matrix, the outline and an AI then agree on what changed. Each shows it in its
  own way.

### What a view may animate

- **A view may move between two placings.** That is place, in time.
- **A view may ease a bend.** That is bend, in time. A bend steered by hand needs no easing.
- **A view may fade a paint.** That is paint, in time.
- **The camera may move.** Zoom, pan, fly and turn. The camera is the card's, not the view's.
- **A view may never animate a filter or a group it made.** It has none. The seam gives the difference, and the view
  plays it.
- **A view never sets a timing.** It names a move from the table. The driver sets the time.

### Motion by band

Each band changes in one way. This keeps "a look never moves a thing".

- **Story.** Steps in order, at a pace. It is the only band that stores time, as its pace.
- **Screen.** A change of picture. The selected thing keeps its place, and the rest cross-fades.
- **Layout.** A glide between two placings.
- **Looks.** A fade between two looks. Never a move.
- **No fifth band.** Motion is how a band changes. It is not a band, and it has no block.

### The motion table

One table in the core, beside the table of views that Part 2 proposed. Each entry is a named move.

- **Fly.** The camera goes to a thing or a group. Far moves zoom out, pan, then zoom in.
- **Glide.** Things go from one placing to another: a new layout, a new type, a regroup.
- **Open and fold.** A group opens in place, and its members grow out of its mark.
- **Arrive and leave.** A thing or a link fades in or out where it sits.
- **Trace.** A mark that stays a few seconds on what changed, then fades.
- **Step.** One step of a story, a proposal or a history.
- **Flow.** A loop that runs until paused: moving links and animated images.
- **What each entry holds.** Its stages and their order. A duration token and a curve. Its still equal. The words
  spoken. Whether it scales with distance.
- **What each view's entry adds.** Which moves the view can play. A test fails for a view that names none.

### Staging, in one order

- **Leave, move, arrive.** What leaves fades first. What stays glides, lined up first. What arrives fades in last.
- **Why.** It is the order of Friedrich and Eades, of GraphDiaries and of SpaceTree.
- **Not more.** Three stages at most. Heer and Robertson found heavy staging raised errors.
- **No staggering.** Things that move together start together. Chevalier and others found staggering does not help.
- **Skipped when small.** A change to one thing plays as one stage.

### The one driver

- **One clock.** Every move runs on it. So pause, speed and scrub reach every move.
- **One reader of the level.** Full, calm or still. It reads the device, then the preset.
- **One budget.** It counts what would move, and measures frames while it runs.
- **One way to stop.** Any input from the person ends the move at its end state.
- **One voice.** It sends the spoken line for each change to the card's polite region.

## Motion to traverse: the design

### Between two views of one found graph

- **Within layouts.** Each thing glides from its old place to its new one. That is built: `render_type_morph`.
- **Between screens.** A graph to a table or a matrix. The selected thing and its neighbours keep their place on the
  screen. The rest cross-fades.
- **Why not a full morph.** A node turning into a row is not a valid picture midway. Heer and Robertson ask that each
  frame be one.
- **No selection.** A plain cross-fade. Bostock's rule for unrelated pictures.
- **Confidence.** Guessing between screens. No study was found on it.

### Between layers

- **The things differ.** A thing, its kind and its list entry are not one mark. So nothing travels.
- **The selection carries.** From Things to Kinds, the kind of the selected thing is selected. The trace marks it.
- **Words say it.** "Showing the kind of Ada: Person." The label of `view_says_layer` changes at the same moment.
- **Confidence.** Guessing.

### Between a group and its members

- **Open in place.** The group's mark stays. Members grow out of it. Other things stay put, as `explore_stays_put`
  asks.
- **Fold back.** Members go back into the mark, then the mark shows its count.
- **A found group says so.** The spoken line says "found group", as Part 2 asks of its label.

### Along a storyline

- **Step.** Each step is a found graph. The difference from the last step is what moves.
- **Far steps fly.** Zoom out, pan, zoom in. Near steps pan.
- **Controls.** Play, pause, step on, step back, scrub, speed and replay. Today a path has all but scrub and replay.
- **Under calm.** Each step cuts, with a trace on what the step shows.

### Zoom, pan and bends

- **By hand, no timing.** A pinch, a wheel or a drag follows the hand. It stays under calm.
- **By the product, a fly.** Fit, a search or Centre here. It is cut under calm.
- **Detail by zoom.** One level at a time, as `level_one_step` asks. Each level fades in.
- **A bend has a lock.** A key holds the bend still, so a person can reach what it shows.
- **A bend follows the selection too.** `projection_fisheye` already allows it. That is the keyboard's way in.

## Motion to edit: the design

### An edit lands

- **At once.** The text changes, the found graph is worked out again, and the picture shows the result in that
  frame.
- **Then a trace.** An outline and a small mark on what changed. It fades after a few seconds. It is never colour
  alone.
- **Then words.** One polite line: "Added Ada, a Person." The focus does not move.
- **Each kind of edit.** Add: the thing arrives, with a trace. Link: the line draws from its start. Move: a glide.
  Change a value: a trace on the value. Delete: the thing leaves.
- **Never in the way.** A second edit ends the first one's motion. The trace stays.

### An edit that the view does not show

- **It happens.** A lens may leave the new thing out. A table may be scrolled away. A group may be folded.
- **Motion cannot show it.** So words must. "Added Ada. Not shown: the lens Open risks leaves it out."
- **Off screen but in the view.** A mark at the edge points to it. The camera does not move unasked.
- **Why.** Apple's rule for undo is the same: show the result, so nobody thinks nothing happened.

### The change flows back through the found graph

- **One path.** The edit changes the text. The reading gives a new found graph. The seam gives the difference.
- **Every open view shows the same difference.** A row is traced in the table as a box is traced on the card.
- **A view that edits is not special.** The grid's drag writes text. The same path brings the change back.
- **Totals too.** A total that changed is traced, as it is part of the found graph.

### An AI proposal

- **Shown, not applied.** As now. Each proposed change is drawn as a ghost: dashed, with the AI mark.
- **Stepped through.** The proposal is a story of changes, grouped by block. The same controls step through it.
- **Accept.** The ghost turns solid where it sits. Nothing travels. The trace and the words follow.
- **Reject.** The ghost leaves.
- **Never by itself.** A proposal does not play until the person presses play. That keeps `never_in_background` and
  `view_motion_safe`.

### Undo, redo and replay

- **Undo plays the difference backwards.** What arrived leaves. What moved glides back.
- **The toast stays.** It names the edit, as `move_undo` asks.
- **Replay.** One key shows the last change again. It is the cure for a change that was missed.
- **History.** The changes view gains a scrubber between its two versions. Each stop is a found graph.

## Motion control: the design

### One set of controls

- **Play and pause.** For anything that runs longer than one move: a story, a proposal, a history, a flow.
- **Step on and step back.** One change at a time.
- **Scrub.** A slider over the steps. It also works by click and by arrow keys, as 2.5.7 asks.
- **Speed.** Slow, usual and fast. It multiplies every duration. It is saved in the preset.
- **Replay.** The last change again.
- **One place.** The controls sit in the card's bar, in a fixed place. They show only when there is something to
  play.

### Every way in

- **Keyboard.** Space plays and pauses. The arrow keys step. Escape ends a move at its end state.
- **Pointer.** Every control is a button. Nothing needs a drag.
- **Touch.** Targets of 44 points on a phone. A swipe steps, and a button does the same.
- **Screen reader.** Each control has a name and a state. Each step is spoken once.
- **Keys must be checked.** Space and the arrows already mean other things on the card. See question 9.

### Three levels of motion

- **Full.** Travel, fades and traces.
- **Calm.** Fades and traces. No travel, no zoom by the product and no loops. The device's reduced motion gives this.
- **Still.** Nothing changes over time. Marks and words only. The still preset gives this.
- **The device wins.** As `view_presets_os_wins` says. A preset may ask for less motion, never more.

### The still equal

- **Every move has one.** It carries the same meaning with no motion.
- **Glide.** Its still equal is a trace on each thing that moved, and "3 things moved".
- **Fly.** A cut, a trace on the target, and its name spoken.
- **Arrive and leave.** A trace on the new thing. A line naming what left.
- **Flow.** The words or icon that `motion_not_alone` already asks for.
- **Why.** Today, reduced motion removes the cue to what moved. This puts it back.

### Safe by rule

- **No loop starts by itself.** A flow starts paused under calm, and always has a pause.
- **No flash.** A trace fades once. It never blinks.
- **No red pulse.** Chartability warns against animating with red.
- **Nothing large spins.** A layout is lined up before it glides, as now.
- **A long move can be cut.** Any move over two seconds has a way to end it.

### Where a person sets it

Today the settings panel has no motion control. Motion changes only by picking a whole preset, mixing presets or
editing a preset file. In code it is only "device" or "off" (`ViewChain` in `packages/core/src/view-presets.ts`).

- **In Settings, one Motion group.** It holds three plain controls: level (full, calm, still), speed (slow, usual,
  fast) and traces (on or off). Each changes the preset in use, with the existing preview and one-step undo
  (`view_presets_predictable`), and can be saved as the person's own preset (`view_presets_own_save`).
- **On the card's bar, one quick switch.** It sets full, calm or still, beside the play controls, so motion changes
  without opening Settings. It works by keyboard, pointer, touch and screen reader, like the other controls.
- **The device still wins** (`view_presets_os_wins`). A person may ask for less motion, never more than the device
  allows.

## Performance: the design

- **Before a move.** The driver counts what would move. Over the budget for the painter, it drops a step down the
  ladder.
- **During a move.** It measures each frame. After a few slow frames, it jumps to the end and shows the trace.
- **The ladder.** Full move. Then only the things that changed move, with links hidden until the end. Then a
  cross-fade. Then a cut with a trace.
- **Fisher's rule.** If nearly everything would move, cut. Motion then tells nothing.
- **Cheap moves first.** Move and fade by transform and opacity. Lay out off the screen, then play.
- **Budgets are measured.** Each painter's budget is set by a test on this Mac and on a phone. The Mac is measured; the phone is not yet.
- **A starting guess.** About 500 moving marks for the SVG painter. Measured on a Mac below: it holds. Confidence: fairly sure.
- **The massive graph.** It already glides groups, not things. It keeps that.

### Measured on a Mac (2 Dec 2026)

Decision 14 asks for the budgets to be measured on a Mac and on one phone. This is the Mac half. **The phone figures are
still to be measured.** Until they are, a budget below is the Mac's alone, and a phone is slower.

- **How.** `npm run bench:motion` plays one move for each painter at growing sizes, in headless Chrome 158. Method and
  limits: [motion-budget-bench.md](motion-budget-bench.md). Ninety frames each, run twice. Both runs gave the same verdict
  at every size.
- **The machine.** This Mac (mac14), an Apple M1 Pro with 10 cores, a 60 Hz display, painting on its own graphics chip (Metal). Load average
  was 7 when it started and 5 when it ended, with no suite of mine running and the machine lock held.
- **The budget.** 16 ms for a frame, 10 ms to make it, and no more than 5% of frames dropped, on the 95th percentile.
- **Not a clean room.** Other builders shared this Mac. A first pair of runs at a load of 80 or more gave much the same
  figures, so the work is bound to one core. Treat each figure as good to about a size step.

### The sizes that hold

The last size that holds, and the first that misses, for each painter. A size is things for the SVG moves, items for the
untangle, boxes for the 2D painters and groups of the 3D city. The make time is the 95th percentile, in ms.

- **SVG glide.** Holds at 250 things (make 4.6). Misses at 500 (15.1). At 1,000 it is 31, and at 5,000 it is 122. The
  design's glide already stops above 1,500 things.
- **Focus marks.** Holds at 250 things (5.0). Misses at 500 (10.3 and 12.2 in the two runs, so on the edge). At 1,000 it
  is 23.
- **Render untangle.** Holds at 5,000 items (7.9). Misses at 20,000 (33.5).
- **WebGL 2 painter.** Holds at 10,000 boxes (3.2). Misses at 50,000 (15.6, on the edge). At 100,000 it is 41.
- **WebGPU painter.** Holds at 10,000 boxes (4.2 to make, 6.5 with the chip's wait). Misses at 50,000 (17.5). It is no
  faster than WebGL 2 here, as the script that makes the numbers is the cost.
- **2D canvas painter, the fallback.** Holds at 10,000 boxes (3.9). Misses at 50,000 (16.7, on the edge).
- **3D painters.** WebGL 2 and WebGPU hold at 10,000 groups (0.3 and 6.1). A turn of the camera sends 16 numbers, so
  they do not grow. The 2D canvas 3D painter holds at 1,000 groups (3.4) and misses at 5,000 (17.5).

### What this says for the ladder


- **SVG.** About 250 moving things is the budget on a Mac. The 500 guess is too high by a step. A move of 500 or more
  falls to the next rung.
- **A move that is a change of class.** Focus costs as much as the glide above 500 things, as the browser restyles each.
- **Canvas and graphics painters.** They move 10,000 marks in a frame with room. Budget them by marks the script makes.
- **The 3D view.** The camera is not the cost on the graphics chip. Building the blocks and the labels is, and not timed.

### What the figures are not


- **Not a phone.** The phone budget is lower. It is measured by the same page in the phone's browser, by the owner.
- **Not the editor.** The moves are made by the bench in a grid drawing. A real card also lays out and reads the graph.
- **Not culled.** The 2D painters are given every mark each frame. The real overview gives them only what is on screen.
- **Not text.** The graphics painters draw shapes only. Words are painted by the 2D canvas over them, and not timed.

## Options

All figures are estimates.

### Option A: leave it by view

Add the missing motion to each view as it is touched. Share nothing new.

- **Pros.** No cost now. Nothing built is disturbed.
- **Cons.** The 20 timings and two players stay apart. New views add more. Controls differ from view to view. The
  still equal is left to each author.
- **Estimates.** Cost: none now, and about 2 to 3 days for each new motion. Risk: medium, and it grows. Time: none.

### Option B: one motion table, one driver, one set of controls (recommended)

The design above. Motion is defined once in presentation, and read from the difference at the seam.

- **Pros.** Every view gets the same controls. One place sets timing, level and budget. The still equal is a field no
  entry can leave empty. It fits the found graph.
- **Cons.** About 15 files that work today must be moved onto the driver. The difference needs the found graph,
  which is not built. A shared driver is one place to break everything.
- **Estimates.** Cost: about 9 to 11 weeks, spread over Part 2's steps. Risk: medium. Time: the table now, and the
  rest with those steps.

### Option C: a Motion band, with its own block

A fifth band of presentation. A person writes motion as lines: which move, how long, which curve.

- **Pros.** The most flexible. It matches Gemini and Animated Vega-Lite, where motion is written as data.
- **Cons.** A tenth block and another tab, against principle 8. No source shows that note-takers want to write
  motion. A written timing could break the safety floor.
- **Estimates.** Cost: about 8 to 12 weeks. Risk: high. Time: after SL3.

### Option D: use the browser's own transitions

Let the browser's view transitions and animation objects be the shared place.

- **Pros.** Little code. Play, pause and rate come free. The browser moves layers cheaply.
- **Cons.** It covers only what is drawn as page elements. The canvas, 3D and the exports are left out. It knows
  nothing of the found graph, the budget or the spoken line.
- **Estimates.** Cost: about 3 to 4 weeks. Risk: medium. Time: now.

## Recommendation

**Option B.** Confidence: fairly sure.

- **Why not A.** The motion is built, but it cannot be controlled as one. The owner asked for motion control.
- **Why not C.** Motion is how a band changes. A person sets a pace and a level. They should not have to write a
  curve.
- **Why not D alone.** It is a good engine inside option B's driver, where the host is a page. It is not the shared
  definition.
- **What would change the answer.** If the found graph slips far, build the table and the driver first without the
  difference. They stand alone.
- **What is least sure.** The move between screens, and between layers. Both are guesses, and should be tried on two
  views before any rule is written.

## Build order, fitted to Part 2's eight steps

All figures are estimates. Each line is added to the Part 2 step of the same number.

- **1. With the table of views.** Add the motion table and the tokens. Move the 20 timings into it. No screen changes.
  Cost: about 1 week. Risk: low.
- **2. With the graph card.** The driver, the one reader of the level and the controls. Move the card's glides onto
  it. Join the two players. Cost: about 2 weeks. Risk: medium.
- **3. With tool answers and the shared page.** Claude's presenting uses the same controls. A tool answer says what
  changed in words. The shared page starts still. Cost: about 4 days. Risk: low.
- **4. With the table and the details panel.** The difference at the seam. The trace and the spoken line when an edit
  lands. Cost: about 2 weeks. Risk: medium. It needs the found graph.
- **5. With "grouped by".** Open and fold as one shared move. Cost: about 1 week. Risk: low.
- **6. With the board, sketches and pictures.** Board slides use the controls. Exports say what they did, as now.
  Cost: about 3 days. Risk: low.
- **7. With the overview of a large graph.** The budget and the ladder, measured. Cost: about 1 week. Risk: medium.
- **8. With lists in the grid.** A regroup by list glides, by the shared move. Cost: about 3 days. Risk: low.
- **After step 4.** Stepping through a proposal, undo played backwards, replay and the history scrubber. Cost: about
  2 weeks. Risk: medium.
- **Total.** About 9 weeks for steps 1 to 8, and about 11 with the last line, as an estimate.
- **Why this order.** Steps 1 and 2 give the owner's "motion control" on what is built. The edit motion waits for the
  found graph.

## Proposed rules, as text

These are not added to any requirements file. Names are suggestions.

### Rules on the shared place

- **motion_one_table.** Every motion must be a named move in one table in the core. A move holds its stages, its
  timing token, its still equal and its spoken words.
- **motion_view_names_moves.** A view must name the moves it plays in the table of views. A view must never set a
  timing or a curve of its own.
- **motion_from_difference.** Motion for a change of data must be made from the difference between two found graphs,
  worked out once, by name. A view must never work out its own.
- **found_graph_still.** A found graph must hold no place, no time and no motion.
- **motion_one_driver.** Every move must run on one driver, which holds the clock, the level of motion and the
  budget.
- **motion_controls_everywhere.** Anything that plays for longer than one move must offer play, pause, step on, step
  back, scrub, speed and replay, in one fixed place.
- **motion_stops_for_person.** Any input from the person must end a move at once, at its end state.
### Rules on edits

- **edit_shows_at_once.** The result of an edit must show in the next frame. Motion must never delay the result or
  the next edit.
- **edit_leaves_trace.** Each edit must leave a mark on what changed for a few seconds, not by colour alone, and one
  spoken line.
- **edit_out_of_view_said.** An edit the view does not show must be said in words, with the reason.
- **proposal_stepped.** A proposed change set must be steppable one change at a time. It must never play by itself.
- **undo_shows_what_went_back.** Undo and redo must show what changed, as an edit does.
### Rules on safety and speed

- **motion_still_equal.** Every move must have a still equal that carries the same meaning. It must be shown when
  motion is calm or still.
- **motion_three_levels.** Motion must have three levels: full, calm and still. The device's reduced motion setting
  must give calm at most.
- **motion_by_hand_stays.** A zoom, pan or bend steered by the person's hand must stay at every level.
- **motion_spoken_once.** Each change must be spoken once, in one polite region for each card. Motion must never move
  the focus.
- **motion_staged.** A change with things leaving, staying and arriving must play in that order, in three stages at
  most.
- **motion_budget.** A move over the painter's budget, or one that drops frames, must fall to a cheaper form, and
  last to a cut with a trace.
- **screen_change_keeps_selection.** A change of screen or of layer must keep the selection, and keep it in place
  where the new picture allows.

### Rules that would change

- `view_motion_safe`: say that zoom by the product stops under reduced motion, and zoom by hand stays.
- `cc_reduced_motion`, `layout_glide` and `details_move_motion`: add the still equal to "at once".
- `view_presets_saved`: the motion choice gains a level and a speed.
- `ui_theme_tokens`: the motion tokens are the only source of a timing.

## Not done, and assumed

- **Nothing built.** No code, rule or wave is changed by this file.
- **No rule is proved.** The nearest rule is `view_says_layer`. This file discusses it and proves nothing.
- **Estimates are estimates.** They are judged from the size of like work, not measured.
- **No motion was watched.** The inventory is from code and tests. No host was run.
- **Frames were timed on a Mac only.** The figures are in "Measured on a Mac". No phone frame was timed. Phone budgets are guesses until measured.
- **Hosts were not compared.** Whether Obsidian, the desktop app and the editor page move alike was not checked.
- **The Obsidian style sheet was not read.** Its guide says it follows reduced motion. That was not confirmed.
- **Sound and touch feedback.** Not researched, beyond one paper on sound.
- **Assumed.** That the found graph is built as Part 3 decided, and that Part 2's eight steps keep their order.

### Research gaps

- **Not read in full.** Robertson (2008), the Archambault papers, GraphDiaries, the survey by Beck and others, and
  Misue and others (1995).
- **Read in part.** Heer and Robertson, Tversky and others, Yee and others, Friedrich and Eades, Phosphor, and the
  survey by Cockburn and others.
- **Could not be opened.** Apple's pages on Reduce Motion in code, Material's prose on motion, and the Horak poster
  on SVG, Canvas and WebGL.
- **Not searched.** Gephi, Neo4j Bloom, Kumu, KeyLines' time bar, Miro, Freeform, Gapminder and Flourish.
- **Nothing found.** A study of motion between a graph and a table. A study of motion for accepting an AI's change.
  A study of graph motion at product speeds. A threshold for dropping motion that is not a vendor's.
- **One figure not traced.** The 35% for vestibular trouble has no source on the page read.

## Sources

Read on 1 Dec 2026. "Full" was read whole. "Part" was read in part. "Summary" was read as an abstract or a summary.
"Memory" was not read this time.

### Animated transitions

- [Heer and Robertson, Animated Transitions in Statistical Data Graphics (2007)](https://homes.cs.washington.edu/~jheer/files/2007-AnimatedTrans-InfoVis.pdf),
  part
- [Tversky, Morrison and Betrancourt, on whether animation helps (2002)](https://hci.stanford.edu/courses/cs448b/papers/Tversky_AnimationFacilitate_IJHCS02.pdf),
  part
- [Robertson and others, Effectiveness of Animation in Trend Visualization (2008)](https://www.microsoft.com/en-us/research/?p=145396),
  summary
- [Fisher, Animation for Visualization: Opportunities and Drawbacks (2010)](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/bv_ch19.pdf),
  part
- [Dragicevic and others, Temporal Distortion for Animated Transitions (2011)](https://cs.au.dk/~elm/pdf/timedistort.pdf),
  part
- [Chevalier, Dragicevic and Franconeri, The Not-so-Staggering Effect of Staggered Animated Transitions (2014)](https://visualcognition.psych.northwestern.edu/publications/ChevalierDragicevicFranconeri2014.pdf),
  full
- [Chalbi and others, Common Fate for Animated Transitions in Visualization (2020)](https://arxiv.org/abs/1908.00661),
  summary
- [Du and others, Trajectory Bundling for Animated Transitions (2015)](https://dl.acm.org/doi/10.1145/2702123.2702476),
  memory
- [Brehmer and others, animation and small multiples on mobile phones (2020)](https://arxiv.org/abs/1907.03919),
  summary
- [Bostock, Object Constancy (2012)](https://bost.ocks.org/mike/constancy/), full

### Graphs and the mental map

- [Misue, Eades, Lai and Sugiyama, Layout Adjustment and the Mental Map (1995)](https://typeset.io/papers/layout-adjustment-and-the-mental-map-36y8o59qtx),
  summary
- [Friedrich and Eades, Graph Drawing in Motion (2002)](https://jgaa.info/index.php/jgaa/article/download/paper57/2914),
  part
- [Yee and others, Animated Exploration of Dynamic Graphs with Radial Layout (2001)](https://faculty.washington.edu/aragon/classes/hcde411/w13/readings/Yee_AnimRadial_InfoVis01.pdf),
  part
- [Archambault, Purchase and Pinaud, Animation, Small Multiples, and the Effect of Mental Map Preservation (2011)](https://pubmed.ncbi.nlm.nih.gov/20498503/),
  summary
- [Archambault and Purchase, The "Map" in the Mental Map (2013)](https://research.monash.edu/en/publications/the-map-in-the-mental-map-experimental-results-in-dynamic-graph-d/),
  summary
- [Archambault and Purchase, Can Animation Support the Visualisation of Dynamic Graphs? (2016)](https://eprints.gla.ac.uk/108352),
  summary
- [Bach, Pietriga and Fekete, GraphDiaries (2014)](https://ieeexplore.ieee.org/document/6658746), summary
- [Beck and others, A Taxonomy and Survey of Dynamic Graph Visualization (2017)](https://diglib.eg.org/handle/10.1111/cgf12791),
  summary

### Zoom, focus and context

- [Van Wijk and Nuij, Smooth and Efficient Zooming and Panning (2003)](https://vanwijk.win.tue.nl/zoompan.pdf), part
- [Reach and North, Smooth, Efficient, and Interruptible Zooming and Panning (2018)](https://arxiv.org/abs/1801.09358),
  part
- [Furnas and Bederson, Space-Scale Diagrams (1995)](https://www.chi1995.chistatic.hosting.acm.org/proceedings/papers/gwf_bdy.htm),
  summary
- [Bederson and Hollan, Pad++, on semantic zooming](https://www.cs.umd.edu/projects/hcil/pad++/papers/jvlc-96-pad/zoom-6.html),
  full
- [Bederson and Boltman, Does Animation Help Users Build Mental Maps of Spatial Information? (1999)](https://www.cs.umd.edu/projects/hcil/jazz/learn/papers/CS-TR-3964.pdf),
  full
- [Cockburn, Karlson and Bederson, a review of overview and detail, zooming, and focus and context (2008)](https://www.microsoft.com/en-us/research/wp-content/uploads/2008/01/cockburn-ComputingSurveys09.pdf),
  part
- [Shneiderman, The Eyes Have It (1996)](https://www.cs.umd.edu/~ben/papers/Shneiderman1996eyes.pdf), part
- [Card, Robertson and Mackinlay, The Information Visualizer (1991)](https://courses.ischool.berkeley.edu/i213/s99/Readings/p181-card.pdf),
  part
- [Robertson, Mackinlay and Card, Cone Trees (1991)](https://cs.brown.edu/courses/cs237/2000/1999/cone.pdf), full
- [Plaisant, Grosjean and Bederson, SpaceTree (2002)](https://obj.umiacs.umd.edu/spacetree/2002-05.pdf), part
- [Elmqvist and Fekete, Hierarchical Aggregation for Information Visualization (2010)](https://cs.au.dk/~elm/pdf/hieragg.pdf),
  part
- [D3, interpolateZoom](https://d3js.org/d3-interpolate/zoom), full
- [MapLibre, FlyToOptions](https://maplibre.org/maplibre-gl-js/docs/API/type-aliases/FlyToOptions/), full

### Showing change

- [Baudisch and others, Phosphor (2006)](https://www.patrickbaudisch.com/publications/2006-Baudisch-UIST06-Phosphor.pdf),
  part
- [Chang and Ungar, Animation: From Cartoons to the User Interface (1993)](https://courses.ischool.berkeley.edu/i247/s08/readings/Chang_AnimationInUI_UIST93.pdf),
  part
- [Schlienger and others, Improving Users' Comprehension of Changes with Animation and Sound (2007)](https://rd.springer.com/chapter/10.1007/978-3-540-74796-3_20),
  summary
- [Chevalier and others, text animated transitions in document histories (2010)](https://aviz.fr/old/diffamation/diffamation-CHI2010.pdf),
  summary
- [Rensink, O'Regan and Clark, To See or Not to See (1997)](https://www.cs.ubc.ca/~rensink/flicker/abs.97.3a.html),
  summary
- [Nowell, Hetzler and Tanasse, Change Blindness in Information Visualization (2001)](https://www.pnnl.gov/publications/change-blindness-information-visualization-case-study),
  summary
- [Gutwin and Greenberg, a framework of workspace awareness](https://www.cs.usask.ca/faculty/gutwin/1999/WA-theory/Theory-submitted-TR.html),
  part
- [Kondo and Collins, DimpVis (2014)](https://ieeexplore.ieee.org/document/6876012), memory
- [Google Docs, suggest edits](https://support.google.com/docs/answer/6033474), full
- [VS Code, AI-powered suggestions](https://code.visualstudio.com/docs/editing/ai-powered-suggestions), full
- [Apple, Human Interface Guidelines, undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo),
  full
- [Obsidian, graph view](https://obsidian.md/help/plugins/graph), full
- [Figma, version history](https://help.figma.com/hc/en-us/articles/360038006754-View-a-file-s-version-history), full

### Control and shared definitions

- [Kim and Heer, Gemini (2021)](https://arxiv.org/abs/2009.01429), summary
- [Zong and others, Animated Vega-Lite (2022)](https://arxiv.org/abs/2208.03869), summary
- [Ge and others, Canis (2020)](https://www.microsoft.com/en-us/research/publication/canis-a-high-level-language-for-data-driven-chart-animations/),
  summary
- [MDN, Animation](https://developer.mozilla.org/en-US/docs/Web/API/Animation), full
- [MDN, View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API), full
- [Chrome, same-document view transitions](https://developer.chrome.com/docs/web-platform/view-transitions/same-document),
  full
- [tldraw, animation](https://tldraw.dev/sdk-features/animation) and
  [user preferences](https://tldraw.dev/sdk-features/user-preferences), full
- [Material, motion tokens](https://raw.githubusercontent.com/material-components/material-web/main/tokens/versions/v0_192/_md-sys-motion.scss),
  full
- [Carbon, motion](https://carbondesignsystem.com/elements/motion/overview), full
- [Apple, Human Interface Guidelines, motion](https://developer.apple.com/design/human-interface-guidelines/motion),
  full
- [Nielsen Norman Group, animation duration](https://www.nngroup.com/articles/animation-duration/), full

### Accessibility: WCAG 2.2

- [WCAG 2.2, Understanding 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html),
  full
- [WCAG 2.2, Understanding 2.3.3 Animation from Interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html),
  full
- [WCAG 2.2, Understanding 2.3.1 Three Flashes or Below Threshold](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html),
  full
- [WCAG 2.2, Understanding 2.5.1 Pointer Gestures](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html),
  full
- [WCAG 2.2, Understanding 2.5.7 Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html),
  full
- [WCAG 2.2, Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html),
  full
- [WCAG 2.2, Understanding 1.4.1 Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html), full
### Accessibility: reduced motion, speech and keys

- [Media Queries Level 5, prefers-reduced-motion](https://drafts.csswg.org/mediaqueries-5/#prefers-reduced-motion),
  part
- [WebKit, Responsive Design for Motion](https://webkit.org/blog/7551/responsive-design-for-motion/), full
- [Val Head, Designing Safer Web Animation for Motion Sensitivity](https://alistapart.com/article/designing-safer-web-animation-for-motion-sensitivity/),
  full
- [web.dev, prefers-reduced-motion](https://web.dev/articles/prefers-reduced-motion), full
- [web.dev, Learn Accessibility, animation and motion](https://web.dev/learn/accessibility/motion), full
- [WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/), part
- [ARIA Authoring Practices, keyboard interface](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/), full
- [Zong and others, Rich Screen Reader Experiences for Accessible Data Visualization (2022)](https://vis.csail.mit.edu/pubs/rich-screen-reader-vis-experiences/),
  full
- [Chartability workbook](https://chartability.github.io/POUR-CAF/), full
- [Data Navigator (2023)](https://dig.cmu.edu/data-navigator/), part

### Performance

- [web.dev, the RAIL model](https://web.dev/articles/rail), full
- [web.dev, stick to compositor-only properties](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count),
  full
- [yWorks, SVG, Canvas and WebGL](https://www.yworks.com/blog/svg-canvas-webgl), full, vendor-run
- [ECharts, transitions](https://echarts.apache.org/handbook/en/how-to/animation/transition/), full
- [Highcharts, animationLimit](https://api.highcharts.com/gantt/series.gantt.animationLimit), full
- [Cytoscape.js](https://js.cytoscape.org/), part
- [D3, force simulations](https://d3js.org/d3-force/simulation), full

## Questions for the owner

Each has a recommended answer. The owner took all fourteen on 1 Dec 2026: see the next section.

1. **Which option?** Recommended: option B. One motion table, one driver and one set of controls. Fairly sure.
2. **Is motion a band?** Recommended: no. It is how each band changes, with no block and no tab. Fairly sure.
3. **Two levels of motion, or three?** Recommended: three. Full, calm and still. The device's reduced motion gives
   calm. Fairly sure.
4. **Does zoom by hand stay under reduced motion?** Recommended: yes. Only zoom by the product stops. It changes the
   words of `view_motion_safe`. Fairly sure.
5. **Should every edit leave a trace?** Recommended: yes, for about four seconds, as Phosphor did. A preset may turn
   it off. Guessing on the time.
6. **How should one screen change to another?** Recommended: keep the selection in place and cross-fade the rest. No
   full morph. Guessing.
7. **Should a proposal be stepped through like a story?** Recommended: yes, with the same controls, and never by
   itself. Confident.
8. **Should there be one speed for everything?** Recommended: yes. Slow, usual and fast, saved in the preset. Fairly
   sure.
9. **Which keys?** Recommended: decide in step 2, after listing what Space and the arrows do today. Guessing.
10. **Should the glides slow towards the one second of the studies?** Recommended: no. Keep them short, scale them by
    distance, and give stories a slower pace. Fairly sure.
11. **Should history be scrubbed?** Recommended: yes, in the changes view, after the found graph exists. Fairly sure.
12. **Should a person be able to write motion in a block?** Recommended: no. Story keeps its pace. Nothing else is
    written. Fairly sure.
13. **What are the moves called?** Recommended: fly, glide, open and fold, arrive and leave, trace, step and flow.
    "Transition" stays for a process, as `hybrid_transitions` uses it. Guessing.
14. **Should the budgets be measured before step 2?** Recommended: yes, on this Mac and one phone. About 2 days.
    Fairly sure.

## Decided by the owner on 1 Dec 2026

Roger, 1 Dec 2026, asked whether to accept all fourteen recommendations: "Yes, all 14". So each question above
takes its recommended answer.

- **1. Option.** Option B: one motion table, one driver and one set of controls.
- **2. A band?** No. Motion is how each band changes, with no block and no tab.
- **3. Levels.** Three: full, calm and still. The device's reduced motion gives calm.
- **4. Zoom by hand.** It stays under reduced motion. Only zoom by the product stops. The words of
  `view_motion_safe` change to say so.
- **5. Traces.** Every edit leaves a trace for about four seconds. A preset may turn it off.
- **6. Screen to screen.** The selection keeps its place and the rest cross-fades. No full morph.
- **7. Proposals.** A proposal is stepped through like a story, with the same controls, and never by itself.
- **8. Speed.** One speed for everything: slow, usual or fast, saved in the preset.
- **9. Keys.** Decided in step 2, after listing what Space and the arrows do today.
- **10. Glide length.** Glides stay short and scale by distance. Stories get a slower pace.
- **11. History.** History is scrubbed in the changes view, after the found graph exists.
- **12. Motion in a block.** No. Story keeps its pace, and nothing else is written.
- **13. Names.** Fly, glide, open and fold, arrive and leave, trace, step and flow. "Transition" stays for a process.
- **14. Budgets.** Measured before step 2, on this Mac and one phone, in about 2 days.
- **15. Setting motion directly.** A Motion group in Settings and a quick switch on the card's bar. Roger, 1 Dec 2026: "Yes, add it".
