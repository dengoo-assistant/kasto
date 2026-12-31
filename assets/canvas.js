/* Kasto canvas — cards, drag, pan, zoom, toolbar, live cursors. */
const CT = (en, ar) => (typeof LANG !== 'undefined' && LANG === 'en') ? en : ar;
const ZMIN = 0.2, ZMAX = 2.5;

const auth_hidden = () => { const a = document.getElementById('auth'); return !a || a.hidden; };
const CANVAS = {
  wrap: null, layer: null, wires: null, pill: null,
  pan: { x: 0, y: 0 },
  zoom: 1,
  tool: 'cursor',
  drag: null, panning: null, spaceDown: false,
  positions: {},
  ch: null, client: null,
  peers: new Map(),
  sel: new Set(),
  _fab: null,

  mount(wrap) {
    this.wrap = wrap;
    this.sel = new Set();
    this.positions = this.readPositions();
    wrap.innerHTML = '';
    this.wires = el('svg', 'wires');
    this.depWires = el('div', 'dep-layer');
    this.layer = el('div', 'canvas');
    // the dependency wires live inside the layer, so they carry exactly the same pan and zoom
    // as the cards they join. Drawing them in a second top-level svg meant two transforms that
    // could disagree, and the route ended up clipped off the board.
    this.layer.append(this.depWires);
    wrap.append(this.wires, this.layer);
    wrap.append(this.toolbar());
    this.pill = this.zoomPill();
    wrap.append(this.pill);

    const cards = this.buildCards();
    cards.forEach(c => this.layer.append(c));
    this.layout(cards);
    this.drawWires(cards);
    requestAnimationFrame(() => { this.layout(cards); this.drawWires(cards); });
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    let rt = null;
    this._onResize = () => {
      clearTimeout(rt);
      rt = setTimeout(() => {
        this.layout(cards);
        // the header, the rail and the live panel settle after mount: refit so the board lands in
        // the space they leave, not under them
        try { this.fit(); } catch { }
        this.drawWires(cards);
      }, 140);
    };
    window.addEventListener('resize', this._onResize);
    this.bindPan();
    this.bindTool();
    this.bindZoom();
    this.subscribe();
    // keep the agents' working cursors parked on their cards as the board pans and zooms
    clearInterval(this._workTick);
    this._workTick = setInterval(() => { if (!auth_hidden()) { try { this.paintAgentWork(); } catch { } } }, 8000);
    this.pan = this.readPan();
    this.zoom = this.readZoom();
    requestAnimationFrame(() => {
      // the board opens on the whole project: every card on screen first, zoom after
      this.fit();
      this.paintZoom();
      this.paintAgentWork();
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
    // a task waiting for a decision always gets a card
    const boardTasks = S.tasks.slice().sort((a, b) => (b.status === 'review' ? 1 : 0) - (a.status === 'review' ? 1 : 0)).slice(0, 3);
    boardTasks.forEach(t => {
      const card = el('div', 'card-abs taskcard');
      card.dataset.kind = 'task';
      card.dataset.task = t.id;
      const steps = (typeof LANG !== 'undefined' && LANG === 'en') ? ['Assigned', 'Active', 'Review', 'Done'] : ['اتكلّف', 'شغال', 'مراجعة', 'خلص'];
      const idx = { open: 0, in_progress: 1, blocked: 1, review: 2, done: 3 }[t.status] ?? 0;
      card.innerHTML = '<div class="cn-head">' + icon('check') + '<span class="t-title">' + esc(t.title) + '</span></div>' +
        '<div class="t-sub">' + (t.assignee ? esc(t.assignee.display_name) : CT('Unassigned', 'مش متكلّف')) + ' · ' + statusLabel(t.status) +
          (typeof subChip === 'function' ? subChip(t.id) : '') + (typeof depChip === 'function' ? depChip(t.id) : '') + '</div>' +
        '<div class="cn-steps">' + steps.map((s, i) => '<div class="check ' + (i <= idx ? 'done' : '') + '"><i>✓</i><span>' + s + '</span></div>').join('') + '</div>' +
        '<div class="cn-stage"><span class="cn-stage-dots">' + steps.map((s, i) => '<i class="' + (i <= idx ? 'on' : '') + '"></i>').join('') + '</span>' +
          '<span class="cn-stage-lab">' + (typeof LANG !== 'undefined' && LANG === 'en' ? 'Step ' : 'المرحلة ') + (idx + 1) + '/' + steps.length + '</span></div>';
      card.onclick = (e) => { if (!this.moved) { S.tab = 'tasks'; render(); } };
      // an agent that finished asks for a decision right on the card
      if (t.status === 'review') {
        const gate = el('div', 'gate');
        gate.innerHTML = '<div class="gate-h"><span class="gate-dot"></span>محتاج موافقة</div>' +
          '<div class="gate-b">الوكيل خلص وبيستنى قرارك قبل ما التاسك يتقفل.</div>' +
          '<input class="gate-in" placeholder="سبب الرفض (اختياري)" aria-label="سبب الرفض">' +
          '<div class="gate-a"><button class="gate-ok" type="button">موافق</button><button class="gate-no" type="button">ارفض</button></div>';
        gate.onclick = (e) => e.stopPropagation();
        const decide = async (approve) => {
          const why = (gate.querySelector('.gate-in').value || '').trim();
          const btn = gate.querySelector(approve ? '.gate-ok' : '.gate-no');
          btn.disabled = true;
          const prev = t.status;
          t.status = approve ? 'done' : 'in_progress';
          card.querySelectorAll('.st, .cn-steps').forEach(() => { });
          try {
            await api('/rest/v1/tasks?id=eq.' + t.id, { method: 'PATCH', body: JSON.stringify({ status: t.status, done_at: approve ? new Date().toISOString() : null }) });
            await api('/rest/v1/task_events', { method: 'POST', body: JSON.stringify([{ task_id: t.id, actor_id: S.me.id, type: approve ? 'approved' : 'rejected', payload: { note: why, from: prev } }]) });
          } catch (e) {
            t.status = prev; btn.disabled = false;
            toast(typeof failMsg === 'function' ? failMsg(e) : 'مش اتعمل');
            return;
          }
          if (typeof afterWrite === 'function') await afterWrite(); else render();
          toast(approve ? 'اتقبلت — التاسك اتقفل' : 'اترفضت — رجعت للوكيل');
        };
        gate.querySelector('.gate-ok').onclick = () => decide(true);
        gate.querySelector('.gate-no').onclick = () => decide(false);
        card.append(gate);
      }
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
      this.applyPan();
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
    this.applyPan();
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
    // a dependency is a real edge on the board: a dashed line from the waiting card to its blocker
    let depD = '';
    window.__depSegs = [];
    try {
      const byId = new Map();
      cards.forEach(c => { if (c.dataset.task) byId.set(c.dataset.task, c); });
      if (window.DEPS) {
        byId.forEach((c, id) => {
          (DEPS.of(id) || []).forEach(bid => {
            const B = byId.get(bid); if (!B) return;
            const ax0 = (parseFloat(c.style.left) || 0) + c.offsetWidth / 2;
            const ay0 = (parseFloat(c.style.top) || 0) + c.offsetHeight / 2;
            const bx0 = (parseFloat(B.style.left) || 0) + B.offsetWidth / 2;
            const by0 = (parseFloat(B.style.top) || 0) + B.offsetHeight / 2;
            // trim both ends so the edge shows in the gap between the two cards, not under them
            const dx = bx0 - ax0, dy = by0 - ay0;
            const len = Math.hypot(dx, dy) || 1;
            const padA = Math.min(len / 2.6, c.offsetHeight / 2 + 4);
            const padB = Math.min(len / 2.6, B.offsetHeight / 2 + 4);
            const ux = dx / len, uy = dy / len;
            const ax = ax0 + ux * padA, ay = ay0 + uy * padA;
            const bx = bx0 - ux * padB, by = by0 - uy * padB;
            if (len > padA + padB + 10) {
              // an orthogonal route: out of the card, across the gap, then into the other card.
              // It reads as a wire rather than a stray curve, and it stays visible when the two
              // cards sit close together.
              window.__depSegs.push({ ax: ax, ay: ay, bx: bx, by: by });
              const R = 8;
              const sgn = dx >= 0 ? 1 : -1;
              const ax2 = ax + sgn * R;
              const bx2 = bx - sgn * R;
              depD += 'M' + Math.round(ax) + ' ' + Math.round(ay) +
                ' L' + Math.round(ax2) + ' ' + Math.round(ay) +
                ' Q' + Math.round(ax2 + sgn * R) + ' ' + Math.round(ay) + ' ' + Math.round(ax2 + sgn * R) + ' ' + Math.round(ay + (by >= ay ? R : -R)) +
                ' L' + Math.round(ax2 + sgn * R) + ' ' + Math.round(by - (by >= ay ? R : -R)) +
                ' Q' + Math.round(ax2 + sgn * R) + ' ' + Math.round(by) + ' ' + Math.round(bx2) + ' ' + Math.round(by) +
                ' L' + Math.round(bx) + ' ' + Math.round(by) + ' ';
            }
          });
        });
      }
    } catch { }
    this.wires.innerHTML = d ? '<path d="' + d + '"/>' : '';
    if (this.depWires) {
      // the wire is a right-angle route built from box borders: a dashed left/right edge for the
      // vertical run and a dashed top/bottom edge for the horizontal one. Plain boxes render
      // exactly where they are put, at any zoom, which a path in a second svg did not.
      const dl = this.depWires;
      dl.innerHTML = '';
      (window.__depSegs || []).forEach(g => {
        const L = Math.min(g.ax, g.bx), T = Math.min(g.ay, g.by);
        const W = Math.max(Math.abs(g.bx - g.ax), 1), H = Math.max(Math.abs(g.by - g.ay), 1);
        const b = el('div', 'dep-wire ' +
          (g.ax <= g.bx ? 'v-l ' : 'v-r ') +
          (g.by >= g.ay ? 'h-b ' : 'h-t ') +
          (g.ax <= g.bx ? (g.by >= g.ay ? 'c-bl' : 'c-tl') : (g.by >= g.ay ? 'c-br' : 'c-tr')));
        b.style.left = L + 'px'; b.style.top = T + 'px';
        b.style.width = W + 'px'; b.style.height = H + 'px';
        dl.append(b);
      });
    }
  },

  /* ---------- interactions ---------- */
  bindDrag(card) {
    card.addEventListener('pointerdown', (e) => {
      if (this.tool !== 'cursor' || this.isFlow()) return;
      e.stopPropagation();
      if (e.shiftKey || (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.toggleSel(card, true); return; }
      if (this.sel.size) this.clearSel();
      card.setPointerCapture(e.pointerId);
      card.classList.add('drag');
      this.moved = false;
      const sx = e.clientX, sy = e.clientY;
      const ox = parseFloat(card.style.left) || 0, oy = parseFloat(card.style.top) || 0;
      const move = (ev) => {
        const dx = (ev.clientX - sx) / (this.zoom || 1), dy = (ev.clientY - sy) / (this.zoom || 1);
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

  /* ---------- multi-select on the board ---------- */
  toggleSel(card, add) {
    if (!add) this.sel.clear();
    if (this.sel.has(card)) this.sel.delete(card); else this.sel.add(card);
    this.paintSel();
  },

  clearSel() {
    this.sel.clear();
    this.paintSel();
  },

  paintSel() {
    if (!this.layer) return;
    this.layer.querySelectorAll('.card-abs').forEach(c => c.classList.toggle('sel', this.sel.has(c)));
    document.dispatchEvent(new CustomEvent('kasto:sel', { detail: { count: this.sel.size } }));
  },

  startMarquee(e, add) {
    const wrap = this.wrap;
    const r0 = wrap.getBoundingClientRect();
    const sx = e.clientX - r0.left, sy = e.clientY - r0.top;
    const box = el('div', 'marquee');
    wrap.append(box);
    const base = add ? new Set(this.sel) : new Set();
    let moved = false;
    const move = (ev) => {
      const x = ev.clientX - r0.left, y = ev.clientY - r0.top;
      if (Math.abs(x - sx) > 3 || Math.abs(y - sy) > 3) moved = true;
      const l = Math.min(sx, x), t = Math.min(sy, y), w = Math.abs(x - sx), h = Math.abs(y - sy);
      box.style.cssText = 'left:' + l + 'px;top:' + t + 'px;width:' + w + 'px;height:' + h + 'px';
      const L = l + r0.left, T = t + r0.top, R = L + w, B = T + h;
      this.sel = new Set(base);
      this.layer.querySelectorAll('.card-abs').forEach(c => {
        const cr = c.getBoundingClientRect();
        const hit = !(cr.right < L || cr.left > R || cr.bottom < T || cr.top > B);
        if (hit) this.sel.add(c);
      });
      this.paintSel();
    };
    const up = () => {
      box.remove();
      wrap.removeEventListener('pointermove', move);
      wrap.removeEventListener('pointerup', up);
      if (!moved && !add) this.clearSel();
      this.paintSel();
    };
    wrap.addEventListener('pointermove', move);
    wrap.addEventListener('pointerup', up);
  },

  bindPan() {
    const wrap = this.wrap;
    wrap.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    wrap.addEventListener('pointerdown', (e) => {
      if (this.isFlow()) return;
      if (e.target.closest('.card-abs') || e.target.closest('.toolbar') || e.target.closest('.zoom-pill')) return;
      const middle = e.button === 1, spaced = this.spaceDown;
      if (!middle && !spaced && e.button === 0 && this.tool === 'cursor') {
        // dragging empty board draws a selection box; space or middle-drag still pans
        e.preventDefault();
        this.startMarquee(e, e.shiftKey);
        return;
      }
      if (!middle && !spaced && (e.button !== 0 || this.tool !== 'cursor')) return;
      e.preventDefault();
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

  /* wheel = pan, ctrl/⌘ + wheel = zoom at the pointer, space or middle-drag = pan */
  bindZoom() {
    const wrap = this.wrap;
    wrap.addEventListener('wheel', (e) => {
      if (this.isFlow()) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = wrap.getBoundingClientRect();
        this.zoomBy(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
      } else {
        this.pan = this.clampPan({ x: this.pan.x - e.deltaX, y: this.pan.y - e.deltaY });
        this.applyPan();
        clearTimeout(this._pt);
        this._pt = setTimeout(() => this.savePan(), 320);
      }
    }, { passive: false });

    const typing = (t) => t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName || '') || t.isContentEditable);
    document.addEventListener('keydown', (e) => {
      if (!this.wrap || !this.layer || typing(e.target)) return;
      if (e.code === 'Space' && !this.isFlow()) {
        if (!this.spaceDown) { this.spaceDown = true; this.wrap.classList.add('spacepan'); }
        e.preventDefault();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === '+' || k === '=') { e.preventDefault(); this.zoomBy(1.2); }
      else if (k === '-' || k === '_') { e.preventDefault(); this.zoomBy(1 / 1.2); }
      else if (k === '0') { e.preventDefault(); this.resetZoom(); }
    });
    document.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && this.spaceDown) { this.spaceDown = false; if (this.wrap) this.wrap.classList.remove('spacepan'); }
    });
    window.addEventListener('blur', () => { this.spaceDown = false; if (this.wrap) this.wrap.classList.remove('spacepan'); });
  },

  zoomPill() {
    const p = el('div', 'zoom-pill');
    p.setAttribute('role', 'group');
    p.setAttribute('aria-label', CT('Zoom', 'التكبير'));
    const btn = (attrs, label, svg) => {
      const b = el('button');
      Object.entries(attrs).forEach(([k, v]) => b.setAttribute(k, v));
      b.type = 'button';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.innerHTML = svg;
      return b;
    };
    const ico = (d) => '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
    const out = btn({ 'data-z': 'out' }, CT('Zoom out (−)', 'تصغير (−)'), ico('<path d="M5 12h14"/>'));
    const pct = el('button', 'pct');
    pct.type = 'button';
    pct.title = CT('Back to 100%', 'رجّع 100%');
    pct.setAttribute('aria-label', CT('Back to 100%', 'رجّع 100%'));
    pct.textContent = '100%';
    const inn = btn({ 'data-z': 'in' }, CT('Zoom in (+)', 'تكبير (+)'), ico('<path d="M12 5v14M5 12h14"/>'));
    const fitb = btn({ 'data-z': 'fit' }, CT('Fit to screen (F)', 'ملاءمة الشاشة (F)'), ico('<path d="M4 9V5.5A1.5 1.5 0 015.5 4H9M15 4h3.5A1.5 1.5 0 0120 5.5V9M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15M9 20H5.5A1.5 1.5 0 014 18.5V15"/>'));
    out.onclick = () => this.zoomBy(1 / 1.25);
    inn.onclick = () => this.zoomBy(1.25);
    pct.onclick = () => this.resetZoom();
    fitb.onclick = () => this.fit();
    p.append(out, pct, inn, el('div', 'zsep'), fitb);
    return p;
  },

  paintZoom() {
    if (!this.pill) return;
    const z = this.zoom || 1;
    const pct = this.pill.querySelector('.pct');
    if (pct) pct.textContent = Math.round(z * 100) + '%';
    const out = this.pill.querySelector('[data-z="out"]'), inn = this.pill.querySelector('[data-z="in"]');
    if (out) out.disabled = z <= ZMIN + 0.001;
    if (inn) inn.disabled = z >= ZMAX - 0.001;
  },

  readPan() {
    try {
      const raw = localStorage.getItem('kasto.pan.' + (S.project && S.project.id));
      this._savedPan = !!raw;
      if (!raw) return { x: 0, y: 0 };
      const o = JSON.parse(raw);
      if (typeof o.x !== 'number' || typeof o.y !== 'number') return { x: 0, y: 0 };
      return { x: o.x, y: o.y };
    } catch { return { x: 0, y: 0 }; }
  },
  savePan() {
    try { localStorage.setItem('kasto.pan.' + (S.project && S.project.id), JSON.stringify(this.pan)); } catch { }
  },
  readZoom() {
    try {
      const z = Number(localStorage.getItem('kasto.zoom.' + (S.project && S.project.id)));
      return z >= ZMIN && z <= ZMAX ? z : 1;
    } catch { return 1; }
  },
  saveZoom() {
    try { localStorage.setItem('kasto.zoom.' + (S.project && S.project.id), String(this.zoom)); } catch { }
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
    const z = this.zoom || 1;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    // work in screen pixels: the layer is scaled, so the content box is too
    const bx1 = b.x1 * z, by1 = b.y1 * z, bx2 = b.x2 * z, by2 = b.y2 * z;
    const bw = b.w * z, bh = b.h * z;
    // keep at least ~35% of the viewport covered by content on each axis
    const kx = Math.min(bw, W * 0.35), ky = Math.min(bh, H * 0.35);
    const minX = kx - bx2, maxX = W - kx - bx1;
    const minY = ky - by2, maxY = H - ky - by1;
    return {
      x: Math.max(Math.min(p.x, maxX), Math.min(minX, maxX)),
      y: Math.max(Math.min(p.y, maxY), Math.min(minY, maxY))
    };
  },

  visibleFraction() {
    const b = this.bounds();
    if (!b || !this.wrap) return 1;
    const z = this.zoom || 1;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    const bx1 = b.x1 * z, by1 = b.y1 * z, bx2 = b.x2 * z, by2 = b.y2 * z;
    const vx1 = Math.max(bx1, -this.pan.x), vy1 = Math.max(by1, -this.pan.y);
    const vx2 = Math.min(bx2, W - this.pan.x), vy2 = Math.min(by2, H - this.pan.y);
    const iw = Math.max(0, vx2 - vx1), ih = Math.max(0, vy2 - vy1);
    const area = (bx2 - bx1) * (by2 - by1);
    return area > 0 ? (iw * ih) / area : 0;
  },

  /* fit: scale the whole board so every card sits inside the viewport, then center it */
  fit(margin) {
    const b = this.bounds();
    if (!b || !this.wrap) return;
    const m = margin || 28;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    // the header and the tab strip sit over the top of the canvas on a phone: fit inside what is
    // actually visible, or the first row opens half hidden behind the tabs
    let topInset = 0;
    try {
      const tabs = document.querySelector('.proj-tabs');
      if (tabs) {
        const wr = this.wrap.getBoundingClientRect(), tr = tabs.getBoundingClientRect();
        topInset = Math.max(0, Math.min(H * 0.45, tr.bottom - wr.top));
      }
    } catch { }
    if (this.isFlow()) {
      // stacked cards scroll inside a wrap that starts under the floating header: give the first
      // card the header's height of room so it opens below the tabs, not behind them
      try { this.wrap.style.paddingTop = topInset ? Math.round(topInset + 10) + 'px' : ''; } catch { }
      this.animateTo(1, { x: 0, y: 0 }); this.wrap.scrollIntoView({ block: 'start' }); return;
    }
    // the tool rail owns the left edge of the board: fit inside the space it leaves, so no card
    // opens underneath it
    let leftInset = 0;
    try {
      const tb = document.querySelector('.toolbar');
      if (tb) leftInset = Math.max(0, Math.min(W * 0.22, tb.getBoundingClientRect().width + 20));
    } catch { }
    const availH = Math.max(120, H - topInset);
    const availW = Math.max(160, W - leftInset);
    const raw = Math.min((availW - m * 2) / Math.max(1, b.w), (availH - m * 2) / Math.max(1, b.h));
    // never magnify past 100%: a two-card board should not blow up
    const fitZ = Math.min(1, raw);
    // a fitted board that shrinks the cards below reading size is not fitted, it is unreadable:
    // keep a readable floor and open on the first cards instead
    const READ_MIN = 0.55;
    const z = Math.round(Math.max(ZMIN, Math.min(1, Math.max(fitZ, READ_MIN))) * 100) / 100;
    let x, y;
    if (fitZ >= READ_MIN) {
      x = leftInset + (availW - b.w * z) / 2 - b.x1 * z;
      y = topInset + (availH - b.h * z) / 2 - b.y1 * z;
    } else {
      // too big to fit at a readable size: anchor the top-right corner (RTL start) and let it pan
      x = leftInset + (availW - m) - (b.x1 + b.w) * z;
      y = topInset + m - b.y1 * z;
    }
    this.animateTo(z, { x: Math.round(x), y: Math.round(y) });
  },

  /* spotlight: frame the cards that belong to one person, in the middle of the board */
  focusOn(taskIds) {
    if (!this.wrap || !this.layer || !taskIds || !taskIds.length) return false;
    const want = new Set(taskIds.filter(Boolean));
    if (!want.size) return false;
    const cards = [...this.layer.querySelectorAll('.card-abs[data-task]')]
      .filter(c => want.has(c.dataset.task));
    if (!cards.length) return false;
    const wrapR = this.wrap.getBoundingClientRect();
    const z0 = this.zoom || 1;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    cards.forEach(c => {
      const r = c.getBoundingClientRect();
      const lx = (r.left - wrapR.left - this.pan.x) / z0;
      const ly = (r.top - wrapR.top - this.pan.y) / z0;
      x1 = Math.min(x1, lx); y1 = Math.min(y1, ly);
      x2 = Math.max(x2, lx + r.width / z0); y2 = Math.max(y2, ly + r.height / z0);
    });
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight, m = 54;
    const raw = Math.min((W - m * 2) / Math.max(1, x2 - x1), (H - m * 2) / Math.max(1, y2 - y1));
    const z = Math.round(Math.max(ZMIN, Math.min(1.05, raw)) * 100) / 100;
    const x = (W - (x2 - x1) * z) / 2 - x1 * z;
    const y = (H - (y2 - y1) * z) / 2 - y1 * z;
    this.animateTo(z, { x: Math.round(x), y: Math.round(y) });
    return true;
  },

  /* zoom around a focal point given in wrap-viewport pixels (default: center) */
  setZoom(z, fx, fy) {
    if (!this.wrap) return;
    const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
    const nz = Math.round(Math.max(ZMIN, Math.min(ZMAX, z)) * 100) / 100;
    if (Math.abs(nz - this.zoom) < 0.005) return;
    if (this.isFlow()) { this.animateTo(nz, this.pan); return; }
    const cx = fx == null ? W / 2 : fx, cy = fy == null ? H / 2 : fy;
    const k = nz / this.zoom;
    const nx = cx - (cx - this.pan.x) * k;
    const ny = cy - (cy - this.pan.y) * k;
    this.animateTo(nz, { x: Math.round(nx), y: Math.round(ny) });
  },
  zoomBy(f, fx, fy) { this.setZoom(this.zoom * f, fx, fy); },
  resetZoom() { this.setZoom(1); this.pan = this.clampPan(this.pan); this.applyPan(); this.savePan(); },

  animateTo(z, pan) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.zoom = Math.round(Math.max(ZMIN, Math.min(ZMAX, z)) * 100) / 100;
    this.pan = this.isFlow() ? pan : this.clampPan(pan);
    if (reduce || this.isFlow()) { this.applyPan(); }
    else {
      const nodes = [this.layer, this.wires, this.depWires].filter(Boolean);
      nodes.forEach(n => { n.style.transition = 'transform .26s cubic-bezier(.22,.61,.36,1)'; });
      this.applyPan();
      clearTimeout(this._zt);
      this._zt = setTimeout(() => nodes.forEach(n => { n.style.transition = ''; }), 280);
    }
    this.savePan();
    this.saveZoom();
    this.paintZoom();
  },

  applyPan() {
    const z = this.zoom || 1;
    const flow = this.isFlow();
    if (this.layer) {
      if (flow) { this.layer.style.transform = ''; this.layer.style.zoom = z === 1 ? '' : String(z); }
      else { this.layer.style.zoom = ''; this.layer.style.transform = 'translate(' + this.pan.x + 'px,' + this.pan.y + 'px) scale(' + z + ')'; }
    }
    if (this.wires) {
      if (flow) { this.wires.style.transform = ''; this.wires.style.zoom = ''; }
      else { this.wires.style.zoom = ''; this.wires.style.transform = 'translate(' + this.pan.x + 'px,' + this.pan.y + 'px) scale(' + z + ')'; }
    }
  },

  /* ---------- toolbar ---------- */
  toolbar() {
    const t = el('div', 'toolbar');
    // the same tools on every width: the phone board used to lose the whole set (and fit) to a
    // layout race, which is what made the canvas look like it had no tools at 390
    const tools = [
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
    const fitBtn = el('button');
    fitBtn.dataset.tool = 'fit';
    fitBtn.title = CT('Fit to screen (F)', 'ملاءمة الشاشة (F)');
    fitBtn.setAttribute('aria-label', CT('Fit to screen', 'ملاءمة الشاشة'));
    fitBtn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5.5A1.5 1.5 0 015.5 4H9M15 4h3.5A1.5 1.5 0 0120 5.5V9M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15M9 20H5.5A1.5 1.5 0 014 18.5V15"/></svg>';
    fitBtn.onclick = () => this.fit();
    t.append(el('div', 'sep'), fitBtn);
    const add = el('button');
    add.dataset.tool = 'add';
    add.title = CT('New note', 'نوت جديد');
    add.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    add.onclick = () => { if (this.isFlow()) this.composer(null, null); else this.setTool('text'); };
    t.append(add);
    return t;
  },

  setTool(k) {
    this.tool = k;
    $$('.toolbar button').forEach(b => b.classList.toggle('on', !!b.dataset.tool && b.dataset.tool === k && k !== 'fit' && k !== 'add'));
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
      if (this.isFlow()) { this.composer(null, null); return; }
      const r = this.wrap.getBoundingClientRect();
      const x = (e.clientX - r.left - this.pan.x) / (this.zoom || 1), y = (e.clientY - r.top - this.pan.y) / (this.zoom || 1);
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

  /* the pill on a cursor: avatar + name, and an AI tag + working dots for an agent */
  cursorHTML(kind, name, verb) {
    const agent = kind === 'agent';
    const av = '<span class="av2" style="' + (agent ? 'background:rgba(255,255,255,.22);color:#fff' : 'background:rgba(255,255,255,.92);color:#FF6B4A') + '">' + (agent ? '✦' : esc(initials(name || '?'))) + '</span>';
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="' + (agent ? '#6C5CE7' : '#FF6B4A') + '"><path d="M5 3l14 10-6 1.5L10.5 21 5 3z"/></svg>' +
      '<span class="lbl">' + av + esc(name || '') + (agent ? '<span class="ai">AI</span>' : '') +
      (verb ? '<span class="work"><i></i><i></i><i></i></span>' + esc(verb) : '') + '</span>';
  },

  paintGhosts() {
    this.paintPeerActivity();
    if (!this.wrap) return;
    $$('.peer-cursor', this.wrap).forEach(g => g.remove());
    const sp = (typeof S !== 'undefined' && S.spot) ? S.spot : null;
    this.peers.forEach(p => {
      if (p.cx == null) return;
      // while following one person, everyone else steps back
      const away = sp && p.id !== sp.id ? ' dim' : '';
      const g = el('div', 'peer-cursor' + (p.kind === 'agent' ? ' agent' : '') + away);
      g.style.transform = 'translate(' + p.cx + 'px,' + p.cy + 'px)';
      g.innerHTML = this.cursorHTML(p.kind, p.name, p.act ? actLabel(p.act.t) : '');
      this.wrap.append(g);
    });
    this.paintAgentWork();
  },

  /* agents that touched something in the last hour keep a working cursor by that card:
     it is driven by their real activity, not by a timer */
  paintAgentWork() {
    if (!this.wrap || this.isFlow()) return;
    $$('.agent-work', this.wrap).forEach(g => g.remove());
    const now = Date.now();
    const latest = new Map();
    (S.feed || []).forEach(f => {
      const w = f.who || {};
      if (w.kind !== 'agent') return;
      const at = f.at ? new Date(f.at).getTime() : 0;
      if (!at || now - at > 24 * 3600000) return;
      const key = w.id || w.display_name || 'agent';
      if (!latest.has(key)) latest.set(key, f);
    });
    const wrapRect = this.wrap.getBoundingClientRect();
    const sp = (typeof S !== 'undefined' && S.spot) ? S.spot : null;
    const picks = sp ? [...latest.entries()].filter(([, f]) => f.who && f.who.id === sp.id) : [...latest.entries()].slice(0, 2);
    picks.forEach(([key, f], i) => {
      const verb = f.kind === 'note' ? 'بيكتب' : f.kind === 'reply' ? 'بيرد' : f.kind === 'task' ? 'على تاسك' : 'بيشتغل';
      // only ever park on a card that is really on the board, never on a made-up spot
      const card = this.cardForFeed(f);
      if (!card) return;
      const r = card.getBoundingClientRect();
      if (r.bottom < wrapRect.top || r.top > wrapRect.bottom) return;
      let x = r.left - wrapRect.left + Math.min(70, r.width * .5);
      let y = r.top - wrapRect.top + Math.min(46, r.height * .4);
      const g = el('div', 'peer-cursor agent agent-work');
      const maxX = Math.min(this.wrap.clientWidth, window.innerWidth) - 80;
      const maxY = Math.min(this.wrap.clientHeight, window.innerHeight) - 60;
      x = Math.max(12, Math.min(maxX, x));
      y = Math.max(12, Math.min(maxY, y));
      g.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      g.innerHTML = this.cursorHTML('agent', f.who.display_name, verb);
      this.wrap.append(g);
    });
  },

  cardForFeed(f) {
    if (!this.layer) return null;
    if (f.note_id) { const c = this.layer.querySelector('.card-abs[data-note="' + f.note_id + '"]'); if (c) return c; }
    const title = String(f.item_title || f.text || '').slice(0, 18);
    if (title) {
      const hit = [...this.layer.querySelectorAll('.card-abs')].find(c => (c.textContent || '').includes(title));
      if (hit) return hit;
    }
    return null;
  }
};

function icon(name) {
  const p = {
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    check: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 12l3 3 7-7"/>'
  }[name] || '';
  return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
}
