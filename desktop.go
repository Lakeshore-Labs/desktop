// Package desktop keeps each user's desktop session as one HTTP resource, read with GET and
// replaced with PUT under HTTP's conditional requests (RFC 9110). It stores bytes: the browser is
// the one place the document is checked against its schema.
package desktop

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// ErrStale is what Put answers when the stored revision is not the one the caller read.
var ErrStale = errors.New("desktop: the session changed since it was read")

// Store keeps one document per subject. A subject with none has a nil document and an empty revision.
type Store interface {
	Get(subject string) (doc []byte, rev string, err error)
	// Put replaces the document if its revision is ifRev (empty: only if there is none), and
	// answers the new revision, or ErrStale.
	Put(subject string, doc []byte, ifRev string) (rev string, err error)
}

// Options configure Handler.
type Options struct {
	// Subject names whose session a request is for, from the host's own sign-in. An error is 401.
	Subject func(*http.Request) (string, error)
	Store   Store
	// MaxBytes caps a document; 256 KiB when zero.
	MaxBytes int64
}

// Handler serves one subject's session at whatever path it is mounted on.
func Handler(o Options) http.Handler {
	if o.MaxBytes == 0 {
		o.MaxBytes = 256 << 10
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		subject, err := o.Subject(r)
		if err != nil {
			http.Error(w, http.StatusText(http.StatusUnauthorized), http.StatusUnauthorized)
			return
		}
		switch r.Method {
		case http.MethodGet, http.MethodHead:
			doc, rev, err := o.Store.Get(subject)
			if err != nil {
				http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
				return
			}
			if doc == nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("ETag", `"`+rev+`"`)
			w.Header().Set("Cache-Control", "private, no-cache")
			if revOf(r.Header.Get("If-None-Match")) == rev {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Write(doc)
		case http.MethodPut:
			// A write names what it replaces, so two devices cannot silently overwrite each other.
			ifRev, create := revOf(r.Header.Get("If-Match")), r.Header.Get("If-None-Match") == "*"
			if (ifRev == "") != create {
				http.Error(w, "PUT takes If-Match, or If-None-Match: * for the first", http.StatusPreconditionRequired)
				return
			}
			doc, err := io.ReadAll(http.MaxBytesReader(w, r.Body, o.MaxBytes))
			if err != nil {
				http.Error(w, http.StatusText(http.StatusRequestEntityTooLarge), http.StatusRequestEntityTooLarge)
				return
			}
			if !bytes.HasPrefix(bytes.TrimSpace(doc), []byte("{")) || !json.Valid(doc) {
				http.Error(w, "the session is a JSON object", http.StatusBadRequest)
				return
			}
			rev, err := o.Store.Put(subject, doc, ifRev)
			switch {
			case errors.Is(err, ErrStale):
				http.Error(w, http.StatusText(http.StatusPreconditionFailed), http.StatusPreconditionFailed)
			case err != nil:
				http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
			default:
				w.Header().Set("ETag", `"`+rev+`"`)
				w.WriteHeader(http.StatusNoContent)
			}
		default:
			w.Header().Set("Allow", "GET, HEAD, PUT")
			http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
		}
	})
}

// revOf is the revision in an entity tag, weak or strong.
func revOf(etag string) string {
	return strings.Trim(strings.TrimPrefix(strings.TrimSpace(etag), "W/"), `"`)
}

// Dir is a Store of one file per subject under a directory, for a host with nowhere else to keep
// sessions. A revision is the document's SHA-256.
// ponytail: one lock for every subject; a lock per subject if writes ever queue.
func Dir(path string) Store { return &dir{path: path} }

type dir struct {
	path string
	mu   sync.Mutex
}

func hash(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

// The file is named by the subject's hash, so no subject can name a path.
func (d *dir) file(subject string) string {
	return filepath.Join(d.path, hash([]byte(subject))+".json")
}

func (d *dir) Get(subject string) ([]byte, string, error) {
	doc, err := os.ReadFile(d.file(subject))
	if errors.Is(err, os.ErrNotExist) {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	return doc, hash(doc), nil
}

func (d *dir) Put(subject string, doc []byte, ifRev string) (string, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	_, rev, err := d.Get(subject)
	if err != nil {
		return "", err
	}
	if rev != ifRev {
		return "", ErrStale
	}
	if err := os.MkdirAll(d.path, 0o700); err != nil {
		return "", err
	}
	// Written whole beside the file, then renamed over it, so a crash leaves the old document.
	tmp := d.file(subject) + ".tmp"
	if err := os.WriteFile(tmp, doc, 0o600); err != nil {
		return "", err
	}
	return hash(doc), os.Rename(tmp, d.file(subject))
}
