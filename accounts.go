package main

import (
	"net/http"
	"strings"
)

// Varias cuentas en el mismo navegador.
// mc_s guarda la sesión activa y mc_acc las demás sesiones abiertas en este
// navegador (ambas HttpOnly, así que la página nunca ve los tokens).

const accCookie = "mp_acc"
const maxAccounts = 5

func (a *App) setAccCookie(w http.ResponseWriter, toks []string) {
	c := &http.Cookie{Name: accCookie, Value: strings.Join(toks, "."), Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: a.cfg.SessionDays * 86400, Secure: a.cfg.SecureCookies}
	if len(toks) == 0 {
		c.MaxAge = -1
		c.Value = ""
	}
	http.SetCookie(w, c)
}

func otherTokens(r *http.Request) []string {
	c, err := r.Cookie(accCookie)
	if err != nil || c.Value == "" || len(c.Value) > 1000 {
		return nil
	}
	var out []string
	for _, t := range strings.Split(c.Value, ".") {
		if t != "" && len(t) <= 100 && len(out) < maxAccounts {
			out = append(out, t)
		}
	}
	return out
}

// sessionUser valida un token y devuelve el usuario si la sesión sigue viva.
func (a *App) sessionUser(tok string) (User, bool) {
	se, ok := a.store.SessionByHash(sha256hex(tok))
	if !ok {
		return User{}, false
	}
	u, ok := a.store.UserByID(se.UserID)
	maxIdle := int64(a.cfg.SessionDays) * 86400 * 1000
	if !ok || !u.Activo || nowMs()-se.Visto > maxIdle {
		return User{}, false
	}
	return u, true
}

// liveOthers limpia la lista: quita sesiones vencidas, repetidas y la activa.
func (a *App) liveOthers(r *http.Request, activeTok string, activeUID int64) ([]string, []User) {
	var toks []string
	var users []User
	seen := map[int64]bool{activeUID: activeUID != 0}
	for _, t := range otherTokens(r) {
		if t == activeTok {
			continue
		}
		u, ok := a.sessionUser(t)
		if !ok || seen[u.ID] {
			continue
		}
		seen[u.ID] = true
		toks = append(toks, t)
		users = append(users, u)
	}
	return toks, users
}

// keepPreviousOnLogin se llama antes de crear la sesión nueva: si había otra
// cuenta activa en este navegador, la guarda para poder volver a ella.
func (a *App) keepPreviousOnLogin(w http.ResponseWriter, r *http.Request, newUID int64) {
	old := a.requestToken(r)
	var oldUID int64
	if old != "" {
		if u, ok := a.sessionUser(old); ok {
			oldUID = u.ID
		} else {
			old = ""
		}
	}
	toks, users := a.liveOthers(r, old, oldUID)
	// Si ya había una sesión de esta misma cuenta, se cierra: queda solo la nueva.
	var keep []string
	for i, t := range toks {
		if users[i].ID == newUID {
			h := sha256hex(t)
			a.store.DeleteSessions(func(x *Session) bool { return x.TokenHash == h })
			continue
		}
		keep = append(keep, t)
	}
	if old != "" {
		if oldUID == newUID {
			h := sha256hex(old)
			a.store.DeleteSessions(func(x *Session) bool { return x.TokenHash == h })
		} else {
			keep = append([]string{old}, keep...)
		}
	}
	if len(keep) > maxAccounts-1 {
		keep = keep[:maxAccounts-1]
	}
	a.setAccCookie(w, keep)
}

func accountOut(u User, active bool) map[string]any {
	return map[string]any{"usuario": u.Username, "nombre": u.Nombre, "admin": u.IsAdmin, "activa": active}
}

func (a *App) accountRoutes(api *http.ServeMux) {
	api.HandleFunc("GET /api/cuentas", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		au := authOf(r)
		toks, users := a.liveOthers(r, a.requestToken(r), au.User.ID)
		a.setAccCookie(w, toks)
		list := []map[string]any{accountOut(au.User, true)}
		for _, u := range users {
			list = append(list, accountOut(u, false))
		}
		writeJSON(w, 200, map[string]any{"cuentas": list, "max": maxAccounts})
	}))

	api.HandleFunc("POST /api/cuentas/cambiar", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		want := strings.ToLower(clip(bStr(b, "usuario"), 64))
		au := authOf(r)
		cur := a.requestToken(r)
		toks, users := a.liveOthers(r, cur, au.User.ID)
		for i, u := range users {
			if strings.ToLower(u.Username) != want {
				continue
			}
			rest := append([]string{cur}, append(append([]string{}, toks[:i]...), toks[i+1:]...)...)
			a.setCookie(w, toks[i], a.cfg.SessionDays*86400)
			a.setAccCookie(w, rest)
			a.logEvent(u.ID, "cambio_cuenta", r, "desde @"+au.User.Username)
			writeJSON(w, 200, map[string]any{"usuario": publicUser(u)})
			return
		}
		jsonErr(w, 404, "Esa cuenta ya no tiene la sesión abierta en este dispositivo. Vuelve a entrar.")
	}))
}

// afterLogout pasa a la siguiente cuenta abierta, si hay. Devuelve su usuario.
func (a *App) afterLogout(w http.ResponseWriter, r *http.Request, all bool) string {
	toks, users := a.liveOthers(r, a.requestToken(r), 0)
	if all {
		for _, t := range toks {
			h := sha256hex(t)
			a.store.DeleteSessions(func(x *Session) bool { return x.TokenHash == h })
		}
		a.setAccCookie(w, nil)
		return ""
	}
	if len(toks) == 0 {
		a.setAccCookie(w, nil)
		return ""
	}
	a.setCookie(w, toks[0], a.cfg.SessionDays*86400)
	a.setAccCookie(w, toks[1:])
	return users[0].Username
}
