# Parent admin

Run: `node admin/server.js` → open http://localhost:8000/admin/ (PORT env to change).

- Edits autosave to `admin/draft.json` (git-ignored, never read by the player).
- Publish validates and writes `content/content.json` (+ new covers to `content/covers/`); previous version goes to `admin/history/` for Undo.
- Preview = the player with `?draft=1` (admin server only).
- Titles/thumbnails auto-fill if the player is logged in on the same origin.
- To go live online, commit `content/` (a later step can do this from Publish).

## Publishing to GitHub
Create a fine-grained token (this repo only, Contents: read & write), then either set env vars
`GITHUB_REPO=owner/name GITHUB_TOKEN=... [GITHUB_BRANCH=main]` or create git-ignored `admin/config.json`:
`{ "repo": "owner/name", "branch": "main", "token": "..." }`.
Publish then makes one atomic commit (content.json + new covers) to that branch; GitHub fails first, so a failed publish changes nothing locally. Undo pushes a restoring commit. Without config, publish stays local. After publishing, `git pull` locally to stay in sync. The token never reaches the browser.
