(function () {
  var API = "https://api.spotify.com/v1";
  var SCOPES = "playlist-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing";
  var $ = function (id) { return document.getElementById(id); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  function rand(n) {
    var a = new Uint8Array(n); crypto.getRandomValues(a);
    return Array.from(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function b64url(buf) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  async function login() {
    var verifier = rand(48);
    store.set("verifier", verifier);
    var challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    var q = new URLSearchParams({
      client_id: CONFIG.CLIENT_ID, response_type: "code", redirect_uri: CONFIG.REDIRECT_URI,
      scope: SCOPES, code_challenge_method: "S256", code_challenge: challenge,
    });
    location.href = "https://accounts.spotify.com/authorize?" + q;
  }

  async function tokenRequest(params) {
    var r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(Object.assign({ client_id: CONFIG.CLIENT_ID }, params)),
    });
    if (!r.ok) throw new Error("token " + r.status);
    var t = await r.json();
    store.set("access", t.access_token);
    if (t.refresh_token) store.set("refresh", t.refresh_token);
    store.set("expires", String(Date.now() + t.expires_in * 1000 - 60000));
  }

  async function accessToken() {
    if (Date.now() < Number(store.get("expires") || 0)) return store.get("access");
    var refresh = store.get("refresh");
    if (!refresh) return null;
    await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
    return store.get("access");
  }

  async function api(path, opts) {
    var token = await accessToken();
    if (!token) throw new Error("not logged in");
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: "Bearer " + token }, opts.headers || {});
    var r = await fetch(API + path, opts);
    if (r.status === 204) return null;
    var text = await r.text();
    if (!r.ok) throw new Error(path.split("?")[0] + " " + r.status + " " + text.slice(0, 120));
    return text ? JSON.parse(text) : null;
  }

  var deviceId = null, activeUri = null, playing = false, vol = 30, loaded = [];
  var VMAX = CONFIG.VOLUME_MAX_PCT || 50;
  var overrides = {};
  var keep = {};   // uri -> true: stays on the shelf after being picked (content.json "keepVisible")
  var played = {}; // uri -> true: picked since the last reset; hidden from the shelves
  try { played = JSON.parse(store.get("played") || "{}") || {}; } catch (e) { played = {}; }
  function savePlayed() { store.set("played", JSON.stringify(played)); }
  var BADGE = { track: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4v10.3A3.5 3.5 0 1 0 12 17.5V8h5V4z"/></svg>', album: "💿", playlist: "💿", show: "🎙", episode: "🎙" };
  var PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l12-7z"/></svg>';
  var PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
  var CLS = ["jam", "story"];

  function myDeviceType() {
    var ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return "Smartphone";
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "Tablet";
    if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Smartphone" : "Tablet";
    return "Computer";
  }

  async function pickDevice() {
    var d = (await api("/me/player/devices")).devices, type = myDeviceType();
    var pick = (CONFIG.DEVICE_NAME && d.find(function (x) { return x.name === CONFIG.DEVICE_NAME; })) ||
      d.find(function (x) { return x.is_active; }) ||
      d.find(function (x) { return x.type === type; });
    deviceId = pick ? pick.id : null;
    return pick;
  }

  function note(text) { $("msg").innerHTML = text ? '<span class="hand">🙋</span><small>' + text + "</small>" : ""; }
  function fail(e) { console.error(e); note("Ask a grown-up"); }
  function bg(url) { return url ? "url('" + url + "')" : ""; }
  function artOf(t) {
    if (overrides[t.uri]) return overrides[t.uri];
    var i = (t.album && t.album.images) || t.images || [];
    return (i[0] || {}).url || "";
  }

  // ---- daily order ----
  function todayKey() { var d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
  function countKey() { return "reshuffle:" + todayKey(); }
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function dailyOrder(arr, seed) {
    var a = arr.slice(), r = rng(seed);
    for (var i = a.length - 1; i > 0; i--) { var k = Math.floor(r() * (i + 1)), x = a[i]; a[i] = a[k]; a[k] = x; }
    return a;
  }

  // ---- loading ----
  function parseRef(e) {
    if (!e) return null;
    var s = typeof e === "string" ? e : e.link;
    var m = /(?:spotify:|open\.spotify\.com\/(?:intl-[a-z]+\/)?)(album|show|episode|track|playlist)[:\/]([A-Za-z0-9]+)/.exec(s);
    if (m && e.keepVisible) keep["spotify:" + m[1] + ":" + m[2]] = true;
    if (m && e.cover && e.cover.source === "custom" && (e.cover.upload || e.cover.image)) overrides["spotify:" + m[1] + ":" + m[2]] = e.cover.upload || CONFIG.CONTENT_URL.replace(/[^\/]*$/, "") + e.cover.image;
    return m ? { type: m[1], id: m[2], uri: "spotify:" + m[1] + ":" + m[2] } : null;
  }

  async function loadItems(entries) {
    var refs = entries.map(parseRef).filter(Boolean), firstErr = null;
    var out = await Promise.all(refs.map(function (r) {
      return api("/" + r.type + "s/" + r.id + "?market=from_token").catch(function (e) { firstErr = firstErr || e; return null; });
    }));
    out = out.filter(Boolean);
    if (!out.length && firstErr) throw firstErr;
    return out;
  }

  // ---- shelves ----
  function shelf(si, icon) {
    var sh = document.createElement("div"); sh.className = "shelf";
    var gut = document.createElement("div"); gut.className = "gut";
    gut.innerHTML = '<div class="chip tex ' + (CLS[si] || "story") + '">' + icon + "</div>";
    var books = document.createElement("div"); books.className = "books";
    sh.appendChild(gut); sh.appendChild(books);
    var l = document.createElement("div"); l.className = "ledge"; sh.appendChild(l);
    return { el: sh, books: books };
  }

  function renderPlaceholders(sections) {
    var wall = $("wall"); wall.innerHTML = "";
    sections.forEach(function (s, si) {
      var sh = shelf(si, s.icon);
      for (var i = 0; i < 4; i++) { var b = document.createElement("div"); b.className = "book ph"; sh.books.appendChild(b); }
      wall.appendChild(sh.el);
    });
  }

  function makeBook(t) {
    var b = document.createElement("div");
    b.className = "book " + (t.type === "album" || t.type === "playlist" ? "album" : "single");
    b.dataset.uri = t.uri;
    b.setAttribute("role", "button"); b.setAttribute("aria-label", t.name);
    b.style.backgroundImage = bg(artOf(t));
    b.innerHTML = '<span class="badge">' + (BADGE[t.type] || BADGE.track) + "</span>";
    b.onclick = function () { choose(t, b); };
    return b;
  }

  function renderShelves() {
    var wall = $("wall"); wall.innerHTML = "";
    var seed = todayKey() + Number(store.get(countKey()) || 0) * 104729;
    loaded.forEach(function (sec, si) {
      var sh = shelf(si, sec.icon);
      dailyOrder(sec.items, seed + si * 7919).forEach(function (t) { if (!played[t.uri] || keep[t.uri]) sh.books.appendChild(makeBook(t)); });
      wall.appendChild(sh.el);
    });
    markActive();
  }

  // Everything that is not pinned has been picked: bring the whole list back.
  function allPlayed() {
    var n = 0;
    for (var s = 0; s < loaded.length; s++) for (var i = 0; i < loaded[s].items.length; i++) {
      var u = loaded[s].items[i].uri;
      if (!keep[u]) { n++; if (!played[u]) return false; }
    }
    return n > 0;
  }

  // Card flies from the shelf to the record, then leaves the shelf (unless pinned).
  function fly(el, t) {
    var disc = $("disc").getBoundingClientRect(), r = el.getBoundingClientRect();
    var pinned = !!keep[t.uri];
    if (!pinned) { played[t.uri] = true; savePlayed(); }
    var c = el.cloneNode(true);
    c.classList.remove("active"); c.classList.add("fly");
    c.style.left = r.left + "px"; c.style.top = r.top + "px"; c.style.width = r.width + "px"; c.style.height = r.height + "px";
    document.body.appendChild(c);
    if (!pinned) el.style.visibility = "hidden";
    var dx = disc.left + disc.width / 2 - (r.left + r.width / 2), dy = disc.top + disc.height / 2 - (r.top + r.height / 2);
    var tf = "translate(" + dx + "px," + dy + "px) scale(" + (disc.width * 0.62 / r.width) + ")";
    c.getBoundingClientRect(); // commit start position before animating
    c.style.webkitTransform = tf; c.style.transform = tf; c.style.opacity = "0";
    setTimeout(function () {
      if (c.parentNode) c.parentNode.removeChild(c);
      if (pinned) return;
      if (allPlayed()) { played = {}; savePlayed(); renderShelves(); }
      else if (el.parentNode) el.parentNode.removeChild(el);
    }, 650);
  }

  function markActive() {
    var cards = document.querySelectorAll(".book");
    for (var i = 0; i < cards.length; i++) cards[i].classList.toggle("active", cards[i].dataset.uri === activeUri);
  }

  // ---- record + play state ----
  function setRecord(art, isPlaying) {
    playing = isPlaying;
    var c = $("cover");
    if (art) { c.innerHTML = ""; c.style.backgroundImage = bg(art); }
    $("disc").classList.toggle("playing", isPlaying);
    $("pp").innerHTML = isPlaying ? PAUSE : PLAY;
  }

  async function choose(t, el) {
    if (activeUri === t.uri) { toggle(); return; }
    if (el) fly(el, t);
    activeUri = t.uri; markActive(); setRecord(artOf(t), true);
    try {
      var dev = await pickDevice();
      if (!dev) { note("Ask a grown-up"); return; }
      await api("/me/player/play?device_id=" + encodeURIComponent(dev.id), {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(t.type === "track" || t.type === "episode" ? { uris: [t.uri] } : { context_uri: t.uri }),
      });
      note("");
      setTimeout(sync, 1200);
    } catch (e) { fail(e); setTimeout(sync, 500); }
  }

  async function toggle() {
    if (activeUri) setRecord(null, !playing);
    try {
      var s = await api("/me/player?additional_types=episode");
      if (!s || !s.item) return;
      await pickDevice();
      var q = deviceId ? "?device_id=" + encodeURIComponent(deviceId) : "";
      await api(s && s.is_playing ? "/me/player/pause" + q : "/me/player/play" + q, { method: "PUT" });
      note("");
      setTimeout(sync, 500);
    } catch (e) { fail(e); }
  }

  async function sync() {
    if (document.hidden) return;
    try {
      var s = await api("/me/player?additional_types=episode");
      if (!s) return;
      if (s.device) {
        vol = s.device.volume_percent;
        if (vol > VMAX && s.device.supports_volume !== false) setVolume(VMAX, s.device.id, true); else showVol();
      }
      if (!s.item) return;
      var ctx = s.context ? s.context.uri : s.item.uri;
      activeUri = ctx; markActive();
      setRecord(overrides[ctx] || overrides[s.item.uri] || artOf(s.item), !!s.is_playing);
    } catch (e) { console.error(e); }
  }

  // ---- volume ----
  function showVol() {
    var n = Math.round(Math.min(vol, VMAX) / VMAX * 5), h = "";
    for (var i = 0; i < 5; i++) h += '<i class="' + (i < n ? "on" : "") + '" style="height:' + (14 + i * 8) + 'px"></i>';
    $("bars").innerHTML = h;
  }
  async function setVolume(v, devId, quiet) {
    vol = Math.max(0, Math.min(VMAX, v)); showVol();
    try {
      if (!devId) { await pickDevice(); devId = deviceId; }
      if (!devId) { if (!quiet) fail(new Error("no device")); return; }
      await api("/me/player/volume?volume_percent=" + vol + "&device_id=" + encodeURIComponent(devId), { method: "PUT" });
    } catch (e) { if (quiet) console.error(e); else fail(e); }
  }

  // ---- hold 5 seconds to reshuffle and bring every card back ----
  function wireReset() {
    var btn = $("reset"), HOLD = 5000, t0 = 0, raf = 0, on = false;
    function ring(p) { btn.style.setProperty("--p", p * 100); }
    function cancel() { on = false; cancelAnimationFrame(raf); ring(0); btn.classList.remove("holding"); }
    btn.addEventListener("pointerdown", function (e) {
      e.preventDefault(); on = true; t0 = Date.now(); btn.classList.add("holding");
      (function tick() {
        if (!on) return;
        var p = Math.min(1, (Date.now() - t0) / HOLD); ring(p);
        if (p >= 1) { cancel(); store.set(countKey(), String(Number(store.get(countKey()) || 0) + 1)); played = {}; savePlayed();
          loadContent(false).then(renderShelves, function () { renderShelves(); }); return; }
        raf = requestAnimationFrame(tick);
      })();
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) { btn.addEventListener(ev, cancel); });
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  }

  function wireControls() {
    $("pp").onclick = toggle;
    $("vd").onclick = function () { setVolume(vol - 10); };
    $("vu").onclick = function () { setVolume(vol + 10); };
    wireReset();
  }

  function shareLink() {
    var r = store.get("refresh");
    if (!r) return;
    var box = document.createElement("textarea");
    box.readOnly = true;
    box.value = location.origin + location.pathname + "#t=" + r;
    box.style.cssText = "position:fixed;left:10px;right:10px;bottom:10px;height:90px;z-index:200;font-size:14px";
    box.onclick = function () { box.select(); };
    document.body.appendChild(box);
    box.select();
  }

  // Fetch the published content and load every card from Spotify. Pins/covers come from content.json,
  // so they are rebuilt here and never depend on what was hidden during playback.
  async function loadContent(placeholders) {
    var content = null;
    if (/[?&]draft=1/.test(location.search)) {  // parent preview: draft saved by the admin page (same browser) or the local admin server
      try { content = JSON.parse(store.get("admin_draft") || "null"); } catch (e) {}
      if (!content) { try { content = await (await fetch("/api/draft")).json(); } catch (e) {} }
    }
    if (!content) content = await (await fetch(CONFIG.CONTENT_URL, { cache: "no-cache" })).json();
    var sections = (content.sections || []).filter(function (s) { return s.enabled !== false; });
    if (placeholders) renderPlaceholders(sections);
    keep = {}; overrides = {};
    loaded = await Promise.all(sections.map(function (s) {
      var entries = (s.items || []).filter(function (i) { return i.enabled !== false; });
      return loadItems(entries).then(function (items) { return { icon: s.icon, items: items }; },
        function (e) { fail(e); return { icon: s.icon, items: [] }; });
    }));
  }

  async function main() {
    $("login").onclick = login;
    var m = /^#t=([A-Za-z0-9_\-]+)$/.exec(location.hash);
    if (m) {
      store.set("refresh", m[1]);
      history.replaceState(null, "", location.pathname);
    }
    var code = new URLSearchParams(location.search).get("code");
    if (code) {
      await tokenRequest({ grant_type: "authorization_code", code: code, redirect_uri: CONFIG.REDIRECT_URI, code_verifier: store.get("verifier") });
      history.replaceState(null, "", location.pathname);
    }
    if (!(await accessToken())) { $("loginbox").hidden = false; return; }
    if (location.hash === "#share") shareLink();
    wireControls(); showVol();
    await loadContent(true);
    if (allPlayed()) { played = {}; savePlayed(); }
    renderShelves();
    sync();
    setInterval(sync, 5000);
  }

  var hiddenAt = 0;
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 60000) location.reload();
  });
  main().catch(function (e) {
    console.error(e);
    if (store.get("refresh")) { note("Ask a grown-up"); setTimeout(function () { location.reload(); }, 15000); }
    else $("loginbox").hidden = false;
  });
})();
