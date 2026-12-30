(() => {
  'use strict';

  const EXPENSE_CATEGORIES = [
    'Lugar',
    'Catering',
    'Decoración',
    'Fotografía y Video',
    'Música / DJ',
    'Vestuario',
    'Papelería',
    'Torta / Dulces',
    'Transporte',
    'Otros'
  ];
  const GUEST_GROUPS = ['Familia Novia', 'Familia Novio', 'Amigos', 'Iglesia', 'Trabajo', 'Otros'];
  const DIET_OPTIONS = ['Estándar', 'Vegetariano', 'Vegano', 'Sin gluten', 'Infantil'];
  const CHART_COLORS = ['#451414', '#423c23', '#b38d4c', '#7c4338', '#5e6b4a', '#9c8369'];

  const PALETTES_3D = {
    heliconias: {
      cloth: '#dfd3c1',      // Cream linen
      altCloth: '#451414',   // Burgundy accent tables
      runner: '#423c23',     // Olive green moss runner
      flower1: '#4d1418',    // Deep burgundy roses
      flower2: '#ede3d5',    // Cream blossoms
      foliage: '#423c23',    // Olive green
      chair: '#4d3a2c',
      wood: '#7c5c40',
      candle: '#7a1c1f'
    },
    burgundy_rich: {
      cloth: '#451414',
      altCloth: '#5a1b1b',
      runner: '#cebea8',
      flower1: '#751a20',
      flower2: '#f3eadc',
      foliage: '#3d3822',
      chair: '#463326',
      wood: '#6f5138',
      candle: '#efe3d1'
    },
    olive_garden: {
      cloth: '#e6dccb',
      altCloth: '#d8ccb7',
      runner: '#423c23',
      flower1: '#f5efe6',
      flower2: '#451414',
      foliage: '#4c5230',
      chair: '#604b37',
      wood: '#8c6b4d',
      candle: '#f2e6d0'
    }
  };

  const MOODS_3D = {
    night: { bgTop: '#161114', bgBot: '#2a1d1f', floor1: '#2e2b21', floor2: '#3b3528', bulb: '#ffdd94', text: '#f7efe3' },
    sunset: { bgTop: '#3e2932', bgBot: '#cf8e63', floor1: '#59503b', floor2: '#6b5e46', bulb: '#ffe5ab', text: '#fff6ea' },
    day: { bgTop: '#a9c7d8', bgBot: '#e3e2d5', floor1: '#6e7652', floor2: '#818863', bulb: '#fff6d6', text: '#221b18' }
  };

  let state = null;
  let activeTab = 'overview';
  let selectedTableId = null;
  let scheduleView = 'timeline';
  let budgetView = 'expenses';
  let tableScreenHits = [];

  const cam3D = {
    yaw: 0.56,
    pitch: 0.59,
    zoom: 1.0,
    mood: 'night',
    palette: 'heliconias',
    lights: true,
    arch: true,
    centerpieces: true,
    labels: true,
    guests: true,
    autoRotate: false
  };

  const ROOM_SVG_SCALE = 40; // 26m*40=1040, 18m*40=720

  // ---------- Helpers ----------
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function roomW() { return Number(state?.settings?.roomWidth) || 26; }
  function roomH() { return Number(state?.settings?.roomHeight) || 18; }

  function fmtMoney(amount) {
    const n = Number(amount) || 0;
    const cur = state?.settings?.currency || 'COP';
    try {
      return new Intl.NumberFormat(cur === 'COP' ? 'es-CO' : cur === 'EUR' ? 'es-ES' : 'en-US', {
        style: 'currency',
        currency: cur,
        maximumFractionDigits: cur === 'COP' ? 0 : 2
      }).format(n);
    } catch {
      return `${cur} ${Math.round(n).toLocaleString('es-CO')}`;
    }
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const [y, m, d] = String(iso).split('-').map(Number);
    if (!y || !m || !d) return iso;
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return `${d} ${months[m - 1]} ${y}`;
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  async function api(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { credentials: 'same-origin', ...opts, headers });
    if (res.status === 401) {
      showLock();
      throw new Error('PIN requerido');
    }
    if (!res.ok) {
      let detail = `Error ${res.status}`;
      try {
        const j = await res.json();
        detail = j.detail || detail;
      } catch { /* ignore */ }
      throw new Error(detail);
    }
    const ct = res.headers.get('content-type') || '';
    return ct.includes('application/json') ? res.json() : res.text();
  }

  function showLock() {
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('lock-screen').classList.remove('hidden');
    document.getElementById('login-pin').focus();
  }

  function showApp() {
    document.getElementById('lock-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
  }

  async function loadState(quiet = false) {
    const prevY = window.scrollY;
    state = await api('/api/state');
    if (!selectedTableId || !state.tables.find(t => t.id === selectedTableId)) {
      selectedTableId = state.tables[0]?.id || null;
    }
    showApp();
    renderAll();
    if (prevY > 0) requestAnimationFrame(() => window.scrollTo(0, prevY));
    if (!quiet) toast('Sincronizado con la base de datos');
  }

  // ---------- Computed ----------
  function guestTotals() {
    let total = 0, confirmed = 0, pending = 0, declined = 0, assigned = 0;
    state.guests.forEach(g => {
      const n = Number(g.partySize) || 1;
      total += n;
      if (g.rsvp === 'confirmado') confirmed += n;
      else if (g.rsvp === 'declinado') declined += n;
      else pending += n;
      if (g.tableId && g.rsvp !== 'declinado') assigned += n;
    });
    const capacity = state.tables.reduce((s, t) => s + (Number(t.capacity) || 0), 0);
    const active = total - declined;
    return { total, active, confirmed, pending, declined, assigned, capacity };
  }

  function tableOccupied(tid) {
    return state.guests
      .filter(g => g.tableId === tid && g.rsvp !== 'declinado')
      .reduce((s, g) => s + (Number(g.partySize) || 1), 0);
  }

  function expenseStats(eid) {
    const e = state.expenses.find(x => x.id === eid);
    const cost = e ? (Number(e.actual) > 0 ? Number(e.actual) : Number(e.estimated) || 0) : 0;
    const linked = state.payments.filter(p => p.expenseId === eid);
    const paid = linked.filter(p => p.status === 'pagado').reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const scheduled = linked.filter(p => p.status === 'programado').reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const balance = Math.max(0, cost - paid);
    let status = 'pendiente';
    if (cost > 0 && paid >= cost) status = 'pagado';
    else if (paid > 0) status = 'parcial';
    return { cost, paid, scheduled, balance, status };
  }

  function budgetTotals() {
    const estimated = state.expenses.reduce((s, e) => s + (Number(e.estimated) || 0), 0);
    const actual = state.expenses.reduce((s, e) => s + (Number(e.actual) > 0 ? Number(e.actual) : Number(e.estimated) || 0), 0);
    const paid = state.payments.filter(p => p.status === 'pagado').reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const scheduled = state.payments.filter(p => p.status === 'programado').reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const totalBudget = Number(state.settings.budgetTotal) || 0;
    const pending = Math.max(0, actual - paid);
    return { estimated, actual, paid, scheduled, pending, totalBudget };
  }

  function unitCostStats() {
    const active = state.guests.filter(g => g.rsvp !== 'declinado');
    const p120 = active.filter(g => (g.phase || '150') === '120').reduce((s, g) => s + (Number(g.partySize) || 1), 0);
    const p150 = active.filter(g => (g.phase || '150') === '150').reduce((s, g) => s + (Number(g.partySize) || 1), 0);
    const baseLabel = p120 > 0 ? 'Fase 120' : 'Fase 150';
    const baseCount = p120 > 0 ? p120 : p150;

    let sharedCost = 0;
    let individualCost = 0;
    let individualCount = 0;
    state.expenses.forEach(e => {
      const cost = Number(e.actual) > 0 ? Number(e.actual) : Number(e.estimated) || 0;
      if (e.perGuest === false) {
        individualCost += cost;
        individualCount += 1;
      } else {
        sharedCost += cost;
      }
    });
    const unitCost = baseCount > 0 ? sharedCost / baseCount : 0;
    return { baseLabel, baseCount, sharedCost, individualCost, individualCount, unitCost };
  }

  function rsvpBadge(rsvp) {
    if (rsvp === 'confirmado') return '<span class="badge badge-success">Confirmado</span>';
    if (rsvp === 'declinado') return '<span class="badge badge-danger">Declinado</span>';
    return '<span class="badge badge-warning">Pendiente</span>';
  }

  function budgetBadge(st) {
    if (st === 'pagado') return '<span class="badge badge-success">Pagado</span>';
    if (st === 'parcial') return '<span class="badge badge-warning">Abono parcial</span>';
    return '<span class="badge badge-neutral">Pendiente</span>';
  }

  // ---------- Modal ----------
  function openModal(title, html, onMount) {
    document.getElementById('modal-title').textContent = title;
    const body = document.getElementById('modal-body');
    body.innerHTML = html;
    document.getElementById('modal-root').classList.remove('hidden');
    if (onMount) onMount(body);
  }
  function closeModal() { document.getElementById('modal-root').classList.add('hidden'); }
  function confirmModal(title, msg, label, onYes) {
    openModal(title, `
      <p style="margin:0;font-size:13.5px;color:var(--ink);">${esc(msg)}</p>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" id="cf-no">Cancelar</button>
        <button type="button" class="btn btn-danger" id="cf-yes">${esc(label || 'Confirmar')}</button>
      </div>
    `, body => {
      body.querySelector('#cf-no').onclick = closeModal;
      body.querySelector('#cf-yes').onclick = async () => { closeModal(); await onYes(); };
    });
  }
  document.getElementById('modal-close').onclick = closeModal;
  document.getElementById('modal-root').addEventListener('click', e => {
    if (e.target.id === 'modal-root') closeModal();
  });

  function getCountdownParts() {
    const s = state?.settings;
    if (!s?.date) return null;
    const target = new Date(`${s.date}T${s.time || '16:00'}:00`);
    const diff = target - new Date();
    const past = diff < 0;
    const abs = Math.abs(diff);
    const days = Math.floor(abs / 86400000);
    const hours = Math.floor((abs % 86400000) / 3600000);
    const mins = Math.floor((abs % 3600000) / 60000);
    return { days, hours, mins, past, totalDays: Math.ceil(diff / 86400000) };
  }

  // ---------- Header & Tabs ----------
  function renderHeader() {
    const s = state.settings;
    document.getElementById('hdr-couple').textContent = s.couple || 'Josué & Sara';
    document.getElementById('hdr-meta').textContent = `${s.venue} · ${fmtDate(s.date)} · ${s.time || '16:00'}`;
    const cd = document.getElementById('hdr-countdown');
    const cp = getCountdownParts();
    if (cp) {
      if (cp.past) cd.textContent = `Hace ${cp.days} días`;
      else if (cp.days === 0 && cp.hours === 0) cd.textContent = '¡Es hoy!';
      else cd.textContent = `Faltan ${cp.days} días · ${cp.hours}h ${cp.mins}m`;
    } else {
      cd.textContent = 'Fecha por definir';
    }

    const dbBadge = document.getElementById('hdr-db-badge');
    const mode = state.meta?.dbMode || 'sqlite-local';
    dbBadge.textContent = mode === 'turso' ? 'Turso SQLite 24/7' : mode === 'sqlite-ephemeral' ? 'SQLite temporal' : 'SQLite local';
    dbBadge.className = `badge ${mode === 'turso' ? 'badge-success' : mode === 'sqlite-ephemeral' ? 'badge-warning' : 'badge-olive'}`;

    document.getElementById('ephemeral-banner').classList.toggle('hidden', !state.meta?.ephemeralWarning);
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.tab-btn, .mnav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    ['overview', 'guests', 'seating', 'venue3d', 'schedule', 'calendar', 'budget'].forEach(t => {
      document.getElementById('tab-' + t).classList.toggle('hidden', t !== tab);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    renderCurrent();
  }

  function renderAll() {
    if (!state) return;
    renderHeader();
    renderCurrent();
  }

  function renderCurrent() {
    if (activeTab === 'overview') renderOverview();
    else if (activeTab === 'guests') renderGuests();
    else if (activeTab === 'seating') renderSeating();
    else if (activeTab === 'venue3d') { resize3D(); draw3D(); }
    else if (activeTab === 'schedule') renderSchedule();
    else if (activeTab === 'budget') renderBudget();
  }

  // ---------- OVERVIEW ----------
  function renderOverview() {
    const gt = guestTotals();
    const bt = budgetTotals();
    const uc = unitCostStats();
    const cp = getCountdownParts();
    const est = Number(state.settings.estimatedGuests) || 120;
    const doneTasks = state.checklist.filter(c => c.done).length;
    const totalTasks = state.checklist.length;
    const taskPct = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;

    const banner = document.getElementById('overview-countdown-banner');
    if (cp && !cp.past) {
      banner.innerHTML = `
        <div>
          <div style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.14em;color:#cebea8;font-weight:600;">Cuenta regresiva al gran día</div>
          <div style="font-family:var(--font-display);font-size:28px;font-weight:600;line-height:1.1;margin-top:2px;">${esc(fmtDate(state.settings.date))} · ${esc(state.settings.time || '16:00')}</div>
          <div style="font-size:13px;color:#e8ddd0;margin-top:2px;">${esc(state.settings.venue)}</div>
        </div>
        <div class="countdown-digits">
          <div class="cd-unit"><div class="cd-num tabular">${cp.days}</div><div class="cd-lbl">Días</div></div>
          <div class="cd-unit"><div class="cd-num tabular">${String(cp.hours).padStart(2, '0')}</div><div class="cd-lbl">Horas</div></div>
          <div class="cd-unit"><div class="cd-num tabular">${String(cp.mins).padStart(2, '0')}</div><div class="cd-lbl">Minutos</div></div>
        </div>
      `;
    } else {
      banner.innerHTML = `<div><strong>${esc(state.settings.couple)}</strong> · ${esc(fmtDate(state.settings.date))}</div>`;
    }

    document.getElementById('overview-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Invitados en lista</div>
        <div class="kpi-value tabular">${gt.active} <span style="font-size:15px;color:var(--ink-muted);font-family:var(--font-sans);font-weight:400;">/ ${est}</span></div>
        <div class="kpi-sub tabular">${uc.baseCount} en ${uc.baseLabel} · ${gt.confirmed} confirmados</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Capacidad de mesas</div>
        <div class="kpi-value tabular">${gt.assigned} <span style="font-size:15px;color:var(--ink-muted);font-family:var(--font-sans);font-weight:400;">/ ${gt.capacity}</span></div>
        <div class="kpi-sub tabular">${state.tables.length} mesas configuradas</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Gasto comprometido</div>
        <div class="kpi-value tabular truncate" style="font-size:23px;">${esc(fmtMoney(bt.actual))}</div>
        <div class="kpi-sub tabular">${uc.baseCount > 0 ? `Unitario (${uc.baseLabel}): ${esc(fmtMoney(uc.unitCost))}` : 'Sin invitados en fase menor'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total pagado (abonos)</div>
        <div class="kpi-value tabular truncate" style="font-size:23px;color:var(--success);">${esc(fmtMoney(bt.paid))}</div>
        <div class="kpi-sub tabular">Saldo: ${esc(fmtMoney(bt.pending))}</div>
      </div>
    `;

    const guestPct = Math.min(100, Math.round((gt.active / Math.max(1, est)) * 100));
    const seatPct = gt.capacity > 0 ? Math.min(100, Math.round((gt.assigned / gt.capacity) * 100)) : 0;
    const paidPct = bt.actual > 0 ? Math.min(100, Math.round((bt.paid / bt.actual) * 100)) : 0;

    document.getElementById('overview-progress').innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
            <span>Invitados registrados vs meta (${est})</span><strong class="tabular">${gt.active} (${guestPct}%)</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${guestPct}%;background:var(--olive);"></div></div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
            <span>Sillas asignadas en el plano</span><strong class="tabular">${gt.assigned}/${gt.capacity} (${seatPct}%)</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${seatPct}%;background:var(--burgundy);"></div></div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
            <span>Abonos pagados vs comprometido</span><strong class="tabular">${paidPct}%</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${paidPct}%;background:var(--success);"></div></div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
            <span>Checklist de preparativos</span><strong class="tabular">${doneTasks}/${totalTasks} (${taskPct}%)</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${taskPct}%;background:var(--brass);"></div></div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;padding-top:4px;">
          <button class="btn btn-primary btn-sm" data-goto="guests" type="button">Agregar invitados</button>
          <button class="btn btn-olive btn-sm" data-goto="venue3d" type="button">Abrir Simulación 3D</button>
          <button class="btn btn-secondary btn-sm" data-goto="budget" type="button">Registrar gasto</button>
        </div>
      </div>
    `;

    // Budget chart
    const cats = {};
    state.expenses.forEach(e => {
      const st = expenseStats(e.id);
      if (!cats[e.category]) cats[e.category] = { cost: 0, paid: 0 };
      cats[e.category].cost += st.cost;
      cats[e.category].paid += st.paid;
    });
    const entries = Object.entries(cats).sort((a, b) => b[1].cost - a[1].cost);
    const maxC = Math.max(1, ...entries.map(([, v]) => v.cost));
    document.getElementById('overview-budget-chart').innerHTML = entries.length
      ? `<div style="display:flex;flex-direction:column;gap:12px;">${entries.map(([cat, v], i) => {
          const w = Math.round((v.cost / maxC) * 100);
          const wp = v.cost > 0 ? Math.round((v.paid / v.cost) * 100) : 0;
          const col = CHART_COLORS[i % CHART_COLORS.length];
          return `<div>
            <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px;gap:8px;">
              <span>${esc(cat)}</span>
              <span class="tabular" style="color:var(--ink-muted);">${esc(fmtMoney(v.paid))} / ${esc(fmtMoney(v.cost))}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${w}%;background:${col}44;">
                <div class="progress-fill" style="width:${wp}%;background:${col};"></div>
              </div>
            </div>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty-box"><strong>Presupuesto listo para empezar</strong>Cuando agregues proveedores y abonos verás aquí el desglose por categoría.</div>`;

    // Upcoming payments + tasks
    const nextPay = state.payments.filter(p => p.status === 'programado').sort((a, b) => (a.date || '').localeCompare(b.date || '')).slice(0, 3);
    const nextTasks = state.checklist.filter(c => !c.done).slice(0, 3);
    const itemsHtml = [];
    nextPay.forEach(p => {
      const exp = state.expenses.find(e => e.id === p.expenseId);
      itemsHtml.push(`<div class="list-row">
        <div>
          <div style="font-weight:600;">Pago: ${esc(exp ? exp.vendor : 'Proveedor')}</div>
          <div style="font-size:12px;color:var(--ink-muted);">${fmtDate(p.date)} · ${esc(p.method)}</div>
        </div>
        <span class="badge badge-warning tabular">${esc(fmtMoney(p.amount))}</span>
      </div>`);
    });
    nextTasks.forEach(t => {
      itemsHtml.push(`<div class="list-row">
        <div>
          <div style="font-weight:500;">${esc(t.title)}</div>
          <div style="font-size:12px;color:var(--ink-muted);">${esc(t.phase)} · ${esc(t.owner)}</div>
        </div>
        <span class="badge badge-olive">${esc(t.priority)}</span>
      </div>`);
    });
    document.getElementById('overview-upcoming').innerHTML = itemsHtml.length
      ? `<div class="list-divide">${itemsHtml.join('')}</div>`
      : `<div class="empty-box"><strong>Sin pendientes por ahora</strong>Ve a Cronogramas para cargar una plantilla base o agrega tus primeros pagos programados.</div>`;
  }

  // ---------- GUESTS ----------
  function phaseBadge(phase) {
    const p = String(phase || '150');
    if (p === '120') return '<span class="badge badge-burgundy">Fase 120</span>';
    if (p === 'opcional') return '<span class="badge badge-neutral">Opcional</span>';
    return '<span class="badge badge-olive">Fase 150</span>';
  }

  function renderGuests() {
    const gt = guestTotals();
    const est = Number(state.settings.estimatedGuests) || 120;
    const f120 = state.guests.filter(g => g.rsvp !== 'declinado' && (g.phase || '150') === '120').reduce((s, g) => s + (Number(g.partySize) || 1), 0);
    const f150 = state.guests.filter(g => g.rsvp !== 'declinado' && (g.phase || '150') === '150').reduce((s, g) => s + (Number(g.partySize) || 1), 0);
    const fOpt = state.guests.filter(g => g.rsvp !== 'declinado' && g.phase === 'opcional').reduce((s, g) => s + (Number(g.partySize) || 1), 0);

    document.getElementById('guest-stats').innerHTML = `
      <span class="badge badge-burgundy tabular">Fase 120: ${f120} / ${est}</span>
      <span class="badge badge-olive tabular">Fase 150: ${f150}</span>
      ${fOpt ? `<span class="badge badge-neutral tabular">Opcional: ${fOpt}</span>` : ''}
      <span class="badge badge-neutral tabular">Total activos: ${gt.active}</span>
      <span class="badge badge-success tabular">Confirmados: ${gt.confirmed}</span>
      <span class="badge badge-warning tabular">Sin mesa: ${gt.active - gt.assigned}</span>
    `;

    const diets = {};
    state.guests.filter(g => g.rsvp !== 'declinado').forEach(g => {
      const d = g.diet || 'Estándar';
      diets[d] = (diets[d] || 0) + (Number(g.partySize) || 1);
    });
    document.getElementById('guest-diet-summary').innerHTML = Object.entries(diets)
      .map(([d, n]) => `<span class="badge badge-neutral tabular">Menú ${esc(d)}: ${n}</span>`).join('');

    const q = (document.getElementById('guest-search').value || '').trim().toLowerCase();
    const fPhase = document.getElementById('guest-filter-phase').value;
    const fOrigin = document.getElementById('guest-filter-origin').value;
    const fRsvp = document.getElementById('guest-filter-rsvp').value;
    const fGrp = document.getElementById('guest-filter-group').value;
    const fSeat = document.getElementById('guest-filter-seat').value;

    const list = state.guests.filter(g => {
      const hay = `${g.name} ${g.city || ''} ${g.relation || ''} ${g.notes || ''} ${g.phone || ''} ${g.group || ''}`.toLowerCase();
      if (q && !hay.includes(q)) return false;
      if (fPhase !== 'all' && (g.phase || '150') !== fPhase) return false;
      if (fOrigin !== 'all' && (g.origin || '') !== fOrigin) return false;
      if (fRsvp !== 'all' && g.rsvp !== fRsvp) return false;
      if (fGrp !== 'all' && g.group !== fGrp) return false;
      if (fSeat === 'assigned' && !g.tableId) return false;
      if (fSeat === 'unassigned' && g.tableId) return false;
      return true;
    });

    document.getElementById('guests-empty').classList.toggle('hidden', list.length > 0);
    const seatSelectHtml = (g) => {
      if (g.rsvp === 'declinado') return '<span style="font-size:12px;color:var(--ink-muted);">N/A</span>';
      return `<select class="seat-mini-select" data-quick-seat="${g.id}" aria-label="Asignar mesa">
        <option value="">Sin mesa</option>
        ${state.tables.map(t => `<option value="${t.id}" ${g.tableId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
      </select>`;
    };

    document.getElementById('guests-tbody').innerHTML = list.map(g => {
      const sub = [g.city, g.phone, g.notes].filter(Boolean).join(' · ');
      const rel = [g.group, g.relation].filter(Boolean).join(' · ');
      return `<tr>
        <td>
          <div style="font-weight:600;">${esc(g.name)}</div>
          ${sub ? `<div style="font-size:12px;color:var(--ink-muted);">${esc(sub)}</div>` : ''}
        </td>
        <td class="center tabular" style="font-weight:600;">${g.partySize}</td>
        <td><button type="button" style="border:none;background:none;padding:0;cursor:pointer;" data-cycle-phase="${g.id}" title="Clic para mover entre Fase 120, 150 y Opcional">${phaseBadge(g.phase)}</button></td>
        <td style="font-size:12.5px;">${esc(g.origin || '—')}</td>
        <td style="font-size:12.5px;color:var(--ink-muted);">${esc(rel)}</td>
        <td><button type="button" style="border:none;background:none;padding:0;cursor:pointer;" data-cycle-rsvp="${g.id}" title="Clic para cambiar estado">${rsvpBadge(g.rsvp)}</button></td>
        <td>${seatSelectHtml(g)}</td>
        <td class="actions">
          <button class="btn btn-secondary btn-sm" data-edit-guest="${g.id}" type="button">Editar</button>
          <button class="btn btn-danger btn-sm" data-del-guest="${g.id}" type="button">Borrar</button>
        </td>
      </tr>`;
    }).join('');

    document.getElementById('guests-mobile-cards').innerHTML = list.map(g => {
      const sub = [g.city, g.relation, g.notes].filter(Boolean).join(' · ');
      return `<div class="guest-card">
        <div class="guest-card-top">
          <div style="min-width:0;">
            <div style="font-weight:700;font-size:13.5px;">${esc(g.name)}</div>
            ${sub ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">${esc(sub)}</div>` : ''}
          </div>
          <span class="badge badge-neutral tabular">${g.partySize} p.</span>
        </div>
        <div class="guest-card-meta">
          <button type="button" style="border:none;background:none;padding:0;cursor:pointer;" data-cycle-phase="${g.id}">${phaseBadge(g.phase)}</button>
          <button type="button" style="border:none;background:none;padding:0;cursor:pointer;" data-cycle-rsvp="${g.id}">${rsvpBadge(g.rsvp)}</button>
          ${g.origin ? `<span class="badge badge-neutral">${esc(g.origin)}</span>` : ''}
        </div>
        <div class="guest-card-actions">
          ${seatSelectHtml(g)}
          <div style="display:flex;gap:6px;">
            <button class="btn btn-secondary btn-sm" data-edit-guest="${g.id}" type="button">Editar</button>
            <button class="btn btn-danger btn-sm" data-del-guest="${g.id}" type="button">Borrar</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  function openGuestModal(gid) {
    const g = gid ? state.guests.find(x => x.id === gid) : null;
    const tOpts = ['<option value="">— Sin mesa asignada —</option>']
      .concat(state.tables.map(t => `<option value="${t.id}" ${g?.tableId === t.id ? 'selected' : ''}>${esc(t.name)} (${tableOccupied(t.id)}/${t.capacity})</option>`)).join('');
    openModal(g ? 'Editar invitado' : 'Nuevo invitado', `
      <form id="f-guest" style="display:flex;flex-direction:column;gap:10px;">
        <div>
          <label class="field-label">Nombre completo o familia *</label>
          <input name="name" class="field" required value="${esc(g?.name || '')}" placeholder="Ej. Familia Pérez Martínez" />
        </div>
        <div class="form-grid-2">
          <div>
            <label class="field-label">Fase</label>
            <select name="phase" class="field">
              <option value="120" ${(g?.phase || '120') === '120' ? 'selected' : ''}>Fase 120 (Prioritaria)</option>
              <option value="150" ${g?.phase === '150' ? 'selected' : ''}>Fase 150</option>
              <option value="opcional" ${g?.phase === 'opcional' ? 'selected' : ''}>Opcional / Lista de espera</option>
            </select>
          </div>
          <div>
            <label class="field-label">Origen</label>
            <select name="origin" class="field">
              <option value="JOSUE" ${g?.origin === 'JOSUE' ? 'selected' : ''}>JOSUE</option>
              <option value="SARA" ${g?.origin === 'SARA' ? 'selected' : ''}>SARA</option>
              <option value="AMBOS" ${g?.origin === 'AMBOS' ? 'selected' : ''}>AMBOS</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div>
            <label class="field-label">Puestos (incluye acompañantes)</label>
            <input name="partySize" type="number" min="1" max="20" class="field tabular" value="${g?.partySize || 1}" />
          </div>
          <div>
            <label class="field-label">Grupo</label>
            <select name="group" class="field">${GUEST_GROUPS.map(gr => `<option ${g?.group === gr ? 'selected' : ''}>${esc(gr)}</option>`).join('')}</select>
          </div>
        </div>
        <div class="form-grid-2">
          <div>
            <label class="field-label">Relación / Parentesco</label>
            <input name="relation" class="field" value="${esc(g?.relation || '')}" placeholder="Familia, Iglesia, Pareja, Amigo..." />
          </div>
          <div>
            <label class="field-label">Ciudad</label>
            <input name="city" class="field" value="${esc(g?.city || '')}" placeholder="CIÉNAGA, CERETÉ, MONTERÍA..." />
          </div>
        </div>
        <div class="form-grid-2">
          <div>
            <label class="field-label">Confirmación RSVP</label>
            <select name="rsvp" class="field">
              <option value="pendiente" ${g?.rsvp === 'pendiente' ? 'selected' : ''}>Pendiente</option>
              <option value="confirmado" ${g?.rsvp === 'confirmado' ? 'selected' : ''}>Confirmado</option>
              <option value="declinado" ${g?.rsvp === 'declinado' ? 'selected' : ''}>Declinado</option>
            </select>
          </div>
          <div>
            <label class="field-label">Menú / Dieta</label>
            <select name="diet" class="field">${DIET_OPTIONS.map(d => `<option ${g?.diet === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>
          </div>
        </div>
        <div class="form-grid-2">
          <div>
            <label class="field-label">Teléfono / WhatsApp</label>
            <input name="phone" class="field" value="${esc(g?.phone || '')}" placeholder="300 000 0000" />
          </div>
          <div>
            <label class="field-label">Mesa asignada</label>
            <select name="tableId" class="field">${tOpts}</select>
          </div>
        </div>
        <div>
          <label class="field-label">Notas</label>
          <textarea name="notes" rows="2" class="field" placeholder="Cupo, acompañantes, alergias...">${esc(g?.notes || '')}</textarea>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      body.querySelector('#f-guest').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
          name: fd.get('name').trim(),
          phase: fd.get('phase'),
          origin: fd.get('origin'),
          partySize: Math.max(1, parseInt(fd.get('partySize'), 10) || 1),
          group: fd.get('group'),
          relation: fd.get('relation').trim(),
          city: fd.get('city').trim(),
          rsvp: fd.get('rsvp'),
          diet: fd.get('diet'),
          phone: fd.get('phone').trim(),
          tableId: fd.get('rsvp') === 'declinado' ? null : (fd.get('tableId') || null),
          notes: fd.get('notes').trim()
        };
        if (g) await api(`/api/guests/${g.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/api/guests', { method: 'POST', body: JSON.stringify(payload) });
        closeModal();
        await loadState(true);
        toast(g ? 'Invitado actualizado' : 'Invitado guardado');
      });
    });
  }

  // ---------- SEATING ----------
  function renderSeating() {
    const gt = guestTotals();
    document.getElementById('room-dims-label').textContent = `${roomW()}m × ${roomH()}m`;
    document.getElementById('seating-stats').innerHTML = `
      <span class="badge badge-burgundy tabular">${gt.assigned} / ${gt.capacity} sillas ocupadas</span>
      <span class="badge badge-warning tabular">${gt.active - gt.assigned} sin mesa</span>
    `;
    const mSel = document.getElementById('mobile-table-select');
    if (mSel) {
      mSel.innerHTML = state.tables.map(t => `<option value="${t.id}" ${t.id === selectedTableId ? 'selected' : ''}>${esc(t.name)} (${tableOccupied(t.id)}/${t.capacity})</option>`).join('');
    }
    renderFloorplan();
    renderTableInspector();
    renderUnassigned();
  }

  function seatOffsets(t) {
    const pts = [];
    const cap = Math.max(1, Number(t.capacity) || 10);
    if (t.shape === 'sweetheart') {
      for (let i = 0; i < cap; i++) {
        pts.push({ dx: cap === 1 ? 0 : (i / (cap - 1) - 0.5) * 52, dy: 28 });
      }
    } else if (t.shape === 'rect') {
      const top = Math.ceil(cap / 2);
      const bot = cap - top;
      for (let i = 0; i < top; i++) pts.push({ dx: top === 1 ? 0 : (i / (top - 1) - 0.5) * 108, dy: -35 });
      for (let i = 0; i < bot; i++) pts.push({ dx: bot === 1 ? 0 : (i / (bot - 1) - 0.5) * 108, dy: 35 });
    } else {
      for (let i = 0; i < cap; i++) {
        const a = (i / cap) * Math.PI * 2 - Math.PI / 2;
        pts.push({ dx: Math.cos(a) * 40, dy: Math.sin(a) * 40 });
      }
    }
    return pts;
  }

  function renderFloorplan() {
    const svg = document.getElementById('floorplan-svg');
    const vw = roomW() * ROOM_SVG_SCALE;
    const vh = roomH() * ROOM_SVG_SCALE;
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    const out = [
      `<defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e4d9c8" stroke-width="1"/></pattern></defs>`,
      `<rect width="${vw}" height="${vh}" fill="url(#grid)"/>`,
      `<rect x="14" y="14" width="${vw - 28}" height="${vh - 28}" rx="16" fill="none" stroke="#c8b8a0" stroke-width="2" stroke-dasharray="7 5"/>`
    ];

    state.fixtures.forEach(f => {
      const cx = f.x * ROOM_SVG_SCALE, cy = f.y * ROOM_SVG_SCALE;
      const w = f.w * ROOM_SVG_SCALE, h = f.h * ROOM_SVG_SCALE;
      const isDance = f.type === 'dancefloor';
      out.push(`<g>
        <rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="${f.type === 'arch' ? 28 : 10}"
          fill="${isDance ? 'rgba(69,20,20,0.08)' : 'rgba(66,60,35,0.09)'}"
          stroke="${isDance ? '#451414' : '#8a7c66'}" stroke-width="1.4" stroke-dasharray="${isDance ? '6 4' : 'none'}"/>
        <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#4f4337" font-size="13" font-weight="600">${esc(f.label)}</text>
      </g>`);
    });

    state.tables.forEach(t => {
      const cx = t.x * ROOM_SVG_SCALE, cy = t.y * ROOM_SVG_SCALE;
      const sel = t.id === selectedTableId;
      const seats = seatOffsets(t);
      const states = [];
      state.guests.filter(g => g.tableId === t.id && g.rsvp !== 'declinado').forEach(g => {
        for (let i = 0; i < (Number(g.partySize) || 1); i++) states.push(g.rsvp);
      });
      const occ = states.length;
      const over = occ > t.capacity;
      const stroke = sel ? '#451414' : over ? '#7c1f24' : '#6f614f';

      let body = '';
      if (t.shape === 'sweetheart') {
        body = `<rect x="-44" y="-19" width="88" height="38" rx="14" fill="#451414" stroke="${sel ? '#b38d4c' : '#451414'}" stroke-width="${sel ? 3 : 1.5}"/>`;
      } else if (t.shape === 'rect') {
        body = `<rect x="-66" y="-25" width="132" height="50" rx="10" fill="#fcf9f4" stroke="${stroke}" stroke-width="${sel ? 2.5 : 1.5}"/>`;
      } else {
        body = `<circle cx="0" cy="0" r="28" fill="#fcf9f4" stroke="${stroke}" stroke-width="${sel ? 2.5 : 1.5}"/>`;
      }

      const dots = seats.map((p, i) => {
        const st = states[i];
        if (st === 'confirmado') return `<circle cx="${p.dx}" cy="${p.dy}" r="6" fill="#3e5c37" stroke="#fcf9f4" stroke-width="1.5"/>`;
        if (st === 'pendiente') return `<circle cx="${p.dx}" cy="${p.dy}" r="6" fill="#9a6b24" stroke="#fcf9f4" stroke-width="1.5"/>`;
        return `<circle cx="${p.dx}" cy="${p.dy}" r="5" fill="#f5efe6" stroke="#8a7c66" stroke-width="1" stroke-dasharray="2 2"/>`;
      }).join('');

      const txtColor = t.shape === 'sweetheart' ? '#f7efe3' : (over ? '#7c1f24' : '#241816');
      const ly = t.shape === 'sweetheart' ? -27 : 56;
      out.push(`<g class="fp-table" data-tid="${t.id}" transform="translate(${cx},${cy})" style="cursor:grab;">
        ${sel ? `<circle r="54" fill="rgba(69,20,20,0.09)"/>` : ''}
        ${dots}
        ${body}
        <text x="0" y="4" text-anchor="middle" fill="${txtColor}" font-size="12" font-weight="700">${occ}/${t.capacity}</text>
        <text x="0" y="${ly}" text-anchor="middle" fill="#241816" font-size="12.5" font-weight="600">${esc(t.name)}</text>
      </g>`);
    });

    svg.innerHTML = out.join('');
    svg.querySelectorAll('.fp-table').forEach(el => el.addEventListener('pointerdown', startDrag));
  }

  let drag = null;
  function startDrag(e) {
    const id = e.currentTarget.dataset.tid;
    const t = state.tables.find(x => x.id === id);
    if (!t) return;
    selectedTableId = id;
    const svg = document.getElementById('floorplan-svg');
    const r = svg.getBoundingClientRect();
    drag = { t, sx: e.clientX, sy: e.clientY, ox: t.x, oy: t.y, rx: (roomW() * ROOM_SVG_SCALE) / r.width, ry: (roomH() * ROOM_SVG_SCALE) / r.height, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    window.addEventListener('pointermove', onDrag);
    window.addEventListener('pointerup', endDrag);
  }
  function onDrag(e) {
    if (!drag) return;
    const dx = ((e.clientX - drag.sx) * drag.rx) / ROOM_SVG_SCALE;
    const dy = ((e.clientY - drag.sy) * drag.ry) / ROOM_SVG_SCALE;
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) drag.moved = true;
    let nx = drag.ox + dx, ny = drag.oy + dy;
    if (document.getElementById('toggle-snap').checked) {
      nx = Math.round(nx * 2) / 2;
      ny = Math.round(ny * 2) / 2;
    }
    drag.t.x = Math.max(1.5, Math.min(roomW() - 1.5, nx));
    drag.t.y = Math.max(1.5, Math.min(roomH() - 1.5, ny));
    renderFloorplan();
  }
  async function endDrag() {
    if (!drag) return;
    const moved = drag.moved;
    const t = drag.t;
    drag = null;
    window.removeEventListener('pointermove', onDrag);
    window.removeEventListener('pointerup', endDrag);
    renderTableInspector();
    renderUnassigned();
    if (moved) {
      await api(`/api/tables/${t.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: t.name, shape: t.shape, capacity: t.capacity, x: t.x, y: t.y, decor: t.decor || '' })
      });
    }
  }

  function renderTableInspector() {
    const box = document.getElementById('table-inspector');
    const t = state.tables.find(x => x.id === selectedTableId);
    if (!t) {
      box.innerHTML = '<div class="empty-box">Selecciona o crea una mesa para editarla.</div>';
      return;
    }
    const seated = state.guests.filter(g => g.tableId === t.id && g.rsvp !== 'declinado');
    const occ = tableOccupied(t.id);
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
        <div>
          <div style="font-family:var(--font-display);font-size:21px;font-weight:600;color:var(--burgundy);">${esc(t.name)}</div>
          <div style="font-size:12px;color:var(--ink-muted);">${t.shape === 'round' ? 'Redonda' : t.shape === 'rect' ? 'Rectangular' : 'Mesa Novios'} · Capacidad ${t.capacity}</div>
        </div>
        <span class="badge ${occ > t.capacity ? 'badge-danger' : 'badge-olive'} tabular">${occ}/${t.capacity}</span>
      </div>
      ${t.decor ? `<div style="font-size:12px;color:var(--ink-muted);margin-bottom:10px;">Decoración: ${esc(t.decor)}</div>` : ''}
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <button class="btn btn-secondary btn-sm" style="flex:1;" data-edit-table="${t.id}" type="button">Editar mesa</button>
        <button class="btn btn-danger btn-sm" data-del-table="${t.id}" type="button">Eliminar</button>
      </div>
      <div style="font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink-muted);margin-bottom:6px;">Asignados (${occ})</div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${seated.length ? seated.map(g => `<div class="item-box">
          <div style="min-width:0;">
            <div style="font-weight:600;" class="truncate">${esc(g.name)}</div>
            <div style="font-size:12px;color:var(--ink-muted);">${g.partySize} p. · ${esc(g.rsvp)}</div>
          </div>
          <button class="btn-link" style="color:var(--danger);" data-unassign="${g.id}" type="button">Quitar</button>
        </div>`).join('') : '<div style="font-size:12px;color:var(--ink-muted);">Aún sin invitados aquí.</div>'}
      </div>
    `;
  }

  function renderUnassigned() {
    const q = (document.getElementById('unassigned-search').value || '').trim().toLowerCase();
    const list = state.guests.filter(g => !g.tableId && g.rsvp !== 'declinado' && (!q || g.name.toLowerCase().includes(q)));
    const total = state.guests.filter(g => !g.tableId && g.rsvp !== 'declinado').reduce((s, g) => s + (Number(g.partySize) || 1), 0);
    document.getElementById('unassigned-count').textContent = total;
    document.getElementById('unassigned-list').innerHTML = list.length
      ? list.map(g => `<div class="item-box">
          <div style="min-width:0;">
            <div style="font-weight:600;" class="truncate">${esc(g.name)}</div>
            <div style="font-size:12px;color:var(--ink-muted);">${g.partySize} p. · ${esc(g.group)}</div>
          </div>
          <button class="btn btn-primary btn-sm" data-assign="${g.id}" ${selectedTableId ? '' : 'disabled'} type="button">Asignar</button>
        </div>`).join('')
      : '<div style="font-size:12px;color:var(--ink-muted);text-align:center;padding:8px;">Sin invitados pendientes por mesa.</div>';
  }

  function openTableModal(tid) {
    const t = tid ? state.tables.find(x => x.id === tid) : null;
    openModal(t ? 'Editar mesa' : 'Nueva mesa', `
      <form id="f-table" style="display:flex;flex-direction:column;gap:10px;">
        <div>
          <label class="field-label">Nombre *</label>
          <input name="name" class="field" required value="${esc(t?.name || '')}" placeholder="Ej. Mesa 13 — Amigos" />
        </div>
        <div class="form-grid-2">
          <div>
            <label class="field-label">Forma</label>
            <select name="shape" class="field">
              <option value="round" ${t?.shape === 'round' ? 'selected' : ''}>Redonda</option>
              <option value="rect" ${t?.shape === 'rect' ? 'selected' : ''}>Rectangular</option>
              <option value="sweetheart" ${t?.shape === 'sweetheart' ? 'selected' : ''}>Mesa Novios</option>
            </select>
          </div>
          <div>
            <label class="field-label">Capacidad</label>
            <input name="capacity" type="number" min="1" max="30" class="field tabular" value="${t?.capacity || 10}" />
          </div>
        </div>
        <div>
          <label class="field-label">Decoración / Centro de mesa</label>
          <input name="decor" class="field" value="${esc(t?.decor || '')}" placeholder="Ej. Mantel cream, camino oliva, velas borgoña" />
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      body.querySelector('#f-table').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
          name: fd.get('name').trim(),
          shape: fd.get('shape'),
          capacity: Math.max(1, parseInt(fd.get('capacity'), 10) || 10),
          x: t ? t.x : roomW() / 2,
          y: t ? t.y : roomH() / 2,
          decor: fd.get('decor').trim()
        };
        if (t) await api(`/api/tables/${t.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        else {
          const created = await api('/api/tables', { method: 'POST', body: JSON.stringify(payload) });
          selectedTableId = created.id;
        }
        closeModal();
        await loadState(true);
        toast(t ? 'Mesa actualizada' : 'Mesa creada');
      });
    });
  }

  // ---------- 3D SIMULATION ----------
  function resize3D() {
    const c = document.getElementById('venue-3d-canvas');
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth || 740;
    const h = window.innerWidth < 640 ? 340 : 470;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
  }

  function proj(x, y, z, cw, ch) {
    const cx = x - roomW() / 2;
    const cy = y - roomH() / 2;
    const rx = cx * Math.cos(cam3D.yaw) - cy * Math.sin(cam3D.yaw);
    const ry = cx * Math.sin(cam3D.yaw) + cy * Math.cos(cam3D.yaw);
    const py = ry * Math.sin(cam3D.pitch) - z * Math.cos(cam3D.pitch);
    const pz = ry * Math.cos(cam3D.pitch) + z * Math.sin(cam3D.pitch);
    const dist = 36 / cam3D.zoom;
    const scale = (Math.min(cw, ch) * 1.2) / Math.max(4, dist + pz);
    return { sx: cw / 2 + rx * scale, sy: ch / 2 + py * scale + 26, depth: pz, scale };
  }

  function poly3D(ctx, pts, cw, ch, fill, stroke, lw = 1) {
    const p2 = pts.map(p => proj(p[0], p[1], p[2], cw, ch));
    ctx.beginPath();
    p2.forEach((p, i) => (i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  function box3D(ctx, cx, cy, z0, w, d, h, cw, ch, top, sA, sB, stroke) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - d / 2, y1 = cy + d / 2, z1 = z0 + h;
    const faces = [
      { pts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], col: sA },
      { pts: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], col: sB },
      { pts: [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], col: sA },
      { pts: [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], col: sB },
      { pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], col: top }
    ];
    faces.forEach(f => { f.d = f.pts.reduce((s, p) => s + proj(p[0], p[1], p[2], cw, ch).depth, 0) / 4; });
    faces.sort((a, b) => b.d - a.d).forEach(f => poly3D(ctx, f.pts, cw, ch, f.col, stroke, 0.7));
  }

  function cyl3D(ctx, cx, cy, z0, r, h, segs, cw, ch, top, side, stroke) {
    const b = [], t = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      b.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z0]);
      t.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z0 + h]);
    }
    const qs = [];
    for (let i = 0; i < segs; i++) {
      const ni = (i + 1) % segs;
      const q = [b[i], b[ni], t[ni], t[i]];
      qs.push({ q, d: q.reduce((s, p) => s + proj(p[0], p[1], p[2], cw, ch).depth, 0) / 4 });
    }
    qs.sort((a, b) => b.d - a.d).forEach(o => poly3D(ctx, o.q, cw, ch, side, null, 0));
    poly3D(ctx, t, cw, ch, top, stroke, 0.8);
  }

  function draw3D() {
    const c = document.getElementById('venue-3d-canvas');
    if (!c || activeTab !== 'venue3d' || !state) return;
    const ctx = c.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = c.width / dpr, ch = c.height / dpr;
    const W = roomW(), H = roomH();
    const mood = MOODS_3D[cam3D.mood] || MOODS_3D.night;
    const pal = PALETTES_3D[cam3D.palette] || PALETTES_3D.heliconias;

    ctx.save();
    ctx.scale(dpr, dpr);

    const bg = ctx.createLinearGradient(0, 0, 0, ch);
    bg.addColorStop(0, mood.bgTop);
    bg.addColorStop(1, mood.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    poly3D(ctx, [[0, 0, 0], [W, 0, 0], [W, H, 0], [0, H, 0]], cw, ch, mood.floor1, 'rgba(206,190,168,0.2)', 1);
    poly3D(ctx, [[0.8, 0.8, 0.01], [W - 0.8, 0.8, 0.01], [W - 0.8, H - 0.8, 0.01], [0.8, H - 0.8, 0.01]], cw, ch, mood.floor2, 'rgba(206,190,168,0.14)', 0.8);

    // Ceremony runner aisle
    poly3D(ctx, [[W / 2 - 0.9, 2.2, 0.02], [W / 2 + 0.9, 2.2, 0.02], [W / 2 + 0.9, 6.2, 0.02], [W / 2 - 0.9, 6.2, 0.02]], cw, ch, 'rgba(69,20,20,0.65)', null, 0);

    const drawables = [];

    state.fixtures.forEach(f => {
      const d = proj(f.x, f.y, 0.4, cw, ch).depth;
      if (f.type === 'dancefloor') {
        drawables.push({
          depth: d + 120,
          draw: () => {
            const x0 = f.x - f.w / 2, y0 = f.y - f.h / 2;
            const cols = 6, rows = 4;
            for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
              const ax = x0 + (col * f.w) / cols, ay = y0 + (r * f.h) / rows;
              poly3D(ctx, [[ax, ay, 0.04], [ax + f.w / cols, ay, 0.04], [ax + f.w / cols, ay + f.h / rows, 0.04], [ax, ay + f.h / rows, 0.04]], cw, ch, (r + col) % 2 === 0 ? pal.wood : '#5f452f', 'rgba(255,255,255,0.12)', 0.5);
            }
          }
        });
      } else if (f.type === 'dj') {
        drawables.push({
          depth: d,
          draw: () => {
            box3D(ctx, f.x, f.y, 0, f.w, f.h, 1.0, cw, ch, '#2b2021', '#1c1516', '#3a2b2d', 'rgba(255,255,255,0.18)');
            const p = proj(f.x, f.y, 1.35, cw, ch);
            ctx.fillStyle = mood.text; ctx.font = '600 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('DJ', p.sx, p.sy);
          }
        });
      } else if (f.type === 'bar' || f.type === 'buffet') {
        drawables.push({
          depth: d,
          draw: () => {
            box3D(ctx, f.x, f.y, 0, f.w, f.h, 0.95, cw, ch, '#ece2d3', pal.wood, '#5c422e', 'rgba(0,0,0,0.2)');
            if (cam3D.labels) {
              const p = proj(f.x, f.y, 1.45, cw, ch);
              ctx.fillStyle = mood.text; ctx.font = '500 12px sans-serif'; ctx.textAlign = 'center';
              ctx.fillText(f.type === 'bar' ? 'Barra' : 'Torta / Dulces', p.sx, p.sy);
            }
          }
        });
      } else if (f.type === 'arch' && cam3D.arch) {
        drawables.push({
          depth: d,
          draw: () => {
            const ax = f.x, ay = f.y, span = 2.1, h = 3.0;
            box3D(ctx, ax - span, ay, 0, 0.16, 0.16, h, cw, ch, '#b38d4c', '#b38d4c', '#826330', null);
            box3D(ctx, ax + span, ay, 0, 0.16, 0.16, h, cw, ch, '#b38d4c', '#b38d4c', '#826330', null);
            box3D(ctx, ax, ay, h - 0.14, span * 2 + 0.3, 0.18, 0.18, cw, ch, '#b38d4c', '#b38d4c', '#826330', null);
            for (let i = -6; i <= 6; i++) {
              const p = proj(ax + i * 0.34, ay, h + 0.1 + Math.sin(i * 0.8) * 0.14, cw, ch);
              ctx.beginPath(); ctx.arc(p.sx, p.sy, Math.max(4, p.scale * 0.27), 0, Math.PI * 2);
              ctx.fillStyle = i % 3 === 0 ? pal.flower1 : i % 2 === 0 ? pal.foliage : pal.flower2;
              ctx.fill();
            }
          }
        });
      }
    });

    // Trees / Heliconias tropical greenery around perimeter
    [[1.3, 1.3], [W - 1.3, 1.3], [1.3, H - 1.3], [W - 1.3, H - 1.3], [7.2, 1.4], [W - 7.2, 1.4], [1.3, H / 2], [W - 1.3, H / 2]].forEach(([tx, ty]) => {
      drawables.push({
        depth: proj(tx, ty, 1.0, cw, ch).depth,
        draw: () => {
          cyl3D(ctx, tx, ty, 0, 0.18, 2.0, 8, cw, ch, '#594230', '#483424', null);
          const p = proj(tx, ty, 2.5, cw, ch);
          const r = Math.max(10, p.scale * 1.0);
          ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2); ctx.fillStyle = cam3D.mood === 'night' ? '#2c2f1a' : '#424724'; ctx.fill();
          ctx.beginPath(); ctx.arc(p.sx - r * 0.25, p.sy - r * 0.2, r * 0.55, 0, Math.PI * 2); ctx.fillStyle = cam3D.mood === 'night' ? '#3d4224' : '#565d30'; ctx.fill();
        }
      });
    });

    // Tables
    tableScreenHits = [];
    state.tables.forEach((t, tIdx) => {
      drawables.push({
        depth: proj(t.x, t.y, 0.78, cw, ch).depth,
        draw: () => {
          const seatStates = [];
          state.guests.filter(g => g.tableId === t.id && g.rsvp !== 'declinado').forEach(g => {
            for (let i = 0; i < (Number(g.partySize) || 1); i++) seatStates.push(g.rsvp);
          });
          const cap = Math.max(1, Number(t.capacity) || 10);
          const chairs = [];
          if (t.shape === 'sweetheart') {
            for (let i = 0; i < cap; i++) chairs.push([t.x + (cap === 1 ? 0 : (i / (cap - 1) - 0.5) * 1.1), t.y + 0.8]);
          } else if (t.shape === 'rect') {
            const top = Math.ceil(cap / 2), bot = cap - top;
            for (let i = 0; i < top; i++) chairs.push([t.x + (top === 1 ? 0 : (i / (top - 1) - 0.5) * 2.7), t.y - 0.85]);
            for (let i = 0; i < bot; i++) chairs.push([t.x + (bot === 1 ? 0 : (i / (bot - 1) - 0.5) * 2.7), t.y + 0.85]);
          } else {
            for (let i = 0; i < cap; i++) {
              const a = (i / cap) * Math.PI * 2;
              chairs.push([t.x + Math.cos(a) * 1.25, t.y + Math.sin(a) * 1.25]);
            }
          }

          const clothColor = t.shape === 'sweetheart' ? pal.altCloth : (tIdx % 4 === 0 ? pal.altCloth : pal.cloth);
          chairs.forEach(([cx, cy], i) => {
            box3D(ctx, cx, cy, 0, 0.36, 0.36, 0.44, cw, ch, pal.chair, '#3a2a1f', '#4e392b', null);
            if (cam3D.guests && seatStates[i]) {
              const gp = proj(cx, cy, 0.78, cw, ch);
              ctx.beginPath(); ctx.arc(gp.sx, gp.sy, Math.max(3.5, gp.scale * 0.16), 0, Math.PI * 2);
              ctx.fillStyle = seatStates[i] === 'confirmado' ? '#4f8545' : '#cf9b3b';
              ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
            }
          });

          if (t.shape === 'sweetheart') {
            box3D(ctx, t.x, t.y, 0, 2.3, 0.88, 0.78, cw, ch, '#451414', '#5c1a1c', '#350f10', 'rgba(206,190,168,0.35)');
          } else if (t.shape === 'rect') {
            box3D(ctx, t.x, t.y, 0, 3.2, 1.1, 0.78, cw, ch, clothColor, '#5a1e20', '#481719', 'rgba(0,0,0,0.18)');
            poly3D(ctx, [[t.x - 1.55, t.y - 0.19, 0.79], [t.x + 1.55, t.y - 0.19, 0.79], [t.x + 1.55, t.y + 0.19, 0.79], [t.x - 1.55, t.y + 0.19, 0.79]], cw, ch, pal.runner, null, 0);
          } else {
            cyl3D(ctx, t.x, t.y, 0, 0.92, 0.78, 14, cw, ch, clothColor, clothColor === pal.altCloth ? '#330e0f' : '#c6b6a0', 'rgba(0,0,0,0.16)');
          }

          if (cam3D.centerpieces) {
            const cp = proj(t.x, t.y, 1.0, cw, ch);
            const fr = Math.max(4, cp.scale * 0.23);
            ctx.beginPath(); ctx.arc(cp.sx, cp.sy, fr * 1.15, 0, Math.PI * 2); ctx.fillStyle = pal.foliage; ctx.fill();
            ctx.beginPath(); ctx.arc(cp.sx - fr * 0.3, cp.sy - fr * 0.12, fr * 0.55, 0, Math.PI * 2); ctx.fillStyle = pal.flower1; ctx.fill();
            ctx.beginPath(); ctx.arc(cp.sx + fr * 0.32, cp.sy - fr * 0.08, fr * 0.48, 0, Math.PI * 2); ctx.fillStyle = pal.flower2; ctx.fill();
            if (cam3D.mood !== 'day') {
              ctx.beginPath(); ctx.arc(cp.sx, cp.sy - fr * 0.7, fr * 0.5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,216,125,0.42)'; ctx.fill();
              ctx.beginPath(); ctx.arc(cp.sx, cp.sy - fr * 0.7, Math.max(2, fr * 0.18), 0, Math.PI * 2); ctx.fillStyle = '#fff5cf'; ctx.fill();
            }
          }

          const hit = proj(t.x, t.y, 0.78, cw, ch);
          tableScreenHits.push({ id: t.id, x: hit.sx, y: hit.sy, r: Math.max(22, hit.scale * 1.05) });

          if (cam3D.labels) {
            const lp = proj(t.x, t.y, 1.5, cw, ch);
            ctx.font = '600 12px sans-serif'; ctx.textAlign = 'center';
            const tw = ctx.measureText(t.name).width + 10;
            ctx.fillStyle = t.id === selectedTableId ? 'rgba(69,20,20,0.92)' : 'rgba(30,24,20,0.68)';
            ctx.fillRect(lp.sx - tw / 2, lp.sy - 13, tw, 18);
            ctx.fillStyle = '#f7efe3';
            ctx.fillText(t.name, lp.sx, lp.sy);
          }
        }
      });
    });

    drawables.sort((a, b) => b.depth - a.depth).forEach(o => o.draw());

    // String lights
    if (cam3D.lights) {
      [[[1.3, 1.3], [W - 1.3, H - 1.3]], [[W - 1.3, 1.3], [1.3, H - 1.3]], [[1.3, H * 0.36], [W - 1.3, H * 0.36]], [[1.3, H * 0.68], [W - 1.3, H * 0.68]]].forEach(([a, b]) => {
        ctx.beginPath();
        const bulbs = [];
        for (let i = 0; i <= 14; i++) {
          const t = i / 14;
          const p = proj(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 4.4 - Math.sin(t * Math.PI) * 0.65, cw, ch);
          i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy);
          if (i > 0 && i < 14) bulbs.push(p);
        }
        ctx.strokeStyle = cam3D.mood === 'day' ? 'rgba(50,40,30,0.28)' : 'rgba(255,228,175,0.32)';
        ctx.lineWidth = 1; ctx.stroke();
        bulbs.forEach(p => {
          if (cam3D.mood !== 'day') {
            ctx.beginPath(); ctx.arc(p.sx, p.sy, cam3D.mood === 'night' ? 6 : 4, 0, Math.PI * 2);
            ctx.fillStyle = cam3D.mood === 'night' ? 'rgba(255,212,115,0.26)' : 'rgba(255,224,140,0.16)'; ctx.fill();
          }
          ctx.beginPath(); ctx.arc(p.sx, p.sy, 2.2, 0, Math.PI * 2); ctx.fillStyle = mood.bulb; ctx.fill();
        });
      });
    }

    ctx.restore();
    const gt = guestTotals();
    document.getElementById('venue-3d-stats').textContent = `${state.tables.length} mesas · ${gt.assigned}/${gt.capacity} sillas`;
  }

  let orbit = null;
  const c3d = document.getElementById('venue-3d-canvas');
  c3d.addEventListener('pointerdown', e => { orbit = { x: e.clientX, y: e.clientY, yaw: cam3D.yaw, pitch: cam3D.pitch, moved: false }; c3d.setPointerCapture?.(e.pointerId); });
  c3d.addEventListener('pointermove', e => {
    if (!orbit) return;
    const dx = e.clientX - orbit.x, dy = e.clientY - orbit.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) orbit.moved = true;
    cam3D.yaw = orbit.yaw + dx * 0.008;
    cam3D.pitch = Math.max(0, Math.min(1.36, orbit.pitch + dy * 0.006));
    const deg = Math.round((cam3D.pitch * 180) / Math.PI);
    document.getElementById('slider-pitch').value = deg;
    document.getElementById('val-pitch').textContent = deg + '°';
    draw3D();
  });
  c3d.addEventListener('pointerup', e => {
    if (orbit && !orbit.moved) {
      const r = c3d.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const hit = tableScreenHits.find(h => Math.hypot(mx - h.x, my - h.y) <= h.r);
      if (hit) {
        selectedTableId = hit.id;
        const t = state.tables.find(x => x.id === hit.id);
        const names = state.guests.filter(g => g.tableId === hit.id && g.rsvp !== 'declinado').map(g => g.name).join(', ');
        document.getElementById('venue-3d-selected').innerHTML = `<strong>${esc(t.name)}</strong> (${tableOccupied(hit.id)}/${t.capacity} sillas) — ${names ? esc(names) : 'Sin invitados asignados todavía'}`;
        draw3D();
      }
    }
    orbit = null;
  });
  c3d.addEventListener('wheel', e => {
    e.preventDefault();
    cam3D.zoom = Math.max(0.65, Math.min(1.75, cam3D.zoom - e.deltaY * 0.0009));
    const pct = Math.round(cam3D.zoom * 100);
    document.getElementById('slider-zoom').value = pct;
    document.getElementById('val-zoom').textContent = pct + '%';
    draw3D();
  }, { passive: false });

  let rotTimer = null;
  function syncRot() {
    clearInterval(rotTimer);
    if (cam3D.autoRotate) {
      rotTimer = setInterval(() => {
        if (activeTab === 'venue3d' && !orbit) { cam3D.yaw += 0.012; draw3D(); }
      }, 40);
    }
  }

  // ---------- SCHEDULE (12h + Submomentos + Horas Imantadas + Descansos) ----------
  function toMinutes(hhmm) {
    const [h, m] = String(hhmm || '16:00').split(':').map(Number);
    return ((h || 0) * 60 + (m || 0) + 1440) % 1440;
  }

  function fromMinutes(totalMin) {
    const m = ((Math.round(totalMin) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function fmtTime12(hhmm) {
    const mins = toMinutes(hhmm);
    const h24 = Math.floor(mins / 60);
    const m = String(mins % 60).padStart(2, '0');
    const ampm = h24 >= 12 ? 'p. m.' : 'a. m.';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${m} ${ampm}`;
  }

  function splitTime12(hhmm) {
    const mins = toMinutes(hhmm);
    const h24 = Math.floor(mins / 60);
    const min = mins % 60;
    return {
      h12: h24 % 12 === 0 ? 12 : h24 % 12,
      min,
      ampm: h24 >= 12 ? 'PM' : 'AM'
    };
  }

  function joinTime12(h12, min, ampm) {
    let h = parseInt(h12, 10) || 12;
    const m = Math.max(0, Math.min(59, parseInt(min, 10) || 0));
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function sortedTimeline() {
    return [...state.timeline].sort((a, b) => toMinutes(a.time) - toMinutes(b.time));
  }

  function renderSchedule() {
    document.querySelectorAll('[data-sched-view]').forEach(b => b.classList.toggle('active', b.dataset.schedView === scheduleView));
    const tl = document.getElementById('schedule-timeline-panel');
    const ck = document.getElementById('schedule-checklist-panel');
    const isTl = scheduleView === 'timeline';
    tl.classList.toggle('hidden', !isTl);
    ck.classList.toggle('hidden', isTl);
    document.getElementById('magnet-wrap').classList.toggle('hidden', !isTl);
    document.getElementById('btn-chain-timeline').classList.toggle('hidden', !isTl);
    document.getElementById('btn-add-break').classList.toggle('hidden', !isTl);
    document.getElementById('btn-add-schedule').textContent = isTl ? '+ Nuevo momento' : '+ Nueva tarea';
    document.getElementById('btn-load-template').textContent = isTl ? 'Cargar plantilla del día' : 'Cargar checklist base';

    if (isTl) {
      const sorted = sortedTimeline();
      const firstStart = sorted.length ? fmtTime12(sorted[0].time) : '—';
      const lastItem = sorted[sorted.length - 1];
      const lastEnd = lastItem ? fmtTime12(fromMinutes(toMinutes(lastItem.time) + (Number(lastItem.duration) || 30))) : '—';
      const breakCount = sorted.filter(x => x.itemType === 'break' || x.category === 'Descanso / Preparación').length;
      const summaryBar = sorted.length ? `<div class="tl-summary-bar">
        <span><strong>Horario total:</strong> <span class="tabular">${esc(firstStart)} → ${esc(lastEnd)}</span></span>
        <span class="tabular" style="color:var(--ink-muted);">${sorted.length - breakCount} momentos · ${breakCount} descanso(s)</span>
      </div>` : '';

      tl.innerHTML = sorted.length
        ? `${summaryBar}<div class="tl-track">${sorted.map((i, idx) => {
            const startMin = toMinutes(i.time);
            const endTime = fromMinutes(startMin + (Number(i.duration) || 30));
            const isBreak = i.itemType === 'break' || i.category === 'Descanso / Preparación';
            const subs = Array.isArray(i.submoments) ? i.submoments : [];
            let subCursor = startMin;
            const subsHtml = subs.length
              ? `<div class="submoments-list">
                  ${subs.map((sm, smIdx) => {
                    const smStart = fromMinutes(subCursor);
                    const smDur = Number(sm.duration) || 10;
                    const smEnd = fromMinutes(subCursor + smDur);
                    subCursor += smDur;
                    return `
                      <div class="submoment-item">
                        <div style="min-width:0;flex:1;">
                          <span class="tabular" style="font-weight:600;color:var(--burgundy);">${esc(fmtTime12(smStart))} – ${esc(fmtTime12(smEnd))}</span>
                          <span style="margin-left:6px;font-weight:500;">${esc(sm.title)}</span>
                          <span style="color:var(--ink-muted);font-size:12px;"> · ${smDur} min${sm.owner ? ' · ' + esc(sm.owner) : ''}</span>
                        </div>
                        <div style="display:flex;gap:4px;">
                          <button class="btn btn-secondary btn-sm" data-move-sub="${i.id}:${sm.id}:-1" ${smIdx === 0 ? 'disabled' : ''} type="button" title="Subir">↑</button>
                          <button class="btn btn-secondary btn-sm" data-move-sub="${i.id}:${sm.id}:1" ${smIdx === subs.length - 1 ? 'disabled' : ''} type="button" title="Bajar">↓</button>
                          <button class="btn btn-secondary btn-sm" data-edit-sub="${i.id}:${sm.id}" type="button">Editar</button>
                          <button class="btn btn-danger btn-sm" data-del-sub="${i.id}:${sm.id}" type="button">×</button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>`
              : '';
            const gapNext = idx < sorted.length - 1 ? toMinutes(sorted[idx + 1].time) - (startMin + (Number(i.duration) || 30)) : 0;
            return `
              <div class="tl-row ${isBreak ? 'tl-row-break' : ''}">
                <span class="tl-node" aria-hidden="true"></span>
                <div class="tl-time">
                  <div class="tl-hour tabular">${esc(fmtTime12(i.time))}</div>
                  <div class="tl-end tabular">hasta ${esc(fmtTime12(endTime))}</div>
                  <div class="tl-dur tabular">${i.duration} min</div>
                </div>
                <div class="tl-body">
                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    <strong>${esc(i.title)}</strong>
                    <span class="badge ${isBreak ? 'badge-warning' : 'badge-olive'}">${isBreak ? 'Descanso / Prep.' : esc(i.category)}</span>
                    ${gapNext > 0 ? `<span class="badge badge-neutral tabular">+${gapNext} min libres después</span>` : ''}
                  </div>
                  <div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">${esc(i.location || 'Finca Heliconias')}${i.owner ? ' · Resp: ' + esc(i.owner) : ''}</div>
                  ${i.notes ? `<div style="font-size:12.5px;margin-top:3px;">${esc(i.notes)}</div>` : ''}
                  ${subsHtml}
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;">
                  ${!isBreak ? `<button class="btn btn-olive btn-sm" data-add-sub="${i.id}" type="button">+ Submomento</button>` : ''}
                  <button class="btn btn-secondary btn-sm" data-edit-tl="${i.id}" type="button">Editar</button>
                  <button class="btn btn-danger btn-sm" data-del-tl="${i.id}" type="button">Borrar</button>
                </div>
              </div>
            `;
          }).join('')}</div>`
        : `<div class="empty-box"><strong>Tu cronograma del día está vacío</strong>Pulsa <b>Cargar plantilla del día</b> para empezar con una base editable para Finca Heliconias (incluye submomentos y descanso), o agrega tus propios momentos.</div>`;
    } else {
      const phases = ['6+ meses antes', '3-5 meses', '1 mes antes', 'Semana final', 'Día anterior'];
      const done = state.checklist.filter(c => c.done).length;
      const pct = state.checklist.length ? Math.round((done / state.checklist.length) * 100) : 0;
      if (!state.checklist.length) {
        ck.innerHTML = `<div class="card"><div class="empty-box"><strong>Checklist vacío</strong>Pulsa <b>Cargar checklist base</b> para obtener una lista sugerida hacia el 20 de marzo de 2027.</div></div>`;
        return;
      }
      ck.innerHTML = `
        <div class="card card-tight">
          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:6px;">
            <strong>Progreso de preparativos</strong><span class="tabular">${done}/${state.checklist.length} (${pct}%)</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:var(--success);"></div></div>
        </div>
        ${phases.map(ph => {
          const items = state.checklist.filter(c => c.phase === ph);
          if (!items.length) return '';
          return `<div class="card card-tight">
            <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--olive);margin-bottom:6px;">${esc(ph)}</div>
            <div class="list-divide">${items.map(t => `<div class="list-row" style="align-items:flex-start;">
              <label style="display:flex;gap:10px;align-items:flex-start;flex:1;cursor:pointer;">
                <input type="checkbox" data-toggle-ck="${t.id}" ${t.done ? 'checked' : ''} style="margin-top:3px;accent-color:var(--burgundy);" />
                <div>
                  <div style="font-weight:500;${t.done ? 'text-decoration:line-through;color:var(--ink-muted);' : ''}">${esc(t.title)}</div>
                  <div style="font-size:12px;color:var(--ink-muted);">${esc(t.owner)} · Límite ${fmtDate(t.dueDate)}</div>
                </div>
              </label>
              <div style="display:flex;gap:6px;align-items:center;">
                <span class="badge ${t.priority === 'alta' ? 'badge-danger' : t.priority === 'media' ? 'badge-warning' : 'badge-neutral'}">${esc(t.priority)}</span>
                <button class="btn btn-secondary btn-sm" data-edit-ck="${t.id}" type="button">Editar</button>
                <button class="btn btn-danger btn-sm" data-del-ck="${t.id}" type="button">Borrar</button>
              </div>
            </div>`).join('')}</div>
          </div>`;
        }).join('')}
      `;
    }
  }

  function openTimelineModal(id, forceType = null) {
    const it = id ? state.timeline.find(x => x.id === id) : null;
    const sorted = sortedTimeline();
    const last = sorted[sorted.length - 1];
    const defaultTime = it?.time || (last ? fromMinutes(toMinutes(last.time) + (Number(last.duration) || 30)) : '16:00');
    const t12 = splitTime12(defaultTime);
    const itemType = forceType || it?.itemType || 'moment';
    const isBreak = itemType === 'break';
    const magnetOn = document.getElementById('toggle-magnet')?.checked;

    const hourOpts = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(h => `<option value="${h}" ${t12.h12 === h ? 'selected' : ''}>${h}</option>`).join('');
    const minOpts = Array.from({ length: 60 }, (_, m) => `<option value="${m}" ${t12.min === m ? 'selected' : ''}>${String(m).padStart(2, '0')}</option>`).join('');

    openModal(it ? 'Editar momento' : (isBreak ? 'Nuevo descanso / preparación' : 'Nuevo momento'), `
      <form id="f-tl" style="display:flex;flex-direction:column;gap:10px;">
        <div class="form-grid-2">
          <div>
            <label class="field-label">Tipo</label>
            <select name="itemType" class="field">
              <option value="moment" ${!isBreak ? 'selected' : ''}>Momento del evento</option>
              <option value="break" ${isBreak ? 'selected' : ''}>Descanso / Preparación</option>
            </select>
          </div>
          <div>
            <label class="field-label">Duración (min)</label>
            <input name="duration" type="number" min="1" max="720" class="field tabular" value="${it?.duration || (isBreak ? 15 : 45)}" />
          </div>
        </div>
        <div>
          <label class="field-label">Hora de inicio (formato 12h) *</label>
          <div class="time12-group">
            <select name="h12" class="field tabular">${hourOpts}</select>
            <select name="m12" class="field tabular">${minOpts}</select>
            <select name="ampm" class="field"><option value="AM" ${t12.ampm === 'AM' ? 'selected' : ''}>a. m.</option><option value="PM" ${t12.ampm === 'PM' ? 'selected' : ''}>p. m.</option></select>
          </div>
          <div id="tl-live-end" class="tabular" style="font-size:12px;color:var(--burgundy);font-weight:600;margin-top:5px;"></div>
        </div>
        <div><label class="field-label">Actividad *</label><input name="title" required class="field" value="${esc(it?.title || (isBreak ? 'Descanso y preparación' : ''))}" placeholder="Ej. Ceremonia o Retoque novios" /></div>
        <div class="form-grid-2">
          <div><label class="field-label">Categoría</label><select name="category" class="field">${['Ceremonia', 'Cóctel', 'Recepción', 'Baile', 'Descanso / Preparación', 'Logística', 'Fotos'].map(c => `<option ${(it?.category || (isBreak ? 'Descanso / Preparación' : 'Recepción')) === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
          <div><label class="field-label">Responsable</label><input name="owner" class="field" value="${esc(it?.owner || '')}" /></div>
        </div>
        <div><label class="field-label">Ubicación</label><input name="location" class="field" value="${esc(it?.location || 'Finca Heliconias')}" /></div>
        <div><label class="field-label">Notas</label><textarea name="notes" rows="2" class="field">${esc(it?.notes || '')}</textarea></div>
        ${magnetOn ? `<div style="font-size:12px;color:var(--olive);">Horas imantadas activas: los momentos posteriores se ajustarán automáticamente.</div>` : ''}
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      const typeSel = body.querySelector('select[name="itemType"]');
      const catSel = body.querySelector('select[name="category"]');
      const liveEnd = body.querySelector('#tl-live-end');
      const updateLiveEnd = () => {
        const st = joinTime12(
          body.querySelector('select[name="h12"]').value,
          body.querySelector('select[name="m12"]').value,
          body.querySelector('select[name="ampm"]').value
        );
        const dur = Math.max(1, parseInt(body.querySelector('input[name="duration"]').value, 10) || 30);
        const end = fromMinutes(toMinutes(st) + dur);
        liveEnd.textContent = `Horario: ${fmtTime12(st)} → ${fmtTime12(end)}`;
      };
      updateLiveEnd();
      ['h12', 'm12', 'ampm'].forEach(n => body.querySelector(`select[name="${n}"]`).addEventListener('change', updateLiveEnd));
      body.querySelector('input[name="duration"]').addEventListener('input', updateLiveEnd);
      typeSel.addEventListener('change', () => {
        if (typeSel.value === 'break') catSel.value = 'Descanso / Preparación';
      });
      body.querySelector('#f-tl').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const newTime = joinTime12(fd.get('h12'), fd.get('m12'), fd.get('ampm'));
        const newDur = Math.max(1, parseInt(fd.get('duration'), 10) || 30);
        const payload = {
          time: newTime,
          duration: newDur,
          title: fd.get('title').trim(),
          category: fd.get('category'),
          itemType: fd.get('itemType'),
          owner: fd.get('owner').trim(),
          location: fd.get('location').trim(),
          notes: fd.get('notes').trim(),
          submoments: it?.submoments || []
        };

        const magnet = document.getElementById('toggle-magnet')?.checked;
        if (it) {
          const oldEnd = toMinutes(it.time) + (Number(it.duration) || 30);
          const newEnd = toMinutes(newTime) + newDur;
          const delta = newEnd - oldEnd;
          if (magnet && delta !== 0) {
            const ordered = sortedTimeline();
            const myIdx = ordered.findIndex(x => x.id === it.id);
            const bulkItems = ordered.map((x, idx) => {
              if (idx === myIdx) return { id: it.id, ...payload };
              if (idx > myIdx) {
                return {
                  id: x.id,
                  time: fromMinutes(toMinutes(x.time) + delta),
                  duration: x.duration,
                  title: x.title,
                  category: x.category,
                  itemType: x.itemType || 'moment',
                  owner: x.owner || '',
                  location: x.location || '',
                  notes: x.notes || '',
                  submoments: x.submoments || []
                };
              }
              return null;
            }).filter(Boolean);
            await api('/api/timeline/bulk', { method: 'PUT', body: JSON.stringify({ items: bulkItems }) });
          } else {
            await api(`/api/timeline/${it.id}`, { method: 'PUT', body: JSON.stringify(payload) });
          }
        } else {
          // If inserted before existing events and magnet is on, push later events by newDur
          if (magnet) {
            const newStart = toMinutes(newTime);
            const toShift = sortedTimeline().filter(x => toMinutes(x.time) >= newStart);
            if (toShift.length) {
              const bulkItems = toShift.map(x => ({
                id: x.id,
                time: fromMinutes(toMinutes(x.time) + newDur),
                duration: x.duration,
                title: x.title,
                category: x.category,
                itemType: x.itemType || 'moment',
                owner: x.owner || '',
                location: x.location || '',
                notes: x.notes || '',
                submoments: x.submoments || []
              }));
              await api('/api/timeline/bulk', { method: 'PUT', body: JSON.stringify({ items: bulkItems }) });
            }
          }
          await api('/api/timeline', { method: 'POST', body: JSON.stringify(payload) });
        }
        closeModal(); await loadState(true); toast('Cronograma actualizado');
      });
    });
  }

  function openSubmomentModal(parentId, subId) {
    const parent = state.timeline.find(x => x.id === parentId);
    if (!parent) return;
    const subs = Array.isArray(parent.submoments) ? [...parent.submoments] : [];
    const existing = subId ? subs.find(s => s.id === subId) : null;
    openModal(existing ? 'Editar submomento' : `Nuevo submomento en "${parent.title}"`, `
      <form id="f-sub" style="display:flex;flex-direction:column;gap:10px;">
        <div><label class="field-label">Submomento *</label><input name="title" required class="field" value="${esc(existing?.title || '')}" placeholder="Ej. Entrada de los anillos" /></div>
        <div class="form-grid-2">
          <div><label class="field-label">Duración (min)</label><input name="duration" type="number" min="1" max="360" class="field tabular" value="${existing?.duration || 10}" /></div>
          <div><label class="field-label">Responsable</label><input name="owner" class="field" value="${esc(existing?.owner || '')}" placeholder="Protocolo / Música..." /></div>
        </div>
        <div><label class="field-label">Notas</label><textarea name="notes" rows="2" class="field">${esc(existing?.notes || '')}</textarea></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      body.querySelector('#f-sub').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const item = {
          id: existing?.id || ('sm_' + Math.random().toString(36).slice(2, 8)),
          title: fd.get('title').trim(),
          duration: Math.max(1, parseInt(fd.get('duration'), 10) || 10),
          owner: fd.get('owner').trim(),
          notes: fd.get('notes').trim()
        };
        const nextSubs = existing ? subs.map(s => (s.id === existing.id ? item : s)) : [...subs, item];
        await api(`/api/timeline/${parent.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            time: parent.time,
            duration: parent.duration,
            title: parent.title,
            category: parent.category,
            itemType: parent.itemType || 'moment',
            owner: parent.owner || '',
            location: parent.location || '',
            notes: parent.notes || '',
            submoments: nextSubs
          })
        });
        closeModal(); await loadState(true); toast('Submomento guardado');
      });
    });
  }

  function openChecklistModal(id) {
    const it = id ? state.checklist.find(x => x.id === id) : null;
    openModal(it ? 'Editar tarea' : 'Nueva tarea', `
      <form id="f-ck" style="display:flex;flex-direction:column;gap:10px;">
        <div><label class="field-label">Tarea *</label><input name="title" required class="field" value="${esc(it?.title || '')}" /></div>
        <div class="form-grid-2">
          <div><label class="field-label">Etapa</label><select name="phase" class="field">${['6+ meses antes', '3-5 meses', '1 mes antes', 'Semana final', 'Día anterior'].map(p => `<option ${it?.phase === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
          <div><label class="field-label">Prioridad</label><select name="priority" class="field"><option value="alta" ${it?.priority === 'alta' ? 'selected' : ''}>Alta</option><option value="media" ${it?.priority === 'media' ? 'selected' : ''}>Media</option><option value="baja" ${it?.priority === 'baja' ? 'selected' : ''}>Baja</option></select></div>
        </div>
        <div class="form-grid-2">
          <div><label class="field-label">Responsable</label><input name="owner" class="field" value="${esc(it?.owner || 'Ambos')}" /></div>
          <div><label class="field-label">Fecha límite</label><input name="dueDate" type="date" class="field" value="${esc(it?.dueDate || '')}" /></div>
        </div>
        <div><label class="field-label">Notas</label><textarea name="notes" rows="2" class="field">${esc(it?.notes || '')}</textarea></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      body.querySelector('#f-ck').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = { title: fd.get('title').trim(), phase: fd.get('phase'), priority: fd.get('priority'), owner: fd.get('owner').trim(), dueDate: fd.get('dueDate'), notes: fd.get('notes').trim(), done: it ? it.done : false };
        if (it) await api(`/api/checklist/${it.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/api/checklist', { method: 'POST', body: JSON.stringify(payload) });
        closeModal(); await loadState(true); toast('Tarea guardada');
      });
    });
  }

  // ---------- BUDGET ----------
  function renderBudget() {
    const bt = budgetTotals();
    const uc = unitCostStats();
    document.getElementById('budget-kpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Presupuesto objetivo</div><div class="kpi-value tabular truncate" style="font-size:22px;">${esc(fmtMoney(bt.totalBudget))}</div><div class="kpi-sub">${bt.totalBudget > 0 ? 'Disponible: ' + esc(fmtMoney(bt.totalBudget - bt.actual)) : 'Configúralo en Ajustes'}</div></div>
      <div class="kpi-card"><div class="kpi-label">Gasto real / acordado</div><div class="kpi-value tabular truncate" style="font-size:22px;">${esc(fmtMoney(bt.actual))}</div><div class="kpi-sub tabular">Estimado: ${esc(fmtMoney(bt.estimated))}</div></div>
      <div class="kpi-card"><div class="kpi-label">Ya pagado</div><div class="kpi-value tabular truncate" style="font-size:22px;color:var(--success);">${esc(fmtMoney(bt.paid))}</div><div class="kpi-sub tabular">${state.payments.filter(p => p.status === 'pagado').length} abono(s)</div></div>
      <div class="kpi-card"><div class="kpi-label">Saldo pendiente</div><div class="kpi-value tabular truncate" style="font-size:22px;color:var(--warning);">${esc(fmtMoney(bt.pending))}</div><div class="kpi-sub tabular">Programado: ${esc(fmtMoney(bt.scheduled))}</div></div>
    `;

    document.getElementById('budget-unit-cost-card').innerHTML = `
      <div>
        <div style="font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:var(--olive);">Costo unitario por invitado (${esc(uc.baseLabel)})</div>
        <div style="font-size:12.5px;color:var(--ink-muted);margin-top:2px;">
          Gastos compartidos: <strong class="tabular">${esc(fmtMoney(uc.sharedCost))}</strong> ÷ <strong class="tabular">${uc.baseCount}</strong> invitados en ${esc(uc.baseLabel)}
          ${uc.individualCount ? ` · Excluye ${uc.individualCount} gasto(s) individuales (${esc(fmtMoney(uc.individualCost))})` : ''}
        </div>
      </div>
      <div style="text-align:right;">
        <div style="font-family:var(--font-display);font-size:30px;font-weight:700;color:var(--burgundy);line-height:1;" class="tabular">${uc.baseCount > 0 ? esc(fmtMoney(uc.unitCost)) : '—'}</div>
        <div style="font-size:11.5px;color:var(--ink-muted);">por persona</div>
      </div>
    `;

    document.querySelectorAll('[data-budget-view]').forEach(b => b.classList.toggle('active', b.dataset.budgetView === budgetView));
    document.getElementById('budget-expenses-panel').classList.toggle('hidden', budgetView !== 'expenses');
    document.getElementById('budget-payments-panel').classList.toggle('hidden', budgetView !== 'payments');

    const catSel = document.getElementById('expense-filter-cat');
    if (catSel.options.length <= 1) {
      EXPENSE_CATEGORIES.forEach(c => {
        const o = document.createElement('option');
        o.value = c; o.textContent = c; catSel.appendChild(o);
      });
    }

    const q = (document.getElementById('expense-search').value || '').trim().toLowerCase();
    const fCat = catSel.value;
    const fSt = document.getElementById('expense-filter-status').value;
    const expList = state.expenses.filter(e => {
      const st = expenseStats(e.id);
      if (q && !(e.vendor + ' ' + e.concept + ' ' + e.notes).toLowerCase().includes(q)) return false;
      if (fCat !== 'all' && e.category !== fCat) return false;
      if (fSt !== 'all' && st.status !== fSt) return false;
      return true;
    });
    document.getElementById('expenses-empty').classList.toggle('hidden', expList.length > 0);
    document.getElementById('expenses-tbody').innerHTML = expList.map(e => {
      const st = expenseStats(e.id);
      const applies = e.perGuest !== false;
      const pct = st.cost > 0 ? Math.min(100, Math.round((st.paid / st.cost) * 100)) : 0;
      return `<tr>
        <td><div style="font-weight:600;">${esc(e.vendor)}</div><div style="font-size:12px;color:var(--ink-muted);">${esc(e.concept)}</div></td>
        <td style="font-size:12.5px;color:var(--ink-muted);">${esc(e.category)}</td>
        <td class="num" style="color:var(--ink-muted);">${esc(fmtMoney(e.estimated))}</td>
        <td class="num" style="font-weight:600;">${esc(fmtMoney(st.cost))}</td>
        <td class="num" style="color:var(--success);font-weight:600;">
          <div>${esc(fmtMoney(st.paid))}</div>
          <div class="mini-progress" title="${pct}% pagado"><div class="mini-progress-fill" style="width:${pct}%"></div></div>
        </td>
        <td class="num">${esc(fmtMoney(st.balance))}</td>
        <td><button type="button" style="border:none;background:none;padding:0;cursor:pointer;" data-toggle-per-guest="${e.id}" title="Clic para incluir o excluir del costo por invitado">${applies ? '<span class="badge badge-olive">Aplica</span>' : '<span class="badge badge-neutral">Individual</span>'}</button></td>
        <td>${budgetBadge(st.status)}</td>
        <td class="actions">
          <button class="btn btn-olive btn-sm" data-pay-exp="${e.id}" type="button">+ Abono</button>
          <button class="btn btn-secondary btn-sm" data-edit-exp="${e.id}" type="button">Editar</button>
          <button class="btn btn-danger btn-sm" data-del-exp="${e.id}" type="button">Borrar</button>
        </td>
      </tr>`;
    }).join('');

    const payList = [...state.payments].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    document.getElementById('payments-empty').classList.toggle('hidden', payList.length > 0);
    document.getElementById('payments-tbody').innerHTML = payList.map(p => {
      const exp = state.expenses.find(e => e.id === p.expenseId);
      return `<tr>
        <td class="tabular" style="white-space:nowrap;">${fmtDate(p.date)}</td>
        <td><div style="font-weight:600;">${esc(exp ? exp.vendor : 'Proveedor')}</div><div style="font-size:12px;color:var(--ink-muted);">${esc(exp ? exp.category : '')}</div></td>
        <td style="font-size:12.5px;">${esc(p.method)}</td>
        <td style="font-size:12.5px;color:var(--ink-muted);">${esc([p.ref, p.notes].filter(Boolean).join(' · ') || '—')}</td>
        <td class="num" style="font-weight:600;">${esc(fmtMoney(p.amount))}</td>
        <td><button type="button" style="border:none;background:none;padding:0;cursor:pointer;" data-toggle-pay="${p.id}">${p.status === 'pagado' ? '<span class="badge badge-success">Pagado</span>' : '<span class="badge badge-warning">Programado</span>'}</button></td>
        <td class="actions">
          <button class="btn btn-secondary btn-sm" data-edit-pay="${p.id}" type="button">Editar</button>
          <button class="btn btn-danger btn-sm" data-del-pay="${p.id}" type="button">Borrar</button>
        </td>
      </tr>`;
    }).join('');
  }

  function openExpenseModal(id) {
    const eObj = id ? state.expenses.find(x => x.id === id) : null;
    openModal(eObj ? 'Editar gasto' : 'Nuevo gasto / proveedor', `
      <form id="f-exp" style="display:flex;flex-direction:column;gap:10px;">
        <div class="form-grid-2">
          <div><label class="field-label">Proveedor *</label><input name="vendor" required class="field" value="${esc(eObj?.vendor || '')}" placeholder="Ej. Finca Heliconias" /></div>
          <div><label class="field-label">Categoría</label><select name="category" class="field">${EXPENSE_CATEGORIES.map(c => `<option ${eObj?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        </div>
        <div><label class="field-label">Concepto *</label><input name="concept" required class="field" value="${esc(eObj?.concept || '')}" placeholder="Ej. Alquiler del salón y jardín" /></div>
        <div class="form-grid-2">
          <div><label class="field-label">Presupuesto estimado</label><input name="estimated" type="number" min="0" step="any" class="field tabular" value="${eObj?.estimated ?? 0}" /></div>
          <div><label class="field-label">Valor real / acordado</label><input name="actual" type="number" min="0" step="any" class="field tabular" value="${eObj?.actual ?? 0}" /></div>
        </div>
        <label class="check-line">
          <input name="perGuest" type="checkbox" ${eObj?.perGuest !== false ? 'checked' : ''} />
          <span>Incluir en el <strong>costo por invitado (Fase 120)</strong> <span style="color:var(--ink-muted);">(desmarcar para gastos individuales como traje o vestido)</span></span>
        </label>
        <div><label class="field-label">Notas</label><textarea name="notes" rows="2" class="field">${esc(eObj?.notes || '')}</textarea></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      body.querySelector('#f-exp').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
          vendor: fd.get('vendor').trim(),
          category: fd.get('category'),
          concept: fd.get('concept').trim(),
          estimated: Number(fd.get('estimated')) || 0,
          actual: Number(fd.get('actual')) || 0,
          perGuest: body.querySelector('input[name="perGuest"]').checked,
          notes: fd.get('notes').trim()
        };
        if (eObj) await api(`/api/expenses/${eObj.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/api/expenses', { method: 'POST', body: JSON.stringify(payload) });
        closeModal(); await loadState(true); toast('Gasto guardado');
      });
    });
  }

  function openPaymentModal(pid, defaultExpId) {
    if (!state.expenses.length) {
      toast('Primero agrega un gasto o proveedor');
      openExpenseModal(null);
      return;
    }
    const p = pid ? state.payments.find(x => x.id === pid) : null;
    const expId = p?.expenseId || defaultExpId || state.expenses[0].id;
    const today = new Date().toISOString().slice(0, 10);
    openModal(p ? 'Editar abono' : 'Registrar pago / abono', `
      <form id="f-pay" style="display:flex;flex-direction:column;gap:10px;">
        <div><label class="field-label">Proveedor / Gasto *</label><select name="expenseId" class="field">${state.expenses.map(e => `<option value="${e.id}" ${e.id === expId ? 'selected' : ''}>${esc(e.vendor)} — ${esc(e.concept)}</option>`).join('')}</select></div>
        <div class="form-grid-2">
          <div><label class="field-label">Fecha *</label><input name="date" type="date" required class="field" value="${esc(p?.date || today)}" /></div>
          <div><label class="field-label">Monto *</label><input name="amount" type="number" min="1" step="any" required class="field tabular" value="${p?.amount || ''}" /></div>
        </div>
        <div class="form-grid-2">
          <div><label class="field-label">Método</label><select name="method" class="field">${['Transferencia', 'Bancolombia', 'Nequi', 'Daviplata', 'Efectivo', 'Tarjeta crédito', 'Otro'].map(m => `<option ${p?.method === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
          <div><label class="field-label">Estado</label><select name="status" class="field"><option value="pagado" ${p?.status === 'pagado' ? 'selected' : ''}>Pagado</option><option value="programado" ${p?.status === 'programado' ? 'selected' : ''}>Programado</option></select></div>
        </div>
        <div><label class="field-label">Referencia / Comprobante</label><input name="ref" class="field" value="${esc(p?.ref || '')}" /></div>
        <div><label class="field-label">Notas</label><textarea name="notes" rows="2" class="field">${esc(p?.notes || '')}</textarea></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      body.querySelector('#f-pay').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = { expenseId: fd.get('expenseId'), date: fd.get('date'), amount: Number(fd.get('amount')) || 0, method: fd.get('method'), status: fd.get('status'), ref: fd.get('ref').trim(), notes: fd.get('notes').trim() };
        if (p) await api(`/api/payments/${p.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/api/payments', { method: 'POST', body: JSON.stringify(payload) });
        closeModal(); await loadState(true); toast('Pago registrado');
      });
    });
  }

  function openSettingsModal() {
    const s = state.settings;
    openModal('Ajustes de la boda', `
      <form id="f-set" style="display:flex;flex-direction:column;gap:10px;">
        <div><label class="field-label">Nombres</label><input name="couple" required class="field" value="${esc(s.couple)}" /></div>
        <div class="form-grid-2">
          <div><label class="field-label">Fecha</label><input name="date" type="date" class="field" value="${esc(s.date)}" /></div>
          <div><label class="field-label">Hora ceremonia</label><input name="time" type="time" class="field" value="${esc(s.time)}" /></div>
        </div>
        <div><label class="field-label">Lugar / Finca</label><input name="venue" class="field" value="${esc(s.venue)}" /></div>
        <div class="form-grid-2">
          <div><label class="field-label">Invitados estimados</label><input name="estimatedGuests" type="number" min="1" class="field tabular" value="${s.estimatedGuests}" /></div>
          <div><label class="field-label">Moneda</label><select name="currency" class="field"><option value="COP" ${s.currency === 'COP' ? 'selected' : ''}>COP</option><option value="USD" ${s.currency === 'USD' ? 'selected' : ''}>USD</option><option value="EUR" ${s.currency === 'EUR' ? 'selected' : ''}>EUR</option></select></div>
        </div>
        <div><label class="field-label">Presupuesto objetivo</label><input name="budgetTotal" type="number" min="0" step="any" class="field tabular" value="${s.budgetTotal}" /></div>
        <div class="form-grid-2">
          <div><label class="field-label">Ancho salón (m)</label><input name="roomWidth" type="number" min="8" max="80" class="field tabular" value="${s.roomWidth}" /></div>
          <div><label class="field-label">Largo salón (m)</label><input name="roomHeight" type="number" min="8" max="80" class="field tabular" value="${s.roomHeight}" /></div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `, body => {
      body.querySelector('#f-set').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
          couple: fd.get('couple').trim(),
          date: fd.get('date'),
          time: fd.get('time'),
          venue: fd.get('venue').trim(),
          estimatedGuests: parseInt(fd.get('estimatedGuests'), 10) || 120,
          currency: fd.get('currency'),
          budgetTotal: Number(fd.get('budgetTotal')) || 0,
          roomWidth: Number(fd.get('roomWidth')) || 26,
          roomHeight: Number(fd.get('roomHeight')) || 18,
          notes: s.notes || ''
        };
        await api('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
        closeModal(); await loadState(true); toast('Ajustes actualizados');
      });
    });
  }

  function downloadFile(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }
  function csvStr(rows) {
    return rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  // ---------- Wire Events ----------
  document.getElementById('form-login').addEventListener('submit', async e => {
    e.preventDefault();
    const err = document.getElementById('login-error');
    const btn = document.getElementById('btn-login-submit');
    const pinInput = document.getElementById('login-pin');
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Verificando...';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.value })
      });
      if (!res.ok) {
        let detail = 'PIN incorrecto. Inténtalo de nuevo.';
        try {
          const j = await res.json();
          if (j.detail) detail = j.detail;
        } catch { /* ignore */ }
        throw new Error(detail);
      }
      pinInput.value = '';
      await loadState(true);
    } catch (ex) {
      err.textContent = ex.message || 'PIN incorrecto. Inténtalo de nuevo.';
      pinInput.focus();
      pinInput.select();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar al organizador';
    }
  });

  function openOptionsModal() {
    openModal('Opciones de la boda', `
      <div style="display:flex;flex-direction:column;gap:8px;">
        <button id="opt-settings" class="btn btn-secondary" type="button" style="justify-content:flex-start;padding:11px 14px;">Ajustes de la boda (fecha, lugar, presupuesto, salón)</button>
        <button id="opt-export" class="btn btn-secondary" type="button" style="justify-content:flex-start;padding:11px 14px;">Descargar respaldo JSON</button>
        <button id="opt-import" class="btn btn-secondary" type="button" style="justify-content:flex-start;padding:11px 14px;">Importar respaldo JSON</button>
        ${state.meta?.authEnabled ? `<button id="opt-logout" class="btn btn-danger" type="button" style="justify-content:flex-start;padding:11px 14px;margin-top:4px;">Cerrar sesión (bloquear con PIN)</button>` : ''}
      </div>
    `, body => {
      body.querySelector('#opt-settings').onclick = () => { closeModal(); openSettingsModal(); };
      body.querySelector('#opt-export').onclick = () => { closeModal(); window.location.href = '/api/export'; };
      body.querySelector('#opt-import').onclick = () => { closeModal(); document.getElementById('input-import-json').click(); };
      const lo = body.querySelector('#opt-logout');
      if (lo) lo.onclick = async () => { closeModal(); await api('/api/auth/logout', { method: 'POST' }); showLock(); };
    });
  }

  document.getElementById('btn-refresh').onclick = () => loadState(false);
  document.getElementById('btn-options').onclick = openOptionsModal;
  document.getElementById('btn-export-banner').onclick = () => { window.location.href = '/api/export'; };

  document.getElementById('input-import-json').addEventListener('change', async e => {
    const f = e.target.files?.[0]; if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      await api('/api/import', { method: 'POST', body: JSON.stringify(parsed) });
      await loadState(true); toast('Respaldo importado');
    } catch (ex) { toast('Error al importar: ' + ex.message); }
    e.target.value = '';
  });

  document.querySelectorAll('.tab-btn, .mnav-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  document.getElementById('btn-toggle-guest-filters').onclick = () => {
    document.getElementById('guest-advanced-filters').classList.toggle('mobile-collapsed');
  };
  document.querySelectorAll('[data-qchip]').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('[data-qchip]').forEach(x => x.classList.toggle('active', x === btn));
      document.getElementById('guest-filter-phase').value = 'all';
      document.getElementById('guest-filter-origin').value = 'all';
      document.getElementById('guest-filter-seat').value = 'all';
      const val = btn.dataset.qchip;
      if (val.startsWith('phase:')) document.getElementById('guest-filter-phase').value = val.split(':')[1];
      else if (val.startsWith('origin:')) document.getElementById('guest-filter-origin').value = val.split(':')[1];
      else if (val.startsWith('seat:')) document.getElementById('guest-filter-seat').value = val.split(':')[1];
      renderGuests();
    };
  });
  document.getElementById('mobile-table-select').onchange = e => {
    selectedTableId = e.target.value;
    renderFloorplan();
    renderTableInspector();
  };
  document.getElementById('btn-mobile-jump-inspector').onclick = () => {
    document.getElementById('seating-inspector-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  document.getElementById('btn-expand-3d').onclick = () => {
    const g = document.getElementById('grid-3d');
    const exp = g.classList.toggle('expanded');
    document.getElementById('btn-expand-3d').classList.toggle('active', exp);
    document.getElementById('btn-expand-3d').textContent = exp ? 'Vista normal' : 'Ampliar vista';
    resize3D();
    draw3D();
  };

  document.getElementById('btn-add-guest').onclick = () => openGuestModal(null);
  document.getElementById('btn-add-table').onclick = () => openTableModal(null);
  document.getElementById('btn-add-expense').onclick = () => openExpenseModal(null);
  document.getElementById('btn-add-payment').onclick = () => openPaymentModal(null, null);
  document.getElementById('btn-add-schedule').onclick = () => scheduleView === 'timeline' ? openTimelineModal(null) : openChecklistModal(null);
  document.getElementById('btn-add-break').onclick = () => openTimelineModal(null, 'break');
  document.getElementById('btn-chain-timeline').onclick = async () => {
    const ordered = sortedTimeline();
    if (ordered.length < 2) { toast('Agrega al menos 2 momentos para encadenar'); return; }
    let cursor = toMinutes(ordered[0].time) + (Number(ordered[0].duration) || 30);
    const updates = [];
    for (let i = 1; i < ordered.length; i++) {
      const x = ordered[i];
      const nextTime = fromMinutes(cursor);
      if (x.time !== nextTime) {
        updates.push({
          id: x.id,
          time: nextTime,
          duration: x.duration,
          title: x.title,
          category: x.category,
          itemType: x.itemType || 'moment',
          owner: x.owner || '',
          location: x.location || '',
          notes: x.notes || '',
          submoments: x.submoments || []
        });
      }
      cursor += (Number(x.duration) || 30);
    }
    if (updates.length) {
      await api('/api/timeline/bulk', { method: 'PUT', body: JSON.stringify({ items: updates }) });
      await loadState(true);
      toast('Itinerario encadenado en secuencia');
    } else {
      toast('El itinerario ya está encadenado');
    }
  };
  document.getElementById('btn-load-template').onclick = async () => {
    await api(scheduleView === 'timeline' ? '/api/templates/timeline' : '/api/templates/checklist', { method: 'POST' });
    await loadState(true); toast('Plantilla cargada');
  };

  document.getElementById('btn-export-guests-csv').onclick = () => {
    const rows = [['Nombre', 'Puestos', 'Fase', 'Origen', 'Grupo', 'Relación', 'Ciudad', 'RSVP', 'Menú', 'Teléfono', 'Mesa', 'Notas']];
    state.guests.forEach(g => {
      const t = state.tables.find(x => x.id === g.tableId);
      rows.push([g.name, g.partySize, g.phase || '150', g.origin || '', g.group, g.relation || '', g.city || '', g.rsvp, g.diet, g.phone, t ? t.name : '', g.notes]);
    });
    downloadFile('invitados-josue-sara.csv', '\uFEFF' + csvStr(rows), 'text/csv;charset=utf-8');
  };
  document.getElementById('btn-export-budget-csv').onclick = () => {
    const rows = [['Categoría', 'Proveedor', 'Concepto', 'Estimado', 'Real', 'Pagado', 'Saldo', 'Estado']];
    state.expenses.forEach(e => {
      const st = expenseStats(e.id);
      rows.push([e.category, e.vendor, e.concept, e.estimated, st.cost, st.paid, st.balance, st.status]);
    });
    downloadFile('presupuesto-josue-sara.csv', '\uFEFF' + csvStr(rows), 'text/csv;charset=utf-8');
  };

  ['guest-search', 'guest-filter-phase', 'guest-filter-origin', 'guest-filter-rsvp', 'guest-filter-group', 'guest-filter-seat'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderGuests);
    document.getElementById(id).addEventListener('change', renderGuests);
  });
  document.getElementById('unassigned-search').addEventListener('input', renderUnassigned);
  ['expense-search', 'expense-filter-cat', 'expense-filter-status'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderBudget);
    document.getElementById(id).addEventListener('change', renderBudget);
  });

  document.querySelectorAll('[data-sched-view]').forEach(b => b.onclick = () => { scheduleView = b.dataset.schedView; renderSchedule(); });
  document.querySelectorAll('[data-budget-view]').forEach(b => b.onclick = () => { budgetView = b.dataset.budgetView; renderBudget(); });
  document.querySelectorAll('[data-cal-mode]').forEach(b => b.onclick = () => {
    const mode = b.dataset.calMode;
    document.querySelectorAll('[data-cal-mode]').forEach(x => x.classList.toggle('active', x === b));
    const iframe = document.getElementById('gcal-iframe');
    if (iframe) {
      iframe.src = `https://calendar.google.com/calendar/embed?src=170a6829bbccc7dea762e1886b33cd5348b13982c166cee2f43e51c2f5507337%40group.calendar.google.com&ctz=America%2FBogota&showTitle=0&showPrint=0&showCalendars=0&bgcolor=%23fcf9f4&mode=${mode}`;
    }
  });
  document.querySelectorAll('[data-mood]').forEach(b => b.onclick = () => {
    cam3D.mood = b.dataset.mood;
    document.querySelectorAll('[data-mood]').forEach(x => x.classList.toggle('active', x === b));
    draw3D();
  });
  document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => {
    const k = b.dataset.cam;
    if (k === 'aerial') { cam3D.yaw = 0; cam3D.pitch = 1.24; cam3D.zoom = 0.94; }
    else if (k === 'entrance') { cam3D.yaw = 0; cam3D.pitch = 0.36; cam3D.zoom = 1.1; }
    else if (k === 'sweetheart') { cam3D.yaw = Math.PI; cam3D.pitch = 0.42; cam3D.zoom = 1.16; }
    else if (k === 'dance') { cam3D.yaw = 0.72; cam3D.pitch = 0.56; cam3D.zoom = 1.22; }
    else if (k === 'eye') { cam3D.yaw = 0; cam3D.pitch = 0; cam3D.zoom = 1.15; }
    const deg = Math.round((cam3D.pitch * 180) / Math.PI);
    document.getElementById('slider-pitch').value = deg; document.getElementById('val-pitch').textContent = deg + '°';
    const pct = Math.round(cam3D.zoom * 100);
    document.getElementById('slider-zoom').value = pct; document.getElementById('val-zoom').textContent = pct + '%';
    draw3D();
  });
  document.getElementById('decor-palette').onchange = e => { cam3D.palette = e.target.value; draw3D(); };
  ['lights', 'arch', 'centerpieces', 'labels', 'guests'].forEach(k => {
    document.getElementById('d3-' + k).onchange = e => { cam3D[k] = e.target.checked; draw3D(); };
  });
  document.getElementById('d3-autorotate').onchange = e => { cam3D.autoRotate = e.target.checked; syncRot(); };
  document.getElementById('slider-pitch').oninput = e => { cam3D.pitch = (Number(e.target.value) * Math.PI) / 180; document.getElementById('val-pitch').textContent = e.target.value + '°'; draw3D(); };
  document.getElementById('slider-zoom').oninput = e => { cam3D.zoom = Number(e.target.value) / 100; document.getElementById('val-zoom').textContent = e.target.value + '%'; draw3D(); };

  // Delegated actions
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.goto) return switchTab(b.dataset.goto);
    if (b.dataset.jumpTable) { selectedTableId = b.dataset.jumpTable; return switchTab('seating'); }
    if (b.dataset.editGuest) return openGuestModal(b.dataset.editGuest);
    if (b.dataset.delGuest) return confirmModal('Eliminar invitado', '¿Eliminar este invitado?', 'Eliminar', async () => { await api(`/api/guests/${b.dataset.delGuest}`, { method: 'DELETE' }); await loadState(true); toast('Eliminado'); });
    if (b.dataset.cyclePhase) {
      const g = state.guests.find(x => x.id === b.dataset.cyclePhase); if (!g) return;
      const ord = ['120', '150', 'opcional'];
      const phase = ord[(ord.indexOf(g.phase || '150') + 1) % ord.length];
      await api(`/api/guests/${g.id}`, { method: 'PUT', body: JSON.stringify({ ...g, phase }) });
      await loadState(true);
      toast(`${g.name} movido a ${phase === 'opcional' ? 'Opcional' : 'Fase ' + phase}`);
      return;
    }
    if (b.dataset.cycleRsvp) {
      const g = state.guests.find(x => x.id === b.dataset.cycleRsvp); if (!g) return;
      const ord = ['pendiente', 'confirmado', 'declinado'];
      const rsvp = ord[(ord.indexOf(g.rsvp) + 1) % 3];
      await api(`/api/guests/${g.id}`, { method: 'PUT', body: JSON.stringify({ ...g, rsvp, tableId: rsvp === 'declinado' ? null : g.tableId }) });
      return loadState(true);
    }
    if (b.dataset.editTable) return openTableModal(b.dataset.editTable);
    if (b.dataset.delTable) return confirmModal('Eliminar mesa', 'Sus invitados quedarán sin mesa asignada.', 'Eliminar', async () => { await api(`/api/tables/${b.dataset.delTable}`, { method: 'DELETE' }); await loadState(true); toast('Mesa eliminada'); });
    if (b.dataset.assign) {
      const g = state.guests.find(x => x.id === b.dataset.assign); if (!g || !selectedTableId) return;
      await api(`/api/guests/${g.id}`, { method: 'PUT', body: JSON.stringify({ ...g, tableId: selectedTableId }) });
      await loadState(true); toast(`${g.name} asignado`); return;
    }
    if (b.dataset.unassign) {
      const g = state.guests.find(x => x.id === b.dataset.unassign); if (!g) return;
      await api(`/api/guests/${g.id}`, { method: 'PUT', body: JSON.stringify({ ...g, tableId: null }) });
      return loadState(true);
    }
    if (b.dataset.addSub) return openSubmomentModal(b.dataset.addSub, null);
    if (b.dataset.moveSub) {
      const [pid, sid, dirStr] = b.dataset.moveSub.split(':');
      const dir = parseInt(dirStr, 10);
      const parent = state.timeline.find(x => x.id === pid);
      if (!parent) return;
      const subs = [...(parent.submoments || [])];
      const idx = subs.findIndex(s => s.id === sid);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= subs.length) return;
      [subs[idx], subs[target]] = [subs[target], subs[idx]];
      await api(`/api/timeline/${parent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          time: parent.time,
          duration: parent.duration,
          title: parent.title,
          category: parent.category,
          itemType: parent.itemType || 'moment',
          owner: parent.owner || '',
          location: parent.location || '',
          notes: parent.notes || '',
          submoments: subs
        })
      });
      await loadState(true);
      return;
    }
    if (b.dataset.editSub) {
      const [pid, sid] = b.dataset.editSub.split(':');
      return openSubmomentModal(pid, sid);
    }
    if (b.dataset.delSub) {
      const [pid, sid] = b.dataset.delSub.split(':');
      const parent = state.timeline.find(x => x.id === pid);
      if (!parent) return;
      const nextSubs = (parent.submoments || []).filter(s => s.id !== sid);
      await api(`/api/timeline/${parent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          time: parent.time,
          duration: parent.duration,
          title: parent.title,
          category: parent.category,
          itemType: parent.itemType || 'moment',
          owner: parent.owner || '',
          location: parent.location || '',
          notes: parent.notes || '',
          submoments: nextSubs
        })
      });
      await loadState(true);
      toast('Submomento eliminado');
      return;
    }
    if (b.dataset.editTl) return openTimelineModal(b.dataset.editTl);
    if (b.dataset.delTl) return confirmModal('Eliminar momento', '¿Eliminar este momento?', 'Eliminar', async () => { await api(`/api/timeline/${b.dataset.delTl}`, { method: 'DELETE' }); return loadState(true); });
    if (b.dataset.editCk) return openChecklistModal(b.dataset.editCk);
    if (b.dataset.delCk) return confirmModal('Eliminar tarea', '¿Eliminar esta tarea?', 'Eliminar', async () => { await api(`/api/checklist/${b.dataset.delCk}`, { method: 'DELETE' }); return loadState(true); });
    if (b.dataset.editExp) return openExpenseModal(b.dataset.editExp);
    if (b.dataset.delExp) return confirmModal('Eliminar gasto', '¿Eliminar este gasto y sus abonos?', 'Eliminar', async () => { await api(`/api/expenses/${b.dataset.delExp}`, { method: 'DELETE' }); await loadState(true); toast('Eliminado'); });
    if (b.dataset.togglePerGuest) {
      const exp = state.expenses.find(x => x.id === b.dataset.togglePerGuest); if (!exp) return;
      const next = exp.perGuest === false;
      await api(`/api/expenses/${exp.id}`, { method: 'PUT', body: JSON.stringify({ ...exp, perGuest: next }) });
      await loadState(true);
      toast(next ? 'Incluido en costo por invitado' : 'Marcado como gasto individual');
      return;
    }
    if (b.dataset.payExp) return openPaymentModal(null, b.dataset.payExp);
    if (b.dataset.editPay) return openPaymentModal(b.dataset.editPay, null);
    if (b.dataset.delPay) return confirmModal('Eliminar pago', '¿Eliminar este abono?', 'Eliminar', async () => { await api(`/api/payments/${b.dataset.delPay}`, { method: 'DELETE' }); await loadState(true); toast('Eliminado'); });
    if (b.dataset.togglePay) {
      const p = state.payments.find(x => x.id === b.dataset.togglePay); if (!p) return;
      await api(`/api/payments/${p.id}`, { method: 'PUT', body: JSON.stringify({ ...p, status: p.status === 'pagado' ? 'programado' : 'pagado' }) });
      return loadState(true);
    }
  });

  document.addEventListener('change', async e => {
    const seatSel = e.target.closest('select[data-quick-seat]');
    if (seatSel) {
      const g = state.guests.find(x => x.id === seatSel.dataset.quickSeat);
      if (!g) return;
      const tableId = seatSel.value || null;
      await api(`/api/guests/${g.id}`, { method: 'PUT', body: JSON.stringify({ ...g, tableId }) });
      await loadState(true);
      toast(tableId ? 'Mesa asignada' : 'Mesa quitada');
      return;
    }
    const cb = e.target.closest('input[data-toggle-ck]'); if (!cb) return;
    const t = state.checklist.find(x => x.id === cb.dataset.toggleCk); if (!t) return;
    await api(`/api/checklist/${t.id}`, { method: 'PUT', body: JSON.stringify({ ...t, done: cb.checked }) });
    await loadState(true);
  });

  window.addEventListener('resize', () => { if (activeTab === 'venue3d') { resize3D(); draw3D(); } });
  setInterval(() => {
    if (!state) return;
    renderHeader();
    if (activeTab === 'overview') renderOverview();
  }, 60000);

  // Bootstrap
  (async () => {
    try {
      const st = await api('/api/auth/status');
      if (st.authEnabled && !st.authenticated) showLock();
      else await loadState(true);
    } catch (e) {
      showLock();
    }
  })();
})();
