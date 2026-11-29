// What the band costs as its surface module runs it (hooks/band.ts): how
// often a frame changes (each change is a redraw of the UI) and what one tick
// costs, worked out and drawn, for Clawd and Claude-chan, idle and working,
// alone and with helpers.
//
//   bun scripts/perf.ts
import { PROPS_VERSION, draw, open, tick, type BandProps } from '../hooks/band'
import type { Activity, Helper } from '../hooks/clawd'
import { PALETTE } from '../hooks/palette'

const helpers = (n: number): Helper[] =>
  Array.from({ length: n }, (_, i) => ({ id: `h${i}`, depth: 1 + (i % 3 === 2 ? 1 : 0), color: PALETTE[i % PALETTE.length]!, isWorkflow: i % 2 === 0 }))

function run(isChan: boolean, n: number, isWorking: boolean, tool: Activity | null, idle = 0) {
  const props: BandProps = {
    v: PROPS_VERSION, columns: 160, maxRows: 20, isWorking, tool, isCompacting: false, helpers: helpers(n), helpersVersion: 1, isChan, seen: 0, epoch: 1,
  }
  const b = open(props)
  b.scene = { ...b.scene, idle }
  draw(b)
  for (let i = 0; i < 3000; i++) tick(b) // warm up
  let changes = 0
  const t0 = performance.now()
  for (let i = 0; i < 6000; i++) if (tick(b)) changes++
  const us = ((performance.now() - t0) / 6000) * 1000
  return `${(changes / 10).toFixed(0).padStart(4)} redraws a minute  ${us.toFixed(2).padStart(6)} µs a tick`
}

const cases: [string, boolean, number, boolean, Activity | null, number?][] = [
  ['idle', false, 0, false, null],
  ['asleep', false, 0, false, null, 1e6],
  ['idle, 12 helpers', false, 12, false, null],
  ['thinking, 12 helpers', false, 12, true, null],
  ['a shell command', false, 0, false, 'shell'],
  ['Claude-chan idle', true, 0, false, null],
  ['Claude-chan, 12 helpers', true, 12, false, null],
  ['Claude-chan thinking', true, 12, true, null],
]
for (const [name, isChan, n, isWorking, tool, idle] of cases) console.log(`${name.padEnd(26)}${run(isChan, n, isWorking, tool, idle)}`)
