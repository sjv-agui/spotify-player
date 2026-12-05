# content/

Everything an admin UI manages. The app only reads this folder.

- `content.json` – sections (shelves) and items (cards), in display order (array order = shelf order).
- `covers/` – custom cover images; reference as `"art": "covers/<file>"` (relative to this folder).

## content.json schema (version 1)

```
{ "version": 1,
  "sections": [
    { "id": "songs",            // unique, stable
      "title": "Songs",         // admin label only
      "icon": "🎤",             // shown on shelf
      "enabled": true,          // false = hidden in app
      "items": [
        { "id": "sing",         // unique, stable
          "title": "Sing",      // admin label only
          "link": "spotify:album:<id>",   // Spotify URI or share link
          "art": null,          // or "covers/file.png"
          "enabled": true } ] } ] }
```

Reorder = reorder arrays. Move between shelves = move the item object. App settings (client id, volume cap, device) stay in `config.js`.
