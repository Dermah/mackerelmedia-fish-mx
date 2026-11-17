import { keyframeAt, type Cmd, type Doc, type Path } from './model'

// Paths are immutable, so a built Path2D can be cached against the command array.
const cache = new WeakMap<Cmd[], Path2D>()

export function path2d(cmds: Cmd[]): Path2D {
  let p = cache.get(cmds)
  if (!p) {
    p = new Path2D()
    for (const c of cmds) {
      if (c[0] === 'M') p.moveTo(c[1], c[2])
      else if (c[0] === 'L') p.lineTo(c[1], c[2])
      else if (c[0] === 'Q') p.quadraticCurveTo(c[1], c[2], c[3], c[4])
      else if (c[0] === 'C') p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6])
      else p.closePath()
    }
    cache.set(cmds, p)
  }
  return p
}

export function drawPath(ctx: CanvasRenderingContext2D, path: Path) {
  const p = path2d(path.cmds)
  if (path.fill) {
    ctx.fillStyle = path.fill
    ctx.fill(p, 'evenodd')
  }
  if (path.stroke) {
    ctx.strokeStyle = path.stroke.color
    ctx.lineWidth = path.stroke.width
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.stroke(p)
  }
}

/**
 * Draws one frame of a scene in document coordinates; the caller sets the transform.
 * `moved` draws some paths offset without changing them, so a drag reuses the same
 * cached Path2D every frame instead of building new geometry per pointer move.
 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  doc: Doc,
  scene: number,
  frame: number,
  moved?: { ids: Set<string>; x: number; y: number } | null,
) {
  const layers = doc.scenes[scene].timeline.layers
  for (let i = layers.length - 1; i >= 0; i--) {
    if (!layers[i].visible) continue
    for (const item of keyframeAt(layers[i], frame)?.items ?? [])
      for (const p of item.paths) {
        if (moved?.ids.has(p.id)) {
          ctx.translate(moved.x, moved.y)
          drawPath(ctx, p)
          ctx.translate(-moved.x, -moved.y)
        } else drawPath(ctx, p)
      }
  }
}
