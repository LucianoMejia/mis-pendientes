package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

/*
Tareas y recordatorios.

Una tarea puede tener fecha y hora. A esa hora llega una notificación; si no la marcas como hecha,
la app insiste cada N minutos (según la tarea o tus ajustes) hasta que la hagas o la pospongas.
Las tareas que se repiten pasan solas a la siguiente fecha al marcarlas como hechas.
Cada mañana, a la hora del resumen, llega la lista de lo que tienes para hoy.
*/

type Subtarea struct {
	ID    string `json:"id"`
	Texto string `json:"texto"`
	Hecha bool   `json:"hecha"`
}

type Tarea struct {
	ID          string     `json:"id"`
	Titulo      string     `json:"titulo"`
	Notas       string     `json:"notas"`
	Lista       string     `json:"lista"`
	Prioridad   int        `json:"prioridad"`          // 0 normal, 1 importante, 2 urgente
	Fecha       string     `json:"fecha"`              // AAAA-MM-DD o vacío
	Hora        string     `json:"hora"`               // HH:MM o vacío (todo el día)
	Repetir     string     `json:"repetir"`            // "", diario, laborables, semanal, mensual, anual, dias (cada N días)
	CadaDias    int        `json:"cadaDias,omitempty"` // con repetir = dias: cada cuántos días (2 = día de por medio)
	Dias        []int      `json:"dias,omitempty"`     // con repetir = semanal: días de la semana (0 domingo … 6 sábado); vacío = el de la fecha
	Insistir    float64    `json:"insistir"`           // -1 = según ajustes, 0 = no, N = cada N minutos (0,5 = 30 segundos)
	Cada        int        `json:"cada,omitempty"`     // se repite cada N minutos dentro del día (0 = no)
	Desde       string     `json:"desde,omitempty"`    // HH:MM: primera vez del día cuando se repite cada N minutos
	Hasta       string     `json:"hasta,omitempty"`    // HH:MM: última vez posible del día
	Subtareas   []Subtarea `json:"subtareas"`
	Hecha       bool       `json:"hecha"`
	HechaEn     int64      `json:"hechaEn,omitempty"`
	Veces       int        `json:"veces,omitempty"`     // veces completada (tareas que se repiten)
	Pospuesta   int64      `json:"pospuesta,omitempty"` // próximo aviso si la pospusiste
	Avisado     int64      `json:"avisado,omitempty"`   // último aviso enviado
	Avisos      int        `json:"avisos,omitempty"`    // avisos enviados para esta vez
	Creado      int64      `json:"creado"`
	Actualizado int64      `json:"actualizado"`
	Borrado     int64      `json:"borrado,omitempty"`
}

var (
	hexColor  = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
	iconName  = regexp.MustCompile(`^[a-z]{1,20}$`)
	hhmm      = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)
	repetirOK = map[string]bool{"": true, "diario": true, "laborables": true, "semanal": true, "mensual": true, "anual": true, "dias": true}
)

func defaultListas() []Lista {
	return []Lista{
		{ID: "personal", Nombre: "Personal", Color: "#0071E3", Icono: "personal"},
		{ID: "casa", Nombre: "Casa", Color: "#FF9F0A", Icono: "casa"},
		{ID: "trabajo", Nombre: "Trabajo", Color: "#AF52DE", Icono: "trabajo"},
		{ID: "mercado", Nombre: "Mercado", Color: "#34C759", Icono: "mercado"},
	}
}

// validInsist acepta 0 (no insistir) o cualquier intervalo entre 30 segundos y 24 horas.
func validInsist(n float64) bool { return n == 0 || (n >= 0.5 && n <= 1440) }

// roundInsist deja el intervalo en pasos de medio minuto.
func roundInsist(n float64) float64 {
	if n < 0 {
		return -1
	}
	return float64(int(n*2+0.5)) / 2
}

func (a *App) userLoc(u User) *time.Location {
	if loc, err := time.LoadLocation(u.Ajustes.Zona); err == nil && u.Ajustes.Zona != "" {
		return loc
	}
	if loc, err := time.LoadLocation(a.cfg.Timezone); err == nil {
		return loc
	}
	return time.UTC
}

func (a *App) userNow(u User) time.Time { return time.Now().In(a.userLoc(u)) }

// dueAt es el momento del aviso: fecha y hora, o las 9:00 si es de todo el día.
func dueAt(t Tarea, loc *time.Location) (time.Time, bool) {
	if t.Fecha == "" {
		return time.Time{}, false
	}
	h := t.Hora
	if h == "" {
		h = "09:00"
	}
	d, err := time.ParseInLocation("2006-01-02 15:04", t.Fecha+" "+h, loc)
	return d, err == nil
}

// nextDate calcula la próxima fecha de una tarea que se repite, siempre después de hoy.
func nextDate(fecha, rep string, today time.Time, cadaDias int, dias []int) string {
	d, err := time.Parse("2006-01-02", fecha)
	if err != nil {
		d = today
	}
	day := d.Day()
	step := func(x time.Time, n int) time.Time {
		switch rep {
		case "diario":
			return x.AddDate(0, 0, 1)
		case "laborables":
			x = x.AddDate(0, 0, 1)
			for x.Weekday() == time.Saturday || x.Weekday() == time.Sunday {
				x = x.AddDate(0, 0, 1)
			}
			return x
		case "semanal":
			if len(dias) > 0 {
				for k := 1; k <= 7; k++ {
					if y := x.AddDate(0, 0, k); hasDay(dias, y.Weekday()) {
						return y
					}
				}
			}
			return x.AddDate(0, 0, 7)
		case "dias":
			return x.AddDate(0, 0, max(1, cadaDias))
		case "mensual":
			y, m, _ := x.Date()
			first := time.Date(y, m+time.Month(n), 1, 0, 0, 0, 0, time.UTC)
			last := first.AddDate(0, 1, -1).Day()
			return time.Date(first.Year(), first.Month(), min(day, last), 0, 0, 0, 0, time.UTC)
		case "anual":
			return x.AddDate(1, 0, 0)
		}
		return x.AddDate(0, 0, 1)
	}
	todayStr := today.Format("2006-01-02")
	next := d
	for i := 1; i < 5000; i++ {
		if rep == "mensual" {
			next = step(d, i)
		} else {
			next = step(next, i)
		}
		if next.Format("2006-01-02") > todayStr {
			break
		}
	}
	return next.Format("2006-01-02")
}

func (a *App) insistMinutes(u User, t Tarea) float64 {
	if t.Insistir >= 0 {
		return t.Insistir
	}
	return u.Ajustes.Insistir
}

func ajustesOut(aj Ajustes) Ajustes {
	if len(aj.Listas) == 0 {
		aj.Listas = defaultListas()
	}
	return aj
}

/* ---------- validación ---------- */

func validTarea(b map[string]json.RawMessage, base *Tarea) (Tarea, string) {
	t := Tarea{Insistir: -1, Subtareas: []Subtarea{}}
	if base != nil {
		t = *base
	}
	if _, ok := b["titulo"]; ok || base == nil {
		t.Titulo = clip(bStr(b, "titulo"), 200)
		if t.Titulo == "" {
			return t, "Escribe qué tienes que hacer."
		}
	}
	if _, ok := b["notas"]; ok {
		t.Notas = clip(bStr(b, "notas"), 2000)
	}
	if _, ok := b["lista"]; ok {
		t.Lista = clip(bStr(b, "lista"), 40)
	}
	if v, ok := bNum(b, "prioridad"); ok {
		if v != 0 && v != 1 && v != 2 {
			return t, "Prioridad inválida."
		}
		t.Prioridad = int(v)
	}
	if _, ok := b["fecha"]; ok {
		f := bStr(b, "fecha")
		if f != "" && !isDate(f) {
			return t, "Fecha inválida."
		}
		if f != t.Fecha {
			t.Avisado, t.Avisos, t.Pospuesta = 0, 0, 0
		}
		t.Fecha = f
	}
	if _, ok := b["hora"]; ok {
		h := bStr(b, "hora")
		if h != "" && !hhmm.MatchString(h) {
			return t, "Hora inválida."
		}
		if h != t.Hora {
			t.Avisado, t.Avisos, t.Pospuesta = 0, 0, 0
		}
		t.Hora = h
	}
	if t.Fecha == "" {
		t.Hora = ""
	}
	if _, ok := b["repetir"]; ok {
		rep := bStr(b, "repetir")
		if !repetirOK[rep] {
			return t, "Repetición inválida."
		}
		t.Repetir = rep
	}
	if v, ok := bNum(b, "cadaDias"); ok {
		if v < 0 || v > 365 {
			return t, "Cada cuántos días: de 1 a 365."
		}
		t.CadaDias = int(v + 0.5)
	}
	if raw, ok := b["dias"]; ok {
		var ds []int
		if string(raw) != "null" && (json.Unmarshal(raw, &ds) != nil || len(ds) > 7) {
			return t, "Días de la semana inválidos."
		}
		seen, clean := map[int]bool{}, []int{}
		for _, d := range ds {
			if d < 0 || d > 6 {
				return t, "Días de la semana inválidos."
			}
			if !seen[d] {
				seen[d] = true
				clean = append(clean, d)
			}
		}
		sort.Ints(clean)
		t.Dias = clean
	}
	if t.Repetir == "dias" && t.CadaDias < 1 {
		return t, "Di cada cuántos días se repite."
	}
	if t.Repetir == "dias" && t.CadaDias == 1 {
		t.Repetir = "diario"
	}
	if t.Repetir != "dias" {
		t.CadaDias = 0
	}
	if t.Repetir != "semanal" {
		t.Dias = nil
	}
	if t.Repetir == "semanal" && len(t.Dias) > 0 && t.Fecha != "" {
		// La primera fecha cae en uno de los días elegidos.
		if d, err := time.Parse("2006-01-02", t.Fecha); err == nil {
			for k := 0; k < 7 && !hasDay(t.Dias, d.Weekday()); k++ {
				d = d.AddDate(0, 0, 1)
			}
			t.Fecha = d.Format("2006-01-02")
		}
	}
	if v, ok := bNum(b, "cada"); ok {
		if v != 0 && (v < 1 || v > 720) {
			return t, "Intervalo de repetición inválido (de 1 minuto a 12 horas)."
		}
		t.Cada = int(v + 0.5)
	}
	for _, k := range []string{"desde", "hasta"} {
		if _, ok := b[k]; ok {
			h := bStr(b, k)
			if h != "" && !hhmm.MatchString(h) {
				return t, "Hora inválida."
			}
			if k == "desde" {
				t.Desde = h
			} else {
				t.Hasta = h
			}
		}
	}
	if t.Cada == 0 {
		t.Desde, t.Hasta = "", ""
	} else {
		if t.Desde == "" {
			t.Desde = "08:00"
			if t.Hora != "" && t.Hora < t.Desde {
				t.Desde = t.Hora
			}
		}
		if t.Hasta == "" {
			t.Hasta = "22:00"
		}
		if t.Hasta < t.Desde {
			return t, "La hora final tiene que ser después de la inicial."
		}
		if t.Fecha == "" {
			return t, "Para repetir, la tarea necesita una fecha."
		}
		if t.Hora == "" {
			t.Hora = t.Desde
		}
	}
	if t.Repetir != "" && t.Fecha == "" {
		return t, "Para repetir, la tarea necesita una fecha."
	}
	if v, ok := bNum(b, "insistir"); ok {
		if v != -1 && !validInsist(v) {
			return t, "Intervalo inválido."
		}
		t.Insistir = roundInsist(v)
	}
	if raw, ok := b["subtareas"]; ok {
		var st []Subtarea
		if json.Unmarshal(raw, &st) != nil || len(st) > 50 {
			return t, "Subtareas inválidas."
		}
		clean := []Subtarea{}
		for _, x := range st {
			x.Texto = clip(x.Texto, 200)
			if x.Texto == "" {
				continue
			}
			if x.ID == "" || len(x.ID) > 40 {
				x.ID = randomToken(6)
			}
			clean = append(clean, x)
		}
		t.Subtareas = clean
	}
	return t, ""
}

/* ---------- API ---------- */

func (a *App) taskRoutes(api *http.ServeMux) {
	a.histRoutes(api)
	api.HandleFunc("GET /api/tareas", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, a.store.ListTareas(authOf(r).User.ID, false))
	}))
	api.HandleFunc("POST /api/tareas", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		au := authOf(r)
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		if a.store.CountTareas(au.User.ID) >= 5000 {
			jsonErr(w, 400, "Tienes demasiadas tareas pendientes.")
			return
		}
		t, msg := validTarea(b, nil)
		if msg != "" {
			jsonErr(w, 400, msg)
			return
		}
		a.snapSlot(au.User, &t)
		t.ID, t.Creado, t.Actualizado = uuid4(), nowMs(), nowMs()
		if t.Lista == "" {
			t.Lista = ajustesOut(au.User.Ajustes).Listas[0].ID
		}
		if err := a.store.PutTarea(au.User.ID, t); err != nil {
			jsonErr(w, 500, "No se pudo guardar.")
			return
		}
		a.recordHist(au.User, "crea", t)
		writeJSON(w, http.StatusCreated, t)
	}))
	api.HandleFunc("PUT /api/tareas/{id}", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		au := authOf(r)
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		var msg string
		t, found, err := a.store.UpdateTarea(au.User.ID, r.PathValue("id"), false, func(t *Tarea) bool {
			nt, m := validTarea(b, t)
			if m != "" {
				msg = m
				return false
			}
			nt.Actualizado = nowMs()
			if nt.Cada != t.Cada || nt.Desde != t.Desde || nt.Hasta != t.Hasta || nt.Fecha != t.Fecha || nt.Hora != t.Hora || nt.Repetir != t.Repetir || nt.CadaDias != t.CadaDias {
				a.snapSlot(au.User, &nt)
			}
			*t = nt
			return true
		})
		switch {
		case msg != "":
			jsonErr(w, 400, msg)
		case !found:
			jsonErr(w, 404, "No existe esa tarea.")
		case err != nil:
			jsonErr(w, 500, "No se pudo guardar.")
		default:
			writeJSON(w, 200, t)
		}
	}))
	api.HandleFunc("POST /api/tareas/{id}/hecha", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		au := authOf(r)
		b, _ := readBody(w, r)
		hecha := true
		if v, ok := bBool(b, "hecha"); ok {
			hecha = v
		}
		t, found := a.complete(au.User, r.PathValue("id"), hecha)
		if !found {
			jsonErr(w, 404, "No existe esa tarea.")
			return
		}
		writeJSON(w, 200, t)
	}))
	api.HandleFunc("POST /api/tareas/{id}/posponer", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		au := authOf(r)
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		min, _ := bNum(b, "minutos")
		t, found := a.snooze(au.User, r.PathValue("id"), int(min))
		if !found {
			jsonErr(w, 404, "No existe esa tarea.")
			return
		}
		writeJSON(w, 200, t)
	}))
	api.HandleFunc("DELETE /api/tareas/{id}", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		t, found, _ := a.store.UpdateTarea(authOf(r).User.ID, r.PathValue("id"), false, func(t *Tarea) bool { t.Borrado = nowMs(); return true })
		if !found {
			jsonErr(w, 404, "No existe esa tarea.")
			return
		}
		writeJSON(w, 200, t)
	}))
	api.HandleFunc("POST /api/tareas/{id}/restaurar", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		t, found, _ := a.store.UpdateTarea(authOf(r).User.ID, r.PathValue("id"), true, func(t *Tarea) bool {
			if t.Borrado == 0 {
				return false
			}
			t.Borrado = 0
			return true
		})
		if !found {
			jsonErr(w, 404, "No se puede restaurar.")
			return
		}
		writeJSON(w, 200, t)
	}))
	api.HandleFunc("DELETE /api/hechas", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		uid := authOf(r).User.ID
		n := 0
		for _, t := range a.store.ListTareas(uid, false) {
			if t.Hecha {
				a.store.UpdateTarea(uid, t.ID, false, func(x *Tarea) bool { x.Borrado = nowMs(); return true })
				n++
			}
		}
		writeJSON(w, 200, map[string]int{"borradas": n})
	}))
	// Acciones desde la notificación (sin sesión: la firma del aviso basta y vence en 3 días).
	api.HandleFunc("POST /api/accion", func(w http.ResponseWriter, r *http.Request) {
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		uid, id, ok := a.checkActionToken(bStr(b, "token"))
		if !ok {
			jsonErr(w, 403, "Este aviso ya venció. Abre la app.")
			return
		}
		u, found := a.store.UserByID(uid)
		if !found || !u.Activo {
			jsonErr(w, 403, "Cuenta no disponible.")
			return
		}
		var t Tarea
		switch bStr(b, "accion") {
		case "hecha":
			t, found = a.complete(u, id, true)
		case "posponer":
			t, found = a.snooze(u, id, 10)
		case "posponer60":
			t, found = a.snooze(u, id, 60)
		default:
			jsonErr(w, 400, "Acción inválida.")
			return
		}
		if !found {
			jsonErr(w, 404, "Esa tarea ya no existe.")
			return
		}
		a.logEvent(uid, "accion_aviso", r, bStr(b, "accion")+": "+t.Titulo)
		writeJSON(w, 200, map[string]any{"ok": true, "titulo": t.Titulo})
	})
}

// complete marca la tarea. Si se repite, pasa a la próxima fecha en lugar de quedar hecha.
func (a *App) complete(u User, id string, hecha bool) (Tarea, bool) {
	if hecha {
		if before, ok := a.store.GetTarea(u.ID, id); ok && !before.Hecha {
			defer a.recordHist(u, "hecha", before)
		}
	}
	now := a.userNow(u)
	t, found, _ := a.store.UpdateTarea(u.ID, id, false, func(t *Tarea) bool {
		t.Actualizado = nowMs()
		t.Avisado, t.Avisos, t.Pospuesta = 0, 0, 0
		if !hecha {
			t.Hecha, t.HechaEn = false, 0
			return true
		}
		t.HechaEn = nowMs()
		t.Veces++
		if t.Cada > 0 && t.Fecha != "" {
			after := now
			if due, ok := dueAt(*t, now.Location()); ok && due.After(after) {
				after = due
			}
			if f, h, ok := nextSlot(*t, after, now.Location()); ok {
				t.Fecha, t.Hora, t.Hecha = f, h, false
				for i := range t.Subtareas {
					t.Subtareas[i].Hecha = false
				}
				return true
			}
			t.Hecha = true
			return true
		}
		if t.Repetir != "" && t.Fecha != "" {
			t.Fecha = nextDate(t.Fecha, t.Repetir, now, t.CadaDias, t.Dias)
			t.Hecha = false
			for i := range t.Subtareas {
				t.Subtareas[i].Hecha = false
			}
			return true
		}
		t.Hecha = true
		return true
	})
	return t, found
}

func (a *App) snooze(u User, id string, minutes int) (Tarea, bool) {
	if minutes < 1 || minutes > 7*24*60 {
		minutes = 10
	}
	t, found, _ := a.store.UpdateTarea(u.ID, id, false, func(t *Tarea) bool {
		if t.Hecha {
			return false
		}
		t.Pospuesta = time.Now().Add(time.Duration(minutes) * time.Minute).UnixMilli()
		t.Actualizado = nowMs()
		if t.Fecha == "" {
			p := time.UnixMilli(t.Pospuesta).In(a.userLoc(u))
			t.Fecha, t.Hora = p.Format("2006-01-02"), p.Format("15:04")
			t.Pospuesta = 0
			t.Avisado, t.Avisos = 0, 0
		}
		return true
	})
	return t, found
}

/* ---------- firma de acciones en las notificaciones ---------- */

func (a *App) actionKey() []byte {
	k := a.store.GetConfig("action_key")
	if k == "" {
		k = randomToken(32)
		a.store.SetConfig("action_key", k)
	}
	return []byte(k)
}

func (a *App) actionToken(uid int64, id string) string {
	exp := time.Now().Add(72 * time.Hour).Unix()
	msg := fmt.Sprintf("%d.%s.%d", uid, id, exp)
	m := hmac.New(sha256.New, a.actionKey())
	m.Write([]byte(msg))
	return base64.RawURLEncoding.EncodeToString([]byte(msg)) + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (a *App) checkActionToken(tok string) (int64, string, bool) {
	parts := strings.Split(tok, ".")
	if len(parts) != 2 || len(tok) > 400 {
		return 0, "", false
	}
	msg, err1 := base64.RawURLEncoding.DecodeString(parts[0])
	sig, err2 := base64.RawURLEncoding.DecodeString(parts[1])
	if err1 != nil || err2 != nil {
		return 0, "", false
	}
	m := hmac.New(sha256.New, a.actionKey())
	m.Write(msg)
	if !hmac.Equal(sig, m.Sum(nil)) {
		return 0, "", false
	}
	f := strings.Split(string(msg), ".")
	if len(f) != 3 {
		return 0, "", false
	}
	uid, _ := strconv.ParseInt(f[0], 10, 64)
	exp, _ := strconv.ParseInt(f[2], 10, 64)
	if time.Now().Unix() > exp {
		return 0, "", false
	}
	return uid, f[1], true
}

/* ---------- avisos ---------- */

// Insiste hasta 12 horas después de la hora de la tarea (o hasta que la marques o la pospongas).
const insistWindow = 12 * time.Hour

func quiet(aj Ajustes, h int) bool {
	a, b := aj.Silencio[0], aj.Silencio[1]
	if a == b {
		return false
	}
	if a < b {
		return h >= a && h < b
	}
	return h >= a || h < b
}

func (a *App) reminderTick() {
	for _, u := range a.store.ListUsers() {
		if u.Activo {
			a.rollIntervals(u, a.userNow(u))
		}
		if !u.Activo || len(a.store.UserPush(u.ID)) == 0 {
			continue
		}
		now := a.userNow(u)
		loc := now.Location()
		silent := quiet(u.Ajustes, now.Hour())
		tareas := a.store.ListTareas(u.ID, false)

		// Resumen de la mañana.
		if h := u.Ajustes.Resumen; h >= 0 && h <= 23 && now.Hour() == h {
			key := fmt.Sprintf("res_%d", u.ID)
			today := now.Format("2006-01-02")
			if a.store.GetConfig(key) != today {
				a.store.SetConfig(key, today)
				if body := morningSummary(tareas, today); body != "" {
					a.push.SendMsg(u.ID, PushMsg{Title: "Tu día", Body: body, Tag: "resumen"})
				}
			}
		}
		if silent {
			continue
		}
		for _, t := range tareas {
			if t.Hecha || t.Fecha == "" {
				continue
			}
			due, ok := dueAt(t, loc)
			if !ok {
				continue
			}
			next := due
			if t.Pospuesta > 0 {
				next = time.UnixMilli(t.Pospuesta)
			}
			if now.Before(next) {
				continue
			}
			first := t.Avisado < next.UnixMilli()
			every := a.insistMinutes(u, t)
			switch {
			case first:
				// No avisar de cosas viejas que se crearon ya vencidas.
				if now.Sub(next) > 6*time.Hour {
					continue
				}
			case every > 0 && now.Sub(next) <= insistWindow && now.Sub(time.UnixMilli(t.Avisado)) >= time.Duration(every*60*1000)*time.Millisecond-2*time.Second:
			default:
				continue
			}
			body := "Es hora."
			if t.Hora == "" {
				body = "Para hoy."
			}
			if !first {
				body = fmt.Sprintf("Sigue pendiente · aviso %d", t.Avisos+1)
			}
			if t.Prioridad == 2 {
				body = "Urgente · " + body
			}
			if n := len(t.Subtareas); n > 0 {
				done := 0
				for _, s := range t.Subtareas {
					if s.Hecha {
						done++
					}
				}
				body += fmt.Sprintf(" (%d de %d pasos)", done, n)
			}
			a.push.SendMsg(u.ID, PushMsg{Title: t.Titulo, Body: body, Tag: "t_" + t.ID, Token: a.actionToken(u.ID, t.ID), Acciones: []string{"hecha", "posponer"}, Insistir: !first})
			a.store.UpdateTarea(u.ID, t.ID, false, func(x *Tarea) bool {
				x.Avisado = time.Now().UnixMilli()
				x.Avisos++
				return true
			})
		}
	}
}

func morningSummary(ts []Tarea, today string) string {
	var hoy, vencidas []Tarea
	for _, t := range ts {
		if t.Hecha || t.Fecha == "" {
			continue
		}
		if t.Fecha == today {
			hoy = append(hoy, t)
		} else if t.Fecha < today {
			vencidas = append(vencidas, t)
		}
	}
	if len(hoy) == 0 && len(vencidas) == 0 {
		return ""
	}
	sort.Slice(hoy, func(i, j int) bool {
		if hoy[i].Hora == "" || hoy[j].Hora == "" {
			return hoy[i].Hora != ""
		}
		return hoy[i].Hora < hoy[j].Hora
	})
	var parts []string
	for i, t := range hoy {
		if i == 4 {
			parts = append(parts, fmt.Sprintf("y %d más", len(hoy)-4))
			break
		}
		s := t.Titulo
		if t.Hora != "" {
			s = t.Hora + " " + s
		}
		parts = append(parts, s)
	}
	out := ""
	if len(hoy) > 0 {
		out = fmt.Sprintf("Hoy tienes %d: %s.", len(hoy), strings.Join(parts, ", "))
	}
	if len(vencidas) > 0 {
		if out != "" {
			out += " "
		}
		out += fmt.Sprintf("Y %d atrasada%s.", len(vencidas), map[bool]string{true: "", false: "s"}[len(vencidas) == 1])
	}
	return out
}

// migrateInsist: el valor por defecto pasó de 10 minutos a 1 minuto. Se aplica una sola vez.
func (a *App) migrateInsist() {
	if a.store.GetConfig("mig_insist_1min") != "" {
		return
	}
	for _, u := range a.store.ListUsers() {
		if u.Ajustes.Insistir == 10 {
			a.store.UpdateUser(u.ID, func(x *User) { x.Ajustes.Insistir = 1 })
		}
	}
	a.store.SetConfig("mig_insist_1min", "1")
}

// dayAllowed dice si una tarea que se repite cae ese día (anchor es su fecha actual).
func hasDay(dias []int, w time.Weekday) bool {
	for _, d := range dias {
		if d == int(w) {
			return true
		}
	}
	return false
}

func dayAllowed(t Tarea, day, anchor time.Time) bool {
	switch t.Repetir {
	case "diario":
		return true
	case "laborables":
		return day.Weekday() != time.Saturday && day.Weekday() != time.Sunday
	case "semanal":
		if len(t.Dias) > 0 {
			return hasDay(t.Dias, day.Weekday())
		}
		return day.Weekday() == anchor.Weekday()
	case "dias":
		n := max(1, t.CadaDias)
		diff := int(day.Sub(anchor).Hours()/24 + 0.5)
		return diff >= 0 && diff%n == 0
	case "mensual":
		last := time.Date(day.Year(), day.Month()+1, 0, 0, 0, 0, 0, day.Location()).Day()
		return day.Day() == min(anchor.Day(), last)
	case "anual":
		return day.Month() == anchor.Month() && day.Day() == anchor.Day()
	}
	return day.Format("2006-01-02") == anchor.Format("2006-01-02") // sin repetir días: solo ese día
}

// nextSlot busca la próxima vez de una tarea «cada N minutos» estrictamente después de after.
// Devuelve false si ya no quedan (por ejemplo, era solo por hoy y pasó la hora final).
func nextSlot(t Tarea, after time.Time, loc *time.Location) (fecha, hora string, ok bool) {
	if t.Cada <= 0 || t.Fecha == "" {
		return "", "", false
	}
	anchor, err := time.ParseInLocation("2006-01-02", t.Fecha, loc)
	if err != nil {
		return "", "", false
	}
	parse := func(h string, def int) int {
		if x, err := time.Parse("15:04", h); err == nil {
			return x.Hour()*60 + x.Minute()
		}
		return def
	}
	from, to := parse(t.Desde, 8*60), parse(t.Hasta, 22*60)
	a := after.In(loc)
	day := time.Date(a.Year(), a.Month(), a.Day(), 0, 0, 0, 0, loc)
	if day.Before(anchor) {
		day = anchor
	}
	for i := 0; i < 800; i++ {
		d := day.AddDate(0, 0, i)
		if t.Repetir == "" && d.After(anchor) {
			return "", "", false
		}
		if !dayAllowed(t, d, anchor) {
			continue
		}
		for m := from; m <= to; m += t.Cada {
			at := time.Date(d.Year(), d.Month(), d.Day(), m/60, m%60, 0, 0, loc)
			if at.After(a) {
				return at.Format("2006-01-02"), at.Format("15:04"), true
			}
		}
	}
	return "", "", false
}

// rollIntervals pasa al siguiente turno las tareas «cada N minutos» cuyo turno ya pasó sin marcarlas,
// para que el aviso siguiente llegue a su hora en vez de insistir sobre uno viejo.
func (a *App) rollIntervals(u User, now time.Time) {
	loc := now.Location()
	for _, t := range a.store.ListTareas(u.ID, false) {
		if t.Hecha || t.Cada <= 0 {
			continue
		}
		due, ok := dueAt(t, loc)
		if !ok || now.Before(due.Add(time.Duration(t.Cada)*time.Minute)) || (t.Pospuesta > 0 && now.Before(time.UnixMilli(t.Pospuesta))) {
			continue
		}
		f, h, ok := nextSlot(t, now, loc)
		a.store.UpdateTarea(u.ID, t.ID, false, func(x *Tarea) bool {
			x.Avisado, x.Avisos, x.Pospuesta = 0, 0, 0
			if ok {
				x.Fecha, x.Hora = f, h
			} else {
				x.Hecha, x.HechaEn = true, nowMs()
			}
			return true
		})
	}
}

// snapSlot deja la hora de una tarea «cada N minutos» en su primer turno válido desde ahora
// (o desde el día elegido, si es más adelante): dentro de la franja y en un día que toca.
func (a *App) snapSlot(u User, t *Tarea) {
	if t.Cada <= 0 || t.Fecha == "" || t.Hecha {
		return
	}
	now := a.userNow(u)
	loc := now.Location()
	after := now
	if d, err := time.ParseInLocation("2006-01-02", t.Fecha, loc); err == nil && d.After(now) {
		after = d.Add(-time.Second)
	}
	if f, h, ok := nextSlot(*t, after, loc); ok {
		t.Fecha, t.Hora = f, h
		t.Avisado, t.Avisos, t.Pospuesta = 0, 0, 0
	}
}
