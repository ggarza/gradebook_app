# Test data (all fake)

Load any of these with **Restore from backup → merge**; each adds one class.

- `weighted class.json` — Fake weighted class (MATH 0000): 36 students, weighted categories, retests, one dropped student.
- `LT early semester.json` — Fake learning-target class (early semester): 16 students, only the first few targets given.
- `LT late semester.json` — Fake learning-target class (late semester): same setup and roster, every target given; some students finished (A/B), others still need retests or resubmissions.
- `LT descriptions.csv` — the target descriptions, for Set up class → Learning targets → Import descriptions (already filled in both LT classes).

Both LT classes share one setup (groups, descriptions, letter rules, progress tracker with title, term, family headings), taken from the instructor's working copy on 2026-12-21. The retest link is a placeholder (`https://example.com/retest-signup`) and the instructor name, office and office hours are blank.

`*.json` and `*.csv` are git-ignored, so these files stay local.
