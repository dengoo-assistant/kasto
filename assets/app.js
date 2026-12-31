/* Kasto — shell, auth, views, modals. */
const CFG = {
  url: 'https://mvgctjybdmswosrnicwr.supabase.co',
  anon: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im12Z2N0anliZG1zd29zcm5pY3dyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg2NTk0NjksImV4cCI6MjExNDIzNTQ2OX0.4TpM6a1-xgvoUCfnmWbBHkToDTq9iy5zQqOTyvovc7I'
};
const S = {
  session: null, me: null, projects: [], project: null,
  items: [], tasks: [], members: [], agents: [], notes: [], feed: [],
  view: 'home', tab: 'canvas', counts: {}, joinState: null
};

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toast = (m) => { const t = el('div', 'toast', esc(m)); $('#toasts').append(t); setTimeout(() => t.remove(), 3600); };
const initials = (n) => (n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');

async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json', apikey: CFG.anon, ...(opts.headers || {}) };
  if (S.session) headers.authorization = 'Bearer ' + S.session.access_token;
  const res = await fetch(CFG.url + path, { ...opts, headers });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && (data.message || data.error_description || data.error)) || ('HTTP ' + res.status));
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
  if (!s.access_token) await signIn(email, pass); else saveSession(s);
  await api('/rest/v1/profiles', {
    method: 'POST', headers: { prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify([{ id: S.session.user.id, kind: 'human', email, display_name: name || email.split('@')[0], handle: (email.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9_]/g, '') + Math.floor(Math.random() * 90 + 10) }])
  });
  await loadMe();
}
async function loadMe() {
  const rows = await api('/rest/v1/profiles?select=*&id=eq.' + S.session.user.id);
  if (rows && rows.length) { S.me = rows[0]; return; }
  const email = (S.session.user && S.session.user.email) || '';
  const base = (email.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user';
  const row = { id: S.session.user.id, kind: 'human', email: email || null, display_name: base, handle: base + Math.floor(Math.random() * 90 + 10) };
  try { await api('/rest/v1/profiles', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([row]) }); } catch (e) { }
  const again = await api('/rest/v1/profiles?select=*&id=eq.' + S.session.user.id);
  S.me = (again && again[0]) || row;
}

function sessionFromHash() {
  const h = location.hash || '';
  if (!h.includes('access_token')) return null;
  const p = new URLSearchParams(h.replace(/^#/, ''));
  const at = p.get('access_token');
  if (!at) return null;
  let payload = {};
  try { payload = JSON.parse(atob(at.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { }
  history.replaceState(null, '', location.pathname + location.search);
  return { access_token: at, refresh_token: p.get('refresh_token'), user: { id: payload.sub, email: payload.email } };
}

async function sendMagicLink(email) {
  const redirect = location.origin + location.pathname;
  const res = await fetch(CFG.url + '/auth/v1/otp?redirect_to=' + encodeURIComponent(redirect), {
    method: 'POST', headers: { apikey: CFG.anon, 'content-type': 'application/json' },
    body: JSON.stringify({ email, create_user: true, gotrue_meta_security: {} })
  });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.msg || d.message || ('HTTP ' + res.status)); }
  return true;
}

function modalMagic() {
  openModal('<h2>دخول بلينك على الإيميل</h2><div class="form-grid">' +
    '<p class="muted">مش محتاج باسورد. هبعتلك لينك على إيميلك، تدوس عليه وتدخل على طول.</p>' +
    '<label>الإيميل<input id="mEmail" type="email" placeholder="name@example.com"></label>' +
    '</div><div class="actions"><button class="btn primary" id="mSend">ابعت اللينك</button><button class="btn ghost" id="mCancel">إلغاء</button></div>');
  $('#mCancel').onclick = closeModal;
  $('#mSend').onclick = async () => {
    const email = $('#mEmail').value.trim();
    if (!email) return toast('اكتب الإيميل');
    const b = $('#mSend'); b.disabled = true; b.textContent = 'بيتبعت…';
    try {
      await sendMagicLink(email);
      openModal('<h2>شوف إيميلك</h2><p class="muted">بعتنا لينك دخول على <b>' + esc(email) + '</b>. افتح الرسالة واضغط «Sign in» — هترجع على الموقع وانت داخل.</p>' +
        '<p class="muted" style="font-size:12.5px">اللينك بيشتغل مرة واحدة وبيخلص بسرعة. لو مجاش، بص في الـSpam.</p>' +
        '<div class="actions"><button class="btn ghost" id="ok">تم</button></div>');
      $('#ok').onclick = closeModal;
    } catch (e) {
      toast('مش اتبعت: ' + e.message);
      b.disabled = false; b.textContent = 'ابعت اللينك';
    }
  };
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
  S.project = S.projects.find(p => p.id === id) || S.project;
  if (!S.project) return;
  const pid = S.project.id;
  const [items, tasks, members, agents, notes] = await Promise.all([
    api('/rest/v1/items?select=*&project_id=eq.' + pid + '&order=key.asc&limit=400'),
    api('/rest/v1/tasks?select=*,assignee:assignee_id(id,display_name,handle,kind)&project_id=eq.' + pid + '&order=created_at.desc&limit=100'),
    api('/rest/v1/project_members?select=role,profile:profile_id(id,display_name,handle,kind)&project_id=eq.' + pid),
    api('/rest/v1/profiles?select=id,display_name,handle,kind&kind=eq.agent&order=created_at.desc'),
    api('/rest/v1/notes?select=*,author:author_id(id,display_name,handle,kind),replies:note_replies(*,author:author_id(id,display_name,handle,kind))&project_id=eq.' + pid + '&order=created_at.asc&limit=120&note_replies.order=created_at.asc')
  ]);
  S.items = items || []; S.tasks = tasks || [];
  S.members = (members || []).map(m => ({ ...m.profile, role: m.role }));
  S.agents = agents || [];
  S.notes = notes || [];
  S.feed = buildFeed();
}

function buildFeed() {
  const byItem = new Map(S.items.map(i => [i.id, i]));
  const rows = [
    ...S.notes.map(n => ({ at: n.created_at, who: n.author, kind: 'note', text: n.body, item: byItem.get(n.item_id) || null })),
    ...S.notes.flatMap(n => (n.replies || []).map(r => ({ at: r.created_at, who: r.author, kind: 'reply', text: r.body, item: byItem.get(n.item_id) || null }))),
    ...S.tasks.map(t => ({ at: t.created_at, who: t.assignee, kind: 'task', text: t.title, status: t.status }))
  ].filter(x => x.at);
  return rows.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);
}

/* ---------- shell ---------- */
function showAuth() { $('#boot').hidden = true; $('#auth').hidden = false; $('#app').hidden = true; paintInviteBanner(); }
function showApp() { $('#boot').hidden = true; $('#auth').hidden = true; $('#app').hidden = false; paintShell(); }

function paintShell() {
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.view === S.view));
  if (S.me) {
    $('#meAv').textContent = initials(S.me.display_name);
    $('#meAv').classList.toggle('agent', S.me.kind === 'agent');
    $('#meName').textContent = S.me.display_name;
  }
  const mine = S.tasks.filter(t => t.assignee && S.me && t.assignee.id === S.me.id && t.status !== 'done').length;
  const c = $('#myCount');
  if (c) { c.hidden = !mine; c.textContent = mine; }

  const people = S.members.length ? S.members : (S.me ? [S.me] : []);
  const fp = $('#facepile'), more = $('#faceMore');
  if (fp) {
    fp.innerHTML = people.slice(0, 4).map(p => '<span class="avatar ' + (p.kind === 'agent' ? 'agent' : '') + '" title="' + esc(p.display_name) + '">' + esc(initials(p.display_name)) + '</span>').join('');
    if (more) { more.hidden = people.length <= 4; more.textContent = people.length > 4 ? '+' + (people.length - 4) : ''; }
  }
}

/* ---------- views ---------- */
function render() {
  paintShell();
  const v = $('#view'); v.innerHTML = '';
  if (S.view === 'home') return S.project ? renderProject(v) : renderProjectsHome(v);
  if (S.view === 'projects') return renderProjectsHome(v);
  if (S.view === 'mytasks') return renderMyTasks(v);
  if (S.view === 'team') return renderTeam(v);
  if (S.view === 'agents') return renderAgents(v);
  if (S.view === 'settings') return renderSettings(v);
  if (S.view === 'join') return renderJoinState(v);
}

function renderProjectsHome(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:16px"><div><h2 style="font-size:20px">مشاريعي</h2><div class="muted">اختار مشروع تدخل على كانفسه.</div></div><button class="btn primary" id="npBtn">+ مشروع جديد</button></div>';
  const g = el('div', 'grid g3');
  if (!S.projects.length) g.innerHTML = '<div class="empty"><h3>مفيش مشاريع بعد</h3><p>اعمل أول مشروع وابدأ تكلّف شغل.</p></div>';
  S.projects.forEach(p => {
    const c = S.counts[p.id] || { total: 0, done: 0 };
    const b = el('button', 'proj-card');
    b.innerHTML = '<div class="row" style="gap:11px"><span class="proj-icon" style="width:38px;height:38px;border-radius:11px;font-size:15px">' + esc((p.name || '?')[0]) + '</span>' +
      '<div style="flex:1;min-width:0"><div style="font-weight:600;font-size:15px">' + esc(p.name) + '</div><div class="muted" style="font-size:12.5px">' + esc(p.brief || '—') + '</div></div></div>' +
      '<div class="row" style="margin-top:12px;gap:8px"><span class="badge info">' + c.total + ' بند</span><span class="badge ok">' + c.done + ' اتحل</span></div>';
    b.onclick = () => openProject(p.slug);
    g.append(b);
  });
  wrap.append(g);
  v.append(wrap);
  $('#npBtn').onclick = modalProject;
}

function openProject(slug) { location.hash = '#/p/' + slug; }

function renderProject(v) {
  const p = S.project;
  const head = el('div', 'proj-head');
  head.innerHTML =
    '<div class="proj-title">' +
      '<span class="proj-icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="4.5" width="17" height="15" rx="4"/><path d="M8 14.5l3-3 2.5 2.5 2-2 3 3"/><circle cx="9" cy="9" r="1.3" fill="currentColor" stroke="none"/></svg></span>' +
      '<div style="flex:1;min-width:0"><h1>' + esc(p.name) + '</h1><div class="sub">' + esc(p.brief || 'مساحة شغل') + '</div></div>' +
      '<span class="state-pill"><span class="dot"></span>' + (S.tab === 'canvas' ? 'شغال' : 'شغال') + '</span>' +
    '</div>' +
    '<div class="proj-tabs">' +
      [['canvas', 'الكانفس'], ['tasks', 'المهام'], ['activity', 'النشاط'], ['members', 'الأعضاء']]
        .map(([k, l]) => '<button data-tab="' + k + '" class="' + (S.tab === k ? 'on' : '') + '">' + l + '</button>').join('') +
    '</div>';
  v.append(head);
  head.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    S.tab = b.dataset.tab;
    const base = '#/p/' + S.project.slug;
    history.replaceState(null, '', S.tab === 'canvas' ? base : base + '/' + S.tab);
    render();
  });

  if (S.tab === 'canvas') return renderCanvasTab(v);
  if (S.tab === 'tasks') return renderTasksTab(v);
  if (S.tab === 'activity') return renderActivityTab(v);
  if (S.tab === 'members') return renderMembersTab(v);
}

function renderCanvasTab(v) {
  const body = el('div', 'proj-body');
  const cw = el('div', 'canvas-wrap'); cw.id = 'canvasWrap';
  body.append(cw);
  body.append(livePanel());
  v.append(body);
  CANVAS.mount(cw);
  mountLive(body.querySelector('.live'));
}

/* ---------- live panel ---------- */
function livePanel() {
  const p = el('aside', 'live');
  p.innerHTML = '<div class="live-h"><h3>النشاط المباشر</h3><span class="live-state"><span class="dot"></span>Live</span>' +
    '<button class="live-close" id="liveClose" aria-label="اقفل" type="button">×</button></div><div class="live-list" id="liveList"></div>';
  return p;
}

function mountLive(panel) {
  if (!panel) return;
  const list = panel.querySelector('#liveList');
  paintLiveList(list);
  if (window.innerWidth <= 1080) {
    const fab = el('button', 'sheet-fab', 'النشاط المباشر');
    fab.onclick = () => panel.classList.toggle('open');
    $('#app').append(fab);
    CANVAS._fab = fab;
  }
  panel.querySelector('.live-h').onclick = () => { if (window.innerWidth <= 1080) panel.classList.remove('open'); };
  const lc = panel.querySelector('#liveClose');
  if (lc) lc.onclick = (e) => { e.stopPropagation(); panel.classList.remove('open'); };
}

function paintLiveList(list) {
  if (!list) return;
  if (!S.feed.length) { list.innerHTML = '<div class="live-empty">لسه مفيش نشاط في المشروع ده. أول نوت أو تاسك هيظهر هنا.</div>'; return; }
  list.innerHTML = S.feed.slice(0, 14).map(f => {
    const w = f.who || {};
    const verb = f.kind === 'note' ? 'كتب نوت' : f.kind === 'reply' ? 'رد على نوت' : f.kind === 'task' ? 'اتكلّف بتاسك' : 'عمل حركة';
    return '<div class="live-row"><span class="av ' + (w.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(w.display_name)) + '</span>' +
      '<div><div class="live-txt"><b>' + esc(w.display_name || 'النظام') + '</b> ' + verb + (f.text ? ': ' + esc(String(f.text).slice(0, 90)) : '') + '</div>' +
      '<div class="live-time">' + when(f.at) + '</div></div></div>';
  }).join('');
}

function when(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'دلوقتي';
  if (diff < 3600) return Math.floor(diff / 60) + ' دقيقة';
  if (diff < 86400) return Math.floor(diff / 3600) + ' ساعة';
  return Math.floor(diff / 86400) + ' يوم';
}

/* ---------- tasks / activity / members ---------- */
const statusLabel = (s) => ({ open: 'مفتوح', in_progress: 'شغال', blocked: 'متوقف', review: 'مراجعة', done: 'خلص', canceled: 'ملغي' }[s] || s);

function taskRow(t) {
  const a = t.assignee;
  const d = el('div', 'item-card');
  d.innerHTML = '<div class="spread"><h4>' + esc(t.title) + '</h4><span class="badge ' + (t.status === 'done' ? 'ok' : t.status === 'blocked' ? 'bad' : 'info') + '">' + statusLabel(t.status) + '</span></div>' +
    '<div class="item-meta">' + (a ? '<span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' + esc(a.display_name) : '<span>مش متكلّف</span>') +
    (t.due_at ? ' · تسليم ' + new Date(t.due_at).toLocaleDateString('ar-EG') : '') + '</div>';
  return d;
}

function renderTasksTab(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">المهام</h2><div class="muted">تاسكات المشروع — بشر ووكلاء على نفس الجدول.</div></div><button class="btn primary" data-go="task">+ تاسك</button></div>';
  const list = el('div', 'list');
  if (!S.tasks.length) list.innerHTML = '<div class="empty"><h3>مفيش تاسكات</h3><p>اعمل أول تاسك وكلّفه لبشري أو لوكيل.</p></div>';
  S.tasks.forEach(t => list.append(taskRow(t)));
  wrap.append(list); v.append(wrap);
}

function renderActivityTab(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<h2 style="font-size:17px;margin-bottom:14px">النشاط</h2>';
  const list = el('div', 'list');
  if (!S.feed.length) list.innerHTML = '<div class="empty"><h3>مفيش نشاط بعد</h3><p>النوتس والردود والتاسكات بتظهر هنا أول ما تحصل.</p></div>';
  S.feed.forEach(f => {
    const w = f.who || {};
    const row = el('div', 'item-card');
    row.innerHTML = '<div class="row"><span class="avatar sm ' + (w.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(w.display_name)) + '</span>' +
      '<div style="flex:1"><b style="font-size:13.5px">' + esc(w.display_name || 'النظام') + '</b> <span class="muted">' +
      (f.kind === 'note' ? 'كتب نوت' : f.kind === 'reply' ? 'رد' : 'اتكلّف بتاسك') + '</span>' +
      (f.text ? '<div class="muted" style="font-size:13px">' + esc(String(f.text).slice(0, 160)) + '</div>' : '') + '</div>' +
      '<span class="muted" style="font-size:11.5px">' + when(f.at) + '</span></div>';
    list.append(row);
  });
  wrap.append(list); v.append(wrap);
}

function renderMembersTab(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">الأعضاء</h2><div class="muted">بشر ووكلاء في نفس المشروع.</div></div><div class="row"><button class="btn" data-go="invite">دعوة</button><button class="btn" data-go="agent">+ وكيل</button></div></div>';
  const g = el('div', 'grid g2');
  S.members.forEach(m => {
    const c = el('div', 'card');
    c.innerHTML = '<div class="row"><span class="avatar lg ' + (m.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(m.display_name)) + '</span>' +
      '<div style="flex:1"><div style="font-weight:600">' + esc(m.display_name) + '</div><div class="muted" style="font-size:12.5px"><span class="handle">@' + esc(m.handle) + '</span></div></div>' +
      '<span class="badge ' + (m.kind === 'agent' ? 'warn' : 'info') + '">' + (m.kind === 'agent' ? 'وكيل' : roleLabel(m.role)) + '</span></div>';
    g.append(c);
  });
  if (!S.members.length) g.innerHTML = '<div class="empty"><h3>لسه لوحدك</h3><p>ابعت دعوة أو ضيف وكيل.</p></div>';
  wrap.append(g); v.append(wrap);
}
const roleLabel = (r) => ({ owner: 'مالك', admin: 'أدمن', reviewer: 'مراجع', viewer: 'مشاهد' }[r] || r);

function renderMyTasks(v) {
  const wrap = el('div', 'pad');
  const mine = S.tasks.filter(t => t.assignee && S.me && t.assignee.id === S.me.id);
  wrap.innerHTML = '<h2 style="font-size:17px;margin-bottom:14px">مهامي</h2>';
  const list = el('div', 'list');
  if (!mine.length) list.innerHTML = '<div class="empty"><h3>مفيش مهام عليك</h3><p>لما حد يكلّفك بتاسك هيظهر هنا.</p></div>';
  mine.forEach(t => list.append(taskRow(t)));
  wrap.append(list); v.append(wrap);
}

function renderTeam(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<h2 style="font-size:17px;margin-bottom:14px">فريقي</h2>';
  const g = el('div', 'grid g3');
  S.members.forEach(m => {
    const c = el('div', 'card');
    c.innerHTML = '<div class="row"><span class="avatar lg ' + (m.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(m.display_name)) + '</span>' +
      '<div><div style="font-weight:600">' + esc(m.display_name) + '</div><div class="muted" style="font-size:12px">' + (m.kind === 'agent' ? 'وكيل ذكاء اصطناعي' : roleLabel(m.role)) + '</div></div></div>';
    g.append(c);
  });
  if (!S.members.length) g.innerHTML = '<div class="empty"><h3>مفيش أعضاء</h3><p>افتح مشروع وابعت دعوة.</p></div>';
  wrap.append(g); v.append(wrap);
}

function renderAgents(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">وكلاء الذكاء الاصطناعي</h2><div class="muted">الوكيل بيتعمل من جوه المشروع، بياخد مفتاح مرة واحدة، ومش بيتسجل زي البشر.</div></div><button class="btn primary" data-go="agent">+ وكيل</button></div>';
  const list = el('div', 'list');
  if (!S.agents.length) list.innerHTML = '<div class="empty"><h3>مفيش وكلاء</h3><p>ضيف وكيل واديله مفتاحه — هيعرف يقرا التاسكات ويرد لوحده.</p></div>';
  S.agents.forEach(a => {
    const row = el('div', 'item-card');
    row.innerHTML = '<div class="row"><span class="avatar agent lg">' + esc(initials(a.display_name)) + '</span>' +
      '<div style="flex:1"><b>' + esc(a.display_name) + '</b><div class="muted" style="font-size:12px"><span class="handle">@' + esc(a.handle) + '</span></div></div><span class="badge warn">وكيل</span></div>';
    list.append(row);
  });
  wrap.append(list);
  const c = el('div', 'card'); c.style.marginTop = '16px';
  c.innerHTML = '<h3>اربط وكيلك</h3><p class="muted" style="margin:6px 0 10px">أي وكيل بيشتغل بمفتاح واحد ونداء HTTP واحد. مفيش SDK ومفيش تسجيل.</p>' +
    '<pre>curl -H "Authorization: Bearer dgo_live_…" \\\n  ' + CFG.url + '/functions/v1/agent-api/inbox?format=md</pre>' +
    '<p class="muted" style="margin-top:10px">بيرجّع التاسكات المعلّقة كماركداون، والوكيل يرد بـ<code>POST /tasks/&lt;id&gt;/comment</code> ويأكّد بـ<code>POST /ack</code>.</p>';
  wrap.append(c);
  v.append(wrap);
}

function renderSettings(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<h2 style="font-size:17px;margin-bottom:14px">الإعدادات</h2>';
  const c = el('div', 'card');
  c.innerHTML = '<div class="row"><span class="avatar lg">' + esc(initials(S.me && S.me.display_name)) + '</span>' +
    '<div style="flex:1"><div style="font-weight:600">' + esc(S.me && S.me.display_name) + '</div><div class="muted" style="font-size:12.5px">' + esc(S.me && S.me.email) + '</div></div>' +
    '<span class="badge info">' + (S.me && S.me.kind === 'agent' ? 'وكيل' : 'بشري') + '</span></div>' +
    '<div class="actions" style="justify-content:flex-start"><button class="btn" id="logoutBtn">تسجيل خروج</button></div>';
  wrap.append(c); v.append(wrap);
  $('#logoutBtn').onclick = () => { saveSession(null); location.hash = ''; showAuth(); };
}

/* ---------- items slide-over ---------- */
const ITEMS = { q: '', status: '', sev: '', sel: null };

function openItems(sel) {
  const s = $('#slide'), h = $('#slideH'), b = $('#slideB');
  s.classList.add('open');
  h.innerHTML = '<div style="flex:1"><b style="font-size:15px">البنود</b> <span class="muted">' + S.items.length + ' بند</span></div>' +
    '<button class="btn ghost sm" id="slideClose">اقفل</button>';
  $('#slideClose').onclick = closeSlide;
  paintItemsList();
  if (sel) paintItem(sel);
}

function closeSlide() { $('#slide').classList.remove('open'); ITEMS.sel = null; }

function paintItemsList() {
  const b = $('#slideB');
  const rows = S.items.filter(i => {
    if (ITEMS.status && i.status !== ITEMS.status) return false;
    if (ITEMS.sev && i.sev !== ITEMS.sev) return false;
    const q = ITEMS.q.trim();
    if (!q) return true;
    return (i.title + ' ' + (i.screen || '') + ' ' + i.key + ' ' + (i.num || '')).includes(q);
  });
  b.innerHTML = '<div class="filters"><input id="iq" placeholder="دوّر في البنود…" value="' + esc(ITEMS.q) + '">' +
    '<select id="ist"><option value="">كل الحالات</option>' + ['جديد', 'اتحلت', 'إعادة اختبار'].map(x => '<option' + (ITEMS.status === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>' +
    '<select id="isv"><option value="">كل الخطورات</option>' + ['عالي', 'متوسط', 'منخفض'].map(x => '<option' + (ITEMS.sev === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></div>' +
    '<div class="muted" style="font-size:12px;margin-bottom:8px">' + rows.length + ' بند</div><div id="itemList"></div>';
  const list = $('#itemList');
  rows.slice(0, 200).forEach(i => {
    const btn = el('button', 'ritem' + (ITEMS.sel === i.id ? ' on' : ''));
    btn.innerHTML = '<span class="ritem-num">' + esc(i.num || '—') + '</span><span><b>' + esc(i.title) + '</b>' +
      '<span class="ritem-meta"><span class="dot ' + sevClass(i.sev) + '"></span>' + esc(i.sev || '—') + ' · ' + esc(i.kind) + ' · ' + esc(i.status) + '</span></span>';
    btn.onclick = () => paintItem(i.id);
    list.append(btn);
  });
  $('#iq').oninput = e => { ITEMS.q = e.target.value; const keep = ITEMS.sel; paintItemsList(); if (keep) paintItem(keep); const q = $('#iq'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } };
  $('#ist').onchange = e => { ITEMS.status = e.target.value; paintItemsList(); };
  $('#isv').onchange = e => { ITEMS.sev = e.target.value; paintItemsList(); };
}

function sevClass(sev) { return sev === 'عالي' ? 'bad' : sev === 'متوسط' ? 'warn' : sev === 'منخفض' ? 'ok' : ''; }

function paintItem(id) {
  ITEMS.sel = id;
  const i = S.items.find(x => x.id === id); if (!i) return;
  const b = $('#slideB');
  const notes = S.notes.filter(n => n.item_id === id);
  const ev = Array.isArray(i.ev) ? i.ev : [];
  b.innerHTML = '<div class="spread"><div><div class="muted" style="font-size:12px">بند ' + esc(i.num || '') + ' · ' + esc(i.key) + '</div><h3 style="font-size:16px;margin-top:2px">' + esc(i.title) + '</h3></div><button class="btn ghost sm" id="backList">→ القايمة</button></div>' +
    '<div class="row" style="gap:6px;flex-wrap:wrap;margin:10px 0 14px"><span class="badge ' + sevClass(i.sev) + '">' + esc(i.sev || '—') + '</span><span class="badge">' + esc(i.kind) + '</span><span class="badge">' + esc(i.area === 'site' ? 'الموقع' : 'الداشبورد') + '</span><span class="badge info">' + esc(i.status) + '</span></div>' +
    '<dl class="facts">' +
      (i.screen ? '<dt>الشاشة</dt><dd>' + esc(i.screen) + '</dd>' : '') +
      (i.did ? '<dt>اللي عملته</dt><dd>' + esc(i.did) + '</dd>' : '') +
      (i.expect ? '<dt>المتوقع</dt><dd>' + esc(i.expect) + '</dd>' : '') +
      (i.actual ? '<dt>اللي حصل</dt><dd>' + esc(i.actual) + '</dd>' : '') +
      (i.cap ? '<dt>تعليق الصورة</dt><dd>' + esc(i.cap) + '</dd>' : '') +
    '</dl>' +
    (i.img ? '<a class="shot" href="' + esc(i.img) + '" target="_blank" rel="noopener"><img src="' + esc(i.img) + '" alt="" loading="lazy"></a>' : '') +
    (ev.length ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:12px">' + ev.map(e => '<a class="badge" href="' + esc(e.h) + '" target="_blank" rel="noopener">' + esc(e.t) + '</a>').join('') + '</div>' : '') +
    '<h4 style="font-size:13.5px;margin:14px 0 8px">النوتس (' + notes.length + ')</h4>' +
    (notes.length ? notes.map(noteCard).join('') : '<div class="muted" style="font-size:13px">مفيش نوت على البند ده.</div>') +
    '<form class="note-form" id="noteForm"><textarea id="noteText" rows="2" placeholder="اكتب نوت… (Ctrl+Enter يحفظ)"></textarea><button class="btn primary sm" type="submit" style="justify-self:end">حفظ</button></form>';
  $('#backList').onclick = () => paintItemsList();
  const form = $('#noteForm');
  form.onsubmit = async (e) => { e.preventDefault(); const body = $('#noteText').value.trim(); if (!body) return; await addNote(i.id, body); paintItem(i.id); };
  $('#noteText').onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') form.requestSubmit(); };
  b.querySelectorAll('[data-reply]').forEach(btn => btn.onclick = async () => {
    const nid = btn.getAttribute('data-reply');
    const input = document.getElementById('reply-' + nid);
    const body = (input.value || '').trim(); if (!body) return;
    await addReply(nid, body); paintItem(i.id);
  });
}

function noteCard(n) {
  const a = n.author || {};
  const replies = (n.replies || []).map(r => {
    const ra = r.author || {};
    return '<div class="reply"><span class="avatar sm ' + (ra.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(ra.display_name)) + '</span>' +
      '<div><b>' + esc(ra.display_name || '؟') + '</b> <span class="muted">' + when(r.created_at) + '</span><div class="reply-b">' + esc(r.body) + '</div></div></div>';
  }).join('');
  return '<div class="note"><div class="note-h"><span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' +
    '<b>' + esc(a.display_name || '؟') + '</b><span class="muted" style="margin-inline-start:auto">' + when(n.created_at) + '</span></div>' +
    '<div class="note-b">' + esc(n.body) + '</div>' +
    (replies ? '<div class="replies">' + replies + '</div>' : '') +
    '<div class="reply-form"><input id="reply-' + n.id + '" placeholder="رد…"><button class="btn sm" data-reply="' + n.id + '">رد</button></div></div>';
}

async function addNote(itemId, body) {
  await api('/rest/v1/notes', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ project_id: S.project.id, item_id: itemId, body, author_id: S.me.id, page: 'canvas' }]) });
  await api('/rest/v1/item_events', { method: 'POST', body: JSON.stringify([{ item_id: itemId, actor_id: S.me.id, type: 'note', payload: { body } }]) });
  await refreshProject();
}
async function addReply(noteId, body) {
  await api('/rest/v1/note_replies', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ note_id: noteId, author_id: S.me.id, body }]) });
  await refreshProject();
}

async function refreshProject() {
  if (!S.project) return;
  await loadProject(S.project.id);
  const open = $('#slide').classList.contains('open');
  render();
  if (open) { openItems(ITEMS.sel); }
}

/* ---------- modals ---------- */
function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }

function modalTask() {
  if (!S.project) return toast('افتح مشروع الأول');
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
      closeModal(); toast('اتعمل التاسك'); await refreshProject();
      if (who) { const m = S.members.find(x => x.id === who); if (m && m.kind === 'agent') notifyAgent(rows[0].id); }
    } catch (e) { toast('مش اتعمل: ' + e.message); }
  };
}

async function notifyAgent(taskId) {
  try {
    const r = await fetch(CFG.url + '/functions/v1/agent-api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.session.access_token }, body: JSON.stringify({ task_id: taskId }) });
    const d = await r.json().catch(() => ({}));
    if (d && d.results) toast('اتبعت تنبيه للوكيل على ' + d.results.length + ' قناة');
  } catch { /* the DB trigger is the safety net */ }
}

function modalInvite() {
  if (!S.project) return toast('افتح مشروع الأول');
  openModal('<h2>دعوة</h2><div class="form-grid">' +
    '<label>الاسم/الوصف (اختياري)<input id="iLabel" placeholder="مثال: شهوده — مراجع"></label>' +
    '<label>الدور<select id="iRole"><option value="reviewer">مراجع</option><option value="admin">أدمن</option><option value="viewer">مشاهد</option></select></label>' +
    '<p class="muted">اللينك بيشتغل مرة واحدة، وصالح ٧ أيام.</p>' +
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
  if (!S.project) return toast('افتح مشروع الأول');
  openModal('<h2>وكيل جديد</h2><div class="form-grid">' +
    '<label>الاسم<input id="aName" placeholder="مثال: Kasto AI"></label>' +
    '<label>هيتنبّه إزاي<div class="row" style="margin:0"><button class="pill on" data-ch="webhook">Webhook</button><button class="pill" data-ch="poll">سحب</button><button class="pill" data-ch="mqtt">MQTT</button></div></label>' +
    '<label id="urlRow">رابط الويب هوك<input id="aUrl" placeholder="https://agent.example.com/kasto"></label>' +
    '<p class="muted">هنجرّب بينج على القناة قبل ما نستخدمها.</p>' +
    '</div><div class="actions"><button class="btn primary" id="aSave">إنشاء الوكيل</button><button class="btn ghost" id="aCancel">إلغاء</button></div>');
  let ch = 'webhook';
  $$('[data-ch]').forEach(b => b.onclick = () => { ch = b.dataset.ch; $$('[data-ch]').forEach(x => x.classList.toggle('on', x === b)); $('#urlRow').hidden = ch !== 'webhook'; });
  $('#aCancel').onclick = closeModal;
  $('#aSave').onclick = async () => {
    try {
      const r = await fetch(CFG.url + '/functions/v1/admin-api/', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.session.access_token }, body: JSON.stringify({ project_id: S.project.id, name: $('#aName').value.trim(), channel: ch, url: $('#aUrl').value.trim() || null }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'failed');
      openModal('<h2>الوكيل جاهز</h2><p class="muted">المفتاح بيظهر مرة واحدة. احفظه عند الوكيل.</p><pre>' + esc(d.key) + '</pre><div class="actions"><button class="btn ghost" id="done">تم</button></div>');
      $('#done').onclick = closeModal;
      await refreshProject();
    } catch (e) { toast('مش اتعمل: ' + e.message); }
  };
}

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

/* ---------- invite join ---------- */
function pendingInvite() { try { return localStorage.getItem('kasto.invite') || ''; } catch { return ''; } }
function setPendingInvite(t) { try { if (t) localStorage.setItem('kasto.invite', t); else localStorage.removeItem('kasto.invite'); } catch { } }

function inviteErrorText(code) {
  return ({
    invalid: 'اللينك ده مش صحيح — اتأكد إنك نسخته كامل.',
    used: 'اللينك ده اتستخدم قبل كده. اطلب دعوة جديدة من مالك المشروع.',
    expired: 'اللينك ده انتهت صلاحيته. اطلب دعوة جديدة.',
    auth: 'محتاج تسجل دخول الأول عشان نضيفك.',
    profile: 'في مشكلة في حسابك — اعمل دخول تاني وجرّب.'
  })[code] || 'مش عرفنا نستخدم الدعوة. جرّب تاني أو اطلب دعوة جديدة.';
}

function paintInviteBanner() {
  const b = $('#inviteBanner'); if (!b) return;
  const t = pendingInvite();
  b.hidden = !t;
  if (t) b.innerHTML = '<b>معاك دعوة لمشروع على كاستو</b><span>سجّل دخول (أو اعمل حساب جديد) وهنضيفك على المشروع على طول.</span>';
}

async function joinFlow(token) {
  if (token) setPendingInvite(token);
  const t = pendingInvite();
  if (!t) { S.view = 'projects'; location.hash = '#/projects'; return; }
  if (!S.session) { showAuth(); paintInviteBanner(); return; }
  S.view = 'join'; S.joinState = { loading: true }; showApp(); render();
  try {
    const r = await api('/rest/v1/rpc/redeem_invite', { method: 'POST', body: JSON.stringify({ p_token: t }) });
    if (r && r.ok) {
      setPendingInvite('');
      S.joinState = { ok: true, name: r.name, slug: r.slug, role: r.role, already: !!r.already };
      await loadProjects(); render();
      setTimeout(() => { location.hash = '#/p/' + r.slug; }, 1100);
      return;
    }
    S.joinState = { error: (r && r.error) || 'unknown' };
    render();
  } catch (e) {
    S.joinState = { error: 'unknown', detail: e.message };
    render();
  }
}

function renderJoinState(v) {
  const st = S.joinState || {};
  const wrap = el('div', 'pad');
  if (st.loading) {
    wrap.innerHTML = '<div class="join-card"><div class="spinner" style="margin:0 auto 12px"></div><h2>بنجهّز الدعوة…</h2><p class="muted">ثانية واحدة.</p></div>';
    v.append(wrap); return;
  }
  if (st.ok) {
    wrap.innerHTML = '<div class="join-card ok"><div class="jc-ic">✓</div><h2>' + (st.already ? 'إنت عضو بالفعل' : 'اتضفت على المشروع') + '</h2>' +
      '<p>«' + esc(st.name || '') + '» · ' + esc(roleLabel(st.role)) + '</p><p class="muted" style="margin-top:6px">بندخّلك على المشروع…</p></div>';
    v.append(wrap); return;
  }
  wrap.innerHTML = '<div class="join-card bad"><div class="jc-ic">!</div><h2>الدعوة مشتغلتش</h2><p>' + esc(inviteErrorText(st.error)) + '</p>' +
    '<div class="row" style="justify-content:center;margin-top:16px"><button class="btn primary" id="jHome">روح للرئيسية</button></div></div>';
  v.append(wrap);
  const b = $('#jHome'); if (b) b.onclick = () => { setPendingInvite(''); S.view = 'projects'; location.hash = '#/projects'; };
}

/* ---------- router ---------- */
async function route() {
  const h = location.hash || '#/';
  const head = h.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (head[0] === 'join' && head[1]) return joinFlow(head[1]);
  if (!S.session) return showAuth();
  const parts = head;
  if (parts[0] === 'p' && parts[1]) {
    const slug = parts[1];
    const tab = ['canvas', 'tasks', 'activity', 'members'].includes(parts[2]) ? parts[2] : 'canvas';
    await loadProjects();
    const p = S.projects.find(x => x.slug === slug);
    if (!p) { S.view = 'projects'; showApp(); render(); return; }
    await loadProject(p.id);
    S.view = 'home'; S.tab = tab; showApp(); render();
    return;
  }
  await loadProjects();
  if (S.projects.length && !S.project) await loadProject(S.projects[0].id);
  S.view = ['projects', 'mytasks', 'team', 'agents', 'settings'].includes(parts[0]) ? parts[0] : 'home';
  showApp(); render();
}

/* ---------- boot ---------- */
(function boot() {
  const fromHash = sessionFromHash();
  const wantRoute = new URLSearchParams(location.search).get('r');
  if (wantRoute) { history.replaceState(null, '', location.pathname + '#' + (wantRoute.startsWith('/') ? wantRoute : '/' + wantRoute)); }
  if (fromHash) saveSession(fromHash);
  const saved = localStorage.getItem('kasto.s');
  if (saved) { try { S.session = JSON.parse(saved); } catch { } }

  $$('.tabs-switch .tab').forEach(t => t.onclick = () => {
    $$('.tabs-switch .tab').forEach(x => x.classList.toggle('on', x === t));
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
      if (pendingInvite()) await joinFlow(); else await route();
    } catch (err) {
      $('#authErr').textContent = err.message; $('#authErr').hidden = false;
    } finally { btn.disabled = false; }
  };

  $$('#nav button').forEach(b => b.onclick = () => {
    S.view = b.dataset.view;
    if (window.innerWidth <= 900) toggleSide(false);
    if (S.view === 'home') {
      const slug = (S.project && S.project.slug) || (S.projects[0] && S.projects[0].slug);
      if (slug) { location.hash = '#/p/' + slug; return; }
      S.view = 'projects';
    }
    history.replaceState(null, '', '#/' + S.view);
    render();
  });

  document.body.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      const k = go.dataset.go;
      if (k === 'task') modalTask();
      if (k === 'invite') modalInvite();
      if (k === 'agent') modalAgent();
      return;
    }
  });

  const magicBtn = $('#magicBtn');
  if (magicBtn) magicBtn.onclick = (e) => { e.preventDefault(); modalMagic(); };
  $('#inviteBtn').onclick = modalInvite;
  $('#whoBtn').onclick = () => { S.view = 'settings'; render(); };
  $('#bellBtn').onclick = () => toast(S.feed.length ? S.feed.length + ' حدث جديد' : 'مفيش إشعارات جديدة');
  $('#menuBtn').onclick = () => toggleSide(true);
  $('#scrim').onclick = () => { toggleSide(false); closeSlide(); };
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

  const focusSearch = () => { const i = $('#globalSearch'); if (i) i.focus(); };
  $('#searchBox').onclick = focusSearch;
  $('#globalSearch').oninput = (e) => {
    const q = e.target.value.trim();
    if (q.length < 2) return;
    ITEMS.q = q;
    if (!$('#slide').classList.contains('open')) {
      openItems();
      // on a phone the sheet covers the topbar, so the caret must move to the sheet's own field
      if (window.innerWidth <= 900) { const iq = $('#iq'); if (iq) { iq.focus(); iq.setSelectionRange(iq.value.length, iq.value.length); } }
    } else paintItemsList();
  };
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); focusSearch(); }
    if (e.key === 'Escape') { closeModal(); closeSlide(); toggleSide(false); }
  });

  window.addEventListener('hashchange', route);
  if (false) {
    setTimeout(() => {
      const d = document.documentElement;
      const r = (sel) => { const e = document.querySelector(sel); if (!e) return 'none'; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), Math.round(b.width)].join(','); };
      document.title = 'DBG w' + d.clientWidth + ' sw' + d.scrollWidth + ' side[' + r('#side') + '] main[' + r('.main') + '] top[' + r('.topbar') + '] search[' + r('.search') + '] right[' + r('.top-right') + ']';
    }, 2200);
  }

  (async () => {
    if (!S.session) { await route(); return; }
    try { await loadMe(); await route(); } catch { saveSession(null); showAuth(); }
  })();
})();

function toggleSide(open) {
  const s = $('#side'); if (!s) return;
  s.classList.toggle('open', open);
  $('#scrim').hidden = !open;
}
