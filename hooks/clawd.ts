// The scene: what Clawd is doing and where, and how a frame is drawn. Each
// action's look lives in actions/; no `$` here, so tests drive it frame by frame.

import { actions, type ActionName } from './actions'
import { HAT, fxColor } from './palette'
import type { Run } from './view'
import { ARMS_DOWN, BLINK, clusters, isWide, HEAD, LEGS_A, MINI_BLINK, MINI_BODY, MINI_HAT, MINI_HEAD, MINI_W, PIXEL, TINY_BODY, TINY_HAT, TINY_HEAD, TINY_W, W, BIG_HAT, type Pose } from './sprites'

export { W }
export const ROWS = 4

const SLEEP_AFTER = 6000 // ticks idle (10 min at 100ms) before a nap

// What Claude is doing right now, from the running tool; null between turns.
export type Activity = 'think' | 'shell' | 'read' | 'fetch' | 'search' | 'edit' | 'skill' | 'mcp' | 'compact' | 'todo' | 'plan'
// Short reactions that play over everything else: to the session, then to a click.
const EVENT_TICKS = {
  celebrate: 20, oops: 10, wake: 8, hello: 16, shrug: 12, sad: 16,
  pet: 12, spin: 10, shoo: 10, peek: 10, bonk: 10, highfive: 12, found: 12, poof: 10, zap: 10,
} satisfies Partial<Record<ActionName, number>>
export type EventKind = keyof typeof EVENT_TICKS

// A click plays the reaction that fits what Clawd is doing.
const CLICK: Partial<Record<ActionName, EventKind>> = {
  sleep: 'wake', idle: 'pet', echo: 'pet',
  walk: 'spin', shell: 'shoo', read: 'peek', edit: 'bonk', celebrate: 'highfive',
  search: 'found', skill: 'poof', mcp: 'zap', fetch: 'peek', compact: 'shoo', todo: 'peek', plan: 'peek',
}

const TYPING_TICKS = 15 // Clawd types along until 1.5s after your last key

export type Scene = {
  t: number
  x: number
  dir: 1 | -1
  idle: number // ticks since Claude last worked
  event: { kind: EventKind; until: number } | null
  typing: { keys: number; char: string; until: number } | null
  taps: number // quick clicks on the body in a row, for the easter egg
  tapAt: number // the tick of the last one
  morph: { until: number; toChan: boolean } | null // the switch to Claude-chan or back, playing
}

export type Tone = 'body' | 'fx' | 'helper' | 'none'
export type Segment = { text: string; tone: Tone; color?: string; bg?: string }

// A running subagent, drawn as a small Clawd in its own color. depth 1 is one
// the main loop started; a subagent's own subagents are 2 and up, and smaller.
// A workflow's agents wear a purple hat.
export type Helper = { id: string; parent?: string; depth: number; color: string; isWorkflow?: boolean }

// Helpers in the order they line up: each one's subagents right after it.
export function lineUp(helpers: Helper[]): Helper[] {
  const ids = new Set(helpers.map(h => h.id))
  const out: Helper[] = []
  const add = (h: Helper) => {
    out.push(h)
    for (const c of helpers) if (c.parent === h.id) add(c)
  }
  // A helper whose parent already finished stands in line on its own.
  for (const h of helpers) if (!h.parent || !ids.has(h.parent)) add(h)
  return out
}
export type Row = Segment[]

// Starts at the right edge: frame and step clamp x to the band's width.
export const start = (): Scene => ({ t: 0, x: Number.MAX_SAFE_INTEGER, dir: -1, idle: 0, event: null, typing: null, taps: 0, tapAt: 0, morph: null })

// The easter egg: this many clicks on the body, each within TAP_GAP ticks of
// the last, switches between Clawd and Claude-chan.
export const TAPS = 7
const TAP_GAP = 6

// A click on the body: counts it, and says whether it completed the egg.
export function tap(s: Scene): { scene: Scene; isEgg: boolean } {
  const taps = s.taps && s.t - s.tapAt <= TAP_GAP ? s.taps + 1 : 1
  return taps >= TAPS ? { scene: { ...s, taps: 0 }, isEgg: true } : { scene: { ...s, taps, tapAt: s.t }, isEgg: false }
}

export const isAsleep = (s: Scene, activity: Activity | null) => activity === null && s.idle >= SLEEP_AFTER

export const react = (s: Scene, kind: EventKind): Scene => ({
  ...s,
  idle: 0,
  dir: kind === 'spin' ? (s.dir === 1 ? -1 : 1) : s.dir,
  event: { kind, until: s.t + EVENT_TICKS[kind] },
})

// A click on Clawd: the reaction for what it is doing now; nothing over a
// reaction to the session that is still playing (oops, wake).
export function poke(s: Scene, activity: Activity | null): Scene {
  const kind = CLICK[actionFor(s, activity)]
  return kind ? react(s, kind) : s
}

// The person typed `text` into the prompt; a sleeping Clawd wakes first.
export function typed(s: Scene, text: string): Scene {
  const woken = isAsleep(s, null) ? react(s, 'wake') : s
  const keys = (s.typing?.keys ?? 0) + 1
  return { ...woken, idle: 0, typing: { keys, char: clusters(text).pop() ?? '', until: s.t + TYPING_TICKS } }
}

export function activityOf(tool: string): Activity {
  if (/^(Bash|BashOutput|KillShell|PowerShell)$/.test(tool)) return 'shell'
  if (/^(Grep|Glob|WebSearch|ToolSearch)$/.test(tool)) return 'search'
  if (/^(Read|LS)$/.test(tool)) return 'read'
  if (tool === 'WebFetch') return 'fetch'
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(tool)) return 'edit'
  if (tool === 'Skill') return 'skill'
  if (/^(TodoWrite|TaskCreate|TaskUpdate|TaskList|TaskGet)$/.test(tool)) return 'todo'
  if (/^(EnterPlanMode|ExitPlanMode)$/.test(tool)) return 'plan'
  if (tool.startsWith('mcp__')) return 'mcp'
  return 'think'
}

// A tool's action plays for at least this many ticks (1.5s), so a quick
// search or skill is seen and not just a flicker.
export const HOLD = 15
export type Recent = { activity: Activity; until: number } | null

// What Clawd acts out now: compacting while the conversation compacts, else
// the newest running tool, else the last tool while its hold lasts, else
// thinking while Claude works.
export function activityNow(running: readonly string[], recent: Recent, t: number, isWorking: boolean, isCompacting = false): Activity | null {
  if (isCompacting) return 'compact'
  const tool = running[running.length - 1]
  if (tool) return activityOf(tool)
  if (recent && t < recent.until) return recent.activity
  return isWorking ? 'think' : null
}

const ACTIVITY_ACTION: Record<Activity, ActionName> = {
  think: 'walk', shell: 'shell', read: 'read', fetch: 'fetch', search: 'search', edit: 'edit', skill: 'skill', mcp: 'mcp', compact: 'compact', todo: 'todo', plan: 'plan',
}

export function actionFor(s: Scene, activity: Activity | null): ActionName {
  if (s.event) return s.event.kind
  if (s.typing) return 'echo'
  if (activity) return ACTIVITY_ACTION[activity]
  return isAsleep(s, activity) ? 'sleep' : 'idle'
}

// Effects drawn on both sides at once (squeeze arrows, a high five, a spell's
// ring) reach this far past the body; Clawd keeps that clear of either edge.
// One-sided ones (a hammer, pages, z's) turn to the side with room.
export const EDGE = 4
// The columns Clawd (w wide) may stand at: [min, max].
export function bounds(columns: number, w = W): [number, number] {
  const room = Math.max(0, columns - w)
  const min = Math.min(EDGE, Math.floor(room / 2))
  return [min, Math.max(min, room - EDGE)]
}

// One 100ms tick.
export function step(s: Scene, activity: Activity | null, columns: number, w = W): Scene {
  const t = s.t + 1
  const [min, max] = bounds(columns, w)
  const morph = s.morph && t < s.morph.until ? s.morph : null
  const live = s.event && t < s.event.until ? s.event : null
  // The switch over, whoever it brought in says hi, unless a reaction is playing.
  const event = s.morph && !morph && !live ? { kind: 'hello' as const, until: t + EVENT_TICKS.hello } : live
  const typing = s.typing && t < s.typing.until ? s.typing : null
  let { dir } = s
  // While switching, Clawd and she each keep their place: no clamping to the
  // other's width, which would make Clawd jump as the smoke starts.
  let x = morph ? s.x : Math.min(max, Math.max(min, s.x))
  // Only walks while thinking; at a tool it stops to work.
  if (activity === 'think' && !event && !typing && !morph && t % 2 === 0) {
    if (x + dir < min || x + dir > max) dir = dir === 1 ? -1 : 1
    x = Math.min(max, Math.max(min, x + dir))
  }
  const isQuiet = activity === null && !event && !typing
  return { ...s, t, x, dir, idle: isQuiet ? s.idle + 1 : 0, event, typing, morph }
}

export type Put = (row: number, col: number, text: string, tone: Tone, color?: string, soft?: boolean, bg?: string) => void

// A blank band to draw on: `put` draws, `rows` reads it back as runs of one
// tone and color each, trailing blanks dropped. The cells are flat arrays
// (text, tone, color, background), and each row knows its last drawn cell.
const TONES: readonly Tone[] = ['none', 'body', 'fx', 'helper']
export function canvas(height: number, columns: number): { put: Put; dot: Dot; rows: () => Row[] } {
  const n = height * columns
  const text = new Array<string>(n).fill(' ')
  const tones = new Uint8Array(n) // index into TONES; 0, none
  const colors = new Array<string | undefined>(n)
  const bgs = new Array<string | undefined>(n)
  const ends = new Int32Array(height) // one past each row's last drawn cell
  // A wide character fills its cell and the next, which holds '' so the row
  // keeps its width; writing over either half clears the other.
  const clear = (i: number) => {
    text[i] = ' '
    tones[i] = 0
    colors[i] = bgs[i] = undefined
  }
  const set = (r: number, c: number, ch: string, tone: number, color?: string, bg?: string) => {
    const i = r * columns + c
    if (text[i] === '') clear(i - 1)
    if (c + 1 < columns && text[i + 1] === '') clear(i + 1)
    text[i] = ch
    tones[i] = tone
    colors[i] = color
    bgs[i] = bg
    if (c >= ends[r]!) ends[r] = c + 1
  }
  const cell = (r: number, c: number, ch: string, w: number, tone: number, color?: string, soft?: boolean, bg?: string) => {
    if (ch === ' ' || c < 0 || c + w > columns) return
    // A soft put (the corner label) leaves cells already drawn alone.
    const i = r * columns + c
    if (soft && (tones[i] || (w === 2 && tones[i + 1]))) return
    set(r, c, ch, tone, color, bg)
    if (w === 2) set(r, c + 1, '', tone, color, bg)
  }
  const put: Put = (row, col, s, tone, color, soft = false, bg) => {
    if (row < 0 || row >= height) return
    const t = TONES.indexOf(tone)
    let c = col
    for (let i = 0; i < s.length; i++) {
      // The fast path: a one-column character (ASCII, Latin, a block or box
      // glyph) with no accent or joiner after it is a cluster of its own.
      const code = s.charCodeAt(i)
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0
      if (isNarrow(code) && (next === 0 || isNarrow(next))) {
        cell(row, c++, s[i]!, 1, t, color, soft, bg)
        continue
      }
      for (const ch of clusters(s.slice(i))) {
        const w = isWide(ch) ? 2 : 1
        cell(row, c, ch, w, t, color, soft, bg)
        c += w
      }
      return
    }
  }
  // One narrow body cell, for Claude-chan's pixels: no clusters to find.
  const dot: Dot = (row, col, ch, color, bg) => {
    if (row >= 0 && row < height) cell(row, col, ch, 1, 1, color, false, bg)
  }
  const rows = () => {
    const out: Row[] = []
    for (let r = 0; r < height; r++) {
      const row: Row = []
      const base = r * columns
      const end = base + ends[r]!
      // Runs of one tone and colors; the row stops at its last drawn cell, so
      // no trailing blank is read.
      for (let i = base; i < end; ) {
        const t = tones[i]!, fg = colors[i], b = bgs[i]
        let j = i + 1
        let str = text[i]!
        while (j < end && tones[j] === t && colors[j] === fg && bgs[j] === b) str += text[j++]!
        const seg: Segment = { text: str, tone: TONES[t]! }
        if (fg) seg.color = fg
        if (b) seg.bg = b
        row.push(seg)
        i = j
      }
      out.push(row)
    }
    return out
  }
  return { put, dot, rows }
}
export type Dot = (row: number, col: number, ch: string, color: string, bg?: string) => void

// A UTF-16 unit that is a whole one-column character: below the combining
// accents, or in the box-drawing and block range Clawd is drawn in.
const isNarrow = (code: number) => (code >= 0x20 && code < 0x300) || (code >= 0x2500 && code < 0x25a0)

// A blink, and the helpers' hops: every change lands on a 12-tick (1.2s)
// beat, at its start and 2 ticks in, so the band redraws on the beat alone
// however many helpers there are.
export const BEAT = 12
export const isBlink = (t: number) => t % (BEAT * 5) < 2 // every 6s

// Where Clawd (w columns wide) stands at `x` with helpers beside it: clear of
// the corner label counting the hidden ones, measured again as moving left can
// hide more of them and widen it.
export function placeAmid(x: number, columns: number, line: Helper[], w = W, big = false): { x: number; labelW: number; layout: Layout } {
  const [min, max] = bounds(columns, w)
  const base = Math.min(max, Math.max(min, x))
  let at = base
  let layout = layoutHelpers(at, columns, line, w, big)
  if (!line.length) return { x: at, labelW: 0, layout }
  let labelW = 0
  for (let i = 0; i < 4 && layout.labelW > labelW; i++) {
    labelW = layout.labelW
    at = Math.min(base, Math.max(0, columns - labelW - 1 - w))
    layout = layoutHelpers(at, columns, line, w, big)
  }
  return { x: at, labelW: Math.max(labelW, layout.labelW), layout }
}

// What the helpers look like at tick t: which of them hops, or none.
export const helperPhase = (t: number, line: readonly Helper[]) => (!line.length ? '' : t % BEAT < 2 ? String(Math.floor(t / BEAT) % 3) : '-')

const poseOf = (s: Scene, activity: Activity | null, x0: number, columns: number): Pose =>
  actions[actionFor(s, activity)]({ t: s.t, x: x0, columns, blink: isBlink(s.t), typed: s.typing })

// All a frame is drawn from but the helpers and the width, as text: two ticks
// with the same key draw the same frame, so a tick whose key is unchanged
// skips drawing.
export function frameKey(s: Scene, activity: Activity | null, columns: number, line: readonly Helper[], x0: number): string {
  const p = poseOf(s, activity, x0, columns)
  const head = p.head ?? (isBlink(s.t) ? BLINK : HEAD)
  return `${x0}|${head}|${p.arms}|${p.legs}|${p.top}|${p.dx}|${p.fx ? JSON.stringify(p.fx) : ''}|${helperPhase(s.t, line)}`
}

export function frame(s: Scene, activity: Activity | null, columns: number, helpers: Helper[] = [], line = lineUp(helpers), place = placeAmid(s.x, columns, line)): Row[] {
  const { put, rows } = canvas(ROWS, columns)
  // With helpers hidden, Clawd stands clear of their label under the "[-]".
  const { x: x0, layout } = place
  const blink = isBlink(s.t)
  const pose = poseOf(s, activity, x0, columns)
  const x = Math.max(0, x0 + (pose.dx ?? 0))
  const top = pose.top ?? 1

  put(top, x, pose.head ?? (blink ? BLINK : HEAD), 'body')
  put(top + 1, x, pose.arms ?? ARMS_DOWN, 'body')
  put(top + 2, x, pose.legs ?? LEGS_A, 'body')
  for (const [row, col, text, color] of pose.fx ?? []) {
    let c = x + col
    for (const ch of clusters(text)) {
      put(row, c, ch, 'fx', color ?? fxColor(ch))
      c += isWide(ch) ? 2 : 1
    }
  }
  drawHelpers(s.t, x0, columns, line, put, W, false, layout)
  return rows()
}

// Helpers line up beside Clawd, on the side with more room, each hopping on
// its own beat. At most MAX_SHOWN are drawn (pixels, 1 column and rare, don't
// count), and only those that fit. The rest are counted under the engine's
// "[-]" in two narrow columns, subagents then a workflow's agents: "+N" (hat
// purple for the workflow's) and below it a pixel in each one's color.
const MAX_SHOWN = 8
export const FX_REACH = 5

// `big` (beside Claude-chan) makes each helper one size bigger: a subagent is
// a whole Clawd, its own subagents the sizes a subagent's were.
// 0 a whole Clawd, 1 mini, 2 tiny, 3 a pixel.
const sizeOf = (h: Helper, big: boolean) => Math.min(3, h.depth - (big ? 1 : 0))
const WIDTHS = [W, MINI_W, TINY_W, 1]

// Which helpers are drawn and where, and the corner label for the rest.
export type Layout = ReturnType<typeof layoutHelpers>
export function layoutHelpers(x0: number, columns: number, line: Helper[], w = W, big = false) {
  const toLeft = x0 + w / 2 >= columns / 2
  // Clawd's effects (a hammer, z's, confetti) reach FX_REACH columns past its
  // body; helpers start beyond them, so none is ever covered.
  const start = toLeft ? x0 - 1 - FX_REACH : x0 + w + 1 + FX_REACH
  // How many fit in order, from Clawd outward, short of column `end` on the right.
  const fit = (end: number) => {
    let pos = start
    let n = 0
    let counted = 0
    for (const h of line) {
      const hw = WIDTHS[sizeOf(h, big)]!
      const col = toLeft ? pos - hw : pos
      if (sizeOf(h, big) < 3 && ++counted > MAX_SHOWN) break
      if (col < 0 || col + hw > end) break
      pos = toLeft ? col - 1 : col + hw + 1
      n++
    }
    return n
  }
  let shown = fit(columns)
  // On the right, keep the label's corner clear of helpers.
  if (shown < line.length && !toLeft) shown = Math.min(shown, fit(columns - labelOf(line, shown).w - 1))
  const { parts, w: labelW } = labelOf(line, shown)
  return { toLeft, start, shown, parts, labelW }
}

// The label for the helpers from `from` on, hidden: [row, offset, text, color]
// parts, and its width. Each column is "+N" on row 1, then rows 2 and 3 of
// pixels as wide.
function labelOf(line: Helper[], from: number) {
  const parts: [number, number, string, string][] = []
  let w = 0
  for (const isWorkflow of [false, true]) {
    const group = line.slice(from).filter(h => !!h.isWorkflow === isWorkflow)
    if (!group.length) continue
    if (w) w += 1
    const tag = `+${group.length}`
    const cw = Math.max(2, tag.length)
    parts.push([1, w, tag, isWorkflow ? HAT : 'text'])
    group.slice(0, 2 * cw).forEach((h, i) => parts.push([2 + Math.floor(i / cw), w + (i % cw), '▀', h.color]))
    w += cw
  }
  return { parts, w }
}

// Draws the helpers and the label; answers the label's width. On each beat a
// helper hops, blinks or stands, by its place in line, so they take turns.
export function drawHelpers(t: number, x0: number, columns: number, line: Helper[], put: Put, w = W, big = false, layout = layoutHelpers(x0, columns, line, w, big)): number {
  const { toLeft, start, shown, parts, labelW } = layout
  const beat = Math.floor(t / BEAT)
  const isOn = t % BEAT < 2
  let pos = start
  for (let i = 0; i < shown; i++) {
    const h = line[i]!
    const size = sizeOf(h, big)
    const hw = WIDTHS[size]!
    const col = toLeft ? pos - hw : pos
    const turn = (beat + i) % 3
    // Two rows, so a hop lifts it one.
    const top = isOn && turn === 0 ? 1 : 2
    const blink = isOn && turn === 1
    if (size === 3) put(top + 1, col, PIXEL, 'helper', h.color)
    else if (size === 0) {
      // Three rows: standing on the bottom row, a hop lifts it one.
      if (h.isWorkflow) put(top - 2, col, BIG_HAT, 'helper', HAT)
      put(top - 1, col, blink ? BLINK : HEAD, 'helper', h.color)
      put(top, col, ARMS_DOWN, 'helper', h.color)
      put(top + 1, col, LEGS_A, 'helper', h.color)
    } else if (size === 2) {
      if (h.isWorkflow) put(top - 1, col, TINY_HAT, 'helper', HAT)
      put(top, col, TINY_HEAD, 'helper', h.color)
      put(top + 1, col, TINY_BODY, 'helper', h.color)
    } else {
      if (h.isWorkflow) put(top - 1, col, MINI_HAT, 'helper', HAT)
      put(top, col, blink ? MINI_BLINK : MINI_HEAD, 'helper', h.color)
      put(top + 1, col, MINI_BODY, 'helper', h.color)
    }
    pos = toLeft ? col - 1 : col + hw + 1
  }
  if (!parts.length) return 0
  // The label, drawn last; soft, so it never covers Clawd's effects.
  const at = Math.max(0, columns - labelW)
  for (const [row, dx, text, color] of parts) put(row, at + dx, text, 'helper', color, true)
  return labelW
}

// What the cell at column x of row y shows, for a click on the band.
export function toneAt(rows: Row[], x: number, y: number): Tone {
  let c = 0
  for (const seg of rows[y] ?? []) {
    for (const ch of clusters(seg.text)) c += isWide(ch) ? 2 : 1
    if (x < c) return seg.tone
  }
  return 'none'
}

// A row as ./view.ts draws it: Clawd in the theme's `claude` orange (the
// welcome screen's), Claude-chan's pixels, helpers and effects in their own
// colors, the rest dim.
export function runsOf(row: Row): Run[] {
  return row.map(({ text, tone, color, bg }) =>
    tone === 'none' ? { text } : { text, color: color ?? (tone === 'body' ? 'claude' : 'subtle'), ...(bg && { bg }) })
}
