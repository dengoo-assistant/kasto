/* Kasto views — the same project as a board, a list, a timeline or a calendar,
   plus an activity feed that shows what actually changed. */

const VIEWS = [['board', 'بورد'], ['list', 'ليست'], ['timeline', 'تايم لاين'], ['calendar', 'كالندر'], ['today', 'النهاردة']];

function viewMode() { try { return localStorage.getItem('kasto.view') || 'board'; } catch { return 'board'; } }
function setViewMode(m) {
  try { localStorage.setItem('kasto.view', m); } catch { }
  render();
}

/* ---------- saved views: a filter set plus the view it belongs to ----------
   Kept per project on this device through one adapter, so a table can replace it later. */
const SAVED = {
  K: 'kasto-views',
  all() { try { return JSON.parse(localStorage.getItem(this.K) || '{}') || {}; } catch { return {}; } },
  proj() { return ((S.project && S.project.id) || 'none'); },
  list() { return (this.all()[this.proj()] || []).slice(); },
  add(v) {
    const a = this.all(), pr = a[this.proj()] || [];
    pr.push({ id: 'vw-' + Date.now().toString(36), ...v });
    a[this.proj()] = pr;
    try { localStorage.setItem(this.K, JSON.stringify(a)); } catch { }
    return pr;
  },
  remove(id) {
    const a = this.all();
    a[this.proj()] = (a[this.proj()] || []).filter(x => x.id !== id);
    try { localStorage.setItem(this.K, JSON.stringify(a)); } catch { }
  },
};
window.SAVED = SAVED;

function currentFilters() {
  const f = {};
  ['status', 'sev', 'area', 'kind', 'tag'].forEach(k => { if (ITEMS[k]) f[k] = ITEMS[k]; });
  if (ITEMS.deliver) f.deliver = true;
  // a saved view of the tasks tab carries its own filters, not just the view name
  if (typeof TF !== 'undefined') {
    const t = {};
    ['q', 'who', 'st', 'due'].forEach(k => { if (TF[k]) t[k] = TF[k]; });
    if (Object.keys(t).length) f.tasks = t;
  }
  return f;
}

function applySaved(v) {
  ['status', 'sev', 'area', 'kind', 'tag'].forEach(k => { ITEMS[k] = (v.filters && v.filters[k]) || null; });
  ITEMS.deliver = !!(v.filters && v.filters.deliver);
  if (typeof TF !== 'undefined') {
    const t = (v.filters && v.filters.tasks) || {};
    TF.q = t.q || ''; TF.who = t.who || ''; TF.st = t.st || ''; TF.due = t.due || '';
    if (typeof applyTaskFilters === 'function') applyTaskFilters(false);
  }
  setViewMode(v.view || 'board');
}

/* the saved-views strip: same control wherever a view can be switched */
function savedViewsStrip() {
  const wrap = el('div', 'vs-strip');
  const saved = (typeof SAVED !== 'undefined') ? SAVED.list() : [];
  wrap.innerHTML = '<button class="vs-save" data-vsave="1" title="احفظ العرض والفلاتر الحالية">+ حفظ عرض</button>' +
    (saved.length ? saved.map(v => '<span class="vs-chip" data-vapply="' + v.id + '">' + esc(v.name || 'عرض') +
      '<button class="vs-x" data-vdel="' + v.id + '" title="امسح">×</button></span>').join('') : '');
  wrap.querySelectorAll('[data-vapply]').forEach(b => b.onclick = (e) => {
    if (e.target.closest('[data-vdel]')) return;
    const v = SAVED.list().find(x => x.id === b.dataset.vapply);
    if (v) { applySaved(v); toast('العرض: ' + (v.name || '')); }
  });
  wrap.querySelectorAll('[data-vdel]').forEach(b => b.onclick = (e) => {
    e.stopPropagation(); SAVED.remove(b.dataset.vdel); render(); toast('العرض اتمسح');
  });
  const sv = wrap.querySelector('[data-vsave]');
  if (sv) sv.onclick = () => saveViewDialog();
  return wrap;
}

function saveViewDialog() {
  openModal('<h2>حفظ العرض</h2><p class="muted">بيتحفظ العرض الحالي مع الفلاتر اللي مفتوحة دلوقتي.</p>' +
    '<div class="form-grid"><label>اسم العرض<input id="vwName" placeholder="مثال: أخطائي المفتوحة" maxlength="30"></label></div>' +
    '<div class="actions"><button class="btn primary" id="vwOk">احفظ</button><button class="btn ghost" id="vwNo">إلغاء</button></div>');
  document.querySelector('#vwNo').onclick = closeModal;
  document.querySelector('#vwOk').onclick = () => {
    const name = (document.querySelector('#vwName').value || '').trim() || 'عرض';
    SAVED.add({ name, view: viewMode(), filters: currentFilters() });
    closeModal(); render(); toast('العرض اتحفظ: ' + name);
  };
}

function viewSwitch() {
  const wrap = el('div', 'view-switch');
  const cur = viewMode();
  const saved = (typeof SAVED !== 'undefined') ? SAVED.list() : [];
  wrap.innerHTML = VIEWS.map(([k, l]) => '<button data-vm="' + k + '" class="' + (k === cur ? 'on' : '') + '">' + l + '</button>').join('') +
    '<span class="vs-sep"></span>' +
    '<button class="vs-save" data-vsave="1" title="احفظ العرض والفلاتر الحالية">+ حفظ</button>' +
    (saved.length ? saved.map(v => '<span class="vs-chip" data-vapply="' + v.id + '">' + (v.name || 'عرض') + '<button class="vs-x" data-vdel="' + v.id + '" title="امسح">×</button></span>').join('') : '');
  // the board's clock: everything tracked on this project, live while a timer runs
  if (typeof TIMER !== 'undefined') {
    const t = el('span', 'vs-time');
    t.title = 'إجمالي الوقت المسجل على البورد';
    t.innerHTML = '<span class="vs-time-ic">⏱</span><b>' + clock(TIMER.projectTotal()) + '</b>';
    wrap.append(t);
    clearInterval(window.__vsTick);
    window.__vsTick = setInterval(() => {
      const b = t.querySelector('b');
      if (!b || !t.isConnected) { clearInterval(window.__vsTick); return; }
      b.textContent = clock(TIMER.projectTotal());
    }, 5000);
  }
  wrap.querySelectorAll('[data-vm]').forEach(b => b.onclick = () => setViewMode(b.dataset.vm));
  wrap.querySelectorAll('[data-vapply]').forEach(b => b.onclick = (e) => {
    if (e.target.closest('[data-vdel]')) return;
    const v = SAVED.list().find(x => x.id === b.dataset.vapply);
    if (v) { applySaved(v); toast('العرض: ' + (v.name || '')); }
  });
  wrap.querySelectorAll('[data-vdel]').forEach(b => b.onclick = (e) => {
    e.stopPropagation(); SAVED.remove(b.dataset.vdel); render(); toast('العرض اتمسح');
  });
  const sv = wrap.querySelector('[data-vsave]');
  if (sv) sv.onclick = () => saveViewDialog();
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

/* ---------- today: what is late, what is due today, what is coming ---------- */
function renderToday(host, tasks) {
  const now = new Date();
  const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  const week = new Date(now.getTime() + 7 * 864e5);
  const mine = (t) => S.me && ((t.assignee && t.assignee.id) || t.assignee_id) === S.me.id;
  const open = tasks.filter(t => t.status !== 'done');
  const late = open.filter(t => t.due_at && new Date(t.due_at) < now);
  const today = open.filter(t => t.due_at && new Date(t.due_at) >= now && new Date(t.due_at) <= endToday);
  const soon = open.filter(t => t.due_at && new Date(t.due_at) > endToday && new Date(t.due_at) <= week);
  const none = open.filter(t => !t.due_at);
  const groups = [
    ['متأخرة', late, 'bad'],
    ['النهاردة', today, 'warn'],
    ['خلال الأسبوع', soon, 'info'],
    ['من غير استحقاق', none.slice(0, 8), ''],
  ];
  host.innerHTML = '<div class="today-h"><b>' + (S.me ? esc(S.me.display_name) : '') + ' · النهاردة</b>' +
    '<span class="muted">' + now.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }) + '</span>' +
    '<span class="today-mine">' + late.filter(mine).length + ' متأخرة عليك · ' + today.filter(mine).length + ' النهاردة</span></div>' +
    groups.map(([label, list, cls]) => list.length ? '<div class="today-g ' + cls + '"><div class="today-gh">' + label +
      '<span class="today-n">' + list.length + '</span></div>' + list.map(t => {
        const isMine = mine(t);
        return '<div class="today-row' + (isMine ? ' mine' : '') + '" data-today="' + esc(t.id) + '">' +
          '<span class="today-t">' + esc(t.title) + '</span>' +
          (t.assignee ? '<span class="today-a">' + esc(t.assignee.display_name) + '</span>' : '<span class="today-a muted">مش متكلّف</span>') +
          '<span class="today-d">' + esc(dueLabel(t.due_at, t.status)) + '</span></div>';
      }).join('') + '</div>' : '').join('') +
    (!late.length && !today.length && !soon.length ? '<div class="empty"><h3>مفيش حاجة مستحقة</h3><p>يومك فاضي — راجع «من غير استحقاق» تحت.</p></div>' : '');
  host.querySelectorAll('[data-today]').forEach(r => r.onclick = () => { if (typeof openTask === 'function') openTask(r.dataset.today); });
}

function renderAltView(mode) {
  const host = el('div', 'alt-view ' + mode);
  const tasks = projectTasks();
  if (mode === 'today') { renderToday(host, tasks); return host; }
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
    const pctOf = (ms) => Math.max(0, Math.min(100, ((ms - min) / span) * 100));
    dated.forEach(t => {
      const dueMs = new Date(t.due_at || t.created_at).getTime();
      const duePct = pctOf(dueMs);
      const late = t.due_at && t.status !== 'done' && dueMs < Date.now();
      /* a start date turns the marker into a real span. a start after the due date is not a
         span, it is a mistake: the bar falls back to a marker instead of drawing backwards. */
      const startMs = t.start_at ? new Date(t.start_at).getTime() : null;
      const hasSpan = startMs != null && !isNaN(startMs) && startMs <= dueMs;
      const startPct = hasSpan ? pctOf(startMs) : duePct;
      const row = el('div', 'tl-row' + (late ? ' late' : ''));
      row.dataset.tid = t.id;
      /* a span is placed with physical left/width: the axis reads right to left, so the
         due end is on the left and the bar covers start..due. a same-day span keeps a
         visible minimum width instead of collapsing to a line. */
      const barStyle = hasSpan
        ? 'left:' + (100 - duePct).toFixed(2) + '%;width:' + Math.max(duePct - startPct, 1.2).toFixed(2) + '%;inset-inline-start:auto'
        : 'inset-inline-start:clamp(0px,calc(' + duePct.toFixed(2) + '% - 28px),calc(100% - 58px))';
      row.innerHTML = '<span class="tl-lb" title="' + esc(t.title) + '">' + esc(t.title) + '</span>' +
        '<span class="tl-track"><span class="tl-bar st-' + esc(t.status) + (hasSpan ? ' span' : '') + '" data-pct="' + duePct.toFixed(4) + '" data-span="' + (hasSpan ? '1' : '') + '" style="' + barStyle + '"></span></span>' +
        '<span class="tl-when">' + esc(dueLabel(t.due_at || t.created_at, t.status)) + '</span>';
      body.append(row);
    });
    lanes.append(body);
    host.append(lanes);
    wireTimelineDrag(body, min, span);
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
    cell.dataset.day = String(d);
    const items = byDay.get(d) || [];
    cell.innerHTML = '<span class="cal-n">' + d + '</span>' + items.slice(0, 3).map(t =>
      '<span class="cal-chip st-' + esc(t.status) + '" data-task="' + esc(t.id) + '" title="' + esc(t.title) + '">' + esc(short(t.title, 20)) + '</span>').join('') +
      (items.length > 3 ? '<span class="cal-more">+' + (items.length - 3) + '</span>' : '');
    grid.append(cell);
  }
  wireCalDrag(grid, y, m);
  cal.append(grid);
  host.append(cal);
  return host;
}


/* ---------- calendar: drag a chip to another day ----------
   The due date moves only when the server gives the row back; a refused write puts the chip
   where it was and says so. Pointer events, so the same code works with a finger and a mouse. */
let CAL_DRAG = null;
let CAL_WIRED = false;

function wireCalDrag(root, y, m) {
  root.querySelectorAll('.cal-chip[data-task]').forEach(chip => {
    chip.addEventListener('pointerdown', ev => {
      const t = (S.tasks || []).find(x => x.id === chip.dataset.task);
      if (!t) return;
      ev.preventDefault();
      CAL_DRAG = { t, chip, x0: ev.clientX, y0: ev.clientY, moved: false };
      try { chip.setPointerCapture(ev.pointerId); } catch { }
      chip.classList.add('dragging');
    });
  });
  if (CAL_WIRED) return;
  CAL_WIRED = true;
  const cellAt = (x, yy) => {
    const e = document.elementFromPoint(x, yy);
    const c = e && e.closest ? e.closest('.cal-cell') : null;
    return c && !c.classList.contains('is-empty') ? c : null;
  };
  const paintDrop = (c) => {
    document.querySelectorAll('.cal-cell.drop-ok').forEach(x => x.classList.remove('drop-ok'));
    if (c) c.classList.add('drop-ok');
  };
  document.addEventListener('pointermove', ev => {
    if (!CAL_DRAG) return;
    const dx = ev.clientX - CAL_DRAG.x0, dy = ev.clientY - CAL_DRAG.y0;
    if (!CAL_DRAG.moved && Math.abs(dx) + Math.abs(dy) > 6) CAL_DRAG.moved = true;
    if (!CAL_DRAG.moved) return;
    CAL_DRAG.chip.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    paintDrop(cellAt(ev.clientX, ev.clientY));
  });
  document.addEventListener('pointerup', async ev => {
    const d = CAL_DRAG; CAL_DRAG = null;
    if (!d) return;
    d.chip.style.transform = '';
    d.chip.classList.remove('dragging');
    const target = d.moved ? cellAt(ev.clientX, ev.clientY) : null;
    paintDrop(null);
    if (!target) return;
    const day = Number(target.dataset.day);
    const old = d.t.due_at ? new Date(d.t.due_at) : new Date();
    const next = new Date(old.getFullYear(), old.getMonth(), day, old.getHours(), old.getMinutes(), 0, 0);
    /* the calendar shows one month: moving across a month boundary is a different gesture */
    if (next.getMonth() !== old.getMonth()) {
      const now2 = new Date();
      next.setFullYear(now2.getFullYear(), now2.getMonth(), day);
    }
    if (d.t.due_at && next.toDateString() === old.toDateString()) return;
    const prev = d.t.due_at;
    d.t.due_at = next.toISOString();
    if (window.__repaintTasks) window.__repaintTasks();
    try {
      await apiWrite('/rest/v1/tasks?id=eq.' + encodeURIComponent(d.t.id), { method: 'PATCH', body: JSON.stringify({ due_at: d.t.due_at }) });
      toast('اتنقلت لـ ' + day);
    } catch (e) {
      d.t.due_at = prev;
      if (window.__repaintTasks) window.__repaintTasks();
      toast('مقدرتش أنقلها: ' + e.message);
    }
  });
}


/* ---------- timeline: drag a bar sideways to move its due date ----------
   The axis is right to left, so dragging left lands later. The date snaps to a whole day,
   and the bar only stays moved when the server hands the row back. */
let TL_DRAG = null;
let TL_WIRED = false;

function wireTimelineDrag(body, min, span) {
  /* dragging a marker moves the due date. dragging a span by its middle moves both dates and
     keeps the length; dragging it by an edge changes that edge only. The pointer position on
     the track decides the day, so the result does not depend on where inside the bar you grabbed. */
  const dayMs = 86400000;
  const pctAt = (track, clientX) => {
    const r = track.getBoundingClientRect();
    if (!r.width) return null;
    return Math.max(0, Math.min(100, (1 - (clientX - r.left) / r.width) * 100));
  };
  const dayOf = (pct, mn, sp) => Math.round((mn + (pct / 100) * sp) / dayMs) * dayMs;
  body.querySelectorAll('.tl-bar').forEach(bar => {
    bar.style.cursor = 'grab';
    bar.addEventListener('pointerdown', ev => {
      const row = bar.closest('.tl-row');
      const t = (S.tasks || []).find(x => x.id === row.dataset.tid);
      const track = bar.parentElement;
      if (!t || !track) return;
      ev.preventDefault();
      const isSpan = bar.dataset.span === '1';
      const r = bar.getBoundingClientRect();
      /* right side is the start of the span on a right-to-left axis, left side is the due end */
      const zone = Math.min(12, r.width * 0.3);
      const edge = isSpan && Math.abs(ev.clientX - r.right) <= zone ? 'start'
        : isSpan && Math.abs(ev.clientX - r.left) <= zone ? 'end' : (isSpan ? 'move' : 'due');
      TL_DRAG = { t, bar, track, mode: edge, moved: false, preview: null, min, span };
      try { bar.setPointerCapture(ev.pointerId); } catch { }
      bar.classList.add('dragging');
    });
  });
  if (TL_WIRED) return;
  TL_WIRED = true;
  document.addEventListener('pointermove', ev => {
    if (!TL_DRAG) return;
    const d = TL_DRAG;
    d.moved = true;
    const pct = pctAt(d.track, ev.clientX);
    if (pct == null) return;
    d.preview = pct;
  });
  document.addEventListener('pointerup', async ev => {
    const d = TL_DRAG; TL_DRAG = null;
    if (!d) return;
    d.bar.classList.remove('dragging');
    if (!d.moved || d.preview == null) return;
    const t = d.t;
    const day = new Date(dayOf(d.preview, d.min, d.span));
    const prev = { start_at: t.start_at, due_at: t.due_at };
    const patch = {};
    const base = t.due_at ? new Date(t.due_at) : new Date();
    day.setHours(base.getHours(), base.getMinutes(), 0, 0);
    if (d.mode === 'start') {
      if (t.due_at && day > new Date(t.due_at)) return toast('البداية بعد الاستحقاق — مش هينفع');
      patch.start_at = day.toISOString();
    } else if (d.mode === 'end') {
      if (t.start_at && day < new Date(t.start_at)) return toast('الاستحقاق قبل البداية — مش هينفع');
      patch.due_at = day.toISOString();
    } else if (d.mode === 'move' && t.start_at && t.due_at) {
      const len = new Date(t.due_at) - new Date(t.start_at);
      patch.start_at = day.toISOString();
      patch.due_at = new Date(day.getTime() + len).toISOString();
    } else {
      patch.due_at = day.toISOString();
    }
    Object.assign(t, patch);
    if (window.__repaintTasks) window.__repaintTasks();
    try {
      await apiWrite('/rest/v1/tasks?id=eq.' + encodeURIComponent(t.id), { method: 'PATCH', body: JSON.stringify(patch) });
      toast('اتحفظ');
    } catch (e) {
      Object.assign(t, prev);
      if (window.__repaintTasks) window.__repaintTasks();
      toast('مقدرتش أحفظ: ' + e.message);
    }
  });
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
