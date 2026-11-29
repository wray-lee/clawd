// The surface module that draws the band, in a Client's own region, and runs
// it: the scene ticks here, on the drawing side's clock (./band.ts), and a
// tick that changes nothing draws nothing. There the pointer is the module's:
// a press can't start a text selection, so Clawd is never highlighted
// (inverted) or copied, and a click is handled here; only the easter egg's
// switch is posted to the hooks module, to keep it.
import type { ClientModule, ClientSurface, RenderElement } from 'claude-code'

import { absorb, click, draw, open, tick, type Band, type BandProps } from './band'
import { runsOf } from './clawd'

// One run of cells: its text, its color (absent: blank cells), and the color
// behind it (Claude-chan's lower pixels).
export type Run = { text: string; color?: string; bg?: string }

type Instance = { band: Band; stop?: () => void; tree?: RenderElement; drawn?: Band['rows'] }
const instances = new WeakMap<object, Instance>()

const ClawdView: ClientModule<BandProps> = (props, surface) => {
  // A reload can hand this module the props an older version drew from, until
  // the new hooks draw again: nothing till then.
  if (!Array.isArray(props?.helpers)) return surface.elements.Box({})
  let it = instances.get(surface)
  if (!it) {
    const inst: Instance = { band: open(props) }
    it = inst
    instances.set(surface, inst)
    surface.onPointer(e => {
      if (e.type !== 'down' || e.button !== 'left') return
      const { isHit, egg } = click(inst.band, e.x, e.y)
      if (egg) surface.post({ egg })
      if (isHit && draw(inst.band)) surface.setState(null)
    })
  } else if (props !== it.band.props) absorb(it.band, props)
  const inst = it
  // The viewer asked for less motion: a still frame, no clock.
  const isStill = surface.isMotionReduced
  if (!isStill && !inst.stop) inst.stop = surface.every(100, () => tick(inst.band) && surface.setState(null))
  if (isStill && inst.stop) {
    inst.stop()
    inst.stop = undefined
  }
  draw(inst.band, isStill)
  return treeOf(inst, surface)
}

// The tree for the rows on screen, built again only when they changed.
function treeOf(inst: Instance, surface: ClientSurface): RenderElement {
  const { rows } = inst.band
  if (inst.tree && inst.drawn === rows) return inst.tree
  const { Box, Text } = surface.elements
  inst.drawn = rows
  inst.tree = Box({
    flexDirection: 'column',
    children: rows.map(row =>
      Box({
        flexDirection: 'row',
        height: 1,
        children: runsOf(row).map(({ text, color, bg }) =>
          color ? Text({ children: [text], color, ...(bg && { backgroundColor: bg }) }) : Box({ width: text.length, height: 1, flexShrink: 0 }),
        ),
      }),
    ),
  })
  return inst.tree
}
export default ClawdView
