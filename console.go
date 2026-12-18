package main

import (
	"bufio"
	"fmt"
	"io"
	"strings"
	"syscall"
	"time"
)

// Comandos que se escriben en la consola de Pterodactyl (o en la terminal) mientras la app corre.
const consoleHelp = `
Comandos disponibles:
  usuarios                          Lista las cuentas
  crear <usuario> [admin]           Crea una cuenta y muestra una contraseña temporal
  clave <usuario>                   Restablece la contraseña (genera una temporal y quita el PIN)
  desactivar <usuario>              Bloquea el acceso y cierra sus sesiones
  activar <usuario>                 Vuelve a permitir el acceso
  sesiones                          Sesiones abiertas
  version                           Versión de la app
  stop                              Apaga la app
  ayuda                             Muestra esta ayuda
`

func (a *App) runCommand(line string, out io.Writer) {
	f := strings.Fields(line)
	if len(f) == 0 {
		return
	}
	arg := func(i int) string {
		if len(f) > i {
			return f[i]
		}
		return ""
	}
	find := func() (User, bool) { return a.store.UserByName(arg(1)) }
	p := func(format string, v ...any) { fmt.Fprintf(out, format+"\n", v...) }

	switch strings.ToLower(f[0]) {
	case "ayuda", "help", "?":
		fmt.Fprint(out, consoleHelp)
	case "version", "versión":
		p("Mis pendientes %s", versionLine())
	case "tunel", "túnel":
		if u := a.tunnel.URL(); u != "" {
			p("Túnel https activo: %s", u)
		} else if a.cfg.Tunnel == "quick" {
			p("El túnel https se está conectando…")
		} else {
			p("El túnel https está apagado (TUNNEL=quick en el archivo .env para encenderlo).")
		}
	case "usuarios":
		for _, u := range a.store.ListUsers() {
			extra := ""
			if u.IsAdmin {
				extra += " (admin)"
			}
			if !u.Activo {
				extra += " [desactivada]"
			}
			p(" - %s%s", u.Username, extra)
		}
	case "crear":
		name := arg(1)
		if !usernameRe.MatchString(name) {
			p("Uso: crear <usuario> [admin]  (3 a 32 letras, números, punto, guion)")
			return
		}
		pw := tempPassword()
		_, err := a.store.CreateUser(User{Username: name, PassHash: hashSecret(pw), IsAdmin: arg(2) == "admin", Activo: true, MustChange: true, Ajustes: defaultAjustes(a.cfg.Timezone)})
		if err != nil {
			p("No se pudo crear: %v", err)
			return
		}
		a.store.AddEvent(Event{Tipo: "consola_crea_usuario", Detalle: name})
		p("Cuenta creada. Usuario: %s  Contraseña temporal: %s  (se pedirá cambiarla al entrar)", name, pw)
	case "clave":
		u, ok := find()
		if !ok {
			p("No existe ese usuario.")
			return
		}
		pw := tempPassword()
		h := hashSecret(pw)
		a.store.UpdateUser(u.ID, func(x *User) { x.PassHash, x.MustChange, x.PinHash = h, true, "" })
		a.store.DeleteSessions(func(s *Session) bool { return s.UserID == u.ID })
		a.store.AddEvent(Event{UserID: u.ID, Tipo: "clave_restablecida_por_consola"})
		p("Contraseña temporal de %s: %s", u.Username, pw)
	case "desactivar", "activar":
		u, ok := find()
		if !ok {
			p("No existe ese usuario.")
			return
		}
		on := strings.ToLower(f[0]) == "activar"
		a.store.UpdateUser(u.ID, func(x *User) { x.Activo = on })
		if !on {
			a.store.DeleteSessions(func(s *Session) bool { return s.UserID == u.ID })
		}
		p("%s %s.", u.Username, map[bool]string{true: "activada", false: "desactivada"}[on])
	case "sesiones":
		names := map[int64]string{}
		for _, u := range a.store.ListUsers() {
			names[u.ID] = u.Username
		}
		for _, s := range a.store.AllSessions() {
			p(" - %s  %s  %s  %s", names[s.UserID], s.Dispositivo, s.IP, time.UnixMilli(s.Visto).Format("2006-01-02 15:04"))
		}
	case "stop", "detener", "salir":
		syscall.Kill(syscall.Getpid(), syscall.SIGINT)
	default:
		p("Comando no reconocido. Escribe «ayuda».")
	}
}

func (a *App) startConsole(in io.Reader, out io.Writer) {
	go func() {
		sc := bufio.NewScanner(in)
		for sc.Scan() {
			a.runCommand(sc.Text(), out)
		}
	}()
}
