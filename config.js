// Public values only (Spotify PKCE needs no secret).
const CONFIG = {
  CLIENT_ID: "88b8b9369ea64cd8856dde765d22c445",
  // Must exactly match a Redirect URI in your Spotify app.
  REDIRECT_URI: location.origin + location.pathname.replace(/index\.html$/, ""),
  // Shelves, cards and cover images live in content/ (see content/README.md).
  CONTENT_URL: "content/content.json",
  VOLUME_MAX_PCT: 50, // hard cap, enforced even if raised in the Spotify app
  // Optional: always play on this Spotify device name. Leave "" to play where music is already playing,
  // or, if nothing is playing, on this device (iPad = Tablet, iPhone = Smartphone, computer = Computer).
  DEVICE_NAME: "",
};
