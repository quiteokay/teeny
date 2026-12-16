# Teeny

Admin for tinyschemes.com, served at https://teeny.tinyschemes.com.

A static page (no server). It signs in with a fine-grained GitHub token stored only in the browser, reads `quiteokay/tinyschemes` through the GitHub API, and saves edits as commits there:

- **Dashboard:** live vs staging versions, recent commits, page miniatures, every game, day, photo and file with last-modified times.
- **Edit staging:** loads `christmasiest/preview.html` in a sandboxed frame fed with `trip-preview.json`; outlined text is editable and saves back to `trip-preview.json` (stamping the staging version like `staging_bump.py`).
- **Promote:** copies staging to live like `promote_html.sh` and bumps the live version like `bump.py`.

Commits from Teeny include `[teeny]`, which makes tinyschemes' "Share cards" workflow rebuild the day share pages.
