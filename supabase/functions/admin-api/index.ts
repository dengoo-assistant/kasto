// Kasto admin-api — creates AI agent accounts and issues their keys.
// Auth: the caller's Supabase user JWT. Only a project owner/admin may create agents.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-kasto-event, x-kasto-signature",
  "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
  "access-control-max-age": "86400",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b, null, 2), { status: s, headers: { "content-type": "application/json; charset=utf-8", ...CORS } });
const preflight = () => new Response(null, { status: 204, headers: CORS });

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(secret: string, body: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function ping(url: string, secret: string, payload: unknown) {
  const body = JSON.stringify(payload);
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 10_000);
  try {
    const res = await fetch(url, {
      method: "POST", signal: ac.signal,
      headers: { "content-type": "application/json", "x-kasto-event": "agent.verify", "x-kasto-signature": `sha256=${await hmac(secret, body)}` },
      body,
    });
    return { ok: res.ok, status: res.status };
  } catch (e) { return { ok: false, status: 0, error: String(e) }; } finally { clearTimeout(t); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error } = await db.auth.getUser(auth);
  if (error || !u?.user) return json({ error: "unauthorized" }, 401);
  const uid = u.user.id;

  const body = await req.json().catch(() => ({}));
  const { project_id, name, channel = "poll", url, action, agent_id } = body;
  if (!project_id) return json({ error: "project_id required" }, 400);

  const { data: member } = await db.from("project_members")
    .select("role").eq("project_id", project_id).eq("profile_id", uid).maybeSingle();
  if (!member || !["owner", "admin"].includes(member.role)) return json({ error: "forbidden" }, 403);

  /* ---------- key management: list / rotate / revoke, one agent at a time ---------- */
  if (action) {
    const agentIds = (await db.from("project_members").select("profile_id").eq("project_id", project_id)).data ?? [];
    const ids = agentIds.map((m: any) => m.profile_id);
    const agents = (await db.from("profiles").select("id, handle, display_name, kind").in("id", ids)).data ?? [];
    const agentOnly = agents.filter((a: any) => a.kind === "agent");

    if (action === "keys") {
      const keys = (await db.from("agent_keys")
        .select("id, agent_id, prefix, scopes, created_at, last_used_at, revoked_at")
        .in("agent_id", agentOnly.map((a: any) => a.id))).data ?? [];
      return json({ ok: true, agents: agentOnly, keys });
    }

    if (!agent_id || !agentOnly.some((a: any) => a.id === agent_id)) return json({ error: "unknown agent" }, 400);
    const now = new Date().toISOString();

    if (action === "revoke") {
      await db.from("agent_keys").update({ revoked_at: now }).eq("agent_id", agent_id).is("revoked_at", null);
      return json({ ok: true, revoked: true, agent_id });
    }

    if (action === "rotate") {
      // the old key stops working in the same statement that mints the new one
      await db.from("agent_keys").update({ revoked_at: now }).eq("agent_id", agent_id).is("revoked_at", null);
      const raw = "dgo_live_" + [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, "0")).join("");
      const { error: kErr } = await db.from("agent_keys").insert({
        agent_id, prefix: raw.slice(0, 16), key_hash: await sha256(raw), scopes: ["read", "comment", "status"],
      });
      if (kErr) return json({ error: kErr.message }, 400);
      return json({ ok: true, key: raw, agent_id, hint: "احفظ المفتاح دلوقتي — مش هيظهر تاني." });
    }

    return json({ error: "unknown action" }, 400);
  }

  if (!name) return json({ error: "name required" }, 400);

  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "agent";
  const handle = `${base}-${Math.random().toString(36).slice(2, 6)}`;

  const { data: profile, error: pErr } = await db.from("profiles")
    .insert({ kind: "agent", handle, display_name: name, email: null })
    .select("id, handle, display_name").single();
  if (pErr) return json({ error: pErr.message }, 400);

  await db.from("project_members").insert({ project_id, profile_id: profile.id, role: "reviewer" });

  const raw = "dgo_live_" + [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await db.from("agent_keys").insert({
    agent_id: profile.id, prefix: raw.slice(0, 16), key_hash: await sha256(raw),
    scopes: ["read", "comment", "status"],
  });

  let verified = false, detail: any = null;
  if (channel === "webhook" && url) {
    const secret = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const { data: ch } = await db.from("agent_channels")
      .insert({ agent_id: profile.id, kind: "webhook", target: { url }, secret })
      .select("id").single();
    const r = await ping(url, secret, { event: "agent.verify", agent: profile.handle, project_id });
    verified = r.ok; detail = r;
    await db.from("agent_channels").update(
      r.ok ? { verified_at: new Date().toISOString(), last_ok_at: new Date().toISOString() } : { fail_count: 1 },
    ).eq("id", ch!.id);
  } else {
    const kind = channel === "mqtt" ? "mqtt" : "poll";
    const target = kind === "mqtt" ? { topic: `kasto/agent/${handle}/inbox` } : {};
    const { data: ch } = await db.from("agent_channels")
      .insert({ agent_id: profile.id, kind, target, verified_at: new Date().toISOString() })
      .select("id").single();
    verified = !!ch;
  }

  return json({
    ok: true, key: raw, agent: profile, channel, verified, detail,
    scopes: ["read", "comment", "status"],
    hint: "احفظ المفتاح دلوقتي — مش هيظهر تاني.",
  });
});
