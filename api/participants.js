// RTA Results - participants (Name, Code, Zone only) read from the F.C / MOSC Google Sheets.
// GET  /api/participants?c=fc|mosc   -> { rows:[{name,code,zone,area}], count }
// GET  /api/participants?config=1    -> { fc:bool, mosc:bool }
// POST {user,pass,c,link}            -> save sheet link (staff only; stored in the database, not in the code)
import crypto from "node:crypto";
const USERS = {
  siddiqu: "a30730e590fe4d9704e8503f18907fd74d843d78343f4e081c9b16ee00e7a98a",
  admin:   "b958bea4209b7a50f40395f7ec276379ca25f1663d7a5658640d824c8a492177",
  basit:   "51acef1255e5facebc4f8f3c083839c4223a102afb85a00f59ea8211647a9d1c",
  jaffar:  "f1c4eb8002cab10802056791021fbc5c4ffb6a8635ab02ebee0b3f9ff931f274"
};
const KEY = "rta:plink";
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
async function redis(cmd) {
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error("db " + r.status);
  return (await r.json()).result;
}
function parseCSV(t) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c == '"') { if (t[i + 1] == '"') { f += '"'; i++ } else q = false } else f += c }
    else if (c == '"') q = true; else if (c == ",") { row.push(f); f = "" }
    else if (c == "\n" || c == "\r") { if (c == "\r" && t[i + 1] == "\n") i++; row.push(f); rows.push(row); row = []; f = "" }
    else f += c }
  if (f || row.length) { row.push(f); rows.push(row) }
  return rows.filter(r => r.some(x => String(x).trim()));
}
const norm = s => String(s || "").toLowerCase().replace(/[^a-z]/g, "");
function pick(h, test) { return h.findIndex(test); }
function exportUrl(link) {
  const m = String(link).match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/); if (!m) return null;
  const g = String(link).match(/[#?&]gid=(\d+)/);
  return "https://docs.google.com/spreadsheets/d/" + m[1] + "/export?format=csv" + (g ? "&gid=" + g[1] : "");
}
export default async function handler(req, res) {
  if (!URL_ || !TOKEN) return res.status(503).json({ error: "not_connected" });
  try {
    if (req.method === "GET") {
      const q = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
      if (q.config) { const a = (await redis(["HGETALL", KEY])) || []; const o = {}; for (let i = 0; i < a.length; i += 2) o[a[i]] = !!a[i + 1]; res.setHeader("Cache-Control", "no-store"); return res.status(200).json({ fc: !!o.fc, mosc: !!o.mosc }); }
      const c = q.c === "mosc" ? "mosc" : "fc";
      const link = await redis(["HGET", KEY, c]);
      if (!link) return res.status(404).json({ error: "no_link" });
      const r = await fetch(exportUrl(link), { redirect: "follow" });
      const txt = await r.text();
      if (!r.ok || /^\s*<!doctype html|<html/i.test(txt)) return res.status(502).json({ error: "sheet_not_shared" });
      const rows = parseCSV(txt); if (!rows.length) return res.status(200).json({ rows: [], count: 0 });
      const h = rows[0].map(norm);
      let ni = pick(h, x => x === "name" || x === "studentname" || x === "fullname" || x === "participantname");
      if (ni < 0) ni = pick(h, x => x.includes("name") && !x.includes("father") && !x.includes("husband") && !x.includes("manager") && !x.includes("user"));
      let ci = pick(h, x => x.includes("code") && !x.includes("area")); if (ci < 0) ci = pick(h, x => x.includes("code"));
      const zi = pick(h, x => x.includes("zone"));
      const ai = pick(h, x => x.includes("area"));
      const out = rows.slice(1).map(r => ({ name: String(r[ni] ?? "").trim(), code: ci >= 0 ? String(r[ci] ?? "").trim() : "", zone: zi >= 0 ? String(r[zi] ?? "").trim() : "", area: ai >= 0 ? String(r[ai] ?? "").trim() : "" })).filter(x => x.name);
      res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
      return res.status(200).json({ rows: out, count: out.length });
    }
    if (req.method === "POST") {
      res.setHeader("Cache-Control", "no-store");
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const h = crypto.createHash("sha256").update(String(b.pass || "")).digest("hex");
      if (!USERS[b.user] || USERS[b.user] !== h) return res.status(401).json({ error: "wrong_password" });
      const c = b.c === "mosc" ? "mosc" : "fc";
      const link = String(b.link || "").trim();
      if (link && !exportUrl(link)) return res.status(400).json({ error: "bad_link" });
      if (link) await redis(["HSET", KEY, c, link]); else await redis(["HDEL", KEY, c]);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "method" });
  } catch (e) { return res.status(500).json({ error: "server" }); }
}
