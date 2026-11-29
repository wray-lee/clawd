import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import { PROPS_VERSION, type BandEvent, type BandProps } from './band'
import { sizeFor } from './chan'
import { ROWS, activityOf, type Helper } from './clawd'
import { pick } from './palette'
import { clusters } from './sprites'

// The engine, as every hook is handed it.
type Engine = Parameters<Hook<'turn.complete'>>[0]

const NO_ROOM = 'Claude-chan needs 12 free rows above the prompt: make the window taller.'

const isHidden = atom({ plugin: 'clawd', key: 'isHidden' } as const, false)

// A helper as tracked here: the workflow run it belongs to, the background
// task it stands in for (a run started before Clawd loaded), and whether its
// turn ended while the engine still listed it alive.
type Tracked = Helper & { run?: string; task?: string; isOver?: boolean }

// Alive as the engine lists an agent: a teammate waiting for its next message
// is idle, not over.
const ALIVE = new Set(['pending', 'running', 'waiting', 'idle'])

type Moments = Pick<BandProps, 'event' | 'typing' | 'started' | 'swap'>

// What the hooks know, which the band is drawn from.
type State = {
  // A number for each moment the band acts on (see BandProps); `seen` is the
  // counter when the band was last drawn, `epoch` tells this module's counter
  // from a reloaded one's.
  seq: number
  seen: number
  epoch: number
  moments: Moments
  isChan: boolean // Claude-chan in Clawd's place, the easter egg; kept in $.store
  maxRows: number // the band's room at its last drawing, for /clawd chan
  greet: boolean // say hi the first time the band shows, if a person is there
  running: string[] // tools running now, newest last: the newest picks Clawd's activity
  compacting: number // compactions of the main conversation running now
  // Subagents running now, workflow agents included: one helper Clawd each.
  helpers: Map<string, Tracked>
  helperList: Helper[]
  helpersVersion: number
  runs: Map<string, string> // each workflow run started since Clawd loaded: its background task
  isQueued: boolean // a redraw is asked for already
  poll?: { cancel: () => void }
  pollMs: number
}

// Redraws the band once for all that changed in this turn of the event loop.
function nudge($: Engine, st: State) {
  if (st.isQueued) return
  st.isQueued = true
  void Promise.resolve().then(() => {
    st.isQueued = false
    $.ui.invalidate('ui.render')
  })
}

function moment<K extends keyof Moments>($: Engine, st: State, key: K, value: (n: number) => NonNullable<Moments[K]>) {
  st.moments[key] = value(++st.seq)
  nudge($, st)
}
const event = ($: Engine, st: State, kind: BandEvent) => moment($, st, 'event', n => ({ seq: n, kind }))

function addHelper(st: State, h: Tracked) {
  st.helpers.set(h.id, { ...h, color: pick([...st.helpers.values()].map(x => x.color)) })
}
function helpersChanged($: Engine, st: State) {
  st.helperList = [...st.helpers.values()].map(({ id, parent, depth, color, isWorkflow }) => ({ id, depth, color, ...(parent && { parent }), ...(isWorkflow && { isWorkflow }) }))
  st.helpersVersion++
  nudge($, st)
}

// Drops the helpers of subagents the engine lists as over, or no longer lists
// (it prunes finished agents). Workflow agents are never listed.
async function settle($: Engine, st: State) {
  const tracked = [...st.helpers].filter(([, h]) => !h.isWorkflow)
  if (!tracked.length) return
  let listed: Map<string, string>
  try {
    listed = new Map((await $.agent.list()).map(a => [a.id, a.status]))
  } catch {
    return // out of reach this time; the next settle asks again
  }
  let changed = false
  for (const [id, h] of tracked) {
    const status = listed.get(id)
    if (st.helpers.get(id) !== h) continue
    if (!status || !ALIVE.has(status)) changed = st.helpers.delete(id) || changed
    // A teammate idle between turns waits for a message, maybe for hours: no
    // polling for it; each main turn's end looks once more (classic.Stop).
    else if (status === 'idle') h.isOver = false
  }
  if (changed) helpersChanged($, st)
}

// A subagent whose turn ended while it still waits on background work is
// over when the list says so: asked again after 1s, then 2s and 4s, then
// every 8s while one waits.
function watch($: Engine, st: State) {
  if (st.poll || ![...st.helpers.values()].some(h => h.isOver)) return
  st.poll = $.clock.after(st.pollMs, () => {
    st.poll = undefined
    st.pollMs = Math.min(8000, st.pollMs * 2)
    void settle($, st).then(() => watch($, st))
  })
}

// Workflows, from what an agent's end says still runs in the background. A
// workflow agent's helper goes at its turn's end; one whose end was missed
// goes once its run is over. A run started before Clawd loaded (a reload)
// stands as one helper in a hat until its own agents are seen.
function reconcile($: Engine, st: State, tasks: readonly { id: string; type: string }[] | undefined) {
  if (!tasks) return
  const alive = new Set(tasks.filter(t => t.type === 'workflow').map(t => t.id))
  for (const [run, task] of st.runs) if (!alive.has(task)) st.runs.delete(run)
  const known = new Set(st.runs.values())
  const unknown = [...alive].filter(id => !known.has(id))
  let changed = false
  const unknownRuns = new Set<string>()
  for (const [id, h] of st.helpers) {
    if (!h.isWorkflow || h.task) continue
    const task = h.run ? st.runs.get(h.run) : undefined
    if (task ? !alive.has(task) : !unknown.length) changed = st.helpers.delete(id) || changed
    else if (!task && h.run) unknownRuns.add(h.run)
  }
  // One stand-in per running workflow none of whose agents Clawd knows.
  const want = Math.max(0, unknown.length - unknownRuns.size)
  let kept = 0
  for (const [id, h] of st.helpers)
    if (h.task) {
      if (alive.has(h.task) && !known.has(h.task) && kept < want) kept++
      else changed = st.helpers.delete(id) || changed
    }
  const standing = new Set([...st.helpers.values()].map(h => h.task))
  for (const task of unknown) {
    if (kept >= want) break
    if (standing.has(task)) continue
    addHelper(st, { id: `task:${task}`, depth: 1, color: '', isWorkflow: true, task })
    kept++
    changed = true
  }
  if (changed) helpersChanged($, st)
}

export const register: Register = on => {
  const st: State = {
    seq: 0, seen: 0, epoch: Math.random(), moments: {}, isChan: false, maxRows: 0, greet: false,
    running: [], compacting: 0, helpers: new Map(), helperList: [], helpersVersion: 0, runs: new Map(),
    isQueued: false, pollMs: 1000,
  }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'clawd',
      description: 'Show or hide Clawd above the prompt; with chan, switch to Claude-chan and back',
      argumentHint: '[chan]',
    })
    st.greet = e.isInteractive
    try {
      st.isChan = (await $.store.get('isChan')) === true
    } catch {
      // Unread, Clawd it is.
    }
    // The subagents running when Clawd loads (a reload starts the module
    // over), one helper each.
    try {
      const alive = (await $.agent.list()).filter(a => ALIVE.has(a.status))
      const byId = new Map(alive.map(a => [a.id, a]))
      const depth = (id: string, n = 1): number => {
        const parent = byId.get(id)?.parentId
        return parent && byId.has(parent) && n < alive.length ? depth(parent, n + 1) : n
      }
      for (const a of alive) if (!st.helpers.has(a.id)) addHelper(st, { id: a.id, parent: a.parentId, depth: depth(a.id), color: '' })
      if (alive.length) helpersChanged($, st)
    } catch {
      // Unlisted: the helpers come as their subagents start.
    }
    return next(e)
  })

  on('prompt.submit', ($, e, next) => {
    event($, st, 'submit')
    return next(e)
  })

  // Typing in the prompt: Clawd types along. Observes only; the edit goes on as made.
  on('prompt.edit', ($, e, next) => {
    // Only the last character crosses to the band, not the whole prompt.
    const char = e.inputText ? clusters(e.inputText).pop() : undefined
    if (char !== undefined) moment($, st, 'typing', n => ({ seq: n, char }))
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    st.running.push(e.tool)
    moment($, st, 'started', n => ({ seq: n, activity: activityOf(e.tool) }))
    try {
      const result = await next(e)
      if ('isError' in result && result.isError) event($, st, 'oops')
      return result
    } finally {
      st.running.splice(st.running.lastIndexOf(e.tool), 1)
      nudge($, st)
    }
  })

  // A workflow started here: its run's background task, for reconcile.
  on('tool.call', { tool: 'Workflow' }, async ($, e, next) => {
    const result = await next(e)
    const out = 'result' in result ? (result.result as { runId?: unknown; taskId?: unknown } | undefined) : undefined
    if (typeof out?.runId === 'string' && typeof out.taskId === 'string') st.runs.set(out.runId, out.taskId)
    return result
  })

  // The main conversation compacting (not a subagent's, nor one ahead of time).
  on('session.compact', async ($, e, next) => {
    if (e.agentId || e.trigger === 'precompute') return next(e)
    st.compacting++
    nudge($, st)
    try {
      return await next(e)
    } finally {
      st.compacting--
      nudge($, st)
    }
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    if ('agentId' in result && result.agentId) {
      const known = st.helpers.get(result.agentId)
      if (known) known.isOver = false // resumed: the same helper goes on
      else {
        const parent = e.parentAgentId ? st.helpers.get(e.parentAgentId) : undefined
        addHelper(st, { id: result.agentId, parent: e.parentAgentId, depth: (parent?.depth ?? 0) + 1, color: '', isWorkflow: !!e.workflow, run: e.workflow?.runId })
        helpersChanged($, st)
      }
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const h = e.agentId ? st.helpers.get(e.agentId) : undefined
    if (h?.isWorkflow) {
      // A workflow agent's turn's end, stopped included, is its end.
      st.helpers.delete(h.id)
      helpersChanged($, st)
    } else if (h) {
      // A subagent's turn can end while it still waits on background work.
      h.isOver = true
      st.pollMs = 1000
      await settle($, st)
      watch($, st)
    }
    // The main thread's turn: celebrate an answer, shrug at an interrupt, and
    // look sad at an error or a refusal.
    if (!e.agentId) event($, st, e.reason === 'answer' ? 'celebrate' : e.reason === 'aborted' ? 'shrug' : 'sad')
    return next(e)
  })

  on('classic.SubagentStop', ($, e, next) => {
    reconcile($, st, e.background_tasks)
    return next(e)
  })
  on('classic.Stop', async ($, e, next) => {
    reconcile($, st, e.background_tasks)
    await settle($, st)
    return next(e)
  })

  // The easter egg, switched by clicks in the band (./view.ts): kept for the
  // next session, and said when she has no room to show.
  on('ui.message', async ($, e, next) => {
    if (e.element !== 'clawd') return next(e)
    const { egg } = (e.data ?? {}) as { egg?: { isChan?: unknown; fits?: unknown } }
    if (egg && typeof egg.isChan === 'boolean') {
      st.isChan = egg.isChan
      if (egg.fits === false) $.ui.toast(NO_ROOM)
      await $.store.set('isChan', st.isChan).catch(() => {})
      nudge($, st)
    }
    return {}
  })

  on('command.run', { command: 'clawd' }, async ($, e) => {
    if (e.args.trim() === 'chan') {
      st.isChan = !st.isChan
      moment($, st, 'swap', n => n)
      await $.store.set('isChan', st.isChan).catch(() => {})
      const fits = !st.isChan || !st.maxRows || !!sizeFor(st.maxRows)
      return { text: !st.isChan ? 'Clawd is back.' : fits ? 'Claude-chan is here.' : NO_ROOM }
    }
    const hidden = await update($, isHidden, v => !v)
    return { text: hidden ? 'Clawd is hiding.' : 'Clawd is back.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Clawd lives in the terminal; other surfaces draw their own band.
    if (e.surface !== 'terminal') return next(e)
    const columns = e.props.bodyColumns
    if (e.props.hasSurvey || e.props.maxRows < ROWS || columns < 1 || (await read($, isHidden))) return next(e)
    st.maxRows = e.props.maxRows
    if (st.greet) {
      st.greet = false
      st.moments.event = { seq: ++st.seq, kind: 'hello' }
    }
    const tool = st.running[st.running.length - 1]
    const props: BandProps = {
      v: PROPS_VERSION,
      columns,
      maxRows: st.maxRows,
      isWorking: e.props.isWorking,
      tool: tool ? activityOf(tool) : null,
      isCompacting: st.compacting > 0,
      helpers: st.helperList,
      helpersVersion: st.helpersVersion,
      isChan: st.isChan,
      ...st.moments,
      seen: st.seen,
      epoch: st.epoch,
    }
    st.seen = st.seq
    const { Client } = $.ui.resolve(e)
    // Drawn and animated by ./view.ts in a region of its own: a press there
    // can't select Clawd's text, and a click is handled there.
    return <Client key="clawd" module="./view.ts" props={props} width={columns} />
  })
}
