package main

import (
	"bufio"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// Config reúne la configuración. Se lee de variables de entorno (las del panel de Pterodactyl)
// y, si existe, de un archivo .env junto al ejecutable o en la carpeta de trabajo.
type Config struct {
	Port          string
	Host          string
	DataDir       string
	AppName       string
	PublicURL     string
	TrustProxy    bool
	SecureCookies bool
	AdminUser     string
	AdminPassword string
	VapidContact  string
	Timezone      string
	SessionDays   int
	// Páginas en otro dominio (por ejemplo GitHub Pages) que pueden usar la API.
	AllowedOrigins []string
	// "quick": abre un túnel https gratis de Cloudflare (trycloudflare.com). "off": no.
	Tunnel string
	// Dirección de la página (GitHub Pages). La raíz del servidor redirige allí.
	PagesURL string
}

var envLine = regexp.MustCompile(`^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$`)

func loadDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		m := envLine.FindStringSubmatch(sc.Text())
		if m == nil {
			continue
		}
		if _, set := os.LookupEnv(m[1]); set {
			continue
		}
		os.Setenv(m[1], strings.Trim(m[2], `"'`))
	}
}

func envOr(k, d string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return d
}

func envBool(k string, d bool) bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(k)))
	if v == "" {
		return d
	}
	return v == "1" || v == "true" || v == "si" || v == "sí" || v == "yes"
}

func LoadConfig() Config {
	loadDotEnv(".env")
	loadDotEnv("deploy.env") // lo escribe el workflow de GitHub (Pages y túnel)
	if exe, err := os.Executable(); err == nil {
		loadDotEnv(filepath.Join(filepath.Dir(exe), ".env"))
	}
	public := strings.TrimRight(envOr("PUBLIC_URL", ""), "/")
	days, _ := strconv.Atoi(envOr("SESSION_DAYS", "30"))
	if days <= 0 {
		days = 30
	}
	dataDir, _ := filepath.Abs(envOr("DATA_DIR", "data"))
	return Config{
		// Pterodactyl entrega el puerto asignado en SERVER_PORT.
		Port:           envOr("SERVER_PORT", envOr("PORT", "3000")),
		Host:           envOr("HOST", "0.0.0.0"),
		DataDir:        dataDir,
		AppName:        envOr("APP_NAME", "Mis pendientes"),
		PublicURL:      public,
		TrustProxy:     envBool("TRUST_PROXY", false),
		SecureCookies:  envBool("SECURE_COOKIES", strings.HasPrefix(public, "https://")),
		AdminUser:      envOr("ADMIN_USER", "admin"),
		AdminPassword:  os.Getenv("ADMIN_PASSWORD"),
		VapidContact:   envOr("VAPID_CONTACT", "mailto:admin@example.com"),
		Timezone:       envOr("TZ_DEFAULT", "America/Bogota"),
		SessionDays:    days,
		AllowedOrigins: splitOrigins(os.Getenv("ALLOWED_ORIGINS")),
		Tunnel:         strings.ToLower(envOr("TUNNEL", "off")),
		PagesURL:       envOr("PAGES_URL", ""),
	}
}

func splitOrigins(v string) []string {
	var out []string
	for _, o := range strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == ' ' }) {
		o = strings.TrimRight(strings.TrimSpace(o), "/")
		if strings.HasPrefix(o, "https://") || strings.HasPrefix(o, "http://localhost") {
			out = append(out, o)
		}
	}
	return out
}
