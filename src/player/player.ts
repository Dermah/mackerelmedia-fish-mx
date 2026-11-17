import type { Doc, Sym } from '../core/model'
import { drawTimeline } from '../core/render'
import { timelineLength } from '../core/timeline'

/**
 * Plays a document into `canvas`, scaled to fit its parent ("Show All") and looping, as a published
 * movie does. Scenes play in order. Movie clips run their own timelines from when they appear.
 * Returns a function that stops playback.
 */
export function playMovie(canvas: HTMLCanvasElement, doc: Doc): () => void {
  const ctx = canvas.getContext('2d')!
  const scenes = doc.scenes.map((s) => ({ timeline: s.timeline, length: Math.max(1, timelineLength(s.timeline)) }))
  const total = scenes.reduce((n, s) => n + s.length, 0)
  let tick = 0
  let clips = new Map<string, number>() // clip key -> tick it appeared
  let seen = new Map<string, number>()

  const draw = () => {
    const box = canvas.parentElement!.getBoundingClientRect()
    const dpr = devicePixelRatio
    const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr)
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h]
    const k = Math.min(w / doc.width, h / doc.height)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.setTransform(k, 0, 0, k, (w - doc.width * k) / 2, (h - doc.height * k) / 2)
    ctx.fillStyle = doc.background
    ctx.fillRect(0, 0, doc.width, doc.height)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, doc.width, doc.height)
    ctx.clip() // like the Flash player, nothing shows outside the stage
    let f = tick % total
    const scene = scenes.find((s) => (f < s.length ? true : ((f -= s.length), false)))!
    const clip = (key: string, sym: Sym) => {
      const born = clips.get(key) ?? tick
      seen.set(key, born)
      return (tick - born) % Math.max(1, timelineLength(sym.timeline))
    }
    drawTimeline(ctx, doc, scene.timeline, f, { clip })
    ctx.restore()
    ;[clips, seen] = [seen, new Map()] // clips not drawn this frame have left the stage and restart if they return
  }

  let raf = 0
  let last = performance.now()
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop)
    const step = 1000 / doc.fps
    if (now - last < step) return
    last = now - ((now - last) % step)
    tick++
    draw()
  }
  draw()
  raf = requestAnimationFrame(loop)
  const resize = new ResizeObserver(draw)
  resize.observe(canvas.parentElement!)
  return () => (cancelAnimationFrame(raf), resize.disconnect())
}
