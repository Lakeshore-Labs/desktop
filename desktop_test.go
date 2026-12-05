package desktop

import (
	"errors"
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
