import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import * as L from './lib'
import type { Check, GitInfo, LaterItem, Limits } from '../types'

const PANE = 'command-deck'
// a pattern, because the generated tool types list only tools that were connected when they were written
const LATER = /^mcp__command-deck__later$/

const gitA = atom({ plugin: 'command-deck', key: 'git' } as const, null as GitInfo | null)
const limitsA = atom({ plugin: 'command-deck', key: 'limits' } as const, { ctxWindow: 0, ctxPct: 0 } as Limits)
const checkA = atom({ plugin: 'command-deck', key: 'check' } as const, { state: 'idle', command: '' } as Check)
const laterA = atom({ plugin: 'command-deck', key: 'later' } as const, [] as LaterItem[])

// the person's own message: typed in a terminal, sent from a phone, or handed over by the app that hosts the session (the desktop app)
const TYPED = new Set(['composer', 'bridge', 'sdk'])
const isFromPerson = (e: { origin?: { kind?: string } }): boolean => TYPED.has(String(e.origin?.kind))

let cfg: Record<string, unknown> = {}
const isOn = (key: string): boolean => Number(cfg[key] ?? 1) > 0

// the project, read once at session start
let ROOT = ''
const dir = () => (ROOT ? `${ROOT}/.claude/deck` : '.claude/deck')
let isUnity = false
let isWindows = false
let guards: L.Guard[] = []
// fixed for the chat: a system prompt that changed mid-chat would rewrite the prompt cache
let isShort = false
let isShortMuted = false

// this conversation: a /clear starts a new one, and a check begun in the old one must not speak in the new one
let chat = 0
let isTurnLive = false
let lastAnswer = ''
const recentAsks: string[] = []

// proof check: what changed this turn, a check in flight, a failure waiting for the next typed message
let edited = false
let editedCs = false
let ranShell = false
let turnStart: Promise<L.Print | null> = Promise.resolve(null)
let isChecking = false
let checkAgain = false
let sends = 0
let lastFail = ''
let pendingFail = ''
// the last failure as Claude would read it, for the pane's Fix it button
let failNote = ''

// Unity MCP: calls that got no answer in a row (three and the deck stops asking); when Play was last seen off
let unityMisses = 0
let playClearAt = 0

async function readFile($: any, path: string): Promise<string> {
  try {
    return (await $.fs.exists(path)) ? String(await $.fs.read(path)) : ''
  } catch {
    return ''
  }
}

async function load($: any) {
  ROOT = String((await Promise.resolve($.session.root()).catch(() => '')) ?? '').replace(/\/$/, '')
  isWindows = await Promise.resolve($.session.machine()).then((m: any) => /^windows/i.test(String(m?.sysname))).catch(() => false)
  isUnity = await Promise.resolve($.fs.exists(`${ROOT}/ProjectSettings/ProjectVersion.txt`)).then(Boolean).catch(() => false)
  guards = L.parseGuards(await readFile($, `${dir()}/guards.md`))
  unityMisses = 0
  playClearAt = 0
  // 1.x kept short replies always on: a person who comes from it (it wrote deck.weight in every chat) keeps them
  const short = await $.store.get('deck.short').catch(() => undefined)
  isShort = short === undefined ? Boolean(await $.store.get('deck.weight').catch(() => undefined)) : Boolean(short)
  newChat()
  await update($, checkA, () => ({ state: 'idle' as const, command: '' }))
  await refreshLater($)
}

function newChat() {
  chat += 1
  isTurnLive = false
  isShortMuted = false
  edited = editedCs = ranShell = false
  sends = 0
  lastFail = pendingFail = failNote = lastAnswer = ''
  recentAsks.length = 0
}

// ------------------------------------------------------------ git and limits
async function refreshGit($: any) {
  try {
    const r = await $.process.run(['git', '--no-optional-locks', 'status', '--porcelain=v1', '-b'], ROOT ? { cwd: ROOT } : {})
    await update($, gitA, () => (r.exitCode === 0 ? L.parseGit(String(r.stdout)) : null))
  } catch {
    await update($, gitA, () => null)
  }
}

async function applyUsage($: any, u: any) {
  const limit = (kind: string) => {
    const r = u?.rateLimits?.find((x: any) => x.kind === kind)
    return r ? { pct: Number(r.percentUsed) || 0, resetsAt: r.resetsAt } : undefined
  }
  const ctx = u?.context ?? {}
  await update($, limitsA, () => ({
    fiveHour: limit('five_hour'),
    sevenDay: limit('seven_day'),
    ctxTokens: ctx.tokens,
    ctxWindow: ctx.window ?? 0,
    ctxPct: ctx.percent ?? (ctx.tokens && ctx.window ? (ctx.tokens / ctx.window) * 100 : 0),
  }))
}

// ------------------------------------------------------------ later
// Contract: the file is the list. A change reads it fresh, edits one line and writes it back, one change at a time.
async function refreshLater($: any) {
  const items = L.sortLater(L.parseLater(await readFile($, `${dir()}/later.md`)))
  await update($, laterA, () => items)
  return items
}
let laterWrites: Promise<unknown> = Promise.resolve()
function editLater($: any, change: (file: string) => string | null): Promise<boolean> {
  const path = `${dir()}/later.md`
  const done = laterWrites.then(async () => {
    // a list that is there but cannot be read must fail here: written back as empty it would be lost
    const before = (await $.fs.exists(path)) ? String(await $.fs.read(path)) : ''
    const after = change(before)
    if (after === null) return false
    if (after !== before) await $.fs.write(path, after)
    await refreshLater($)
    return true
  })
  laterWrites = done.catch(() => undefined)
  return done
}

/** One change to the list, for the tool and the command alike. The text says what happened or what was wrong with the input. */
async function laterAction($: any, a: { action?: unknown; title?: unknown; date?: unknown; waitsFor?: unknown }): Promise<{ text: string; isError?: boolean }> {
  const title = String(a.title ?? '').trim()
  if (a.action === 'add') {
    const date = String(a.date ?? '').trim()
    const waitsFor = String(a.waitsFor ?? '').trim()
    if (!title) return { text: 'Give the item a title.', isError: true }
    if (date && !L.isDate(date)) return { text: `"${date}" is not a date. Use YYYY-MM-DD.`, isError: true }
    const item: LaterItem = { title, ...(date ? { date } : waitsFor ? { waitsFor } : {}) }
    await editLater($, file => L.addLater(file, item))
    return { text: `Kept for later: ${L.laterLine(item)}` }
  }
  if (a.action === 'done') {
    const isGone = await editLater($, file => L.removeLater(file, title))
    return isGone ? { text: `Off the later list: ${title}` } : { text: `No item is called "${title}". The list:\n${await laterText($)}`, isError: true }
  }
  return { text: await laterText($) }
}
async function laterText($: any): Promise<string> {
  const items = await refreshLater($)
  const today = L.dayKey(await $.clock.now())
  return items.map((i, n) => `${n + 1}. ${L.laterLine(i)}${L.isDue(i, today) ? ' · due' : ''}`).join('\n') || 'Nothing on the later list.'
}

// ------------------------------------------------------------ Unity, through the Unity MCP's own tools
// A call to the Unity MCP that cannot hang a hook: an editor that does not answer in time counts as a miss. Three
// misses in a row and the deck stops asking for this chat (no Unity MCP here); any answer starts the count again, so
// one dropped call while Unity reloads its scripts turns nothing off.
// `isCounted` false is for a call made while the editor may be reloading its scripts: silence then is expected.
// with several editors open, a call without a port reaches whichever editor the MCP picks; the deck asks its own
// project's editor, found once by matching the project path each editor reports
let unityPort: number | null = null
let isUnityPortSearched = false
async function findUnityPort($: any): Promise<void> {
  if (isUnityPortSearched) return
  isUnityPortSearched = true
  // no root to match against: the plain call still goes out, and this lookup never takes the Unity checks down with it
  const root = String((await Promise.resolve($.session.root()).catch(() => '')) ?? '').replace(/\/$/, '')
  if (!root) return
  for (const port of L.UNITY_PORTS) {
    try {
      const r = (await Promise.race([$.tool.call({ tool: L.UNITY_STATE_TOOL, port }), $.clock.sleep(1500).then(() => null)])) as { text?: string } | null
      if (r && typeof r.text === 'string' && L.unityProjectOf(r.text) === root) {
        unityPort = port
        return
      }
    } catch {
      /* no editor on this port */
    }
  }
}

async function askUnity($: any, input: Record<string, unknown>, waitMs: number, isCounted = true): Promise<string | null> {
  if (unityMisses >= 3) return null
  await findUnityPort($)
  if (unityPort !== null && input.port === undefined) input = { ...input, port: unityPort }
  try {
    const r = (await Promise.race([$.tool.call(input), $.clock.sleep(waitMs).then(() => null)])) as { deny?: unknown; text?: string } | null
    if (!r || r.deny || typeof r.text !== 'string') throw new Error('no answer')
    unityMisses = 0
    return r.text
  } catch {
    if (isCounted) unityMisses += 1
    return null
  }
}

// Unity's own compiler, asked through the Unity MCP.
// Contract: the deck asks for the compile itself (an editor in the background has not looked at the changed files),
// waits until the editor is idle, then reads the errors. Invariants: 'clean' is said only for a compile the deck asked
// for and saw end (idle twice in a row, since one idle answer may come before the compile began); errors the editor
// lists are reported whether or not the refresh was answered; nothing is refreshed or read while the editor plays (it
// would recompile under the running game); an editor that cannot be asked, or never goes idle, is 'unknown', never a
// pass.
async function unityCompile($: any): Promise<{ what: string; output: string } | 'clean' | 'unknown'> {
  const state = await askUnity($, { tool: L.UNITY_STATE_TOOL }, 4000)
  if (state === null || L.unityIsPlaying(state)) return 'unknown'
  // proof that a compile ran: the refresh was answered, or its answer was lost to the script reload it started and
  // the editor was then seen compiling
  let isAsked = L.unityOk(await askUnity($, { tool: L.UNITY_MENU_TOOL, menuPath: L.UNITY_REFRESH_MENU }, 30_000, false))
  // the compile starts a moment after the refresh answers, and a script reload drops calls: silence is not "idle"
  // one idle answer may come before the compile began, so two in a row are needed
  let idle = 0
  for (let wait = 1000; wait <= 10_000 && idle < 2; wait += 1000) {
    await $.clock.sleep(wait).catch(() => undefined)
    const now = await askUnity($, { tool: L.UNITY_STATE_TOOL }, 4000, false)
    if (L.unityIsPlaying(now)) return 'unknown'
    if (L.unityIsCompiling(now)) isAsked = true
    idle = now !== null && !L.unityIsCompiling(now) ? idle + 1 : 0
  }
  if (idle < 2) return 'unknown'
  const text = await askUnity($, { tool: L.UNITY_ERRORS_TOOL, severity: 'error', count: 20 }, 8000)
  if (text === null) return 'unknown'
  const c = L.unityCompile(text)
  if (c.errors) return { what: 'Unity compile errors', output: c.errors }
  return isAsked && !c.isCompiling ? 'clean' : 'unknown'
}

// ------------------------------------------------------------ proof check
// Contract: after a turn that changed the project's files, its check runs once in the background. Invariants: only a
// command the person allowed (that exact text, for this project) is ever run; one check at a time, a change that lands
// meanwhile runs one more; a pass says nothing to the model; a failure reaches it at most MAX_SENDS times per typed
// message and never twice in a row with the same output; a run the person asked for only shows its result; a check that
// could not run is neither a pass nor a failure.
async function readChoice($: any, key: 'deck.verifyOk' | 'deck.verifyNo'): Promise<Record<string, string>> {
  return ((await $.store.get(key).catch(() => undefined)) as Record<string, string> | undefined) ?? {}
}
async function findCheck($: any): Promise<{ command: string; isAllowed: boolean; isRefused: boolean }> {
  let command = L.checkCommand(await readFile($, `${dir()}/verify.txt`))
  if (!command && !isUnity) {
    const names = ((await $.fs.list(ROOT || '.').catch(() => [])) as { name: string }[]).map(f => f.name)
    const files: Record<string, string> = {}
    for (const n of L.DETECT_READS) if (names.includes(n)) files[n] = await readFile($, ROOT ? `${ROOT}/${n}` : n)
    command = L.detectCheck(names, files)
  }
  return {
    command,
    isAllowed: Boolean(command) && (await readChoice($, 'deck.verifyOk'))[dir()] === command,
    isRefused: Boolean(command) && (await readChoice($, 'deck.verifyNo'))[dir()] === command,
  }
}

const setCheck = ($: any, c: Check) => update($, checkA, () => c)

// `shown` is the command the pane showed: the yes or no is for that text and no other. A command that changed since
// (an edit, a pull) is asked about again, never allowed on the old answer.
async function answerCheck($: any, shown: string, isYes: boolean) {
  const { command } = await findCheck($)
  if (!shown || command !== shown) {
    await setCheck($, command ? { state: 'ask', command } : { state: 'idle', command: '' })
    return
  }
  const key = isYes ? 'deck.verifyOk' : 'deck.verifyNo'
  await $.store.set(key, { ...(await readChoice($, key)), [dir()]: shown })
  await setCheck($, { state: 'idle', command: isYes ? shown : '' })
  if (isYes) await runCheck($, { isUnityToo: false })
}

/** The person's own shell with its profile, so tools it puts on PATH are found when the app was not started from a terminal. */
const shellFor = (command: string): string[] => (isWindows ? ['cmd', '/d', '/s', '/c', command] : ['/bin/sh', '-c', 'exec "${SHELL:-/bin/sh}" -lc "$1"', 'sh', command])

async function runCheck($: any, o: { isUnityToo: boolean; isByHand?: boolean }) {
  if (!isOn('verifyGate')) return
  if (isChecking) {
    if (o.isByHand) return
    checkAgain = true
    editedCs = editedCs || o.isUnityToo
    return
  }
  isChecking = true
  let isCs = o.isUnityToo
  let isByHand = Boolean(o.isByHand)
  const mine = chat
  try {
    do {
      checkAgain = false
      await checkOnce($, isCs, { mine, isByHand })
      // only a change made by Claude asks for a second round
      isByHand = false
      isCs = editedCs
      editedCs = false
    } while (checkAgain && mine === chat)
  } finally {
    isChecking = false
    checkAgain = false
  }
}

type Asker = { mine: number; isByHand: boolean }
async function checkOnce($: any, isCs: boolean, by: Asker) {
  if (isUnity && isCs) {
    await setCheck($, { state: 'running', command: 'Unity compile' })
    const compiled = await unityCompile($)
    if (typeof compiled === 'object') return checkFailed($, { ...compiled, by })
    await setCheck($, compiled === 'clean' ? { state: 'pass', command: 'Unity compile' } : { state: 'unknown', command: 'Unity compile', note: 'the editor did not answer, or is in Play mode' })
    if (compiled === 'clean') passed()
  }
  const { command, isAllowed, isRefused } = await findCheck($)
  if (!command || isRefused) return
  if (!isAllowed) {
    // never run on a file's say-so: the person allows this exact command once
    const was = await read($, checkA)
    if (was.state === 'ask' && was.command === command) return
    await setCheck($, { state: 'ask', command })
    $.ui.toast(`Run "${command}" after code changes? Answer in the Command Deck pane.`)
    return
  }
  await setCheck($, { state: 'running', command })
  let r: { exitCode: number; stdout?: string; stderr?: string }
  try {
    r = await $.process.run(shellFor(command), { ...(ROOT ? { cwd: ROOT } : {}), env: { CI: '1' }, timeoutMs: 600_000 })
  } catch (err) {
    await setCheck($, { state: 'unknown', command, note: `did not finish: ${String((err as Error)?.message ?? err).slice(0, 120)}` })
    return
  }
  const output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
  if (r.exitCode === 0) {
    await setCheck($, { state: 'pass', command })
    passed()
  } else if (L.isNotRun(r.exitCode)) {
    await setCheck($, { state: 'unknown', command, note: `could not start: ${lastLine(output)}` })
  } else await checkFailed($, { what: command, exitCode: r.exitCode, output, by })
}

const lastLine = (output: string): string => output.trim().split('\n').filter(Boolean).pop()?.slice(0, 120) ?? ''

function passed() {
  lastFail = ''
  pendingFail = ''
}

async function checkFailed($: any, f: { what: string; exitCode?: number; output: string; by: Asker }) {
  await setCheck($, { state: 'fail', command: f.what, note: lastLine(f.output) })
  if (f.by.mine !== chat) return
  const text = L.failText(f.what, f.exitCode, f.output)
  failNote = text
  if (f.by.isByHand) return
  const isSame = lastFail === L.failKey(f.output)
  lastFail = L.failKey(f.output)
  // a running turn is not cut into, and a failure the model could not move is the person's to see
  if (isTurnLive || isSame || sends >= L.MAX_SENDS) {
    pendingFail = text
    $.ui.toast(`Check failed: ${f.what}. It rides with your next message.`)
    return
  }
  sends += 1
  $.ui.toast(`Check failed: ${f.what}. Sent back to Claude.`)
  await $.prompt.submit({ text }).catch(() => {
    pendingFail = text
  })
}

/** The person asks for the fix: the failure goes to Claude whatever was sent before. */
async function sendFail($: any) {
  if (!failNote) return
  pendingFail = ''
  await $.prompt.submit({ text: failNote })
}

/** The work tree as it is now, against `base` or the current commit; null without git, on Windows, or when it takes too long. */
async function print($: any, base = ''): Promise<L.Print | null> {
  if (isWindows || !ROOT || !isOn('verifyGate')) return null
  try {
    const r = await $.process.run(['/bin/sh', '-c', L.PRINT_SCRIPT, 'sh', base], { cwd: ROOT, timeoutMs: 20_000 })
    return r.exitCode === 0 ? L.parsePrint(String(r.stdout)) : null
  } catch {
    return null
  }
}

async function afterTurn($: any) {
  let isCs = editedCs
  let isEdited = edited
  // files changed through the shell are seen only by comparing the work tree
  if (!isEdited && ranShell) {
    const before = await turnStart
    const now = before && (await print($, before.base))
    if (before && now && now.state !== before.state) {
      isEdited = now.names.some(n => L.isCheckable(n, ''))
      isCs = now.names.some(n => L.extOf(n) === 'cs')
    }
  }
  edited = editedCs = ranShell = false
  if (isEdited) await runCheck($, { isUnityToo: isCs })
}

// ------------------------------------------------------------ fresh chat
// shortcut: one handoff file per project, so two chats moved in the same few seconds would share it; name it by session if that ever happens
async function handoff($: any): Promise<string> {
  await refreshGit($)
  let summary = ''
  try {
    // a fork of this conversation: its prefix is already cached, so the summary is cheap
    const r = await $.model.fork({ prompt: L.HANDOFF_ASK })
    if (r.isAnswered) summary = String(r.text)
  } catch {
    /* the note still carries the person's messages, the last answer and git */
  }
  const older: string[] = []
  for (const n of ['rules.md', 'memory.md', 'conventions.md']) if (await $.fs.exists(`${dir()}/${n}`)) older.push(`${dir()}/${n}`)
  const path = `${dir()}/handoff.md`
  await $.fs.write(
    path,
    L.handoffMarkdown({ date: L.dayKey(await $.clock.now()), summary, recentAsks, lastAnswer, git: await read($, gitA), later: await refreshLater($), older }),
  )
  return path
}

async function fresh($: any, next = '') {
  $.ui.toast('Writing the handoff…')
  let path: string
  try {
    path = await handoff($)
  } catch (err) {
    $.ui.toast(`Handoff not written, so the chat was not cleared: ${String((err as Error)?.message ?? err)}`)
    return
  }
  const first = L.freshPrompt(path, next)
  try {
    await $.command.run({ command: 'clear', args: '' })
    newChat()
    await $.prompt.submit({ text: first })
  } catch {
    await $.prompt.fill({ text: first, mode: 'replace' }).catch(() => undefined)
    $.ui.toast(`The chat could not be moved for you. Run /clear, then send what is in the prompt box. The handoff is in ${path}`)
  }
}

const HELP = `/command-deck                       open the pane
/command-deck check [command]       run the check now, or set it · check yes / check no answers the question
/command-deck later <date> <title>  keep a reminder · later · later done <number>
/command-deck guard <text> => <why> block a shell command in this project
/command-deck fresh [next task]     handoff, then a clean chat
/command-deck handoff               only write the handoff
/command-deck short on|off          short replies
/command-deck setup                 have Claude install RTK, Graft and Ponytail, asking you first`

export const register: Register = (on, options) => {
  cfg = (options ?? {}) as Record<string, unknown>

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'command-deck', description: 'Command Deck: check, later, guard, fresh, short, setup', argumentHint: '[check|later|guard|fresh|handoff|short|setup]' })
    await $.tool.register(L.LATER_TOOL)
    await load($)
    if (isOn('autoStart')) void $.ui.open({ id: PANE, title: 'Command Deck' })
    void refreshGit($)
    void Promise.resolve($.session.usage()).then((u: any) => applyUsage($, u)).catch(() => undefined)
    const today = L.dayKey(await $.clock.now())
    const due = (await read($, laterA)).filter((i: LaterItem) => L.isDue(i, today))
    if (due.length) $.ui.toast(`Due: ${due[0]!.title}${due.length > 1 ? ` and ${due.length - 1} more` : ''}`)
    return next(e)
  })

  on('command.run', { command: 'command-deck' }, async ($, e) => {
    const [sub = '', ...words] = e.args.trim().split(/\s+/)
    const rest = words.join(' ').trim()
    const isTyped = isFromPerson(e)
    switch (sub.toLowerCase()) {
      case '':
      case 'open':
        await $.ui.open({ id: PANE, title: 'Command Deck' })
        void refreshGit($)
        await refreshLater($)
        return { text: 'Command Deck opened.' }
      case 'check':
      case 'verify': {
        if (!isOn('verifyGate')) return { text: 'The check is off in the plugin settings (verifyGate).' }
        if (/^(yes|no)$/i.test(rest)) {
          if (!isTyped) return { text: 'Only the person can answer this.' }
          const { command } = await findCheck($)
          if (!command) return { text: 'There is no check to answer for.' }
          void answerCheck($, command, /^yes$/i.test(rest)).catch(() => undefined)
          return { text: /^yes$/i.test(rest) ? `Allowed: ${command}. Running it now.` : `Will not run: ${command}` }
        }
        if (rest) {
          await $.fs.write(`${dir()}/verify.txt`, `# Command Deck runs this after code changes (first line that is not a comment)\n${rest}\n`)
          // allowed as it is set only when the person typed it; one that a script or another plugin set is asked for
          if (isTyped) await $.store.set('deck.verifyOk', { ...(await readChoice($, 'deck.verifyOk')), [dir()]: rest })
        }
        const { command } = await findCheck($)
        if (!command && !isUnity) return { text: 'No check found in this project. Set one: /command-deck check <command>' }
        // a run asked for by hand asks again even after an earlier no
        const no = await readChoice($, 'deck.verifyNo')
        if (command && no[dir()] === command) await $.store.set('deck.verifyNo', { ...no, [dir()]: '' })
        void runCheck($, { isUnityToo: isUnity, isByHand: true }).catch(() => undefined)
        return { text: `Check: ${command || 'Unity compile'}. The result shows in the pane.` }
      }
      case 'later': {
        if (!rest) return { text: await laterText($) }
        const done = /^done\s+(\d+)$/i.exec(rest)
        if (done) {
          const item = (await refreshLater($))[Number(done[1]) - 1]
          return { text: item ? (await laterAction($, { action: 'done', title: item.title })).text : `There is no item ${done[1]}.` }
        }
        const dated = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/.exec(rest)
        return { text: (await laterAction($, dated ? { action: 'add', date: dated[1], title: dated[2] } : { action: 'add', title: rest })).text }
      }
      case 'guard': {
        const file = await readFile($, `${dir()}/guards.md`)
        if (!rest) return { text: file.trim() || 'No guards. Add one: /command-deck guard git push --force => ask me first' }
        const after = L.addGuard(file, rest)
        if (after === null) return { text: 'Write it as: <part of the command, 4 letters or more> => <reason>' }
        await $.fs.write(`${dir()}/guards.md`, after)
        guards = L.parseGuards(after)
        return { text: `Guard kept: ${rest}` }
      }
      case 'fresh':
      case 'new':
        void $.clock.after(50, () => void fresh($, rest))
        return { text: 'Writing the handoff, then starting a clean chat with it.' }
      case 'handoff':
        return { text: `Handoff written to ${await handoff($)}` }
      case 'short': {
        if (!/^(on|off)$/i.test(rest)) return { text: `Short replies are ${isShort && !isShortMuted ? 'on' : 'off'}. /command-deck short on|off` }
        const want = rest.toLowerCase() === 'on'
        await $.store.set('deck.short', want)
        if (!want) isShortMuted = true
        else if (isShort) isShortMuted = false
        return { text: want ? 'Short replies are on for new chats.' : 'Short replies are off.' }
      }
      case 'setup':
        void $.clock.after(50, () => void $.prompt.submit({ text: L.SETUP_ASK }).catch(() => undefined))
        return { text: 'Asking Claude to check which tools are here. It asks you before it installs any.' }
      default:
        return { text: HELP }
    }
  })

  // ------------------------------------------------------------ prompts
  on('prompt.compose', async ($, e, next) => {
    const out = await next(e)
    return isShort ? { ...out, sections: [...out.sections, { id: 'command-deck:short', text: L.SHORT_SECTION, scope: 'session' as const }] } : out
  })

  on('prompt.submit', async ($, e, next) => {
    if (!isFromPerson(e) || e.text.startsWith('/')) return next(e)
    recentAsks.push(L.clip(e.text, 1500))
    if (recentAsks.length > 5) recentAsks.shift()
    // a typed message is a new request: the failure Claude has not seen rides along, and the count starts over
    sends = 0
    lastFail = ''
    const added = pendingFail ? [pendingFail] : []
    pendingFail = ''
    if (L.SHORT_OFF.test(e.text)) isShortMuted = true
    if (isShort && !isShortMuted) added.push(L.SHORT_REMINDER)
    return next(added.length ? { ...e, context: [...(e.context ?? []), ...added] } : e)
  })

  // ------------------------------------------------------------ tools
  // answered here and not at tool.run: it writes one line in the deck's own file, so it needs no permission question
  on('tool.call', { tool: LATER }, async ($, e) => {
    try {
      const r = await laterAction($, e as { action?: unknown; title?: unknown; date?: unknown; waitsFor?: unknown })
      return (r.isError ? { deny: r.text } : { result: r.text }) as never
    } catch (err) {
      return { deny: `The later list could not be saved: ${String((err as Error)?.message ?? err)}` } as never
    }
  })

  on('tool.call', async ($, e, next) => {
    const tool = String(e.tool)
    const args = e as unknown as { command?: unknown; file_path?: unknown; notebook_path?: unknown }
    if (tool === 'Bash') {
      const guard = L.guardFor(guards, args.command)
      if (guard) return { deny: L.guardDeny(guard) } as never
      ranShell = true
      return next(e)
    }
    if (!L.isFileEdit(tool)) return next(e)
    const path = String(args.file_path ?? args.notebook_path ?? '')
    const isCs = L.extOf(path) === 'cs' && L.isCheckable(path, ROOT)
    // a script is never edited while the editor plays. "Not playing" is trusted for a few seconds; "playing" never
    if (isCs && isUnity && isOn('unityPlayGuard')) {
      const now = await $.clock.now()
      if (now - playClearAt > 15_000) {
        // an editor that does not answer in time is not held to be playing: the edit goes through
        const state = await askUnity($, { tool: L.UNITY_STATE_TOOL }, 4000)
        if (state !== null && L.unityIsPlaying(state)) return { deny: L.UNITY_PLAY_DENY } as never
        if (state !== null) playClearAt = now
      }
    }
    const out = await next(e)
    const got = out as { deny?: unknown; isError?: boolean }
    if (!got.deny && !got.isError && L.isCheckable(path, ROOT)) {
      edited = true
      if (isCs) editedCs = true
    }
    return out
  })

  // ------------------------------------------------------------ turns
  on('turn.start', async ($, e, next) => {
    if (!(e as { agentId?: string }).agentId) {
      isTurnLive = true
      turnStart = print($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const out = await next(e)
    if (e.agentId) return out
    isTurnLive = false
    lastAnswer = String((e as { answer?: string }).answer ?? '')
    void refreshGit($)
    // a turn that was stopped keeps its marks, so the check still runs when the work does end
    if (((e as { reason?: string }).reason ?? 'answer') === 'answer') void afterTurn($).catch(() => undefined)
    return out
  })

  on('session.measure', async ($, e, next) => {
    await applyUsage($, e)
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') newChat()
    return next(e)
  })

  // ------------------------------------------------------------ the pane
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const [git, limits, check, later, now] = await Promise.all([read($, gitA), read($, limitsA), read($, checkA), read($, laterA), $.clock.now()])
    const isTerminal = e.surface === 'terminal'
    const today = L.dayKey(now)

    const section = (title: string, body: any) => (
      <Box flexDirection="column">
        <Text bold>{title}</Text>
        {body}
      </Box>
    )
    const meter = (name: string, pct: number, tail: string) => {
      const width = Math.min(100, Math.max(0, Math.round(pct)))
      return (
        <Box gap={1} alignItems="center">
          <Box width={8} flexShrink={0}>
            <Text dimColor>{name}</Text>
          </Box>
          <Box flexGrow={1} backgroundColor={isTerminal ? 'userMessageBackground' : 'promptBorder'} height={isTerminal ? 1 : 0.3}>
            <Box width={`${width}%`} height={isTerminal ? 1 : 0.3} backgroundColor={pct >= 85 ? 'error' : pct >= 60 ? 'warning' : 'success'} />
          </Box>
          <Box flexShrink={0}>
            <Text>{`${Math.round(pct)}%${tail ? ` · ${tail}` : ''}`}</Text>
          </Box>
        </Box>
      )
    }
    const reset = (at?: string) => (at ? `resets ${L.resetsIn(at, now)}` : '')

    const checkBody = () => {
      if (!isOn('verifyGate')) return <Text dimColor>Off in the plugin settings.</Text>
      if (check.state === 'ask')
        return (
          <Box flexDirection="column">
            <Text wrap="wrap">Run "{check.command}" after code changes?</Text>
            <Box gap={1}>
              <Button key="check-yes" label="Yes" onPress={() => void answerCheck($, check.command, true).catch(() => undefined)} />
              <Button key="check-no" label="No" onPress={() => void answerCheck($, check.command, false).catch(() => undefined)} />
            </Box>
          </Box>
        )
      const look = {
        idle: { text: check.command ? `Ready: ${check.command}` : 'Nothing checked yet. It runs after code changes.', color: undefined },
        running: { text: `Running ${check.command}`, color: undefined },
        pass: { text: `✓ ${check.command} passed`, color: 'success' },
        fail: { text: `✗ ${check.command} failed`, color: 'error' },
        unknown: { text: `? ${check.command}: no result`, color: 'warning' },
      }[check.state]
      return (
        <Box flexDirection="column">
          <Text color={look.color} wrap="wrap">
            {look.text}
          </Text>
          {check.note ? (
            <Text dimColor wrap="wrap">
              {check.note}
            </Text>
          ) : null}
          {check.command && check.state !== 'running' ? (
            <Box gap={1}>
              {check.state === 'fail' ? <Button key="check-fix" label="Fix it" onPress={() => void sendFail($).catch(() => undefined)} /> : null}
              <Button key="check-run" label="Run now" onPress={() => void runCheck($, { isUnityToo: isUnity, isByHand: true }).catch(() => undefined)} />
            </Box>
          ) : null}
        </Box>
      )
    }

    const laterRow = (item: LaterItem) => (
      <Box key={`later-${item.title}`} justifyContent="space-between" gap={1}>
        <Box flexGrow={1} flexShrink={1} flexDirection="column">
          <Text wrap="wrap">{item.title}</Text>
          {item.date || item.waitsFor ? (
            <Text color={L.isDue(item, today) ? 'warning' : undefined} dimColor={!L.isDue(item, today)}>
              {L.isDue(item, today) ? `due ${item.date}` : (item.date ?? item.waitsFor)}
            </Text>
          ) : null}
        </Box>
        <Box flexShrink={0} gap={1}>
          <Button key={`later-start-${item.title}`} label="Start" onPress={() => void $.prompt.fill({ text: item.title, mode: 'replace' }).catch(() => undefined)} />
          <Button key={`later-done-${item.title}`} label="Done" onPress={() => void laterAction($, { action: 'done', title: item.title }).catch(() => undefined)} />
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        {section('Check', checkBody())}
        {later.length
          ? section(
              'Later',
              <Box flexDirection="column">
                {later.slice(0, 8).map(laterRow)}
                {later.length > 8 ? <Text dimColor>{`${later.length - 8} more in .claude/deck/later.md`}</Text> : null}
              </Box>,
            )
          : null}
        {section(
          'This chat',
          <Box flexDirection="column">
            {limits.ctxWindow ? meter('Context', limits.ctxPct, '') : null}
            {limits.fiveHour ? meter('5 hours', limits.fiveHour.pct, reset(limits.fiveHour.resetsAt)) : null}
            {limits.sevenDay ? meter('Week', limits.sevenDay.pct, reset(limits.sevenDay.resetsAt)) : null}
            {git ? <Text wrap="wrap">{L.gitText(git)}</Text> : null}
            <Button key="fresh" label="Fresh chat" onPress={() => void fresh($)} />
          </Box>,
        )}
      </Box>
    )
  })
}
