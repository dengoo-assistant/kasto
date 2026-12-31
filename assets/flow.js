/* Kasto flow — command palette, bulk selection, undo history, live agent run log.
   Everything here talks to the same state (S) and the same REST layer the rest of the app uses. */

/* ================= undo history ================= */
const HIST = { past: [], future: [], max: 40 };

function histPush(entry) {
  HIST.past.push(entry);
  if (HIST.past.length > HIST.max) HIST.past.shift();
  HIST.future.length = 0;
  histPaint();
}

function histPaint() {
  const u = document.getElementById('undoBtn'), r = document.getElementById('redoBtn');
  if (u) u.disabled = !HIST.past.length;
  if (r) r.disabled = !HIST.future.length;
}

async function histUndo() {
  const e = HIST.past.pop();
  if (!e) return;
  try { await e.undo(); } catch (err) { toast('مقدرتش أرجّع: ' + (err.message || err)); HIST.past.push(e); return; }
  HIST.future.push(e);
  histPaint();
  toast('اترجع: ' + e.label);
}

async function histRedo() {
  const e = HIST.future.pop();
  if (!e) return;
  try { await e.redo(); } catch (err) { toast('مقدرتش أكرّر: ' + (err.message || err)); HIST.future.push(e); return; }
  HIST.past.push(e);
  histPaint();
  toast('اتعمل تاني: ' + e.label);
}

async function afterWrite() {
  try { if (typeof refreshProject === 'function') await refreshProject(); } catch { }
  try { render(); } catch { }
}

/* ================= command palette ================= */
const CMDK = { root: null, items: [], i: 0 };

const CMD_ICON = {
  search: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  agent: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m12 3 2.6 5.6L21 11l-5.4 2.4L13 19l-2.6-5.6L5 11l5.4-2.4z"/></svg>',
  task: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 12l3 3 7-7"/></svg>',
  board: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="7" rx="2"/><rect x="14" y="15" width="7" height="5" rx="2"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4l2 2.5h7A2.5 2.5 0 0 1 21 10v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>',
  person: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
  people: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="9" cy="8.5" r="3.2"/><path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0"/><path d="M16 5.6a3.2 3.2 0 0 1 0 6"/><path d="M17.6 14.2a6.2 6.2 0 0 1 3.6 5.3"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  grid: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg>',
  pulse: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 12h4l2.5-6 4 12 2.5-6h5"/></svg>',
  plug: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-6 6 6 6 0 0 1-6-6z"/><path d="M12 17v4"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8 2 2-2 2 2 2-3 3-2-2-2 2"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 13h4l1.5 3h5L16 13h4"/><path d="M4 13 6 5h12l2 8v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/></svg>'
};

function cmdkGo(view, tab) {
  if (view && S.view !== view) { S.view = view; }
  if (tab && S.project) {
    S.tab = tab;
    const base = '#/p/' + S.project.slug;
    history.replaceState(null, '', tab === 'canvas' ? base : base + '/' + tab);
  }
  render();
}

function cmdkCommands() {
  const out = [];
  const inProject = !!S.project;
  const cmd = (icon, title, sub, run, tone) => out.push({ group: 'أوامر', icon, title, sub, run, tone: tone || 'cmd' });
  cmd(CMD_ICON.people, 'افتح الأعضاء', 'كل البشر والوكلاء في المشروع', () => cmdkGo('home', 'members'));
  cmd(CMD_ICON.plus, 'ضيف وكيل جديد', 'بياخد مفتاح مرة واحدة', () => { cmdkGo('home', 'agents'); setTimeout(() => document.querySelector('[data-go="agent"]')?.click(), 60); }, 'agent');
  cmd(CMD_ICON.task, 'ضيف مهمة', 'على البورد', () => { cmdkGo('home', 'tasks'); setTimeout(() => document.querySelector('[data-go="task"]')?.click(), 60); }, 'task');
  cmd(CMD_ICON.moon, 'الوضع الليلي', 'بدّل بين الفاتح والغامق', () => document.getElementById('themeBtn')?.click());
  cmd(CMD_ICON.folder, 'مشاريعي', 'كل المشاريع اللي انت فيها', () => cmdkGo('projects'), 'project');
  cmd(CMD_ICON.inbox, 'مهامي', 'اللي متكلّفة عليّا ولسه مخلصتش', () => cmdkGo('mytasks'), 'task');
  if (inProject) {
    const tabs = [['canvas', 'الكانبس', CMD_ICON.board], ['items', 'البنود', CMD_ICON.list], ['tasks', 'المهام', CMD_ICON.task], ['activity', 'النشاط', CMD_ICON.pulse], ['integrations', 'التكاملات', CMD_ICON.plug], ['members', 'الأعضاء', CMD_ICON.people]];
    tabs.forEach(([t, l, ic]) => cmd(ic, 'افتح تاب ' + l, 'المشروع الحالي', () => cmdkGo('home', t)));
  }
  (S.projects || []).forEach(p => {
    const n = (S.tasks || []).filter(t => t.project_id === p.id && t.status !== 'done').length;
    out.push({ group: 'مشاريع', icon: CMD_ICON.folder, tone: 'project', title: p.name, sub: n ? n + ' مهمة مفتوحة · ' + p.slug : 'مفيش مهام مفتوحة · ' + p.slug, run: () => { S.project = p; S.tab = 'canvas'; S.view = 'home'; location.hash = '#/p/' + p.slug; if (typeof openProject === 'function') openProject(p); } });
  });
  (S.members || []).forEach(m => {
    const mine = (S.tasks || []).filter(t => (t.assignee_id || (t.assignee && t.assignee.id)) === m.id);
    const open = mine.filter(t => t.status !== 'done').length;
    const last = (S.feed || []).find(f => f.who && f.who.id === m.id);
    const sub = m.kind === 'agent'
      ? 'وكيل · ' + (open ? open + ' مهمة مفتوحة' : 'مفيش شغل مفتوح') + (last && last.at ? ' · آخر نشاط ' + relAgo(last.at) : '')
      : roleLabel(m.role) + (open ? ' · ' + open + ' مهمة' : '') + (last && last.at ? ' · آخر نشاط ' + relAgo(last.at) : '');
    out.push({ group: m.kind === 'agent' ? 'وكلاء' : 'أعضاء', icon: m.kind === 'agent' ? CMD_ICON.agent : CMD_ICON.person, tone: m.kind === 'agent' ? 'agent' : 'person', title: m.display_name, sub, run: () => startSpot(m) });
  });
  (S.tasks || []).forEach(t => {
    const p = (S.projects || []).find(x => x.id === t.project_id);
    out.push({ group: 'مهام', icon: CMD_ICON.task, tone: 'task', title: t.title, sub: (p ? p.name + ' · ' : '') + (t.assignee ? t.assignee.display_name : 'مش متكلّف') + ' · ' + statusLabel(t.status), run: () => cmdkGo('home', 'tasks') });
  });
  return out;
}

function fuzzyScore(text, q) {
  if (!q) return 0;
  const t = String(text || '').toLowerCase(), s = q.toLowerCase();
  const direct = t.indexOf(s);
  if (direct >= 0) return 1000 - direct;
  let i = 0, gaps = 0;
  for (const ch of s) {
    const at = t.indexOf(ch, i);
    if (at < 0) return -1;
    gaps += at - i; i = at + 1;
  }
  return 400 - gaps;
}

function hi(text, q) {
  const t = String(text || '');
  if (!q) return esc(t);
  const s = q.toLowerCase(), lower = t.toLowerCase();
  const at = lower.indexOf(s);
  if (at < 0) return esc(t);
  return esc(t.slice(0, at)) + '<mark>' + esc(t.slice(at, at + s.length)) + '</mark>' + esc(t.slice(at + s.length));
}

function cmdkRender() {
  if (!CMDK.root) return;
  const inp = CMDK.root.querySelector('.ck-in');
  if (inp) {
    if (inp.value !== CMDK.q) inp.value = CMDK.q || '';
    inp.placeholder = CMDK.q ? '' : 'اكتب أمر أو اسم…';
  }
  const q = CMDK.q.trim();
  const all = cmdkCommands().map(it => ({ ...it, score: fuzzyScore(it.title + ' ' + it.sub, q) }))
    .filter(it => !q || it.score >= 0)
    .sort((a, b) => (q ? b.score - a.score : 0));
  const groups = [];
  all.forEach(it => { const g = groups.find(x => x.name === it.group); if (g) g.items.push(it); else groups.push({ name: it.group, items: [it] }); });
  const flat = groups.flatMap(g => g.items);
  CMDK.items = flat.slice(0, 40);
  if (CMDK.i >= CMDK.items.length) CMDK.i = 0;
  const list = CMDK.root.querySelector('.ck-list');
  if (!CMDK.items.length) {
    list.innerHTML = '<div class="ck-empty"><div class="ck-empty-ic">' + CMD_ICON.search + '</div><b>مفيش نتايج</b><span>جرّب اسم وكيل، مهمة، أو مشروع.</span></div>';
    return;
  }
  let n = 0;
  list.innerHTML = groups.map(g => {
    const rows = g.items.slice(0, 40).map(it => {
      const idx = CMDK.items.indexOf(it);
      if (idx < 0) return '';
      return '<button class="ck-row' + (idx === CMDK.i ? ' on' : '') + '" data-i="' + idx + '">' +
        '<span class="ck-ic tone-' + (it.tone || 'cmd') + '">' + it.icon + '</span>' +
        '<span class="ck-tx"><span class="ck-t">' + hi(it.title, q) + '</span><span class="ck-s">' + hi(it.sub || '', q) + '</span></span>' +
        '<span class="ck-enter">↵</span></button>';
    }).join('');
    n += g.items.length;
    return '<div class="ck-group"><div class="ck-gt">' + g.name + '<span>' + g.items.length + '</span></div>' + rows + '</div>';
  }).join('');
  list.querySelectorAll('.ck-row').forEach(b => {
    b.onmouseenter = () => { CMDK.i = +b.dataset.i; cmdkPaint(); };
    b.onclick = () => cmdkRun(+b.dataset.i);
  });
}

function cmdkPaint() {
  if (!CMDK.root) return;
  CMDK.root.querySelectorAll('.ck-row').forEach(b => b.classList.toggle('on', +b.dataset.i === CMDK.i));
  const on = CMDK.root.querySelector('.ck-row.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}

function cmdkRun(i) {
  const it = CMDK.items[i];
  if (!it) return;
  cmdkClose();
  setTimeout(() => { try { it.run(); } catch (e) { toast('مقدرتش أنفّذ: ' + (e.message || e)); } }, 30);
}

function cmdkClose() {
  if (!CMDK.root) return;
  CMDK.root.classList.remove('on');
  const r = CMDK.root;
  CMDK.root = null;
  setTimeout(() => r.remove(), 140);
  document.removeEventListener('keydown', cmdkKeys, true);
}

function cmdkKeys(e) {
  if (!CMDK.root) return;
  if (e.key === 'Escape') { e.preventDefault(); cmdkClose(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); CMDK.i = Math.min(CMDK.items.length - 1, CMDK.i + 1); cmdkPaint(); return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); CMDK.i = Math.max(0, CMDK.i - 1); cmdkPaint(); return; }
  if (e.key === 'Enter') { e.preventDefault(); cmdkRun(CMDK.i); return; }
}

function openCmdk(prefill) {
  if (CMDK.root) { CMDK.root.querySelector('input').focus(); return; }
  const root = el('div', 'ck-wrap');
  root.innerHTML = '<div class="ck-scrim"></div>' +
    '<div class="ck" role="dialog" aria-label="لوحة الأوامر">' +
    '<div class="ck-top"><span class="ck-mag">' + CMD_ICON.search + '</span>' +
    '<input class="ck-in" type="text" autocomplete="off" placeholder="اكتب أمر أو اسم…" aria-label="أوامر وبحث">' +
    '<span class="kbd ck-esc">esc</span></div>' +
    '<div class="ck-list"></div>' +
    '<div class="ck-foot"><span><b>↑</b><b>↓</b> تنقّل</span><span><b>↵</b> نفّذ</span><span><b dir="ltr">' + ((typeof IS_MAC !== 'undefined' && IS_MAC) ? '⌘ K' : 'Ctrl K') + '</b> اقفل</span>' +
    '<span class="ck-brand">Kasto</span></div></div>';
  document.body.append(root);
  CMDK.root = root;
  CMDK.i = 0; CMDK.q = String(prefill == null ? '' : prefill);
  const input = root.querySelector('input');
  input.value = CMDK.q;
  input.oninput = () => { CMDK.q = input.value; CMDK.i = 0; cmdkRender(); };
  root.querySelector('.ck-scrim').onclick = cmdkClose;
  document.addEventListener('keydown', cmdkKeys, true);
  cmdkRender();
  requestAnimationFrame(() => { root.classList.add('on'); input.focus(); });
}

document.addEventListener('keydown', (e) => {
  const typing = e.target && (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '') || e.target.isContentEditable);
  if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openCmdk(); return; }
  if ((e.metaKey || e.ctrlKey) && !typing && (e.key === 'z' || e.key === 'Z')) {
    e.preventDefault();
    if (e.shiftKey) histRedo(); else histUndo();
  }
});

/* ================= bulk selection bar ================= */
function bulkBar() {
  let bar = document.getElementById('bulkBar');
  if (bar) return bar;
  bar = el('div', 'bulk-bar');
  bar.id = 'bulkBar';
  document.body.append(bar);
  return bar;
}

function selectedCards() {
  return typeof CANVAS !== 'undefined' && CANVAS.sel ? [...CANVAS.sel] : [];
}

function paintBulk() {
  const bar = bulkBar();
  const cards = selectedCards();
  if (!cards.length) { bar.classList.remove('on'); return; }
  const tasks = cards.filter(c => c.dataset.task);
  const notes = cards.filter(c => c.dataset.note);
  bar.innerHTML = '<span class="bb-count"><b>' + cards.length + '</b> محدد</span>' +
    '<span class="bb-sep"></span>' +
    (tasks.length ? '<button class="bb" data-b="status">غيّر الحالة</button><button class="bb" data-b="assign">إسناد</button><button class="bb" data-b="move">نقل لمشروع</button>' : '') +
    '<button class="bb danger" data-b="del">حذف</button>' +
    '<button class="bb ghost" data-b="clear">إلغاء</button>';
  bar.classList.add('on');
  bar.querySelector('[data-b="clear"]').onclick = () => { CANVAS.clearSel(); };
  bar.querySelector('[data-b="del"]').onclick = () => bulkDelete(tasks, notes);
  const st = bar.querySelector('[data-b="status"]'); if (st) st.onclick = () => bulkMenu(bar, st, 'status', tasks);
  const as = bar.querySelector('[data-b="assign"]'); if (as) as.onclick = () => bulkMenu(bar, as, 'assign', tasks);
  const mv = bar.querySelector('[data-b="move"]'); if (mv) mv.onclick = () => bulkMenu(bar, mv, 'move', tasks);
}

function bulkMenu(bar, btn, kind, tasks) {
  const old = bar.querySelector('.bb-menu'); if (old) old.remove();
  const m = el('div', 'bb-menu');
  if (kind === 'status') {
    m.innerHTML = ['open', 'in_progress', 'blocked', 'review', 'done'].map(s => '<button data-v="' + s + '">' + statusLabel(s) + '</button>').join('');
  } else if (kind === 'assign') {
    m.innerHTML = (S.members || []).map(p => '<button data-v="' + p.id + '">' + esc(p.display_name) + (p.kind === 'agent' ? ' · AI' : '') + '</button>').join('') || '<div class="bb-none">مفيش أعضاء</div>';
  } else {
    m.innerHTML = (S.projects || []).map(p => '<button data-v="' + p.id + '">' + esc(p.name) + '</button>').join('') || '<div class="bb-none">مفيش مشاريع</div>';
  }
  bar.append(m);
  m.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { m.remove(); bulkApply(kind, b.dataset.v, tasks); });
  setTimeout(() => document.addEventListener('click', function off(ev) { if (!m.contains(ev.target) && ev.target !== btn) { m.remove(); document.removeEventListener('click', off); } }), 0);
}

async function bulkApply(kind, value, tasks) {
  const ids = tasks.map(c => c.dataset.task);
  if (!ids.length) return;
  const before = (S.tasks || []).filter(t => ids.includes(t.id)).map(t => ({ ...t }));
  const field = kind === 'status' ? 'status' : kind === 'assign' ? 'assignee_id' : 'project_id';
  const patch = {}; patch[field] = value;
  const label = (kind === 'status' ? 'حالة ' : kind === 'assign' ? 'إسناد ' : 'نقل ') + ids.length + ' مهمة';
  try {
    await api('/rest/v1/tasks?id=in.(' + ids.join(',') + ')', { method: 'PATCH', body: JSON.stringify(patch) });
  } catch (e) { toast('فشل: ' + (e.message || e)); return; }
  const back = {}; back[field] = null;
  histPush({
    label,
    undo: async () => {
      for (const t of before) {
        const b = {}; b[field] = t[field];
        await api('/rest/v1/tasks?id=eq.' + t.id, { method: 'PATCH', body: JSON.stringify(b) });
      }
      await afterWrite();
    },
    redo: async () => { await api('/rest/v1/tasks?id=in.(' + ids.join(',') + ')', { method: 'PATCH', body: JSON.stringify(patch) }); await afterWrite(); }
  });
  await afterWrite();
  toast(label);
}

async function bulkDelete(tasks, notes) {
  const tIds = tasks.map(c => c.dataset.task);
  const nIds = notes.map(c => c.dataset.note);
  const tRows = (S.tasks || []).filter(t => tIds.includes(t.id)).map(t => ({ ...t }));
  const nRows = (S.notes || []).filter(n => nIds.includes(n.id)).map(n => ({ ...n }));
  try {
    if (tIds.length) await api('/rest/v1/tasks?id=in.(' + tIds.join(',') + ')', { method: 'DELETE' });
    if (nIds.length) await api('/rest/v1/notes?id=in.(' + nIds.join(',') + ')', { method: 'DELETE' });
  } catch (e) { toast('فشل الحذف: ' + (e.message || e)); return; }
  const TASK_COLS = ['id', 'project_id', 'item_id', 'title', 'body', 'status', 'priority', 'assignee_id', 'created_by', 'due_at', 'done_at'];
  const NOTE_COLS = ['id', 'project_id', 'item_id', 'page', 'x', 'y', 'anchor', 'body', 'author_id', 'resolved_at'];
  const pick = (r, cols) => { const o = {}; cols.forEach(c => { if (r[c] !== undefined) o[c] = r[c]; }); return o; };
  const stripT = (rows) => rows.map(r => pick(r, TASK_COLS));
  const stripN = (rows) => rows.map(r => pick(r, NOTE_COLS));
  const entry = {
    label: 'حذف ' + (tIds.length + nIds.length) + ' عنصر',
    undo: async () => {
      if (tRows.length) await api('/rest/v1/tasks', { method: 'POST', body: JSON.stringify(stripT(tRows)) });
      if (nRows.length) await api('/rest/v1/notes', { method: 'POST', body: JSON.stringify(stripN(nRows)) });
      await afterWrite();
    },
    redo: async () => {
      if (tIds.length) await api('/rest/v1/tasks?id=in.(' + tIds.join(',') + ')', { method: 'DELETE' });
      if (nIds.length) await api('/rest/v1/notes?id=in.(' + nIds.join(',') + ')', { method: 'DELETE' });
      await afterWrite();
    }
  };
  CANVAS.clearSel();
  await afterWrite();
  if (typeof toastUndo === 'function') toastUndo('اتحذف ' + (tIds.length + nIds.length) + ' عنصر', entry);
  else { histPush(entry); toast('اتحذف ' + (tIds.length + nIds.length) + ' عنصر'); }
}

document.addEventListener('kasto:sel', () => { try { paintBulk(); } catch { } });

/* ================= live agent run log ================= */
const RUNLOG = { id: null, timer: null, seen: new Set() };

function estTokens(s) { return Math.round(String(s || '').length / 4); }

async function openRunLog(agent) {
  RUNLOG.id = agent.id;
  RUNLOG.seen = new Set();
  const body = document.getElementById('modalBody');
  const m = document.getElementById('modal');
  if (!body || !m) return;
  body.innerHTML = '<div class="rl-head"><div class="row">' + avatarHTML(agent, 'lg') +
    '<div><div class="rl-name">' + esc(agent.display_name) + ' <span class="live-ai">AI</span></div>' +
    '<div class="muted" style="font-size:12px">@' + esc(agent.handle) + '</div></div></div>' +
    '<div class="rl-stats"><div><b id="rlTok">0</b><span>توكن تقديري</span></div><div><b id="rlCost">$0.00</b><span>تكلفة تقديرية</span></div><div><b id="rlSteps">0</b><span>خطوة</span></div></div>' +
    '<button class="x" id="rlClose" aria-label="اقفل">×</button></div>' +
    '<div class="rl-note">الأرقام تقديرية من طول النص اللي الوكيل كتبه (٤ حروف ≈ توكن)، بسعر $3 لكل مليون توكن. مش فاتورة.</div>' +
    '<div class="rl-log" id="rlLog"><div class="muted" style="padding:14px">بيتحمّل…</div></div>';
  m.hidden = false;
  document.getElementById('rlClose').onclick = () => { m.hidden = true; clearInterval(RUNLOG.timer); };
  await pullRunLog(true);
  clearInterval(RUNLOG.timer);
  RUNLOG.timer = setInterval(() => pullRunLog(false), 4000);
}

async function pullRunLog(first) {
  if (!RUNLOG.id) return;
  let rows = [];
  const mine = (S.tasks || []).filter(t => t.assignee_id === RUNLOG.id || (t.assignee && t.assignee.id === RUNLOG.id)).map(t => t.id);
  const scope = mine.length
    ? 'or=(actor_id.eq.' + RUNLOG.id + ',task_id.in.(' + mine.join(',') + '))'
    : 'actor_id=eq.' + RUNLOG.id;
  try {
    rows = await api('/rest/v1/task_events?' + scope + '&order=created_at.desc&limit=60&select=id,type,payload,created_at,task_id');
  } catch { return; }
  const log = document.getElementById('rlLog');
  if (!log) { clearInterval(RUNLOG.timer); return; }
  const tasks = S.tasks || [];
  const LABEL = {
    notified: 'اتبعت للوكيل', acked: 'أكّد الاستلام', comment: '', status: '', created: 'التاسك ات creat',
  };
  const items = (rows || []).reverse().map(r => {
    const t = tasks.find(x => x.id === r.task_id);
    const p = r.payload || {};
    let text = p.body || p.note || '';
    if (!text && p.status) text = 'الحالة بقت: ' + statusLabel(p.status);
    if (!text) text = LABEL[r.type] || r.type;
    return { id: r.id, type: r.type, at: r.created_at, title: t ? t.title : 'مهمة', text: String(text) };
  });
  const tok = items.reduce((a, x) => a + estTokens(x.text), 0);
  const elTok = document.getElementById('rlTok'), elCost = document.getElementById('rlCost'), elSteps = document.getElementById('rlSteps');
  if (elTok) elTok.textContent = tok.toLocaleString('en-US');
  if (elCost) elCost.textContent = '$' + (tok / 1e6 * 3).toFixed(2);
  if (elSteps) elSteps.textContent = items.length;
  const fresh = items.filter(x => !RUNLOG.seen.has(x.id));
  if (!fresh.length && !first) return;
  fresh.forEach(x => RUNLOG.seen.add(x.id));
  if (first) log.innerHTML = '';
  const empty = log.querySelector('.muted');
  if (empty) empty.remove();
  fresh.forEach(x => {
    const row = el('div', 'rl-row ' + (x.type || ''));
    const icon = x.type === 'comment' ? '💬' : x.type === 'status' ? '◆' : x.type === 'acked' ? '✓' : x.type === 'notified' ? '↗' : '•';
    row.innerHTML = '<span class="rl-ic">' + icon + '</span><div class="rl-body"><div class="rl-meta"><b>' + esc(x.title) + '</b><span>' + relAgo(x.at) + '</span></div>' +
      '<div class="rl-text">' + esc(x.text || x.type) + '</div></div>';
    log.append(row);
    requestAnimationFrame(() => row.classList.add('in'));
  });
  if (!items.length) log.innerHTML = '<div class="empty" style="padding:20px"><h3>لسه مفيش خطوات</h3><p>أول ما الوكيل يكتب كومنت أو يغيّر حالة، هتظهر هنا لحظيًا.</p></div>';
  log.scrollTop = log.scrollHeight;
}
