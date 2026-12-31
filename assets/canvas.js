/* Kasto canvas — cards, drag, pan, toolbar, live cursors. */
const CT = (en, ar) => (typeof LANG !== 'undefined' && LANG === 'en') ? en : ar;

const CANVAS = {
  wrap: null, layer: null, wires: null,
  pan: { x: 0, y: 0 },
  tool: 'cursor',
  drag: null, panning: null,
  positions: {},
  ch: null, client: null,
  peers: new Map(),
  _fab: null,

  mount(wrap) {
    this.wrap = wrap;
    this.positions = this.readPositions();
    wrap.innerHTML = '';
    this.wires = el('svg', 'wires');
    this.layer = el('div', 'canvas');
    wrap.append(this.wires, this.layer);
    wrap.append(this.toolbar());

    const cards = this.buildCards();
    cards.forEach(c => this.layer.append(c));
    this.layout(cards);
    this.drawWires(cards);
    requestAnimationFrame(() => { this.layout(cards); this.drawWires(cards); });
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    let rt = null;
    this._onResize = () => { clearTimeout(rt); rt = setTimeout(() => { this.layout(cards); this.drawWires(cards); }, 120); };
    window.addEventListener('resize', this._onResize);
    this.bindPan();
    this.bindTool();
    this.subscribe();
    this.pan = this.readPan();
    requestAnimationFrame(() => {
      this.applyPan();
      // a saved pan that leaves almost nothing on screen is worse than no pan at all
      if (this.visibleFraction() < 0.3) this.fit();
    });
  },

  /* ---------- data → cards ---------- */
  buildCards() {
    const out = [];
    const p = S.project;
    const seen = new Set();
    const notes = S.notes.filter(n => (seen.has(n.id) ? false : seen.add(n.id))).slice(0, 12);
    const colors = ['pink', 'lav', 'cream', 'white', 'mint'];

    // summary card for the review items
    if (S.items.length) {
      const done = S.items.filter(i => i.status === 'اتحلت').length;
      const card = el('div', 'card-abs white');
      card.dataset.kind = 'items';
      card.innerHTML = '<div class="cn-head">' + icon('layers') + CT('Items', 'البنود') + '</div>' +
        '<div class="cn-body" style="font-size:22px;font-weight:700;letter-spacing:-.02em">' + S.items.length + '</div>' +
        '<div class="cn-foot"><span class="badge ok">' + done + CT(' fixed', ' اتحل') + '</span><span>' + (S.items.length - done) + CT(' open', ' مفتوح') + '</span></div>';
      card.onclick = (e) => { if (!this.moved) openItems(); };
      out.push(card);
    }

    // AI card
    const agent = S.agents[0];
    const agentTask = S.tasks.find(t => t.assignee && agent && t.assignee.id === agent.id && t.status !== 'done');
    if (agent || true) {
      const card = el('div', 'card-abs cn-ai');
      card.dataset.kind = 'ai';
      card.innerHTML = '<div class="cn-head"><span class="avatar sm agent">' + esc(initials(agent ? agent.display_name : 'AI')) + '</span>' +
        '<span>' + esc(agent ? agent.display_name : 'Kasto AI') + '</span><span class="ai-tag">AI</span></div>' +
        '<div class="cn-body">' + esc(agentTask ? agentTask.title : (agent ? CT('Ready — waiting for a task', 'جاهز — مستني تاسك يتكلّف له') : CT('Add an agent from AI agents and it will work its own tasks.', 'ضيف وكيل من «وكلاء الذكاء الاصطناعي» وهو يشتغل على تاسكاته لوحده.'))) + '</div>' +
        '<div class="cn-foot">' + (agent ? '<span class="dot ok"></span>' + CT('Online', 'متصل') : '<span class="dot"></span>' + CT('Not connected yet', 'لسه مش مربوط')) + '</div>';
      card.onclick = (e) => { if (!this.moved) { S.view = 'agents'; render(); } };
      out.push(card);
    }

    // tasks → task cards with checklist from task_events? keep simple: status checklist
    S.tasks.slice(0, 3).forEach(t => {
      const card = el('div', 'card-abs taskcard');
      card.dataset.kind = 'task';
      const steps = (typeof LANG !== 'undefined' && LANG === 'en') ? ['Assigned', 'Active', 'Review', 'Done'] : ['اتكلّف', 'شغال', 'مراجعة', 'خلص'];
      const idx = { open: 0, in_progress: 1, blocked: 1, review: 2, done: 3 }[t.status] ?? 0;
      card.innerHTML = '<div class="cn-head">' + icon('check') + '<span class="t-title">' + esc(t.title) + '</span></div>' +
        '<div class="t-sub">' + (t.assignee ? esc(t.assignee.display_name) : CT('Unassigned', 'مش متكلّف')) + ' · ' + statusLabel(t.status) + '</div>' +
        '<div class="cn-steps">' + steps.map((s, i) => '<div class="check ' + (i <= idx ? 'done' : '') + '"><i>✓</i><span>' + s + '</span></div>').join('') + '</div>' +
        '<div class="cn-stage"><span class="cn-stage-dots">' + steps.map((s, i) => '<i class="' + (i <= idx ? 'on' : '') + '"></i>').join('') + '</span>' +
          '<span class="cn-stage-lab">' + (typeof LANG !== 'undefined' && LANG === 'en' ? 'Step ' : 'المرحلة ') + (idx + 1) + '/' + steps.length + '</span></div>';
      card.onclick = (e) => { if (!this.moved) { S.tab = 'tasks'; render(); } };
      out.push(card);
    });

    // notes → sticky notes
    notes.forEach((n, i) => {
      const card = el('div', 'card-abs ' + colors[i % colors.length]);
      card.dataset.kind = 'note';
      card.dataset.note = n.id;
      const a = n.author || {};
      card.innerHTML = '<div class="cn-head"><span class="avatar sm ' + (a.kind === 'agent' ? 'agent' : '') + '">' + esc(initials(a.display_name)) + '</span>' + esc(a.display_name || '؟') + '</div>' +
        '<div class="cn-body">' + rich(n.body) + '</div>' +
        '<div class="cn-foot">' + (n.item_id ? '<span class="badge">' + CT('On an item', 'على بند') + '</span>' : '') + '<span>' + when(n.created_at) + '</span>' + ((n.replies || []).length ? '<span class="cn-react">💬 ' + n.replies.length + '</span>' : '') + '</div>';
      card.onclick = (e) => {
        if (this.moved) return;
        if ((n.replies || []).length) return openNoteThread(n.id);
        if (n.item_id) openItems(n.item_id); else openNoteThread(n.id);
      };
      const chip = card.querySelector('.cn-react');
      if (chip) chip.onclick = (e) => { e.stopPropagation(); openNoteThread(n.id); };
      out.push(card);
    });

    // image card from the newest item that has one
    const withImg = S.items.filter(i => i.img).slice(-1)[0];
    if (withImg) {
      const card = el('div', 'card-abs imgcard');
      card.dataset.kind = 'img';
      card.innerHTML = '<img src="' + esc(withImg.img) + '" alt="" loading="lazy">' +
        '<div class="im-foot"><span class="im-ic">PNG</span><div><div class="im-name">' + esc(withImg.key + '.png') + '</div><div class="im-size">' + CT('Screenshot from ', 'لقطة من ') + esc(withImg.area === 'site' ? CT('the site', 'الموقع') : CT('the dashboard', 'الداشبورد')) + '</div></div></div>';
      card.onclick = (e) => { if (!this.moved) openItems(withImg.id); };
      out.push(card);
    }
    return out;
  },

  readPositions() {
    try { return JSON.parse(localStorage.getItem('kasto.pos.' + (S.project && S.project.id)) || '{}'); } catch { return {}; }
  },
  savePositions() {
    try { localStorage.setItem('kasto.pos.' + (S.project && S.project.id), JSON.stringify(this.positions)); } catch { }
  },

  isFlow() {
    if (!this.wrap) return false;
    const w = this.wrap.clientWidth || 900;
    // the canvas box keeps a 520px min-height, so judge the *visible* height, not the box
    return w < 560 || window.innerHeight < 520;
  },

  layout(cards) {
    const flowMode = this.isFlow();
    this.wrap.classList.toggle('flow', flowMode);
    if (flowMode) {
      cards.forEach(c => { c.style.left = ''; c.style.top = ''; c.classList.remove('drag'); });
      if (this.layer) this.layer.style.transform = '';
      if (this.wires) this.wires.style.transform = '';
      return;
    }
    const taken = [];
    const overlaps = (x, y, w, h) => taken.some(t => !(x + w + 14 < t.x || x > t.x + t.w + 14 || y + h + 14 < t.y || y > t.y + t.h + 14));
    const place = (c, x, y) => {
      c.style.left = x + 'px'; c.style.top = y + 'px';
      taken.push({ x, y, w: 236, h: c.offsetHeight || (c.dataset.kind === 'img' ? 196 : 126) });
    };
    const savedOf = (c) => {
      const key = c.dataset.note || c.dataset.kind;
      if (this.positions[key]) return this.positions[key];
      if (c.dataset.note) {
        const n = S.notes.find(x => x.id === c.dataset.note);
        if (n && n.x != null && n.y != null) return { x: Number(n.x), y: Number(n.y) };
      }
      return null;
    };
    // cards with a remembered position first, so auto-placed ones flow around them
    const narrow = (this.wrap.clientWidth || 900) < 560;
    const fixed = narrow ? [] : cards.filter(c => savedOf(c));
    const flow = narrow ? cards.slice() : cards.filter(c => !savedOf(c));
    const maxX = Math.max(80, (this.wrap.clientWidth || 900) - 260);
    const maxY = Math.max(80, (this.wrap.clientHeight || 600) - 150);
    const findSlot = (x, y, w, h) => {
      let cx = x, cy = y, guard = 0;
      while (overlaps(cx, cy, w, h) && guard++ < 300) {
        cy += 26;
        if (cy > maxY + 500) { cy = 16; cx += 26; }
      }
      return { x: cx, y: cy };
    };
    fixed.forEach(c => {
      const p = savedOf(c);
      const slot = findSlot(Math.min(Math.max(16, p.x), maxX), Math.min(Math.max(16, p.y), maxY), 236, 130);
      place(c, slot.x, slot.y);
    });
    let i = 0;
    flow.forEach(c => {
      const avail = Math.max(300, this.wrap.clientWidth || 900);
      const maxCols = Math.max(1, Math.floor((avail - 96 - 24) / 272));
      let x = 96, y = 32, ok = false;
      const maxRows = Math.ceil(cards.length / maxCols) + 3;
      for (let row = 0; row < maxRows && !ok; row++) {
        for (let col = 0; col < maxCols && !ok; col++) {
          const cx = 96 + col * 272, cy = 32 + row * 170;
          if (!overlaps(cx, cy, 236, 130)) { x = cx; y = cy; ok = true; }
        }
      }
      place(c, x, y);
      i++;
    });
    cards.forEach(c => { if (!c.dataset.bound) { this.bindDrag(c); c.dataset.bound = '1'; } });
  },

  drawWires(cards) {
    if (this.isFlow()) { this.wires.innerHTML = ''; return; }
    const w = Math.max(this.wrap.clientWidth, 900), h = Math.max(this.wrap.clientHeight, 600);
    this.wires.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    this.wires.setAttribute('width', w); this.wires.setAttribute('height', h);
    this.wires.style.width = w + 'px'; this.wires.style.height = h + 'px';
    let d = '';
    for (let i = 0; i < cards.length - 1; i++) {
      const A = cards[i], B = cards[i + 1];
      const ax = parseFloat(A.style.left) + 236, ay = parseFloat(A.style.top) + 60;
      const bx = parseFloat(B.style.left), by = parseFloat(B.style.top) + 60;
      const mid = (ax + bx) / 2;
      d += 'M' + ax + ' ' + ay + ' C' + mid + ' ' + ay + ',' + mid + ' ' + by + ',' + bx + ' ' + by + ' ';
    }
    this.wires.innerHTML = d ? '<path d="' + d + '"/>' : '';
  },

  /* ---------- interactions ---------- */
  bindDrag(card) {
    card.addEventListener('pointerdown', (e) => {
      if (this.tool !== 'cursor' || this.isFlow()) return;
      e.stopPropagation();
      card.setPointerCapture(e.pointerId);
      card.classList.add('drag');
      this.moved = false;
      const sx = e.clientX, sy = e.clientY;
      const ox = parseFloat(card.style.left) || 0, oy = parseFloat(card.style.top) || 0;
      const move = (ev) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.moved = true;
        card.style.left = ox + dx + 'px';
        card.style.top = oy + dy + 'px';
      };
      const up = () => {
        card.classList.remove('drag');
        card.removeEventListener('pointermove', move);
        card.removeEventListener('pointerup', up);
        const x = parseFloat(card.style.left) || 0, y = parseFloat(card.style.top) || 0;
        const key = card.dataset.note || card.dataset.kind;
        this.positions[key] = { x, y };
        this.savePositions();
        if (card.dataset.note && S.me) {
          api('/rest/v1/notes?id=eq.' + card.dataset.note, { method: 'PATCH', body: JSON.stringify({ x, y }) }).catch(() => { });
        }
        this.drawWires([...this.layer.children]);
        setTimeout(() => { this.moved = false; }, 60);
      };
      card.addEventListener('pointermove', move);
      card.addEventListener('pointerup', up);
    });
  },

  bindPan() {
    const wrap = this.wrap;
    wrap.addEventListener('pointerdown', (e) => {
      if (this.isFlow()) return;
      if (e.target.closest('.card-abs') || e.target.closest('.toolbar')) return;
      if (this.tool !== 'cursor') return;
      wrap.classList.add('panning');
      wrap.setPointerCapture(e.pointerId);
      const sx = e.clientX - this.pan.x, sy = e.clientY - this.pan.y;
      const move = (ev) => {
        this.pan = this.clampPan({ x: ev.clientX - sx, y: ev.clientY - sy });
        this.applyPan();
      };
      const up = () => { wrap.classList.remove('panning'); this.savePan(); wrap.removeEventListener('pointermove', move); wrap.removeEventListener('pointerup', up); };
      wrap.addEventListener('pointermove', move);
      wrap.addEventListener('pointerup', up);
    });
    wrap.addEventListener('pointermove', (e) => {
      if (this.isFlow()) return;
      const r = wrap.getBoundingClientRect();
      this.sendCursor(e.clientX - r.left, e.clientY - r.top);
    });
  },

  readPan() {
    try {
      const raw = localStorage.getItem('kasto.pan.' + (S.project && S.project.id));
      if (!raw) return { x: 0, y: 0 };
      const o = JSON.parse(raw);
      if (typeof o.x !== 'number' || typeof o.y !== 'number') return { x: 0, y: 0 };
      return { x: o.x, y: o.y };
    } catch { return { x: 0, y: 0 }; }
  },
  savePan() {
    try { localStorage.setItem('kasto.pan.' + (S.project && S.project.id), JSON.stringify(this.pan)); } catch { }
  },

  bounds() {
    if (!this.layer) return null;
    const cards = [...this.layer.querySelectorAll('.card-abs')];
    if (!cards.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    cards.forEach(c => {
      const l = parseFloat(c.style.left) || 0, t = parseFloat(c.style.top) || 0;
      const w = c.offsetWidth || 236, h = c.offsetHeight || 126;
      x1 = Math.min(x1, l); y1 = Math.min(y1, t); x2 = Math.max(x2, l + w); y2 = Math.max(y2, t + h);
    });
    if (!isFinite(x1)) return null;
    return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
  },

  clampPan(p) {
    const b = this.bounds();
    if (!b || !this.wrap) return p;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    // keep at least ~35% of the viewport covered by content on each axis
    const kx = Math.min(b.w, W * 0.35), ky = Math.min(b.h, H * 0.35);
    const minX = kx - b.x2, maxX = W - kx - b.x1;
    const minY = ky - b.y2, maxY = H - ky - b.y1;
    return {
      x: Math.max(Math.min(p.x, maxX), Math.min(minX, maxX)),
      y: Math.max(Math.min(p.y, maxY), Math.min(minY, maxY))
    };
  },

  visibleFraction() {
    const b = this.bounds();
    if (!b || !this.wrap) return 1;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    const vx1 = Math.max(b.x1, -this.pan.x), vy1 = Math.max(b.y1, -this.pan.y);
    const vx2 = Math.min(b.x2, W - this.pan.x), vy2 = Math.min(b.y2, H - this.pan.y);
    const iw = Math.max(0, vx2 - vx1), ih = Math.max(0, vy2 - vy1);
    const area = b.w * b.h;
    return area > 0 ? (iw * ih) / area : 0;
  },

  fit(margin) {
    const b = this.bounds();
    if (!b || !this.wrap) return;
    const m = margin || 28;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    const x = b.w <= W - m * 2 ? m + ((W - m * 2) - b.w) / 2 - b.x1 : m - b.x1;
    const y = b.h <= H - m * 2 ? m + ((H - m * 2) - b.h) / 2 - b.y1 : m - b.y1;
    this.pan = { x: Math.round(x), y: Math.round(y) };
    this.applyPan();
    this.savePan();
  },

  applyPan() {
    if (this.layer) this.layer.style.transform = 'translate(' + this.pan.x + 'px,' + this.pan.y + 'px)';
    if (this.wires) this.wires.style.transform = 'translate(' + this.pan.x + 'px,' + this.pan.y + 'px)';
  },

  /* ---------- toolbar ---------- */
  toolbar() {
    const t = el('div', 'toolbar');
    const flow = this.isFlow();
    const tools = flow ? [] : [
      ['cursor', CT('Select', 'المؤشر'), '<path d="M5 3l14 10-6 1.5L10.5 21 5 3z"/>'],
      ['text', CT('Text', 'نص'), '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h6M8 16h4"/>'],
      ['square', CT('Rectangle', 'مربع'), '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/>'],
      ['comment', CT('Comment', 'تعليق'), '<path d="M20 11.5a7.5 7.5 0 01-7.5 7.5H6l-3 2v-9.5A7.5 7.5 0 0110.5 4H12a8 8 0 018 7.5z"/><path d="M8 11h8M8 14h5"/>'],
      ['link', CT('Link', 'لينك'), '<path d="M9.5 14.5l5-5M7.5 16.5l-1 1a4 4 0 01-5.7-5.7l4-4a4 4 0 015.7 0M16.5 7.5l1-1a4 4 0 015.7 5.7l-4 4a4 4 0 01-5.7 0"/>']
    ];
    tools.forEach(([k, label, path], i) => {
      const b = el('button', k === 'cursor' ? 'on' : '');
      b.dataset.tool = k;
      b.title = label;
      b.setAttribute('aria-label', label);
      b.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
      b.onclick = () => { this.setTool(k); };
      t.append(b);
      if (i === 0) t.append(el('div', 'sep'));
    });
    if (!flow) {
      const fitBtn = el('button');
      fitBtn.title = CT('Fit to screen (F)', 'ملاءمة الشاشة (F)');
      fitBtn.setAttribute('aria-label', CT('Fit to screen', 'ملاءمة الشاشة'));
      fitBtn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5.5A1.5 1.5 0 015.5 4H9M15 4h3.5A1.5 1.5 0 0120 5.5V9M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15M9 20H5.5A1.5 1.5 0 014 18.5V15"/></svg>';
      fitBtn.onclick = () => this.fit();
      t.append(fitBtn);
    }
    const add = el('button');
    add.title = CT('New note', 'نوت جديد');
    add.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    add.onclick = () => { if (this.isFlow()) this.composer(null, null); else this.setTool('text'); };
    t.append(add);
    return t;
  },

  setTool(k) {
    this.tool = k;
    $$('.toolbar button').forEach(b => b.classList.toggle('on', b.dataset.tool === k));
    if (k === 'link') {
      const url = location.origin + location.pathname + location.hash;
      navigator.clipboard.writeText(url).then(() => toast('اتنسخ لينك المشروع')).catch(() => toast(url));
      this.setTool('cursor');
    }
    if (k === 'square') { toast('الأطر جاية في التحديث اللي بعده'); this.setTool('cursor'); }
    if (k === 'text' || k === 'comment') this.wrap.style.cursor = 'crosshair';
    else this.wrap.style.cursor = '';
  },

  bindTool() {
    this.wrap.addEventListener('click', (e) => {
      if (this.tool !== 'text' && this.tool !== 'comment') return;
      if (e.target.closest('.card-abs') || e.target.closest('.toolbar')) return;
      const r = this.wrap.getBoundingClientRect();
      const x = e.clientX - r.left - this.pan.x, y = e.clientY - r.top - this.pan.y;
      this.composer(x, y);
    });
  },

  composer(x, y) {
    // only one composer at a time: a second click must not open a twin that
    // can save the same text twice
    this.layer.querySelectorAll('.composer-box').forEach(b => b.remove());
    const box = el('div', 'card-abs white composer-box');
    if (x == null) box.classList.add('composer-fixed');
    else { box.style.left = x + 'px'; box.style.top = y + 'px'; }
    box.style.zIndex = 92;
    box.innerHTML = '<div class="cn-head">نوت جديد</div><textarea rows="3" placeholder="اكتب…" style="font-size:13px"></textarea>' +
      '<div class="cn-foot" style="justify-content:flex-end;gap:6px"><button class="btn ghost sm" data-cancel>إلغاء</button><button class="btn primary sm" data-save>حفظ</button></div>';
    this.layer.append(box);
    const ta = box.querySelector('textarea');
    attachMentions(ta);
    ta.addEventListener('input', () => this.setAct({ t: 'typing', v: 'composer' }));
    ta.focus();
    const saveBtn = box.querySelector('[data-save]');
    let saving = false;
    box.querySelector('[data-cancel]').onclick = () => box.remove();
    saveBtn.onclick = async () => {
      if (saving) return;
      const body = ta.value.trim(); if (!body) return box.remove();
      saving = true; saveBtn.disabled = true;
      this.setAct(null);
      box.remove();
      try {
        const rows = await api('/rest/v1/notes', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify([{ project_id: S.project.id, body, author_id: S.me.id, page: 'canvas', x, y }]) });
        const note = rows && rows[0];
        if (note) await saveMentions(ta, { kind: 'note', id: note.id, href: '#/p/' + S.project.slug + '/canvas?n=' + note.id });
        await refreshProject();
        toast('اتحفظ النوت');
      } catch (err) { saving = false; toast('مش اتحفظ: ' + err.message); }
    };
    this.setTool('cursor');
  },

  /* ---------- live cursors ---------- */
  subscribe() {
    if (this.ch || !window.supabase || !S.project) return;
    try {
      this.client = window.supabase.createClient(CFG.url, CFG.anon, {
        global: { headers: { authorization: 'Bearer ' + (S.session ? S.session.access_token : CFG.anon) } }
      });
      const ch = this.client.channel('canvas:' + S.project.id, { config: { presence: { key: S.me ? S.me.id : 'anon' } } });
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState();
        this.peers = new Map();
        Object.entries(state).forEach(([key, list]) => {
          (list || []).forEach(p => { if (p && p.id !== (S.me && S.me.id)) this.peers.set(key, p); });
        });
        this.paintGhosts();
      });
      ch.subscribe(async (st) => {
        if (st === 'SUBSCRIBED') await this.trackMe();
      });
      this.ch = ch;
    } catch { }
  },

  trackMe() {
    if (!this.ch) return;
    const me = this._me || (this._me = { cx: 120, cy: 120 });
    try {
      this.ch.track({
        id: S.me ? S.me.id : 'anon',
        name: S.me ? S.me.display_name : '؟',
        kind: S.me ? S.me.kind : 'human',
        cx: me.cx, cy: me.cy,
        act: this.act || null
      });
    } catch { }
  },

  sendCursor(cx, cy) {
    if (!this.ch) return;
    const now = Date.now();
    if (this._last && now - this._last < 140) return;
    this._last = now;
    this._me = { cx, cy };
    this.trackMe();
  },

  /* what this user is doing right now: {t:'typing'|'reading'|'replying', v:<id>, label} */
  setAct(act) {
    this.act = act;
    clearTimeout(this._actTimer);
    if (act) this._actTimer = setTimeout(() => { this.act = null; this.trackMe(); }, 4500);
    this.trackMe();
  },

  peerState(id) {
    const out = [];
    this.peers.forEach(p => { if (p && p.act && (!id || p.act.v === id)) out.push(p); });
    return out;
  },

  paintPeerActivity() {
    const strip = document.querySelector('#livePeers');
    if (strip) {
      const all = [];
      this.peers.forEach(p => { if (p && p.act) all.push({ name: p.name || 'حد', t: p.act.t }); });
      strip.innerHTML = all.length ? all.map(a =>
        '<span class="peer-act"><span class="dot ok"></span>' + esc(a.name) + ' ' + actLabel(a.t) + '</span>').join('') : '';
      strip.hidden = !all.length;
    }
    // who is looking at the item that is open right now
    const vbox = document.querySelector('#itemViewers');
    if (vbox) {
      const id = (window.ITEMS && ITEMS.sel) || null;
      const watching = id ? this.peerState(id) : [];
      vbox.hidden = !watching.length;
      vbox.innerHTML = watching.length ? '<span class="dot ok"></span>' + watching.length + ' بيشوفوا' : '';
      vbox.title = watching.map(w => w.name || '').join('، ');
    }
    // typing chip on the note cards
    document.querySelectorAll('.card-abs[data-note]').forEach(card => {
      const id = card.dataset.note;
      const who = this.peerState(id).filter(p => p.act && (p.act.t === 'replying' || p.act.t === 'typing'));
      let chip = card.querySelector('.note-typing');
      if (who.length) {
        if (!chip) { chip = el('div', 'note-typing'); card.append(chip); }
        chip.innerHTML = '<i class="td"><b>.</b><b>.</b><b>.</b></i> ' + esc(who[0].name || 'حد') + ' ' + actLabel(who[0].act.t);
      } else if (chip) chip.remove();
    });
  },

  paintGhosts() {
    this.paintPeerActivity();
    if (!this.wrap) return;
    $$('.peer-cursor', this.wrap).forEach(g => g.remove());
    this.peers.forEach(p => {
      if (p.cx == null) return;
      const g = el('div', 'peer-cursor' + (p.kind === 'agent' ? ' agent' : ''));
      g.style.transform = 'translate(' + p.cx + 'px,' + p.cy + 'px)';
      g.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="' + (p.kind === 'agent' ? '#6C5CE7' : '#FF6B4A') + '"><path d="M5 3l14 10-6 1.5L10.5 21 5 3z"/></svg><span class="lbl">' + esc(p.name || '') + '</span>';
      this.wrap.append(g);
    });
  }
};

function icon(name) {
  const p = {
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    check: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 12l3 3 7-7"/>'
  }[name] || '';
  return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
}
