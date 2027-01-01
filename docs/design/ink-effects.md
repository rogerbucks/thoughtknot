---
title: 'Drawings: animate, paint and tidy. Design rules'
status: approved by Roger on 31 December 2026 (built so far: Tidy, Paint, and the first steps of Animate)
issue: '#3402, #3401, #3400'
scope: how drawings, photos, text, video and sound are animated and presented, and how a drawing is painted and tidied
---

# Animating a drawing and other items

A drawing can appear, disappear, change and move in parts, at the times the user picks. Photos, text, video and sound
share the same timeline, bars, groups and presenting controls. A drawing can also be painted, and tidied from rough to
neat. This page holds every rule needed to build it as mocked up.

**Locked.** Roger approved the mock-up and these rules on 31 December 2026. Build to them. Changing one needs his word, and
then this page and the code change in the same pull request. The storage plan is a technical choice that can be corrected if
a test proves it wrong, as long as nothing on screen changes.

| Issue | What it builds                                  | Can start                     |
| ----- | ----------------------------------------------- | ----------------------------- |
| #3400 | Tidy                                            | After step 4 of #3337 (#3398) |
| #3401 | Paint: background, fill, front to back, colours | After step 4 of #3337 (#3398) |
| #3402 | Animate and present                             | After step 1 of #3345         |
| #3408 | Search and lists show the note, not its pieces  | Now                           |

**The rule above all others: an effect never changes the drawing.** Every stroke keeps its id, order, direction and
points. Take the effects off and the drawing is exactly as it was. The only edits that change ink are drawing, moving
or resizing it, tidying it, posing a frame, and deleting.

## Decisions

"Roger" means he asked for it or ruled on it. "Approved" means Claude proposed it, it was in the mock-up, and he approved it as
part of the whole.

| Decision                                                                                                                | From     |
| ----------------------------------------------------------------------------------------------------------------------- | -------- |
| A stroke, several strokes or a named part can appear and go at chosen times                                             | Roger    |
| Draw on and Rub out can overlap, and work at different ends of the same stroke                                          | Roger    |
| Faded travels along the stroke like Rub out, end first. It is not an all-over fade                                      | Roger    |
| Restyle, Move, Morph and the timing options are included as well as Draw on and Rub out                                 | Roger    |
| No **More** button. All settings for the pressed bar are in one place                                                   | Roger    |
| That place is a side panel on a desktop, and under the bar's own row on a phone, where it scrolls                       | Approved |
| Presenting plays by itself or on each press, and either can loop                                                        | Roger    |
| Those settings can be set before starting and changed while presenting                                                  | Roger    |
| A quick **Restart** button goes back to the beginning                                                                   | Roger    |
| Changes made while presenting last for that showing only                                                                | Approved |
| Several effects on the same strokes can be one bar                                                                      | Roger    |
| An element can have frames, such as a running man                                                                       | Roger    |
| Frames work as a flip-book: add a frame, change the pose, see the poses before and after faintly                        | Approved |
| Frames can be filled in between (**Smooth**), off by default                                                            | Approved |
| The mock-up of all of this, with combined bars and frames, on 31 December 2026                                          | Roger    |
| Joints: bend points on a line and pins between lines, so a dragged hand bends the arm                                   | Roger    |
| Groups can work on the main timeline or have their own                                                                  | Roger    |
| A group starts on the main timeline. It gets its own to loop, or to play when pressed                                   | Approved |
| Speed is set by time, not "poses a second". It can also follow the length of the bar                                    | Roger    |
| **Fits the bar** is where it starts. **Steady** keeps the time of each pose                                             | Approved |
| Each bar has its own play, pause and rewind                                                                             | Roger    |
| Photo, text, video and sound can be part of an animation                                                                | Roger    |
| One row an item, the same effects where they make sense, and groups that mix types                                      | Approved |
| A row can be renamed                                                                                                    | Roger    |
| Rename by double-clicking the name. Enter or Escape saves, and Undo takes it back, as in #3337                          | Approved |
| The length of the animation can be set                                                                                  | Roger    |
| It ends with the last bar unless a length is set                                                                        | Approved |
| An item can be moved by dragging it. The corner dot and the arrow keys were approved                                    | Roger    |
| Pressing an item that has its own timeline shows just that timeline. Everything on the page can still be picked         | Roger    |
| From there, play the whole drawing or just that item                                                                    | Roger    |
| A group can have its own timeline and be on the main one at the same time                                               | Roger    |
| An animated group is a titled group (#3366) when it holds only whole items                                              | Roger    |
| Something in only one place is found through its note, not on its own. Groups and pieces of a drawing never are (#3408) | Roger    |
| Notes are always listed. An item in several notes, or in none, is listed itself (#3408)                                 | Approved |
| A drawing can be painted: backgrounds, filled shapes, and what sits in front                                            | Roger    |
| Backgrounds and fills are aware of dark and light                                                                       | Roger    |
| Eight paints, each a dark and light pair. A drawing can be locked to dark or light                                      | Approved |
| Rough ink can be tidied to look professional                                                                            | Roger    |
| Six ways to tidy, with a slider, Compare, and the first drawing always kept                                             | Approved |

## Words used

| Word   | Meaning                                                                                    |
| ------ | ------------------------------------------------------------------------------------------ |
| Stroke | One line of ink, from pen down to pen up. Its **start** is where the pen went down         |
| Part   | A named list of strokes, such as "the arrow". A part made by adding an effect names itself |
| Effect | One change to one part, with a start time and a length                                     |
| Bar    | What the timeline shows: one effect, or several effects on the same part joined together   |
| Frame  | One pose of a part. Only one frame of a part shows at a time                               |
| Limb   | One line across all the frames of a part, such as the left arm                             |
| Joint  | A bend point on a limb, or a pin that ties the end of one limb to a place on another       |
| Group  | Parts, items and other groups kept together. It picks, moves and changes as one            |
| Clip   | The single bar that stands for a group's own timeline, a video or a sound                  |
| Item   | Anything on the timeline: a part of a drawing, a photo, text, a video or a sound           |
| Run    | One pass through an effect. Repeats and "there and back" add runs                          |

## The effects

| Effect  | What it does                                         | Own settings                                                                                                   |
| ------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Draw on | The strokes appear                                   | Edge (Sharp, Faded, Even), how much (10% to 100%)                                                              |
| Rub out | The strokes go                                       | The same                                                                                                       |
| Restyle | Colour, thickness and strength change                | Colour or "its own colour", thickness (0.5× to 5×), strength (10% to 100%), Edge                               |
| Move    | The part slides, changes size or turns               | Slide, size (10% to 400%), turn, straight or along a drawn path, face the path                                 |
| Morph   | The part turns into another shape                    | Circle, square, star, heart, tick, or another part of the drawing. For another part: goes there, or stays here |
| Flip    | Plays the part's frames                              | Speed, rounds, direction, Smooth. Only for a part with frames, which can't also Morph                          |
| Zoom    | Goes closer inside a photo or a video                | How close (110% to 500%), and towards the middle, left, right, top or bottom                                   |
| Motion  | Starts, stops or changes the speed of a moving style | Starts, Stops, slowly, medium, fast. The rules are in [note-page.md](note-page.md), Movement                   |

### Settings every effect has

| Setting        | Choices                                                                 | Starts as                                                                                      |
| -------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Starts         | At a time, With another effect, After another effect                    | At the playhead                                                                                |
| Takes          | Length of one run, 0.1 s or more                                        | Draw on and Rub out: 0.5 s + 0.25 s a stroke, 0.8 to 2.5 s. Restyle, Move: 1.2 s. Morph: 1.4 s |
| Repeat         | 1 to 20 runs                                                            | 1                                                                                              |
| There and back | Off or on. Flip has Direction instead                                   | Off                                                                                            |
| Pace           | Steady, Smooth. Also Springy for Move and Morph                         | Steady for Draw on, Rub out and Flip. Smooth for the rest                                      |
| Order          | As drawn, Last first, All at once, My order (press the strokes in turn) | Draw on: As drawn. Rub out: Last first. The rest: All at once                                  |
| Start from     | Start, Middle or End of each stroke. For Draw on, Rub out and Restyle   | Rub out: End. The rest: Start                                                                  |
| Pause between  | 0 to 1 s between strokes                                                | 0                                                                                              |

Restyle starts with Edge set to Even. With another effect, and After it, follow that effect when it moves. An effect can
never follow itself through a chain. If the followed effect is taken off, the follower stays at its current time.
Dragging a follower to a new time stops it following.

### Ready-made effects

Each is built from the effects above and can be opened and changed. The first two, Pop in and Fly away come as one combined bar.

| Name             | Built from                                                                           |
| ---------------- | ------------------------------------------------------------------------------------ |
| Show for a while | Draw on, wait 2 s, Rub out                                                           |
| Travel through   | Draw on, and Rub out from the start in drawn order, beginning 40% of the way through |
| Pulse            | Move to 125% size in 0.4 s, there and back, 3 times                                  |
| Wiggle           | A 10° rock each way, 0.6 s, 3 times                                                  |
| Highlight        | Restyle to a bright colour at 2× thickness, there and back                           |
| Pop in           | A fast Draw on, all at once, with a Springy Move from nothing to full size in 0.9 s  |
| Fly away         | Move off and turn 20° in 1.4 s, with an Even Rub out over the last second            |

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
- **Speed** has two ways of working:

| Speed                    | What the user sets                              | What a longer bar does                 |
| ------------------------ | ----------------------------------------------- | -------------------------------------- |
| Fits the bar (starts so) | Rounds in the bar. The time of each pose shows  | Plays slower. The rounds stay the same |
| Steady                   | How long each pose shows, or one round, or both | Plays more whole rounds, at one speed  |

- Each pose can show for 0.02 s to 10 s, in steps that grow with the time. **Slower ½×** and **Faster 2×** halve or double the
  speed over the same length of bar, by changing the rounds where that comes out whole.
- **Direction** is Forward, Back, or Both. Back plays from the last frame to the first and ends on the first. Both goes
  there and back in each round.
- With Smooth on, each limb moves towards itself in the next frame. A limb with joints swings: the angle and length of each
  piece are blended, not its points, so arms and legs never shrink half way. A limb missing from the next frame jumps.
- Draw on, Rub out, Restyle and Move apply to whichever frame is showing. Each frame shares the time out on its own.

### Reduced motion

Each run goes straight to its end result when it starts. Flip shows its last pose. Nothing travels, springs or loops on
screen.

### Worked examples for tests

Two straight strokes drawn left to right in one part. A is 100 long and B is 300 long. Each number is the share showing.

| Effects                                                                                                                     | Expected                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Draw on, 0 to 4 s, as drawn                                                                                                 | A, B at 0.5 s: 0.5, 0. At 1 s: 1, 0. At 2.5 s: 1, 0.5. At 4 s: 1, 1                              |
| The same, set to 50%                                                                                                        | At 4 s: 1, 0.33                                                                                  |
| The same at 100%, pause between 1 s                                                                                         | A done at 0.75 s. B starts at 1.75 s and is done at 4 s                                          |
| Draw on 0 to 2 s and Rub out 1 to 3 s, all at once, both from the start                                                     | At 1 s the first half shows. At 2 s the second half. At 3 s nothing                              |
| Draw on 0 to 2 s from the start, Rub out 1 to 3 s from the end, all at once                                                 | At 1.2 s: first 60%. At 1.5 s: first 75%. At 2 s: first 50%. At 3 s: 0                           |
| Rub out 0 to 2 s, Faded, all at once, from the end                                                                          | At 1 s: start 1, middle 0.49, end 0                                                              |
| Move 100 right, 0 to 1 s, Steady, there and back, twice                                                                     | At 0.5 s: 50. 1 s: 100. 2 s: 0. 3 s: 100. 4 s: 0                                                 |
| Group, own timeline, Loop × 3 from 1 s. Inside: move 100 right in 1 s, Steady. On the group: move 40 down, 1 to 3 s, Steady | Right, down at 0.5 s: 0, 0. 1.5 s: 50, 10. 2.25 s: 25, 25. 3.5 s: 50, 40. 4 s and after: 100, 40 |
| The same group with Rub out on the group, 2 to 3 s                                                                          | Share showing at 1.5 s: 1. 2.25 s: 0.75. 3.5 s: 0, though the inside still plays                 |
| Limb 0,0 to 50,0 to 100,0 with a bend in the middle. Its end is dragged to 60,0                                             | The bend goes to 30,40 (or 30,-40 if it usually bends that way). Both pieces stay 50 long        |
| The same limb, dragged to 200,0, out of reach                                                                               | It points at the hand and stays 100 long                                                         |
| Wiggle of 10°, 0 to 1 s                                                                                                     | At 0.25 s: 10°. 0.5 s: 0°. 0.75 s: -10°. 1 s: 0°                                                 |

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
- **Each bar has its own controls** at the top of its settings: rewind, play or pause, a slider for the place in the bar, and
  loop. They play that bar's stretch of time with everything else in place. Rewind runs back at four times the speed, and
  a second press jumps to the start. The pressed bar also has play and pause on it when it is wide enough. A clip has the
  same controls. Looping here is for checking the work and is not saved.
- If one effect in a bar follows another bar, the whole bar moves with it.

## Frames

- **Flip-book** on any picked strokes makes them frame 1, copies them to frame 2 and opens frame 2.
- **Add frame** puts a copy after the current frame, so only the change needs drawing. **Delete** removes a frame, never
  the last one. **Preview** plays them at 10 a second. **Before, after** shows the neighbours faintly.
- On a line without joints, dragging near an end moves that end, and the other end stays put. Closed shapes move as a whole. The pen adds to the frame being shown.
- **Play them on the timeline** adds a Flip bar at 0.1 s a pose.
- Picking a stroke in a frame picks the whole part.
- While a frame is being edited, moves are ignored, so the pose is where it was drawn.
- A running man is a Flip and a Move in one bar.

### Joints

| Joint | How it is made                                  | What it does                                                |
| ----- | ----------------------------------------------- | ----------------------------------------------------------- |
| Bend  | Press **Joints**, then press a knee or an elbow | The limb bends there. Each piece between joints stays rigid |
| Pin   | Press where lines meet                          | The end of one line is carried by the other                 |

- **Find them** looks for sharp corners in any frame, and ends that touch another line. Pressing a dot takes it off.
- Joints belong to the limb, not to a frame. Marking a joint once marks it in every frame, and a copied frame keeps it.
- A bend is stored as a place along the line, from 0 to 1. A pin is stored as two limbs and a place on each. Neither
  changes the ink.
- When several lines meet, the line that already carries others is the one they are pinned to. Failing that, it is the one
  most lines touch, and then the longest. A line can be carried by only one other, and never in a circle.
- **Dragging a hand or foot:** the pinned end stays put and every piece keeps its length. Out of reach, the limb points at
  the pointer. Pieces beyond the point being held turn with the piece before them. A straight limb bends the way it bends in
  the other frames.
- Whatever is pinned to a line moves with it. Dragging the head leans the body, and the arms go too.
- Dragging the middle of the body moves everything pinned together. With Shift held, a line stretches as if it had no joints.
- Dots show only while frames are being edited, and never while playing or presenting.

## Groups

- Pick two or more parts or items and press **Group**. Groups can hold groups. Something can be in only one group.
- A group takes the same effects as a part, apart from Morph and Flip. They apply to it as a whole, on top of what its parts
  are doing: places and turns add up, and sizes and how much is showing multiply. For colour, the group's own effect wins.
- The first press on the page picks the group, the next picks the part, and the next the single stroke. If the group has its
  own timeline, the first press also opens that timeline.
- A group belongs to its note. It is never listed or counted as an item of its own (#3408).
- **Ungroup** keeps everything in it, and keeps the group's own effects playing.

### Main timeline, or its own

The setting is called **Inside runs on**, because it is only about what is inside. The group itself is always on the main
timeline too. A bird flaps on its own looping timeline while the whole bird flies across on the main one.

| Timeline          | On the main timeline                                  | Use it for                                 |
| ----------------- | ----------------------------------------------------- | ------------------------------------------ |
| Main (starts so)  | Its parts are rows under it, which can be folded away | Most groups. There is one clock to follow  |
| Its own: Once     | One clip. Stretching the clip changes the speed       | A scene worked out on its own, then placed |
| Its own: Loop     | One clip, showing its rounds                          | Flapping wings, a turning wheel            |
| Its own: On press | A mark, with no place in time                         | Something the audience can set off         |

- **Opening it.** Press it on the page, double-click its clip, or use **Open it**. Only that group's rows show, on a ruler
  starting at 0. Pressing its name or its clip in the main rows only picks it, so that the clip can be changed there.
- **The page stays live.** Nothing is dimmed or moves when it opens. The rest of the page waits at the main time reached, and
  the group stays where the main timeline had put it, at the same moment of its own. If it was hidden at that time, it shows
  where it was drawn.
- **Anything can still be picked.** Pressing something outside the group goes to the timeline that thing is on, and picks it.
  **Main**, the back arrow or Escape also go back to the main timeline.
- **Two ways to play.** The first button plays only this group. **Play all** plays the whole drawing from the main time
  reached, while the rows stay on this group and its playhead follows. Pausing keeps both times in step. Space plays the
  group, and Shift with Space plays all.
- An effect put on the open group itself goes on the timeline above, at the main time reached, and that timeline shows.
- Its length is where the last bar inside it ends, plus a pause between rounds if one is set.
- Loop has the same two speeds as Flip. Here Steady is where it starts, and stretching the clip adds whole rounds.
- Before its clip, a group shows its first moment. After it, its last.
- Switching to its own timeline, and back again, keeps everything at the same moment. Going back plays it once.
- An effect can only start with or after another on the same timeline.
- While presenting, a group set to On press shows a small play mark. Pressing it plays it, whatever the main timeline is
  doing. Pressing anywhere else still means Next, or Pause.

These are the settings #3345 gives a note inside a note. Use one set of names and one piece of code for both: Once is
Follow, On press is Own play button. **Take a turn** is not needed inside a drawing, because an effect can start after another.

## Photos, text, video and sound

Each is an item with its own row and icon. It uses the same passes as ink, with its box or its words cut into the 60 cells.

| Item  | Show and Hide                                           | Also                           | Its own settings                                         |
| ----- | ------------------------------------------------------- | ------------------------------ | -------------------------------------------------------- |
| Photo | Wipe, Soft wipe or Fade. From the left, middle or right | Dim, Move, Zoom                | None                                                     |
| Text  | By word, Soft, or Together                              | Colour (along the words), Move | The words                                                |
| Video | As for a photo                                          | Dim, Move, Zoom                | Starts from, stops at, speed, and what a longer bar does |
| Sound | Fade in, Fade out                                       | Nothing else                   | Starts from, stops at, volume, mute, rounds              |

- **A video or sound has a clip, exactly like a group with its own timeline:** Once, Loop or On press, before and after rules
  included. Its effects sit on the row beside the clip, so a film can fade in before it starts.
- Stretching a video's clip trims it, or changes its speed if the user picks that. A sound is only ever trimmed or looped,
  because a change of speed changes how it sounds.
- Fades multiply with the volume. Sound is heard only while something plays, never while dragging the playhead or rewinding.
- **A group can mix types.** A photo and the ink drawn on it can move as one. So groups belong to the note, not to one
  drawing. The rule in #3337 that a photo, a drawing or a video holds nothing still stands: the group holds them.
- Items sit behind ink until front-to-back order is built. See "Painting".
- Quieter music under speech, captions, and files kept on the device follow #3345. They are not in the mock-up.
- Still to design: bringing in a live list row by row, and moving a source to a passage.

## Placing and resizing

- **It uses #3398's move and size, not a second version.** Free placing works in layouts where items sit freely, and in a
  drawing's own full view. In a layout that sets the places, such as List, dragging an item reorders it as #3398 says.
- **Every drag has a button.** #3398's Move and Resize buttons do the same for anyone who can't drag.

- **Drag to move.** A photo, text or video moves straight away. Ink must be picked first, because a drag over ink that is not
  picked draws a ring around strokes. Several picked things, or a group, move as one.
- **This is not the Move effect.** Dragging changes where the item sits for the whole animation, and its effects come with it.
  A Move effect goes somewhere during the animation, and is dragged only while its bar is open.
- If the item is turned or sized by an effect at that moment, it still follows the pointer exactly.
- **The corner dot resizes** and keeps the shape. Text changes its letter size. Ink keeps its thickness.
- **Keys.** Arrows move by 1, and by 10 with Shift. Plus and minus resize. Comma and full stop go from stroke to stroke. A run
  of quick presses is one step of Undo.
- A new item goes where it covers the least, and is picked, ready to drag. A message says so.
- Moving a part with frames moves every frame. Magnets and lining up come from #3398 and #3400.

## Painting

**Paint** is offered when ink is picked, and **Background** when nothing is. On a phone both open under the timeline's top bar.

| Paint | Dark      | Light     | Paint | Dark      | Light     |
| ----- | --------- | --------- | ----- | --------- | --------- |
| Sky   | `#1c4468` | `#c3e2fb` | Rose  | `#5a2440` | `#fbd5e4` |
| Grass | `#1b4d31` | `#c4e8c6` | Lilac | `#3b2d66` | `#e2d8fc` |
| Soil  | `#4f3722` | `#ead2b6` | Grey  | `#334155` | `#dde5f0` |
| Sunny | `#5f4a14` | `#fde7a8` | Paper | `#0f172a` | `#ffffff` |

- Every pen colour has a contrast of at least 3:1 on every paint in both themes. The lowest measured is 3.2. A test keeps it so.
- **Background:** None, Plain, or Fade from a top colour to a bottom one. It covers the whole drawing area.
- **Fill** is for closed shapes, where the gap between the ends is under 12% of the length. For an open one the app says why,
  and offers Join up. The outline can be hidden once there is a fill.
- **A fill follows its outline.** It moves, turns, sizes and morphs with it, and dims with it. It appears over the last 40% of
  Draw on, and is the first thing to go in Rub out. Restyle changes the outline only.
- **To the front, To the back, Forward, Backward** move what is picked. Forward and Backward go past the next thing it overlaps,
  so every press can be seen, and a named part is passed as one. If there is nothing to pass, the app says so.
- New ink goes on top. Front-to-back order is never the order the strokes were drawn in, so effects play the same.
- Pressing anywhere inside a filled shape picks it, and the one in front wins.
- **Colours follow** the theme, or are always dark, or always light, for this drawing only.
- A drawing nobody has painted looks exactly as it does now, in both themes.
- A background goes behind the words of the note it is on, never over them. A fill is part of the drawing, so it covers words
  only where the user draws it over them.

**Built so far (#3401):** Fill with the eight paints, and the outline shown or hidden, in the Style panel of a drawing and of a
pen. To the front, Forward, Backward and To the back, in the panel that also lines things up, and with the keys `]` and `[`,
with Shift for all the way. Background, and colours that stay dark or light, in the options of a note and with the key `B`.

- A background is behind all of a note, also behind its words and items, and a note inside another one can have its own. It
  comes in the place of what the theme has there. The full view of a drawing shows it too, and so does a printed copy.
- On a paint, the app's own colours for words stand out more: they are mixed with black in light, and with white in dark.
  A test keeps each at 4.5:1 on every paint, in every theme.
- Always dark or always light goes for the whole note and what is in it, and for the app's own bars it does not.

- A fill is part of the pen: `fill` and `rim` beside the texture and the tip. So it is copied, split, joined, undone and
  kept in the user's own pens like those, and needs no row of its own.
- For an open line the panel says why nothing shows. **Join up** there opens Tidy with Join up
  chosen, so it can be compared and kept as always. A gap that is too large for a fill is also too large for Join up by
  itself, so this one closes up to 60% of the size. A half circle is more open than that, and gets no button. Not in the frames of a flip-book, which have no Tidy.
- A press on a line comes before a press in a filled shape, unless that shape is in front of the line.
- A drawing goes in front of, or behind, the other drawings on the same item, page or words. In the full view, the lines that
  are picked go past the other lines of that drawing.
- The place of a drawing is the time it came there, and that of a line is its number. Only what the user moved has a number of
  its own, between two others: `front` for the drawing and `fronts` for its lines, in its `properties_json`. So new ink is on
  top without anything else being written, and `seq`, which effects play by, stays as it is.
- A part that is split off stays right on top of the drawing it came from. Joined lines look as they did.

## Tidying

**Tidy** is offered when ink is picked, and **Tidy all** when nothing is. It is never automatic, and runs on the device.

One exception, approved by Roger on 31 December 2026: a pen can be set to smooth or shape each line as it is drawn, with
**As I draw** in [pen-styles.md](pen-styles.md). It starts on Free, so nothing is tidied until the user picks it, and the
first drawing is kept as below.

| Option       | What it does                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Smooth       | Evens out the wobble. The ends, or a closed shape's size, stay as they were. It never closes a gap, so writing stays readable                             |
| Straighten   | Finds the corners and draws straight lines between them. Within 14° of level or upright, it becomes so. A stroke with more than eight sides is left alone |
| Make a shape | Tries a circle or oval, a box and a triangle, and takes the closest. Within 20% of round it becomes a true circle. An open stroke is straightened         |
| Join up      | Closes a small gap in a shape, up to a fifth of its size, or takes a loose end to the stroke beside it. Only the last 30% of the stroke bends             |
| Line up      | Two strokes or more: the same height and even gaps, along the way they already run. Much longer strokes, such as a rail, are left alone                   |
| Even pen     | The middle thickness of those picked. Colours stay, because they come from one set                                                                        |

- **How much** runs from 0 to 100% and shows at once. At 0 nothing has changed. Straighten and Make a shape start at 90%, the
  others at 100%.
- Options can follow one another. Each starts from the last result and is one step of Undo. Moving its slider is part of it.
- **Compare** draws the first drawing over the tidied one as a thin dashed line. **My drawing** brings it back for what is
  picked, in the place and size it has now.
- A stroke keeps its id, start, direction and number of points, so effects, frames and joints still fit.
- Rubbing out part of a tidied stroke lets go of its first version, because the two no longer match. Undo brings both back.
- Photos, text, video and sound are left alone. Turning handwriting into typed text is a different job.
- **As built:** Tidy opens the full view with its panel beside the drawing. What is tried is saved as one step with **Keep**, or when
  the user goes on to something else. **Tidy all**, for every drawing of a note at once, is not built yet.

### Worked examples for tests

| Given                                                     | Result                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Any option, at any amount                                 | Same ids, order and number of points in every stroke                            |
| A wobbly ring 88 wide and 80 high, Make a shape, 100%     | A circle, as wide as it is high                                                 |
| Five posts at uneven gaps with one rail, Line up, 100%    | The first and last post keep their place, with even gaps. The rail is unchanged |
| Pens of 3, 5 and 7, Even pen, 100%                        | All 5                                                                           |
| Three options, a move of 40 right, then My drawing        | The first drawing exactly, 40 to the right                                      |
| Hills, then the sun drawn on top. The sun, Backward, once | Behind both hills, which are one part. Draw order is unchanged                  |

## How long it lasts

| Ends                          | What happens                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| With the last bar (starts so) | The ruler shows some room after the last bar, and grows as bars are added or dragged |
| At a set time                 | From 1 s to 10 minutes. It plays to that time, even after the last bar               |

- It is opened by pressing the time beside Play, which also shows the full length.
- The end can't come before the last bar, and a message says so. With **Stretch bars to fit** on, every bar moves and changes
  speed to match the new length. Sounds keep their speed.
- When the length is set, bars can't be dragged past the end.

## The timeline screen

| Place                | Desktop                                                                 | Phone                                                                         |
| -------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Nothing picked       | Side panel: the three steps, All strokes                                | One line of help above the rows, All strokes                                  |
| Group or clip picked | Side panel: its timeline or clip settings, then the effects             | Only its row shows, with the same settings beneath                            |
| Strokes picked       | Side panel: the effects, ready-made effects, name, pick more, flip-book | The same above the rows. Ready-made opens as a menu                           |
| A bar pressed        | Side panel: everything about that bar                                   | Only that bar's row shows, with its settings beneath, scrolling, and **Done** |

- One row for each part or item, and for each group.
- The bar above the rows never puts words over a button. On a narrow screen words go first, then the full length.
- Messages show at the top of the page, so they don't cover what was just placed.
- **Names.** Double-click a name to type over it, or press F2. On a phone, press a picked name again. Enter, Escape or pressing
  elsewhere saves, and Undo takes it back. A name left empty stays as it was.
- **Add to the page** offers a photo, text, a video or a sound when nothing is picked.
- A grey shape behind the bars shows how much of the part is showing. Bars that overlap stack.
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
- By itself, playing ends 0.6 s after the last effect, or at the set length. With Loop on, it waits 1 s and starts again.
- Pressing the drawing means Next, or Pause and Play. Keys: arrows and Space for next, back, play and pause, R or Home for
  Restart, L for Loop, Escape to leave.

## Storing it

Settled on 31 December 2026 against the code on `main` at `edc5ead`. No new table or column, and nothing stored is converted.
The storage rules in #3337, section 15, apply. The oldest app that can open the vault stays the same.

| What                                                         | Where                                                                                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| An effect                                                    | One `timeline_cues` row on the note's track. `at_ms` is its start and `duration_ms` is one run                                  |
| What it does, its part, its settings and its bar             | One new allowed key, `ink`, in that row's `props_json`, with a version number                                                   |
| What it follows                                              | The other cue's id and "with" or "after", inside `ink`. `at_ms` holds the result                                                |
| Parts, their order of strokes, frames, joints, groups, names | The note's own saved `view_overrides` row with owner `app:timeline`, as lists of ids                                            |
| How it presents, a set length, and Moments (#3345)           | The same row                                                                                                                    |
| A group's own timeline, and a video's or sound's clip        | The same row: start, rounds, speed, trim, volume and how it plays, by the group's or item's id                                  |
| An effect inside a group with its own timeline               | An ordinary cue on the note's track. `ink.clock` names the group, and `at_ms` counts from the start of the group's own timeline |
| Background, colours to follow                                | A `ground` and `tones` in the settings of the note (`app:options`), where its theme is                                          |
| Front-to-back order                                          | `front` and `fronts` in the ink item's `properties_json`, only for what the user moved                                          |
| Fill and hidden outline                                      | The pen of the line, in the ink item's `properties_json` (`pen` and `pens`)                                                     |
| The first version of a tidied stroke                         | A saved `view_overrides` row for the ink item, with owner `app:drawing`, by stroke id                                           |
| Tidied or moved strokes                                      | The stroke's own `ink_strokes` row, through `core-repo-drawings.mjs`                                                            |
| Frame 1                                                      | Ordinary strokes in the drawing                                                                                                 |
| Later frames                                                 | A saved `view_overrides` row for the ink item for each frame, with owner `app:drawing` and the name `frame/` and its id         |
| Photos, text, video and sound                                | The items the note already holds. Nothing about them is copied                                                                  |

This replaces the earlier plan in #3345 of one row per stroke with `stroke_progress`. One row per effect is needed because
an effect shares its time between strokes, so adding a stroke to a part must not mean rewriting many rows.

### What was decided, and why

1. **A row of its own for each owner.** Column settings already use a `view_overrides` row with owner `app:options`. A separate
   row means that changing a column and changing an effect never clash.
2. **A group's own timeline is not a track.** All of a note's effects are on the note's one track, and `ink.clock` says whose
   clock they run on. Moving a group between the two timelines then changes a value instead of deleting and adding rows, and
   an animation stays part of how this one note looks. A note inside a note is different: it keeps its own track, because it
   can be opened and played by itself (#3345).
3. **Groups.** A group of whole items is a titled group (#3366). One with parts of a drawing in it is kept in the
   `app:timeline` row, because a titled group can't hold part of a drawing. When a group changes from one to the other, its
   new id replaces the old one in its effects and clip, in the same step of Undo. What it looks like and how it plays
   doesn't change.
4. **Later frames are not ink of their own.** The first plan was one more ink item without an `annotates` link. A row beside
   the drawing does more with less: deleting the drawing, Undo, copies and emptying the bin take the frames along without a
   rule of their own, and lists, search and AI tools never see them. An older app shows frame 1 and leaves the rest alone.
   So the vault doesn't need to refuse older apps. Only the user can change these rows.
5. **The first version of a stroke** is not put in the ink item's `properties_json`, because that text is indexed for search and
   thousands of numbers would fill it.
6. **Colours.** Strokes keep their hex colour, as now. When a drawing's colours follow the theme, a hex that is one of the
   app's pen colours is drawn with its dark or light partner. Any other colour, and any drawing without this setting, is
   drawn as it is stored.
7. **Older ink.** Each stroke drawn on a note before drawings were joined up is an ink item of its own. Such strokes can be
   picked together as a part. Sketches in a quick note need ids for their strokes first (#3345).
8. **A stroke that is deleted.** It leaves its parts, frames, fills and order. Its effects stay while the part has any strokes,
   and Undo brings it all back. When its middle is rubbed out, the new pieces join the same parts. With frames, that is for
   the frame on the paper only, because each pose is drawn by itself.

### What the code does today

- `normalizeCuePropsJson` in `src/core-repo-timeline-cues.mjs` refuses any property outside a list. `ink` is in it, and is
  checked field by field. The player in `web/timeline-engine.js` skips a key it doesn't know.
- That player keeps one `stroke_progress` number for each stroke, and a later cue replaces an earlier one, so it can't hold
  two edges on one stroke. Build the new passes beside it, and keep the old properties working.
- `easing` accepts only five names. Pace therefore belongs inside `ink`.
- `target_node_id` is required, and a cue is left out while its target is deleted. When a part covers several items, the
  target is the note.
- A list of cues returns 1,000 unless asked for more, and 5,000 at most. Ask for all of them.
- Undo, the bin, export and backup already cover all the tables used here.

### Built so far

The engine (`web/ink-passes.js`), and Draw on, Rub out and Restyle for all the ink of an item, or for a whole drawing
(`web/ink-effect.js`, `web/note-ink-effects.js`). Each has its own settings in the timeline. Parts, picking single
strokes and My order came after that. Several in one bar came last.

- With the timeline open, a press on a line of the chosen drawing picks it, and more presses add lines. The numbered
  buttons in the panel do the same. New effects go on those lines. Pressing an effect picks its lines again.
- A part is `{ id, lines }` in the list `parts` of the note's `app:timeline` row, and `ink.part` names it. The same lines in
  the same order are one part. **As you picked them** is My order: the order of that list.
- The new pieces of a line that was cut join its parts. When lines go to another drawing, the effects on them go along, and
  one with lines in both drawings is on both. A part is all in one drawing.
- **Names of parts**: with lines picked, **Give them a name** keeps them as a part, `name` beside its `lines`. Its name is a
  button before the numbers, and one press picks its lines. An effect on it says the name instead of "2 lines". A part with a
  name stays when no effect is about it, and To the front and to the back pass it as one. **Take the name off** leaves the
  lines and effects. Naming is on the timeline, and not in the full view yet.
- **Starts** is At a time, With another effect or After another one: `follows` in `ink`, with the other cue's `id` and `how`
  (`web/ink-follow.js`). Any effect on the timeline can be followed, and all of it counts. The times are worked out
  when a change is saved, so everything that goes along is one step of Undo. A copy follows nothing.
  An effect with several parts starts as a whole, so one of them holds it.
- **Several in one bar** are the rows with the same `fx.id` (`web/ink-bars.js`). Over and under the settings of an effect are
  what is in its bar, what can be put in, Play this, shorter and longer for all of it, Split apart, Only this and Join with.
  Earlier and Later move one of them in the bar, which is its wait. Not built yet: a slider and loop for one bar, and
  dragging the end of a bar.
- **Move** is `kind: 'move'` with `dx`, `dy`, `size` and `turn`, `wave` for Wiggle and `grow` for from nothing
  (`web/ink-moves.js`). Slides are in the pixels that the ink was drawn in. While its effect is open, the box on the page
  shows where it goes (`web/note-ink-move-box.js`). The arrow keys, plus, minus, comma and full stop do what a drag does.
  Ink that moves goes over the edge of its item, unless that item scrolls.
  A way is stored as `path`: up to 60 places, counted from its start. It is drawn with one drag, or taken from another line
  of the drawing. `faces` turns the ink along it. A slide beside it still counts (`web/note-ink-way.js`).
- **Morph** is called **Change shape** on the screen (`kind: 'morph'`, `web/ink-morphs.js`). `shape` is a ready shape, or
  `lines`, and then `to` names the part with the lines and `here` keeps the ink in its place. Those lines have to be in the
  same drawing. If they are not there any more, nothing happens.
- The ready-made **Highlight** is called **Highlight ink**, because items have a Highlight too.
- **Ready-made** holds the seven effects in the table above. Each is one effect with one name, and its parts are chosen
  under it, so any of them can be changed.
- Presenting by effects is the way **Effects** in the Present panel (`web/note-show-effects.js`). It is there when the
  timeline has effects, and needs no moments. A press shows **A line**, **An effect** or **Everything**. The choices are
  kept as `present: { by, auto, loop, speed }` in the note's `app:timeline` row, and those made while presenting last for
  that showing. A press during play ends that step at once. Where the whole note is too small to read, such as a wide canvas on a
  phone, it goes to the item that the effect is on, and dims nothing. The longer wait of Loop is not built.
- An effect without a part is about every stroke of its target: all ink on that item, or one drawing.
- An effect that isn't understood in full does nothing and says so. So a newer version can add to `ink`, and an older app
  never plays a part's effect on the whole drawing.
- A chosen drawing shows faintly where an effect hides it, but not while it plays or while presenting.
- **Photos and words** have effects of their own: `item: true` in `ink`, with the item as the target, and `web/item-passes.js`
  and `web/note-item-effects.js`. Appear, Dim and Disappear are for any item already, so these are called **Wipe in**, **Wipe
  out** and **Go closer** for a photo, and **Word by word**, **Words go** and **Colour the words** for words. Edge is Wipe
  (sharp), Soft wipe (faded) or Fade (even), as for ink.
  Go closer (`kind: 'zoom'`, with `near` and `towards`) keeps the photo in its own box. Words are marked by the browser and
  not changed. In a browser that can't mark words, the box is wiped, and words keep their colour.
  A titled group, or any item with items in it, has Wipe in and Wipe out for all of it, with what is drawn on it.
  An older app does nothing with these. A video can be wiped like a photo. Video and sound clips are not built yet.
- **Groups** on the main timeline: `{ id, name, of }` in the list `groups` of the note's `app:timeline` row, with `of` the ids
  of whole drawings and items, and `ink.group` in an effect (`web/ink-groups.js`, `web/note-ink-groups.js`). The target of
  such an effect is the note. **Group with…** in the timeline puts things in, and **What is in it** changes that.
  A group can have Draw on, Rub out, Restyle, Move and the ready-made effects. A Move goes round one middle, also when what
  is in it has pictures of its own (`web/group-boxes.js`). Lines take their turns, and an item uses the whole time.
  What is chosen on the page stands for its group, unless **Only …** is pressed. **Ungroup** keeps the effects, and the row
  of the group stays in Details for as long as it has any.
  What is split off a drawing joins its group. A drawing on an item of the group goes with that item.
  **A group in a group:** `of` can have ids of groups too. A press on the page stands for the one round all of it, and the
  panel has a button for each group in it, and **Only …**. Something in another group goes in with all of that group.
  Taking one apart leaves what was in it in the group round it. Only one of them can have a timeline of its own, and all that is
  in that one runs on it. An older app leaves the groups inside out of what the larger one does.
  Not built yet: single lines in a group.
- **A group with its own timeline** (`web/group-clocks.js`, `web/note-group-time.js`, `web/note-group-clock.js`): `own` in the
  group is `{ how, at, rounds, pause, rate }`, with `how` as for a note inside a note: `follow` (once), `loop` or `press`.
  An effect on ink has the id of the group in `ink.clock`, and an older app does nothing with it. Any other look, such as
  Appear, has it as `clock` beside the look, and an older app plays that on the timeline of the note.
  Everything is worked out with one time for each clock, so what is done inside and to the whole group adds up.
  What is on a note inside a note plays its groups too, but shows no play mark for those that wait for a click.
  New effects on something in such a group run on its time, and those on the group itself on the timeline of the note.
  What joins or leaves the group goes along at the same moment. Taking the group apart plays the inside once.
  The clip can be dragged. Its speed, rounds and pause are in the panel. Not built yet: dragging the end of a clip, the
  second speed of Loop, and folding the rows of a group away. The Safari and Firefox engines have not been tried.
- **Frames** (`web/ink-frames.js`, `web/note-ink-frames.js`, `src/core-repo-frames.mjs`) are made in the full view of a drawing.
  A part has `frames`, the ids of its later frames in order. A line of a frame has its place, width, colour and pen, and
  `limb`: the id of the same line in the first frame that has it. Every change goes through `POST /ink/frames`, as one step of
  Undo. With the frames open, a change of frame 1 is for that pose only. On the note, moving or restyling the whole drawing
  takes the later frames along, and moving one line of it does not. All the lines of a flip-book stay in one drawing, so
  Split needs all or none of them, and Tidy and Split wait until its frames are closed.
  Dragging near an end moves that end. **Whole line**, **Its start** and **Its end** do the same for the arrow keys.
- **Joints** (`web/ink-joints.js`, `web/note-ink-joints.js`) are `joints` in the part: `bends`, a list of places for each limb,
  and `pins`, each with `of` (the limb that is carried), its `end`, and `to` and `at` for what carries it. The server refuses a
  limb with two pins, and a circle. A straight line has only its two ends, so it gets a point where it bends.
  Each dot has a button in the row under the frames, to take it off without pressing it. The arrow keys can move a bend too.
  To the front and to the back are for the whole drawing, so they are away while its frames are open.
- **Flip** is `kind: 'flip'` with `way`, `back`, `speed` and `smooth`, and is called **Play the frames** on the screen. It is
  there only for a drawing with frames, on all of the flip-book, and then Change shape is not. `duration_ms` is one round.
  A flip that is about to start again goes on smoothly from its last pose to its first. One with joints swings.
- The timeline calls a drawing "Drawing", with a number when the note shows several.

### Prove these first

Each is a test in the first pull request that stores that kind of thing. If one fails, stop and correct this plan. For
effects, all that apply have passed. They stay open here for paint, tidied strokes and frames.

- [ ] The version before opens a vault with effects, paint, tidied strokes and frames, saves a change to the note, and everything
      is still there in the new version.
- [ ] That version shows frame 1 only. So do thumbnails, exports, search previews and AI answers in the new version.
- [ ] Deleting, undoing, putting back and emptying the bin leave no effect, frame or first version behind, and lose none.
- [ ] An AI tool gets none of this from a private note, and can change none of it in a research one.

## Speed

- A timeline with 17 effects on 32 strokes stayed under 20 ms a frame in the mock-up. Joints, groups and other items have not
  been timed with large drawings.
- Work out the plan once when something is edited, not on every frame. A frame only looks up values.
- Use plain dashes for sharp edges, and masks only for soft ones.

## Build order

Each step lands in the Antigravity app and the browser app together, with its tests, and is useful by itself.

**Tidy and Paint don't need the timeline.** They can be built first, in either order, after #3398.

- Tidy (#3400): Smooth, Straighten and Even pen with the slider, Compare and My drawing. Then Make a shape, Join up and Line up.
- Paint (#3401): front to back, then fill, then background and colours.

**Animate (#3402)** needs step 1 of #3345, the timeline itself.

1. The engine: passes, timing, parts and storage, with the worked examples as tests. Draw on, Rub out and Restyle.
2. The editing screen: rows, names, bars, each bar's own controls, length, settings panel, picking, placing, undo.
3. Presenting: both ways of playing, looping, live settings and Restart.
4. Move, Morph and the ready-made effects.
5. Combined bars.
6. Photos and text: Show, Hide, Dim, Colour, Move and Zoom.
7. Groups, on the main timeline and then with their own, with the page live while one is open. Video and sound clips use the
   same code, with the sound rules in #3345.
8. Frames and Flip, then joints.

**Not in this version:** changing a fill, a background or the front-to-back order over time, bringing in a live list row by row,
and moving a source to a passage.
