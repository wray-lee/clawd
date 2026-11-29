// The band as its surface module runs it: the scene, ticked on the drawing
// side's own clock, and the frame drawn from it. The hooks module sends only
// what happened (props); every tick in between stays here, so an animation
// frame costs no message and no render hook.

import { MORPH_TICKS, chanFrame, chanKey, sizeFor, type ChanSize } from './chan'
import { HOLD, W, actionFor, frame, frameKey, isAsleep, lineUp, placeAmid, poke, react, start, step, tap, toneAt, typed, type Activity, type EventKind, type Helper, type Recent, type Row, type Scene } from './clawd'

// A reaction the hooks module asks for; `submit`, a prompt sent, wakes a
// sleeping Clawd and does nothing else.
export type BandEvent = EventKind | 'submit'

// What the hooks module knows, as a Client's props. A moment (an event, a key
// typed, a tool started, a switch) carries a number from one counter, and the
// band acts on each it has not seen; `seen` is the counter when the band was
// last drawn, so a band drawn anew acts only on what came since.
// The shape of BandProps. A reload hands the band's module the props the older
// version drew from until the new hooks draw again; props of another shape are
// not drawn. Bump it with any change to BandProps.
export const PROPS_VERSION = 1

export type BandProps = {
  v: typeof PROPS_VERSION
  columns: number
  maxRows: number
  isWorking: boolean
  tool: Activity | null // the newest tool running, as an activity
  isCompacting: boolean
  helpers: Helper[]
  helpersVersion: number // changes whenever the helpers do
  isChan: boolean
  event?: { seq: number; kind: BandEvent }
  typing?: { seq: number; char: string }
  started?: { seq: number; activity: Activity }
  swap?: number
  seen: number
  epoch: number // a new hooks module (a reload) starts its counter over
}

export type Band = {
  scene: Scene
  props: BandProps
  seen: number
  epoch: number
  recent: Recent
  isChan: boolean
  line: Helper[] // the helpers in line, worked out when they change
  place?: { x: number; w: number; columns: number; line: Helper[]; at: ReturnType<typeof placeAmid> }
  key: string // what the frame on screen was drawn from (frameKey)
  rows: Row[]
}

export function open(props: BandProps): Band {
  const b: Band = { scene: start(), props, seen: props.seen, epoch: props.epoch, recent: null, isChan: props.isChan, line: lineUp(props.helpers), key: '', rows: [] }
  absorb(b, props)
  return b
}

// New props: act on each moment not yet seen, in the order they came.
export function absorb(b: Band, props: BandProps): void {
  if (props.helpersVersion !== b.props.helpersVersion) b.line = lineUp(props.helpers)
  if (props.epoch !== b.epoch) {
    b.epoch = props.epoch
    b.seen = props.seen
  }
  b.props = props
  const moments: [number, () => void][] = []
  const { event, typing, started, swap } = props
  if (typing && typing.seq > b.seen) moments.push([typing.seq, () => (b.scene = typed(b.scene, typing.char))])
  if (started && started.seq > b.seen) moments.push([started.seq, () => (b.recent = { activity: started.activity, until: b.scene.t + HOLD })])
  if (event && event.seq > b.seen)
    moments.push([event.seq, () => {
      if (event.kind !== 'submit') b.scene = react(b.scene, event.kind)
      else if (isAsleep(b.scene, null)) b.scene = react(b.scene, 'wake')
    }])
  if (swap && swap > b.seen && props.isChan !== b.isChan) moments.push([swap, () => switchTo(b, props.isChan)])
  for (const [seq, act] of moments.sort((x, y) => x[0] - y[0])) {
    act()
    b.seen = Math.max(b.seen, seq)
  }
}

// Clawd to Claude-chan or back, through the puff of smoke.
export function switchTo(b: Band, isChan: boolean): void {
  b.isChan = isChan
  b.scene = { ...b.scene, morph: { until: b.scene.t + MORPH_TICKS, toChan: isChan } }
}

export const activity = (b: Band): Activity | null => {
  const { tool, isWorking, isCompacting } = b.props
  if (isCompacting) return 'compact'
  if (tool) return tool
  if (b.recent && b.scene.t < b.recent.until) return b.recent.activity
  return isWorking ? 'think' : null
}

// Claude-chan (or the switch to or from her) at the biggest size that fits, else Clawd.
export const sizeOf = (b: Band): ChanSize | undefined => (b.isChan || b.scene.morph ? sizeFor(b.props.maxRows) : undefined)

// One 100ms tick; true when the frame changed.
export function tick(b: Band): boolean {
  b.scene = step(b.scene, activity(b), b.props.columns, sizeOf(b)?.w ?? W)
  return draw(b)
}

// Draws the frame if what it is drawn from changed; true when it did. With
// `isStill` (the viewer asked for less motion) no reaction, typing or switch
// plays: the frame is the pose of what Clawd does.
export function draw(b: Band, isStill = false): boolean {
  const scene = isStill ? { ...b.scene, event: null, typing: null, morph: null } : b.scene
  const now = activity(b)
  const size = sizeOf(b)
  const { columns } = b.props
  const w = size?.w ?? W
  let p = b.place
  if (!p || p.x !== scene.x || p.w !== w || p.columns !== columns || p.line !== b.line)
    p = b.place = { x: scene.x, w, columns, line: b.line, at: placeAmid(scene.x, columns, b.line, w, !!size) }
  const key = `${columns}|${b.props.helpersVersion}|${isStill}|` + (size ? chanKey(scene, now, size, b.line, p.at) : frameKey(scene, now, columns, b.line, p.at.x))
  if (key === b.key) return false
  b.key = key
  const rows = size ? chanFrame(scene, now, columns, b.props.helpers, size, b.line, p.at) : frame(scene, now, columns, b.props.helpers, b.line, p.at)
  // A key can change with nothing on screen changing: then no redraw.
  if (sameRows(rows, b.rows)) return false
  b.rows = rows
  return true
}

function sameRows(a: Row[], b: Row[]): boolean {
  if (a.length !== b.length) return false
  for (let r = 0; r < a.length; r++) {
    const x = a[r]!, y = b[r]!
    if (x.length !== y.length) return false
    for (let i = 0; i < x.length; i++) {
      const s = x[i]!, t = y[i]!
      if (s.text !== t.text || s.tone !== t.tone || s.color !== t.color || s.bg !== t.bg) return false
    }
  }
  return true
}

// A click at cell (x, y): on the body, the reaction for what Clawd does, and
// a count toward the easter egg. Answers whether it hit, and the switch the
// egg made, if it did.
export function click(b: Band, x: number, y: number): { isHit: boolean; egg?: { isChan: boolean; fits: boolean } } {
  if (toneAt(b.rows, x, y) !== 'body') return { isHit: false }
  const { scene, isEgg } = tap(poke(b.scene, activity(b)))
  b.scene = scene
  if (!isEgg) return { isHit: true }
  switchTo(b, !b.isChan)
  return { isHit: true, egg: { isChan: b.isChan, fits: !b.isChan || !!sizeFor(b.props.maxRows) } }
}

// What the band shows of a scene: the action, for tests and the view.
export const actionNow = (b: Band) => actionFor(b.scene, activity(b))
