# Mis pendientes

Tareas y recordatorios para quien se le olvida todo: anotas en segundos (escribiendo o por voz), te avisa a la hora y **insiste hasta que lo hagas**.

- **Página:** GitHub Pages → `https://lucianomejia.github.io/mis-pendientes/` (se instala como app en celular, tablet y computador).
- **Monolito en Go:** API y datos en un servidor de Pterodactyl. Su raíz redirige a la página.
- Solo el administrador crea cuentas. Cada persona ve únicamente sus tareas.

## Qué hace

- **Anotar como hablas:** «mañana a las 8 pagar el arriendo», «en 20 minutos sacar la ropa», «todos los lunes a las 7 gimnasio», «el 5 de cada mes pagar la tarjeta», «urgente enviar el informe hoy a las 3», «comprar leche en la lista mercado». Funciona escrito o dictado.
- **Hoy, Próximas y Listas:** atrasadas, lo de hoy, lo que no tiene fecha y lo hecho hoy; los próximos días agrupados; listas con colores (Personal, Casa, Trabajo, Mercado… editables).
- **Avisos que insisten:** notificación a la hora; si no la marcas, vuelve cada 5, 10, 15, 30 o 60 minutos. Desde la notificación: **Hecha** o **En 10 min**, sin abrir la app.
- **Resumen de la mañana** con lo de hoy y lo atrasado, y horas de **no molestar**.
- **Tareas que se repiten** (diario, de lunes a viernes, semanal, mensual, anual), pasos (subtareas), prioridad, notas, posponer, deshacer.
- **«¿Qué tengo hoy?»** en voz alta.
- Seguridad: contraseñas con PBKDF2 (600 000 vueltas), PIN y bloqueo automático, sesiones que puedes cerrar a distancia, varias cuentas en el mismo equipo, registro de actividad.

## Tecnologías

Go 1.24 solo con la librería estándar · datos en archivos JSON (`data/`) con escritura atómica · Web Push propio (RFC 8291 + VAPID) · HTML, CSS y JavaScript sin frameworks · túnel https gratis de Cloudflare para que GitHub Pages llegue a la API.

## Montarlo

Sigue la [guía](docs/GUIA.md).

## Desarrollo

```bash
go test -race ./...
ADMIN_PASSWORD=ClaveSegura2026 go run .
```
