package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

/* ---------- utilidades JSON ---------- */

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func jsonErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// readBody lee el JSON (máx. 64 KB) en un mapa para poder saber qué campos vinieron.
func readBody(w http.ResponseWriter, r *http.Request) (map[string]json.RawMessage, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	m := map[string]json.RawMessage{}
	if r.ContentLength == 0 {
		return m, true
	}
	if err := json.NewDecoder(r.Body).Decode(&m); err != nil {
		if errors.Is(err, io.EOF) {
			return map[string]json.RawMessage{}, true
		}
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			jsonErr(w, http.StatusRequestEntityTooLarge, "Solicitud demasiado grande.")
		} else {
			jsonErr(w, http.StatusBadRequest, "JSON inválido.")
		}
		return nil, false
	}
	return m, true
}

func bStr(m map[string]json.RawMessage, k string) string {
	var s string
	if v, ok := m[k]; ok {
		json.Unmarshal(v, &s)
	}
	return s
}

func bNum(m map[string]json.RawMessage, k string) (float64, bool) {
	v, ok := m[k]
	if !ok {
		return 0, false
	}
	var f float64
	if err := json.Unmarshal(v, &f); err == nil {
		return f, true
	}
	var s string
	if err := json.Unmarshal(v, &s); err == nil {
		if f, err := strconv.ParseFloat(strings.TrimSpace(s), 64); err == nil {
			return f, true
		}
	}
	return math.NaN(), true
}

func bBool(m map[string]json.RawMessage, k string) (bool, bool) {
	v, ok := m[k]
	if !ok {
		return false, false
	}
	var b bool
	if err := json.Unmarshal(v, &b); err != nil {
		var f float64
		if json.Unmarshal(v, &f) == nil {
			return f != 0, true
		}
		var s string
		json.Unmarshal(v, &s)
		return s != "", true
	}
	return b, true
}

var dateRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func isDate(s string) bool {
	if !dateRe.MatchString(s) {
		return false
	}
	_, err := time.Parse("2006-01-02", s)
	return err == nil
}

/* ---------- formas públicas ---------- */

func publicUser(u User) map[string]any {
	return map[string]any{"id": u.ID, "usuario": u.Username, "nombre": u.Nombre, "admin": u.IsAdmin, "debeCambiarClave": u.MustChange, "tienePin": u.PinHash != ""}
}

/* ---------- rutas ---------- */

func (a *App) routes(mux *http.ServeMux) {
	api := http.NewServeMux()

	api.HandleFunc("POST /api/auth/login", a.login)
	api.HandleFunc("POST /api/auth/logout", a.logout)

	api.HandleFunc("GET /api/me", a.requireAuth(a.me))
	a.accountRoutes(api)
	api.HandleFunc("POST /api/me/clave", a.requireAuth(a.changePassword))
	api.HandleFunc("GET /api/ajustes", a.requireAuth(func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, ajustesOut(authOf(r).User.Ajustes)) }))
	api.HandleFunc("PUT /api/ajustes", a.requireAuth(a.putAjustes))

	a.taskRoutes(api)

	api.HandleFunc("PUT /api/pin", a.requireAuth(a.setPin))
	api.HandleFunc("POST /api/pin/verificar", a.requireAuth(a.verifyPin))
	api.HandleFunc("DELETE /api/pin", a.requireAuth(a.removePin))

	api.HandleFunc("GET /api/seguridad", a.requireAuth(a.security))
	api.HandleFunc("DELETE /api/sesiones/{id}", a.requireAuth(a.revokeSession))
	api.HandleFunc("DELETE /api/sesiones", a.requireAuth(a.revokeOthers))

	api.HandleFunc("POST /api/push/suscribir", a.requireAuth(a.pushSubscribe))
	api.HandleFunc("POST /api/push/desuscribir", a.requireAuth(a.pushUnsubscribe))
	api.HandleFunc("POST /api/push/prueba", a.requireAuth(a.pushTest))

	api.HandleFunc("GET /api/admin/usuarios", a.requireAdmin(a.adminUsers))
	api.HandleFunc("POST /api/admin/usuarios", a.requireAdmin(a.adminCreate))
	api.HandleFunc("PATCH /api/admin/usuarios/{id}", a.requireAdmin(a.adminPatch))
	api.HandleFunc("DELETE /api/admin/usuarios/{id}", a.requireAdmin(a.adminDelete))
	api.HandleFunc("GET /api/admin/actividad", a.requireAdmin(a.adminActivity))

	api.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { jsonErr(w, http.StatusNotFound, "No encontrado.") })

	mux.Handle("/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		defer func() {
			if rec := recover(); rec != nil {
				logf("Error interno: %v", rec)
				jsonErr(w, http.StatusInternalServerError, "Error interno.")
			}
		}()
		a.csrf(api).ServeHTTP(w, r)
	}))
}

/* ---------- autenticación ---------- */

func (a *App) login(w http.ResponseWriter, r *http.Request) {
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	username := clip(bStr(b, "usuario"), 64)
	password := bStr(b, "clave")
	if len(password) > 200 {
		password = password[:200]
	}
	ipKey, userKey := "ip:"+a.clientIP(r), "user:"+strings.ToLower(username)
	b1, t1 := a.limiter.Blocked(ipKey, 20, 15*time.Minute)
	b2, t2 := a.limiter.Blocked(userKey, 5, 15*time.Minute)
	if b1 || b2 {
		wait := max(t1, t2)
		min := int(math.Ceil(wait.Minutes()))
		jsonErr(w, http.StatusTooManyRequests, fmt.Sprintf("Demasiados intentos. Espera %d minuto%s.", min, map[bool]string{true: "", false: "s"}[min == 1]))
		return
	}
	u, found := a.store.UserByName(username)
	hash := dummyHash
	if found {
		hash = u.PassHash
	}
	if !verifySecret(password, hash) || !found || !u.Activo {
		a.limiter.Hit(ipKey, 20, 15*time.Minute)
		a.limiter.Hit(userKey, 5, 15*time.Minute)
		if found {
			a.logEvent(u.ID, "login_fail", r, "")
		} else {
			a.logEvent(0, "login_fail", r, "usuario: "+username)
		}
		jsonErr(w, http.StatusUnauthorized, "Usuario o contraseña incorrectos.")
		return
	}
	a.limiter.Clear(userKey)
	out := map[string]any{"usuario": publicUser(u)}
	if o := r.Header.Get("Origin"); o != "" && a.originAllowed(o) {
		// Página en otro dominio (GitHub Pages): ella guarda la sesión y la manda en Authorization.
		out["token"] = a.createSession(w, r, u.ID)
	} else {
		a.keepPreviousOnLogin(w, r, u.ID)
		a.createSession(w, r, u.ID)
	}
	a.logEvent(u.ID, "login_ok", r, "")
	writeJSON(w, 200, out)
}

func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	if au, ok := a.authFromRequest(r); ok {
		a.logEvent(au.User.ID, "logout", r, "")
	}
	all := r.URL.Query().Get("todas") == "1"
	a.destroySession(w, r)
	next := a.afterLogout(w, r, all)
	writeJSON(w, 200, map[string]any{"ok": true, "siguiente": next})
}

func (a *App) me(w http.ResponseWriter, r *http.Request) {
	u := authOf(r).User
	writeJSON(w, 200, map[string]any{"usuario": publicUser(u), "ajustes": ajustesOut(u.Ajustes), "pushKey": a.push.PublicKey()})
}

func (a *App) changePassword(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	key := fmt.Sprintf("pw:%d", au.User.ID)
	if bl, _ := a.limiter.Blocked(key, 5, 15*time.Minute); bl {
		jsonErr(w, http.StatusTooManyRequests, "Demasiados intentos. Espera unos minutos.")
		return
	}
	if !verifySecret(bStr(b, "actual"), au.User.PassHash) {
		a.limiter.Hit(key, 5, 15*time.Minute)
		jsonErr(w, http.StatusUnauthorized, "La contraseña actual no es correcta.")
		return
	}
	nueva := bStr(b, "nueva")
	if p := passwordProblem(nueva); p != "" {
		jsonErr(w, http.StatusBadRequest, p)
		return
	}
	h := hashSecret(nueva)
	a.store.UpdateUser(au.User.ID, func(u *User) { u.PassHash = h; u.MustChange = false })
	a.store.DeleteSessions(func(s *Session) bool { return s.UserID == au.User.ID && s.ID != au.Session.ID })
	a.logEvent(au.User.ID, "clave_cambiada", r, "")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

/* ---------- ajustes ---------- */

func (a *App) putAjustes(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	next := au.User.Ajustes
	hour := func(k string, min int) (int, bool, bool) {
		v, ok := bNum(b, k)
		if !ok {
			return 0, false, true
		}
		if math.IsNaN(v) || v != math.Trunc(v) || v < float64(min) || v > 23 {
			return 0, true, false
		}
		return int(v), true, true
	}
	if v, set, ok := hour("resumen", -1); !ok {
		jsonErr(w, 400, "Hora del resumen inválida.")
		return
	} else if set {
		next.Resumen = v
	}
	if v, ok := bNum(b, "insistir"); ok {
		iv := int(v)
		if v != float64(iv) || !validInsist(iv) {
			jsonErr(w, 400, "Intervalo inválido.")
			return
		}
		next.Insistir = iv
	}
	if raw, ok := b["silencio"]; ok {
		var sl [2]int
		if json.Unmarshal(raw, &sl) != nil || sl[0] < 0 || sl[0] > 23 || sl[1] < 0 || sl[1] > 23 {
			jsonErr(w, 400, "Horas de silencio inválidas.")
			return
		}
		next.Silencio = sl
	}
	if v, ok := bNum(b, "bloqueo"); ok {
		if iv := int(v); !(v == float64(iv) && (iv == 1 || iv == 5 || iv == 15 || iv == 60)) {
			jsonErr(w, 400, "Tiempo inválido.")
			return
		}
		next.Bloqueo = int(v)
	}
	if _, ok := b["zona"]; ok {
		z := clip(bStr(b, "zona"), 64)
		if _, err := time.LoadLocation(z); err != nil || z == "" {
			jsonErr(w, 400, "Zona horaria inválida.")
			return
		}
		next.Zona = z
	}
	if raw, ok := b["listas"]; ok {
		var ls []Lista
		if json.Unmarshal(raw, &ls) != nil || len(ls) > 30 {
			jsonErr(w, 400, "Listas inválidas.")
			return
		}
		seen := map[string]bool{}
		clean := []Lista{}
		for _, l := range ls {
			l.Nombre = clip(l.Nombre, 40)
			if l.Nombre == "" {
				continue
			}
			if l.ID == "" || len(l.ID) > 40 || seen[l.ID] {
				l.ID = randomToken(6)
			}
			if !hexColor.MatchString(l.Color) {
				l.Color = "#0071E3"
			}
			if !iconName.MatchString(l.Icono) {
				l.Icono = ""
			}
			seen[l.ID] = true
			clean = append(clean, l)
		}
		if len(clean) == 0 {
			clean = defaultListas()
		}
		next.Listas = clean
	}
	a.store.UpdateUser(au.User.ID, func(u *User) { u.Ajustes = next })
	writeJSON(w, 200, next)
}

/* ---------- PIN ---------- */

var pinRe = regexp.MustCompile(`^\d{4,6}$`)

func (a *App) setPin(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	pin := bStr(b, "pin")
	if !pinRe.MatchString(pin) {
		jsonErr(w, 400, "El PIN debe tener de 4 a 6 números.")
		return
	}
	h := hashSecret(pin)
	a.store.UpdateUser(au.User.ID, func(u *User) { u.PinHash = h })
	if au.User.PinHash != "" {
		a.logEvent(au.User.ID, "pin_cambiado", r, "")
	} else {
		a.logEvent(au.User.ID, "pin_activado", r, "")
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) verifyPin(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	if au.User.PinHash == "" {
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	key := fmt.Sprintf("pin:%d", au.User.ID)
	if bl, wait := a.limiter.Blocked(key, 5, 5*time.Minute); bl {
		jsonErr(w, 429, fmt.Sprintf("Demasiados intentos. Espera %d s.", int(math.Ceil(wait.Seconds()))))
		return
	}
	if !verifySecret(bStr(b, "pin"), au.User.PinHash) {
		a.logEvent(au.User.ID, "pin_fallido", r, "")
		if a.limiter.Hit(key, 5, 5*time.Minute) {
			// Tras 5 fallos se cierra la sesión: para volver hay que escribir la contraseña.
			a.store.DeleteSessions(func(s *Session) bool { return s.ID == au.Session.ID })
			a.logEvent(au.User.ID, "sesion_cerrada_por_pin", r, "")
			jsonErr(w, 401, "Demasiados intentos. Vuelve a iniciar sesión con tu contraseña.")
			return
		}
		jsonErr(w, 403, "PIN incorrecto.")
		return
	}
	a.limiter.Clear(key)
	a.logEvent(au.User.ID, "pin_ok", r, "")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) removePin(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	if !verifySecret(bStr(b, "clave"), au.User.PassHash) {
		jsonErr(w, 401, "La contraseña no es correcta.")
		return
	}
	a.store.UpdateUser(au.User.ID, func(u *User) { u.PinHash = "" })
	a.logEvent(au.User.ID, "pin_quitado", r, "")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

/* ---------- seguridad ---------- */

func (a *App) security(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	ses := []map[string]any{}
	for _, s := range a.store.UserSessions(au.User.ID) {
		ses = append(ses, map[string]any{"id": s.ID, "creado": s.Creado, "visto": s.Visto, "ip": s.IP, "dispositivo": s.Dispositivo, "actual": s.ID == au.Session.ID})
	}
	evs := []map[string]any{}
	for _, e := range a.store.Events(au.User.ID, 60) {
		evs = append(evs, map[string]any{"tipo": e.Tipo, "detalle": e.Detalle, "ip": e.IP, "dispositivo": e.Dispositivo, "t": e.T})
	}
	dev := []map[string]any{}
	for _, p := range a.store.UserPush(au.User.ID) {
		dev = append(dev, map[string]any{"dispositivo": p.Dispositivo, "creado": p.Creado})
	}
	writeJSON(w, 200, map[string]any{"sesiones": ses, "eventos": evs, "dispositivosPush": dev})
}

func (a *App) revokeSession(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if id == au.Session.ID {
		jsonErr(w, 400, "Para cerrar esta sesión usa «Salir».")
		return
	}
	n := a.store.DeleteSessions(func(s *Session) bool { return s.ID == id && s.UserID == au.User.ID })
	if n > 0 {
		a.logEvent(au.User.ID, "sesion_revocada", r, "")
	}
	writeJSON(w, 200, map[string]bool{"ok": n > 0})
}

func (a *App) revokeOthers(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	a.store.DeleteSessions(func(s *Session) bool { return s.UserID == au.User.ID && s.ID != au.Session.ID })
	a.logEvent(au.User.ID, "sesiones_cerradas", r, "")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

/* ---------- push ---------- */

func (a *App) pushSubscribe(w http.ResponseWriter, r *http.Request) {
	var sub struct {
		Endpoint string `json:"endpoint"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
	if err := json.NewDecoder(r.Body).Decode(&sub); err != nil {
		jsonErr(w, 400, "Suscripción inválida")
		return
	}
	if !strings.HasPrefix(sub.Endpoint, "https://") || len(sub.Endpoint) > 1000 || sub.Keys.P256dh == "" || len(sub.Keys.P256dh) > 200 || sub.Keys.Auth == "" || len(sub.Keys.Auth) > 100 {
		jsonErr(w, 400, "Suscripción inválida")
		return
	}
	a.store.PutPush(PushSub{UserID: authOf(r).User.ID, Endpoint: sub.Endpoint, P256dh: sub.Keys.P256dh, Auth: sub.Keys.Auth, Dispositivo: deviceName(r), Creado: nowMs()})
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) pushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	a.store.DeletePush(bStr(b, "endpoint"), authOf(r).User.ID)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) pushTest(w http.ResponseWriter, r *http.Request) {
	n := a.push.SendToUser(authOf(r).User.ID, "Así se verán tus avisos de Mis pendientes.", "prueba")
	writeJSON(w, 200, map[string]int{"enviados": n})
}

/* ---------- administración ---------- */

func (a *App) adminUsers(w http.ResponseWriter, r *http.Request) {
	out := []map[string]any{}
	for _, u := range a.store.ListUsers() {
		var last any
		if t := a.store.LastSeen(u.ID); t > 0 {
			last = t
		}
		out = append(out, map[string]any{"id": u.ID, "usuario": u.Username, "nombre": u.Nombre, "admin": u.IsAdmin, "activo": u.Activo, "creado": u.Creado, "ultimoAcceso": last, "pendientes": a.store.CountTareas(u.ID)})
	}
	writeJSON(w, 200, out)
}

func (a *App) adminCreate(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	usuario, nombre, clave := strings.TrimSpace(bStr(b, "usuario")), clip(bStr(b, "nombre"), 60), bStr(b, "clave")
	isAdmin, _ := bBool(b, "admin")
	if !usernameRe.MatchString(usuario) {
		jsonErr(w, 400, "El usuario debe tener de 3 a 32 caracteres: letras, números, punto, guion o guion bajo.")
		return
	}
	if p := passwordProblem(clave); p != "" {
		jsonErr(w, 400, p)
		return
	}
	id, err := a.store.CreateUser(User{Username: usuario, Nombre: nombre, PassHash: hashSecret(clave), IsAdmin: isAdmin, Activo: true, MustChange: true, Ajustes: defaultAjustes(a.cfg.Timezone)})
	if errors.Is(err, ErrExists) {
		jsonErr(w, 409, "Ese usuario ya existe.")
		return
	}
	if err != nil {
		jsonErr(w, 500, "No se pudo crear la cuenta.")
		return
	}
	a.logEvent(au.User.ID, "admin_crea_usuario", r, usuario)
	writeJSON(w, http.StatusCreated, map[string]int64{"id": id})
}

func (a *App) adminPatch(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	u, found := a.store.UserByID(id)
	if !found {
		jsonErr(w, 404, "No existe.")
		return
	}
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	activo, hasActivo := bBool(b, "activo")
	admin, hasAdmin := bBool(b, "admin")
	if id == au.User.ID && ((hasActivo && !activo) || (hasAdmin && !admin)) {
		jsonErr(w, 400, "No puedes desactivarte ni quitarte el rol de administrador a ti mismo.")
		return
	}
	_, hasClave := b["clave"]
	clave := bStr(b, "clave")
	if hasClave {
		if p := passwordProblem(clave); p != "" {
			jsonErr(w, 400, p)
			return
		}
	}
	var newHash string
	if hasClave {
		newHash = hashSecret(clave)
	}
	_, hasNombre := b["nombre"]
	a.store.UpdateUser(id, func(x *User) {
		if hasNombre {
			x.Nombre = clip(bStr(b, "nombre"), 60)
		}
		if hasActivo {
			x.Activo = activo
		}
		if hasAdmin {
			x.IsAdmin = admin
		}
		if hasClave {
			x.PassHash, x.MustChange, x.PinHash = newHash, true, ""
		}
	})
	if hasActivo {
		if !activo {
			a.store.DeleteSessions(func(s *Session) bool { return s.UserID == id })
			a.logEvent(au.User.ID, "admin_desactiva", r, u.Username)
		} else {
			a.logEvent(au.User.ID, "admin_activa", r, u.Username)
		}
	}
	if hasClave {
		a.store.DeleteSessions(func(s *Session) bool { return s.UserID == id })
		a.logEvent(au.User.ID, "admin_restablece_clave", r, u.Username)
		a.logEvent(id, "clave_restablecida_por_admin", r, "")
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) adminDelete(w http.ResponseWriter, r *http.Request) {
	au := authOf(r)
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if id == au.User.ID {
		jsonErr(w, 400, "No puedes borrar tu propia cuenta.")
		return
	}
	u, found := a.store.UserByID(id)
	if !found {
		jsonErr(w, 404, "No existe.")
		return
	}
	b, ok := readBody(w, r)
	if !ok {
		return
	}
	if strings.TrimSpace(bStr(b, "confirmar")) != u.Username {
		jsonErr(w, 400, "Escribe el nombre de usuario para confirmar.")
		return
	}
	a.store.DeleteUser(id)
	a.logEvent(au.User.ID, "admin_borra_usuario", r, u.Username)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) adminActivity(w http.ResponseWriter, r *http.Request) {
	names := map[int64]string{}
	for _, u := range a.store.ListUsers() {
		names[u.ID] = u.Username
	}
	out := []map[string]any{}
	for _, e := range a.store.Events(0, 200) {
		var user any
		if n, ok := names[e.UserID]; ok {
			user = n
		}
		out = append(out, map[string]any{"tipo": e.Tipo, "detalle": e.Detalle, "ip": e.IP, "dispositivo": e.Dispositivo, "t": e.T, "usuario": user})
	}
	writeJSON(w, 200, out)
}
