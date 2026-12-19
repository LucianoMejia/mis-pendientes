// Pruebas del intérprete de frases. Ejecuta: node tests/frases.test.js
const { parse } = require('../public/parse.js');
const now = new Date(2026, 11, 18, 19, 40); // viernes 18 de diciembre de 2026, 7:40 p. m.
const L = [{ id: 'personal', nombre: 'Personal' }, { id: 'casa', nombre: 'Casa' }, { id: 'trabajo', nombre: 'Trabajo' }, { id: 'mercado', nombre: 'Mercado' }, { id: 'u', nombre: 'Universidad' }];
// cleanSpeech viene de app.js; aquí se copia su lógica básica para los números dichos con palabras.
const NUMWORDS = { cero: 0, uno: 1, una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50 };
const plainW = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const cleanSpeech = (t) => String(t).replace(/\b(a las?|las|el|en|de)\s+([a-záéíóúñ]+)\b/gi, (m, pre, w) => { const a = NUMWORDS[plainW(w)]; return a == null || (a === 1 && /^(en|de|el)$/i.test(pre)) ? m : pre + ' ' + a; });
const C = [ // [frase, esperado parcial]
 ['mañana a las 7 de la mañana ir al gimnasio',{t:'Ir al gimnasio',f:'2026-12-19',h:'07:00'}],
 ['ir al gimnasio mañana temprano',{t:'Ir al gimnasio',f:'2026-12-19',h:'07:00'}],
 ['llamar a juan en la tarde',{t:'Llamar a juan',h:'15:00'}],
 ['comprar pan al salir del trabajo',{t:'Comprar pan',h:'18:00'}],
 ['recoger a los niños del colegio todos los días a las 3',{t:'Recoger a los niños del colegio',rep:'diario',h:'15:00'}],
 ['pagar netflix el 15 de cada mes',{t:'Pagar netflix',rep:'mensual',f:'2026-12-15'.replace('2026-12-15','2027-01-15')}],
 ['cumpleaños de mi mamá el 3 de febrero cada año',{t:'Cumpleaños de mi mamá',rep:'anual',f:'2027-02-03'}],
 ['reunión con el jefe el próximo lunes a las 9 y media',{t:'Reunión con el jefe',f:'2026-12-21',h:'09:30'}],
 ['la próxima semana llevar el carro al taller',{t:'Llevar el carro al taller',f:'2026-12-21'}],
 ['dentro de una hora sacar la ropa',{t:'Sacar la ropa',f:'2026-12-18',h:'20:40'}],
 ['en 15 minutos apagar la estufa',{t:'Apagar la estufa',h:'19:55'}],
 ['a las 22:30 tomar el medicamento',{t:'Tomar el medicamento',f:'2026-12-18',h:'22:30'}],
 ['a mediodía almorzar con ana',{t:'Almorzar con ana',h:'12:00',f:'2026-12-19'}],
 ['el 24 a las 8 de la noche cena de navidad',{t:'Cena de navidad',f:'2026-12-24',h:'20:00'}],
 ['estudiar para el parcial el martes en la lista universidad',{t:'Estudiar para el parcial',l:'u',f:'2026-12-22'}],
 ['comprar leche huevos y pan en mercado',{t:'Comprar leche huevos y pan',l:'mercado'}],
 ['urgente renovar el pasaporte antes del viernes',{t:'Renovar el pasaporte',p:2}],
 ['pasear al perro todos los días a las 6 de la tarde sin insistir',{t:'Pasear al perro',rep:'diario',h:'18:00',i:0}],
 ['hacer la tarea de inglés hoy a las ocho',{t:'Hacer la tarea de inglés',h:'20:00',f:'2026-12-18'}],
 ['el sábado en la mañana lavar el carro',{t:'Lavar el carro',f:'2026-12-19',h:'08:00'}],
 ['esta tarde llamar al banco',{t:'Llamar al banco',f:'2026-12-18'}],
 ['el fin de semana organizar el closet',{t:'Organizar el closet',f:'2026-12-19'}],
 ['a fin de mes pagar la tarjeta',{t:'Pagar la tarjeta',f:'2026-12-31'}],
 ['el próximo mes renovar el soat',{t:'Renovar el soat',f:'2027-01-01'}],
 ['dentro de 3 días devolver el libro',{t:'Devolver el libro',f:'2026-12-21'}],
 ['el viernes que viene cita con el dentista a las 4',{t:'Cita con el dentista',f:'2026-12-25',h:'16:00'}],
 ['recuérdame en 2 horas revisar el horno',{t:'Revisar el horno',h:'21:40'}],
 ['tomar agua cada 30 minutos',{t:'Tomar agua',c:30,h:'19:45',hh:'23:59'}],
 ['tomar agua cada 30 minutos todos los días',{t:'Tomar agua',c:30,rep:'diario',h:'20:00',dd:'08:00',hh:'22:00'}],
 ['estirar cada hora de 8 a 6 de lunes a viernes',{t:'Estirar',c:60,rep:'laborables',f:'2026-12-21',h:'08:00',dd:'08:00',hh:'18:00'}],
 ['caminar cada hora y media todos los días desde las 7',{t:'Caminar',c:90,rep:'diario',dd:'07:00',f:'2026-12-18',h:'20:30'}],
 ['revisar el correo cada 2 horas desde las 9 hasta las 5 de la tarde',{t:'Revisar el correo',c:120,dd:'09:00',hh:'17:00',f:'2026-12-19',h:'09:00'}],
 ['cada media hora revisar el arroz',{t:'Revisar el arroz',c:30}],
 ['regar las matas todos los lunes cada 3 horas de 6 a 12',{t:'Regar las matas',rep:'semanal',c:180,f:'2026-12-21',h:'06:00',hh:'12:00'}],
 ['que me insista cada 3 minutos llamar a mamá',{t:'Llamar a mamá',i:3,c:0}],
 ['tomar agua cada 30 minutos cada 2 días',{t:'Tomar agua',c:30,rep:'dias',cd:2,f:'2026-12-18',h:'20:00'}],
 ['tomar la pastilla cada 8 horas día de por medio',{t:'Tomar la pastilla',c:480,rep:'dias',cd:2}],
 ['estirar cada 2 horas los lunes, miércoles y viernes de 8 a 6',{t:'Estirar',c:120,rep:'semanal',ds:'1,3,5',f:'2026-12-21',h:'08:00',hh:'18:00'}],
 ['regar las matas cada 3 días a las 7 de la mañana',{t:'Regar las matas',rep:'dias',cd:3,f:'2026-12-19',h:'07:00'}],
 ['ir al gym los martes y jueves a las 6 de la tarde',{t:'Ir al gym',rep:'semanal',ds:'2,4',f:'2026-12-22',h:'18:00'}],
 ['sacar la basura los lunes miércoles y viernes a las 7 de la noche',{t:'Sacar la basura',rep:'semanal',ds:'1,3,5',f:'2026-12-21',h:'19:00'}],
 ['limpiar el baño cada 2 semanas',{t:'Limpiar el baño',rep:'dias',cd:14}],
 ['revisar el correo cada hora cada tercer día de 9 a 5',{t:'Revisar el correo',c:60,rep:'dias',cd:3,dd:'09:00',hh:'17:00'}],
 ['mañana a primera hora llamar al cliente',{t:'Llamar al cliente',f:'2026-12-19',h:'08:00'}],
 ['antes de dormir apagar las luces',{t:'Apagar las luces',h:'22:00'}],
 ['ir al médico pasado mañana a las 11',{t:'Ir al médico',f:'2026-12-20',h:'11:00'}],
 ['el lunes 4 de enero volver al trabajo',{t:'Volver al trabajo',f:'2027-01-04'}],
 ['hoy en la noche ver la película',{t:'Ver la película',f:'2026-12-18',h:'20:00'}],
 ['ver la serie la casa de papel el sábado',{t:'Ver la serie la casa de papel',f:'2026-12-19',l:''}],
 ['limpiar la casa',{t:'Limpiar la casa',l:''}],
 ['comprar 2 libras de arroz',{t:'Comprar 2 libras de arroz',f:''}],
 ['leer cien años de soledad todas las noches a las 10',{t:'Leer cien años de soledad',rep:'diario',h:'22:00'}],
 ['llamar a la tía rosa el martes en la mañana',{t:'Llamar a la tía rosa',f:'2026-12-22',h:'08:00'}],
 ['pagar los servicios públicos hasta el 10',{t:'Pagar los servicios públicos',f:'2027-01-10'}],
 ['enviar el correo a las tres y cuarto',{t:'Enviar el correo',h:'15:15'}],
 ['el jueves a las 2 de la tarde entregar el proyecto es importante',{t:'Entregar el proyecto',f:'2026-12-24',h:'14:00',p:1}],
 ['ir a votar el domingo temprano',{t:'Ir a votar',f:'2026-12-20',h:'07:00'}],
 ['mañana por la tarde recoger los exámenes',{t:'Recoger los exámenes',f:'2026-12-19',h:'15:00'}],
 ['hoy a las 9 y 45 de la noche llamar a pedro',{t:'Llamar a pedro',h:'21:45'}],
 ['programa una alarma para las 5 y media de la mañana',{t:'Alarma',h:'05:30'}],
 ['agrega comprar regalo para ana a la lista personal',{t:'Comprar regalo para ana',l:'personal'}],
 ['tengo cita con el abogado el 28 a las 11',{t:'Cita con el abogado',f:'2026-12-28',h:'11:00'}],
 ['recordarme cada lunes sacar el reciclaje',{t:'Sacar el reciclaje',rep:'semanal',f:'2026-12-21'}],
 ['estudiar inglés de lunes a viernes a las 7 de la noche',{t:'Estudiar inglés',rep:'laborables',h:'19:00'}],
 ['el próximo año renovar el pasaporte',{t:'Renovar el pasaporte',f:'2027-01-01'}],
 ['el año que viene viajar a Japón',{t:'Viajar a Japón',f:'2027-01-01'}],
 ['en 2 años terminar la carrera',{t:'Terminar la carrera',f:'2028-12-18'}],
 ['dentro de un mes revisar el seguro',{t:'Revisar el seguro',f:'2027-01-18'}],
 ['en 3 meses cambiar el aceite',{t:'Cambiar el aceite',f:'2027-03-18'}],
 ['en el año 2030 comprar una casa',{t:'Comprar una casa',f:'2030-01-01'}],
 ['la próxima década aprender piano',{t:'Aprender piano',f:'2030-01-01'}],
 ['el próximo siglo abrir la cápsula del tiempo',{t:'Abrir la cápsula del tiempo',f:'2101-01-01'}],
 ['el próximo milenio celebrar',{t:'Celebrar',f:'3001-01-01'}],
 ['en mil años revisar esto',{t:'Revisar esto',f:'3026-12-18'}],
 ['el 15 de marzo del próximo año declarar renta',{t:'Declarar renta',f:'2027-03-15'}],
 ['en enero pagar el predial',{t:'Pagar el predial',f:'2027-01-01'}],
 ['en junio vacaciones',{t:'Vacaciones',f:'2027-06-01'}]];
let ok = 0;
for (const [s, e] of C) {
  const r = parse(cleanSpeech(s), now, L);
  const got = { t: r.titulo, f: r.fecha, h: r.hora, rep: r.repetir, p: r.prioridad, l: r.lista, i: r.insistir, c: r.cada, dd: r.desde, hh: r.hasta, cd: r.cadaDias, ds: r.dias.join() };
  const bad = Object.entries(e).filter(([k, v]) => got[k] !== v);
  if (!bad.length) ok++; else console.log('✗', s, '\n   esperaba', JSON.stringify(e), '\n   obtuvo  ', JSON.stringify(got));
}
console.log(ok + '/' + C.length + ' frases bien entendidas');
if (ok !== C.length) process.exit(1);
