# Gradebook

A quick way to enter and edit grades for several classes, compute course grades (weighted categories or learning targets), and spot students who are at risk. Grades are exported to Brightspace as an import CSV.

**Open it:** https://ggarza.github.io/gradebook_app/

**Try it with made-up classes:** https://ggarza.github.io/gradebook_app/preview/ (kept separate from your real gradebook)

## How it works

- One HTML file (`index.html`), no server, no external libraries. Use Chrome or Edge.
- Grades are saved in your browser's local storage. **Nothing is uploaded.**
- Works offline once it has been opened online (`sw.js` keeps a copy of the app, never the grades).
- Download a backup often (Manage data → Download backup, or ⌘S / Ctrl+S). To move grades to another computer or browser, restore that backup there; merge is the default.

## Features

- Fast grade grid with keyboard entry, filters, notes, undo/redo and a full change history
- Weighted classes: categories, drop lowest, letter cutoffs
- Learning-target classes: letters from targets met, with printable progress trackers
- At-risk view, statistics and printable student summaries
- Formula columns (guide and examples in Help)
- Email drafts from templates, or a mail merge CSV (never sent automatically)
- Brightspace CSV export and import
- Automatic copies, a storage meter and a 30-day Recently deleted bin

See [gradebook-spec.md](gradebook-spec.md) for the full specification.

## Privacy

Backups, exports, printed summaries and email drafts contain student grades. Store them carefully, and never commit them to this repository: `.gitignore` keeps `.json`, `.csv` and `.eml` files out.

## Development

Edit `index.html` and open it in a browser (from disk, or with `python3 -m http.server` to test offline support). Run the tests with Node 18+ (no packages needed):

```sh
for f in tests/*.test.js; do node "$f" || break; done
```

Pushing to `main` publishes the site. Guidance for AI coding agents is in [AGENTS.md](AGENTS.md).
