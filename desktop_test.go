package desktop

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSession(t *testing.T) {
	h := Handler(Options{
		Subject: func(r *http.Request) (string, error) {
			if u := r.Header.Get("User"); u != "" {
				return u, nil
			}
			return "", errors.New("not signed in")
		},
		Store:    Dir(t.TempDir()),
		MaxBytes: 64,
	})
	do := func(method, user, body string, headers ...string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/session", strings.NewReader(body))
		r.Header.Set("User", user)
		for i := 0; i < len(headers); i += 2 {
			r.Header.Set(headers[i], headers[i+1])
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	want := func(w *httptest.ResponseRecorder, code int) {
		t.Helper()
		if w.Code != code {
			t.Fatalf("got %d %s, want %d", w.Code, w.Body, code)
		}
	}

	want(do("GET", "", ""), 401)
	want(do("GET", "ann", ""), 404)
	want(do("PUT", "ann", `{"a":1}`), 428)
	first := do("PUT", "ann", `{"a":1}`, "If-None-Match", "*")
	want(first, 204)
	etag := first.Header().Get("ETag")

	// What is not a JSON object, or is over MaxBytes, is refused.
	want(do("PUT", "ann", `[1]`, "If-Match", etag), 400)
	want(do("PUT", "ann", `{"a":"`+strings.Repeat("x", 64)+`"}`, "If-Match", etag), 413)

	second := do("PUT", "ann", `{"a":2}`, "If-Match", etag)
	want(second, 204)
	// A write from the revision read before is stale, and leaves the document as it was.
	want(do("PUT", "ann", `{"a":3}`, "If-Match", etag), 412)
	want(do("PUT", "ann", `{"a":3}`, "If-None-Match", "*"), 412)
	got := do("GET", "ann", "")
	want(got, 200)
	// A shared cache must not keep one subject's document for another.
	if cc := got.Header().Get("Cache-Control"); cc != "private, no-cache" {
		t.Fatalf("Cache-Control %q", cc)
	}
	if got.Body.String() != `{"a":2}` || got.Header().Get("ETag") != second.Header().Get("ETag") {
		t.Fatalf("got %s %s", got.Body, got.Header().Get("ETag"))
	}
	want(do("GET", "ann", "", "If-None-Match", second.Header().Get("ETag")), 304)

	// One subject never reads or writes another's.
	want(do("GET", "bob", ""), 404)
	want(do("PUT", "bob", `{"b":1}`, "If-Match", second.Header().Get("ETag")), 412)
}

// spy is a Store in memory whose revisions count up. before runs ahead of each Put, as another device's write would.
type spy struct {
	doc    []byte
	rev    int
	gets   int
	puts   []string
	before func(*spy)
}

func (s *spy) write(doc string) { s.doc = []byte(doc); s.rev++ }

func (s *spy) current() string {
	if s.doc == nil {
		return ""
	}
	return fmt.Sprintf("r%d", s.rev)
}

func (s *spy) Get(string) ([]byte, string, error) { s.gets++; return s.doc, s.current(), nil }

func (s *spy) Put(_ string, doc []byte, ifRev string) (string, error) {
	s.puts = append(s.puts, ifRev)
	if s.before != nil {
		s.before(s)
	}
	if ifRev != s.current() {
		return "", ErrStale
	}
	s.write(string(doc))
	return s.current(), nil
}

func ann(*http.Request) (string, error) { return "ann", nil }

// send serves one request; each header is a line of its own, "Name: value".
func send(h http.Handler, method, path string, headers ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(`{"new":1}`))
	for _, line := range headers {
		name, value, _ := strings.Cut(line, ": ")
		r.Header.Add(name, value)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestConditions(t *testing.T) {
	for _, c := range []struct {
		method  string
		exists  bool // a document at revision r1
		headers []string
		want    int
	}{
		// If-Match is by strong comparison.
		{"PUT", true, []string{`If-Match: "r1"`}, 204},
		{"PUT", true, []string{`If-Match: W/"r1"`}, 412},
		{"PUT", true, []string{`If-Match: "r0"`}, 412},
		{"PUT", false, []string{`If-Match: "r1"`}, 412},
		{"PUT", true, []string{`If-Match: *`}, 204},
		{"PUT", false, []string{`If-Match: *`}, 412},
		{"PUT", true, []string{`If-Match: "r0", "r1"`}, 204},
		{"PUT", true, []string{`If-Match: ,"r0",, "r1" ,`}, 204},
		{"PUT", true, []string{`If-Match: "r0"`, `If-Match: "r1"`}, 204},
		{"PUT", true, []string{`If-Match: "r0", W/"r1"`}, 412},
		{"PUT", false, []string{`If-Match: "r0", "r1"`}, 412},
		// An empty tag is a tag, and never makes a document as an empty revision would.
		{"PUT", false, []string{`If-Match: ""`}, 412},
		{"PUT", false, []string{`If-Match: "", "r1"`}, 412},
		// A comma may be in a tag, and a quoted star is one.
		{"PUT", true, []string{`If-Match: "r0,r1"`}, 412},
		{"PUT", true, []string{`If-Match: "*"`}, 412},

		// If-None-Match: * makes the first; both headers must hold.
		{"PUT", false, []string{`If-None-Match: *`}, 204},
		{"PUT", true, []string{`If-None-Match: *`}, 412},
		{"PUT", true, []string{`If-Match: "r1"`, `If-None-Match: *`}, 412},
		{"PUT", true, []string{`If-Match: "r1"`, `If-None-Match: "r0"`}, 204},
		{"PUT", true, []string{`If-Match: *`, `If-None-Match: W/"r1"`}, 412},

		// A PUT that names nothing it replaces.
		{"PUT", true, nil, 428},
		{"PUT", false, nil, 428},
		{"PUT", true, []string{`If-None-Match: "r0"`}, 428},
		{"PUT", true, []string{`If-Match: `}, 428},

		// Malformed.
		{"PUT", true, []string{`If-Match: r1`}, 400},
		{"PUT", true, []string{`If-Match: "r1`}, 400},
		{"PUT", true, []string{`If-Match: w/"r1"`}, 400},
		{"PUT", true, []string{`If-Match: "r1" "r2"`}, 400},
		{"PUT", true, []string{`If-Match: "r 1"`}, 400},
		{"PUT", true, []string{`If-Match: *, "r1"`}, 400},
		{"PUT", true, []string{`If-Match: "r1"`, `If-Match: r2`}, 400},
		{"PUT", false, []string{`If-None-Match: *, *`}, 400},
		{"GET", true, []string{`If-None-Match: r1`}, 400},

		// If-None-Match on a read is by weak comparison.
		{"GET", true, []string{`If-None-Match: "r1"`}, 304},
		{"HEAD", true, []string{`If-None-Match: "r1"`}, 304},
		{"GET", true, []string{`If-None-Match: W/"r1"`}, 304},
		{"GET", true, []string{`If-None-Match: "r0", W/"r1"`}, 304},
		{"GET", true, []string{`If-None-Match: "r0"`, `If-None-Match: "r1"`}, 304},
		{"GET", true, []string{`If-None-Match: *`}, 304},
		{"HEAD", true, []string{`If-None-Match: *`}, 304},
		{"GET", true, []string{`If-None-Match: "r0"`}, 200},
		{"GET", false, []string{`If-None-Match: *`}, 404},
		// If-Match on a read is judged first.
		{"GET", true, []string{`If-Match: "r1"`}, 200},
		{"GET", true, []string{`If-Match: "r0"`, `If-None-Match: "r1"`}, 412},
		{"GET", false, []string{`If-Match: *`}, 404},
	} {
		t.Run(fmt.Sprintf("%s exists=%v %q", c.method, c.exists, c.headers), func(t *testing.T) {
			s := &spy{}
			if c.exists {
				s.write(`{"old":1}`)
			}
			was := string(s.doc)
			w := send(Handler(Options{Subject: ann, Store: s}), c.method, "/session", c.headers...)
			if w.Code != c.want {
				t.Fatalf("got %d %s, want %d", w.Code, w.Body, c.want)
			}
			if wrote := string(s.doc) != was; wrote != (c.want == 204) {
				t.Fatalf("answered %d and the document is %s", w.Code, s.doc)
			}
			if w.Code == 304 && w.Header().Get("ETag") != `"r1"` {
				t.Fatalf("304 with ETag %q", w.Header().Get("ETag"))
			}
		})
	}
}

// A document that changes between the check and the write is checked again, never written over unchecked.
func TestConditionsRace(t *testing.T) {
	run := func(match string, before func(*spy)) (*spy, int) {
		s := &spy{before: before}
		s.write(`{"old":1}`)
		return s, send(Handler(Options{Subject: ann, Store: s}), "PUT", "/session", "If-Match: "+match).Code
	}
	once := func(f func(*spy)) func(*spy) {
		return func(s *spy) { s.before = nil; f(s) }
	}
	other := func(s *spy) { s.write(`{"other":1}`) }

	if s, code := run(`*`, once(other)); code != 204 || string(s.doc) != `{"new":1}` || len(s.puts) != 2 {
		t.Fatalf("*: %d %s after %q", code, s.doc, s.puts)
	}
	if s, code := run(`"r1", "r2"`, once(other)); code != 204 || string(s.doc) != `{"new":1}` {
		t.Fatalf("a list that names the new revision: %d %s", code, s.doc)
	}
	if s, code := run(`"r0", "r1"`, once(other)); code != 412 || string(s.doc) != `{"other":1}` || len(s.puts) != 1 {
		t.Fatalf("a list that does not: %d %s after %q", code, s.doc, s.puts)
	}
	if s, code := run(`*`, once(func(s *spy) { s.doc = nil })); code != 412 || s.doc != nil {
		t.Fatalf("* once it is deleted: %d %s", code, s.doc)
	}
	if s, code := run(`*`, other); code != 503 || len(s.puts) != putTries {
		t.Fatalf("* while it keeps changing: %d after %d tries", code, len(s.puts))
	}
	if s, code := run(`"r1"`, other); code != 412 || len(s.puts) != 1 {
		t.Fatalf("one tag: %d after %d tries", code, len(s.puts))
	}
}

func TestSubjectParam(t *testing.T) {
	serve := func(pattern, param string, subject func(*http.Request) (string, error)) (*spy, http.Handler) {
		s := &spy{}
		s.write(`{"old":1}`)
		mux := http.NewServeMux()
		mux.Handle(pattern, Handler(Options{Subject: subject, Store: s, SubjectParam: param}))
		return s, mux
	}
	for _, c := range []struct {
		pattern, param, subject, path string
		want                          int
	}{
		{"/session/{subject}", "subject", "ann", "/session/ann", 200},
		{"/session/{subject}", "subject", "a/b c", "/session/a%2Fb%20c", 200},
		{"/session/{subject}", "subject", "ann", "/session/bob", 403},
		{"/session/{subject}", "subject", "ann", "/session/Ann", 403},
		// The route has no such wildcard, or it is empty, even where the subject is too.
		{"/session", "subject", "ann", "/session", 403},
		{"/session/{subject...}", "subject", "", "/session/", 403},
		// Not set: the path is not looked at.
		{"/session/{subject}", "", "ann", "/session/bob", 200},
	} {
		s, h := serve(c.pattern, c.param, func(*http.Request) (string, error) { return c.subject, nil })
		if w := send(h, "GET", c.path); w.Code != c.want {
			t.Errorf("GET %s as %q on %s: got %d, want %d", c.path, c.subject, c.pattern, w.Code, c.want)
		}
		if c.want != 403 {
			continue
		}
		// Refused whatever the conditions, and the store is never asked.
		for _, header := range []string{`If-Match: "r0"`, `If-Match: *`, `If-None-Match: *`, `If-Match: r1`, `X: y`} {
			if w := send(h, "PUT", c.path, header); w.Code != 403 {
				t.Errorf("PUT %s with %s: got %d, want 403", c.path, header, w.Code)
			}
		}
		if s.gets != 0 || len(s.puts) != 0 {
			t.Errorf("%s: the store was asked", c.path)
		}
	}
	// No sign-in is still 401.
	_, h := serve("/session/{subject}", "subject", func(*http.Request) (string, error) { return "", errors.New("no") })
	if w := send(h, "GET", "/session/ann"); w.Code != 401 {
		t.Errorf("not signed in: got %d", w.Code)
	}
}
