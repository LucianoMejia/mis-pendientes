package main

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

/*
Historial para aprender tus costumbres: cada vez que creas o completas una tarea queda un registro
pequeño (título, lista, hora, repetición, prioridad, insistencia, pasos y el momento). La página
entrena con esto un modelo en el propio navegador para sugerirte tareas y llenar lo que no digas.
Se guardan los últimos 3000 registros por cuenta en data/hist/<id>.json.
*/

type HistEntry struct {
	Tipo      string   `json:"tipo"` // "crea" | "hecha"
	Titulo    string   `json:"titulo"`
	Lista     string   `json:"lista"`
	Fecha     string   `json:"fecha,omitempty"`
	Hora      string   `json:"hora,omitempty"`
	Repetir   string   `json:"repetir,omitempty"`
	Prioridad int      `json:"prioridad,omitempty"`
	Insistir  float64  `json:"insistir"`
	Pasos     []string `json:"pasos,omitempty"`
	T         int64    `json:"t"`  // momento (ms)
	Dow       int      `json:"d"`  // día de la semana en tu zona (0 = domingo)
	Hour      int      `json:"h"`  // hora en tu zona
	Dom       int      `json:"dm"` // día del mes
}

const maxHist = 3000

func (s *Store) histPath(uid int64) string {
	return filepath.Join(s.dir, "hist", fmt.Sprintf("%d.json", uid))
}

func (s *Store) AddHist(uid int64, e HistEntry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var list []HistEntry
	if err := readJSON(s.histPath(uid), &list); err != nil && !errors.Is(err, os.ErrNotExist) {
		logf("Historial de %d ilegible: %v", uid, err)
	}
	list = append(list, e)
	if len(list) > maxHist {
		list = list[len(list)-maxHist:]
	}
	os.MkdirAll(filepath.Join(s.dir, "hist"), 0o700)
	s.saveMu.Lock()
	defer s.saveMu.Unlock()
	if err := writeJSONAtomic(s.histPath(uid), list); err != nil {
		logf("No se pudo guardar el historial: %v", err)
	}
}

func (s *Store) Hist(uid int64) []HistEntry {
	s.mu.RLock()
	defer s.mu.RUnlock()
	list := []HistEntry{}
	readJSON(s.histPath(uid), &list)
	return list
}

func (a *App) recordHist(u User, tipo string, t Tarea) {
	now := time.Now().In(a.userLoc(u))
	var pasos []string
	for _, st := range t.Subtareas {
		pasos = append(pasos, st.Texto)
	}
	a.store.AddHist(u.ID, HistEntry{Tipo: tipo, Titulo: t.Titulo, Lista: t.Lista, Fecha: t.Fecha, Hora: t.Hora, Repetir: t.Repetir, Prioridad: t.Prioridad, Insistir: t.Insistir, Pasos: pasos, T: now.UnixMilli(), Dow: int(now.Weekday()), Hour: now.Hour(), Dom: now.Day()})
}

func (a *App) histRoutes(api *http.ServeMux) {
	api.HandleFunc("GET /api/historial", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, a.store.Hist(authOf(r).User.ID))
	}))
	api.HandleFunc("DELETE /api/historial", a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		os.Remove(a.store.histPath(authOf(r).User.ID))
		writeJSON(w, 200, map[string]bool{"ok": true})
	}))
}
