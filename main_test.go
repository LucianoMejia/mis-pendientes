package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	pbkdfIter = 2000 // más rápido en pruebas
	os.Exit(m.Run())
}

func newTestApp(t *testing.T, dir string) (*App, *httptest.Server) {
	t.Helper()
	cfg := Config{DataDir: dir, AdminUser: "admin", AdminPassword: "ClaveAdmin2026", Timezone: "America/Bogota", SessionDays: 30, VapidContact: "mailto:t@t.co", AppName: "Mis pendientes"}
	app, err := NewApp(cfg)
	if err != nil {
		t.Fatal(err)
	}
	app.ensureAdmin()
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(srv.Close)
	return app, srv
}

type client struct {
	t    *testing.T
	base string
	hc   *http.Client
}

func newClient(t *testing.T, base string) *client {
	jar, _ := cookiejar.New(nil)
	return &client{t: t, base: base, hc: &http.Client{Jar: jar}}
}

func (c *client) do(method, path string, body any, headers ...string) (int, map[string]any, []any, http.Header) {
	c.t.Helper()
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.base+path, rd)
	req.Header.Set("X-MC", "1")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for i := 0; i+1 < len(headers); i += 2 {
		if headers[i+1] == "" {
			req.Header.Del(headers[i])
		} else {
			req.Header.Set(headers[i], headers[i+1])
		}
	}
	res, err := c.hc.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	var obj map[string]any
	var arr []any
	if json.Unmarshal(raw, &obj) != nil {
		json.Unmarshal(raw, &arr)
	}
	if obj == nil && arr == nil {
		obj = map[string]any{"_raw": string(raw)}
	}
	return res.StatusCode, obj, arr, res.Header
}

func expect(t *testing.T, got, want int, what string) {
	t.Helper()
	if got != want {
		t.Fatalf("%s: estado %d, se esperaba %d", what, got, want)
	}
}

func TestHeadersAndHome(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	res, err := http.Get(srv.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	expect(t, res.StatusCode, 200, "inicio")
	if !strings.Contains(res.Header.Get("Content-Security-Policy"), "default-src 'none'") || res.Header.Get("X-Frame-Options") != "DENY" {
		t.Fatal("faltan cabeceras de seguridad")
	}
	b, _ := io.ReadAll(res.Body)
	if strings.Contains(string(b), "<html") {
		t.Fatal("el servidor ya no debe servir la página")
	}
	for _, p := range []string{"/index.html", "/app.js", "/sw.js", "/estadisticas"} {
		r, _ := http.Get(srv.URL + p)
		expect(t, r.StatusCode, 404, p)
	}
	// Con PAGES_URL la raíz manda a GitHub Pages.
	dir := t.TempDir()
	app, _ := NewApp(Config{DataDir: dir, AdminUser: "admin", AdminPassword: "ClaveAdmin2026", SessionDays: 30, VapidContact: "mailto:t@t.co", PagesURL: "https://lucianomejia.github.io/mis-pendientes/"})
	s2 := httptest.NewServer(app.Handler())
	defer s2.Close()
	nc := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	r, _ := nc.Get(s2.URL + "/")
	if r.StatusCode != 302 || r.Header.Get("Location") != "https://lucianomejia.github.io/mis-pendientes/" {
		t.Fatal("la raíz debe ir a GitHub Pages", r.StatusCode, r.Header.Get("Location"))
	}
}

func TestNoSessionNoData(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	c := newClient(t, srv.URL)
	s, _, _, _ := c.do("GET", "/api/tareas", nil)
	expect(t, s, 401, "tareas sin sesión")
	s, _, _, _ = c.do("GET", "/api/admin/usuarios", nil)
	expect(t, s, 401, "admin sin sesión")
}

func TestCSRF(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	c := newClient(t, srv.URL)
	s, _, _, _ := c.do("POST", "/api/auth/login", map[string]string{}, "X-MC", "")
	expect(t, s, 403, "sin cabecera X-MC")
	s, _, _, _ = c.do("POST", "/api/auth/login", map[string]string{}, "Origin", "https://malo.example")
	expect(t, s, 403, "otro origen")
}

func TestPin(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	admin := newClient(t, srv.URL)
	admin.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	admin.do("POST", "/api/admin/usuarios", map[string]any{"usuario": "beto", "clave": "Temporal12345"})
	b := newClient(t, srv.URL)
	b.do("POST", "/api/auth/login", map[string]string{"usuario": "beto", "clave": "Temporal12345"})
	s, _, _, _ := b.do("PUT", "/api/pin", map[string]string{"pin": "12"})
	expect(t, s, 400, "pin corto")
	s, _, _, _ = b.do("PUT", "/api/pin", map[string]string{"pin": "2468"})
	expect(t, s, 200, "pin")
	s, _, _, _ = b.do("POST", "/api/pin/verificar", map[string]string{"pin": "2468"})
	expect(t, s, 200, "pin correcto")
	for i := 0; i < 4; i++ {
		s, _, _, _ = b.do("POST", "/api/pin/verificar", map[string]string{"pin": "0000"})
		expect(t, s, 403, "pin incorrecto")
	}
	s, _, _, _ = b.do("POST", "/api/pin/verificar", map[string]string{"pin": "0000"})
	expect(t, s, 401, "quinto fallo cierra sesión")
	s, _, _, _ = b.do("GET", "/api/me", nil)
	expect(t, s, 401, "sesión cerrada")

	b.do("POST", "/api/auth/login", map[string]string{"usuario": "beto", "clave": "Temporal12345"})
	s, _, _, _ = b.do("DELETE", "/api/pin", map[string]string{"clave": "mala"})
	expect(t, s, 401, "quitar pin con clave mala")
	s, _, _, _ = b.do("DELETE", "/api/pin", map[string]string{"clave": "Temporal12345"})
	expect(t, s, 200, "quitar pin")
	_, seg, _, _ := b.do("GET", "/api/seguridad", nil)
	found := false
	for _, e := range seg["eventos"].([]any) {
		if e.(map[string]any)["tipo"] == "pin_fallido" {
			found = true
		}
	}
	if !found || len(seg["sesiones"].([]any)) < 1 {
		t.Fatal("faltan eventos o sesiones en seguridad")
	}
}

func TestAdminControlsAndRateLimit(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	admin := newClient(t, srv.URL)
	admin.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	_, created, _, _ := admin.do("POST", "/api/admin/usuarios", map[string]any{"usuario": "caro", "clave": "Temporal12345"})
	id := int(created["id"].(float64))
	c := newClient(t, srv.URL)
	c.do("POST", "/api/auth/login", map[string]string{"usuario": "caro", "clave": "Temporal12345"})
	s, _, _, _ := admin.do("PATCH", "/api/admin/usuarios/"+itoa(id), map[string]any{"activo": false})
	expect(t, s, 200, "desactivar")
	s, _, _, _ = c.do("GET", "/api/me", nil)
	expect(t, s, 401, "sesión de cuenta desactivada")
	s, _, _, _ = c.do("POST", "/api/auth/login", map[string]string{"usuario": "caro", "clave": "Temporal12345"})
	expect(t, s, 401, "login de cuenta desactivada")

	_, me, _, _ := admin.do("GET", "/api/me", nil)
	myID := int(me["usuario"].(map[string]any)["id"].(float64))
	s, _, _, _ = admin.do("PATCH", "/api/admin/usuarios/"+itoa(myID), map[string]any{"activo": false})
	expect(t, s, 400, "no desactivarse a sí mismo")
	s, _, _, _ = admin.do("DELETE", "/api/admin/usuarios/"+itoa(id), map[string]any{"confirmar": "otro"})
	expect(t, s, 400, "confirmación incorrecta")
	s, _, _, _ = admin.do("DELETE", "/api/admin/usuarios/"+itoa(id), map[string]any{"confirmar": "caro"})
	expect(t, s, 200, "borrar")

	x := newClient(t, srv.URL)
	for i := 0; i < 5; i++ {
		x.do("POST", "/api/auth/login", map[string]string{"usuario": "nadie", "clave": "x"})
	}
	s, _, _, _ = x.do("POST", "/api/auth/login", map[string]string{"usuario": "nadie", "clave": "x"})
	expect(t, s, 429, "límite de intentos")
}

func TestPersistsAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	app, srv := newTestApp(t, dir)
	c := newClient(t, srv.URL)
	c.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	c.do("POST", "/api/tareas", map[string]any{"titulo": "Pagar el arriendo", "fecha": "2026-12-01"})
	pub := app.push.PublicKey()
	app.store.Flush()
	srv.Close()

	app2, srv2 := newTestApp(t, dir)
	c2 := newClient(t, srv2.URL)
	s, _, _, _ := c2.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	expect(t, s, 200, "login tras reinicio")
	_, _, list, _ := c2.do("GET", "/api/tareas", nil)
	if len(list) != 1 {
		t.Fatalf("se perdieron tareas: %v", list)
	}
	if app2.push.PublicKey() != pub {
		t.Fatal("la clave VAPID debe mantenerse")
	}
	if len(app2.store.Events(0, 100)) == 0 {
		t.Fatal("se perdieron los eventos")
	}
}

// Descifra como lo haría el navegador para comprobar el cifrado RFC 8291.
func TestPushEncryptionRoundTrip(t *testing.T) {
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	rand.Read(auth)
	msg := []byte(`{"body":"hola"}`)
	enc, err := encryptPayload(msg, base64.RawURLEncoding.EncodeToString(ua.PublicKey().Bytes()), base64.RawURLEncoding.EncodeToString(auth))
	if err != nil {
		t.Fatal(err)
	}
	salt, idlen := enc[:16], int(enc[20])
	asPubBytes := enc[21 : 21+idlen]
	ct := enc[21+idlen:]
	asPub, err := ecdh.P256().NewPublicKey(asPubBytes)
	if err != nil {
		t.Fatal(err)
	}
	secret, _ := ua.ECDH(asPub)
	prkKey, _ := hkdf.Extract(sha256.New, secret, auth)
	info := append(append([]byte("WebPush: info\x00"), ua.PublicKey().Bytes()...), asPubBytes...)
	ikm, _ := hkdf.Expand(sha256.New, prkKey, string(info), 32)
	prk, _ := hkdf.Extract(sha256.New, ikm, salt)
	cek, _ := hkdf.Expand(sha256.New, prk, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Expand(sha256.New, prk, "Content-Encoding: nonce\x00", 12)
	blk, _ := aes.NewCipher(cek)
	gcm, _ := cipher.NewGCM(blk)
	pt, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		t.Fatal("no se pudo descifrar:", err)
	}
	if !bytes.Equal(pt[:len(pt)-1], msg) || pt[len(pt)-1] != 0x02 {
		t.Fatalf("mensaje distinto: %q", pt)
	}
}

func TestPasswordHash(t *testing.T) {
	h := hashSecret("Secreta12345")
	if !verifySecret("Secreta12345", h) || verifySecret("otra", h) || verifySecret("x", "basura") {
		t.Fatal("verificación de contraseña incorrecta")
	}
	if passwordProblem("corta1") == "" || passwordProblem("sinnumerosaqui") == "" || passwordProblem("Buena12345") != "" {
		t.Fatal("reglas de contraseña incorrectas")
	}
}

func itoa(i int) string    { return jsonNum(i) }
func jsonNum(i int) string { b, _ := json.Marshal(i); return string(b) }

func TestSameServerOnly(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	// Otro sitio no recibe permiso CORS
	req, _ := http.NewRequest("OPTIONS", srv.URL+"/api/auth/login", nil)
	req.Header.Set("Origin", "https://otro.example")
	req.Header.Set("Access-Control-Request-Method", "POST")
	res, _ := http.DefaultClient.Do(req)
	if res.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("no debe permitir llamadas desde otros sitios")
	}
	// Una sesión válida no se acepta por cabecera Authorization: solo por la cookie HttpOnly
	c := newClient(t, srv.URL)
	c.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	u, _ := url.Parse(srv.URL)
	tok := c.hc.Jar.Cookies(u)[0].Value
	plain := &client{t: t, base: srv.URL, hc: &http.Client{}}
	s, _, _, _ := plain.do("GET", "/api/me", nil, "Authorization", "Bearer "+tok)
	expect(t, s, 401, "token por cabecera")
	s, _, _, _ = c.do("GET", "/api/me", nil)
	expect(t, s, 200, "cookie")
}

func TestSwitchAccounts(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	c := newClient(t, srv.URL)
	if s, _, _, _ := c.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"}); s != 200 {
		t.Fatal("login admin", s)
	}
	for _, u := range []string{"ana", "beto"} {
		if s, _, _, _ := c.do("POST", "/api/admin/usuarios", map[string]any{"usuario": u, "nombre": u, "clave": "Temporal12345"}); s != 201 && s != 200 {
			t.Fatal("crear", u, s)
		}
	}
	// Agrega ana sin cerrar admin.
	if s, _, _, _ := c.do("POST", "/api/auth/login", map[string]string{"usuario": "ana", "clave": "Temporal12345"}); s != 200 {
		t.Fatal("login ana", s)
	}
	_, me, _, _ := c.do("GET", "/api/me", nil)
	if me["usuario"].(map[string]any)["usuario"] != "ana" {
		t.Fatal("activa debería ser ana", me)
	}
	_, ls, _, _ := c.do("GET", "/api/cuentas", nil)
	if n := len(ls["cuentas"].([]any)); n != 2 {
		t.Fatal("deberían ser 2 cuentas", ls)
	}
	// Volver a admin.
	if s, _, _, _ := c.do("POST", "/api/cuentas/cambiar", map[string]string{"usuario": "admin"}); s != 200 {
		t.Fatal("cambiar", s)
	}
	_, me, _, _ = c.do("GET", "/api/me", nil)
	if me["usuario"].(map[string]any)["usuario"] != "admin" {
		t.Fatal("activa debería ser admin", me)
	}
	// Una cuenta que no está abierta no se puede tomar.
	if s, _, _, _ := c.do("POST", "/api/cuentas/cambiar", map[string]string{"usuario": "beto"}); s != 404 {
		t.Fatal("beto no está abierta", s)
	}
	// Entrar otra vez como ana no duplica.
	c.do("POST", "/api/auth/login", map[string]string{"usuario": "ana", "clave": "Temporal12345"})
	_, ls, _, _ = c.do("GET", "/api/cuentas", nil)
	if n := len(ls["cuentas"].([]any)); n != 2 {
		t.Fatal("sin duplicados", ls)
	}
	// Cerrar sesión pasa a la otra cuenta.
	_, out, _, _ := c.do("POST", "/api/auth/logout", nil)
	if out["siguiente"] != "admin" {
		t.Fatal("debería pasar a admin", out)
	}
	_, me, _, _ = c.do("GET", "/api/me", nil)
	if me["usuario"].(map[string]any)["usuario"] != "admin" {
		t.Fatal("tras salir debería quedar admin", me)
	}
	// Cerrar todas.
	c.do("POST", "/api/auth/login", map[string]string{"usuario": "beto", "clave": "Temporal12345"})
	c.do("POST", "/api/auth/logout?todas=1", nil)
	if s, _, _, _ := c.do("GET", "/api/me", nil); s != 401 {
		t.Fatal("todas cerradas", s)
	}
	if s, _, _, _ := c.do("GET", "/api/cuentas", nil); s != 401 {
		t.Fatal("lista sin sesión", s)
	}
}

func TestPagesMode(t *testing.T) {
	dir := t.TempDir()
	cfg := Config{DataDir: dir, AdminUser: "admin", AdminPassword: "ClaveAdmin2026", Timezone: "America/Bogota", SessionDays: 30, VapidContact: "mailto:t@t.co", AppName: "Mis pendientes", AllowedOrigins: []string{"https://lucianomejia.github.io"}}
	app, err := NewApp(cfg)
	if err != nil {
		t.Fatal(err)
	}
	app.ensureAdmin()
	srv := httptest.NewServer(app.Handler())
	defer srv.Close()
	pages := "https://lucianomejia.github.io"
	// Preflight permitido para Pages y negado para otros.
	req, _ := http.NewRequest("OPTIONS", srv.URL+"/api/auth/login", nil)
	req.Header.Set("Origin", pages)
	req.Header.Set("Access-Control-Request-Method", "POST")
	res, _ := http.DefaultClient.Do(req)
	if res.StatusCode != 204 || res.Header.Get("Access-Control-Allow-Origin") != pages {
		t.Fatal("preflight de Pages", res.StatusCode, res.Header)
	}
	req.Header.Set("Origin", "https://malo.example")
	res, _ = http.DefaultClient.Do(req)
	if res.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("otro sitio no debe tener permiso")
	}
	plain := &client{t: t, base: srv.URL, hc: &http.Client{}}
	s, body, _, _ := plain.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"}, "Origin", pages)
	tok, _ := body["token"].(string)
	if s != 200 || len(tok) < 20 {
		t.Fatal("login desde Pages debe devolver token", s, body)
	}
	s, _, _, _ = plain.do("GET", "/api/me", nil, "Authorization", "Bearer "+tok, "Origin", pages)
	expect(t, s, 200, "token por cabecera desde Pages")
	s, _, _, _ = plain.do("POST", "/api/tareas", map[string]any{"titulo": "x"}, "Authorization", "Bearer "+tok, "Origin", "https://malo.example")
	expect(t, s, 403, "otro origen no puede escribir")
	s, _, _, _ = plain.do("POST", "/api/auth/logout", nil, "Authorization", "Bearer "+tok, "Origin", pages)
	expect(t, s, 200, "salir")
	s, _, _, _ = plain.do("GET", "/api/me", nil, "Authorization", "Bearer "+tok, "Origin", pages)
	expect(t, s, 401, "token cerrado")
	// Desde otro sitio el login no entrega token.
	_, body, _, _ = plain.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	if body["token"] != nil {
		t.Fatal("sin origen permitido no hay token")
	}
}

func TestNextDate(t *testing.T) {
	today := time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC) // viernes
	cases := []struct{ fecha, rep, want string }{
		{"2026-12-18", "diario", "2026-12-19"},
		{"2026-12-18", "laborables", "2026-12-21"},
		{"2026-12-18", "semanal", "2026-12-25"},
		{"2026-10-31", "mensual", "2026-12-31"},
		{"2026-11-30", "mensual", "2026-12-30"},
		{"2027-01-31", "mensual", "2027-02-28"},
		{"2026-12-10", "anual", "2027-12-10"},
		{"2026-12-01", "diario", "2026-12-19"},
	}
	for _, c := range cases {
		if got := nextDate(c.fecha, c.rep, today, 0, nil); got != c.want {
			t.Errorf("%s %s: %s, se esperaba %s", c.fecha, c.rep, got, c.want)
		}
	}
}

func TestQuiet(t *testing.T) {
	aj := Ajustes{Silencio: [2]int{22, 6}}
	for h, want := range map[int]bool{21: false, 22: true, 2: true, 6: false, 12: false} {
		if quiet(aj, h) != want {
			t.Errorf("hora %d", h)
		}
	}
	if quiet(Ajustes{Silencio: [2]int{0, 0}}, 3) {
		t.Error("sin silencio")
	}
}

func TestTareasFlow(t *testing.T) {
	app, srv := newTestApp(t, t.TempDir())
	c := newClient(t, srv.URL)
	c.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	s, _, _, _ := c.do("POST", "/api/tareas", map[string]any{"titulo": ""})
	expect(t, s, 400, "sin título")
	s, _, _, _ = c.do("POST", "/api/tareas", map[string]any{"titulo": "x", "repetir": "diario"})
	expect(t, s, 400, "repetir sin fecha")
	s, _, _, _ = c.do("POST", "/api/tareas", map[string]any{"titulo": "x", "hora": "25:00", "fecha": "2026-12-18"})
	expect(t, s, 400, "hora inválida")

	s, tk, _, _ := c.do("POST", "/api/tareas", map[string]any{"titulo": "Tomar la pastilla", "fecha": "2026-12-18", "hora": "08:00", "repetir": "diario", "subtareas": []map[string]any{{"texto": "con agua"}}})
	expect(t, s, 201, "crear")
	id := tk["id"].(string)
	if tk["lista"] != "personal" || tk["insistir"].(float64) != -1 {
		t.Fatal("valores por defecto", tk)
	}
	// Hecha en una tarea que se repite: pasa a mañana o después y vuelve a pendiente.
	_, tk, _, _ = c.do("POST", "/api/tareas/"+id+"/hecha", map[string]any{})
	if tk["hecha"] != false || tk["fecha"].(string) <= "2026-12-18" || tk["veces"].(float64) != 1 {
		t.Fatal("repetición", tk)
	}
	// Tarea normal.
	_, tk2, _, _ := c.do("POST", "/api/tareas", map[string]any{"titulo": "Llamar a mamá"})
	id2 := tk2["id"].(string)
	_, tk2, _, _ = c.do("POST", "/api/tareas/"+id2+"/posponer", map[string]any{"minutos": 30})
	if tk2["fecha"] == "" || tk2["hora"] == "" {
		t.Fatal("posponer sin fecha la programa", tk2)
	}
	_, tk2, _, _ = c.do("POST", "/api/tareas/"+id2+"/hecha", map[string]any{})
	if tk2["hecha"] != true {
		t.Fatal("hecha", tk2)
	}
	_, out, _, _ := c.do("DELETE", "/api/hechas", nil)
	if out["borradas"].(float64) != 1 {
		t.Fatal("borrar hechas", out)
	}
	c.do("POST", "/api/tareas/"+id2+"/restaurar", nil)
	_, _, list, _ := c.do("GET", "/api/tareas", nil)
	if len(list) != 2 {
		t.Fatal("restaurar", list)
	}

	// Acción desde la notificación con token firmado.
	u, _ := app.store.UserByName("admin")
	tok := app.actionToken(u.ID, id2)
	plain := &client{t: t, base: srv.URL, hc: &http.Client{}}
	s, _, _, _ = plain.do("POST", "/api/accion", map[string]any{"token": tok, "accion": "posponer"})
	expect(t, s, 404, "posponer una tarea hecha no aplica")
	c.do("POST", "/api/tareas/"+id2+"/hecha", map[string]any{"hecha": false})
	s, _, _, _ = plain.do("POST", "/api/accion", map[string]any{"token": tok, "accion": "hecha"})
	expect(t, s, 200, "hecha desde el aviso")
	s, _, _, _ = plain.do("POST", "/api/accion", map[string]any{"token": tok + "x", "accion": "hecha"})
	expect(t, s, 403, "token alterado")

	// Ajustes y listas.
	s, aj, _, _ := c.do("PUT", "/api/ajustes", map[string]any{"insistir": 2000})
	expect(t, s, 400, "intervalo de más de un día")
	s, _, _, _ = c.do("PUT", "/api/ajustes", map[string]any{"insistir": 7})
	expect(t, s, 200, "intervalo libre de 7 minutos")
	s, aj2, _, _ := c.do("PUT", "/api/ajustes", map[string]any{"insistir": 0.5})
	if s != 200 || aj2["insistir"].(float64) != 0.5 {
		t.Fatal("30 segundos", s, aj2)
	}
	s, _, _, _ = c.do("PUT", "/api/ajustes", map[string]any{"insistir": 0.2})
	expect(t, s, 400, "menos de 30 segundos")
	s, aj, _, _ = c.do("PUT", "/api/ajustes", map[string]any{"insistir": 15, "resumen": 6, "silencio": []int{23, 7}, "listas": []map[string]any{{"nombre": "Universidad", "color": "#FF0000"}, {"nombre": ""}}})
	expect(t, s, 200, "ajustes")
	if aj["insistir"].(float64) != 15 || len(aj["listas"].([]any)) != 1 {
		t.Fatal("ajustes guardados", aj)
	}
}

func TestMorningSummary(t *testing.T) {
	ts := []Tarea{{Titulo: "Gimnasio", Fecha: "2026-12-18", Hora: "18:00"}, {Titulo: "Pagar luz", Fecha: "2026-12-18"}, {Titulo: "Vieja", Fecha: "2026-12-10"}, {Titulo: "Hecha", Fecha: "2026-12-18", Hecha: true}}
	got := morningSummary(ts, "2026-12-18")
	if got != "Hoy tienes 2: 18:00 Gimnasio, Pagar luz. Y 1 atrasada." {
		t.Fatal(got)
	}
	if morningSummary(nil, "2026-12-18") != "" {
		t.Fatal("vacío")
	}
}

func TestReminderInsists(t *testing.T) {
	var hits int
	var mu sync.Mutex
	ep := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		hits++
		mu.Unlock()
		w.WriteHeader(201)
	}))
	defer ep.Close()
	app, _ := newTestApp(t, t.TempDir())
	u, _ := app.store.UserByName("admin")
	app.store.UpdateUser(u.ID, func(x *User) { x.Ajustes.Silencio = [2]int{0, 0}; x.Ajustes.Insistir = 10; x.Ajustes.Resumen = -1 })
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	rand.Read(auth)
	app.store.PutPush(PushSub{UserID: u.ID, Endpoint: ep.URL, P256dh: base64.RawURLEncoding.EncodeToString(ua.PublicKey().Bytes()), Auth: base64.RawURLEncoding.EncodeToString(auth)})
	u, _ = app.store.UserByID(u.ID)
	now := app.userNow(u).Add(-2 * time.Minute)
	app.store.PutTarea(u.ID, Tarea{ID: "t1", Titulo: "Sacar la basura", Fecha: now.Format("2006-01-02"), Hora: now.Format("15:04"), Insistir: -1, Creado: nowMs()})
	count := func() int { mu.Lock(); defer mu.Unlock(); return hits }
	app.reminderTick()
	if count() != 1 {
		t.Fatal("primer aviso", count())
	}
	app.reminderTick()
	if count() != 1 {
		t.Fatal("no debe repetir antes de 10 minutos", count())
	}
	app.store.UpdateTarea(u.ID, "t1", false, func(x *Tarea) bool { x.Avisado -= 11 * 60 * 1000; return true })
	app.reminderTick()
	if count() != 2 {
		t.Fatal("debe insistir", count())
	}
	app.complete(u, "t1", true)
	app.store.UpdateTarea(u.ID, "t1", false, func(x *Tarea) bool { x.Avisado = 0; return true })
	app.reminderTick()
	if count() != 2 {
		t.Fatal("hecha: no más avisos", count())
	}
}

func TestHistorial(t *testing.T) {
	_, srv := newTestApp(t, t.TempDir())
	c := newClient(t, srv.URL)
	c.do("POST", "/api/auth/login", map[string]string{"usuario": "admin", "clave": "ClaveAdmin2026"})
	_, tk, _, _ := c.do("POST", "/api/tareas", map[string]any{"titulo": "Hacer mercado", "lista": "mercado", "subtareas": []map[string]any{{"texto": "leche"}}})
	c.do("POST", "/api/tareas/"+tk["id"].(string)+"/hecha", map[string]any{})
	_, _, list, _ := c.do("GET", "/api/historial", nil)
	if len(list) != 2 {
		t.Fatal("historial", list)
	}
	e := list[1].(map[string]any)
	if e["tipo"] != "hecha" || e["titulo"] != "Hacer mercado" || len(e["pasos"].([]any)) != 1 {
		t.Fatal("registro", e)
	}
	c.do("DELETE", "/api/historial", nil)
	_, _, list, _ = c.do("GET", "/api/historial", nil)
	if len(list) != 0 {
		t.Fatal("borrar historial", list)
	}
}

func TestNextSlotCadaMinutos(t *testing.T) {
	loc := time.UTC
	at := func(s string) time.Time { x, _ := time.ParseInLocation("2006-01-02 15:04", s, loc); return x }
	tk := Tarea{Fecha: "2026-12-18", Hora: "08:00", Cada: 30, Desde: "08:00", Hasta: "22:00", Repetir: "diario"}
	cases := []struct{ after, want string }{
		{"2026-12-18 07:10", "2026-12-18 08:00"},
		{"2026-12-18 08:00", "2026-12-18 08:30"},
		{"2026-12-18 21:16", "2026-12-18 21:30"},
		{"2026-12-18 21:45", "2026-12-18 22:00"},
		{"2026-12-18 22:00", "2026-12-19 08:00"},
	}
	for _, c := range cases {
		f, h, ok := nextSlot(tk, at(c.after), loc)
		if !ok || f+" "+h != c.want {
			t.Errorf("después de %s: %s %s %v, quería %s", c.after, f, h, ok, c.want)
		}
	}
	// De lunes a viernes: el viernes por la noche salta al lunes.
	tk.Repetir, tk.Fecha = "laborables", "2026-12-18"
	if f, h, _ := nextSlot(tk, at("2026-12-18 22:30"), loc); f+" "+h != "2026-12-21 08:00" {
		t.Errorf("laborables: %s %s", f, h)
	}
	// Solo por hoy: pasada la hora final, ya no hay más.
	tk.Repetir = ""
	if _, _, ok := nextSlot(tk, at("2026-12-18 22:10"), loc); ok {
		t.Error("solo hoy no debería seguir mañana")
	}
	// Cada 2 horas de 9 a 17.
	tk = Tarea{Fecha: "2026-12-18", Cada: 120, Desde: "09:00", Hasta: "17:00", Repetir: "diario"}
	if f, h, _ := nextSlot(tk, at("2026-12-18 17:30"), loc); f+" "+h != "2026-12-19 09:00" {
		t.Errorf("cada 2 h: %s %s", f, h)
	}
}

func TestRepetirCadaNDiasYDiasSemana(t *testing.T) {
	today := time.Date(2026, 12, 18, 10, 0, 0, 0, time.UTC) // viernes
	if got := nextDate("2026-12-18", "dias", today, 3, nil); got != "2026-12-21" {
		t.Errorf("cada 3 días: %s", got)
	}
	// Lunes, miércoles y viernes: después del viernes viene el lunes.
	if got := nextDate("2026-12-18", "semanal", today, 0, []int{1, 3, 5}); got != "2026-12-21" {
		t.Errorf("L-M-V: %s", got)
	}
	// Cada 30 minutos de 8 a 10, día de por medio.
	loc := time.UTC
	tk := Tarea{Fecha: "2026-12-18", Hora: "08:00", Cada: 30, Desde: "08:00", Hasta: "10:00", Repetir: "dias", CadaDias: 2}
	f, h, _ := nextSlot(tk, time.Date(2026, 12, 18, 10, 5, 0, 0, loc), loc)
	if f+" "+h != "2026-12-20 08:00" {
		t.Errorf("día de por medio: %s %s", f, h)
	}
	tk = Tarea{Fecha: "2026-12-18", Cada: 60, Desde: "09:00", Hasta: "11:00", Repetir: "semanal", Dias: []int{2, 4}}
	f, h, _ = nextSlot(tk, time.Date(2026, 12, 18, 12, 0, 0, 0, loc), loc)
	if f+" "+h != "2026-12-22 09:00" {
		t.Errorf("martes y jueves: %s %s", f, h)
	}
}
