// RTA Results - uploaded result files stored in Upstash Redis (hash "rta:up", one field per file).
// GET  /api/results -> { files:[{id,name,by,at,count}], records:[...] }
// POST {user,pass,action:"add",name,records:[...]}  |  {user,pass,action:"remove",id}
import crypto from "node:crypto";
const USERS = {
  siddiqu: ["Siddiqu e Akbar", "a30730e590fe4d9704e8503f18907fd74d843d78343f4e081c9b16ee00e7a98a"],
  admin:   ["Tahir Mahmood",   "b958bea4209b7a50f40395f7ec276379ca25f1663d7a5658640d824c8a492177"],
  basit:   ["Abdul Basit",     "51acef1255e5facebc4f8f3c083839c4223a102afb85a00f59ea8211647a9d1c"],
  jaffar:  ["Syed Jaffar Raza Naqvi", "f1c4eb8002cab10802056791021fbc5c4ffb6a8635ab02ebee0b3f9ff931f274"]
};
const KEY = "rta:up";
const URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const FIELDS = ["name","code","reg","desig","zone","area","course","from","to","result","venue","trainer","marks","year"];
async function redis(cmd) {
  const r = await fetch(URL, { method: "POST", headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error("db " + r.status);
  return (await r.json()).result;
}
const clean = o => { const x = {}; for (const f of FIELDS) x[f] = String(o && o[f] != null ? o[f] : "").trim().slice(0, 200); return x; };
export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!URL || !TOKEN) return res.status(503).json({ error: "not_connected" });
  try {
    if (req.method === "GET") {
      const arr = (await redis(["HGETALL", KEY])) || [];
      const files = [], records = [];
      for (let i = 0; i < arr.length; i += 2) {
        try { const v = JSON.parse(arr[i + 1]); files.push({ id: arr[i], name: v.name, by: v.by, at: v.at, count: (v.records || []).length }); records.push(...(v.records || [])); } catch (e) {}
      }
      files.sort((a, b) => (a.at < b.at ? 1 : -1));
      return res.status(200).json({ files, records });
    }
    if (req.method === "POST") {
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const u = USERS[b.user];
      const h = crypto.createHash("sha256").update(String(b.pass || "")).digest("hex");
      if (!u || u[1] !== h) return res.status(401).json({ error: "wrong_password" });
      if (b.action === "add") {
        const recs = (Array.isArray(b.records) ? b.records : []).slice(0, 5000).map(clean).filter(r => r.name && r.code);
        if (!recs.length) return res.status(400).json({ error: "empty" });
        const name = String(b.name || "Uploaded file").slice(0, 150);
        const id = Date.now().toString(36) + "-" + crypto.randomBytes(3).toString("hex");
        await redis(["HSET", KEY, id, JSON.stringify({ name, by: u[0], at: new Date().toISOString(), records: recs })]);
        return res.status(200).json({ ok: true, id, count: recs.length });
      }
      if (b.action === "remove") {
        await redis(["HDEL", KEY, String(b.id || "")]);
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: "action" });
    }
    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: "server" });
  }
}
