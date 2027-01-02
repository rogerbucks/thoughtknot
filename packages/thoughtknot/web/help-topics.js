// What the help says (#3496): short topics, each a few steps. All of it is in the app, so it needs no connection.
// To add one, give its words, other words a person may type for it, and maybe the screens it suits and its action.

import { wordsFor } from './words.js';

/* eslint-disable thoughtknot/words-in-a-list -- this is the word list: `words` below makes it from these */
/** `at` lists the screens it is offered on first. `run` is an action that does it, or 'write', 'find' or 'layout'. */
export const HELP_TOPICS = Object.freeze([
  {
    id: 'write',
    title: 'Write a note',
    also: 'new create add make start text note notes',
    steps: [
      'Press New note. Inside your notes, press Add.',
      'Give it a name, and write.',
      'Save it. It is in All notes.',
    ],
    at: ['notes', ''],
    run: 'write',
  },
  {
    id: 'find',
    title: 'Find a note again',
    also: 'search lost where look open note notes',
    steps: [
      'Press Search, or {search}.',
      'Type a word you remember. It looks in names and in the text.',
      'Choose the note.',
    ],
    at: [''],
    run: 'find',
  },
  {
    id: 'otherRecords',
    title: 'See plans, goals, risks and bills in Notes',
    also: 'other records kinds money spend decisions questions references people missing not shown topic empty',
    steps: [
      'Open a topic in Notes.',
      'Press the number of other records under its name.',
      'Open a kind, such as Risks. A double press on one opens it.',
    ],
    at: ['notes', ''],
  },
  {
    id: 'document',
    title: 'Read a note as one page',
    also: 'document page report article contents headings numbers print read',
    steps: [
      'Open a note that holds other notes, press Layout and choose Document.',
      'Each group is a heading. With three or more, a list of contents comes first.',
      'To number the headings, press Layout and look under On the page.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'layout',
    title: 'Change how notes are laid out',
    also: 'layout view grid list canvas map table columns chart arrange look note notes',
    steps: [
      'Open a note that holds other notes.',
      'Press Layout, the button that says List, Grid or Canvas. On a phone, press Tools first.',
      'Choose one. It is kept for you as a change. The three dots on the tab have Save view and Put it back.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'side-bar',
    title: 'Get around with the side bar',
    also: 'sidebar side bar tree topics groups navigate back up parent where am i fold hide width wider outline',
    steps: [
      'The side bar lists what is in the topic. Press a name to go there, and its arrow to see what is inside.',
      'Back goes the way you came. Up goes to where the note is kept.',
      'Drag its edge to make it wider. ⌘ \\ or Ctrl \\ folds it away and brings it back.',
    ],
    at: ['notes'],
  },
  {
    id: 'navigate',
    title: 'Get around on a phone',
    also: 'navigate back up above beside inside linked tree pins tools search foot bottom bar mobile iphone',
    steps: [
      'Press Navigate at the foot of the screen.',
      'Press the note you want: above, beside or inside this one, or linked to it.',
      'For everything, press Full tree and pins.',
    ],
    at: ['notes'],
  },
  {
    id: 'groups',
    title: 'Group and pin notes in the side bar',
    also: 'group section rename move order sort drag pin pinned favourite favorite star bookmark side bar',
    steps: [
      'Press New group under the topic, and type its name.',
      'Drag a note onto a group, or press the three dots beside it, then Move to.',
      'The three dots also have Rename, Move up, Move down and Pin to the side bar.',
    ],
    at: ['notes'],
  },
  {
    id: 'views',
    title: 'Save a view, and switch between them',
    also: 'view views tab tabs table rows board calendar chart saved save layout filter sort draft change put back rename icon emoji hidden',
    steps: [
      'Each tab of a note or a data table is a view: the same items, with their own layout, filter and sort. Press + to add one.',
      'Change what you like. It is kept for you, and a dot on the tab says so. The saved view stays as it was.',
      'Press the three dots on the tab. Save view keeps the change, Save as new view keeps both, and Put it back drops it.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'checklist',
    title: 'Tick things off',
    also: 'checklist to do todo task tasks tick done shopping progress list finish complete',
    steps: [
      'Open a note that holds other notes, press Layout and choose Checklist.',
      'Press the box before an item when it is done. It moves to the end, and the top says how many are done.',
      'To add more, type in the last line and press Enter.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'flashcards',
    title: 'Learn with flashcards',
    also: 'flashcards flash cards learn study quiz revise revision exam test remember memory',
    steps: [
      'Open a note that holds other notes, press Layout and choose Flashcards. The name of each is on the front.',
      'Press Turn over to see the rest.',
      'Know it puts a card aside, and Again keeps it. Bring them back starts over.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'boxes',
    title: 'Sort ideas into named boxes',
    also: 'boxes swot strengths weaknesses pros cons business model canvas now next later sort quadrant',
    steps: [
      'Open a note that holds other notes, press Layout and choose Named boxes.',
      'Below the layouts, choose SWOT, Pros and cons, or boxes of your own.',
      'Drag each item into a box, or choose the box in the menu of the item.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'matrix',
    title: 'Compare risks or priorities in a matrix',
    also: 'matrix risk likelihood impact effort value priority eisenhower quadrant grid compare',
    steps: [
      'Open a note that holds other notes, press Layout and choose Matrix.',
      'Below the layouts, choose Risk, Priority, or two fields of your own.',
      'Drag each item into its cell. That sets its two fields.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'causes',
    title: 'Find what causes a problem',
    also: 'cause and effect fishbone ishikawa root cause why reasons problem',
    steps: [
      'Name a note after the problem, add the causes to it, press Layout and choose Cause and effect.',
      'Drag each cause into a group, or choose the group in the menu of the item.',
      'Below the layouts, you can rename, add and delete the groups.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'compare',
    title: 'Compare a few things side by side',
    also: 'side by side compare versus options choose decide difference',
    steps: [
      'Open a note that holds the things to compare, press Layout and choose Side by side.',
      'Below the layouts, choose the two to four that you want to see.',
      'Press a value to change it. The rows that differ are marked.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'amounts',
    title: 'Turn numbers into a picture',
    also: 'scatter blocks by size treemap dashboard totals plot graph chart numbers amounts kpi',
    steps: [
      'Give the items in a note a number field, such as a cost. Show fields in the three dots at the top brings the fields in sight.',
      'Press Layout and choose Dashboard, Scatter or Blocks by size.',
      'Below the layouts, choose which number it goes by. For a data table, "A bar for" adds up each group.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'planned-end',
    title: 'See what is later than planned',
    also: 'planned actual late slipped delay baseline schedule compare gantt',
    steps: [
      'Give the items in a note a date field for the day that they were planned to end.',
      'In the Schedule layout, press the line that says which dates it goes by.',
      'Under Compare with the planned end, choose that field. A mark shows the planned day, and the words say how late it is.',
    ],
    at: ['notes'],
  },
  {
    id: 'line-chart',
    title: 'Show numbers over time',
    also: 'line chart trend graph month burndown progress time history total',
    steps: [
      'Give the items in a note a date, and an amount if you want one.',
      'Press Layout and choose Chart. Below the layouts, press Line over time.',
      'Choose the date, and if each point is one month or all so far. It can count the items too.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'flow-chart',
    title: 'Show where money or time goes',
    also: 'flow sankey chart bands money time energy budget from to cash',
    steps: [
      'Give the items in a note an amount, and a field for what it goes to, such as a type.',
      'Press Layout and choose Chart. Below the layouts, press Flow.',
      'Choose what it flows from and to. Each band is as wide as its amount.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'hill',
    title: 'Show how far each job is',
    also: 'hill progress status percent how far shape up',
    steps: [
      'Open a note that holds your jobs, press Layout and choose Hill.',
      'Drag a job along the hill. Up the hill is working it out, and down is making it happen.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'links',
    title: 'See how things link together',
    also: 'mind map network graph connections relations links brainstorm ideas loop centre middle',
    steps: [
      'Open a note that holds other notes, press Layout and choose Mind map or Network.',
      'Drag an item onto another one to link the two, or choose Link to in its menu.',
      'In a mind map, choose Put in the middle in the menu of an item to see what links to it and from it.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'save-this',
    title: 'Save something where you need it',
    also: 'save this saved here frozen copy date snapshot keep as it is now pointer shortcut bookmark keep higher level topic picture file table view',
    steps: [
      'Press the three dots on a tab or beside a note in the side bar, then Save this. An item has it under More.',
      'Type a name, and choose where to keep it.',
      'It is listed there in the side bar, and shows what is there now. For a copy with its date, press Keep it as it is now.',
    ],
    at: ['notes'],
  },
  {
    id: 'view-in-note',
    title: 'Show a saved view in another note',
    also: 'embed insert view filter place shown here table board inside words text two filters same',
    steps: [
      'In the words of a note, type / and choose the note or topic to show.',
      'Press it once, press More, and choose one of its saved views.',
      'It shows what is there now. To change something, open it from there.',
    ],
    at: ['notes'],
  },
  {
    id: 'data-from',
    title: 'Show what is in another note or table',
    also: 'data from source view other note same items twice report dashboard linked table reference',
    steps: [
      'Press + beside the tabs, then Data from, and choose the note or the table.',
      'It opens as a new view. Its layout, filter and order are its own.',
      'What is in it stays where it is. An item that you add here goes in that note.',
    ],
    at: ['notes'],
  },
  {
    id: 'live-list',
    title: 'Make a list that fills itself',
    also: 'live records goals outcomes risks issues situations saved search query automatic smart list report',
    steps: [
      'Press + beside the tabs, then Data from. Under Records, choose a kind, such as Goals or Risks.',
      'Choose one topic or all of them. New records of that kind show in the view by themselves.',
      'A change that you make here, such as another status, is made in the record itself.',
    ],
    at: ['notes'],
  },
  {
    id: 'strategy',
    title: 'See your strategy',
    also: 'goals outcomes map banded map hill situations risks records objectives plan my own copy trace',
    steps: [
      'Press Strategy at the top of the side bar. Its Map tab opens as a Banded map, with tabs for the hill, situations and records.',
      'Hover or focus any card on the Banded map to trace its connecting lines. Click selects it, and double-click or Enter opens it.',
      'You can try another layout, filter or order. Press Make my own copy to keep your changes.',
    ],
    at: ['notes'],
  },
  {
    id: 'scores',
    title: 'See how far an outcome is, and why',
    also: 'score percent progress target outcome specs show me why calculation average scorecard',
    steps: [
      'Open Strategy and press Scores.',
      'Press a score to see what it was worked out from. Press a part to go further down.',
      'A goal needs its progress. A target needs a number for now, and one for what it has to be.',
    ],
    at: ['notes'],
  },
  {
    id: 'app-screens',
    title: 'See all your plans, risks and sources',
    also: 'strategy dashboard today overview plan governance references watchers screens workload priorities calendar timeline decisions library',
    steps: [
      'In the side bar, press Strategy, Dashboard, Plan, Governance, References or Watchers. Dashboard, Plan and Governance show once there is something in them.',
      'The tabs show the same records in other ways. What you change there is changed in the record itself.',
      'Press Make my own copy for one that you can set up your own way.',
    ],
    at: ['notes'],
  },
  {
    id: 'set-up-watchers',
    title: 'Set up a watcher',
    also: 'watch monitor alert signal feed check automatic news run turn on off',
    steps: [
      'Open Watchers in the side bar and press Set up watchers.',
      'Press one to change its name, to turn it on or off, or to run it now.',
      'What it finds is on the Watchers screen.',
    ],
    at: ['notes'],
  },
  {
    id: 'add-source',
    title: 'Add a source with its text',
    also: 'reference capture letter statement email document evidence paste cite',
    steps: [
      'Open References in the side bar and press Add a source.',
      'Give it a title and paste the words in it. The rest can wait.',
      'It is not checked until you check it. One that is there already is not added twice.',
    ],
    at: ['notes'],
  },
  {
    id: 'work-back',
    title: 'Work back from a goal',
    also: 'plan deadline critical path prerequisites blocked start by late first next step',
    steps: [
      'Open Strategy and press Work back. It shows what is held up, and what to do next.',
      'Choose one goal to see the day that each thing has to start by. You can try another date, and it is not saved.',
      'Press a step at the foot to add it to your work.',
    ],
    at: ['notes'],
  },
  {
    id: 'draft-goals',
    title: 'Draft goals from your notes',
    also: 'mission generate suggest risks questions research checked',
    steps: [
      'Open Strategy and press Draft goals. It lists a goal for each note that you checked, and a risk for each open question.',
      'Press one to leave it out, then press Add. They are drafts until you check them.',
    ],
    at: ['notes'],
  },
  {
    id: 'what-if',
    title: 'Try other numbers in a what-if',
    also: 'what if scenario sandbox simulate difference numbers compare plan estimate',
    steps: [
      'Press Add, then What-if. It opens as a small table.',
      'Fill in what something is now, what it could be, and how many times it counts.',
      'The difference is worked out, with the total at the foot. It stays until you delete it.',
    ],
    at: ['notes'],
  },
  {
    id: 'start-page',
    title: 'Choose what opens first',
    also: 'start page home default landing opening screen launch first note strategy pin',
    steps: [
      'In the side bar, press the three dots of a note or a topic. In a note, use the menu of a tab.',
      'Press Open here at start. It is pinned to the side bar too.',
      'Until you choose, Strategy opens, once you have a goal, an outcome or a risk.',
    ],
    at: ['notes'],
  },
  {
    id: 'overview',
    title: 'See a topic from further away',
    also: 'overview zoom out level above birds eye pictures thumbnails map whole topic groups links lines',
    steps: [
      'Open a topic, press Layout and choose Overview. Each note is a small picture, in the box of its group.',
      'Press - to zoom out. At the end of it you see the level above, and + takes you back in.',
      'Drag a picture to another group to move it. Press Links to hide or show the lines.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'overlap',
    title: 'See what tags have in common',
    also: 'overlap venn diagram circles both common shared tags',
    steps: [
      'Open a note that holds other notes, press Layout and choose Overlap.',
      'Below the layouts, choose two or three tags.',
      'Drag an item to where the shapes overlap to give it both tags.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'canvas',
    title: 'Put things anywhere on a canvas',
    also: 'canvas map whiteboard infinite endless free place reading order see all zoom mindmap',
    steps: [
      'Open a note that holds other notes, press Layout and choose Canvas.',
      'Drag items anywhere. It has no edges. To see all of it, press Fit.',
      'To see or change the order it is read in, press Layout and look under Reading order.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'lines',
    title: 'See how things on a canvas are linked',
    also: 'lines links arrows connections connect connectors route network relation missing linked canvas map',
    steps: [
      'Open a note that shows as a canvas. A line goes between items on it that are linked, dashed until the link is checked. Items inside a group have none.',
      'Press a line to see what it stands for. Drag it to lead it another way, and press Automatic to give it back.',
      'Under the toolbar it says how many linked items are not here. Press that to add them. Layout can hide all lines.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'tidy',
    title: 'Tidy up a canvas',
    also: 'tidy auto layout arrange align line up distribute space spacing grid cluster hierarchy mess untangle canvas map',
    steps: [
      'Open a note that shows as a canvas, press Layout and look under Tidy up the canvas.',
      'Choose a way. Items keep their size, and drawings go along with what they are over.',
      'To tidy only some, select them first. Undo puts everything back.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'board',
    title: 'Sort things into lanes on a board',
    also: 'kanban lanes status stage drag move tasks to do doing done trello plan',
    steps: [
      'In a note that holds others, press Layout, then Board. Options, then Group, chooses the lanes.',
      'Drag an item to another lane. Its field or tag changes with it.',
      'To start a note in a lane, press the lane or an item in it, then the + button.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'dates',
    title: 'See things on a calendar or a schedule',
    also: 'month day week date due gantt plan project bars timeline start end',
    steps: [
      'Open a note that holds other notes, press Layout and choose Calendar or Schedule.',
      'Drag an item to another day, and its date changes. A schedule shows how long each one takes.',
      'To choose which date it goes by, press Options.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'inside',
    title: 'Put a note inside another',
    also: 'nest folder container group move organise organize note notes',
    steps: ['Open the note that will hold it.', 'Press Add.', 'Name a new note, or find one you already have.'],
    at: ['notes'],
  },
  {
    id: 'loadFolder',
    title: 'Bring in notes and files you already have',
    also: 'import load upload folder obsidian markdown word excel photos existing move copy',
    steps: [
      'Press Load a folder, say where it goes, and choose the folder on your computer.',
      'Look at the list of what will come in, and press Load. Your own files stay as they are.',
      'To take it all out again, open Load a folder and press Undo this load.',
    ],
    at: [''],
    run: 'app.load-folder',
  },
  {
    id: 'replaceFile',
    title: 'Put a newer file in the place of an old one',
    also: 'replace update swap new version photo picture sound video document earlier old file history back',
    steps: [
      'Select the file in the note, open its menu and press Replace the file.',
      'Choose the newer file. The name, the comments and the links of the item stay.',
      'To see or put back the earlier one, press History of this in the same menu.',
    ],
    at: ['notes'],
  },
  {
    id: 'exportAll',
    title: 'Save a copy of everything',
    also: 'export download take out archive zip markdown csv leave move files my notes note',
    steps: [
      'Open Save a copy of everything, and choose Research or Private.',
      'Look at what will be in it, and save it. The copy is not protected, so keep it somewhere safe.',
      'Your browser puts one ZIP file in your downloads. Open it, and begin with Read me first.',
    ],
    at: [''],
    run: 'app.export-all',
  },
  {
    id: 'present',
    title: 'Show a note as slides',
    also: 'present presentation slides slideshow deck powerpoint talk full screen show note notes',
    steps: [
      'Open the note and press Present at the top. On a phone it is under Tools.',
      'Go on with the arrow keys or the buttons at the foot. Each part of the note is a slide.',
      'Press Esc to stop.',
    ],
    at: ['notes'],
    run: 'note.present',
  },
  {
    id: 'hierarchy',
    title: 'Show what belongs under what',
    also: 'hierarchy tree org chart family outline banded map organisation parent child trace',
    steps: [
      'Open a note that holds other notes, press Layout and choose Hierarchy.',
      'Choose Top down, Left to right, Outline, or Banded map. In Banded map, hover or focus a card to trace its connecting lines.',
      'Drag an item onto another to put it under that one, or press the small button beside it to fold away what is under it.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'draw',
    title: 'Draw on your notes',
    also: 'pen ink sketch handwriting picture note notes',
    steps: ['Open your notes.', 'Press Draw, the pen.', 'Draw. Press it again to stop.'],
    run: 'note.draw',
  },
  {
    id: 'pivot',
    title: 'Add things up by two fields',
    also: 'pivot total sum count average cross table budget money numbers',
    steps: [
      'Open a note that holds other notes, press Layout and choose Pivot.',
      'Choose what goes down, what goes across, and what to add up.',
      'Press a number to see the items behind it.',
    ],
    at: ['notes'],
    run: 'layout',
  },
  {
    id: 'column',
    title: 'Rename a column',
    also: 'rename column field table heading name change kind',
    steps: [
      'In a table, press the heading of the column.',
      'Press Rename, type the new name and press Enter.',
      'The name changes on every note that has this field. Name and Checked keep theirs.',
    ],
    at: ['notes'],
  },
  {
    id: 'data-table',
    title: 'Bring in a large table',
    also: 'data spreadsheet excel csv file import paste rows columns numbers list note notes',
    steps: [
      'In a note, type / and choose New table. Paste the cells there, or press Choose a file.',
      'Check what the app understood, and press Make the table.',
      'Press a heading to sort, filter or add up. Press Undo if it is not right.',
    ],
    at: ['notes'],
  },
  {
    id: 'text-table',
    title: 'Join cells in a table of text',
    also: 'merge merged cells split table rows columns words note notes',
    steps: [
      'While you type in a note, type / and choose Table for text.',
      'To change it later, press the table. It opens in a window.',
      'Press a cell, then Join across or Join down. Split takes it back.',
    ],
    at: ['notes'],
  },
  {
    id: 'undo',
    title: 'Undo a mistake',
    also: 'back wrong revert changes history redo note notes',
    steps: [
      'In your notes, press {undo}.',
      'Or press More, then Undo. On a phone, press Tools first.',
      'To go back several changes, press Undo or redo several, and pick how far.',
    ],
    run: 'note.history',
  },
  {
    id: 'history',
    title: 'See who changed something, and why',
    also: 'history log versions earlier assistant ai audit when put back old one',
    steps: [
      'In your notes, press More, then History. On a phone, press Tools first.',
      'Press a change to see who made it, when and why. Something that moved shows as a picture.',
      'Press Put the old one back if you want it the way it was.',
    ],
    at: ['notes'],
    run: 'note.history',
  },
  {
    id: 'changes',
    title: 'Check what an assistant changed',
    also: 'review approve accept reject baseline waiting tracked changes two versions',
    steps: [
      'Open your notes, and press Review. The button shows when a change by an assistant waits for you.',
      'Read one change at a time, and press Keep or Undo it.',
      'Until you decide, every other place that uses the note shows it as it was before.',
    ],
    at: ['notes'],
    run: 'note.review',
  },
  {
    id: 'reasons',
    title: 'See why a note says what it says',
    also: 'how we got here reason source evidence companion side by side explain where from',
    steps: [
      'Open the note. The reasons are beside it, and on a phone you press Why? under the words.',
      'Press a line to see its reason, or press a reason to see its line. Confirmed means that its exact words are in a source that you checked.',
      'To add one, press More, then Add a reason. More also has where to show them, or to turn them off.',
    ],
    at: ['notes'],
    run: 'note.reason',
  },
  {
    id: 'since',
    title: 'See what changed since something was frozen',
    also: 'freeze frozen update stay newest version older date decision what changed since',
    steps: [
      'What is shown inside a note can be frozen on a date. It says Frozen, and the date.',
      'When there is something newer, press What changed? beside the date. You see each change, and why.',
      'Then press Update to the newest, or stay on the date. If you stay, it asks again only after another change.',
    ],
    at: ['notes'],
  },
  {
    id: 'bin',
    title: 'Get back something I deleted',
    also: 'bin trash restore recover lost removed gone note notes',
    steps: [
      'Open your notes, and press More. On a phone, press Tools.',
      'Press Bin, near the end.',
      'Put back what you need.',
    ],
    run: 'note.bin',
  },
  {
    id: 'review',
    title: 'Go through what is new',
    also: 'review inbox waiting check approve accept dismiss snooze note notes',
    steps: [
      'Open Review.',
      'Start with the first one. Accept it, snooze it or dismiss it.',
      'Stop when you like. The rest will wait.',
    ],
    at: ['btnReview', 'btn-view-review'],
    run: 'go.review',
  },
  {
    id: 'checked',
    title: 'What “Checked” means',
    also: 'official trust not checked assistant ai tick approve note notes',
    steps: [
      'What an assistant writes starts as not checked.',
      'Read it. If it is right, tick Checked.',
      'Only you can tick it.',
    ],
    at: ['btnReview', 'btn-view-review'],
  },
  {
    id: 'bigger',
    title: 'Change how the app looks',
    also: 'bigger smaller round square corner look design theme icon emoji lettering text size font large zoom read see eyes accessibility contrast note notes',
    steps: [
      'Open Settings, then Appearance.',
      'Choose the Text size, Corners, Lettering and Icons.',
      'Accessibility view, below it, has stronger colours and bigger buttons.',
    ],
    run: 'app.settings',
  },
  {
    id: 'language',
    title: 'Write dates and numbers my way',
    also: 'language region format date day month number comma decimal money currency time zone clock calendar units ai culture note notes',
    steps: [
      'Open Settings, then Language & Region.',
      'Change what you like. It shows at once, and nothing stored changes.',
      'To let AI know how you write, turn on Tell AI my language and formats.',
    ],
    run: 'app.settings',
  },
  {
    id: 'less',
    title: 'Show less on screen',
    also: 'busy focus calm overwhelmed simple too much adhd quiet hide note notes',
    steps: [
      'Open Settings, then Appearance.',
      'Turn on Less on screen.',
      'Press Show everything when you need the rest.',
    ],
    at: [''],
    run: 'app.settings',
  },
  {
    id: 'swipes',
    title: 'Use swipes on a touch screen',
    also: 'swipe gesture touch finger flick slide phone tablet turn off note notes view tab',
    steps: [
      'Swipe sideways over a list, a table or a page to go to the next view. The tabs do the same.',
      'On a phone, swipe up on the bar at the foot for Navigate, and down on the top of a panel to close it.',
      'To turn them off, open Settings, then Appearance, and look for Swipes.',
    ],
    at: ['notes'],
    run: 'app.settings',
  },
  {
    id: 'remind',
    title: 'Get a reminder',
    also: 'remind nudge notify alert bell later snooze quiet time to-do todo note notes',
    steps: [
      'In your notes, press More, then Still to do. On a phone, press Tools first.',
      'Press the bell beside a to-do, and choose when.',
      'Quiet time holds reminders back. It is in Reminders and quiet time.',
    ],
    run: 'app.reminders',
  },
  {
    id: 'keys',
    title: 'Use the keyboard',
    also: 'shortcuts keys hotkeys note notes',
    steps: ['{search} finds or does anything.', 'Press ? to see every shortcut.'],
    run: 'app.keys',
  },
  {
    id: 'print',
    title: 'Print or share a page',
    also: 'pdf paper publish export report note notes',
    steps: ['Open Publish.', 'Choose what goes on the page.', 'Press Print. You can save it as a PDF there.'],
    at: ['lensPublisher', 'btn-view-publisher'],
    run: 'go.publish',
  },
  {
    id: 'problem',
    title: 'Something went wrong',
    also: 'problem bug error fault crash broken stuck log support fix note notes',
    steps: [
      'Press Copy problem report, here or in Settings.',
      'Paste it to whoever helps you.',
      'It says what failed and where. It never says what you wrote.',
    ],
    run: 'app.problem',
  },
  {
    id: 'check',
    title: 'Is everything working?',
    also: 'check test health working backup database job watcher broken safe',
    steps: [
      'Press Check my app, here or in Settings.',
      'Each line says Works, Needs you or Not tested.',
      'A line that needs you says what to do.',
    ],
    run: 'app.check',
  },
  {
    id: 'safe',
    title: 'Where my notes are kept',
    also: 'private safe security encrypted backup cloud passphrase data note notes',
    steps: [
      'On your own computer, in an encrypted file.',
      'Private notes have a passphrase of their own, and never reach an assistant.',
      'Make a backup in Settings, under Notes and backup.',
    ],
    run: 'app.settings',
  },
  {
    id: 'workspaces',
    title: 'Keep the notes of a client apart',
    also: 'workspace vault client confidential separate wall switch new assistant sign in',
    steps: [
      'Press the name at the top, then New workspace.',
      'Notes, search and links of one never reach another. An assistant uses only the ones that you give it.',
      'One sign-in opens all of them in this browser, so lock your screen when you walk away.',
    ],
    run: 'app.workspaces',
    needs: 'app.workspaces',
  },
  {
    id: 'spaceKey',
    title: 'Open my workspaces on another Mac',
    also: 'recovery key lost stolen new computer workspace save password manager',
    steps: [
      'Press the name at the top. While the key is not saved, a card there says Save the key.',
      'Keep it in a password manager or on paper, away from this Mac.',
      'It is for research notes. Private notes have a recovery key of their own, which you got when you set them up.',
    ],
    run: 'app.workspaces',
    needs: 'app.workspaces',
  },
  {
    id: 'moveNote',
    title: 'Move a note to another workspace',
    also: 'copy send transfer workspace vault client topic',
    steps: [
      'Open the note, and press More. On a phone, press Tools. Then press To another workspace.',
      'Pick the workspace, then Copy or Move.',
      'The copy is checked before anything goes in the Bin, and you can undo it there.',
    ],
    needs: 'app.workspaces',
  },
  {
    id: 'set-up-private',
    title: 'Set up a locked vault',
    also: 'private lock start new passphrase recovery key vault notes first',
    steps: [
      'Open Settings, then Security, and press Set up Private.',
      'Choose a passphrase, and type it twice.',
      'Save the recovery key in your password manager. You see it only this once.',
    ],
  },
  {
    id: 'forgot',
    title: 'I forgot a passphrase',
    also: 'recovery key lost password reset locked unlock vault',
    steps: [
      'In the browser app, press Unlock Private, then Use the recovery key.',
      'Give the recovery key from when you set up private notes, and a new passphrase.',
      'Without the passphrase and the recovery key, nobody can open them.',
    ],
  },
  {
    id: 'objectives',
    title: 'Park an objective behind prior missions',
    also: 'objective objectives horizon waiting prerequisite depends on unlock promote mission future next',
    steps: [
      'Open Strategy, and press + Add Objective under Horizon Objectives.',
      'Choose the missions or goals it waits on under Choose prerequisites, or type their names or codes in Depends On.',
      'Once every prerequisite is marked done, press Promote to Mission to turn it into an active mission.',
    ],
    at: ['lensMission'],
  },
  {
    id: 'finance-calc',
    title: 'See live finance rollups and what-if plans',
    also: 'finance rollup rollups cashflow spend assets contracts what-if scenario stress lean ongoing one-off show me why',
    steps: [
      'Press + beside the tabs, then Data from. Under Finance rollups, choose Cashflow projection, 12-month spend, Assets & net equity, or Contracts & expiry.',
      'Switch between Base, Stress (+15%), and Lean (-15%), or type numbers into Ongoing % and One-off % to test a what-if plan.',
      'Press Show me why to see the calculation breakdown, totals, and whether each source row is checked.',
    ],
    at: ['notes'],
  },
]);

const words = Object.fromEntries(
  HELP_TOPICS.flatMap(({ id, title, also, steps }) => [
    [`${id}Title`, title],
    [`${id}Also`, also],
    ...steps.map((step, i) => [`${id}Step${i + 1}`, step]),
  ]),
);
const say = wordsFor('helpTopics', words);

/** The topics in the user's language. `keys` has how the shortcuts are written on this keyboard. */
export const readTopics = (keys) =>
  HELP_TOPICS.map(({ id, steps, at = [], run = null, needs = null }) => ({
    id,
    at,
    run,
    needs,
    title: say(`${id}Title`),
    words: say(`${id}Also`),
    steps: steps.map((_, i) => say(`${id}Step${i + 1}`, keys)),
  }));

/* eslint-enable thoughtknot/words-in-a-list */

/** What a question asks about, without the words that every question has, such as “how do I”. */
const ASKING =
  /^(?:how|do|does|did|i|is|are|it|can|could|where|what|why|when|which|me|you|get|want|need|there|make|a|an|the|my)$/i;
export function askedFor(query) {
  const all = query.trim().split(/\s+/);
  const rest = all.filter((word) => !ASKING.test(word.replace(/\W+$/, '')));
  return (rest.length > 0 ? rest : all).join(' ');
}

/** The few that suit a screen, by the id of its button, or 'notes'. */
export function topicsFor(topics, place, most = 3) {
  const own = topics.filter(({ at }) => at.includes(place));
  const usual = topics.filter((one) => one.at.includes('') && !own.includes(one));
  return [...own, ...usual].slice(0, most);
}
