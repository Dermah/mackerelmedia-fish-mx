// Edit Envelope (the frame inspector's Edit... button): the sound's left and right channels with a volume
// line over each. Click a line to add a handle (up to 8), drag handles, drag one off the top or bottom to
// remove it. Handles are shared in time by both channels, each with its own volume, as in Flash.
import { signal } from '@preact/signals'
import { useEffect, useRef, useState } from 'preact/hooks'
import { keyframeAt, type EnvelopePoint, type FrameSound, type Loc, type SoundEffect } from '../core/model'
import { setSound } from '../core/timeline'
import { bufferOf, envelopeOf, onDecoded, peaks, startSound, type Voice } from '../player/audio'
import { commit, committed, layers } from './state'

export const effects: [SoundEffect | '', string][] = [
  ['', 'None'], ['left', 'Left Channel'], ['right', 'Right Channel'], ['fadeLR', 'Fade Left to Right'],
  ['fadeRL', 'Fade Right to Left'], ['fadeIn', 'Fade In'], ['fadeOut', 'Fade Out'], ['custom', 'Custom'],
]
const open = signal<Loc | null>(null)
/** Opens Edit Envelope for the sound on the keyframe under `at`. */
export const askEnvelope = (at: Loc) => (open.value = at)

const W = 460, H = 70
/** A channel's waveform, scaled to `len` seconds across the width (loops repeat it). */
export function drawWave(g: CanvasRenderingContext2D, p: Float32Array, perSecond: number, len: number, w: number, h: number, color = '#3a6ea5') {
  g.fillStyle = color
  for (let x = 0; x < w; x++) {
    const t = (x / w) * len, i = Math.floor(t * perSecond) % p.length, a = (p[i] ?? 0) * (h / 2)
    g.fillRect(x, h / 2 - a, 1, Math.max(1, a * 2))
  }
}

export function EnvelopeDialog() {
  const at = open.value
  const k = at && keyframeAt(layers.value[at.layer], at.frame)
  const s = k?.sound, src = s && committed.value.sounds?.[s.id]?.src
  if (!at || !k || !s || !src) return null
  return <Envelope key={`${at.layer}/${k.index}`} at={{ ...at, frame: k.index }} s={s} src={src} />
}

function Envelope({ at, s, src }: { at: Loc; s: FrameSound; src: string }) {
  const [, redraw] = useState(0)
  useEffect(() => onDecoded(() => redraw((n) => n + 1)), [])
  const buf = bufferOf(src)
  const len = buf ? buf.duration * Math.max(1, s.loops) : 1
  const [effect, setEffect] = useState<SoundEffect | ''>(s.effect ?? '')
  const [env, setEnv] = useState<EnvelopePoint[]>(() => envelopeOf(s, len))
  const [zoom, setZoom] = useState(1) // how much of the sound shows: 1 is all of it
  const shown = len / zoom
  const refs = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)]
  const voice = useRef<Voice | null>(null)
  // a preset shows its own line (now that the length is known); editing the line makes it Custom
  useEffect(() => { if (effect !== 'custom') setEnv(envelopeOf({ effect: effect || undefined }, len)) }, [effect, len])
  const pts = env.length ? env : [{ t: 0, l: 1, r: 1 }]

  useEffect(() => {
    const p = peaks(src)
    refs.forEach((r, ch) => {
      const g = r.current?.getContext('2d')
      if (!g) return
      g.fillStyle = '#fff'
      g.fillRect(0, 0, W, H)
      if (p) drawWave(g, p[Math.min(ch, p.length - 1)], 100, shown, W, H)
      const key = ch ? 'r' : 'l'
      const x = (t: number) => (t / shown) * W, y = (v: number) => (1 - v) * (H - 8) + 4
      g.strokeStyle = '#000'
      g.beginPath()
      g.moveTo(0, y(pts[0][key]))
      for (const q of pts) g.lineTo(x(q.t), y(q[key]))
      g.lineTo(W, y(pts[pts.length - 1][key]))
      g.stroke()
      g.fillStyle = '#fff'
      for (const q of pts) (g.fillRect(x(q.t) - 3, y(q[key]) - 3, 6, 6), g.strokeRect(x(q.t) - 3, y(q[key]) - 3, 6, 6))
    })
  })

  const down = (e: PointerEvent, ch: 'l' | 'r') => {
    const c = e.currentTarget as HTMLCanvasElement, r = c.getBoundingClientRect()
    const toT = (cx: number) => Math.max(0, Math.min(len, ((cx - r.left) / r.width) * shown))
    const toV = (cy: number) => 1 - ((cy - r.top) / r.height * H - 4) / (H - 8)
    const list = pts.map((q) => ({ ...q }))
    let i = list.findIndex((q) => Math.abs((q.t / shown) * r.width - (e.clientX - r.left)) < 8)
    if (i < 0) {
      if (list.length >= 8) return
      const t = toT(e.clientX), vol = (k: 'l' | 'r') => {
        const a = [...list].reverse().find((q) => q.t <= t) ?? list[0], b = list.find((q) => q.t > t) ?? a
        return b === a ? a[k] : a[k] + ((b[k] - a[k]) * (t - a.t)) / (b.t - a.t)
      }
      list.push({ t, l: vol('l'), r: vol('r') })
      list.sort((a, b) => a.t - b.t)
      i = list.findIndex((q) => q.t === t)
    }
    c.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const v = toV(ev.clientY), out = (v < -0.4 || v > 1.4) && list.length > 1
      const next = list.map((q, j) => (j === i ? { ...q, t: toT(ev.clientX), [ch]: Math.max(0, Math.min(1, v)) } : q))
      setEffect('custom')
      setEnv(out ? next.filter((_, j) => j !== i) : [...next].sort((a, b) => a.t - b.t))
    }
    move(e)
    c.onpointermove = move
    c.onpointerup = c.onpointercancel = () => (c.onpointermove = c.onpointerup = c.onpointercancel = null)
  }

  const close = () => (voice.current?.stop(), (open.value = null))
  const ok = () => {
    const { effect: _e, envelope: _v, ...rest } = s
    const next: FrameSound = { ...rest, ...(effect && { effect }), ...(effect === 'custom' && { envelope: pts.map((q) => ({ t: +q.t.toFixed(3), l: +q.l.toFixed(3), r: +q.r.toFixed(3) })) }) }
    close()
    commit(setSound(committed.value, at, next))
  }
  const play = () => (voice.current?.stop(), (voice.current = startSound(src, { ...s, effect: effect || undefined, envelope: pts })))
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Edit Envelope" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <div class="dialog envelope">
        <div class="titlebar">
          <span>Edit Envelope</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="envelope-body">
          <label>Effect: <select class="field" aria-label="Effect" value={effect} onChange={(e) => setEffect(e.currentTarget.value as SoundEffect | '')}>
            {effects.map(([v, name]) => <option value={v}>{name}</option>)}
          </select></label>
          <canvas ref={refs[0]} width={W} height={H} aria-label="Left channel" onPointerDown={(e) => down(e, 'l')} />
          <div class="envelope-time">{[0, 0.25, 0.5, 0.75, 1].map((f) => <span>{(f * shown).toFixed(1)}s</span>)}</div>
          <canvas ref={refs[1]} width={W} height={H} aria-label="Right channel" onPointerDown={(e) => down(e, 'r')} />
          <div class="dialog-buttons">
            <button class="btn" onClick={play} aria-label="Play sound">▶</button>
            <button class="btn" onClick={() => voice.current?.stop()} aria-label="Stop sound">■</button>
            <button class="btn" onClick={() => setZoom((z) => Math.min(64, z * 2))} aria-label="Zoom in">+</button>
            <button class="btn" onClick={() => setZoom((z) => Math.max(1, z / 2))} aria-label="Zoom out">−</button>
            <span class="spacer" />
            <button class="btn" onClick={ok}>OK</button>
            <button class="btn" onClick={close}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  )
}
