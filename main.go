// Mis pendientes: tareas y recordatorios que insisten hasta que las haces. Este ejecutable es la API; la página vive en GitHub Pages.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // zonas horarias incluidas: funciona aunque el contenedor no las traiga
)

// Se fijan al compilar: go build -ldflags "-X main.version=v1.2.3 -X main.commit=<sha> -X main.buildDate=<fecha>"
var (
	version   = "dev"
	commit    = ""
	buildDate = ""
)

func shortCommit() string {
	if len(commit) > 7 {
		return commit[:7]
	}
	return commit
}

func versionLine() string {
	s := version
	if c := shortCommit(); c != "" {
		s += " (commit " + c
		if buildDate != "" {
			s += ", " + buildDate
		}
		s += ")"
	}
	return s
}

type App struct {
	cfg     Config
	store   *Store
	push    *Pusher
	limiter *Limiter
	tunnel  *Tunnel
}

func logf(format string, v ...any) { log.Printf("[Mis pendientes] "+format, v...) }

func NewApp(cfg Config) (*App, error) {
	st, err := OpenStore(cfg.DataDir)
	if err != nil {
		return nil, err
	}
	p, err := NewPusher(st, cfg.VapidContact, cfg.AppName)
	if err != nil {
		return nil, err
	}
	return &App{cfg: cfg, store: st, push: p, limiter: NewLimiter(), tunnel: &Tunnel{}}, nil
}

func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /salud", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"ok": true, "version": version, "commit": commit, "fecha": buildDate})
	})
	a.routes(mux)
	mux.Handle("/", a.homeHandler())
	return a.securityHeaders(a.cors(mux))
}

// ensureAdmin crea el primer administrador si no hay cuentas.
func (a *App) ensureAdmin() {
	if a.store.UserCount() > 0 {
		return
	}
	pw, generated := a.cfg.AdminPassword, false
	if pw == "" || passwordProblem(pw) != "" {
		if pw != "" {
			logf("ADMIN_PASSWORD no cumple los requisitos (10+ caracteres, letras y números). Se genera una.")
		}
		pw, generated = tempPassword(), true
	}
	user := a.cfg.AdminUser
	if !usernameRe.MatchString(user) {
		user = "admin"
	}
	if _, err := a.store.CreateUser(User{Username: user, Nombre: "Administrador", PassHash: hashSecret(pw), IsAdmin: true, Activo: true, MustChange: generated, Ajustes: defaultAjustes(a.cfg.Timezone)}); err != nil {
		logf("No se pudo crear el administrador: %v", err)
		return
	}
	shown := "(la de la variable ADMIN_PASSWORD)"
	if generated {
		shown = pw
	}
	fmt.Println("\n==============================================================")
	fmt.Println(" Cuenta de administrador creada")
	fmt.Println("   Usuario:    " + user)
	fmt.Println("   Contraseña: " + shown)
	if generated {
		fmt.Println("   Se te pedirá cambiarla al entrar. Este mensaje no se repite.")
	}
	fmt.Println("==============================================================")
}

func main() {
	showVersion := flag.Bool("version", false, "muestra la versión")
	flag.Parse()
	if *showVersion {
		fmt.Println(versionLine())
		return
	}
	log.SetFlags(log.Ldate | log.Ltime)

	cfg := LoadConfig()
	app, err := NewApp(cfg)
	if err != nil {
		logf("No se pudo iniciar: %v", err)
		os.Exit(1)
	}
	app.ensureAdmin()
	app.migrateInsist()

	stop := make(chan struct{})
	app.store.StartFlusher(stop)
	app.startScheduler(stop)
	app.startConsole(os.Stdin, os.Stdout)
	tctx, tcancel := context.WithCancel(context.Background())

	srv := &http.Server{
		Addr:              net.JoinHostPort(cfg.Host, cfg.Port),
		Handler:           app.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    32 << 10,
	}
	go func() {
		ln, err := net.Listen("tcp", srv.Addr)
		if err != nil {
			logf("No se pudo abrir el puerto %s: %v", cfg.Port, err)
			os.Exit(1)
		}
		extra := ""
		if cfg.PublicURL != "" {
			extra = " · " + cfg.PublicURL
		}
		logf("Versión %s lista en el puerto %s%s", versionLine(), cfg.Port, extra)
		if cfg.PublicURL == "" && cfg.Tunnel != "quick" && !cfg.TrustProxy {
			logf("Consejo: define PUBLIC_URL con tu dominio https para activar notificaciones e instalación en celular.")
		}
		logf("Escribe «ayuda» en esta consola para ver los comandos de administración.")
		app.startTunnel(tctx)
		if len(cfg.AllowedOrigins) > 0 {
			logf("Páginas permitidas para usar la API: %s", strings.Join(cfg.AllowedOrigins, ", "))
		}
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logf("Error del servidor: %v", err)
			os.Exit(1)
		}
	}()

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	logf("Apagando…")
	tcancel()
	close(stop)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	srv.Shutdown(ctx)
	if err := app.store.Flush(); err != nil {
		logf("Error guardando al apagar: %v", err)
	}
}
