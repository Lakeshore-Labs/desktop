# HALCYON

The desktop with its agent at the centre, in the manner of visionOS's glass: a glass orb in the middle of the screen,
the prompt under it and the conversation above it, with no list of threads. The agent works the desktop through the
tools the desktop registers with WebMCP, which harness-ui offers it as page tools, so it opens, arranges and themes
what is around the orb. While a window is open the orb docks in the corner above the chrome.

Open `?shell=sounder`, `?shell=nacre` or `?shell=cairn` to try that shell and its suggested skin. Any built-in name
works. A shell link starts with an empty desktop. The ordinary page starts in HALCYON and reopens the saved desktop.

- `orb.tsx`: the orb, the prompt, suggestion chips, the conversation and the caption a short answer rises as, drawn
  with assistant-ui's primitives over harness-ui's runtime (`AgentProvider`). A tool call and its approval, a question
  and an approval that names no call keep harness-ui's own parts, so an answer goes back exactly as harness-ui's
  thread sends it. The mic is the browser's dictation, through `AgentProvider`'s `dictation`.
- `eye.tsx`: the orb, animated with anime.js: idle, listening (typing or speaking), busy, and attention (waiting on an
  answer). It leans toward the pointer.
- `fx.tsx`: the room behind the desktop (a lake at the hour's light: day, dusk or night; `?time=` picks one), the
  opening, and the ornaments (status, weather, time, activity).
- `motion.tsx`: a window flies out of the orb when it opens; the desktop floats against the room with the pointer.
- `apps.tsx`: the host's own apps; Agent Log reads the real thread, the others are mock instruments.

```sh
pnpm --filter desktop-example-orb build
cd cmd/example && go run . -page ../../examples/orb/dist -agent 'npx -y @agentclientprotocol/claude-agent-acp'
```

Without a model, a recording in harness-ui's `traffic/` replays as the harness:
`-agent 'node <harness-ui>/traffic/replay-agent.mjs <harness-ui>/traffic/claude-02-approve/acp.jsonl'`, then ask
"Run the shell command `git init rec-approve` and tell me when done." (`claude-01-basic` answers "Read README.md in the
current directory and tell me in one sentence what it says." with a short answer, which rises as a caption.)
