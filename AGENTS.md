# AGENTS.md

Guidance for AI coding agents working on this repository.

## What this is

A gradebook for an instructor teaching several classes: fast grade entry, a weighted course grade, an at-risk view, email drafts, and CSV import/export with Brightspace. The app is the source of truth; Brightspace only receives exports (and occasionally sends imports back).

- `index.html` — the whole app: HTML, CSS and JavaScript in one file. No build step, no dependencies.
- `sw.js` — the service worker that lets the page work offline once it has been opened online.
- `manifest.webmanifest`, `icon.svg`, `icon-180.png`, `icon-192.png`, `icon-512.png` — app icons and the manifest that makes the site installable. `icon.svg` is the source; the PNGs are drawn from the same shapes (three rising bars: two gray, the tallest gold, on `#0e1015`, content kept inside the central 80% so maskable crops don't cut it). The tab favicon is the same design inlined as a `data:` URI in `index.html` so it also shows when opened from disk. The header logo in `index.html` (`.brand`) is the same drawing without the background. If the design changes, update all of them together.
- `preview/index.html` — the shareable preview (`<site>/preview/`): sample classes with made-up students, saved in the tab's `sessionStorage` under `gradebook-v1:preview` (never `localStorage`, so it can't use up the real gradebook's space), then the app opened with `?preview`. Its data is the one copy of student-shaped data that is committed, so it must stay obviously fake (no real names, emails, links or the instructor's details). To refresh it, rebuild it from the `test-data/` backups, check it for anything real, and keep the empty `me` fields and the `https://example.com/retest-signup` link.
- `tests/` — automated tests that run the app's own code in Node (no browser, no packages): `harness.js` (starts the app with in-memory storage, makes obviously fake data, a tiny test runner) and `*.test.js` files: `storage.test.js` (saving, history, automatic copies, the meter, the preview) and `import.test.js` (grade files, backups and setup files: ordinary, odd and damaged ones) and `formulas.test.js` (every formula example in Help works and gives what it says; add a check when adding an example) and `emails.test.js` (starter templates reaching older saved data, the {retestlink} rename, the retest placeholders and Item choices) and `sort.test.js` (sorting by Course: letter, then targets met). Run one with `node tests/storage.test.js` (Node 18+).
- `gradebook-spec.md` — the specification. It describes every feature, the data model and the wording conventions. **Read it before changing behavior, and update it in the same change** whenever behavior, data shape or UI text it describes changes.

## Hosting: GitHub Pages

The app is served as a static page from GitHub Pages (repository root, default branch).

- Pages serves `index.html` at the site root, which is why the app file is named `index.html`. Don't rename it.
- Everything must work as a plain static file over HTTPS and also when opened from disk (`file://`). No server code, no build step, no bundler, no package manager, no external scripts, fonts or stylesheets, no CDN. Keep the app in the single self-contained `index.html` (plus `sw.js`, the manifest and icons).
- `.nojekyll` at the root makes Pages serve files as-is. Keep it.
- Use relative paths only (project sites live under `https://<user>.github.io/<repo>/`).

### Offline (service worker)

- `index.html` registers `sw.js` and adds the manifest link (end of the Start section), only when served over http(s). Opened from disk, browsers refuse both.
- Network first: online, the latest files are fetched and the saved copy refreshed; offline or after 4 seconds, the saved copy is used. So a push reaches users on their next online visit without bumping the cache version.
- Bump `CACHE` (`gradebook-v2`, …) only when the list of saved files (`CORE`) or the caching strategy changes. If the app ever loads another file of its own, add it to `CORE`.
- Other apps on the same `<user>.github.io` site share the origin's caches. `sw.js` must only create or delete caches whose names start with `gradebook-`.
- The service worker caches app files only. Never cache, intercept or store anything with student data; grades stay in `localStorage`.

### Storage and origin (important)

- Data lives in `localStorage` under `gradebook-v1`, `gradebook-v1:auto` and `gradebook-v1:unreadable`. The storage meter writes `gradebook-v1:probe` for a moment to measure the browser's limit and removes it right away. The preview (`?preview`) uses the same names with `:preview` after `gradebook-v1`, in `sessionStorage` (the Storage section's `store()`), and must never touch the real keys. Never rename these keys or change the stored shape without a migration that reads the old form. History is saved in a compact form (`packHist` / `unpackHist` in the Storage section); in memory and in backups it's always complete.
- `localStorage` is per **origin**. Every project site under `<user>.github.io` shares one origin, so other apps hosted there (for example the Attendance app) can see and collide with these keys. Keep every key prefixed with `gradebook-v1`, and never clear storage wholesale (`localStorage.clear()` is forbidden).
- Data saved while the file was opened from disk is a different origin and does **not** carry over to the Pages site. Moving between them is done with Download backup → Restore from backup (merge). Don't try to "fix" this in code.
- Nothing is ever uploaded. Don't add analytics, telemetry, remote logging, fonts from Google, or any network request that could carry student data.

## Privacy: never commit student data

A GitHub Pages repository is usually public. Student names, IDs, emails and grades must never enter the repository.

- Never commit backups (`*.json` exported by the app), Brightspace CSVs, spreadsheet copies, `.eml` drafts or printed summaries. `.gitignore` ignores every `*.json`, `*.csv`, `*.eml` (and similar) file for this reason. Don't remove those rules or force-add (`git add -f`) such files; if a non-sensitive data file is ever truly needed, add a narrow exception for that one path.
- Test data must be obviously fake (e.g. "Student A", "Test Learner"). Don't paste real rosters into code, comments, issues or commit messages.

## Code conventions

Match the existing code in `index.html`:

- Plain modern JavaScript in one `<script>` with `'use strict'`. No frameworks, no modules, no TypeScript.
- Sections are marked with `/* ================= Name ================= */` and sub-sections with `/* ---- name ---- */`. Put new code in the matching section. Comments are short, plain-English explanations of *why* or *what the rule is*, one line above a function.
- Use the existing helpers rather than new ones: `$`, `$$`, `esc`, `uid`, `clone`, `natCmp`, `fold`, `plural`, `fmtPct`, `fmtDate`, `ago`, `normNum`, etc.
- **Always escape** user and imported text with `esc()` when building HTML strings. Names, notes, item names and CSV contents are untrusted.
- Grade and note changes go through the existing change path (`setGrade` / `setNote` for single cells, `applyCells` for batches) so they are logged in history (`logCell`), undoable and marked as edited. Don't write to a class's `g` or `notes` directly from UI code.
- Save via the debounced `save()`; don't write to `localStorage` directly outside the Storage section.
- Loading old data runs through `migrate`, `fixClass` and `fixTemplates`. New fields get their defaults there.
- CSS uses the custom properties on `:root` (`--bg`, `--panel`, `--accent`, `--amber`, `--red`, …). The app is always dark; don't add a light theme.
- Keep the file self-contained: inline SVG or `data:` URIs for icons.

## UI and wording conventions

- Sentence case everywhere ("Download backup", not "Download Backup").
- Tabs are named as actions (Enter grades, Set up class, Send emails, …).
- Destructive actions: move things to Recently deleted (30 days) and show a toast with **Undo**. Make an automatic copy before restores and imports. Never delete data that couldn't be read.
- Keyboard shortcuts are listed in the spec and in the in-app `?` list. Update both when adding one; check for clashes first.
- Email drafts are only ever opened (mailto), downloaded (.eml) or copied. Never send email.
- Email templates: cordial, supportive, professional, course-focused, neutral closings.

## Data safety rules (don't break these)

- An import never erases a grade: blank cells in a file are ignored.
- `EX` is excused: left out of averages and the missing count, exported as blank.
- A blank counts as 0 only once an item is "given" (any active student has a score on it).
- Unreadable saved data is copied aside and saving pauses rather than overwriting it.
- Restore by merge never removes anything.
- Older backups and older `localStorage` data must still load. When adding fields, default them on load in `migrate` / `fixClass`.

## Testing changes

### Automated tests (required for some changes)

Any change to how data is **saved, loaded, converted, compressed, trimmed, restored, merged or kept in storage** (the Storage section, `migrate` / `fixClass`, history, automatic copies, backups and restores, the preview's storage) must come with tests in `tests/`, in the same change:

- Add or update tests in `tests/storage.test.js`, or a new `tests/<topic>.test.js` that uses `tests/harness.js`.
- Cover the ordinary path and the edge cases: older saved data still loading, odd or damaged data, renames and deletions, restore and merge, another tab, storage limits, and a reload after saving (what's saved must load back exactly).
- A change to importing grade files, restoring backups or using setup files (or to `fixClass` / `migrate`, which they all go through) must keep `tests/import.test.js` passing; add a case there for any new kind of file or field. Its `healthy()` check is the bar: no crash, unique ids, grades as text, the course grade and Brightspace export still computed, and a save and restart giving back the same data.
- Run every test file (`for f in tests/*.test.js; do node "$f" || break; done`) and make sure all pass before finishing. To check that a new test really guards the change, break the code on purpose once and confirm the test fails, then put it back.
- Tests use only made-up data built in the test (`fakeData`, `fakeHistory`): never real rosters, and not the git-ignored `test-data/` backups, so they run for anyone.

Other changes don't need automated tests, but adding them is welcome when a change is easy to get subtly wrong.

### Manual checks

Fake test classes live in `test-data/` (a weighted class and learning-target classes early and late in the semester; see its README). Load them with Restore from backup → merge. The backups themselves are git-ignored and stay local.

Before finishing a change (after the automated tests, where they apply):

1. Open the file in a browser (Chrome or Edge) — from disk and, if relevant, via a local static server (`python3 -m http.server`) to mimic Pages.
2. Check the browser console for errors.
3. Exercise the feature you touched with fake data, plus the paths it could affect: entering grades, undo/redo, Download backup → Restore (merge), Brightspace export CSV.
4. Confirm an existing backup from before the change still restores.

## Deployment

Pushing to the default branch publishes the site. Don't push, force-push, or change GitHub Pages settings unless asked.
