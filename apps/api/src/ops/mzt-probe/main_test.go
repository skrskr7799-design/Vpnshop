package main

import (
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"testing"
	"time"
)

func TestEndpointAllowlist(t *testing.T) {
	for index, service := range []string{"public-api", "admin-api", "worker", "billing", "notifications"} {
		path := "/ready"
		if index == 0 {
			path = "/api/ready"
		}
		want := fmt.Sprintf("http://127.0.0.1:%d%s", 3000+index, path)
		if got := endpoint(service); got != want {
			t.Errorf("%s endpoint = %q, want %q", service, got, want)
		}
	}
	for _, args := range [][]string{
		nil, {"public-api", "worker"}, {""}, {"PUBLIC-API"}, {"127.0.0.1"}, {"http://127.0.0.1:3000/api/ready"},
		{"http://192.0.2.1:3000/api/ready"}, {"http://[::1]:3000/api/ready"}, {"--help"},
	} {
		if got := run(args); got != 2 {
			t.Errorf("run(%q) = %d, want 2", args, got)
		}
	}
}

func TestHTTPStatuses(t *testing.T) {
	for _, status := range []int{200, 204, 299, 300, 302, 304, 307, 400, 401, 429, 500, 503} {
		t.Run(fmt.Sprint(status), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(status)
			}))
			defer server.Close()
			if got := ready(server.URL, time.Second); got != (status < 300) {
				t.Errorf("status %d: got ready=%t", status, got)
			}
		})
	}
}

func TestNoRedirects(t *testing.T) {
	var redirected atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		redirected.Add(1)
		w.WriteHeader(204)
	}))
	defer other.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/followed" {
			redirected.Add(1)
			w.WriteHeader(204)
			return
		}
		location := r.URL.Query().Get("to")
		if location == "self" {
			location = r.URL.RequestURI()
		}
		w.Header().Set("Location", location)
		w.WriteHeader(302)
	}))
	defer server.Close()
	for _, target := range []string{"/followed", "self", other.URL} {
		if ready(server.URL+"/?to="+url.QueryEscape(target), time.Second) {
			t.Errorf("redirect to %q was ready", target)
		}
	}
	if got := redirected.Load(); got != 0 {
		t.Errorf("followed %d redirects", got)
	}
}

func TestTimeoutBeforeHeaders(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	}))
	defer server.Close()
	if ready(server.URL, 50*time.Millisecond) {
		t.Fatal("a server that never responds was ready")
	}
}

func TestSuccessfulHeadersWithStalledBody(t *testing.T) {
	canceled := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "99999999")
		w.WriteHeader(200)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		close(canceled)
	}))
	defer server.Close()
	if !ready(server.URL, time.Second) {
		t.Fatal("successful headers were rejected")
	}
	select {
	case <-canceled:
	case <-time.After(time.Second):
		t.Fatal("client did not close the stalled response")
	}
}

func TestConnectionRefused(t *testing.T) {
	socket, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := socket.Addr().String()
	socket.Close()
	if ready("http://"+address, time.Second) {
		t.Fatal("closed listener was ready")
	}
}

func TestDoesNotUseSystemProxy(t *testing.T) {
	var calls atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(200)
	}))
	defer proxy.Close()
	t.Setenv("HTTP_PROXY", proxy.URL)
	t.Setenv("http_proxy", proxy.URL)
	t.Setenv("NO_PROXY", "")
	t.Setenv("no_proxy", "")
	// A non-resolving target via the internal helper detects ambient proxy use
	// even though Go's proxy-from-env already exempts the production loopback.
	if ready("http://mzt-probe.invalid", 150*time.Millisecond) || calls.Load() != 0 {
		t.Fatal("probe used a process environment proxy")
	}
}
