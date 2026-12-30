/* Kasto room — the review room: items, notes with replies, live activity, presence. */

const ROOM = {
  q: '', status: '', sev: '', area: '', kind: '',
  sel: null,            // selected item id
  notes: [],            // project notes with author + replies
  feed: [],             // activity rows, newest first
  here: new Map(),      // presence: profile id -> {name, kind, itemId, at}
  ch: null,
  live: false
};

/* ---------- data ---------- */
async function loadRoom() {
  const p = S.project; if (!p) return;
  const [notes, events, tasks] = await Promise.all([
    api('/rest/v1/notes?select=*,author:author_id(id,display_name,handle,kind),replies:note_replies(*,author:author_id(id,display_name,handle,kind))&project_id=eq.' + p.id + '&order=created_at.desc&limit=200&note_replies.order=created_at.asc'),
    api('/rest/v1/item_events?select=*,actor:actor_id(id,display_name,kind)&order=created_at.desc&limit=60'),
    api('/rest/v1/tasks?select=id,title,status,created_at,assignee:assignee_id(id,display_name,kind)&project_id=eq.' + p.id + '&order=created_at.desc&limit=30')
  ]);
  ROOM.notes = notes || [];
  const itemTitle = new Map(S.items.map(i => [i.id, i]));
  ROOM.feed = [
    ...(notes || []).map(n => ({ at: n.created_at, kind: 'note', who: n.author, body: n.body, item: itemTitle.get(n.item_id) || null, note: n })),
    ...(notes || []).flatMap(n => (n.replies || []).map(r => ({ at: r.created_at, kind: 'reply', who: r.author, body: r.body, item: itemTitle.get(n.item_id) || null, note: n }))),
    ...(tasks || []).map(t => ({ at: t.created_at, kind: 'task', who: t.assignee, body: t.title, item: null, task: t })),
    ...(events || []).map(e => ({ at: e.created_at, kind: 'event', who: e.actor, body: (e.type || '') + (e.payload && e.payload.to ? ' → ' + e.payload.to : ''), item: null }))
  ].filter(x => x.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 80);
}

/* ---------- realtime ---------- */
function roomSubscribe() {
  if (ROOM.ch || !S.project || !window.supabase) return;
  try {
    const client = window.supabase.createClient(CFG.url, CFG.anon, {
      global: { headers: { authorization: 'Bearer ' + (S.session ? S.session.access_token : CFG.anon) } },
      realtime: { params: { eventsPerSecond: 5 } }
    });
    const ch = client.channel('room:' + S.project.id, { config: { presence: { key: S.me ? S.me.id : 'anon' } } });

    ch.on('presence', { event: 'sync' }, () => {
      ROOM.here = new Map();
      const state = ch.presenceState();
      Object.values(state).forEach(list => (list || []).forEach(p => {
        if (p && p.id) ROOM.here.set(p.id, { name: p.name || '؟', kind: p.kind || 'human', itemId: p.itemId || null, at: p.at });
      }));
      paintPresence();
    });

    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: 'project_id=eq.' + S.project.id }, () => { refreshRoom(); });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'note_replies' }, () => { refreshRoom(); });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: 'project_id=eq.' + S.project.id }, () => { refreshRoom(); });

    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        ROOM.live = true;
        paintLive();
        await ch.track({ id: S.me ? S.me.id : 'anon', name: S.me ? S.me.display_name : '؟', kind: S.me ? S.me.kind : 'human', itemId: ROOM.sel, at: Date.now() });
      }
    });
    ROOM.ch = ch;
  } catch (e) { ROOM.live = false; paintLive(); }
}

function roomUnsubscribe() {
  if (ROOM.ch) { try { ROOM.ch.unsubscribe(); } catch (e) {} ROOM.ch = null; ROOM.live = false; ROOM.here = new Map(); }
}

function roomTrack(itemId) {
  if (!ROOM.ch) return;
  try { ROOM.ch.track({ id: S.me ? S.me.id : 'anon', name: S.me ? S.me.display_name : '؟', kind: S.me ? S.me.kind : 'human', itemId: itemId, at: Date.now() }); } catch (e) {}
}

let roomRefreshTimer = null;
function refreshRoom() {
  clearTimeout(roomRefreshTimer);
  roomRefreshTimer = setTimeout(async () => {
    await loadRoom();
    const v = $('#view'); if (!v || S.tab !== 'room') return;
    const sel = ROOM.sel;
    v.innerHTML = ''; renderRoom(v);
    if (sel) paintItem(sel);
  }, 350);
}

/* ---------- render ---------- */
function renderRoom(v) {
  const wrap = el('div', 'room');

  /* filters + list */
  const left = el('div', 'room-left');
  const bar = el('div', 'room-bar');
  bar.innerHTML =
    '<input id="rq" type="search" placeholder="دوّر في البنود…" value="' + esc(ROOM.q) + '" aria-label="بحث في البنود">' +
    '<select id="rStatus" aria-label="الحالة"><option value="">كل الحالات</option>' + ['جديد', 'اتحلت', 'إعادة اختبار'].map(s => '<option' + (ROOM.status === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select>' +
    '<select id="rSev" aria-label="الخطورة"><option value="">كل الخطورات</option>' + ['عالي', 'متوسط', 'منخفض'].map(s => '<option' + (ROOM.sev === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select>' +
    '<select id="rArea" aria-label="المكان"><option value="">الموقع والداشبورد</option><option value="site"' + (ROOM.area === 'site' ? ' selected' : '') + '>الموقع</option><option value="dash"' + (ROOM.area === 'dash' ? ' selected' : '') + '>الداشبورد</option></select>';
  left.append(bar);

  const rows = roomFiltered();
  const count = el('div', 'room-count muted');
  count.textContent = rows.length + ' بند من ' + S.items.length;
  left.append(count);

  const list = el('div', 'room-list');
  if (!rows.length) list.innerHTML = '<div class="empty"><h3>مفيش بنود بالفلتر ده</h3><p>جرّب تمسح الفلاتر.</p></div>';
  rows.slice(0, 150).forEach(i => {
    const n = ROOM.notes.filter(x => x.item_id === i.id).length;
    const d = el('button', 'ritem' + (ROOM.sel === i.id ? ' on' : ''));
    d.innerHTML =
      '<span class="ritem-num">' + esc(i.num || '—') + '</span>' +
      '<span class="ritem-main"><b>' + esc(i.title) + '</b>' +
      '<span class="ritem-meta"><span class="dot ' + sevClass(i.sev) + '"></span>' + esc(i.sev || '—') + ' · ' + esc(i.kind) + ' · ' + esc(i.status) + (n ? ' · <span class="nb">' + n + ' نوت</span>' : '') + '</span></span>' +
      (ROOM.here.size ? '<span class="ritem-here">' + [...ROOM.here.values()].filter(p => p.itemId === i.id).map(p => '<span class="pdot" title="' + esc(p.name) + '"></span>').join('') + '</span>' : '');
    d.onclick = () => { ROOM.sel = i.id; roomTrack(i.id); paintItem(i.id); [...list.children].forEach(c => c.classList.remove('on')); d.classList.add('on'); };
    list.append(d);
  });
  left.append(list);
  wrap.append(left);

  /* right column: item panel or feed */
  const right = el('div', 'room-right');
  right.id = 'roomRight';
  right.innerHTML = '<div class="card"><h3>اللي بيحصل في الغرفة</h3><div class="muted" style="font-size:12.5px;margin:4px 0 10px">النوتس والردود والتاسكات — بتتحدّث لوحدها.</div><div id="roomFeed" class="feed"></div></div>';
  wrap.append(right);
  v.append(wrap);

  /* header row: presence + live pill */
  const head = el('div', 'room-head');
  head.innerHTML = '<div class="facepile" id="facepile" aria-label="الموجودين دلوقتي"></div><div class="live-pill" id="livePill"><span class="dot"></span><span id="liveTxt">' + (ROOM.live ? 'متصل' : 'بيتصل…') + '</span></div>';
  v.insertBefore(head, wrap);

  paintFeed();
  paintPresence();
  paintLive();

  $('#rq').oninput = e => { ROOM.q = e.target.value; renderRoomInto(); };
  ['rStatus', 'rSev', 'rArea'].forEach(id => { const s = $('#' + id); if (s) s.onchange = () => { ROOM.status = $('#rStatus').value; ROOM.sev = $('#rSev').value; ROOM.area = $('#rArea').value; renderRoomInto(); }; });
}

function renderRoomInto() {
  const v = $('#view'); if (!v) return;
  const sel = ROOM.sel;
  v.innerHTML = ''; renderRoom(v);
  if (sel) paintItem(sel);
  const q = $('#rq'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}

function sevClass(sev) { return sev === 'عالي' ? 'bad' : sev === 'متوسط' ? 'warn' : sev === 'منخفض' ? 'ok' : ''; }

function roomFiltered() {
  const q = ROOM.q.trim();
  return S.items.filter(i => {
    if (ROOM.status && i.status !== ROOM.status) return false;
    if (ROOM.sev && i.sev !== ROOM.sev) return false;
    if (ROOM.area && i.area !== ROOM.area) return false;
    if (ROOM.kind && i.kind !== ROOM.kind) return false;
    if (!q) return true;
    return (i.title + ' ' + (i.screen || '') + ' ' + (i.key || '') + ' ' + (i.num || '') + ' ' + (i.actual || '')).includes(q);
  }).sort((a, b) => (parseInt(a.num || '0') || 0) - (parseInt(b.num || '0') || 0));
}

function paintItem(id) {
  const i = S.items.find(x => x.id === id); if (!i) return;
  const right = $('#roomRight'); if (!right) return;
  const notes = ROOM.notes.filter(n => n.item_id === id);
  const ev = Array.isArray(i.ev) ? i.ev : [];
  right.innerHTML =
    '<div class="card item-panel">' +
    '<div class="spread"><div><div class="muted" style="font-size:12px">بند ' + esc(i.num || '') + ' · ' + esc(i.key) + '</div><h3 style="margin-top:2px">' + esc(i.title) + '</h3></div>' +
    '<button class="btn ghost" id="closePanel" aria-label="اقفل">×</button></div>' +
    '<div class="item-tags"><span class="badge ' + sevClass(i.sev) + '">' + esc(i.sev || '—') + '</span><span class="badge">' + esc(i.kind) + '</span><span class="badge">' + esc(i.area === 'site' ? 'الموقع' : 'الداشبورد') + '</span><span class="badge info">' + esc(i.status) + '</span>' + (i.deliver ? '<span class="badge ok">للتسليم</span>' : '') + '</div>' +
    '<dl class="facts">' +
    (i.screen ? '<dt>الشاشة</dt><dd>' + esc(i.screen) + '</dd>' : '') +
    (i.did ? '<dt>اللي عملته</dt><dd>' + esc(i.did) + '</dd>' : '') +
    (i.expect ? '<dt>المتوقع</dt><dd>' + esc(i.expect) + '</dd>' : '') +
    (i.actual ? '<dt>اللي حصل</dt><dd>' + esc(i.actual) + '</dd>' : '') +
    (i.cap ? '<dt>تعليق الصورة</dt><dd>' + esc(i.cap) + '</dd>' : '') +
    '</dl>' +
    (i.img ? '<a class="shot" href="' + esc(i.img) + '" target="_blank" rel="noopener"><img src="' + esc(i.img) + '" alt="' + esc(i.cap || i.title) + '" loading="lazy"></a>' : '') +
    (ev.length ? '<div class="evs">' + ev.map(e => '<a class="ev" href="' + esc(e.h) + '" target="_blank" rel="noopener">' + esc(e.t) + '</a>').join('') + '</div>' : '') +
    '<div class="notes-head"><h4>النوتس (' + notes.length + ')</h4></div>' +
    '<div class="notes">' + (notes.length ? notes.map(noteCard).join('') : '<div class="muted" style="font-size:13px">مفيش نوت على البند ده. اكتب أول واحد.</div>') + '</div>' +
    '<form class="note-form" id="noteForm"><textarea id="noteText" rows="2" placeholder="اكتب نوت على البند ده… (Ctrl+Enter يحفظ)"></textarea><button class="btn primary" type="submit">حفظ</button></form>' +
    '</div>';

  $('#closePanel').onclick = () => { ROOM.sel = null; roomTrack(null); const v = $('#view'); v.innerHTML = ''; renderRoom(v); };
  const form = $('#noteForm');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = $('#noteText').value.trim(); if (!body) return;
    await addNote(i.id, body);
  };
  const ta = $('#noteText');
  ta.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') form.requestSubmit(); };
  right.querySelectorAll('[data-reply]').forEach(b => {
    b.onclick = async () => {
      const noteId = b.getAttribute('data-reply');
      const input = document.getElementById('reply-' + noteId);
      const body = (input.value || '').trim(); if (!body) return;
      await addReply(noteId, body);
    };
  });
  right.querySelectorAll('[data-resolve]').forEach(b => {
    b.onclick = async () => {
      const noteId = b.getAttribute('data-resolve');
      await api('/rest/v1/notes?id=eq.' + noteId, { method: 'PATCH', body: JSON.stringify({ resolved_at: new Date().toISOString() }) });
      await refreshRoomNow();
    };
  });
}

function noteCard(n) {
  const a = n.author || {};
  const replies = (n.replies || []).map(r => {
    const ra = r.author || {};
    return '<div class="reply"><span class="avatar sm ' + (ra.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(ra.display_name)) + '</span>' +
      '<div><div class="reply-h"><b>' + esc(ra.display_name || '؟') + '</b><span class="muted">' + when(r.created_at) + '</span></div>' +
      '<div class="reply-b">' + esc(r.body) + '</div></div></div>';
  }).join('');
  return '<div class="note' + (n.resolved_at ? ' resolved' : '') + '">' +
    '<div class="note-h"><span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' +
    '<b>' + esc(a.display_name || '؟') + '</b><span class="muted">' + when(n.created_at) + '</span>' +
    (n.resolved_at ? '<span class="badge ok">اتقفل</span>' : '<button class="btn ghost tiny" data-resolve="' + n.id + '">اقفل</button>') + '</div>' +
    '<div class="note-b">' + esc(n.body) + '</div>' +
    (replies ? '<div class="replies">' + replies + '</div>' : '') +
    '<div class="reply-form"><input id="reply-' + n.id + '" placeholder="رد…" aria-label="رد"><button class="btn tiny" data-reply="' + n.id + '">رد</button></div>' +
    '</div>';
}

async function refreshRoomNow() {
  await loadRoom();
  const sel = ROOM.sel;
  const v = $('#view'); if (!v) return;
  v.innerHTML = ''; renderRoom(v);
  if (sel) paintItem(sel);
}

async function addNote(itemId, body) {
  const row = { project_id: S.project.id, item_id: itemId, body, author_id: S.me.id, page: 'room' };
  const res = await api('/rest/v1/notes', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([row]) });
  if (res && res.message) { toast(res.message); return; }
  await api('/rest/v1/item_events', { method: 'POST', body: JSON.stringify([{ item_id: itemId, actor_id: S.me.id, type: 'note', payload: { body } }]) });
  await refreshRoomNow();
}

async function addReply(noteId, body) {
  const res = await api('/rest/v1/note_replies', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ note_id: noteId, author_id: S.me.id, body }]) });
  if (res && res.message) { toast(res.message); return; }
  await refreshRoomNow();
}

/* ---------- feed / presence ---------- */
function paintFeed() {
  const box = $('#roomFeed'); if (!box) return;
  if (!ROOM.feed.length) { box.innerHTML = '<div class="muted" style="font-size:13px">لسه مفيش نشاط.</div>'; return; }
  box.innerHTML = ROOM.feed.map(f => {
    const w = f.who || {};
    const what = f.kind === 'note' ? 'كتب نوت' : f.kind === 'reply' ? 'رد على نوت' : f.kind === 'task' ? 'اتكلّف بتاسك' : 'عمل حركة';
    return '<div class="feed-row"><span class="avatar sm ' + (w.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(w.display_name)) + '</span>' +
      '<div class="feed-body"><div><b>' + esc(w.display_name || 'النظام') + '</b> <span class="muted">' + what + '</span></div>' +
      (f.body ? '<div class="feed-text">' + esc(String(f.body).slice(0, 140)) + '</div>' : '') +
      (f.item ? '<button class="feed-link" data-open="' + f.item.id + '">بند ' + esc(f.item.num || '') + ' — ' + esc(f.item.title) + '</button>' : '') +
      '<div class="muted" style="font-size:11.5px">' + when(f.at) + '</div></div></div>';
  }).join('');
  box.querySelectorAll('[data-open]').forEach(b => {
    b.onclick = () => { const id = b.getAttribute('data-open'); ROOM.sel = id; roomTrack(id); const v = $('#view'); v.innerHTML = ''; renderRoom(v); paintItem(id); };
  });
}

function paintPresence() {
  const box = $('#facepile'); if (!box) return;
  const ppl = [...ROOM.here.values()];
  box.innerHTML = ppl.length ? ppl.slice(0, 8).map(p => '<span class="avatar sm ' + (p.kind === 'agent' ? 'agent' : '') + '" title="' + esc(p.name) + '">' + esc(initials(p.name)) + '</span>').join('') + (ppl.length > 8 ? '<span class="muted" style="font-size:12px">+' + (ppl.length - 8) + '</span>' : '') : '<span class="muted" style="font-size:12.5px">لوحدك في الغرفة دلوقتي</span>';
}

function paintLive() {
  const pill = $('#livePill'); if (!pill) return;
  pill.classList.toggle('on', !!ROOM.live);
  const t = $('#liveTxt'); if (t) t.textContent = ROOM.live ? 'متصل' : 'بيتصل…';
}

function when(iso) {
  if (!iso) return '';
  const d = new Date(iso), diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'دلوقتي';
  if (diff < 3600) return Math.floor(diff / 60) + ' دقيقة';
  if (diff < 86400) return Math.floor(diff / 3600) + ' ساعة';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
}
