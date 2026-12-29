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
	"slices"
	"strings"
	"sync"
)

// ErrStale is what Put answers when the stored revision is not the one the caller read.
var ErrStale = errors.New("desktop: the session changed since it was read")

// errBusy is a condition that still held each time the document changed under it.
var errBusy = errors.New("desktop: the session kept changing")

// Store keeps one document per subject. A subject with none has a nil document and an empty revision.
// A revision is sent quoted as a strong ETag, so it is of the characters RFC 9110 allows in one: visible,
// with no space and no double quote.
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
	// SubjectParam, where set, names the wildcard of the host's route that holds the subject, as "subject" does in
	// "/session/{subject}". A request whose path does not name the subject signed in is 403, and Store is not asked.
	SubjectParam string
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
		if o.SubjectParam != "" {
			if named := r.PathValue(o.SubjectParam); named == "" || named != subject {
				http.Error(w, http.StatusText(http.StatusForbidden), http.StatusForbidden)
				return
			}
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodPut {
			w.Header().Set("Allow", "GET, HEAD, PUT")
			http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
			return
		}
		match, matchOK := parseCondition(r.Header.Values("If-Match"))
		none, noneOK := parseCondition(r.Header.Values("If-None-Match"))
		if !matchOK || !noneOK {
			http.Error(w, "If-Match and If-None-Match take * or a list of quoted entity tags", http.StatusBadRequest)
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
			// If-Match first, then If-None-Match (RFC 9110 §13.2.2).
			if match.given() && !match.strong(true, rev) {
				http.Error(w, http.StatusText(http.StatusPreconditionFailed), http.StatusPreconditionFailed)
				return
			}
			w.Header().Set("ETag", `"`+rev+`"`)
			w.Header().Set("Cache-Control", "private, no-cache")
			if none.weak(true, rev) {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Write(doc)
		case http.MethodPut:
			// A write names what it replaces, so two devices cannot silently overwrite each other.
			if !match.given() && !none.any {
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
			rev, err := put(o.Store, subject, doc, match, none)
			switch {
			case errors.Is(err, ErrStale):
				http.Error(w, http.StatusText(http.StatusPreconditionFailed), http.StatusPreconditionFailed)
			case errors.Is(err, errBusy):
				http.Error(w, http.StatusText(http.StatusServiceUnavailable), http.StatusServiceUnavailable)
			case err != nil:
				http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
			default:
				w.Header().Set("ETag", `"`+rev+`"`)
				w.WriteHeader(http.StatusNoContent)
			}
		}
	})
}

// putTries bounds how often a PUT is tried again as the document changes under a condition that still holds.
const putTries = 8

// put replaces the document if the request's conditions hold: ErrStale when they do not. The caller has checked that
// there is an If-Match, or an If-None-Match: *.
func put(s Store, subject string, doc []byte, match, none condition) (string, error) {
	// One revision, or none, is a condition Store.Put checks itself.
	if !match.given() {
		return s.Put(subject, doc, "")
	}
	if !match.any && !none.given() && len(match.tags) == 1 {
		// An empty revision is Put's for no document, which no If-Match matches.
		if t := match.tags[0]; !t.weak && t.rev != "" {
			return s.Put(subject, doc, t.rev)
		}
		return "", ErrStale
	}
	// Any other is checked against the document there is, and again if that changes before the write.
	for range putTries {
		old, rev, err := s.Get(subject)
		if err != nil {
			return "", err
		}
		if !match.strong(old != nil, rev) || none.weak(old != nil, rev) {
			return "", ErrStale
		}
		if rev, err = s.Put(subject, doc, rev); !errors.Is(err, ErrStale) {
			return rev, err
		}
	}
	return "", errBusy
}

// condition is what If-Match or If-None-Match holds: * or entity tags. One with neither was not given.
type condition struct {
	any  bool
	tags []etag
}

type etag struct {
	rev  string
	weak bool
}

func (c condition) given() bool { return c.any || len(c.tags) > 0 }

// strong is whether the document matches by strong comparison (RFC 9110 §8.8.3.2), as If-Match asks. The
// handler's own tags are all strong, so only the request's may be weak.
func (c condition) strong(exists bool, rev string) bool {
	return exists && (c.any || slices.Contains(c.tags, etag{rev: rev}))
}

// weak is whether it matches by weak comparison, as If-None-Match asks.
func (c condition) weak(exists bool, rev string) bool {
	return exists && (c.any || slices.ContainsFunc(c.tags, func(t etag) bool { return t.rev == rev }))
}

// parseCondition reads a header's lines as one list (RFC 9110 §5.3), passing over its empty elements (§5.6.1).
// It is not ok when they are neither * nor entity tags.
func parseCondition(lines []string) (c condition, ok bool) {
	s := strings.Trim(strings.Join(lines, ", "), " \t")
	if s == "*" {
		return condition{any: true}, true
	}
	for {
		s = strings.TrimLeft(s, " \t,")
		if s == "" {
			return c, true
		}
		tag, weak := strings.CutPrefix(s, "W/")
		if !strings.HasPrefix(tag, `"`) {
			return condition{}, false
		}
		rev, rest, closed := strings.Cut(tag[1:], `"`)
		// A tag has no space or control character in it, and only a comma follows one.
		rest = strings.TrimLeft(rest, " \t")
		if !closed || strings.ContainsFunc(rev, func(r rune) bool { return r <= ' ' || r == 0x7f }) ||
			rest != "" && rest[0] != ',' {
			return condition{}, false
		}
		c.tags = append(c.tags, etag{rev, weak})
		s = rest
	}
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
