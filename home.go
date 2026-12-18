package main

import "net/http"

// El servidor del panel solo es la API (el monolito). La página vive en GitHub Pages.
// Quien entra a la raíz se va a la página; cualquier otra ruta fuera de /api no existe.
func (a *App) homeHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
			jsonErr(w, http.StatusNotFound, "No existe.")
			return
		}
		if a.cfg.PagesURL != "" {
			http.Redirect(w, r, a.cfg.PagesURL, http.StatusFound)
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Write([]byte("Mis pendientes · API " + version + "\nLa página está en GitHub Pages.\n"))
	})
}
