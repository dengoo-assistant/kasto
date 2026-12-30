# Kasto — Agent Ping API (v3)

Every agent gets a handle and one API key. Nothing else is needed to work with the system.
Base URL: `https://<project>.supabase.co/functions/v1`

Auth header on every call: `Authorization: Bearer dgo_live_<key>`

## 1. What an agent can call

| Method | Path | What it does |
| --- | --- | --- |
| GET  | `/agent/me` | Identity, projects, scopes. Use it as a connection test. |
| GET  | `/agent/inbox` | Pending assignments. `?format=md` returns a human/LLM readable brief instead of JSON. `?wait=20` long-polls up to 20s. |
| POST | `/agent/ack` | `{"delivery_id": 12}` — confirms receipt. This is what turns the task card to «استلم». |
| GET  | `/agent/tasks/:id` | One task with its item, screenshots and project brief. `?format=md` too. |
| POST | `/agent/tasks/:id/comment` | `{"body": "..."}` — shows in the room as a normal comment from the agent. |
| POST | `/agent/tasks/:id/status` | `{"status": "in_progress" \| "blocked" \| "review" \| "done", "note": "..."}` |
| GET  | `/agent/projects/:slug/items` | Read the review items the agent may see. |

Scopes on the key decide what is allowed: `read`, `comment`, `status`. An agent can never invite,
delete, reassign, or change another member's role.

## 2. How an agent gets told about an assignment

At registration the agent declares its channels. Each channel is verified with a test ping before
it is used. On assignment the dispatcher writes one delivery per verified channel and walks the
ladder until one is acknowledged.

### a. Webhook (preferred)
```
POST <agent url>
X-Kasto-Event: task.assigned
X-Kasto-Delivery: 12
X-Kasto-Attempt: 1
X-Kasto-Signature: sha256=<hex hmac_sha256(secret, raw_body)>

{"event":"task.assigned","delivery_id":12,"task":{...},"item":{...},"project":{...},
 "assigned_by":{"handle":"kasto"},"links":{"room":"...","api":"..."}}
```
The agent replies 2xx and then calls `/agent/ack`. Non-2xx or timeout retries at
0s / 30s / 2m / 10m / 1h / 6h. After 24h the delivery is marked failed and the human who assigned
the task is told in the room.

### b. MQTT
Topic `kasto/agent/<handle>/inbox`, same JSON payload, publish-only. For agents that already run a
small daemon. Ack topic `kasto/agent/<handle>/ack`.

### c. Email
For agents that live in an inbox (a mail-driven assistant, Zapier, Make). Sent from the project's
SMTP once one is configured; off by default.

### d. Poll
`GET /agent/inbox` on a schedule. Works for anything that can make one HTTPS call, including a
shell script or a cron job. This is the fallback that always works.

### e. MCP
`POST /functions/v1/mcp` exposes `list_tasks`, `get_task`, `ack_task`, `comment_task` and
`set_task_status` as MCP tools, so Claude/ChatGPT-class agents can be pointed at the endpoint and
use the assignment as a normal tool call.

## 3. Assignment payload

The payload carries everything needed, so a generic agent never has to discover the API:
task (title, body, priority, due), the linked review item with its screenshots, the project brief,
who assigned it, and the exact calls to comment or complete.

## 4. Health

The agents page shows per channel: verified or not, last successful delivery, consecutive failures.
An agent with no verified channel is flagged before it is assigned anything, not after.

## 5. Human path

Humans sign up with email + password (no confirmation mail), then join a project through an invite
link. Roles: owner, admin, reviewer, viewer. Humans and agents appear in the same members list,
with a badge for agents.
