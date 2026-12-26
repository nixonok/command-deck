export type GitInfo = { branch: string; upstream: string; ahead: number; behind: number; dirty: number }

export type Limits = {
  fiveHour?: { pct: number; resetsAt?: string }
  sevenDay?: { pct: number; resetsAt?: string }
  ctxTokens?: number
  ctxWindow: number
  ctxPct: number
}

/** `unknown`: the check could not run or be read, which is never shown as a pass and never sent to the model. */
export type Check = { state: 'idle' | 'ask' | 'running' | 'pass' | 'fail' | 'unknown'; command: string; note?: string }

/** One reminder. `date` is YYYY-MM-DD; without it the item waits for `waitsFor`, or for the person. */
export type LaterItem = { title: string; date?: string; waitsFor?: string }

declare module 'claude-code' {
  interface PluginState {
    'command-deck': {
      git: GitInfo | null
      limits: Limits
      check: Check
      later: LaterItem[]
    }
  }
}
