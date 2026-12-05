// Local admin server: serves the repo + a tiny API. Run: node admin/server.js
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, ".."), CONTENT = path.join(ROOT, "content", "content.json");
const COVERS = path.join(ROOT, "content", "covers"), DRAFT = path.join(__dirname, "draft.json"), HIST = path.join(__dirname, "history");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".md": "text/plain" };
const LINK = /(?:spotify:|open\.spotify\.com\/(?:intl-[a-z]+\/)?)(album|show|episode|track|playlist)[:\/][A-Za-z0-9]+/;
const BLOCK = [/^\/admin\/draft\.json/, /^\/admin\/history/, /^\/admin\/server\.js/, /^\/\.git/];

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

function publish(c) {
  validate(c);
  const out = JSON.parse(JSON.stringify(c));
  fs.mkdirSync(COVERS, { recursive: true });
  for (const s of out.sections) for (const i of s.items) {
    const u = i.cover.upload; delete i.cover.upload;
    if (!u) continue;
    const m = /^data:image\/(png|webp|jpeg);base64,(.+)$/.exec(u);
    if (!m) throw new Error("bad image");
    const name = i.id.replace(/[^\w\-]/g, "") + "-" + Date.now() + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
    fs.writeFileSync(path.join(COVERS, name), Buffer.from(m[2], "base64"));
    i.cover.image = "covers/" + name;
  }
  fs.mkdirSync(HIST, { recursive: true });
  fs.copyFileSync(CONTENT, path.join(HIST, Date.now() + ".json"));
  writeAtomic(CONTENT, JSON.stringify(out, null, 2) + "\n");
  if (fs.existsSync(DRAFT)) fs.unlinkSync(DRAFT);
  return out;
}

function undo() {
  const f = fs.existsSync(HIST) ? fs.readdirSync(HIST).filter((x) => x.endsWith(".json")).sort() : [];
  if (!f.length) throw new Error("nothing to undo");
  const last = path.join(HIST, f[f.length - 1]), c = readJson(last);
  writeAtomic(CONTENT, JSON.stringify(c, null, 2) + "\n");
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
      if (req.method === "GET" && url === "/api/history") return send(res, 200, { count: fs.existsSync(HIST) ? fs.readdirSync(HIST).length : 0 });
      if (req.method === "PUT" && url === "/api/draft") { const d = await body(req); writeAtomic(DRAFT, JSON.stringify(d)); return send(res, 200, { ok: true }); }
      if (req.method === "POST" && url === "/api/publish") return send(res, 200, publish(await body(req)));
      if (req.method === "POST" && url === "/api/undo") return send(res, 200, undo());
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
