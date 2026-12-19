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
    const out = { fecha: '', hora: '', repetir: '', prioridad: 0, lista: '', notas: '', subtareas: [], insistir: -1, cada: 0, desde: '', hasta: '', cadaDias: 0, dias: [] };
    let date = null, hour = null, minute = 0, ampm = '', partDefault = null, pendingEl = false, yearHint = 0;

    // Frases para empezar que no son parte de la tarea.
    const LEAD = /^[\s,.:;]*(?:por favor\s+|oye\s+|porfa\s+)?(?:(?:necesito|quiero|me gustaria)\s+que\s+(?:me\s+)?(?:recuerdes|avises|anotes|pongas|agregues|crees)\s*|(?:que\s+)?(?:me\s+)?(?:recuerdame|recuerdeme|recordarme|recordar|acuerdame|avisame|avisarme|avise|avises|recuerdes|recuerde)\s*|no (?:me )?(?:dejes |dejen )?olvidar\s*|(?:crea|crear|creame|añade|anade|añadir|anadir|agrega|agregar|agregame|anota|anotar|apunta|apuntar|pon|ponme|poner|programa|programame|haz|hazme|guarda|guardame|ponlo|ponla|agregalo|agregala|anadelo|anadela)\s+(?:me\s+)?(?:(?:una|un|la|el|esta|este|nueva|nuevo)\s+)?(?:(?:tarea|recordatorio|alarma|pendiente|aviso|nota)\s+)?(?:(?:llamad[ao]|que diga|que dice|de|para(?!\s+las?\b)|que)\s+)?|(?:tarea|recordatorio|pendiente|alarma|aviso)\s*[:,-]\s*|tengo que\s+|tengo (?=(?:una |un )?(?:cita|reunion|clase|examen|turno|consulta|entrevista|vuelo|partido|control|junta|evento)\b)|debo\s+|hay que\s+)/;
    for (let k = 0; k < 4; k++) if (!take(LEAD, () => {})) break;

    // Notas y pasos: lo que viene después de «nota…» o «pasos…» (hasta la otra palabra clave).
    const STOP_ALL = /[,.;]?\s*\b(?:(?:y\s+)?(?:ponle |agregale |anadele |con )?(?:la |las |los |una |unos )?(?:notas?|apunta|pasos?|subtareas?)|(?:y\s+)?(?:es |con |ponle |dale )?(?:prioridad|urgente|muy importante|importante)|(?:y\s+)?(?:que me )?(?:insist|avisa|recuerda|repite)\w*\s+cada|no insistas|sin insistir|en la lista|lista)\b/;
    const STOP_STEPS = /[,.;]?\s*\b(?:(?:y\s+)?(?:ponle |agregale |anadele |con )?(?:la |una )?(?:notas?|apunta)|(?:y\s+)?(?:es |con |ponle |dale )?(?:prioridad|urgente|muy importante|importante)|(?:y\s+)?(?:que me )?(?:insist|avisa|recuerda|repite)\w*\s+cada|no insistas|sin insistir|en la lista|lista)\b/;
    const tail = (re, steps) => {
      const m = re.exec(s); if (!m) return '';
      const start = m.index, from = m.index + m[0].length;
      const rest = s.slice(from);
      const stop = rest.search(steps ? STOP_STEPS : STOP_ALL);
      const end = stop >= 0 ? from + stop : s.length;
      let txt = ''; for (let i = from; i < end; i++) txt += s[i] === ' ' && orig[i] !== ' ' ? ' ' : orig[i];
      txt = txt.replace(/\s+/g, ' ').replace(/^[\s:,]+|[\s,.;]+$/g, '');
      cut.push([start, end]); s = s.slice(0, start) + ' '.repeat(end - start) + s.slice(end);
      return txt;
    };
    const nota = tail(/[,.;]?\s*\b(?:y\s+)?(?:(?:con|ponle|agregale|anadele|agrega|anade|pon)\s+)?(?:(?:la|una)\s+)?(?:notas?|apunta|anota que|descripcion)\b\s*(?:que diga |que dice |dice |de )?[:,]?\s*/);
    const pasos = tail(/[,.;]?\s*\b(?:y\s+)?(?:(?:con|ponle|agregale|anadele|agrega|anade|pon)\s+)?(?:(?:los|unos|estos)\s+)?(?:(?:pasos?|subtareas?)\b\s*(?:son |que son |de )?[:,]?\s*(?:(?:el\s+)?(?:paso\s+)?(?:uno|1|primero)\b[:,]?\s*)?|(?:el\s+)?(?:primer paso|paso (?:uno|1|numero uno))\b\s*(?:es\s+)?[:,]?\s*)/, true);
    if (nota) out.notas = nota.charAt(0).toUpperCase() + nota.slice(1);
    if (pasos) out.subtareas = pasos.replace(/[úÚ]ltimo/g, 'ultimo').replace(/despu[ée]s/gi, 'despues')
      .split(/\s*(?:,|;|\.\s|\b(?:y\s+)?(?:el\s+)?(?:(?:segundo|tercer|tercero|cuarto|quinto|sexto|siguiente|otro|ultimo|último)\s+paso|paso\s+(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d{1,2}|numero\s+\w+))\b\s*(?:es\s+)?:?|\by luego\b|\bluego\b|\by despues\b|\by después\b|\bdespues\b|\bdespués\b|\by por ultimo\b|\by por último\b|\bpor ultimo\b|\bpor último\b|\by finalmente\b|\bfinalmente\b|\by\b)\s*/i)
      .map((x) => x.replace(/^(?:primero|segundo|tercero|cuarto|quinto|1|2|3|4|5|uno|dos|tres|cuatro|cinco)\s+/i, '').replace(/^(?:es|que)\s+/i, '').trim()).filter((x) => x.length > 1)
      .map((x) => x.charAt(0).toUpperCase() + x.slice(1)).slice(0, 20);

    // Dos cosas distintas:
    //  · Insistir = volver a avisar mientras NO la marques («insiste cada 2 minutos», «avísame cada 5 min hasta que lo haga»).
    //  · Repetir la actividad = hacerla otra vez cada cierto tiempo («tomar agua cada hora», «repítela cada 30 minutos»).
    take(/[,;]?\s*(?:y\s+)?\b(?:no insistas|no me insistas|sin insistir|sin insistencia|avisame una sola vez|solo una vez|una sola vez)\b/, () => { out.insistir = 0; });
    const IN = '(\\d{1,4}|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta|cuarenta|cincuenta|media)';
    const UNIT = '(?:\\s*(?:y media\\s*)?(minutos?|mins?|horas?|hrs?|segundos?|segs?|s)(?:\\s+y media)?)?';
    const toMin = (n, unit, half) => { let v = n === 'media' ? 0.5 : (/^\d+$/.test(n) ? Number(n) : NUM[n] ?? NaN); if (half) v += 0.5; if (/^h/.test(unit || '')) v *= 60; if (/^s/.test(unit || '')) v /= 60; return Math.round(v * 2) / 2; };
    const val = (m) => toMin(m[1] || 'un', m[2] || (m[1] === 'media' ? 'hora' : 'min'), /y media/.test(m[0]));
    const untilDone = /\b(?:hasta que (?:lo |la |me )?(?:haga|hagas|marque|marques|termine|cumpla|complete)\w*|si no (?:lo |la )?(?:hago|marco|he hecho)|mientras no (?:lo |la )?(?:haga|marque))\b/;
    const nag = untilDone.test(s) || /\bhasta que\b/.test(s);
    take(new RegExp('[,;]?\\s*(?:y\\s+|e\\s+)?' + untilDone.source.replace(/^\\b/, '\\b')), () => {});
    // Verbos de insistir: siempre es insistencia.
    take(new RegExp('[,;]?\\s*(?:y\\s+|e\\s+)?\\b(?:que\\s+)?(?:me\\s+)?(?:insist\\w*|insiste\\w*|vuelve a avisar\\w*|vuelve a sonar|sigue avisando\\w*|molest\\w*|jode\\w*)(?:\\s+(?:me|el aviso|la alarma))?\\s+cada\\s+(?:' + IN + ')?' + UNIT + '\\b'), (m) => {
      const v = val(m); if (!(v >= 0.5 && v <= 1440)) return false; out.insistir = v;
    });
    // «repítela cada 30 minutos», «que se repita cada hora»: la actividad vuelve.
    take(new RegExp('[,;]?\\s*(?:y\\s+)?\\b(?:que\\s+)?(?:se\\s+)?(?:repit\\w*|repet\\w*|hazlo|hacerlo)\\s+cada\\s+(?:' + IN + '\\s*)?(?:y media\\s*)?(minutos?|mins?|horas?|hrs?)(?:\\s+y media)?\\b'), (m) => {
      const v = val(m); if (!(v >= 1 && v <= 720)) return false; out.cada = Math.round(v);
    });
    // «avísame / recuérdame / suena cada N»: insistir solo si dice «hasta que lo haga»; si no, repetir la actividad.
    let everyOnly = 0;
    take(new RegExp('[,;]?\\s*(?:y\\s+)?\\b(?:que\\s+)?(?:me\\s+)?(?:avis\\w*|recuerd\\w*|record\\w*|suen\\w*)(?:\\s+(?:me|el aviso|la alarma))?\\s+cada\\s+(?:' + IN + ')?' + UNIT + '\\b'), (m) => {
      const v = val(m); if (!(v >= 0.5 && v <= 1440)) return false;
      if (nag || v < 1 || v > 720) out.insistir = v; else out.cada = Math.round(v);
    });
    // «tomar agua cada 2 horas»: repetir la actividad. Segundos o «hasta que lo haga»: insistir.
    take(new RegExp('[,;]?\\s*\\bcada\\s+(?:' + IN + '\\s*)?(?:y media\\s*)?(minutos?|mins?|horas?|hrs?|segundos?|segs?)(?:\\s+y media)?\\b'), (m) => {
      const v = val(m); if (!(v >= 0.5 && v <= 1440)) return false;
      if (nag || v < 1 || v > 720 || out.cada) { out.insistir = v; everyOnly = out.cada ? 0 : v; } else out.cada = Math.round(v);
    });

    // Prioridad.
    take(/[,;]?\s*(?:y\s+)?\b(?:(?:ponle|ponla|dale|darle|marcala como|marcalo como|es|con|de)\s+)?(?:(?:una|la)\s+)?(?:prioridad\s+)?(urgente|muy importante|importante|prioridad alta|alta prioridad|prioridad media|prioridad baja|baja prioridad|sin prisa)\b(?:\s+a\b)?/, (m) => {
      const v = m[1]; out.prioridad = /urgente|muy|alta/.test(v) ? 2 : /importante|media/.test(v) ? 1 : 0;
    });
    take(/\bes (?:algo )?prioritari[oa]\b/, () => { out.prioridad = 2; });

    // Lista: «en la lista casa», «lista trabajo», «para el trabajo», «para el mercado».
    for (const l of listas) {
      const n = plain(l.nombre).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (take(new RegExp('[,;]?\\s*\\b(?:(?:ponlo|ponla|agregalo|agregala|guardalo|guardala)\\s+)?(?:(?:en|a|para|de) (?:la |mi )?)?lista (?:de |del )?(?:la |el )?' + n + '\\b\\s*:?'), () => { out.lista = l.id; })) break;
      if (take(new RegExp('\\b(?:en|para) (?:el |la |mi )' + n + '\\b(?!\\s+(?:de|del)\\b)'), () => { out.lista = l.id; })) break;
      if (take(new RegExp('\\b(?:en|para) ' + n + '\\s*$'), () => { out.lista = l.id; })) break;
    }

    // Repeticiones.
    take(/\b(?:todos los dias|cada dia|diariamente|a diario)\b/, () => { out.repetir = 'diario'; });
    take(/\b(?:todas las|cada) (noches?|mananas?|tardes?|madrugadas?)\b/, (m) => { out.repetir = 'diario'; partDefault = { noche: 20, manana: 7, tarde: 15, madrugada: 5 }[m[1].replace(/s$/, '')]; });
    take(/\b(?:entre semana|de lunes a viernes|los dias (?:habiles|laborables)|dias habiles)\b/, () => { out.repetir = 'laborables'; });
    // Cada N días: «cada 3 días», «día de por medio», «cada tercer día», «cada 2 semanas».
    const NDIAS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30 };
    const setDays = (n) => { if (!(n >= 1 && n <= 365)) return false; if (n === 1) out.repetir = 'diario'; else if (n === 7) out.repetir = 'semanal'; else { out.repetir = 'dias'; out.cadaDias = n; } };
    take(/\b(?:dia (?:de )?por medio|un dia si y (?:un dia |otro )?no|interdiario|dias alternos|cada otro dia|cada segundo dia)\b/, () => setDays(2));
    take(/\bcada (tercer|cuarto|quinto|sexto|septimo) dia\b/, (m) => setDays({ tercer: 3, cuarto: 4, quinto: 5, sexto: 6, septimo: 7 }[m[1]]));
    take(/\bcada (\d{1,3}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta) (dias?|semanas?)\b/, (m) => { const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NDIAS[m[1]]; return setDays(/^s/.test(m[2]) ? n * 7 : n); });
    // Varios días de la semana: «los lunes, miércoles y viernes», «todos los martes y jueves».
    const WDS = '(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)';
    take(new RegExp('\\b(?:todos los |cada |los )?' + WDS + '((?:\\s*,\\s*|\\s+y\\s+|\\s+)(?:los\\s+)?' + WDS + ')+\\b'), (m) => {
      const ds = [...m[0].matchAll(/lunes|martes|miercoles|jueves|viernes|sabado|domingo/g)].map((x) => DIAS[x[0]]);
      const uniq = [...new Set(ds)].sort((a, b) => a - b); if (uniq.length < 2) return false;
      if (uniq.join() === '1,2,3,4,5') { out.repetir = 'laborables'; } else { out.repetir = 'semanal'; out.dias = uniq; }
      let d = new Date(now); for (let i = 0; i < 7 && !uniq.includes(d.getDay()); i++) d = addDays(d, 1);
      date = d;
    });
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
    // Plazos y periodos: «la próxima semana», «el fin de semana», «a fin de mes», «el próximo mes», «antes del viernes».
    take(/\b(?:para |durante |en )?(?:la |esta )?(?:proxima semana|semana que viene|siguiente semana)\b/, () => { let d = addDays(now, 1); for (let i = 0; i < 7 && d.getDay() !== 1; i++) d = addDays(d, 1); date = d; });
    take(/\b(?:para |en )?(?:el |este |ese )?(?:fin de semana|finde)\b/, () => { if (now.getDay() === 6 || now.getDay() === 0) date = new Date(now); else { let d = addDays(now, 1); while (d.getDay() !== 6) d = addDays(d, 1); date = d; } });
    take(/\b(?:a |para |al )?(?:fin|final|finales|ultimo dia) de(?:l)? mes\b/, () => { date = new Date(now.getFullYear(), now.getMonth() + 1, 0); });
    take(/\b(?:a |para )?(?:principio|principios|inicio|comienzo) de(?:l)? (?:mes|proximo mes)\b/, () => { date = new Date(now.getFullYear(), now.getMonth() + 1, 1); });
    take(/\b(?:el |para el |en el )?(?:proximo mes|mes que viene|siguiente mes)\b/, () => { date = new Date(now.getFullYear(), now.getMonth() + 1, 1); });
    take(/\b(?:antes (?:del?|de el)|hasta el|a mas tardar el|maximo el|plazo el|vence el) (?=(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2}\b))/, () => { pendingEl = true; });
    take(/\bantes de (?:que termine|acabar) (?:el dia|la semana)\b/, (m) => { if (/semana/.test(m[0])) { let d = new Date(now); while (d.getDay() !== 5 && d.getDay() !== 6) d = addDays(d, 1); date = d; } else { date = new Date(now); if (hour == null) { hour = 18; ampm = '24'; } } });
    // Años, décadas, siglos y milenios.
    const NUMY = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, veinte: 20, cien: 100, mil: 1000 };
    const ny = (w) => (/^\d+$/.test(w) ? Number(w) : NUMY[w]);
    take(/\b(?:en |para |durante )?(?:el )?(?:proximo|siguiente) milenio\b/, () => { date = new Date(Math.floor(now.getFullYear() / 1000) * 1000 + 1001, 0, 1); });
    take(/\b(?:en |para )?(?:el )?(?:proximo|siguiente) siglo\b/, () => { date = new Date(Math.floor(now.getFullYear() / 100) * 100 + 101, 0, 1); });
    take(/\b(?:en |para )?(?:la )?(?:proxima|siguiente) decada\b/, () => { date = new Date(Math.floor(now.getFullYear() / 10) * 10 + 10, 0, 1); });
    take(/\b(?:en |para |durante |del |de )?(?:el )?(?:proximo ano|ano que viene|siguiente ano|ano entrante)\b/, () => { yearHint = now.getFullYear() + 1; if (!date) date = new Date(yearHint, 0, 1); });
    take(/\b(?:en|dentro de) (\d{1,4}|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|veinte|cien|mil) (anos?|decadas?|siglos?|milenios?|meses|mes)\b/, (m) => {
      const n = ny(m[1]); if (!n) return false;
      const k = m[2], d = new Date(now);
      if (/^mes/.test(k)) d.setMonth(d.getMonth() + n); else d.setFullYear(d.getFullYear() + n * (/^dec/.test(k) ? 10 : /^sig/.test(k) ? 100 : /^mil/.test(k) ? 1000 : 1));
      if (d.getFullYear() > 9999) return false; date = d;
    });
    take(/\b(?:en )?(?:el )?ano (\d{4})\b/, (m) => { const y = Number(m[1]); if (y < now.getFullYear()) return false; date = new Date(y, 0, 1); });
    take(/\ben (\d{4})\b/, (m) => { const y = Number(m[1]); if (y < now.getFullYear() || y > 9999) return false; date = new Date(y, 0, 1); });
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
      let y = m[3] ? Number(m[3]) : yearHint || now.getFullYear();
      let d = new Date(y, mo, d0);
      if (!m[3] && !yearHint && ymd(d) < ymd(now)) d = new Date(y + 1, mo, d0);
      date = d;
    });
    take(/\b(?:en|para|a|de|desde) (?:el mes de )?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?: (?:de |del )?(\d{4}))?\b(?!\s+\d)/, (m) => {
      if (date && !yearHint) return false;
      const mo = MESES[m[1]] - 1; let y = m[2] ? Number(m[2]) : yearHint || now.getFullYear();
      if (!m[2] && !yearHint && mo < now.getMonth()) y++;
      date = mo === now.getMonth() && y === now.getFullYear() ? new Date(now) : new Date(y, mo, 1);
    });
    take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, (m) => {
      const d0 = Number(m[1]), mo = Number(m[2]) - 1; if (mo > 11 || d0 > 31) return false;
      let y = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : now.getFullYear();
      let d = new Date(y, mo, d0); if (!m[3] && ymd(d) < ymd(now)) d = new Date(y + 1, mo, d0);
      date = d;
    });
    take(pendingEl ? /(?:\b(?:el|este) |^|\s)(\d{1,2})\b(?! de)/ : /\b(?:el|este) (\d{1,2})\b(?! de)/, (m) => {
      if (date) return false;
      const n = Number(m[1]); if (n < 1 || n > 31) return false;
      let d = new Date(now.getFullYear(), now.getMonth(), n);
      if (ymd(d) < ymd(now)) d = new Date(now.getFullYear(), now.getMonth() + 1, n);
      date = d;
    });

    // Franja del día para lo que se repite cada N minutos: «de 8 a 6», «desde las 9 hasta las 5 de la tarde», «entre las 8 y las 10 de la noche».
    if (out.cada) {
      const H = '(\\d{1,2}|' + Object.keys(NUM).join('|') + ')(?::(\\d{2}))?\\s*(am|pm|a\\.?\\s?m\\.?|p\\.?\\s?m\\.?|de la manana|de la tarde|de la noche)?';
      const hv = (n, mm, suf) => { let h = /^\d+$/.test(n) ? Number(n) : NUM[n]; if (h == null || h > 23) return null; if (suf && /p|tarde|noche/.test(suf) && h < 12) h += 12; if (suf && /a|manana/.test(suf) && !/p|tarde|noche/.test(suf) && h === 12) h = 0; return [h, mm ? Number(mm) : 0, !!suf]; };
      const fmt = ([h, mm]) => String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
      const got = take(new RegExp('\\b(?:desde|de|entre)\\s+(?:las?\\s+)?' + H + '\\s+(?:hasta|a|y)\\s+(?:las?\\s+)?' + H + '\\b'), (m) => {
        const a = hv(m[1], m[2], m[3]), b = hv(m[4], m[5], m[6]); if (!a || !b) return false;
        if (!a[2] && a[0] < 6) a[0] += 12;
        if (!b[2] && b[0] * 60 + b[1] <= a[0] * 60 + a[1] && b[0] < 12) b[0] += 12;
        if (b[0] * 60 + b[1] <= a[0] * 60 + a[1]) return false;
        out.desde = fmt(a); out.hasta = fmt(b);
      });
      if (!got) {
        take(new RegExp('\\b(?:a partir de|desde)\\s+(?:las?\\s+)?' + H + '\\b'), (m) => { const a = hv(m[1], m[2], m[3]); if (!a) return false; if (!a[2] && a[0] < 6) a[0] += 12; out.desde = fmt(a); });
        take(new RegExp('\\bhasta\\s+(?:las?\\s+)?' + H + '\\b'), (m) => { const b = hv(m[1], m[2], m[3]); if (!b) return false; if (!b[2] && b[0] < 8) b[0] += 12; out.hasta = fmt(b); });
      }
    }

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
    // Expresiones de hora sin número.
    if (hour == null) take(/\b(?:bien |muy )?temprano\b/, () => { hour = 7; minute = 0; ampm = '24'; });
    if (hour == null) take(/\b(?:a |en la )?primera hora\b/, () => { hour = 8; minute = 0; ampm = '24'; });
    if (hour == null) take(/\b(?:antes de (?:dormir|acostarme|irme a dormir|acostarse)|al acostarme|en la noche antes de dormir)\b/, () => { hour = 22; minute = 0; ampm = '24'; });
    if (hour == null) take(/\b(?:al (?:final|terminar|acabar) (?:del|el) dia|al salir del trabajo|despues del trabajo)\b/, () => { hour = 18; minute = 0; ampm = '24'; });
    if (hour == null) take(/\b(?:al despertar|al levantarme|apenas me levante)\b/, () => { hour = 6; minute = 30; ampm = '24'; });
    // Momentos del día sin hora exacta.
    if (hour == null && partDefault != null) { hour = partDefault; minute = 0; ampm = '24'; }
    else if (hour != null && partDefault != null && !ampm && hour < 12 && partDefault >= 15) hour += 12;
    if (hour == null) take(/\b(?:en|por) la (manana|tarde|noche)\b/, (m) => { hour = { manana: 8, tarde: 15, noche: 20 }[m[1]]; minute = 0; });

    if (hour != null) {
      // «hoy a las 8» dicho de noche: las 8 p. m.
      if (date && ymd(date) === ymd(now) && !ampm && hour < 12) {
        const t = new Date(now); t.setHours(hour, minute, 0, 0);
        if (t <= now) { const pm = new Date(now); pm.setHours(hour + 12, minute, 0, 0); if (pm > now) hour += 12; }
      }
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
    if (everyOnly && !date && hour == null) { const t = new Date(now.getTime() + Math.max(1, everyOnly) * 60000); date = t; out.hora = pad(t.getHours()) + ':' + pad(t.getMinutes()); }
    if (out.repetir && !date) date = new Date(now);
    if (out.repetir === 'laborables' && date) while (date.getDay() === 0 || date.getDay() === 6) date = addDays(date, 1);
    if (date) out.fecha = ymd(date);
    if (out.repetir && !out.cada && out.fecha && out.hora && new Date(out.fecha + 'T' + out.hora) <= now) {
      // La primera vez ya pasó hoy: la siguiente según cómo se repite.
      let d = new Date(out.fecha + 'T00:00');
      const step = () => { if (out.repetir === 'dias') return addDays(d, out.cadaDias); if (out.repetir === 'semanal' && !out.dias.length) return addDays(d, 7); if (out.repetir === 'mensual') return new Date(d.getFullYear(), d.getMonth() + 1, d.getDate()); if (out.repetir === 'anual') return new Date(d.getFullYear() + 1, d.getMonth(), d.getDate()); return addDays(d, 1); };
      for (let i = 0; i < 8; i++) { d = step(); if ((out.repetir !== 'laborables' || (d.getDay() % 6 !== 0)) && (!out.dias.length || out.dias.includes(d.getDay()))) break; }
      out.fecha = ymd(d);
    }
    if (out.cada) {
      // Primera vez: el próximo turno desde ahora dentro de la franja (o el primero del día elegido).
      // Sin franja ni días: empieza ya (próximos 5 minutos) y sigue hasta la noche.
      if (!out.desde && !out.hora && !out.repetir && !out.fecha) { const n = new Date(now.getTime() + 60000); const m5 = Math.ceil((n.getHours() * 60 + n.getMinutes()) / 5) * 5; if (m5 < 23 * 60 + 55) { out.desde = pad(Math.floor(m5 / 60)) + ':' + pad(m5 % 60); out.hasta = '23:59'; } }
      if (!out.desde) out.desde = out.hora && out.hora < '22:00' ? out.hora : '08:00';
      if (!out.hasta) out.hasta = out.desde < '22:00' ? '22:00' : '23:59';
      const toM = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
      const from = toM(out.desde), to = toM(out.hasta);
      let d = out.fecha ? new Date(out.fecha + 'T00:00') : new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const ok = (x) => (out.repetir !== 'laborables' || (x.getDay() !== 0 && x.getDay() !== 6)) && (!out.dias.length || out.dias.includes(x.getDay())) && (out.repetir !== 'semanal' || out.dias.length || !out.fecha || x.getDay() === new Date(out.fecha + 'T00:00').getDay());
      let slot = null;
      for (let i = 0; i < 8 && !slot; i++, d = addDays(d, 1)) {
        if (!ok(d)) continue;
        for (let m = from; m <= to; m += out.cada) { const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60); if (at > now) { slot = at; break; } }
      }
      if (slot) { out.fecha = ymd(slot); out.hora = pad(slot.getHours()) + ':' + pad(slot.getMinutes()); }
    }

    // Título: lo que quedó, con la escritura original.
    let title = '';
    for (let i = 0; i < orig.length; i++) title += s[i] === ' ' && orig[i] !== ' ' ? ' ' : orig[i];
    title = title.replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1');
    for (let k = 0; k < 4; k++) {
      const before = title;
      title = title
        .replace(/^[\s,.;:\-]+|[\s,.;:\-]+$/g, '')
        .replace(/^(?:que|de|a|para|el|la|y|me|lo|la|en|con|hasta que)\s+/i, '')
        .replace(/^(?:p[oó]n(?:lo|la|le|me)?|agr[eé]ga(?:lo|la|le|me)?|a[nñ]ade(?:lo|la|le)?|cr[eé]a(?:me)?|an[oó]ta(?:lo|la|me)?|recu[eé]rda(?:me)?|av[ií]sa(?:me)?|ins[ií]st(?:e|eme)|programa(?:me)?|hazme|gu[aá]rda(?:lo|la|me)?)\b\s*/i, '')
        .replace(/^(?:una|un)\s+(?:tarea|recordatorio|alarma|pendiente|aviso)\s+(?:llamad[ao]\s+|para\s+|de\s+|que diga\s+)?/i, '')
        .replace(/\s+(?:a|de|el|la|para|y|en|que|con|me)\s*$/i, '');
      if (title === before) break;
    }
    if (!title && (out.hora || out.fecha)) title = out.hora ? 'Alarma' : 'Recordatorio';
    out.titulo = title ? title.charAt(0).toUpperCase() + title.slice(1) : '';
    return out;
  }
  root.MPParse = { parse, plain };
  if (typeof module !== 'undefined') module.exports = { parse, plain };
})(typeof window !== 'undefined' ? window : globalThis);
