package main

import (
	"bufio"
	"context"
	"debug/elf"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sync"
	"time"
)

// Túnel https gratis de Cloudflare (sin cuenta ni dominio).
// Lanza "cloudflared tunnel --url http://127.0.0.1:PUERTO", lee la dirección
// https://xxxx.trycloudflare.com que le asignan y la guarda en DATA_DIR/tunel.txt
// para que GitHub Pages sepa a dónde llamar.

var tunnelURLRe = regexp.MustCompile(`https://[a-z0-9-]+\.trycloudflare\.com`)

type Tunnel struct {
	mu  sync.Mutex
	url string
}

func (t *Tunnel) URL() string {
	if t == nil {
		return ""
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.url
}

func (t *Tunnel) set(u string) {
	t.mu.Lock()
	t.url = u
	t.mu.Unlock()
}

func cloudflaredPath() string {
	if p, err := exec.LookPath("cloudflared"); err == nil {
		return p
	}
	// Ruta absoluta: "cloudflared" a secas se buscaría en el PATH.
	if wd, err := os.Getwd(); err == nil {
		return filepath.Join(wd, "cloudflared")
	}
	return "./cloudflared"
}

// ensureCloudflared descarga cloudflared desde las Releases oficiales de Cloudflare en GitHub si no está.
func ensureCloudflared(ctx context.Context) (string, error) {
	p := cloudflaredPath()
	if isELF(p) {
		return p, nil
	}
	url := fmt.Sprintf("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-%s", runtime.GOARCH)
	logf("Descargando cloudflared para el túnel https…")
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	res, err := (&http.Client{Timeout: 5 * time.Minute}).Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "", fmt.Errorf("descarga de cloudflared: %s", res.Status)
	}
	tmp := p + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return "", err
	}
	if _, err = io.Copy(f, io.LimitReader(res.Body, 200<<20)); err == nil {
		err = f.Close()
	} else {
		f.Close()
	}
	if err != nil {
		os.Remove(tmp)
		return "", err
	}
	if !isELF(tmp) {
		os.Remove(tmp)
		return "", fmt.Errorf("el archivo descargado no es un ejecutable de Linux")
	}
	return p, os.Rename(tmp, p)
}

func isELF(p string) bool {
	f, err := elf.Open(p)
	if err != nil {
		return false
	}
	f.Close()
	return true
}

func (a *App) startTunnel(ctx context.Context) {
	t := a.tunnel
	if a.cfg.Tunnel != "quick" {
		os.Remove(filepath.Join(a.cfg.DataDir, "tunel.txt"))
		return
	}
	go func() {
		wait := 5 * time.Second
		for ctx.Err() == nil {
			started := time.Now()
			if err := a.runTunnel(ctx, t); err != nil && ctx.Err() == nil {
				logf("Túnel https: %v", err)
			}
			t.set("")
			if ctx.Err() != nil {
				return
			}
			if time.Since(started) > 10*time.Minute {
				wait = 5 * time.Second
			}
			logf("Túnel https: reintento en %s", wait)
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
			wait = min(wait*2, 5*time.Minute)
		}
	}()
}

func (a *App) runTunnel(ctx context.Context, t *Tunnel) error {
	os.Remove(filepath.Join(a.cfg.DataDir, "tunel.txt")) // la dirección cambia en cada arranque
	bin, err := ensureCloudflared(ctx)
	if err != nil {
		return err
	}
	cmd := exec.CommandContext(ctx, bin, "tunnel", "--no-autoupdate", "--protocol", "http2",
		"--url", "http://127.0.0.1:"+a.cfg.Port)
	cmd.Env = append(os.Environ(), "HOME="+a.cfg.DataDir)
	out, err := cmd.StderrPipe()
	if err != nil {
		return err
	}
	cmd.Stdout = cmd.Stderr
	if err := cmd.Start(); err != nil {
		return err
	}
	sc := bufio.NewScanner(out)
	for sc.Scan() {
		if u := tunnelURLRe.FindString(sc.Text()); u != "" && t.URL() == "" {
			t.set(u)
			os.WriteFile(filepath.Join(a.cfg.DataDir, "tunel.txt"), []byte(u+"\n"), 0o644)
			logf("Dirección https pública de la API: %s", u)
		}
	}
	return cmd.Wait()
}
