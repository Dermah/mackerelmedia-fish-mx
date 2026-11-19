import type { Doc, Instance, PublishSettings, Sym, Timeline } from '../core/model'
import { bufferOf, soundPlayer } from './audio'
import { contentSize, drawTimeline, hitFrame, hitTimeline } from '../core/render'
import { componentDrop, paramOf, pressComponent, type ComponentState, type ComponentType } from '../core/components'
import { timelineLength } from '../core/timeline'
import { parseScript, runCalls, safeURL, type Arg, type Playhead, type Script } from '../core/script'

type Scene = { name: string; timeline: Timeline; length: number; start: number }
/** A timeline being played: the movie's (all scenes end to end) or a movie clip's. */
type Head = Playhead & { frame: number; playing: boolean; scenes: Scene[]; total: number; enter(): void }
type Button = { key: string; inst: Instance; head: string }

/** The scene playing at movie frame `f`. */
const sceneOf = (list: Scene[], f: number) => list.filter((s) => s.start <= f).pop()!

const scripts = new Map<string, Script | null>()
/** Parsed once per text; a script that doesn't parse does nothing (the Actions panel shows the error). */
const parsed = (src: string) => {
  if (!scripts.has(src)) {
    try {
      scripts.set(src, parseScript(src))
    } catch (e) {
      console.warn('ActionScript:', (e as Error).message)
      scripts.set(src, null)
    }
  }
  return scripts.get(src)
}

/**
 * Plays a document into `canvas`, scaled to fit its parent ("Show All") and looping, as a published
 * movie does. Scenes play in order. Movie clips run their own timelines from when they appear.
 * Frame actions and buttons work (see core/script.ts for the ActionScript understood).
 * Returns a function that stops playback.
 */
export function playMovie(canvas: HTMLCanvasElement, doc: Doc, muted = false, opts: Pick<PublishSettings, 'paused' | 'loop' | 'scale'> = {}): () => void {
  const ctx = canvas.getContext('2d')!
  let heads = new Map<string, Head>() // movie clips by where they sit
  let seen = new Map<string, Head>()
  let over: Button | null = null // the button under the pointer at the last draw
  let down: Button | null = null // the button pressed
  let pointer: { x: number; y: number } | null = null

  const openURL = (url: string, target: string) => (safeURL(url) ? window.open(url, target, 'noopener') : console.warn('getURL: only http(s) and mailto links open'))
  const run = (src: string | undefined, own: Head, event?: string) => {
    const s = src && parsed(src)
    if (!s) return
    if (!event) return runCalls(s.calls, own, main, openURL, stopAll)
    for (const h of s.handlers) if (h.events.includes(event)) runCalls(h.calls, own, main, openURL, stopAll)
  }

  const sounds = soundPlayer((id) => doc.sounds?.[id]?.src, () => muted)
  if (!muted) for (const s of Object.values(doc.sounds ?? {})) bufferOf(s.src) // decode ahead
  const sound = sounds.sound, stopAll = sounds.stopAll
  const syncStreams = () => {
    const s = sceneOf(main.scenes, main.frame)
    sounds.sync(s.timeline.layers, main.frame - s.start, main.playing, doc.fps)
  }

  const makeHead = (scenes: { name: string; timeline: Timeline }[]): Head => {
    let start = 0
    const list = scenes.map((s) => {
      const length = Math.max(1, timelineLength(s.timeline))
      return { ...s, length, start: (start += length) - length }
    })
    let jumps = 0 // a goto inside the frame it goes to would loop forever
    const h: Head = {
      frame: 0,
      playing: true,
      scenes: list,
      total: start,
      enter() {
        if (jumps > 16) return
        jumps++
        const s = sceneOf(list, h.frame)
        for (const l of s.timeline.layers)
          for (const k of l.keyframes)
            if (k.index === h.frame - s.start) {
              if (k.sound) sound(k.sound)
              if (k.script) run(k.script, h)
            }
        jumps--
      },
      stop: () => (h.playing = false),
      play: () => (h.playing = true),
      goto(frame: Arg, play: boolean, scene?: Arg) {
        const cur = sceneOf(list, h.frame)
        const s = scene === undefined ? cur : typeof scene === 'number' ? list[scene] : list.find((x) => x.name === scene)
        if (!s) return
        let f: number | undefined
        if (typeof frame === 'number') f = s.start + Math.min(Math.max(0, Math.floor(frame)), s.length - 1)
        else
          // a label: in the scene first, then anywhere in the movie
          for (const x of [s, ...list.filter((x) => x !== s)]) {
            const k = x.timeline.layers.flatMap((l) => l.keyframes).find((k) => k.label === frame)
            if (k) {
              f = x.start + k.index
              break
            }
          }
        if (f === undefined) return
        h.playing = play
        h.frame = f
        h.enter()
      },
      step(by) {
        h.goto(h.frame + by - sceneOf(list, h.frame).start, false)
      },
      scene(by) {
        const i = list.findIndex((s) => s.start <= h.frame && h.frame < s.start + s.length) + by
        if (list[i]) h.goto(0, h.playing, i)
      },
    }
    return h
  }
  const main = makeHead(doc.scenes)

  const advance = (h: Head) => {
    if (!h.playing) return
    const next = (h.frame + 1) % h.total
    if (next === h.frame) return
    if (next === 0 && h === main && opts.loop === false) return void (h.playing = false) // Loop off: holds the last frame
    h.frame = next
    h.enter()
  }

  const draw = (again = true) => {
    const box = canvas.parentElement!.getBoundingClientRect()
    const dpr = devicePixelRatio
    const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr)
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h]
    // Scale: Show All fits the whole stage in; No Border fills the box, cropping; Exact Fit stretches
    const fit = opts.scale === 'noBorder' ? Math.max : Math.min
    const kx = opts.scale === 'exactFit' ? w / doc.width : fit(w / doc.width, h / doc.height), ky = opts.scale === 'exactFit' ? h / doc.height : kx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.setTransform(kx, 0, 0, ky, (w - doc.width * kx) / 2, (h - doc.height * ky) / 2)
    ctx.fillStyle = doc.background
    ctx.fillRect(0, 0, doc.width, doc.height)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, doc.width, doc.height)
    ctx.clip() // like the Flash player, nothing shows outside the stage
    const scene = sceneOf(main.scenes, main.frame)
    let hovered = null as Button | null
    const clip = (key: string, sym: Sym) => {
      let c = heads.get(key) ?? seen.get(key)
      if (!c) {
        c = makeHead([{ name: '', timeline: sym.timeline }])
        seen.set(key, c)
        c.enter()
      }
      seen.set(key, c)
      return c.frame
    }
    const button = (key: string, sym: Sym, inst: Instance, head: string, g: CanvasRenderingContext2D) => {
      // drawn bottom to top, so the last button hit is the topmost
      if (pointer && hitTimeline(g, doc, sym.timeline, hitFrame(sym), pointer.x, pointer.y)) hovered = { key, inst, head }
      const state = over?.key === key ? (down?.key === key ? 2 : 1) : 0
      return Math.min(state, timelineLength(sym.timeline) - 1)
    }
    comps = []
    const component = (key: string, sym: Sym, inst: Instance, g: CanvasRenderingContext2D, w: number, h: number) => {
      const state = compState.get(key) ?? {}
      comps.push({ key, type: sym.component!, inst, inv: g.getTransform().inverse(), w, h, drop: componentDrop(sym.component!, inst, state) })
      return state
    }
    drawTimeline(ctx, doc, scene.timeline, main.frame - scene.start, { clip, button, component })
    ctx.restore()
    ;[heads, seen] = [seen, new Map()] // clips not drawn this frame have left the stage and restart if they return
    if (hovered?.key !== over?.key) {
      if (over && !down) fire(over, 'rollOut')
      over = hovered
      if (over && !down) fire(over, 'rollOver')
      canvas.style.cursor = over || compAt() ? 'pointer' : ''
      if (again) draw(false) // show the new state now (once: a rollOver jump could otherwise ping-pong)
    }
  }
  // Components: their state by where they sit, and where each was drawn last frame (topmost last)
  type Comp = { key: string; type: ComponentType; inst: Instance; inv: DOMMatrix; w: number; h: number; drop: number }
  const compState = new Map<string, ComponentState>()
  let comps: Comp[] = [], pressed: Comp | null = null, scrolling = false
  const local = (c: Comp) => pointer && c.inv.transformPoint(new DOMPoint(pointer.x, pointer.y))
  const compAt = () => [...comps].reverse().find((c) => { const q = local(c); return q && q.x >= 0 && q.y >= 0 && q.x <= c.w && q.y <= c.h + c.drop })
  const press = (c: Comp) => {
    const q = local(c)!, name = c.type === 'ScrollPane' && paramOf(c.type, c.inst, 'scrollContent'), inner = name ? Object.values(doc.library).find((x) => x.name === name && !x.component) : null
    const next = pressComponent(c.type, c.inst, c.w, c.h, compState.get(c.key) ?? {}, q.x, q.y, inner ? contentSize(doc, inner) : undefined)
    if (c.type === 'RadioButton') // one choice per group
      for (const o of comps) if (o.type === 'RadioButton' && o !== c && paramOf('RadioButton', o.inst, 'groupName') === paramOf('RadioButton', c.inst, 'groupName')) compState.set(o.key, { ...compState.get(o.key), checked: false })
    compState.set(c.key, next)
  }
  const fire = (b: Button, event: string) => run(b.inst.script, (b.head && heads.get(b.head)) || main, event)

  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect()
    pointer = { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height }
    draw()
  }
  canvas.style.touchAction = 'none' // otherwise a tap that drifts turns into a pan and cancels the release
  canvas.onpointermove = (e) => {
    at(e)
    // dragging a scroll thumb
    if (pressed && scrolling) (press(pressed), draw())
  }
  canvas.onpointerdown = (e) => {
    if (waiting) (waiting = false), main.play() // Paused at Start: the first click plays
    canvas.setPointerCapture(e.pointerId)
    at(e)
    pressed = compAt() ?? null
    for (const c of comps) if (c !== pressed && compState.get(c.key)?.open) compState.set(c.key, { ...compState.get(c.key), open: false }) // a click elsewhere closes open lists
    if (pressed) {
      const was = compState.get(pressed.key)
      press(pressed)
      const now = compState.get(pressed.key)
      scrolling = now?.scroll !== was?.scroll || now?.scrollX !== was?.scrollX // the press was on a scroll bar
      return void draw()
    }
    down = over
    if (down) (fire(down, 'press'), draw())
  }
  canvas.onpointerup = (e) => {
    at(e)
    if (pressed) {
      const st = compState.get(pressed.key)
      if (st?.down) compState.set(pressed.key, { ...st, down: false })
      pressed = null
      return void draw()
    }
    const b = down
    down = null
    if (b) (fire(b, b.key === over?.key ? 'release' : 'releaseOutside'), draw())
  }
  canvas.onpointerleave = (e) => e.pointerType === 'mouse' && !down && ((pointer = null), draw())

  let raf = 0
  let last = performance.now()
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop)
    const step = 1000 / doc.fps
    if (now - last < step) return
    last = now - ((now - last) % step)
    advance(main)
    for (const c of heads.values()) advance(c)
    syncStreams()
    draw()
  }
  let waiting = !!opts.paused
  if (waiting) main.playing = false
  main.enter()
  syncStreams()
  draw()
  raf = requestAnimationFrame(loop)
  const resize = new ResizeObserver(() => draw())
  resize.observe(canvas.parentElement!)
  return () => (cancelAnimationFrame(raf), resize.disconnect(), sounds.close(), (canvas.onpointermove = canvas.onpointerdown = canvas.onpointerup = canvas.onpointerleave = null))
}
