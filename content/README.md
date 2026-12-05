# content/

Everything an admin UI manages. The app only reads this folder.

- `content.json` – sections (shelves) and items (cards), in display order (array order = shelf order).
- `covers/` – custom cover images; reference as `"cover.image": "covers/<file>"` (relative to this folder).

## content.json schema (version 2)

```
{ "version": 2,
  "sections": [
    { "id": "songs",            // unique, stable
      "title": "Songs",         // admin label only
      "icon": "🎤",             // shown on shelf
      "enabled": true,          // false = hidden in app
      "items": [
        { "id": "sing",         // unique, stable
          "title": "Sing",      // admin label only
          "link": "spotify:album:<id>",   // Spotify URI or share link
          "cover": {            // which picture the card shows
            "source": "spotify",  // "spotify" = Spotify's cover, "custom" = your image
            "image": null },      // for "custom": "covers/file.png" (kept when switching back)
          "keepVisible": false,   // optional; true = stays on the shelf after being picked
          "enabled": true } ] } ] }
```

Reorder = reorder arrays. Move between shelves = move the item object. App settings (client id, volume cap, device) stay in `config.js`.
