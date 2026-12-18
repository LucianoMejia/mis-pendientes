'use strict';
// Entiende frases en español como «mañana a las 8 pagar el arriendo» o «todos los lunes a las 7 gimnasio».
// Devuelve { titulo, fecha, hora, repetir, prioridad, lista }. No depende del DOM, así se puede probar aparte.
(function (root) {
  const NUM = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cuarentaicinco: 45, media: 30 };
  const DIAS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  const plain = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const num = (w) => (w == null ? null : /^\d+$/.test(w) ? Number(w) : NUM[w] ?? null);
  const NW = '(\\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta|cuarenta|media)';

  function parse(text, now = new Date(), listas = []) {
    // Se trabaja sobre una copia sin tildes con las mismas posiciones que el original
    // (NFD+quitar tildes conserva la longitud de las letras comunes del español).
    let orig = String(text).replace(/\s+/g, ' ').trim();
    let s = plain(orig);
    if (s.length !== orig.length) { orig = s; } // por si algún carácter raro cambió la longitud
    const cut = []; // rangos a quitar del título
    const take = (re, fn) => {
      const m = re.exec(s);
      if (!m) return false;
      const r = fn(m);
      if (r === false) return false;
      cut.push([m.index, m.index + m[0].length]);
      s = s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length);
      return true;
    };
    const out = { fecha: '', hora: '', repetir: '', prioridad: 0, lista: '', notas: '', subtareas: [], insistir: -1 };
    let date = null, hour = null, minute = 0, ampm = '';

    // Frases para empezar que no son parte de la tarea.
    take(/^\s*(?:por favor\s+)?(?:recuerdame|recordarme|recuerdeme|recordar|acuerdame|avisame|avisarme|no (?:me )?(?:dejes )?olvidar|tengo que|debo|hay que)\s+(?:de\s+|que\s+)?/, () => {});

    // Notas y pasos: lo que viene después de «nota…» o «pasos…» (hasta la otra palabra clave).
    const tail = (re) => {
      const m = re.exec(s); if (!m) return '';
      const start = m.index, from = m.index + m[0].length;
      const rest = s.slice(from);
      const stop = rest.search(/[,.;]?\s*\b(?:(?:con (?:la |las |los )?)?(?:notas?|apunta|pasos?|subtareas?)|(?:es |con )?(?:prioridad|urgente|muy importante|importante|insiste|no insistas|sin insistir|en la lista|lista))\b/);
      const end = stop >= 0 ? from + stop : s.length;
      const txt = orig.slice(from, end).replace(/^[\s:,]+|[\s,.;]+$/g, '');
      cut.push([start, end]); s = s.slice(0, start) + ' '.repeat(end - start) + s.slice(end);
      return txt;
    };
    const nota = tail(/[,.;]?\s*\b(?:con (?:la )?|y (?:la )?|agrega (?:la )?)?(?:notas?|apunta|anota que|descripcion)\b\s*(?:que diga |que dice |dice )?[:,]?\s*/);
    const pasos = tail(/[,.;]?\s*\b(?:con (?:los )?|y (?:los )?)?(?:pasos?|subtareas?)\b\s*(?:son |que son )?[:,]?\s*/);
    if (nota) out.notas = nota.charAt(0).toUpperCase() + nota.slice(1);
    if (pasos) out.subtareas = pasos.split(/\s*(?:,|;|\by luego\b|\bluego\b|\bdespues\b|\bdespués\b|\by despues\b|\by después\b|\by por ultimo\b|\by por último\b|\bpor ultimo\b|\bpor último\b|\by\b)\s*/i)
      .map((x) => x.replace(/^(?:primero|1|2|3|uno|dos|tres)\s+/i, '').trim()).filter((x) => x.length > 1)
      .map((x) => x.charAt(0).toUpperCase() + x.slice(1)).slice(0, 20);

    // Insistir.
    take(/\b(?:no insistas|sin insistir|no me insistas|avisame una sola vez|una sola vez)\b/, () => { out.insistir = 0; });
    take(/\b(?:e )?insist(?:e|ir|eme|irme)? cada (\d{1,2}|cinco|diez|quince|treinta|media hora|hora|una hora)\s*(?:minutos?|mins?)?\b/, (m) => {
      const v = { cinco: 5, diez: 10, quince: 15, treinta: 30, 'media hora': 30, hora: 60, 'una hora': 60 }[m[1]] ?? Number(m[1]);
      if (![5, 10, 15, 30, 60].includes(v)) return false; out.insistir = v;
    });

    // Prioridad.
    take(/\b(?:es\s+|con\s+)?(?:prioridad\s+)?(urgente|muy importante|importante|prioridad alta|alta prioridad|prioridad media|prioridad baja|baja prioridad|sin prisa)\b/, (m) => {
      const v = m[1]; out.prioridad = /urgente|muy|alta/.test(v) ? 2 : /importante|media/.test(v) ? 1 : 0;
    });
    take(/\bes (?:algo )?prioritari[oa]\b/, () => { out.prioridad = 2; });

    // Lista: «en la lista casa», «lista trabajo», «para el trabajo», «para el mercado».
    for (const l of listas) {
      const n = plain(l.nombre).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (take(new RegExp('\\b(?:(?:en|a|para|de) (?:la |mi )?)?lista (?:de |del )?(?:la |el )?' + n + '\\b'), () => { out.lista = l.id; })) break;
      if (take(new RegExp('\\b(?:en|para) (?:el |la |mi )' + n + '\\b(?!\\s+(?:de|del)\\b)'), () => { out.lista = l.id; })) break;
    }

    // Repeticiones.
    take(/\b(?:todos los dias|cada dia|diariamente|a diario)\b/, () => { out.repetir = 'diario'; });
    take(/\b(?:entre semana|de lunes a viernes|los dias (?:habiles|laborables)|dias habiles)\b/, () => { out.repetir = 'laborables'; });
    take(/\b(?:todos los|cada) (lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/, (m) => {
      out.repetir = 'semanal';
      const wd = DIAS[m[1].replace(/(sabado|domingo)s$/, '$1')];
      if (wd == null) return false;
      let d = new Date(now); for (let i = 0; i < 7 && d.getDay() !== wd; i++) d = addDays(d, 1);
      date = d;
    });
    take(/\b(?:cada semana|semanalmente|todas las semanas)\b/, () => { out.repetir = 'semanal'; });
    take(/\b(?:el |los )?(\d{1,2}) de cada mes\b/, (m) => {
      out.repetir = 'mensual';
      const n = Number(m[1]); if (n < 1 || n > 31) return false;
      let d = new Date(now.getFullYear(), now.getMonth(), n);
      if (ymd(d) < ymd(now)) d = new Date(now.getFullYear(), now.getMonth() + 1, n);
      date = d;
    });
    take(/\b(?:cada mes|todos los meses|mensualmente)\b/, () => { out.repetir = 'mensual'; });
    take(/\b(?:cada ano|todos los anos|anualmente)\b/, () => { out.repetir = 'anual'; });

    // En X minutos / horas / días.
    take(new RegExp('\\b(?:en|dentro de) ' + NW + '\\s*(?:y media\\s*)?(minutos?|mins?|horas?|hrs?|dias?|semanas?)\\b'), (m) => {
      let n = num(m[1]); if (n == null) return false;
      const unit = m[2];
      if (/y media/.test(m[0]) && /^h/.test(unit)) n += 0.5;
      if (m[1] === 'media' && /^h/.test(unit)) n = 0.5;
      let t = new Date(now);
      if (/^m/.test(unit)) t = new Date(t.getTime() + n * 60000);
      else if (/^h/.test(unit)) t = new Date(t.getTime() + n * 3600000);
      else if (/^d/.test(unit)) { date = addDays(now, n); return; }
      else { date = addDays(now, n * 7); return; }
      date = t; hour = t.getHours(); minute = t.getMinutes(); ampm = '24';
    });
    take(/\b(?:en|dentro de) (?:un rato|un ratico|un momento)\b/, () => { const t = new Date(now.getTime() + 30 * 60000); date = t; hour = t.getHours(); minute = t.getMinutes(); ampm = '24'; });

    // Días con nombre.
    take(/\bpasado manana\b/, () => { date = addDays(now, 2); });
    take(/\b(?:antier|anteayer)\b/, () => { date = addDays(now, -2); });
    take(/\bayer\b/, () => { date = addDays(now, -1); });
    take(/\b(?:hoy|esta noche|esta tarde|esta manana)\b/, (m) => {
      date = new Date(now);
      if (m[0] === 'esta noche' && hour == null) { hour = 20; ampm = '24'; }
      if (m[0] === 'esta tarde' && hour == null) { hour = 15; ampm = '24'; }
    });
    // «mañana» como día (no «de la mañana» / «en la mañana»).
    { const re = /\bmanana\b/g; let m;
      while ((m = re.exec(s))) {
        if (/\bla\s+$/.test(s.slice(0, m.index))) continue;
        cut.push([m.index, m.index + 6]); s = s.slice(0, m.index) + '      ' + s.slice(m.index + 6);
        if (!date) date = addDays(now, 1);
        break;
      } }
    take(/\b(?:el |este |el proximo |el otro |proximo )?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?: (?:que viene|proximo))?\b/, (m) => {
      if (date) return false;
      const wd = DIAS[m[1]];
      let d = addDays(now, 1); for (let i = 0; i < 7 && d.getDay() !== wd; i++) d = addDays(d, 1);
      date = d;
    });
    // «el 25 de diciembre», «25 de diciembre», «el 3».
    take(/\b(?:el )?(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?: (?:de |del )?(\d{4}))?\b/, (m) => {
      const d0 = Number(m[1]), mo = MESES[m[2]] - 1;
      let y = m[3] ? Number(m[3]) : now.getFullYear();
      let d = new Date(y, mo, d0);
      if (!m[3] && ymd(d) < ymd(now)) d = new Date(y + 1, mo, d0);
      date = d;
    });
    take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, (m) => {
      const d0 = Number(m[1]), mo = Number(m[2]) - 1; if (mo > 11 || d0 > 31) return false;
      let y = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : now.getFullYear();
      let d = new Date(y, mo, d0); if (!m[3] && ymd(d) < ymd(now)) d = new Date(y + 1, mo, d0);
      date = d;
    });
    take(/\b(?:el|este) (\d{1,2})\b(?! de)/, (m) => {
      if (date) return false;
      const n = Number(m[1]); if (n < 1 || n > 31) return false;
      let d = new Date(now.getFullYear(), now.getMonth(), n);
      if (ymd(d) < ymd(now)) d = new Date(now.getFullYear(), now.getMonth() + 1, n);
      date = d;
    });

    // Hora.
    take(/\b(?:al |a )?(mediodia|medio dia|medianoche)\b/, (m) => { hour = m[1] === 'medianoche' ? 0 : 12; minute = 0; ampm = '24'; });
    take(new RegExp('\\b(?:a las?|a eso de las?|tipo|sobre las?|para las?)\\s+(\\d{1,2})(?::(\\d{2})|\\s+y\\s+' + NW + '|\\s+y\\s+cuarto|\\s+menos\\s+cuarto)?\\s*(am|a\\.?\\s?m\\.?|pm|p\\.?\\s?m\\.?|de la manana|de la tarde|de la noche|de la madrugada|en la manana|en la tarde|en la noche|por la manana|por la tarde|por la noche)?'), (m) => {
      hour = Number(m[1]); if (hour > 23) return false;
      minute = m[2] ? Number(m[2]) : 0;
      if (m[3]) minute = num(m[3]) ?? 0;
      if (/y\s+cuarto/.test(m[0])) minute = 15;
      if (/menos\s+cuarto/.test(m[0])) { hour = (hour + 23) % 24; minute = 45; }
      const tag = m[4] || '';
      if (/^p|tarde|noche/.test(tag)) ampm = 'pm';
      else if (/^a|manana|madrugada/.test(tag)) ampm = 'am';
    });
    // «8 de la noche» sin «a las».
    if (hour == null) take(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|de la manana|de la tarde|de la noche)\b/, (m) => {
      hour = Number(m[1]); minute = m[2] ? Number(m[2]) : 0; ampm = /p|tarde|noche/.test(m[3]) ? 'pm' : 'am';
    });
    if (hour != null && ampm !== '24') {
      if (ampm === 'pm' && hour < 12) hour += 12;
      else if (ampm === 'am' && hour === 12) hour = 0;
      else if (!ampm && hour >= 1 && hour <= 6) hour += 12; // «a las 3» casi siempre es de la tarde
    }
    // Momentos del día sin hora exacta.
    if (hour == null) take(/\b(?:en|por) la (manana|tarde|noche)\b/, (m) => { hour = { manana: 8, tarde: 15, noche: 20 }[m[1]]; minute = 0; });

    if (hour != null) {
      if (!date) {
        date = new Date(now);
        const t = new Date(now); t.setHours(hour, minute, 0, 0);
        if (t <= now && !ampm && hour < 12) {
          // «a las 8» dicho a las 5 de la tarde: las 8 de la noche de hoy.
          const pm = new Date(now); pm.setHours(hour + 12, minute, 0, 0);
          if (pm > now) { hour += 12; t.setHours(hour, minute, 0, 0); }
        }
        if (t <= now) date = addDays(now, 1); // ya pasó esa hora hoy: mañana
      }
      out.hora = pad(hour) + ':' + pad(minute);
    }
    if (out.repetir && !date) date = new Date(now);
    if (out.repetir === 'laborables' && date) while (date.getDay() === 0 || date.getDay() === 6) date = addDays(date, 1);
    if (date) out.fecha = ymd(date);

    // Título: lo que quedó, con la escritura original.
    let title = '';
    for (let i = 0; i < orig.length; i++) title += s[i] === ' ' && orig[i] !== ' ' ? ' ' : orig[i];
    title = title.replace(/\s+/g, ' ')
      .replace(/^[\s,.;:]*(?:que|de|a|para|el|la|y)\s+/i, '')
      .replace(/\s+(?:a|de|el|la|para|y|en|que)\s*$/i, '')
      .replace(/^[\s,.;:]+|[\s,.;:]+$/g, '').trim();
    out.titulo = title ? title.charAt(0).toUpperCase() + title.slice(1) : '';
    return out;
  }
  root.MPParse = { parse, plain };
  if (typeof module !== 'undefined') module.exports = { parse, plain };
})(typeof window !== 'undefined' ? window : globalThis);
