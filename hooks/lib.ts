// Pure logic of Command Deck: no engine calls, so every function here is unit-testable.

import type { CtxPart, GitInfo, Savings, Status, Task, Tier } from '../types'

export const TIER_LABEL: Record<Tier, string> = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' }
export const TIER_COLOR: Record<Tier, string> = { haiku: 'green', sonnet: 'cyan', opus: 'magenta' }

// ---------------------------------------------------------------- routing

// ---------------------------------------------------------------- usage and bars

export type ModelUsageLike = {
  model?: string
  input_tokens?: number
  output_tokens?: number
  cache_creation_input_tokens?: number
}

export type ModelBucket = 'Haiku' | 'Sonnet' | 'Opus' | 'Fable' | 'Other'

export function modelBucket(model: string | undefined): ModelBucket {
  const m = (model ?? '').toLowerCase()
  if (m.includes('haiku')) return 'Haiku'
  if (m.includes('sonnet')) return 'Sonnet'
  if (m.includes('opus')) return 'Opus'
  if (m.includes('fable')) return 'Fable'
  return 'Other'
}

/** Tokens that were actually worked on: fresh input, cache writes and output (cache reads excluded). */
export function billed(u: ModelUsageLike): number {
  return (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
}

/** What a subagent's first request bills before any work: its system text, tool list and brief, which the main chat never pays. */
export const setupBilled = (u: ModelUsageLike): number => (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)

/** Tokens a Haiku subagent saved against the main chat doing the same work: the price gap on all it billed, less its setup. Below zero when the job was smaller than the setup. */
export const routingSaved = (billedAll: number, setup: number, ratio: number): number => Math.round(billedAll * ratio - setup)

export function shares(map: Record<string, number>): { name: ModelBucket; pct: number; tokens: number }[] {
  const names: ModelBucket[] = ['Haiku', 'Sonnet', 'Opus', 'Fable', 'Other']
  const total = names.reduce((sum, n) => sum + (map[n] ?? 0), 0)
  // Fable and Other get a row only once they have tokens: not every account has them
  return names
    .filter(n => (n !== 'Other' && n !== 'Fable') || (map[n] ?? 0) > 0)
    .map(name => ({ name, tokens: map[name] ?? 0, pct: total ? ((map[name] ?? 0) / total) * 100 : 0 }))
}

export function barColor(pct: number): string {
  return pct >= 85 ? 'red' : pct >= 60 ? 'yellow' : 'green'
}

// A bar is a row of cells. Each cell is a Box the layout sizes, holding one block glyph, so a bar is always one line
// and always spans its room; filled and empty cells share the glyph, so nothing sits apart. Only the number of cells
// comes from the pane's column count, and a wrong count costs seams between cells or overlap, never a broken bar.
export const BAR_GLYPH = '█'

// one colour per meter, so each bar is told apart at a glance; the level (near a limit) shows on the percent instead
export const METER_COLORS: Record<string, string> = {
  '5-hour': '#3b82f6',
  Week: '#f97316',
  Context: '#a855f7',
  Haiku: '#22c55e',
  Sonnet: '#06b6d4',
  Opus: '#ec4899',
  Fable: '#eab308',
  Other: '#9ca3af',
}

/** Cells for a bar with `columns` of room: one per column in a terminal; elsewhere a block glyph is about 1.5 columns wide (measured in the desktop app: 1.47). 6 to 60. */
export function cellCount(columns: number, isTerminal: boolean): number {
  const n = Math.floor((Number.isFinite(columns) ? columns : 0) / (isTerminal ? 1 : 1.5))
  return Math.max(6, Math.min(60, n))
}

/** The colour of each of `n` cells: the fills in order, each its share (any real share keeps one cell, never past the bar), then empty cells. */
export function barCells(fills: { pct: number; color: string }[], n: number): (string | undefined)[] {
  const out: (string | undefined)[] = []
  for (const f of fills) {
    const k = f.pct > 0 ? Math.min(n - out.length, Math.max(1, Math.round((f.pct / 100) * n))) : 0
    for (let i = 0; i < k; i++) out.push(f.color)
  }
  while (out.length < n) out.push(undefined)
  return out
}

// ---------------------------------------------------------------- board progress

// one color per card, reused on its row and its stretch of the bar, so a glance links the two
const CARD_COLORS = ['#3b82f6', '#ec4899', '#14b8a6', '#f97316', '#8b5cf6', '#eab308', '#06b6d4', '#84cc16']
export const FAILED_COLOR = '#ef4444'
export const cardColor = (i: number): string => CARD_COLORS[Math.abs(Math.trunc(i)) % CARD_COLORS.length]!

// a skipped card was dropped on purpose: neither work left nor work done, so it leaves the count
const counted = (tasks: Task[]) => tasks.map((t, i) => ({ t, i })).filter(x => x.t.status !== 'skipped')

/** Done counts 1, doing 0.5, todo and failed 0. An empty or all-skipped board is 0, never NaN. */
export function boardProgress(tasks: Task[]): { done: number; total: number; ratio: number } {
  const list = counted(tasks)
  const done = list.filter(x => x.t.status === 'done').length
  const doing = list.filter(x => x.t.status === 'doing').length
  return { done, total: list.length, ratio: list.length ? (done + doing / 2) / list.length : 0 }
}

export type BoardSlice = { card: number; status: Status; cells: number }
/** One stretch of the bar per counted card, in board order; `card` is its index in `tasks` (its color). The cells add up to `cells`: every cell of the bar is used, so no room is left to spread out as gaps. */
export function boardSlices(tasks: Task[], cells: number): BoardSlice[] {
  const list = counted(tasks)
  const n = Number.isFinite(cells) ? Math.max(0, Math.floor(cells)) : 0
  const edge = (k: number) => Math.round((k / list.length) * n)
  return list.map((x, k) => ({ card: x.i, status: x.t.status, cells: edge(k + 1) - edge(k) }))
}

// red → amber → green, so the percent warms up as cards close
const STOPS = [
  [0xef, 0x44, 0x44],
  [0xf5, 0x9e, 0x0b],
  [0x22, 0xc5, 0x5e],
] as const
export function gradientAt(t: number): string {
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (STOPS.length - 1)
  const i = Math.min(STOPS.length - 2, Math.floor(x))
  const a = STOPS[i]!
  const b = STOPS[i + 1]!
  return `#${a.map((c, k) => Math.round(c + (b[k]! - c) * (x - i)).toString(16).padStart(2, '0')).join('')}`
}

export function compact(n: number): string {
  if (n < 0) return `-${compact(-n)}`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`
  return String(Math.round(n))
}

export function resetsIn(iso: string | undefined, now: number): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - now
  if (!Number.isFinite(ms) || ms <= 0) return 'soon'
  const mins = Math.round(ms / 60000)
  if (mins < 90) return `${mins}m`
  const hours = Math.round(mins / 60)
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`
}

// ---------------------------------------------------------------- savings (estimates, labelled as such)

/** Graft prints "[graft] tokens saved ≈ 12k" at the top of every answer; read it when it is there. */
export function parseGraftSaved(text: string | undefined): number {
  if (!text) return 0
  const m = /tokens saved\s*[≈~=:]*\s*([\d.,]+)\s*([kKmM]?)/.exec(text)
  if (!m) return 0
  const n = Number((m[1] ?? '').replace(/,/g, ''))
  if (!Number.isFinite(n)) return 0
  const unit = (m[2] ?? '').toLowerCase()
  return Math.round(unit === 'k' ? n * 1000 : unit === 'm' ? n * 1_000_000 : n)
}

/** Output tokens a terse reply spared, from the output actually produced while Caveman was on. */
export function cavemanSaved(outputTokens: number, ratio: number): number {
  const r = Math.max(0, Math.min(0.9, ratio))
  return Math.round((outputTokens * r) / (1 - r))
}

/** True when a Bash command asks Graphify a question (query, path or explain); the build and install commands save nothing. */
export const isGraphifyQuery = (command: unknown): boolean => /\bgraphify\s+(query|path|explain)\b/.test(String(command ?? ''))

/** Names the chat lists for its skills (skill and providing plugin, lowercase), to tell which optional tools are installed. */
export function skillNames(list: { name?: unknown; pluginName?: unknown }[] | undefined): string[] {
  const out = new Set<string>()
  for (const s of list ?? []) {
    out.add(String(s.name ?? '').toLowerCase().split(':')[0] ?? '')
    if (s.pluginName) out.add(String(s.pluginName).toLowerCase())
  }
  out.delete('')
  return [...out]
}

/** True for the token-optimizer server or one of its tools, added by hand or by its plugin (which prefixes the name). */
export const isOptimizerName = (name: string): boolean => /^(mcp_)?(plugin_token_optimizer_)?token_optimizer(_smart_|$)/.test(norm(name))

export type ToolName = 'graft' | 'optimizer' | 'caveman' | 'ponytail' | 'graphify' | 'tokeneconomizer' | 'rtk'

// A tool counts as available when its MCP server is connected or it already saved something. With no server data yet
// we assume available, so a missing breakdown never shows a false "not available". Caveman is a skill with no install
// signal, so it reads as missing only when the chat loaded no skills at all and nothing was saved.
export const toolAvailable = (
  tool: ToolName,
  servers: { server: string }[] | undefined,
  skillTokens: number | undefined,
  saved: number,
  skills?: string[],
): boolean => {
  if (saved > 0) return true
  // Ponytail and Graphify are skills: installed only when the chat lists one (Graphify also ships an MCP server)
  if (tool === 'ponytail' || tool === 'graphify' || tool === 'tokeneconomizer') return Boolean(skills?.includes(tool) || servers?.some(sv => norm(sv.server) === tool))
  if (tool === 'caveman') return skillTokens === undefined || skillTokens > 0
  if (!servers) return true
  if (tool === 'graft') return servers.some(sv => norm(sv.server) === 'graft')
  return servers.some(sv => isOptimizerName(sv.server))
}

/** What each installable tool is, where it lives, and the steps any Claude can follow to install it. The README's
 * Optional tools table says the same: change both together. */
export const TOOL_INFO: Partial<Record<ToolName, { label: string; what: string; link: string; steps: string }>> = {
  rtk: {
    label: 'RTK',
    what: 'command-line program (Rust Token Killer) that shortens shell output before Claude reads it',
    link: 'https://github.com/rtk-ai/rtk',
    steps:
      'macOS or Linux with Homebrew: `brew install rtk`. Windows: `winget install rtk-ai.rtk`. Then `rtk init -g --agent claude` to register its hook. Check: `rtk gain` prints a savings table (another program on crates.io is also named rtk; that one is wrong). Restart Claude Code.',
  },
  ponytail: {
    label: 'Ponytail',
    what: 'Claude Code plugin that makes the model write the least code that fully works',
    link: 'https://github.com/DietrichGebert/ponytail',
    steps: '`claude plugin marketplace add DietrichGebert/ponytail`, then `claude plugin install ponytail@ponytail`. Restart Claude Code.',
  },
  optimizer: {
    label: 'Token optimizer',
    what: 'Claude Code plugin with an MCP server that caches and shortens file reads and searches',
    link: 'https://github.com/ooples/token-optimizer-mcp',
    steps: 'Node 22.18 or later is needed. `claude plugin marketplace add ooples/token-optimizer-mcp`, then `claude plugin install token-optimizer@token-optimizer`. Restart Claude Code.',
  },
  graft: {
    label: 'Graft',
    what: 'indexes the repo into a graph so Claude finds code with exact file:line instead of grepping',
    link: 'https://www.npmjs.com/package/@nanonets/graft',
    steps: 'Run `npm i -g @nanonets/graft@latest`. Then, in each repo to index: `graft build`, and `graft init` to register its MCP server and hooks. Restart Claude Code.',
  },
  graphify: {
    label: 'Graphify',
    what: 'turns code, docs and papers into a knowledge graph Claude can query (/graphify)',
    link: 'https://github.com/Graphify-Labs/graphify',
    steps: 'Run `uv tool install graphifyy` (PyPI name has two y; or `pipx install graphifyy`), then `graphify install` to register the skill. Restart Claude Code.',
  },
  tokeneconomizer: {
    label: 'TokenEconomizer',
    what: 'Microsoft plugin that cuts agent cost: repo facts, tool pruning and loop guards',
    link: 'https://github.com/microsoft/TokenEconomizer',
    steps:
      'Python 3.10+ is needed. In a folder to keep the clone: `git clone https://github.com/microsoft/TokenEconomizer.git`, `claude plugin marketplace add "$PWD/TokenEconomizer"`, `claude plugin install tokeneconomizer@tokeneconomizer`. Leave the clone in place. Start claude, trust the folder, run `/tokeneconomizer:status`.',
  },
}

/** One prompt a fresh Claude can act on to install the given tools. Never invents commands: unknown steps point at the link. */
export function installPrompt(tools: ToolName[]): string {
  const rows = tools.flatMap(t => {
    const i = TOOL_INFO[t]
    return i ? [`- ${i.label}: ${i.what}.\n  Source: ${i.link}\n  Install: ${i.steps}`] : []
  })
  return `Install these optional helper tools for Command Deck. You may not know their names: each line says what it is and links its source. Read the source page first; if its install steps differ from these, use the page's. Ask before anything that needs a password.\n${rows.join('\n')}\nWhen done, tell me to restart Claude Code.`
}

export type ToolState = 'active' | 'inactive' | 'missing'
/** Installed and running, installed but not running, or not installed. */
export function toolState(
  tool: ToolName,
  servers: { server: string }[] | undefined,
  skillTokens: number | undefined,
  saved: number,
  skills?: string[],
): ToolState {
  const listed = Boolean(skills?.includes(tool))
  // with the skill list known, Caveman is installed only when it is listed
  if (tool === 'caveman' && skills?.length && !listed && saved === 0) return 'missing'
  if (!listed && !toolAvailable(tool, servers, skillTokens, saved, skills)) return 'missing'
  // the Graft skill is listed but its MCP server is not connected
  if (tool === 'graft' && saved === 0 && servers && !servers.some(sv => norm(sv.server) === 'graft')) return 'inactive'
  return 'active'
}

/** Tokens RTK saved on `day` (YYYY-MM-DD), from `rtk gain -d -f json`; 0 when the day or the JSON is missing. */
export function rtkSaved(json: unknown, day: string): number {
  try {
    const row = (JSON.parse(String(json)) as { daily?: { date?: unknown; saved_tokens?: unknown }[] }).daily?.find(d => d.date === day)
    const n = Number(row?.saved_tokens ?? 0)
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
  } catch {
    return 0
  }
}

/** True when `rtk verify` reports its hook registered with Claude Code, so commands really go through RTK. */
export const rtkHooked = (verify: unknown): boolean => /^PASS\b.*hook registered/im.test(String(verify ?? ''))

export const ZERO_SAVINGS: Savings = { graft: 0, optimizer: 0, caveman: 0, ponytail: 0, graphify: 0, keepwarm: 0, fresh: 0, routing: 0, tools: 0 }

// everything Command Deck saved, one figure: keep-warm, fresh chat, routing and tool deferral
export const deckSaved = (s: Savings): number => s.keepwarm + s.fresh + s.routing + s.tools

// a guess, like each row: everything the deck and the tools it shows spared, RTK's own count included
export const totalSaved = (s: Savings, rtk = 0): number => s.graft + s.optimizer + s.graphify + s.caveman + s.ponytail + deckSaved(s) + rtk

export function dollars(s: Savings, inPerM: number, outPerM: number): number {
  return ((s.graft + s.optimizer + s.graphify + deckSaved(s)) * inPerM + (s.caveman + s.ponytail) * outPerM) / 1_000_000
}

// ---------------------------------------------------------------- git

export function parseGit(branchLine: string, porcelain: string, refs: string): GitInfo {
  const head = /^## (.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/m.exec(branchLine) ?? []
  const track = head[3] ?? ''
  const ahead = Number(/ahead (\d+)/.exec(track)?.[1] ?? 0)
  const behind = Number(/behind (\d+)/.exec(track)?.[1] ?? 0)
  const dirty = porcelain
    .split('\n')
    .filter(l => l && !l.startsWith('##'))
    .map(l => l.trim())
  const branches = refs
    .split('\n')
    .filter(Boolean)
    .map(l => {
      const [name, upstream, t] = l.split('|')
      return { name: name ?? '', upstream: upstream ?? '', track: (t ?? '').trim() }
    })
  return { branch: head[1] ?? '?', upstream: head[2] ?? '', ahead, behind, branches, dirty }
}

// ---------------------------------------------------------------- auto-plan

export const HOUSE_SECTION = `Command Deck is active. Work in this chat: a subagent starts cold and returns only a summary. Use one only for independent jobs run together (Haiku for mechanical edits to different files), reading that would flood this chat (Explore) or a fresh-eyes review. Run long builds, tests and checks in the background; keep replies short. Wait for every subagent before the final answer; never redo its work. Every subagent becomes a board card named by its description, so give each a clear one. New work you plan and work you finish yourself goes on the board through TodoWrite or TaskCreate/TaskUpdate; without those tools, end a reply that changed files with a line "Todo: <title>" for each new task, "Done: <title>" for each task verified done "Skip: <title>" for each task dropped on purpose and "Later: <title> (YYYY-MM-DD, or what it waits for)" for each task that cannot be worked on yet, so no card stays in Todo once nothing will work on it.`

// rides only in a repo graft has indexed; fixed for the whole chat, so the cached system prompt never changes
export const GRAFT_LINE = 'Code search in this repo: graft first (`graft ask "<task>" --source` for how or where, `graft grep "<literal>"` for every hit, `graft callers <symbol>` before changing a symbol). Plain grep only for text graft does not index.'

export const houseSection = (o: { graft?: boolean } = {}): string => (o.graft ? `${HOUSE_SECTION}\n${GRAFT_LINE}` : HOUSE_SECTION)

// said once after a plain text search while graft sat unused: the reminder costs tokens only when graft was skipped
export const GRAFT_NUDGE = 'Graft indexes this repo. For the next code search use `graft ask "<task>" --source` or `graft grep "<literal>"`: exact file:line for fewer tokens than grep.'
export const GRAFT_NUDGE_MAX = 3

/** A graft CLI question run through Bash; its answer opens with the same "tokens saved" line as the MCP tools. */
export const isGraftCli = (command: unknown): boolean => /\bgraft\s+(ask|grep|skeleton|callers|map)\b/.test(String(command ?? ''))

/** A text search as the command's own job: the Grep tool, or grep/rg leading a Bash command. A `| grep` filter on other output is not one. */
export const isTextSearch = (tool: string, command?: unknown): boolean =>
  tool === 'Grep' || (tool === 'Bash' && /(^|&&|;)\s*(rtk\s+)?(grep|rg|ag|ack)\s/.test(String(command ?? '')))

// ---------------------------------------------------------------- caveman

// The rules are written out here, not left to a skill: a skill has to be installed, listed and loaded with a tool call,
// and each of those failed in some chats. Inline text is in every chat from the first reply and costs no round trip.
export const CAVEMAN_SECTION = `Caveman mode is ON: Command Deck keeps it on in every chat. Every reply, the first included: short blunt sentences, small words, no filler, no praise, no preamble, no recap of the request. Drop articles where it still reads smooth. Long reports and summaries too. Three bullets at most per list. Code, commands, paths, numbers, error text and names stay exact. "stop caveman" or "normal mode" from the person turns it off.`

// the section promises these words turn it off, so the deck stops reminding and counting for the rest of the chat
export const CAVEMAN_OFF = /\b(stop caveman|normal mode)\b/i

// Rides with every typed message. A rule that sits once in the system prompt fades as a chat grows and gives way in
// long reports; a line beside the newest message does not. About 20 tokens a message, far less than one wordy reply.
export const CAVEMAN_REMINDER = 'Caveman mode is on for this reply, long reports and summaries included: short blunt sentences, small words, no filler, drop articles. Code and names stay exact.'

// ---------------------------------------------------------------- effort routing
// One cheap Haiku word says how hard the main model must think about a request; the level is sent with the turn's own
// requests (turn.step). Nothing is added to the prompt and no skill is loaded.

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
export const asEffort = (v: unknown): Effort | undefined => EFFORTS.find(x => x === String(v ?? '').toLowerCase())
const rank = (e: Effort): number => EFFORTS.indexOf(e)

export const EFFORT_SYSTEM = `You say how hard an AI coding agent must think for a request, judged by scope, not topic. Reply with ONE word and nothing else:
low = an answer or a pick that needs no tools and no planning.
medium = one known place, cause known.
high = several files, an unknown cause, or a review of much code.
xhigh = architecture, concurrency, security, a migration, or a retry after a failed fix.
When unsure, say high.`
export const effortPrompt = (ask: string, recent: string[] = []): string =>
  `${recent.length ? `Recent conversation (oldest first):\n${recent.map(r => `- ${r}`).join('\n')}\n\n` : ''}Request:\n${clip(ask, 2000)}`
/** The level in the reply, or undefined (the turn then runs at the session's own level). */
export function parseEffort(raw: unknown): Effort | undefined {
  const m = /\b(xhigh|low|medium|high)\b/i.exec(String(raw ?? ''))
  return m ? asEffort(m[1]!.toLowerCase()) : undefined
}

/** A level the person named in the message ("effort: low", "max effort"): it is used as named. */
export function namedEffort(text: string): Effort | undefined {
  const m = /\b(?:effort\s*[:=]?\s*(low|medium|high|xhigh|max)|(low|medium|high|xhigh|max)\s+effort)\b/i.exec(text)
  return m ? asEffort(m[1] ?? m[2]) : undefined
}

/**
 * The level a turn is sent with, or undefined to leave the request alone. Contract: nothing without a session level (a
 * model with no effort, or auto); a named level wins; mode 1 never goes above the session's level, mode 2 may; while
 * saving (a usage limit nearly spent) nothing goes above medium; a result equal to the session's level is undefined.
 */
export function routedEffort(a: { want?: Effort; named?: Effort; session?: unknown; mode: number; isSaving?: boolean }): Effort | undefined {
  const session = asEffort(a.session)
  if (a.mode <= 0 || !session) return undefined
  let out = a.named ?? a.want ?? session
  if (!a.named && a.mode === 1 && rank(out) > rank(session)) out = session
  if (!a.named && a.isSaving && rank(out) > rank('medium')) out = 'medium'
  return out === session ? undefined : out
}

// Some models cannot take a new effort level without writing the whole prefix to the cache again. The deck cannot ask
// which, so it watches the first request it sends at a changed level. Until a model family is proven, the level changes
// only while the context is under EFFORT_PROBE_MAX, so finding out costs one bounded cache write, once per family.
// One bad reading is only a suspicion (a compaction or a lapsed entry reads the same); a second one settles it.
export type EffortTrust = 'ok' | 'suspect' | 'bad' | undefined
export const EFFORT_PROBE_MAX = 80_000
export const mayRouteEffort = (trust: EffortTrust, ctxTokens: number): boolean => trust === 'ok' || (trust !== 'bad' && ctxTokens < EFFORT_PROBE_MAX)
export const nextTrust = (prev: EffortTrust, verdict: 'ok' | 'bad' | undefined): EffortTrust =>
  verdict === 'ok' ? 'ok' : verdict === 'bad' ? (prev === 'suspect' || prev === 'bad' ? 'bad' : 'suspect') : prev

/**
 * The level one main request goes out at. `routed` is routedEffort's answer (undefined = the session's own level),
 * `prev` what this model family was last sent and the session level it had then. Contract: a proven family, or an
 * unproven one in a small chat, gets the routed level; a refuted one the session's; an unproven one in a big chat
 * keeps the level it had, since a change there is the very cost the probe limit bounds, unless the person changed
 * their own level meanwhile, which is theirs to pay for.
 */
export function stepEffort(a: { routed?: Effort; session?: string; trust: EffortTrust; ctxTokens: number; prev?: { sent?: string; session?: string } }): string | undefined {
  if (mayRouteEffort(a.trust, a.ctxTokens)) return a.routed ?? a.session
  if (a.trust !== 'bad' && a.prev && a.prev.session === a.session) return a.prev.sent
  return a.session
}

/**
 * What a request sent at a changed level proves. `bad`: almost nothing was read from the cache, so the prefix was paid
 * for again. `ok`: most of it was read. Undefined: a prefix too small to tell, or a share in between (a big new message).
 */
export function effortVerdict(u: { cache_read_input_tokens?: number; cache_creation_input_tokens?: number } | null | undefined, minTokens = 20_000): 'ok' | 'bad' | undefined {
  const read = u?.cache_read_input_tokens ?? 0
  const total = read + (u?.cache_creation_input_tokens ?? 0)
  if (total < minTokens) return undefined
  return read < total * 0.1 ? 'bad' : read > total * 0.5 ? 'ok' : undefined
}

// ---------------------------------------------------------------- effort gate
const ASKS = /^(why|what|how|which|when|where|who|is|are|was|were|does|do|did)\b/i
const BUILDS = /\b(fix|add|make|build|implement|change|update|create|remove|delete|write|refactor|rename|move|run|deploy|install|commit|push|can you|could you|would you|please)\b/i

/** A one-line question with no build word: it is answered in chat at the session's own level, so the effort call (and its wait) is skipped. */
export function isPlainQuestion(text: string): boolean {
  const t = text.trim()
  return t.length < 240 && !t.includes('\n') && t.endsWith('?') && ASKS.test(t) && !BUILDS.test(t)
}

// ---------------------------------------------------------------- project memory
const BULLET = /^\s*[-*]\s+(\S.*)$/
/** Splits a handoff note from the lasting facts listed under it: bullet lines only, up to 3, and "none" in any wording gives none. */
export function splitFacts(note: string): { note: string; facts: string[] } {
  const at = note.search(/^#+\s*Lasting facts\b.*$/im)
  if (at < 0) return { note: note.trim(), facts: [] }
  const facts = note
    .slice(at)
    .split('\n')
    .slice(1)
    .flatMap(l => BULLET.exec(l)?.[1]?.trim() ?? [])
    .filter(f => !/^none\b/i.test(f))
    .slice(0, 3)
  return { note: note.slice(0, at).trim(), facts }
}

const factKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** The memory's bullets, oldest first. */
export const memoryFacts = (memory: string): string[] => memory.split('\n').flatMap(l => BULLET.exec(l)?.[1]?.trim() ?? [])

export const MEMORY_HEAD = '# Project memory\nLasting facts Command Deck gathers at each handoff. Edit or delete lines freely.\n'
/**
 * Project memory with new facts appended as bullets. Contract: a fact already there (case and punctuation ignored) is
 * not added; past `max` bullets the oldest bullets go; every other line (the person's own notes and headings) stays.
 */
export function mergeFacts(memory: string, facts: string[], max = 40): string {
  const have = memoryFacts(memory)
  const add = facts.map(f => f.trim()).filter((f, i, all) => f && !have.some(h => factKey(h) === factKey(f)) && all.findIndex(g => factKey(g) === factKey(f)) === i)
  if (!add.length) return memory
  const lines = `${(memory.trim() ? memory : MEMORY_HEAD).replace(/\n+$/, '')}\n${add.map(f => `- ${f}`).join('\n')}`.split('\n')
  for (let over = have.length + add.length - max; over > 0; over--) lines.splice(lines.findIndex(l => BULLET.test(l)), 1)
  return `${lines.join('\n')}\n`
}

// ---------------------------------------------------------------- files

export const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
export const stamp = (ms: number): string => new Date(ms).toISOString().slice(0, 16).replace(/[-:T]/g, '')

const box = (s: Status): string => (s === 'done' ? '[x]' : s === 'failed' ? '[!]' : s === 'skipped' ? '[-]' : s === 'doing' ? '[~]' : '[ ]')

export function progressMarkdown(tasks: Task[], date: string): string {
  const next = tasks.filter(t => (t.status === 'todo' || t.status === 'doing') && !isWaiting(t, date))
  const later = tasks.filter(t => isWaiting(t, date))
  return [
    `# Progress ${date}`,
    '',
    '## Tasks',
    ...tasks.map(t => `- ${box(t.status)} ${t.title} — ${TIER_LABEL[t.tier]}${t.note ? ` — ${t.note}` : ''}`),
    '',
    '## Next steps',
    ...(next.length ? next.map(t => `- ${t.title}`) : ['- nothing open']),
    ...(later.length ? ['', '## Later', ...later.map(t => `- ${t.title} (${laterText(t)})`)] : []),
    '',
  ].join('\n')
}

export const DEFAULT_RULES = `# Rules every new chat must follow
- Keep answers short; say what changed and what to check.
- Commit finished changes locally with only your own files; do not push unless asked.
- Add your own rules here: edit .claude/deck/rules.md in the project.
`

/** Long text cut to head and tail: the end of an answer is where its offer or fix list usually sits. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const half = Math.max(1, Math.floor((max - 3) / 2))
  return `${text.slice(0, half)} … ${text.slice(-half)}`
}

/** The first prompt of a fresh chat: the person's own message when there is one, otherwise read and wait. */
export function freshPrompt(path: string, carry?: string): string {
  return carry
    ? `Read ${path} for context from the previous chat. Then do this:\n\n${carry}`
    : `Read ${path}. In a few lines, give me the main points of the last answer and where things stand, then wait for me. Do not start any task.`
}

/**
 * A due fresh chat starts only on a typed message while nothing runs, so it never cuts work or an unread answer.
 * Never on a message with attachments: the deck sends the moved message again itself, and a plugin's own prompt cannot
 * carry images, so they would be lost. That message stays in this chat and the move waits for the next one.
 */
export function freshGate(a: { isDue: boolean; isHuman: boolean; text: string; isBusy: boolean; media?: number }): boolean {
  return a.isDue && a.isHuman && !a.isBusy && !a.media && !a.text.trim().startsWith('/') && a.text.trim().length > 0
}

export function handoffMarkdown(args: {
  tasks: Task[]
  rules: string
  git: GitInfo | null
  date: string
  contextPct?: number
  summary?: string
  lastAnswer?: string
  memory?: string
  recentAsks?: string[]
  liveWork?: string
}): string {
  const g = args.git
  return [
    `# Handoff ${args.date}`,
    '',
    "Start of the new chat: read this file, then do only what the person's message asks. Tasks is the deck's to-do list and may be stale: never start one on your own, and if it disagrees with Where things stand or the Last answer, trust those and ask.",
    '',
    ...(args.summary ? ['## Where things stand', args.summary.trim(), ''] : []),
    ...(args.recentAsks?.length ? ['## The person\'s recent requests (word for word, oldest first)', ...args.recentAsks.map(a => `> ${a.trim().replace(/\n/g, '\n> ')}\n`), ''] : []),
    ...(args.liveWork?.trim() ? ['## Live work file (.claude/deck/now.md, kept by the last chat)', args.liveWork.trim(), ''] : []),
    ...(args.lastAnswer?.trim() ? ['## Last answer (the person read this just before the clear)', args.lastAnswer.trim(), ''] : []),
    '## Rules',
    args.rules.trim(),
    '',
    ...(args.memory && memoryFacts(args.memory).length ? ['## Project memory', ...memoryFacts(args.memory).map(f => `- ${f}`), ''] : []),
    '## Repo state',
    g
      ? `Branch ${g.branch}${g.upstream ? ` → ${g.upstream}` : ' (no upstream)'}${g.ahead ? `, ahead ${g.ahead}` : ''}${g.behind ? `, behind ${g.behind}` : ''}; ${g.dirty.length} changed files`
      : 'unknown',
    ...(g && g.dirty.length ? ['Changed files:', ...g.dirty.slice(0, 20).map(f => `- ${f}`)] : []),
    '',
    '## Tasks',
    ...args.tasks.map(t => `- ${box(t.status)} ${t.title} (${TIER_LABEL[t.tier]})${t.note ? ` — ${t.note}` : ''}`),
    '',
    '## Next steps',
    ...(args.tasks.filter(t => t.status !== 'done' && t.status !== 'skipped').map(t => `- ${t.title}${isWaiting(t, args.date) ? ` (later: ${laterText(t)})` : ''}`) || []),
    '',
  ].join('\n')
}

// ---------------------------------------------------------------- tips

export const HANDOFF_ASK = `Write a handoff note for a fresh chat that continues this work. Plain markdown bullets, under 600 words: what was being built and why, decisions made, what is finished, what is half done (file:line where useful), known problems, and the very next step. Name the exact place being worked on (the app area, screen, scene or page, the device size or orientation, the files) so a fresh chat knows where to look without guessing; \"the banner fix\" alone is not enough. If the person gave a multi-step request (go through each item, one by one), list every item and mark which are done, which is in progress and which are untouched. Facts only; no greetings.`

/** The handoff prompt anchored on the unfinished to-dos, so the note says what was mid-way when the chat ended. */
export function handoffAsk(tasks: Pick<Task, 'title' | 'status'>[], known: string[] = []): string {
  const open = tasks.filter(t => t.status !== 'done' && t.status !== 'skipped').map(t => `- ${t.title} (${t.status})`)
  return [
    HANDOFF_ASK,
    open.length ? `Unfinished board tasks. Say which of these this chat really finished and checked, and which was mid-way:\n${open.join('\n')}` : '',
    'Lead with where the work stands and the exact next action.',
    `After the note add a section "## Lasting facts": up to 3 bullets that stay true after this task and that a new chat could not read from the code (a command that works, a trap, a decision and its reason). One line each. Write "none" when there is nothing new.${known.length ? ` Already known, do not repeat:\n${known.slice(-40).map(k => `- ${k}`).join('\n')}` : ''}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export const TIPS: string[] = [
  'Run a second Claude in a git worktree: one builds, one reviews, no stepping on each other.',
  'A Stop hook that runs your tests turns "done" into "done and passing".',
  'Keep the start of every prompt stable: a steady prefix keeps prompt caching working.',
  'Ask for file:line references instead of pasted code; answers shrink and stay checkable.',
  'Name the exact file or symbol in the ask; a precise ask is faster and cheaper.',
  'Use /rewind after a wrong turn rather than arguing the model back on track.',
  'Docs MCPs (library docs on demand) beat guessing an API from memory.',
  'Paste the exact error text or stack trace, not a description of it.',
  'End a request with how to verify it ("the build passes", "this test goes green"); Claude checks its own work.',
  'Commit after each finished change so any wrong turn is one revert away.',
  'Keep CLAUDE.md short and specific; every line is paid for on every turn.',
  'Read the diff before you accept a big change; /code-review catches what a skim misses.',
  'Put build output, logs and generated folders in your ignore files so searches skip them.',
  'Set a verify command (/command-deck verify <your test or build command>): the deck runs it after each change and sends failures back to the model.',
  'Put a "never do this" in .claude/deck/guards.md as pattern => reason (plain text, * for anything between): the deck refuses the command and tells the model why.',
]

/** How often the Random Tips card moves on to another tip. */
export const TIP_ROTATE_MS = 10 * 60_000

export const TUTOR_SYSTEM = `You are a patient senior engineer teaching one idea about working with AI coding assistants (Claude Code and similar).
Explain the idea in the tip in depth, independent of any particular project: what it is, why it saves time or tokens, how to do it step by step, one concrete example, common mistakes, and when not to use it.
Markdown, headings and short paragraphs, under 600 words. No preamble.`

export const slug = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'tip'

export const TIP_COLORS = ['magenta', 'cyan', 'green', 'yellow', 'blue']

// ------------------------------------------------------------ prompt cache (cold guard and keep-warm)
// The server's cache is never queried: coldness is estimated from the time since the last model call.
export type ColdCheck = { isCold: boolean; idleMin: number }
export function coldCheck(now: number, lastTouch: number, ttlMin: number, tokens: number, minTokens: number): ColdCheck {
  if (!lastTouch || tokens < minTokens) return { isCold: false, idleMin: 0 }
  const idleMin = Math.floor((now - lastTouch) / 60_000)
  return { isCold: idleMin >= ttlMin, idleMin }
}

// a cold write bills the whole prefix at the cache-write rate (about 2x input for the one-hour cache)
export function rewriteDollars(tokens: number, inPerM: number): number {
  return (tokens / 1_000_000) * inPerM * 2
}

// after a ping: keep going only while it read the prefix and wrote little (cache-tax's own rule)
export function warmVerdict(u: { cache_read_input_tokens?: number; cache_creation_input_tokens?: number } | undefined): 'ok' | 'stop' {
  const read = u?.cache_read_input_tokens ?? 0
  const wrote = u?.cache_creation_input_tokens ?? 0
  if (read <= 0) return 'stop'
  return wrote >= read * 0.1 ? 'stop' : 'ok'
}

export const WARM_PING = 'Cache keep-warm ping. Reply with the single word: ok'

// ------------------------------------------------------------ context breakdown
export const CTX_COLORS = ['cyan', 'magenta', 'yellow', 'green', 'blue', 'red', 'white', 'gray']

// readable text on each band colour
export const ctxInk = (color: string): string => (['blue', 'red', 'magenta'].includes(color) ? 'white' : 'black')

export type Segment = { name: string; tokens: number; pct: number; color: string }

// one coloured run per used category, as its share of the window
export function ctxSegments(parts: CtxPart[], window: number): Segment[] {
  const used = parts.filter(p => p.kind === 'used' && p.tokens > 0)
  if (!window || !used.length) return []
  return used.map((p, i) => ({ name: p.name, tokens: p.tokens, pct: (p.tokens / window) * 100, color: CTX_COLORS[i % CTX_COLORS.length] ?? 'white' }))
}

// ------------------------------------------------------------ smart tool deferral
export const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

export const TOOLS_SYSTEM = `You decide which connected MCP servers a developer's next prompt could need.
Return ONLY one JSON object, no prose: {"need":["server",...]}
Rules:
- List a server if the prompt could plausibly use any of its tools. When unsure, include it: a missing server is worse than a loaded one.
- Servers named or clearly implied in the prompt, and ones the work obviously touches (a browser for web pages, a game engine for scene work), are needed.
- A plain code or text question needs none of the servers except code-search ones.`

export function toolsPrompt(text: string, servers: { server: string; tokens: number; names: string[] }[]): string {
  const list = servers.map(s => `- ${s.server} (${s.tokens} tokens): ${s.names.slice(0, 6).join(', ')}`).join('\n')
  return `Prompt:\n${text.slice(0, 1500)}\n\nConnected servers:\n${list}`
}

export function parseNeed(raw: string): string[] | null {
  const a = raw.indexOf('{')
  const b = raw.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    const d = JSON.parse(raw.slice(a, b + 1))
    return Array.isArray(d.need) ? d.need.map((x: unknown) => String(x)) : null
  } catch {
    return null
  }
}

// the token-saving tools stay in front whatever the chooser says: behind search they are skipped, not used
export const KEEP_SERVERS = ['graft', 'token_optimizer', 'graphify']

export const serverOfTool = (tool: string): string | null => /^mcp__(.+?)__/.exec(tool)?.[1] ?? null

// ------------------------------------------------------------ fresh-eyes review

// ------------------------------------------------------------ plan review

// ------------------------------------------------------------ verify gate
// After a turn that changed files the deck runs the project's own check in the background. A pass costs no tokens; a
// failure goes back to the model with the end of the output. The command is the person's: read from
// .claude/deck/verify.txt and run only once they allowed that exact text, so a cloned repo cannot run anything.
/** The verify command in a verify.txt: its first line that is not blank or a # comment. */
export const verifyCommand = (file: string): string => file.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('#')) ?? ''

// how often one request may be sent back to the model before the deck only reports: the same fix failing twice means stop
export const VERIFY_MAX_SENDS = 2

/** What the model reads when the check fails: the command, its exit code and the end of its output (where the failure is). */
export function verifyFailText(what: string, exitCode: number | undefined, output: string): string {
  const tail = output.trim().split('\n').slice(-60).join('\n').slice(-4000)
  return `Command Deck verify failed after your last change: ${what}${exitCode === undefined ? '' : ` (exit ${exitCode})`}.\n${tail || '(no output)'}\nFind the cause and fix it. Do not weaken the check.`
}

/** A file edit that should trigger the check: a tool that writes a file, answered without error. */
export const isFileEdit = (tool: string): boolean => tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit' || tool === 'MultiEdit'

/** The lowercase extension of a path ("cs", "tsx"), or "" when it has none. */
export const extOf = (path: unknown): string => /\.([a-z0-9]+)$/i.exec(String(path ?? ''))?.[1]?.toLowerCase() ?? ''

// ------------------------------------------------------------ Unity editor state (through the Unity MCP's own tools)
export const UNITY_STATE_TOOL = 'mcp__unity__unity_editor_state'
export const UNITY_ERRORS_TOOL = 'mcp__unity__unity_get_compilation_errors'
const dataOf = (text: unknown): Record<string, unknown> | null => {
  try {
    const d = (JSON.parse(String(text)) as { data?: unknown }).data
    return d && typeof d === 'object' ? (d as Record<string, unknown>) : null
  } catch {
    return null
  }
}
/** The project folder an editor's state answer names ('' when it names none), so the deck can tell its own editor from another one. */
export const unityProjectOf = (text: unknown): string => String(dataOf(text)?.projectPath ?? '').replace(/\/$/, '')
/** Ports the Unity MCP bridge uses, one per open editor. */
export const UNITY_PORTS = [7890, 7891, 7892, 7893, 7894, 7895, 7896, 7897, 7898, 7899]
/** True only when the editor's own answer says it is in Play mode; an answer that cannot be read is not Play. */
export const unityIsPlaying = (text: unknown): boolean => dataOf(text)?.isPlaying === true
/** The compile check's answer: still compiling, or the errors as text ('' when there are none or the answer cannot be read). */
export function unityCompile(text: unknown): { isCompiling: boolean; errors: string } {
  const d = dataOf(text)
  const entries = Array.isArray(d?.entries) ? d.entries : []
  return { isCompiling: d?.isCompiling === true, errors: entries.length ? entries.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') : '' }
}
// the compile gate asks for the compile itself: an editor in the background has not looked at the changed files yet
export const UNITY_MENU_TOOL = 'mcp__unity__unity_execute_menu_item'
export const UNITY_REFRESH_MENU = 'Assets/Refresh'
/** True when the editor's own answer says it is compiling; an answer that cannot be read is not. */
export const unityIsCompiling = (text: unknown): boolean => dataOf(text)?.isCompiling === true
/** True when the Unity MCP's answer says the call it was given worked. */
export const unityOk = (text: unknown): boolean => {
  try {
    return (JSON.parse(String(text)) as { success?: unknown }).success === true
  } catch {
    return false
  }
}
/** The editor version a project is made with, from its ProjectSettings/ProjectVersion.txt ('' when it names none). */
export const unityVersionOf = (file: string): string => /m_EditorVersion:\s*(\S+)/.exec(file)?.[1] ?? ''
export const UNITY_PLAY_DENY = 'Unity is in Play mode. A C# edit now recompiles under the running game and can hang the editor. Ask the person to stop Play (or stop it yourself if they already agreed), then make this edit again.'

// ------------------------------------------------------------ guards
// .claude/deck/guards.md: one rule a line, "pattern => reason". A Bash command the pattern matches is refused with the
// reason. The pattern is plain text with * for "anything between", matched without case: never a regular expression,
// because a project file must not be able to hang or crash the hook. A guard can only refuse, so the worst a cloned
// repo's guards can do is refuse commands and say why.
export type Guard = { parts: string[]; reason: string }
export function parseGuards(file: string): Guard[] {
  return file.split('\n').flatMap(line => {
    const m = /^\s*(?:[-*]\s+)?(.+?)\s*=>\s*(.+?)\s*$/.exec(line)
    if (!m || line.trim().startsWith('#')) return []
    const parts = m[1]!.toLowerCase().split('*').map(x => x.trim()).filter(Boolean)
    // a pattern with next to nothing in it would refuse everything
    return parts.join('').length >= 4 ? [{ parts, reason: m[2]! }] : []
  })
}
/** The first guard whose parts all appear in the command, in order. Linear in the command's length, which is capped. */
export function guardFor(guards: Guard[], command: unknown): Guard | undefined {
  const text = String(command ?? '').slice(0, 8000).toLowerCase()
  return guards.find(g => {
    let at = 0
    for (const part of g.parts) {
      const i = text.indexOf(part, at)
      if (i < 0) return false
      at = i + part.length
    }
    return true
  })
}
export const guardDeny = (g: Guard): string => `Blocked by this project's guard (.claude/deck/guards.md): ${g.reason}`

// ------------------------------------------------------------ corrections
// A message that corrects the model may hold a lasting rule. The words only hint at it: nothing is kept until the
// person presses Save in the pane, and what is kept is theirs to edit (.claude/deck/conventions.md).
const CORRECTION_START = /^(no\b|nope\b|wrong\b|not (like )?(that|this)\b|don'?t\b|do not\b|never\b|always\b|stop\b|i (said|told you|asked)\b|that'?s (not|wrong)\b|you (forgot|missed|ignored|broke|should(n'?t)?|must)\b|why did you\b)/i
// a stated habit ("I always use X for Y") is kept the same way a correction is
const CORRECTION_ANY = /\b(from now on|next time|in future|not what i asked|i (already )?(said|told you)|as i said|i (always|never|only) [a-z]+|i prefer\b|remember (that|this)|keep in mind)\b/i
/** True when a typed message reads like a correction: short, not a command, and worded as one. A hint, never proof. */
export function isCorrection(text: string): boolean {
  const t = text.trim()
  if (t.length < 12 || t.length > 400 || t.startsWith('/')) return false
  return CORRECTION_START.test(t) || CORRECTION_ANY.test(t)
}
export const RULE_SYSTEM = `You turn a developer's correction of an AI coding assistant into one lasting project rule. Reply with the rule only: one line, under 25 words, an instruction that holds next time too, in plain words, with every file name, tool name and number kept exact. No "this time", no quotes, no bullet. If the correction is a one-off with nothing to keep, reply with the single word NONE.`
export const rulePrompt = (correction: string, before: string): string => `What the assistant last said (end of it):\n${before.slice(-500) || '(nothing)'}\n\nThe correction:\n${correction}`
/** The rule to keep: the model's one line, or the person's own words when it gave none. */
export function parseRule(raw: unknown, own: string): string {
  const line = String(raw ?? '').split('\n').map(l => l.replace(/^[\s>*-]+/, '').replace(/^["'`]+|["'`]+$/g, '').trim()).find(Boolean) ?? ''
  return clip((/^none\b/i.test(line) || line.length < 8 ? own : line).replace(/\s+/g, ' ').trim(), 240)
}
/** The conventions file with the rule added as a bullet; a rule it already holds leaves it as it was. */
export function addRule(file: string, rule: string): string {
  const text = rule.replace(/\s+/g, ' ').trim()
  if (!text || file.toLowerCase().includes(text.toLowerCase())) return file
  return `${file.trim() ? `${file.trimEnd()}\n` : ''}- ${text}\n`
}

// ------------------------------------------------------------ dead weight
// A skill's listing and a server's loaded tools are paid for in every chat, used or not. The deck keeps a book per
// project: when each was last called, what each costs, and the person's own choices. At the start of a chat the ones
// nothing called for a while are left out of that chat (a skill's line leaves the listing, a server's tools go behind
// search). Nothing is uninstalled: a skill still runs when typed, a tool still loads when asked for, and a call puts
// the item back from the next chat on.
export type WeightKind = 'skill' | 'mcp'
export type WeightBook = {
  /** when the deck began watching this project: nothing is called dead on less than `days` of watching */
  since: number
  /** key -> when it was last called here */
  last: Record<string, number>
  /** key -> its name as listed and what it costs in every chat */
  cost: Record<string, { name: string; tokens: number }>
  /** keys the person removed by hand: left out whatever the record says */
  off: string[]
  /** keys the person put back: never left out */
  keep: string[]
  /** the person's own on/off for removing by itself; absent means the plugin setting decides */
  auto?: boolean
}
export const newBook = (now: number): WeightBook => ({ since: now, last: {}, cost: {}, off: [], keep: [] })
/** A stored book made whole: one written by hand or by an older version may lack parts. */
export function asBook(raw: unknown, now: number): WeightBook {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Partial<WeightBook>
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  return {
    since: typeof b.since === 'number' ? b.since : now,
    last: b.last && typeof b.last === 'object' ? b.last : {},
    cost: b.cost && typeof b.cost === 'object' ? b.cost : {},
    off: list(b.off),
    keep: list(b.keep),
    ...(typeof b.auto === 'boolean' ? { auto: b.auto } : {}),
  }
}
/** The name a use is filed under. A skill is called with or without its plugin's prefix ("ponytail:ponytail-audit", "ponytail-audit"), so only its own name counts; a server's whole name does. */
export const useKey = (kind: WeightKind, name: unknown): string => `${kind}:${norm(kind === 'skill' ? (String(name ?? '').split(':').pop() ?? '') : String(name ?? ''))}`
const DAY_MS = 86_400_000
/** Listed items nothing called within `days` (or since the watch began), dearest first; the person's kept ones and crumbs under `min` tokens are left out. */
export function idleKeys(book: WeightBook, now: number, days: number, min = 30): string[] {
  const since = now - days * DAY_MS
  return Object.keys(book.cost)
    .filter(k => book.cost[k]!.tokens >= min && (book.last[k] ?? 0) < since && !book.keep.includes(k))
    .sort((a, b) => book.cost[b]!.tokens - book.cost[a]!.tokens)
}
/**
 * The keys a new chat starts without. By hand: every key the person removed. By itself (`isAuto`): the idle ones,
 * and only once the project was watched for `days`, so an item is never dropped on no evidence.
 */
export function pruneKeys(book: WeightBook, now: number, days: number, isAuto: boolean, min = 30): string[] {
  const byHand = book.off.filter(k => !book.keep.includes(k))
  const isWatched = now - book.since >= days * DAY_MS
  const bySelf = isAuto && isWatched ? idleKeys(book, now, days, min) : []
  return [...new Set([...byHand, ...bySelf])]
}
/** The keys the chat's first message names (the item's whole name, or a word of it four letters or longer): those stay in. */
export function namedKeys(keys: string[], text: string): string[] {
  const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
  const flat = norm(text)
  return keys.filter(k => {
    const name = k.replace(/^(skill|mcp):/, '')
    return (name.length >= 4 && flat.includes(name)) || name.split('_').some(w => w.length >= 4 && words.has(w))
  })
}
/**
 * The skill listing without the removed skills. An entry is a line that starts "- name: " and runs to the next such
 * line; text before the first entry is kept. A listing in another shape matches nothing and comes back as it was.
 */
export function pruneListing(text: string, removed: ReadonlySet<string>): string {
  if (!removed.size) return text
  const out: string[] = []
  let isDropping = false
  for (const line of text.split('\n')) {
    const name = /^- (\S+?): /.exec(line)?.[1]
    if (name !== undefined) isDropping = removed.has(useKey('skill', name))
    if (!isDropping) out.push(line)
  }
  return out.join('\n')
}

// ------------------------------------------------------------ stuck detector
export const STUCK_AFTER = 3
export const STUCK_NUDGE = 'The same call has failed three times with the same error. Stop repeating it: say what the error means, check the assumption behind the call, and try a different approach.'
/** A short name for a failed call, so the same failure can be counted: the tool and the start of its error. */
export const failureKey = (tool: string, text: unknown): string => `${tool}|${String(text ?? '').replace(/\s+/g, ' ').slice(0, 160)}`

// ------------------------------------------------------------ subagent briefs
// what a subagent writes back is read by the main chat at full price, so every brief asks for a tight report
export const BRIEF_SUFFIX = '\n\nKeep your final report tight: findings and changes with file:line, what to check, nothing about the steps you took.'

// ------------------------------------------------------------ what a new chat is told about the project
export const CONVENTIONS_ASK = `Scan this project and write .claude/deck/conventions.md, under 200 words, bullets only: the test, build and lint commands that really work here (run --help or read the config, do not guess), the naming and file layout the code follows, the libraries it uses for common jobs, and anything a newcomer would get wrong. Use an Explore subagent for the reading. If the project has a fast test or build command, also offer to put it in .claude/deck/verify.txt.`
/** The project notes a new chat starts with: lasting facts and conventions, cut to a size worth paying for on every turn. */
export function projectSection(memory: string, conventions: string, max = 1600): string {
  const facts = memoryFacts(memory).slice(-12)
  const parts = [
    ...(conventions.trim() ? [`Conventions:\n${conventions.trim()}`] : []),
    ...(facts.length ? [`Lasting facts:\n${facts.map(f => `- ${f}`).join('\n')}`] : []),
  ]
  return parts.length ? clip(`Project notes kept by Command Deck (.claude/deck/):\n${parts.join('\n')}`, max) : ''
}

// ------------------------------------------------------------ effort record
// what each effort level really cost today, so a wrong pick shows: a "low" turn that wrote far more than low turns do
export type EffortStat = { turns: number; out: number; flailed: number }
export function addEffortStat(stats: Record<string, EffortStat>, level: string, out: number): Record<string, EffortStat> {
  const s = stats[level] ?? { turns: 0, out: 0, flailed: 0 }
  // judged against the level's own mean so far, and only once there are enough turns to have one
  const isFlail = (level === 'low' || level === 'medium') && s.turns >= 3 && out > (s.out / s.turns) * 4
  return { ...stats, [level]: { turns: s.turns + 1, out: s.out + Math.max(0, out), flailed: s.flailed + (isFlail ? 1 : 0) } }
}
export const effortLine = (stats: Record<string, EffortStat>): string =>
  EFFORTS.filter(l => stats[l]?.turns)
    .map(l => `${l} ${stats[l]!.turns}× ${compact(stats[l]!.out / stats[l]!.turns)}${stats[l]!.flailed ? ` (${stats[l]!.flailed} ran long)` : ''}`)
    .join(' · ')

// titles from a TodoWrite call that are not on the board yet (compared case-insensitively)
export function newTodoTitles(todos: unknown, have: string[]): string[] {
  if (!Array.isArray(todos)) return []
  const known = [...have]
  const out: string[] = []
  for (const t of todos) {
    const title = String((t as { content?: unknown })?.content ?? '').trim()
    if (!title || known.some(h => sameTitle(h, title))) continue
    known.push(title)
    out.push(title)
  }
  return out
}

/** Same card title, ignoring case; a long title also matches one that contains it, so a reworded step is not added twice. */
export function sameTitle(a: string, b: string): boolean {
  const x = a.trim().toLowerCase()
  const y = b.trim().toLowerCase()
  if (!x || !y) return false
  if (x === y) return true
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  return short.length >= 12 && long.includes(short)
}

const TODO_STATUS: Record<string, Status> = { pending: 'todo', in_progress: 'doing', completed: 'done' }
/** Sets a card to the status the model's own task list gives it. That list is the authority, so it can also reopen
 * a card the board moved too early. */
export function setCard(t: Task, to: Status | undefined, now: number): Task {
  if (!to || to === t.status) return t
  const { startedAt, endedAt: _ended, later: _later, until: _until, ...rest } = t
  if (to === 'todo') return { ...rest, status: to }
  return { ...rest, status: to, startedAt: startedAt ?? now, ...(to === 'done' || to === 'skipped' ? { endedAt: now } : {}) }
}

/** Sets board cards to the statuses of a TodoWrite list (cards are found by title). */
export function syncTodos(tasks: Task[], todos: unknown, now: number): Task[] {
  if (!Array.isArray(todos)) return tasks
  const wanted = todos.map(t => ({ title: String((t as { content?: unknown })?.content ?? ''), to: TODO_STATUS[String((t as { status?: unknown })?.status)] }))
  return tasks.map(card => setCard(card, wanted.find(w => w.to && sameTitle(w.title, card.title))?.to, now))
}

/** The to-do a starting subagent works: the open one its description or prompt names, moved to Doing. An agent that
 * names none takes none (id null): it has its own live card, and the to-do list stays the model's own list. */
export function agentCard(tasks: Task[], hints: string[], now: number): { tasks: Task[]; id: number | null } {
  const named = tasks.find(t => t.status !== 'done' && t.status !== 'failed' && t.status !== 'skipped' && hints.some(h => sameTitle(t.title, h)))
  return named ? { id: named.id, tasks: tasks.map(t => (t.id === named.id ? setCard(t, 'doing', now) : t)) } : { id: null, tasks }
}

/** True for an open card that cannot be worked on yet: its day has not come, or it waits for something with no day. */
export const isWaiting = (t: Task, today: string): boolean => t.status === 'todo' && (t.until ? today < t.until : Boolean(t.later))
export const laterText = (t: Task): string => [t.until, t.later].filter(Boolean).join(' · ')

/** What a card waits for, from free text: a real YYYY-MM-DD in it is the day, the rest is the reason. */
export function parseLater(raw: unknown): { later?: string; until?: string } {
  const text = String(raw ?? '').trim()
  const day = /\b\d{4}-\d{2}-\d{2}\b/.exec(text)?.[0]
  const until = day && !Number.isNaN(Date.parse(day)) ? day : undefined
  const later = clip((until ? text.replace(until, '') : text).replace(/^\W*(?:(?:after|on|from|until)\W*)?$|^[\s,;:·-]+|[\s,;:·-]+$/gi, '').trim(), 60)
  return { ...(later ? { later } : {}), ...(until ? { until } : {}) }
}

/** `Todo: <title>`, `Done: <title>`, `Skip: <title>` and `Later: <title> (what it waits for)` lines in a reply, the board marks for a chat that has no task
 * tools. Skip closes work that was dropped on purpose, so it leaves Todo without counting as done. */
export type LaterMark = { title: string; later?: string; until?: string }
export function boardMarks(answer: unknown): { todo: string[]; done: string[]; skip: string[]; later: LaterMark[] } {
  const out = { todo: [] as string[], done: [] as string[], skip: [] as string[], later: [] as LaterMark[] }
  for (const line of String(answer ?? '').split('\n')) {
    const wait = /^\s*(?:[-*]\s*)?`?later:\s*(.+?)(?:\s*\(([^()]*)\))?`?\s*$/i.exec(line)
    // a card marked Later must wait for something, or nothing could tell when it is ready
    if (wait) out.later.push({ title: wait[1]!.trim(), ...(wait[2]?.trim() ? parseLater(wait[2]) : { later: 'later' }) })
    const m = /^\s*(?:[-*]\s*)?`?(todo|done|skip|skipped):\s*(.+?)`?\s*$/i.exec(line)
    if (m) out[m[1]!.toLowerCase().startsWith('skip') ? 'skip' : (m[1]!.toLowerCase() as 'todo' | 'done')].push(m[2]!.trim())
  }
  return out
}

/** Applies reply marks: a Todo title not on the board is added, a Done title closes its card (or is added as done),
 * a Skip title closes its card as skipped (a Skip for a card not on the board changes nothing), a Later title makes
 * its open card wait (or is added waiting). */
export function applyMarks(tasks: Task[], marks: { todo: string[]; done: string[]; skip?: string[]; later?: LaterMark[] }, now: number): Task[] {
  let out = tasks
  const add = (title: string, status: Status) => {
    const id = Math.max(0, ...out.map(t => t.id)) + 1
    out = [...out, { id, title, tier: 'sonnet', why: 'Found while working', parallel: false, status, tokens: 0, ...(status === 'done' ? { startedAt: now, endedAt: now } : {}) }]
  }
  for (const title of marks.todo) if (!out.some(t => sameTitle(t.title, title))) add(title, 'todo')
  for (const title of marks.done) {
    if (out.some(t => sameTitle(t.title, title))) out = out.map(t => (sameTitle(t.title, title) ? setCard(t, 'done', now) : t))
    else add(title, 'done')
  }
  for (const title of marks.skip ?? []) out = out.map(t => (sameTitle(t.title, title) && t.status !== 'done' ? setCard(t, 'skipped', now) : t))
  for (const { title, ...wait } of marks.later ?? []) {
    if (!out.some(t => sameTitle(t.title, title))) add(title, 'todo')
    out = out.map(t => (t.status === 'todo' && sameTitle(t.title, title) ? { ...t, later: undefined, until: undefined, ...wait } : t))
  }
  return out
}

// the main chat often forgets its Done:/Skip: lines, or does other work than the plan named, so a cheap model reads
// the answer, closes the cards it settles and adds the work it says is left: the board follows what was done
export const JUDGE_SYSTEM = `You keep a task board true. You get the assistant's final answer and the open cards (one per line, "id: title").
Return ONLY one JSON object, no prose: {"done":number[],"skip":number[],"todo":string[]}
- done: the answer says this card's work is finished (done, fixed, pushed, deployed, verified, answered).
- skip: the answer says this card's work was not done and is not being done now (blocked, denied, dropped, left to the person, not needed).
- skip too: the answer says it took the request to mean other work than a card names, and did that other work instead. Such a card belongs to a plan the answer did not follow.
- Leave out any card the answer does not settle, that work still running will settle, or that only waits for a date or an event. When unsure, leave it out.
- todo: work the answer says the assistant itself still has to do and no open card names. At most 3 titles, each under 9 plain words. Never what only the person can do, what is already done, or what the answer merely offers. Most answers leave this empty.`

export const judgePrompt = (answer: string, cards: Task[]): string =>
  `Open cards:\n${cards.map(t => `${t.id}: ${t.title}`).join('\n')}\n\nFinal answer:\n${answer.slice(-6000)}`

/** The judge's reply as board marks (titles), keeping only ids of the cards it was asked about; a broken reply marks nothing. */
export function parseJudge(raw: string, cards: Task[]): { todo: string[]; done: string[]; skip: string[] } {
  const out = { todo: [] as string[], done: [] as string[], skip: [] as string[] }
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return out
  try {
    const data = JSON.parse(raw.slice(start, end + 1))
    const titles = (ids: unknown) => (Array.isArray(ids) ? cards.filter(c => ids.includes(c.id)).map(c => c.title) : [])
    out.done = titles(data?.done)
    out.skip = titles(data?.skip).filter(t => !out.done.includes(t))
    // new cards: real titles only, never one the board already has, never a flood
    const fresh = Array.isArray(data?.todo) ? data.todo.filter((t: unknown): t is string => typeof t === 'string' && Boolean(t.trim())).map((t: string) => clip(t.trim(), 80)) : []
    out.todo = fresh.filter((t: string, i: number) => fresh.indexOf(t) === i && !cards.some(c => sameTitle(c.title, t))).slice(0, 3)
  } catch {
    // not JSON: nothing is marked, the cards stay as they are
  }
  return out
}

/** The card status a TaskUpdate status means (`deleted` and unknown values change nothing). */
export const statusOfTask = (status: unknown): Status | undefined => TODO_STATUS[String(status)]

// ------------------------------------------------------------ carry on
// Contract: when a turn ends with open cards and nothing waits on the person, the deck sends the next message itself.
// Invariants: never past `max` sends for one typed request, never after a send that closed no card, never in save
// mode, never while other work runs (background jobs wake the chat themselves), and only cards that can be worked on
// today are sent; a typed message starts the count over. Each turn's answer is kept in a notes file, and a run that
// closed REPORT_AFTER cards ends with one report written from it.
export const CONTINUE_SYSTEM = `You decide whether an AI coding agent that just stopped should keep going without its person. You get today's date, its final answer and the board's open cards (one per line, "id: title").
Return ONLY one JSON object, no prose: {"go":boolean,"why":string,"now":number[],"later":[{"id":number,"until":"YYYY-MM-DD","why":string}]}
- now: ids of the cards the agent itself can work on and finish today. A card that waits is never here.
- later: cards that wait for a date, an event such as a release or an upload, a result still on its way, or something only the person can do. until: the first day it can be worked on, only when the card or the answer gives one, else leave it out. why: what it waits for, 6 words or fewer.
- A card in doubt goes in neither list.
- go=true only when now is not empty, the next step is plain from the answer and the cards, and nothing in the answer waits on the person.
- go=false when the answer asks the person anything, offers a choice, waits for a yes, needs something only they can do or give (a login, a password, a screenshot, a device, a decision), or reports a blocker it could not get past.
- go=false when the next step would push, publish, release, send, delete, pay, or otherwise go live or be hard to undo, unless the person already asked for exactly that.
- go=false when the open cards are checks only the person can make, and whenever unsure.
- why: 8 words or fewer.`

/** The judge's reply; a broken or missing reply stops the run. */
export type Verdict = { go: boolean; why: string; now: number[]; later: ({ id: number } & Omit<LaterMark, 'title'>)[] }
export function parseContinue(raw: unknown): Verdict {
  const none: Verdict = { go: false, why: 'no verdict', now: [], later: [] }
  const text = String(raw ?? '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return none
  try {
    const data = JSON.parse(text.slice(start, end + 1))
    const later = (Array.isArray(data?.later) ? data.later : [])
      .filter((x: any) => Number.isInteger(x?.id))
      .map((x: any) => ({ id: x.id as number, ...parseLater(`${x.until ?? ''} ${x.why ?? ''}`) }))
      .filter((x: { later?: string; until?: string }) => x.later || x.until)
    const waits = new Set(later.map((x: { id: number }) => x.id))
    const now = (Array.isArray(data?.now) ? data.now : []).filter((id: unknown): id is number => Number.isInteger(id) && !waits.has(id))
    return { go: data?.go === true && now.length > 0, why: clip(String(data?.why ?? ''), 80), now, later }
  } catch {
    return none
  }
}

/** A run that closed fewer cards than this ends without a report: its last answer already says it all. */
export const REPORT_AFTER = 2

/** Why the deck may not send the next message itself, or '' when it may ask the judge. */
export function continueBlock(a: { open: number; sent: number; max: number; isStalled: boolean; isSaving: boolean; isBusy: boolean }): string {
  if (!a.open) return 'no card can be worked on now'
  if (a.isBusy) return 'other work still running'
  if (a.sent >= a.max) return `${a.max} automatic steps reached`
  if (a.isStalled) return 'the last step closed no card'
  if (a.isSaving) return 'usage limit near'
  return ''
}

export const continuePrompt = (open: string[], notes: string, n: number, max: number): string =>
  [
    `Command Deck (automatic step ${n} of ${max}): carry on with the cards that can be worked on now:`,
    ...open.map(t => `- ${t}`),
    'Work through as many as you can in this turn. End with a "Done: <title>" line for each card finished, "Skip: <title>" for each dropped on purpose and "Later: <title> (YYYY-MM-DD, or what it waits for)" for each that has to wait.',
    'Stop and ask before anything that pushes, publishes, releases, sends, deletes, pays or cannot be undone, and when only the person can answer.',
    `Your earlier answers in this run are kept in ${notes}; do not repeat them.`,
  ].join('\n')

export const wrapUpPrompt = (notes: string, why: string): string =>
  [
    `Command Deck: the run stopped (${why}). Write one final report for the whole run, not only the last step. The answer of each step is in ${notes}; read it if any is no longer in view.`,
    'Sections, in this order, each left out when empty: Done (what changed, with files). Checked (what was run and what it showed). Not checked. Needs you (every open question or decision, in full, and each thing only the person can do). Left (open cards and why).',
    'Do no new work in this turn.',
  ].join('\n')

/** One turn's answer as a section of the run's notes file. */
export const runNote = (n: number, at: string, closed: string[], answer: string): string =>
  `## Step ${n} (${at})${closed.length ? `\nClosed: ${closed.join('; ')}` : ''}\n\n${clip(answer.trim(), 6000)}\n\n`
