// RTA Results - notices stored in Upstash Redis (Vercel Storage).
// GET  /api/notices            -> { notices: [...] }
// POST /api/notices {user, pass, notices:[...]} -> saves (staff only)
import crypto from "node:crypto";

const USERS = {
  siddiqu: "a30730e590fe4d9704e8503f18907fd74d843d78343f4e081c9b16ee00e7a98a",
  admin:   "b958bea4209b7a50f40395f7ec276379ca25f1663d7a5658640d824c8a492177",
  basit:   "51acef1255e5facebc4f8f3c083839c4223a102afb85a00f59ea8211647a9d1c",
  jaffar:  "f1c4eb8002cab10802056791021fbc5c4ffb6a8635ab02ebee0b3f9ff931f274"
};
const KEY = "rta:notices";
const URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmd) {
  const r = await fetch(URL, { method: "POST", headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error("db " + r.status);
  return (await r.json()).result;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!URL || !TOKEN) return res.status(503).json({ error: "not_connected" });
  try {
    if (req.method === "GET") {
      const v = await redis(["GET", KEY]);
      return res.status(200).json({ notices: v ? JSON.parse(v) : null });
    }
    if (req.method === "POST") {
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const h = crypto.createHash("sha256").update(String(b.pass || "")).digest("hex");
      if (!USERS[b.user] || USERS[b.user] !== h) return res.status(401).json({ error: "wrong_password" });
      const list = (Array.isArray(b.notices) ? b.notices : []).map(x => String(x || "").trim().slice(0, 500)).filter(Boolean).slice(0, 30);
      await redis(["SET", KEY, JSON.stringify(list)]);
      return res.status(200).json({ ok: true, notices: list });
    }
    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: "server" });
  }
}
