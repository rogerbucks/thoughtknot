/* ---------- the standard, as data ---------- */
var CAP=12, FRESH_DAYS=30;
var ENF={enforced:['ok','Enforced'],helps:['link','Helps'],built:['gov','Built in'],manual:['neu','Manual'],notneeded:['neu','Not needed'],partial:['todo','Partly']};
var RULES=[
 [1,'High','Never present your own mapping as official.','\u00a75','enforced','Relationships start as "my link". Only your Confirm click makes anything official.'],
 [2,'High','Flag anything unverified.','\u00a75','enforced','New items and findings start as "not checked". The count line shows what is left.'],
 [3,'High','Verify against the owner\'s source.','\u00a75','helps','Verify runs a search for the owner\'s source. You confirm.'],
 [4,'High','Keep the As of date and versions current.','\u00a75','enforced','Confirming stamps the as-of date. "Ready to share?" fails when it is older than '+FRESH_DAYS+' days.'],
 [5,'High','Label own suggestions.','\u00a75','enforced','Items carry a "my suggestion, not a standard" tag.'],
 [6,'Medium','Names first, codes after.','\u00a75','enforced','Name and code are separate fields, shown as Name (CODE). A check flags names that look like codes.'],
 [7,'Medium','Use the subject\'s own vocabulary.','\u00a78','manual','The review prompt asks the reviewer to look for it.'],
 [8,'Medium','No arrows or numbers implying order unless the source defines one.','\u00a74','enforced','A check flags order words on relationship labels. The map has no numbering.'],
 [9,'Medium','Keep the top-down structure.','\u00a72','built','Overview first, then map, data and research.'],
 [10,'Medium','Add every new page to the navigation and drill-down cards of every page that may show it: an internal page appears only in internal navigation and on the root\'s list of internal pages.','\u00a73','notneeded','Navigation is generated.'],
 [11,'Medium','Page links only.','\u00a73','notneeded','Views route by hash. There are no element anchors.'],
 [12,'Medium','Keep the colour meanings.','\u00a75','built','Green official, blue my link, orange not checked or to do, purple governance. One legend.'],
 [13,'Medium','Plain English, scannable, executive level.','\u00a70','manual','The review prompt asks for it, and research answers are capped at 60 words.'],
 [14,'Low','Log follow-ups on .Plan, remove when done.','\u00a77','helps','Review findings go to the Plan in one click. Done rows are deleted.'],
 [15,'Medium','Check every changed page visually.','\u00a79','notneeded','Layout is automatic. Look at the map after you rename many items.'],
 [16,'Low','Record each new source.','\u00a75','enforced','Search results and confirmations add their sources on their own.'],
 [17,'Medium','Every page opens with a picture of the idea, before tables or paragraphs.','\u00a712','built','Every view opens with a picture.'],
 [18,'High','Run an adversarial review before calling a board or major update done.','\u00a714','enforced','"Ready to share?" fails if no review is newer than the last change.'],
 [19,'Medium','Run open orange questions as a loop: answer, replace the orange box, add new questions. Do not stack answers beside old questions.','\u00a713','enforced','The queue is capped at '+CAP+'. Accepting an answer moves it out of the orange queue.'],
 [20,'High','Nothing is official until checked against the owner\'s source in this session.','\u00a715','enforced','Official comes only from your Confirm click, stamped with the date. Editing details drops it back to not checked.'],
 [21,'High','Fan independent research out to sub-agents; never let two of them write to the board.','\u00a717','built','Questions search in parallel, four at a time. Only the page writes to the database.'],
 [22,'Medium','Cheap model for sweeps, strong model for verification, review and synthesis.','\u00a717','built','Sweeps run on the default tier. Verification and review run on the complex tier. The quick tier is too weak for research, so it is unused.'],
 [23,'Medium','One idea per element. No long-form prose on a board.','\u00a712','built','Data lives in fields, one record per idea.'],
 [24,'High','Visibility is set per page, not per element. A page is publishable or internal. Anything shown on a publishable page is publishable, even if it is also shown on an internal page; only what appears on internal pages alone is internal.','\u00a718','partial','Everything is private to you. Copy report leaves out Plan, Rules and Review. There is no per-page access control.']
];
var KINDS=[['document','Documents and standards','D'],['framework','Frameworks and sources','F'],['term','Terms','T']];
var VERBS=['contains','maps to','implements','supersedes','depends on','references','is part of'];
var ORDER_WORDS=/\b(then|next|before|after|step|first|second|third|phase|precedes|followed)\b/i;
var VIEWNAMES=['overview','nav','map','pages','containers','data','feeds','research','claude','review','outputs','plan','decisions','rules','how'];
