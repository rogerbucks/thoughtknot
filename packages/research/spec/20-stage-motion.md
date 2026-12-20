---
covers: "Things that change stage glide to their new place, with the change said in words; reduced motion respected."
---

# 20. Stage motion

Things that move through steps, stages or states show the move. A thing that changes stage glides from where it was
to where it goes. A short note says the change in words.

## Standards that apply

- WCAG 2.2, 2.3.3 Animation from Interactions: motion can be turned off. The device setting and the app's Motion
  setting both turn it off.
- WCAG 2.2, 1.3.3 and 1.4.1: the change is said in words as well, so motion is never the only sign.
- WCAG 2.2, 4.1.3 Status Messages: the words are read out by a polite live region, without moving focus.
- CSS Media Queries 5, `prefers-reduced-motion`.
- The ThoughtKnot ethos rule on gliding: glide, never jump. A move by the person stops the glide.

## What has a stage

| Thing | Field | Where it moves today | Note says |
| --- | --- | --- | --- |
| .Plan row | `stage` (Backlog to Done) | Kanban columns | Moved to Doing |
| Item | `status` (trust label) | Spatial view bands, board colour | Now official |
| Capture | `state` | Inbox cards | Now Broken down: review |

Only things drawn with a `data-id` can glide or carry a note. .Plan list rows and questions do not yet. The
process views (state machine, workflow, pipeline) add their steps here when they are built.

## Rules

1. **Only a change of stage glides.** A thing glides only when one of the fields above changed since the last
   drawing. Other redraws move nothing.
2. **From where it was to where it goes.** The glide starts at the spot the person last saw. It ends at the new spot
   and lasts 420 ms, eased out.
3. **Only what the person was looking at.** A change made while another view, page or workspace was open does not
   glide. The new spot shows at once.
4. **A move by the person stops it.** A thing the person dragged does not glide back from where it started. Pressing
   anywhere ends every running glide at its end.
5. **Not too many at once.** Past 40 changes in one drawing, nothing glides. One note says how many things changed.
6. **Reduced motion.** When Settings, Motion is "Less motion", or it follows a device that asks for reduced
   motion, nothing glides. "Full motion" glides whatever the device says.
   The new spot shows at once, and the note still shows.
7. **The words.** Each changed thing gets a short note beside it for 4 seconds. The same words go to the live region.
8. **View only.** Motion never writes data, never changes sharing and never changes what export shows.

Current build: the motion layer wraps the main drawing step. It notes the spot of each element with a `data-id` before drawing. After
drawing, it moves changed ones back and glides them home. HTML uses the Web Animations API. SVG boxes tween their
`transform` attribute.

## Planned

- In state machine, workflow and pipeline views, a dot runs once along the transition taken, and the new state
  pulses.
- Replay steps through one thing's stage history from the journal and provenance.
