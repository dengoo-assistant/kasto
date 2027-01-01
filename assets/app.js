/* Kasto — shell, auth, views, modals. */
const CFG = {
  url: 'https://mvgctjybdmswosrnicwr.supabase.co',
  anon: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im12Z2N0anliZG1zd29zcm5pY3dyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg2NTk0NjksImV4cCI6MjExNDIzNTQ2OX0.4TpM6a1-xgvoUCfnmWbBHkToDTq9iy5zQqOTyvovc7I'
};
const S = {
  session: null, me: null, projects: [], project: null,
  items: [], tasks: [], members: [], agents: [], notes: [], feed: [],
  notifs: [], mentions: [],
  view: 'home', tab: 'canvas', counts: {}, joinState: null,
  spot: null
};

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* ---------- toasts: one shape, one motion, four kinds ---------- */
const T_ICON = {
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  err: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 8v5M12 17h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 16v-5M12 7h.01"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-4"/></svg>'
};
const T_MS = { ok: 3000, err: 5200, info: 3400, undo: 6500 };
function toastKind(m) {
  const s = String(m || '');
  if (/^(مش|مقدرت|خطأ|فشل|تعذّر)/.test(s) || /مش (اتعمل|اتحفظ|اتمسح|اتشال|اتظبط)/.test(s)) return 'err';
  if (/^(اترجع|اتعمل تاني|رجعت)/.test(s)) return 'info';
  return 'ok';
}
function toast(m, opts) {
  const o = typeof opts === 'string' ? { kind: opts } : (opts || {});
  const kind = o.kind || toastKind(m);
  const host = $('#toasts'); if (!host) return null;
  while (host.children.length >= 3) host.firstElementChild.remove();
  const t = el('div', 'toast k-' + kind);
  t.innerHTML = '<span class="t-ic">' + (o.icon || T_ICON[kind] || T_ICON.ok) + '</span>' +
    '<span class="t-m">' + esc(m) + '</span>' +
    (o.action ? '<button class="t-act" type="button">' + esc(o.action.label) + '</button>' : '') +
    '<span class="t-bar"></span>';
  host.append(t);
  const ms = o.timeout || T_MS[kind] || 3200;
  const bar = t.querySelector('.t-bar');
  if (bar) bar.style.animationDuration = ms + 'ms';
  let done = false;
  const kill = () => { if (done) return; done = true; t.classList.add('out'); setTimeout(() => t.remove(), 210); };
  const timer = setTimeout(kill, ms);
  t.onclick = (e) => { if (e.target.closest('.t-act')) return; clearTimeout(timer); kill(); };
  if (o.action) t.querySelector('.t-act').onclick = () => { clearTimeout(timer); kill(); try { o.action.run(); } catch (err) { console.warn(err); } };
  try { if (navigator.vibrate) navigator.vibrate(kind === 'err' ? [16, 36, 16] : 11); } catch { }
  return t;
}
/* a change the user can take back: one call pushes the undo entry and shows the same toast */
function toastUndo(msg, entry) {
  if (entry && typeof histPush === 'function') histPush(entry);
  toast(msg, { kind: 'undo', action: entry ? { label: 'تراجع', run: () => histUndo() } : undefined });
}
const initials = (n) => (n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');

/* humans are circles, agents are squircles with the spark: one look, used everywhere */
function personHue(name) {
  let h = 0;
  const t = String(name || '?');
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return 8 + (h % 34);
}
function avatarHTML(p, size) {
  const agent = p && p.kind === 'agent';
  const name = (p && p.display_name) || '؟';
  const cls = 'avatar ' + (size || '') + (agent ? ' agent' : '');
  const style = agent ? '' : ' style="--h:' + personHue(name) + '"';
  return '<span class="' + cls + '"' + style + ' title="' + esc(name) + '">' + esc(initials(name)) + '</span>';
}
/* ---------- spotlight: follow one person's work on the board ---------- */
function spotGet() { try { return JSON.parse(localStorage.getItem('kasto_spot') || 'null'); } catch { return null; } }
function spotSet(s) {
  S.spot = s;
  try { if (s) localStorage.setItem('kasto_spot', JSON.stringify(s)); else localStorage.removeItem('kasto_spot'); } catch { }
}
function startSpot(m) {
  spotSet({ id: m.id, name: m.display_name, handle: m.handle, kind: m.kind || 'human' });
  S.tab = 'canvas';
  const base = '#/p/' + (S.project ? S.project.slug : '');
  history.replaceState(null, '', base);
  render();
  toast('بتتبّع ' + (m.display_name || '') + ' دلوقتي');
}
function stopSpot() { spotSet(null); render(); }

function relAgo(iso) {
  const t = iso ? new Date(iso).getTime() : 0;
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return 'قبل ' + m + ' دقيقة';
  const h = Math.round(m / 60);
  if (h < 24) return 'قبل ' + h + ' ساعة';
  return 'قبل ' + Math.round(h / 24) + ' يوم';
}

/* the live line: what this person is doing right now, from their real activity */
function spotNowText(s) {
  const peers = [...(CANVAS.peers || new Map()).values()].filter(Boolean);
  const on = peers.some(p => p && p.id === s.id);
  const f = (S.feed || []).find(x => x && x.who && x.who.id === s.id);
  const age = f && f.at ? (Date.now() - new Date(f.at).getTime()) : Infinity;
  if (f && age < 6 * 3600000) {
    const what = f.kind === 'note' ? 'بيكتب نوت' : f.kind === 'reply' ? 'بيرد على كومنت' : f.kind === 'task' ? 'شغّال على تاسك' : 'بيتحرّك في المشروع';
    const where = f.item_title ? ' على «' + f.item_title + '»' : '';
    return { text: what + where + ' · ' + relAgo(f.at), live: true };
  }
  if (on) return { text: s.kind === 'agent' ? 'متصل ومستني شغل' : 'متصل دلوقتي', live: true };
  return { text: 'مش متصل دلوقتي', live: false };
}

function spotBar() {
  const s = S.spot; if (!s) return null;
  const m = (S.members || []).find(x => x.id === s.id) || s;
  const bar = el('div', 'spot-bar');
  bar.innerHTML =
    '<div class="sb-who">' + avatarHTML(m, 'lg') +
    '<div class="sb-id"><div class="sb-name">' + esc(m.display_name || s.name) + (s.kind === 'agent' ? ' <span class="live-ai">AI</span>' : '') +
    '</div><div class="sb-now" id="spotNow"><span class="sb-dot"></span>…</div></div></div>' +
    '<div class="sb-tasks" id="spotTasks"></div>' +
    '<button class="sb-x" id="spotStop" type="button" aria-label="قف التتبّع"><span>قف التتبّع</span>×</button>';
  bar.querySelector('#spotStop').onclick = stopSpot;
  return bar;
}

function paintSpot() {
  const s = S.spot; if (!s) return;
  const nowEl = document.getElementById('spotNow');
  const host = document.getElementById('spotTasks');
  if (!nowEl) return;
  const st = spotNowText(s);
  nowEl.innerHTML = '<span class="sb-dot' + (st.live ? ' on' : '') + '"></span>' + esc(st.text);
  if (!host) return;
  const mine = (S.tasks || []).filter(t => (t.assignee_id || (t.assignee && t.assignee.id)) === s.id);
  const open = mine.filter(t => t.status !== 'done');
  const done = mine.length - open.length;
  host.innerHTML = '<span class="sb-count"><b>' + open.length + '</b> مفتوحة · ' + done + ' خلصت</span>' +
    open.slice(0, 3).map(t => '<span class="sb-chip" title="' + esc(t.title) + '">' + esc(t.title) + '</span>').join('') +
    (open.length > 3 ? '<span class="sb-more">+' + (open.length - 3) + '</span>' : '');
}

/* any avatar rendered elsewhere still gets its own colour */
function paintAvatarHues(root) {
  (root || document).querySelectorAll('.avatar:not(.agent),.av:not(.agent)').forEach(el => {
    if (el.dataset.hue) return;
    el.style.setProperty('--h', personHue(el.getAttribute('title') || el.textContent || '?'));
    el.dataset.hue = '1';
  });
}

async function refreshSession() {
  if (!S.session || !S.session.refresh_token) return 'dead';
  if (S.refreshing) return S.refreshing;
  S.refreshing = (async () => {
    try {
      const rc = new AbortController();
      const rk = setTimeout(() => { try { rc.abort(); } catch { } }, 8000);
      let r;
      try {
        r = await fetch(CFG.url + '/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          headers: { apikey: CFG.anon, 'content-type': 'application/json' },
          body: JSON.stringify({ refresh_token: S.session.refresh_token }),
          signal: rc.signal
        });
      } finally { clearTimeout(rk); }
      /* only a rejected refresh token kills the session; a network hiccup must not */
      if (r.status === 400 || r.status === 401) return 'dead';
      if (!r.ok) return 'net';
      const d = await r.json();
      if (!d.access_token) return 'net';
      saveSession(Object.assign({}, S.session, {
        access_token: d.access_token,
        refresh_token: d.refresh_token || S.session.refresh_token,
        expires_at: d.expires_at || null
      }));
      return 'ok';
    } catch { return 'net'; }
    finally { S.refreshing = null; }
  })();
  return S.refreshing;
}

/* the session is gone: a rejected token must land on the sign-in screen.
   a dead session that keeps retrying is a loader that never ends. */
function sessionDead(msg) {
  if (!S.session) { try { showAuth(); } catch { } return; }
  saveSession(null);
  try { showAuth(); } catch { }
  try {
    const err = $('#authErr');
    if (err) { err.textContent = msg || 'الجلسة انتهت — ادخل تاني.'; err.hidden = false; }
  } catch { }
}

async function api(path, opts = {}, _retried) {
  const headers = { 'content-type': 'application/json', apikey: CFG.anon, ...(opts.headers || {}) };
  if (S.session) headers.authorization = 'Bearer ' + S.session.access_token;
  const ctl = new AbortController();
  const killer = setTimeout(() => { try { ctl.abort(); } catch { } }, 15000);
  let res;
  try {
    res = await fetch(CFG.url + path, { ...opts, headers, signal: ctl.signal });
  } finally { clearTimeout(killer); }
  if (res.status === 401 && !_retried && S.session && S.session.refresh_token) {
    const rs = await refreshSession();
    if (rs === 'ok') return api(path, opts, true);
    if (rs === 'dead') sessionDead();
    throw new Error('network');
  } else if (res.status === 401 && S.session) {
    sessionDead();
  }
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && (data.message || data.error_description || data.error)) || ('HTTP ' + res.status));
  return data;
}

/* a write is only a write when the server shows it back.
   PostgREST answers a blocked delete or update with 204 and no rows, so a client that trusts the
   status code tells the person "deleted" over a row that never moved. Every delete in the app
   goes through here and only reports success when the row came back. */
async function apiWrite(path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {}, { prefer: 'return=representation' });
  const res = await api(path, Object.assign({}, opts, { headers }));
  const rows = Array.isArray(res) ? res : (res == null ? [] : [res]);
  if (!rows.length) throw new Error('السيرفر مارجّعش الصف — العملية مش متأكدة');
  return rows;
}
async function apiDelete(path) { return apiWrite(path, { method: 'DELETE' }); }

/* ---------- auth ---------- */
/* ---------- English display layer ---------- */
const EN = {
  'الإعدادات': 'Settings', 'الرئيسية': 'Home', 'مهامي': 'My tasks', 'مشاريعي': 'Projects',
  'فريقي': 'Team', 'وكلاء الذكاء الاصطناعي': 'AI agents', 'الكانفس': 'Canvas', 'المهام': 'Tasks',
  'النشاط': 'Activity', 'الحقول': 'Fields', 'التكاملات': 'Integrations', 'الأعضاء': 'Members',
  'دخول': 'Sign in', 'حساب جديد': 'Create account', 'تسجيل خروج': 'Sign out',
  'مشروع جديد': '+ New project', 'تاسك': '+ Task', 'اقفل': 'Close', 'امسح': 'Clear',
  'نسخ': 'Copy', 'تم': 'Done', 'إلغاء': 'Cancel', 'إنشاء': 'Create', 'رد': 'Reply',
  'قايمة': 'List', 'كانبان': 'Board', 'لحظي': 'live',
  'النشاط المباشر': 'Live activity', 'البنود': 'Items', 'الأعضاء': 'Members',
  'بيانات البلاغ': 'Report details', 'شيك ليست': 'Checklist', 'تفاصيل البند': 'Item details',
  'مفيش نشاط بعد': 'No activity yet',
  'النوتس والردود والتاسكات بتظهر هنا أول ما تحصل.': 'Notes, replies and tasks show up here as they happen.',
  'مفيش بنود': 'No items', 'المشروع فاضي.': 'This project is empty.',
  'مفيش تاسكات': 'No tasks', 'اعمل أول تاسك وكلّفه لبشري أو لوكيل.': 'Create the first task and assign it to a human or an agent.',
  'مفيش مهام عليك': 'Nothing assigned to you', 'لما حد يكلّفك بتاسك هيظهر هنا.': 'When someone assigns you a task it shows up here.',
  'مفيش وكلاء': 'No agents', 'ضيف وكيل واديله مفتاحه — هيعرف يقرا التاسكات ويرد لوحده.': 'Add an agent and give it a key — it can read tasks and reply on its own.',
  'مفيش أعضاء': 'No members', 'افتح مشروع وابعت دعوة.': 'Open a project and send an invite.',
  'لسه لوحدك': 'Still just you', 'ابعت دعوة أو ضيف وكيل.': 'Send an invite or add an agent.',
  'موعد التسليم': 'Due date', 'الشاشة': 'Screen', 'المتوقع': 'Expected', 'اللي حصل': 'Actual',
  'اللي عملته': 'What I did', 'تعليق الصورة': 'Image caption', 'السجل': 'Activity log',
  'المرفقات': 'Attachments', '+ ضيف مرفق': '+ Add attachment', 'التعليقات': 'Comments',
  'اتحلت': 'Resolved', 'جديد': 'New', 'إعادة اختبار': 'Retest', 'لسه فيها مشكلة': 'Still broken',
  'متعذّر بسبب الصلاحيات': 'Blocked by permissions',
  'عالي': 'High', 'متوسط': 'Medium', 'منخفض': 'Low', 'ملاحظة': 'Note', 'اقتراح': 'Suggestion',
  'بج': 'Bug', 'سيكيورتي': 'Security', 'الموقع': 'Site', 'الداشبورد': 'Dashboard',
  'مفتوح': 'Open', 'خلص': 'Done', 'شغال': 'Active', 'مكلّف': 'Assigned',
  'في الموعد': 'On time', 'متوسط الإنجاز': 'Avg. completion', 'خطورة عالية': 'High severity',
  'أداء الوكلاء': 'Agent performance', 'من التاسكات والنشاط الفعلي، مش تقديرات': 'From real tasks and activity, not estimates',
  'كل الحالات': 'All statuses', 'كل الخطورات': 'All severities', 'كل الأنواع': 'All kinds',
  'مسح الفلاتر': 'Clear filters', 'دوّر في البنود…': 'Search items…',
  'مفيش إشعارات لسه. لما حد يعمل منشن ليك هيظهر هنا.': 'No notifications yet. Mentions of you will show up here.',
  'افتحه في تاب جديد': 'Open in a new tab', 'القايمة': 'List', '→ القايمة': '→ List',
  'بند': 'item', 'بنود': 'items', 'دقيقة': 'min', 'ساعة': 'h', 'يوم': 'd',
  'ملاحظة': 'Note', 'إعادة إرسال': 'Resend', 'إلغاء': 'Cancel', 'ابعت بالإيميل': 'Send by email',
  'نسخ اللينك': 'Copy link', 'افتح التطبيق': 'Open the app',
  'مراجعة': 'Review', 'ملغي': 'Cancelled', 'مفتوح': 'Open', 'خلص': 'Done', 'جديد': 'New',
  'متصل': 'Online', 'دعوة': 'Invite', 'الدعوات': 'Invites', 'اللينك بيشتغل مرة واحدة': 'The link works once',
  'جاهز — مستني تاسك يتكلّف له': 'Ready — waiting for a task', 'لقطة من الموقع': 'Screenshot from the site',
  'متوقف': 'Paused', 'ملغية': 'Cancelled', 'منتهية': 'Expired',
  'بشر ووكلاء في نفس المشروع.': 'Humans and agents in one project.', '+ وكيل': '+ Agent',
  'الأولوية': 'Priority', 'عالي': 'High', 'متوسط': 'Medium', 'منخفض': 'Low', 'بدون': 'None',
  'تاجات': 'Tags', 'تاج جديد': 'new tag', 'شيك ليست': 'Checklist', 'ضيف خطوة…': 'Add a step…', 'مفيش خطوات لسه.': 'No steps yet.', 'ضيف': 'Add',
  'التكرار': 'Repeat', 'بدون تكرار': 'No repeat', 'كل يوم': 'Daily', 'كل أسبوع': 'Weekly', 'كل شهر': 'Monthly',
  'لما البند يخلص هيتعمل نسخة جديدة لوحدها': 'A fresh copy is created when this is marked done',
  'اكتب تعليق… اكتب @ لمنشن حد': 'Write a comment… type @ to mention', 'إرسال': 'Send',
  'بيتحمّل…': 'Loading…', 'مفيش تعليقات لسه.': 'No comments yet.',
  'مالك': 'Owner', 'مراجع': 'Reviewer', 'وكيل': 'Agent', 'منشن': 'Mention', 'كتب نوت': 'Note',
  'اتكلّف بتاسك': 'Assigned', 'اختيار من قائمة': 'Select', 'نص': 'Text', 'رقم': 'Number', 'تاريخ': 'Date',
  'الوكيل بيتعمل من جوه المشروع، بياخد مفتاح مرة واحدة، ومش بيتسجل زي البشر.': 'An agent is created inside the project, gets a key once, and never signs up like a human.',
  'اربط وكيلك': 'Connect your agent',
  'أي وكيل بيشتغل بمفتاح واحد ونداء HTTP واحد. مفيش SDK ومفيش تسجيل.': 'Any agent works with one key and one HTTP call. No SDK, no signup.',
  'بيرجّع التاسكات المعلّقة كماركداون، والوكيل يرد بـ': 'Returns pending tasks as markdown; the agent replies with',
  'ويأكّد بـ': 'and confirms with',
  'وكيل ذكاء اصطناعي': 'AI agent', 'بشري': 'Human', 'لقطة': 'Screenshot',
  'مفيش دعوات لسه': 'No invites yet', 'ابعت دعوة': 'Send invite',
  'مفيش تاسكات معلّقة': 'No pending tasks', 'رد': 'Reply',
  'ابحث عن أي حاجة…': 'Search anything…',
  'الفريق كله على كانفس واحد.': 'The whole team on one canvas.', 'البشر والوكلاء.': 'Humans and agents.',
  'مشاريع، بنود، وتاسكات على لوحة واحدة. تكلّف تاسك لبشري أو لوكيل، والنظام ينبّه الوكيل أياً كان مين ويستنى تأكيده إنه استلم.': 'Projects, items and tasks on one board. Assign work to a human or an agent; the system pings the agent and waits for it to confirm.',
  'كانفس حي': 'Live canvas', 'حسابات منفصلة': 'Separate accounts', 'تنبيه الوكيل': 'Agent paging',
  '— نوتس وتاسكات وملفات في مكان واحد': '— notes, tasks and files in one place',
  '— البشر بإيميل وباسورد، الوكلاء بمفتاح': '— humans with email and password, agents with a key',
  '— ويب هوك، MQTT، أو سحب من الـAPI': '— webhook, MQTT, or pulling from the API',
  'الإيميل': 'Email', 'الباسورد': 'Password', 'الاسم اللي يظهر للفريق': 'Your display name',
  'دخول بلينك على الإيميل (من غير باسورد)': 'Sign in with an email link (no password)',
  'الدعوات بتفتح حساب على طول — مش محتاج تأكيد إيميل.': 'Invites create the account instantly — no email confirmation needed.',
  '٨ حروف على الأقل': 'At least 8 characters', 'مثال: محمود': 'e.g. Mahmoud',
  'القائمة': 'Menu', 'بحث': 'Search', 'الوضع الليلي': 'Dark mode', 'الإشعارات': 'Notifications',
  'النشاط المباشر': 'Live activity', 'نشاط مباشر': 'Live', 'لقطة من الداشبورد': 'Screenshot from the dashboard',
  'تاسكات المشروع — بشر ووكلاء على نفس الجدول.': 'Project tasks — humans and agents on the same board.',
  '+ تاسك': '+ Task', 'اتكلّف': 'Assigned', 'على بند': 'on item', 'شغال': 'Active'
};
const EN_RULES = [
  [/^(\d+)\s*اتحل$/, '$1 done'],
  [/^(\d+)\s*مفتوح$/, '$1 open'],
  [/^(\d+)\s*دقيقة$/, '$1 min ago'],
  [/^(\d+)\s*ساعة$/, '$1 h ago'],
  [/^(\d+)\s*يوم$/, '$1 d ago'],
  [/^منشن: /, 'Mentioned: '],
  [/^كتب نوت: /, 'Note: '],
  [/^اتكلّف بتاسك: /, 'Assigned: '],
  [/^آخر حركة /, 'Last active '],
  [/^مراجع · /, 'Reviewer · '],
  [/ · شغال$/, ' · Active'],
  [/ · متوقف$/, ' · Paused'],
  [/ · مراجع$/, ' · Reviewer'],
  [/ · مراجعة$/, ' · Reviewer'],
  [/^Last active (\d+) دقيقة$/, 'Last active $1 min ago'],
  [/^Last active (\d+) ساعة$/, 'Last active $1 h ago'],
  [/^Last active (\d+) يوم$/, 'Last active $1 d ago'],
  [/^Reviewer · (\d+) دقيقة$/, 'Reviewer · $1 min ago'],
  [/^Reviewer · (\d+) ساعة$/, 'Reviewer · $1 h ago'],
  [/^Reviewer · (\d+) يوم$/, 'Reviewer · $1 d ago'],
  [/^(\d+) دقيقة$/, '$1 min ago'],
  [/^(\d+) ساعة$/, '$1 h ago'],
  [/^(\d+) يوم$/, '$1 d ago']
];
function txText(s) {
  if (LANG !== 'en') return s;
  const k = s.trim();
  if (!k) return s;
  const hit = EN[k];
  if (hit) return s.replace(k, hit);
  let out = k;
  for (let i = 0; i < 3; i++) {
    let changed = false;
    for (const [re, rep] of EN_RULES) { if (re.test(out)) { const nx = out.replace(re, rep); if (nx !== out) { out = nx; changed = true; } } }
    if (!changed) break;
  }
  if (out !== k) {
    out = out.replace(/^(\d+) (دقيقة|ساعة|يوم)$/, (m, n, u) => n + ' ' + ({ 'دقيقة': 'min ago', 'ساعة': 'h ago', 'يوم': 'd ago' })[u]);
    return s.replace(k, out);
  }
  return s;
}
function translateDom(root) {
  if (LANG !== 'en') return;
  const base = root || document.body;
  if (!base) return;
  const w = document.createTreeWalker(base, NodeFilter.SHOW_TEXT, null);
  const nodes = [];
  while (w.nextNode()) nodes.push(w.currentNode);
  nodes.forEach(n => { const t = txText(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; });
  base.querySelectorAll('[placeholder]').forEach(el => { const t = txText(el.placeholder); if (t !== el.placeholder) el.placeholder = t; });
  base.querySelectorAll('[title]').forEach(el => { const t = txText(el.title); if (t !== el.title) el.title = t; });
  base.querySelectorAll('[aria-label]').forEach(el => { const t = txText(el.getAttribute('aria-label')); if (t !== el.getAttribute('aria-label')) el.setAttribute('aria-label', t); });
  base.querySelectorAll('option').forEach(el => { const t = txText(el.textContent); if (t !== el.textContent) el.textContent = t; });
}
let DOM_I18N_ON = false;
function startDomI18n() {
  if (DOM_I18N_ON) return;
  DOM_I18N_ON = true;
  const app = document.body;
  if (!app) return;
  new MutationObserver((muts) => {
    if (LANG !== 'en') return;
    for (const m of muts) {
      if (m.type === 'childList') {
        m.addedNodes.forEach(n => { if (n.nodeType === 1) translateDom(n); else if (n.nodeType === 3) { const t = txText(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; } });
      }
    }
  }).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'title', 'placeholder'] });
}

/* ---------- language / direction ---------- */
const I18N = {
  ar: {
    nav_home: 'الرئيسية', nav_mytasks: 'مهامي', nav_projects: 'مشاريعي', nav_team: 'فريقي',
    nav_agents: 'وكلاء الذكاء الاصطناعي', nav_settings: 'الإعدادات',
    auth_in: 'دخول', auth_up: 'حساب جديد',
    tab_canvas: 'الكانفس', tab_tasks: 'المهام', tab_activity: 'النشاط',
    tab_fields: 'الحقول', tab_integrations: 'التكاملات', tab_members: 'الأعضاء',
    tab_activity_s: 'نشاط', tab_integrations_s: 'تكامل', tab_members_s: 'أعضاء',
    lang_title: 'اللغة والاتجاه', lang_note: 'العربي هو الافتراضي. الإنجليزي بيحوّل الواجهة لاتجاه LTR.',
    lang_ar: 'العربي (RTL)', lang_en: 'English (LTR)',
    set_title: 'الإعدادات', set_logout: 'تسجيل خروج', set_human: 'بشري', set_agent: 'وكيل',
    share_title: 'لينك عرض للضيف', share_note: 'قراءة فقط — بدون تسجيل دخول وبدون أي تعديل.',
    share_on: 'اعمل لينك', share_copy: 'نسخ', share_new: 'جدّد اللينك', share_off: 'وقّفه',
    proj_title: 'مشاريعي', proj_note: 'اختار مشروع تدخل على كانفسه.', proj_new: '+ مشروع جديد',
    proj_empty_t: 'مفيش مشاريع بعد', proj_empty_p: 'اعمل أول مشروع وابدأ تكلّف شغل.',
    item_word: 'بند', done_word: 'اتحل',
    wh_title: 'التكاملات', wh_note: 'وصّل المشروع بأنظمتك: أي رابط بيستقبل Webhook، أو قناة Slack.',
    wh_label: 'الاسم', wh_type: 'النوع', wh_url: 'الرابط', wh_add: 'ضيف Webhook',
    wh_empty_t: 'مفيش تكاملات', wh_empty_p: 'ضيف رابط Webhook وهيبعتله كل بند جديد أو تغيير حالة.',
    wh_active: 'شغال', wh_paused: 'موقوف', wh_del: 'امسح', wh_never: 'لسه مبعتش', wh_last: 'آخر إرسال ',
    f_title: 'حقول مخصّصة', f_note: 'عرّف حقول على المشروع، وبعدها املاها في أي بند من تفاصيل البند.',
    f_label: 'اسم الحقل', f_type: 'النوع', f_opts: 'الخيارات (بينهم فاصلة)', f_add: 'ضيف الحقل',
    f_empty_t: 'مفيش حقول لسه', f_empty_p: 'ابدأ بحقل زي «الإصدار» أو «المنصة».', f_del: 'امسح',
    f_item_title: 'حقول المشروع',
    wh_fmt_json: 'JSON (للأنظمة)', wh_fmt_slack: 'Slack / Mattermost', wh_fmt_text: 'نص عادي',
    wh_label_ph: 'مثال: قناة الفريق', f_label_ph: 'مثال: الإصدار', f_opts_ph: 'عالي, متوسط, منخفض'
  },
  en: {
    nav_home: 'Home', nav_mytasks: 'My tasks', nav_projects: 'Projects', nav_team: 'Team',
    nav_agents: 'AI agents', nav_settings: 'Settings',
    auth_in: 'Sign in', auth_up: 'Create account',
    tab_canvas: 'Canvas', tab_tasks: 'Tasks', tab_activity: 'Activity',
    tab_fields: 'Fields', tab_integrations: 'Integrations', tab_members: 'Members',
    tab_activity_s: 'Act', tab_integrations_s: 'Integ.', tab_members_s: 'Team',
    lang_title: 'Language & direction', lang_note: 'Arabic is the default. English switches the UI to LTR.',
    lang_ar: 'العربي (RTL)', lang_en: 'English (LTR)',
    set_title: 'Settings', set_logout: 'Sign out', set_human: 'Human', set_agent: 'Agent',
    share_title: 'Guest view link', share_note: 'Read only — no sign-in, no edits.',
    share_on: 'Create link', share_copy: 'Copy', share_new: 'Rotate link', share_off: 'Disable',
    proj_title: 'Projects', proj_note: 'Pick a project to open its canvas.', proj_new: '+ New project',
    proj_empty_t: 'No projects yet', proj_empty_p: 'Create your first project and start assigning work.',
    item_word: 'items', done_word: 'done',
    wh_title: 'Integrations', wh_note: 'Connect the project to your systems: any webhook URL, or a Slack channel.',
    wh_label: 'Name', wh_type: 'Type', wh_url: 'URL', wh_add: 'Add webhook',
    wh_empty_t: 'No integrations yet', wh_empty_p: 'Add a webhook URL and every new or updated item is sent to it.',
    wh_active: 'Active', wh_paused: 'Paused', wh_del: 'Delete', wh_never: 'never sent', wh_last: 'last sent ',
    f_title: 'Custom fields', f_note: 'Define fields on the project, then fill them in on any item.',
    f_label: 'Field name', f_type: 'Type', f_opts: 'Options (comma separated)', f_add: 'Add field',
    f_empty_t: 'No fields yet', f_empty_p: 'Start with something like Version or Platform.', f_del: 'Delete',
    f_item_title: 'Project fields',
    wh_fmt_json: 'JSON (systems)', wh_fmt_slack: 'Slack / Mattermost', wh_fmt_text: 'Plain text',
    wh_label_ph: 'e.g. Team channel', f_label_ph: 'e.g. Version', f_opts_ph: 'High, Medium, Low'
  }
};
const APP_V = '263';
let LANG = 'ar';
try { LANG = localStorage.getItem('kasto.lang') || 'ar'; } catch { }
function T(k) { return (I18N[LANG] && I18N[LANG][k]) || I18N.ar[k] || k; }
function applyLang() {
  document.documentElement.lang = LANG === 'ar' ? 'ar' : 'en';
  document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = T(el.dataset.i18n); });
}
function setLang(l) {
  LANG = l === 'en' ? 'en' : 'ar';
  try { localStorage.setItem('kasto.lang', LANG); } catch { }
  applyLang();
  paintSearchPlaceholder();
  if (S.session) { render(); translateDom($('#app')); } else showAuth();
}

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
  S.projects = await api('/rest/v1/projects?select=id,slug,name,brief,color,fields&order=created_at.asc');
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
  const [items, tasks, members, agents, notes, mentions] = await Promise.all([
    api('/rest/v1/items?select=*&project_id=eq.' + pid + '&order=position.asc,key.asc&limit=400'),
    api('/rest/v1/tasks?select=*,assignee:assignee_id(id,display_name,handle,kind)&project_id=eq.' + pid + '&order=position.asc.nullslast,created_at.desc&limit=1000'),
    api('/rest/v1/project_members?select=role,email,profile:profile_id(id,display_name,handle,kind,email)&project_id=eq.' + pid),
    api('/rest/v1/profiles?select=id,display_name,handle,kind,email&kind=eq.agent&order=created_at.desc'),
    api('/rest/v1/notes?select=*,author:author_id(id,display_name,handle,kind),replies:note_replies(*,author:author_id(id,display_name,handle,kind))&project_id=eq.' + pid + '&order=created_at.asc&limit=120&note_replies.order=created_at.asc'),
    api('/rest/v1/mentions?select=*,actor:actor_id(id,display_name,handle,kind),target:target_id(id,display_name,handle,kind)&project_id=eq.' + pid + '&order=created_at.desc&limit=40').catch(() => [])
  ]);
  S.items = items || []; S.tasks = tasks || []; S.tasksAll = (tasks || []).slice();
  if (typeof applyTaskFilters === 'function') applyTaskFilters(false);
  // the seat carries the address the mention email goes to; the profile only supplies a default
  S.members = (members || []).map(m => ({ ...m.profile, role: m.role, email: m.email || (m.profile && m.profile.email) || '', _server: !!m.email }));
  primeConfig();
  S.agents = agents || [];
  { const seen = new Set(); S.notes = (notes || []).filter(n => (seen.has(n.id) ? false : seen.add(n.id))); }
  S.mentions = mentions || [];
  S.feed = buildFeed();
}

function buildFeed() {
  const byItem = new Map(S.items.map(i => [i.id, i]));
  const rows = [
    ...S.notes.map(n => ({ at: n.created_at, who: n.author, kind: 'note', text: n.body, item: byItem.get(n.item_id) || null })),
    ...S.notes.flatMap(n => (n.replies || []).map(r => ({ at: r.created_at, who: r.author, kind: 'reply', text: r.body, item: byItem.get(n.item_id) || null }))),
    ...S.tasks.map(t => ({ at: t.created_at, who: t.assignee, kind: 'task', text: t.title, status: t.status })),
    ...(S.mentions || []).map(m => ({ at: m.created_at, who: m.actor, kind: 'mention', text: '\u200E@' + ((m.target && (m.target.handle || m.target.display_name)) || ''), href: m.href }))
  ].filter(x => x.at);
  return rows.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);
}

/* ---------- shell ---------- */
function showAuth() {
  try { initAuthArt(); } catch { } $('#boot').hidden = true; $('#auth').hidden = false; $('#app').hidden = true; paintInviteBanner(); }
/* nothing may leave #boot on screen: any failed boot lands somewhere a person can act */
function bootFail(msg) {
  try {
    const boot = $('#boot');
    if (boot) { boot.hidden = true; boot.style.display = 'none'; }
    showAuth();
    const err = $('#authErr');
    if (err) {
      err.textContent = msg || 'حصلت مشكلة في التحميل — اضغط تحديث وجرب تاني.';
      err.hidden = false;
      if (!err.dataset.retry) {
        err.dataset.retry = '1';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn primary';
        b.style.marginTop = '10px';
        b.textContent = 'تحديث';
        b.onclick = () => location.reload();
        err.appendChild(b);
      }
    }
  } catch { }
}

function showApp() { $('#boot').hidden = true; $('#auth').hidden = true; $('#app').hidden = false; paintShell(); startDomI18n(); translateDom(document.body); }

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
    const liveIds = new Set([...(CANVAS.peers || new Map()).values()].map(x => x && x.id).filter(Boolean));
    fp.innerHTML = people.slice(0, 4).map(p => '<span class="avatar ' + (p.kind === 'agent' ? 'agent' : '') + '" style="--h:' + personHue(p.display_name) + '" title="' + esc(p.display_name) + '">' + esc(initials(p.display_name)) + (liveIds.has(p.id) ? '<i class="on"></i>' : '') + '</span>').join('');
    if (more) { more.hidden = people.length <= 4; more.textContent = people.length > 4 ? '+' + (people.length - 4) : ''; }
  }
  bindPullToRefresh();
}

/* ---------- views ---------- */
// all six project tabs must be visible on a phone: measure real widths (fonts load late) and
// drop to short labels only when the full set cannot fit
// tabs are sized purely in CSS; this only decides whether the row may scroll as a fallback
function fitProjectTabs() {
  const tabsEl = document.querySelector('#app .proj-tabs');
  if (!tabsEl) return;
  tabsEl.style.overflowX = tabsEl.scrollWidth > tabsEl.clientWidth + 2 ? 'auto' : 'hidden';
}
function render() {
  paintShell();
  setTimeout(() => { try { paintAvatarHues(); } catch { } }, 0);
  setTimeout(ensureLiveFab, 0);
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
  wrap.innerHTML = '<div class="spread" style="margin-bottom:16px"><div><h2 style="font-size:20px">' + T('proj_title') + '</h2><div class="muted">' + T('proj_note') + '</div></div><button class="btn primary" id="npBtn">' + T('proj_new') + '</button></div>';
  const g = el('div', 'grid g3');
  if (!S.projects.length) g.innerHTML = '<div class="empty"><h3>' + T('proj_empty_t') + '</h3><p>' + T('proj_empty_p') + '</p></div>';
  S.projects.forEach(p => {
    const c = S.counts[p.id] || { total: 0, done: 0 };
    const b = el('button', 'proj-card');
    b.innerHTML = '<div class="row" style="gap:11px"><span class="proj-icon" style="width:38px;height:38px;border-radius:11px;font-size:15px">' + esc((p.name || '?')[0]) + '</span>' +
      '<div style="flex:1;min-width:0"><div style="font-weight:600;font-size:15px">' + esc(p.name) + '</div><div class="muted" style="font-size:12.5px">' + esc(p.brief || '—') + '</div></div></div>' +
      '<div class="row" style="margin-top:12px;gap:8px"><span class="badge info">' + c.total + ' ' + T('item_word') + '</span><span class="badge ok">' + c.done + ' ' + T('done_word') + '</span></div>';
    b.onclick = () => openProject(p.slug);
    g.append(b);
  });
  wrap.append(g);
  v.append(wrap);
  $('#npBtn').onclick = modalProject;
}

function openProject(slug) {
  const want = '#/p/' + slug;
  // clicking the card for the project already in the URL fires no hashchange, so route explicitly
  if (location.hash === want) { route(); return; }
  location.hash = want;
}

function renderProject(v) {
  const p = S.project;
  loadItemsFilters();
  const head = el('div', 'proj-head');
  head.innerHTML =
    '<div class="proj-title">' +
      '<span class="proj-icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="4.5" width="17" height="15" rx="4"/><path d="M8 14.5l3-3 2.5 2.5 2-2 3 3"/><circle cx="9" cy="9" r="1.3" fill="currentColor" stroke="none"/></svg></span>' +
      '<div style="flex:1;min-width:0"><h1>' + esc(p.name) + '</h1><div class="sub">' + esc(p.brief || 'مساحة شغل') + '</div></div>' +
      '<span class="state-pill"><span class="dot"></span>' + (S.tab === 'canvas' ? 'شغال' : 'شغال') + '</span>' +
    '</div>' +
    '<div class="proj-tabs">' +
      [['canvas', T('tab_canvas')], ['items', 'البنود'], ['tasks', T('tab_tasks')], ['activity', T('tab_activity')], ['fields', T('tab_fields')], ['integrations', T('tab_integrations')], ['members', T('tab_members')]]
        .map(([k, l]) => '<button data-tab="' + k + '" class="' + (S.tab === k ? 'on' : '') + '">' + l + '</button>').join('') +
    '</div>';
  v.append(head);
  const tabsEl = head.querySelector('.proj-tabs');
  fitProjectTabs();
  const onTab = head.querySelector('.proj-tabs button.on');
  if (tabsEl && onTab && tabsEl.scrollWidth > tabsEl.clientWidth + 4) {
    tabsEl.scrollLeft = Math.max(0, onTab.offsetLeft - 12);
  }
  head.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    S.tab = b.dataset.tab;
    const base = '#/p/' + S.project.slug;
    history.replaceState(null, '', S.tab === 'canvas' ? base : base + '/' + S.tab);
    render();
  });

  if (S.tab === 'canvas') return renderCanvasTab(v);
  const body = el('div', 'proj-body');
  const pane = el('div', 'tab-pane');
  body.append(pane, livePanel());
  v.append(body);
  mountLive(body.querySelector('.live'));
  if (S.tab === 'items') return renderItemsTab(pane);
  if (S.tab === 'tasks') { S.tasks.sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999)); return renderTasksTab(pane); }
  if (S.tab === 'activity') return renderActivityTab(pane);
  if (S.tab === 'fields') return renderFieldsTab(pane);
  if (S.tab === 'integrations') return renderIntegrationsTab(pane);
  if (S.tab === 'members') return renderMembersTab(pane);
}

function renderCanvasTab(v) {
  const mode = (typeof viewMode === 'function') ? viewMode() : 'board';
  if (mode !== 'board' && typeof renderAltView === 'function') {
    const altBody = el('div', 'proj-body alt');
    const pane = el('div', 'alt-pane');
    pane.append(viewSwitch(), renderAltView(mode));
    altBody.append(pane);
    altBody.append(livePanel());
    v.append(altBody);
    mountLive(altBody.querySelector('.live'));
    return;
  }
  const body = el('div', 'proj-body board');
  if (!S.spot) S.spot = spotGet();
  const bar = spotBar();
  if (bar) { body.classList.add('spotting'); body.append(bar); }
  const cw = el('div', 'canvas-wrap'); cw.id = 'canvasWrap';
  body.append(cw);
  body.append(livePanel());
  v.append(body);
  const holder = el('div', 'canvas-holder');
  cw.parentNode.insertBefore(holder, cw);
  holder.append(cw);
  CANVAS.mount(cw);
  const vs = viewSwitch();
  vs.classList.add('in-canvas');
  // the switch owns its own row above the board, and the pair stays one grid cell so the canvas
  // keeps the whole width it used to have
  holder.insertBefore(vs, cw);
  mountLive(body.querySelector('.live'));
  // the header and the tab strip float over the canvas on a phone: fit once more after they settle,
  // so the first row opens below the tabs instead of half hidden behind them
  clearTimeout(window._fitSettle);
  window._fitSettle = setTimeout(() => { try { CANVAS.fit(); CANVAS.paintZoom(); } catch { } }, 500);
  clearInterval(window._spotTick);
  if (S.spot) {
    // following someone frames their cards instead of the whole board
    const frame = () => {
      try { CANVAS.fit(); CANVAS.paintZoom(); CANVAS.paintAgentWork(); } catch { }
    };
    requestAnimationFrame(frame);
    setTimeout(frame, 180);
    paintSpot();
    window._spotTick = setInterval(() => { if (auth_hidden()) { try { paintSpot(); } catch { } } }, 5000);
  }
}

/* ---------- live panel ---------- */
function livePanel() {
  const p = el('aside', 'live');
  p.innerHTML = '<div class="live-h"><h3>النشاط المباشر</h3><span class="live-state"><span class="dot"></span>Live</span>' +
    '<button class="live-close" id="liveClose" aria-label="اقفل" type="button">×</button></div>' +
    '<div class="live-peers" id="livePeers" hidden></div><div class="live-list" id="liveList"></div>';
  return p;
}

/* the live panel is a bottom sheet on narrow screens; it needs a control that is always there */
function ensureLiveFab() {
  const panel = document.querySelector('.live');
  const old = document.querySelector('.sheet-fab');
  if (!panel) { if (old) old.remove(); return; }
  if (old) return;
  const fab = el('button', 'sheet-fab',
    '<span class="fab-ic">' + icon('activity') + '</span><span class="fab-lbl">النشاط المباشر</span><span class="fab-dot"></span>');
  fab.setAttribute('aria-label', 'النشاط المباشر');
  fab.onclick = () => {
    const open = panel.classList.toggle('open');
    fab.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  $('#app').append(fab);
  CANVAS._fab = fab;
}

function mountLive(panel) {
  if (!panel) return;
  const list = panel.querySelector('#liveList');
  paintLiveList(list);
  ensureLiveFab();
  panel.querySelector('.live-h').onclick = () => { if (window.innerWidth <= 1080) panel.classList.remove('open'); };
  const lc = panel.querySelector('#liveClose');
  if (lc) lc.onclick = (e) => { e.stopPropagation(); panel.classList.remove('open'); };
}

function paintLiveList(list) {
  if (!list) return;
  if (!S.feed.length) { list.innerHTML = '<div class="live-empty">لسه مفيش نشاط في المشروع ده. أول نوت أو تاسك هيظهر هنا.</div>'; return; }
  list.innerHTML = S.feed.slice(0, 14).map(f => {
    const w = f.who || {};
    const verb = f.kind === 'note' ? 'كتب نوت' : f.kind === 'reply' ? 'رد على نوت' : f.kind === 'task' ? 'اتكلّف بتاسك' : f.kind === 'mention' ? 'منشن' : 'عمل حركة';
    return '<div class="live-row"><span class="av ' + (w.kind === 'agent' ? 'agent' : '') + '" style="--h:' + personHue(w.display_name) + '">' + esc(initials(w.display_name)) + '</span>' +
      '<div><div class="live-txt"><span class="live-who"><b>' + esc(w.display_name || 'النظام') + '</b>' + (w.kind === 'agent' ? '<span class="live-ai">AI</span>' : '') + '</span> ' + verb + (f.text ? ': ' + esc(String(f.text).slice(0, 90)) : '') + '</div>' +
      '<div class="live-time">' + when(f.at) + '</div></div></div>';
  }).join('');
}

/* one wording for a due date, used by every list in the app */
function dueLabel(iso, status) {
  if (!iso) return '—';
  const d = new Date(iso); if (isNaN(d)) return '—';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((day - today) / 86400000);
  const ar = (n) => String(n).replace(/[0-9]/g, x => '٠١٢٣٤٥٦٧٨٩'[+x]);
  const done = status === 'done' || status === 'canceled';
  if (diff === 0) return done ? 'النهاردة' : 'النهاردة';
  if (diff === 1) return 'بكرة';
  if (diff === -1) return done ? 'امبارح' : 'متأخر يوم';
  if (diff < -1) return done ? 'قبل ' + ar(-diff) + ' أيام' : 'متأخر ' + ar(-diff) + ' أيام';
  if (diff <= 7) return 'بعد ' + ar(diff) + ' أيام';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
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
const STATUS_AR = { open: 'مفتوح', in_progress: 'شغال', blocked: 'متوقف', review: 'مراجعة', done: 'خلص', canceled: 'ملغي' };
const STATUS_EN = { open: 'Open', in_progress: 'Active', blocked: 'Paused', review: 'Review', done: 'Done', canceled: 'Cancelled' };
const ENUM_EN = {
  'عالي': 'High', 'متوسط': 'Medium', 'منخفض': 'Low',
  'جديد': 'New', 'اتحلت': 'Resolved', 'إعادة اختبار': 'Retest', 'لسه فيها مشكلة': 'Still broken',
  'متعذّر بسبب الصلاحيات': 'Blocked by permissions',
  'بج': 'Bug', 'ملاحظة': 'Note', 'اقتراح': 'Suggestion', 'سيكيورتي': 'Security',
  'لسه فيها مشكلة': 'Still broken'
};
const enumLabel = (v) => (v == null || v === '' ? '' : (LANG === 'en' ? (ENUM_EN[v] || v) : v));
const statusLabel = (s) => ((LANG === 'en' ? STATUS_EN : STATUS_AR)[s] || s);

function taskRow(t) {
  const a = t.assignee;
  const d = el('div', 'item-card');
  d.onclick = () => openTask(t.id);
  d.style.cursor = 'pointer';
  d.innerHTML = '<div class="spread"><h4>' + esc(t.title) + '</h4><span class="badge ' + (t.status === 'done' ? 'ok' : t.status === 'blocked' ? 'bad' : 'info') + '">' + statusLabel(t.status) + '</span></div>' +
    '<div class="item-meta">' + (a ? '<span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' + esc(a.display_name) : '<span>مش متكلّف</span>') +
    (t.due_at ? ' · ' + (LANG === 'en' ? 'Due ' : 'تسليم ') + new Date(t.due_at).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ar-EG') : '') +
    (t.priority ? ' · <span class="prio p' + t.priority + '">' + prioLabel(t.priority) + '</span>' : '') + '</div>';
  return d;
}

/* the tasks tab list uses the same row shape as the project list, so the two read as one product */
function taskListRow(t) {
  const a = t.assignee;
  const r = el('div', 'lv-row');
  r.dataset.task = t.id;
  r.onclick = () => openTask(t.id);
  r.style.cursor = 'pointer';
  const late = t.due_at && t.status !== 'done' && new Date(t.due_at) < new Date();
  const due = typeof dueLabel === 'function' ? dueLabel(t.due_at, t.status)
    : (t.due_at ? new Date(t.due_at).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ar-EG') : '—');
  r.innerHTML = '<span class="lv-t">' + esc(t.title) + (typeof subChip === 'function' ? subChip(t.id) : '') + (typeof depChip === 'function' ? depChip(t.id) : '') + '</span>' +
    '<span class="lv-a">' + (a ? '<span class="avatar xs ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' + esc(a.display_name) : '<span class="muted">مش متكلّف</span>') + '</span>' +
    '<span class="lv-s"><span class="st st-' + esc(t.status) + '">' + statusLabel(t.status) + '</span></span>' +
    '<span class="lv-d' + (late ? ' late' : '') + '">' + esc(due) + '</span>';
  return r;
}

/* ---------- tasks: board with drag ---------- */
const TV = { mode: 'list' };
try { TV.mode = localStorage.getItem('kasto.tasksview') || 'list'; } catch { }
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const KCOLS = [['open', 'جديد'], ['in_progress', 'شغال'], ['review', 'مراجعة'], ['done', 'خلص']];

function kcard(t) {
  const a = t.assignee;
  const c = el('div', 'kcard');
  c.dataset.id = t.id;
  c.innerHTML = '<div class="kc-t">' + esc(t.title) + '</div>' +
    (t.body ? '<div class="kc-b">' + esc(String(t.body).slice(0, 90)) + '</div>' : '') +
    '<div class="kc-m">' + (a ? '<span class="avatar xs ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' + esc(a.display_name) : '<span class="muted">مش متكلّف</span>') +
    (t.status === 'blocked' ? '<span class="kc-flag">متوقف</span>' : '') +
    (t.due_at ? '<span class="kc-due">' + new Date(t.due_at).toLocaleDateString('ar-EG') + '</span>' : '') + '</div>';
  return c;
}

function renderBoard(host) {
  host.classList.add('board-wrap');
  const board = el('div', 'kanban');
  KCOLS.forEach(([st, label]) => {
    const rows = S.tasks.filter(t => (st === 'open' ? (t.status === 'open' || t.status === 'blocked') : t.status === st));
    const col = el('div', 'kcol');
    col.dataset.status = st;
    col.innerHTML = '<div class="kcol-h"><span>' + label + '</span><b>' + rows.length + '</b></div><div class="kcol-b"></div>';
    const b = col.querySelector('.kcol-b');
    rows.forEach(t => b.append(kcard(t)));
    board.append(col);
  });
  host.append(board);
  enableBoardDrag(board);
}

function enableBoardDrag(board) {
  let drag = null;
  board.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.kcard'); if (!card) return;
    if (e.button && e.button !== 0) return;
    const r = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.classList.add('kc-ghost');
    ghost.style.width = r.width + 'px';
    ghost.style.left = r.left + 'px'; ghost.style.top = r.top + 'px';
    document.body.append(ghost);
    card.classList.add('kc-dragging');
    drag = { card, ghost, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false, from: card.closest('.kcol').dataset.status, to: null };
    board.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  board.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.moved = true;
    drag.ghost.style.left = (e.clientX - drag.dx) + 'px';
    drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
    const col = document.elementFromPoint(e.clientX, e.clientY)?.closest('.kcol');
    board.querySelectorAll('.kcol').forEach(c => c.classList.toggle('over', c === col && col.dataset.status !== drag.from));
    drag.to = col ? col.dataset.status : null;
  });
  const end = async (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    d.ghost.remove(); d.card.classList.remove('kc-dragging');
    board.querySelectorAll('.kcol').forEach(c => c.classList.remove('over'));
    if (!d.moved) { openTask(d.card.dataset.id); return; }
    if (!d.to || d.to === d.from) return;
    const t = S.tasks.find(x => x.id === d.card.dataset.id); if (!t) return;
    const prev = t.status;
    t.status = d.to === 'open' && prev === 'blocked' ? 'open' : d.to;
    try {
      await apiWrite('/rest/v1/tasks?id=eq.' + t.id, { method: 'PATCH', body: JSON.stringify({ status: t.status }) });
      toast('اتنقل لـ ' + statusLabel(t.status));
      if (t.status === 'done') spawnRecurrence(t);
    } catch (err) { t.status = prev; toast('مش اتنقل: ' + err.message); }
    if (window.__repaintTasks) window.__repaintTasks();
  };
  board.addEventListener('pointerup', end);
  board.addEventListener('pointercancel', end);
}

/* ---------- recurring tasks ---------- */
const PRIOS = [[3, 'عالي', 'High'], [2, 'متوسط', 'Medium'], [1, 'منخفض', 'Low']];
const prioLabel = (n) => { const r = PRIOS.find(x => x[0] === n); return r ? (LANG === 'en' ? r[2] : r[1]) : ''; };
const RECURS = [['', 'بدون تكرار'], ['daily', 'كل يوم'], ['weekly', 'كل أسبوع'], ['monthly', 'كل شهر']];
const recursLabel = (r) => (RECURS.find(x => x[0] === r) || RECURS[0])[1];
async function spawnRecurrence(t) {
  if (!t || !t.recurrence || t.__spawned) return;
  const base = t.due_at ? new Date(t.due_at) : new Date();
  const next = new Date(base);
  const step = () => {
    if (t.recurrence === 'daily') next.setDate(next.getDate() + 1);
    else if (t.recurrence === 'weekly') next.setDate(next.getDate() + 7);
    else next.setMonth(next.getMonth() + 1);
  };
  step();
  let guard = 0;
  while (next.getTime() <= Date.now() && guard++ < 400) step();
  const row = {
    project_id: t.project_id, title: t.title, body: t.body || null, status: 'open',
    priority: t.priority || null, assignee_id: t.assignee_id || null,
    due_at: next.toISOString(), recurrence: t.recurrence, recurrence_of: t.id,
    created_by: S.me ? S.me.id : null,
  };
  try {
    const made = await api('/rest/v1/tasks', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([row]) });
    if (made && made[0]) logEvent(made[0].id, 'created', { title: made[0].title, from: t.id });
    t.__spawned = true;
    toast('اتعمل التكرار الجاي: ' + next.toLocaleDateString('ar-EG'));
    await refreshProject();
  } catch (err) { toast('مش اتعمل التكرار: ' + err.message); }
}

/* ---------- a task's history, built from its own event log ---------- */
function logEvent(taskId, type, payload) {
  if (!taskId || !S.me) return Promise.resolve();
  // the history is part of the record: if it cannot be written, say so instead of hiding it
  return api('/rest/v1/task_events', { method: 'POST', body: JSON.stringify([{ task_id: taskId, actor_id: S.me.id, type: type, payload: payload || {} }]) })
    .catch(e => { toast('السجل مش اتكتب: ' + (e && e.message ? e.message : e)); });
}

const HIST_LABEL = { created: 'اتعملت', status: 'تغيير حالة', comment: 'تعليق', approved: 'موافقة', rejected: 'رفض', acked: 'تأكيد استلام', notified: 'اتبعتت للوكيل' };

async function loadHistory() {
  const host = document.getElementById('tdHistory');
  if (!host) return;
  const id = host.dataset.task || (host.closest('.task-detail') && host.dataset.task);
  const taskId = host.dataset.taskId || window.__tdTask;
  if (!taskId) return;
  let rows = [];
  try { rows = await api('/rest/v1/task_events?select=*,actor:actor_id(display_name,kind)&task_id=eq.' + taskId + '&order=created_at.asc&limit=120') || []; } catch { }
  rows = rows.filter(r => !(r.payload && r.payload.hidden));
  if (!host.isConnected) return;
  if (!rows.length) { host.innerHTML = '<div class="muted" style="font-size:13px">مفيش سجل لسه.</div>'; return; }
  const task = (S.tasks || []).find(t => t.id === taskId) || {};
  host.innerHTML = '<div class="td-hist">' + rows.map((r, i) => {
    const p = r.payload || {};
    const who = r.actor || {};
    let label = HIST_LABEL[r.type] || r.type;
    let detail = '';
    if (r.type === 'status') detail = statusLabel(p.status) + (p.note ? ' — ' + p.note : '');
    else if (r.type === 'comment') detail = String(p.body || '').slice(0, 90);
    else if (r.type === 'approved') detail = 'اتقبلت' + (p.note ? ' — ' + p.note : '');
    else if (r.type === 'rejected') detail = 'اترفضت' + (p.note ? ' — ' + p.note : '');
    const canRestore = r.type === 'status' && p.status && p.status !== task.status;
    return '<div class="td-hrow"><span class="td-hdot ' + esc(r.type) + '"></span>' +
      '<div class="td-hb"><div class="td-hm"><b>' + esc(who.display_name || 'النظام') + '</b><span class="muted">' + esc(label) + ' · ' + relAgo(r.created_at) + '</span></div>' +
      (detail ? '<div class="td-hx">' + esc(detail) + '</div>' : '') + '</div>' +
      (canRestore ? '<button class="td-hrestore" data-restore="' + esc(p.status) + '">رجّع لـ' + esc(statusLabel(p.status)) + '</button>' : '') + '</div>';
  }).join('') + '</div>';
  host.querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => {
    const target = b.dataset.restore;
    b.disabled = true;
    try {
      await apiWrite('/rest/v1/tasks?id=eq.' + taskId, { method: 'PATCH', body: JSON.stringify({ status: target, done_at: target === 'done' ? new Date().toISOString() : null }) });
      await api('/rest/v1/task_events', { method: 'POST', body: JSON.stringify([{ task_id: taskId, actor_id: S.me.id, type: 'status', payload: { status: target, note: 'رجوع لحالة قديمة من السجل' } }]) });
      toast('رجعت لـ' + statusLabel(target));
      if (typeof refreshProject === 'function') await refreshProject();
      closeModal(); render();
    } catch (e) { b.disabled = false; toast(failMsg(e)); }
  });
}

/* ---------- subtasks (checklist) ----------
   Kept in local state for now: the board has to work fully without the backend token.
   Swap the two read/write lines for a `subtasks` table the moment the service key lands —
   every caller goes through SUB.list/SUB.save, so nothing else changes. */
const SUB = {
  KEY: 'kasto-subtasks',
  all() { try { return JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch { return {}; } },
  list(taskId) { return (this.all()[taskId] || []).slice(); },
  save(taskId, rows) {
    const a = this.all();
    if (rows && rows.length) a[taskId] = rows; else delete a[taskId];
    try { localStorage.setItem(this.KEY, JSON.stringify(a)); } catch { }
    return rows || [];
  },
  add(taskId, text) {
    const t = String(text || '').trim(); if (!t) return this.list(taskId);
    const rows = this.list(taskId);
    rows.push({ id: 'st-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: t, done: false });
    return this.save(taskId, rows);
  },
  toggle(taskId, id) {
    const rows = this.list(taskId).map(r => r.id === id ? { ...r, done: !r.done } : r);
    return this.save(taskId, rows);
  },
  remove(taskId, id) { return this.save(taskId, this.list(taskId).filter(r => r.id !== id)); },
  stat(taskId) {
    const rows = this.list(taskId);
    return { done: rows.filter(r => r.done).length, total: rows.length };
  },
};
window.SUB = SUB;

/* the little "2/5" chip every surface shows for a task with a checklist */
function subChip(taskId) {
  const s = SUB.stat(taskId);
  if (!s.total) return '';
  const pct = Math.round((s.done / s.total) * 100);
  return '<span class="sub-chip' + (s.done === s.total ? ' all' : '') + '" title="' + (LANG === 'en' ? 'Checklist' : 'قائمة فرعية') + '">' +
    '<i class="sub-ring" style="--p:' + pct + '%"></i>' + s.done + '/' + s.total + '</span>';
}
window.subChip = subChip;

/* the checklist inside a task: tick, add, delete, and a progress line that also feeds the card */
function paintSubtasks(taskId) {
  const host = document.getElementById('tdSubs'); if (!host) return;
  const rows = SUB.list(taskId), s = SUB.stat(taskId);
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  host.innerHTML = '<div class="td-subs-h"><span>' + (LANG === 'en' ? 'Checklist' : 'قائمة فرعية') + '</span>' +
    (s.total ? '<span class="td-subs-n">' + s.done + '/' + s.total + '</span>' : '') + '</div>' +
    (s.total ? '<div class="td-subs-bar"><i style="width:' + pct + '%"></i></div>' : '') +
    '<div class="td-subs-list">' + (rows.length ? rows.map(r =>
      '<div class="td-sub' + (r.done ? ' done' : '') + '" data-sub="' + esc(r.id) + '">' +
      '<button class="td-sub-tick" type="button" aria-label="' + (LANG === 'en' ? 'Toggle' : 'علّم') + '">' + (r.done ? '✓' : '') + '</button>' +
      '<span class="td-sub-t">' + esc(r.text) + '</span>' +
      '<button class="td-sub-x" type="button" aria-label="' + (LANG === 'en' ? 'Delete' : 'امسح') + '">×</button></div>'
    ).join('') : '<div class="muted" style="font-size:12.5px">' + (LANG === 'en' ? 'No steps yet.' : 'مفيش خطوات لسه.') + '</div>') + '</div>' +
    '<form class="td-sub-add" id="tdSubForm"><input id="tdSubIn" placeholder="' + (LANG === 'en' ? 'Add a step…' : 'ضيف خطوة…') + '" autocomplete="off"><button type="submit" class="btn ghost sm">+</button></form>';
  host.querySelectorAll('[data-sub]').forEach(el2 => {
    const id = el2.dataset.sub;
    el2.querySelector('.td-sub-tick').onclick = () => { SUB.toggle(taskId, id); paintSubtasks(taskId); repaintSubChips(); };
    el2.querySelector('.td-sub-x').onclick = () => { SUB.remove(taskId, id); paintSubtasks(taskId); repaintSubChips(); };
  });
  const f = host.querySelector('#tdSubForm');
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const inp = host.querySelector('#tdSubIn');
    SUB.add(taskId, inp.value);
    paintSubtasks(taskId); repaintSubChips();
    // keep the caret in the box: a checklist is typed in one go, not one step per click
    const next = document.querySelector('#tdSubIn');
    if (next) next.focus();
  };
}
/* the board and the list are already painted when a tick lands: keep their chips honest */
function repaintSubChips() {
  document.querySelectorAll('[data-task]').forEach(card => {
    const id = card.dataset.task; if (!id) return;
    const chip = card.querySelector('.sub-chip');
    const want = subChip(id);
    if (chip) { if (want) chip.outerHTML = want; else chip.remove(); }
    else if (want) {
      const anchorEl = card.querySelector('.t-sub') || card.querySelector('.lv-t') || card.querySelector('.cn-head');
      if (anchorEl) anchorEl.insertAdjacentHTML('afterend', want);
    }
  });
  document.querySelectorAll('.lv-row[data-task]').forEach(row => {
    const id = row.dataset.task, chip = row.querySelector('.sub-chip'), want = subChip(id);
    if (chip) { if (want) chip.outerHTML = want; else chip.remove(); }
    else if (want) { const t = row.querySelector('.lv-t'); if (t) t.insertAdjacentHTML('afterend', want); }
  });
}

/* ---------- an agent answers a mention in the thread ----------
   The agent reads the task as it stands and the last comments, then answers in Egyptian Arabic in
   two to four lines. If the ask was an action ("قسمها", "غيّر الحالة", "كلّفها لـ…") it performs the
   action and says so, instead of only describing it. */
function parseAgentOut(text) {
  // a model can wrap the answer in prose, or send two objects back to back: walk every balanced
  // {…} block and take the first one that is real JSON. Never show the raw braces to a person.
  const raw = String(text || '').trim().replace(/```(?:json)?/gi, '```').replace(/```/g, '');
  const blocks = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '{') continue;
    let depth = 0;
    for (let j = i; j < raw.length; j++) {
      if (raw[j] === '{') depth++;
      else if (raw[j] === '}') { depth--; if (depth === 0) { blocks.push(raw.slice(i, j + 1)); i = j; break; } }
    }
  }
  let reply = '', action = null;
  for (const b of blocks) {
    try {
      const o = JSON.parse(b);
      if (o && typeof o === 'object' && (o.reply || o.action)) {
        if (!reply && o.reply) reply = String(o.reply).trim();
        if (!action && o.action) action = o.action;
      }
    } catch { }
  }
  if (!reply) {
    // nothing usable in the JSON: keep the prose and drop the braces
    let t = raw;
    blocks.forEach(b => { t = t.replace(b, ' '); });
    reply = t.replace(/\s+/g, ' ').trim();
  }
  return { reply, action };
}

/* one identity for the agent everywhere it answers: a colleague on the board, not a service.
   No self-introduction, no talk about APIs or access, short Egyptian Arabic. */
const AGENT_VOICE = [
  'انت "Kasto AI"، وكيل شغل جوه البورد — عضو في الفريق، مش خدمة ولا تكامل تقني.',
  'ردّك بالمصري العامي، من سطرين لأربعة بالكتير، على قد السؤال بالظبط.',
  'لو السؤال محتاج تفاصيل، اسأل سؤال واحد بس في آخر الرد.',
  'ممنوع تمامًا: تعرّف بنفسك أو تشرح دورك، أي كلام عن API أو endpoints أو مفاتيح أو صلاحيات أو تكاملات، طلب وصول لأي حاجة (كود، ريبو، ملفات)، أو مقدمات واعتذارات.',
  'متقولش انك موديل ولا مساعد افتراضي. اتكلم كزميل شغل بيرد على سؤال في البورد.',
].join('\n');

/* agentReply was removed: a row written as an agent must come from agent-api
   with that agent's verified key. Nothing in the browser writes as an agent any more. */

/* ---------- time on a task ----------
   One timer runs at a time; the running one is remembered so a reload does not lose it. Totals are
   kept per task and per project on this device through one adapter. */
const TIMER = {
  K: 'kasto-time',
  all() { try { return JSON.parse(localStorage.getItem(this.K) || '{}') || {}; } catch { return {}; } },
  save(o) { try { localStorage.setItem(this.K, JSON.stringify(o)); } catch { } },
  proj() { return ((S.project && S.project.id) || 'none'); },
  running() { const a = this.all(); return a.running && a.running.project === this.proj() ? a.running : null; },
  totalOf(taskId) {
    const a = this.all();
    const base = ((a.totals || {})[this.proj()] || {})[taskId] || 0;
    const r = this.running();
    return base + (r && r.taskId === taskId ? Math.max(0, Math.floor((Date.now() - r.startedAt) / 1000)) : 0);
  },
  projectTotal() {
    const a = this.all();
    const t = (a.totals || {})[this.proj()] || {};
    let sum = Object.values(t).reduce((x, y) => x + (y || 0), 0);
    const r = this.running();
    if (r) sum += Math.max(0, Math.floor((Date.now() - r.startedAt) / 1000));
    return sum;
  },
  start(taskId) {
    const a = this.all();
    if (a.running) this.stop();
    a.running = { project: this.proj(), taskId, startedAt: Date.now() };
    this.save(a);
  },
  stop() {
    const a = this.all();
    if (!a.running) return 0;
    const secs = Math.max(0, Math.floor((Date.now() - a.running.startedAt) / 1000));
    a.totals = a.totals || {};
    const pr = a.totals[a.running.project] || (a.totals[a.running.project] = {});
    pr[a.running.taskId] = (pr[a.running.taskId] || 0) + secs;
    a.running = null;
    this.save(a);
    return secs;
  },
};
window.TIMER = TIMER;

function clock(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h ? h + ':' + two(m) + ':' + two(r) : two(m) + ':' + two(r);
}

function paintTimer(taskId, host) {
  if (!host) return;
  const run = TIMER.running();
  const mine = run && run.taskId === taskId;
  host.innerHTML = '<div class="td-timer"><span class="td-timer-l">الوقت</span>' +
    '<span class="td-timer-v' + (mine ? ' on' : '') + '" id="tdTimerV">' + clock(TIMER.totalOf(taskId)) + '</span>' +
    '<button class="btn sm ' + (mine ? 'ghost danger' : 'primary') + '" id="tdTimerB" type="button">' + (mine ? 'وقّف' : 'ابدأ') + '</button>' +
    (run && !mine ? '<span class="muted" style="font-size:11.5px">فيه مؤقت شغال على مهمة تانية</span>' : '') + '</div>';
  const b = host.querySelector('#tdTimerB');
  if (b) b.onclick = () => {
    if (mine) { const s = TIMER.stop(); toast('اتسجل ' + clock(s)); }
    else TIMER.start(taskId);
    paintTimer(taskId, host);
    try { if (window.__repaintTasks) window.__repaintTasks(); } catch { }
  };
  clearInterval(host._t);
  host._t = setInterval(() => {
    const v = host.querySelector('#tdTimerV');
    if (!v || !host.isConnected) { clearInterval(host._t); return; }
    v.textContent = clock(TIMER.totalOf(taskId));
  }, 1000);
}

/* ---------- dependencies: a task that waits on another ----------
   Same shape as the checklist: one adapter so the day a `task_deps` table exists only these two
   functions change. Stored per project, blocker lists keyed by the blocked task. */
const DEPS = {
  K: 'kasto-deps',
  all() { try { return JSON.parse(localStorage.getItem(this.K) || '{}') || {}; } catch { return {}; } },
  proj() { return ((S.project && S.project.id) || 'none'); },
  of(taskId) { return ((this.all()[this.proj()] || {})[taskId] || []).slice(); },
  set(taskId, ids) {
    const a = this.all();
    const pr = a[this.proj()] || {};
    if (ids && ids.length) pr[taskId] = [...new Set(ids)]; else delete pr[taskId];
    a[this.proj()] = pr;
    try { localStorage.setItem(this.K, JSON.stringify(a)); } catch { }
    return ids || [];
  },
  add(taskId, blockerId) { if (taskId === blockerId) return this.of(taskId); return this.set(taskId, this.of(taskId).concat([blockerId])); },
  remove(taskId, blockerId) { return this.set(taskId, this.of(taskId).filter(x => x !== blockerId)); },
  blocked(taskId) {
    const ids = this.of(taskId);
    if (!ids.length) return [];
    return ids.map(id => (S.tasks || []).find(t => t.id === id)).filter(t => t && t.status !== 'done');
  },
};
window.DEPS = DEPS;

/* the blocker's name, for the sentence that stops a task from closing */
function depNames(ids) {
  return ids.map(id => { const t = (S.tasks || []).find(x => x.id === id); return t ? '«' + t.title + '»' : ''; }).filter(Boolean).join(' و ');
}

/* what this task is waiting on, and what is waiting on it */
function paintDeps(taskId) {
  const host = document.getElementById('tdDeps'); if (!host) return;
  const mine = DEPS.of(taskId);
  const blocking = DEPS.blocked(taskId);
  const others = (S.tasks || []).filter(t => t.id !== taskId);
  const waitingOnMe = (S.tasks || []).filter(t => DEPS.of(t.id).includes(taskId) && t.status !== 'done');
  host.innerHTML = '<div class="td-deps-h"><span>مستنية على</span>' +
    (mine.length ? '<span class="td-deps-n">' + mine.length + '</span>' : '') + '</div>' +
    (blocking.length ? '<div class="td-deps-warn">مش هتقدر تقفلها قبل: ' + esc(depNames(blocking.map(t => t.id))) + '</div>' : '') +
    '<div class="td-deps-list">' + (mine.length ? mine.map(id => {
      const t = (S.tasks || []).find(x => x.id === id);
      if (!t) return '';
      const done = t.status === 'done';
      return '<div class="td-dep' + (done ? ' done' : '') + '"><span class="td-dep-dot"></span>' +
        '<span class="td-dep-t">' + esc(t.title) + '</span>' +
        '<span class="td-dep-st">' + esc(statusLabel(t.status)) + '</span>' +
        '<button class="td-dep-x" type="button" data-dep-del="' + esc(id) + '">×</button></div>';
    }).join('') : '<div class="muted" style="font-size:12.5px">مفيش. المهمة دي ماشية لوحدها.</div>') + '</div>' +
    (waitingOnMe.length ? '<div class="td-deps-back">' + waitingOnMe.length + ' مهمة مستنية عليها: ' + esc(waitingOnMe.map(t => '«' + t.title + '»').join(' ')) + '</div>' : '') +
    '<div class="td-dep-add"><select id="tdDepSel"><option value="">اختار مهمة تستنى عليها…</option>' +
      others.map(t => '<option value="' + esc(t.id) + '">' + esc(t.title) + '</option>').join('') + '</select>' +
      '<button class="btn ghost sm" type="button" id="tdDepBtn">ضيف</button></div>';
  const btn = host.querySelector('#tdDepBtn');
  if (btn) btn.onclick = () => {
    const sel = host.querySelector('#tdDepSel');
    const v = sel && sel.value;
    if (!v) return;
    DEPS.add(taskId, v);
    paintDeps(taskId); repaintDepChips();
  };
  host.querySelectorAll('[data-dep-del]').forEach(b => b.onclick = () => { DEPS.remove(taskId, b.dataset.depDel); paintDeps(taskId); repaintDepChips(); });
}

/* the card and the row carry a "waiting" chip so a blocked task is visible without opening it */
function depChip(taskId) {
  const b = DEPS.blocked(taskId);
  if (!b.length) return '';
  return '<span class="dep-chip" title="' + esc(depNames(b.map(t => t.id))) + '">مستنية على ' + b.length + '</span>';
}
function repaintDepChips() {
  document.querySelectorAll('[data-task]').forEach(el2 => {
    const id = el2.dataset.task; if (!id) return;
    const chip = el2.querySelector('.dep-chip');
    const want = depChip(id);
    if (chip) { if (want) chip.outerHTML = want; else chip.remove(); }
    else if (want) {
      const a = el2.querySelector('.t-sub') || el2.querySelector('.lv-t') || el2.querySelector('.cn-head');
      if (a) a.insertAdjacentHTML('afterend', want);
    }
  });
  try { if (window.CANVAS && CANVAS.drawWires) CANVAS.drawWires([...document.querySelectorAll('.card-abs')]); } catch { }
}

/* ---------- task detail with comments ---------- */
async function openTask(id) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  const a = t.assignee;
  openModal('<div class="task-detail"><div class="td-h"><input class="td-title" id="tdTitle" value="' + esc(t.title) + '" aria-label="' + (LANG === 'en' ? 'Task title' : 'عنوان التاسك') + '"><button class="btn ghost sm" id="tdClose">اقفل</button></div>' +
    '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:12px">' +
      '<span class="badge ' + (t.status === 'done' ? 'ok' : t.status === 'blocked' ? 'bad' : 'info') + '">' + esc(statusLabel(t.status)) + '</span>' +
      (a ? '<span class="badge"><span class="avatar xs ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span> ' + esc(a.display_name) + '</span>' : '') +
      (t.due_at ? '<span class="badge">' + (LANG === 'en' ? 'Due ' : 'تسليم ') + new Date(t.due_at).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ar-EG') + '</span>' : '') +
      (t.recurrence ? '<span class="badge info">' + (LANG === 'en' ? 'Repeats · ' : 'متكرر · ') + esc(recursLabel(t.recurrence)) + '</span>' : '') +
    '</div>' +
    /* a task can carry a start as well as a due date: with both it is a real span on the
       timeline, with only a due date it stays a marker. Both are optional. */
    '<div class="td-dates"><label>' + (LANG === 'en' ? 'Starts' : 'البداية') +
      '<input type="date" id="tdStart" value="' + esc((t.start_at || '').slice(0, 10)) + '"></label>' +
      '<label>' + (LANG === 'en' ? 'Due' : 'الاستحقاق') +
      '<input type="date" id="tdDue" value="' + esc((t.due_at || '').slice(0, 10)) + '"></label></div>' +
    '<textarea class="td-body-edit" id="tdBodyEdit" rows="2" placeholder="' + (LANG === 'en' ? 'What is needed, exactly' : 'إيه المطلوب بالظبط') + '">' + esc(t.body || '') + '</textarea>' +
    '<div class="td-status">' + [['open', 'جديد'], ['in_progress', 'شغال'], ['review', 'مراجعة'], ['done', 'خلص'], ['blocked', 'متوقف']].map(([k, l]) =>
      '<button class="seg' + (t.status === k ? ' on' : '') + '" data-tst="' + k + '">' + l + '</button>').join('') + '</div>' +
    '<div class="td-prio"><span class="td-prio-lab">' + (LANG === 'en' ? 'Priority' : 'الأولوية') + '</span>' +
      PRIOS.map(([n, ar, en]) => '<button class="seg' + ((t.priority || 0) === n ? ' on' : '') + '" data-prio="' + n + '">' + (LANG === 'en' ? en : ar) + '</button>').join('') +
      '<button class="seg' + (!t.priority ? ' on' : '') + '" data-prio="0">' + (LANG === 'en' ? 'None' : 'بدون') + '</button></div>' +
    '<div class="td-rec"><label for="tdRec">التكرار</label><select id="tdRec">' +
      RECURS.map(([k, l]) => '<option value="' + k + '"' + ((t.recurrence || '') === k ? ' selected' : '') + '>' + l + '</option>').join('') +
    '</select><span class="muted" id="tdRecHint">' + (t.recurrence ? 'لما البند يخلص هيتعمل نسخة جديدة لوحدها' : '') + '</span></div>' +
    (MODEL.ready() ? '' : '<div class="td-nokey">مفتاح الموديل مش متظبط — الوكيل مش هيرد على المنشن. ظبطه من <b>الإعدادات → المفاتيح</b>.</div>') +
    '<div class="td-time" id="tdTime"></div>' +
    '<div class="td-fields" id="tdFields"></div>' +
    '<div class="td-deps" id="tdDeps"></div>' +
    '<div class="td-subs" id="tdSubs"></div>' +
    (isBoardAdmin() ? '<div class="td-danger"><button class="btn ghost sm danger" id="tdTrash" type="button">شيلها من عندك</button></div>' : '') +
    '<h4 style="font-size:13.5px;margin:16px 0 8px">التعليقات</h4><div id="tdComments"><div class="skel skel-line"></div><div class="skel skel-line short"></div></div>' +
    '<h4 style="font-size:13.5px;margin:18px 0 8px">السجل <span class="muted" style="font-weight:400">— كل تغيير، وممكن ترجّع حالة قديمة</span></h4><div id="tdHistory"><div class="skel skel-line"></div><div class="skel skel-line short"></div></div>' +
    '<form class="note-form" id="tdForm" style="margin-top:10px"><textarea id="tdText" rows="2" placeholder="اكتب تعليق… اكتب @ لمنشن حد"></textarea><button class="btn primary sm" type="submit" style="justify-self:end">إرسال</button></form></div>');
  window.__tdTask = id;
  const hHost = document.getElementById('tdHistory');
  if (hHost) hHost.dataset.taskId = id;
  $('#tdClose').onclick = closeModal;
  // a task's words are not carved in stone: the title and the details stay editable, and a
  // failed save puts the old value back instead of leaving a lie on the screen
  const saveField = async (field, value) => {
    const cur = field === 'title' ? t.title : (t.body || '');
    if ((value || '') === (cur || '')) return;
    if (field === 'title' && !value) { toast('العنوان ماينفعش يبقى فاضي'); const el = document.getElementById('tdTitle'); if (el) el.value = cur || ''; return; }
    const box = document.getElementById(field === 'title' ? 'tdTitle' : 'tdBodyEdit');
    try {
      await apiWrite('/rest/v1/tasks?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ [field]: value || null }) });
      t[field] = value || null;
      if (field === 'title' && window.__repaintTasks) window.__repaintTasks();
      toast(field === 'title' ? 'العنوان اتحفظ' : 'التفاصيل اتحفظت');
    } catch (e) {
      toast('مش اتحفظ: ' + (e && e.message ? e.message : e));
      if (box) box.value = cur || '';
    }
  };
  const titleInp = document.getElementById('tdTitle');
  if (titleInp) {
    titleInp.onblur = () => saveField('title', titleInp.value.trim());
    titleInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); titleInp.blur(); } };
  }
  const bodyInp = document.getElementById('tdBodyEdit');
  if (bodyInp) bodyInp.onblur = () => saveField('body', bodyInp.value.trim());
  const wireDate = (sel, field) => {
    const inp = $(sel); if (!inp) return;
    inp.onchange = async () => {
      const v = inp.value;
      const iso = v ? new Date(v + 'T09:00:00').toISOString() : null;
      const start = field === 'start_at' ? iso : t.start_at;
      const due = field === 'due_at' ? iso : t.due_at;
      if (start && due && new Date(start) > new Date(due)) {
        toast('البداية بعد الاستحقاق — مش هينفع');
        inp.value = (t[field] || '').slice(0, 10);
        return;
      }
      const prev = t[field];
      t[field] = iso;
      try {
        await apiWrite('/rest/v1/tasks?id=eq.' + encodeURIComponent(t.id), { method: 'PATCH', body: JSON.stringify({ [field]: iso }) });
        toast(field === 'start_at' ? 'اتحفظت البداية' : 'اتحفظ الاستحقاق');
        if (window.__repaintTasks) window.__repaintTasks();
      } catch (e) {
        t[field] = prev;
        inp.value = (prev || '').slice(0, 10);
        toast('مش اتحفظ: ' + e.message);
      }
    };
  };
  wireDate('#tdStart', 'start_at');
  wireDate('#tdDue', 'due_at');
  const trashBtn = document.getElementById('tdTrash');
  if (trashBtn) trashBtn.onclick = () => trashTask(t);
  const ta = $('#tdText'); attachMentions(ta);
  const loadComments = async () => {
    const host = $('#tdComments'); if (!host) return;
    let rows = [];
    try { rows = await api('/rest/v1/task_events?select=*,actor:actor_id(display_name,kind)&task_id=eq.' + id + "&type=eq.comment&order=created_at&limit=80") || []; } catch { }
    if (!host.isConnected) return;
    if (!rows.length) { host.innerHTML = '<div class="muted" style="font-size:13px">مفيش تعليقات لسه.</div>'; return; }
    const mine = (S.me && S.me.id);
    const owner = canManageRoles();
    host.innerHTML = rows.map(c => {
      const who = c.actor || {};
      const canDel = owner || (c.actor_id && c.actor_id === mine);
      return '<div class="td-comment" data-cid="' + esc(c.id) + '"><span class="avatar sm ' + (who.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(who.display_name)) + '</span>' +
        '<div><b>' + esc(who.display_name || '؟') + '</b> <span class="muted">' + when(c.created_at) + '</span>' +
        (canDel ? '<button class="cmt-del" data-cdel="' + esc(c.id) + '" title="امسح التعليق">امسح</button>' : '') +
        '<div class="td-cbody">' + rich((c.payload || {}).body || '') + '</div></div></div>';
    }).join('');
    host.querySelectorAll('[data-cdel]').forEach(b => b.onclick = async () => {
      const cid = b.dataset.cdel;
      b.disabled = true;
      try {
        await apiDelete('/rest/v1/task_events?id=eq.' + encodeURIComponent(cid));
        toast('التعليق اتمسح');
        await loadComments();
      } catch (e) {
        b.disabled = false;
        toast('مش اتمسح: ' + e.message);
      }
    });
  };
  loadComments();
  loadHistory();
  paintSubtasks(id);
  paintDeps(id);
  paintTaskFields(t, document.getElementById('tdFields'));
  paintTimer(id, document.getElementById('tdTime'));
  $('#tdForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = ($('#tdText').value || '').trim(); if (!body) return;
    const btn = $('#tdForm button[type=submit]'); if (btn) btn.disabled = true;
    try {
      const picked = (ta && ta._picked) ? ta._picked.slice() : [];
      await api('/rest/v1/task_events', { method: 'POST', body: JSON.stringify([{ task_id: id, actor_id: S.me.id, type: 'comment', payload: { body } }]) });
      await saveMentions(ta, { kind: 'task', id, href: '#/p/' + (S.project ? S.project.slug : '') + '/tasks' });
      $('#tdText').value = '';
      await loadComments();
      // a mention has to do something: an agent answers in the thread, a person gets an email
      const fromName = (S.me && S.me.display_name) || 'حد';
      const agents = picked.filter(p => p.kind === 'agent');
      const humans = picked.filter(p => p.kind !== 'agent');
      if (humans.length) {
        queueMentionEmail(t, fromName, body, humans.map(h => {
          const seat = (S.members || []).find(m => m.id === h.id) || h;
          return { id: h.id, name: h.name, email: seat.email || h.email || '' };
        }));
        toast('الإيميل اتحفظ في صندوق الصادر');
      }
    } catch (err) { toast('مش اتبعت: ' + err.message); }
    if (btn) btn.disabled = false;
  };
  document.querySelectorAll('[data-prio]').forEach(b => b.onclick = async () => {
    const val = Number(b.dataset.prio) || null;
    try {
      await apiWrite('/rest/v1/tasks?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ priority: val }) });
      t.priority = val;
      document.querySelectorAll('[data-prio]').forEach(x => x.classList.toggle('on', Number(x.dataset.prio) === (val || 0)));
      if (window.__repaintTasks) window.__repaintTasks();
      toast(val ? 'الأولوية: ' + prioLabel(val) : 'اتشالت الأولوية');
    } catch (err) { toast('مش اتحفظ: ' + err.message); }
  });
  const recSel = $('#tdRec');
  if (recSel) recSel.onchange = async () => {
    const val = recSel.value || null;
    try {
      await apiWrite('/rest/v1/tasks?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ recurrence: val }) });
      t.recurrence = val;
      if ($('#tdRecHint')) $('#tdRecHint').textContent = val ? 'لما البند يخلص هيتعمل نسخة جديدة لوحدها' : '';
      toast(val ? 'التكرار: ' + recursLabel(val) : 'اتشال التكرار');
    } catch (err) { toast('مش اتحفظ: ' + err.message); recSel.value = t.recurrence || ''; }
  };
  document.querySelectorAll('[data-tst]').forEach(b => b.onclick = async () => {
    if (b.dataset.tst === 'done') {
      const blockers = DEPS.blocked(id);
      if (blockers.length) { toast('مش هتقفل قبل ' + depNames(blockers.map(x => x.id))); return; }
    }
    try {
      const prev = t.status;
      await apiWrite('/rest/v1/tasks?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ status: b.dataset.tst, done_at: b.dataset.tst === 'done' ? new Date().toISOString() : null }) });
      t.status = b.dataset.tst;
      if (prev !== t.status) logEvent(id, 'status', { status: t.status, from: prev });
      toast('الحالة: ' + statusLabel(t.status));
      // stay on the task: changing the status is one step, not the end of the visit
      document.querySelectorAll('[data-tst]').forEach(x => x.classList.toggle('on', x.dataset.tst === t.status));
      const badge = document.querySelector('.task-detail .td-h .badge');
      if (b.dataset.tst === 'done') spawnRecurrence(t);
      if (window.__repaintTasks) window.__repaintTasks();
    } catch (err) { toast('مش اتحفظ: ' + err.message); }
  });
}

function renderItemsTab(pane) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:10px"><div><h2 style="font-size:17px">' + (LANG === 'en' ? 'Items' : 'البنود') + '</h2>' +
    '<div class="muted">' + (LANG === 'en' ? 'Every item in one place — edit any cell straight from the table.' : 'كل بنود المشروع في مكان واحد — عدّل الخانات مباشرة من الجدول.') + '</div></div>' +
    '</div><div id="itemsPage"></div>';
  pane.append(wrap);
  paintItemsList('#itemsPage');
}

function renderTimeline(host) {
  const withDue = S.tasks.filter(t => t.due_at).slice().sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  const noDue = S.tasks.filter(t => !t.due_at);
  const now = Date.now();
  if (!S.tasks.length) { host.innerHTML = '<div class="empty"><h3>مفيش تاسكات</h3><p>اعمل أول تاسك وحدّد له موعد تسليم.</p></div>'; return; }
  const groups = [];
  withDue.forEach(t => {
    const d = new Date(t.due_at);
    const key = d.getFullYear() + '-' + (d.getMonth() + 1);
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, label: d.toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ar-EG', { month: 'long', year: 'numeric' }), rows: [] }; groups.push(g); }
    g.rows.push(t);
  });
  const rowHTML = t => {
    const d = new Date(t.due_at);
    const late = d.getTime() < now && t.status !== 'done';
    const a = t.assignee;
    return '<div class="tl-row' + (late ? ' late' : '') + '" data-tid="' + t.id + '">' +
      '<span class="tl-dot ' + (t.status === 'done' ? 'done' : late ? 'late' : 'open') + '"></span>' +
      '<div class="tl-date">' + d.toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ar-EG', { day: '2-digit', month: '2-digit' }) + '</div>' +
      '<div class="tl-body"><div class="tl-title">' + esc(t.title) + '</div>' +
      '<div class="tl-meta">' + (a ? '<span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' + esc(a.display_name) : '<span>مش متكلّف</span>') +
      ' · ' + statusLabel(t.status) + (t.priority ? ' · <span class="prio p' + t.priority + '">' + prioLabel(t.priority) + '</span>' : '') +
      (late ? ' · <span class="bad">متأخر</span>' : '') + '</div></div></div>';
  };
  host.innerHTML = '<div class="tl">' + groups.map(g =>
    '<div class="tl-month">' + esc(g.label) + '</div><div class="tl-group">' + g.rows.map(rowHTML).join('') + '</div>').join('') +
    (noDue.length ? '<div class="tl-month">' + (LANG === 'en' ? 'No due date' : 'بدون موعد') + '</div><div class="tl-group muted-group">' +
      noDue.map(t => '<div class="tl-row" data-tid="' + t.id + '"><span class="tl-dot open"></span><div class="tl-date">—</div>' +
        '<div class="tl-body"><div class="tl-title">' + esc(t.title) + '</div><div class="tl-meta">' + statusLabel(t.status) + '</div></div></div>').join('') + '</div>' : '') +
    '</div>';
  host.querySelectorAll('.tl-row').forEach(r => r.onclick = () => openTask(r.dataset.tid));
}

/* ---------- numbers from an Arabic keyboard ----------
   Arabic-Indic (٠-٩) and Persian (۰-۹) digits, the Arabic decimal separator and thousands
   separators all reach the board from phones and spreadsheets. Every number the app stores or
   sends goes through normDigits first, so a value is never handed to the database in a shape
   it cannot read. */
function normDigits(v) {
  if (v == null) return '';
  let s = String(v);
  s = s.replace(/[\u200E\u200F\u061C\u202A-\u202E]/g, '');
  s = s.replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660));
  s = s.replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0));
  s = s.replace(/[\u066B]/g, '.').replace(/[\u066C\u060C,\u00A0\s]/g, '');
  return s.trim();
}
function numOk(v) { const s = normDigits(v); return s === '' || /^-?\d+(\.\d+)?$/.test(s); }
function numOrNull(v) { const s = normDigits(v); if (s === '' || !/^-?\d+(\.\d+)?$/.test(s)) return null; return Number(s); }

/* ---------- CSV in and out ----------
   Export writes what a spreadsheet expects: a header row, quoted cells, a BOM so Arabic opens right
   in Excel. Import reads the same shape back and creates the tasks it finds. */
function csvCell(v) {
  const t = v == null ? '' : String(v);
  return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
function csvRows(tasks) {
  const head = ['title', 'status', 'assignee', 'due_at', 'priority', 'body'];
  const lines = [head.join(',')];
  tasks.forEach(t => {
    lines.push([
      csvCell(t.title || ''),
      csvCell(t.status || 'open'),
      csvCell((t.assignee && t.assignee.display_name) || ''),
      csvCell(t.due_at ? new Date(t.due_at).toISOString().slice(0, 10) : ''),
      csvCell(t.priority || ''),
      csvCell(t.body || ''),
    ].join(','));
  });
  return lines.join('\r\n');
}
function exportTasksCsv() {
  const rows = (S.tasksAll || S.tasks || []);
  if (!rows.length) return toast('مفيش مهام تتصدر');
  const blob = new Blob(['\uFEFF' + csvRows(rows)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = ((S.project && S.project.slug) || 'kasto') + '-tasks.csv';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('اتصدّر ' + rows.length + ' مهمة');
}
function parseCsv(text) {
  const out = [];
  let row = [], cell = '', q = false;
  const t = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell.length || row.length) { row.push(cell); out.push(row); }
  return out.filter(r => r.some(x => String(x).trim() !== ''));
}
async function importTasksCsv(file) {
  const text = await file.text();
  const rows = parseCsv(text);
  if (rows.length < 2) return toast('الملف فاضي أو مش CSV');
  const head = rows[0].map(h => h.trim().toLowerCase());
  const idx = (k) => head.indexOf(k);
  const ti = idx('title'), si = idx('status'), ai = idx('assignee'), di = idx('due_at'), pi = idx('priority'), bi = idx('body');
  if (ti < 0) return toast('الملف لازم يكون فيه عمود title');
  const byName = new Map(mentionPeople(true).map(p => [String(p.name || '').trim().toLowerCase(), p.id]));
  const made = [];
  for (const r of rows.slice(1, 201)) {
    const title = String(r[ti] || '').trim(); if (!title) continue;
    const who = ai >= 0 ? String(r[ai] || '').trim().toLowerCase() : '';
    const due = di >= 0 ? String(r[di] || '').trim() : '';
    const row = {
      project_id: S.project.id, title, status: (si >= 0 ? String(r[si] || '').trim() : '') || 'open',
      assignee_id: who ? (byName.get(who) || null) : null,
      due_at: /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(due + 'T12:00:00').toISOString() : null,
      priority: pi >= 0 ? numOrNull(r[pi]) : null,
      body: bi >= 0 ? String(r[bi] || '') : null,
      created_by: S.me ? S.me.id : null,
    };
    made.push(row);
  }
  if (!made.length) return toast('مفيش صفوف فيها عنوان');
  try {
    await api('/rest/v1/tasks', { method: 'POST', body: JSON.stringify(made) });
    toast('اتضاف ' + made.length + ' مهمة من الملف');
    await refreshProject();
  } catch (e) { toast('الاستيراد فشل: ' + e.message); }
}

function csvDialog() {
  openModal('<h2>CSV</h2><p class="muted">صدّر مهام البورد، أو استورد مهام من ملف — العمود الأساسي اسمه <b>title</b>، وبعده status و assignee و due_at و priority و body.</p>' +
    '<div class="actions"><button class="btn primary" id="csvOut">تصدير المهام</button>' +
    '<label class="btn" style="cursor:pointer">استيراد ملف<input id="csvIn" type="file" accept=".csv,text/csv" hidden></label>' +
    '<button class="btn ghost" id="csvClose">اقفل</button></div>');
  document.querySelector('#csvClose').onclick = closeModal;
  document.querySelector('#csvOut').onclick = () => { exportTasksCsv(); closeModal(); };
  const inp = document.querySelector('#csvIn');
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    closeModal();
    await importTasksCsv(f);
  };
}

/* ---------- the bin ----------
   Deleting a task keeps it here with its whole shape, so nothing a person removed is gone for good.
   Local to this board until a deleted_at column exists on tasks. */
const TRASH = {
  K: 'kasto-trash',
  all() { try { return JSON.parse(localStorage.getItem(this.K) || '{}') || {}; } catch { return {}; } },
  proj() { return ((S.project && S.project.id) || 'none'); },
  list() { return (this.all()[this.proj()] || []).slice(); },
  ids() { return new Set(this.list().map(x => x.task.id)); },
  add(task) {
    const a = this.all(), pr = a[this.proj()] || [];
    pr.unshift({ at: new Date().toISOString(), task: JSON.parse(JSON.stringify(task)) });
    a[this.proj()] = pr.slice(0, 40);
    try { localStorage.setItem(this.K, JSON.stringify(a)); } catch { }
  },
  restore(taskId) {
    const a = this.all();
    const pr = a[this.proj()] || [];
    const hit = pr.find(x => x.task.id === taskId);
    a[this.proj()] = pr.filter(x => x.task.id !== taskId);
    try { localStorage.setItem(this.K, JSON.stringify(a)); } catch { }
    return hit ? hit.task : null;
  },
  drop(taskId) {
    const a = this.all();
    a[this.proj()] = (a[this.proj()] || []).filter(x => x.task.id !== taskId);
    try { localStorage.setItem(this.K, JSON.stringify(a)); } catch { }
  },
};
window.TRASH = TRASH;

function trashTask(t) {
  if (!t) return;
  TRASH.add(t);
  S.tasksAll = (S.tasksAll || []).filter(x => x.id !== t.id);
  S.tasks = (S.tasks || []).filter(x => x.id !== t.id);
  try { closeModal(); } catch { }
  render();
  toast('اتشالت من عندك بس — باقي الأعضاء لسه شايفينها');
}

function trashPanel() {
  const rows = TRASH.list();
  openModal('<h2>السلة <span class="muted" style="font-size:13px">(' + rows.length + ')</span></h2>' +
    (rows.length ? '<div class="tr-list">' + rows.map(r =>
      '<div class="tr-row"><div class="tr-b"><b>' + esc(r.task.title || 'مهمة') + '</b>' +
      '<span class="muted"> · ' + relAgo(r.at) + '</span></div>' +
      '<button class="btn ghost sm" data-tr-restore="' + esc(r.task.id) + '">استرجاع</button>' +
      '<button class="btn ghost sm danger" data-tr-drop="' + esc(r.task.id) + '">امسح خالص</button></div>').join('') + '</div>'
      : '<p class="muted">السلة فاضية.</p>') +
    '<div class="actions"><button class="btn" id="trClose">اقفل</button></div>');
  document.querySelector('#trClose').onclick = closeModal;
  document.querySelectorAll('[data-tr-restore]').forEach(b => b.onclick = () => {
    const t = TRASH.restore(b.dataset.trRestore);
    if (t) { S.tasksAll = [t, ...(S.tasksAll || [])]; applyTaskFilters(false); }
    closeModal(); render(); toast('المهمة رجعت');
  });
  document.querySelectorAll('[data-tr-drop]').forEach(b => b.onclick = () => {
    TRASH.drop(b.dataset.trDrop); closeModal(); render(); toast('اتمسحت خالص');
  });
}

/* ---------- task filters: search, assignee, status, due ----------
   S.tasks is what every view paints, so the filter narrows it once here and board, list, timeline
   and calendar all follow without knowing about it. */
const TF = { q: '', who: '', st: '', due: '' };
window.TF = TF;

function tfMatch(t) {
  if (TF.q) {
    const hay = ((t.title || '') + ' ' + (t.body || '')).toLowerCase();
    if (!hay.includes(TF.q.toLowerCase())) return false;
  }
  if (TF.who) {
    const id = (t.assignee && t.assignee.id) || t.assignee_id || '';
    if (TF.who === 'none' ? !!id : id !== TF.who) return false;
  }
  if (TF.st) {
    if (TF.st === 'open' ? !(t.status === 'open' || t.status === 'blocked' || t.status === 'in_progress') : t.status !== TF.st) return false;
  }
  if (TF.due) {
    const d = t.due_at ? new Date(t.due_at) : null;
    const now = new Date();
    if (TF.due === 'none') { if (d) return false; }
    else if (!d) return false;
    else if (TF.due === 'late') { if (!(d < now && t.status !== 'done')) return false; }
    else if (TF.due === 'today') { if (d.toDateString() !== now.toDateString()) return false; }
    else if (TF.due === 'week') { const w = new Date(now.getTime() + 7 * 864e5); if (!(d >= now && d <= w)) return false; }
  }
  return true;
}
function applyTaskFilters(rerender) {
  const gone = (typeof TRASH !== 'undefined') ? TRASH.ids() : new Set();
  const all = (S.tasksAll || S.tasks || []).filter(t => !gone.has(t.id));
  const active = TF.q || TF.who || TF.st || TF.due;
  S.tasks = active ? all.filter(tfMatch) : all.slice();
  if (rerender) { try { render(); } catch { } }
}
window.applyTaskFilters = applyTaskFilters;

function renderTasksTab(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">المهام</h2><div class="muted">تاسكات المشروع — بشر ووكلاء على نفس الجدول.</div></div>' +
    '<div class="row"><div class="sortseg" id="tvSeg">' + (typeof VIEWS !== 'undefined' ? VIEWS : [['board', 'بورد'], ['list', 'ليست'], ['timeline', 'تايم لاين'], ['calendar', 'كالندر']]).map(([k, l]) =>
      '<button class="seg' + (TV.mode === k ? ' on' : '') + '" data-tv="' + k + '">' + (LANG === 'en' ? ({ board: 'Board', list: 'List', timeline: 'Timeline', calendar: 'Calendar' })[k] : l) + '</button>').join('') + '</div>' +
    '<button class="btn ghost" id="tfCsv" title="استيراد وتصدير CSV">CSV</button>' +
    '<button class="btn ghost" id="tfTrash" title="سلة المهملات">السلة' + ((typeof TRASH !== 'undefined' && TRASH.list().length) ? ' (' + TRASH.list().length + ')' : '') + '</button>' +
    '<button class="btn primary" data-go="task">+ تاسك</button></div></div>';
  wrap.insertAdjacentHTML('beforeend', '<div class="tf-bar">' +
    '<input class="tf-q" id="tfQ" placeholder="دور في المهام…" value="' + esc(TF.q) + '">' +
    '<select id="tfWho"><option value="">كل المسؤولين</option><option value="none"' + (TF.who === 'none' ? ' selected' : '') + '>مش متكلّف</option>' +
      mentionPeople(true).map(p => '<option value="' + esc(p.id) + '"' + (TF.who === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' +
    '<select id="tfSt"><option value="">كل الحالات</option>' +
      [['open', 'مفتوحة'], ['in_progress', 'شغال'], ['review', 'مراجعة'], ['done', 'خلصت'], ['blocked', 'متوقفة']].map(([k, l]) => '<option value="' + k + '"' + (TF.st === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
    '<select id="tfDue"><option value="">كل الاستحقاقات</option>' +
      [['late', 'متأخرة'], ['today', 'النهاردة'], ['week', 'خلال أسبوع'], ['none', 'من غير استحقاق']].map(([k, l]) => '<option value="' + k + '"' + (TF.due === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
    '<span class="tf-count" id="tfCount"></span>' +
    '<button class="btn ghost sm" id="tfClear"' + ((TF.q || TF.who || TF.st || TF.due) ? '' : ' hidden') + '>امسح الفلاتر</button></div>');
  // board metrics: the numbers a person wants before reading a single card
  const mActive = !!(TF.q || TF.who || TF.st || TF.due);
  const mlist = S.tasks || [];
  const mDone = mlist.filter(t => t.status === 'done').length;
  const mPct = mlist.length ? Math.round(mDone / mlist.length * 100) : 0;
  const mLate = mlist.filter(t => t.due_at && t.status !== 'done' && new Date(t.due_at).getTime() < Date.now()).length;
  const mBlocked = mlist.filter(t => t.status === 'blocked').length;
  const mWho = new Set(mlist.filter(t => t.assignee_id).map(t => t.assignee_id)).size;
  wrap.insertAdjacentHTML('beforeend', '<div class="bm-strip' + (mActive ? ' filtered' : '') + '">' +
    '<div class="bm"><span class="bm-k">' + (LANG === 'en' ? 'Tasks' : 'المهام') + '</span><b class="bm-v">' + mlist.length + '</b></div>' +
    '<div class="bm"><span class="bm-k">' + (LANG === 'en' ? 'Done' : 'خلصت') + '</span><b class="bm-v">' + mDone + '<span class="bm-pc">' + mPct + '%</span></b><i class="bm-bar"><i style="width:' + mPct + '%"></i></i></div>' +
    '<div class="bm' + (mLate ? ' warn' : '') + '"><span class="bm-k">' + (LANG === 'en' ? 'Late' : 'متأخرة') + '</span><b class="bm-v">' + mLate + '</b></div>' +
    '<div class="bm' + (mBlocked ? ' bad' : '') + '"><span class="bm-k">' + (LANG === 'en' ? 'Blocked' : 'متوقفة') + '</span><b class="bm-v">' + mBlocked + '</b></div>' +
    '<div class="bm"><span class="bm-k">' + (LANG === 'en' ? 'People' : 'مسؤولين') + '</span><b class="bm-v">' + mWho + '</b></div>' +
    (mActive ? '<span class="bm-note">' + (LANG === 'en' ? 'filtered' : 'على الفلاتر') + '</span>' : '') +
    '</div>');
  if (typeof savedViewsStrip === 'function') {
    const strip = savedViewsStrip(); strip.classList.add('in-tasks');
    const bar = wrap.querySelector('.tf-bar');
    if (bar) wrap.insertBefore(strip, bar); else wrap.append(strip);
  }
  const host = el('div');
  wrap.append(host); v.append(wrap);
  const wireBar = () => {
    const q = document.getElementById('tfQ');
    if (!q || q._wired) return; q._wired = '1';
    let deb = null;
    q.oninput = () => { clearTimeout(deb); deb = setTimeout(() => { TF.q = q.value.trim(); applyTaskFilters(true); }, 220); };
    const w = document.getElementById('tfWho'); if (w) w.onchange = () => { TF.who = w.value; applyTaskFilters(true); };
    const st = document.getElementById('tfSt'); if (st) st.onchange = () => { TF.st = st.value; applyTaskFilters(true); };
    const du = document.getElementById('tfDue'); if (du) du.onchange = () => { TF.due = du.value; applyTaskFilters(true); };
    const cl = document.getElementById('tfClear'); if (cl) cl.onclick = () => { TF.q = TF.who = TF.st = TF.due = ''; applyTaskFilters(true); };
  };
  wireBar();
  const tb = document.getElementById('tfTrash');
  if (tb) tb.onclick = () => trashPanel();
  const cb = document.getElementById('tfCsv');
  if (cb) cb.onclick = () => csvDialog();
  const paint = () => {
    const cnt = document.getElementById('tfCount');
    if (cnt) cnt.textContent = (S.tasks || []).length + ' من ' + ((S.tasksAll || []).length) + ' مهمة';
    host.innerHTML = '';
    host.classList.toggle('board-wrap', TV.mode === 'board');
    if (TV.mode === 'board') return renderBoard(host);
    if (TV.mode === 'today' && typeof renderAltView === 'function') { host.append(renderAltView('today')); return; }
    if (TV.mode === 'calendar' && typeof renderAltView === 'function') { host.append(renderAltView('calendar')); return; }
    if (TV.mode === 'timeline') { if (typeof renderAltView === 'function') { host.append(renderAltView('timeline')); return; } return renderTimeline(host); }
    const list = el('div', 'lv');
    if (!S.tasks.length) {
      list.classList.remove('lv');
      list.innerHTML = '<div class="empty"><h3>مفيش تاسكات</h3><p>اعمل أول تاسك وكلّفه لبشري أو لوكيل.</p></div>';
      host.append(list);
      return;
    }
    list.innerHTML = '<div class="lv-row lv-head"><span>المهمة</span><span>المسؤول</span><span>الحالة</span><span>الاستحقاق</span></div>';
    S.tasks.forEach(t => { const r = taskListRow(t); r.dataset.drag = t.id; list.append(r); });
    host.append(list);
    wireReorder(list, (from, to) => reorderList(S.tasks, from, to, '/rest/v1/tasks?id=eq.').then(ok => { if (ok) { toast('الترتيب اتحفظ'); paint(); } }));
  };
  window.__repaintTasks = paint;
  paint();
  if (TV.mode !== 'board') host.classList.remove('board-wrap');
  wrap.querySelectorAll('[data-tv]').forEach(b => b.onclick = () => {
    TV.mode = b.dataset.tv;
    try { localStorage.setItem('kasto.tasksview', TV.mode); } catch { }
    wrap.querySelectorAll('[data-tv]').forEach(x => x.classList.toggle('on', x === b));
    paint();
  });
}

function renderActivityTab(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:12px"><div><h2 style="font-size:17px">النشاط</h2>' +
    '<div class="muted">كل تغيير على المشروع — البشر والوكلاء في نفس السجل.</div></div>' +
    '<div class="af-filter"><button data-af="all" class="on">الكل</button><button data-af="human">البشر</button><button data-af="agent">الوكلاء</button></div></div>' +
    '<div class="af" id="afList" data-filter="all"><div class="muted" style="padding:16px">بيتحمّل…</div></div>';
  v.append(wrap);
  const host = wrap.querySelector('#afList');
  renderActivityDiff(host);
  wrap.querySelectorAll('[data-af]').forEach(b => b.onclick = () => {
    wrap.querySelectorAll('[data-af]').forEach(x => x.classList.toggle('on', x === b));
    host.dataset.filter = b.dataset.af;
    renderActivityDiff(host);
  });
}

function projectFields() { return Array.isArray(S.project && S.project.fields) ? S.project.fields : []; }

function renderFieldsTab(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">' + T('f_title') + '</h2>' +
    '<div class="muted">' + T('f_note') + '</div></div></div>' +
    '<div id="cfList"></div>' +
    '<form id="cfForm" class="card cf-form">' +
      '<div class="cf-grid"><label>' + T('f_label') + '<input id="cfLabel" placeholder="' + T('f_label_ph') + '" maxlength="40" required></label>' +
      '<label>' + T('f_type') + '<select id="cfType"><option value="text">نص</option><option value="select">اختيار من قائمة</option><option value="number">رقم</option><option value="date">تاريخ</option><option value="amount">مبلغ</option></select></label></div>' +
      '<label id="cfOptWrap" hidden>' + T('f_opts') + '<input id="cfOpts" placeholder="' + T('f_opts_ph') + '"></label>' +
      '<button class="btn primary" type="submit" style="justify-self:start">' + T('f_add') + '</button>' +
    '</form>';
  v.append(wrap);

  const paint = () => {
    const defs = projectFields();
    const host = $('#cfList');
    if (!defs.length) { host.innerHTML = '<div class="empty"><h3>' + T('f_empty_t') + '</h3><p>' + T('f_empty_p') + '</p></div>'; return; }
    host.innerHTML = '<div class="cf-rows">' + defs.map(d =>
      '<div class="cf-row" data-k="' + esc(d.key) + '"><div><b>' + esc(d.label) + '</b>' +
      '<div class="muted" style="font-size:12px">' + esc(cfTypeLabel(d.type)) +
      (d.options && d.options.length ? ' · ' + esc(d.options.join(' · ')) : '') + '</div></div>' +
      '<button class="btn ghost sm" data-del="' + esc(d.key) + '">' + T('f_del') + '</button></div>').join('') + '</div>';
    host.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const k = b.dataset.del;
      const next = projectFields().filter(x => x.key !== k);
      try {
        await apiWrite('/rest/v1/projects?id=eq.' + S.project.id, { method: 'PATCH', body: JSON.stringify({ fields: next }) });
        S.project.fields = next; toast('اتمسح الحقل'); paint();
      } catch (e) { toast('مش اتمسح: ' + e.message); }
    });
  };
  paint();

  const typeSel = $('#cfType');
  typeSel.onchange = () => { $('#cfOptWrap').hidden = typeSel.value !== 'select'; };
  $('#cfForm').onsubmit = async (e) => {
    e.preventDefault();
    const label = $('#cfLabel').value.trim(); if (!label) return;
    const type = typeSel.value;
    const options = type === 'select' ? $('#cfOpts').value.split(',').map(x => x.trim()).filter(Boolean) : [];
    const defs = projectFields().slice();
    defs.push({ key: 'f' + Date.now().toString(36), label, type, options });
    try {
      await apiWrite('/rest/v1/projects?id=eq.' + S.project.id, { method: 'PATCH', body: JSON.stringify({ fields: defs }) });
      S.project.fields = defs; $('#cfLabel').value = ''; $('#cfOpts').value = ''; toast('اتضاف الحقل'); paint();
    } catch (err) { toast('مش اتحفظ: ' + err.message); }
  };
}

/* an amount field is money: show it the way a person reads it, keep the raw number in the value */
function money(v) {
  const n = Number(v);
  if (!isFinite(n)) return String(v || '');
  try { return n.toLocaleString(LANG === 'en' ? 'en-EG' : 'ar-EG', { maximumFractionDigits: 2 }); } catch { return String(n); }
}

const CF_TYPES = { text: 'نص', select: 'اختيار من قائمة', number: 'رقم', date: 'تاريخ', amount: 'مبلغ' };
const cfTypeLabel = (k) => LANG === 'en' ? ({ text: 'Text', select: 'Select', number: 'Number', date: 'Date', amount: 'Amount' }[k] || k) : (CF_TYPES[k] || k);

function paintCustomFields(i, host, table) {
  if (!host) return;
  const tbl = table || 'items';
  const defs = projectFields();
  if (!defs.length) { host.innerHTML = ''; return; }
  const vals = (i.fields && typeof i.fields === 'object') ? i.fields : {};
  host.innerHTML = '<h4 style="font-size:13.5px;margin:16px 0 8px">' + T('f_item_title') + '</h4><div class="cf-item">' +
    defs.map(d => {
      const val = vals[d.key] == null ? '' : vals[d.key];
      let input;
      if (d.type === 'select') {
        input = '<select data-cf="' + esc(d.key) + '" style="width:100%;max-width:100%;min-width:0;box-sizing:border-box"><option value="">—</option>' +
          (d.options || []).map(o => '<option value="' + esc(o) + '"' + (String(val) === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>';
      } else {
        const t = d.type === 'date' ? 'date' : (d.type === 'number' || d.type === 'amount') ? 'text' : 'text';
        const extra = d.type === 'amount' ? ' step="0.01" min="0" inputmode="decimal" placeholder="0.00"' : d.type === 'number' ? ' inputmode="decimal"' : '';
        const shown = (d.type === 'number' || d.type === 'amount') ? esc(normDigits(val)) : esc(val);
        input = '<input data-cf="' + esc(d.key) + '"' + (d.type === 'number' || d.type === 'amount' ? ' data-num="1"' : '') + ' style="width:100%;max-width:100%;box-sizing:border-box" type="' + t + '"' + extra + ' value="' + shown + '">' +
          (d.type === 'amount' && String(val) !== '' ? '<span class="cf-money">' + esc(money(val)) + '</span>' : '');
      }
      return '<label class="cf-lab"><span>' + esc(d.label) + '</span>' + input + '</label>';
    }).join('') + '</div>';
  host.querySelectorAll('[data-cf]').forEach(inp => inp.onchange = async () => {
    const k = inp.dataset.cf, def = defs.find(x => x.key === k) || {};
    if (inp.dataset.num) {
      inp.value = normDigits(inp.value);
      if (!numOk(inp.value)) { inp.classList.add('bad'); toast('اكتب رقم بالعربي أو الإنجليزي — بدون حروف'); return; }
      inp.classList.remove('bad');
    }
    const v = inp.value.trim();
    const next = Object.assign({}, (i.fields && typeof i.fields === 'object') ? i.fields : {});
    if (v) next[k] = v; else delete next[k];
    try {
      await apiWrite('/rest/v1/' + tbl + '?id=eq.' + i.id, { method: 'PATCH', body: JSON.stringify({ fields: next }) });
      i.fields = next;
      if (tbl === 'items') logItem(i.id, 'field', { key: k, label: def.label || k, value: v || '—' });
      else logEvent(i.id, 'field', { key: k, label: def.label || k, value: v || '—' });
      toast('اتحفظ');
      // an amount reads better with the formatted figure under the box, so repaint after the save
      if (def.type === 'amount') paintCustomFields(i, host, tbl);
    } catch (e) { toast('مش اتحفظ: ' + e.message); }
  });
}

/* the same field definitions, filled in on a task */
function paintTaskFields(t, host) {
  if (!host) return;
  paintCustomFields(t, host, 'tasks');
}

const WH_FORMATS = { json: 'JSON (للأنظمة)', slack: 'Slack / Mattermost', text: 'نص عادي' };

async function renderIntegrationsTab(v) {
  const p = S.project;
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">' + T('wh_title') + '</h2>' +
    '<div class="muted">' + T('wh_note') + '</div></div></div>' +
    '<div id="whList"><div class="muted">بيتحمّل…</div></div>' +
    '<form id="whForm" class="card cf-form" style="max-width:620px">' +
      '<div class="cf-grid"><label>' + T('wh_label') + '<input id="whLabel" placeholder="' + T('wh_label_ph') + '" maxlength="60"></label>' +
      '<label>' + T('wh_type') + '<select id="whFormat"><option value="json">' + T('wh_fmt_json') + '</option><option value="slack">' + T('wh_fmt_slack') + '</option><option value="text">' + T('wh_fmt_text') + '</option></select></label></div>' +
      '<label>' + T('wh_url') + '<input id="whUrl" dir="ltr" style="text-align:start" placeholder="https://hooks.slack.com/services/…" required></label>' +
      '<button class="btn primary" type="submit" style="justify-self:start">' + T('wh_add') + '</button>' +
    '</form>';
  v.append(wrap);

  const paint = async () => {
    const host = $('#whList');
    let rows = [];
    try { rows = await api('/rest/v1/webhooks?select=*&project_id=eq.' + p.id + '&order=created_at.asc') || []; } catch { }
    if (!rows.length) { host.innerHTML = '<div class="empty"><h3>' + T('wh_empty_t') + '</h3><p>' + T('wh_empty_p') + '</p></div>'; return; }
    host.innerHTML = '<div class="cf-rows">' + rows.map(w =>
      '<div class="cf-row"><div style="min-width:0"><b>' + esc(w.label || 'Webhook') + '</b>' +
      '<div class="muted" style="font-size:12px;word-break:break-all">' + esc(w.url) + '</div>' +
      '<div class="muted" style="font-size:11.5px">' + esc(WH_FORMATS[w.format] || w.format) +
      (w.last_at ? ' · آخر إرسال ' + when(w.last_at) : ' · لسه مبعتش') + '</div></div>' +
      '<div class="row" style="gap:6px"><button class="btn ghost sm" data-tog="' + w.id + '" data-on="' + (w.active ? '1' : '0') + '">' + (w.active ? 'شغال' : 'موقوف') + '</button>' +
      '<button class="btn ghost sm" data-del="' + w.id + '">امسح</button></div></div>').join('') + '</div>';
    host.querySelectorAll('[data-tog]').forEach(b => b.onclick = async () => {
      const on = b.dataset.on === '1';
      try { await apiWrite('/rest/v1/webhooks?id=eq.' + b.dataset.tog, { method: 'PATCH', body: JSON.stringify({ active: !on }) }); toast(on ? 'اتوقف' : 'اتشغّل'); paint(); }
      catch (e) { toast('مش اتحفظ: ' + e.message); }
    });
    host.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      try { await apiDelete('/rest/v1/webhooks?id=eq.' + b.dataset.del); toast('اتمسح'); paint(); }
      catch (e) { toast('مش اتمسح: ' + e.message); }
    });
  };
  paint();

  $('#whForm').onsubmit = async (e) => {
    e.preventDefault();
    const url = $('#whUrl').value.trim();
    if (!url) return;
    try {
      await api('/rest/v1/webhooks', { method: 'POST', body: JSON.stringify([{ project_id: p.id, url, label: $('#whLabel').value.trim() || null, format: $('#whFormat').value, created_by: S.me ? S.me.id : null }]) });
      $('#whUrl').value = ''; $('#whLabel').value = ''; toast('اتضاف'); paint();
    } catch (err) { toast('مش اتحفظ: ' + err.message); }
  };
}

/* A member's address belongs to their seat on this board, not to the login account: the owner of
   a project writes it, and it must never land on somebody else's profile row. The seat lives on
   project_members; until that table has an email column the value is kept per seat on this device
   and the field says so in place, instead of pretending a rejected write went through. */
const MAIL = {
  KEY: 'kasto-seat-mail',
  all() { try { return JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch { return {}; } },
  seat(id) { return ((S.project && S.project.id) || '') + ':' + id; },
  get(id) { return this.all()[this.seat(id)] || ''; },
  save(id, v) {
    const a = this.all(), k = this.seat(id);
    if (v) a[k] = v; else delete a[k];
    try { localStorage.setItem(this.KEY, JSON.stringify(a)); } catch { }
    return v || '';
  },
};
window.MAIL = MAIL;

/* every member carries a real address: the mention email goes there, so it has to be visible
   and editable from the members tab, not buried in a settings screen nobody opens */
function mailView(m) {
  const local = MAIL.get(m.id);
  if (!m.email && local) m.email = local;
  const tag = (!m.email && !local) ? '' : (local && local === m.email && m.id !== (S.me && S.me.id) && !m._server
    ? '<span class="m-mail-tag" title="الحفظ على السيرفر محتاج عمود وصلاحية على جدول عضوية البورد">على الجهاز</span>' : '');
  if (m.email) return '<span class="m-mail-v">' + esc(m.email) + '</span>' + tag + '<button class="m-mail-b" type="button" data-mail-edit="' + m.id + '">تعديل</button>';
  return '<span class="m-mail-v empty">مفيش بريد</span><button class="m-mail-b" type="button" data-mail-edit="' + m.id + '">ضيف بريد</button>';
}
function wireMailEditors(root) {
  root.querySelectorAll('[data-mail-edit]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.mailEdit;
      const m = (S.members || []).find(x => x.id === id) || (S.agents || []).find(x => x.id === id);
      const host = root.querySelector('[data-mail="' + id + '"]');
      if (!m || !host) return;
      host.innerHTML = '<input class="m-mail-in" type="email" value="' + esc(m.email || '') + '" placeholder="name@example.com" dir="ltr">' +
        '<button class="m-mail-b save" type="button" data-mail-save="' + id + '">حفظ</button>' +
        '<button class="m-mail-b" type="button" data-mail-cancel="' + id + '">إلغاء</button>';
      const inp = host.querySelector('.m-mail-in');
      inp.focus(); inp.select();
      const cancel = () => { host.innerHTML = mailView(m); wireMailEditors(root); };
      const save = async () => {
        const v = (inp.value || '').trim().toLowerCase();
        if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { toast('الإيميل مش مظبوط'); inp.focus(); return; }
        const b = host.querySelector('[data-mail-save]');
        b.disabled = true;
        // the write has to be read back: row-level security answers a blocked update with an empty
        // result, and a screen that says "saved" over a row that never moved is worse than no field
        const self = (S.me && S.me.id) === id;
        let stored = false;
        if (self) {
          // your own row is yours to write
          try {
            const rows = await api('/rest/v1/profiles?id=eq.' + id + '&select=id,email', {
              method: 'PATCH', headers: { prefer: 'return=representation' },
              body: JSON.stringify({ email: v || null }),
            });
            stored = Array.isArray(rows) && rows.length > 0;
          } catch (e) { b.disabled = false; toast(failMsg(e)); return; }
        } else {
          // another seat: the board owns this, not their account — and the server has nowhere to put it yet
          try {
            const rows = await api('/rest/v1/project_members?select=email&project_id=eq.' + S.project.id + '&profile_id=eq.' + id, {});
            if (Array.isArray(rows) && rows.length && 'email' in rows[0]) {
              const w = await api('/rest/v1/project_members?project_id=eq.' + S.project.id + '&profile_id=eq.' + id + '&select=email', {
                method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ email: v || null }),
              });
              stored = Array.isArray(w) && w.length > 0;
            }
          } catch { stored = false; }
          if (!stored) MAIL.save(id, v);
        }
        m.email = v || null;
        m._server = stored;
        const row = (S.members || []).find(x => x.id === id); if (row) { row.email = v || null; row._server = stored; }
        const ag = (S.agents || []).find(x => x.id === id); if (ag) { ag.email = v || null; ag._server = stored; }
        if (stored) toast(v ? 'البريد اتحفظ على البورد' : 'البريد اتشال');
        else toast('البريد محفوظ على الجهاز — سيرفر البورد لسه مابيقبلش حفظ بيانات الأعضاء');
        cancel();
      };
      host.querySelector('[data-mail-save]').onclick = save;
      host.querySelector('[data-mail-cancel]').onclick = cancel;
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') cancel(); };
    };
  });
}

function renderMembersTab(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">الأعضاء</h2><div class="muted">بشر ووكلاء في نفس المشروع.</div></div><div class="row"><button class="btn" data-go="invite">دعوة</button><button class="btn" data-go="agent">+ وكيل</button></div></div>';
  const humans = S.members.filter(m => m.kind !== 'agent');
  const agents = S.members.filter(m => m.kind === 'agent');
  const liveIds = new Set([...(CANVAS.peers || new Map()).values()].map(p => p && p.id).filter(Boolean));
  const memberCard = (m) => {
    const on = liveIds.has(m.id);
    const c = el('div', 'card member-card');
    c.innerHTML = '<div class="row">' + avatarHTML(m, 'lg') +
      '<div style="flex:1"><div style="font-weight:600">' + esc(m.display_name) + (m.kind === 'agent' ? ' <span class="live-ai">AI</span>' : '') + '</div>' +
      '<div class="muted" style="font-size:12.5px"><span class="handle">@' + esc(m.handle) + '</span>' + (on ? ' · <span class="on-txt">أونلاين</span>' : '') + '</div>' +
      '<div class="m-mail" data-mail="' + m.id + '">' + mailView(m) + '</div></div>' +
      (m.kind === 'agent' ? '<span class="badge warn">وكيل</span>' :
        (canManageRoles() && m.role !== 'owner'
          ? '<select class="role-sel" data-role="' + m.id + '" title="دور ' + esc(m.display_name) + '">' +
              ['admin', 'reviewer', 'viewer'].map(r => '<option value="' + r + '"' + ((m.role || 'viewer') === r ? ' selected' : '') + '>' + roleLabel(r) + '</option>').join('') +
            '</select>'
          : '<span class="badge info">' + roleLabel(m.role) + '</span>')) +
      '<button class="btn ghost sm spot-btn" data-spot="' + m.id + '" title="اتبع شغل ' + esc(m.display_name) + '">تتبّع</button>' +
      (m.kind === 'agent' ? '<button class="btn ghost sm danger" data-del-agent="' + m.id + '" title="احذف الوكيل">حذف</button>' : '') + '</div>';
    return c;
  };
  const group = (title, sub, list, cls) => {
    const sec = el('div', 'member-group ' + cls);
    sec.innerHTML = '<div class="mg-head"><span class="mg-dot"></span><h3>' + title + '</h3><span class="mg-count">' + list.length + '</span><span class="muted mg-sub">' + sub + '</span></div>';
    const g2 = el('div', 'grid g2');
    list.forEach(m => g2.append(memberCard(m)));
    if (!list.length) g2.innerHTML = '<div class="empty"><p>مفيش هنا لسه.</p></div>';
    sec.append(g2);
    return sec;
  };
  const g = el('div', 'member-groups');
  g.querySelectorAll && null;
  g.append(group('البشر', 'حسابات بإيميل وباسورد', humans, 'g-humans'));
  g.append(group('الوكلاء', 'بيشتغلوا بمفتاح API', agents, 'g-agents'));
  if (!S.members.length) g.innerHTML = '<div class="empty"><h3>لسه لوحدك</h3><p>ابعت دعوة أو ضيف وكيل.</p></div>';
  wireMailEditors(g);
  g.querySelectorAll('[data-role]').forEach(sel => sel.onchange = async () => {
    const id = sel.dataset.role, want = sel.value;
    const m = S.members.find(x => x.id === id);
    const before = m ? m.role : null;
    sel.disabled = true;
    try {
      const rows = await api('/rest/v1/project_members?project_id=eq.' + S.project.id + '&profile_id=eq.' + id + '&select=role', {
        method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ role: want }),
      });
      if (!Array.isArray(rows) || !rows.length) throw new Error('السيرفر ماسمحش بالتغيير');
      if (m) m.role = rows[0].role || want;
      toast('الدور بقى ' + roleLabel(want));
    } catch (e) {
      if (m) m.role = before;
      sel.value = before || 'viewer';
      toast('مش اتحفظ: ' + e.message);
    } finally { sel.disabled = false; }
  });
  g.querySelectorAll('[data-del-agent]').forEach(b => b.onclick = () => deleteAgent(b));
  g.querySelectorAll('[data-spot]').forEach(b => b.onclick = () => {
    const m = S.members.find(x => x.id === b.dataset.spot);
    if (m) startSpot(m);
  });
  wrap.append(g);
  const invWrap = el('div', 'pad');
  invWrap.innerHTML = '<div class="spread" style="margin:6px 0 10px"><h2 style="font-size:15px">الدعوات</h2><span class="muted" style="font-size:12px">اللينك بيشتغل مرة واحدة</span></div><div id="invitesHost"><div class="muted" style="font-size:13px">بيتحمّل…</div></div>';
  v.append(invWrap);
  loadInvites(invWrap.querySelector('#invitesHost'));
  v.append(wrap);
}
const roleLabel = (r) => ({ owner: 'مالك', admin: 'أدمن', reviewer: 'مراجع', viewer: 'مشاهد' }[r] || r || 'مشاهد');
/* only the project owner hands out roles; everyone else sees the role as a badge */
// deleting a task is the board's one destructive act: an owner or an admin, nobody else
function isBoardAdmin() {
  if (!S.project || !S.me) return false;
  const mine = (S.members || []).find(m => m.id === S.me.id);
  return !!mine && (mine.role === 'owner' || mine.role === 'admin');
}

function canManageRoles() {
  if (!S.project || !S.me) return false;
  const mine = (S.members || []).find(m => m.id === S.me.id);
  return (mine && mine.role === 'owner') || S.project.owner_id === S.me.id;
}

function renderMyTasks(v) {
  const wrap = el('div', 'pad');
  const mine = S.tasks.filter(t => t.assignee && S.me && t.assignee.id === S.me.id);
  wrap.innerHTML = '<h2 style="font-size:17px;margin-bottom:14px">مهامي</h2>';
  if (!mine.length) {
    const e = el('div', 'empty');
    e.innerHTML = '<h3>مفيش مهام عليك</h3><p>لما حد يكلّفك بتاسك هيظهر هنا.</p>';
    wrap.append(e); v.append(wrap); return;
  }
  const list = el('div', 'lv');
  list.innerHTML = '<div class="lv-row lv-head"><span>المهمة</span><span>المسؤول</span><span>الحالة</span><span>الاستحقاق</span></div>';
  mine.forEach(t => list.append(taskListRow(t)));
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

/* ---------- agent performance ---------- */
function agentStats(a) {
  const mine = S.tasks.filter(t => t.assignee_id === a.id || (t.assignee && t.assignee.id === a.id));
  const done = mine.filter(t => t.status === 'done');
  const live = mine.filter(t => t.status !== 'done');
  const spans = done.filter(t => t.done_at && t.created_at).map(t => (new Date(t.done_at) - new Date(t.created_at)) / 3600000);
  const avg = spans.length ? spans.reduce((x, y) => x + y, 0) / spans.length : null;
  const onTime = done.filter(t => t.due_at && t.done_at && new Date(t.done_at) <= new Date(t.due_at + 'T23:59:59')).length;
  const withDue = done.filter(t => t.due_at).length;
  const feed = (S.feed || []).filter(f => f.who && f.who.id === a.id);
  const last = feed.length ? feed[0].at : (mine.length ? mine.map(t => t.updated_at).sort().pop() : null);
  const pct = mine.length ? Math.round((done.length / mine.length) * 100) : 0;
  return { total: mine.length, done: done.length, live: live.length, avg, onTime, withDue, pct, last, acts: feed.length };
}
function renderAgentDash(host) {
  if (!S.agents.length) { host.innerHTML = ''; return; }
  host.innerHTML = S.agents.map(a => {
    const s = agentStats(a);
    const rate = s.withDue ? Math.round((s.onTime / s.withDue) * 100) : null;
    return '<div class="acard"><div class="acard-h"><span class="avatar agent">' + esc(initials(a.display_name)) + '</span>' +
      '<div style="flex:1;min-width:0"><b>' + esc(a.display_name) + '</b><i>' + (s.last ? 'آخر حركة ' + when(s.last) : 'لسه مفيش نشاط') + '</i></div>' +
      '<span class="acard-pct">' + s.pct + '%</span></div>' +
      '<div class="abar"><i style="width:' + s.pct + '%"></i></div>' +
      '<div class="acard-kpis">' +
        '<span><b>' + s.total + '</b>مكلّف</span>' +
        '<span><b>' + s.done + '</b>خلص</span>' +
        '<span><b>' + s.live + '</b>شغال</span>' +
        '<span><b>' + (s.avg == null ? '—' : (s.avg < 1 ? Math.round(s.avg * 60) + 'د' : s.avg.toFixed(1) + 'س')) + '</b>متوسط الإنجاز</span>' +
        '<span><b>' + (rate == null ? '—' : rate + '%') + '</b>في الموعد</span>' +
      '</div></div>';
  }).join('');
}

function renderAgents(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<div class="spread" style="margin-bottom:14px"><div><h2 style="font-size:17px">وكلاء الذكاء الاصطناعي</h2><div class="muted">الوكيل بيتعمل من جوه المشروع، بياخد مفتاح مرة واحدة، ومش بيتسجل زي البشر.</div></div><button class="btn primary" data-go="agent">+ وكيل</button></div>';
  if (S.agents.length) {
    const dh = el('div', 'adash');
    dh.innerHTML = '<div class="adash-h"><h3>أداء الوكلاء</h3><span class="muted">من التاسكات والنشاط الفعلي، مش تقديرات</span></div><div class="agrid" id="agrid"></div>';
    wrap.append(dh);
    renderAgentDash(dh.querySelector('#agrid'));
  }
  const list = el('div', 'list');
  if (!S.agents.length) list.innerHTML = '<div class="empty"><h3>مفيش وكلاء</h3><p>ضيف وكيل واديله مفتاحه — هيعرف يقرا التاسكات ويرد لوحده.</p></div>';
  S.agents.forEach(a => {
    const row = el('div', 'item-card');
    row.innerHTML = '<div class="row"><span class="avatar agent lg">' + esc(initials(a.display_name)) + '</span>' +
      '<div style="flex:1"><b>' + esc(a.display_name) + '</b><div class="muted" style="font-size:12px"><span class="handle">@' + esc(a.handle) + '</span></div>' +
      '<div class="akey" data-key-of="' + a.id + '"><span class="akey-pre muted">بيتحمّل…</span></div></div>' +
      '<span class="badge warn">وكيل</span>' +
      '<button class="btn ghost sm run-btn" data-runlog="' + a.id + '" title="سجل التشغيل اللايف">سجل التشغيل</button>' +
      '<button class="btn ghost sm" data-rotate="' + a.id + '" title="جدّد المفتاح">تجديد</button>' +
      '<button class="btn ghost sm danger" data-revoke="' + a.id + '" title="ألغِ المفتاح">إلغاء</button>' +
      '<button class="btn ghost sm danger" data-del-agent="' + a.id + '" title="احذف الوكيل">حذف</button></div>';
    list.append(row);
  });
  list.querySelectorAll('[data-rotate]').forEach(b => b.onclick = async () => {
    if (!confirm('تجديد المفتاح؟ المفتاح القديم هيبطّل يشتغل فورًا.')) return;
    b.disabled = true;
    try { const d = await adminApi({ action: 'rotate', project_id: S.project.id, agent_id: b.dataset.rotate }); showNewKey(d.key, ['read', 'comment', 'status']); }
    catch (e) { toast(failMsg(e)); }
    b.disabled = false;
    paintAgentKeys();
  });
  list.querySelectorAll('[data-revoke]').forEach(b => b.onclick = async () => {
    if (!confirm('إلغاء المفتاح؟ الوكيل هيقف لحد ما تعمله تجديد.')) return;
    b.disabled = true;
    try { await adminApi({ action: 'revoke', project_id: S.project.id, agent_id: b.dataset.revoke }); toast('المفتاح اتلغى'); }
    catch (e) { toast(failMsg(e)); }
    b.disabled = false;
    paintAgentKeys();
  });
  paintAgentKeys();
  list.querySelectorAll('[data-runlog]').forEach(b => b.onclick = () => {
    const a = S.agents.find(x => x.id === b.dataset.runlog);
    if (a && typeof openRunLog === 'function') openRunLog(a);
  });
  list.querySelectorAll('[data-del-agent]').forEach(b => b.onclick = () => deleteAgent(b));
  wrap.append(list);
  const c = el('div', 'card'); c.style.marginTop = '16px';
  c.innerHTML = '<h3>اربط وكيلك</h3><p class="muted" style="margin:6px 0 10px">أي وكيل بيشتغل بمفتاح واحد ونداء HTTP واحد. مفيش SDK ومفيش تسجيل.</p>' +
    '<pre>curl -H "Authorization: Bearer dgo_live_…" \\\n  ' + CFG.url + '/functions/v1/agent-api/inbox?format=md</pre>' +
    '<p class="muted" style="margin-top:10px">بيرجّع التاسكات المعلّقة كماركداون، والوكيل يرد بـ<code>POST /tasks/&lt;id&gt;/comment</code> ويأكّد بـ<code>POST /ack</code>.</p>';
  wrap.append(c);
  v.append(wrap);
}

/* ---------- settings: the keys that make mentions work ---------- */
function keysCard() {
  const k = KEYS.get();
  const c = el('div', 'card'); c.style.marginTop = '14px';
  const row = (label, key, hint, placeholder) => '<div class="key-row"><div class="key-h"><b>' + label + '</b>' +
    (KEYS.has(key) ? '<span class="key-on">متظبط ✓</span>' : '<span class="key-off">مش متظبط</span>') + '</div>' +
    '<div class="muted" style="font-size:12px;margin-bottom:7px">' + hint + '</div>' +
    '<div class="key-in-row"><input class="key-in" data-key="' + key + '" type="password" dir="ltr" placeholder="' + placeholder + '" value="' + esc(k[key] || '') + '">' +
    '<button class="btn sm" data-keysave="' + key + '">حفظ</button></div></div>';
  c.innerHTML = '<div style="font-weight:600;margin-bottom:4px">المفاتيح</div>' +
    '<div class="muted" style="font-size:12.5px;margin-bottom:12px">المفاتيح دي بتتخزن في المتصفح ده بس — مش في الكود المنشور، عشان أي حد يفتح الموقع مايشوفهاش.</div>' +
    row('مفتاح الموديل (OpenRouter)', 'model', 'بيرد على المنشن في المهام. من غير مفتاح مفيش رد.', 'sk-or-v1-…') +
    row('مفتاح الإرسال (EmailJS · Public Key)', 'send', 'بيبعت إيميل المنشن. من غير مفتاح الرسالة بتتحفظ في صندوق الصادر.', 'public key');
  c.innerHTML += row('EmailJS · Service ID', 'service', 'اسم الخدمة اللي بتبعت منها (Gmail أو SMTP).', 'service_…') +
    row('EmailJS · Template ID', 'template', 'القالب اللي فيه from_name و project و task و comment و action_url.', 'template_…');
  c.querySelectorAll('[data-keysave]').forEach(b => b.onclick = () => {
    const key = b.dataset.keysave;
    const inp = c.querySelector('[data-key="' + key + '"]');
    KEYS.set(key, (inp.value || '').trim());
    toast(KEYS.has(key) ? 'المفتاح اتحفظ' : 'المفتاح اتشال');
    render();
  });
  return c;
}

function outboxCard() {
  const rows = OUTBOX.all();
  const c = el('div', 'card'); c.style.marginTop = '14px';
  c.innerHTML = '<div class="spread" style="margin-bottom:6px"><div><b style="font-size:14px">صندوق الصادر</b>' +
    '<div class="muted" style="font-size:12.5px">إيميلات المنشن زي ما هتتبعت بالظبط — بتتسجل هنا لحد ما مفتاح الإرسال يتحط.</div></div>' +
    (rows.length ? '<button class="btn ghost sm" id="obClear">فضّي</button>' : '') + '</div>' +
    (rows.length ? '<div class="ob-list">' + rows.slice(0, 12).map(r =>
      '<details class="ob-row"><summary><span class="ob-to">' + esc(r.name || r.to || '؟') + '</span>' +
      '<span class="ob-sub">' + esc(r.subject || '') + '</span>' +
      '<span class="ob-at">' + (r.sent ? 'اتبعت · ' : '') + relAgo(r.at) + '</span></summary>' +
      '<div class="ob-body"><div class="muted" style="font-size:11.5px;margin-bottom:6px;direction:ltr">to: ' + esc(r.to || '—') + '</div>' +
      '<div class="ob-prev">' + mentionEmailHtml(r) + '</div></div></details>'
    ).join('') + '</div>' : '<div class="empty"><p>لسه مفيش إيميلات. اعمل منشن لحد في مهمة.</p></div>');
  const cl = c.querySelector('#obClear'); if (cl) cl.onclick = () => { OUTBOX.clear(); render(); };
  return c;
}

function renderSettings(v) {
  const wrap = el('div', 'pad');
  wrap.innerHTML = '<h2 style="font-size:17px;margin-bottom:14px">' + T('set_title') + '</h2>' +
    '<div class="card" style="margin-bottom:12px"><div style="font-weight:600;margin-bottom:4px">' + T('lang_title') + '</div>' +
    '<div class="muted" style="font-size:12.5px;margin-bottom:10px">' + T('lang_note') + '</div>' +
    '<div class="row" style="gap:8px"><button class="btn sm ' + (LANG === 'ar' ? 'primary' : 'ghost') + '" data-lang="ar">' + T('lang_ar') + '</button>' +
    '<button class="btn sm ' + (LANG === 'en' ? 'primary' : 'ghost') + '" data-lang="en">' + T('lang_en') + '</button></div></div>';
  wrap.append(keysCard());
  wrap.append(outboxCard());
  const c = el('div', 'card');
  c.style.marginTop = '14px';
  c.innerHTML = '<div class="row"><span class="avatar lg">' + esc(initials(S.me && S.me.display_name)) + '</span>' +
    '<div style="flex:1"><div style="font-weight:600">' + esc(S.me && S.me.display_name) + '</div><div class="muted" style="font-size:12.5px">' + esc(S.me && S.me.email) + '</div></div>' +
    '<span class="badge info">' + (S.me && S.me.kind === 'agent' ? T('set_agent') : T('set_human')) + '</span></div>' +
    '<div class="actions" style="justify-content:flex-start"><button class="btn" id="logoutBtn">' + T('set_logout') + '</button></div>';
  wrap.append(c);
  if (S.project) {
    const sh = el('div', 'card'); sh.style.marginTop = '14px';
    const link = S.project.share_token ? (location.origin + location.pathname + '#/view/' + S.project.share_token) : '';
    sh.innerHTML = '<div class="spread" style="margin-bottom:8px"><div><b style="font-size:14px">' + T('share_title') + '</b><div class="muted" style="font-size:12.5px">' + T('share_note') + '</div></div></div>' +
      (link ? '<pre>' + esc(link) + '</pre><div class="actions" style="justify-content:flex-start"><button class="btn sm" id="shareCopy">' + T('share_copy') + '</button><button class="btn ghost sm" id="shareNew">' + T('share_new') + '</button><button class="btn ghost sm danger" id="shareOff">' + T('share_off') + '</button></div>'
        : '<div class="actions" style="justify-content:flex-start"><button class="btn primary sm" id="shareOn">' + T('share_on') + '</button></div>');
    wrap.append(sh);
    // a board is worth copying: same shape, same items, same tasks, a fresh project
    const dup = el('div', 'card'); dup.style.marginTop = '14px';
    dup.innerHTML = '<div class="spread" style="margin-bottom:8px"><div><b style="font-size:14px">نسخ البورد</b>' +
      '<div class="muted" style="font-size:12.5px">نسخة جديدة من المشروع: البنود والحقول والمهام. من غير المسؤولين والتعليقات.</div></div>' +
      '<button class="btn sm" id="dupBtn">انسخ</button></div>';
    wrap.append(dup);
    const strip = (row) => {
      const out = {};
      Object.keys(row).forEach(k => { if (!['id', 'created_at', 'updated_at', 'project_id'].includes(k)) out[k] = row[k]; });
      return out;
    };
    const dupBtn = dup.querySelector('#dupBtn');
    dupBtn.onclick = async () => {
      const b = dupBtn; b.disabled = true; const was = b.textContent; b.textContent = 'بينسخ…';
      try {
        const name = (S.project.name || 'مشروع') + ' (نسخة)';
        const slug = ((S.project.slug || 'board') + '-copy-' + Date.now().toString(36)).slice(0, 40);
        const proj = await api('/rest/v1/rpc/create_project', { method: 'POST', body: JSON.stringify({ p_name: name, p_slug: slug, p_brief: S.project.brief || null }) });
        if (S.project.fields) await api('/rest/v1/projects?id=eq.' + proj.id, { method: 'PATCH', body: JSON.stringify({ fields: S.project.fields }) });
        const items = await api('/rest/v1/items?select=*&project_id=eq.' + S.project.id);
        if (items.length) {
          const rows = items.map(i => Object.assign(strip(i), { project_id: proj.id, key: (proj.slug || slug) + '-' + i.num }));
          await api('/rest/v1/items', { method: 'POST', body: JSON.stringify(rows) });
        }
        const tasks = await api('/rest/v1/tasks?select=*&project_id=eq.' + S.project.id);
        if (tasks.length) {
          const rows = tasks.map(t => { const r = strip(t); delete r.assignee_id; delete r.parent_id; return Object.assign(r, { project_id: proj.id, created_by: S.me ? S.me.id : null }); });
          await api('/rest/v1/tasks', { method: 'POST', body: JSON.stringify(rows) });
        }
        toast('اتنسخ البورد: ' + items.length + ' بند و' + tasks.length + ' مهمة');
        await loadProjects();
        location.hash = '#/p/' + (proj.slug || slug);
      } catch (e) { toast('النسخ فشل: ' + e.message); b.disabled = false; b.textContent = was; }
    };
    const setTok = async (t) => {
      await apiWrite('/rest/v1/projects?id=eq.' + S.project.id, { method: 'PATCH', body: JSON.stringify({ share_token: t }) });
      S.project.share_token = t; render();
    };
    const on = $('#shareOn'); if (on) on.onclick = () => setTok(crypto.randomUUID().replace(/-/g, '').slice(0, 24));
    const cp = $('#shareCopy'); if (cp) cp.onclick = () => { navigator.clipboard.writeText(link); toast('اتنسخ'); };
    const nw = $('#shareNew'); if (nw) nw.onclick = () => setTok(crypto.randomUUID().replace(/-/g, '').slice(0, 24));
    const off = $('#shareOff'); if (off) off.onclick = () => setTok(null);
  }
  wrap.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => setLang(b.dataset.lang));
  v.append(wrap);
  { const f = el('div', 'muted'); f.style.cssText = 'font-size:11.5px;padding:2px 4px 18px'; f.innerHTML = '<span data-appver>Kasto v' + APP_V + '</span>'; v.append(f); }

  $('#logoutBtn').onclick = () => { stopRealtime(); saveSession(null); location.hash = ''; showAuth(); };
}

/* ---------- auth art: two cursors working the canvas ---------- */
/* ---------- sign-in art: two cursors that live on the screen ----------
   Always visible, never a loop: each move picks its own target, duration, easing
   curve and arc, a two-layer tremor rides on top, and the pauses are human-sized.
   They bicker in small notes, the agent gives way to the human, and after a long
   silent stretch they turn to the visitor. Nothing ever covers the form. */
function initAuthArt() {
  const stage = document.getElementById('artStage');
  const human = document.getElementById('curHuman');
  const agent = document.getElementById('curAgent');
  const auth = document.getElementById('auth');
  const noteM = document.getElementById('authNoteM');
  if (!stage || !human || !agent || !auth) return;
  if (stage.dataset.wired) { if (window.__artStart) window.__artStart(); return; }
  stage.dataset.wired = '1';

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isEN = () => (typeof LANG !== 'undefined' && LANG === 'en');

  // a fresh seed every visit: no two sessions share the same rhythm
  let seed = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1;
  const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
  const rr = (a, b) => a + rnd() * (b - a);
  const chance = p => rnd() < p;
  const pick = a => a[Math.floor(rnd() * a.length) % a.length];

  const F0 = 52.5, F1 = 62, PAD = 10;
  const setW = f => auth.style.setProperty('--art-w', f.toFixed(3) + '%');
  const getW = () => parseFloat(auth.style.getPropertyValue('--art-w')) || F0;

  const E = {
    inOutCubic: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outQuart: t => 1 - Math.pow(1 - t, 4),
    inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
    outBack: t => { const c1 = 1.14, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  };
  const EASES = [E.inOutCubic, E.outQuart, E.inOutSine, E.outBack];

  // the strip of the dark panel the cursors are allowed to live in
  const geo = () => {
    const W = auth.clientWidth, H = auth.clientHeight;
    const content = Math.max(0, W - PAD * 2);
    const panelW = content * getW() / 100;
    const bx = W - PAD - panelW;
    const x1 = bx + 14, x2 = bx + Math.min(310, Math.max(200, panelW * .36));
    return { W, H, bx, panelW, x1, x2, y1: 74, y2: Math.max(120, H - 100) };
  };
  const clampX = (v, g) => Math.max(g.x1, Math.min(g.x2, v));
  const clampY = (v, g) => Math.max(g.y1, Math.min(g.y2, v));
  const narrow = () => window.innerWidth <= 900;

  const mkCur = el => ({ el, x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, t0: 0, dur: 1, bow: 0, ease: E.inOutCubic,
    moving: false, next: 0, onDone: null, scale: 1, busy: false,
    ph: [rr(0, 6.28), rr(0, 6.28), rr(0, 6.28)], amp: rr(.3, .8) });
  const HC = mkCur(human), AC = mkCur(agent);
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // pauses: short reads most of the time, a long one now and then
  const dwell = () => (chance(.14) ? rr(3200, 9000) : rr(260, 2400));

  function startMove(c, x, y, dur, done, wide) {
    const g = geo();
    c.fx = c.x; c.fy = c.y;
    const cx = v => wide ? Math.max(g.bx + 8, Math.min(g.bx + g.panelW - 8, v)) : clampX(v, g);
    const cy = v => wide ? Math.max(36, Math.min(g.H - 40, v)) : clampY(v, g);
    let tx = cx(x), ty = cy(y);
    if (!wide) for (let i = 0; i < 3 && inside(tx, ty, 26); i++) { tx = clampX(tx + rr(-70, 70), g); ty = clampY(ty + rr(-60, 60), g); }
    c.tx = tx; c.ty = ty;
    c.t0 = performance.now();
    c.dur = dur || (chance(.18) ? rr(1500, 2900) : rr(380, 1350));
    c.bow = rr(-26, 26);
    c.ease = pick(EASES);
    c.moving = true;
    c.onDone = done || null;
  }
  const moveTo = (c, x, y, dur, wide) => new Promise(res => startMove(c, x, y, dur, res, wide));

  // a note is never allowed to sit on a cursor, so the cursors keep out of their boxes
  const noteBoxes = () => [...notes].filter(n => n.el.isConnected && n.el.style.left)
    .map(n => ({ x: parseFloat(n.el.style.left), y: parseFloat(n.el.style.top), w: n.el.offsetWidth, h: n.el.offsetHeight }));
  const inside = (x, y, pad) => noteBoxes().some(o => x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad);

  function wanderTarget(g, c) {
    for (let i = 0; i < 6; i++) {
      let t;
      if (chance(.2)) { const o = c === HC ? AC : HC; t = { x: o.x + rr(-110, 110), y: o.y + rr(-80, 80) }; }
      else if (chance(.25)) t = { x: rr(g.x1, g.x1 + 90), y: rr(g.y1, g.y2) };
      else t = { x: rr(g.x1, g.x2), y: rr(g.y1, g.y2) };
      if (!inside(t.x, t.y, 30)) return t;
    }
    return { x: rr(g.x1, g.x2), y: rr(g.y1, g.y2) };
  }

  function paint(c, now) {
    const j = Math.sin(now / 1000 * 2.1 + c.ph[0]) * c.amp + Math.sin(now / 1000 * 5.7 + c.ph[1]) * c.amp * .45;
    const b = Math.sin(now / 1000 * .37 + c.ph[2]) * .9;
    c.el.style.transform = 'translate3d(' + (c.x + j + b).toFixed(1) + 'px,' + (c.y + j * .7 + b * .6).toFixed(1) + 'px,0) scale(' + c.scale + ')';
  }

  function step(c, now) {
    if (c.moving) {
      const t = Math.min(1, (now - c.t0) / c.dur);
      const e = c.ease(t);
      const dx = c.tx - c.fx, dy = c.ty - c.fy;
      const len = Math.hypot(dx, dy) || 1;
      const arc = Math.sin(Math.PI * e) * c.bow;
      c.x = c.fx + dx * e + (-dy / len) * arc;
      c.y = c.fy + dy * e + (dx / len) * arc;
      if (t >= 1) { c.moving = false; c.next = now + dwell(); const f = c.onDone; c.onDone = null; if (f) f(); }
    } else if (!c.busy && now >= c.next) {
      const g = geo();
      const t = wanderTarget(g, c);
      startMove(c, t.x, t.y);
    }
    paint(c, now);
  }

  /* ---------- the notes they write each other ---------- */
  const notes = new Set();
  function clearNotes() {
    notes.forEach(n => { if (n._type) clearInterval(n._type); if (n.el.parentNode) n.el.remove(); });
    notes.clear();
  }
  function say(who, text, c, hold) {
    if (!text) return null;
    const g = geo();
    const o = c === HC ? AC : HC;
    const el = document.createElement('div');
    el.className = 'art-note ' + (who === 'agent' ? 'n-agent' : 'n-human');
    el.innerHTML = '<span class="who">' + (who === 'agent' ? 'Kasto AI' : (isEN() ? 'Dengo' : 'دِنجو')) + '</span><span class="tx"></span>';
    stage.append(el);
    const w = el.offsetWidth, h = el.offsetHeight;
    const CW = 26, CH = 50;                       // the cursor's arrow plus its tag
    const xMin = g.bx + 10, xMax = g.bx + g.panelW - w - 12;
    const roomBelow = g.H - 12 - (c.y + CH + 8), roomAbove = c.y - 10 - h;
    let x = c.x + 14, y = roomBelow >= h || roomBelow >= roomAbove ? c.y + CH + 8 : c.y - h - 10;
    if (x > xMax) x = c.x - w - 14;
    x = Math.max(xMin, Math.min(x, xMax));
    y = Math.max(10, Math.min(y, g.H - h - 12));
    // and never on the other cursor either
    const hits = (a, b) => !(a + w < o.x || a > o.x + CW || b + h < o.y || b > o.y + CH);
    if (hits(x, y)) {
      const below = y + h + 12;
      y = below + h < g.H - 12 ? below : Math.max(10, y - h - 12);
    }
    el.style.left = Math.round(x) + 'px';
    el.style.top = Math.round(y) + 'px';
    const tx = el.querySelector('.tx');
    const rec = { el, _type: null };
    notes.add(rec);
    requestAnimationFrame(() => el.classList.add('on'));
    let i = 0;
    const ms = rr(26, 52);
    rec._type = setInterval(() => {
      i++;
      tx.textContent = text.slice(0, i);
      if (i >= text.length) {
        clearInterval(rec._type); rec._type = null;
        setTimeout(() => {
          el.classList.remove('on');
          setTimeout(() => { if (el.parentNode) el.remove(); notes.delete(rec); }, 340);
        }, hold || rr(2400, 4400));
      }
    }, ms);
    return el;
  }

  const P = (ar, en) => [ar, en];
  const LINES = {
    // the human asks, the agent answers
    h2a: [P('اللينك جاهز؟', 'Is the link ready?'),
          P('افتحلي الكانفس', 'Open the canvas for me'),
          P('بلاش توسّع البانل', "Don't widen the panel"),
          P('سيب الفورم زي ما هو', 'Leave the form as it is'),
          P('استنى، بكتب الباسورد', 'One sec, typing my password'),
          P('ابعتهولي على الإيميل', 'Send it to my email')],
    a2h: [P('تمام، عملتها', 'Done, on it'),
          P('من عينيّ', 'Right away'),
          P('أهو جاهز', "It's ready"),
          P('زي ما تحب', 'As you like'),
          P('استلمت', 'Got it'),
          P('ثانية واحدة', 'One second')],
    // the agent starts the conversation
    aInit: [P('الكانفس مستنيك', 'The canvas is waiting for you'),
            P('غرفة المراجعة جاهزة', 'The review room is ready'),
            P('البنود والتاسكات في مكان واحد', 'Items and tasks, one place'),
            P('جرّب الكانفس بعد التسجيل', 'Try the canvas after signup')],
    // the human answers late, or not at all
    hLazy: [P('ماشي، بعد شوية', 'Fine, in a bit'),
            P('سيبني أكتب الأول', 'Let me finish typing first'),
            P('أيوه أيوه', 'Yeah, yeah'),
            P('هشوفه حالاً', "I'll look now")],
    // and when the visitor goes quiet, they talk to the visitor
    visit: [P('لو محتاج مساعدة، أنا هنا', "Need a hand? I'm right here"),
            P('التسجيل دقيقة واحدة', 'Signup takes a minute'),
            P('غرفة مراجعة لفريقك كله', 'A review room for your whole team'),
            P('ابعتلي وأنا أجهّزلك دعوة', "Ask me and I'll set up your invite")]
  };
  const pickPair = list => { const p = pick(list); return isEN() ? p[1] : p[0]; };

  /* ---------- scenes ---------- */
  let running = false, dirTimer = null, raf = null, idleTimer = null;
  let lastTouch = Date.now(), nudges = 0, nextNudgeAt = 0;
  const alive = () => running && !auth.hidden && !document.hidden && !reduce.matches;

  function nudgeClick(c) { c.scale = .9; setTimeout(() => { c.scale = 1; }, 120); }

  async function humanSpeaks() {
    const g = geo();
    HC.busy = true; AC.busy = true;
    await moveTo(HC, g.x1 + rr(10, 140), rr(g.y1 + 30, g.y2 - 30), rr(500, 1100));
    if (!alive()) { HC.busy = AC.busy = false; return; }
    nudgeClick(HC);
    say('human', pickPair(LINES.h2a), HC);
    // the agent answers fast: the human is the one in charge here
    await wait(rr(320, 1000));
    if (!alive()) { HC.busy = AC.busy = false; return; }
    await moveTo(AC, HC.x + rr(40, 120), HC.y + rr(40, 100), rr(360, 700));
    nudgeClick(AC);
    say('agent', pickPair(LINES.a2h), AC, rr(1800, 3200));
    HC.busy = AC.busy = false;
  }

  async function agentSpeaks() {
    const g = geo();
    AC.busy = true;
    await moveTo(AC, rr(g.x1 + 30, g.x2), rr(g.y1, g.y2), rr(500, 1200));
    if (!alive()) { AC.busy = false; return; }
    nudgeClick(AC);
    say('agent', pickPair(LINES.aInit), AC);
    const reply = chance(.35);
    await wait(rr(4200, 11000));
    if (reply && alive()) {
      HC.busy = true;
      await moveTo(HC, AC.x + rr(-30, 90), AC.y + rr(-70, 60), rr(600, 1400));
      nudgeClick(HC);
      say('human', pickPair(LINES.hLazy), HC);
      HC.busy = false;
    }
    AC.busy = false;
  }

  async function driftScene() {
    const g = geo();
    HC.busy = AC.busy = true;
    const px = rr(g.x1 + 40, g.x2 - 40), py = rr(g.y1 + 40, g.y2 - 40);
    await Promise.all([
      moveTo(HC, px + rr(-50, 50), py + rr(-40, 40), rr(700, 1600)),
      moveTo(AC, px + rr(-50, 50), py + rr(-40, 40), rr(700, 1600))
    ]);
    await wait(rr(500, 1800));
    HC.busy = AC.busy = false;
  }

  /* ---------- grabbing the real things on the panel ---------- */
  const touched = new Set();
  const dragTargets = () => [...document.querySelectorAll('.auth-art h1, .auth-art p, .auth-art .art-list li, .auth-art .brand-row')]
    .filter(el => { const b = el.getBoundingClientRect(); return b.width > 40 && b.height > 12; });
  let lastDragEl = null;

  function resetTouched() {
    touched.forEach(el => { el.style.transform = ''; el.style.transition = ''; el.style.willChange = ''; });
    touched.clear();
  }

  // the element and the cursor move together, so it reads as a real drag
  function dragEl(el, c, gx, gy, dx, dy, sc, dur) {
    return new Promise(res => {
      touched.add(el);
      el.style.willChange = 'transform';
      const t0 = performance.now();
      const tick = () => {
        const t = Math.min(1, (performance.now() - t0) / dur);
        const e = E.inOutCubic(t);
        el.style.transform = 'translate(' + (dx * e).toFixed(1) + 'px,' + (dy * e).toFixed(1) + 'px) scale(' + (1 + (sc - 1) * e).toFixed(3) + ')';
        c.x = gx + dx * e; c.y = gy + dy * e;
        if (t < 1 && alive()) requestAnimationFrame(tick); else res();
      };
      requestAnimationFrame(tick);
    });
  }

  async function elementDragScene() {
    const list = dragTargets().filter(el => el !== lastDragEl && !el.matches(':hover'));
    if (!list.length) return;
    const el = pick(list);
    lastDragEl = el;
    const ar = auth.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const g = geo();
    // grab it where a hand would: near its right edge for RTL copy, its middle otherwise
    const grabX = (el.classList.contains('brand-row') ? r.left + r.width * .35 : r.right - Math.min(70, r.width * .28)) - ar.left;
    const grabY = r.top - ar.top + r.height * rr(.3, .7);
    const dx = rr(-34, 34), dy = rr(-26, 26), sc = rr(.92, 1.07);
    HC.busy = true; AC.busy = true;
    await moveTo(HC, grabX, grabY, rr(700, 1300), true);
    if (!alive()) { HC.busy = AC.busy = false; return; }
    HC.scale = .9; await wait(rr(120, 260));
    await dragEl(el, HC, grabX, grabY, dx, dy, sc, rr(800, 1800));
    HC.scale = 1;
    await wait(rr(500, 1500));
    if (!alive()) { resetTouched(); HC.busy = AC.busy = false; return; }
    // and put it back exactly where it was, at a different speed than the drag
    const back = performance.now(), dur = rr(600, 1600);
    await new Promise(res => {
      const tick = () => {
        const t = Math.min(1, (performance.now() - back) / dur);
        const e = E.outQuart(t);
        el.style.transform = 'translate(' + (dx * (1 - e)).toFixed(1) + 'px,' + (dy * (1 - e)).toFixed(1) + 'px) scale(' + (1 + (sc - 1) * (1 - e)).toFixed(3) + ')';
        HC.x = grabX + dx * (1 - e); HC.y = grabY + dy * (1 - e);
        if (t < 1 && alive()) requestAnimationFrame(tick); else res();
      };
      requestAnimationFrame(tick);
    });
    el.style.transform = '';
    el.style.willChange = '';
    touched.delete(el);
    await wait(rr(200, 700));
    HC.busy = AC.busy = false;
  }

  function dragWidth(c, toF, dur) {
    return new Promise(res => {
      const from = getW(), t0 = performance.now();
      const tick = () => {
        const t = Math.min(1, (performance.now() - t0) / dur);
        setW(from + (toF - from) * E.inOutCubic(t));
        const g = geo();
        c.x = g.bx + (c === HC ? 4 : -4);
        c.y = clampY(c.y, g);
        if (t < 1 && alive()) requestAnimationFrame(tick); else res();
      };
      requestAnimationFrame(tick);
    });
  }

  async function resizeScene() {
    clearNotes();
    HC.busy = AC.busy = true;
    let g = geo();
    const wide = getW() < F0 + 1;
    await moveTo(HC, g.bx + 4, g.H * rr(.42, .6), rr(800, 1400));
    if (!alive()) { HC.busy = AC.busy = false; return; }
    HC.scale = .9; await wait(rr(200, 420));
    await dragWidth(HC, wide ? rr(F1 - 2, F1 + 2) : F0, rr(1400, 2300));
    HC.scale = 1;
    await wait(rr(900, 2400));
    g = geo();
    await moveTo(AC, g.bx - 4, g.H * rr(.45, .62), rr(700, 1300));
    AC.scale = .9; await wait(rr(180, 380));
    await dragWidth(AC, F0, rr(1200, 2000));
    AC.scale = 1;
    await wait(rr(400, 1000));
    HC.busy = AC.busy = false;
  }

  async function visitorNudge() {
    if (narrow()) {
      if (!noteM) return;
      const s = noteM.querySelector('span');
      if (s) s.textContent = pickPair(LINES.visit);
      noteM.classList.add('on');
      setTimeout(() => noteM.classList.remove('on'), rr(4000, 5400));
      return;
    }
    const g = geo();
    HC.busy = true;
    await moveTo(HC, g.bx + rr(10, 70), g.H * rr(.55, .8), rr(700, 1300));
    if (!alive()) { HC.busy = false; return; }
    nudgeClick(HC);
    say('human', pickPair(LINES.visit), HC, rr(3600, 5200));
    await wait(rr(1400, 2800));
    if (!alive()) { HC.busy = false; return; }
    AC.busy = true;
    await moveTo(AC, HC.x + rr(30, 90), HC.y - rr(30, 90), rr(500, 1000));
    say('agent', pickPair(LINES.a2h), AC, rr(2600, 3800));
    HC.busy = AC.busy = false;
  }

  function nextAct() {
    dirTimer = null;
    if (!alive()) return;
    const r = rnd();
    const p = r < .52 ? elementDragScene() : r < .7 ? humanSpeaks() : r < .82 ? agentSpeaks() : r < .94 ? driftScene() : resizeScene();
    Promise.resolve(p).catch(() => { }).then(() => {
      if (!alive()) return;
      dirTimer = setTimeout(nextAct, rr(1200, 3400));
    });
  }

  function checkIdle() {
    if (!alive()) return;
    const idle = Date.now() - lastTouch;
    if (idle < 26000 || nudges >= 4 || Date.now() < nextNudgeAt) return;
    nextNudgeAt = Date.now() + rr(20000, 38000);
    nudges++;
    visitorNudge();
  }

  function touch() {
    lastTouch = Date.now(); nudges = 0; nextNudgeAt = 0;
    if (noteM) noteM.classList.remove('on');
  }
  ['pointerdown', 'keydown', 'input', 'focusin'].forEach(ev => auth.addEventListener(ev, touch, true));

  function loop(now) {
    if (!alive()) { raf = null; return; }
    step(HC, now); step(AC, now);
    raf = requestAnimationFrame(loop);
  }

  function boot() {
    if (auth.hidden) return;
    if (reduce.matches) {
      running = false; clearNotes();
      setW(F0);
      human.style.opacity = '0'; agent.style.opacity = '0';
      return;
    }
    const g = geo();
    HC.x = g.bx + 120; HC.y = g.H * .4; HC.next = performance.now() + rr(500, 1500);
    AC.x = g.bx + 210; AC.y = g.H * .62; AC.next = performance.now() + rr(900, 2200);
    human.style.opacity = '1'; agent.style.opacity = '1';
    paint(HC, performance.now()); paint(AC, performance.now());
    running = true;
    lastTouch = Date.now();
    if (!raf) raf = requestAnimationFrame(loop);
    clearTimeout(dirTimer);
    dirTimer = setTimeout(nextAct, rr(2200, 4200));
    if (!idleTimer) idleTimer = setInterval(checkIdle, 4000);
  }
  window.__artStart = boot;
  boot();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetTouched();
    else if (running && !raf && alive()) raf = requestAnimationFrame(loop);
  });
  // the screen is still hidden when this runs at boot, so start (or stop) with it
  try {
    new MutationObserver(() => {
      if (!auth.hidden) boot();
      else { running = false; clearNotes(); resetTouched(); }
    }).observe(auth, { attributes: true, attributeFilter: ['hidden'] });
  } catch { }
  if (reduce.addEventListener) reduce.addEventListener('change', () => { if (reduce.matches) { running = false; clearNotes(); human.style.opacity = '0'; agent.style.opacity = '0'; setW(F0); } else boot(); });
}

/* ---------- items slide-over ---------- */
const ITEMS = { q: '', status: '', sev: '', area: '', kind: '', deliver: false, tag: null, sort: 'manual', sel: null, view: (window.innerWidth > 900 ? 'table' : 'list') };
function itemsKey() { return 'kasto.items.' + (S.project ? S.project.id : 'none'); }
function loadItemsFilters() {
  try {
    const raw = localStorage.getItem(itemsKey()); if (!raw) return;
    const o = JSON.parse(raw);
    ITEMS.q = o.q || ''; ITEMS.status = o.status || ''; ITEMS.sev = o.sev || ''; ITEMS.area = o.area || '';
    ITEMS.kind = o.kind || ''; ITEMS.deliver = !!o.deliver; ITEMS.tag = o.tag || null;
    ITEMS.sort = o.sort || 'manual'; ITEMS.view = o.view || ITEMS.view;
  } catch { }
}
function saveItemsFilters() {
  try {
    const o = { q: ITEMS.q, status: ITEMS.status, sev: ITEMS.sev, area: ITEMS.area, kind: ITEMS.kind, deliver: ITEMS.deliver, tag: ITEMS.tag, sort: ITEMS.sort, view: ITEMS.view };
    localStorage.setItem(itemsKey(), JSON.stringify(o));
  } catch { }
}

function openItems(sel) {
  const s = $('#slide'), h = $('#slideH'), b = $('#slideB');
  s.classList.add('open');
  h.innerHTML = '<div style="flex:1"><b style="font-size:15px">البنود</b> <span class="muted">' + S.items.length + ' بند</span></div>' +
    '<button class="btn ghost sm" id="slideClose">اقفل</button>';
  $('#slideClose').onclick = closeSlide;
  paintItemsList();
  if (sel) paintItem(sel);
}

function closeSlide() { $('#slide').classList.remove('open'); ITEMS.sel = null; setMyAct(null); }

function activeFilters() {
  let n = 0;
  ['status', 'sev', 'area', 'kind', 'tag'].forEach(k => { if (ITEMS[k]) n++; });
  if (ITEMS.deliver) n++;
  return n;
}

function paintItemsList(root) {
  ITEMS.root = root || null;
  const b = $(root || '#slideB');
  if (!b) return;
  const KINDS = ['بج', 'ملاحظة', 'اقتراح', 'سيكيورتي'];
  const rows = S.items.filter(i => {
    if (ITEMS.status && i.status !== ITEMS.status) return false;
    if (ITEMS.sev && i.sev !== ITEMS.sev) return false;
    if (ITEMS.area && i.area !== ITEMS.area) return false;
    if (ITEMS.kind && i.kind !== ITEMS.kind) return false;
    if (ITEMS.deliver && !i.deliver) return false;
    if (ITEMS.tag && !((i.tags || []).includes(ITEMS.tag))) return false;
    const q = ITEMS.q.trim().toLowerCase();
    if (!q) return true;
    const hay = [i.title, i.screen, i.key, i.num, i.body, i.detail, i.desc, (i.tags || []).join(' ')].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
  const sevRank = { 'عالي': 0, 'متوسط': 1, 'منخفض': 2 };
  const stRank = { 'جديد': 0, 'إعادة اختبار': 1, 'لسه فيها مشكلة': 1, 'متعذّر بسبب الصلاحيات': 2, 'اتحلت': 3 };
  rows.sort((a, c) => {
    if (ITEMS.sort === 'manual') return (a.position ?? 9999) - (c.position ?? 9999) || String(a.num).localeCompare(String(c.num), 'ar', { numeric: true });
    if (ITEMS.sort === 'sev') return (sevRank[a.sev] ?? 9) - (sevRank[c.sev] ?? 9) || String(a.num).localeCompare(String(c.num), 'ar', { numeric: true });
    if (ITEMS.sort === 'status') return (stRank[a.status] ?? 9) - (stRank[c.status] ?? 9) || String(a.num).localeCompare(String(c.num), 'ar', { numeric: true });
    return String(a.num).localeCompare(String(c.num), 'ar', { numeric: true });
  });
  const total = S.items.length;
  const fixed = S.items.filter(i => i.status === 'اتحلت').length;
  const open = total - fixed;
  const hot = S.items.filter(i => i.sev === 'عالي' && i.status !== 'اتحلت').length;
  const pct = total ? Math.round((fixed / total) * 100) : 0;
  const chip = (key, val, label) => '<button class="fchip' + (ITEMS[key] === val ? ' on' : '') + '" data-f="' + key + '" data-v="' + esc(val) + '">' + esc(label) + '</button>';

  b.innerHTML =
    '<div class="statsbar"><div class="sb-row">' +
      '<span class="sb-k">' + (LANG === 'en' ? 'Total' : 'الإجمالي') + '</span><b>' + total + '</b><span class="sb-k">' + (LANG === 'en' ? 'Open' : 'مفتوح') + '</span><b>' + open + '</b>' +
      '<span class="sb-k">' + (LANG === 'en' ? 'Fixed' : 'اتحل') + '</span><b class="ok">' + fixed + '</b><span class="sb-k">' + (LANG === 'en' ? 'High severity' : 'خطورة عالية') + '</span><b class="bad">' + hot + '</b>' +
    '</div><div class="sb-prog"><i style="width:' + pct + '%"></i></div><div class="sb-pct">' + pct + '% ' + (LANG === 'en' ? 'done' : 'خلص') + '</div></div>' +
    '<div class="fbar"><input id="iq" placeholder="' + (LANG === 'en' ? 'Search items…' : 'دوّر في البنود…') + '" value="' + esc(ITEMS.q) + '">' +
      '<button class="ifbtn' + (activeFilters() ? ' on' : '') + '" id="ifBtn" type="button">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>' +
        (LANG === 'en' ? 'Filter' : 'فلتر') + (activeFilters() ? '<i class="ifcount">' + activeFilters() + '</i>' : '') + '</button>' +
      (root ? '<div class="sortseg vseg">' + [['table', LANG === 'en' ? 'Table' : 'جدول'], ['list', LANG === 'en' ? 'Cards' : 'كروت']].map(([k, l]) =>
        '<button class="seg' + (ITEMS.view === k ? ' on' : '') + '" data-iv="' + k + '">' + l + '</button>').join('') + '</div>' : '') + '</div>' +
    '<div class="isheet" id="iSheet"><div class="isheet-h"><b>' + (LANG === 'en' ? 'Filters' : 'الفلاتر') + '</b>' +
      '<button class="isheet-x" id="iSheetX" type="button" aria-label="اقفل">×</button></div>' +
      '<div class="filters"><select id="ist"><option value="">' + (LANG === 'en' ? 'All statuses' : 'كل الحالات') + '</option>' + STSS.map(x => '<option value="' + x + '"' + (ITEMS.status === x ? ' selected' : '') + '>' + enumLabel(x) + '</option>').join('') + '</select>' +
      '<select id="isv"><option value="">' + (LANG === 'en' ? 'All severities' : 'كل الخطورة') + '</option>' + ['عالي', 'متوسط', 'منخفض'].map(x => '<option value="' + x + '"' + (ITEMS.sev === x ? ' selected' : '') + '>' + enumLabel(x) + '</option>').join('') + '</select></div>' +
    '<div class="chips">' + chip('area', '', LANG === 'en' ? 'All areas' : 'كل الأماكن') + chip('area', 'site', LANG === 'en' ? 'Site' : 'الموقع') + chip('area', 'dash', LANG === 'en' ? 'Dashboard' : 'الداشبورد') +
      chip('kind', '', LANG === 'en' ? 'All kinds' : 'كل الأنواع') + KINDS.map(k => chip('kind', k, enumLabel(k))).join('') +
      '<button class="fchip' + (ITEMS.deliver ? ' on' : '') + '" data-f="deliver" data-v="1">' + (LANG === 'en' ? 'To deliver' : 'للتسليم') + '</button>' +
      [...new Set(S.items.flatMap(x => x.tags || []))].slice(0, 8).map(t => chip('tag', t, '#' + t)).join('') +
      '<button class="fchip clear" data-clear="1">' + (LANG === 'en' ? 'Clear filters' : 'مسح الفلاتر') + '</button></div>' +
    '<div class="sortseg" id="sortSeg">' + [['manual', LANG === 'en' ? 'Manual' : 'يدوي'], ['num', LANG === 'en' ? 'Order' : 'الترتيب'], ['sev', LANG === 'en' ? 'Severity' : 'الخطورة'], ['status', LANG === 'en' ? 'Status' : 'الحالة']].map(([k, l]) =>
      '<button class="seg' + (ITEMS.sort === k ? ' on' : '') + '" data-sort="' + k + '">' + l + '</button>').join('') + '</div></div>' +
    '<div class="muted" style="font-size:12px;margin-bottom:8px">' + rows.length + (LANG === 'en' ? ' items shown' : ' بند معروض') + '</div><div id="itemList"></div>';

  const list = b.querySelector('#itemList');
  if (root && ITEMS.view === 'table') { paintItemsTable(list, rows); }
  else { list.textContent = ''; rows.slice(0, 200).forEach(i => {
    const btn = el('button', 'ritem' + (ITEMS.sel === i.id ? ' on' : ''));
    btn.innerHTML = '<span class="ritem-num">' + esc(i.num || '—') + '</span><span><b>' + esc(i.title) + '</b>' +
      '<span class="ritem-meta"><span class="dot ' + sevClass(i.sev) + '"></span>' + esc(enumLabel(i.sev) || '—') + ' · ' + esc(enumLabel(i.kind)) + ' · ' + esc(enumLabel(i.status)) + dueChip(i) +
      ((i.tags || []).length ? (i.tags || []).slice(0, 2).map(t => '<span class="tag">#' + esc(t) + '</span>').join('') : '') + '</span></span>';
    btn.dataset.drag = i.id;
    btn.onclick = () => paintItem(i.id);
    list.append(btn);
  }); }
  if (ITEMS.sort === 'manual' && !(root && ITEMS.view === 'table')) {
    wireReorder(list, (from, to) => reorderList(S.items, from, to, '/rest/v1/items?id=eq.').then(ok => { if (ok) { toast('الترتيب اتحفظ'); paintItemsList(root); } }));
  }
  saveItemsFilters();
  const iq = b.querySelector('#iq');
  if (iq) iq.oninput = e => {
    ITEMS.q = e.target.value;
    const keep = ITEMS.sel;
    paintItemsList(root);
    if (keep && !root) paintItem(keep);
    const again = (root ? $(root) : b).querySelector('#iq');
    if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
  };
  const ist = b.querySelector('#ist');
  if (ist) ist.onchange = e => { ITEMS.status = e.target.value; paintItemsList(root); };
  const isv = b.querySelector('#isv');
  if (isv) isv.onchange = e => { ITEMS.sev = e.target.value; paintItemsList(root); };
  b.querySelectorAll('[data-f]').forEach(btn => btn.onclick = () => {
    const k = btn.dataset.f, v = btn.dataset.v;
    if (k === 'deliver') ITEMS.deliver = !ITEMS.deliver; else ITEMS[k] = (ITEMS[k] === v ? '' : v);
    paintItemsList(root);
  });
  const sheet = b.querySelector('#iSheet');
  const openSheet = (on) => {
    if (!sheet) return;
    sheet.classList.toggle('open', on);
    let bd = document.querySelector('.isheet-bd');
    if (on) {
      if (!bd) { bd = el('div', 'isheet-bd'); document.body.append(bd); bd.onclick = () => openSheet(false); }
    } else if (bd) { bd.remove(); }
  };
  const ifBtn = b.querySelector('#ifBtn');
  if (ifBtn) ifBtn.onclick = () => openSheet(!sheet.classList.contains('open'));
  const ifX = b.querySelector('#iSheetX');
  if (ifX) ifX.onclick = () => openSheet(false);
  b.querySelectorAll('[data-sort]').forEach(btn => btn.onclick = () => { ITEMS.sort = btn.dataset.sort; paintItemsList(root); });
  b.querySelectorAll('[data-iv]').forEach(btn => btn.onclick = () => { ITEMS.view = btn.dataset.iv; paintItemsList(root); });
  const cl = b.querySelector('[data-clear]');
  if (cl) cl.onclick = () => {
    ITEMS.q = ''; ITEMS.status = ''; ITEMS.sev = ''; ITEMS.area = ''; ITEMS.kind = ''; ITEMS.deliver = false; ITEMS.tag = null; ITEMS.sort = 'manual';
    paintItemsList(root);
  };
}

function daysLeft(due) {
  if (!due) return null;
  const d = new Date(due + 'T00:00:00'), now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((d - now) / 86400000);
}
function dueChip(i) {
  if (!i.due_at) return '';
  if (i.status === 'اتحلت') return '';
  const d = daysLeft(i.due_at);
  const late = d < 0;
  const txt = d < 0 ? 'متأخر ' + Math.abs(d) + ' يوم' : d === 0 ? 'النهاردة' : 'باقي ' + d + ' يوم';
  return '<span class="due ' + (late ? 'late' : d <= 2 ? 'soon' : '') + '">⏱ ' + txt + '</span>';
}

function sevClass(sev) { return sev === 'عالي' ? 'bad' : sev === 'متوسط' ? 'warn' : sev === 'منخفض' ? 'ok' : ''; }

/* ---------- attachments ---------- */
const FILES = { cache: {}, signed: {} };
async function loadFiles(itemId) {
  try {
    FILES.cache[itemId] = await api('/rest/v1/item_files?select=*&item_id=eq.' + itemId + '&order=created_at') || [];
  } catch { FILES.cache[itemId] = FILES.cache[itemId] || []; }
  return FILES.cache[itemId];
}
async function signedUrl(f) {
  if (FILES.signed[f.path] && FILES.signed[f.path].exp > Date.now() + 60000) return FILES.signed[f.path].url;
  const r = await api('/storage/v1/object/sign/item-files/' + f.path, { method: 'POST', body: JSON.stringify({ expiresIn: 3600 }) });
  const url = CFG.url + '/storage/v1' + (r.signedURL || r.signedUrl || '');
  FILES.signed[f.path] = { url, exp: Date.now() + 3300000 };
  return url;
}
const isImg = (m) => /^image\//.test(m || '');
const isPdf = (m) => /pdf/.test(m || '');
const kb = (n) => !n ? '' : n > 1048576 ? (n / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(n / 1024)) + ' ك.ب';
function fileChip(f) {
  const ic = isImg(f.mime) ? '🖼' : isPdf(f.mime) ? '📄' : '📎';
  return '<button class="file-chip" data-file="' + f.id + '"><span class="fc-ic">' + ic + '</span><span class="fc-tx"><b>' + esc(f.name) + '</b><i>' + kb(f.size) + '</i></span></button>';
}
async function paintFiles(itemId, host) {
  const rows = await loadFiles(itemId);
  if (!host || !host.isConnected) return;
  if (!rows.length) { host.innerHTML = '<div class="muted" style="font-size:13px">مفيش مرفقات على البند ده.</div>'; return; }
  host.innerHTML = '<div class="files-grid">' + rows.map(f => isImg(f.mime)
    ? '<button class="file-tile" data-file="' + f.id + '"><img alt="" data-thumb="' + esc(f.path) + '"><span>' + esc(f.name) + '</span></button>'
    : fileChip(f)).join('') + '</div>';
  rows.filter(f => isImg(f.mime)).forEach(async f => {
    try {
      const url = await signedUrl(f);
      const img = host.querySelector('img[data-thumb="' + CSS.escape(f.path) + '"]');
      if (img) img.src = url;
    } catch { }
  });
  host.querySelectorAll('[data-file]').forEach(btn => btn.onclick = () => previewFile(rows.find(x => x.id === btn.dataset.file)));
}
async function previewFile(f) {
  if (!f) return;
  try {
    const url = await signedUrl(f);
    openModal('<div class="preview-h"><b>' + esc(f.name) + '</b><button class="btn ghost sm" id="pvClose">اقفل</button></div>' +
      (isImg(f.mime) ? '<img class="preview-img" src="' + esc(url) + '" alt="">' :
        isPdf(f.mime) ? '<iframe class="preview-pdf" src="' + esc(url) + '"></iframe>' :
          '<div class="preview-none">النوع ده مش بيتعرض هنا. <a href="' + esc(url) + '" target="_blank" rel="noopener">افتحه في تاب جديد</a></div>'));
    $('#pvClose').onclick = closeModal;
  } catch (e) { toast('مش قادر أفتح المرفق: ' + e.message); }
}
async function uploadFiles(item, fileList) {
  const files = [...fileList]; if (!files.length) return;
  if (!S.me) return;
  for (const file of files) {
    try {
      const safe = file.name.replace(/[^\w.\-\u0600-\u06FF]+/g, '_');
      const path = item.project_id + '/' + item.id + '/' + Date.now() + '-' + safe;
      const res = await fetch(CFG.url + '/storage/v1/object/item-files/' + path, {
        method: 'POST',
        headers: { apikey: CFG.anon, authorization: 'Bearer ' + S.session.access_token, 'content-type': file.type || 'application/octet-stream', 'x-upsert': 'false' },
        body: file
      });
      if (!res.ok) throw new Error((await res.text()).slice(0, 120) || ('HTTP ' + res.status));
      await api('/rest/v1/item_files', { method: 'POST', body: JSON.stringify([{ item_id: item.id, project_id: item.project_id, path, name: file.name, mime: file.type || '', size: file.size, uploaded_by: S.me.id }]) });
      logItem(item.id, 'attach', { name: file.name });
    } catch (e) { toast('المرفق مش اترفع: ' + e.message); }
  }
  delete FILES.signed[item.id];
  toast('تم رفع المرفقات');
  paintItem(item.id);
}
async function deleteFile(f) {
  if (!f) return;
  try {
    await api('/storage/v1/object/item-files/' + f.path, { method: 'DELETE' });
    await apiDelete('/rest/v1/item_files?id=eq.' + f.id);
    logItem(f.item_id, 'attach_del', { name: f.name });
    toast('اتشال المرفق');
    paintItem(f.item_id);
  } catch (e) { toast('مش اتشال: ' + e.message); }
}

/* ---------- audit trail ---------- */
const EV_LABEL = {
  note: (p) => 'كتب تعليق',
  status: (p) => 'غيّر الحالة إلى «' + (p.to || '') + '»',
  due: (p) => p.due ? 'حدّد موعد التسليم ' + p.due : 'شال موعد التسليم',
  attach: (p) => 'رفع مرفق: ' + (p.name || ''),
  attach_del: (p) => 'شال مرفق: ' + (p.name || ''),
  resolve: () => 'علّم تعليق كمحلول',
  unresolve: () => 'رجّع تعليق مفتوح',
  created: () => 'أنشأ البند',
  field: (p) => 'حدّث «' + (p.label || p.key || '') + '»: ' + (p.value || '—'),
  title: (p) => 'غيّر العنوان إلى «' + (p.to || '') + '»',
  sev: (p) => 'غيّر الخطورة إلى «' + (p.to || '') + '»',
  tag: (p) => 'حدّث التاجات',
  check: (p) => 'حدّث الشيك ليست'
};
function logItem(itemId, type, payload) {
  if (!itemId || !S.me) return Promise.resolve();
  EV_CACHE.delete(itemId);
  return api('/rest/v1/item_events', { method: 'POST', body: JSON.stringify([{ item_id: itemId, actor_id: S.me.id, type, payload: payload || {} }]) })
    .then(() => { const h = $('#auditHost'); if (h && ITEMS.sel === itemId) paintEvents(itemId, h); })
    .catch(() => { });
}
const EV_CACHE = new Map();
function eventsHTML(rows) {
  if (!rows.length) return '<div class="muted" style="font-size:13px">مفيش حركة على البند لسه.</div>';
  return '<ol class="audit">' + rows.map(e => {
    const a = e.actor || {}, label = (EV_LABEL[e.type] || (() => e.type))(e.payload || {});
    return '<li><span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' +
      '<span class="aud-tx"><b>' + esc(a.display_name || 'النظام') + '</b> ' + esc(label) + '<i>' + when(e.created_at) + '</i></span></li>';
  }).join('') + '</ol>';
}

async function paintEvents(itemId, host) {
  if (!host) return;
  const cached = EV_CACHE.get(itemId);
  if (cached) { host.innerHTML = eventsHTML(cached); }
  else { host.innerHTML = '<div class="sk-row" style="width:70%"></div><div class="sk-row" style="width:50%"></div>'; }
  let rows = null;
  try {
    rows = await api('/rest/v1/item_events?select=id,type,payload,created_at,actor:actor_id(display_name,kind)&item_id=eq.' + itemId + '&order=created_at.desc&limit=25') || [];
  } catch { }
  if (!host.isConnected) return;
  if (!rows) { if (!cached) host.innerHTML = '<div class="muted" style="font-size:13px">مش عارف أحمّل السجل دلوقتي.</div>'; return; }
  EV_CACHE.set(itemId, rows);
  if (!cached || JSON.stringify(rows) !== JSON.stringify(cached)) host.innerHTML = eventsHTML(rows);
}

function paintTags(i) {
  const host = $('#tagHost');
  if (!host) return;
  const tags = i.tags || [];
  host.innerHTML = '<span class="tag-lab">' + (LANG === 'en' ? 'Tags' : 'تاجات') + '</span>' +
    tags.map(t => '<span class="tag">#' + esc(t) + '<button data-tagdel="' + esc(t) + '" aria-label="امسح">×</button></span>').join('') +
    '<form class="tag-add" id="tagForm"><input id="tagInput" placeholder="' + (LANG === 'en' ? 'new tag' : 'تاج جديد') + '" maxlength="24" autocomplete="off"><button type="submit" class="tag-plus" aria-label="ضيف">+</button></form>';
  const save = async (next) => {
    try {
      await apiWrite('/rest/v1/items?id=eq.' + i.id, { method: 'PATCH', body: JSON.stringify({ tags: next }) });
      i.tags = next; paintTags(i);
    } catch (e) { toast('مش اتحفظ: ' + e.message); }
  };
  host.querySelectorAll('[data-tagdel]').forEach(b => b.onclick = () => save(tags.filter(t => t !== b.dataset.tagdel)));
  const f = $('#tagForm');
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const inp = $('#tagInput');
    const v = (inp.value || '').trim().replace(/^#/, '').replace(/\s+/g, '-').toLowerCase();
    if (!v) return;
    inp.value = '';
    if (tags.includes(v)) return;
    save([...tags, v]);
  };
}

async function paintChecks(i) {
  const host = $('#checkHost');
  if (!host) return;
  let rows = [];
  try { rows = await api('/rest/v1/item_checks?select=*&item_id=eq.' + i.id + '&order=position.asc,created_at.asc') || []; } catch { }
  if (!host.isConnected) return;
  const done = rows.filter(r => r.done).length;
  host.innerHTML = '<div class="ck-head"><h4>شيك ليست</h4><span class="muted">' + done + '/' + rows.length + '</span></div>' +
    (rows.length
      ? '<div class="ck-list">' + rows.map(r =>
        '<div class="ck-row"><label><input type="checkbox" data-ck="' + r.id + '"' + (r.done ? ' checked' : '') + '><span class="' + (r.done ? 'on' : '') + '">' + esc(r.label) + '</span></label>' +
        '<button class="ck-del" data-ckdel="' + r.id + '" aria-label="امسح الخطوة">×</button></div>').join('') + '</div>'
      : '<div class="muted ck-empty">مفيش خطوات لسه.</div>') +
    '<form class="ck-add" id="ckForm"><input id="ckInput" placeholder="ضيف خطوة…" maxlength="140" autocomplete="off"><button class="btn ghost sm" type="submit">ضيف</button></form>';
  host.querySelectorAll('[data-ck]').forEach(cb => cb.onchange = async () => {
    const id = cb.dataset.ck, val = cb.checked;
    try {
      await apiWrite('/rest/v1/item_checks?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ done: val }) });
      const r = rows.find(x => x.id === id); if (r) r.done = val;
      paintChecks(i);
    } catch (e) { cb.checked = !val; toast('مش اتحفظ: ' + e.message); }
  });
  host.querySelectorAll('[data-ckdel]').forEach(b => b.onclick = async () => {
    try { await apiDelete('/rest/v1/item_checks?id=eq.' + b.dataset.ckdel); paintChecks(i); }
    catch (e) { toast('مش اتمسح: ' + e.message); }
  });
  const f = $('#ckForm');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const inp = $('#ckInput'); const v = (inp.value || '').trim(); if (!v) return;
    inp.value = '';
    try {
      await api('/rest/v1/item_checks', { method: 'POST', body: JSON.stringify([{ item_id: i.id, project_id: i.project_id, label: v, position: rows.length, created_by: S.me ? S.me.id : null }]) });
      paintChecks(i);
    } catch (err) { toast('مش اتضاف: ' + err.message); inp.value = v; }
  };
}

const SEVS = ['عالي', 'متوسط', 'منخفض'];
/* every status the data actually uses: a status missing from this list makes the select
   fall back to its first option, so the table would show "جديد" over a broken item */
const STSS = ['جديد', 'إعادة اختبار', 'لسه فيها مشكلة', 'اتحلت', 'متعذّر بسبب الصلاحيات'];
function statusSlug(v) {
  if (v === 'اتحلت') return 'done';
  if (v === 'جديد') return 'open';
  if (v === 'إعادة اختبار') return 'review';
  if (v === 'لسه فيها مشكلة') return 'broken';
  if (v === 'متعذّر بسبب الصلاحيات') return 'blocked';
  return 'open';
}
function paintItemsTable(host, rows) {
  const head = '<thead><tr><th>#</th><th>' + (LANG === 'en' ? 'Title' : 'العنوان') + '</th><th>' + (LANG === 'en' ? 'Kind' : 'النوع') + '</th>' +
    '<th>' + (LANG === 'en' ? 'Severity' : 'الخطورة') + '</th><th>' + (LANG === 'en' ? 'Status' : 'الحالة') + '</th>' +
    '<th>' + (LANG === 'en' ? 'Due' : 'التسليم') + '</th><th>' + (LANG === 'en' ? 'Tags' : 'تاجات') + '</th></tr></thead>';
  const body = rows.slice(0, 300).map(i =>
    '<tr data-row="' + i.id + '">' +
      '<td class="c-num">' + esc(i.num || '—') + '</td>' +
      '<td class="c-title"><input class="cell-in" data-edit="title" value="' + esc(i.title) + '"></td>' +
      '<td class="c-kind">' + esc(enumLabel(i.kind)) + '</td>' +
      '<td><select class="cell-sel" data-edit="sev">' + SEVS.map(v => '<option value="' + v + '"' + (i.sev === v ? ' selected' : '') + '>' + enumLabel(v) + '</option>').join('') + '</select></td>' +
      '<td><select class="cell-sel st-p-' + statusSlug(i.status) + '" data-edit="status">' + STSS.map(v => '<option value="' + v + '"' + (i.status === v ? ' selected' : '') + '>' + enumLabel(v) + '</option>').join('') + '</select></td>' +
      '<td><input class="cell-in c-date' + (i.due_at ? '' : ' empty') + '" type="date" data-edit="due_at" value="' + esc(i.due_at || '') + '"></td>' +
      '<td class="c-tags">' + ((i.tags || []).map(t => '<span class="tag">#' + esc(t) + '</span>').join('') || '—') + '</td>' +
    '</tr>').join('');
  host.textContent = '';
  host.innerHTML = '<div class="itable-wrap"><table class="itable">' + head + '<tbody>' + body + '</tbody></table></div>' +
    '<div class="muted" style="font-size:11.5px;margin-top:8px">' + (LANG === 'en' ? 'Edit any cell — changes save on blur' : 'عدّل أي خانة مباشرة — الحفظ عند الخروج من الخانة') + '</div>';
  host.querySelectorAll('tr[data-row]').forEach(tr => {
    const id = tr.dataset.row;
    const it = S.items.find(x => x.id === id); if (!it) return;
    const commit = async (field, val) => {
      if ((it[field] || '') === (val || '')) return;
      const patch = {}; patch[field] = val || null;
      try {
        await apiWrite('/rest/v1/items?id=eq.' + id, { method: 'PATCH', body: JSON.stringify(patch) });
        it[field] = val || null;
        logItem(id, field === 'due_at' ? 'due' : field, field === 'due_at' ? { due: val } : { to: val });
        toast('اتحفظ');
      } catch (e) { toast('مش اتحفظ: ' + e.message); tr.querySelector('[data-edit="' + field + '"]').value = it[field] || ''; }
    };
    tr.querySelectorAll('[data-edit]').forEach(el => {
      const field = el.dataset.edit;
      if (el.tagName === 'SELECT') el.onchange = () => commit(field, el.value);
      else el.onblur = () => commit(field, el.value.trim());
      if (field === 'due_at') { el.onfocus = () => el.classList.remove('empty'); el.onblur = () => { if (!el.value) el.classList.add('empty'); }; }
      if (el.tagName === 'INPUT' && field === 'title') el.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } };
    });
    tr.querySelector('.c-num').onclick = () => paintItem(id);
  });
}

function wireReorder(host, onMove) {
  let dragId = null;
  const nodes = host.querySelectorAll('[data-drag]');
  nodes.forEach(el => {
    el.draggable = true;
    el.addEventListener('dragstart', e => { dragId = el.dataset.drag; el.classList.add('dragging'); try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); } catch { } });
    el.addEventListener('dragend', () => { el.classList.remove('dragging'); host.querySelectorAll('.dragover').forEach(x => x.classList.remove('dragover')); dragId = null; });
    el.addEventListener('dragover', e => { if (!dragId || el.dataset.drag === dragId) return; e.preventDefault(); host.querySelectorAll('.dragover').forEach(x => x.classList.remove('dragover')); el.classList.add('dragover'); });
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('dragover'); const from = dragId, to = el.dataset.drag; dragId = null; if (from && to && from !== to) onMove(from, to); });
  });
}

function reorderList(arr, fromId, toId, patchUrl) {
  const from = arr.findIndex(x => x.id === fromId), to = arr.findIndex(x => x.id === toId);
  if (from < 0 || to < 0) return Promise.resolve(false);
  const [moved] = arr.splice(from, 1);
  arr.splice(to, 0, moved);
  arr.forEach((x, i) => { x.position = i + 1; });
  return Promise.all(arr.map(x => apiWrite(patchUrl + x.id, { method: 'PATCH', body: JSON.stringify({ position: x.position }) })))
    .then(() => true).catch(err => { toast('مش اتحفظ: ' + err.message); return false; });
}

function factsHTML(i) {
  return (i.screen ? '<dt>الشاشة</dt><dd>' + esc(i.screen) + '</dd>' : '') +
    (i.did ? '<dt>اللي عملته</dt><dd>' + esc(i.did) + '</dd>' : '') +
    (i.expect ? '<dt>المتوقع</dt><dd>' + esc(i.expect) + '</dd>' : '') +
    (i.actual ? '<dt>اللي حصل</dt><dd>' + esc(i.actual) + '</dd>' : '') +
    (i.cap ? '<dt>تعليق الصورة</dt><dd>' + esc(i.cap) + '</dd>' : '');
}

function paintItem(id) {
  ITEMS.sel = id;
  setMyAct({ t: 'reading', v: id });
  const slideEl = $('#slide'), slideHead = $('#slideH');
  if (slideEl) slideEl.classList.add('open');
  if (slideHead) {
    slideHead.innerHTML = '<div style="flex:1"><b style="font-size:15px">' + (LANG === 'en' ? 'Item details' : 'تفاصيل البند') + '</b></div><button class="btn ghost sm" id="slideClose">' + (LANG === 'en' ? 'Close' : 'اقفل') + '</button>';
    const sc = slideHead.querySelector('#slideClose'); if (sc) sc.onclick = closeSlide;
  }
  const i = S.items.find(x => x.id === id); if (!i) return;
  const b = $('#slideB');
  const notes = S.notes.filter(n => n.item_id === id);
  const ev = Array.isArray(i.ev) ? i.ev : [];
  b.innerHTML = '<div class="spread"><div><div class="muted" style="font-size:12px">' + (LANG === 'en' ? 'Item ' : 'بند ') + esc(i.num || '') + ' · ' + esc(i.key) + '</div><h3 style="font-size:16px;margin-top:2px">' + esc(i.title) + '</h3></div><button class="btn ghost sm" id="backList">→ القايمة</button></div>' +
    '<div class="row" style="gap:6px;flex-wrap:wrap;margin:10px 0 14px"><span class="badge ' + sevClass(i.sev) + '">' + esc(enumLabel(i.sev) || '—') + '</span><span class="badge">' + esc(enumLabel(i.kind)) + '</span><span class="badge">' + esc(i.area === 'site' ? (LANG === 'en' ? 'Site' : 'الموقع') : (LANG === 'en' ? 'Dashboard' : 'الداشبورد')) + '</span><span class="badge info">' + esc(enumLabel(i.status)) + '</span></div>' +
    '<div class="tag-box" id="tagHost"></div>' +
    '<div id="cfHost"></div>' +
    '<div class="due-row"><span class="due-lab">موعد التسليم</span><input type="date" id="dueInput" value="' + esc(i.due_at || '') + '">' + dueChip(i) + (i.due_at ? '<button class="btn ghost sm" id="dueClear">امسح</button>' : '') + '</div>' +
    '<div id="checkHost"></div>' +
    '<div class="retest-row"><button class="btn sm ok" data-set="اتحلت">' + (LANG === 'en' ? 'Resolved' : 'اتحلت') + '</button><button class="btn sm bad" data-set="لسه فيها مشكلة">' + (LANG === 'en' ? 'Still broken' : 'لسه فيها مشكلة') + '</button><button class="btn sm ghost" data-set="إعادة اختبار">' + (LANG === 'en' ? 'Retest' : 'إعادة اختبار') + '</button></div>' +
    (factsHTML(i) ? '<h4 class="sec-h">' + (LANG === 'en' ? 'Report details' : 'بيانات البلاغ') + '</h4><dl class="facts">' + factsHTML(i) + '</dl>' : '') +
    /* a screenshot that 404s is hidden, not shown as a broken frame: the link is only
       as good as the file behind it, and a dead frame reads as the item's fault */
    (i.img ? '<a class="shot" href="' + esc(i.img) + '" target="_blank" rel="noopener"><img src="' + esc(i.img) + '" alt="" loading="lazy" onerror="this.closest(\'.shot\').hidden=true"></a>' : '') +
    '<h4 style="font-size:13.5px;margin:16px 0 8px">' + (LANG === 'en' ? 'Activity log' : 'السجل') + '</h4><div id="auditHost"><div class="muted" style="font-size:13px">بيتحمّل…</div></div>' +
    '<div class="files-head"><h4 style="font-size:13.5px;margin:0">' + (LANG === 'en' ? 'Attachments' : 'المرفقات') + '</h4><label class="btn ghost sm" style="cursor:pointer">+ ضيف مرفق<input type="file" id="fileInput" multiple hidden></label></div>' +
    '<div id="filesHost" class="files-host"><div class="muted" style="font-size:13px">بيتحمّل…</div></div>' +
    (ev.length ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:12px">' + ev.map(e => '<a class="badge" href="' + esc(e.h) + '" target="_blank" rel="noopener">' + esc(e.t) + '</a>').join('') + '</div>' : '') +
    '<h4 style="font-size:13.5px;margin:14px 0 8px">' + (LANG === 'en'
      ? 'Comments (' + notes.filter(n => !n.resolved_at).length + ' open · ' + notes.filter(n => n.resolved_at).length + ' resolved)'
      : 'التعليقات (' + notes.filter(n => !n.resolved_at).length + ' مفتوح · ' + notes.filter(n => n.resolved_at).length + ' محلول)') + '</h4>' +
    (notes.length ? notes.map(noteCard).join('') : '<div class="muted" style="font-size:13px">مفيش نوت على البند ده.</div>') +
    '<form class="note-form" id="noteForm"><textarea id="noteText" rows="2" placeholder="' + (LANG === 'en' ? 'Write a note… (Ctrl+Enter saves)' : 'اكتب نوت… (Ctrl+Enter يحفظ)') + '"></textarea><button class="btn primary sm" type="submit" style="justify-self:end">' + (LANG === 'en' ? 'Save' : 'حفظ') + '</button></form>';
  $('#backList').onclick = () => {
    if (ITEMS.root) { closeSlide(); paintItemsList(ITEMS.root); }
    else paintItemsList();
  };
  paintChecks(i);
  paintTags(i);
  paintCustomFields(i, $('#cfHost'));
  paintFiles(i.id, $('#filesHost'));
  paintEvents(i.id, $('#auditHost'));
  const dueIn = $('#dueInput');
  if (dueIn) dueIn.onchange = async () => {
    const v = dueIn.value || null;
    try { await apiWrite('/rest/v1/items?id=eq.' + i.id, { method: 'PATCH', body: JSON.stringify({ due_at: v }) }); i.due_at = v; logItem(i.id, 'due', { due: v }); toast(v ? 'اتحفظ الموعد' : 'اتشال الموعد'); paintItem(i.id); paintItemsList(); }
    catch (e) { toast('مش اتحفظ: ' + e.message); }
  };
  const dueClr = $('#dueClear');
  if (dueClr) dueClr.onclick = async () => {
    try { await apiWrite('/rest/v1/items?id=eq.' + i.id, { method: 'PATCH', body: JSON.stringify({ due_at: null }) }); i.due_at = null; logItem(i.id, 'due', { due: null }); paintItem(i.id); paintItemsList(); }
    catch (e) { toast('مش اتحفظ: ' + e.message); }
  };
  const fi = $('#fileInput'); if (fi) fi.onchange = (e) => uploadFiles(i, e.target.files);
  b.querySelectorAll('[data-set]').forEach(btn => btn.onclick = async () => {
    const st = btn.dataset.set;
    const next = st === 'لسه فيها مشكلة' ? 'جديد' : st;
    btn.disabled = true;
    try {
      await apiWrite('/rest/v1/items?id=eq.' + i.id, { method: 'PATCH', body: JSON.stringify({ status: next }) });
      i.status = next;
      if (st === 'لسه فيها مشكلة') { await apiWrite('/rest/v1/items?id=eq.' + i.id, { method: 'PATCH', body: JSON.stringify({ sev: 'عالي' }) }); i.sev = 'عالي'; }
      logItem(i.id, 'status', { to: next });
      toast('اتحدّثت الحالة: ' + next);
      await refreshProject(); paintItem(i.id); paintItemsList();
    } catch (e) { toast('مش اتحفظ: ' + e.message); btn.disabled = false; }
  });
  const form = $('#noteForm');
  const nta = $('#noteText'); if (nta) attachMentions(nta);
  let noteSaving = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (noteSaving) return;
    const body = nta.value.trim(); if (!body) return;
    noteSaving = true; nta.value = ''; const sub = form.querySelector('button[type=submit]'); if (sub) sub.disabled = true;
    const row = await addNote(i.id, body);
    if (row) await saveMentions(nta, { kind: 'note', id: row.id, href: '#/p/' + (S.project ? S.project.slug : '') + '/canvas?i=' + i.id });
    noteSaving = false;
    paintItem(i.id);
  };
  $('#noteText').onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') form.requestSubmit(); };
  b.querySelectorAll('.reply-form input').forEach(inp => attachMentions(inp));
  b.querySelectorAll('[data-reply]').forEach(btn => btn.onclick = async () => {
    if (btn.disabled) return;
    const nid = btn.getAttribute('data-reply');
    const input = document.getElementById('reply-' + nid);
    const body = (input.value || '').trim(); if (!body) return;
    const picked = (input._picked || []).slice();
    btn.disabled = true; input.value = '';
    await addReply(nid, body);
    await saveMentions(input, { kind: 'reply', id: nid, href: '#/p/' + (S.project ? S.project.slug : '') + '/canvas?i=' + i.id });
    paintItem(i.id);
    // a mentioned agent answers in this reply thread, not somewhere else
  });
}

function noteCard(n) {
  const a = n.author || {};
  const seenR = new Set();
  const replies = (n.replies || []).filter(r => (seenR.has(r.id) ? false : seenR.add(r.id))).map(r => {
    const ra = r.author || {};
    return '<div class="reply"><span class="avatar sm ' + (ra.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(ra.display_name)) + '</span>' +
      '<div><b>' + esc(ra.display_name || '؟') + '</b> <span class="muted">' + when(r.created_at) + '</span><div class="reply-b">' + esc(r.body) + '</div></div></div>';
  }).join('');
  const res = !!n.resolved_at;
  return '<div class="note' + (res ? ' resolved' : '') + '"><div class="note-h"><span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' +
    '<b>' + esc(a.display_name || '؟') + '</b>' +
    (res ? '<span class="pill-res">✓ محلول</span>' : '') +
    '<span class="muted" style="margin-inline-start:auto">' + when(n.created_at) + '</span>' +
    '<button class="res-btn' + (res ? ' on' : '') + '" data-resolve="' + n.id + '" data-on="' + (res ? '1' : '0') + '" title="' + (res ? 'رجّعه مفتوح' : 'علّمه كمحلول') + '">' + (res ? '↺' : '✓') + '</button></div>' +
    '<div class="note-b">' + rich(n.body) + '</div>' +
    (replies ? '<div class="replies">' + replies + '</div>' : '') +
    '<div class="reply-form"><input id="reply-' + n.id + '" placeholder="رد…"><button class="btn sm" data-reply="' + n.id + '">رد</button></div></div>';
}

async function addNote(itemId, body) {
  const rows = await api('/rest/v1/notes', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ project_id: S.project.id, item_id: itemId, body, author_id: S.me.id, page: 'canvas' }]) });
  await api('/rest/v1/item_events', { method: 'POST', body: JSON.stringify([{ item_id: itemId, actor_id: S.me.id, type: 'note', payload: { body } }]) });
  await refreshProject();
  return rows && rows[0];
}
async function addReply(noteId, body) {
  const rows = await api('/rest/v1/note_replies', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ note_id: noteId, author_id: S.me.id, body }]) });
  await refreshProject();
  return rows && rows[0];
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
  busyOnce($('#tSave'), async () => {
    const title = $('#tTitle').value.trim(); if (!title) return toast('اكتب عنوان التاسك');
    const who = $('#tWho').value || null;
    const rows = await api('/rest/v1/tasks', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ project_id: S.project.id, title, body: $('#tBody').value.trim() || null, assignee_id: who, created_by: S.me.id }]) });
    closeModal(); toast('اتعمل التاسك');
    if (rows && rows[0]) logEvent(rows[0].id, 'created', { title: rows[0].title });
    await refreshProject();
    if (who) { const m = S.members.find(x => x.id === who); if (m && m.kind === 'agent') notifyAgent(rows[0].id); }
  });
}

async function notifyAgent(taskId) {
  try {
    const r = await fetch(CFG.url + '/functions/v1/agent-api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.session.access_token }, body: JSON.stringify({ task_id: taskId }) });
    const d = await r.json().catch(() => ({}));
    if (d && d.results) toast('اتبعت تنبيه للوكيل على ' + d.results.length + ' قناة');
  } catch { /* the DB trigger is the safety net */ }
}

/* ---------- invites: email, resend, cancel ---------- */
function inviteLink(token) { return location.origin + location.pathname + '#/join/' + token; }
function inviteMailto(email, link, projectName) {
  const subject = 'دعوة لمراجعة «' + (projectName || 'مشروع') + '» على Kasto';
  const body = 'أهلًا،\n\nعزمتك تراجع معانا «' + (projectName || 'المشروع') + '» على Kasto — مساحة واحدة فيها البنود والتعليقات والملفات.\n\n' +
    'ادخل من اللينك ده (بيشتغل مرة واحدة):\n' + link + '\n\nلو اللينك مبشتغلش، قوللي وأنا أبعتلك واحد جديد.';
  return 'mailto:' + encodeURIComponent(email || '') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}
async function makeInvite({ role, label, email }) {
  const token = crypto.randomUUID().replace(/-/g, '');
  const enc = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = [...new Uint8Array(enc)].map(b => b.toString(16).padStart(2, '0')).join('');
  await api('/rest/v1/invites', { method: 'POST', body: JSON.stringify([{ project_id: S.project.id, kind: 'human', role, token_hash: hash, label: label || null, email: email || null, created_by: S.me.id }]) });
  return inviteLink(token);
}
function inviteState(iv) {
  if (iv.revoked_at) return { k: 'off', t: 'ملغية' };
  if (iv.accepted_at || iv.used_count >= iv.max_uses) return { k: 'used', t: 'اتستخدمت' };
  if (new Date(iv.expires_at) < new Date()) return { k: 'exp', t: 'منتهية' };
  return { k: 'live', t: 'مفتوحة' };
}
async function loadInvites(host) {
  if (!host || !S.project) return;
  let rows = [];
  try { rows = await api('/rest/v1/invites?select=*&project_id=eq.' + S.project.id + '&order=created_at.desc&limit=12') || []; } catch { }
  if (!host.isConnected) return;
  if (!rows.length) { host.innerHTML = '<div class="muted" style="font-size:13px">مفيش دعوات لسه.</div>'; return; }
  host.innerHTML = rows.map(iv => {
    const st = inviteState(iv);
    const who = iv.email || iv.label || 'دعوة بدون اسم';
    return '<div class="inv-row"><span class="inv-who"><b title="' + esc(who) + '">' + esc(who) + '</b><i>' + esc(roleLabel(iv.role)) + ' · ' + when(iv.created_at) + '</i></span>' +
      '<span class="inv-st ' + st.k + '">' + st.t + '</span>' +
      '<span class="inv-act">' +
        (st.k === 'live' ? '<button class="btn ghost sm" data-resend="' + iv.id + '">إعادة إرسال</button><button class="btn ghost sm danger" data-cancel="' + iv.id + '">إلغاء</button>' : '') +
      '</span></div>';
  }).join('');
  host.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
    const iv = rows.find(x => x.id === b.dataset.cancel); if (!iv) return;
    b.disabled = true;
    try {
      await apiWrite('/rest/v1/invites?id=eq.' + iv.id, { method: 'PATCH', body: JSON.stringify({ revoked_at: new Date().toISOString(), expires_at: new Date().toISOString() }) });
      toast('الدعوة اتلغت');
      loadInvites(host);
    } catch (e) { toast('مش اتنفذ: ' + e.message); b.disabled = false; }
  });
  host.querySelectorAll('[data-resend]').forEach(b => b.onclick = async () => {
    const iv = rows.find(x => x.id === b.dataset.resend); if (!iv) return;
    b.disabled = true;
    try {
      const link = await makeInvite({ role: iv.role, label: iv.label, email: iv.email });
      await apiWrite('/rest/v1/invites?id=eq.' + iv.id, { method: 'PATCH', body: JSON.stringify({ revoked_at: new Date().toISOString(), expires_at: new Date().toISOString() }) });
      loadInvites(host);
      if (iv.email) { location.href = inviteMailto(iv.email, link, S.project && S.project.name); toast('فتحتلك رسالة جاهزة على ' + iv.email); }
      else { openModal('<h2>لينك جديد</h2><p class="muted">الدعوة القديمة اتلغت. ابعت اللينك ده:</p><pre>' + esc(link) + '</pre><div class="actions"><button class="btn" id="copy2">نسخ</button><button class="btn ghost" id="done2">تم</button></div>'); $('#copy2').onclick = () => { navigator.clipboard.writeText(link); toast('اتنسخ'); }; $('#done2').onclick = closeModal; }
    } catch (e) { toast('مش اتعمل: ' + e.message); b.disabled = false; }
  });
}

function modalInvite() {
  if (!S.project) return toast('افتح مشروع الأول');
  openModal('<h2>دعوة</h2><div class="form-grid">' +
    '<label>إيميل الشخص (اختياري)<input id="iEmail" type="email" placeholder="name@example.com" dir="ltr"></label>' +
    '<label>الاسم/الوصف (اختياري)<input id="iLabel" placeholder="مثال: شهوده — مراجع"></label>' +
    '<label>الدور<select id="iRole"><option value="reviewer">مراجع</option><option value="admin">أدمن</option><option value="viewer">مشاهد</option></select></label>' +
    '<p class="muted">اللينك بيشتغل مرة واحدة، وصالح ٧ أيام. لو كتبت إيميل، هنجهزلك رسالة جاهزة تبعتها من بريدك.</p>' +
    '</div><div class="actions"><button class="btn primary" id="iSave">اعمل الدعوة</button><button class="btn ghost" id="iCancel">إلغاء</button></div>');
  $('#iCancel').onclick = closeModal;
  $('#iSave').onclick = async () => {
    const email = ($('#iEmail').value || '').trim();
    const label = ($('#iLabel').value || '').trim();
    const role = $('#iRole').value;
    const btn = $('#iSave'); btn.disabled = true;
    try {
      const link = await makeInvite({ role, label, email });
      openModal('<h2>الدعوة جاهزة</h2><p class="muted">' + (email ? 'ابعت الرسالة الجاهزة لـ ' + esc(email) + '، أو انسخ اللينك.' : 'ابعت اللينك ده للي عايز تدعوه:') + '</p><pre>' + esc(link) + '</pre>' +
        '<div class="actions">' + (email ? '<button class="btn primary" id="mail">ابعت بالإيميل</button>' : '') +
        '<button class="btn" id="copy">نسخ اللينك</button><button class="btn ghost" id="done">تم</button></div>');
      if (email) $('#mail').onclick = () => { location.href = inviteMailto(email, link, S.project && S.project.name); toast('فتحتلك رسالة جاهزة على ' + email); };
      $('#copy').onclick = () => { navigator.clipboard.writeText(link); toast('اتنسخ'); };
      $('#done').onclick = () => { closeModal(); const h = $('#invitesHost'); if (h) loadInvites(h); };
    } catch (e) { toast('مش اتعمل: ' + e.message); btn.disabled = false; }
  };
}




/* what the board knows about each agent's key: prefix, last use, whether it still works */
async function paintAgentKeys() {
  const host = document.querySelectorAll('[data-key-of]');
  if (!host.length) return;
  if (!S.project) { host.forEach(h => h.innerHTML = '<span class="akey-pre muted">افتح مشروع الأول</span>'); return; }
  let data;
  try {
    data = await Promise.race([
      adminApi({ action: 'keys', project_id: S.project.id }),
      new Promise((_, rej) => setTimeout(() => { const e = new Error('timeout'); e.offline = true; rej(e); }, 8000))
    ]);
  }
  catch (e) {
    host.forEach(h => {
      h.innerHTML = '<span class="akey-pre muted">' + (e && e.offline ? 'حالة المفاتيح هتظهر لما الخدمة تشتغل' : 'تعذّر تحميل حالة المفاتيح') + '</span>' +
        '<button class="akey-retry" type="button">حاول تاني</button>';
      const b = h.querySelector('.akey-retry');
      if (b) b.onclick = () => { h.innerHTML = '<span class="akey-pre muted">بيتحمّل…</span>'; paintAgentKeys(); };
    });
    return;
  }
  const byAgent = new Map();
  (data.keys || []).forEach(k => { if (!byAgent.has(k.agent_id)) byAgent.set(k.agent_id, k); });
  host.forEach(h => {
    const k = byAgent.get(h.dataset.keyOf);
    if (!k) { h.innerHTML = '<span class="akey-pre muted">مفيش مفتاح</span>'; return; }
    const dead = !!k.revoked_at;
    const used = k.last_used_at ? ('آخر استخدام ' + when(k.last_used_at)) : 'لسه ما اتستخدمش';
    h.innerHTML = '<code class="akey-code">' + esc(k.prefix) + '…</code>' +
      '<span class="akey-state ' + (dead ? 'is-dead' : 'is-live') + '">' + (dead ? 'ملغي' : 'شغال') + '</span>' +
      '<span class="muted">' + esc(used) + '</span>' +
      '<span class="akey-scopes muted">' + esc(scopesLine(k.scopes)) + '</span>';
  });
}

/* removing an agent: used from the members tab and the agents page */
async function deleteAgent(btn) {
  const id = btn.dataset.delAgent;
  const a = (S.agents || []).find(x => x.id === id) || (S.members || []).find(x => x.id === id);
  if (!a || !S.project) return;
  if (!confirm('تحذف الوكيل «' + a.display_name + '»؟ المفتاح بتاعه هيبطّل يشتغل.')) return;
  const projectId = S.project.id;
  const row = (S.members || []).find(x => x.id === id) || { project_id: projectId, profile_id: id, role: 'reviewer' };
  // the card leaves now; if the server refuses it comes back with a reason
  S.agents = (S.agents || []).filter(x => x.id !== id);
  S.members = (S.members || []).filter(x => x.id !== id);
  render();
  try {
    await apiDelete('/rest/v1/project_members?project_id=eq.' + projectId + '&profile_id=eq.' + id);
  } catch (e) {
    S.agents = [...(S.agents || []), a];
    S.members = [...(S.members || []), a];
    render();
    toast(failMsg(e));
    return;
  }
  const back = { project_id: projectId, profile_id: id, role: row.role || 'reviewer' };
  {
    const entry = {
      label: 'حذف ' + (a.display_name || 'وكيل'),
      undo: async () => {
        await api('/rest/v1/project_members', { method: 'POST', body: JSON.stringify([back]) });
        await refreshProject(); render();
      },
      redo: async () => {
        await apiDelete('/rest/v1/project_members?project_id=eq.' + projectId + '&profile_id=eq.' + id);
        await refreshProject(); render();
      }
    };
    toastUndo('اتشال «' + (a.display_name || '') + '»', entry);
  }
  try { await refreshProject(); } catch { }
  render();
}

/* a create button fires once, however fast the click lands */
function busyOnce(btn, fn) {
  if (!btn) return;
  btn.onclick = async () => {
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'بيتعمل…';
    try { await fn(); }
    catch (e) { toast('مش اتعمل: ' + (e && e.message ? e.message : e)); }
    finally { delete btn.dataset.busy; btn.disabled = false; btn.textContent = label; }
  };
}


/* admin-api: create agents and manage their keys (one key per agent, hashed server-side) */
async function adminApi(body) {
  let r;
  try {
    r = await fetch(CFG.url + '/functions/v1/admin-api/', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.session.access_token },
      body: JSON.stringify(body)
    });
  } catch (e) {
    const err = new Error('offline'); err.offline = true; throw err;
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(d.error || ('failed ' + r.status));
    // an older build of the service answers rotate/revoke/keys with the create error
    const stale = body && body.action && /project_id and name required/i.test(String(d.error || ''));
    if (r.status === 404 || r.status >= 500 || stale) err.offline = true;
    throw err;
  }
  return d;
}
const SERVICE_MSG = 'خدمة الوكلاء لسه مش متاحة — هنحاول تاني أول ما تتشغّل';
const failMsg = (e) => (e && e.offline) ? SERVICE_MSG : ('مش اتعمل: ' + (e && e.message ? e.message : e));
const SCOPES_AR = { read: 'Inbox', comment: 'المهام والردود', status: 'تأكيد الاستلام' };
const scopesLine = (list) => 'المفتاح ده بيوصل لـ: ' + (list || ['read', 'comment', 'status']).map(x => SCOPES_AR[x] || x).join(' · ');
function showNewKey(key, scopes) {
  openModal('<h2>المفتاح جاهز</h2><p class="muted">المفتاح بيظهر مرة واحدة بس. لو ضاع، اعمل تجديد من صفحة الوكلاء.</p>' +
    '<pre id="newKey">' + esc(key) + '</pre>' +
    '<p class="muted" style="font-size:12.5px">' + esc(scopesLine(scopes)) + '</p>' +
    '<div class="actions"><button class="btn primary" id="copyKey">انسخ المفتاح</button><button class="btn ghost" id="done">تم</button></div>');
  const cp = $('#copyKey');
  if (cp) cp.onclick = () => { navigator.clipboard.writeText(key).then(() => { cp.textContent = 'اتنسخ'; }).catch(() => { }); };
  $('#done').onclick = closeModal;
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
  busyOnce($('#aSave'), async () => {
    const d = await adminApi({ project_id: S.project.id, name: $('#aName').value.trim(), channel: ch, url: $('#aUrl').value.trim() || null });
    showNewKey(d.key, d.scopes);
    await refreshProject();
  });
}

const TEMPLATES = {
  blank: { label: 'فاضي', brief: '', items: [] },
  product: {
    label: 'مراجعة منتج',
    brief: 'مراجعة شاملة للموقع والداشبورد قبل الإطلاق.',
    items: [
      ['الصفحة الرئيسية — أول انطباع', 'ملاحظة', 'site', 'متوسط'],
      ['التسجيل والدخول', 'بج', 'site', 'عالي'],
      ['صفحة الدفع وإتمام الطلب', 'بج', 'site', 'عالي'],
      ['الداشبورد — الأرقام الأساسية', 'ملاحظة', 'dash', 'متوسط'],
      ['الموبايل ٣٩٠ — التصفح والتنقل', 'بج', 'site', 'عالي'],
      ['سياسات الاستخدام والخصوصية', 'اقتراح', 'site', 'منخفض']
    ]
  },
  design: {
    label: 'مراجعة تصميم',
    brief: 'مراجعة بصرية للهوية والشاشات الأساسية.',
    items: [
      ['الهوية — الألوان والخطوط', 'ملاحظة', 'site', 'عالي'],
      ['شاشة الدخول', 'ملاحظة', 'site', 'متوسط'],
      ['القوائم والتنقل', 'اقتراح', 'site', 'متوسط'],
      ['حالات الفراغ والأخطاء', 'ملاحظة', 'dash', 'متوسط']
    ]
  },
  launch: {
    label: 'تتبّع إطلاق',
    brief: 'كل حاجة لازم تخلص قبل ما ننزل.',
    items: [
      ['مراجعة المحتوى والنسخ', 'ملاحظة', 'site', 'عالي'],
      ['اختبار الدفع على حساب حقيقي', 'بج', 'site', 'عالي'],
      ['النسخ الاحتياطي والمراقبة', 'ملاحظة', 'dash', 'عالي'],
      ['خطة الإعلان الأول', 'اقتراح', 'dash', 'متوسط']
    ]
  }
};

function modalProject() {
  const opts = Object.entries(TEMPLATES).map(([k, t]) => '<option value="' + k + '">' + esc(t.label) + '</option>').join('');
  openModal('<h2>مشروع جديد</h2><div class="form-grid">' +
    '<label>الاسم<input id="pName" placeholder="اسم المشروع"></label>' +
    '<label>وصف قصير<textarea id="pBrief" rows="2"></textarea></label>' +
    '<label>ابدأ من قالب<select id="pTpl">' + opts + '</select></label>' +
    '<p class="muted" id="pTplHint"></p>' +
    '</div><div class="actions"><button class="btn primary" id="pSave">إنشاء</button><button class="btn ghost" id="pCancel">إلغاء</button></div>');
  const hint = () => {
    const t = TEMPLATES[$('#pTpl').value];
    $('#pTplHint').textContent = t.items.length ? 'هيتضاف ' + t.items.length + ' بنود جاهزة تعدّل عليها.' : 'مشروع فاضي — تضيف بنود بنفسك.';
    if (!$('#pBrief').value.trim()) $('#pBrief').value = t.brief || '';
  };
  $('#pTpl').onchange = hint; hint();
  $('#pCancel').onclick = closeModal;
  $('#pSave').onclick = async () => {
    const name = $('#pName').value.trim(); if (!name) return toast('اكتب اسم المشروع');
    const tpl = TEMPLATES[$('#pTpl').value] || TEMPLATES.blank;
    let slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (slug.length < 2) slug = 'p' + Date.now().toString(36);
    const btn = $('#pSave'); btn.disabled = true;
    try {
      const proj = await api('/rest/v1/rpc/create_project', { method: 'POST', body: JSON.stringify({ p_name: name, p_slug: slug, p_brief: $('#pBrief').value.trim() || null }) });
      if (tpl.items.length) {
        const rows = tpl.items.map((it, n) => ({ project_id: proj.id, key: (proj.slug || slug) + '-' + (n + 1), num: String(n + 1), kind: it[1], area: it[2], sev: it[3], status: 'جديد', title: it[0] }));
        try { await api('/rest/v1/items', { method: 'POST', body: JSON.stringify(rows) }); } catch (e) { toast('المشروع اتعمل بس البنود مش اتنزلت'); }
      }
      closeModal(); toast('اتعمل المشروع'); await loadProjects(); location.hash = '#/p/' + (proj.slug || slug);
    } catch (e) { toast('مش اتعمل: ' + e.message); btn.disabled = false; }
  };
}

/* ---------- an agent answers a mention in a note thread ----------
   The task comment path already had this; a reply under a note is the same job with a different
   thread, so it shares the model call and only differs in what it reads and where it writes. */
/* agentReplyNote was removed: a row written as an agent must come from agent-api
   with that agent's verified key. Nothing in the browser writes as an agent any more. */

/* ---------- presence: what people are doing ---------- */
const actLabel = (t) => ({ typing: 'بيكتب…', reading: 'بيقرا', replying: 'بيرد' }[t] || 'موجود');
function setMyAct(a) { if (window.CANVAS && CANVAS.setAct) CANVAS.setAct(a); }

/* ---------- note thread ---------- */
function openNoteThread(noteId) {
  const n = (S.notes || []).find(x => x.id === noteId);
  if (!n) { toast('النوت مش موجود'); return; }
  const old = document.querySelector('.thread-sheet'); if (old) old.remove();
  const a = n.author || {};
  const replies = n.replies || [];
  const sh = el('div', 'thread-sheet');
  sh.innerHTML = '<div class="ts-head"><span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' +
      '<div style="flex:1;min-width:0"><b>' + esc(a.display_name || '؟') + '</b><span class="ts-time">' + when(n.created_at) + '</span></div>' +
      '<button class="btn ghost sm" data-x>اقفل</button></div>' +
    '<div class="ts-note">' + rich(n.body) + '</div>' +
    '<div class="ts-sep">الردود (' + replies.length + ')</div>' +
    '<div class="ts-replies">' + (replies.length ? replies.map(r => {
      const ra = r.author || {};
      return '<div class="ts-reply"><span class="avatar sm ' + (ra.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(ra.display_name)) + '</span>' +
        '<div><b>' + esc(ra.display_name || '؟') + '</b> <span class="muted">' + when(r.created_at) + '</span><div>' + rich(r.body) + '</div></div></div>';
    }).join('') : '<div class="muted" style="font-size:13px">مفيش ردود لسه — ابدأ إنت.</div>') + '</div>' +
    '<form class="ts-form"><input id="tsInput" placeholder="اكتب رد…"><button class="btn primary sm" type="submit">رد</button></form>';
  document.body.append(sh);
  const close = () => sh.remove();
  sh.querySelector('[data-x]').onclick = close;
  sh.addEventListener('click', (e) => { if (e.target === sh) close(); });
  const inp = sh.querySelector('#tsInput');
  attachMentions(inp);
  setMyAct({ t: 'replying', v: n.id });
  inp.addEventListener('input', () => setMyAct({ t: 'replying', v: n.id }));
  const stopAct = () => setMyAct(null);
  sh.querySelector('[data-x]').addEventListener('click', stopAct);
  sh.addEventListener('click', (e) => { if (e.target === sh) stopAct(); });
  sh.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const body = inp.value.trim(); if (!body) return;
    const picked = (inp._picked || []).slice();
    inp.value = '';
    await addReply(n.id, body);
    await saveMentions(inp, { kind: 'reply', id: n.id, href: '#/p/' + (S.project ? S.project.slug : '') + '/canvas?n=' + n.id });
    openNoteThread(n.id);
  };
  setTimeout(() => inp.focus(), 120);
}

/* ---------- keys, model adapter, outbox ----------
   The model key is a visitor's own credential, so it lives in this browser, never in the bundle:
   a key committed to a public static site is a key anyone can read. Settings shows whether each
   key is set and lets it be replaced. */
const KEYS = {
  K: 'kasto-keys',
  get() { try { return JSON.parse(localStorage.getItem(this.K) || '{}') || {}; } catch { return {}; } },
  set(k, v) {
    const a = this.get();
    if (v) a[k] = v; else delete a[k];
    try { localStorage.setItem(this.K, JSON.stringify(a)); } catch { }
    return a;
  },
  has(k) { return !!this.get()[k]; },
};

/* OpenRouter is the model layer. A free model can answer 429 when its pool is busy, so every
   request walks the free list until one answers instead of failing the reply. */
/* the shared key lives in the board's own config table so a visitor never has to paste one;
   the browser copy stays as an override for whoever wants their own key */
const CFG_SRV = { loaded: false, openrouter_key: '', sending: {} };
async function primeConfig() {
  if (CFG_SRV.loaded) return CFG_SRV;
  try {
    const rows = await api('/rest/v1/app_config?select=key,value') || [];
    rows.forEach(r => { CFG_SRV[r.key] = r.value; });
    CFG_SRV.loaded = true;
  } catch { }
  return CFG_SRV;
}
window.primeConfig = primeConfig;

const MODEL = {
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  models: ['nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3.5-lightning:free', 'z-ai/glm-latest:free'],
  key() { return KEYS.get().model || CFG_SRV.openrouter_key || ''; },
  ready() { return !!this.key(); },
  async ask(messages) {
    await primeConfig();
    const key = this.key();
    if (!key) throw new Error('مفيش مفتاح موديل');
    let last = null;
    for (const model of this.models) {
      try {
        const r = await fetch(this.endpoint, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'HTTP-Referer': location.origin, 'X-Title': 'Kasto' },
          body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: 500 }),
        });
        if (r.status === 429 || r.status === 503 || r.status === 502) { last = new Error('الموديل مشغول'); continue; }
        if (!r.ok) { last = new Error('الموديل رجّع ' + r.status); continue; }
        const d = await r.json();
        const text = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
        if (text) return String(text).trim();
        last = new Error('رد فاضي');
      } catch (e) { last = e; }
    }
    throw last || new Error('مفيش رد');
  },
};

/* every mention email the app would send is composed here and kept in the outbox, so the feature
   is complete and inspectable before a sending key exists */
const OUTBOX = {
  K: 'kasto-outbox',
  all() { try { return JSON.parse(localStorage.getItem(this.K) || '[]') || []; } catch { return []; } },
  add(m) {
    const a = this.all();
    a.unshift({ id: 'em-' + Date.now().toString(36), at: new Date().toISOString(), sent: false, ...m });
    try { localStorage.setItem(this.K, JSON.stringify(a.slice(0, 60))); } catch { }
    return a;
  },
  clear() { try { localStorage.removeItem(this.K); } catch { } },
};

/* the sender. EmailJS sends straight from the browser, so no server is involved; with no keys
   configured the message still exists in the outbox, which is what makes the feature inspectable. */
const SEND = {
  endpoint: 'https://api.emailjs.com/api/v1.0/email/send',
  ready() { const k = KEYS.get(); return !!(k.send && k.service && k.template); },
  async email(m) {
    const k = KEYS.get();
    if (!this.ready()) return false;
    const r = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: k.service, template_id: k.template, user_id: k.send,
        template_params: { to_email: m.to, from_name: m.from, project: m.project, task: m.task, comment: m.comment, action_url: m.url },
      }),
    });
    return r.ok;
  },
};

function markOutboxSent(id) {
  const rows = OUTBOX.all().map(r => r.id === id ? { ...r, sent: true } : r);
  try { localStorage.setItem(OUTBOX.K, JSON.stringify(rows)); } catch { }
}

function mentionEmailHtml(m) {
  return '<div dir="rtl" style="font-family:system-ui,Segoe UI,Tahoma,sans-serif;background:#f6f4fb;padding:24px">' +
    '<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:22px 24px">' +
    '<div style="font-weight:700;font-size:15px;color:#1a1630;margin-bottom:2px">Kasto</div>' +
    '<div style="font-size:13px;color:#6b6580;margin-bottom:16px">حد عملّك منشن في ' + esc(m.project) + '</div>' +
    '<div style="font-size:14px;color:#1a1630;line-height:1.8"><b>' + esc(m.from) + '</b> منشنك في مهمة <b>' + esc(m.task) + '</b>:</div>' +
    '<div style="margin:12px 0;padding:12px 14px;background:#f6f4fb;border-right:3px solid #6C5CE7;border-radius:10px;font-size:13.5px;color:#2a2440;line-height:1.8">' + esc(m.comment) + '</div>' +
    '<a href="' + esc(m.url) + '" style="display:inline-block;background:#6C5CE7;color:#fff;text-decoration:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:10px">افتح المهمة</a>' +
    '</div></div>';
}

function queueMentionEmail(task, fromName, comment, targets) {
  const project = (S.project && S.project.name) || 'Kasto';
  const url = location.origin + location.pathname + '#/p/' + ((S.project && S.project.slug) || '') + '/tasks';
  targets.forEach(t => {
    if (!t || (S.me && t.id === S.me.id)) return;
    const msg = { to: t.email || '', name: t.name || t.display_name || '', project, from: fromName, task: task.title, comment, url, subject: fromName + ' منشنك في «' + task.title + '»' };
    const row = OUTBOX.add(msg)[0];
    if (msg.to && SEND.ready()) {
      SEND.email(msg).then(ok => { if (ok) markOutboxSent(row.id); }).catch(() => { });
    }
  });
}

/* ---------- mentions ---------- */
function mentionPeople(includeSelf) {
  const map = new Map();
  (S.members || []).forEach(m => map.set(m.id, { id: m.id, name: m.display_name, handle: m.handle, kind: m.kind }));
  (S.agents || []).forEach(a => { if (!map.has(a.id)) map.set(a.id, { id: a.id, name: a.display_name, handle: a.handle, kind: a.kind }); });
  const all = [...map.values()];
  return includeSelf ? all : all.filter(p => p.id !== (S.me && S.me.id));
}
function handleOf(p) { return String(p && (p.handle || p.name) || '').replace(/\s+/g, ''); }
function rxEsc(t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function rich(text, href) {
  let h = esc(text);
  mentionPeople(true).forEach(p => {
    const hd = handleOf(p); if (!hd) return;
    const re = new RegExp('@' + rxEsc(hd) + '(?![\\w])', 'g');
    h = h.replace(re, '<span class="mention"' + (href ? ' data-href="' + esc(href) + '"' : '') + '>@' + esc(hd) + '</span>');
  });
  return h;
}

function attachMentions(ta) {
  if (!ta || ta._mp) return ta;
  ta._picked = ta._picked || [];
  const box = el('div', 'mention-picker'); box.hidden = true;
  // the list lives on body, so it states its own direction instead of inheriting whatever is around
  box.setAttribute('dir', (typeof LANG !== 'undefined' && LANG === 'en') ? 'ltr' : 'rtl');
  document.body.append(box);
  const st = { items: [], idx: 0, at: -1 };
  // on a phone the list is a bottom sheet, not a floating box: the on-screen keyboard shrinks the
  // visible area, and a popover under the field ends up half under the floating canvas toolbar
  const isSheet = () => window.matchMedia('(max-width: 640px)').matches;
  const keyboard = () => {
    const vv = window.visualViewport;
    if (!vv) return 0;
    return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  };
  const anchor = () => {
    if (isSheet()) {
      box.classList.add('sheet');
      box.style.setProperty('--mp-bottom', keyboard() + 'px');
      box.style.width = ''; box.style.left = ''; box.style.top = '';
      document.body.classList.add('mention-open');
      return;
    }
    box.classList.remove('sheet');
    document.body.classList.remove('mention-open');
    const r = ta.getBoundingClientRect();
    const w = Math.min(300, window.innerWidth - 16);
    let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    // under the field if it fits, above it when the field sits near the bottom of the window or a
    // modal - a list that runs off the edge is the same bug as the phone one
    box.style.width = w + 'px'; box.style.left = left + 'px';
    box.style.maxHeight = Math.max(160, Math.min(340, window.innerHeight - 24)) + 'px';
    const below = r.bottom + 6;
    box.style.top = below + 'px';
    // measure once it is on screen, then move it above the field if it would run off the window
    const h = box.offsetHeight || 0;
    if (h && below + h > window.innerHeight - 8 && r.top - h - 6 > 8) box.style.top = (r.top - h - 6) + 'px';
  };
  const close = () => {
    box.hidden = true; st.at = -1;
    box.classList.remove('sheet');
    document.body.classList.remove('mention-open');
  };
  // the sheet follows the keyboard while it opens and closes
  if (window.visualViewport && !attachMentions._vv) {
    attachMentions._vv = '1';
    const reflow = () => { document.querySelectorAll('.mention-picker.sheet:not([hidden])').forEach(b => {
      b.style.setProperty('--mp-bottom', Math.max(0, Math.round(window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop)) + 'px');
    }); };
    window.visualViewport.addEventListener('resize', reflow);
    window.visualViewport.addEventListener('scroll', reflow);
  }
  const paint = () => {
    if (isSheet()) box.classList.add('sheet'); else box.classList.remove('sheet');
    if (!st.items.length) { box.innerHTML = '<div class="mp-empty">مفيش حد بالاسم ده</div>'; box.hidden = false; anchor(); return; }
    // agents first and in their own section: a board with people and agents should never hide the
    // agent behind the first six names
    let html = box.classList.contains('sheet') ? '<div class="mp-grip" aria-hidden="true"></div><div class="mp-head">منشن حد</div>' : '';
    let lastKind = null;
    st.items.forEach((p, i) => {
      const k = p.kind === 'agent' ? 'agent' : 'human';
      if (k !== lastKind) {
        html += '<div class="mp-sec ' + k + '">' + (k === 'agent' ? (LANG === 'en' ? 'Agents' : 'الوكلاء') : (LANG === 'en' ? 'People' : 'البشر')) + '</div>';
        lastKind = k;
      }
      html += '<button type="button" class="mp-row ' + (i === st.idx ? 'on' : '') + '" data-i="' + i + '">' +
        '<span class="avatar sm ' + (p.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(p.name)) + '</span>' +
        '<span class="mp-name">' + esc(p.name || '') + '</span><span class="mp-h">@' + esc(handleOf(p)) + '</span>' +
        (p.kind === 'agent' ? '<span class="badge warn">AI</span>' : '') + '</button>';
    });
    box.innerHTML = html;
    box.hidden = false; anchor();
  };
  const open = (q, at) => {
    st.at = at; st.idx = 0;
    const ql = String(q || '').trim().toLowerCase();
    // an agent answers to its own name, its handle, and the words people actually type for it
    const alias = (p) => p.kind === 'agent' ? ['ai', 'كاستو', 'kasto', 'وكيل', 'agent', 'bot', 'ذكاء'] : [];
    const hit = (p) => [p.name, handleOf(p), ...alias(p)].join(' ').toLowerCase().includes(ql);
    // throwaway agents from testing should not sit in the same list as the real ones
    const throwaway = /(probe|dup[\s-]?test|test\s?agent|qa\b|تجرب)/i;
    const found = mentionPeople().filter(p => hit(p) && !(p.kind === 'agent' && (throwaway.test(p.name || '') || throwaway.test(handleOf(p)))));
    const agents = found.filter(p => p.kind === 'agent');
    const humans = found.filter(p => p.kind !== 'agent');
    st.items = [...agents, ...humans].slice(0, isSheet() ? 60 : 14);
    paint();
  };
  const choose = (p) => {
    const v = ta.value, caret = ta.selectionStart;
    const ins = '@' + handleOf(p) + ' ';
    ta.value = v.slice(0, st.at) + ins + v.slice(caret);
    const pos = st.at + ins.length;
    close();
    ta.setSelectionRange(pos, pos); ta.focus();
    try { ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { }
    if (!ta._picked.some(x => x.id === p.id)) ta._picked.push(p);
    close();
  };
  ta.addEventListener('input', () => {
    const v = ta.value, caret = ta.selectionStart;
    const m = /@([^\s@]{0,24})$/.exec(v.slice(0, caret));
    if (!m) return close();
    open(m[1], caret - m[1].length - 1);
  });
  ta.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); st.idx = Math.min(st.items.length - 1, st.idx + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); st.idx = Math.max(0, st.idx - 1); paint(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { if (st.items[st.idx]) { e.preventDefault(); e.stopPropagation(); choose(st.items[st.idx]); } }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  box.addEventListener('mousedown', (e) => {
    const b = e.target.closest('.mp-row'); if (!b) return;
    e.preventDefault(); const p = st.items[+b.dataset.i]; if (p) choose(p);
  });
  ta.addEventListener('blur', () => setTimeout(close, 200));
  ta._mp = box;
  return ta;
}

async function saveMentions(ta, ctx) {
  if (!S.project || !S.me) return;
  const picked = (ta && ta._picked) || [];
  const text = (ta && ta.value) || '';
  // a handle typed by hand is a mention too. Anything that reads like @someone is looked up:
  // a hit becomes a real mention (and a delivery for an agent), a miss is said out loud.
  const byHandle = new Map();
  (S.members || []).forEach(m => { if (m && m.handle) byHandle.set(String(m.handle).toLowerCase(), m); });
  (S.agents || []).forEach(a => { if (a && a.handle) byHandle.set(String(a.handle).toLowerCase(), a); });
  const targets = new Map();
  picked.forEach(p => { if (p && p.id) targets.set(p.id, p); });
  const unknown = [];
  const re = /@([A-Za-z0-9][A-Za-z0-9._-]{2,})/g;
  let m;
  while ((m = re.exec(text))) {
    const h = m[1].toLowerCase().replace(/[._-]+$/, '');
    const hit = byHandle.get(h);
    if (hit && hit.id) targets.set(hit.id, hit); else unknown.push('@' + m[1]);
  }
  if (unknown.length) toast('مفيش حد بالاسم ده: ' + Array.from(new Set(unknown)).join('، '));
  if (ta) ta._picked = [];
  if (!targets.size) return;
  const rows = Array.from(targets.values()).map(p => ({ project_id: S.project.id, source_kind: ctx.kind, source_id: ctx.id, target_id: p.id, actor_id: S.me.id, href: ctx.href }));
  try {
    await api('/rest/v1/mentions', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify(rows) });
  } catch (e) {
    toast('المنشن مش اتحفظ: ' + (e && e.message ? e.message : e));
  }
}

/* ---------- realtime (live notifications, no polling) ---------- */
const RT = { client: null, chan: null, state: 'off' };
function startRealtime() {
  if (!S.me || !S.session || !window.supabase) return;
  try {
    if (!RT.client) RT.client = window.supabase.createClient(CFG.url, CFG.anon, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      // the socket must authorize as the signed-in user, not the anon key, or row-level security drops every event
      accessToken: async () => (S.session ? S.session.access_token : null),
      realtime: { params: { eventsPerSecond: 5 } }
    });
    RT.client.realtime.setAuth(S.session.access_token);
    if (RT.chan) { try { RT.client.removeChannel(RT.chan); } catch (e) { } RT.chan = null; }
    RT.chan = RT.client.channel('kasto-notifs-' + S.me.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'profile_id=eq.' + S.me.id }, () => loadNotifs())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: 'profile_id=eq.' + S.me.id }, () => loadNotifs())
      .subscribe((st) => { RT.state = st; paintBell(); });
  } catch (e) { RT.state = 'error'; }
}
function stopRealtime() {
  try { if (RT.client && RT.chan) RT.client.removeChannel(RT.chan); } catch (e) { }
  RT.chan = null; RT.state = 'off';
}

/* ---------- notifications ---------- */
async function loadNotifs() {
  if (!S.me) return;
  const before = unreadCount();
  try {
    S.notifs = await api('/rest/v1/notifications?select=*,actor:actor_id(id,display_name,handle,kind)&profile_id=eq.' + S.me.id + '&order=created_at.desc&limit=30') || [];
  } catch { S.notifs = S.notifs || []; }
  paintBell();
  if (unreadCount() > before) toast('وصلتك إشارة جديدة');
}
function unreadCount() { return (S.notifs || []).filter(n => !n.read_at).length; }

function paintBell() {
  const b = $('#bellBtn'); if (!b) return;
  let dot = b.querySelector('.bell-dot');
  const c = unreadCount();
  if (c > 0) { if (!dot) { dot = el('span', 'bell-dot'); b.append(dot); } dot.textContent = c > 9 ? '9+' : String(c); }
  else if (dot) dot.remove();
  const pop = $('#notifPop');
  if (pop && !pop.hidden) paintNotifPanel();
}

function notifHref(n) {
  if (n.href) return n.href;
  const p = (S.projects || []).find(x => x.id === n.project_id);
  return p ? '#/p/' + p.slug : '#/projects';
}

function paintNotifPanel() {
  const pop = $('#notifPop'); if (!pop) return;
  if (!S.notifs.length) { pop.innerHTML = '<div class="np-h"><span>الإشعارات<span class="np-live ' + (RT.state === 'SUBSCRIBED' ? 'on' : '') + '">لحظي</span></span></div><div class="np-empty">مفيش إشعارات لسه. لما حد يعمل منشن ليك هيظهر هنا.</div>'; return; }
  const onlyUnread = pop.dataset.filter === 'unread';
  const list = onlyUnread ? S.notifs.filter(n => !n.read_at) : S.notifs;
  const byProject = new Map();
  list.forEach(n => {
    const p = (S.projects || []).find(x => x.id === n.project_id);
    const key = p ? p.name : 'برّه المشاريع';
    if (!byProject.has(key)) byProject.set(key, []);
    byProject.get(key).push(n);
  });
  pop.innerHTML = '<div class="np-h"><span>الإشعارات<span class="np-live ' + (RT.state === 'SUBSCRIBED' ? 'on' : '') + '">لحظي</span></span>' +
    '<span class="np-count">' + unreadCount() + ' جديد</span>' +
    '<button class="np-all" id="npAll">علّم الكل مقروء</button></div>' +
    '<div class="np-filter"><button data-npf="all" class="' + (onlyUnread ? '' : 'on') + '">الكل</button><button data-npf="unread" class="' + (onlyUnread ? 'on' : '') + '">غير مقروء</button></div>' +
    (list.length ? [...byProject.entries()].map(([name, rows]) =>
      '<div class="np-group"><div class="np-gt">' + esc(name) + '<span>' + rows.length + '</span></div>' +
      rows.map(n => {
      const a = n.actor || {};
      return '<button class="np-row ' + (n.read_at ? '' : 'unread') + '" data-nid="' + n.id + '" data-href="' + esc(notifHref(n)) + '">' +
        '<span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' +
        '<span class="np-txt"><b>' + esc(a.display_name || 'النظام') + '</b> ' + esc(n.body || 'منشنك') + '<i>' + when(n.created_at) + '</i></span>' +
        (n.read_at ? '' : '<span class="np-dot"></span>') + '</button>';
      }).join('') + '</div>').join('')
      : '<div class="np-empty">مفيش حاجة غير مقروءة.</div>');
  const all = pop.querySelector('#npAll');
  if (all) all.onclick = async (e) => {
    e.stopPropagation();
    const now = new Date().toISOString();
    const unread = (S.notifs || []).filter(n => !n.read_at);
    unread.forEach(n => { n.read_at = now; });
    paintBell(); paintNotifPanel();
    for (const n of unread) {
      api('/rest/v1/notifications?id=eq.' + n.id, { method: 'PATCH', body: JSON.stringify({ read_at: now }) }).catch(() => { });
    }
    toast('اتعلّم ' + unread.length + ' إشعار كمقروء');
  };
  pop.querySelectorAll('[data-npf]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    pop.dataset.filter = b.dataset.npf;
    paintNotifPanel();
  });
  pop.querySelectorAll('[data-nid]').forEach(btn => btn.onclick = async () => {
    const id = btn.dataset.nid, href = btn.dataset.href;
    const n = S.notifs.find(x => x.id === id);
    if (n && !n.read_at) {
      n.read_at = new Date().toISOString(); paintBell();
      api('/rest/v1/notifications?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ read_at: n.read_at }) }).catch(() => { });
    }
    pop.hidden = true;
    if (href) location.hash = href.replace(/^#/, '');
  });
}

function toggleNotifPop(force) {
  const pop = $('#notifPop'); if (!pop) return;
  pop.hidden = force == null ? !pop.hidden : !force;
  if (!pop.hidden) paintNotifPanel();
}

function focusNote(id, tries) {
  const card = document.querySelector('[data-note="' + id + '"]');
  if (!card) { if ((tries || 0) < 12) setTimeout(() => focusNote(id, (tries || 0) + 1), 120); return; }
  card.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  card.classList.add('flash');
  setTimeout(() => card.classList.remove('flash'), 2400);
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
/* ---------- public read-only view ---------- */
async function renderPublicView(token) {
  document.body.classList.add('public-view');
  const app = $('#app'), auth = $('#auth'), boot = $('#boot');
  if (auth) auth.hidden = true;
  if (boot) { boot.hidden = true; boot.style.display = 'none'; }
  app.hidden = false;
  const view = $('#view');
  if (!view) return;
  view.innerHTML = '<div class="pad"><div class="muted">بيتحمّل…</div></div>';
  let data = null;
  try {
    const r = await fetch(CFG.url + '/rest/v1/rpc/public_project', {
      method: 'POST',
      headers: { apikey: CFG.anon, 'content-type': 'application/json' },
      body: JSON.stringify({ p_token: token })
    });
    data = await r.json();
  } catch { data = null; }
  if (!data || !data.project) {
    view.innerHTML = '<div class="pad"><div class="empty"><h3>اللينك مش شغال</h3><p>يمكن صاحبه وقفه أو اللينك غلط.</p></div></div>';
    return;
  }
  const items = data.items || [];
  const done = items.filter(i => i.status === 'اتحلت').length;
  view.innerHTML = '<div class="pad"><div class="pub-head"><div><div class="pub-tag">عرض للقراءة فقط</div><h1>' + esc(data.project.name) + '</h1>' +
    '<div class="muted">' + esc(data.project.brief || '') + '</div></div>' +
    '<div class="pub-stats"><span><b>' + items.length + '</b>بند</span><span><b>' + done + '</b>اتحل</span><span><b>' + (items.length - done) + '</b>مفتوح</span></div></div>' +
    '<div class="pub-list">' + (items.length ? items.map(i =>
      '<div class="pub-row"><span class="pub-num">' + esc(i.num || '—') + '</span><div><b>' + esc(i.title) + '</b>' +
      '<div class="muted" style="font-size:12px">' + esc(i.kind || '') + (i.sev ? ' · ' + esc(i.sev) : '') + (i.status ? ' · ' + esc(i.status) : '') + '</div></div>' +
      '<span class="badge ' + (i.status === 'اتحلت' ? 'ok' : i.sev === 'عالي' ? 'bad' : 'info') + '">' + esc(i.status || '') + '</span></div>').join('')
      : '<div class="empty"><h3>مفيش بنود</h3><p>المشروع فاضي.</p></div>') + '</div>' +
    '<div class="pub-foot">اتعرض من Kasto — <a href="' + location.pathname + '">افتح التطبيق</a></div></div>';
}

async function route() {
  const h = location.hash || '#/';
  const qs = h.split('?')[1] || '';
  const qp = new URLSearchParams(qs);
  const head = h.split('?')[0].replace(/^#\/?/, '').split('/').filter(Boolean);
  if (head[0] === 'join' && head[1]) return joinFlow(head[1]);
  if (head[0] === 'view' && head[1]) return renderPublicView(head[1]);
  if (!S.session) return showAuth();
  const parts = head;
  if (parts[0] === 'p' && parts[1]) {
    const slug = parts[1];
    const tab = ['canvas', 'items', 'tasks', 'activity', 'fields', 'integrations', 'members'].includes(parts[2]) ? parts[2] : 'canvas';
    let p = null;
    for (let i = 0; i < 2 && !p; i++) {
      try { await loadProjects(); } catch (e) { if (i === 1) break; await new Promise(r => setTimeout(r, 700)); continue; }
      p = S.projects.find(x => x.slug === slug);
    }
    if (!p) { S.view = 'projects'; showApp(); render(); toast('المشروع «' + slug + '» مش موجود — اختار مشروع من القايمة'); return; }
    await loadProject(p.id);
    S.view = 'home'; S.tab = tab; showApp(); render();
    if (qp.get('i')) openItems(qp.get('i'));
    else if (qp.get('n')) setTimeout(() => { focusNote(qp.get('n')); openNoteThread(qp.get('n')); }, 200);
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
  const bootParams = new URLSearchParams(location.search);
  const wantRoute = bootParams.get('r');
  const wantTheme = bootParams.get('theme');
  if (wantRoute) { history.replaceState(null, '', location.pathname + '#' + (wantRoute.startsWith('/') ? wantRoute : '/' + wantRoute)); }
  if (fromHash) saveSession(fromHash);
  const wantLang = new URLSearchParams(location.search).get('lang');
  if (wantLang === 'en' || wantLang === 'ar') { LANG = wantLang; try { localStorage.setItem('kasto.lang', LANG); } catch { } }
  applyLang();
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
      await loadNotifs(); startRealtime();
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
  const themeBtn = $('#themeBtn');
  const applyTheme = (t) => {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('kasto.theme', t); } catch { }
    if (themeBtn) themeBtn.setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
  };
  try {
    const savedTheme = wantTheme || localStorage.getItem('kasto.theme');
    if (savedTheme) { document.documentElement.setAttribute('data-theme', savedTheme); if (wantTheme) localStorage.setItem('kasto.theme', wantTheme); }
  } catch { }
  if (themeBtn) themeBtn.onclick = () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(cur);
  };
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-resolve]'); if (!btn) return;
    const id = btn.dataset.resolve, on = btn.dataset.on === '1';
    btn.disabled = true;
    try {
      const patch = on ? { resolved_at: null, resolved_by: null } : { resolved_at: new Date().toISOString(), resolved_by: S.me ? S.me.id : null };
      await apiWrite('/rest/v1/notes?id=eq.' + id, { method: 'PATCH', body: JSON.stringify(patch) });
      const n = S.notes.find(x => x.id === id); if (n) { n.resolved_at = patch.resolved_at; n.resolved_by = patch.resolved_by; logItem(n.item_id, on ? 'unresolve' : 'resolve', {}); }
      toast(on ? 'التعليق رجع مفتوح' : 'التعليق اتعلّم كمحلول');
      if (ITEMS.sel) paintItem(ITEMS.sel);
    } catch (err) { toast('مش اتحفظ: ' + err.message); btn.disabled = false; }
  });
  $('#bellBtn').onclick = () => toggleNotifPop();
  document.addEventListener('click', (e) => {
    const pop = $('#notifPop');
    if (!pop || pop.hidden) return;
    if (e.target.closest('#notifPop') || e.target.closest('#bellBtn')) return;
    pop.hidden = true;
  });
  startRealtime();
  // safety net only: the socket delivers instantly, this covers a slept tab or a dropped connection
  setInterval(() => { if (document.visibilityState === 'visible' && S.me) { if (RT.state !== 'SUBSCRIBED') startRealtime(); loadNotifs(); } }, 120000);
  let rtResize = 0;
  window.addEventListener('resize', () => { clearTimeout(rtResize); rtResize = setTimeout(() => { ensureLiveFab(); fitProjectTabs(); }, 150); });
  paintSearchPlaceholder();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitProjectTabs()).catch(() => { });
  setTimeout(fitProjectTabs, 400);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !S.me) return;
    if (RT.state !== 'SUBSCRIBED') startRealtime();
    loadNotifs();
  });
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
      if (window.innerWidth <= 900) { const iq = document.querySelector('#itemsPage #iq') || document.querySelector('#slideB #iq'); if (iq) { iq.focus(); iq.setSelectionRange(iq.value.length, iq.value.length); } }
    } else paintItemsList();
  };
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); focusSearch(); }
    if (e.key === 'Escape') { closeModal(); closeSlide(); toggleSide(false); }
    const tag = (e.target && e.target.tagName) || '';
    if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(tag) && !e.target.isContentEditable
      && typeof CANVAS !== 'undefined' && CANVAS.wrap && CANVAS.layer && !CANVAS.isFlow()) {
      e.preventDefault(); CANVAS.fit();
    }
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
    if (!S.session) { try { await route(); } catch { } const b0 = $('#boot'); if (b0 && !b0.hidden) bootFail(); return; }
    /* if the saved session cannot be proven inside 8s, the person gets the sign-in
       screen instead of a spinner that never stops */
    const guard = setTimeout(async () => {
      const boot = $('#boot');
      if (!boot || boot.hidden) return;
      let rs = 'net';
      try { rs = await refreshSession(); } catch { rs = 'net'; }
      if (rs === 'dead') { sessionDead('الجلسة انتهت — ادخل تاني.'); return; }
      if (rs !== 'ok') { bootFail('مش قادرين نوصل للسيرفر — اضغط تحديث وجرب تاني.'); return; }
      /* a proven session that still shows no screen is a failed render, not a slow one */
      try { await loadMe(); startRealtime(); await route(); } catch { }
      const b2 = $('#boot');
      if (b2 && !b2.hidden) bootFail();
    }, 12000);
    try { await loadMe(); startRealtime(); await route(); }
    catch { sessionDead('الجلسة انتهت — ادخل تاني.'); }
    finally { clearTimeout(guard); }
    const bf = $('#boot');
    if (bf && !bf.hidden) setTimeout(() => { const b3 = $('#boot'); if (b3 && !b3.hidden) bootFail(); }, 4000);
  })();
})();

function toggleSide(open) {
  const s = $('#side'); if (!s) return;
  s.classList.toggle('open', open);
  $('#scrim').hidden = !open;
}

/* ---------- app version + service worker update prompt ---------- */
function paintSearchPlaceholder() {
  const i = $('#globalSearch');
  if (!i) return;
  const narrow = window.innerWidth <= 430;
  const ar = narrow ? 'ابحث…' : 'ابحث عن أي حاجة…';
  const en = narrow ? 'Search…' : 'Search anything…';
  i.setAttribute('placeholder', LANG === 'en' ? en : ar);
}
function paintVersion() {
  document.querySelectorAll('[data-appver]').forEach(el => { el.textContent = 'Kasto v' + APP_V; });
}
function showUpdateBar(reg) {
  if (document.getElementById('upBar')) return;
  const bar = document.createElement('div');
  bar.id = 'upBar';
  bar.className = 'upbar';
  bar.innerHTML = '<span>' + (LANG === 'en' ? 'A new version is ready' : 'فيه تحديث جديد') + '</span>' +
    '<button class="btn primary sm" id="upGo">' + (LANG === 'en' ? 'Refresh' : 'تحديث') + '</button>';
  document.body.appendChild(bar);
  document.getElementById('upGo').onclick = () => {
    try { if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch { }
    setTimeout(() => location.reload(), 300);
  };
}
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateBar(reg);
        });
      });
      setInterval(() => { reg.update().catch(() => { }); }, 30 * 60 * 1000);
    } catch { }
  });
}

/* the shortcut hint matches the keyboard the visitor actually has, and never mirrors in RTL */
(function () {
  const paint = () => {
    const k = document.getElementById('kbdHint');
    if (k) { k.textContent = IS_MAC ? '\u2318 K' : 'Ctrl K'; k.dir = 'ltr'; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint); else paint();
})();

/* ---------- pull to refresh: the phone gesture, on the board only ----------
   A phone user pulls down from the top of a board screen and the data reloads in place.
   Only on a touch device: a desktop mouse never gets it, and a horizontal swipe inside the
   kanban is left alone (the pull has to be clearly vertical before it takes over). */
const PTR = { armed: false, pulling: false, y0: 0, x0: 0, dy: 0, bar: null, busy: false };

function ptrTouch() {
  try {
    if (matchMedia('(pointer: coarse)').matches) return true;
    return (navigator.maxTouchPoints || 0) > 0 && innerWidth <= 900;
  } catch { return false; }
}

function ptrBar() {
  if (PTR.bar && PTR.bar.isConnected) return PTR.bar;
  const b = el('div', 'ptr');
  b.innerHTML = '<span class="ptr-spin"></span><span class="ptr-txt"></span>';
  document.body.append(b);
  PTR.bar = b;
  return b;
}

function ptrPaint(dy, label, ready) {
  const b = ptrBar();
  b.classList.add('on');
  b.classList.toggle('ready', !!ready);
  b.style.transform = 'translate(-50%,' + (dy - 58) + 'px)';
  b.style.opacity = String(Math.min(1, dy / 42));
  b.querySelector('.ptr-txt').textContent = label;
}

function ptrArm(y, x) {
  if (!ptrTouch() || PTR.busy) return false;
  const host = $('#view');
  if (!host || host.scrollTop > 0) return false;
  PTR.armed = true; PTR.pulling = false; PTR.y0 = y; PTR.x0 = x; PTR.dy = 0;
  return true;
}

function ptrDrag(y, x, ev) {
  if (!PTR.armed) return;
  const dy = y - PTR.y0, dx = x - PTR.x0;
  if (!PTR.pulling) {
    if (Math.abs(dy) < 8) return;
    // upward, or mostly sideways: this is a scroll or the kanban, not a pull
    if (dy <= 0 || Math.abs(dy) < Math.abs(dx) * 1.2) { PTR.armed = false; return; }
    PTR.pulling = true;
  }
  if (ev && ev.cancelable) ev.preventDefault();
  const damp = Math.min(112, dy * 0.55);
  PTR.dy = damp;
  ptrPaint(damp, damp >= 64 ? 'سيب للتحديث' : 'اسحب للتحديث', damp >= 64);
}

async function ptrDrop() {
  if (!PTR.armed) return;
  const go = PTR.pulling && PTR.dy >= 64;
  PTR.armed = false; PTR.pulling = false;
  const b = ptrBar();
  if (!go) { b.classList.remove('on', 'ready'); b.style.transform = 'translate(-50%,-58px)'; b.style.opacity = '0'; return; }
  PTR.busy = true;
  b.classList.add('on', 'ready', 'busy');
  b.querySelector('.ptr-txt').textContent = 'بيحدّث…';
  b.style.transform = 'translate(-50%,10px)';
  b.style.opacity = '1';
  let ok = true;
  try {
    if (S.project) await loadProject(S.project.id); else await loadProjects();
    render();
  } catch (e) { ok = false; }
  b.querySelector('.ptr-txt').textContent = ok ? 'اتحدّث' : 'التحديث فشل';
  await new Promise(r => setTimeout(r, ok ? 420 : 900));
  PTR.busy = false;
  b.classList.remove('on', 'ready', 'busy');
  b.style.transform = 'translate(-50%,-58px)';
  b.style.opacity = '0';
}

function bindPullToRefresh() {
  const host = $('#view');
  if (!host || host.dataset.ptr) return;
  host.dataset.ptr = '1';
  host.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) ptrArm(e.touches[0].clientY, e.touches[0].clientX);
  }, { passive: true });
  host.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1) ptrDrag(e.touches[0].clientY, e.touches[0].clientX, e);
  }, { passive: false });
  host.addEventListener('touchend', () => ptrDrop());
  host.addEventListener('touchcancel', () => { PTR.armed = false; PTR.pulling = false; });
  // the same gesture with a mouse, so it can be exercised outside a phone; the touch gate above still applies
  host.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.buttons === 1) ptrArm(e.clientY, e.clientX); });
  host.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.buttons === 1) ptrDrag(e.clientY, e.clientX, null); });
  host.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') ptrDrop(); });
}

/* ---------- one place that fixes numbers as they are typed ----------
   The board used to take whatever the keyboard produced. Now any numeric box normalizes its
   value while you type and refuses to save letters, wherever it lives on the board. */
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el || el.tagName !== 'INPUT' || !el.dataset.num) return;
  const before = el.value, after = normDigits(before);
  if (after !== before) {
    const pos = el.selectionStart;
    el.value = after;
    try { el.setSelectionRange(pos, pos); } catch { }
  }
  el.classList.toggle('bad', !numOk(el.value));
}, true);
document.addEventListener('blur', (e) => {
  const el = e.target;
  if (!el || el.tagName !== 'INPUT' || !el.dataset.num) return;
  el.value = normDigits(el.value);
  el.classList.toggle('bad', !numOk(el.value));
}, true);
