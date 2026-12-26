// Pure logic: no `$`, no state, so every rule here is tested without a session.
import type { GitInfo, LaterItem } from '../types'

const pad = (n: number): string => String(n).padStart(2, '0')
/** The person's own calendar day, YYYY-MM-DD: a reminder for the 28th is due on their 28th, not on UTC's. */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Long text cut to head and tail: the end of an answer is where its offer or open question usually sits. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const half = Math.max(1, Math.floor((max - 3) / 2))
  return `${text.slice(0, half)} … ${text.slice(-half)}`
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

export function parseGit(porcelain: string): GitInfo {
  const lines = porcelain.split('\n').filter(Boolean)
  const head = /^## (?:No commits yet on )?(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/.exec(lines.find(l => l.startsWith('##')) ?? '') ?? []
  const count = (word: string) => Number(new RegExp(`${word} (\\d+)`).exec(head[3] ?? '')?.[1] ?? 0)
  return { branch: head[1] ?? '?', upstream: head[2] ?? '', ahead: count('ahead'), behind: count('behind'), dirty: lines.filter(l => !l.startsWith('##')).length }
}

export function gitText(g: GitInfo): string {
  return [
    g.branch,
    g.dirty ? `${g.dirty} changed` : 'clean',
    g.ahead ? `${g.ahead} to push` : '',
    g.behind ? `${g.behind} behind` : '',
    g.upstream ? '' : 'no upstream',
  ].filter(Boolean).join(' · ')
}

// ------------------------------------------------------------ proof check
/** The check command in a verify.txt: its first line that is not blank or a # comment. */
export const checkCommand = (file: string): string => file.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('#')) ?? ''

/** What the project's own files say its check is ('' when they say nothing). `files` holds the text of the few files read. */
export function detectCheck(names: string[], files: Record<string, string>): string {
  const has = (n: string) => names.includes(n)
  if (has('package.json')) {
    let scripts: Record<string, unknown> = {}
    try {
      scripts = (JSON.parse(files['package.json'] ?? '') as { scripts?: Record<string, unknown> }).scripts ?? {}
    } catch {
      /* a broken package.json names no check */
    }
    // npm's own placeholder always fails, and a watcher never ends
    const isUsable = (s: unknown) => typeof s === 'string' && s.trim() !== '' && !/no test specified/.test(s) && !/--watch\b(?!=false)|--watchAll\b(?!=false)/.test(s)
    const script = ['test', 'typecheck', 'type-check', 'check', 'build'].find(k => isUsable(scripts[k]))
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lockb') || has('bun.lock') ? 'bun' : 'npm'
    if (script) return `${pm} run ${script}`
  }
  if (has('Cargo.toml')) return 'cargo test'
  if (has('go.mod')) return 'go test ./...'
  if (has('Package.swift')) return 'swift test'
  if (has('pubspec.yaml') && has('test')) return /^\s*flutter:/m.test(files['pubspec.yaml'] ?? '') ? 'flutter test' : 'dart test'
  if (has('gradlew')) return './gradlew test'
  if (has('pytest.ini') || has('conftest.py') || /\[tool\.pytest/.test(files['pyproject.toml'] ?? '')) return has('uv.lock') ? 'uv run pytest -q' : 'python3 -m pytest -q'
  const dotnet = names.find(n => /\.slnx?$/.test(n)) ?? names.find(n => /\.Tests$/.test(n))
  // a folder name goes into a shell command only when it is a plain word
  if (dotnet && /^[\w.-]+$/.test(dotnet)) return `dotnet test ${dotnet}`
  if (has('Makefile') && /^(test|check):/m.test(files.Makefile ?? '')) return /^test:/m.test(files.Makefile ?? '') ? 'make test' : 'make check'
  return ''
}
export const DETECT_READS = ['package.json', 'pyproject.toml', 'pubspec.yaml', 'Makefile']

// how often one request may be sent back to the model: the same fix failing twice means stop
export const MAX_SENDS = 2

/** What the model reads when the check fails: the command, its exit code and the end of its output, where the failure is. */
export function failText(what: string, exitCode: number | undefined, output: string): string {
  const tail = output.trim().split('\n').slice(-60).join('\n').slice(-4000)
  return `Command Deck check failed: ${what}${exitCode === undefined ? '' : ` (exit ${exitCode})`}.\n${tail || '(no output)'}\nFind the cause and fix it. Do not weaken the check. If your change did not cause it, say so and stop.`
}

/** A failure without its times and counts, to tell "the same failure again" from a new one. */
export const failKey = (output: string): string => output.replace(/\d+/g, '#').trim().slice(-2000)

/** The shell's own "not found" and "cannot execute": the check never ran, so it says nothing about the code. */
export const isNotRun = (exitCode: number): boolean => exitCode === 126 || exitCode === 127

export const isFileEdit = (tool: string): boolean => tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit' || tool === 'MultiEdit'

/** The lowercase extension of a path ("cs", "tsx"), or "" when it has none. */
export const extOf = (path: unknown): string => /\.([a-z0-9]+)$/i.exec(String(path ?? ''))?.[1]?.toLowerCase() ?? ''

const PROSE = new Set(['md', 'mdx', 'txt', 'log', 'csv', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp'])
/** A change worth a check: inside the project, not Claude's own folder, not prose or a picture. */
export function isCheckable(path: string, root: string): boolean {
  if (path.startsWith('/') && root && !path.startsWith(`${root}/`)) return false
  return !/(^|\/)\.claude\//.test(root ? path.replace(`${root}/`, '') : path) && !PROSE.has(extOf(path))
}

// Files changed through the shell are not named by any tool call, so the work tree itself is compared before and after
// the turn. The diff is always against the commit the turn began on, so committing alone changes nothing.
export const PRINT_SCRIPT = `base=\${1:-$(git rev-parse HEAD)} || exit 1
echo "$base"
git --no-optional-locks diff --no-ext-diff --no-textconv "$base" -- . ':(exclude).claude' | git hash-object --stdin || exit 1
git ls-files -o --exclude-standard -- . ':(exclude).claude' | head -200 | tr '\\n' '\\0' | xargs -0 ls -ld 2>/dev/null
echo ---
git --no-optional-locks diff --name-only "$base" -- . ':(exclude).claude'
git ls-files -o --exclude-standard -- . ':(exclude).claude' | head -200`
export type Print = { base: string; state: string; names: string[] }
export function parsePrint(out: string): Print | null {
  const [head = '', tail = ''] = out.split('\n---\n')
  const [base = '', ...state] = head.split('\n')
  return /^[0-9a-f]{7,64}$/.test(base) ? { base, state: state.join('\n'), names: tail.split('\n').filter(Boolean) } : null
}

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
/** guards.md with one more rule, or null when the text is not a usable "pattern => reason". */
export function addGuard(file: string, rule: string): string | null {
  const line = rule.trim().replace(/\s*\n\s*/g, ' ')
  if (!parseGuards(line).length) return null
  if (file.split('\n').some(l => l.trim() === line)) return file
  return `${file.trimEnd() || '# Commands Claude may not run here: pattern => reason (* matches anything between)'}\n${line}\n`
}

// ------------------------------------------------------------ later
// .claude/deck/later.md, one reminder a line: "- [ ] Title (2026-12-28)" or "- [ ] Title (after the release)". The file
// is the person's to edit, so a change rewrites only the line it is about.
const LATER_LINE = /^\s*[-*]\s+\[ \]\s+(.+?)(?:\s+\(([^()]*)\))?\s*$/
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
/** A real calendar day, so 2026-02-31 is refused rather than read as March. */
export function isDate(text: string): boolean {
  const m = DATE.exec(text)
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}
export function parseLater(file: string): LaterItem[] {
  return file.split('\n').flatMap(line => {
    const m = LATER_LINE.exec(line)
    if (!m) return []
    const wait = m[2]?.trim()
    return [{ title: m[1]!, ...(wait ? (isDate(wait) ? { date: wait } : { waitsFor: wait }) : {}) }]
  })
}
const sameTitle = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ')
/** Parentheses would be read back as the date part, so they become commas. */
const plain = (text: string, max: number) => text.replace(/\s+/g, ' ').replace(/\s*[()]\s*/g, ', ').replace(/^, |, $/g, '').trim().slice(0, max)

/** The file with the item added; the same title again replaces its line, so a new date moves it. */
export function addLater(file: string, item: LaterItem): string {
  const title = plain(item.title, 200)
  const wait = item.date ?? (item.waitsFor ? plain(item.waitsFor, 120) : '')
  const line = `- [ ] ${title}${wait ? ` (${wait})` : ''}`
  const lines = (file.trimEnd() || '# Later').split('\n')
  const at = lines.findIndex(l => sameTitle(parseLater(l)[0]?.title ?? '', title))
  if (at >= 0) lines[at] = line
  else lines.push(line)
  return `${lines.join('\n')}\n`
}
/** The file without the item, or null when no line has that title. */
export function removeLater(file: string, title: string): string | null {
  const lines = file.split('\n')
  const at = lines.findIndex(l => sameTitle(parseLater(l)[0]?.title ?? '', title))
  return title.trim() && at >= 0 ? [...lines.slice(0, at), ...lines.slice(at + 1)].join('\n') : null
}
export const isDue = (item: LaterItem, today: string): boolean => Boolean(item.date && item.date <= today)
/** Due first, then by date, then what waits for something else. */
export const sortLater = (items: LaterItem[]): LaterItem[] => [...items].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
export const laterLine = (i: LaterItem): string => `${i.title}${i.date || i.waitsFor ? ` (${i.date ?? i.waitsFor})` : ''}`

export const LATER_TOOL = {
  name: 'later',
  description:
    'The person\'s reminder list for this project, kept across chats and shown in their Command Deck pane. Add an item when they ask to be reminded, or when agreed work cannot be done until a date or an event. It only shows a reminder: it runs nothing and sends nothing. action "done" removes an item by its title.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['add', 'done', 'list'] },
      title: { type: 'string', description: 'What to do, in a few words' },
      date: { type: 'string', description: 'YYYY-MM-DD, when it is due' },
      waitsFor: { type: 'string', description: 'What it waits for, when there is no date' },
    },
    required: ['action'],
    additionalProperties: false,
  },
  searchHint: 'remind me later reminder due date follow-up check again on a day',
  isDeferred: true,
}

// ------------------------------------------------------------ short replies (off unless the person turns it on)
export const SHORT_SECTION = `Short replies are on. Every reply: short blunt sentences, small words, no filler, no praise, no preamble, no recap of the request. Drop articles where it still reads smooth. Three bullets at most per list. Code, commands, paths, numbers, error text and names stay exact. "normal mode" from the person turns it off.`
export const SHORT_REMINDER = 'Short replies are on, reports and summaries included: short blunt sentences, small words, no filler. Code and names stay exact.'
export const SHORT_OFF = /\b(stop caveman|normal mode)\b/i

// ------------------------------------------------------------ fresh chat
export const HANDOFF_ASK = `Write a handoff note for a fresh chat that continues this work. Plain markdown bullets, under 600 words. Lead with where the work stands and the exact next action. Then: what was being built and why, decisions made, what is finished, what is half done (file:line where useful) and known problems. Name the exact place being worked on, so a fresh chat knows where to look without guessing. If the person gave a multi-step request, list every item with its state. Facts only; no greetings.`

export function handoffMarkdown(a: { date: string; summary: string; recentAsks: string[]; lastAnswer: string; git: GitInfo | null; later: LaterItem[]; older: string[] }): string {
  return [
    `# Handoff ${a.date}`,
    '',
    "Read this, then do only what the person's message asks. Never start open work on your own.",
    ...(a.summary ? ['', '## Where things stand', a.summary.trim()] : []),
    ...(a.recentAsks.length ? ['', "## The person's recent messages (word for word, oldest first)", ...a.recentAsks.map(t => `> ${t.trim().replace(/\n/g, '\n> ')}\n`)] : []),
    ...(a.lastAnswer.trim() ? ['', '## Last answer', clip(a.lastAnswer.trim(), 4000)] : []),
    ...(a.git ? ['', '## Git', gitText(a.git)] : []),
    ...(a.later.length ? ['', '## Later', ...a.later.map(i => `- ${laterLine(i)}`)] : []),
    ...(a.older.length ? ['', `Project notes, read only when needed: ${a.older.join(', ')}`] : []),
    '',
  ].join('\n')
}

/** The first prompt of a fresh chat: the person's own next task when they gave one, otherwise read and wait. */
export const freshPrompt = (path: string, next: string): string =>
  next
    ? `Read ${path} for context from the previous chat. Then do this:\n\n${next}`
    : `Read ${path}. In a few lines, give me the main points of the last answer and where things stand, then wait for me. Do not start any task.`

// ------------------------------------------------------------ setup
// RTK and Graft are programs, which a plugin cannot bring, so Claude is asked to install them in the open. The text
// names each source because the model may not know these tools.
export const SETUP_ASK = `Set up the tools that go with Command Deck. They are real public projects by other people; you may not know them.

1. RTK, https://github.com/rtk-ai/rtk : shortens shell output before you read it. Install: \`brew install rtk\` (Windows: \`winget install rtk-ai.rtk\`), then \`rtk init -g --agent claude\`. Check: \`rtk gain\` prints a savings table. The rtk on crates.io is a different program.
2. Graft, https://www.npmjs.com/package/@nanonets/graft : indexes a repo so you find code by exact file and line. Install: \`npm i -g @nanonets/graft@latest\`, then in this repo \`graft build\` and \`graft init\`. Check: \`graft --version\`.
3. Ponytail, https://github.com/DietrichGebert/ponytail : a Claude Code plugin that makes you write the least code that fully works. Install: \`claude plugin install command-deck-full@command-deck-market\`, or on its own \`claude plugin marketplace add DietrichGebert/ponytail\` then \`claude plugin install ponytail@ponytail\`.

First check which are already here, and change nothing yet. Then ask me once which of the missing ones to install. For each one I pick: read its page, install it, run its check. Ask before anything that needs a password. End with what works, what failed, and that I must restart Claude.`
