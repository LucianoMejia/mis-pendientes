# Guía para montar Mis pendientes

La página va en **GitHub Pages** y el **monolito (API y datos)** en un servidor de **Pterodactyl**. Es el mismo esquema que Mis cuentas: cada despliegue sube el ejecutable, el servidor abre un túnel https gratis de Cloudflare y GitHub publica la página apuntando a ese túnel.

Resumen:

1. Crea un servidor en el panel con el egg `pterodactyl/egg-mis-pendientes.json` (o el mismo egg de Go que usa Mis cuentas) y un puerto libre.
2. En GitHub → Settings → Secrets and variables → Actions:
   - Variables: `PTERO_URL` (ej. `https://game.luxurynodes.com`), `PTERO_SERVER_ID` (el id corto del servidor), `PTERO_ENABLED=true`.
   - Secreto: `PTERO_API_KEY` (llave de API de cliente del panel).
3. Settings → Pages → Source: **GitHub Actions**.
4. Haz push a `main`: se prueban, compilan y suben los cambios; el servidor se reinicia y la página se publica sola.
5. En la consola del panel verás la contraseña del administrador la primera vez (o define `ADMIN_PASSWORD`).

---

## 0. Lo que necesitas

- [ ] Un panel **Pterodactyl** (o Pelican) con acceso de **administrador** y al menos un nodo (Wings).
- [ ] Acceso a la **máquina del nodo** (SSH o terminal) para instalar el túnel del paso 5. Si no la tienes, usa la opción C del paso 5.
- [ ] Tu cuenta de **GitHub** con acceso a `LucianoMejia/mis-pendientes`.
- [ ] Saber si el nodo es **x86 (amd64)** o **ARM (arm64)**. Si no sabes, casi seguro es amd64.

No necesitas comprar un dominio: en el paso 5 hay tres opciones gratis.

Recursos del servidor: **256 MB de RAM**, **1 GB de disco** y **50% de CPU**.

---

## 1. Token de GitHub para que Pterodactyl descargue el código

El repositorio es **privado**, así que Pterodactyl necesita un token **solo de lectura** para compilar la app al instalar.

1. GitHub → tu foto → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Token name:** `pterodactyl-mis-pendientes` · **Expiration:** 1 año.
3. **Repository access:** *Only select repositories* → `LucianoMejia/mis-pendientes`.
4. **Repository permissions → Contents:** `Read-only`. Nada más.
5. **Generate token** y copia el valor (`github_pat_...`).

> Solo se usa al **instalar o reinstalar**. Las actualizaciones automáticas no lo necesitan.

---

## 2. Importar el egg en Pterodactyl (una sola vez)

1. En GitHub abre `pterodactyl/egg-mis-pendientes.json` → **Download raw file**.
2. Panel → **Admin** → **Nests** → (opcional: **Create New** → `Apps`).
3. **Import Egg** → elige el archivo → **Associated Nest:** `Apps` → **Import**.

---

## 3. Crear el servidor

Panel → **Admin** → **Servers** → **Create New**.

- **Server Name:** `Mis pendientes` · **Owner:** tu usuario.
- **Node** y **Default Allocation:** un puerto libre, por ejemplo `IP:8080`. **Anota la IP y el puerto**, los usarás en el paso 5.
- **Resources:** Memory `256` · Disk `1024` · CPU `50`.
- **Nest:** `Apps` · **Egg:** `Mis pendientes` · **Docker Image:** `Debian (ptero-eggs)`. Si tu panel es antiguo y no descarga la imagen, usa la de parkervcp.
- Deja **Skip Egg Install Script** sin marcar.

**Service Variables**

| Variable | Qué poner |
|---|---|
| Repositorio Git | `https://github.com/LucianoMejia/mis-pendientes` |
| Rama | `main` |
| Usuario de GitHub | `LucianoMejia` |
| Token de GitHub | el `github_pat_...` del paso 1 |
| Usuario administrador | `admin` (o el que prefieras) |
| Contraseña del administrador | 10 o más caracteres con letras y números (vacía = se genera y sale en la consola) |
| Dirección pública (https) | Déjala vacía por ahora; la llenas en el paso 5 |
| Detrás de un proxy | `true` |
| Contacto para notificaciones | `mailto:tu-correo@ejemplo.com` |
| Zona horaria | `America/Bogota` |

**Create Server**. La instalación compila la app desde GitHub y tarda de 1 a 3 minutos.

---

## 4. Primer arranque

**Console** → **Start**. Debes ver:

```
 Cuenta de administrador creada
   Usuario:    admin
[Mis pendientes] Versión … lista en el puerto 8080
[Mis pendientes] Escribe «ayuda» en esta consola para ver los comandos de administración.
```

Prueba rápida desde tu red: abre `http://IP:8080`. Debe aparecer la pantalla de inicio de sesión.

> Si dejaste la contraseña vacía, cópiala de la consola **ahora**: no se vuelve a mostrar.

---

## 5. Dirección https gratis

### Recomendado: GitHub Pages + túnel automático (sin dominio, sin cuentas extra)

Ya viene listo. En cada despliegue, el workflow deja en el servidor un archivo `deploy.env` con:

```
ALLOWED_ORIGINS=https://<tu-usuario>.github.io
TUNNEL=quick
```

Con eso el monolito descarga `cloudflared`, abre un túnel https gratis (`https://xxxx.trycloudflare.com`) y lo muestra en la consola («Dirección https pública de la API»). El workflow **Página en GitHub Pages** lee esa dirección y publica la página en `https://<tu-usuario>.github.io/mis-pendientes/`.

- La dirección del túnel cambia cuando el servidor se reinicia. Cada 10 minutos GitHub la revisa y, si cambió, vuelve a publicar la página sola (puedes forzarlo en Actions → Página en GitHub Pages → Run workflow).
- Desde Pages la sesión viaja en la cabecera `Authorization` y solo se acepta desde la dirección de `ALLOWED_ORIGINS`.
- Para apagarlo: variable de repositorio `TUNNEL=off`. Para usar tu propio dominio https en lugar del túnel: variable `API_URL=https://api.tudominio.com`.
- En la consola del panel, `tunel` muestra la dirección actual.

Si prefieres no usar Pages, estas son las otras opciones:

Sin https la app funciona, pero el navegador **no permite** notificaciones, instalarla como app ni usar el micrófono. Elige **una** opción:

| | A. Tailscale Funnel | B. Dominio gratis + Cloudflare Tunnel | C. DuckDNS + Nginx Proxy Manager |
|---|---|---|---|
| Dirección | `https://nodo.tu-tailnet.ts.net` | `https://miscuentas.dpdns.org` (eliges el nombre) | `https://miscuentas.duckdns.org` |
| Costo | Gratis | Gratis | Gratis |
| Abrir puertos | No | No | Sí (80 y 443) |
| Necesitas | Instalar Tailscale en el nodo | Cuenta de Cloudflare y Docker en el nodo | IP pública fija o casi fija y Docker |
| Dificultad | La más fácil | Media | Media |

> Freenom (.tk, .ml) ya no existe. Las opciones de esta tabla siguen activas.

### Opción A: Tailscale Funnel (la más fácil, sin dominio ni puertos)

Tailscale Funnel publica un puerto de tu máquina en internet con https y certificado automático, sin abrir puertos ni configurar DNS. La dirección queda así: `https://nombre-del-nodo.tu-tailnet.ts.net`.

1. Crea una cuenta gratis en [tailscale.com](https://tailscale.com).
2. En la **máquina del nodo**:
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   ```
   Abre el enlace que aparece e inicia sesión.
3. En la consola de Tailscale → **DNS**: deja activos **MagicDNS** y **HTTPS Certificates**, y activa **Funnel** (en cuentas nuevas los dos primeros ya vienen activos).
4. Publica el servidor de Pterodactyl (cambia IP y puerto por los del paso 3):
   ```bash
   sudo tailscale funnel --bg http://IP:8080
   ```
   El comando muestra la dirección pública, por ejemplo `https://nodo.tail1234.ts.net`. Puede tardar hasta 10 minutos en funcionar la primera vez.
5. Para revisarlo después: `tailscale funnel status`. Para apagarlo: `sudo tailscale funnel reset`.

> Si cambias el nombre de la máquina en Tailscale, cambia la dirección. Ponle un nombre claro desde la consola de Tailscale (**Machines → Edit machine name**) antes del paso 4.

### Opción B: dominio gratis + Cloudflare Tunnel (con nombre propio, sin puertos)

**B1. Pedir el dominio gratis**

[DigitalPlat FreeDomain](https://domain.digitalplat.org) es una organización sin ánimo de lucro que da dominios gratis como `.dpdns.org`, `.us.kg`, `.qzz.io` o `.xx.kg`.

1. Crea una cuenta en el panel `dash.domain.digitalplat.org`.
2. Busca un nombre libre, por ejemplo `miscuentas.dpdns.org`, y regístralo.
3. Déjalo abierto: en el punto B2 le pondrás los servidores de nombres (nameservers) de Cloudflare.

**B2. Llevarlo a Cloudflare (gratis)**

1. Crea una cuenta en [cloudflare.com](https://cloudflare.com) → **Add a domain** → escribe `miscuentas.dpdns.org` → plan **Free**.
2. Cloudflare te muestra **dos nameservers** (algo como `ana.ns.cloudflare.com` y `bob.ns.cloudflare.com`).
3. Ponlos en el dominio, en el panel de DigitalPlat, y guarda.
4. Espera a que Cloudflare marque el dominio como **Active** (minutos u horas).

**B3. Crear el túnel**

1. Cloudflare → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → **Cloudflared** → nombre `mis-pendientes`.
2. Copia el comando de **Docker** y ejecútalo en la máquina del nodo:
   ```bash
   docker run -d --restart unless-stopped --network host cloudflare/cloudflared:latest tunnel --no-autoupdate run --token TU_TOKEN
   ```
3. **Public Hostname:** deja **Subdomain** vacío, **Domain** `miscuentas.dpdns.org`, **Service** `HTTP`, URL `IP:8080`.
4. Guarda. En un minuto `https://miscuentas.dpdns.org` abre la app.

> Con Cloudflare puedes ir más lejos: en **Zero Trust → Access** crea una regla que solo deje pasar tu correo. Así nadie más llega siquiera a la pantalla de inicio de sesión.

### Opción C: DuckDNS + Nginx Proxy Manager (si no tienes acceso al nodo)

Requisitos: una máquina con IP pública (o un router con reenvío de puertos) donde abrir los puertos **80 y 443**, con Docker.

1. Entra a [duckdns.org](https://www.duckdns.org) con tu cuenta de Google o GitHub → crea `miscuentas` → apunta a tu IP pública. Copia tu **token**.
2. Instala Nginx Proxy Manager con Docker en esa máquina (puertos 80, 81 y 443) y entra a `http://IP:81`.
3. **SSL Certificates → Add SSL Certificate → Let's Encrypt** → dominio `miscuentas.duckdns.org` → activa **Use a DNS Challenge** → proveedor **DuckDNS** → pega el token → **Save**.
4. **Hosts → Proxy Hosts → Add Proxy Host:** dominio `miscuentas.duckdns.org`, esquema `http`, IP del nodo, puerto `8080`, **Block Common Exploits**. En la pestaña **SSL** elige el certificado del punto 3 y marca **Force SSL** y **HTTP/2**.

### Después de cualquier opción

1. Pterodactyl → tu servidor → **Startup** → **Dirección pública (https)** = la dirección que obtuviste (por ejemplo `https://nodo.tail1234.ts.net`), **sin `/` final**.
2. Confirma que **Detrás de un proxy** = `true`.
3. **Restart**. En la consola debe aparecer `lista en el puerto 8080 · https://tu-direccion`.
4. Abre `https://tu-direccion/salud`: debe responder `{"ok":true,…}` con candado.
5. (Recomendado) Con las opciones A y B, cierra en el firewall del nodo el acceso directo al puerto `8080` desde internet: el túnel no lo necesita.

---

## 6. Despliegue automático desde GitHub

Con esto, cada `git push` a `main` prueba, compila, publica un Release y **actualiza tu servidor solo**: página y API a la vez, porque son el mismo ejecutable.

1. **Llave de API del panel:** Panel (vista de usuario) → tu ícono → **API Credentials** → descripción `GitHub Actions` → **Create** → copia `ptlc_...`.
   > Para más seguridad, crea un usuario aparte del panel con acceso solo a este servidor (como subusuario con permisos de *File* y *Control*) y genera la llave con él.
2. **ID del servidor:** en la URL del panel, `…/server/1a2b3c4d` → `1a2b3c4d`.
3. `github.com/LucianoMejia/mis-pendientes` → **Settings** → **Secrets and variables** → **Actions**:

| Tipo | Nombre | Valor |
|---|---|---|
| Secret | `PTERO_API_KEY` | la llave de API del panel |
| Variable | `PTERO_URL` | `https://panel.tudominio.com` (sin `/` final), p. ej. `https://game.luxurynodes.com` |
| Variable | `PTERO_SERVER_ID` | `1a2b3c4d` |
| Variable | `PTERO_ENABLED` | `true` |
| Variable | `PTERO_ARCH` | solo si el nodo es ARM: `arm64` |

Funciona con **Pterodactyl** y con **Calagopus** (por ejemplo LuxuryNodes): el script `deploy/pterodactyl.sh` entiende las dos respuestas de la API.

4. **Actions** → **Probar, publicar y desplegar** → **Run workflow**. Deben salir en verde **pruebas → compilar → desplegar**, y en la consola de Pterodactyl verás la versión nueva.

> GitHub tiene que poder llegar a tu panel por internet. Si el panel solo está en una red privada, actualiza con **Settings → Reinstall Server** (vuelve a compilar desde GitHub y no borra `data/`).

---

## 7. Entrar y crear las cuentas

1. Abre tu dirección https → entra con el administrador.
2. **Ajustes:** cambia la contraseña si era temporal, activa el **PIN** y define tu **presupuesto**.
3. **Admin → Crear cuenta** para cada persona: usuario, nombre y **Generar** contraseña. Compártela por un medio privado; al entrar se le pedirá crear la suya.

Desde la consola de Pterodactyl también puedes usar `crear maria`.

**Para empezar a usarla:**
- Toca el **mes** en la barra de arriba para saltar a cualquier mes o año.
- En **Movimientos** usa la búsqueda y **Más filtros** (fechas, montos, orden). **Exportar esto** descarga solo lo filtrado.
- En **Créditos → Nuevo crédito** registra tus préstamos y tarjetas: con el monto, la tasa efectiva anual y el número de cuotas, la app calcula la cuota. Pon el **día de pago** para recibir avisos un día antes y el mismo día.

---

## 8. Instalarla en el celular, la tablet y el computador

La página se adapta sola a cada pantalla. Para tenerla como app:

**Android (Chrome):** abre tu dirección → menú ⋮ → **Instalar app** → ábrela desde el ícono → **Ajustes → Notificaciones en este equipo → Activar**.

**iPhone / iPad (Safari, iOS 16.4 o superior):** **Compartir → Agregar a pantalla de inicio** → ábrela **desde ese ícono** → **Ajustes → Notificaciones → Activar**.

**Computador (Chrome / Edge):** ícono de **Instalar** en la barra de direcciones → **Ajustes → Notificaciones → Activar**.

En **Ajustes**, el botón de notificaciones pasa a **Probar** y envía una de ejemplo.

---

## 9. Mantenimiento

**Comandos en la consola de Pterodactyl**

| Comando | Qué hace |
|---|---|
| `ayuda` | Lista de comandos |
| `usuarios` | Cuentas existentes |
| `crear <usuario> [admin]` | Crea una cuenta con contraseña temporal |
| `clave <usuario>` | Nueva contraseña temporal (y quita el PIN) |
| `desactivar <usuario>` / `activar <usuario>` | Bloquea o permite el acceso |
| `sesiones` | Quién tiene sesión abierta y desde dónde |
| `version` | Versión instalada |

**Copias de seguridad:** Panel → **Schedules** → tarea diaria (por ejemplo a las 3:00) con la acción **Create Backup**. Todos los datos están en `data/`. Para restaurar: **Stop**, restaura el backup, **Start**.

**Actualizar:** automático con cada push (paso 6), o manual con **Settings → Reinstall Server** (no borra `data/`).

**Renovar el token de GitHub:** cuando venza, crea uno nuevo (paso 1) y cámbialo en **Startup**. Solo se usa al reinstalar.

---

## 10. Solución de problemas

| Síntoma | Qué revisar |
|---|---|
| La instalación falla en `git clone` | Token vencido o sin *Contents: Read-only* sobre el repositorio; usuario mal escrito. |
| El servidor queda en «Starting» | Mira la consola: «No se pudo abrir el puerto» = asignación ocupada. Cambia la asignación. |
| `cannot execute binary file` | El nodo es ARM: pon `PTERO_ARCH=arm64` en GitHub o usa **Reinstall**. |
| La dirección https no abre | Opción A: `tailscale funnel status` y espera hasta 10 minutos la primera vez. Opción B: el dominio debe estar **Active** en Cloudflare y el contenedor de cloudflared en marcha. Opción C: puertos 80 y 443 abiertos hacia Nginx Proxy Manager. En todas: la IP y el puerto deben ser los de la asignación. |
| «Origen no permitido» al iniciar sesión | La **Dirección pública** no coincide con la que usas en el navegador. Debe ser exactamente igual, con `https://` y sin `/` final. |
| No sale la opción de instalar o de notificaciones | Estás entrando por `http://` o por la IP. Usa la dirección `https://`. |
| En iPhone no llegan notificaciones | Agrégala a la pantalla de inicio y ábrela desde ese ícono (iOS 16.4 o superior). |
| En la actividad aparece siempre la misma IP | **Detrás de un proxy** = `true` y reinicia. |
| El despliegue falla con 401 o 403 | `PTERO_API_KEY` o `PTERO_SERVER_ID` incorrectos; `PTERO_URL` con `/` al final. |
| El despliegue falla en «Subir» | GitHub no llega a tu panel o a Wings. Usa **Reinstall** para actualizar. |
| Olvidé la contraseña del administrador | Consola: `clave admin`. |
| Alguien olvidó su PIN | En la pantalla del PIN, **Salir** y entrar con su contraseña; desde **Ajustes** puede cambiarlo o quitarlo. |

---

## 11. Lista de verificación final

- [ ] `https://tu-direccion/salud` responde con candado.
- [ ] Entré como administrador, cambié la contraseña y activé el PIN.
- [ ] Notificaciones activadas en el celular y **Probar** funcionó.
- [ ] Creé las cuentas de las demás personas.
- [ ] GitHub Actions en verde con el paso **desplegar**.
- [ ] Backup diario programado en el panel.
- [ ] Puerto directo cerrado en el firewall (opciones A y B).
