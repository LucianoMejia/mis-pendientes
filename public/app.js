'use strict';
(() => {
const $ = (id) => document.getElementById(id);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  rep: '<svg viewBox="0 0 24 24"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M4 22V4M4 4h12l-2 4 2 4H4"/></svg>',
  steps: '<svg viewBox="0 0 24 24"><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  snooze: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3L2 6M22 6l-3-3"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
};

/* ================= tema ================= */
const mq = matchMedia('(prefers-color-scheme: dark)');
const theme = () => document.body.classList.toggle('dark', mq.matches);
theme(); mq.addEventListener?.('change', theme);

/* ================= fechas ================= */
const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const today = () => ymd(new Date());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function dayLabel(f) {
  if (!f) return '';
  const t = today(), d = parseYmd(f), diff = Math.round((d - parseYmd(t)) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  if (diff === -1) return 'Ayer';
  if (diff > 1 && diff < 7) return DOW[d.getDay()].replace(/^./, (c) => c.toUpperCase());
  return d.getDate() + ' ' + MES[d.getMonth()].slice(0, 3) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
}
function hora12(h) {
  if (!h) return '';
  let [H, M] = h.split(':').map(Number); const pm = H >= 12; H = H % 12 || 12;
  return H + (M ? ':' + pad2(M) : '') + (pm ? ' p. m.' : ' a. m.');
}
const REP = { diario: 'todos los días', laborables: 'de lunes a viernes', semanal: 'cada semana', mensual: 'cada mes', anual: 'cada año', dias: 'cada varios días' };
const DIA_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const cadaLabel = (n) => (n % 60 === 0 ? (n === 60 ? 'cada hora' : 'cada ' + n / 60 + ' horas') : n > 60 ? 'cada ' + Math.floor(n / 60) + ' h ' + (n % 60) + ' min' : 'cada ' + n + ' min');
// Cómo se repite, en palabras: «cada 30 min de 8:00 a. m. a 10:00 p. m. · lun, mié, vie».
function repLabel(t) {
  const days = t.repetir === 'dias' ? (t.cadaDias === 2 ? 'día de por medio' : 'cada ' + t.cadaDias + ' días')
    : t.repetir === 'semanal' && t.dias?.length ? t.dias.map((d) => DIA_CORTO[d]).join(', ')
    : t.repetir ? REP[t.repetir] : '';
  if (!t.cada) return days;
  const win = t.desde && t.hasta ? ' de ' + hora12(t.desde) + ' a ' + hora12(t.hasta) : '';
  return cadaLabel(t.cada) + win + (days ? ' · ' + days : ' · solo ese día');
}
const when = (ts) => new Date(ts).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/* ================= estado ================= */
const S = { me: null, aj: { listas: [] }, tasks: [], tab: 'hoy', lista: 'todas', q: '', locked: false, seg: null, pushKey: null };
const lIcon = (l) => ICONS.iconFor(l.icono, l.nombre);
const listOf = (id) => S.aj.listas.find((l) => l.id === id) || S.aj.listas[0] || { id: '', nombre: 'Personal', color: '#0071E3' };
const dueTs = (t) => { if (!t.fecha) return Infinity; const [y, m, d] = t.fecha.split('-').map(Number); const [H, M] = (t.hora || '23:59').split(':').map(Number); return new Date(y, m - 1, d, H, M).getTime(); };
const overdue = (t) => !t.hecha && t.fecha && (t.fecha < today() || (t.fecha === today() && t.hora && dueTs(t) < Date.now()));
const byDue = (a, b) => dueTs(a) - dueTs(b) || b.prioridad - a.prioridad || a.creado - b.creado;
/* ================= API ================= */
// En el panel, la página y la API viven en el mismo servidor: la sesión va en una cookie HttpOnly.
// En GitHub Pages la API está en otro dominio (config.json dice cuál) y la sesión va en Authorization.
const BASE = new URL('.', (document.querySelector('script[src*="app.js"]') || {}).src || location.href).pathname;
const CFG = { api: '' };
const remote = () => !!CFG.api;
const TOK = {
  read() { try { const v = JSON.parse(localStorage.getItem('mp_tokens') || '{}'); return { a: v.a || '', o: Array.isArray(v.o) ? v.o : [] }; } catch { return { a: '', o: [] }; } },
  write(v) { try { localStorage.setItem('mp_tokens', JSON.stringify(v)); } catch {} },
  active() { return this.read().a; },
};
async function loadConfig() {
  try {
    const r = await fetch(BASE + 'config.json?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) { const c = await r.json(); CFG.api = String(c.api || '').replace(/\/+$/, ''); CFG.web = String(c.web || ''); CFG.webFecha = String(c.webFecha || ''); }
  } catch {}
}
class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
async function apiFetch(method, url, body, token) {
  const headers = { 'X-MC': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const tk = token || (remote() ? TOK.active() : '');
  if (tk) headers.Authorization = 'Bearer ' + tk;
  try {
    return await fetch(CFG.api + '/api' + url, { method, credentials: remote() ? 'omit' : 'same-origin', headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    setSync('off', remote() ? 'Sin conexión con el servidor' : 'Sin conexión');
    throw new ApiError(remote() ? 'No hay conexión con el servidor. Si se reinició hace poco, espera unos minutos y recarga.' : 'No hay conexión con el servidor.', 0);
  }
}
async function api(method, url, body) {
  const r = await apiFetch(method, url, body);
  let data = null; try { data = await r.json(); } catch {}
  if (r.status === 401 && !url.startsWith('/auth/') && !url.startsWith('/me/clave') && !(url === '/pin' && method === 'DELETE')) { showLogin(data?.error); throw new ApiError(data?.error || 'Inicia sesión.', 401); }
  if (!r.ok) throw new ApiError(data?.error || 'Algo salió mal.', r.status);
  setSync('ok', 'Conectado');
  return data;
}
function setSync(cls, txt) { const s = $('sync'); s.className = 'sync ' + cls; s.lastElementChild.textContent = txt; }

/* ================= pantallas ================= */
function showOnly(id) { for (const x of ['login', 'mustChange', 'app']) $(x).hidden = x !== id; }
let addingAccount = false;
function setLoginMode(adding) {
  addingAccount = adding;
  $('lgTitle').textContent = adding ? 'Agregar cuenta' : 'Mis pendientes';
  $('lgSub').textContent = adding ? 'Entra con otra cuenta. La actual sigue abierta y puedes volver a ella desde el menú.' : 'Entra con la cuenta que te dio el administrador.';
  $('lgCancel').hidden = !adding;
  if (adding) { $('lgUser').value = ''; $('lgPass').value = ''; }
}
function showAddAccount() {
  closeUser(); closeLock(); setLoginMode(true);
  showOnly('login'); $('lgErr').textContent = '';
  setTimeout(() => $('lgUser').focus(), 50);
}
$('lgCancel').onclick = () => { setLoginMode(false); showOnly('app'); };
function showLogin(msg) {
  S.me = null; S.tasks = []; closeLock(); setLoginMode(false);
  showOnly('login'); $('lgErr').textContent = msg && msg !== 'Inicia sesión.' ? msg : '';
  setTimeout(() => $('lgUser').focus(), 50);
}
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('lgBtn').disabled = true; $('lgErr').textContent = '';
  try {
    const res = await api('POST', '/auth/login', { usuario: $('lgUser').value.trim(), clave: $('lgPass').value });
    $('lgPass').value = '';
    if (remote() && res.token) {
      const t = TOK.read();
      if (addingAccount && t.a) t.o = [t.a, ...t.o.filter((x) => x !== t.a)].slice(0, 4);
      t.a = res.token; TOK.write(t);
    }
    if (addingAccount) { location.reload(); return; }
    await boot(true);
  } catch (err) { $('lgErr').textContent = err.message; }
  $('lgBtn').disabled = false;
});
$('mcForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('mcErr').textContent = '';
  if ($('mcNew').value !== $('mcNew2').value) { $('mcErr').textContent = 'Las contraseñas nuevas no coinciden.'; return; }
  try {
    await api('POST', '/me/clave', { actual: $('mcOld').value, nueva: $('mcNew').value });
    for (const id of ['mcOld', 'mcNew', 'mcNew2']) $(id).value = '';
    await boot(true);
  } catch (err) { $('mcErr').textContent = err.message; }
});

/* ================= aviso y diálogo ================= */
let toastT = null, undoFn = null;
function toast(t, undo) {
  $('toastTxt').textContent = t; undoFn = undo || null; $('undo').hidden = !undo;
  $('toast').classList.add('show'); clearTimeout(toastT);
  toastT = setTimeout(() => { $('toast').classList.remove('show'); undoFn = null; }, undo ? 6000 : 2800);
}
$('undo').onclick = async () => { const f = undoFn; undoFn = null; $('toast').classList.remove('show'); if (f) await f(); };

function dialog({ title, text = '', fields = [], ok = 'Aceptar', danger = false, submit }) {
  return new Promise((resolve) => {
    $('dlgT').textContent = title; $('dlgP').textContent = text; $('dlgErr').textContent = '';
    $('dlgOk').textContent = ok; $('dlgOk').className = 'btn ' + (danger ? 'primary danger-fill' : 'primary');
    const box = $('dlgFields'); box.textContent = '';
    const inputs = {};
    for (const f of fields) {
      if (f.secret) { box.append(el('div', 'secret', f.secret)); continue; }
      if (f.type === 'checkbox') {
        const l = el('label', 'check'), i = el('input'); i.type = 'checkbox'; i.checked = f.value !== false;
        inputs[f.id] = i; l.append(i, f.label); box.append(l); continue;
      }
      const l = el('label', 'field', f.label); const i = el('input', 'input');
      i.type = f.type || 'text'; if (f.autocomplete) i.autocomplete = f.autocomplete; if (f.inputmode) i.inputMode = f.inputmode; if (f.maxlength) i.maxLength = f.maxlength;
      if (f.placeholder) i.placeholder = f.placeholder;
      if (f.money) { i.inputMode = 'numeric'; i.addEventListener('input', () => { i.value = group(digits(i.value)); }); }
      if (f.value != null) i.value = f.money ? group(f.value) : f.value;
      inputs[f.id] = i; l.append(i); box.append(l);
    }
    $('dlgNo').hidden = !!fields.find((f) => f.secret) && !submit;
    $('dlg').classList.add('show');
    setTimeout(() => (Object.values(inputs).find((i) => i.type !== 'checkbox') || $('dlgOk')).focus(), 60);
    const close = (v) => { $('dlg').classList.remove('show'); $('dlgForm').onsubmit = null; $('dlgNo').onclick = null; resolve(v); };
    $('dlgForm').onsubmit = async (e) => {
      e.preventDefault();
      const vals = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.type === 'checkbox' ? i.checked : i.value]));
      if (submit) {
        $('dlgOk').disabled = true;
        try { const err = await submit(vals); if (err) { $('dlgErr').textContent = err; $('dlgOk').disabled = false; return; } }
        catch (er) { $('dlgErr').textContent = er.message; $('dlgOk').disabled = false; return; }
        $('dlgOk').disabled = false;
      }
      close(vals);
    };
    $('dlgNo').onclick = () => close(null);
  });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('dlg').classList.contains('show')) $('dlgNo').click(); });

async function boot(fresh) {
  let me;
  try { me = await api('GET', '/me'); } catch (e) { if (e.status !== 401) { showOnly('login'); $('lgErr').textContent = e.message; } return; }
  S.me = me.usuario; S.aj = me.ajustes; S.pushKey = me.pushKey;
  if (S.me.debeCambiarClave) { showOnly('mustChange'); $('mcUser').value = S.me.usuario; $('mcOld').focus(); return; }
  showOnly('app');
  $('adminTab').hidden = !S.me.admin;
  $('whoName').textContent = S.me.nombre || S.me.usuario; $('whoUser').textContent = '@' + S.me.usuario + (S.me.admin ? ' · administrador' : '');
  $('upName').textContent = S.me.nombre || S.me.usuario; $('upUser').textContent = '@' + S.me.usuario + (S.me.admin ? ' · administrador' : '');
  $('userIni').textContent = initials(S.me.nombre || S.me.usuario);
  fillSettings(); renderPinState(); loadAccounts();
  try { const m = sessionStorage.getItem('mp_toast'); if (m) { sessionStorage.removeItem('mp_toast'); setTimeout(() => toast(m), 400); } } catch {}
  if (S.me.tienePin && !fresh) showLock('unlock');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && tz !== S.aj.zona) api('PUT', '/ajustes', { zona: tz }).then((a) => { S.aj = a; }).catch(() => {});
  await loadTasks();
  const h = location.hash.slice(1);
  go(TABS.includes(h) && (h !== 'admin' || S.me.admin) ? h : 'hoy');
  refreshPushUi();
  // Abrir desde una notificación: ?t=<id>
  const p = new URLSearchParams(location.search).get('t');
  if (p) { const t = S.tasks.find((x) => x.id === p); if (t) openTask(t); history.replaceState(null, '', location.pathname + location.hash); }
}
async function loadTasks() {
  try { S.tasks = await api('GET', '/tareas'); } catch {}
  render();
  if (!S.histLoaded) loadHist();
}
/* ================= aprendizaje ================= */
// El historial se baja una vez y la red se entrena en este equipo; nada sale del navegador.
const learnOn = () => { try { return localStorage.getItem('mp_learn') !== '0'; } catch { return true; } };
async function loadHist() {
  S.histLoaded = true;
  try { S.hist = await api('GET', '/historial'); } catch { S.hist = []; }
  LEARN.load(S.hist); render(); renderLearnInfo();
}
function noteHist(tipo, t) {
  if (!S.hist) return;
  const d = new Date();
  S.hist.push({ tipo, titulo: t.titulo, lista: t.lista, fecha: t.fecha, hora: t.hora, repetir: t.repetir, prioridad: t.prioridad, insistir: t.insistir, pasos: (t.subtareas || []).map((x) => x.texto), t: d.getTime(), d: d.getDay(), h: d.getHours(), dm: d.getDate() });
  clearTimeout(noteHist.t); noteHist.t = setTimeout(() => { LEARN.load(S.hist); renderLearnInfo(); }, 400);
}
// Completa lo que no dijiste con lo que sueles hacer (lista, hora, pasos, prioridad, insistencia).
function applyLearned(p) {
  if (!learnOn() || !p.titulo) return { p, used: null };
  const d = LEARN.defaults(p.titulo); if (!d) return { p, used: null };
  const q = { ...p }, used = [];
  if (!q.lista && d.lista && listOf(d.lista).id === d.lista) { q.lista = d.lista; used.push('lista'); }
  if (!q.fecha && !q.hora && d.fecha) { q.fecha = d.fecha; q.hora = d.hora; used.push('hora'); }
  if (!q.repetir && d.repetir && q.fecha) { q.repetir = d.repetir; used.push('repetición'); }
  if (!q.prioridad && d.prioridad) { q.prioridad = d.prioridad; used.push('prioridad'); }
  if ((q.insistir == null || q.insistir === -1) && d.insistir != null) { q.insistir = d.insistir; used.push('insistencia'); }
  if (!(q.subtareas || []).length && d.subtareas?.length) { q.subtareas = d.subtareas; used.push('pasos'); }
  return { p: q, used: used.length ? used : null };
}
function renderLearnInfo() {
  const n = (LEARN.templates || []).filter((t) => t.n >= 2).length;
  if ($('learnNote')) $('learnNote').textContent = !learnOn() ? 'Apagado.' : n ? 'Conoce ' + n + (n === 1 ? ' costumbre tuya' : ' costumbres tuyas') + (LEARN.trained ? ' y ya entrenó su red con ' + LEARN.samples + ' ejemplos.' : '. Necesita un poco más de uso para entrenar la red.') : 'Aún está aprendiendo: entre más tareas crees y completes, mejores ideas te dará.';
  if ($('learnSw')) $('learnSw').checked = learnOn();
}
const upsert = (t) => { const i = S.tasks.findIndex((x) => x.id === t.id); if (i >= 0) S.tasks[i] = t; else S.tasks.push(t); };

/* ================= pintar ================= */
function taskRow(t) {
  const li = el('li', 'task' + (t.hecha ? ' is-done' : '') + (t.prioridad === 2 ? ' p2' : t.prioridad === 1 ? ' p1' : ''));
  li.dataset.id = t.id;
  const ck = el('button', 'ck'); ck.type = 'button'; ck.innerHTML = ICON.check; ck.setAttribute('aria-label', t.hecha ? 'Marcar como pendiente' : 'Marcar como hecha');
  ck.style.setProperty('--lc', listOf(t.lista).color);
  ck.onclick = (e) => { e.stopPropagation(); toggleDone(t, li); };
  const body = el('div', 'tb');
  body.append(el('div', 'tt', t.titulo));
  const meta = el('div', 'tm');
  const add = (html, txt, cls) => { const s = el('span', cls || ''); if (html) s.innerHTML = html; if (txt) s.append(txt); meta.append(s); };
  if (t.fecha) {
    const late = !t.hecha && (t.fecha < today() || (t.fecha === today() && t.hora && dueTs(t) < Date.now()));
    add(ICON.clock, (S.tab === 'hoy' && t.fecha === today() ? '' : dayLabel(t.fecha) + (t.hora ? ' · ' : '')) + hora12(t.hora) || dayLabel(t.fecha), late ? 'late' : '');
  }
  if (t.repetir || t.cada) add(ICON.rep, repLabel(t));
  if (t.subtareas?.length) add(ICON.steps, t.subtareas.filter((s) => s.hecha).length + '/' + t.subtareas.length);
  if (t.prioridad) add(ICON.flag, t.prioridad === 2 ? 'Urgente' : 'Importante', 'pri');
  if (S.lista === 'todas' || S.tab !== 'listas') { const l = listOf(t.lista); const s = el('span', 'ltag'); s.style.setProperty('--lc', l.color); s.innerHTML = ICONS.svg(lIcon(l)); s.append(l.nombre); meta.append(s); }
  if (meta.childNodes.length) body.append(meta);
  li.append(ck, body);
  if (!t.hecha && t.fecha && (t.fecha < today() || (t.fecha === today() && (!t.hora || dueTs(t) <= Date.now())))) {
    const sz = el('button', 'ib sz'); sz.type = 'button'; sz.innerHTML = ICON.snooze; sz.setAttribute('aria-label', 'Posponer'); sz.title = 'Posponer';
    sz.onclick = (e) => { e.stopPropagation(); openSnooze(sz, t); };
    li.append(sz);
  }
  li.onclick = () => openTask(t);
  return li;
}
function fillList(ul, items, empty) {
  ul.textContent = '';
  if (!items.length && empty) { ul.append(el('li', 'empty', empty)); return; }
  for (const t of items) ul.append(taskRow(t));
}
function renderHoy() {
  const now = new Date(), t0 = today();
  $('hoyFecha').textContent = DOW[now.getDay()].replace(/^./, (c) => c.toUpperCase()) + ' ' + now.getDate() + ' de ' + MES[now.getMonth()];
  const h = now.getHours(), name = (S.me?.nombre || '').split(' ')[0];
  $('hoyTitulo').textContent = (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + (name ? ', ' + name : '');
  const pend = S.tasks.filter((t) => !t.hecha);
  const atr = pend.filter((t) => t.fecha && t.fecha < t0).sort(byDue);
  const hoy = pend.filter((t) => t.fecha === t0).sort(byDue);
  const sin = pend.filter((t) => !t.fecha).sort((a, b) => b.prioridad - a.prioridad || a.creado - b.creado);
  const startDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const hechasHoy = S.tasks.filter((t) => t.hechaEn && t.hechaEn >= startDay).sort((a, b) => b.hechaEn - a.hechaEn);
  $('kAtr').textContent = atr.length; $('kHoy').textContent = hoy.length; $('kHechas').textContent = hechasHoy.length;
  $('kAtr').parentElement.classList.toggle('bad', atr.length > 0);
  const total = hoy.length + atr.length + hechasHoy.length;
  $('hoyBar').style.width = (total ? Math.round((hechasHoy.length / total) * 100) : 0) + '%';
  $('gAtr').hidden = !atr.length; fillList($('lAtr'), atr);
  fillList($('lHoy'), hoy, atr.length ? 'Nada más para hoy. Ponte al día con lo atrasado.' : 'Nada para hoy. Agrega algo arriba o disfruta el día.');
  $('gSin').hidden = !sin.length; fillList($('lSin'), sin.slice(0, 30));
  $('gHechasHoy').hidden = !hechasHoy.length; fillList($('lHechasHoy'), hechasHoy);
  const n = atr.length + hoy.length; $('dbHoy').hidden = !n; $('dbHoy').textContent = n;
  try { if ('setAppBadge' in navigator) n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch {}
}
function renderProx() {
  const box = $('proxBox'); box.textContent = '';
  const t0 = today(), pend = S.tasks.filter((t) => !t.hecha && t.fecha && t.fecha > t0).sort(byDue);
  if (!pend.length) { box.append(el('p', 'card empty big', 'No tienes nada programado. Cuando le pongas fecha a una tarea, aparece aquí.')); return; }
  const lim = ymd(addDays(new Date(), 14));
  const groups = new Map();
  for (const t of pend) { const k = t.fecha <= lim ? t.fecha : t.fecha.slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  for (const [k, items] of groups) {
    const g = el('div', 'tgroup');
    let title;
    if (k.length === 10) { const d = parseYmd(k); const lbl = dayLabel(k); title = /^\d/.test(lbl) ? DOW[d.getDay()].replace(/^./, (c) => c.toUpperCase()) + ' ' + lbl : lbl + ' · ' + d.getDate() + ' de ' + MES[d.getMonth()]; }
    else { const [y, m] = k.split('-').map(Number); title = MES[m - 1].replace(/^./, (c) => c.toUpperCase()) + (y !== new Date().getFullYear() ? ' ' + y : ''); }
    g.append(el('h3', 'ghead', title));
    const ul = el('ul', 'tasks'); fillList(ul, items); g.append(ul); box.append(g);
  }
}
function renderListas() {
  const ch = $('lChips'); ch.textContent = '';
  const mk = (id, name, color, n, icon) => {
    const b = el('button', 'lchip' + (S.lista === id ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'tab');
    b.append(color ? ICONS.badge(icon, color, 'sm') : ICONS.badge('check', '#8E8E93', 'sm'));
    b.append(name); if (n) b.append(el('small', null, String(n)));
    b.onclick = () => { S.lista = id; renderListas(); };
    ch.append(b);
  };
  const pend = S.tasks.filter((t) => !t.hecha);
  mk('todas', 'Todas', null, pend.length);
  for (const l of S.aj.listas) mk(l.id, l.nombre, l.color, pend.filter((t) => t.lista === l.id).length, lIcon(l));
  const q = MPParse.plain(S.q.trim());
  const match = (t) => (S.lista === 'todas' || t.lista === S.lista) && (!q || MPParse.plain(t.titulo + ' ' + (t.notas || '')).includes(q));
  const items = pend.filter(match).sort(byDue);
  fillList($('lList'), items, q ? 'Nada coincide con «' + S.q.trim() + '».' : 'Esta lista está vacía.');
  const done = S.tasks.filter((t) => t.hecha && match(t)).sort((a, b) => (b.hechaEn || 0) - (a.hechaEn || 0));
  $('hechasBox').hidden = !done.length; $('hechasN').textContent = done.length ? '(' + done.length + ')' : '';
  fillList($('lHechas'), done.slice(0, 100));
}
function render() {
  if (!S.me) return;
  renderHoy(); renderSuggestions();
  if (S.tab === 'prox') renderProx();
  if (S.tab === 'listas') renderListas();
  renderQuickChips();
}
setInterval(() => { if (S.me && !S.locked && !document.hidden) render(); }, 60000);

// La pista de ejemplo se esconde en el celular hasta que escribes; los mensajes reales siempre se ven.
new MutationObserver(() => $('hint').classList.remove('idle')).observe($('hint'), { childList: true, characterData: true, subtree: true });


/* ================= sugerencias ================= */
// Ideas de tareas según la hora, el día, el mes, tus listas y lo que sueles hacer. Un toque y se agregan.
const SUG_DISMISS = (() => { try { return JSON.parse(localStorage.getItem('mp_sugx') || '{}'); } catch { return {}; } })();
let sugSeed = 0;
function sugPool() {
  const now = new Date(), h = now.getHours(), dow = now.getDay(), d = now.getDate(), m = now.getMonth();
  const has = (n) => S.aj.listas.find((l) => MPParse.plain(l.nombre).includes(n));
  const P = [];
  const add = (txt, why, icon, w = 1) => P.push({ txt, why, icon, w });
  // Hora del día
  if (h < 11) { add('Planear el día hoy a las 9', 'Empieza la mañana con orden', 'calendario', 2); add('Tomar agua cada 2 horas', 'Para no olvidarte de hidratarte', 'salud'); }
  if (h >= 11 && h < 15) add('Almorzar hoy a la 1 de la tarde', 'Que no se te pase la hora', 'comida');
  if (h >= 17) { add('Dejar lista la ropa del otro día esta noche', 'Mañana arrancas más rápido', 'ropa', 2); add('Dejar el celular cargando hoy a las 10 de la noche', 'Para no quedarte sin batería', 'ideas'); add('Sacar la basura esta noche', 'Antes de que pase el camión', 'casa'); }
  if (h >= 20) add('Revisar los pendientes del otro día hoy a las 9 de la noche', 'Así no te toma por sorpresa', 'calendario', 2);
  // Día de la semana
  if (dow === 0) { add('Planear la semana hoy a las 7 de la noche', 'Domingo: buen día para organizarte', 'calendario', 3); add('Llamar a la familia hoy a las 5', 'Un rato para los tuyos', 'familia', 2); }
  if (dow === 5 || dow === 6) add('Hacer mercado el sábado' + (has('mercado') ? ' en la lista mercado' : '') + ' con los pasos frutas, verduras, carne y aseo', 'Fin de semana de compras', 'mercado', 2);
  if (dow >= 1 && dow <= 5) add('Revisar el correo de lunes a viernes a las 8 de la mañana' + (has('trabajo') ? ' en la lista trabajo' : ''), 'Rutina de días hábiles', 'trabajo');
  if (dow === 6) add('Limpiar la casa el sábado primer paso barrer segundo paso trapear último paso sacar la basura', 'Sábado de aseo', 'casa', 2);
  // Mes
  if (d >= 24 || d <= 3) { add('Pagar el arriendo el 1 de cada mes, es urgente', 'Se acerca fin de mes', 'casa', 3); add('Pagar los servicios el 5 de cada mes', 'Luz, agua, gas e internet', 'servicios', 2); add('Revisar el presupuesto en Mis cuentas el 1 de cada mes', 'Cierra el mes con tus números claros', 'dinero', 2); }
  if (d >= 10 && d <= 15) add('Pagar la tarjeta de crédito el 15 de cada mes, es urgente', 'Evita intereses de mora', 'dinero', 2);
  if (m === 11) { add('Comprar los regalos de Navidad el sábado', 'Diciembre', 'regalo', d < 24 ? 3 : 0); add('Planear la cena de fin de año el 28 de diciembre', 'Diciembre', 'estrella', d < 30 ? 2 : 0); }
  if (m === 0 && d < 20) add('Hacer los propósitos del año hoy a las 8 de la noche', 'Año nuevo', 'estrella', 2);
  // Salud y hogar (siempre útiles)
  add('Tomar la pastilla todos los días a las 8 de la noche', 'Si tomas algún medicamento', 'salud');
  add('Hacer ejercicio de lunes a viernes a las 6 de la mañana', 'Pequeños hábitos', 'gym');
  add('Regar las plantas todos los sábados a las 9', 'Para que no se sequen', 'planta');
  add('Llamar a mamá el domingo', 'Un detalle que cuenta', 'corazon');
  add('Pedir cita médica de control', 'Una vez al año', 'salud');
  add('Renovar el SOAT del carro', 'Si tienes vehículo', 'carro');
  // Listas propias
  for (const l of S.aj.listas) {
    const n = MPParse.plain(l.nombre);
    if (/univers|estudi|colegio|clase/.test(n)) add('Estudiar para el examen mañana a las 7 de la noche en la lista ' + l.nombre, 'Para tu lista ' + l.nombre, 'estudio', 2);
    if (/gym|gimnas|ejerc/.test(n)) add('Ir al gimnasio de lunes a viernes a las 6 en la lista ' + l.nombre, 'Para tu lista ' + l.nombre, 'gym', 2);
    if (/mascot|perro|gato/.test(n)) add('Comprar comida para la mascota el sábado en la lista ' + l.nombre, 'Para tu lista ' + l.nombre, 'mascota', 2);
  }
  // Lo que sueles hacer: tareas completadas antes que hoy no están pendientes.
  const seen = new Map();
  for (const t of S.tasks) if (t.hecha && t.hechaEn && Date.now() - t.hechaEn > 2 * 86400000 && Date.now() - t.hechaEn < 60 * 86400000) seen.set(MPParse.plain(t.titulo), t);
  for (const [, t] of seen) add(t.titulo + (t.hora ? ' mañana a las ' + t.hora : ' mañana') + (t.lista ? ' en la lista ' + listOf(t.lista).nombre : ''), 'Lo hiciste el ' + new Date(t.hechaEn).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }) + '. ¿Otra vez?', lIcon(listOf(t.lista)), 3);
  return P;
}
function renderSuggestions() {
  const box = $('sugList'); if (!box) return;
  const pend = S.tasks.filter((t) => !t.hecha).map((t) => MPParse.plain(t.titulo));
  const now = new Date();
  let pool = sugPool().map((x) => ({ ...x, p: MPParse.parse(x.txt, now, S.aj.listas) }))
    .filter((x) => x.w > 0 && x.p.titulo && !SUG_DISMISS[MPParse.plain(x.p.titulo)] && !pend.some((t) => t.includes(MPParse.plain(x.p.titulo)) || MPParse.plain(x.p.titulo).includes(t)));
  // Orden estable por peso, con rotación al pedir «Otras ideas».
  pool.sort((a, b) => b.w - a.w || a.txt.localeCompare(b.txt));
  // Primero lo que la red aprendió de ti.
  if (learnOn()) {
    const learned = LEARN.suggest(now, S.tasks.filter((t) => !t.hecha).map((t) => t.titulo), 3)
      .filter((x) => !SUG_DISMISS[MPParse.plain(x.t.titulo)])
      .map((x) => { const d = LEARN.defaults(x.t.titulo, now) || {}; const pp = { titulo: x.t.titulo, fecha: d.fecha || today(), hora: d.hora || '', repetir: d.repetir || '', prioridad: d.prioridad || 0, lista: d.lista || '', notas: '', subtareas: d.subtareas || [], insistir: d.insistir ?? -1 };
        return { txt: x.t.titulo, why: x.why, icon: 'estrella', w: 10 + x.score, p: pp, learned: true }; });
    pool = learned.concat(pool.filter((x) => !learned.some((l) => MPParse.plain(l.p.titulo) === MPParse.plain(x.p.titulo))));
  }
  const n = 4, start = pool.length ? (sugSeed * n) % pool.length : 0;
  const pick = pool.slice(start, start + n).concat(start + n > pool.length ? pool.slice(0, Math.max(0, start + n - pool.length)) : []).slice(0, Math.min(n, pool.length));
  box.textContent = '';
  $('sugCard').hidden = !pick.length;
  for (const x of pick) {
    const li = el('li', 'sug');
    const l = x.p.lista ? listOf(x.p.lista) : null;
    li.append(ICONS.badge(l ? lIcon(l) : x.icon, l ? l.color : '#FF7A2E', 'sm'));
    if (x.learned) li.classList.add('learned');
    const tx = el('div', 'sx'); tx.append(el('b', null, x.p.titulo));
    const meta = [x.p.fecha ? dayLabel(x.p.fecha) + (x.p.hora ? ' · ' + hora12(x.p.hora) : '') : '', x.p.repetir || x.p.cada ? repLabel(x.p) : '', x.p.subtareas.length ? x.p.subtareas.length + ' pasos' : '', x.p.prioridad === 2 ? 'urgente' : ''].filter(Boolean).join(' · ');
    tx.append(el('small', null, meta ? meta + ' — ' + x.why : x.why)); li.append(tx);
    const ok = el('button', 'ib sadd'); ok.type = 'button'; ok.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'; ok.setAttribute('aria-label', 'Agregar ' + x.p.titulo);
    ok.onclick = async () => {
      ok.disabled = true;
      try {
        if (x.learned) {
          const b = { ...x.p, subtareas: x.p.subtareas.map((t) => ({ id: '', texto: t, hecha: false })) };
          const t = await api('POST', '/tareas', b); upsert(t); noteHist('crea', t); render();
          toast('Agregada: ' + t.titulo, async () => { await api('DELETE', '/tareas/' + t.id).catch(() => {}); S.tasks = S.tasks.filter((y) => y.id !== t.id); render(); });
        } else await addFromText(x.txt);
      } catch (e) { toast(e.message); }
      renderSuggestions();
    };
    const no = el('button', 'ib sno'); no.type = 'button'; no.innerHTML = ICON.x; no.setAttribute('aria-label', 'No me interesa');
    no.onclick = () => { SUG_DISMISS[MPParse.plain(x.p.titulo)] = Date.now(); try { localStorage.setItem('mp_sugx', JSON.stringify(SUG_DISMISS)); } catch {} renderSuggestions(); };
    li.append(ok, no); box.append(li);
  }
}
$('sugMore').onclick = () => { sugSeed++; renderSuggestions(); };
$('sugEdit').onclick = () => { $('qText').value = ''; $('qText').focus(); $('hint').textContent = 'Escribe o dicta tu propia tarea: «mañana a las 8 pagar el arriendo».'; };

/* ================= alarma con la app abierta ================= */
// Con la app abierta: campanita propia, vibración y un aviso grande a la hora exacta.
let actx = null;
function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch {} }
addEventListener('pointerdown', unlockAudio, { passive: true }); addEventListener('keydown', unlockAudio);
function chime(times = 3) {
  try {
    unlockAudio(); if (!actx) return;
    const notes = [880, 1174.66, 1567.98];
    for (let r = 0; r < times; r++) notes.forEach((f, i) => {
      const t = actx.currentTime + r * 1.1 + i * 0.16, o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.95);
    });
  } catch {}
  try { navigator.vibrate?.([250, 120, 250, 120, 400]); } catch {}
}
const rung = (() => { try { return JSON.parse(sessionStorage.getItem('mp_rung') || '{}'); } catch { return {}; } })();
let alarmTask = null, alarmRepeat = null;
function nextAlarmTs(t) { if (t.hecha || !t.fecha || !t.hora) return 0; return t.pospuesta > 0 ? t.pospuesta : dueTs(t); }
function checkAlarms() {
  if (!S.me || S.locked || alarmTask) return;
  const now = Date.now();
  for (const t of S.tasks) {
    const at = nextAlarmTs(t); if (!at || at > now || now - at > 10 * 60000) continue;
    const key = t.id + '@' + at; if (rung[key]) continue;
    rung[key] = 1; try { sessionStorage.setItem('mp_rung', JSON.stringify(rung)); } catch {}
    showAlarm(t); break;
  }
}
function showAlarm(t) {
  alarmTask = t;
  $('alT').textContent = t.titulo;
  $('alP').textContent = (t.prioridad === 2 ? 'Urgente · ' : '') + 'Es hora' + (t.hora ? ' · ' + hora12(t.hora) : '') + (t.subtareas?.length ? ' · ' + t.subtareas.length + ' pasos' : '');
  $('alarm').classList.add('show');
  if (!document.hidden) chime(3);
  clearInterval(alarmRepeat); alarmRepeat = setInterval(() => { if (alarmTask && !document.hidden) chime(1); }, 20000);
  // En segundo plano: notificación del sistema (en Android solo se puede desde el service worker).
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
    navigator.serviceWorker.ready.then((r) => r.showNotification(t.titulo, { body: 'Es hora' + (t.hora ? ' · ' + hora12(t.hora) : ''), tag: 't_' + t.id, renotify: true, requireInteraction: true, vibrate: [200, 100, 200, 100, 300], icon: BASE + 'icons/icon-192.png', badge: BASE + 'icons/badge-96.png', data: { id: t.id } })).catch(() => {});
  }
}
function closeAlarm() { $('alarm').classList.remove('show'); alarmTask = null; clearInterval(alarmRepeat); }
$('alDone').onclick = async () => { const t = alarmTask; closeAlarm(); if (t) toggleDone(S.tasks.find((x) => x.id === t.id) || t); };
$('alSnooze').onclick = async () => { const t = alarmTask; closeAlarm(); if (!t) return; try { upsert(await api('POST', '/tareas/' + t.id + '/posponer', { minutos: 10 })); render(); toast('Te recuerdo en 10 minutos'); } catch (e) { toast(e.message); } };
$('alOpen').onclick = () => { const t = alarmTask; closeAlarm(); if (t) openTask(S.tasks.find((x) => x.id === t.id) || t); };
$('alTest').onclick = () => { unlockAudio(); chime(1); toast('Así suena con la app abierta'); };
setInterval(checkAlarms, 10000);

/* ================= hechas y deshacer ================= */
async function toggleDone(t, li) {
  const was = t.hecha;
  if (li && !was) { li.classList.add('popping'); await new Promise((r) => setTimeout(r, 260)); }
  try {
    const nt = await api('POST', '/tareas/' + t.id + '/hecha', { hecha: !was });
    if (!was) noteHist('hecha', t);
    upsert(nt); render();
    if (!was) {
      const msg = t.repetir ? 'Hecha. La próxima: ' + dayLabel(nt.fecha).toLowerCase() + (nt.hora ? ' a las ' + hora12(nt.hora) : '') : 'Hecha: ' + t.titulo;
      toast(msg, async () => { const back = await api('PUT', '/tareas/' + t.id, { fecha: t.fecha, hora: t.hora }).catch(() => null); const r = await api('POST', '/tareas/' + t.id + '/hecha', { hecha: false }).catch(() => null); if (r) upsert(r); else if (back) upsert(back); render(); });
    }
  } catch (e) { toast(e.message); if (li) li.classList.remove('popping'); }
}

/* ================= posponer ================= */
let snoozeTask = null;
function closeSnooze() { $('snoozePop').classList.remove('show'); snoozeTask = null; }
function openSnooze(btn, t) {
  snoozeTask = t;
  const r = btn.getBoundingClientRect(), pop = $('snoozePop'), w = pop.offsetWidth || 230, h = pop.offsetHeight || 260;
  pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  pop.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  pop.classList.add('show');
}
$('snoozePop').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-m]'); if (!b || !snoozeTask) return;
  const t = snoozeTask; closeSnooze();
  const m = b.dataset.m;
  try {
    let nt;
    if (m === 'tarde' || m === 'manana') {
      const d = m === 'manana' ? addDays(new Date(), 1) : new Date();
      nt = await api('PUT', '/tareas/' + t.id, { fecha: ymd(d), hora: m === 'manana' ? '08:00' : '18:00' });
      toast('Te recuerdo ' + (m === 'manana' ? 'mañana a las 8:00 a. m.' : 'a las 6:00 p. m.'));
    } else {
      nt = await api('POST', '/tareas/' + t.id + '/posponer', { minutos: Number(m) });
      toast('Te recuerdo en ' + (m === '10' ? '10 minutos' : m === '60' ? '1 hora' : '3 horas'));
    }
    upsert(nt); render();
  } catch (er) { toast(er.message); }
});
document.addEventListener('pointerdown', (e) => { if ($('snoozePop').classList.contains('show') && !e.target.closest('#snoozePop') && !e.target.closest('.sz')) closeSnooze(); });
addEventListener('resize', closeSnooze);
addEventListener('scroll', closeSnooze, { passive: true });

/* ================= agregar rápido ================= */
function renderQuickChips() {
  const box = $('qChips'); box.textContent = '';
  const txt = $('qText').value.trim(); if (!txt) { box.hidden = true; return; }
  const { p, used } = applyLearned(MPParse.parse(cleanSpeech(txt), new Date(), S.aj.listas));
  const chip = (html, s) => { const c = el('span', 'qc'); c.innerHTML = html; c.append(s); box.append(c); };
  if (used) { const c = el('span', 'qc learned'); c.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><path d="M12 3l1.9 4.6L19 9l-4.1 2.6L16 17l-4-2.8L8 17l1.1-5.4L5 9l5.1-1.4z"/></svg>'; c.append('Como siempre'); box.append(c); }
  if (p.fecha) chip(ICON.clock, dayLabel(p.fecha) + (p.hora ? ' · ' + hora12(p.hora) : ''));
  if (p.repetir || p.cada) chip(ICON.rep, repLabel(p));
  if (p.prioridad) chip(ICON.flag, p.prioridad === 2 ? 'Urgente' : 'Importante');
  if (p.lista) { const l = listOf(p.lista); chip(ICONS.svg(lIcon(l)), l.nombre); box.lastChild.style.cssText = 'background:' + l.color + ';color:#fff'; }
  if (p.subtareas.length) chip(ICON.steps, p.subtareas.length + (p.subtareas.length === 1 ? ' paso' : ' pasos'));
  if (p.notas) chip('<svg viewBox="0 0 24 24"><path d="M4 4h16v12l-4 4H4z"/><path d="M8 9h8M8 13h5"/></svg>', 'Nota');
  if (p.insistir === 0) chip(ICON.snooze, 'Sin insistir'); else if (p.insistir > 0) chip(ICON.snooze, 'Insiste ' + insistLabel(p.insistir).toLowerCase());
  box.hidden = !box.childNodes.length;
}
$('qText').addEventListener('input', () => { renderQuickChips(); renderAuto(); });
// Autocompletar con tus tareas de siempre: un toque y se agrega con su configuración.
function renderAuto() {
  const box = $('qAuto'); if (!box) return; box.textContent = '';
  const v = $('qText').value.trim();
  const opts = learnOn() && v.length >= 2 && !/\s/.test(v.slice(-1)) ? LEARN.complete(v).filter((t) => MPParse.plain(t.titulo) !== MPParse.plain(v)) : [];
  box.hidden = !opts.length;
  for (const t of opts) {
    const b = el('button', 'auto'); b.type = 'button';
    b.append(ICONS.badge(lIcon(listOf(t.lista.v || '')), listOf(t.lista.v || '').color, 'sm'), el('span', null, t.titulo));
    b.onclick = async () => { $('qText').value = ''; renderAuto(); renderQuickChips(); try { await addFromText(t.titulo); } catch (e) { toast(e.message); } };
    box.append(b);
  }
}
function defaultList() { return S.tab === 'listas' && S.lista !== 'todas' ? S.lista : ''; }
async function addFromText(text, origen) {
  const raw = MPParse.parse(cleanSpeech(text), new Date(), S.aj.listas);
  if (!raw.titulo) { $('hint').textContent = 'No entendí qué hay que hacer. Intenta: «mañana a las 8 pagar el arriendo».'; return null; }
  const { p, used } = applyLearned(raw);
  const body = { titulo: p.titulo.slice(0, 200), fecha: p.fecha, hora: p.hora, repetir: p.repetir, cadaDias: p.cadaDias || 0, dias: p.dias || [], cada: p.cada || 0, desde: p.desde || '', hasta: p.hasta || '', prioridad: p.prioridad, lista: p.lista || defaultList(), notas: (p.notas || '').slice(0, 2000), insistir: p.insistir ?? -1, subtareas: (p.subtareas || []).map((x) => ({ id: '', texto: x.slice(0, 200), hecha: false })) };
  if (!body.fecha && S.tab === 'hoy' && origen !== 'voz') { /* sin fecha: queda en «Sin fecha» */ }
  const t = await api('POST', '/tareas', body);
  upsert(t); noteHist('crea', t); render();
  if (used) $('hint').textContent = 'Como la última vez: le puse ' + used.join(', ') + '. Toca la tarea si quieres cambiar algo.';
  const cuando = t.fecha ? ' · ' + dayLabel(t.fecha).toLowerCase() + (t.hora ? ' a las ' + hora12(t.hora) : '') : '';
  toast((origen === 'voz' ? 'Anotado: ' : 'Agregada: ') + t.titulo + cuando, async () => { await api('DELETE', '/tareas/' + t.id).catch(() => {}); S.tasks = S.tasks.filter((x) => x.id !== t.id); render(); });
  if (t.fecha && !pushOn) $('hint').textContent = 'Para que te avise a la hora, activa las notificaciones en Ajustes.';
  return t;
}
$('quick').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('qText').value.trim();
  if (!v) { openTask(null); return; }
  if (isQuery(v)) { const a = answerQuery(v); showAnswer(a); $('qText').value = ''; renderQuickChips(); return; }
  $('qAdd').disabled = true;
  try { if (await addFromText(v)) { $('qText').value = ''; renderQuickChips(); } } catch (er) { toast(er.message); }
  $('qAdd').disabled = false; $('qText').focus();
});

/* ================= tarea: ver y editar ================= */
let editing = null, subs = [], pri = 0;
function drawSubs() {
  const ul = $('tkSubs'); ul.textContent = '';
  subs.forEach((s, i) => {
    const li = el('li', s.hecha ? 'd' : '');
    const c = el('input'); c.type = 'checkbox'; c.checked = s.hecha; c.onchange = () => { s.hecha = c.checked; li.className = s.hecha ? 'd' : ''; };
    const tx = el('input', 'input sm'); tx.value = s.texto; tx.maxLength = 200; tx.oninput = () => { s.texto = tx.value; };
    const x = el('button', 'ib'); x.type = 'button'; x.innerHTML = ICON.x; x.setAttribute('aria-label', 'Quitar paso'); x.onclick = () => { subs.splice(i, 1); drawSubs(); };
    li.append(c, tx, x); ul.append(li);
  });
}
function setPri(p) { pri = p; for (const b of $('tkPri').children) b.classList.toggle('on', Number(b.dataset.p) === p); }
$('tkPri').onclick = (e) => { const b = e.target.closest('button'); if (b) setPri(Number(b.dataset.p)); };
function quickDates() {
  const box = $('tkQuick'); box.textContent = '';
  const opts = [['Hoy', 0], ['Mañana', 1], ['En una semana', 7], ['Sin fecha', null]];
  for (const [lbl, n] of opts) {
    const b = el('button', 'btn small', lbl); b.type = 'button';
    b.onclick = () => { if (n == null) { $('tkFecha').value = ''; $('tkHora').value = ''; $('tkRep').value = ''; } else $('tkFecha').value = ymd(addDays(new Date(), n)); };
    box.append(b);
  }
}
function openTask(t) {
  editing = t; closeSnooze(); $('ansDlg').classList.remove('show');
  $('tkT').textContent = t ? 'Editar tarea' : 'Nueva tarea';
  $('tkTitulo').value = t?.titulo || $('qText').value.trim();
  $('tkFecha').value = t?.fecha || ''; $('tkHora').value = t?.hora || '';
  $('tkRep').value = t?.repetir || ''; setInsistSelect($('tkIns'), t?.insistir ?? -1);
  $('tkCadaDias').value = t?.cadaDias || 2; setFormDias(t?.dias?.length ? t.dias : (t?.fecha ? [new Date(t.fecha + 'T00:00').getDay()] : []));
  setCadaSelect(t?.cada || 0); $('tkDesde').value = t?.desde || '08:00'; $('tkHasta').value = t?.hasta || '22:00'; syncRepUI();
  const sel = $('tkLista'); sel.textContent = '';
  for (const l of S.aj.listas) { const o = el('option', null, l.nombre); o.value = l.id; sel.append(o); }
  sel.value = t?.lista || defaultList() || S.aj.listas[0]?.id || '';
  $('tkNotas').value = t?.notas || '';
  subs = (t?.subtareas || []).map((s) => ({ ...s }));
  setPri(t?.prioridad || 0); drawSubs(); quickDates();
  $('tkDel').hidden = !t; $('tkErr').textContent = '';
  $('taskDlg').classList.add('show');
  setTimeout(() => (t ? $('tkOk') : $('tkTitulo')).focus(), 60);
}
const closeTask = () => { $('taskDlg').classList.remove('show'); editing = null; };
$('tkNo').onclick = closeTask;
$('tkSubAdd').onclick = () => { const v = $('tkSubIn').value.trim(); if (!v) return; subs.push({ id: '', texto: v, hecha: false }); $('tkSubIn').value = ''; drawSubs(); $('tkSubIn').focus(); };
$('tkSubIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('tkSubAdd').click(); } });
$('tkHora').addEventListener('change', () => { if ($('tkHora').value && !$('tkFecha').value) $('tkFecha').value = today(); });
$('tkRep').addEventListener('change', () => { if ($('tkRep').value && !$('tkFecha').value) $('tkFecha').value = today(); if ($('tkRep').value === 'semanal' && !formDias().length) setFormDias([new Date(($('tkFecha').value || today()) + 'T00:00').getDay()]); syncRepUI(); });
/* ---- se repite cada X tiempo, en cada X días ---- */
function formDias() { return [...$('tkDias').querySelectorAll('button.on')].map((b) => Number(b.dataset.d)); }
function setFormDias(ds) { for (const b of $('tkDias').querySelectorAll('button')) { const on = ds.includes(Number(b.dataset.d)); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } }
$('tkDias').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); if (!formDias().length) { b.classList.add('on'); b.setAttribute('aria-pressed', true); } };
function setCadaSelect(n) {
  const sel = $('tkCada'); sel.querySelector('option[data-x]')?.remove();
  if (n && ![...sel.options].some((o) => Number(o.value) === n)) { const o = el('option', null, cadaLabel(n).replace(/^c/, 'C')); o.value = String(n); o.dataset.x = '1'; sel.insertBefore(o, sel.querySelector('option[value="custom"]')); }
  sel.value = String(n || 0);
}
function cadaValue() { const v = Number($('tkCada').value); return v > 0 ? v : 0; }
function syncRepUI() {
  const rep = $('tkRep').value, cada = cadaValue();
  $('tkCadaDiasF').hidden = rep !== 'dias'; $('tkDiasF').hidden = rep !== 'semanal'; $('tkFranja').hidden = !cada;
  $('tkCadaNote').textContent = cada ? 'Te aviso ' + cadaLabel(cada) + ' dentro de esa franja' + (rep ? ', ' + (rep === 'dias' ? 'cada ' + ($('tkCadaDias').value || 2) + ' días' : rep === 'semanal' ? 'los días marcados' : REP[rep]) : ', solo ese día') + '. Es hacer la actividad otra vez; aparte, «insistir» vuelve a avisarte si no marcas un turno. Marcar «hecha» pasa al siguiente.' : '';
}
$('tkCadaDias').addEventListener('input', syncRepUI);
$('tkCada').addEventListener('change', async () => {
  if ($('tkCada').value === 'custom') {
    const toMin = (x) => { const t = String(x).toLowerCase().replace(',', '.').trim(); const n = parseFloat(t); if (!(n > 0)) return NaN; return Math.round(/h/.test(t) ? n * 60 : n); };
    const r = await dialog({ title: 'Repetir cada…', text: 'Escribe cada cuánto se repite durante el día: en minutos (20, 45, 90) o en horas («2 h», «1,5 h»). De 1 minuto a 12 horas.', ok: 'Listo', fields: [{ id: 'm', label: 'Cada', placeholder: 'Ej. 45, 2 h' }],
      submit: async (v) => { const n = toMin(v.m); if (!(n >= 1 && n <= 720)) return 'Escribe un intervalo entre 1 minuto y 12 horas.'; } });
    setCadaSelect(r ? toMin(r.m) : 0);
  }
  if (cadaValue() && !$('tkFecha').value) $('tkFecha').value = today();
  if (cadaValue() && !$('tkHora').value) $('tkHora').value = $('tkDesde').value || '08:00';
  syncRepUI();
});
for (const id of ['tkDesde', 'tkHasta']) $(id).addEventListener('change', syncRepUI);
$('taskForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('tkErr').textContent = '';
  const cada = cadaValue(); const body = { titulo: $('tkTitulo').value.trim(), fecha: $('tkFecha').value, hora: $('tkFecha').value ? $('tkHora').value : '', repetir: $('tkRep').value, cadaDias: $('tkRep').value === 'dias' ? Math.max(1, Number($('tkCadaDias').value) || 2) : 0, dias: $('tkRep').value === 'semanal' ? formDias() : [], cada, desde: cada ? $('tkDesde').value || '08:00' : '', hasta: cada ? $('tkHasta').value || '22:00' : '', lista: $('tkLista').value, prioridad: pri, insistir: Number($('tkIns').value), notas: $('tkNotas').value.trim(), subtareas: subs.filter((s) => s.texto.trim()) };
  $('tkOk').disabled = true;
  try {
    const t = editing ? await api('PUT', '/tareas/' + editing.id, body) : await api('POST', '/tareas', body);
    upsert(t); if (!editing) { $('qText').value = ''; renderQuickChips(); }
    closeTask(); render(); toast(editing ? 'Guardada' : 'Agregada: ' + t.titulo);
  } catch (er) { $('tkErr').textContent = er.message; }
  $('tkOk').disabled = false;
});
$('tkDel').onclick = async () => {
  const t = editing; if (!t) return;
  closeTask();
  try {
    await api('DELETE', '/tareas/' + t.id); S.tasks = S.tasks.filter((x) => x.id !== t.id); render();
    toast('Borrada: ' + t.titulo, async () => { const r = await api('POST', '/tareas/' + t.id + '/restaurar').catch(() => null); if (r) { upsert(r); render(); } });
  } catch (er) { toast(er.message); }
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if ($('taskDlg').classList.contains('show')) closeTask(); else if ($('ansDlg').classList.contains('show')) $('ansX').click(); closeSnooze(); } });
$('clearDone').onclick = async () => {
  const n = S.tasks.filter((t) => t.hecha).length;
  if (!(await dialog({ title: 'Borrar las hechas', text: 'Se borrarán ' + n + ' tarea' + (n === 1 ? '' : 's') + ' hecha' + (n === 1 ? '' : 's') + '.', ok: 'Borrar', danger: true }))) return;
  try { await api('DELETE', '/hechas'); await loadTasks(); toast('Listo'); } catch (er) { toast(er.message); }
};

/* ================= pestañas ================= */
const TABS = ['hoy', 'prox', 'listas', 'ajustes', 'admin'];
function go(v) {
  S.tab = v;
  for (const b of document.querySelectorAll('.dock button')) b.classList.toggle('on', b.dataset.v === v);
  for (const n of TABS) $('v-' + n).hidden = n !== v;
  $('quick').hidden = !['hoy', 'prox', 'listas'].includes(v);
  try { if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v); } catch {}
  if (v === 'ajustes') loadSecurity();
  if (v === 'admin') loadAdmin();
  render(); window.scrollTo({ top: 0 });
}
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (S.me && h !== S.tab && TABS.includes(h) && (h !== 'admin' || S.me.admin)) go(h); });
$('dockBar').onclick = (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.v); };
$('searchBtn').onclick = () => { go('listas'); $('searchRow').hidden = false; S.lista = 'todas'; renderListas(); $('fQ').focus(); };
$('fQ').addEventListener('input', () => { S.q = $('fQ').value; renderListas(); });

/* ================= insistir: cualquier intervalo ================= */
const insistLabel = (m) => (m < 1 ? 'Cada ' + Math.round(m * 60) + ' s' : m === 1 ? 'Cada minuto' : m >= 60 && m % 60 === 0 ? 'Cada ' + (m / 60 === 1 ? 'hora' : m / 60 + ' horas') : m > 60 ? 'Cada ' + Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : 'Cada ' + m + ' min');
function setInsistSelect(sel, v) {
  v = String(v);
  if (![...sel.options].some((o) => o.value === v)) { const o = el('option', 'cust', insistLabel(Number(v))); o.value = v; sel.insertBefore(o, sel.querySelector('option[value=custom]')); }
  sel.value = v; sel.dataset.prev = v;
}
async function askInsist(sel) {
  const toMin = (x) => { const t = String(x).toLowerCase().replace(',', '.').trim(); const n = parseFloat(t); if (!(n > 0)) return NaN; return /s/.test(t) && !/min/.test(t) ? Math.round(n / 30) / 2 : /h/.test(t) ? n * 60 : Math.round(n * 2) / 2; };
  const r = await dialog({ title: 'Insistir cada…', text: 'Escribe cada cuánto quieres que vuelva a avisarte: en minutos (3, 7, 45, 90), en segundos («30 s») o en horas («2 h»). Mínimo 30 segundos, máximo 24 horas.', ok: 'Listo', fields: [{ id: 'm', label: 'Cada', placeholder: 'Ej. 3, 30 s, 2 h' }],
    submit: async (v) => { const n = toMin(v.m); if (!(n >= 0.5 && n <= 1440)) return 'Escribe un intervalo entre 30 segundos y 24 horas.'; } });
  if (!r) { sel.value = sel.dataset.prev || sel.options[0].value; return null; }
  const n = toMin(r.m); setInsistSelect(sel, n); return n;
}
$('tkIns').addEventListener('change', () => { if ($('tkIns').value === 'custom') askInsist($('tkIns')); else $('tkIns').dataset.prev = $('tkIns').value; });

/* ================= ajustes ================= */
async function saveAj(patch) { try { S.aj = await api('PUT', '/ajustes', patch); $('setHint').textContent = 'Guardado.'; } catch (e) { $('setHint').textContent = e.message; } render(); fillSettings(); }
const horaOpt = (h) => (h === 0 ? '12:00 a. m.' : h === 12 ? '12:00 m.' : (h % 12) + ':00 ' + (h < 12 ? 'a. m.' : 'p. m.'));
(function buildHours() {
  for (const id of ['resumen', 'silA', 'silB']) {
    const s = $(id);
    if (id === 'resumen') { const o = el('option', null, 'Apagado'); o.value = '-1'; s.append(o); }
    for (let h = 0; h < 24; h++) { const o = el('option', null, horaOpt(h)); o.value = String(h); s.append(o); }
  }
})();
function fillSettings() {
  $('lockMin').value = String(S.aj.bloqueo || 5);
  setInsistSelect($('insist'), S.aj.insistir ?? 1);
  $('resumen').value = String(S.aj.resumen ?? 7);
  $('silA').value = String(S.aj.silencio?.[0] ?? 22); $('silB').value = String(S.aj.silencio?.[1] ?? 6);
  drawListsEditor();
}
$('lockMin').onchange = (e) => saveAj({ bloqueo: Number(e.target.value) });
$('insist').onchange = async (e) => { let v = e.target.value; if (v === 'custom') { v = await askInsist(e.target); if (v == null) return; } saveAj({ insistir: Number(v) }); };
$('resumen').onchange = (e) => saveAj({ resumen: Number(e.target.value) });
$('silA').onchange = $('silB').onchange = () => saveAj({ silencio: [Number($('silA').value), Number($('silB').value)] });
const COLORS = ['#0071E3', '#FF9F0A', '#AF52DE', '#34C759', '#FF375F', '#30B0C7', '#5E5CE6', '#A2845E', '#8E8E93'];
function drawListsEditor() {
  const ul = $('listsEd'); ul.textContent = '';
  S.aj.listas.forEach((l, i) => {
    const li = el('li', 'led');
    const c = el('button', 'lbadge'); c.type = 'button'; c.title = 'Cambiar ícono y color'; c.setAttribute('aria-label', 'Cambiar ícono y color de ' + l.nombre);
    c.append(ICONS.badge(lIcon(l), l.color)); c.onclick = () => openListEditor(i);
    const n = el('input', 'input sm'); n.value = l.nombre; n.maxLength = 40; n.setAttribute('aria-label', 'Nombre de la lista');
    n.onchange = () => { const v = n.value.trim(); if (v && v !== l.nombre) saveLists(S.aj.listas.map((x, j) => (j === i ? { ...x, nombre: v } : x))); else n.value = l.nombre; };
    const cnt = S.tasks.filter((t) => t.lista === l.id && !t.hecha).length;
    const d = el('button', 'ib'); d.type = 'button'; d.innerHTML = ICON.trash; d.setAttribute('aria-label', 'Borrar lista ' + l.nombre); d.disabled = S.aj.listas.length < 2;
    d.onclick = async () => {
      if (cnt && !(await dialog({ title: 'Borrar la lista ' + l.nombre, text: 'Sus ' + cnt + ' tareas pendientes pasarán a ' + (S.aj.listas[i === 0 ? 1 : 0].nombre) + '.', ok: 'Borrar lista', danger: true }))) return;
      const dest = S.aj.listas[i === 0 ? 1 : 0].id;
      for (const t of S.tasks.filter((x) => x.lista === l.id)) { const r = await api('PUT', '/tareas/' + t.id, { lista: dest }).catch(() => null); if (r) upsert(r); }
      saveLists(S.aj.listas.filter((_, j) => j !== i));
    };
    li.append(c, n, el('small', null, cnt ? cnt + ' pendiente' + (cnt === 1 ? '' : 's') : ''), d); ul.append(li);
  });
}
/* Editor de lista: nombre, color e ícono (como los proyectos de Claude). */
const LIST_ICONS = ['personal', 'casa', 'trabajo', 'mercado', 'estudio', 'libro', 'dinero', 'salud', 'gym', 'familia', 'viaje', 'carro', 'ideas', 'musica', 'codigo', 'regalo', 'mascota', 'planta', 'calendario', 'estrella', 'corazon', 'comida', 'ropa', 'bandera'];
let lpIdx = -1, lpColor = COLORS[0], lpIcon = 'personal';
function drawPicker() {
  $('lpPrev').textContent = ''; $('lpPrev').append(ICONS.badge(lpIcon, lpColor, 'lg'));
  const cs = $('lpColors'); cs.textContent = '';
  for (const c of COLORS) { const b = el('button', 'sw' + (c === lpColor ? ' on' : '')); b.type = 'button'; b.style.background = c; b.setAttribute('aria-label', 'Color'); b.onclick = () => { lpColor = c; drawPicker(); }; cs.append(b); }
  const is = $('lpIcons'); is.textContent = '';
  for (const k of LIST_ICONS) { const b = el('button', 'ic' + (k === lpIcon ? ' on' : '')); b.type = 'button'; b.innerHTML = ICONS.svg(k); b.setAttribute('aria-label', k); b.style.setProperty('--bc', lpColor); b.onclick = () => { lpIcon = k; drawPicker(); }; is.append(b); }
}
function openListEditor(i) {
  lpIdx = i; const l = i >= 0 ? S.aj.listas[i] : null;
  $('lpT').textContent = l ? 'Editar lista' : 'Nueva lista';
  $('lpName').value = l?.nombre || '';
  lpColor = l?.color || COLORS[S.aj.listas.length % COLORS.length];
  lpIcon = l ? lIcon(l) : 'bandera';
  $('lpErr').textContent = ''; drawPicker();
  $('lpDlg').classList.add('show'); setTimeout(() => $('lpName').focus(), 60);
}
$('lpName').addEventListener('input', () => { if (lpIdx < 0) { const k = ICONS.iconFor('', $('lpName').value); if (k !== 'bandera') { lpIcon = k; drawPicker(); } } });
$('lpNo').onclick = () => $('lpDlg').classList.remove('show');
$('lpForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('lpName').value.trim(); if (!name) { $('lpErr').textContent = 'Escribe un nombre.'; return; }
  const ls = S.aj.listas.map((x) => ({ ...x }));
  if (lpIdx >= 0) Object.assign(ls[lpIdx], { nombre: name, color: lpColor, icono: lpIcon });
  else ls.push({ id: '', nombre: name, color: lpColor, icono: lpIcon });
  await saveLists(ls); $('lpDlg').classList.remove('show');
});
function saveLists(ls) { return saveAj({ listas: ls }); }
$('addList').onclick = () => openListEditor(-1);

$('learnSw').onchange = (e) => { try { localStorage.setItem('mp_learn', e.target.checked ? '1' : '0'); } catch {} renderLearnInfo(); render(); };
$('learnReset').onclick = async () => {
  if (!(await dialog({ title: 'Borrar lo aprendido', text: 'Se borra tu historial y la app empieza a aprender de cero. Tus tareas no se tocan.', ok: 'Borrar', danger: true }))) return;
  try { await api('DELETE', '/historial'); S.hist = []; LEARN.load([]); renderLearnInfo(); render(); toast('Listo, empieza de cero'); } catch (e) { toast(e.message); }
};

/* ================= voz: qué tengo hoy ================= */
// ¿Pregunta por sus tareas? «qué tengo mañana», «tareas del viernes», «qué hay esta semana», «qué tengo atrasado».
function isQuery(text) {
  const p = MPParse.plain(text).replace(/[¿?¡!.,]/g, ' ').trim();
  if (/^(?:y\s+)?(?:tengo|hay|me queda|me quedan|quedan?)\s+(?:algo|alguna|algun|pendientes?|cosas?|tareas?|nada)\b/.test(p) || /^(?:cuantas?|cuantos)\b/.test(p)) return true;
  return /^(?:y\s+)?(?:que|cuales|cuantas|cuantos|dime|muestrame|leeme|lee|ver|mis)\b/.test(p) && /\b(tengo|hay|toca|tareas?|pendientes?|cosas|recordatorios?|agenda|atrasad[oa]s?|programado)\b/.test(p)
    || /^(?:tareas|pendientes|agenda)\s+(?:de|del|para)\b/.test(p) || /^resumen\b/.test(p);
}
const sayTask = (t, withDay) => (withDay && t.fecha ? dayLabel(t.fecha).toLowerCase() + ', ' : '') + (t.hora ? 'a las ' + hora12(t.hora) + ', ' : '') + t.titulo;
function listText(items, withDay) {
  const max = 8, parts = items.slice(0, max).map((t) => sayTask(t, withDay));
  return parts.join('; ') + (items.length > max ? '; y ' + (items.length - max) + ' más' : '') + '.';
}
// Devuelve { titulo, texto, items } para la pregunta (o para hoy si no dice día).
function answerQuery(text) {
  const p = MPParse.plain(text), t0 = today(), pend = S.tasks.filter((t) => !t.hecha);
  if (/atrasad|vencid|pendiente de antes|se me paso/.test(p)) {
    const items = pend.filter((t) => t.fecha && t.fecha < t0).sort(byDue);
    return { titulo: 'Atrasadas', items, withDay: true, texto: items.length ? 'Tienes ' + items.length + (items.length === 1 ? ' atrasada: ' : ' atrasadas: ') + listText(items, true) : 'No tienes nada atrasado. ¡Bien!' };
  }
  // Rangos: próxima semana, fin de semana, este mes, próximo mes, en N días.
  const range = (() => {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0); const dow = d0.getDay();
    if (/(proxima semana|semana que viene|siguiente semana|otra semana)/.test(p)) { const mon = addDays(d0, ((8 - dow) % 7) || 7); return [mon, addDays(mon, 6), 'La próxima semana', 'la próxima semana']; }
    if (/(fin de semana|finde)/.test(p)) { const sat = dow === 6 ? d0 : dow === 0 ? addDays(d0, -1) : addDays(d0, 6 - dow); return [dow === 0 ? d0 : sat, addDays(sat, 1), 'Fin de semana', 'el fin de semana']; }
    if (/(proximo mes|mes que viene|siguiente mes)/.test(p)) { const a = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); return [a, new Date(a.getFullYear(), a.getMonth() + 1, 0), 'El próximo mes', 'el próximo mes']; }
    if (/(este mes|lo que queda del mes|resto del mes)/.test(p)) return [d0, new Date(d0.getFullYear(), d0.getMonth() + 1, 0), 'Este mes', 'lo que queda del mes'];
    if (/(proximo ano|ano que viene|siguiente ano)/.test(p)) { const y = d0.getFullYear() + 1; return [new Date(y, 0, 1), new Date(y, 11, 31), 'El próximo año', 'el próximo año']; }
    if (/(este ano|lo que queda del ano|resto del ano)/.test(p)) return [d0, new Date(d0.getFullYear(), 11, 31), 'Este año', 'lo que queda del año'];
    const MESN = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const mm = new RegExp('\\b(' + MESN.join('|') + ')\\b(?!\\s*(?:de|del)?\\s*\\d{1,2}\\b)').exec(p);
    if (mm && !/\b\d{1,2} de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)/.test(p)) {
      const mo = MESN.indexOf(mm[1]); const y = d0.getFullYear() + (mo < d0.getMonth() ? 1 : 0);
      const a = mo === d0.getMonth() && y === d0.getFullYear() ? d0 : new Date(y, mo, 1);
      return [a, new Date(y, mo + 1, 0), 'En ' + mm[1], 'el mes de ' + mm[1]];
    }
    const m = /proximos? (\d{1,2}|dos|tres|cuatro|cinco|seis|siete|diez|quince) dias/.exec(p) || /en (\d{1,2}|dos|tres|cuatro|cinco|seis|siete|diez|quince) dias/.exec(p);
    if (m) { const n = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, diez: 10, quince: 15 }[m[1]] || Number(m[1]); return [d0, addDays(d0, n), 'Próximos ' + n + ' días', 'los próximos ' + n + ' días']; }
    return null;
  })();
  if (range) {
    const [a, b, titulo, lbl] = range, A = ymd(a), B = ymd(b);
    const items = pend.filter((t) => t.fecha && t.fecha >= A && t.fecha <= B).sort(byDue);
    return { titulo, items, withDay: true, lbl, texto: items.length ? 'Para ' + lbl + ' tienes ' + items.length + ': ' + listText(items, true) : 'Para ' + lbl + ' no tienes nada programado.' };
  }
  if (/esta semana|los proximos dias|proximos 7|de la semana/.test(p)) {
    const end = ymd(addDays(new Date(), 6)), items = pend.filter((t) => t.fecha && t.fecha >= t0 && t.fecha <= end).sort(byDue);
    return { titulo: 'Próximos 7 días', items, withDay: true, texto: items.length ? 'Esta semana tienes ' + items.length + ': ' + listText(items, true) : 'No tienes nada programado esta semana.' };
  }
  if (/sin fecha|algun dia|cuando pueda/.test(p)) {
    const items = pend.filter((t) => !t.fecha);
    return { titulo: 'Sin fecha', items, texto: items.length ? 'Sin fecha tienes ' + items.length + ': ' + listText(items) : 'No tienes tareas sin fecha.' };
  }
  const lst = S.aj.listas.find((l) => new RegExp('\\b' + MPParse.plain(l.nombre) + '\\b').test(p) && /lista|de |del |en |para /.test(p));
  const parsed = MPParse.parse(text, new Date(), S.aj.listas);
  if (lst && !parsed.fecha) {
    const items = pend.filter((t) => t.lista === lst.id).sort(byDue);
    return { titulo: 'Lista ' + lst.nombre, items, withDay: true, texto: items.length ? 'En ' + lst.nombre + ' tienes ' + items.length + ': ' + listText(items, true) : 'La lista ' + lst.nombre + ' está vacía.' };
  }
  const day = parsed.fecha || t0;
  const own = pend.filter((t) => t.fecha === day).sort(byDue);
  const late = day === t0 ? pend.filter((t) => t.fecha && t.fecha < t0).sort(byDue) : [];
  const lbl = day === t0 ? 'hoy' : day === ymd(addDays(new Date(), 1)) ? 'mañana' : day === ymd(addDays(new Date(), -1)) ? 'ayer' : 'el ' + DOW[parseYmd(day).getDay()] + ' ' + parseYmd(day).getDate() + ' de ' + MES[parseYmd(day).getMonth()];
  const titulo = lbl.charAt(0).toUpperCase() + lbl.slice(1);
  if (!own.length && !late.length) return { titulo, items: [], texto: 'Para ' + lbl + ' no tienes nada pendiente.' };
  let texto = own.length ? 'Para ' + lbl + ' tienes ' + own.length + (own.length === 1 ? ' cosa: ' : ' cosas: ') + listText(own) : 'Para hoy no tienes nada nuevo.';
  if (late.length) texto += ' Y ' + late.length + (late.length === 1 ? ' atrasada.' : ' atrasadas.');
  return { titulo, items: own.concat(late), texto, withDay: !!late.length };
}
function summaryText() { return answerQuery('qué tengo hoy').texto; }
function showAnswer(ans) {
  $('ansT').textContent = ans.titulo; $('ansP').textContent = ans.texto;
  const ul = $('ansList'); fillList(ul, ans.items.slice(0, 50));
  $('ansDlg').classList.add('show');
}
$('ansX').onclick = () => { $('ansDlg').classList.remove('show'); try { speechSynthesis.cancel(); } catch {} };
$('ansDlg').addEventListener('click', (e) => { if (e.target === $('ansDlg')) $('ansX').click(); });
// Hora dicha como la diría una persona: «a las 8 y media de la noche», «al mediodía».
function horaHablada(hhmm) {
  if (!hhmm) return '';
  let [H, M] = hhmm.split(':').map(Number);
  if (H === 12 && M === 0) return 'al mediodía';
  if (H === 0 && M === 0) return 'a la medianoche';
  const parte = H < 5 ? 'de la madrugada' : H < 12 ? 'de la mañana' : H < 19 ? 'de la tarde' : 'de la noche';
  const h12 = H % 12 || 12;
  const min = M === 0 ? '' : M === 15 ? ' y cuarto' : M === 30 ? ' y media' : ' y ' + M;
  return (h12 === 1 ? 'a la una' : 'a las ' + h12) + min + ' ' + parte;
}
const lower1 = (s) => s.charAt(0).toLowerCase() + s.slice(1);
// Texto para leer en voz alta, en frases cortas y naturales.
function spokenAnswer(ans) {
  const it = ans.items || [];
  if (!it.length) return [ans.texto.replace(/¡Bien!/, 'Bien hecho.')];
  const t0 = today();
  const isToday = ans.titulo === 'Hoy';
  const late = isToday ? it.filter((t) => t.fecha && t.fecha < t0) : [];
  const own = isToday ? it.filter((t) => !(t.fecha && t.fecha < t0)) : it;
  const multiDay = !!ans.lbl || ans.titulo === 'Atrasadas' || ans.titulo.startsWith('Lista');
  const dayWord = (f) => { const l = dayLabel(f); return /^\d/.test(l) ? 'el ' + l.replace(/^(\d+) (\w+)\.?(?: (\d{4}))?$/, (m, d, mo, y) => d + ' de ' + ({ ene: 'enero', feb: 'febrero', mar: 'marzo', abr: 'abril', may: 'mayo', jun: 'junio', jul: 'julio', ago: 'agosto', sep: 'septiembre', oct: 'octubre', nov: 'noviembre', dic: 'diciembre' }[mo] || mo) + (y ? ' de ' + y : '')) : l.toLowerCase(); };
  const phrase = (t, withDay) => {
    let s = '';
    if (withDay && t.fecha) s += dayWord(t.fecha) + ', ';
    if (t.hora) s += horaHablada(t.hora) + ', ';
    s += lower1(t.titulo) + (t.prioridad === 2 ? ', que es urgente' : '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const out = [];
  const where = ans.lbl ? 'Para ' + ans.lbl : ans.titulo.startsWith('Lista') ? 'En ' + ans.titulo.replace(/^Lista /, '') : ans.titulo === 'Atrasadas' ? '' : 'Para ' + lower1(ans.titulo);
  if (ans.titulo === 'Atrasadas') out.push('Tienes ' + (own.length === 1 ? 'una tarea atrasada.' : own.length + ' tareas atrasadas.'));
  else if (own.length) out.push(where + (own.length === 1 ? ' tienes una cosa.' : ' tienes ' + own.length + ' cosas.'));
  else if (isToday) out.push('Para hoy no tienes nada nuevo.');
  let lastDay = '';
  own.slice(0, 8).forEach((t, i) => {
    const showDay = multiDay && t.fecha && t.fecha !== lastDay; if (showDay) lastDay = t.fecha;
    const p = phrase(t, showDay);
    out.push(i > 0 && i === Math.min(own.length, 8) - 1 ? 'Y por último, ' + lower1(p) + '.' : p + '.');
  });
  if (own.length > 8) out.push('Y ' + (own.length - 8) + ' más que ves en la pantalla.');
  if (late.length) out.push('Además, tienes ' + (late.length === 1 ? 'una atrasada: ' : late.length + ' atrasadas. La primera: ') + lower1(late[0].titulo) + ', de ' + dayWord(late[0].fecha) + '.');
  return out;
}
let voicePick = null;
function pickVoice() {
  try {
    const vs = speechSynthesis.getVoices().filter((v) => /^es/i.test(v.lang));
    const rank = (v) => (/natural|neural|online|google|paulina|monica|sabina|dalia|salome|camila|elvira/i.test(v.name) ? 0 : 10) + (/es-(CO|419|MX|US)/i.test(v.lang) ? 0 : /es-ES/i.test(v.lang) ? 2 : 1);
    voicePick = vs.sort((a, b) => rank(a) - rank(b))[0] || null;
  } catch {}
}
try { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; } catch {}
function speak(text, quiet) {
  if (!quiet) toast(Array.isArray(text) ? text.join(' ') : text);
  try {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    if (!voicePick) pickVoice();
    const parts = Array.isArray(text) ? text : String(text).split(/(?<=[.!?])\s+/);
    for (const part of parts) {
      const u = new SpeechSynthesisUtterance(part.replace(/;/g, ','));
      u.lang = voicePick?.lang || 'es-CO'; if (voicePick) u.voice = voicePick; u.rate = 1; u.pitch = 1;
      speechSynthesis.speak(u);
    }
  } catch {}
}
$('sayBtn').onclick = () => { const a = answerQuery('qué tengo hoy'); showAnswer(a); speak(spokenAnswer(a), true); };
async function handleSpeech(text) {
  text = text.trim(); if (!text) return;
  if (isQuery(text)) { const a = answerQuery(text); showAnswer(a); speak(spokenAnswer(a), true); $('hint').textContent = 'Preguntaste: «' + text + '».'; return; }
  try { const t = await addFromText(text, 'voz'); if (t) $('hint').textContent = 'Entendí: «' + text + '».'; } catch (e) { $('hint').textContent = e.message; }
}
let pushOn = false;

/* ================= cuenta ================= */
let ACCTS = [];
async function logout(all) {
  closeUser();
  const others = ACCTS.filter((c) => !c.activa);
  const text = all ? 'Se cerrarán todas las cuentas abiertas en este dispositivo.'
    : others.length ? 'Se cierra @' + S.me.usuario + ' y pasas a @' + others[0].usuario + '.'
    : 'Tendrás que volver a entrar con tu usuario y contraseña en este dispositivo.';
  if (!(await dialog({ title: all ? 'Cerrar todas las cuentas' : 'Cerrar sesión', text, ok: all ? 'Cerrar todas' : 'Cerrar sesión', danger: true }))) return;
  let r = await api('POST', '/auth/logout' + (all ? '?todas=1' : '')).catch(() => ({}));
  try { sessionStorage.clear(); } catch {}
  if (remote()) {
    const t = TOK.read();
    if (all) { await Promise.all(t.o.map((x) => apiFetch('POST', '/auth/logout', undefined, x).catch(() => {}))); TOK.write({ a: '', o: [] }); r = {}; }
    else { const nx = others[0]; const i = nx ? nx._i : -1; t.a = i >= 0 ? t.o[i] : ''; if (i >= 0) t.o.splice(i, 1); TOK.write(t); r = { siguiente: nx ? nx.usuario : '' }; }
  }
  if (r && r.siguiente) { try { sessionStorage.setItem('mp_toast', 'Ahora estás en @' + r.siguiente); } catch {} location.reload(); return; }
  showLogin('Cerraste sesión.');
}
async function switchTo(usuario) {
  closeUser();
  try {
    if (remote()) {
      const t = TOK.read(), c = ACCTS.find((x) => !x.activa && x.usuario === usuario);
      if (!c) throw new ApiError('Esa cuenta ya no está abierta en este dispositivo.', 404);
      const tk = t.o[c._i]; t.o.splice(c._i, 1); t.o.unshift(t.a); t.a = tk; TOK.write(t);
    } else await api('POST', '/cuentas/cambiar', { usuario });
    try { sessionStorage.setItem('mp_toast', 'Ahora estás en @' + usuario); } catch {}
    location.reload();
  } catch (e) { toast(e.message); loadAccounts(); }
}
function initials(n) { return String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '·'; }
async function loadAccounts() {
  if (remote()) {
    const t = TOK.read(), list = [{ usuario: S.me?.usuario, nombre: S.me?.nombre, activa: true }], keep = [];
    for (const tk of t.o) {
      try {
        const r = await apiFetch('GET', '/me', undefined, tk);
        if (!r.ok) continue;
        const u = (await r.json()).usuario;
        if (u.usuario === S.me?.usuario || list.some((x) => x.usuario === u.usuario)) continue;
        keep.push(tk); list.push({ usuario: u.usuario, nombre: u.nombre, activa: false, _i: keep.length - 1 });
      } catch {}
    }
    t.o = keep; TOK.write(t); ACCTS = list;
  } else {
    try { ACCTS = (await api('GET', '/cuentas')).cuentas || []; } catch { ACCTS = []; }
  }
  const box = $('upAccts'); box.textContent = '';
  const others = ACCTS.filter((c) => !c.activa);
  if (others.length) {
    box.append(el('h4', null, 'Cambiar a'));
    for (const c of others) {
      const b = el('button', 'item acct'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      const av = el('span', 'mini', initials(c.nombre || c.usuario));
      const tx = el('span', 'tx'); tx.append(el('b', null, c.nombre || c.usuario), el('span', null, '@' + c.usuario));
      b.append(av, tx); b.onclick = () => switchTo(c.usuario);
      box.append(b);
    }
  }
  $('upOutAll').hidden = !others.length;
  $('upOutTxt').textContent = others.length ? 'Cerrar sesión de @' + (S.me?.usuario || '') : 'Cerrar sesión';
  $('userBtn').classList.toggle('multi', others.length > 0);
}
$('logoutBtn').onclick = () => logout(false);

/* menú de cuenta */
function closeUser() { $('userPop').classList.remove('show'); $('userBtn').setAttribute('aria-expanded', 'false'); }
function openUser() {
  const r = $('userBtn').getBoundingClientRect(), pop = $('userPop'), w = pop.offsetWidth || 260;
  pop.style.top = (r.bottom + 8) + 'px';
  pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  $('upLock').hidden = !S.me?.tienePin;
  loadAccounts();
  pop.classList.add('show'); $('userBtn').setAttribute('aria-expanded', 'true');
  setTimeout(() => pop.querySelector('.item')?.focus(), 30);
}
$('userBtn').onclick = () => ($('userPop').classList.contains('show') ? closeUser() : openUser());
document.addEventListener('pointerdown', (e) => { if ($('userPop').classList.contains('show') && !e.target.closest('#userPop') && !e.target.closest('#userBtn')) closeUser(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('userPop').classList.contains('show')) { closeUser(); $('userBtn').focus(); } });
addEventListener('resize', closeUser);
$('userPop').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-u]'); if (!b) return;
  const u = b.dataset.u;
  if (u === 'salir') return logout(false);
  if (u === 'salirtodas') return logout(true);
  if (u === 'agregar') return showAddAccount();
  closeUser();
  if (u === 'ajustes') go('ajustes');
  else if (u === 'clave') $('pwBtn').click();
  else if (u === 'bloquear') { if (S.me?.tienePin) showLock('unlock'); }
  else if (u === 'otras') {
    if (!(await dialog({ title: 'Cerrar las demás sesiones', text: 'Se cerrará tu cuenta en todos los otros celulares y computadores. Este dispositivo sigue abierto.', ok: 'Cerrar las demás', danger: true }))) return;
    await api('DELETE', '/sesiones').then(() => toast('Se cerraron las demás sesiones')).catch((er) => toast(er.message));
    if (S.view && document.querySelector('#v-ajustes:not([hidden])')) loadSecurity();
  }
});
$('pwBtn').onclick = () => dialog({
  title: 'Cambiar contraseña', text: 'Usa al menos 10 caracteres con letras y números. Tus otras sesiones se cerrarán.', ok: 'Cambiar',
  fields: [{ id: 'a', label: 'Contraseña actual', type: 'password', autocomplete: 'current-password' }, { id: 'n', label: 'Nueva contraseña', type: 'password', autocomplete: 'new-password' }, { id: 'n2', label: 'Repítela', type: 'password', autocomplete: 'new-password' }],
  submit: async (v) => { if (v.n !== v.n2) return 'Las contraseñas nuevas no coinciden.'; await api('POST', '/me/clave', { actual: v.a, nueva: v.n }); toast('Contraseña cambiada'); },
});


/* ================= seguridad ================= */
const EV = {
  login_ok: ['Inicio de sesión', 'ev-ok'], login_fail: ['Contraseña incorrecta', 'ev-bad'], logout: ['Cierre de sesión', 'ev-info'], cambio_cuenta: ['Cambio de cuenta', 'ev-info'], accion_aviso: ['Acción desde una notificación', 'ev-info'],
  pin_ok: ['Desbloqueo con PIN', 'ev-ok'], pin_fallido: ['PIN incorrecto', 'ev-bad'], pin_activado: ['PIN activado', 'ev-info'], pin_cambiado: ['PIN cambiado', 'ev-info'], pin_quitado: ['PIN quitado', 'ev-warn'],
  sesion_cerrada_por_pin: ['Sesión cerrada por intentos de PIN', 'ev-bad'], clave_cambiada: ['Contraseña cambiada', 'ev-info'], clave_restablecida_por_admin: ['Contraseña restablecida por el administrador', 'ev-warn'], clave_restablecida_por_consola: ['Contraseña restablecida desde el servidor', 'ev-warn'],
  sesion_revocada: ['Sesión cerrada a distancia', 'ev-warn'], sesiones_cerradas: ['Se cerraron las demás sesiones', 'ev-warn'],
  admin_crea_usuario: ['Cuenta creada', 'ev-info'], admin_restablece_clave: ['Contraseña restablecida', 'ev-warn'], admin_activa: ['Cuenta activada', 'ev-info'], admin_desactiva: ['Cuenta desactivada', 'ev-warn'], admin_borra_usuario: ['Cuenta borrada', 'ev-bad'], consola_crea_usuario: ['Cuenta creada desde el servidor', 'ev-info'],
};
function evRow(e, withUser) {
  const [t, c] = EV[e.tipo] || [e.tipo, 'ev-info'];
  const li = el('li'), i = el('i', c);
  const label = el('b', null, t + (e.detalle ? ' · ' + e.detalle : '') + (withUser && e.usuario ? ' — @' + e.usuario : ''));
  li.append(i, label, el('span', null, [e.dispositivo, e.ip, when(e.t)].filter(Boolean).join(' · ')));
  return li;
}
async function loadSecurity() {
  try { S.seg = await api('GET', '/seguridad'); } catch { return; }
  renderSessions();
}
function renderSessions() {
  const ul = $('sessList'); ul.textContent = '';
  for (const s of S.seg?.sesiones || []) {
    const li = el('li'), d = el('div'); d.append(el('b', null, (s.dispositivo || 'Equipo') + (s.actual ? ' (este)' : '')), el('small', null, 'Última actividad: ' + when(s.visto) + (s.ip ? ' · ' + s.ip : '')));
    li.append(d);
    if (!s.actual) { const b = el('button', 'btn small', 'Cerrar'); b.type = 'button'; b.onclick = async () => { await api('DELETE', '/sesiones/' + s.id).catch((e) => toast(e.message)); loadSecurity(); }; li.append(b); }
    ul.append(li);
  }
  $('killAll').hidden = (S.seg?.sesiones || []).length < 2;
}
$('killAll').onclick = async () => { await api('DELETE', '/sesiones').catch((e) => toast(e.message)); toast('Se cerraron las demás sesiones'); loadSecurity(); };

/* ================= PIN y bloqueo ================= */
let entry = '', padMode = 'unlock', firstPin = '', busy = false;
const PINLEN = 4;
(function buildPad() { const p = $('pad'); for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 't', '0', 'x']) { const b = el('button', k === 't' || k === 'x' ? 't' : '', k === 't' ? 'Salir' : k === 'x' ? 'Borrar' : k); b.type = 'button'; b.dataset.k = k; if (k === 't') b.id = 'padAlt'; p.append(b); } })();
function dots() { const d = $('dots'); d.textContent = ''; for (let i = 0; i < PINLEN; i++) d.append(el('i', i < entry.length ? 'f' : '')); }
function showLock(mode) {
  padMode = mode; entry = ''; firstPin = ''; $('lmsg').textContent = ''; dots();
  $('lockT').textContent = mode === 'unlock' ? 'Ingresa tu PIN' : 'Crea un PIN de 4 dígitos';
  $('lockSub').textContent = mode === 'unlock' ? 'Hola, ' + (S.me?.nombre || S.me?.usuario || '') : 'Te lo pediremos al abrir la app en cualquier equipo.';
  $('padAlt').textContent = mode === 'unlock' ? 'Salir' : 'Cancelar';
  $('lock').classList.add('show');
  if (mode === 'unlock') { S.locked = true; closeSnooze(); }
}
function closeLock() { $('lock').classList.remove('show'); if (S.locked) { S.locked = false; render(); } touch(); }
function shake(msg) { $('lmsg').textContent = msg; const d = $('dots'); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); entry = ''; setTimeout(dots, 320); }
async function padKey(k) {
  if (busy) return;
  if (k === 'x') { entry = entry.slice(0, -1); dots(); return; }
  if (k === 't') {
    if (padMode === 'unlock') { await api('POST', '/auth/logout').catch(() => {}); showLogin('Entra con tu contraseña.'); }
    else closeLock();
    return;
  }
  if (entry.length >= PINLEN) return;
  entry += k; dots(); if (entry.length < PINLEN) return;
  busy = true;
  try {
    if (padMode === 'unlock') {
      try { await api('POST', '/pin/verificar', { pin: entry }); closeLock(); loadTasks(); }
      catch (e) { if (e.status !== 401) shake(e.message); }
    } else if (padMode === 'new') { firstPin = entry; padMode = 'confirm'; entry = ''; $('lockT').textContent = 'Confirma tu PIN'; setTimeout(dots, 150); }
    else {
      if (entry !== firstPin) { padMode = 'new'; firstPin = ''; $('lockT').textContent = 'Crea un PIN de 4 dígitos'; shake('No coinciden. Vuelve a crearlo.'); return; }
      await api('PUT', '/pin', { pin: entry }); const had = S.me.tienePin; S.me.tienePin = true;
      closeLock(); renderPinState(); toast(had ? 'PIN cambiado' : 'PIN activado');
    }
  } catch (e) { shake(e.message); } finally { busy = false; }
}
$('pad').onclick = (e) => { const b = e.target.closest('button'); if (b) padKey(b.dataset.k); };
document.addEventListener('keydown', (e) => { if (!$('lock').classList.contains('show')) return; if (/^\d$/.test(e.key)) padKey(e.key); else if (e.key === 'Backspace') padKey('x'); });
function renderPinState() {
  const on = !!S.me?.tienePin;
  $('pinState').textContent = on ? 'Activo · se pide al abrir la app' : 'Sin PIN'; $('pinBtn').textContent = on ? 'Cambiar' : 'Activar';
  $('pinOffRow').hidden = !on; $('lockBtn').hidden = !on;
}
$('pinBtn').onclick = () => showLock('new');
$('pinOff').onclick = () => dialog({
  title: 'Quitar PIN', text: 'Escribe tu contraseña para confirmar.', ok: 'Quitar PIN', danger: true,
  fields: [{ id: 'c', label: 'Contraseña', type: 'password', autocomplete: 'current-password' }],
  submit: async (v) => { await api('DELETE', '/pin', { clave: v.c }); S.me.tienePin = false; renderPinState(); toast('PIN quitado'); },
});
$('lockBtn').onclick = () => { if (S.me?.tienePin) showLock('unlock'); };
let lastAct = Date.now(), hiddenAt = 0;
function touch() { lastAct = Date.now(); }
for (const ev of ['pointerdown', 'keydown', 'scroll']) addEventListener(ev, touch, { passive: true });
setInterval(() => { if (S.me?.tienePin && !S.locked && Date.now() - lastAct > (S.aj.bloqueo || 5) * 60000) showLock('unlock'); }, 15000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (S.me?.tienePin && !S.locked && hiddenAt && Date.now() - hiddenAt > 60000) showLock('unlock');
  else if (S.me && !S.locked && hiddenAt && Date.now() - hiddenAt > 30000) loadTasks();
});

/* ================= notificaciones push ================= */
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function b64ToU8(b64) { const p = '='.repeat((4 - (b64.length % 4)) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); }
async function currentSub() { const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }
function pushBanner(show, text) {
  const b = $('pushBanner'); if (!b) return;
  b.hidden = !show; if (text) $('pbText').textContent = text;
}
async function refreshPushUi() {
  const btn = $('pushBtn'), note = $('pushNote');
  if (!window.isSecureContext) { btn.disabled = true; note.textContent = 'Requiere que la app se abra por https.'; return; }
  if (!pushSupported()) { pushBanner(isIOS && !standalone(), 'En iPhone, para recibir avisos con la app cerrada: toca Compartir → «Agregar a inicio» y ábrela desde ahí.'); btn.disabled = true; note.textContent = isIOS && !standalone() ? 'En iPhone: primero agrégala a la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí.' : 'Este navegador no admite notificaciones.'; return; }
  const sub = await currentSub().catch(() => null);
  pushOn = !!sub;
  pushBanner(!sub && Notification.permission !== 'denied', 'Activa las notificaciones para que te avise a la hora, aunque la app esté cerrada.');
  if (Notification.permission === 'denied') { pushBanner(true, 'Las notificaciones están bloqueadas: toca el candado junto a la dirección → Permisos → Notificaciones → Permitir.'); btn.disabled = true; note.textContent = 'Bloqueadas en este navegador. Actívalas en los permisos del sitio.'; return; }
  btn.disabled = false; btn.textContent = sub ? 'Probar' : 'Activar';
  note.textContent = sub ? 'Activadas en este equipo.' : 'Para que te avise a la hora, aunque la app esté cerrada.';
}
$('pushBtn').onclick = async () => {
  try {
    let sub = await currentSub();
    if (sub) { const r = await api('POST', '/push/prueba'); toast(r.enviados ? 'Notificación de prueba enviada' : 'No se pudo enviar la prueba'); return; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { refreshPushUi(); return; }
    const reg = await navigator.serviceWorker.ready;
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(S.pushKey) });
    await api('POST', '/push/suscribir', sub.toJSON());
    toast('Notificaciones activadas');
  } catch (e) { toast(e.message || 'No se pudieron activar las notificaciones.'); }
  refreshPushUi();
};

$('pbBtn').onclick = () => $('pushBtn').click();
$('pbX').onclick = () => { $('pushBanner').hidden = true; };

/* ================= instalar la app ================= */
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('installRow').hidden = false; $('installBtn').hidden = false; $('installNote').textContent = 'Ábrela como una app, sin el navegador.'; });
addEventListener('appinstalled', () => { $('installRow').hidden = true; toast('App instalada'); });
if (isIOS && !standalone()) { $('installRow').hidden = false; $('installBtn').hidden = true; $('installNote').textContent = 'En Safari toca Compartir y luego «Agregar a pantalla de inicio».'; }
$('installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $('installRow').hidden = true; };

/* ================= dictado ================= */
// Limpia lo que devuelve el dictado: muletillas, signos y números dichos con palabras.
const NUMWORDS = { cero: 0, uno: 1, una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50 };
function cleanSpeech(t) {
  let s = String(t).replace(/[¡!]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:eh+|em+|este|bueno|ok|oye|okey|a ver|mira)[,\s]+/i, '');
  // Puntuación dicha en voz: «coma», «punto», «dos puntos».
  s = s.replace(/\s+punto y coma\s+/gi, '; ').replace(/\s+dos puntos\s*/gi, ': ').replace(/\s+coma\s+/gi, ', ').replace(/\s+punto(?: y aparte| y seguido)?(?:\s+|$)/gi, '. ');
  // «a las ocho y media», «a las tres de la tarde», «el veinticinco de diciembre», «en veinte minutos»
  const plainW = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // «cuarenta y cinco» → «45»
  s = s.replace(/\b(treinta|cuarenta|cincuenta)\s+y\s+(uno|una|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/gi, (m, a, b) => String(NUMWORDS[plainW(a)] + NUMWORDS[plainW(b)]));
  s = s.replace(/\b(a las?|las|el|en|dentro de|para las?|de)\s+(\d{1,2})\s+y\s+(\d{1,2})\b/gi, (m, pre, a, b) => pre + ' ' + a + ':' + b.padStart(2, '0'));
  s = s.replace(/\b(a las?|las|el|en|dentro de|para las?|de)\s+([a-záéíóúñ]+)(?:\s+y\s+([a-záéíóúñ]+))?\b/gi, (m, pre, w1, w2) => {
    const a = NUMWORDS[plainW(w1)]; if (a == null || (a === 1 && /^(en|de|el)$/i.test(pre))) return m;
    const b = w2 != null ? NUMWORDS[plainW(w2)] : null;
    if (w2 != null && b == null) return pre + ' ' + a + ' y ' + w2; // «a las ocho y media»
    return pre + ' ' + (b != null && a >= 20 && b < 10 ? a + b : a) + (b != null && !(a >= 20 && b < 10) ? ' y ' + b : '');
  });
  s = s.replace(/\b(a las?|para las?|tipo|sobre las?)\s+(\d{1,2})\s+y\s+(\d{1,2})\b/gi, (m, pre, a, b) => pre + ' ' + a + ':' + b.padStart(2, '0'));
  return s.replace(/\s+([,.])/g, '$1').trim();
}
const VOICE_EXAMPLE = 'Por ejemplo: «mañana a las 8 pagar el arriendo».';
function voiceScore(t) {
  if (isQuery(t)) return 4;
  const p = MPParse.parse(cleanSpeech(t), new Date(), S.aj.listas);
  return (p.fecha ? 2 : 0) + (p.hora ? 2 : 0) + (p.repetir ? 1 : 0) + (p.titulo.length > 2 ? 1 : 0);
}
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const VOZ_ERR = {
  'not-allowed': 'El micrófono está bloqueado para este sitio. Permítelo en el candado de la barra de direcciones.',
  'service-not-allowed': 'El navegador no permite el dictado en este sitio.',
  'no-speech': 'No te escuché. Toca el micrófono y habla de nuevo.',
  'audio-capture': 'No encontré un micrófono en este equipo.',
  network: 'El dictado necesita internet y no pudo conectarse. Intenta de nuevo.',
  aborted: 'Dictado cancelado.',
  'language-not-supported': 'Este navegador no reconoce español para dictado.',
};
if (!window.isSecureContext) {
  // Chrome y Safari solo permiten el micrófono en sitios https: en http el dictado se queda colgado.
  $('mic').hidden = true;
  $('voiceNote').textContent = 'El dictado por voz necesita que la app se abra por https (con un dominio). Por ahora puedes escribir normalmente; «Escuchar» sí funciona.';
} else if (SR) {
  // Dictado mejorado: escucha de forma continua hasta que haces una pausa, pide varias
  // interpretaciones al navegador y se queda con la que mejor se entiende (voiceScore).
  // Suena un pitido corto y vibra cuando ya puedes hablar, para no perder las primeras palabras.
  let rec = null, segs = [], interimText = '', listening = false, gotSomething = false, watchdog = null, hardStop = null, lang = 'es-CO';
  const beep = (f = 880, d = 0.12) => {
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      window.__mcAudio = window.__mcAudio || new C(); const a = window.__mcAudio; if (a.state === 'suspended') a.resume();
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
      o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
    } catch {}
  };
  const buzz = (p) => { try { navigator.vibrate?.(p); } catch {} };
  const best = (alts) => {
    let top = alts[0] || '', score = -Infinity;
    alts.forEach((t, i) => { const sc = voiceScore(t) - i * 0.5; if (sc > score) { score = sc; top = t; } });
    return top;
  };
  const currentText = () => (segs.map(best).join(' ') + ' ' + interimText).replace(/\s+/g, ' ').trim();
  const reset = () => {
    listening = false; clearTimeout(watchdog); clearTimeout(hardStop);
    $('mic').classList.remove('rec'); $('mic').setAttribute('aria-label', 'Dictar por voz');
  };
  const finish = () => {
    if (!listening) return;
    const t = currentText(); segs = []; interimText = '';
    reset(); beep(660, 0.1);
    if (t) { buzz(40); handleSpeech(cleanSpeech(t)); }
    else if (!gotSomething && !$('hint').dataset.err) $('hint').textContent = VOZ_ERR['no-speech'];
  };
  const stopSoon = (ms) => { clearTimeout(watchdog); watchdog = setTimeout(() => { try { rec.stop(); } catch {} setTimeout(finish, 700); }, ms); };
  const startRec = () => {
    rec = new SR(); rec.lang = lang; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 5;
    rec.onaudiostart = () => { beep(880, 0.12); buzz(30); $('hint').textContent = 'Habla ahora… ' + VOICE_EXAMPLE; };
    rec.onresult = (e) => {
      gotSomething = true; let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) segs[i] = Array.from(r, (x) => x.transcript.trim());
        else interim += r[0].transcript;
      }
      interimText = interim;
      $('hint').textContent = 'Escuchando: ' + currentText();
      // Pausa de 1,8 s tras una frase completa, o 3 s si va a mitad: termina.
      stopSoon(interim ? 3000 : 1800);
    };
    rec.onerror = (e) => {
      if (e.error === 'language-not-supported' && lang !== 'es-ES') { lang = 'es-ES'; reset(); try { startRec(); } catch {} return; }
      if (e.error === 'no-speech' && gotSomething) return;
      $('hint').dataset.err = '1'; $('hint').textContent = VOZ_ERR[e.error] || 'No se pudo usar el dictado (' + e.error + ').';
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { $('mic').hidden = true; }
    };
    rec.onend = finish;
    delete $('hint').dataset.err; segs = []; interimText = ''; gotSomething = false;
    rec.start();
    listening = true;
    $('mic').classList.add('rec'); $('mic').setAttribute('aria-label', 'Detener dictado'); $('hint').textContent = 'Activando el micrófono… espera el pitido.';
    // Si el navegador no responde nada en 8 s, se cancela para que nunca quede colgado.
    watchdog = setTimeout(() => { if (!gotSomething) { try { rec.abort(); } catch {} $('hint').dataset.err = '1'; $('hint').textContent = VOZ_ERR['no-speech']; reset(); } }, 8000);
    hardStop = setTimeout(() => { try { rec.stop(); } catch {} setTimeout(finish, 700); }, 25000); // máximo 25 s
  };
  $('mic').hidden = false;
  $('mic').onclick = () => {
    if (listening) { try { rec.stop(); } catch {} setTimeout(finish, 700); return; }
    try { startRec(); } catch (e) { reset(); $('hint').textContent = 'No se pudo iniciar el dictado. Intenta de nuevo.'; }
  };
} else {
  $('voiceNote').textContent = 'El dictado por voz funciona en Chrome, Edge y Safari recientes. En este navegador puedes escribir normalmente.';
}

/* ================= administración ================= */
const genPass = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const r = crypto.getRandomValues(new Uint32Array(12)); let s = ''; for (const n of r) s += a[n % a.length]; return s.slice(0, 10) + (r[0] % 10) + 'k'; };
$('nuGen').onclick = () => { $('nuPass').value = genPass(); };
$('newUser').addEventListener('submit', async (e) => {
  e.preventDefault(); $('nuMsg').textContent = '';
  const body = { usuario: $('nuUser').value.trim(), nombre: $('nuName').value.trim(), clave: $('nuPass').value, admin: $('nuAdmin').checked };
  try {
    await api('POST', '/admin/usuarios', body);
    await dialog({ title: 'Cuenta creada', text: 'Comparte estos datos con ' + (body.nombre || body.usuario) + ' por un medio privado. Al entrar se le pedirá cambiar la contraseña.', fields: [{ secret: 'Usuario: ' + body.usuario }, { secret: 'Contraseña: ' + body.clave }], ok: 'Listo' });
    $('newUser').reset(); loadAdmin();
  } catch (err) { $('nuMsg').textContent = err.message; }
});
async function loadAdmin() {
  if (!S.me?.admin) return;
  let users, log;
  try { [users, log] = await Promise.all([api('GET', '/admin/usuarios'), api('GET', '/admin/actividad')]); } catch { return; }
  const ul = $('userList'); ul.textContent = '';
  for (const u of users) {
    const li = el('li'), d = el('div'), name = el('b', null, u.nombre || u.usuario);
    if (u.admin) name.append(el('span', 'tag', 'admin')); if (!u.activo) name.append(el('span', 'tag off', 'desactivada'));
    d.append(name, el('small', null, '@' + u.usuario + ' · ' + u.movimientos + ' movimientos · ' + (u.ultimoAcceso ? 'último acceso ' + when(u.ultimoAcceso) : 'nunca ha entrado')));
    const acts = el('div', 'acts');
    const mk = (t, cls, fn) => { const b = el('button', 'btn ' + cls, t); b.type = 'button'; b.onclick = fn; acts.append(b); };
    if (u.id !== S.me.id) {
      mk('Nueva clave', '', async () => {
        const pw = genPass();
        const ok = await dialog({ title: 'Restablecer contraseña', text: 'Se cerrarán las sesiones de @' + u.usuario + ' y se quitará su PIN. Esta será su contraseña temporal:', fields: [{ secret: pw }], ok: 'Restablecer', submit: async () => { await api('PATCH', '/admin/usuarios/' + u.id, { clave: pw }); } });
        if (ok) toast('Contraseña restablecida');
      });
      mk(u.activo ? 'Desactivar' : 'Activar', '', async () => { await api('PATCH', '/admin/usuarios/' + u.id, { activo: !u.activo }).catch((e) => toast(e.message)); loadAdmin(); });
      mk('Borrar', 'danger', async () => {
        const ok = await dialog({ title: 'Borrar cuenta', text: 'Se borrarán la cuenta de @' + u.usuario + ' y todas sus tareas. No se puede deshacer. Escribe el usuario para confirmar.', danger: true, ok: 'Borrar',
          fields: [{ id: 'c', label: 'Usuario', autocomplete: 'off' }], submit: async (v) => { await api('DELETE', '/admin/usuarios/' + u.id, { confirmar: v.c.trim() }); } });
        if (ok) { toast('Cuenta borrada'); loadAdmin(); }
      });
    } else acts.append(el('small', null, 'Tú'));
    li.append(d, acts); ul.append(li);
  }
  const lg = $('adminLog'); lg.textContent = '';
  if (!log.length) lg.append(el('li', 'empty', 'Sin actividad.'));
  for (const e of log.slice(0, 50)) lg.append(evRow(e, true));
}

/* ================= autor ================= */
const RED_ICONS = {
  github: '<svg viewBox="0 0 24 24" class="fill"><path d="M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.5 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.22-3.37-1.22-.46-1.2-1.11-1.53-1.11-1.53-.9-.63.07-.62.07-.62 1 .07 1.53 1.05 1.53 1.05.9 1.56 2.36 1.11 2.93.85.09-.67.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.31.1-2.72 0 0 .84-.28 2.75 1.05a9.3 9.3 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.46.1 2.72.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.79-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .28.18.6.69.5A10.26 10.26 0 0 0 22 12.25C22 6.58 17.52 2 12 2z"/></svg>',
  linkedin: '<svg viewBox="0 0 24 24" class="fill"><path d="M6.94 8.5H3.56V20.5H6.94V8.5Z"/><path d="M5.25 3.5A1.94 1.94 0 1 0 5.25 7.38 1.94 1.94 0 0 0 5.25 3.5Z"/><path d="M20.5 20.5H17.13v-6.3c0-1.5-.03-3.44-2.1-3.44-2.1 0-2.42 1.64-2.42 3.33v6.41H9.23V8.5h3.24v1.64h.05c.45-.85 1.55-1.75 3.2-1.75 3.42 0 4.06 2.25 4.06 5.18v6.93Z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/></svg>',
  web: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
};
fetch(BASE + 'autor.json').then((r) => r.json()).then((a) => {
  $('autorNombre').textContent = a.nombre || '';
  $('autorRol').textContent = a.rol || '';
  const av = $('autorIni');
  av.textContent = String(a.nombre || '').split(/\s+/).filter(Boolean).map((x) => x[0]).filter((_, i, arr) => i === 0 || i === arr.length - 2).join('').slice(0, 2).toUpperCase();
  if (/^https:\/\/avatars\.githubusercontent\.com\//.test(a.foto || '')) {
    const img = new Image(); img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.onload = () => { av.textContent = ''; av.append(img); };
    img.src = a.foto;
  }
  const box = $('autorRedes'); box.textContent = '';
  for (const r of a.redes || []) {
    if (!/^https:\/\//.test(r.url || '')) continue;
    const l = el('a', 'red'); l.href = r.url; l.target = '_blank'; l.rel = 'noopener';
    const ic = el('span', 'ico'); ic.innerHTML = RED_ICONS[String(r.red || '').toLowerCase()] || RED_ICONS.web;
    const tx = el('span', 'tx'); tx.append(el('b', null, r.red || ''), el('span', null, r.usuario || r.url.replace(/^https:\/\/(www\.)?/, '')));
    l.append(ic, tx);
    box.append(l);
  }
}).catch(() => {});

/* ================= versión ================= */
// La página (GitHub Pages) y el servidor se publican por separado: se muestran los dos commits.
const loadVersion = () => fetch(CFG.api + '/salud').then((r) => r.json()).catch(() => ({})).then((d) => {
  const web = CFG.web || '', srv = String(d.commit || ''), c = (web || srv).slice(0, 7);
  const ver = d.version || 'local';
  $('appVer').textContent = 'Versión ' + ver + (c ? ' · ' + c : '');
  $('lgVer').textContent = 'Versión ' + ver + (c ? ' · ' + c : '');
  const box = $('appCommit'); box.textContent = '';
  const link = (sha) => { const a = el('a', null, sha.slice(0, 7)); a.href = 'https://github.com/LucianoMejia/mis-pendientes/commit/' + encodeURIComponent(sha); a.target = '_blank'; a.rel = 'noopener'; return a; };
  const fmt = (f) => new Date(f + 'T12:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
  if (web) { box.append('App ', link(web)); if (CFG.webFecha) box.append(' · ' + fmt(CFG.webFecha)); }
  if (srv && srv !== web) { if (web) box.append(el('br')); box.append('Servidor ', link(srv)); if (d.fecha) box.append(' · ' + fmt(d.fecha)); }
  if (!web && !srv) box.textContent = 'Compilación local (sin commit).';
});


/* ================= arranque ================= */
dots();
if ('serviceWorker' in navigator && window.isSecureContext) {
  // Siempre la versión nueva: busca actualización al abrir y, si cambia, recarga una sola vez.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
  navigator.serviceWorker.register(BASE + 'sw.js', { scope: BASE, updateViaCache: 'none' }).then((r) => { r.update().catch(() => {}); setInterval(() => r.update().catch(() => {}), 30 * 60000); }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'refresh' && S.me) loadTasks(); });
}
addEventListener('online', () => { if (S.me) loadTasks(); });
addEventListener('offline', () => setSync('off', 'Sin conexión'));
loadConfig().then(() => { loadVersion(); boot(false); });
})();
