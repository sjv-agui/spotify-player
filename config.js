// Public values only (Spotify PKCE needs no secret).
const CONFIG = {
  CLIENT_ID: "88b8b9369ea64cd8856dde765d22c445",
  // Must exactly match a Redirect URI in your Spotify app.
  REDIRECT_URI: location.origin + location.pathname.replace(/index\.html$/, ""),
  // To add something: paste its Spotify share link (or URI) into a list below.
  // Albums, podcasts (shows), single tracks and playlists all work. One card each.
  // To use your own picture instead of Spotify's cover: { link: "...", art: "covers/your-image.png" }
  // (put the image file in the covers/ folder).
  SECTIONS: [
    { name: "🎤 Jamming", items: [
      "spotify:album:5hAzyMtkGt0tVJakWywJfC", // Fantus Musikantus
      "spotify:album:3MlMn982EMpXe0vQ7KMMyQ", // Er det morgen nå?
      "spotify:album:5tj54RNIPRu5HkzONU5w6v", // Babblarna
      "spotify:album:4PMR8NCIgmXFiSgyRXufMP", // Avslappende Barnemusikk
      "spotify:album:3Q7Xt37i2qYYv0wuuYYXbZ", // Mga Awiting Pambata Vol. 1
      "spotify:album:6NZyVOko5Xp9bJbQuRhBfP", // Sing
      "spotify:album:7Bfnrcsz5I84tfyKSl2iBl", // Fantorangen's sanger
      "spotify:track:1wuyEkUAguBxC1DD6T1Zc0", // Perlas ABC-sangen
      "spotify:playlist:7r3vMnw3QG5i7sPIt5R2kl", // Tallkuber (Engelsk)
      "spotify:playlist:0RmuZlbdGZubahOCDevfbU", // ASH SONGS (Ash Songs from Sing)
      "spotify:playlist:4G15fCEgq6QsQy2XxxuqtT", // Barnes Julesanger
      "spotify:playlist:4u8BmY61GuVfPDNPNgphqW", // Børste (Dansk)
    ] },
    { name: "📻 Stories", items: [
      "spotify:album:1MlmnrYpo1uRN7PtB8mUlN", // Klatremus Og De Andre Dyrene I Hakkebakkeskogen
      "spotify:album:0M00EgdTpLLNU31w5sMo1S", // Folk Og Røvere I Kardemomme By
      "spotify:album:1LQSjSklFoVHQEX4q2Hy0L", // Mikkel Rev
      { link: "spotify:track:16VQGCWwEwVAEoK2Qxzx7i", art: "covers/de-tre-sma-grisene.png" }, // De Tre Små Grisene
      { link: "spotify:track:0wdkbeNfFNzYQogOCdBRHj", art: "covers/eventyret-om-pannekake.webp" }, // Eventyret om Pannekake
    ] },
  ],
  VOLUME_MAX_PCT: 50, // hard cap, enforced even if raised in the Spotify app
  // Optional: always play on this Spotify device name. Leave "" to play where music is already playing,
  // or, if nothing is playing, on this device (iPad = Tablet, iPhone = Smartphone, computer = Computer).
  DEVICE_NAME: "",
};
