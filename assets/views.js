/* Kasto views — the same project as a board, a list, a timeline or a calendar,
   plus an activity feed that shows what actually changed. */

const VIEWS = [['board', 'بورد'], ['list', 'ليست'], ['timeline', 'تايم لاين'], ['calendar', 'كالندر']];

function viewMode() { try { return localStorage.getItem('kasto.view') || 'board'; } catch { return 'board'; } }
function setViewMode(m) {
  try { localStorage.setItem('kasto.view', m); } catch { }
  render();
}

function viewSwitch() {
  const wrap = el('div', 'view-switch');
  const cur = viewMode();
  wrap.innerHTML = VIEWS.map(([k, l]) => '<button data-vm="' + k + '" class="' + (k === cur ? 'on' : '') + '">' + l + '</button>').join('');
  wrap.querySelectorAll('[data-vm]').forEach(b => b.onclick = () => setViewMode(b.dataset.vm));
  return wrap;
}

/* ---------- the alternate views ---------- */
function projectTasks() { return (S.tasks || []).slice(); }

function short(s, n) {
  const t = String(s || '').replace(/[()\[\]{}«»]/g, '').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  let cut = t.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  if (sp > n * 0.5) cut = cut.slice(0, sp);
  cut = cut.replace(/[\s\-–—:،.]+$/, '');
  // the right-to-left mark keeps the ellipsis at the end of the phrase, not at the
  // visual left where bidi would otherwise drop it
  return cut + '\u200F…';
}

function emptyView(title, sub) {
  const e = el('div', 'empty view-empty');
  e.innerHTML = '<h3>' + title + '</h3><p>' + sub + '</p>';
  return e;
}

function renderAltView(mode) {
  const host = el('div', 'alt-view ' + mode);
  const tasks = projectTasks();
  if (!tasks.length) { host.append(emptyView('مفيش مهام في المشروع ده', 'أول ما تضيف مهمة هتظهر هنا في أي فيو.')); return host; }

  if (mode === 'list') {
    const head = el('div', 'lv-row lv-head');
    head.innerHTML = '<span>المهمة</span><span>المسؤول</span><span>الحالة</span><span>الاستحقاق</span>';
    host.append(head);
    tasks.forEach(t => {
      const r = el('div', 'lv-row');
      const due = dueLabel(t.due_at, t.status);
      const late = t.due_at && t.status !== 'done' && new Date(t.due_at) < new Date();
      r.innerHTML = '<span class="lv-t">' + esc(t.title) + '</span>' +
        '<span class="lv-a">' + (t.assignee ? '<span class="avatar xs ' + (t.assignee.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(t.assignee.display_name)) + '</span>' + esc(t.assignee.display_name) : '<span class="muted">مش متكلّف</span>') + '</span>' +
        '<span class="lv-s"><span class="st st-' + esc(t.status) + '">' + statusLabel(t.status) + '</span></span>' +
        '<span class="lv-d' + (late ? ' late' : '') + '">' + esc(due) + '</span>';
      host.append(r);
    });
    return host;
  }

  if (mode === 'timeline') {
    const dated = tasks.filter(t => t.due_at || t.created_at);
    const dates = dated.map(t => new Date(t.due_at || t.created_at).getTime()).filter(n => !isNaN(n));
    if (!dates.length) { host.append(emptyView('مفيش تواريخ', 'حدّد استحقاق لأي مهمة عشان تظهر على التايم لاين.')); return host; }
    const min = Math.min(...dates), max = Math.max(...dates);
    const span = Math.max(86400000, max - min);
    const days = Math.ceil(span / 86400000) + 1;
    const lanes = el('div', 'tl');
    const narrow = (typeof window !== 'undefined' && window.innerWidth < 560);
    const ticks = Math.min(days, narrow ? 4 : 14);
    // the axis reads right to left: the oldest day sits at the inline start, the newest at the end
    lanes.innerHTML = '<div class="tl-axis' + (narrow ? ' narrow' : '') + '">' + Array.from({ length: ticks }, (_, i) => {
      const d = new Date(min + Math.round((i * span) / Math.max(1, ticks - 1)));
      return '<span>' + d.getDate() + '/' + (d.getMonth() + 1) + '</span>';
    }).join('') + '</div>';
    const body = el('div', 'tl-body');
    dated.forEach(t => {
      const at = new Date(t.due_at || t.created_at).getTime();
      const pct = Math.max(0, Math.min(100, ((at - min) / span) * 100));
      const late = t.due_at && t.status !== 'done' && at < Date.now();
      const row = el('div', 'tl-row' + (late ? ' late' : ''));
      row.innerHTML = '<span class="tl-lb" title="' + esc(t.title) + '">' + esc(t.title) + '</span>' +
        '<span class="tl-track"><span class="tl-bar st-' + esc(t.status) + '" style="inset-inline-start:clamp(0px,calc(' + pct.toFixed(2) + '% - 28px),calc(100% - 58px))"></span></span>' +
        '<span class="tl-when">' + esc(dueLabel(t.due_at || t.created_at, t.status)) + '</span>';
      body.append(row);
    });
    lanes.append(body);
    host.append(lanes);
    return host;
  }

  // calendar: a month of due dates
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const first = new Date(y, m, 1);
  const startDow = first.getDay();
  const daysIn = new Date(y, m + 1, 0).getDate();
  const byDay = new Map();
  tasks.forEach(t => {
    if (!t.due_at) return;
    const d = new Date(t.due_at);
    if (d.getFullYear() === y && d.getMonth() === m) {
      const k = d.getDate();
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(t);
    }
  });
  const cal = el('div', 'cal');
  const monthName = first.toLocaleDateString('ar-EG', { month: 'long' });
  cal.innerHTML = '<div class="cal-h" dir="rtl"><bdi>' + monthName + '</bdi><span class="cal-sep">·</span><bdi>' + String(y).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[+d]) + '</bdi></div>';
  const grid = el('div', 'cal-grid');
  ['أحد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة', 'سبت'].forEach(d => grid.append(el('div', 'cal-dow', d)));
  for (let i = 0; i < startDow; i++) grid.append(el('div', 'cal-cell is-empty'));
  for (let d = 1; d <= daysIn; d++) {
    const cell = el('div', 'cal-cell' + (d === now.getDate() ? ' is-today' : ''));
    const items = byDay.get(d) || [];
    cell.innerHTML = '<span class="cal-n">' + d + '</span>' + items.slice(0, 3).map(t =>
      '<span class="cal-chip st-' + esc(t.status) + '" title="' + esc(t.title) + '">' + esc(short(t.title, 20)) + '</span>').join('') +
      (items.length > 3 ? '<span class="cal-more">+' + (items.length - 3) + '</span>' : '');
    grid.append(cell);
  }
  cal.append(grid);
  host.append(cal);
  return host;
}

/* ---------- activity with a diff ---------- */
async function renderActivityDiff(host) {
  let rows = [];
  try {
    rows = await Promise.race([
      api('/rest/v1/task_events?order=created_at.desc&limit=60&select=id,type,payload,created_at,actor_id,task_id'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 12000))
    ]);
  } catch (e) {
    host.innerHTML = '<div class="empty"><h3>مقدرتش أجيب النشاط</h3><p>' + esc(e && e.message === 'timeout' ? 'الطلب خد وقت أطول من المتوقع.' : (e && e.message) || 'حاول تاني.') + '</p>' +
      '<button class="btn ghost" id="afRetry">حاول تاني</button></div>';
    const b = host.querySelector('#afRetry');
    if (b) b.onclick = () => { host.innerHTML = '<div class="muted" style="padding:16px">بيتحمّل…</div>'; renderActivityDiff(host); };
    return;
  }
  rows = rows.filter(r => !(r.payload && r.payload.hidden));
  const people = new Map();
  [...(S.members || []), ...(S.agents || [])].forEach(p => people.set(p.id, p));
  const tasks = new Map((S.tasks || []).map(t => [t.id, t]));
  const host2 = host;
  if (!rows.length) { host2.innerHTML = '<div class="empty"><h3>مفيش نشاط لسه</h3><p>أول تغيير على أي مهمة هيظهر هنا بالتفصيل.</p></div>'; return; }
  const filter = host2.dataset.filter || 'all';
  // walk the events oldest first so every status change knows what it came from
  const chain = new Map();
  const ordered = rows.slice().reverse();
  const fromOf = new Map();
  ordered.forEach(r => {
    if (r.type !== 'status') return;
    const p = r.payload || {};
    const prev = chain.get(r.task_id) || 'open';
    fromOf.set(r.id, prev);
    chain.set(r.task_id, p.status);
  });
  const items = rows.map(r => {
    const who = people.get(r.actor_id);
    const t = tasks.get(r.task_id);
    const p = r.payload || {};
    let text = '';
    if (r.type === 'comment') text = p.body || '';
    else if (r.type === 'status') {
      const from = fromOf.get(r.id) || 'open';
      text = statusLabel(from) + ' ← ' + statusLabel(p.status) + (p.note ? ' — ' + p.note : '');
    }
    else if (r.type === 'acked') text = 'أكّد استلام التاسك';
    else if (r.type === 'notified') text = 'اتبعت للوكيل';
    else if (r.type === 'created') text = 'أنشأ المهمة';
    else if (r.type === 'approved') text = statusLabel(p.from || 'review') + ' ← ' + statusLabel('done') + ' (موافقة)' + (p.note ? ' — ' + p.note : '');
    else if (r.type === 'rejected') text = statusLabel(p.from || 'review') + ' ← ' + statusLabel('in_progress') + ' (رفض)' + (p.note ? ' — ' + p.note : '');
    else text = r.type;
    const assignee = t && t.assignee;
    const isAgent = who ? who.kind === 'agent' : !!(assignee && assignee.kind === 'agent');
    return { id: r.id, at: r.created_at, kind: isAgent ? 'agent' : 'human', who: who ? who.display_name : (assignee ? assignee.display_name + ' · النظام' : 'النظام'), title: t ? t.title : 'مهمة', text };
  }).filter(x => filter === 'all' || x.kind === filter);
  host2.innerHTML = items.length ? items.map(x =>
    '<div class="af-row ' + x.kind + '"><span class="af-dot"></span>' +
    '<div class="af-body"><div class="af-meta"><b>' + esc(x.who) + '</b>' + (x.kind === 'agent' ? ' <span class="live-ai">AI</span>' : '') +
    '<span class="muted">· ' + relAgo(x.at) + '</span></div>' +
    '<div class="af-t">' + esc(x.title) + '</div>' +
    '<div class="af-x">' + esc(String(x.text).slice(0, 200)) + '</div></div></div>').join('')
    : '<div class="empty"><h3>مفيش حاجة في الفلتر ده</h3><p>جرّب «الكل».</p></div>';
}
