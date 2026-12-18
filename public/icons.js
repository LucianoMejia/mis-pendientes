'use strict';
// Íconos de línea (24×24) para categorías y listas. Se pintan con currentColor.
(function (root) {
  const P = {
    comida: '<path d="M4 3v8a2 2 0 0 0 2 2h1v8M7 3v6M10 3v8a2 2 0 0 1-2 2"/><path d="M17 21V3c-2 1-3 3.5-3 7 0 2 1 3 3 3"/>',
    mercado: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.6l2.4 12h11l2-8H6.2"/>',
    transporte: '<path d="M5 17h14v-5l-2-5H7l-2 5z"/><path d="M5 12h14"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/>',
    casa: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v12h14V9"/><path d="M10 21v-6h4v6"/>',
    servicios: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    salud: '<path d="M20.4 4.6a5.4 5.4 0 0 0-7.6 0L12 5.4l-.8-.8a5.4 5.4 0 0 0-7.6 7.6L12 20.6l8.4-8.4a5.4 5.4 0 0 0 0-7.6z"/><path d="M7 12h2.5l1.5-3 2 6 1.5-3H17"/>',
    salidas: '<path d="M4 8h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14 8v10"/>',
    ropa: '<path d="M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3a4 4 0 0 1-8 0z"/>',
    suscripciones: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M10 9l5 2.5-5 2.5z"/><path d="M8 21h8"/>',
    deudas: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/>',
    ahorro: '<path d="M19 9.5c1 .8 1.5 2 1.5 3.5 0 1.8-1 3.3-2.5 4.2V20h-3v-1.5h-4V20H8v-2.8A6 6 0 0 1 11 6h3l3-2v4"/><circle cx="15.5" cy="11" r=".8"/>',
    otros: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    salario: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18"/>',
    extra: '<path d="M12 3l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 15.4 7 18.2l1.2-5.6L4 8.8l5.6-.6z"/>',
    ventas: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    personal: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    trabajo: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    estudio: '<path d="M2 6.5 12 3l10 3.5L12 10z"/><path d="M6 8.3V14c0 1.7 2.7 3 6 3s6-1.3 6-3V8.3M22 6.5V12"/>',
    libro: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 19.5V4.5M8 7h8"/>',
    dinero: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
    viaje: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    familia: '<circle cx="9" cy="7" r="3.5"/><path d="M2.5 21a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.2A5 5 0 0 1 22 19"/>',
    ideas: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    gym: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
    corazon: '<path d="M20.4 4.6a5.4 5.4 0 0 0-7.6 0L12 5.4l-.8-.8a5.4 5.4 0 0 0-7.6 7.6L12 20.6l8.4-8.4a5.4 5.4 0 0 0 0-7.6z"/>',
    musica: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    codigo: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
    regalo: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v9H5v-9"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
    mascota: '<circle cx="5" cy="11" r="2"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="6" r="2"/><circle cx="19" cy="11" r="2"/><path d="M12 12c-3 0-5 3.5-5 6 0 1.5 1.2 2.5 2.7 2.2L12 20l2.3.2c1.5.3 2.7-.7 2.7-2.2 0-2.5-2-6-5-6z"/>',
    carro: '<path d="M5 17h14v-5l-2-5H7l-2 5z"/><path d="M5 12h14"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/>',
    estrella: '<path d="M12 3l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 15.4 7 18.2l1.2-5.6L4 8.8l5.6-.6z"/>',
    planta: '<path d="M12 21v-9M12 12c0-4 3-7 8-7 0 5-3 7-8 7zM12 14c0-3-2.5-5.5-7-5.5 0 4 2.5 5.5 7 5.5z"/>',
    calendario: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    bandera: '<path d="M4 22V4M4 4h12l-2 4 2 4H4"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  };
  // Categorías y listas conocidas → ícono (por nombre sin tildes).
  const BY_NAME = { comida: 'comida', mercado: 'mercado', transporte: 'transporte', casa: 'casa', hogar: 'casa', servicios: 'servicios', salud: 'salud', salidas: 'salidas', ropa: 'ropa', suscripciones: 'suscripciones', deudas: 'deudas', ahorro: 'ahorro', otros: 'otros', salario: 'salario', extra: 'extra', ventas: 'ventas', personal: 'personal', trabajo: 'trabajo', universidad: 'estudio', estudio: 'estudio', colegio: 'estudio', libros: 'libro', dinero: 'dinero', finanzas: 'dinero', viajes: 'viaje', viaje: 'viaje', familia: 'familia', ideas: 'ideas', gimnasio: 'gym', gym: 'gym', ejercicio: 'gym', musica: 'musica', programacion: 'codigo', codigo: 'codigo', regalos: 'regalo', mascotas: 'mascota', perro: 'mascota', gato: 'mascota', carro: 'carro', moto: 'carro', plantas: 'planta', jardin: 'planta', compras: 'mercado' };
  const plainName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  function iconFor(key, name) {
    if (key && P[key]) return key;
    const n = plainName(name);
    return BY_NAME[n] || BY_NAME[n.split(/\s+/)[0]] || 'bandera';
  }
  function svg(key) { return '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true">' + (P[key] || P.bandera) + '</svg>'; }
  // Ficha de color con ícono blanco (como los proyectos de Claude).
  function badge(key, color, size) {
    const s = document.createElement('span');
    s.className = 'ibadge' + (size ? ' ' + size : '');
    s.style.setProperty('--bc', color || '#0071E3');
    s.innerHTML = svg(key);
    return s;
  }
  root.ICONS = { P, keys: Object.keys(P), iconFor, svg, badge };
})(window);
