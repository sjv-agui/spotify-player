# Parent admin

Run: `node admin/server.js` → open http://localhost:8000/admin/ (PORT env to change).

- Edits autosave to `admin/draft.json` (git-ignored, never read by the player).
- Publish validates and writes `content/content.json` (+ new covers to `content/covers/`); previous version goes to `admin/history/` for Undo.
- Preview = the player with `?draft=1` (admin server only).
- Titles/thumbnails auto-fill if the player is logged in on the same origin.
- To go live online, commit `content/` (a later step can do this from Publish).
