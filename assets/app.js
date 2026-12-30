/* Kasto v3 — app shell: auth, projects, items, tasks, agents, invites. */
const CFG = {
  url: 'https://mvgctjybdmswosrnicwr.supabase.co',
  anon: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im12Z2N0anliZG1zd29zcm5pY3dyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg2NTk0NjksImV4cCI6MjExNDIzNTQ2OX0.4TpM6a1-xgvoUCfnmWbBHkToDTq9iy5zQqOTyvovc7I'
};
const S = { session: null, me: null, projects: [], project: null, items: [], tasks: [], members: [], agents: [], tab: 'room' };

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toast = (m) => { const t = el('div', 'toast', esc(m)); $('#toasts').append(t); setTimeout(() => t.remove(), 3800); };
const initials = (n) => (n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');

async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json', apikey: CFG.anon, ...(opts.headers || {}) };
  if (S.session) headers.authorization = 'Bearer ' + S.session.access_token;
  const res = await fetch(CFG.url + path, { ...opts, headers });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && (data.message || data.error_description || data.error || data.msg)) || ('HTTP ' + res.status));
  return data;
}

/* ---------- auth ---------- */
function saveSession(s) { S.session = s; if (s) localStorage.setItem('kasto.s', JSON.stringify(s)); else localStorage.removeItem('kasto.s'); }

async function signIn(email, pass) {
  const s = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password: pass }) });
  saveSession(s); await loadMe();
}
async function signUp(email, pass, name) {
  const s = await api('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password: pass }) });
  if (!s.access_token) { await signIn(email, pass); } else saveSession(s);
  await api('/rest/v1/profiles', {
    method: 'POST', headers: { prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify([{ id: S.session.user.id, kind: 'human', email, display_name: name || email.split('@')[0], handle: (email.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9_]/g, '') + Math.floor(Math.random() * 90 + 10) }])
  });
  await loadMe();
}
async function loadMe() {
  const rows = await api('/rest/v1/profiles?select=*&id=eq.' + S.session.user.id);
  S.me = rows[0] || { id: S.session.user.id, display_name: S.session.user.email, kind: 'human' };
}

/* ---------- data ---------- */
async function loadProjects() {
  S.projects = await api('/rest/v1/projects?select=id,slug,name,brief,color&order=created_at.asc');
  const ids = S.projects.map(p => p.id);
  S.counts = {};
  if (ids.length) {
    const rows = await api('/rest/v1/items?select=project_id,status&project_id=in.(' + ids.join(',') + ')');
    rows.forEach(r => { S.counts[r.project_id] = S.counts[r.project_id] || { total: 0, done: 0 }; S.counts[r.project_id].total++; if (r.status === 'اتحلت') S.counts[r.project_id].done++; });
  }
}
async function loadProject(id) {
  S.project = S.projects.find(p => p.id === id);
  const [items, tasks, members, agents] = await Promise.all([
    api('/rest/v1/items?select=*&project_id=eq.' + id + '&order=key.asc&limit=400'),
    api('/rest/v1/tasks?select=*,assignee:assignee_id(id,display_name,handle,kind)&project_id=eq.' + id + '&order=created_at.desc&limit=200'),
    api('/rest/v1/project_members?select=role,profile:profile_id(id,display_name,handle,kind)&project_id=eq.' + id),
    api('/rest/v1/profiles?select=id,display_name,handle,kind&kind=eq.agent&order=created_at.desc')
  ]);
  S.items = items; S.tasks = tasks; S.members = members.map(m => ({ ...m.profile, role: m.role })); S.agents = agents;
  ROOM.sel = null; ROOM.notes = []; ROOM.feed = [];
  await loadRoom();
}

/* ---------- render ---------- */
function showAuth() { $('#boot').hidden = true; $('#auth').hidden = false; $('#app').hidden = true; }
function showApp() { $('#boot').hidden = true; $('#auth').hidden = true; $('#app').hidden = false; renderNav(); }

function renderNav() {
  const nav = $('#projectNav'); nav.innerHTML = '';
  const all = el('a', S.project ? '' : 'on', '<span class="dot"></span>كل المشاريع');
  all.href = '#/'; nav.append(all);
  S.projects.forEach(p => {
    const a = el('a', S.project && S.project.id === p.id ? 'on' : '', '<span class="dot"></span>' + esc(p.name));
    a.href = '#/p/' + p.slug; nav.append(a);
  });
  $('#me').innerHTML = '<span class="avatar">' + esc(initials(S.me.display_name)) + '</span><div><div>' + esc(S.me.display_name) + '</div><div class="muted" style="font-size:11.5px">' + (S.me.kind === 'agent' ? 'وكيل' : 'بشري') + '</div></div>';
}

function renderProjects() {
  S.project = null; renderNav();
  $('#crumbs').textContent = 'المشاريع';
  $('#topActions').innerHTML = '<button class="btn primary" id="np">+ مشروع جديد</button>';
  const v = $('#view'); v.innerHTML = '';
  if (!S.projects.length) { v.innerHTML = '<div class="empty"><h3>مفيش مشاريع بعد</h3><p>اعمل أول مشروع، وبعده تقدر تضيف بنود وتاسكات وتدعي الناس.</p></div>'; return; }
  const g = el('div', 'grid g3');
  S.projects.forEach(p => {
    const c = S.counts[p.id] || { total: 0, done: 0 };
    const card = el('div', 'card');
    card.innerHTML = '<div class="spread"><h3>' + esc(p.name) + '</h3><span class="badge">' + c.total + ' بند</span></div>' +
      '<p class="muted" style="margin:6px 0 14px">' + esc(p.brief || '') + '</p>' +
      '<div class="row"><span class="badge ok">' + c.done + ' اتحل</span><span class="badge warn">' + (c.total - c.done) + ' مفتوح</span></div>';
    card.style.cursor = 'pointer';
    card.onclick = () => location.hash = '#/p/' + p.slug;
    g.append(card);
  });
  v.append(g);
}

function renderProject() {
  renderNav();
  const p = S.project; if (!p) return renderProjects();
  $('#crumbs').textContent = p.name;
  $('#topActions').innerHTML = '<button class="btn" data-go="invite">دعوة</button><button class="btn" data-go="agent">+ وكيل</button><button class="btn primary" data-go="task">+ تاسك</button>';
  const v = $('#view'); v.innerHTML = '';
  const tabs = el('div', 'pill-row');
  [['room', 'الغرفة'], ['overview', 'الحصيلة'], ['tasks', 'التاسكات'], ['people', 'الأعضاء'], ['agents', 'الوكلاء'], ['connect', 'اربط وكيلك']]
    .forEach(([k, label]) => { const b = el('button', 'pill' + (S.tab === k ? ' on' : ''), label); b.onclick = () => { S.tab = k; if (k === 'room') roomSubscribe(); else roomUnsubscribe(); renderProject(); }; tabs.append(b); });
  v.append(tabs);

  if (S.tab === 'room') { roomSubscribe(); return renderRoom(v); }
  if (S.tab === 'overview') return renderOverview(v);
  if (S.tab === 'tasks') return renderTasks(v);
  if (S.tab === 'people') return renderPeople(v);
  if (S.tab === 'agents') return renderAgents(v);
  if (S.tab === 'connect') return renderConnect(v);
}

function renderOverview(v) {
  const total = S.items.length, done = S.items.filter(i => i.status === 'اتحلت').length;
  const open = total - done, high = S.items.filter(i => i.sev === 'عالي' && i.status !== 'اتحلت').length;
  const openTasks = S.tasks.filter(t => t.status !== 'done' && t.status !== 'canceled').length;
  const g = el('div', 'grid g3');
  [['إجمالي البنود', total, ''], ['اتحلت', done, 'ok'], ['مفتوح', open, 'warn'], ['عالي مفتوح', high, 'bad'], ['تاسكات شغالة', openTasks, 'info'], ['أعضاء', S.members.length, '']]
    .forEach(([label, val, cls]) => {
      const c = el('div', 'card');
      c.innerHTML = '<div class="muted">' + label + '</div><div class="kpi">' + val + '</div>' + (cls ? '<span class="badge ' + cls + '">' + label + '</span>' : '');
      g.append(c);
    });
  v.append(g);

  const recent = el('div', 'card'); recent.style.marginTop = '16px';
  recent.innerHTML = '<h3>آخر التاسكات</h3>';
  const list = el('div', 'list'); list.style.marginTop = '12px';
  if (!S.tasks.length) list.innerHTML = '<div class="muted">مفيش تاسكات بعد. اعمل واحد وكلّفه لبشري أو لوكيل.</div>';
  S.tasks.slice(0, 6).forEach(t => list.append(taskRow(t)));
  recent.append(list); v.append(recent);
}

function taskRow(t) {
  const d = el('div', 'item-card');
  const a = t.assignee;
  d.innerHTML = '<div class="spread"><h4>' + esc(t.title) + '</h4><span class="badge ' + (t.status === 'done' ? 'ok' : t.status === 'blocked' ? 'bad' : 'info') + '">' + statusLabel(t.status) + '</span></div>' +
    '<div class="item-meta">' + (a ? '<span class="avatar ' + (a.kind === 'agent' ? 'agent' : '') + '" style="width:20px;height:20px;font-size:10px">' + esc(initials(a.display_name)) + '</span>' + esc(a.display_name) : '<span>مش متكلّف</span>') +
    (t.due_at ? ' · تسليم ' + new Date(t.due_at).toLocaleDateString('ar-EG') : '') + '</div>';
  return d;
}
const statusLabel = (s) => ({ open: 'مفتوح', in_progress: 'شغال', blocked: 'متوقف', review: 'مراجعة', done: 'خلص', canceled: 'ملغي' }[s] || s);

function renderTasks(v) {
  const list = el('div', 'list');
  if (!S.tasks.length) list.innerHTML = '<div class="empty"><h3>مفيش تاسكات</h3><p>أول تاسك: اضغط «+ تاسك» فوق واختار لمين.</p></div>';
  S.tasks.forEach(t => list.append(taskRow(t)));
  v.append(list);
}

function renderItems(v) {
  const list = el('div', 'list');
  const rows = S.items.slice(0, 200);
  if (!rows.length) list.innerHTML = '<div class="empty"><h3>مفيش بنود</h3><p>البنود بتيجي من المراجعة أو من الاستيراد.</p></div>';
  rows.forEach(i => {
    const d = el('div', 'item-card');
    d.innerHTML = '<div class="spread"><h4>' + esc(i.title) + '</h4><span class="badge">' + esc(i.status) + '</span></div>' +
      '<div class="item-meta"><span class="sev ' + esc(i.sev || '') + '"></span>' + esc(i.sev || '—') + ' · ' + esc(i.kind) + ' · ' + esc(i.area === 'site' ? 'الموقع' : 'الداشبورد') + ' · ' + esc(i.key) + '</div>';
    list.append(d);
  });
  v.append(list);
}

function renderPeople(v) {
  const c = el('div', 'card');
  c.innerHTML = '<h3>الأعضاء</h3>';
  S.members.forEach(m => {
    const r = el('div', 'agent-row');
    r.innerHTML = '<span class="avatar ' + (m.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(m.display_name)) + '</span>' +
      '<div style="flex:1"><div>' + esc(m.display_name) + '</div><div class="muted" style="font-size:12px">@' + esc(m.handle) + '</div></div>' +
      '<span class="badge">' + roleLabel(m.role) + '</span>';
    c.append(r);
  });
  v.append(c);
}
const roleLabel = (r) => ({ owner: 'مالك', admin: 'أدمن', reviewer: 'مراجع', viewer: 'مشاهد' }[r] || r);

function renderAgents(v) {
  const c = el('div', 'card');
  c.innerHTML = '<div class="spread"><h3>الوكلاء</h3><button class="btn" data-go="agent">+ وكيل جديد</button></div>' +
    '<p class="muted" style="margin:6px 0 14px">الوكيل مش بيسجل زي البشر. بيتعمل من هنا، وبياخد مفتاح مرة واحدة، وبنبعتله بينج تجريبي على كل قناة قبل ما نستخدمها.</p>';
  if (!S.agents.length) c.innerHTML += '<div class="muted">مفيش وكلاء بعد.</div>';
  S.agents.forEach(a => {
    const r = el('div', 'agent-row');
    r.innerHTML = '<span class="avatar agent">' + esc(initials(a.display_name)) + '</span><div style="flex:1"><div>' + esc(a.display_name) + '</div><div class="muted" style="font-size:12px">@' + esc(a.handle) + '</div></div><span class="badge info">وكيل</span>';
    c.append(r);
  });
  v.append(c);
}

function renderConnect(v) {
  const p = S.project;
  const c = el('div', 'card');
  c.innerHTML = '<h3>اربط وكيلك</h3><p class="muted">أي وكيل يقدر يشتغل بمفتاح واحد ونداء HTTP واحد. مفيش SDK ومفيش تسجيل.</p>' +
    '<pre>curl -H "Authorization: Bearer dgo_live_…" \\\n  ' + CFG.url + '/functions/v1/agent-api/inbox?format=md</pre>' +
    '<p class="muted">بيرجّع التاسكات المعلّقة كنص ماركداون، والوكيل يرد بـ:</p>' +
    '<pre>POST /functions/v1/agent-api/tasks/&lt;id&gt;/comment\n{"body": "خلصت، شوف الصورة"}</pre>' +
    '<p class="muted">وللتأكيد إنه استلم: <code>POST /ack {"delivery_id": 12}</code>. لو مكتبش تأكيد في ١٠ دقايق، بيتحوّل تنبيه للبشري اللي كلّفه.</p>';
  v.append(c);
}

/* ---------- modals ---------- */
function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }

function modalTask() {
  const opts = S.members.map(m => '<option value="' + m.id + '">' + esc(m.display_name) + (m.kind === 'agent' ? ' (وكيل)' : '') + '</option>').join('');
  openModal('<h2>تاسك جديد</h2><div class="form-grid">' +
    '<label>العنوان<input id="tTitle" placeholder="مثال: راجع شاشة الطلبات"></label>' +
    '<label>التفاصيل<textarea id="tBody" rows="3" placeholder="إيه المطلوب بالظبط"></textarea></label>' +
    '<label>لمين<div class="row"><select id="tWho" style="flex:1">' + (opts || '<option value="">مفيش أعضاء</option>') + '</select><span class="badge" id="tKind">—</span></div></label>' +
    '</div><div class="actions"><button class="btn primary" id="tSave">إنشاء</button><button class="btn ghost" id="tCancel">إلغاء</button></div>');
  $('#tCancel').onclick = closeModal;
  const upd = () => { const m = S.members.find(x => x.id === $('#tWho').value); $('#tKind').textContent = m ? (m.kind === 'agent' ? 'وكيل — هيوصله بينج' : 'بشري') : '—'; };
  $('#tWho').onchange = upd; upd();
  $('#tSave').onclick = async () => {
    const title = $('#tTitle').value.trim(); if (!title) return toast('اكتب عنوان التاسك');
    const who = $('#tWho').value || null;
    try {
      const rows = await api('/rest/v1/tasks', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ project_id: S.project.id, title, body: $('#tBody').value.trim() || null, assignee_id: who, created_by: S.me.id }]) });
      closeModal(); toast('اتعمل التاسك'); await loadProject(S.project.id); renderProject();
      if (who) { const m = S.members.find(x => x.id === who); if (m && m.kind === 'agent') notifyAgent(rows[0].id); }
    } catch (e) { toast('مش اتعمل: ' + e.message); }
  };
}

async function notifyAgent(taskId) {
  try {
    const r = await fetch(CFG.url + '/functions/v1/agent-api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.session.access_token }, body: JSON.stringify({ task_id: taskId }) });
    const d = await r.json().catch(() => ({}));
    if (d && d.results) toast('اتبعت تنبيه للوكيل على ' + d.results.length + ' قناة');
  } catch { /* the DB webhook is the safety net */ }
}

function modalInvite() {
  openModal('<h2>دعوة</h2><div class="form-grid">' +
    '<label>الاسم/الوصف (اختياري)<input id="iLabel" placeholder="مثال: شهوده — مراجع"></label>' +
    '<label>الدور<select id="iRole"><option value="reviewer">مراجع</option><option value="admin">أدمن</option><option value="viewer">مشاهد</option></select></label>' +
    '<p class="muted">اللينك بيشتغل مرة واحدة، وصالح ٧ أيام. اللي يفتحه يعمل حساب ويدخل المشروع على طول.</p>' +
    '</div><div class="actions"><button class="btn primary" id="iSave">اعمل اللينك</button><button class="btn ghost" id="iCancel">إلغاء</button></div>');
  $('#iCancel').onclick = closeModal;
  $('#iSave').onclick = async () => {
    const token = crypto.randomUUID().replace(/-/g, '');
    const enc = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const hash = [...new Uint8Array(enc)].map(b => b.toString(16).padStart(2, '0')).join('');
    try {
      await api('/rest/v1/invites', { method: 'POST', body: JSON.stringify([{ project_id: S.project.id, kind: 'human', role: $('#iRole').value, token_hash: hash, label: $('#iLabel').value || null, created_by: S.me.id }]) });
      const link = location.origin + location.pathname + '#/join/' + token;
      openModal('<h2>لينك الدعوة</h2><p class="muted">ابعت اللينك ده للي عايز تدعوه:</p><pre>' + esc(link) + '</pre><div class="actions"><button class="btn" id="copy">نسخ</button><button class="btn ghost" id="done">تم</button></div>');
      $('#copy').onclick = () => { navigator.clipboard.writeText(link); toast('اتنسخ'); };
      $('#done').onclick = closeModal;
    } catch (e) { toast('مش اتعمل: ' + e.message); }
  };
}

function modalAgent() {
  openModal('<h2>وكيل جديد</h2><div class="form-grid">' +
    '<label>الاسم<input id="aName" placeholder="مثال: انستنكت كاستو"></label>' +
    '<label>هيتنبّه إزاي<div class="pill-row" style="margin:0"><button class="pill on" data-ch="webhook">Webhook</button><button class="pill" data-ch="poll">سحب (Poll)</button><button class="pill" data-ch="mqtt">MQTT</button></div></label>' +
    '<label id="urlRow">رابط الويب هوك<input id="aUrl" placeholder="https://agent.example.com/kasto"></label>' +
    '<p class="muted">هنجرّب بينج على القناة قبل ما نستخدمها، ونعرض حالتها في الغرفة.</p>' +
    '</div><div class="actions"><button class="btn primary" id="aSave">إنشاء الوكيل</button><button class="btn ghost" id="aCancel">إلغاء</button></div>');
  let ch = 'webhook';
  document.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { ch = b.dataset.ch; document.querySelectorAll('[data-ch]').forEach(x => x.classList.toggle('on', x === b)); $('#urlRow').hidden = ch !== 'webhook'; });
  $('#aCancel').onclick = closeModal;
  $('#aSave').onclick = async () => {
    try {
      const r = await fetch(CFG.url + '/functions/v1/admin-api/', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.session.access_token }, body: JSON.stringify({ project_id: S.project.id, name: $('#aName').value.trim(), channel: ch, url: $('#aUrl').value.trim() || null }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'failed');
      openModal('<h2>الوكيل جاهز</h2><p class="muted">المفتاح بيظهر مرة واحدة. احفظه عند الوكيل.</p><pre>' + esc(d.key) + '</pre><p class="muted">جرّب فورًا:</p><pre>curl -H "Authorization: Bearer ' + esc(d.key) + '" \\\n  ' + CFG.url + '/functions/v1/agent-api/inbox?format=md</pre><div class="actions"><button class="btn ghost" id="done">تم</button></div>');
      $('#done').onclick = closeModal;
      await loadProject(S.project.id);
    } catch (e) { toast('مش اتعمل: ' + e.message); }
  };
}

/* ---------- router ---------- */
async function route() {
  const h = location.hash || '#/';
  if (!S.session) return showAuth();
  if (h.startsWith('#/p/')) {
    const slug = h.slice(4);
    await loadProjects();
    const p = S.projects.find(x => x.slug === slug);
    if (!p) { location.hash = '#/'; return; }
    await loadProject(p.id);
    showApp(); renderProject();
  } else {
    await loadProjects(); showApp(); renderProjects();
  }
}

/* ---------- boot ---------- */
(function boot() {
  const saved = localStorage.getItem('kasto.s');
  if (saved) { try { S.session = JSON.parse(saved); } catch { } }

  document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t));
    const up = t.dataset.auth === 'up';
    $('#nameRow').hidden = !up;
    $('#authSubmit').textContent = up ? 'إنشاء الحساب' : 'دخول';
    $('#fPass').autocomplete = up ? 'new-password' : 'current-password';
  });

  $('#authForm').onsubmit = async (e) => {
    e.preventDefault();
    const up = !$('#nameRow').hidden;
    const btn = $('#authSubmit'); btn.disabled = true; $('#authErr').hidden = true;
    try {
      if (up) await signUp($('#fEmail').value.trim(), $('#fPass').value, $('#fName').value.trim());
      else await signIn($('#fEmail').value.trim(), $('#fPass').value);
      await route();
    } catch (err) {
      $('#authErr').textContent = err.message; $('#authErr').hidden = false;
    } finally { btn.disabled = false; }
  };

  document.body.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      const k = go.dataset.go;
      if (k === 'task') modalTask();
      if (k === 'invite') modalInvite();
      if (k === 'agent') modalAgent();
      return;
    }
    if (e.target.id === 'np') modalProject();
    if (e.target.id === 'modal') closeModal();
  });

  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  window.addEventListener('hashchange', route);

  (async () => {
    if (!S.session) return showAuth();
    try { await loadMe(); await route(); } catch { saveSession(null); showAuth(); }
  })();
})();

function modalProject() {
  openModal('<h2>مشروع جديد</h2><div class="form-grid">' +
    '<label>الاسم<input id="pName" placeholder="اسم المشروع"></label>' +
    '<label>وصف قصير<textarea id="pBrief" rows="2"></textarea></label>' +
    '</div><div class="actions"><button class="btn primary" id="pSave">إنشاء</button><button class="btn ghost" id="pCancel">إلغاء</button></div>');
  $('#pCancel').onclick = closeModal;
  $('#pSave').onclick = async () => {
    const name = $('#pName').value.trim(); if (!name) return toast('اكتب اسم المشروع');
    const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || ('p' + Date.now());
    try {
      const proj = await api('/rest/v1/rpc/create_project', { method: 'POST', body: JSON.stringify({ p_name: name, p_slug: slug, p_brief: $('#pBrief').value.trim() || null }) });
      closeModal(); toast('اتعمل المشروع'); await loadProjects(); location.hash = '#/p/' + (proj.slug || slug);
    } catch (e) { toast('مش اتعمل: ' + e.message); }
  };
}
