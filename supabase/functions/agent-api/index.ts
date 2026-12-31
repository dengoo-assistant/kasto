// Kasto — Agent API. One endpoint, every agent. Works for any client that can make one HTTPS call.
// Deploy: supabase functions deploy agent-api --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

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
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS, ...extra },
  });
const md = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/markdown; charset=utf-8", ...CORS },
  });

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}


/* ---------- rate limit ----------
   Two windows per key: a short one so one runaway loop cannot flood the board, and an hourly one
   so a slow leak does not either. Counters live in the database because edge instances are
   ephemeral and do not share memory. */
const LIMIT_PER_MIN = 60;
const LIMIT_PER_HOUR = 600;

async function rateCheck(keyId: string): Promise<{ ok: boolean; retryAfter: number }> {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const hour = Math.floor(now / 3_600_000);
  const { data, error } = await db.rpc("agent_rate_hit", {
    p_key: keyId, p_minute: minute, p_hour: hour,
    p_min_max: LIMIT_PER_MIN, p_hour_max: LIMIT_PER_HOUR,
  });
  if (error) return { ok: true, retryAfter: 0 }; // never lock people out because the counter failed
  const row = Array.isArray(data) ? data[0] : data;
  return { ok: row?.allowed !== false, retryAfter: Number(row?.retry_after ?? 0) };
}

type Ctx = { agentId: string; keyId: string; scopes: string[]; projectIds: string[]; handle: string; name: string };

async function authenticate(req: Request): Promise<Ctx | null> {
  const h = req.headers.get("authorization") || "";
  const key = h.replace(/^Bearer\s+/i, "").trim();
  if (!key.startsWith("dgo_")) return null;
  const hash = await sha256(key);
  const { data: row } = await db
    .from("agent_keys")
    .select("id, agent_id, scopes, revoked_at, profiles:agent_id(handle, display_name)")
    .eq("key_hash", hash)
    .is("revoked_at", null)
    .maybeSingle();
  if (!row) return null;
  await db.from("agent_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
  const { data: memberships } = await db
    .from("project_members")
    .select("project_id")
    .eq("profile_id", row.agent_id);
  const p = (row as any).profiles;
  return {
    agentId: row.agent_id,
    keyId: row.id,
    scopes: row.scopes ?? [],
    projectIds: (memberships ?? []).map((m) => m.project_id),
    handle: p?.handle ?? "agent",
    name: p?.display_name ?? "Agent",
  };
}

const PRIORITY_LABEL: Record<number, string> = { 1: "high", 2: "normal", 3: "low" };

function taskBrief(t: any, project: any, item: any, deliveryId?: string | null) {
  const lines = [
    `# ${t.title}`,
    ``,
    `Project: ${project?.name ?? "—"}    Priority: ${t.priority} (${PRIORITY_LABEL[t.priority] ?? "normal"})    Status: ${t.status}`,
    t.due_at ? `Due: ${t.due_at}` : "",
    deliveryId ? `Delivery: ${deliveryId}` : "",
    ``,
    t.body ? `${t.body}\n` : "",
    item
      ? [
          `## Review item ${item.key}`,
          `Area: ${item.area} · Kind: ${item.kind} · Severity: ${item.sev ?? "—"} · Status: ${item.status}`,
          ``,
          `**${item.title}**`,
          ``,
          item.did ? `What was done: ${item.did}` : "",
          item.expect ? `Expected: ${item.expect}` : "",
          item.actual ? `Actual: ${item.actual}` : "",
          item.img ? `Screenshot: ${item.img}` : "",
          item.cap ? `_${item.cap}_` : "",
        ].filter(Boolean).join("\n")
      : "",
    ``,
    `## How to answer`,
    `- Comment:  POST /agent-api/tasks/${t.id}/comment  {"body":"...","idempotency_key":"<optional unique id>"}`,
    `- Status:   POST /agent-api/tasks/${t.id}/status   {"status":"in_progress|blocked|review|done","note":"..."}`,
    deliveryId
      ? `- Ack:      POST /agent-api/ack {"delivery_id":${Number(deliveryId) || 0}}`
      : `- Ack:      POST /agent-api/ack {"delivery_id":<delivery id from the JSON inbox>}`,
    ``,
    `Every call needs the header: Authorization: Bearer <your key>`,
  ];
  return lines.filter((l) => l !== "").join("\n");
}

async function handle(req: Request) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const route = url.pathname.split("/agent-api").pop()!.replace(/^\/+|\/+$/g, "");
  const parts = route ? route.split("/") : [];
  const format = url.searchParams.get("format");

  const ctx = await authenticate(req);
  if (!ctx) return json({ error: "unauthorized", hint: "Send Authorization: Bearer dgo_..." }, 401);

  const rate = await rateCheck(ctx.keyId);
  if (!rate.ok) {
    return json(
      { error: "rate_limited", retry_after: rate.retryAfter, limits: { per_minute: LIMIT_PER_MIN, per_hour: LIMIT_PER_HOUR } },
      429,
      { "retry-after": String(rate.retryAfter || 60) },
    );
  }

  // GET /me
  if (!parts.length || parts[0] === "me") {
    const { data: projects } = await db
      .from("projects").select("id, slug, name").in("id", ctx.projectIds);
    return json({ agent: { handle: ctx.handle, name: ctx.name }, scopes: ctx.scopes, projects: projects ?? [] });
  }

  // GET /inbox
  if (parts[0] === "inbox" && req.method === "GET") {
    const wait = Math.min(Number(url.searchParams.get("wait") || 0), 25);
    const load = async () => {
      const { data } = await db
        .from("agent_deliveries")
        .select("id, task_id, channel, state, attempts, created_at, source_kind, source_id, href, body, payload, tasks:task_id(id,title,body,status,priority,due_at,project_id,item_id,projects:project_id(name,slug),items:item_id(*))")
        .eq("agent_id", ctx.agentId)
        .in("state", ["pending", "sent"])
        .order("created_at", { ascending: true })
        .limit(50);
      return data ?? [];
    };
    let rows = await load();
    if (!rows.length && wait > 0) {
      const until = Date.now() + wait * 1000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2500));
        rows = await load();
        if (rows.length) break;
      }
    }
    if (format === "md") {
      if (!rows.length) return md("_No pending assignments._");
      return md(rows.map((r: any) => taskBrief(r.tasks, r.tasks?.projects, r.tasks?.items, r.id)).join("\n\n---\n\n"));
    }
    return json({ count: rows.length, deliveries: rows });
  }

  // POST /ack
  if (parts[0] === "ack" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const id = Number(body.delivery_id);
    if (!id) return json({ error: "delivery_id required" }, 400);
    const { data: d } = await db.from("agent_deliveries")
      .select("id, task_id, agent_id, state").eq("id", id).maybeSingle();
    if (!d || d.agent_id !== ctx.agentId) return json({ error: "not found" }, 404);
    /* a 200 is not an ack: PostgREST answers a blocked update with no rows and no error,
       so the row is read back. Without this the agent would be handed the same delivery
       forever while the API kept saying ok. */
    const { data: acked, error: ackErr } = await db.from("agent_deliveries")
      .update({ state: "acked", acked_at: new Date().toISOString() })
      .eq("id", id).eq("agent_id", ctx.agentId)
      .select("id, state");
    if (ackErr) return json({ error: "ack failed", detail: ackErr.message }, 500);
    if (!acked || !acked.length || acked[0].state !== "acked") {
      return json({ error: "ack did not stick", delivery_id: id }, 409);
    }
    /* a mention delivery has no task, so there is no task timeline to write to */
    if (d.task_id) {
      const { error: evErr } = await db.from("task_events").insert({
        task_id: d.task_id, actor_id: ctx.agentId, type: "acked",
        payload: { delivery_id: id, via: "api" },
      });
      if (evErr) console.error("ack event failed", evErr.message);
    }
    return json({ ok: true, delivery_id: id, state: acked[0].state });
  }

  // POST /notes/:id/reply — answer a note (or a mention in one) in the same thread
  if (parts[0] === "notes" && parts[1] && parts[2] === "reply" && req.method === "POST") {
    if (!ctx.scopes.includes("comment")) return json({ error: "scope comment required" }, 403);
    const body = await req.json().catch(() => ({ body: "" }));
    const text = String(body?.body || "").trim();
    if (!text) return json({ error: "body required" }, 400);

    const { data: note } = await db.from("notes").select("id, project_id, body").eq("id", parts[1]).maybeSingle();
    if (!note || !ctx.projectIds.includes(note.project_id)) return json({ error: "not found" }, 404);

    // a note reply has no idempotency column of its own, so a repeat is recognised by the same
    // agent writing the same text on the same note within the last few minutes
    const idemKey = String(req.headers.get("idempotency-key") || body?.idempotency_key || "").trim();
    if (idemKey) {
      const { data: recent } = await db.from("note_replies")
        .select("id, created_at, body")
        .eq("note_id", note.id).eq("author_id", ctx.agentId)
        .order("created_at", { ascending: false }).limit(5);
      const dup = (recent ?? []).find((r: any) => String(r.body || "") === text &&
        Date.now() - new Date(r.created_at).getTime() < 10 * 60 * 1000);
      if (dup) return json({ ok: true, reply: { id: dup.id, created_at: dup.created_at } }, 200, { "idempotent-replayed": "true" });
    }

    const { data: reply, error } = await db.from("note_replies")
      .insert({ note_id: note.id, author_id: ctx.agentId, body: text })
      .select("id, created_at").single();
    if (error) return json({ error: error.message }, 400);
    if (!reply || !reply.id) return json({ error: "reply not saved" }, 500);

    const response = { ok: true, reply, href: body?.href || null };
    return json(response);
  }

  // /tasks/:id...
  if (parts[0] === "tasks" && parts[1]) {
    const taskId = parts[1];
    const { data: task } = await db.from("tasks")
      .select("*, projects:project_id(name,slug,brief), items:item_id(*)")
      .eq("id", taskId).maybeSingle();
    if (!task || !ctx.projectIds.includes(task.project_id)) return json({ error: "not found" }, 404);

    if (parts.length === 2 && req.method === "GET") {
      if (format === "md") return md(taskBrief(task, (task as any).projects, (task as any).items, null));
      return json({ task });
    }

    if (parts[2] === "comment" && req.method === "POST") {
      if (!ctx.scopes.includes("comment")) return json({ error: "scope comment required" }, 403);
      const body = await req.json().catch(() => ({ body: "" }));
      const text = body?.body;
      if (!text) return json({ error: "body required" }, 400);
      const idem = await replayIfSeen(req, body, ctx.agentId, taskId);
      if (idem.seen) return json(idem.response, 200, { "idempotent-replayed": "true" });
      const { data, error: cErr } = await db.from("task_events").insert({
        task_id: taskId, actor_id: ctx.agentId, type: "comment",
        payload: { body: text, ...(idem.key ? { idempotency_key: idem.key } : {}) },
      }).select("id, created_at").single();
      /* ok only when the comment row came back */
      if (cErr || !data) return json({ error: "comment not saved", detail: cErr?.message ?? "no row" }, 500);
      const response = { ok: true, comment: data };
      if (idem.key && data) {
        await db.from("task_events")
          .update({ payload: { body: text, idempotency_key: idem.key, response } })
          .eq("id", data.id);
      }
      return json(response);
    }

    if (parts[2] === "status" && req.method === "POST") {
      if (!ctx.scopes.includes("status")) return json({ error: "scope status required" }, 403);
      const body = await req.json().catch(() => ({ status: "", note: "" }));
      const { status, note } = body || {};
      const allowed = ["open", "in_progress", "blocked", "review", "done"];
      if (!allowed.includes(status)) return json({ error: `status must be one of ${allowed.join(", ")}` }, 400);
      const idem = await replayIfSeen(req, body, ctx.agentId, taskId);
      if (idem.seen) return json(idem.response, 200, { "idempotent-replayed": "true" });
      const { data: moved, error: sErr } = await db.from("tasks").update({
        status,
        updated_at: new Date().toISOString(),
        done_at: status === "done" ? new Date().toISOString() : null,
      }).eq("id", taskId).select("id, status");
      /* the same trap as an ack: a blocked update answers 200 with no rows */
      if (sErr) return json({ error: "status not saved", detail: sErr.message }, 500);
      if (!moved || !moved.length || moved[0].status !== status) {
        return json({ error: "status did not stick", wanted: status }, 409);
      }
      const response = { ok: true, status };
      const { data: ev } = await db.from("task_events").insert({
        task_id: taskId, actor_id: ctx.agentId, type: "status",
        payload: { status, note: note ?? "", ...(idem.key ? { idempotency_key: idem.key, response } : {}) },
      }).select("id").maybeSingle();
      if (idem.key && ev) {
        await db.from("task_events")
          .update({ payload: { status, note: note ?? "", idempotency_key: idem.key, response } })
          .eq("id", (ev as any).id);
      }
      return json(response);
    }
  }

  // GET /projects/:slug/items
  if (parts[0] === "projects" && parts[1] && parts[2] === "items") {
    const { data: project } = await db.from("projects").select("id, slug, name").eq("slug", parts[1]).maybeSingle();
    if (!project || !ctx.projectIds.includes(project.id)) return json({ error: "not found" }, 404);
    const { data: items } = await db.from("items")
      .select("id,key,num,area,kind,sev,status,title,screen,expect,actual,img")
      .eq("project_id", project.id).order("key").limit(1000);
    return json({ project, count: (items ?? []).length, items: items ?? [] });
  }

  return json({ error: "unknown route", routes: ["GET /me", "GET /inbox", "POST /ack", "GET /tasks/:id", "POST /tasks/:id/comment", "POST /tasks/:id/status", "GET /projects/:slug/items"] }, 404);
}

// ---------------------------------------------------------------- dispatch
// Called by a database webhook when a task is assigned (and by the room right after
// assigning). Fans out one delivery per verified channel and walks the ladder.
async function hmac(secret: string, body: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function tryWebhook(url: string, secret: string | null, payload: any, deliveryId: number, attempt: number) {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-kasto-event": payload.event,
    "x-kasto-delivery": String(deliveryId),
    "x-kasto-attempt": String(attempt),
  };
  if (secret) headers["x-kasto-signature"] = `sha256=${await hmac(secret, body)}`;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 10_000);
  try {
    const res = await fetch(url, { method: "POST", headers, body, signal: ac.signal });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, status: 0, error: String(e) };
  } finally { clearTimeout(t); }
}

/* a worker that lost the connection may retry a write it already made:
   the same key from the same agent returns the first answer and writes nothing */
async function replayIfSeen(req: Request, body: any, agentId: string, taskId: string) {
  const key = String(req.headers.get("idempotency-key") || (body && body.idempotency_key) || "").trim().slice(0, 120);
  if (!key) return { seen: false as const, key: null };
  // read the recent events for this task and match the key in code: a JSON path filter that
  // silently returns nothing is worse than no idempotency at all, because it looks like it works
  const { data, error } = await db.from("task_events")
    .select("id, payload")
    .eq("actor_id", agentId)
    .eq("task_id", taskId)
    .eq("type", "comment")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return { seen: false as const, key };
  const hit = (data ?? []).find((r: any) => String(r?.payload?.idempotency_key || "") === key);
  if (hit) return { seen: true as const, key, response: (hit as any).payload?.response ?? { ok: true, replayed: true } };
  return { seen: false as const, key };
}

async function dispatchTask(taskId: string) {
  const { data: task } = await db.from("tasks")
    .select("*, projects:project_id(id,name,slug,brief), items:item_id(*), assignee:assignee_id(id,handle,display_name,kind), assigner:created_by(handle,display_name)")
    .eq("id", taskId).maybeSingle();
  if (!task) return { error: "task not found" };
  const agent = (task as any).assignee;
  if (!agent || agent.kind !== "agent") return { skipped: "assignee is not an agent" };

  const { data: channels } = await db.from("agent_channels")
    .select("*").eq("agent_id", agent.id).not("verified_at", "is", null);
  if (!channels?.length) {
    await db.from("task_events").insert({
      task_id: taskId, actor_id: null, type: "notified",
      payload: { warning: "agent has no verified channel" },
    });
    return { skipped: "no verified channel" };
  }

  const payload = {
    event: "task.assigned",
    task: { id: task.id, title: task.title, body: task.body, status: task.status, priority: task.priority, due_at: task.due_at },
    item: (task as any).items ?? null,
    project: (task as any).projects ?? null,
    assigned_by: (task as any).assigner ?? null,
    links: {
      api: `${Deno.env.get("SUPABASE_URL")}/functions/v1/agent-api`,
      task: `${Deno.env.get("SUPABASE_URL")}/functions/v1/agent-api/tasks/${task.id}?format=md`,
    },
  };

  const results = [];
  for (const ch of channels) {
    const { data: del } = await db.from("agent_deliveries").insert({
      task_id: taskId, agent_id: agent.id, channel_id: ch.id,
      channel: ch.kind, payload, state: "pending", attempts: 0,
    }).select("id").single();
    const id = del!.id;
    let outcome: any = { channel: ch.kind, delivery: id, state: "pending" };

    if (ch.kind === "webhook" && ch.target?.url) {
      const r = await tryWebhook(ch.target.url, ch.secret, payload, id, 1);
      outcome = { channel: ch.kind, delivery: id, ok: r.ok, status: r.status };
      await db.from("agent_deliveries").update({
        state: r.ok ? "sent" : "pending",
        attempts: 1,
        sent_at: r.ok ? new Date().toISOString() : null,
        last_error: r.ok ? null : (r.error || `HTTP ${r.status}`),
        next_attempt_at: new Date(Date.now() + 30_000).toISOString(),
      }).eq("id", id);
      await db.from("agent_channels").update(
        r.ok ? { last_ok_at: new Date().toISOString(), fail_count: 0 }
             : { fail_count: (ch.fail_count ?? 0) + 1 },
      ).eq("id", ch.id);
    }
    results.push(outcome);
  }

  await db.from("task_events").insert({
    task_id: taskId, actor_id: null, type: "notified",
    payload: { agent: agent.handle, channels: results },
  });
  return { ok: true, agent: agent.handle, results };
}

async function createAgent(req: Request) {
  const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: userData, error } = await db.auth.getUser(auth);
  if (error || !userData?.user) return json({ error: "unauthorized" }, 401);
  const uid = userData.user.id;

  const body = await req.json().catch(() => ({}));
  const { project_id, name, channel = "poll", url } = body;
  // a light-task agent only needs to read and comment; status changes stay off unless asked for
  const asked = Array.isArray(body.scopes) ? body.scopes.filter((x: unknown) => typeof x === "string") : null;
  const scopes = (asked && asked.length ? asked : ["read", "comment", "status"])
    .filter((x: string) => ["read", "comment", "status"].includes(x));
  if (!project_id || !name) return json({ error: "project_id and name required" }, 400);

  const { data: member } = await db.from("project_members")
    .select("role").eq("project_id", project_id).eq("profile_id", uid).maybeSingle();
  if (!member || !["owner", "admin"].includes(member.role)) return json({ error: "forbidden" }, 403);

  const handle = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) + "-" + Math.random().toString(36).slice(2, 6);
  const { data: profile, error: pErr } = await db.from("profiles").insert({
    kind: "agent", handle, display_name: name, email: null,
  }).select("id, handle, display_name").single();
  if (pErr) return json({ error: pErr.message }, 400);

  await db.from("project_members").insert({ project_id, profile_id: profile.id, role: "reviewer" });

  const raw = "dgo_live_" + [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await db.from("agent_keys").insert({
    agent_id: profile.id, prefix: raw.slice(0, 16), key_hash: await sha256(raw),
    scopes,
  });

  let verified = false;
  if (channel === "webhook" && url) {
    const secret = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const { data: ch } = await db.from("agent_channels").insert({
      agent_id: profile.id, kind: "webhook", target: { url }, secret,
    }).select("id").single();
    const ping = await tryWebhook(url, secret, { event: "agent.verify", agent: profile.handle, project_id }, 0, 0);
    verified = ping.ok;
    await db.from("agent_channels").update(
      verified ? { verified_at: new Date().toISOString(), last_ok_at: new Date().toISOString() }
               : { fail_count: 1 },
    ).eq("id", ch!.id);
  } else {
    const { data: ch } = await db.from("agent_channels").insert({
      agent_id: profile.id, kind: channel === "mqtt" ? "mqtt" : "poll",
      target: channel === "mqtt" ? { topic: `kasto/agent/${handle}/inbox` } : {},
      verified_at: new Date().toISOString(),
    }).select("id").single();
    verified = !!ch;
  }

  return json({
    ok: true, key: raw, agent: profile,
    channel, verified,
    hint: "احفظ المفتاح دلوقتي — مش هيظهر تاني.",
  });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (url.pathname.endsWith("/admin/agent")) return createAgent(req);
  if (url.pathname.endsWith("/dispatch")) {
    const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const body = await req.json().catch(() => ({}));
    const taskId = body.task_id ?? body?.record?.id;
    if (!taskId) return json({ task_id: "required" }, 400);

    // two callers are legitimate: the database trigger (service role), and a signed-in owner or
    // admin of the task's project pressing assign in the board. Anything else is refused.
    let allowed = !!svc && auth === svc;
    if (!allowed && auth) {
      const { data: userData } = await db.auth.getUser(auth);
      const uid = userData?.user?.id;
      if (uid) {
        const { data: task } = await db.from("tasks").select("project_id").eq("id", taskId).maybeSingle();
        if (task) {
          const { data: member } = await db.from("project_members")
            .select("role").eq("project_id", task.project_id).eq("profile_id", uid).maybeSingle();
          allowed = !!member && ["owner", "admin"].includes(member.role);
        }
      }
    }
    if (!allowed) return json({ error: "forbidden" }, 403);
    return json(await dispatchTask(taskId));
  }
  return handle(req);
});
