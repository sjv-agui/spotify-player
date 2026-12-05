(function () {
  var $ = function (s) { return document.querySelector(s); };
  var RX = /(?:spotify:|open\.spotify\.com\/(?:intl-[a-z]+\/)?)(album|show|episode|track|playlist)[:\/]([A-Za-z0-9]+)/;
  var ICON = { track: "🎵", album: "💿", playlist: "💿", show: "🎙", episode: "🎙" };
  var cfg = {}, live, draft, thumbs = {}, saveT = null, histCount = 0;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  var useGH = false;
  function api(m, u, b) {
    if (useGH) return window.GHBackend.call(m, u, b);
    return fetch(u, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (t) { if (!r.ok) throw new Error(t.error || r.status); return t; });
    });
  }
  function parse(link) { var m = RX.exec(link || ""); return m ? { type: m[1], id: m[2], uri: "spotify:" + m[1] + ":" + m[2] } : null; }
  function slug(s) { return String(s).toLowerCase().replace(/å/g, "a").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item"; }
  function allItems(c) { var a = []; c.sections.forEach(function (s) { s.items.forEach(function (i) { a.push(i); }); }); return a; }
  function find(id) { return allItems(draft).filter(function (i) { return i.id === id; })[0]; }
  function uniqueId(base) { var ids = {}; allItems(draft).concat(draft.sections).forEach(function (i) { ids[i.id] = 1; }); var id = base, n = 2; while (ids[id]) id = base + "-" + n++; return id; }

  // ---- diff vs live ----
  function sig(i) { return JSON.stringify([i.title, i.link, i.enabled, !!i.keepVisible, i.cover.source, i.cover.image, !!i.cover.upload]); }
  function diff() {
    var a = {}, b = {}, d = { added: [], removed: [], edited: [], moved: [], reordered: [] };
    live.sections.forEach(function (s) { s.items.forEach(function (i) { a[i.id] = { s: s.id, i: i }; }); });
    draft.sections.forEach(function (s) { s.items.forEach(function (i) { b[i.id] = { s: s.id, i: i }; }); });
    Object.keys(b).forEach(function (id) {
      if (!a[id]) d.added.push(id); else if (sig(a[id].i) !== sig(b[id].i)) d.edited.push(id); else if (a[id].s !== b[id].s) d.moved.push(id);
    });
    Object.keys(a).forEach(function (id) { if (!b[id]) d.removed.push(id); });
    draft.sections.forEach(function (s) {
      var ls = live.sections.filter(function (x) { return x.id === s.id; })[0]; if (!ls) return;
      var keep = function (arr) { return arr.map(function (i) { return i.id; }).filter(function (id) { return a[id] && b[id] && a[id].s === b[id].s && a[id].s === s.id; }).join(","); };
      if (keep(ls.items) !== keep(s.items)) d.reordered.push(s.id);
    });
    d.total = d.added.length + d.removed.length + d.edited.length + d.moved.length + d.reordered.length;
    return d;
  }

  // ---- rendering ----
  function thumbOf(i) {
    if (i.cover.upload) return i.cover.upload;
    if (i.cover.source === "custom" && i.cover.image) return "../content/" + i.cover.image;
    var p = parse(i.link); return p ? thumbs[p.uri] || "" : "";
  }
  function render() {
    var d = diff(), chg = {};
    d.added.concat(d.edited, d.moved).forEach(function (id) { chg[id] = 1; });
    $("#sheet").innerHTML = draft.sections.map(function (s) {
      return '<section class="shelf" data-sid="' + esc(s.id) + '"><div class="shead"><span class="ic">' + esc(s.icon) + "</span>" + esc(s.title) + "</div>" +
        s.items.map(function (i) {
          var p = parse(i.link), t = thumbOf(i), custom = i.cover.source === "custom";
          return '<div class="row' + (i.enabled === false ? " off" : "") + (chg[i.id] ? " chg" : "") + '" data-id="' + esc(i.id) + '">' +
            '<span class="grip" title="Drag">⠿</span>' +
            '<button class="cov' + (custom ? " custom" : "") + '" data-act="cover" style="' + (t ? "background-image:url('" + esc(t) + "')" : "") + '">' + (t ? "" : ICON[p ? p.type : "track"]) + "</button>" +
            '<input class="t" data-f="title" value="' + esc(i.title) + '" aria-label="Title">' +
            '<input class="l" data-f="link" value="' + esc(i.link) + '" aria-label="Spotify link">' +
            '<button class="ib pin' + (i.keepVisible ? " on" : "") + '" data-act="pin" title="Stay on the shelf after it is picked">📌</button>' +
            '<button class="ib eye" data-act="eye" title="Show / hide">' + (i.enabled === false ? "🚫" : "👁") + "</button>" +
            '<button class="ib del" data-act="del" title="Delete">✕</button></div>';
        }).join("") +
        '<div class="addrow"><input data-add="' + esc(s.id) + '" placeholder="＋ Paste a Spotify link and press Enter"></div></section>';
    }).join("");
    $("#status").textContent = d.total ? d.total + " unpublished change" + (d.total > 1 ? "s" : "") + " · draft saved" : "All changes published";
    $("#status").className = d.total ? "dirty" : "";
    $("#publish").disabled = $("#discard").disabled = !d.total;
    $("#undo").disabled = !histCount;
    hidePop();
  }
  function changed() { render(); clearTimeout(saveT); saveT = setTimeout(function () { api("PUT", "/api/draft", draft).catch(function (e) { toast("Could not save draft: " + e.message); }); }, 250); }

  // ---- Spotify lookup (optional: uses the player's login if present) ----
  function token() {
    var g = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
    if (Date.now() < Number(g("expires") || 0)) return Promise.resolve(g("access"));
    var r = g("refresh"); if (!r || typeof CONFIG === "undefined") return Promise.resolve(null);
    return fetch("https://accounts.spotify.com/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: CONFIG.CLIENT_ID, grant_type: "refresh_token", refresh_token: r }) })
      .then(function (x) { return x.ok ? x.json() : null; }).then(function (t) {
        if (!t) return null;
        try { localStorage.setItem("access", t.access_token); localStorage.setItem("expires", String(Date.now() + t.expires_in * 1000 - 60000)); if (t.refresh_token) localStorage.setItem("refresh", t.refresh_token); } catch (e) {}
        return t.access_token;
      }).catch(function () { return null; });
  }
  function lookup(item, setTitle) {
    var p = parse(item.link); if (!p) return;
    token().then(function (tk) {
      if (!tk) return null;
      return fetch("https://api.spotify.com/v1/" + p.type + "s/" + p.id + "?market=from_token", { headers: { Authorization: "Bearer " + tk } }).then(function (r) { return r.ok ? r.json() : null; });
    }).then(function (j) {
      if (!j) return;
      var img = ((j.album && j.album.images) || j.images || [])[0];
      if (img) thumbs[p.uri] = img.url;
      if (setTitle && j.name) item.title = j.name;
      if (setTitle) changed(); else if (!document.activeElement || document.activeElement.tagName !== "INPUT") render();
    }).catch(function () {});
  }

  // ---- editing ----
  function addLink(sid, raw) {
    var p = parse(raw.trim()); if (!p) { toast("That doesn't look like a Spotify link"); return; }
    if (allItems(draft).some(function (i) { var q = parse(i.link); return q && q.uri === p.uri; }) && !confirm("That's already on a shelf. Add it again?")) return;
    var s = draft.sections.filter(function (x) { return x.id === sid; })[0];
    var item = { id: uniqueId(slug(p.type + "-" + p.id.slice(0, 6))), title: "New " + p.type, link: p.uri, cover: { source: "spotify", image: null }, enabled: true };
    s.items.push(item); changed(); lookup(item, true);
  }
  function onField(e) {
    var el = e.target, row = el.closest(".row"); if (!row || !el.dataset.f) return;
    var item = find(row.dataset.id);
    if (el.dataset.f === "title") { item.title = el.value; changed2(); return; }
    var p = parse(el.value.trim());
    if (!p) { toast("That doesn't look like a Spotify link"); el.value = item.link; return; }
    item.link = p.uri; changed(); lookup(item, false);
  }
  function changed2() { // title typing: update counters without rebuilding the DOM
    var d = diff(); $("#status").textContent = d.total ? d.total + " unpublished change" + (d.total > 1 ? "s" : "") + " · draft saved" : "All changes published"; $("#status").className = d.total ? "dirty" : "";
    $("#publish").disabled = $("#discard").disabled = !d.total;
    clearTimeout(saveT); saveT = setTimeout(function () { api("PUT", "/api/draft", draft); }, 250);
  }
  function onClick(e) {
    var b = e.target.closest("[data-act]"); if (!b) { hidePop(); return; }
    var row = b.closest(".row"), item = find(row.dataset.id);
    if (b.dataset.act === "pin") { item.keepVisible = !item.keepVisible; if (!item.keepVisible) delete item.keepVisible; changed(); }
    if (b.dataset.act === "eye") { item.enabled = item.enabled === false; changed(); }
    if (b.dataset.act === "del") {
      var s = draft.sections.filter(function (x) { return x.items.indexOf(item) > -1; })[0], idx = s.items.indexOf(item);
      s.items.splice(idx, 1); changed();
      toast('Deleted "' + item.title + '"', "Undo", function () { s.items.splice(idx, 0, item); changed(); });
    }
    if (b.dataset.act === "cover") { e.stopPropagation(); showPop(b, item); }
  }
  function showPop(btn, item) {
    var pop = $("#pop"), r = btn.getBoundingClientRect(), sp = item.cover.source === "spotify";
    pop.innerHTML = '<button data-c="spotify" class="' + (sp ? "sel" : "") + '">' + (sp ? "✓ " : "") + 'Spotify cover</button><button data-c="upload" class="' + (sp ? "" : "sel") + '">' + (sp ? "" : "✓ ") + "Upload picture…</button>";
    pop.hidden = false; pop.style.left = Math.min(r.left + scrollX, innerWidth - 210) + "px"; pop.style.top = r.bottom + scrollY + 4 + "px";
    pop.onclick = function (e) {
      var c = e.target.dataset.c; if (!c) return;
      if (c === "spotify") { item.cover.source = "spotify"; delete item.cover.upload; changed(); }
      else { pickFile(item); hidePop(); }
    };
  }
  function hidePop() { $("#pop").hidden = true; }
  function pickFile(item) { var f = $("#file"); f.onchange = function () { if (f.files[0]) setImage(item, f.files[0]); f.value = ""; }; f.click(); }
  function setImage(item, file) {
    if (!/^image\//.test(file.type)) { toast("Please choose an image"); return; }
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var n = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 512;
      c.getContext("2d").drawImage(img, (img.width - n) / 2, (img.height - n) / 2, n, n, 0, 0, 512, 512);
      var data = c.toDataURL("image/webp", 0.85); if (data.indexOf("image/webp") < 0) data = c.toDataURL("image/png");
      item.cover.source = "custom"; item.cover.upload = data; URL.revokeObjectURL(url); changed();
    };
    img.onerror = function () { toast("Could not read that image"); };
    img.src = url;
  }

  // ---- drag & drop (pointer based: works with mouse and touch) ----
  var drag = null;
  function onDown(e) {
    var g = e.target.closest(".grip"); if (!g) return;
    var row = g.closest(".row"); e.preventDefault();
    drag = { row: row }; row.classList.add("drag");
    var r = row.getBoundingClientRect(); drag.dy = e.clientY - r.top; drag.h = r.height;
    row.style.width = r.width + "px"; row.style.top = "0px";
    drag.ph = document.createElement("div"); drag.ph.style.height = r.height + "px"; row.parentNode.insertBefore(drag.ph, row);
    document.body.appendChild(row); row.style.position = "fixed"; row.style.left = r.left + "px"; row.style.top = r.top + "px";
    g.setPointerCapture && g.setPointerCapture(e.pointerId); drag.grip = g;
  }
  function onMove(e) {
    if (!drag) return;
    drag.row.style.top = e.clientY - drag.dy + "px";
    if (e.clientY < 90) scrollBy(0, -12); else if (e.clientY > innerHeight - 70) scrollBy(0, 12);
    var el = document.elementFromPoint(e.clientX, e.clientY); if (!el) return;
    var other = el.closest(".row"), shelf = el.closest(".shelf");
    if (other && other !== drag.ph) {
      var r = other.getBoundingClientRect();
      other.parentNode.insertBefore(drag.ph, e.clientY < r.top + r.height / 2 ? other : other.nextSibling);
    } else if (shelf) { shelf.insertBefore(drag.ph, shelf.querySelector(".addrow")); }
  }
  function onUp() {
    if (!drag) return;
    var row = drag.row, ph = drag.ph, map = {}; allItems(draft).forEach(function (i) { map[i.id] = i; });
    ph.parentNode.insertBefore(row, ph); ph.remove(); drag = null;
    document.querySelectorAll(".shelf").forEach(function (sh) {
      var s = draft.sections.filter(function (x) { return x.id === sh.dataset.sid; })[0];
      s.items = Array.prototype.map.call(sh.querySelectorAll(".row"), function (r) { return map[r.dataset.id]; });
    });
    changed();
  }

  // ---- publish / discard / undo ----
  function ask(html, yes) {
    return new Promise(function (ok) {
      $("#mbody").innerHTML = html; $("#myes").textContent = yes || "OK"; $("#modal").hidden = false;
      $("#myes").onclick = function () { $("#modal").hidden = true; ok(true); };
      $("#mno").onclick = function () { $("#modal").hidden = true; ok(false); };
    });
  }
  function title(id) { var i = find(id); if (i) return i.title; var o = allItems(live).filter(function (x) { return x.id === id; })[0]; return o ? o.title : id; }
  function publish() {
    var d = diff(), li = [];
    d.added.forEach(function (id) { li.push("Added: " + esc(title(id))); });
    d.removed.forEach(function (id) { li.push("Removed: " + esc(title(id))); });
    d.edited.forEach(function (id) { li.push("Changed: " + esc(title(id))); });
    d.moved.forEach(function (id) { li.push("Moved: " + esc(title(id))); });
    d.reordered.forEach(function (sid) { li.push("Reordered shelf " + esc(sid)); });
    ask("<b>Publish to the player?</b>" + (cfg.github ? "<div>Commits to " + esc(cfg.repo) + " (" + esc(cfg.branch) + ")</div>" : "<div>Saves locally only (GitHub not set up).</div>") + "<ul><li>" + li.join("</li><li>") + "</li></ul>", "Publish").then(function (y) {
      if (!y) return;
      $("#publish").disabled = true;
      api("POST", "/api/publish", draft).then(function (c) { live = c; draft = clone(c); histCount++; render(); toast(cfg.github ? "Published to GitHub. Live once your site redeploys (about a minute)." : "Published locally. Not on GitHub yet."); })
        .catch(function (e) { render(); toast("Not published: " + e.message); });
    });
  }
  function discard() { ask("Discard all unpublished changes?", "Discard").then(function (y) { if (y) { draft = clone(live); changed(); } }); }
  function undo() {
    ask("Undo the last publish? The player goes back to the previous version.", "Undo").then(function (y) {
      if (!y) return;
      api("POST", "/api/undo").then(function (c) { live = c; draft = clone(c); histCount = Math.max(0, histCount - 1); render(); toast("Last publish undone."); })
        .catch(function (e) { toast(e.message); });
    });
  }
  var toastT;
  function toast(msg, label, fn) {
    var t = $("#toast"); t.innerHTML = "<span>" + esc(msg) + "</span>"; t.hidden = false;
    if (label) { var b = document.createElement("button"); b.textContent = label; b.onclick = function () { t.hidden = true; fn(); }; t.appendChild(b); }
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, label ? 6000 : 3500);
  }

  // ---- wire up ----
  var sheet = $("#sheet");
  sheet.addEventListener("change", onField);
  sheet.addEventListener("click", onClick);
  sheet.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.dataset.add) { addLink(e.target.dataset.add, e.target.value); } else if (e.key === "Enter" && e.target.dataset.f) e.target.blur(); });
  sheet.addEventListener("paste", function (e) {
    var el = e.target; if (!el.dataset || !el.dataset.add) return;
    var txt = (e.clipboardData || window.clipboardData).getData("text"); e.preventDefault(); addLink(el.dataset.add, txt);
  });
  sheet.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  sheet.addEventListener("dragover", function (e) { var c = e.target.closest(".row"); if (c && e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, "Files") > -1) { e.preventDefault(); c.classList.add("over"); } });
  sheet.addEventListener("dragleave", function (e) { var c = e.target.closest(".row"); if (c) c.classList.remove("over"); });
  sheet.addEventListener("drop", function (e) { var c = e.target.closest(".row"); if (!c || !e.dataTransfer.files.length) return; e.preventDefault(); c.classList.remove("over"); setImage(find(c.dataset.id), e.dataTransfer.files[0]); });
  document.addEventListener("click", function (e) { if (!e.target.closest("#pop") && !e.target.closest("[data-act=cover]")) hidePop(); });
  $("#publish").onclick = publish; $("#discard").onclick = discard; $("#undo").onclick = undo;
  window.addEventListener("beforeunload", function () { if (saveT) { clearTimeout(saveT); navigator.sendBeacon && 0; } });

  function load() {
    return Promise.all([api("GET", "/api/live"), api("GET", "/api/draft"), api("GET", "/api/history"), api("GET", "/api/config")]).then(function (r) {
      live = r[0]; draft = r[1]; histCount = r[2].count; cfg = r[3];
      $("#login").hidden = true; $("#logout").hidden = !useGH; render();
      allItems(draft).forEach(function (i) { lookup(i, false); });
    });
  }
  function showLogin(msg) {
    $("#login").hidden = false; $("#logout").hidden = true;
    $("#lerr").textContent = msg || ""; $("#status").textContent = "Logged out";
    $("#sheet").innerHTML = ""; $("#publish").disabled = $("#discard").disabled = $("#undo").disabled = true;
  }
  $("#lgo").onclick = function () {
    var t = $("#ltok").value.trim(); if (!t) { $("#lerr").textContent = "Paste your token first."; return; }
    $("#lgo").disabled = true; $("#lerr").textContent = "Checking…";
    window.GHBackend.login(t).then(function () { $("#ltok").value = ""; return load(); })
      .catch(function (e) { $("#lerr").textContent = e.message; }).then(function () { $("#lgo").disabled = false; });
  };
  $("#ltok").addEventListener("keydown", function (e) { if (e.key === "Enter") $("#lgo").click(); });
  $("#logout").onclick = function () { window.GHBackend.logout(); showLogin(); };

  // Local admin server answering? use it. Otherwise (the hosted page) log in with a GitHub token.
  var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  (local ? fetch("/api/config") : Promise.reject()).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) { if (typeof j.github !== "boolean") throw 0; return load(); })
    .catch(function () {
      useGH = true;
      if (window.GHBackend.loggedIn()) load().catch(function (e) { window.GHBackend.logout(); showLogin(e.message); });
      else showLogin();
    });
})();
