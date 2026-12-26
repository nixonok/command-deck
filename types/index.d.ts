export type Tier = 'haiku' | 'sonnet' | 'opus'
export type Status = 'todo' | 'doing' | 'done' | 'failed' | 'skipped'

export type Task = {
  id: number
  title: string
  tier: Tier
  why: string
  status: Status
  tokens: number
  startedAt?: number
  endedAt?: number
  note?: string
  parallel?: boolean
  /** What an open card waits for (a date, a release, the person). Never sent as work to do until `until` is reached. */
  later?: string
  /** The first day (YYYY-MM-DD) a waiting card can be worked on; without it the card waits until its status changes. */
  until?: string
}

export type GitInfo = {
  branch: string
  upstream: string
  ahead: number
  behind: number
  branches: { name: string; upstream: string; track: string }[]
  dirty: string[]
}

export type Savings = {
  graft: number
  optimizer: number
  caveman: number
  ponytail: number
  graphify: number
  // Command Deck's own savings, in input-token equivalents
  keepwarm: number
  fresh: number
  routing: number
  tools: number
}

export type CtxPart = { name: string; tokens: number; kind: 'used' | 'free' | 'buffer' | 'deferred' }
export type CtxServer = { server: string; tokens: number; loaded: number }

export type Limits = {
  fiveHour?: { pct: number; resetsAt?: string }
  sevenDay?: { pct: number; resetsAt?: string }
  ctxTokens?: number
  ctxWindow: number
  ctxPct: number
  usd?: number
  parts?: CtxPart[]
  servers?: CtxServer[]
  skillTokens?: number
  /** names of the skills and plugins the chat lists, lowercase, to tell which optional tools are installed */
  skills?: string[]
  /** each listed skill and what its listing costs in every chat */
  skillCosts?: { name: string; tokens: number }[]
}

export type Learn = { tip: string; text: string; isLoading: boolean; isSaved: boolean }

export type Hist = { at: number; title: string; tier: Tier; status: string; tokens: number }

// ---------------------------------------------------------------- the live side (ported from Flightdeck, MIT)
export type Moment = 'before a plan' | 'error repeats' | 'before done'

export type Bucket = 'file' | 'shell' | 'other'

/** rule: settings allowed it. ask: put to the decider, outcome pending. cleared: asked, then ran. deny: refused. */
export type Verdict = 'rule' | 'ask' | 'cleared' | 'deny'

export type Main = {
  model: string
  effort: string
  mode: string
  steps: number
  isRunning: boolean
  /** The main loop's last answered request: time to its first piece of response. Null until one is measured. */
  speed?: { ttftMs: number } | null
  /** Compactions of the main conversation in this chat. */
  compactions: number
}

export type Consult = { id: string; at: number; endAt: number | null; moment: Moment; via: string }

export type Architect = { consults: Consult[]; ids: string[]; seen: string[]; lastAdvice: string }

export type Check = {
  id: string
  tool: string
  bucket: Bucket
  verdict: Verdict
  inSubagent: boolean
  detail: string
  at: number
}

export type Tally = { rule: number; ask: number; cleared: number; deny: number }

export type Gate = { recent: Check[]; totals: Record<Bucket, Tally> }

export type ToolNote = { tool: string; text: string; isError: boolean }

export type AgentCard = {
  id: string
  type: string
  model: string
  description: string
  status: string
  spawnedAt: number
  endedAt: number | null
  /** The agent's context now: input + cache read + cache write of its latest step. */
  ctx: number
  /** Output tokens summed over its steps. */
  out: number
  steps: number
  lastStop: string | null
  tools: ToolNote[]
  answer: string
  /** The agent's own task list (TodoWrite / TaskCreate / TaskUpdate): task key → done. Empty when it keeps none. */
  list: Record<string, boolean>
}

/** A model loop whose id matches no card: a workflow agent, a compaction or a memory fork. */
export type Loop = { id: string; steps: number; firstAt: number; lastAt: number; isDone: boolean }

export type LogLine = {
  at: number
  who: string
  text: string
  agentId: string | null
  kind: 'info' | 'error' | 'consult' | 'done'
}

export type Turn = {
  edits: number
  errorStreak: number
  errors: number
  isReviewing: boolean
  startedAt: number
  costAtStart: number | null
}

export type Receipt = {
  durationMs: number
  agents: number
  edits: number
  errors: number
  costDelta: number | null
  reason: string
}

export type View = { expanded: string | null; gateOpen: Bucket | null }

export type Roster = { architectTypes: string[] }

declare module 'claude-code' {
  interface PluginState {
    'command-deck': {
      tasks: Task[]
      usage: Record<string, number>
      savings: Savings
      git: GitInfo | null
      limits: Limits
      tip: number
      learn: Learn | null
      min: Record<string, boolean>
      order: string[] | null
      history: Hist[]
      arrange: boolean
      verify: { state: 'idle' | 'ask' | 'running' | 'pass' | 'fail'; command: string; note?: string }
      effortStats: Record<string, { turns: number; out: number; flailed: number }>
      effort: string
      rtk: { state: 'active' | 'inactive' | 'missing'; saved: number } | null
      hint: { text: string; before: string; dir: string; rule?: string } | null
      weight: {
        book: { since: number; last: Record<string, number>; cost: Record<string, { name: string; tokens: number }>; off: string[]; keep: string[]; auto?: boolean }
        pruned: string[]
      }
      main: Main
      architect: Architect
      gate: Gate
      agents: AgentCard[]
      loops: Loop[]
      log: LogLine[]
      turn: Turn
      receipt: Receipt | null
      view: View
      roster: Roster
    }
  }
}
