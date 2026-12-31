/* Kasto context menu — one menu system for cards, the board, members and agents.
   Opens at the pointer, flips inside the viewport, takes the keyboard, and turns into a
   bottom sheet on a long press. */

const CTX = { root: null, stack: [], i: 0 };

const CI = {
  open: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m4 20 4-1 10-10-3-3L5 16z"/><path d="M14 6l3 3"/></svg>',
  link: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M10 13a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7L11 6.3"/><path d="M14 11a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7L13 17.7"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 5.5A2.5 2.5 0 0 0 12.5 3h-7A2.5 2.5 0 0 0 3 5.5v7A2.5 2.5 0 0 0 5.5 15"/></svg>',
  dup: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="4" width="11" height="11" rx="2.5"/><path d="M9 20h9a2 2 0 0 0 2-2V9"/></svg>',
  move: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 3v18M3 12h18"/><path d="m8 7 4-4 4 4M8 17l4 4 4-4"/></svg>',
  assign: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="8" r="3.4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>',
  state: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
  del: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  view: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="7" rx="2"/><rect x="14" y="15" width="7" height="5" rx="2"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8 2 2-2 2 2 2-3 3-2-2-2 2"/></svg>',
  log: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 6h16M4 12h10M4 18h13"/></svg>'
};

function ctxClose() {
  if (!CTX.root) return;
  const r = CTX.root;
  CTX.root = null; CTX.stack = [];
  r.classList.remove('on');
  setTimeout(() => r.remove(), 120);
  document.removeEventListener('pointerdown', ctxOutside, true);
  window.removeEventListener('resize', ctxClose);
  window.removeEventListener('scroll', ctxClose, true);
}

function ctxOutside(e) {
  if (CTX.root && !CTX.root.contains(e.target)) ctxClose();
}

function ctxBuild(items, level) {
  const m = el('div', 'ctx' + (level ? ' ctx-sub' : ''));
  items.forEach((it, n) => {
    if (it.sep) { m.append(el('div', 'ctx-sep')); return; }
    const row = el('button', 'ctx-row' + (it.danger ? ' danger' : '') + (it.disabled ? ' is-off' : ''));
    row.dataset.n = n;
    row.innerHTML = '<span class="ctx-ic">' + (it.icon || '') + '</span>' +
      '<span class="ctx-lb">' + esc(it.label) + '</span>' +
      (it.sub ? '<span class="ctx-arrow">›</span>' : (it.shortcut ? '<span class="ctx-k">' + esc(it.shortcut) + '</span>' : ''));
    if (it.disabled) {
      row.title = it.reason || '';
      row.onclick = (e) => { e.stopPropagation(); if (it.reason) toast(it.reason); };
    } else if (it.sub) {
      row.onmouseenter = () => ctxSub(row, it.sub);
      row.onclick = (e) => { e.stopPropagation(); ctxSub(row, it.sub); };
    } else {
      row.onmouseenter = () => ctxClearSub();
      row.onclick = (e) => { e.stopPropagation(); ctxClose(); setTimeout(() => it.run && it.run(), 10); };
    }
    m.append(row);
  });
  return m;
}

let ctxSubTimer = null;
function ctxClearSub() {
  clearTimeout(ctxSubTimer);
  const old = CTX.root && CTX.root.querySelector('.ctx-sub');
  if (old) old.remove();
  if (CTX.root) CTX.root.querySelectorAll('.ctx-row.open').forEach(r => r.classList.remove('open'));
}

function ctxSub(row, items) {
  clearTimeout(ctxSubTimer);
  ctxSubTimer = setTimeout(() => {
    if (!CTX.root) return;
    const old = CTX.root.querySelector('.ctx-sub');
    if (old) old.remove();
    CTX.root.querySelectorAll('.ctx-row.open').forEach(r => r.classList.remove('open'));
    row.classList.add('open');
    const sub = ctxBuild(items, 1);
    CTX.root.append(sub);
    const rr = row.getBoundingClientRect(), cr = CTX.root.getBoundingClientRect();
    const sh = sub.offsetHeight, sw = sub.offsetWidth;
    let left = cr.left - sw - 6;
    if (left < 8) left = cr.right + 6;
    let top = rr.top - 6;
    if (top + sh > window.innerHeight - 8) top = Math.max(8, window.innerHeight - sh - 8);
    sub.style.left = left + 'px';
    sub.style.top = top + 'px';
  }, 130);
}

function ctxOpen(items, x, y) {
  ctxClose();
  const root = el('div', 'ctx-root');
  const menu = ctxBuild(items, 0);
  root.append(menu);
  document.body.append(root);
  CTX.root = root;
  CTX.i = -1;
  // measure, then place: flip left/up when the pointer is near an edge
  const w = menu.offsetWidth, h = menu.offsetHeight;
  let left = x, top = y;
  if (left + w > window.innerWidth - 8) left = Math.max(8, x - w);
  if (top + h > window.innerHeight - 8) top = Math.max(8, y - h);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  requestAnimationFrame(() => { root.classList.add('on'); menu.style.transformOrigin = (top < y ? 'bottom' : 'top') + ' ' + (left < x ? 'right' : 'left'); });
  document.addEventListener('pointerdown', ctxOutside, true);
  window.addEventListener('resize', ctxClose);
  window.addEventListener('scroll', ctxClose, true);
}

function ctxRows() { return CTX.root ? [...CTX.root.querySelectorAll('.ctx:not(.ctx-sub) > .ctx-row')] : []; }

document.addEventListener('keydown', (e) => {
  if (!CTX.root) return;
  const rows = ctxRows();
  if (!rows.length) return;
  if (e.key === 'Escape') { e.preventDefault(); ctxClose(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); CTX.i = (CTX.i + 1) % rows.length; rows.forEach((r, n) => r.classList.toggle('on', n === CTX.i)); return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); CTX.i = (CTX.i - 1 + rows.length) % rows.length; rows.forEach((r, n) => r.classList.toggle('on', n === CTX.i)); return; }
  if (e.key === 'Enter' && CTX.i >= 0) { e.preventDefault(); rows[CTX.i].click(); }
}, true);

/* ---------- actions ---------- */
const projLink = () => location.origin + location.pathname + '#/p/' + (S.project ? S.project.slug : '');
function copyText(t, okMsg) {
  const done = () => toast(okMsg || 'اتنسخ');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).then(done).catch(() => toast('النسخ مش مسموح في المتصفح ده'));
  } else {
    const ta = el('textarea'); ta.value = t; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch { toast('النسخ مش مسموح في المتصفح ده'); }
    ta.remove();
  }
}

async function quickRename(taskId, current) {
  const v = prompt('اسم المهمة:', current || '');
  if (v == null || !v.trim() || v === current) return;
  const before = current;
  try {
    await api('/rest/v1/tasks?id=eq.' + taskId, { method: 'PATCH', body: JSON.stringify({ title: v.trim() }) });
  } catch (e) { toast(failMsg(e)); return; }
  if (typeof histPush === 'function') histPush({
    label: 'تعديل اسم مهمة',
    undo: async () => { await api('/rest/v1/tasks?id=eq.' + taskId, { method: 'PATCH', body: JSON.stringify({ title: before }) }); await afterWrite(); },
    redo: async () => { await api('/rest/v1/tasks?id=eq.' + taskId, { method: 'PATCH', body: JSON.stringify({ title: v.trim() }) }); await afterWrite(); }
  });
  await afterWrite();
  toast('اتعدّل');
}

async function duplicateTask(card) {
  const t = (S.tasks || []).find(x => x.id === card.dataset.task);
  if (!t) return;
  const row = { project_id: t.project_id, title: t.title + ' (نسخة)', body: t.body, status: 'open', priority: t.priority, assignee_id: t.assignee_id, item_id: t.item_id };
  try { const made = await api('/rest/v1/tasks', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([row]) }); if (made && made[0] && typeof logEvent === 'function') logEvent(made[0].id, 'created', { title: made[0].title }); } catch (e) { toast(failMsg(e)); return; }
  await afterWrite();
  toast('اتعملت نسخة');
}

function taskMenu(card) {
  const t = (S.tasks || []).find(x => x.id === card.dataset.task);
  const members = (S.members || []);
  const projects = (S.projects || []);
  return [
    { label: 'افتح المهمة', icon: CI.open, shortcut: '↵', run: () => { S.tab = 'tasks'; render(); } },
    { label: 'تعديل سريع', icon: CI.edit, shortcut: 'F2', run: () => quickRename(card.dataset.task, t && t.title) },
    { sep: true },
    { label: 'نسخ الرابط', icon: CI.link, run: () => copyText(projLink() + '/tasks', 'اتنسخ لينك المشروع') },
    { label: 'نسخ عنوان المهمة', icon: CI.copy, run: () => copyText(t ? t.title : '', 'اتنسخ العنوان') },
    { label: 'تكرار', icon: CI.dup, run: () => duplicateTask(card) },
    { sep: true },
    { label: 'تغيير الحالة', icon: CI.state, sub: ['open', 'in_progress', 'blocked', 'review', 'done'].map(s => ({ label: statusLabel(s), run: () => bulkApply('status', s, [card]) })) },
    { label: 'إسناد إلى', icon: CI.assign, sub: members.length ? members.map(m => ({ label: m.display_name + (m.kind === 'agent' ? ' · AI' : ''), run: () => bulkApply('assign', m.id, [card]) })) : [{ label: 'مفيش أعضاء', disabled: true, reason: 'المشروع مفيهوش أعضاء غيرك' }] },
    { label: 'نقل لمشروع', icon: CI.move, sub: projects.length ? projects.map(p => ({ label: p.name, run: () => bulkApply('move', p.id, [card]) })) : [{ label: 'مفيش مشاريع', disabled: true, reason: 'معندكش مشاريع تانية' }] },
    { sep: true },
    { label: 'حذف', icon: CI.del, danger: true, shortcut: 'Del', run: () => bulkDelete([card], []) }
  ];
}

function noteMenu(card) {
  const n = (S.notes || []).find(x => x.id === card.dataset.note);
  return [
    { label: 'نسخ النص', icon: CI.copy, run: () => copyText(n ? n.body : '', 'اتنسخ النص') },
    { label: 'تكرار النوتة', icon: CI.dup, run: async () => {
        try { await api('/rest/v1/notes', { method: 'POST', body: JSON.stringify([{ project_id: S.project.id, body: (n ? n.body : '') + ' (نسخة)', color: n && n.color, x: (n && n.x || 0) + 24, y: (n && n.y || 0) + 24, created_by: S.me.id }]) }); } catch (e) { toast(failMsg(e)); return; }
        await afterWrite();
      } },
    { sep: true },
    { label: 'حذف النوتة', icon: CI.del, danger: true, shortcut: 'Del', run: () => bulkDelete([], [card]) }
  ];
}

function boardMenu() {
  return [
    { label: 'إنشاء مهمة', icon: CI.plus, shortcut: 'N', run: () => { S.tab = 'tasks'; render(); setTimeout(() => document.querySelector('[data-go="task"]')?.click(), 80); } },
    { label: 'إنشاء وكيل', icon: CI.plus, run: () => { S.view = 'agents'; render(); setTimeout(() => document.querySelector('[data-go="agent"]')?.click(), 80); } },
    { label: 'إنشاء مشروع', icon: CI.plus, run: () => { S.view = 'projects'; render(); setTimeout(() => document.getElementById('npBtn')?.click(), 80); } },
    { sep: true },
    { label: 'تبديل الفيو', icon: CI.view, sub: [['canvas', 'الكانبس'], ['items', 'البنود'], ['tasks', 'المهام'], ['activity', 'النشاط'], ['members', 'الأعضاء']].map(([t, l]) => ({ label: l, run: () => { S.tab = t; history.replaceState(null, '', '#/p/' + S.project.slug + (t === 'canvas' ? '' : '/' + t)); render(); } })) },
    { label: 'لصق', icon: CI.copy, run: async () => {
        let text = '';
        try { text = await navigator.clipboard.readText(); } catch { toast('المتصفح مش سامح باللصق — الصق بإيدك'); return; }
        if (!text || !text.trim()) { toast('الكليبورد فاضي'); return; }
        try { await api('/rest/v1/notes', { method: 'POST', body: JSON.stringify([{ project_id: S.project.id, body: text.slice(0, 800), created_by: S.me.id }]) }); } catch (e) { toast(failMsg(e)); return; }
        await afterWrite(); toast('اتلزقت نوتة');
      } },
    { label: 'تحديث', icon: CI.refresh, shortcut: 'R', run: async () => { try { await refreshProject(); } catch { } render(); toast('اتحدّث'); } }
  ];
}

function memberMenu(rowEl) {
  const id = rowEl.dataset.spot || rowEl.dataset.delAgent || rowEl.dataset.runlog;
  const m = (S.members || []).find(x => x.id === id) || (S.agents || []).find(x => x.id === id);
  if (!m) return null;
  const items = [
    { label: 'افتح بروفايله', icon: CI.open, run: () => startSpot(m) },
    { label: 'منشن', icon: CI.assign, shortcut: '@', run: () => { const box = document.querySelector('#commentBox,textarea'); if (box) { box.focus(); box.value += '@' + m.handle + ' '; } else copyText('@' + m.handle, 'اتنسخ المنشن'); } },
    { label: 'نسخ المعرّف', icon: CI.copy, run: () => copyText('@' + m.handle, 'اتنسخ المعرّف') }
  ];
  if (m.kind === 'agent') {
    items.push({ sep: true });
    items.push({ label: 'سجل التشغيل', icon: CI.log, run: () => openRunLog(m) });
    items.push({ label: 'تجديد المفتاح', icon: CI.key, run: () => { S.view = 'agents'; render(); setTimeout(() => document.querySelector('[data-rotate="' + m.id + '"]')?.click(), 80); } });
    items.push({ label: 'إلغاء المفتاح', icon: CI.key, danger: true, run: () => { S.view = 'agents'; render(); setTimeout(() => document.querySelector('[data-revoke="' + m.id + '"]')?.click(), 80); } });
    items.push({ label: 'حذف الوكيل', icon: CI.del, danger: true, run: () => { S.view = 'agents'; render(); setTimeout(() => { const b = document.querySelector('[data-del-agent="' + m.id + '"]'); if (b) deleteAgent(b); }, 80); } });
  } else {
    items.push({ sep: true });
    items.push({ label: 'نسخ الإيميل', icon: CI.copy, disabled: !m.email, reason: 'المستخدم ده مش حاطط إيميل', run: () => copyText(m.email, 'اتنسخ الإيميل') });
  }
  return items;
}

/* right click */
document.addEventListener('contextmenu', (e) => {
  const t = e.target;
  const taskCard = t.closest && t.closest('.card-abs[data-task]');
  const noteCard = t.closest && t.closest('.card-abs[data-note]');
  const member = t.closest && t.closest('.member-card, .item-card[data-agent-row], .item-card');
  const board = t.closest && t.closest('#canvasWrap');
  let items = null;
  if (taskCard) items = taskMenu(taskCard);
  else if (noteCard) items = noteMenu(noteCard);
  else if (member && memberMenu(member)) items = memberMenu(member);
  else if (board && S.project) items = boardMenu();
  if (!items) return;
  e.preventDefault();
  ctxOpen(items, e.clientX, e.clientY);
});

/* long press → the same menu as a sheet */
let lpTimer = null, lpStart = null;
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const t = e.target;
  const card = t.closest && t.closest('.card-abs[data-task], .card-abs[data-note], .member-card');
  if (!card) return;
  lpStart = { x: e.clientX, y: e.clientY, card };
  clearTimeout(lpTimer);
  lpTimer = setTimeout(() => {
    const items = card.dataset.task ? taskMenu(card) : card.dataset.note ? noteMenu(card) : memberMenu(card);
    if (items) { ctxOpen(items, Math.min(lpStart.x, window.innerWidth - 220), Math.min(lpStart.y, window.innerHeight - 260)); CTX.root.classList.add('sheet'); }
  }, 480);
}, true);
document.addEventListener('pointermove', (e) => {
  if (!lpStart) return;
  if (Math.abs(e.clientX - lpStart.x) > 8 || Math.abs(e.clientY - lpStart.y) > 8) { clearTimeout(lpTimer); lpStart = null; }
}, true);
document.addEventListener('pointerup', () => { clearTimeout(lpTimer); lpStart = null; }, true);


/* the shortcuts the menu shows are real keys, bound here */
document.addEventListener('keydown', (e) => {
  const typing = e.target && (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '') || e.target.isContentEditable);
  if (typing || CTX.root) return;
  const sel = (typeof CANVAS !== 'undefined' && CANVAS.sel) ? [...CANVAS.sel] : [];
  if (e.key === 'F2' && sel.length === 1 && sel[0].dataset.task) {
    e.preventDefault();
    const t = (S.tasks || []).find(x => x.id === sel[0].dataset.task);
    quickRename(sel[0].dataset.task, t && t.title);
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
    e.preventDefault();
    bulkDelete(sel.filter(c => c.dataset.task), sel.filter(c => c.dataset.note));
    return;
  }
  if ((e.key === 'n' || e.key === 'N') && S.project && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    S.tab = 'tasks'; render();
    setTimeout(() => document.querySelector('[data-go="task"]')?.click(), 80);
    return;
  }
  if ((e.key === 'r' || e.key === 'R') && S.project && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    Promise.resolve(refreshProject()).then(() => render()).catch(() => render());
  }
});
