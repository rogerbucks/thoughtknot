# Reminders and quiet time

For #3498. Not yet reviewed by Roger: he tries it in TEST. A reminder is a nudge that the user asked for, and never one that
the app thought of.

| Question             | Answer                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| What can have one?   | A to-do in a note or a comment, a note to look at again, and the review inbox. One each                      |
| Who can set one?     | Only the user. An assistant can't see, set or change them                                                    |
| When does it start?  | Never, until the user turns reminders on                                                                     |
| Where does it show?  | On a card in the app. Outside the app only if the user turns that on as well                                 |
| What can I do?       | Open it, put it off (later), or turn it off. Only a tick in the note says that a to-do is done               |
| What is quiet time?  | From one time to another, every day. What falls due in it waits, and shows together on one card at the end   |
| Whose clock?         | The time zone in the user's region settings, else the one of the device                                      |
| Where is it kept?    | In the vault that holds the note. The settings are in the research vault                                     |

## Rules

- A to-do that is ticked, or a note in the Bin, does not remind. If it comes back, so does its reminder.
- A reminder keeps no words. It finds its to-do again each time, so words that were made private never show in one. If the
  to-do was rewritten, the reminder names the note only.
- A private note's reminder never leaves the private vault. Outside the app it says only that a reminder is due, and in the
  app its words show only in the private notes.
- Nothing goes through a cloud or push service. A Mac shows it through its own notifications, sent by the ThoughtKnot server
  on that Mac. Another device can show it only while ThoughtKnot is open there.
- While the private vault is locked, its reminders wait. On the Mac the server still knows the times until it restarts.

## Code

`web/reminder-times.js` has the times and quiet time, for the server and both apps. `src/reminders.mjs` keeps them,
`src/reminder-notices.mjs` tells the Mac, and `web/reminders.js` is the window and the card.
