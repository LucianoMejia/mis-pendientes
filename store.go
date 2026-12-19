package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

/*
Almacenamiento sin dependencias externas: los datos viven en memoria y se guardan en archivos JSON
dentro de DATA_DIR con escritura atómica (archivo temporal + fsync + rename), así un corte de luz
nunca deja un archivo a medias.

  data/core.json          cuentas, sesiones, suscripciones push, configuración
  data/eventos.json       registro de actividad (últimos 5.000)
  data/tareas/<usuario>.json tareas de cada cuenta
*/

type User struct {
	ID         int64   `json:"id"`
	Username   string  `json:"username"`
	Nombre     string  `json:"nombre"`
	PassHash   string  `json:"pass_hash"`
	IsAdmin    bool    `json:"is_admin"`
	Activo     bool    `json:"activo"`
	MustChange bool    `json:"must_change"`
	PinHash    string  `json:"pin_hash,omitempty"`
	Creado     int64   `json:"creado"`
	Ajustes    Ajustes `json:"ajustes"`
}

type Ajustes struct {
	Resumen  int     `json:"resumen"`  // hora del resumen diario (0-23); -1 apagado
	Insistir float64 `json:"insistir"` // minutos entre avisos repetidos por defecto (0,5 = 30 s); 0 = no insistir
	Silencio [2]int  `json:"silencio"` // horas sin avisos [desde, hasta); iguales = sin silencio
	Bloqueo  int     `json:"bloqueo"`
	Zona     string  `json:"zona"`
	Listas   []Lista `json:"listas"`
}

type Lista struct {
	ID     string `json:"id"`
	Nombre string `json:"nombre"`
	Color  string `json:"color"`
	Icono  string `json:"icono"`
}

type Session struct {
	ID          int64  `json:"id"`
	UserID      int64  `json:"user_id"`
	TokenHash   string `json:"token_hash"`
	Creado      int64  `json:"creado"`
	Visto       int64  `json:"visto"`
	IP          string `json:"ip"`
	Dispositivo string `json:"dispositivo"`
}

type Event struct {
	ID          int64  `json:"id"`
	UserID      int64  `json:"user_id,omitempty"`
	Tipo        string `json:"tipo"`
	Detalle     string `json:"detalle"`
	IP          string `json:"ip,omitempty"`
	Dispositivo string `json:"dispositivo,omitempty"`
	T           int64  `json:"t"`
}

type PushSub struct {
	UserID      int64  `json:"user_id"`
	Endpoint    string `json:"endpoint"`
	P256dh      string `json:"p256dh"`
	Auth        string `json:"auth"`
	Dispositivo string `json:"dispositivo"`
	Creado      int64  `json:"creado"`
}

type core struct {
	NextUser    int64             `json:"next_user"`
	NextSession int64             `json:"next_session"`
	NextEvent   int64             `json:"next_event"`
	Users       []*User           `json:"users"`
	Sessions    []*Session        `json:"sessions"`
	Push        []*PushSub        `json:"push"`
	Config      map[string]string `json:"config"`
}

type Store struct {
	mu       sync.RWMutex
	dir      string
	users    map[int64]*User
	sessions map[string]*Session // por hash del token
	push     map[string]*PushSub // por endpoint
	config   map[string]string
	events   []Event
	tareas   map[int64]map[string]*Tarea
	next     struct{ user, session, event int64 }

	dirtyCore, dirtyEvents bool
	saveMu                 sync.Mutex
}

const maxEvents = 5000

func nowMs() int64 { return time.Now().UnixMilli() }

func OpenStore(dir string) (*Store, error) {
	if err := os.MkdirAll(filepath.Join(dir, "tareas"), 0o700); err != nil {
		return nil, err
	}
	s := &Store{dir: dir, users: map[int64]*User{}, sessions: map[string]*Session{}, push: map[string]*PushSub{}, config: map[string]string{}, tareas: map[int64]map[string]*Tarea{}}
	var c core
	if err := readJSON(filepath.Join(dir, "core.json"), &c); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("leyendo core.json: %w", err)
	}
	s.next.user, s.next.session, s.next.event = c.NextUser, c.NextSession, c.NextEvent
	for _, u := range c.Users {
		s.users[u.ID] = u
		ms := map[string]*Tarea{}
		var list []*Tarea
		if err := readJSON(s.tareasPath(u.ID), &list); err != nil && !errors.Is(err, os.ErrNotExist) {
			return nil, fmt.Errorf("leyendo tareas de %s: %w", u.Username, err)
		}
		cut := nowMs() - 30*24*3600*1000
		for _, m := range list {
			if m.Borrado != 0 && m.Borrado < cut {
				continue // los borrados hace más de 30 días se descartan
			}
			ms[m.ID] = m
		}
		s.tareas[u.ID] = ms
	}
	for _, se := range c.Sessions {
		if _, ok := s.users[se.UserID]; ok {
			s.sessions[se.TokenHash] = se
		}
	}
	for _, p := range c.Push {
		s.push[p.Endpoint] = p
	}
	if c.Config != nil {
		s.config = c.Config
	}
	if err := readJSON(filepath.Join(dir, "eventos.json"), &s.events); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("leyendo eventos.json: %w", err)
	}
	return s, nil
}

func (s *Store) tareasPath(uid int64) string {
	return filepath.Join(s.dir, "tareas", fmt.Sprintf("%d.json", uid))
}

func readJSON(path string, v any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

func writeJSONAtomic(path string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	name := tmp.Name()
	if _, err = tmp.Write(b); err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Chmod(name, 0o600)
	}
	if err == nil {
		err = os.Rename(name, path)
	}
	if err != nil {
		os.Remove(name)
	}
	return err
}

// ---------- guardado ----------

// snapshotCore debe llamarse con s.mu tomado (lectura basta).
func (s *Store) snapshotCore() core {
	c := core{NextUser: s.next.user, NextSession: s.next.session, NextEvent: s.next.event, Config: map[string]string{}}
	for _, u := range s.users {
		cp := *u
		c.Users = append(c.Users, &cp)
	}
	sort.Slice(c.Users, func(i, j int) bool { return c.Users[i].ID < c.Users[j].ID })
	for _, se := range s.sessions {
		cp := *se
		c.Sessions = append(c.Sessions, &cp)
	}
	for _, p := range s.push {
		cp := *p
		c.Push = append(c.Push, &cp)
	}
	for k, v := range s.config {
		c.Config[k] = v
	}
	return c
}

// saveCoreLocked guarda core.json; requiere s.mu tomado.
func (s *Store) saveCoreLocked() error {
	c := s.snapshotCore()
	s.dirtyCore = false
	s.saveMu.Lock()
	defer s.saveMu.Unlock()
	return writeJSONAtomic(filepath.Join(s.dir, "core.json"), c)
}

func (s *Store) saveTareasLocked(uid int64) error {
	list := make([]*Tarea, 0, len(s.tareas[uid]))
	for _, m := range s.tareas[uid] {
		cp := *m
		list = append(list, &cp)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Creado < list[j].Creado })
	s.saveMu.Lock()
	defer s.saveMu.Unlock()
	return writeJSONAtomic(s.tareasPath(uid), list)
}

// Flush guarda lo pendiente (actividad de sesiones y eventos). Se llama cada pocos segundos y al apagar.
func (s *Store) Flush() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	var err error
	if s.dirtyCore {
		err = s.saveCoreLocked()
	}
	if s.dirtyEvents {
		ev := append([]Event(nil), s.events...)
		s.dirtyEvents = false
		s.saveMu.Lock()
		if e := writeJSONAtomic(filepath.Join(s.dir, "eventos.json"), ev); e != nil && err == nil {
			err = e
		}
		s.saveMu.Unlock()
	}
	return err
}

func (s *Store) StartFlusher(stop <-chan struct{}) {
	go func() {
		t := time.NewTicker(3 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				if err := s.Flush(); err != nil {
					logf("Error guardando datos: %v", err)
				}
			case <-stop:
				return
			}
		}
	}()
}

// ---------- configuración ----------

func (s *Store) GetConfig(k string) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.config[k]
}

func (s *Store) SetConfig(k, v string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.config[k] = v
	return s.saveCoreLocked()
}

// ---------- usuarios ----------

func defaultAjustes(tz string) Ajustes {
	return Ajustes{Resumen: 7, Insistir: 1, Silencio: [2]int{22, 6}, Bloqueo: 5, Zona: tz, Listas: defaultListas()}
}

func (s *Store) UserCount() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.users)
}

func (s *Store) UserByID(id int64) (User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	u, ok := s.users[id]
	if !ok {
		return User{}, false
	}
	return *u, true
}

func (s *Store) UserByName(name string) (User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, u := range s.users {
		if strings.EqualFold(u.Username, name) {
			return *u, true
		}
	}
	return User{}, false
}

func (s *Store) ListUsers() []User {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]User, 0, len(s.users))
	for _, u := range s.users {
		out = append(out, *u)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

var ErrExists = errors.New("ya existe")

func (s *Store) CreateUser(u User) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, x := range s.users {
		if strings.EqualFold(x.Username, u.Username) {
			return 0, ErrExists
		}
	}
	s.next.user++
	u.ID = s.next.user
	u.Creado = nowMs()
	s.users[u.ID] = &u
	s.tareas[u.ID] = map[string]*Tarea{}
	return u.ID, s.saveCoreLocked()
}

// UpdateUser aplica fn sobre la cuenta y guarda.
func (s *Store) UpdateUser(id int64, fn func(u *User)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.users[id]
	if !ok {
		return os.ErrNotExist
	}
	fn(u)
	return s.saveCoreLocked()
}

func (s *Store) DeleteUser(id int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.users, id)
	delete(s.tareas, id)
	for k, se := range s.sessions {
		if se.UserID == id {
			delete(s.sessions, k)
		}
	}
	for k, p := range s.push {
		if p.UserID == id {
			delete(s.push, k)
		}
	}
	os.Remove(s.tareasPath(id))
	os.Remove(s.histPath(id))
	return s.saveCoreLocked()
}

// ---------- sesiones ----------

func (s *Store) CreateSession(se Session) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.next.session++
	se.ID = s.next.session
	s.sessions[se.TokenHash] = &se
	return se.ID, s.saveCoreLocked()
}

func (s *Store) SessionByHash(h string) (Session, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	se, ok := s.sessions[h]
	if !ok {
		return Session{}, false
	}
	return *se, true
}

func (s *Store) TouchSession(h, ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if se, ok := s.sessions[h]; ok {
		se.Visto = nowMs()
		se.IP = ip
		s.dirtyCore = true
	}
}

// DeleteSessions borra las sesiones que cumplan keep==false. Devuelve cuántas borró.
func (s *Store) DeleteSessions(match func(*Session) bool) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	for k, se := range s.sessions {
		if match(se) {
			delete(s.sessions, k)
			n++
		}
	}
	if n > 0 {
		s.saveCoreLocked()
	}
	return n
}

func (s *Store) UserSessions(uid int64) []Session {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var out []Session
	for _, se := range s.sessions {
		if se.UserID == uid {
			out = append(out, *se)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Visto > out[j].Visto })
	return out
}

func (s *Store) AllSessions() []Session {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var out []Session
	for _, se := range s.sessions {
		out = append(out, *se)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Visto > out[j].Visto })
	return out
}

func (s *Store) LastSeen(uid int64) int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var m int64
	for _, se := range s.sessions {
		if se.UserID == uid && se.Visto > m {
			m = se.Visto
		}
	}
	return m
}

// ---------- tareas ----------

func (s *Store) ListTareas(uid int64, includeDeleted bool) []Tarea {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []Tarea{}
	for _, t := range s.tareas[uid] {
		if includeDeleted || t.Borrado == 0 {
			out = append(out, *t)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Creado < out[j].Creado })
	return out
}

func (s *Store) CountTareas(uid int64) int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	n := 0
	for _, t := range s.tareas[uid] {
		if t.Borrado == 0 && !t.Hecha {
			n++
		}
	}
	return n
}

func (s *Store) PutTarea(uid int64, t Tarea) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.tareas[uid] == nil {
		s.tareas[uid] = map[string]*Tarea{}
	}
	s.tareas[uid][t.ID] = &t
	return s.saveTareasLocked(uid)
}

func (s *Store) GetTarea(uid int64, id string) (Tarea, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	t, ok := s.tareas[uid][id]
	if !ok || t.Borrado != 0 {
		return Tarea{}, false
	}
	return *t, true
}

// UpdateTarea aplica fn a la tarea (incluidas borradas si includeDeleted). Devuelve la copia final.
func (s *Store) UpdateTarea(uid int64, id string, includeDeleted bool, fn func(t *Tarea) bool) (Tarea, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	t, ok := s.tareas[uid][id]
	if !ok || (!includeDeleted && t.Borrado != 0) {
		return Tarea{}, false, nil
	}
	if !fn(t) {
		return Tarea{}, false, nil
	}
	return *t, true, s.saveTareasLocked(uid)
}

// EachUserTareas recorre las tareas activas de cada cuenta (para el programador de avisos).
func (s *Store) UsersWithTareas() []int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var ids []int64
	for id := range s.tareas {
		ids = append(ids, id)
	}
	return ids
}

// ---------- eventos ----------

func (s *Store) AddEvent(e Event) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.next.event++
	e.ID = s.next.event
	e.T = nowMs()
	s.events = append(s.events, e)
	if len(s.events) > maxEvents {
		s.events = append([]Event(nil), s.events[len(s.events)-maxEvents:]...)
	}
	s.dirtyEvents = true
	s.dirtyCore = true
}

// Events devuelve los eventos más recientes primero (uid 0 = todos).
func (s *Store) Events(uid int64, limit int) []Event {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var out []Event
	for i := len(s.events) - 1; i >= 0 && len(out) < limit; i-- {
		if uid == 0 || s.events[i].UserID == uid {
			out = append(out, s.events[i])
		}
	}
	return out
}

// ---------- push ----------

func (s *Store) PutPush(p PushSub) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.push[p.Endpoint] = &p
	return s.saveCoreLocked()
}

func (s *Store) DeletePush(endpoint string, uid int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.push[endpoint]; ok && (uid == 0 || p.UserID == uid) {
		delete(s.push, endpoint)
		s.saveCoreLocked()
	}
}

func (s *Store) UserPush(uid int64) []PushSub {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var out []PushSub
	for _, p := range s.push {
		if p.UserID == uid {
			out = append(out, *p)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Creado > out[j].Creado })
	return out
}
