// The live side's drawings: one body per section, set into the pane's own frames by register.tsx.
// Ported from Flightdeck, (c) 2026 Stephen Casella, MIT (LICENSES/flightdeck-MIT.txt); colours are Command Deck's.
import type { EngineInterface } from 'claude-code'

import type { AgentCard, Bucket, Check, LogLine } from '../types'
import * as F from './flight'
import * as L from './lib'
import { getArchitect, getCards, getGate, getLog, getLoops, getMain, getReceipt, getTurn, getView, toggleExpanded, toggleGate } from './watch'

const C = F.C
const LOG_ROWS = 8

type Span = { text: string; color?: string; dim?: boolean; bold?: boolean }
type Piece = { spans: Span[]; lead?: number; fill?: boolean }

export type Live = Awaited<ReturnType<typeof drawLive>>

/**
 * Everything the live side draws, for a pane whose frames leave `room` cells. `faulted` names the surface modules
 * that failed on this surface (`desktop:rail.tsx`): those are drawn as plain text.
 */
export async function drawLive($: EngineInterface, e: any, o: { room: number; isStill: boolean; faulted: ReadonlySet<string>; mono: boolean }) {
  const els = $.ui.resolve(e) as any
  const { Box, Text, Button } = els
  const hasClient = 'Client' in els
  const motion = !o.isStill && hasClient && !o.faulted.has(F.faultKey(e.surface, 'rail.tsx'))
  const hasClock = hasClient && !o.faulted.has(F.faultKey(e.surface, 'elapsed.tsx'))
  const [m, a, g, cards, loops, lines, t, r, v, now] = await Promise.all([
    getMain($),
    getArchitect($),
    getGate($),
    getCards($),
    getLoops($),
    getLog($),
    getTurn($),
    getReceipt($),
    getView($),
    $.clock.now(),
  ])
  const w = Math.max(20, o.room)
  const isTerminal = e.surface === 'terminal'
  const modelName = F.prettyModel(m.model)
  const viewed: string | null = e.props?.view?.agentId ?? null
  const advising = F.isAdvising(a)
  const running = cards.filter(c => c.status === 'running')
  const decider = m.mode === 'auto' ? 'classifier' : 'you'

  // A connector: packets travel along it while its flow is live, a dim line otherwise.
  const rail = (key: string, active: boolean, color: string, marks: number[] = [], isMerge = false, width = w) =>
    motion ? (
      <els.Client key={key} module="./rail.tsx" width={width} height={1} props={{ active, width, color, dim: C.dim, marks, isMerge, mono: o.mono }} />
    ) : (
      <Text key={key} color={C.dim} dimColor {...(o.mono ? { mono: true } : {})}>
        {'─'.repeat(width)}
      </Text>
    )

  // A start time of 0 is unknown: no clock, not decades.
  const clock = (key: string, since: number, endAt: number | null, color: string) =>
    since <= 0 ? (
      <Text color={color}>—</Text>
    ) : hasClock ? (
      <els.Client key={key} module="./elapsed.tsx" props={{ since, now, endAt, color }} />
    ) : (
      <Text color={color}>{F.fmtTimer((endAt ?? now) - since)}</Text>
    )

  // A row of marks (gate checks, loop dots): cut at its box should a surface draw them wider than a cell.
  const markRow = (marks: any, lead = 0) => (
    <Box overflow="hidden" {...(lead ? { marginLeft: lead } : {})}>
      <Text wrap="truncate-start">{marks}</Text>
    </Box>
  )

  // A line of coloured pieces as a row of boxes: a graphical surface wraps nested Texts one by one and collapses runs
  // of spaces, so pieces sit `gap` cells apart, keep their width, and those that do not fit are left out from the end.
  const styleOf = (s: Span) => ({ ...(s.color ? { color: s.color } : {}), ...(s.dim ? { dimColor: true } : {}), ...(s.bold ? { bold: true } : {}) })
  const widthOf = (p: Piece) => p.spans.reduce((n, s) => n + F.cellWidth(s.text), 0)
  const line = (key: string, pieces: (Piece | null)[], gap = 1) => {
    const all = pieces.filter((p): p is Piece => p !== null)
    const shown = all.some(p => p.fill) ? all : all.slice(0, F.piecesThatFit(all.map(p => ({ width: widthOf(p), lead: p.lead })), w, gap))
    return (
      <Box key={key} columnGap={gap} overflow="hidden">
        {shown.map((p, i) =>
          p.fill && p.spans[0] ? (
            <Text key={`${key}-${i}`} {...styleOf(p.spans[0])} wrap="truncate">
              {p.spans[0].text}
            </Text>
          ) : (
            <Box key={`${key}-${i}`} flexShrink={0} {...(p.lead ? { marginLeft: p.lead } : {})}>
              <Text>
                {p.spans.map((s, j) => (
                  <Text key={`${key}-${i}-${j}`} {...styleOf(s)}>
                    {s.text}
                  </Text>
                ))}
              </Text>
            </Box>
          ),
        )}
      </Box>
    )
  }

  // ---- main: the model, how hard it thinks, what it may do, how soon it answers
  const effortN = ({ low: 1, medium: 2, high: 3, xhigh: 4, max: 4 } as Record<string, number>)[m.effort] ?? 0
  const main = {
    note: `${modelName} · ${m.isRunning ? '● working' : '○ idle'}`,
    body: (
      <Box key="live-main" flexDirection="column">
        {line(
          'main-effort',
          [
            { spans: [{ text: 'effort ', dim: true }, { text: `${'▮'.repeat(effortN)}${'▯'.repeat(4 - effortN)} `, color: C.main }, { text: m.effort || '—', color: C.main, bold: true }] },
            m.mode ? { spans: [{ text: `mode ${m.mode}`, dim: true }] } : null,
            { spans: [{ text: `${m.steps} req`, dim: true }] },
          ],
          3,
        )}
        {m.speed || m.compactions > 0
          ? line(
              'main-speed',
              [
                m.speed ? { spans: [{ text: `last req  ${F.fmtSpeed(m.speed)}`, dim: true }] } : null,
                m.compactions > 0 ? { spans: [{ text: `⟲${m.compactions} compacted`, color: C.amber }] } : null,
              ],
              3,
            )
          : null}
      </Box>
    ),
  }

  // ---- reviewer: consults on a timeline, and what the last one said
  const last = a.consults[a.consults.length - 1]
  const architect =
    a.consults.length === 0 && a.ids.length === 0
      ? null
      : {
          note: `${advising ? 'advising' : 'on call'} · ${F.plural(a.consults.length, 'consult')}`,
          body: (
            <Box key="live-architect" flexDirection="column">
              {/* Both ends are anchors (the first consult, now): should it run past its box, it loses the middle. */}
              <Text color={C.arch} wrap="truncate-middle">
                {F.consultTimeline(a, now, Math.max(8, w))}
              </Text>
              {last ? (
                <Text dimColor wrap="truncate">
                  {advising ? `consulting since ${F.fmtClock(last.at)}` : `last ${F.fmtDuration(now - (last.endAt ?? last.at))} ago · took ${F.fmtDuration((last.endAt ?? now) - last.at)}`}
                </Text>
              ) : (
                <Text dimColor>not consulted yet</Text>
              )}
              <Box flexWrap="wrap" columnGap={2}>
                {(['before a plan', 'error repeats', 'before done'] as const).map(mo => (
                  <Text key={`moment-${mo}`} color={last?.moment === mo ? C.arch : C.dim} bold={last?.moment === mo}>
                    {last?.moment === mo ? '◆' : '◇'} {mo}
                  </Text>
                ))}
                <Text dimColor>(inferred)</Text>
              </Box>
              {a.lastAdvice ? (
                <Text color={C.arch} wrap="truncate">
                  » {a.lastAdvice}
                </Text>
              ) : null}
            </Box>
          ),
        }

  // ---- gate: one mark per permission check, totals, and a drill-down per tool family
  const s = F.gateSummary(g)
  const verdictColor = (c: Check) => (c.verdict === 'rule' ? C.gate : c.verdict === 'cleared' ? C.cleared : c.verdict === 'ask' ? C.amber : C.warn)
  const checkMark = (c: Check) => (
    <Text key={`check-${c.id}`} color={verdictColor(c)} dimColor={c.inSubagent}>
      {c.verdict === 'deny' ? '✗' : '■'}
    </Text>
  )
  const strip = g.recent.slice(-Math.max(8, F.marksIn(w, isTerminal)))
  // The totals in words where they all fit, in numbers alone where they do not: the colours say which is which.
  const totalsOf = (isShort: boolean): Piece[] => [
    { spans: [{ text: '■', color: C.gate }, { text: isShort ? ` ${s.rule}` : ` ${s.rule} allowed`, dim: true }] },
    { spans: [{ text: '■', color: C.cleared }, { text: isShort ? ` ${s.cleared}` : ` ${s.cleared} ${decider}`, dim: true }] },
    ...(s.ask > 0 ? [{ spans: [{ text: isShort ? `■ ${s.ask}` : `■ ${s.ask} pending`, color: C.amber }] }] : []),
    { spans: [{ text: isShort ? `✗ ${s.deny}` : `✗ ${s.deny} denied`, color: s.deny > 0 ? C.warn : C.dim }] },
  ]
  const words = totalsOf(false)
  const totals = F.piecesThatFit(words.map(p => ({ width: widthOf(p) })), w, 2) < words.length ? totalsOf(true) : words
  const gate =
    s.total === 0
      ? null
      : {
          note: `${s.total} checks${s.deny > 0 ? ` · ${s.deny} denied` : ''}`,
          body: (
            <Box key="live-gate" flexDirection="column">
              {markRow(strip.map(checkMark))}
              {line('gate-totals', [...totals, totals === words && w >= 76 && g.recent.some(c => c.inSubagent) ? { spans: [{ text: 'dim: in subagents', dim: true }] } : null], 2)}
              <Box columnGap={2} flexWrap="wrap">
                {(['file', 'shell', 'other'] as const).map((b: Bucket) => {
                  const tl = g.totals[b]
                  const n = tl.rule + tl.ask + tl.cleared + tl.deny
                  return <Button key={`gate-${b}`} plain hotkey={b[0]} label={`${b} ${n}${v.gateOpen === b ? ' ▾' : ''}`} dimColor={n === 0} onPress={() => toggleGate($, b)} />
                })}
              </Box>
              {v.gateOpen
                ? g.recent
                    .filter(c => c.bucket === v.gateOpen)
                    .slice(-5)
                    .map(c => (
                      // The verdict sits in a box of its own width, not padded with spaces, which a graphical surface collapses.
                      <Box key={`gate-row-${c.id}`} columnGap={1} overflow="hidden">
                        <Box width={12} flexShrink={0}>
                          <Text>
                            <Text color={verdictColor(c)}>{c.verdict === 'deny' ? '✗ ' : '■ '}</Text>
                            <Text dimColor>{c.verdict === 'rule' ? 'allowed' : c.verdict === 'cleared' ? decider : c.verdict === 'ask' ? 'pending' : 'denied'}</Text>
                          </Text>
                        </Box>
                        <Text dimColor={c.inSubagent} wrap="truncate">
                          {c.detail}
                        </Text>
                      </Box>
                    ))
                : null}
            </Box>
          ),
        }

  // ---- agents: one colour per card, as the to-do list has; cards side by side while they fit, swimlanes beyond
  const inkOf = (c: AgentCard) => L.cardColor(cards.indexOf(c))
  const statusColor = (c: AgentCard) => (c.status === 'failed' ? L.FAILED_COLOR : c.status === 'done' ? C.gate : inkOf(c))
  const glyph = (c: AgentCard) => (c.status === 'running' ? '◐' : c.status === 'done' ? '✓' : c.status === 'failed' ? '✗' : '■')
  const fit = F.cardsFit(w, F.MAX_CARDS)
  // An agent's real progress: done out of its own task list, warming red → green as the board's own bar does.
  const pctOf = (c: AgentCard) => {
    const p = F.listProgress(c)
    return p ? { ratio: p.done / p.total, text: `${Math.round((p.done / p.total) * 100)}%` } : null
  }
  const pctBar = (key: string, c: AgentCard, cells: number) => {
    const p = pctOf(c)
    if (!p) return null
    const on = Math.round(p.ratio * cells)
    return (
      <Box key={key} columnGap={1}>
        <Text>
          <Text color={inkOf(c)}>{'█'.repeat(on)}</Text>
          <Text dimColor>{'░'.repeat(cells - on)}</Text>
        </Text>
        <Box flexShrink={0}>
          <Text bold color={L.gradientAt(p.ratio)}>{p.text}</Text>
        </Box>
      </Box>
    )
  }
  const useLanes = cards.length > fit
  const expanded = cards.find(c => c.id === v.expanded)
  const agentsHead = (
    <Box key="agents-head" justifyContent="space-between">
      <Text bold wrap="truncate">
        {w < 40 ? `agents · ${running.length}/${cards.length}` : `agents · ${running.length} running · ${cards.length} total`}
      </Text>
      <Box flexShrink={0}>
        <Text dimColor>{`1-${Math.min(cards.length, useLanes ? 6 : fit)}${w < 40 ? '' : ' expand'}`}</Text>
      </Box>
    </Box>
  )
  const laneRows = () => {
    const shown = cards.slice(-6)
    // A lane is its glyph, a label, the bar and a clock: the label narrows first, then the bar.
    const labelW = Math.min(17, Math.max(7, w - 17))
    const pctW = shown.some(c => pctOf(c)) ? 5 : 0
    const geo = F.lanes(shown, now, Math.max(4, w - 11 - labelW - pctW))
    return [
      cards.length > shown.length ? <Text key="lanes-earlier" dimColor>{`+${cards.length - shown.length} earlier`}</Text> : null,
      ...shown.map((c, i) => (
        <Box key={`lane-${c.id}`} columnGap={1}>
          <Text color={statusColor(c)} bold={viewed === c.id}>
            {viewed === c.id ? '▶' : glyph(c)}
          </Text>
          <Box width={labelW} flexShrink={0}>
            <Button key={`card-${c.id}`} plain hotkey={String(i + 1)} label={F.shorten(F.cardTitle(c), labelW - 3)} onPress={() => toggleExpanded($, c.id)} />
          </Box>
          <Box flexShrink={0}>
            <Text>
              <Text dimColor>{'·'.repeat(geo[i]?.before ?? 0)}</Text>
              <Text color={statusColor(c)}>{'━'.repeat(geo[i]?.bar ?? 1)}</Text>
              <Text dimColor>{'·'.repeat(geo[i]?.after ?? 0)}</Text>
            </Text>
          </Box>
          {pctW ? (
            <Box width={4} flexShrink={0} justifyContent="flex-end">
              <Text bold color={pctOf(c) ? L.gradientAt(pctOf(c)!.ratio) : undefined}>{pctOf(c)?.text ?? ''}</Text>
            </Box>
          ) : null}
          {clock(`lane-clock-${c.id}`, c.spawnedAt, c.endedAt, C.dim)}
        </Box>
      )),
    ]
  }
  const cardRow = () => {
    const shown = cards.slice(-fit)
    const cardW = Math.max(20, Math.floor((w - (shown.length - 1)) / shown.length))
    const centers = shown.map((_, i) => i * (cardW + 1) + Math.floor(cardW / 2))
    return [
      rail('fan-out', running.length > 0, C.agent, centers),
      <Box key="cards" columnGap={1}>
        {shown.map((c, i) => {
          const title = F.titleLines(F.cardTitle(c), cardW - 7, cardW - 4)
          const isMaxed = c.lastStop === 'max_tokens'
          return (
            <Box
              key={`box-${c.id}`}
              flexDirection="column"
              borderStyle={viewed === c.id ? 'double' : 'round'}
              borderColor={isMaxed ? C.warn : inkOf(c)}
              borderDimColor={c.status !== 'running' && viewed !== c.id}
              width={cardW}
              paddingX={1}
            >
              <Button key={`card-${c.id}`} plain hotkey={String(i + 1)} label={title[0]} onPress={() => toggleExpanded($, c.id)} />
              <Text bold wrap="truncate">
                {title[1]}
              </Text>
              <Text dimColor wrap="truncate">
                {!c.model || F.prettyModel(c.model) === modelName ? c.type : `${c.type} · ${F.prettyModel(c.model)}`}
              </Text>
              <Text dimColor wrap="truncate">
                {c.steps > 0 ? `ctx ${F.kTokens(c.ctx)} · out ${F.kTokens(c.out)} · ${c.steps} st` : 'starting…'}
              </Text>
              {pctBar(`card-pct-${c.id}`, c, Math.max(1, cardW - 9))}
              <Box columnGap={1}>
                <Text color={isMaxed ? C.warn : statusColor(c)}>{cardW >= 26 ? `${glyph(c)} ${isMaxed ? 'max_tokens' : c.status}` : glyph(c)}</Text>
                <Box flexShrink={0}>{clock(`card-clock-${c.id}`, c.spawnedAt, c.endedAt, C.dim)}</Box>
              </Box>
            </Box>
          )
        })}
      </Box>,
      rail('merge', running.length > 0, C.agent, centers, true),
    ]
  }
  // The full task, the last tool calls and the start of the answer of the card that was pressed.
  const expandedBox = expanded ? (
    <Box key="expanded" flexDirection="column" borderStyle="single" borderColor={inkOf(expanded)} paddingX={1}>
      <Text bold wrap="wrap">
        {expanded.description || expanded.type}
      </Text>
      <Text dimColor wrap="truncate">{`${expanded.type} · ${F.prettyModel(expanded.model)} · ${expanded.status} · ${expanded.steps} steps`}</Text>
      {expanded.tools.length === 0 ? <Text dimColor>no tool calls yet</Text> : null}
      {expanded.tools.map((n, i) => (
        <Text key={`tool-${i}`} color={n.isError ? C.warn : C.text} wrap="truncate">
          {`${n.isError ? '✗' : '·'} ${n.text}`}
        </Text>
      ))}
      {expanded.answer ? (
        <Text dimColor wrap="wrap">
          {`» ${F.shorten(expanded.answer, 240)}`}
        </Text>
      ) : null}
    </Box>
  ) : null
  // Model loops no card claims: workflow agents, compactions, memory forks.
  const active = loops.filter(l => F.isLoopActive(l, now)).length
  const loopsRow =
    loops.length === 0 ? null : (
      <Box key="loops" columnGap={1}>
        <Text bold>{w < 40 ? 'loops' : 'other loops'}</Text>
        <Text dimColor>{`${loops.length} seen · ${active} active`}</Text>
        {markRow(
          loops.slice(-Math.max(4, F.marksIn(w - 34, isTerminal))).map(l => (
            <Text key={`loop-${l.id}`} color={F.isLoopActive(l, now) ? C.agent : C.dim} dimColor={!F.isLoopActive(l, now) && !l.isDone}>
              {F.isLoopActive(l, now) ? '●' : l.isDone ? '✓' : '○'}
            </Text>
          )),
          1,
        )}
      </Box>
    )
  // A graphical surface also gets every agent on one time axis, as a picture.
  const svgLanes = (() => {
    if (isTerminal || cards.length === 0 || !('Svg' in els)) return null
    const shown = cards.slice(-10)
    const rowH = 18
    const pxW = 520
    const geo = F.lanes(shown, now, 100)
    const rects = shown
      .map((c, i) => {
        const x = 150 + ((geo[i]?.before ?? 0) / 100) * (pxW - 160)
        const wide = Math.max(3, ((geo[i]?.bar ?? 1) / 100) * (pxW - 160))
        const fill = c.status === 'failed' ? L.FAILED_COLOR : inkOf(c)
        const label = F.shorten(F.cardTitle(c), 22).replace(/[<&>]/g, '')
        return `<text x="4" y="${i * rowH + 13}" font-size="11" fill="#6b7280">${label}</text><rect x="${x}" y="${i * rowH + 4}" width="${wide}" height="10" rx="3" fill="${fill}" opacity="${c.status === 'running' ? 1 : 0.55}"/>`
      })
      .join('')
    const svgH = shown.length * rowH + 4
    // No width or height on the element: it scales down to fit a narrow pane.
    return <els.Svg key="svg-lanes" source={`<svg xmlns="http://www.w3.org/2000/svg" width="${pxW}" height="${svgH}" viewBox="0 0 ${pxW} ${svgH}">${rects}</svg>`} alt={`${cards.length} agents on a time axis`} />
  })()
  const agents =
    cards.length === 0 && loops.length === 0
      ? null
      : {
          note: cards.length > 0 ? `${running.length} running · ${F.plural(cards.length, 'agent')}` : `${F.plural(loops.length, 'loop')}`,
          body: (
            <Box key="live-agents" flexDirection="column">
              {cards.length > 0 ? [agentsHead, ...(useLanes ? laneRows() : cardRow())] : null}
              {expandedBox}
              {loopsRow}
              {svgLanes}
            </Box>
          ),
        }

  // ---- turn: the running turn, or the receipt of the last one
  const turn =
    !m.isRunning && !r
      ? null
      : {
          note: m.isRunning ? 'running' : r ? `last ${F.fmtDuration(r.durationMs)}` : '',
          body: (
            <Box key="live-turn" flexDirection="column">
              {m.isRunning ? (
                <Box columnGap={1} overflow="hidden">
                  <Text color={C.main} wrap="truncate">{`◐ ${modelName.toLowerCase()} · turn`}</Text>
                  <Box flexShrink={0}>{clock('turn-clock', t.startedAt, null, C.main)}</Box>
                  <Text dimColor wrap="truncate">{`· ${F.plural(t.edits, 'edit')} · ${F.plural(t.errors, 'error')}`}</Text>
                </Box>
              ) : r ? (
                line('receipt', [
                  { spans: [{ text: r.reason === 'answer' ? '✓' : '✗', color: r.reason === 'answer' ? C.gate : C.warn }] },
                  { spans: [{ text: `${F.fmtDuration(r.durationMs)} · ${F.plural(r.agents, 'agent')} · ${F.plural(r.edits, 'edit')} · ${F.plural(r.errors, 'error')}` }], fill: true },
                  r.costDelta !== null ? { spans: [{ text: `· +${F.fmtUsd(r.costDelta)}`, color: C.main }] } : null,
                ])
              ) : null}
              {t.isReviewing ? (
                <Text color={C.arch} wrap="wrap">
                  reviewer reading before done (inferred)
                </Text>
              ) : null}
            </Box>
          ),
        }

  // ---- log: prompts, spawns, completions, consults, edits, errors and denials; one agent's while its transcript is viewed
  const shownLines = (viewed ? lines.filter(l => l.agentId === viewed) : lines).slice(-LOG_ROWS)
  const colorOf = (l: LogLine) => {
    if (l.kind === 'error') return C.warn
    if (l.kind === 'consult') return C.arch
    if (l.who === 'main') return C.main
    if (l.who === 'gate') return C.gate
    if (l.who === 'you') return C.text
    const card = cards.find(c => c.id === l.agentId)
    return card ? inkOf(card) : C.agent
  }
  const log = {
    note: viewed ? 'this agent' : `${lines.length} lines`,
    body: (
      <Box key="live-log" flexDirection="column">
        {shownLines.length === 0 ? <Text dimColor>nothing yet</Text> : null}
        {shownLines.map((l, i) => (
          <Box key={`log-${i}-${l.at}`}>
            <Box width={w < 40 ? 6 : 9} flexShrink={0}>
              <Text dimColor>{w < 40 ? F.fmtClock(l.at).slice(0, 5) : F.fmtClock(l.at)}</Text>
            </Box>
            <Box width={w < 40 ? 9 : 13} flexShrink={0}>
              <Text color={colorOf(l)} bold wrap="truncate">
                {l.who}
              </Text>
            </Box>
            <Text color={l.kind === 'error' ? C.warn : C.text} wrap="truncate">
              {l.text}
            </Text>
          </Box>
        ))}
      </Box>
    ),
  }

  // ---- the small form (a minimized pane, or one seated above the prompt): what reads at a glance, no buttons
  const live = [...running, ...cards.filter(c => c.status !== 'running').reverse()].slice(0, 3)
  const mini = [
    s.total > 0 ? (
      <Box key="mini-gate" columnGap={1}>
        <Text dimColor>gate</Text>
        {markRow(g.recent.slice(-Math.max(4, F.marksIn(w - 30, isTerminal))).map(checkMark))}
        <Text color={s.deny > 0 ? C.warn : s.ask > 0 ? C.amber : C.dim} dimColor={s.deny === 0 && s.ask === 0} wrap="truncate">
          {`${s.rule + s.cleared} ok${s.ask > 0 ? ` · ${s.ask} pending` : ''} · ${s.deny} denied`}
        </Text>
      </Box>
    ) : null,
    ...live.map(c => (
      <Box key={`mini-${c.id}`} columnGap={1}>
        <Text color={statusColor(c)}>{glyph(c)}</Text>
        <Box width={0} flexGrow={1} overflow="hidden">
          <Text wrap="truncate">{F.cardTitle(c)}</Text>
        </Box>
        {clock(`mini-clock-${c.id}`, c.spawnedAt, c.endedAt, C.dim)}
      </Box>
    )),
    cards.length > live.length ? <Text key="mini-more" dimColor wrap="truncate">{`+${cards.length - live.length} more agents`}</Text> : null,
    !m.isRunning && r ? (
      <Text key="mini-turn" dimColor wrap="truncate">
        {`last turn ${F.fmtDuration(r.durationMs)} · ${F.plural(r.agents, 'agent')} · ${F.plural(r.edits, 'edit')} · ${F.plural(r.errors, 'error')}${r.costDelta !== null ? ` · +${F.fmtUsd(r.costDelta)}` : ''}`}
      </Text>
    ) : null,
  ]

  return {
    main,
    architect,
    gate,
    agents,
    turn,
    log,
    mini,
    headline: `${modelName} ${m.isRunning ? '● working' : '○ idle'}`,
    /** The connector drawn above a section, as wide as the frames: live while the main turn runs, or while the reviewer advises above its own. */
    link: (id: string) => rail(`link-${id}`, id === 'ARCHITECT' ? advising : m.isRunning, id === 'ARCHITECT' ? C.arch : C.main, [], false, w + 4),
  }
}
