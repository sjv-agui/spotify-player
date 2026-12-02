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

  var deviceId = null, activeUri = null, activeEl = null;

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

  function fail(e) { console.error(e); note("Ask a grown-up"); }
  function note(text) { $("nsub").textContent = text; }
  function img(url) { return url ? "url('" + url + "')" : ""; }

  var overrides = {};
  function artOf(t) { if (overrides[t.uri]) return overrides[t.uri]; var i = (t.album && t.album.images) || t.images || []; return (i[0] || {}).url || ""; }
  function subOf(t) {
    if (t.type === "episode") return (t.show && t.show.name) || "";
    if (t.type === "show") return t.publisher || "";
    if (t.type === "playlist") return "";
    return (t.artists || []).map(function (a) { return a.name; }).join(", ");
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var k = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[k]; a[k] = x; }
    return a;
  }

  function showNow(t, playing) {
    $("hero").hidden = false;
    $("vinyl-art").src = artOf(t);
    $("vinyl").classList.toggle("playing", playing);
    $("htitle").textContent = t.name;
    $("hsub").textContent = subOf(t);
    $("ntitle").textContent = t.name;
    $("toggle").textContent = playing ? "⏸" : "▶";
  }

  function parseRef(e) {
    if (!e) return null;
    var s = typeof e === "string" ? e : e.link;
    var m = /(?:spotify:|open\.spotify\.com\/(?:intl-[a-z]+\/)?)(album|show|track|playlist)[:\/]([A-Za-z0-9]+)/.exec(s);
    if (m && e.art) overrides["spotify:" + m[1] + ":" + m[2]] = e.art;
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

  async function buildRow(pl, row) {
    row.innerHTML = '<p class="msg">Loading…</p>';
    try {
      var items = shuffle(await loadItems(pl.items));
      row.innerHTML = "";
      if (!items.length) row.innerHTML = '<p class="msg">Nothing here yet.</p>';
      items.forEach(function (t) {
        var b = document.createElement("button"); b.className = "card"; b.dataset.uri = t.uri;
        b.innerHTML = '<div class="art" style="background-image:' + img(artOf(t)) + '"></div>' +
          '<div class="meta"><b>' + esc(t.name) + "</b><small>" + esc(subOf(t)) + "</small></div>";
        b.onclick = function () { play(t); };
        row.appendChild(b);
      });
      markActive();
    } catch (e) { console.error(e); row.innerHTML = '<p class="msg">Ask a grown-up</p>'; }
  }

  function markActive() {
    document.querySelectorAll(".card").forEach(function (c) { c.classList.toggle("active", c.dataset.uri === activeUri); });
  }

  async function play(item) {
    try {
      var dev = await pickDevice();
      if (!dev) { note("Ask a grown-up"); return; }
      await api("/me/player/play?device_id=" + encodeURIComponent(dev.id), {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item.type === "track" ? { uris: [item.uri] } : { context_uri: item.uri }),
      });
      activeUri = item.uri; markActive();
      note("");
      showNow(item, true);
      setTimeout(sync, 1200);
    } catch (e) { fail(e); }
  }

  async function sync() {
    if (document.hidden) return;
    try {
      var s = await api("/me/player");
      if (!s || !s.item) return;
      showNow(s.item, s.is_playing);
      var o = overrides[s.context ? s.context.uri : s.item.uri];
      if (o) $("vinyl-art").src = o;
      if (s.device) {
        vol = s.device.volume_percent;
        if (vol > VMAX && s.device.supports_volume !== false) { setVolume(VMAX, s.device.id, true); } else showVol();
      }
      activeUri = s.context ? s.context.uri : s.item.uri; markActive();
    } catch (e) {}
  }

  function wireControls() {
    var q = function () { return deviceId ? "?device_id=" + encodeURIComponent(deviceId) : ""; };
    $("toggle").onclick = async function () {
      try {
        var s = await api("/me/player");
        await pickDevice();
        await api(s && s.is_playing ? "/me/player/pause" + q() : "/me/player/play" + q(), { method: "PUT" });
        setTimeout(sync, 500);
      } catch (e) { fail(e); }
    };
    $("vdown").onclick = function () { setVolume(vol - 10); };
    $("vup").onclick = function () { setVolume(vol + 10); };
  }

  var VMAX = CONFIG.VOLUME_MAX_PCT || 50, vol = 30;
  function showVol() {
    var n = Math.round(vol / VMAX * 5), s = "";
    for (var i = 0; i < 5; i++) s += i < n ? "●" : "○";
    $("vv").textContent = s;
  }
  async function setVolume(v, devId, quiet) {
    vol = Math.max(0, Math.min(VMAX, v)); showVol();
    try {
      if (!devId) { await pickDevice(); devId = deviceId; }
      if (!devId) { if (!quiet) fail(new Error("no device")); return; }
      await api("/me/player/volume?volume_percent=" + vol + "&device_id=" + encodeURIComponent(devId), { method: "PUT" });
    } catch (e) { if (quiet) console.error(e); else fail(e); }
  }

  function buildSections() {
    var lists = $("lists");
    CONFIG.SECTIONS.forEach(function (pl) {
      var h = document.createElement("h2"); h.textContent = pl.name;
      var row = document.createElement("div"); row.className = "row";
      lists.appendChild(h); lists.appendChild(row);
      buildRow(pl, row);
    });
  }

  async function main() {
    $("login").onclick = login;
    var code = new URLSearchParams(location.search).get("code");
    if (code) {
      await tokenRequest({ grant_type: "authorization_code", code: code, redirect_uri: CONFIG.REDIRECT_URI, code_verifier: store.get("verifier") });
      history.replaceState(null, "", location.pathname);
    }
    if (!(await accessToken())) { $("loginbox").hidden = false; return; }
    $("bar").hidden = false;
    wireControls();
    buildSections(); showVol();
    sync();
    setInterval(sync, 5000);
  }
  var hiddenAt = 0;
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 60000) location.reload();
  });
  main().catch(function (e) { $("loginbox").hidden = false; console.error(e); });
})();
