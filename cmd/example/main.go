// The example binary: it serves the built example page, keeps its session, and serves the MCP Apps
// sandbox proxy on a second address, so on another origin. It demonstrates the library and is not a
// product: it has no sign-in, so every visitor shares one session. It is a module of its own, so
// what it borrows (MCPbox’s sandbox proxy and the agent routes from harness-ui) is no dependency of the library.
// Every request must name the address it listens on as its Host and, where it has one, as its Origin, so a page of
// another site cannot post to it and a name pointed at this machine is not answered.
//
// With -agent it also serves a chat's routes at /agent/, for examples/chat. The agent runs in this directory with the
// operator's own environment, and whoever reaches the address drives it: keep the address on localhost.
//
//	pnpm --filter desktop-example-chat build && (cd cmd/example && go run . -page ../../examples/chat/dist -agent 'npx -y @agentclientprotocol/claude-agent-acp')
//
//	pnpm --filter @lakeshore-labs/desktop-react build-example && (cd cmd/example && go run . -page ../../packages/react/example/dist)
package main

import (
	"context"
	"flag"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strings"

	"github.com/Lakeshore-Labs/desktop"
	"github.com/Lakeshore-Labs/harness-ui/agent"
	"github.com/Lakeshore-Labs/harness-ui/server"
	"github.com/Lakeshore-Labs/mcpbox/sandbox"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func main() {
	addr := flag.String("addr", "localhost:5392", "the address to listen on")
	page := flag.String("page", "packages/react/example/dist", "the built example page")
	data := flag.String("data", ".sessions", "where sessions are kept")
	proxy := flag.String("sandbox", "localhost:5393", "the address the MCP Apps sandbox proxy listens on")
	acp := flag.String("agent", "", "the command of an ACP agent for the chat's routes at /agent/; none when empty")
	flag.Parse()
	// Requests are answered for this address alone, so it names the host a browser will: not 0.0.0.0 or [::].
	host, _, err := net.SplitHostPort(*addr)
	if err != nil || host == "" || net.ParseIP(host).IsUnspecified() {
		log.Fatalf("-addr %q: give the host a browser will name and a port, as localhost:5392", *addr)
	}
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatal(err)
	}
	// The Host a browser sends for it: the host and the port it was given (the one chosen, for port 0), and the host
	// alone on port 80, which a browser leaves out.
	_, port, _ := net.SplitHostPort(listener.Addr().String())
	// As a browser writes it: in lower case, an IPv6 host in its brackets, and port 80 left out.
	if ip := net.ParseIP(host); ip != nil {
		host = ip.String() // an IPv6 address in its short form
	}
	own := strings.TrimSuffix(net.JoinHostPort(strings.ToLower(host), port), ":80")

	mux := http.NewServeMux()
	mux.Handle("/session", desktop.Handler(desktop.Options{
		Subject: func(*http.Request) (string, error) { return "example", nil },
		Store:   desktop.Dir(*data),
	}))
	if command := strings.Fields(*acp); len(command) > 0 {
		mux.Handle("/agent/", http.StripPrefix("/agent", chat(command)))
	} else {
		// The chat reads these on startup, even when the desktop is running without an agent.
		for route, body := range map[string]string{
			"GET /agent/capabilities": `{}`,
			"GET /agent/options":      `{"configOptions":[]}`,
			"GET /agent/threads":      `[]`,
		} {
			mux.HandleFunc(route, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				io.WriteString(w, body)
			})
		}
	}
	mux.Handle("/", http.FileServer(http.Dir(*page)))
	// The proxy runs only in a page of localhost or 127.0.0.1, its default; the Vite example uses it too.
	go func() { log.Fatal(http.ListenAndServe(*proxy, sandbox.Handler())) }()
	log.Printf("the example is at http://%s", own)
	log.Fatal(http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != own || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+own) {
			http.Error(w, "this is "+own+"'s alone", http.StatusForbidden)
			return
		}
		// No page may frame the desktop: a framed page at its origin could otherwise leave its sandbox.
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'")
		mux.ServeHTTP(w, r)
	})))
}

// chat is harness-ui's routes over one ACP agent, started from its command on its standard input and output, as
// harness-ui's own binary starts one. The page's WebMCP tools reach the agent as the MCP server "desktop".
func chat(command []string) http.Handler {
	cmd := exec.Command(command[0], command[1:]...)
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		log.Fatal(err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		log.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		log.Fatal(err)
	}
	dir, err := os.Getwd()
	if err != nil {
		log.Fatal(err)
	}
	a, err := agent.New(context.Background(), struct {
		io.Reader
		io.Writer
	}{stdout, stdin}, agent.Options{Cwd: dir, AppTools: &mcp.Implementation{Name: "desktop"}})
	if err != nil {
		log.Fatal(err)
	}
	go func() {
		<-a.Done()
		log.Fatal("the agent exited")
	}()
	return server.Handler(func(*http.Request) (*agent.Agent, error) { return a, nil }, server.Threads{})
}
