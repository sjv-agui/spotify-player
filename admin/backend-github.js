// Browser-only backend: talks straight to the GitHub API with the parent's token. Same calls as server.js.
(function () {
  var C = { repo: "sjv-agui/spotify-player", branch: "main", api: "https://api.github.com" };
  var LINK = /(?:spotify:|open\.spotify\.com\/(?:intl-[a-z]+\/)?)(album|show|episode|track|playlist)[:\/][A-Za-z0-9]+/;
  var liveSha = null;
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return null; }
  function token() { return ls("gh_token"); }

  function gh(method, p, body) {
    return fetch(C.api + "/repos/" + C.repo + p, {
      method: method, headers: { Authorization: "Bearer " + token(), Accept: "application/vnd.github+json", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (t) {
        if (!r.ok) throw new Error("GitHub " + r.status + ": " + (t.message || "request failed") + (r.status === 401 || r.status === 403 || r.status === 404 ? " (check token, repo and branch)" : ""));
        return t;
      });
    });
  }
  function utf8(b64) { return decodeURIComponent(escape(atob(b64.replace(/\s/g, "")))); }
  function readContent(ref) {
    return gh("GET", "/contents/content/content.json?ref=" + encodeURIComponent(ref || C.branch)).then(function (f) { return { json: JSON.parse(utf8(f.content)), sha: f.sha }; });
  }

  function validate(c) {
    if (!c || c.version !== 2 || !Array.isArray(c.sections)) throw new Error("bad format");
    var ids = {};
    c.sections.forEach(function (s) {
      if (!s.id || !Array.isArray(s.items)) throw new Error("bad shelf");
      [s].concat(s.items).forEach(function (i) { if (!i.id || ids[i.id]) throw new Error("duplicate id " + i.id); ids[i.id] = 1; });
      s.items.forEach(function (i) {
        if (!LINK.test(i.link || "")) throw new Error("bad link: " + (i.title || i.id));
        if (!i.cover || ["spotify", "custom"].indexOf(i.cover.source) < 0) throw new Error("bad cover: " + i.id);
        if (i.cover.source === "custom" && !i.cover.image && !i.cover.upload) throw new Error("no picture: " + i.title);
        if (i.cover.image && !/^covers\/[\w.\-]+$/.test(i.cover.image)) throw new Error("bad image path");
      });
    });
  }
  function summary(prev, out) {
    var ids = function (c) { var a = []; c.sections.forEach(function (s) { s.items.forEach(function (i) { a.push(i.id); }); }); return a; };
    var a = ids(prev), b = ids(out), n = function (x, y) { return x.filter(function (i) { return y.indexOf(i) < 0; }).length; };
    return "Update player content (" + n(b, a) + " added, " + n(a, b) + " removed)";
  }

  // One atomic commit: files = [{ path, content, encoding }]
  function commit(files, message) {
    return gh("GET", "/git/ref/heads/" + C.branch).then(function (ref) {
      var head = ref.object.sha;
      return gh("GET", "/git/commits/" + head).then(function (hc) {
        return Promise.all(files.map(function (f) {
          return gh("POST", "/git/blobs", { content: f.content, encoding: f.encoding }).then(function (b) { return { path: f.path, mode: "100644", type: "blob", sha: b.sha }; });
        })).then(function (tree) {
          return gh("POST", "/git/trees", { base_tree: hc.tree.sha, tree: tree });
        }).then(function (t) {
          return gh("POST", "/git/commits", { message: message, tree: t.sha, parents: [head] });
        }).then(function (c) { return gh("PATCH", "/git/refs/heads/" + C.branch, { sha: c.sha }); });
      });
    });
  }

  function publish(draft) {
    validate(draft);
    var out = JSON.parse(JSON.stringify(draft)), files = [];
    out.sections.forEach(function (s) { s.items.forEach(function (i) {
      var u = i.cover.upload; delete i.cover.upload;
      if (!u) return;
      var m = /^data:image\/(png|webp|jpeg);base64,(.+)$/.exec(u);
      if (!m) throw new Error("bad image");
      var name = i.id.replace(/[^\w\-]/g, "") + "-" + Date.now() + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
      files.push({ path: "content/covers/" + name, content: m[2], encoding: "base64" });
      i.cover.image = "covers/" + name;
    }); });
    return readContent().then(function (cur) {
      if (liveSha && cur.sha !== liveSha) throw new Error("The content changed on GitHub since you opened this page. Reload the page, then re-apply your edit.");
      files.push({ path: "content/content.json", content: JSON.stringify(out, null, 2) + "\n", encoding: "utf-8" });
      return commit(files, summary(cur.json, out)).then(function () {
        ls("admin_draft", null);
        return readContent().then(function (n) { liveSha = n.sha; return out; });
      });
    });
  }

  function undo() {
    return gh("GET", "/commits?sha=" + encodeURIComponent(C.branch) + "&path=content/content.json&per_page=2").then(function (cs) {
      if (cs.length < 2) throw new Error("nothing to undo");
      return Promise.all([readContent(cs[1].sha), readContent()]).then(function (r) {
        return commit([{ path: "content/content.json", content: JSON.stringify(r[0].json, null, 2) + "\n", encoding: "utf-8" }], "Undo last player content update").then(function () {
          ls("admin_draft", null);
          return readContent().then(function (n) { liveSha = n.sha; return n.json; });
        });
      });
    });
  }

  window.GHBackend = {
    loggedIn: function () { return !!token(); },
    logout: function () { ls("gh_token", null); ls("admin_draft", null); },
    login: function (t) {
      ls("gh_token", t.trim());
      return gh("GET", "").then(function (r) {
        if (!r.permissions || !r.permissions.push) throw new Error("This token can't write to " + C.repo + ". It needs Contents: Read and write.");
        return true;
      }).catch(function (e) { ls("gh_token", null); throw e; });
    },
    call: function (m, u, b) {
      if (m === "GET" && u === "/api/live") return readContent().then(function (r) { liveSha = r.sha; return r.json; });
      if (m === "GET" && u === "/api/draft") { var d = ls("admin_draft"); return d ? Promise.resolve(JSON.parse(d)) : readContent().then(function (r) { liveSha = r.sha; return r.json; }); }
      if (m === "PUT" && u === "/api/draft") { ls("admin_draft", JSON.stringify(b)); return Promise.resolve({ ok: true }); }
      if (m === "GET" && u === "/api/history") return gh("GET", "/commits?sha=" + encodeURIComponent(C.branch) + "&path=content/content.json&per_page=2").then(function (cs) { return { count: Math.max(0, cs.length - 1) }; });
      if (m === "GET" && u === "/api/config") return Promise.resolve({ github: true, repo: C.repo, branch: C.branch });
      if (m === "POST" && u === "/api/publish") return publish(b);
      if (m === "POST" && u === "/api/undo") return undo();
      return Promise.reject(new Error("unsupported"));
    },
  };
})();
