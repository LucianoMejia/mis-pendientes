package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

/*
Notificaciones Web Push implementadas con la librería estándar:
  - Cifrado del mensaje: RFC 8291 (aes128gcm) con ECDH P-256 + HKDF + AES-GCM.
  - Autorización del servidor: VAPID (RFC 8292) con un JWT ES256.
*/

type Pusher struct {
	priv    *ecdsa.PrivateKey
	pubB64  string
	contact string
	client  *http.Client
	store   *Store
	appName string
}

func NewPusher(s *Store, contact, appName string) (*Pusher, error) {
	var key *ecdsa.PrivateKey
	if enc := s.GetConfig("vapid_private_pkcs8"); enc != "" {
		der, err := base64.StdEncoding.DecodeString(enc)
		if err != nil {
			return nil, err
		}
		k, err := x509.ParsePKCS8PrivateKey(der)
		if err != nil {
			return nil, err
		}
		var ok bool
		if key, ok = k.(*ecdsa.PrivateKey); !ok {
			return nil, errors.New("clave VAPID inválida")
		}
	} else {
		k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			return nil, err
		}
		der, err := x509.MarshalPKCS8PrivateKey(k)
		if err != nil {
			return nil, err
		}
		if err := s.SetConfig("vapid_private_pkcs8", base64.StdEncoding.EncodeToString(der)); err != nil {
			return nil, err
		}
		key = k
	}
	pub, err := key.PublicKey.ECDH()
	if err != nil {
		return nil, err
	}
	return &Pusher{priv: key, pubB64: base64.RawURLEncoding.EncodeToString(pub.Bytes()), contact: contact, client: &http.Client{Timeout: 15 * time.Second}, store: s, appName: appName}, nil
}

func (p *Pusher) PublicKey() string { return p.pubB64 }

func b64any(s string) ([]byte, error) {
	s = strings.TrimRight(strings.TrimSpace(s), "=")
	s = strings.NewReplacer("+", "-", "/", "_").Replace(s)
	return base64.RawURLEncoding.DecodeString(s)
}

// encryptPayload cifra el mensaje para una suscripción (RFC 8291).
func encryptPayload(plaintext []byte, uaPublicB64, authB64 string) ([]byte, error) {
	uaPubBytes, err := b64any(uaPublicB64)
	if err != nil {
		return nil, err
	}
	authSecret, err := b64any(authB64)
	if err != nil {
		return nil, err
	}
	curve := ecdh.P256()
	uaPub, err := curve.NewPublicKey(uaPubBytes)
	if err != nil {
		return nil, err
	}
	asPriv, err := curve.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	asPub := asPriv.PublicKey().Bytes()
	secret, err := asPriv.ECDH(uaPub)
	if err != nil {
		return nil, err
	}
	prkKey, err := hkdf.Extract(sha256.New, secret, authSecret)
	if err != nil {
		return nil, err
	}
	keyInfo := append(append([]byte("WebPush: info\x00"), uaPubBytes...), asPub...)
	ikm, err := hkdf.Expand(sha256.New, prkKey, string(keyInfo), 32)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, 16)
	rand.Read(salt)
	prk, err := hkdf.Extract(sha256.New, ikm, salt)
	if err != nil {
		return nil, err
	}
	cek, err := hkdf.Expand(sha256.New, prk, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Expand(sha256.New, prk, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	record := append(append([]byte{}, plaintext...), 0x02) // delimitador del último registro
	ct := gcm.Seal(nil, nonce, record, nil)
	var buf bytes.Buffer
	buf.Write(salt)
	binary.Write(&buf, binary.BigEndian, uint32(4096))
	buf.WriteByte(byte(len(asPub)))
	buf.Write(asPub)
	buf.Write(ct)
	return buf.Bytes(), nil
}

func (p *Pusher) vapidJWT(endpoint string) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil {
		return "", err
	}
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`))
	claims, _ := json.Marshal(map[string]any{"aud": u.Scheme + "://" + u.Host, "exp": time.Now().Add(12 * time.Hour).Unix(), "sub": p.contact})
	signing := header + "." + base64.RawURLEncoding.EncodeToString(claims)
	h := sha256.Sum256([]byte(signing))
	r, s, err := ecdsa.Sign(rand.Reader, p.priv, h[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return signing + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

type pushError struct{ status int }

func (e pushError) Error() string { return fmt.Sprintf("push respondió %d", e.status) }

func (p *Pusher) send(sub PushSub, payload []byte) error {
	body, err := encryptPayload(payload, sub.P256dh, sub.Auth)
	if err != nil {
		return err
	}
	jwt, err := p.vapidJWT(sub.Endpoint)
	if err != nil {
		return err
	}
	req, err := http.NewRequest(http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", "21600")
	req.Header.Set("Urgency", "normal")
	req.Header.Set("Authorization", "vapid t="+jwt+", k="+p.pubB64)
	res, err := p.client.Do(req)
	if err != nil {
		return err
	}
	io.Copy(io.Discard, io.LimitReader(res.Body, 4096))
	res.Body.Close()
	if res.StatusCode >= 300 {
		return pushError{res.StatusCode}
	}
	return nil
}

// SendToUser envía a todos los equipos de la cuenta. Devuelve cuántos recibieron.
func (p *Pusher) SendToUser(uid int64, body, tag string) int {
	return p.SendMsg(uid, PushMsg{Title: p.appName, Body: body, Tag: tag})
}

// PushMsg es lo que recibe el service worker. Token y Acciones permiten marcar
// la tarea como hecha o posponerla desde la notificación, sin abrir la app.
type PushMsg struct {
	Title    string   `json:"title"`
	Body     string   `json:"body"`
	Tag      string   `json:"tag"`
	Token    string   `json:"token,omitempty"`
	Acciones []string `json:"acciones,omitempty"`
	Insistir bool     `json:"insistir,omitempty"` // vuelve a sonar aunque tenga la misma etiqueta
}

func (p *Pusher) SendMsg(uid int64, m PushMsg) int {
	payload, _ := json.Marshal(m)
	n := 0
	for _, sub := range p.store.UserPush(uid) {
		err := p.send(sub, payload)
		var pe pushError
		switch {
		case err == nil:
			n++
		case errors.As(err, &pe) && (pe.status == 404 || pe.status == 410):
			p.store.DeletePush(sub.Endpoint, 0) // suscripción vencida
		default:
			logf("Aviso: no se pudo enviar una notificación: %v", err)
		}
	}
	return n
}

func (a *App) startScheduler(stop <-chan struct{}) {
	go func() {
		t := time.NewTicker(20 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				a.reminderTick()
			case <-stop:
				return
			}
		}
	}()
}
