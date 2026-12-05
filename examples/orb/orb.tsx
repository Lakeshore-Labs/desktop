// The agent at the desktop's centre: its eye (eye.tsx) low in the middle, the prompt under it, and the conversation
// floating above it. Drawn with assistant-ui's primitives over harness-ui's runtime (AgentProvider), so
// nothing here speaks a protocol of its own. What the agent asks of the user keeps harness-ui's own parts: a tool call
// and its approval (ToolWithApproval), a question (ElicitationPrompt) and an approval that names no call
// (StandaloneApproval), so an answer goes back exactly as harness-ui's thread sends it.
import { useEffect, useState } from 'react'
import { AuiIf, ComposerPrimitive, MessagePartPrimitive, MessagePrimitive, SuggestionPrimitive, ThreadListPrimitive, ThreadPrimitive, useAuiState } from '@assistant-ui/react'
import { useAgent } from '@harness-ui/ui'
import { AgentQueue } from '@harness-ui/ui/components/agent-queue'
import { Alert, AlertAction, AlertDescription } from '@harness-ui/ui/components/alert'
import { ToolWithApproval, StandaloneApproval } from '@harness-ui/ui/components/approval'
import { ElicitationPrompt } from '@harness-ui/ui/components/elicitation'
import { SubagentCard, useSubagents } from '@harness-ui/ui/components/subagents'
import { MarkdownText } from '@harness-ui/ui/components/assistant-ui/elements/markdown-text'
import { Eye, type EyeState } from './eye.tsx'
import { Reveal } from './fx.tsx'

/** What the agent is doing, as the eye and the HUD show it. Waiting on the user: an approval or a question holds the
 *  turn (the last message requires an action). */
export function useEyeState(): EyeState {
  const running = useAuiState((s) => s.thread.isRunning)
  const waiting = useAuiState((s) => s.thread.messages.at(-1)?.status?.type === 'requires-action')
  const typing = useAuiState((s) => s.composer.text.trim().length > 0)
  const dictating = useAuiState((s) => s.composer.dictation != null)
  return waiting ? 'attention' : running ? 'busy' : typing || dictating ? 'listening' : 'idle'
}

/** Only a completed answer can rise as a caption. */
function useAnswer() {
  return useAuiState((s) => {
    const m = s.thread.messages.at(-1)
    if (s.thread.isRunning || m?.role !== 'assistant' || m.status.type !== 'complete') return ''
    return m.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ').trim()
  })
}
const SHORT = 240

export function Orb({ docked = false }: { docked?: boolean }) {
  const { error, dismissError } = useAgent()
  const running = useAuiState((s) => s.thread.isRunning)
  const state = useEyeState()
  const empty = useAuiState((s) => s.thread.messages.length === 0)
  const dictating = useAuiState((s) => s.composer.dictation != null)
  // The conversation shows while there is one; folded, the orb alone stays. It unfolds when a message goes.
  const [folded, setFolded] = useState(false)
  // A short answer rises out of the orb as a caption instead; "Show conversation" opens the whole of it.
  const [expanded, setExpanded] = useState(false)
  const count = useAuiState((s) => s.thread.messages.length)
  useEffect(() => { if (count) { setFolded(false); setExpanded(false) } }, [count])
  const answer = useAnswer()
  const caption = !!answer && answer.length <= SHORT && !error && !expanded && !folded
  return (
    // The chat's own UI, which harness-ui's page tools leave out of what they show the agent.
    <div data-harness-ui-private className={`orb-layer${docked ? ' docked' : ''}`}>
      {caption ? (
        <figure className="orb-caption" aria-live="polite">
          <p><Reveal text={answer} ms={28} /></p>
          <button type="button" onClick={() => setExpanded(true)}>Show conversation</button>
        </figure>
      ) : null}
      {!empty && !folded && !caption ? (
        <section className="orb-talk" aria-label="Conversation">
          <header className="orb-talk-head">
            <ThreadListPrimitive.New disabled={running}>New conversation</ThreadListPrimitive.New>
            <button type="button" onClick={() => setFolded(true)} aria-label="Hide the conversation">Hide</button>
          </header>
          <ThreadPrimitive.Viewport className="orb-scroll">
            <ThreadPrimitive.Messages>{() => <Message />}</ThreadPrimitive.Messages>
          </ThreadPrimitive.Viewport>
        </section>
      ) : null}
      {empty && !docked ? <Greeting /> : null}
      {folded && !empty ? (
        <button type="button" className="orb-unfold" onClick={() => setFolded(false)}>Show conversation</button>
      ) : null}
      <div className={`orb${dictating ? ' voice' : ''}`}>
        <div className="orb-ripples" aria-hidden="true"><i /><i /><i /></div>
        <Eye state={state} size={docked ? 82 : empty ? 260 : 190} />
        <ComposerPrimitive.Root className="orb-prompt">
          <div className="orb-notices">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error.message}</AlertDescription>
                <AlertAction><button type="button" onClick={dismissError}>Dismiss</button></AlertAction>
              </Alert>
            ) : null}
            <AgentQueue />
          </div>
          <div className="orb-composer">
            <svg className="orb-prompt-mark" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 3l1.8 4.9L18.7 9.7l-4.9 1.8L12 16.4l-1.8-4.9L5.3 9.7l4.9-1.8Z" /></svg>
            <ComposerPrimitive.Input className="orb-input" placeholder={running ? 'Working… you can keep typing' : 'Ask HALCYON'} rows={1} autoFocus submitMode="enter" addAttachmentOnPaste={false} />
            {/* voice: the browser's dictation, through harness-ui's dictation adapter (AgentProvider's `dictation`) */}
            <AuiIf condition={(s) => s.thread.capabilities.dictation && s.composer.dictation == null}>
              <ComposerPrimitive.Dictate className="orb-mic" aria-label="Speak">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
              </ComposerPrimitive.Dictate>
            </AuiIf>
            <AuiIf condition={(s) => s.composer.dictation != null}>
              <ComposerPrimitive.StopDictation className="orb-mic on" aria-label="Stop speaking"><span className="orb-stop-icon" /></ComposerPrimitive.StopDictation>
            </AuiIf>
            <AuiIf condition={(s) => s.composer.canCancel}>
              <ComposerPrimitive.Cancel className="orb-send stop" aria-label="Stop"><span className="orb-stop-icon" /></ComposerPrimitive.Cancel>
            </AuiIf>
            <AuiIf condition={(s) => !s.composer.canCancel}>
              <ComposerPrimitive.Send className="orb-send" aria-label="Send">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
              </ComposerPrimitive.Send>
            </AuiIf>
          </div>
        </ComposerPrimitive.Root>
        {docked ? null : <Chips empty={empty} />}
      </div>
    </div>
  )
}

// Glass chips under the prompt: the host's starter prompts on a new thread (assistant-ui's suggestions, given to
// AgentProvider), the agent's own follow-ups after a turn. Each sends as if typed.
const CHIP = <button type="button" className="orb-chip" />
function Chips({ empty }: { empty: boolean }) {
  // two stable selections: a selector that builds a new array each time never settles (React's update-depth error)
  const running = useAuiState((s) => s.thread.isRunning)
  const followups = useAuiState((s) => s.thread.suggestions)
  if (empty)
    return (
      <div className="orb-chips">
        <ThreadPrimitive.Suggestions>
          {() => <SuggestionPrimitive.Trigger render={CHIP} send><SuggestionPrimitive.Title /></SuggestionPrimitive.Trigger>}
        </ThreadPrimitive.Suggestions>
      </div>
    )
  if (running || !followups.length) return null
  return (
    <div className="orb-chips">
      {followups.map((f, i) => <ThreadPrimitive.Suggestion key={i} prompt={f.prompt} render={CHIP} send>{f.title ?? f.prompt}</ThreadPrimitive.Suggestion>)}
    </div>
  )
}

function Greeting() {
  const h = new Date().getHours()
  const hello = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  return (
    <div className="orb-greeting">
      <h1><Reveal text={hello} ms={90} /></h1>
      <p><Reveal text="Ask HALCYON to open apps, arrange your space, or change how it looks." ms={35} /></p>
    </div>
  )
}

function Message() {
  const role = useAuiState((s) => s.message.role)
  return role === 'user' ? <UserMessage /> : <AssistantMessage />
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="orb-msg user">
      <MessagePrimitive.Parts />
    </MessagePrimitive.Root>
  )
}

function AssistantMessage() {
  const { tasks, home, childOf } = useSubagents()
  const id = useAuiState((s) => s.message.id)
  const isLast = useAuiState((s) => s.message.isLast)
  const status = useAuiState((s) => s.message.status)
  const thinking = useAuiState((s) => s.message.status?.type === 'running' && s.message.content.length === 0)
  return (
    <MessagePrimitive.Root className="orb-msg agent">
      {thinking ? <div className="orb-thinking"><span /><span /><span /></div> : null}
      <MessagePrimitive.Parts>
        {({ part }) => {
          if (childOf(part)) return false
          if (part.type === 'text') return <MarkdownText />
          if (part.type === 'tool-call') return part.toolUI ?? <ToolWithApproval {...part} />
          if (part.type === 'image') return <MessagePartPrimitive.Image />
          return null
        }}
      </MessagePrimitive.Parts>
      {/* A child with no parts in the thread yet can already be waiting for approval. */}
      {[...tasks.keys()].filter((task) => home.has(task) ? home.get(task) === id : isLast).map((task) => <SubagentCard key={task} id={task} />)}
      {status?.type === 'incomplete' ? <p role="status">{status.reason === 'cancelled' ? 'Stopped' : 'Incomplete answer'}</p> : null}
      {isLast ? (
        <>
          <ElicitationPrompt />
          <StandaloneApproval />
        </>
      ) : null}
    </MessagePrimitive.Root>
  )
}
