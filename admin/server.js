// Local admin server: serves the repo + a tiny API. Run: node admin/server.js
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, ".."), CONTENT = path.join(ROOT, "content", "content.json");
const COVERS = path.join(ROOT, "content", "covers"), DRAFT = path.join(__dirname, "draft.json"), HIST = path.join(__dirname, "history");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".md": "text/plain" };
const LINK = /(?:spotify:|open\.spotify\.com\/(?:intl-[a-z]+\/)?)(album|show|episode|track|playlist)[:\/][A-Za-z0-9]+/;
const BLOCK = [/^\/admin\/draft\.json/, /^\/admin\/history/, /^\/admin\/server\.js/, /^\/admin\/config\.json/, /^\/\.git/];

// GitHub publishing: env vars or admin/config.json (git-ignored): { "repo": "owner/name", "branch": "main", "token": "..." }
const CFG = Object.assign({}, fs.existsSync(path.join(__dirname, "config.json")) ? JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8")) : {},
  Object.fromEntries([["repo", process.env.GITHUB_REPO], ["branch", process.env.GITHUB_BRANCH], ["token", process.env.GITHUB_TOKEN]].filter((x) => x[1])));
const GH_API = process.env.GITHUB_API || "https://api.github.com";
const GH = CFG.repo && CFG.token ? { repo: CFG.repo, branch: CFG.branch || "main", token: CFG.token } : null;

async function gh(method, p, body) {
  const r = await fetch(GH_API + "/repos/" + GH.repo + p, {
    method, headers: { Authorization: "Bearer " + GH.token, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "player-admin" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("GitHub " + r.status + ": " + (t.message || "request failed") + (r.status === 401 || r.status === 403 || r.status === 404 ? " (check token, repo and branch)" : ""));
  return t;
}
// One atomic commit with all files: [{ path, buf }]
async function ghCommit(files, message) {
  const ref = await gh("GET", "/git/ref/heads/" + GH.branch), head = ref.object.sha;
  const base = (await gh("GET", "/git/commits/" + head)).tree.sha;
  const tree = [];
  for (const f of files) tree.push({ path: f.path, mode: "100644", type: "blob", sha: (await gh("POST", "/git/blobs", { content: f.buf.toString("base64"), encoding: "base64" })).sha });
  const t = await gh("POST", "/git/trees", { base_tree: base, tree });
  const c = await gh("POST", "/git/commits", { message, tree: t.sha, parents: [head] });
  await gh("PATCH", "/git/refs/heads/" + GH.branch, { sha: c.sha });
  return c.sha;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
function writeAtomic(f, data) { const t = f + ".tmp"; fs.writeFileSync(t, data); fs.renameSync(t, f); }
function send(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise((ok, no) => {
    let n = 0, b = [];
    req.on("data", (c) => { n += c.length; if (n > 40e6) { no(new Error("too large")); req.destroy(); } else b.push(c); });
    req.on("end", () => { try { ok(JSON.parse(Buffer.concat(b).toString() || "{}")); } catch (e) { no(new Error("bad json")); } });
  });
}

function validate(c) {
  if (!c || c.version !== 2 || !Array.isArray(c.sections)) throw new Error("bad format");
  const ids = new Set();
  for (const s of c.sections) {
    if (!s.id || !Array.isArray(s.items)) throw new Error("bad shelf");
    for (const i of [s, ...s.items]) { if (!i.id || ids.has(i.id)) throw new Error("duplicate id " + i.id); ids.add(i.id); }
    for (const i of s.items) {
      if (!LINK.test(i.link || "")) throw new Error("bad link: " + (i.title || i.id));
      if (!i.cover || !["spotify", "custom"].includes(i.cover.source)) throw new Error("bad cover: " + i.id);
      if (i.cover.source === "custom" && !i.cover.image && !i.cover.upload) throw new Error("no picture: " + i.title);
      if (i.cover.image && !/^covers\/[\w.\-]+$/.test(i.cover.image)) throw new Error("bad image path");
    }
  }
}

function summary(live, out) {
  const ids = (c) => c.sections.flatMap((x) => x.items.map((i) => i.id)), a = ids(live), b = ids(out);
  const n = (x, y) => x.filter((i) => !y.includes(i)).length;
  return "Update player content (" + n(b, a) + " added, " + n(a, b) + " removed)";
}

async function publish(c) {
  validate(c);
  const out = JSON.parse(JSON.stringify(c)), files = [];
  for (const s of out.sections) for (const i of s.items) {
    const u = i.cover.upload; delete i.cover.upload;
    if (!u) continue;
    const m = /^data:image\/(png|webp|jpeg);base64,(.+)$/.exec(u);
    if (!m) throw new Error("bad image");
    const name = i.id.replace(/[^\w\-]/g, "") + "-" + Date.now() + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
    files.push({ path: "content/covers/" + name, buf: Buffer.from(m[2], "base64") });
    i.cover.image = "covers/" + name;
  }
  const json = JSON.stringify(out, null, 2) + "\n", prev = readJson(CONTENT);
  files.push({ path: "content/content.json", buf: Buffer.from(json) });
  if (GH) await ghCommit(files, summary(prev, out));   // GitHub first: if it fails nothing local changes
  fs.mkdirSync(COVERS, { recursive: true }); fs.mkdirSync(HIST, { recursive: true });
  fs.copyFileSync(CONTENT, path.join(HIST, Date.now() + ".json"));
  for (const f of files) if (f.path !== "content/content.json") fs.writeFileSync(path.join(ROOT, f.path), f.buf);
  writeAtomic(CONTENT, json);
  if (fs.existsSync(DRAFT)) fs.unlinkSync(DRAFT);
  return out;
}

async function undo() {
  const f = fs.existsSync(HIST) ? fs.readdirSync(HIST).filter((x) => x.endsWith(".json")).sort() : [];
  if (!f.length) throw new Error("nothing to undo");
  const last = path.join(HIST, f[f.length - 1]), c = readJson(last), json = JSON.stringify(c, null, 2) + "\n";
  if (GH) await ghCommit([{ path: "content/content.json", buf: Buffer.from(json) }], "Undo last player content update");
  writeAtomic(CONTENT, json);
  fs.unlinkSync(last);
  if (fs.existsSync(DRAFT)) fs.unlinkSync(DRAFT);
  return c;
}

http.createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  try {
    if (url.startsWith("/api/")) {
      if (req.method === "GET" && url === "/api/live") return send(res, 200, readJson(CONTENT));
      if (req.method === "GET" && url === "/api/draft") return send(res, 200, fs.existsSync(DRAFT) ? readJson(DRAFT) : readJson(CONTENT));
      if (req.method === "GET" && url === "/api/config") return send(res, 200, { github: !!GH, repo: GH && GH.repo, branch: GH && GH.branch });
      if (req.method === "GET" && url === "/api/history") return send(res, 200, { count: fs.existsSync(HIST) ? fs.readdirSync(HIST).length : 0 });
      if (req.method === "PUT" && url === "/api/draft") { const d = await body(req); writeAtomic(DRAFT, JSON.stringify(d)); return send(res, 200, { ok: true }); }
      if (req.method === "POST" && url === "/api/publish") return send(res, 200, await publish(await body(req)));
      if (req.method === "POST" && url === "/api/undo") return send(res, 200, await undo());
      return send(res, 404, { error: "not found" });
    }
    let p = path.join(ROOT, url.endsWith("/") ? url + "index.html" : url);
    if (!p.startsWith(ROOT) || BLOCK.some((r) => r.test(url))) { res.writeHead(403); return res.end(); }
    fs.readFile(p, (e, d) => {
      if (e) { res.writeHead(404); return res.end("not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(d);
    });
  } catch (e) { send(res, 400, { error: e.message }); }
}).listen(process.env.PORT || 8000, () => console.log("Admin: http://localhost:" + (process.env.PORT || 8000) + "/admin/"));
