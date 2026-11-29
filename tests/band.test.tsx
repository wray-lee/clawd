// The band as the surface module runs it, the hooks that feed it, the bugs
// found before 1.2.0, and what a frame costs: how often the band redraws.
import type { AgentInfo } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { PROPS_VERSION, absorb, activity, draw, open, sizeOf, tick, type BandProps } from '../hooks/band'
import ClawdView from '../hooks/view'
import { CHAN_SIZES } from '../hooks/chan-sprites'
import { chanFrame, chanKey } from '../hooks/chan'
import { frame, frameKey, lineUp, placeAmid, react, start, step, typed, type Activity, type Helper, type Row, type Scene } from '../hooks/clawd'
import { PALETTE } from '../hooks/palette'

const BAND = {
  plugin: 'clawd',
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 60,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const glyphs = (rows: Row[]) => rows.map(r => r.map(s => s.text).join(''))
const info = (id: string, status: AgentInfo['status'] = 'running', parentId?: string) =>
  ({ id, status, parentId, description: 'd', type: 'Explore' }) as unknown as AgentInfo
const end = (agentId: string, turnId = 't') => ({ answer: 'ok', durationMs: 1, isAborted: false, turnId, reason: 'answer', agentId }) as const
const spawn = (extra: object = {}) => ({
  tool_use_id: 'tu', prompt: 'p', description: 'd', subagentType: 'Explore',
  provider: { plugin: 'engine', tier: 'core' }, parentModel: 'opus', background: true, fork: false, ...extra,
}) as const
const MINI = /▐▛█▜▌|▐███▌/
const HATS = /▂▟█▙▂/

type On = import('claude-code').On
// The world beneath Clawd: ids for each spawn in turn, and the engine's list.
function world(on: On, ids: string[] = [], listed: () => AgentInfo[] = () => []) {
  on('command.register', () => ({ value: { command: 'clawd' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.spawn', () => ({ model: 'haiku', agentId: ids.shift() }))
  on('agent.list', () => ({ value: listed() }))
  on('turn.complete', () => ({ text: '' }))
  on('classic.Stop', () => ({}))
  on('classic.SubagentStop', () => ({}))
  mock.store(on)
}
const count = async (ui: { findAll: (q: { type: 'Text'; text: RegExp; in: string }) => Promise<unknown[]> }, re: RegExp) =>
  (await ui.findAll({ type: 'Text', text: re, in: 'clawd' })).length

test('the band animates on its own clock: no hook runs between frames', async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /▐▟███▙▌/, in: 'clawd' })).not.toBe(undefined) // hello, happy eyes
  await ui.advance(2500) // the drawing's clock alone
  expect(await ui.find({ type: 'Text', text: /▐▛███▜▌/, in: 'clawd' })).not.toBe(undefined)
  // Asked for less motion, it holds still.
  await ui.setMotionReduced(true)
  const still = JSON.stringify(await ui.drawn({ in: 'clawd' }))
  await ui.advance(10_000)
  expect(JSON.stringify(await ui.drawn({ in: 'clawd' }))).toBe(still)
  await ui.unmount()
})

test('a band drawn on another surface leaves the terminal one animating', async ($, on) => {
  world(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const term = await $.ui.mount({ ...BAND, surface: 'terminal', requestId: 'term' })
  const mobile = await $.ui.mount({ ...BAND, surface: 'mobile', requestId: 'mobile' })
  expect((await mobile.find({ type: 'Text' }))?.text).toBe('engine')
  await term.advance(2500)
  expect(await term.find({ type: 'Text', text: /▐▛███▜▌/, in: 'clawd' })).not.toBe(undefined)
  await mobile.unmount()
  await term.unmount()
})

test("the engine's list out of reach: Clawd still starts, and keeps its helpers", async ($, on) => {
  on('command.register', () => ({ value: { command: 'clawd' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 's1' }))
  on('agent.list', () => {
    throw new Error('unavailable')
  })
  on('turn.complete', () => ({ text: '' }))
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: false })
  await $.agent.spawn(spawn())
  await $.turn.complete(end('s1'))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await count(ui, MINI)).toBe(1)
  await ui.unmount()
})

test('a teammate idle between turns keeps its helper; one the list drops loses it', async ($, on) => {
  let listed = [info('tm')]
  world(on, ['tm', 'gone'], () => listed)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: false })
  await $.agent.spawn(spawn())
  await $.agent.spawn(spawn())
  listed = [info('tm', 'idle'), info('gone', 'waiting')]
  await $.turn.complete(end('tm'))
  await $.turn.complete(end('gone'))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await count(ui, MINI)).toBe(2)
  // The list prunes the finished one before any look saw it finish.
  listed = [info('tm', 'idle')]
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  await ui.redraw()
  expect(await count(ui, MINI)).toBe(1)
  await ui.unmount()
})

test('a workflow running since before a reload shows as one helper in a hat until its end', async ($, on) => {
  world(on, ['w1'])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: false })
  const wf = (ids: string[]) => ids.map(id => ({ id, type: 'workflow', status: 'running', description: 'd' }))
  await $.classic.SubagentStop({ stop_hook_active: false, agent_id: 'x', agent_transcript_path: '', agent_type: 'workflow-subagent', background_tasks: wf(['wA', 'wB']) })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await count(ui, HATS)).toBe(2)
  // One of them starts an agent: it stands for its run, so one stand-in goes.
  await $.agent.spawn(spawn({ workflow: { runId: 'wf_old', agentIndex: 1 } }))
  await $.classic.SubagentStop({ stop_hook_active: false, agent_id: 'x', agent_transcript_path: '', agent_type: 'workflow-subagent', background_tasks: wf(['wA', 'wB']) })
  await ui.redraw()
  expect(await count(ui, HATS)).toBe(2)
  // Both runs over, its own end missed: no helper is left behind.
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  await ui.redraw()
  expect(await count(ui, HATS)).toBe(0)
  expect(await count(ui, MINI)).toBe(0)
  await ui.unmount()
})

test('a workflow started here: its agents go at their end, or with their run', async ($, on) => {
  world(on, ['a1', 'a2'])
  on('tool.call', { tool: 'Workflow' }, () => ({ result: { status: 'async_launched', taskId: 'wT', runId: 'wf_1' }, text: 'ok' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: false })
  await $.tool.call({ tool: 'Workflow', script: 'x' } as never)
  await $.agent.spawn(spawn({ workflow: { runId: 'wf_1', agentIndex: 1 } }))
  await $.agent.spawn(spawn({ workflow: { runId: 'wf_1', agentIndex: 2 } }))
  const running = [{ id: 'wT', type: 'workflow', status: 'running', description: 'd' }]
  await $.classic.SubagentStop({ stop_hook_active: false, agent_id: 'a1', agent_transcript_path: '', agent_type: 'workflow-subagent', background_tasks: running })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await count(ui, HATS)).toBe(2) // its own run, known: no stand-in
  await $.turn.complete(end('a1'))
  await ui.redraw()
  expect(await count(ui, HATS)).toBe(1)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] }) // a2's end missed
  await ui.redraw()
  expect(await count(ui, HATS)).toBe(0)
  await ui.unmount()
})

test('the corner count stays whole when Clawd steps clear of it', () => {
  const helpers: Helper[] = [
    { id: 'n', depth: 1, color: PALETTE[0] },
    { id: 'w', depth: 1, color: PALETTE[1], isWorkflow: true },
  ]
  const rows = glyphs(frame({ ...start(), x: 11, t: 5 }, null, 20, helpers))
  expect(rows[1]).toMatch(/▐▛███▜▌ +\+1 \+1$/)
  expect((rows[2]!.match(/▀/g) ?? []).length).toBe(2)
})

// Scenes across every activity and reaction, for the properties below.
function* scenes(columns: number): Generator<[Scene, Activity | null]> {
  const acts: (Activity | null)[] = [null, 'think', 'shell', 'read', 'fetch', 'search', 'edit', 'skill', 'mcp', 'compact', 'todo', 'plan']
  for (const a of acts) {
    let s: Scene = { ...start(), x: columns - 12 }
    for (let i = 0; i < 160; i++) {
      s = step(s, a, columns)
      if (i === 40) s = react(s, 'celebrate')
      if (i === 90) s = typed(s, 'k')
      yield [s, a]
    }
  }
}

test('a frame key never misses a change: the same key draws the same frame', () => {
  const columns = 70
  const helpers: Helper[] = Array.from({ length: 5 }, (_, i) => ({ id: `h${i}`, depth: 1 + (i % 2), color: PALETTE[i]!, isWorkflow: i === 3 }))
  const line = lineUp(helpers)
  const seen = new Map<string, string>()
  for (const [s, a] of scenes(columns)) {
    const place = placeAmid(s.x, columns, line)
    const key = frameKey(s, a, columns, line, place.x)
    const drawn = JSON.stringify(frame(s, a, columns, helpers, line, place))
    expect(seen.get(key) ?? drawn).toBe(drawn)
    seen.set(key, drawn)
  }
  const size = CHAN_SIZES[0]
  seen.clear()
  for (const [s, a] of scenes(columns)) {
    const place = placeAmid(s.x, columns, line, size.w, true)
    const key = chanKey(s, a, size, line, place)
    const drawn = JSON.stringify(chanFrame(s, a, columns, helpers, size, line, place))
    expect(seen.get(key) ?? drawn).toBe(drawn)
    seen.set(key, drawn)
  }
})

// Redraws a minute of ticks costs, idle or working, with n helpers.
function redraws(n: number, isWorking: boolean, isChan = false): number {
  const helpers: Helper[] = Array.from({ length: n }, (_, i) => ({ id: `h${i}`, depth: 1, color: PALETTE[i % PALETTE.length]! }))
  const props: BandProps = {
    v: PROPS_VERSION, columns: 160, maxRows: 20, isWorking, tool: null, isCompacting: false, helpers, helpersVersion: 1,
    isChan, seen: 0, epoch: 1,
  }
  const b = open(props)
  draw(b)
  let changes = 0
  for (let i = 0; i < 600; i++) if (tick(b)) changes++
  return changes
}

test('redraws stay few, and the same however many helpers there are', () => {
  // Idle: blinks every 6s and a fidget every 8s; helpers take turns on one 1.2s beat.
  expect(redraws(0, false)).toBeLessThanOrEqual(65)
  expect(redraws(8, false)).toBeLessThanOrEqual(redraws(0, false) + 75)
  expect(redraws(8, false)).toBe(redraws(3, false))
  // Walking: a step every other tick.
  expect(redraws(8, true)).toBeLessThanOrEqual(310)
  expect(redraws(8, false, true)).toBe(redraws(3, false, true))
})

test("the band's cached frame always equals one drawn afresh, whatever changes", () => {
  // A fixed pseudo-random walk through ticks and every kind of new props.
  let seed = 7
  const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n)
  const helperSets: Helper[][] = [[], [{ id: 'a', depth: 1, color: PALETTE[0] }], [{ id: 'a', depth: 1, color: PALETTE[0] }, { id: 'b', depth: 2, parent: 'a', color: PALETTE[1] }, { id: 'c', depth: 1, color: PALETTE[2], isWorkflow: true }]]
  const tools: (Activity | null)[] = [null, 'shell', 'read', 'edit', 'mcp']
  let props: BandProps = { v: PROPS_VERSION, columns: 50, maxRows: 20, isWorking: false, tool: null, isCompacting: false, helpers: [], helpersVersion: 0, isChan: false, seen: 0, epoch: 1 }
  let seq = 0
  const b = open(props)
  for (let i = 0; i < 3000; i++) {
    const r = rand(40)
    if (r < 30) tick(b)
    else {
      const next = { ...props }
      if (r === 30) (next.helpersVersion++, (next.helpers = helperSets[rand(3)]!))
      if (r === 31) next.isWorking = !next.isWorking
      if (r === 32) next.tool = tools[rand(tools.length)]!
      if (r === 33) next.columns = [12, 30, 50, 90][rand(4)]!
      if (r === 34) (next.isChan = !next.isChan), (next.swap = ++seq)
      if (r === 35) next.typing = { seq: ++seq, char: 'x' }
      if (r === 36) next.event = { seq: ++seq, kind: 'celebrate' }
      if (r === 37) next.maxRows = [4, 13, 20][rand(3)]!
      if (r === 38) next.isCompacting = !next.isCompacting
      if (r === 39) next.started = { seq: ++seq, activity: 'search' }
      props = next
      absorb(b, props)
      draw(b)
    }
    const size = sizeOf(b)
    const fresh = size ? chanFrame(b.scene, activity(b), props.columns, props.helpers, size) : frame(b.scene, activity(b), props.columns, props.helpers)
    expect(JSON.stringify(b.rows)).toBe(JSON.stringify(fresh))
  }
})

test('an idle teammate is not polled: the list is asked again only at a turn of the main thread', async ($, on) => {
  const clock = mock.clock(on)
  let asked = 0
  world(on, ['tm'], () => (asked++, [info('tm', 'idle')]))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: false })
  await $.agent.spawn(spawn())
  await $.turn.complete(end('tm'))
  const after = asked
  await clock.advance(120_000)
  expect(asked).toBe(after)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  expect(asked).toBe(after + 1)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await count(ui, MINI)).toBe(1)
  await ui.unmount()
})

test("handed an older version's props (a reload), the view draws nothing and waits", () => {
  const surface = { elements: { Box: (p: object) => ({ type: 'Box', props: p }) } }
  for (const old of [{ rows: [] }, { columns: 40, helpers: [], seen: 0 }, { v: PROPS_VERSION - 1 }])
    expect(ClawdView(old as never, surface as never)).toEqual({ type: 'Box', props: {} })
})

test('the props the hooks send carry their shape: a change to them bumps PROPS_VERSION', async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: false })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const sent = (await ui.find({ type: 'Client' }))?.props.props as Record<string, unknown> | undefined
  await ui.unmount()
  // Changed a field? Bump PROPS_VERSION in hooks/band.ts, then update this list.
  expect([sent?.v, Object.keys(sent ?? {}).sort()]).toEqual([1, ['columns', 'epoch', 'helpers', 'helpersVersion', 'isChan', 'isCompacting', 'isWorking', 'maxRows', 'seen', 'tool', 'v']])
})
