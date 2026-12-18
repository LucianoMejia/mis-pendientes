package main

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

/* ---------- contraseñas y PIN: PBKDF2-SHA256 (librería estándar de Go) ---------- */

var pbkdfIter = 600_000 // OWASP recomienda 600.000 para PBKDF2-SHA256

func hashSecret(secret string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	key, _ := pbkdf2.Key(sha256.New, secret, salt, pbkdfIter, 32)
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", pbkdfIter, base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key))
}

func verifySecret(secret, stored string) bool {
	parts := strings.Split(stored, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2-sha256" {
		return false
	}
	iter, err := strconv.Atoi(parts[1])
	if err != nil || iter < 1000 || iter > 10_000_000 {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[2])
	want, err2 := base64.RawStdEncoding.DecodeString(parts[3])
	if err1 != nil || err2 != nil {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, secret, salt, iter, len(want))
	return err == nil && subtle.ConstantTimeCompare(got, want) == 1
}

// Hash falso para igualar tiempos cuando el usuario no existe.
var dummyHash = hashSecret("sin-usuario-" + randomToken(8))

func passwordProblem(pw string) string {
	if len([]rune(pw)) < 10 {
		return "La contraseña debe tener al menos 10 caracteres."
	}
	if len(pw) > 200 {
		return "La contraseña es demasiado larga."
	}
	var letter, digit bool
	for _, r := range pw {
		if unicode.IsLetter(r) {
			letter = true
		}
		if unicode.IsDigit(r) {
			digit = true
		}
	}
	if !letter || !digit {
		return "Usa letras y números en la contraseña."
	}
	return ""
}

var usernameRe = regexp.MustCompile(`^[A-Za-z0-9._-]{3,32}$`)

func randomToken(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func tempPassword() string {
	const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	b := make([]byte, 12)
	rand.Read(b)
	out := make([]byte, 12)
	for i := range b {
		out[i] = a[int(b[i])%len(a)]
	}
	return string(out[:10]) + strconv.Itoa(int(b[10])%10) + "k"
}

func sha256hex(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

func uuid4() string {
	b := make([]byte, 16)
	rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

/* ---------- datos del cliente ---------- */

func (a *App) clientIP(r *http.Request) string {
	if a.cfg.TrustProxy || (a.cfg.Tunnel == "quick" && isLoopback(r.RemoteAddr)) {
		if v := r.Header.Get("CF-Connecting-IP"); v != "" {
			return trimIP(v)
		}
		if v := r.Header.Get("X-Forwarded-For"); v != "" {
			return trimIP(strings.Split(v, ",")[0])
		}
		if v := r.Header.Get("X-Real-IP"); v != "" {
			return trimIP(v)
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return trimIP(host)
}

func isLoopback(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		host = addr
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func trimIP(s string) string {
	s = strings.TrimPrefix(strings.TrimSpace(s), "::ffff:")
	if len(s) > 64 {
		s = s[:64]
	}
	return s
}

func deviceName(r *http.Request) string {
	u := r.UserAgent()
	has := func(x string) bool { return strings.Contains(u, x) }
	os := "Otro equipo"
	switch {
	case has("iPhone"):
		os = "iPhone"
	case has("iPad"):
		os = "iPad"
	case has("Android") && has("Mobile"):
		os = "Android"
	case has("Android"):
		os = "Tablet Android"
	case has("Mac OS X"):
		os = "Mac"
	case has("Windows"):
		os = "Windows"
	case has("Linux"):
		os = "Linux"
	}
	br := ""
	switch {
	case has("Edg/"):
		br = "Edge"
	case has("OPR/"):
		br = "Opera"
	case has("Chrome/"):
		br = "Chrome"
	case has("Firefox/"):
		br = "Firefox"
	case has("Safari/"):
		br = "Safari"
	}
	if br == "" {
		return os
	}
	return os + " · " + br
}

func (a *App) logEvent(uid int64, tipo string, r *http.Request, detalle string) {
	e := Event{UserID: uid, Tipo: tipo, Detalle: clip(detalle, 300)}
	if r != nil {
		e.IP = a.clientIP(r)
		e.Dispositivo = deviceName(r)
	}
	a.store.AddEvent(e)
}

/* ---------- límite de intentos (en memoria) ---------- */

type bucket struct {
	n     int
	reset time.Time
}

type Limiter struct {
	mu sync.Mutex
	m  map[string]*bucket
}

func NewLimiter() *Limiter {
	l := &Limiter{m: map[string]*bucket{}}
	go func() {
		for range time.Tick(5 * time.Minute) {
			l.mu.Lock()
			for k, b := range l.m {
				if time.Now().After(b.reset) {
					delete(l.m, k)
				}
			}
			l.mu.Unlock()
		}
	}()
	return l
}

func (l *Limiter) get(key string, window time.Duration) *bucket {
	b, ok := l.m[key]
	if !ok || time.Now().After(b.reset) {
		b = &bucket{reset: time.Now().Add(window)}
		l.m[key] = b
	}
	return b
}

// Blocked dice si la clave llegó al máximo y cuánto falta para liberarse.
func (l *Limiter) Blocked(key string, max int, window time.Duration) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	b := l.get(key, window)
	return b.n >= max, time.Until(b.reset)
}

// Hit suma un intento y dice si quedó bloqueada.
func (l *Limiter) Hit(key string, max int, window time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	b := l.get(key, window)
	b.n++
	return b.n >= max
}

func (l *Limiter) Clear(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.m, key)
}

/* ---------- sesiones ---------- */

const cookieName = "mp_s"

type ctxKey int

const ctxAuth ctxKey = 1

type Auth struct {
	User    User
	Session Session
}

func (a *App) setCookie(w http.ResponseWriter, value string, maxAge int) {
	c := &http.Cookie{Name: cookieName, Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: maxAge, Secure: a.cfg.SecureCookies}
	if maxAge == 0 {
		c.MaxAge = -1
	}
	http.SetCookie(w, c)
}

func (a *App) createSession(w http.ResponseWriter, r *http.Request, uid int64) string {
	token := randomToken(32)
	now := nowMs()
	a.store.CreateSession(Session{UserID: uid, TokenHash: sha256hex(token), Creado: now, Visto: now, IP: a.clientIP(r), Dispositivo: deviceName(r)})
	a.setCookie(w, token, a.cfg.SessionDays*86400)
	return token
}

// La sesión solo viaja en la cookie HttpOnly: la página y la API viven en el mismo servidor.
func (a *App) requestToken(r *http.Request) string {
	// Desde GitHub Pages la sesión viaja en la cabecera Authorization (otro dominio no puede usar la cookie).
	// Solo se acepta si hay páginas permitidas configuradas.
	if h := r.Header.Get("Authorization"); len(a.cfg.AllowedOrigins) > 0 && strings.HasPrefix(h, "Bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return cookieToken(r)
}

func cookieToken(r *http.Request) string {
	if c, err := r.Cookie(cookieName); err == nil {
		return c.Value
	}
	return ""
}

func (a *App) originAllowed(origin string) bool {
	for _, o := range a.cfg.AllowedOrigins {
		if o == origin {
			return true
		}
	}
	return false
}

// cors deja que las páginas permitidas (GitHub Pages) usen la API. Sin cookies: solo la cabecera Authorization.
func (a *App) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && a.originAllowed(origin) {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Add("Vary", "Origin")
			h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-MC")
			h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE")
			h.Set("Access-Control-Expose-Headers", "Content-Disposition")
			h.Set("Access-Control-Max-Age", "600")
			h.Set("Cross-Origin-Resource-Policy", "cross-origin")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) authFromRequest(r *http.Request) (*Auth, bool) {
	tok := a.requestToken(r)
	if tok == "" || len(tok) > 100 {
		return nil, false
	}
	h := sha256hex(tok)
	se, ok := a.store.SessionByHash(h)
	if !ok {
		return nil, false
	}
	u, ok := a.store.UserByID(se.UserID)
	maxIdle := int64(a.cfg.SessionDays) * 86400 * 1000
	if !ok || !u.Activo || nowMs()-se.Visto > maxIdle {
		a.store.DeleteSessions(func(x *Session) bool { return x.TokenHash == h })
		return nil, false
	}
	if nowMs()-se.Visto > 60_000 {
		a.store.TouchSession(h, a.clientIP(r))
	}
	return &Auth{User: u, Session: se}, true
}

func (a *App) destroySession(w http.ResponseWriter, r *http.Request) {
	if tok := a.requestToken(r); tok != "" {
		h := sha256hex(tok)
		a.store.DeleteSessions(func(x *Session) bool { return x.TokenHash == h })
	}
	a.setCookie(w, "", 0)
}

func authOf(r *http.Request) *Auth { return r.Context().Value(ctxAuth).(*Auth) }

/* ---------- middlewares ---------- */

const csp = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

func (a *App) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", csp)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "microphone=(), camera=(), geolocation=(), payment=()")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		if a.cfg.SecureCookies {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		next.ServeHTTP(w, r)
	})
}

// Protección CSRF: la cookie es SameSite=Strict y además se exige una cabecera propia y el mismo origen.
func (a *App) csrf(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}
		if r.Header.Get("X-MC") != "1" {
			jsonErr(w, http.StatusForbidden, "Solicitud no permitida.")
			return
		}
		if origin := r.Header.Get("Origin"); origin != "" {
			ou, err := url.Parse(origin)
			host := r.Header.Get("X-Forwarded-Host")
			if host == "" || !a.cfg.TrustProxy {
				host = r.Host
			}
			ok := err == nil && (ou.Host == host || a.originAllowed(origin))
			if !ok && a.cfg.PublicURL != "" {
				if pu, e := url.Parse(a.cfg.PublicURL); e == nil && err == nil && pu.Scheme+"://"+pu.Host == ou.Scheme+"://"+ou.Host {
					ok = true
				}
			}
			if !ok {
				jsonErr(w, http.StatusForbidden, "Origen no permitido.")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) requireAuth(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		au, ok := a.authFromRequest(r)
		if !ok {
			jsonErr(w, http.StatusUnauthorized, "Inicia sesión.")
			return
		}
		h(w, r.WithContext(context.WithValue(r.Context(), ctxAuth, au)))
	}
}

func (a *App) requireAdmin(h http.HandlerFunc) http.HandlerFunc {
	return a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if !authOf(r).User.IsAdmin {
			jsonErr(w, http.StatusForbidden, "Solo el administrador puede hacer esto.")
			return
		}
		h(w, r)
	})
}

func clip(s string, n int) string {
	s = strings.TrimSpace(s)
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}
