'use strict';
// Aprende de tus tareas, en tu propio navegador.
// 1) Agrupa tu historial en «costumbres» (mismo tipo de tarea).
// 2) Entrena una red neuronal pequeña (10 entradas → 8 neuronas → 1 salida) que estima
//    qué tan probable es que necesites cada costumbre ahora, según la hora, el día,
//    la fecha del mes y cada cuánto la sueles hacer.
// 3) Con eso sugiere tareas y completa lo que no digas (lista, hora, pasos, insistencia…).
(function (root) {
  const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const STOP = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'a', 'al', 'y', 'en', 'para', 'por', 'con', 'mi', 'mis', 'que', 'lo', 'le']);
  const tokens = (s) => plain(s).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
  const keyOf = (s) => tokens(s).join(' ');
  const DAY = 86400000;
  const mode = (arr) => { const c = new Map(); let best = null, n = 0; for (const x of arr) { if (x == null || x === '') continue; const k = JSON.stringify(x); const v = (c.get(k) || 0) + 1; c.set(k, v); if (v > n) { n = v; best = x; } } return { v: best, share: arr.length ? n / arr.length : 0 }; };
  const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const hourOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h + m / 60; };
  const circ = (a, b, period) => { const d = Math.abs(a - b) % period; return Math.min(d, period - d) / (period / 2); };

  function buildTemplates(hist) {
    const map = new Map();
    for (const e of hist) {
      const k = keyOf(e.titulo); if (!k) continue;
      let t = map.get(k);
      if (!t) { t = { key: k, toks: new Set(k.split(' ')), titulo: e.titulo, ev: [] }; map.set(k, t); }
      t.ev.push(e); t.titulo = e.titulo; // el nombre más reciente
    }
    for (const t of map.values()) {
      t.ev.sort((a, b) => a.t - b.t);
      const crea = t.ev.filter((e) => e.tipo === 'crea');
      const src = crea.length ? crea : t.ev;
      t.n = new Set(t.ev.map((e) => Math.floor(e.t / (6 * 3600000)))).size; // ocasiones distintas (bloques de 6 h)
      t.last = t.ev[t.ev.length - 1].t;
      const times = [...new Set(src.map((e) => Math.floor(e.t / DAY)))].sort((a, b) => a - b);
      const gaps = []; for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
      t.gap = median(gaps);
      t.lista = mode(src.map((e) => e.lista));
      t.hora = mode(src.map((e) => e.hora || null).filter(Boolean));
      t.horaShare = src.filter((e) => e.hora).length / src.length;
      t.rep = mode(src.map((e) => e.repetir || ''));
      t.prio = mode(src.map((e) => e.prioridad || 0));
      t.ins = mode(src.map((e) => (e.insistir == null ? -1 : e.insistir)));
      const withSteps = src.filter((e) => e.pasos && e.pasos.length); t.pasos = withSteps.length ? withSteps[withSteps.length - 1].pasos : [];
      // Para movimientos de dinero (Mis cuentas): monto, categoría y tipo habituales.
      const montos = src.map((e) => e.monto).filter((x) => x > 0);
      t.monto = montos.length ? median(montos) : 0;
      t.montos = (() => { const c = new Map(); for (const m of montos) c.set(m, (c.get(m) || 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]); })();
      t.cat = mode(src.map((e) => e.categoria || null).filter(Boolean)).v;
      t.tipoMov = mode(src.map((e) => e.tipoMov || null).filter(Boolean)).v;
      t.hours = src.map((e) => e.h); t.dows = src.map((e) => e.d); t.doms = src.map((e) => e.dm);
      t.meanHour = t.hours.length ? Math.atan2(t.hours.reduce((s, h) => s + Math.sin(h / 24 * 2 * Math.PI), 0), t.hours.reduce((s, h) => s + Math.cos(h / 24 * 2 * Math.PI), 0)) / (2 * Math.PI) * 24 : 12;
      if (t.meanHour < 0) t.meanHour += 24;
    }
    return [...map.values()];
  }

  // Entradas de la red para una costumbre en un momento dado (todas relativas a tu costumbre).
  function features(t, ctx, lastT) {
    const since = lastT ? (ctx.t - lastT) / DAY : 30;
    const ratio = t.gap > 0 ? Math.min(since / t.gap, 3) / 3 : Math.min(since / 7, 3) / 3;
    const hd = circ(ctx.h, t.meanHour, 24) * 12; // horas de diferencia
    const near = t.hours.length ? t.hours.filter((h) => circ(ctx.h, h, 24) * 12 <= 2).length / t.hours.length : 0;
    const dowShare = t.dows.length ? t.dows.filter((d) => d === ctx.d).length / t.dows.length : 0;
    const domShare = t.doms.length ? t.doms.filter((d) => { const a = Math.abs(d - ctx.dm); return Math.min(a, 31 - a) <= 1; }).length / t.doms.length : 0;
    const wk = (d) => (d === 0 || d === 6 ? 1 : 0);
    const wkShare = t.dows.length ? t.dows.filter((d) => wk(d) === wk(ctx.d)).length / t.dows.length : 0;
    return [
      Math.exp(-(hd * hd) / 4.5), near, dowShare, domShare, wkShare, ratio,
      t.gap > 0 ? (since >= t.gap * 0.8 ? 1 : 0) : (since > 3 ? 1 : 0),
      Math.min(Math.log1p(t.n) / 3, 1), since < 0.4 ? 1 : 0, 1,
    ];
  }

  // Red neuronal pequeña, entrenada con descenso de gradiente.
  function makeNet(nIn, nHid, seed) {
    let r = seed || 7; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 0.8;
    return { W1: Array.from({ length: nHid }, () => Array.from({ length: nIn }, rnd)), b1: Array(nHid).fill(0), W2: Array.from({ length: nHid }, rnd), b2: 0 };
  }
  function forward(net, x) {
    const h = net.W1.map((w, j) => Math.tanh(w.reduce((s, wi, i) => s + wi * x[i], net.b1[j])));
    return { h, y: sig(h.reduce((s, hj, j) => s + hj * net.W2[j], net.b2)) };
  }
  function train(net, data, epochs = 80, lr = 0.08) {
    for (let ep = 0; ep < epochs; ep++) {
      for (const [x, target] of data) {
        const { h, y } = forward(net, x);
        const dy = y - target;
        for (let j = 0; j < h.length; j++) {
          const dh = dy * net.W2[j] * (1 - h[j] * h[j]);
          net.W2[j] -= lr * dy * h[j];
          for (let i = 0; i < x.length; i++) net.W1[j][i] -= lr * dh * x[i];
          net.b1[j] -= lr * dh;
        }
        net.b2 -= lr * dy;
      }
    }
    return net;
  }

  const L = {
    templates: [], net: null, trained: false, samples: 0,
    load(hist) {
      this.templates = buildTemplates(hist || []);
      this.trained = false; this.net = null;
      const pool = this.templates.filter((t) => t.n >= 2);
      const data = []; let seed = 11; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
      for (const t of pool) {
        let prev = 0;
        for (const e of t.ev) {
          if (e.tipo !== 'crea' && t.ev.some((x) => x.tipo === 'crea')) continue;
          const ctx = { t: e.t, h: e.h, d: e.d, dm: e.dm };
          data.push([features(t, ctx, prev), 1]);
          for (let k = 0; k < 2; k++) { // casi a la misma hora también cuenta
            const jh = (e.h + (rnd() - 0.5) * 3 + 24) % 24;
            data.push([features(t, { t: e.t + (jh - e.h) * 3600000, h: jh, d: e.d, dm: e.dm }, prev), 1]);
          }
          for (let k = 0; k < 3; k++) { // momentos en los que no la hiciste
            const fh = (e.h + 3 + rnd() * 18) % 24; // al menos 3 horas lejos de cuando la haces
            const fake = { t: e.t + (rnd() - 0.5) * 10 * DAY, h: fh, d: Math.floor(rnd() * 7), dm: 1 + Math.floor(rnd() * 28) };
            data.push([features(t, fake, prev || e.t - (1 + rnd() * 3) * DAY), 0]);
          }
          if (prev && t.gap >= 2) { // a la misma hora pero antes de tiempo: todavía no
            const early = prev + t.gap * (0.25 + rnd() * 0.4) * DAY, ed = new Date(early);
            data.push([features(t, { t: early, h: e.h, d: ed.getDay(), dm: ed.getDate() }, prev), 0]);
          }
          prev = e.t;
        }
      }
      this.samples = data.length;
      if (data.length >= 12) { this.net = train(makeNet(10, 8, 7), data); this.trained = true; }
      return this;
    },
    // Costumbre más parecida a un título.
    match(title) {
      const k = keyOf(title); if (!k) return null;
      const toks = new Set(k.split(' '));
      let best = null, bs = 0;
      for (const t of this.templates) {
        if (t.key === k) return t;
        let inter = 0; for (const w of toks) if (t.toks.has(w)) inter++;
        const j = inter / (toks.size + t.toks.size - inter);
        if (j > bs) { bs = j; best = t; }
      }
      return bs >= 0.6 ? best : null;
    },
    // Lo que no dijiste, como lo haces normalmente.
    defaults(title, now = new Date()) {
      const t = this.match(title); if (!t) return null;
      const out = { from: t.titulo };
      if (t.lista.v && t.lista.share >= 0.5) out.lista = t.lista.v;
      if (t.prio.v && t.prio.share >= 0.6) out.prioridad = t.prio.v;
      if (t.ins.v != null && t.ins.v !== -1 && t.ins.share >= 0.6) out.insistir = t.ins.v;
      if (t.rep.v && t.rep.share >= 0.6) out.repetir = t.rep.v;
      if (t.pasos.length) out.subtareas = t.pasos.slice(0, 20);
      if (t.hora.v && t.horaShare >= 0.6) {
        const d = new Date(now); const [H, M] = t.hora.v.split(':').map(Number); d.setHours(H, M, 0, 0);
        if (d <= now) d.setDate(d.getDate() + 1);
        out.fecha = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        out.hora = t.hora.v;
      }
      return out;
    },
    // Costumbres probables ahora (sin las que ya están pendientes).
    suggest(now = new Date(), pendingTitles = [], max = 3) {
      if (!this.templates.length) return [];
      const ctx = { t: now.getTime(), h: now.getHours(), d: now.getDay(), dm: now.getDate() };
      const pend = pendingTitles.map(keyOf);
      const out = [];
      for (const t of this.templates) {
        if (t.n < 2 || pend.includes(t.key)) continue;
        if (now.getTime() - t.last < 12 * 3600000) continue; // la acabas de hacer
        const x = features(t, ctx, t.last);
        const score = this.trained ? forward(this.net, x).y : (x[4] * 0.4 + x[5] * 0.3 + x[7] * 0.3);
        if (score < 0.45) continue;
        out.push({ t, score, why: this.explain(t, ctx) });
      }
      return out.sort((a, b) => b.score - a.score).slice(0, max);
    },
    explain(t, ctx) {
      const DOW = ['los domingos', 'los lunes', 'los martes', 'los miércoles', 'los jueves', 'los viernes', 'los sábados'];
      const since = Math.round((ctx.t - t.last) / DAY);
      const dowShare = t.dows.filter((d) => d === ctx.d).length / t.dows.length;
      if (t.gap >= 1 && since >= t.gap * 0.8) return 'La haces cada ' + Math.round(t.gap) + (Math.round(t.gap) === 1 ? ' día' : ' días') + '; la última fue hace ' + since + (since === 1 ? ' día' : ' días');
      if (dowShare >= 0.5 && t.dows.length >= 2) return 'Sueles hacerla ' + DOW[ctx.d];
      const h = t.meanHour; const part = h < 12 ? 'en la mañana' : h < 19 ? 'en la tarde' : 'en la noche';
      return 'Sueles hacerla ' + part + ' (' + t.n + ' veces)';
    },
    // Autocompletar el título mientras escribes.
    complete(prefix, max = 3) {
      const p = plain(prefix).trim(); if (p.length < 2) return [];
      return this.templates.filter((t) => plain(t.titulo).startsWith(p) || (p.length >= 3 && plain(t.titulo).includes(' ' + p)))
        .sort((a, b) => b.n - a.n || b.last - a.last).slice(0, max);
    },
  };
  L._f = features; L._fw = (x) => forward(L.net, x).y;
  root.LEARN = L;
  if (typeof module !== 'undefined') module.exports = L;
})(typeof window !== 'undefined' ? window : globalThis);
