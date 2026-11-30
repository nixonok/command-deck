// The live side's state and what each session event does to it. Watch only: nothing here denies, rewrites or delays
// a tool call, a prompt or a subagent; the hooks in register.tsx call these beside their own work.
// Ported from Flightdeck, (c) 2026 Stephen Casella, MIT (LICENSES/flightdeck-MIT.txt).
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { AgentCard, Architect, Check, Gate, LogLine, Loop, Main, Receipt, Roster, Turn, View } from '../types'
import * as F from './flight'

export const mainA = atom({ plugin: 'command-deck', key: 'main' } as const, F.DEFAULT_MAIN)
export const architectA = atom({ plugin: 'command-deck', key: 'architect' } as const, F.DEFAULT_ARCHITECT)
export const gateA = atom({ plugin: 'command-deck', key: 'gate' } as const, F.DEFAULT_GATE)
export const agentsA = atom({ plugin: 'command-deck', key: 'agents' } as const, [] as AgentCard[])
export const loopsA = atom({ plugin: 'command-deck', key: 'loops' } as const, [] as Loop[])
export const logA = atom({ plugin: 'command-deck', key: 'log' } as const, [] as LogLine[])
export const turnA = atom({ plugin: 'command-deck', key: 'turn' } as const, F.DEFAULT_TURN)
export const receiptA = atom({ plugin: 'command-deck', key: 'receipt' } as const, null as Receipt | null)
export const viewA = atom({ plugin: 'command-deck', key: 'view' } as const, F.DEFAULT_VIEW)
export const rosterA = atom({ plugin: 'command-deck', key: 'roster' } as const, F.DEFAULT_ROSTER)

type $ = EngineInterface
const ARCH = 'reviewer'

// Function declarations throughout: past an import the engine follows `$` only into those.
// Every read goes through these, so a value kept by an older build across a reload still reads.
export async function getMain($: $): Promise<Main> {
  return F.normalize(F.DEFAULT_MAIN, await read($, mainA))
}
export async function getArchitect($: $): Promise<Architect> {
  const a = F.normalize(F.DEFAULT_ARCHITECT, await read($, architectA))
  return { ...a, consults: F.listOf(a.consults), ids: F.listOf(a.ids), seen: F.listOf(a.seen) }
}
export async function getGate($: $): Promise<Gate> {
  return F.normalizeGate(await read($, gateA))
}
export async function getCards($: $): Promise<AgentCard[]> {
  return F.listOf<unknown>(await read($, agentsA)).map(F.normalizeCard)
}
export async function getLoops($: $): Promise<Loop[]> {
  return F.listOf<Loop>(await read($, loopsA))
}
export async function getLog($: $): Promise<LogLine[]> {
  return F.normalizeLog(await read($, logA))
}
export async function getTurn($: $): Promise<Turn> {
  return F.normalize(F.DEFAULT_TURN, await read($, turnA))
}
export async function getView($: $): Promise<View> {
  return F.normalize(F.DEFAULT_VIEW, await read($, viewA))
}
export async function getReceipt($: $): Promise<Receipt | null> {
  return read($, receiptA)
}
async function getRoster($: $): Promise<Roster> {
  return { architectTypes: F.listOf(F.normalize(F.DEFAULT_ROSTER, await read($, rosterA)).architectTypes) }
}

function editCards($: $, change: (c: AgentCard) => AgentCard) {
  return update($, agentsA, list => F.listOf<unknown>(list).map(F.normalizeCard).map(change))
}
function editMain($: $, change: (m: Main) => Main) {
  return update($, mainA, m => change(F.normalize(F.DEFAULT_MAIN, m)))
}
function editTurn($: $, change: (t: Turn) => Turn) {
  return update($, turnA, t => change(F.normalize(F.DEFAULT_TURN, t)))
}
function editArchitect($: $, change: (a: Architect) => Architect) {
  return update($, architectA, a => change(F.normalize(F.DEFAULT_ARCHITECT, a)))
}

/** Watching must never break the event it watches: a failure is logged and the event goes on. */
export function safe($: $, work: Promise<unknown>): Promise<unknown> {
  return work.catch(err => $.ui.log(`[command-deck] live view failed: ${String((err as Error)?.message ?? err)}`))
}

export async function say($: $, who: string, text: string, kind: LogLine['kind'] = 'info', agentId: string | null = null) {
  const line: LogLine = { at: await $.clock.now(), who, text, kind, agentId }
  await update($, logA, list => [...F.normalizeLog(list), line].slice(-60))
}

async function whoIs($: $, agentId: string | undefined) {
  if (!agentId) return 'main'
  const card = (await getCards($)).find(c => c.id === agentId)
  return card ? F.shorten(F.cardTitle(card), 14) : 'agent'
}

async function consultStarted($: $, id: string, via: string) {
  const moment = F.momentOf(await getTurn($))
  const at = await $.clock.now()
  await editArchitect($, a => F.startConsult(a, { id, at, moment, via }))
  if (moment === 'before done') await editTurn($, t => ({ ...t, isReviewing: true }))
  await say($, ARCH, `${moment} · ${via}`, 'consult')
}

async function consultEnded($: $, advice: string | null, id?: string) {
  const at = await $.clock.now()
  const first = advice ? (F.redact(advice).split('\n').find(l => l.trim()) ?? null) : null
  const text = first ? F.shorten(first.replace(/^[#>*\s-]+/, ''), 160) : null
  await editArchitect($, a => F.endConsult(a, at, text, id))
  await editTurn($, t => ({ ...t, isReviewing: false }))
  await say($, ARCH, text ? `advice: ${F.shorten(text, 60)}` : 'advice returned', 'consult')
}

async function noteAdvice($: $, advice: string) {
  await editArchitect($, a => ({ ...a, lastAdvice: advice }))
  await say($, ARCH, `advice: ${F.shorten(advice, 60)}`, 'consult')
}

/** A new conversation in the same process (/clear): agents, checks, consults, log and the turn start over. */
export async function resetLive($: $) {
  await editMain($, m => ({ ...F.DEFAULT_MAIN, model: m.model, mode: m.mode }))
  await update($, architectA, () => F.DEFAULT_ARCHITECT)
  await update($, gateA, () => F.DEFAULT_GATE)
  await update($, agentsA, () => [])
  await update($, loopsA, () => [])
  await update($, logA, () => [])
  await update($, turnA, () => F.DEFAULT_TURN)
  await update($, receiptA, () => null)
  await update($, viewA, () => F.DEFAULT_VIEW)
}

/** The session's cost read fresh: the receipt subtracts two of these. */
async function costNow($: $): Promise<number | null> {
  return (await $.session.usage().catch(() => null))?.cost?.usd ?? null
}

export async function noteMode($: $, mode: string | undefined) {
  if (mode && (await getMain($)).mode !== mode) await editMain($, m => ({ ...m, mode }))
}

export async function offered($: $, agent: string) {
  if (!F.ARCHITECT.test(agent)) return
  await update($, rosterA, r => {
    const have = F.listOf<string>(F.normalize(F.DEFAULT_ROSTER, r).architectTypes)
    return have.includes(agent) ? { architectTypes: have } : { architectTypes: [...have, agent].slice(-20) }
  })
}

export async function turnStarted($: $, e: { agentId?: string; text?: string }) {
  // A subagent's turn (its spawn, or a resume by SendMessage) is its card's, not the main turn's.
  if (e.agentId !== undefined) return
  const [now, cost] = await Promise.all([$.clock.now(), costNow($)])
  await update($, turnA, () => ({ ...F.DEFAULT_TURN, startedAt: now, costAtStart: cost }))
  await editMain($, m => ({ ...m, isRunning: true }))
  // A background reviewer's report reaches the main loop as the text opening this turn; the SubagentHandback call
  // (callEnded) normally carries it first.
  const back = e.text ? F.handbackOf(e.text) : null
  const a = back ? await getArchitect($) : null
  if (back && a && a.ids.includes(back.from)) {
    const advice = F.adviceLine(back.body)
    if (advice && advice !== a.lastAdvice) await noteAdvice($, advice)
  } else if (e.text) {
    // Masked before the cut, so a key the cut would split is masked whole.
    const p = F.promptLine(F.redact(e.text))
    await say($, p.who, p.text)
  }
}

/** A main-loop request about to go out, at the effort level it is really sent with. */
export function mainStepStarted($: $, model: string, effort: string) {
  return editMain($, m => ({ ...m, model, effort: effort || m.effort, steps: m.steps + 1 }))
}

/** A main-loop response came back: how soon it began to answer. */
export async function mainStepEnded($: $, sentAt: number, firstAt: number | null, hasUsage: boolean) {
  const speed = hasUsage ? F.stepSpeed(sentAt, firstAt) : null
  if (speed) await editMain($, m => ({ ...m, speed }))
}

/** A step from an agent whose card finished means it was resumed (SendMessage): it runs again. */
export async function agentStepStarted($: $, id: string) {
  const before = (await getCards($)).find(c => c.id === id)
  if (!before || before.status === 'running') return
  // Flipped in the write: a resume its spawn already logged is not logged again.
  let isResumed = false
  await editCards($, c => {
    if (c.id !== id || c.status === 'running') return c
    isResumed = true
    return F.resumeCard(c)
  })
  if (isResumed) await say($, await whoIs($, id), 'resumed', 'info', id)
}

type StepResult = { usage?: Parameters<typeof F.applyStep>[1]['usage']; stopReason?: string | null }

export async function agentStepEnded($: $, id: string, model: string, result: StepResult) {
  const [cards, a] = await Promise.all([getCards($), getArchitect($)])
  if (cards.some(c => c.id === id)) {
    const step = { model, usage: result.usage ?? null, stopReason: result.stopReason ?? null }
    await editCards($, c => (c.id === id ? F.applyStep(c, step) : c))
    if (result.stopReason === 'max_tokens') await say($, await whoIs($, id), 'hit max_tokens', 'error', id)
  } else if (!a.ids.includes(id)) {
    // A model loop no card claims: a workflow agent, a compaction or a memory fork.
    const now = await $.clock.now()
    await update($, loopsA, l => F.stepLoop(F.listOf<Loop>(l), id, now))
  }
}

export async function compacted($: $, trigger: string) {
  await editMain($, m => ({ ...m, compactions: m.compactions + 1 }))
  await say($, 'main', `context compacted (${trigger})`)
}

// tool.check carries no loop id; the tool.call around it does, keyed by the call's id.
const callLoop = new Map<string, string | null>()
export const callBegan = (id: string, agentId: string | undefined) => void callLoop.set(id, agentId ?? null)
export const callOver = (id: string) => void callLoop.delete(id)

export async function checked($: $, e: { tool_use_id?: string; tool: string; input: unknown }, decision: 'allow' | 'ask' | 'deny') {
  if (!e.tool_use_id) return
  const check: Check = {
    id: e.tool_use_id,
    tool: e.tool,
    bucket: F.bucketOf(e.tool),
    verdict: decision === 'allow' ? 'rule' : decision,
    inSubagent: Boolean(callLoop.get(e.tool_use_id)),
    detail: F.shorten(F.describeInput(e.tool, e.input), 90),
    at: await $.clock.now(),
  }
  await update($, gateA, g => F.recordCheck(F.normalizeGate(g), check))
  if (decision === 'deny') await say($, 'gate', `denied by rule · ${check.detail}`, 'error')
}

/** A tool call returned, or was refused: settles its pending check, counts edits and errors, notes it on its card. */
export async function callEnded($: $, e: { tool: string; tool_use_id: string; agentId?: string; todos?: unknown; taskId?: unknown; status?: unknown }, ran: { deny?: unknown; isError?: boolean }) {
  const didRun = ran.deny === undefined
  // Settle this call's pending ask, if it had one; skip the write (and the redraw) otherwise.
  const g0 = await getGate($)
  const isSettled = F.settleCheck(g0, e.tool_use_id, didRun) !== g0
  if (isSettled) await update($, gateA, g => F.settleCheck(F.normalizeGate(g), e.tool_use_id, didRun))
  // A background agent hands its report back through this tool; a reviewer's report is its advice.
  if (e.tool === 'SubagentHandback') {
    const message = (e as { message?: unknown }).message
    const a = e.agentId ? await getArchitect($) : null
    if (a && e.agentId && a.ids.includes(e.agentId) && typeof message === 'string') {
      const advice = F.adviceLine(message)
      if (advice && advice !== a.lastAdvice) await noteAdvice($, advice)
    }
    return
  }
  if (e.tool === 'Agent') return
  if (e.agentId && (e.tool === 'TodoWrite' || e.tool === 'TaskCreate' || e.tool === 'TaskUpdate') && didRun) {
    const id = e.agentId
    await editCards($, c => (c.id === id ? F.noteList(c, e.tool, e, ran) : c))
  }
  const hasFailed = didRun && ran.isError === true
  const isEdit = !hasFailed && didRun && F.EDIT_TOOLS.has(e.tool)
  const t0 = await getTurn($)
  if (isEdit || hasFailed || (!e.agentId && t0.errorStreak > 0)) await editTurn($, t => F.afterCall(t, { inSubagent: Boolean(e.agentId), hasFailed, isEdit }))
  const text = F.shorten(F.describeInput(e.tool, e), 64)
  const id = e.agentId
  if (id) await editCards($, c => (c.id === id ? F.noteTool(c, { tool: e.tool, text, isError: hasFailed || !didRun }) : c))
  // The log keeps what is worth a glance: refusals, errors and edits; the rest is on the cards.
  if (!didRun) await say($, await whoIs($, id), `${text}  denied`, 'error', id ?? null)
  else if (hasFailed) await say($, await whoIs($, id), `${text}  ✗`, 'error', id ?? null)
  else if (isEdit) await say($, await whoIs($, id), text, 'info', id ?? null)
}

type ServerBlock = { type: string; id?: string; name?: string; tool_use_id?: string }

/** A server-side review tool never reaches tool.call: it shows only in the assistant's rows. */
export async function appended($: $, e: { agentId?: string; message: { type: string; content?: unknown } }) {
  if (e.agentId || e.message.type !== 'assistant' || !Array.isArray(e.message.content)) return
  const a = await getArchitect($)
  // Consults this row opened: their result may be in the same row, after the read above.
  const opened = new Set<string>()
  for (const block of e.message.content as readonly ServerBlock[]) {
    if (block.type === 'server_tool_use' && block.name && block.id && F.ARCHITECT.test(block.name)) {
      if (a.seen.includes(block.id)) continue
      const id = block.id
      await editArchitect($, x => ({ ...x, seen: [...F.listOf<string>(x.seen), id].slice(-60) }))
      opened.add(id)
      await consultStarted($, id, `${block.name} tool`)
    } else if (block.type.endsWith('_tool_result') && block.tool_use_id) {
      const id = block.tool_use_id
      const isOpen = opened.has(id) || (await getArchitect($)).consults.some(c => c.id === id && c.endAt === null)
      if (isOpen) await consultEnded($, null, id)
    }
  }
}

type Spawn = { parentAgentId?: string; permissionMode?: string; subagentType: string; name?: string; description?: string }

export async function spawned($: $, e: Spawn, started: { deny?: unknown; agentId?: string; model?: string }) {
  if (!e.parentAgentId) await noteMode($, e.permissionMode)
  if (started.deny !== undefined || !started.agentId) return
  const id = started.agentId
  if (F.ARCHITECT.test(e.subagentType) || (await getRoster($)).architectTypes.includes(e.subagentType)) {
    await editArchitect($, a => ({ ...a, ids: [...F.listOf<string>(a.ids), id].slice(-40) }))
    await update($, loopsA, l => F.listOf<Loop>(l).filter(x => x.id !== id))
    await consultStarted($, id, e.subagentType.split(':').pop() ?? 'agent')
    return
  }
  const card: AgentCard = {
    ...F.normalizeCard({}),
    id,
    type: e.name ?? e.subagentType,
    model: started.model ?? '',
    // Kept whole for the expanded card, so masked and cleaned here rather than by a cut.
    description: F.stripControl(F.redact(e.description ?? '')),
    spawnedAt: await $.clock.now(),
  }
  // Decided in the write: a resume whose first step already put its card back to running is not logged again.
  let isNew = true
  let isResumed = false
  await update($, agentsA, list => {
    const cards = F.listOf<unknown>(list).map(F.normalizeCard)
    const known = cards.find(c => c.id === id)
    isNew = known === undefined
    isResumed = known !== undefined && known.status !== 'running'
    return F.addCard(cards, card)
  })
  await update($, loopsA, l => F.listOf<Loop>(l).filter(x => x.id !== id))
  if (isNew || isResumed) await say($, F.shorten(F.cardTitle(card), 12), isNew ? `spawned · ${card.type}` : 'resumed', 'info', id)
}

type Complete = { agentId?: string; durationMs?: number; reason?: string; answer?: string }

/** A turn ended: the main loop's becomes the receipt, a reviewer's its advice, any other agent's closes its card. */
export async function completed($: $, e: Complete) {
  const id = e.agentId
  const now = await $.clock.now()
  // an engine that leaves the length or the reason out still gets a receipt, not NaN
  const durationMs = Number(e.durationMs) || 0
  const reason = e.reason ?? 'answer'
  if (!id) {
    const [t, cards, cost] = await Promise.all([getTurn($), getCards($), costNow($)])
    const r = F.receiptOf(t, { durationMs, agentsSince: cards.filter(c => c.spawnedAt >= t.startedAt).length, costNow: cost, reason })
    await update($, receiptA, () => r)
    await editMain($, m => ({ ...m, isRunning: false }))
    return
  }
  if ((await getArchitect($)).ids.includes(id)) return consultEnded($, e.answer ?? null, id)
  if ((await getCards($)).some(c => c.id === id)) {
    const status = reason === 'answer' ? 'done' : reason === 'aborted' ? 'stopped' : 'failed'
    await editCards($, c => (c.id === id ? { ...c, status, endedAt: now, answer: F.shorten(F.redact(e.answer ?? ''), 400) } : c))
    // This run's own length: a resumed agent's card clock also spans the idle time between runs.
    await say($, await whoIs($, id), status === 'done' ? `done · ${F.fmtDuration(durationMs)}` : status, status === 'done' ? 'done' : 'error', id)
  } else {
    await update($, loopsA, l => F.listOf<Loop>(l).map(x => (x.id === id ? { ...x, isDone: true, lastAt: now } : x)))
  }
}

export function toggleExpanded($: $, id: string) {
  return update($, viewA, x => ({ ...F.normalize(F.DEFAULT_VIEW, x), expanded: F.normalize(F.DEFAULT_VIEW, x).expanded === id ? null : id }))
}
export function toggleGate($: $, b: View['gateOpen']) {
  return update($, viewA, x => ({ ...F.normalize(F.DEFAULT_VIEW, x), gateOpen: F.normalize(F.DEFAULT_VIEW, x).gateOpen === b ? null : b }))
}

/** Whether this engine's Text takes `mono` (2.1.299+); false when it cannot say. */
export async function readMono($: $): Promise<boolean> {
  try {
    return F.knowsMono(await $.session.version())
  } catch {
    return false
  }
}
