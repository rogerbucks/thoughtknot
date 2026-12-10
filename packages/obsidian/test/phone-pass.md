# The phone pass: about 20 minutes on an iPhone

This is the short list for a person with Obsidian on an iPhone. It is all the automated checks cannot do. Obsidian's
iPhone app cannot run in the iOS Simulator, so no machine here can run the real thing.

The rest of [device-checklist.md](device-checklist.md) is covered another way. Each item there ends with a line
`Checked by:` that names the test, or the step below, or says it is for the desktop. The tests that stand in for the
phone are in `test/mobile-phone-pass.test.js`. They run a phone-sized, touched browser with the plug-in loaded as it is
on Obsidian mobile.

Note the build, the phone, the date and anything that failed. Use the test vault's `Sample graph note` and `Long note`.

## Step 1: set up (1 minute)

- **Do:** put the build in the phone's vault, switch ThoughtKnot on, then turn on aeroplane mode.
- **You should see:** the graph in `Sample graph note` drawn as a card with a bar. Nothing asks for the internet.
- Covers: B-01, B-02, B-03.

## Step 2: read a note (2 minutes)

- **Do:** open `Long note` in reading view. Scroll until a graph card is near the foot of the screen. Tap a box.
- **You should see:** a sheet slides up at the foot over the card. The box sits above the sheet.
- **Do:** scroll the note. Press the arrow in the sheet's header, then press it again.
- **You should see:** the sheet stays put while the note scrolls. It shrinks to a bar and grows back.
- Covers: V-01, V-05, G-05, G-06.

## Step 3: fingers on the drawing (2 minutes)

- **Do:** in Live Preview, scroll the note down. Tap Zoom in on a card. Then drag one finger across a fitted drawing.
- **You should see:** the first tap zooms and the page does not jump to the top. One finger on a fitted drawing scrolls
  the note.
- **Do:** pinch out on the drawing, then drag one finger on it. Then swipe from the left edge on a fitted drawing.
- **You should see:** the pinch zooms and the finger pans, and neither slides Obsidian's side panel in. On a fitted
  drawing the swipe still opens it.
- Covers: Z-03, Z-11, Z-12.

## Step 4: full screen (1 minute)

- **Do:** press Full screen, then Close.
- **You should see:** the drawing fills the screen, with its buttons clear of the notch and the home bar. Close leaves.
- Covers: Z-06.

## Step 5: type in a card (2 minutes)

- **Do:** in Live Preview press Edit here on a card far down the note. Type a new line. Press Enter on a suggested word.
- **You should see:** the box stays where it is on screen. The drawing redraws as you type and the keyboard stays open.
  Enter takes the suggested word. The box is as tall as its text, with no empty space under it.
- Covers: P-10, I-01, I-02, I-03, I-04, I-05.

## Step 6: the sheets under your thumb (2 minutes)

- **Do:** in edit mode tap a box. Tap a property's icon, add a property, and make a list. Check that the keyboard never
  covers the field you type in.
- **Do:** also try Park for later, Make a view, and a note with a change set proposed.
- **You should see:** each opens as a sheet at the foot. Every field, icon and button is easy to hit with a thumb.
  The menu near the foot of the screen opens above its icon.
- Covers: I-08, I-09, I-13, I-16, I-18, I-19, W-04, D-03, R-01.

## Step 7: the edit pane (1 minute)

- **Do:** press Edit in pane.
- **You should see:** two tabs, Drawing and Text, with problems in a sheet at the foot. Nothing needs a hover.
- Covers: P-16.

## Step 8: hold and drag a box (1 minute)

- **Do:** in Live Preview hold a finger on a box for a moment, then drag it just below another box and let go.
- **You should see:** the box lifts with a shadow and its tooltip opens. The page does not scroll. The line says
  "Put ... beside ...". A swipe begun at once still scrolls the note.
- Covers: S-04.

## Step 9: light and dark (2 minutes)

- **Do:** look at a note with several drawings in the light theme, then the dark theme. Include a parked box, a misspelt
  link, a faded box after a tap, a coloured Look, a picture and each diagram type.
- **You should see:** every drawing reads well in both. Each card stands out. Colour never carries a meaning alone.
- Covers: V-06, V-12, W-03, D-01, F-01, E-02, K-02.

## Step 10: export and share (1 minute)

- **Do:** press Export on a card, choose PNG, then press Export it, then Share. Close the sheet without sharing.
- **You should see:** the share sheet opens with the image. After you close it the notice says "Not shared".
- **Do:** share a PNG and an SVG once each, and open them.
- **You should see:** the PNG is sharp. If an Android phone is to hand, one that cannot share saves into the vault.
- Covers: X-02, X-05, X-06.

## Step 11: settings (1 minute)

- **Do:** open Settings, then ThoughtKnot. Search the settings for "strictness". Add an AI model and use the key field.
- **You should see:** one page with a sentence for each option. The search finds it. The key is kept by name only.
- Covers: C-01, C-04, X-04.

## Step 12: VoiceOver (1 minute)

- **Do:** turn on VoiceOver. Move over a drawing, then a parked box, then play a path. Type a new problem in the pane.
- **You should see:** the drawing is read as sentences. A parked box reads "parked for later, overdue" if it is.
  Each path step is read. A new problem is announced and the focus stays in the text.
- Covers: A-02, D-02, T-02.

## Step 13: Reduce Motion (1 minute)

- **Do:** turn on Reduce Motion in iOS settings. Choose a linked thing, centre a radial drawing, and look at a graph
  with flow dashes and a picture that moves.
- **You should see:** things jump with no glide, and nothing moves by itself. Pictures start still.
- Covers: G-02, S-07, L-01, L-02, L-03, K-01, K-04.

## Step 14: wide and busy graphs (1 minute)

- **Do:** open a wide flow, a wide tree and a wide timeline. Pinch in on a drawing with a folded group. Turn on Fold groups.
- **You should see:** each fits top to bottom and is readable. A finger moves it only sideways, and up and down scroll
  the note. Link labels appear as you zoom in. A pinch on a table works like the network.
- Covers: E-03, E-05, M-02, M-08.

## Step 15: links, pictures and size (2 minutes)

- **Do:** tap a link to a note in a box's details, then go back. Tap a web address. Open a thing with a picture.
- **You should see:** the note opens in the same tab and Back returns to the graph as it was. A dialog says a web
  address leaves Obsidian. Emphasis and maths render in the details.
- **Do:** with the phone online, open a thing whose note holds a web picture.
- **You should see:** the picture shows only as a link, with a button to load it.
- **Do:** draw a 50-thing graph, then the graph of over 2,000 things.
- **You should see:** the first draws in under half a second. The big one shows its text and a banner, and the note
  still scrolls.
- Covers: H-02, H-03, H-05, H-08, H-10, H-12, V-09, V-10, V-11.

## Step 16: Lenses (3 minutes)

- **Do:** tap the Lenses icon in the ribbon. Read the Now lens, then add a Tag chip and remove it.
- **You should see:** the screen fills the tab in one column. Each card says why it is there. The chip narrows the
  notes and removing it brings them back.
- **Do:** switch Show as to Board. Change one card's status, then open its note.
- **You should see:** the board scrolls sideways with a finger. The note holds the new status.
- **Do:** press Save lens and give it a name.
- **You should see:** a note of that name appears under Lenses/.
- Covers: N-01, N-02, N-03.
