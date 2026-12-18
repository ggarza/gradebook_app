# Gradebook: Specification

## Purpose

A single-file HTML app (`index.html`) for keeping and entering grades for several classes, computing a weighted course grade, and spotting students who are at risk. **This app is the source of truth**; Brightspace is where grades get posted. Grades are exported to Brightspace as an import CSV, and Brightspace exports can be imported back in when needed.

Primary goal: a **quicker, more convenient way to enter and edit grades** than Brightspace or Excel, with fast filtering to the exact students and items being worked on. Second goal: see **how students are doing and who is likely to pass or fail**.

Successor to the Gradebook CSV Editor (learning-target, Pass/Fail). Borrows the interface and data-safety ideas of the Attendance app: dark theme, sentence case, a class switcher in the header, tabs named as actions, automatic copies, a Recently deleted bin, merge restore, email drafts with templates and a log.

## Questions to ask before building

**Basics**
1. Is the app or Brightspace the source of truth? *The app. Brightspace receives exports; imports from Brightspace are occasional.*
2. Where does the data live? *In the browser's local storage. Nothing is uploaded. A downloadable backup file holds everything.*
3. How is the app run? *As a static page on GitHub Pages (Chrome or Edge); the same file also works opened from disk. No server, no external libraries. Works offline once it has been opened online: a service worker (`sw.js`) keeps a copy of the app (never the grades) and uses it when the network is unavailable or slow.*
4. Several classes? *Yes. A Class menu in the header switches between them.*
5. Theme? *Always dark.*

**Grades**
6. What grade types? *Points (out of a maximum: usually 100, sometimes 10 or anything else) and Comment (text, Brightspace "Text Grade").*
7. Can grades exceed the maximum? *Yes, kept as extra credit, shown in amber.*
8. Is there an excused value? *Yes: `EX`. Left out of every average and the missing count; exported to Brightspace as blank.*
9. Notes on grades? *One note per student per item, kept in the app only.*

**Course grade**
10. How is the course grade computed? *Categories with a weight %. Each category's average is weighted; categories whose items aren't graded yet are left out and the remaining weights are rescaled.*
11. How does a blank count? *As 0 once any active classmate has a score on that item ("given"); before that, the item is left out.*
12. Within a category, how do items combine? *Chosen per category: equal weight per item (default) or total points.*
13. Drop lowest? *Per category, by percentage; at least one item always counts. A blank item that drop-lowest leaves out isn't missing (not in the missing count, at-risk rules or email lists) and shows as “blank (dropped)” in the summary. Drops can be set at any time (e.g. only at the end of the semester).*
13a. Retests? *A points item can be marked as the retest of another. Both scores are kept; the original counts as the better of the two (as a percentage). A retest never counts on its own, and a blank retest is never missing.*
13b. Rounding? *Grades count as shown: category averages and the course grade are rounded to 0.1 (the course grade is computed from exact category averages, then rounded), and letters, colors and at-risk rules use the rounded value, so 69.96 shows and counts as 70.0. Any percentage that is colored is rounded the same way first.*
13c. Formula columns? *A grade item can be calculated by a formula from other items (see Formula columns). It's shown only, or, if marked, counts toward the course grade in its category in place of the items it uses (so they aren't counted twice).*
14. Without weights? *Course grade = total points over every given points item.*
15. Letter grades and passing? *Editable cutoffs A/B/C/D (default 90/80/70/60, F below D); passing is a chosen letter (default C).*
16. What makes a student At risk? *Any of (each can be turned off): course grade below passing; N or more missing items (default 3); a chosen category's average (default the Exam category) below passing. **Watch**: within M points of passing (default 5) on either grade, or any missing item. Otherwise **On track**; no grades yet → **No grades yet**.*

**Brightspace**
17. On import, when a grade differs, which wins? *The user picks per cell (Keep all app / Use all Brightspace). Default is the app's value.*
18. Can an import erase a grade? *No. Blank cells in the file are ignored.*
19. What does an export contain? *Items the user picks; items changed since their last export are pre-checked.*

**Students**
20. How is a student removed? *Drop (hidden, kept with grades, left out of exports and class statistics; restorable) or delete (to Recently deleted for 30 days).*
21. How are drops found? *Check for drops compares a current class list with the class, with fuzzy name matching.*

**Data safety**
22. What protects against mistakes? *Undo for grades and notes; a permanent change history with Revert and Move; Undo on every destructive toast; a 30-day Recently deleted bin; automatic copies (start of each day, last 7; before each restore or import, last 5); data that can't be read is set aside, never overwritten.*
23. How do two computers stay in step? *Backups restore by merge (default) or replace.*

**Email**
24. How does email work? *Drafts open in the mail app (mailto), download as .eml, or copy. Never sent automatically. One BCC email or separate personal emails.*
25. Template tone? *Cordial, supportive, professional, course-focused, neutral closings.*

## Data model

- **Database** (`localStorage` key `gradebook-v1`): `classes[]`, `cur`, `lastBackupAt`, `editsSinceBackup`, `bin[]`, `templates[]`, `removedStarters[]`, `tplVersion`, `tplSpecial` (1 once `{special}` has been added to saved templates), `work` (the email draft), `me` (instructor name, office hours, office, BCC "To"), `ui` (last tab; per class: grid sort, category filter, missing filter, show dropped, item search, active cell, Course grades filter/sort, email filter settings).
- **Class:** `id`, `name`, `bsImportUrl`, `special` (Special text for `{special}`, default ""), `students[]`, `items[]`, `g` (`g[sid][iid] = "88"` or `"EX"`), `mod` (last-edit time per cell), `notes` (`notes[sid][iid] = {text, at}`), `emails[]` (log), `grading`.
- **Student:** `first`, `last`, `username`, `orgId`, `email`, `dropped`, `droppedAt`.
- **Item:** `name`, `cat`, `type` (`num`/`text`), `max`, `retestOf` (id of the item this is a retest of, or null; older data without it loads as null, and a link to a non-points or retest item is cleared on load; a link to a deleted item is kept for when it's restored), `bsHeader`, `bsName`, `exportedAt`.
- **Grading:** `cats[]` (`name`, `weight`, `drop`, `mode` = `equal`/`points`), `cut` {A,B,C,D}, `pass` (letter), `risk` {`pct`, `missing`, `missingN`, `exam`, `examCat`, `margin`}.
- Item categories are automatic from the name ("Quiz 3" → Quiz) and editable; every category used by a points item gets a row in the course-grade setup (weight 0 until set). The Exam category is detected automatically for the at-risk rule. An item can also have **no category** (`cat` = ''): the default for new comment items (dialog and import) and display-only formula columns; points items keep the automatic category. Without a category a points item doesn't count once weights are set (Set up class shows “doesn't count”, its column tooltip says so, and choosing it warns); without weights it still counts in total points. A counting formula always has a category. Uncategorized items get a **No category** chip on Enter grades and Export, and are grouped under “No category” in menus.
- **History** (`hist[classId]`): every grade and note change as `{t, s, i, k (g/n), a (from), z (to), src, sn, in, bt?, bl?}`: time, student, item, before, after, how (typed, undo, redo, import, merge, restore, revert, move), the student's and item's names at the time, and a batch id and label for changes made together. The most recent 5,000 per class. Kept outside the class, so restoring a class never erases it; included in backups (merged by time on restore); left out of automatic copies to save room. If storage fills, the oldest half is trimmed first.
- **Other keys:** `gradebook-v1:auto` (automatic copies), `gradebook-v1:unreadable` (data set aside, last 3).
- Saves automatically (debounced) and on closing the tab. Changes from another tab of the app reload automatically (UI-only changes are ignored). Requests persistent storage.

## Layout

1. **Header:** app name; **Class** menu (alphabetical, plus "Rename or manage classes…"); **＋ New class**; save status ("Saved in this browser · backed up 3 days ago", amber and clickable after a week of changes without a backup; red if saving is paused or failed); **Help**.
2. **Tabs:** Enter grades · Course grades · Statistics · Send emails · Set up class · Export & import · Manage data, plus **⌨ Shortcuts ?**.
3. **Banner** (only when needed): saved data couldn't be read, or the browser has no gradebook but automatic copies exist.
4. The app reopens on the last tab used, with each class's filters and sort as they were left.
5. **Tooltips** are the app's own, not the browser's: they appear after ¼ second anywhere over the cell, header or button (not just its text), follow the cursor, and hide on leaving, clicking, typing or scrolling. In code, elements still use `title=""`; it's moved to `data-tip` on hover. Missing counts on Course grades (student rows and Check assignments) name the items or students. Filter-bar controls, category chips, the status-bar legend, Course grades' status chips and buttons, and the Course grade setup headers explain themselves in tooltips.

## Enter grades

- **Grid:** sticky header row; sticky Student and **Course** (course % and letter; tooltip gives the status and reasons) columns. Course and every score in the grid (as a percentage of the item's maximum) are colored by the class's own settings: **red** (tinted cell) below the passing grade, **amber** within the Watch margin above it, **blue** for a B, **green** for an A, plain otherwise. Colors update as grades are typed.
- **Item headers:** name and `/max · graded/total · class average %`. Double-click to edit the item.
- **Fixed column widths** that never shift when filtering.
- **Cell marks:** amber background = changed this session; blue dot = changed since last export; amber triangle = note; amber number = over the maximum; italic EX = excused.
- **Filters:** Find student (`/`), Find items (`\`, commas = or, explained in its tooltip), category chips (one per category of entered items; formula columns don't add chips), **Only missing ▾** (a pop-up like Columns: Find item, Clear, **Anything missing** (the Missing count), and items grouped by category with a checkbox per category and per item, each with how many students have a blank; lists students with a blank in any checked item; the button says “Missing: Quiz 3” or “Missing: 3 items”; checking one item selects its column and shows it if hidden; remembered per class, older single-item choices carry over), Show dropped, Clear filters.
- **Columns ▾** (filter bar, or Alt+K; says “(N hidden)” when grade items are hidden): show or hide any column, remembered per class. The menu has **Find column**, **Show all** (every grade item) and **Hide all** (every grade item, category average and the Missing count); **Grade items** grouped by category, each group with a checkbox for the whole category (mixed when partly shown) and one per item (formula columns marked ƒ); listed after the optional columns (Category averages, then Other: Missing count), which come first. It stays inside the window (shifted left near the right edge, scrolling when tall). Hidden items are left out of the grid on top of the filters; the status bar says “N hidden” (click to open the menu). Jumping to an item (Course grades, Only missing, after an import) shows it again. Optional columns are pinned after Course. **Category averages:** one per category that has points items (weight and drop shown in the menu); the value is exactly the category average the course grade uses (drop lowest, retests when higher, EX left out, blanks as 0 once anyone has a score), colored like Course; the tooltip starts with the average, its letter and why it's colored (“below passing (70%)”, “within 5 points of passing”), then lists each item's score (with the retest used, and “(dropped)”); unweighted categories can be shown too (header says “not weighted”). **Missing count:** blanks that count as 0 (amber), tooltip names them. Columns sort like any header (Shift+click for a second sort), update as grades are typed, and dim on finished rows. The menu closes on Esc or a click outside.
- **Move finished students to the bottom** (checkbox in the filter bar, on by default, remembered): while entering one column (the selected cell's), students with any value in it (0 and EX included) are listed after the others, each group in the normal sort, with an amber line above the first finished student (none when everyone is finished). Finished rows are dimmed (the selected cell and the name stay bright). A row that becomes finished dims at once and moves 1 second after you move to another student; each move restarts the wait, so a quick run of entries reorders once. The selection stays on the same student. Enter after typing jumps to the next student below without a value (Shift+Enter, arrows and Tab move normally); after the last one it stays put with “That was the last student in this list”. Clearing a value (Delete, undo) makes the student unfinished again; they move back up at the next reorder. Selecting another column, sorting, searching or filtering reorders immediately (filters first, then the split). The status bar shows how many are finished in that column. Unchecking restores the normal order and removes the dimming.
- **Sorting:** click a header (ascending, descending, clear); the Student header cycles four ways: last name A–Z, last name Z–A, first name A–Z, first name Z–A, then clear (the arrow says “last” or “first”; while first name is the main sort, names show as “First Last”); Shift+click adds a second sort; Course is sortable. Rows stay put while editing; a **Re-sort** button (Alt+R) appears when edits have made the order stale.
- **Editing:** type a number (or EX); Enter saves and moves down, Shift+Enter up, Tab right, Esc cancels; Delete clears.
- **Notes:** N (Alt+N on comment items) or the 📝 Note button opens the note for the selected cell. Undoable.
- **Summary:** click a student's name, press I (Alt+I), or use the Summary button.
- **Undo/redo** for grades and notes (500 steps per session, cleared on class switch).

## Change history

- **Open it:** 🕘 History under the grid (whole class), **H** on a cell (that student and item), Alt+H (whole class), **History** in a student's summary (that student), or Manage data → Change history.
- **Filters:** Student, Item, When (last hour, today, 7 days, 30 days, all), Show (all changes, typed, undo/redo, imports & restores, reverts & moves, notes).
- **Rows**, newest first: when, student, item, before → after (blank shown as "blank"; notes marked), how, and **Now** ("same", or the current value in amber if it changed again). Changes made together (an import, a merge or restore, an undo of several cells, a move, a batch revert) are one row with **Show** and **Revert all…**. Revert all puts back only the cells that haven't changed since and says how many it left. The list shows 300 rows at a time, with Show more.
- **Revert:** puts the cell back to its value before that change (asks first if it has changed since).
- **Move…** (grades entered into a cell): pick the right student and/or item. The grade goes there (asks before replacing a value), and the original cell goes back to what it was, unless it has changed since. One undoable step.
- Reverts and moves are themselves logged and undoable (Ctrl/⌘+Z). Students and items that were removed still show by the name they had.

## Statistics

One item at a time. Dropped students are left out.

- **Item picker:** a menu grouped by category, with **‹ ›** buttons (and ← → when no field has focus) stepping through items in the class's order. The item is remembered per class; the first time, the last points item anyone has a score on. **Open in Enter grades** opens its column.
- **Tiles (points items):** Graded (of N, EX count), Average (% colored like the grid, and points), Median, Spread (standard deviation in % points), High and Low (points and %; tooltip names the students), Below passing (count and share of graded), Missing (blanks that count as 0, or "not graded yet" before anyone has a score). For a retest, **Didn't retake** replaces Missing.
- **Scores:** a histogram (same bins and colors as Class at a glance), letter distribution and, with 20 or fewer distinct scores, a chip for each score with its count.
- **Notes:** how the item's class average compares with the other graded items in its category (difference in points and its rank), and for an exam with a retest (or a retest): how many took both, how many improved and the average change.
- **Students:** Student, score (points and %, tinted), course grade, and a note (the retest that counts instead, "dropped (lowest)", "didn't retake"). Sortable by name, score (missing first) or course; the Student header cycles last name A–Z, Z–A, first name A–Z, Z–A (names show “First Last” while sorted by first name); click a row for the summary. **Hide students with no score (N)** (remembered per class) hides students who are missing the item or haven't retaken it, often students who stopped attending; EX stays listed, and the numbers above never count blanks anyway. **✉ Email missing (N)** and **✉ Email below passing (N)** open Send emails with this item and that filter selected.
- **Comment items:** how many are filled in or blank, and each value with its count.
- The old Review class tab was removed; a saved "review" tab opens Course grades.

## Course grades (at-risk view)

- **Class at a glance** (top card): a histogram of course grades (<50, then 5-point bins up to 95+), bars colored like the grid; average, median, at risk / watch / on track counts, cutoffs and passing grade. **Assignments to look at:** up to 5 flagged items from Check assignments, worst class average first; clicking one opens its column on Enter grades.
- **Stat tiles:** students, class average course %, At risk, Watch, On track, letter-grade distribution bars.
- A line describing the weighting (or a warning that weights aren't set), passing grade and the blank/EX rule.
- **Filters:** Find student, chips All / At risk / Watch / On track (with counts).
- **Table:** Student, Course %, Letter, Status pill, Missing count, each weighted category's average, the exam category (if not weighted), Lowest category, Why (reasons). Sortable headers (the Student header cycles last name A–Z, Z–A, first name A–Z, Z–A, showing “First Last” while sorted by first name) (remembered). Dropped students excluded.
- **Heatmap:** the Course % and every category cell are tinted with the grid's colors (green A, blue B, amber within the Watch margin of passing, red below passing), so weak areas stand out; a color key sits under the table.
- **Check assignments** card (below the table): every points item that anyone has a score on (and retests with a score), with Category, Class average (tinted), Graded (n/active students, EX not counted), Missing (blanks that count as 0; not EX, not an exam whose retest has a score; retests show —), Below passing (scores under the passing %), and **Look at** flags: class average below passing, students missing, 30% or more below passing, scores above the maximum. Sorted worst class average first; sortable by Item, Class average, Graded, Missing, Below passing (remembered per class). Clicking an item opens its column on Enter grades (clearing a category filter or item search that would hide it).
- **Actions:** click a row for the summary (Previous/Next steps through this list); **Email these N** (selects them in Send emails, separate emails); **Print summaries** (one page per student).

## Student summary

- Name, username, email, ID, class, date; tiles for course grade and letter, status, missing count, graded count; reasons list.
- Item table grouped by weighted category (category average and weight in the group row; dropped items struck through and labeled), then "Not in the course grade". Each item: score / max, %, class average, note. Missing items show "missing (0)"; items not yet given show "not graded yet"; EX shows "EX (excused)".
- Emails sent to the student (from the log).
- **Previous / Next**, **Email this student**, **Print** (clean light page via a hidden frame), Close.

## Formula columns

- **Item fields:** `formula` (text), `counts` (count toward the course grade), `export` (include in the Brightspace export), `expSnap` (values at the last export, to count changes). `type` is `num` when **Out of** is set, `text` when it's blank (a text result; can't count or be exported). Never a retest; nothing is stored in `g` for it.
- **Syntax:** `[Item name]` or `[Category]` (case and accents ignored; a one-word name works without brackets); numbers, `"text"`, `+ - * / ^`, parentheses, comparisons `< > <= >= = <>` (1 or 0). A category means every points item in it that isn't a formula. Functions: `sum`, `avg` (`average`), `min`, `max`, `count`, `droplowest(n, …)`, `pct(x)` (score as % of its Out of; per item for a category), `round(x, n)`, `abs`, `ifblank(x, y)`, `ifnot(x, y)` (x, or y where x is EX; x must be an item or category, and on a category each excused item becomes y; a blank stays blank), `if(test, a, b)`, `letter(x)` (a percentage as a letter by the class's cutoffs, rounded to 0.1 like the course grade; a text result). `[Course grade]` (or `course`, when no item or category has that name) is the student's course grade in %, as shown (rounded to 0.1); `pct([Course grade])` is the same. Only a formula that doesn't count can use it, directly or through another formula column; a counting one shows a problem.
- **Values:** scores in points. Blank and EX are skipped by sum/avg/min/max/count; other math with a blank (or ÷ 0) gives a blank. A student excused from everything a points formula uses (all blank or EX, at least one EX) is EX there. Results round to 0.01; text in a points column is blank. Raw scores are used: retests apply only if the formula says so.
- **Problems** (unknown name, syntax, a list used in plain math, a formula that uses its own column or a loop through another formula, a counting formula that uses the course grade): the column is blank everywhere; the header says “error”, the tooltip and Set up class give the message.
- **Counting:** a counting formula is a points item in its category; the items it uses are left out of the grade (and out of givenSet, missing counts and at-risk rules) but still listed in Check assignments. A display-only formula never counts.
- **Grid:** header shows **ƒ**; cells are italic, colored like scores, with the formula in the tooltip. Typing, Delete, undo, imports and restores never write to them (a toast explains). Double-click the header to edit.
- **Dialog:** Name, Category with **No category** (checked by default; unavailable while Count is on; when counting and blank, the first used item's category), Out of (blank = text), Formula with **autocomplete** (typing a word or `[` lists matching items, categories, Course grade and, after a word, functions with what they do: starts-with first, then word starts, then contains; ↑↓ choose, Enter or Tab inserts `[Name]` or `fn()` with the caret inside, replacing the rest of the word or bracket; Esc closes the list without closing the dialog; nothing is suggested inside `"text"`), **Insert item or category…** (also Course grade) and function buttons (including `letter(`; hovering a button, or a function in the suggestions, shows what it does, e.g. “round(x, n): Round to n decimals”), a live check (✓ how many students get a value, average; or the problem in red), each student's result, **Count toward the course grade, in its category, in place of the items it uses** (lists them), **Include in the Brightspace export**, a “How formulas work” section; Delete column. Can't save with a problem or a duplicate name.
- **Renames:** renaming an item or a category rewrites `[Old]` as `[New]` in every formula. Deleting a used item leaves a problem to fix.
- **Export:** only formula columns marked for export are listed; their status compares current values with those at the last export. **Import** never matches or maps a column to a formula column. Restore by merge copies formula columns (as items) but never merges their values as grades.

## Set up class

- **Course grade card:** category table (name, weight %, drop lowest, combine by, item count, remove when unused), running total (green at 100%, amber otherwise, with an explanation), **＋ Add category**. Renaming a category renames it on its items. Letter cutoffs, passing grade, at-risk rules and the Watch margin. Changes re-render without losing the field Tab moved to.
- **Grade items card:** checkbox, order, name, category (a menu in each row), type, out of, graded · average, Brightspace status, Edit. Add/edit dialog with numbered series (Quiz 1 … Quiz 10), **Retest of** (points items only: pick the original; a name like “Exam 1 Retest”, “retake” or “make-up” suggests it; the retest takes the original's category; an item that has retests can't be one; not with a series), **No category** checkbox next to Category (checked by default for a new comment item), type locked once graded, Brightspace link with Unlink, Delete (to Recently deleted, with Undo). **ƒ Add formula column** opens the formula dialog (below); formula rows show `= formula` under the name (and any problem in red), type “ƒ Formula” (“(shown)” when it doesn't count), and items a counting formula replaces say “counts through [name]”.
- **Setting categories:** three ways, each with a toast and **Undo**; a retest always follows its original's category (its row shows the category without a menu).
  - **Row menu:** each item's Category cell is a menu of the class's categories plus **＋ New category…** (asks for a name).
  - **Check several:** a checkbox on each row (Shift+click checks or unchecks a range; the header box checks all). While any are checked, a bar shows the count, **Set category** (same menu) and **Uncheck all**. Checks are kept while on the tab and cleared when switching classes.
  - **Assign by name…** (button by Arrange): “Name contains” (commas = or; capitals and accents ignored) and a category to pick or type; lists the matching items with their current category before moving them.
- **Retests:** the original's score in the course grade, category averages, missing count and at-risk rules is the best of the original and its retests by percentage (so the maxima can differ). If the original is EX and the retest has a score, the retest counts. The retest still shows and exports as its own column. The student summary shows the score that counts with “(from Exam 1 Retest; first try 60)”, and the retest row says “retest of …”. Deleting the original makes its retest an ordinary item until the original is restored. Merging a backup keeps retest links.
- **Reordering items:** drag the ⠿ grip (mouse or touch; the list scrolls near its edges, Esc cancels). ↑/↓ move one place; Shift+click moves to the top/bottom. With the grip focused, ↑/↓ move one place and Home/End move to the first/last place. The list keeps its scroll position, and the moved item stays in view and focused. **Arrange…** sorts the whole list at once (by category then name, by category keeping the order within each, by name, or reversed; category order follows the Course grade card) and shows a toast with Undo.
- **Students card:** name, username, ID, email, dropped date; Summary, Edit, Drop/Restore; **＋ Add student**; **Check for drops…**; Delete permanently (inside Edit; to Recently deleted, with Undo). Usernames unique; emails validated.

### Check for drops
- Input: a CSV (Brightspace classlist or grades export; non-student roles skipped) or pasted names ("Last, First" or "First Last", one per line).
- Matching: username → OrgDefinedId → email → name key (accents, case and order ignored). Then near matches: shares a first and a last name (extra surnames OK), or names within 2 letters.
- Results: matched count; **Check these** (near matches, checked = same person); **Not on the new list** (with score count and course %; checked = drop); **On the new list but not in this class** (checked = add); **Dropped here, but on the new list** (checked = restore). Unchecking a near match moves both sides into the drop/add lists.
- Apply shows "Dropped N, added N, restored N" with Undo.

## Send emails

- **Message (left):** template menu (edited starters marked "(edited)"), template name, subject, message, placeholder buttons that insert at the cursor, **Your details** (your name on its own line; office hours and office side by side on one line; then Special text). The editor is a working draft until saved: Save template, Save as new, Revert, Delete (to Recently deleted), Restore original wording (edited starters), Restore deleted starters.
- **Placeholders:** {first} {last} {name} {class} {item} {score} {max} {percent} {course} {letter} {missing} {instructor} {officehours} {office} {special}. A line whose instructor detail, score, percent or course grade is blank is left out. {missing} reads "none" when nothing is missing.
- **Special text** (`{special}`): a 2-line box under Your details, labeled “Special text for <class>”, with a placeholder example; kept per class, saved as you type, drafts update live; switching classes shows that class's text. It fills `{special}` (as is, several lines allowed) in individual and group emails and subjects; when blank (after trimming) the whole line is left out, like the detail tags, and the gap closes (trailing spaces removed, 3+ newlines become one blank line). Starter templates with an office-hours line have `{special}` in its own paragraph just above “Office hours:”. One-time migration (flag `tplSpecial`): `{special}` is added above “Office hours: {officehours}” in every saved template and the draft that doesn't already have it; removing it later is respected. Merging a backup fills a class's Special text only if it's blank here. Copying a class's setup doesn't copy it. Your details opens when Special text is set.
- **Recipients (right):** Item, Score below %, Course grade below % (defaults to passing). Chips: All · Missing [item] · Below N% on [item] · Course grade below N% · At risk (counts). A chip lists and selects its students; All lists everyone and keeps the selection. Listed in the Enter grades name order (by first name, shown “First Last”, when that grid is sorted by first name; otherwise last name A–Z); clicking a name opens the summary with ‹ › following the list. Search, Select all shown, Clear, Shift-click ranges. Rows show email (or "no email on file"), the note on the chosen item, score on the item, course % and letter, At risk / Watch pill, and "✉ sent" if emailed about this item.
- **Item menu extras:** besides the grade items, the Item menu has **Averages and counts (Enter grades columns)**: each category's average (“Exams average”, the same number as the Columns ▾ average) and **Missing count**. A category average works like an item: **Below N%** compares the (rounded) average; **Missing work in <category>** lists students with a missing item in that category; the list tag shows the average, colored like the grid; placeholders fill {item} “Exams average”, {score} the average (e.g. 65.0), {max} 100, {percent} 65%. **Missing count:** the chip is **Missing anything** (students with any missing item; the tag shows “N missing” with the item names on hover); there's no Below chip (a Below filter switches to Missing), and {score} is the count. The email log records these as the item.
- **One email (BCC):** optional To, BCC list, subject and message with names removed ("Hi {first}," → "Hi,"). Templates that use a student's own details ({score}, {percent}, {course}, {letter}, {missing}) can't be sent as BCC; a prompt offers Separate emails. Open in mail app (warns when the link is long), Download .eml, Copy BCC list, Copy message.
- **Separate emails:** one draft per student with Open in mail app, Download .eml, Copy. With several selected, drafts are shown one at a time with **‹ Previous** / **N of M** / **Next ›** and a **Show all** / **One at a time** switch.
- **Preview before choosing anyone:** with a message written and nobody selected, a sample draft (the first student listed, or the group email in BCC mode) is shown without send buttons.
- **Email log:** opening, downloading or copying records time, item (when the message is about one), template, subject, recipients, mode and how. Repeats within 10 minutes merge. A warning lists students already emailed about the item. Entries can be removed.
- **17 starter templates:** Missing work · Several missing items · Missed exam or quiz · Low score check-in · Course grade check-in · Progress update · Nice work · Grades posted · Grade updated · Preparing for an exam · Support is available · Office hours invitation · Retest available · Improvement noticed · Before the final exam · Last call on missing work · Welcome to the course (the last five added in template version 2). New starters in later versions are added once; deleted ones aren't re-added.

## Export & import

### Import grades (Brightspace export or any CSV)
- Choose a CSV in the Export & import tab's Import card, press **⌘I / Ctrl+I** on any tab for the **Import overlay** (drop area, Choose CSV, the quick-import setting and file-format notes; ⌘I again or Esc closes it), or drop a CSV anywhere in the app. **Importing never changes the tab you're on:** the preview opens as an overlay, and after importing on Enter grades the grid jumps to the imported item (clearing a category filter or item search that would hide it). The view's filters and undo history are kept unless the import switched classes. Comma, semicolon or tab separated (Excel "Save as CSV" works).
- **Row order never matters:** each row is matched to a student by Username → ID → email → name (accents, case and name order ignored); then close names (shared first and last name, extra surnames, or within 2 letters) are offered for confirmation.
- **Student columns** are recognized under common names: Username / User / NetID; OrgDefinedId / Student ID / ID; Email; Name (“Last, First” or “First Last”); Last Name + First Name. At least one is required (otherwise a message lists them).
- **Grade columns:** Brightspace `… Points Grade <Numeric MaxPoints:N>` and `… Text Grade` as before (Pass/Fail, symbols and final-grade columns skipped). Any other column is a grade item: a column whose name matches an item fills it; otherwise a new item. The maximum comes from the header (`Quiz 4 (/10)`, `(out of 10)`, `/10`, `(10 pts)`) or can be set in the preview. In the preview, each column's **Goes into** menu offers **＋ New item** or any existing item: choosing New item shows its name (the column's name to start) and, for points items, its category (blank = automatic from the name; existing categories suggested), so a column can become a new item even when it matched an existing one. A new item's name can't repeat an item already in the class or another new item; the preview warns and Import explains. Each column has an **Only** button that imports just that column (unchecking the rest, e.g. only the Total from a grading app's export), and the Import header has **All** / **None**. All-numeric columns (EX allowed) are points; anything else is a comment item. The app's own calculated columns (Course %, Letter, Standing, Missing, Status, Section) are skipped, so the Spreadsheet copy re-imports cleanly.
- **Import right away** (checkbox in the Import card and overlay, on by default): when every row matches a student exactly, every column maps to an item (new items have a maximum in the header), at most one new item would be added (a file that would add several always opens the preview, so you can pick just the column you want), no grade here would be overwritten, nothing is unreadable and there's something new, the file imports immediately into the matching class (the open class if it matches every row), jumps to the item if there was one, and shows a toast with **Undo import**. Otherwise the preview opens and says why.
- **Unmatched rows** (existing class): new students are rare mid-semester, so rows that match no student are flagged in a red box at the top of the preview and **skipped by default**. Each row shows what the file has (name, username, email, ID) and its grades, with a choice: Skip this row · Match to a student in this class (closest names first, already-matched students marked) · Add as a new student. Unchecking a close-name match moves that row into this box. The toast reports skipped rows and added students. For a new class, every row becomes a student. A matched student's blank email or name is filled in from the file; blank Username and OrgDefinedId only from a Brightspace export (another app's ID or user column may not be Brightspace's).
- **Preview:** target class (the open class if every row matches, else the best roster match, any class, or new), students matched / to confirm / new / not in the file, column include, map and Out of, fills and matches, conflicts (this app vs Brightspace or the file) with per-cell choice.
- Grades from a Brightspace export count as already in Brightspace; grades from any other file are marked as not yet exported, so the next export picks them up. Applying makes an automatic copy first and logs the batch in the change history.

### Export for Brightspace
- **Export comes first** on the tab (it's the common task); Import is a one-line card below it (Choose CSV…, or drop a file anywhere; the quick-import setting and file-format notes, with the Brightspace export steps folded away). The import preview opens as an overlay, not on the tab.
- **⌘B / Ctrl+B** opens the same export list as an overlay from any tab (it finishes a cell being typed first): the same search, category and status filters, sort, checkboxes, Download CSV and Open Brightspace import. The overlay keeps its own search, filters and sort (remembered per class) and starts **sorted by Last edited, newest first**; the tab starts in column order. The search box has focus; ⌘B again or Esc closes it (Esc first clears a search), and **Go to Export & import** switches to the tab. The row with Download CSV and Open Brightspace import stays pinned in view at the bottom, so it never needs scrolling to on a small screen. It stays open after a download so you can open Brightspace next.
- **Open Brightspace import after downloading** (checkbox beside Download CSV, shared by the tab and the overlay, remembered): when on, Download CSV also opens the import page in a new tab (asks for the link first if the class has none).
- Browsers don't let a page open a tab in the background, but ⌘-click / Ctrl+click on any Open Brightspace import button does (the buttons are real links; a hint says so). Toasts show above open dialogs so their buttons can be clicked.
- **Open Brightspace import ↗** (bottom left of the card, with Change link beside it, on the same row as Download CSV; also in the toast after a download) opens the class's Brightspace Grades → Import page in a new tab. Each course has its own address, so the first click asks for it once (open Grades → Import in Brightspace and paste the address bar); it's saved with the class (Change link / Remove link). Merging a backup fills it in if this class has none; copying a class's setup doesn't copy it.
- Item checklist with Category, Graded, Status (not exported yet / N changes since last export / up to date), **Last edited** (the most recent grade edit made in this app on that item; imported values don't count) and Last exported columns. Last edited and Last exported sort newest first on the first click.
- **Find items** (`/`, commas = or), category chips (multi-select), Status filter (All · Changed · Not exported yet · Up to date · Checked, with counts), Clear filters. Sortable headers (Item, Category, Graded, Status, Last exported): click for ascending, again for descending, a third time back to column order. Search, filters and sort are remembered per class.
- Select changed · Select all shown · Clear shown · Clear all. A count shows how many are checked and how many checked items are hidden by the filters (they're still exported). Filtering and sorting never change the file: it always lists items in the class's column order. Include dropped; warnings for students without IDs, items new to Brightspace, EX exported as blank, and blanks not erasing grades.
- File: Username, Email (when any student has one), chosen items, `End-of-Line Indicator` = `#`. Students are matched by Username; **no OrgDefinedId column** (Brightspace rejected rows as “Unrecognized user” when it was included, even with the right Username). Students without a Username are left out, with a warning naming them. Exporting marks items exported.

## Manage data

- **Backup** (top, prominent): Download backup (also Ctrl/⌘+S anywhere), Restore from backup (or drop the .json), last backup and changes since.
- **Restore dialog:** Merge (default) or Replace.
  - Merge never removes anything. Per class (matched by id, then name): adds new students (matched by username/ID/email/name), new items, grades and notes for empty cells, email log entries; templates, Recently deleted entries and blank instructor details are added too. Differing cells (grades and notes) are listed with both values and edit times; the newer edit is preselected; Keep all here / Use all backup. Options: drop students dropped in the backup (on), restore students dropped here but active in the backup (off). Course-grade setup is taken from the backup only if this class has no weights; Special text only if this class's is blank.
  - Replace swaps checked classes; "Replace everything" also removes unchecked classes and takes templates and settings from the backup.
  - An automatic copy is made first; the result toast has Undo.
- **Classes:** each name is an editable box, as in Attendance: type and press Enter (or leave the box) to rename, Esc to cancel; blank and duplicate names are refused, and the toast has Undo. The Class menu's last option, **Rename or manage classes…**, opens this list. Also open, delete (to Recently deleted, with Undo), new class (optionally copying another class's items and course-grade setup).
- **Recently deleted:** classes, students, grade items, templates (and edited starters replaced by the original wording), with what was in them and days left; Restore, Delete forever, Empty. Restoring an item or student needs its class; name/username clashes are handled.
- **Automatic copies:** "Start of <day>" (last 7) and "Before restoring/importing …" (last 5), each with Restore… (opens the restore dialog, Replace preselected) and Download (as a backup file). Data that couldn't be read is listed with Download and Delete. If the browser runs out of room, the oldest copies are dropped first.
- **Spreadsheet copy:** CSV for Excel with every item, course %, letter, standing and missing count.
- **Where the data is kept:** browser storage explained; the file can be moved without losing data; persistent-storage status.

## Unreadable data

If the saved data can't be parsed, it is copied to `gradebook-v1:unreadable` and the app starts empty with a banner: Download the unreadable data, Restore an automatic copy, Dismiss. If the copy can't be made, **saving pauses** (header shows "⚠ Saving paused") and the banner adds **Start fresh** (with a warning) so nothing overwrites it.

## Keyboard shortcuts

- `/` find student · `\` find items · Esc clears both and returns to the grid. On Course grades and Send emails, `/` jumps to that tab's search.
- Arrows / Tab / Home / End / PgUp / PgDn move; Ctrl/⌘+arrow jumps to an edge.
- Type a number (or EX) to enter a score; Enter / F2 edits; Delete clears.
- N / Alt+N note · I / Alt+I summary · H cell history / Alt+H class history · Alt+R re-sort.
- Ctrl/⌘+Z undo; Ctrl/⌘+Shift+Z or Ctrl+Y redo; Ctrl/⌘+S download a backup; Ctrl/⌘+B export overlay; Ctrl/⌘+I import overlay.
- Esc closes the top pop-up (dialog, summary, history, ⌘B and ⌘I overlays, import preview), even if focus has left it; in a search box with text, the first Esc clears the search.
- Alt+1–7 switch tabs; ← → step through items on Statistics; in the formula box, ↑↓ / Enter / Tab / Esc work the suggestions; Alt+K Columns menu (Enter grades); Alt+C Class menu; `?` lists shortcuts.

## Later (not built)

- Grade trend (recent items vs earlier) as an at-risk signal.
- Plus/minus letter grades.
- Bringing absences from the Attendance app into the at-risk view.

## Privacy

Student grade data stays in this browser. Nothing is uploaded. Backups, exports, printed summaries and .eml drafts contain grades and should be stored accordingly.

A one-sentence notice ("Nothing is saved online: grades stay in this browser and are never uploaded, keeping student records private under FERPA.") appears at the top of Help and on the empty start screen ("No class yet").
