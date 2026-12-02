// Public values only (Spotify PKCE needs no secret).
const CONFIG = {
  CLIENT_ID: "YOUR_SPOTIFY_CLIENT_ID",
  // Must exactly match a Redirect URI in your Spotify app.
  REDIRECT_URI: location.origin + location.pathname.replace(/index\.html$/, ""),
  // One section per entry, shown top to bottom. Playlist ID = the part after /playlist/ in the Spotify share link.
  PLAYLISTS: [
    { name: "🎸 Jamming", id: "YOUR_SONGS_PLAYLIST_ID" },
    { name: "📖 Stories", id: "YOUR_PODCASTS_PLAYLIST_ID" },
  ],
  VOLUME_MAX_PCT: 50, // hard cap, enforced even if raised in the Spotify app
  // Optional: force a Spotify device by name. Leave "" to play on the device that opened this page
  // (matched by type: iPad = Tablet, iPhone = Smartphone, computer = Computer).
  DEVICE_NAME: "",
};
