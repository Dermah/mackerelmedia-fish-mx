// Sound playback with Web Audio, shared by the player and the editor: each sound goes through a left and
// a right volume that follow its effect or envelope, loops as set, and can start part way in (Stream).
import { keyframeAt, type EnvelopePoint, type FrameSound, type Keyframe, type Layer } from '../core/model'

let ctx: AudioContext | null = null
/** The audio context, made on first use; resumed in case the browser held it until a click. */
export function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

const buffers = new Map<string, AudioBuffer | null>() // by data URL; null while decoding or if it failed
const waiting = new Set<() => void>()
/** Called whenever a sound finishes decoding (the timeline redraws its waveforms). */
export const onDecoded = (fn: () => void) => (waiting.add(fn), () => waiting.delete(fn))
/** The decoded sound, or null while it decodes (decoding starts on the first ask). */
export function bufferOf(src: string): AudioBuffer | null {
  if (buffers.has(src)) return buffers.get(src)!
  buffers.set(src, null)
  const a = audio()
  if (a)
    fetch(src)
      .then((r) => r.arrayBuffer())
      .then((b) => a.decodeAudioData(b))
      .then((buf) => (buffers.set(src, buf), waiting.forEach((f) => f())))
      .catch(() => {})
  return null
}

/** The volume points an effect means over `len` seconds (Custom: the stored envelope). */
export function envelopeOf(s: Pick<FrameSound, 'effect' | 'envelope'>, len: number): EnvelopePoint[] {
  const e = s.effect
  if (e === 'custom' && s.envelope?.length) return s.envelope
  const at = (t: number, l: number, r: number) => ({ t, l, r })
  return e === 'left' ? [at(0, 1, 0)]
    : e === 'right' ? [at(0, 0, 1)]
    : e === 'fadeLR' ? [at(0, 1, 0), at(len, 0, 1)]
    : e === 'fadeRL' ? [at(0, 0, 1), at(len, 1, 0)]
    : e === 'fadeIn' ? [at(0, 0, 0), at(Math.min(len, 2), 1, 1)]
    : e === 'fadeOut' ? [at(Math.max(0, len - 2), 1, 1), at(len, 0, 0)]
    : [at(0, 1, 1)]
}
/** Volume of one channel `t` seconds in, between the envelope's points. */
export function volumeAt(env: EnvelopePoint[], t: number, ch: 'l' | 'r') {
  if (!env.length) return 1
  if (t <= env[0].t) return env[0][ch]
  for (let i = 1; i < env.length; i++)
    if (t <= env[i].t) return env[i - 1][ch] + ((env[i][ch] - env[i - 1][ch]) * (t - env[i - 1].t)) / (env[i].t - env[i - 1].t || 1)
  return env[env.length - 1][ch]
}

export type Voice = { stop(): void; ended: boolean }
/**
 * Starts a sound `offset` seconds in; plays for `limit` seconds at most (scrubbing a stream plays one frame's
 * worth). Returns null if the sound isn't decoded yet.
 */
export function startSound(src: string, s: FrameSound, offset = 0, limit = Infinity, out?: AudioNode): Voice | null {
  const a = audio(), buf = bufferOf(src)
  if (!a || !buf) return null
  const total = buf.duration * Math.max(1, s.loops) // Loop: how many times it plays
  if (offset >= total) return null
  const source = a.createBufferSource()
  source.buffer = buf
  source.loop = s.loops > 1
  // mono comes out of both speakers; then each side gets its own volume
  const up = a.createGain()
  up.channelCount = 2
  up.channelCountMode = 'explicit'
  up.channelInterpretation = 'speakers'
  const split = a.createChannelSplitter(2), merge = a.createChannelMerger(2)
  const env = envelopeOf(s, total), now = a.currentTime
  ;(['l', 'r'] as const).forEach((ch, i) => {
    const g = a.createGain()
    g.gain.setValueAtTime(volumeAt(env, offset, ch), now)
    for (const p of env) if (p.t > offset) g.gain.linearRampToValueAtTime(p[ch], now + p.t - offset)
    split.connect(g, i)
    g.connect(merge, 0, i)
  })
  source.connect(up).connect(split)
  merge.connect(out ?? a.destination)
  const v: Voice = { ended: false, stop: () => { try { source.stop() } catch { /* already stopped */ } } }
  source.onended = () => ((v.ended = true), merge.disconnect())
  source.start(now, offset % buf.duration, Math.min(limit, total - offset))
  return v
}

/** Loudest sample per slot, for each channel (a mono sound gives one): the timeline's waveform. */
const peakCache = new Map<string, Float32Array[]>()
export function peaks(src: string, perSecond = 100): Float32Array[] | null {
  const key = src.length + ':' + src.slice(-64) + ':' + perSecond, hit = peakCache.get(key)
  if (hit) return hit
  const buf = bufferOf(src)
  if (!buf) return null
  const n = Math.max(1, Math.ceil(buf.duration * perSecond)), step = buf.length / n
  const out = Array.from({ length: buf.numberOfChannels }, (_, c) => {
    const data = buf.getChannelData(c), p = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      let m = 0
      for (let j = Math.floor(i * step), e = Math.min(data.length, Math.floor((i + 1) * step)); j < e; j += 4) m = Math.max(m, Math.abs(data[j]))
      p[i] = m
    }
    return p
  })
  peakCache.set(key, out)
  return out
}

/**
 * Frame sounds for one playing movie or editor: Event sounds overlap, Start won't start a sound already
 * playing, Stop stops it; Stream sounds play only while their frames do (see `sync`), from where the
 * playhead is. `srcOf` finds a sound's data; nothing plays while `muted()`.
 */
export function soundPlayer(srcOf: (id: string) => string | undefined, muted: () => boolean, out?: AudioNode) {
  const playing = new Map<string, Set<Voice>>()
  const streams = new Map<number, { k: Keyframe; v: Voice | null; frame: number }>() // by layer
  let closed = false
  const stop = (id: string) => (playing.get(id)?.forEach((v) => v.stop()), playing.delete(id))
  const stopStreams = () => (streams.forEach((s) => s.v?.stop()), streams.clear())
  const sound = (s: FrameSound, asked = performance.now()) => {
    const src = srcOf(s.id)
    if (!src || muted() || s.sync === 'stream') return
    if (s.sync === 'stop') return void stop(s.id)
    const set = playing.get(s.id) ?? new Set()
    for (const v of set) if (v.ended) set.delete(v)
    if (s.sync === 'start' && set.size) return
    playing.set(s.id, set)
    const v = startSound(src, s, 0, Infinity, out)
    if (v) return void set.add(v)
    // still decoding: start it once ready, unless that's more than a second late
    const off = onDecoded(() => (off(), !closed && performance.now() - asked < 1000 && sound(s, asked)))
  }
  return {
    sound,
    /** Keeps Stream sounds in step with frame `f` of `layers` (`on`: the playhead is moving). */
    sync(layers: Layer[], f: number, on: boolean, fps: number) {
      layers.forEach((l, i) => {
        const k = keyframeAt(l, f), want = !muted() && on && k?.sound?.sync === 'stream' ? k : null
        const cur = streams.get(i)
        // left its frames, jumped, finished, or wasn't decoded yet
        if (cur && (cur.k !== want || f !== cur.frame + 1 || !cur.v || cur.v.ended)) cur.v?.stop(), streams.delete(i)
        else if (cur) cur.frame = f
        const src = want && srcOf(want.sound!.id)
        if (src && !streams.has(i)) streams.set(i, { k: want!, frame: f, v: startSound(src, want!.sound!, (f - want!.index) / fps, Infinity, out) })
      })
      for (const i of [...streams.keys()]) if (i >= layers.length) streams.get(i)!.v?.stop(), streams.delete(i)
    },
    /** Scrubbing: one frame's worth of each Stream sound under frame `f`. */
    scrub(layers: Layer[], f: number, fps: number) {
      if (muted()) return
      for (const l of layers) {
        const k = keyframeAt(l, f), src = k?.sound?.sync === 'stream' && srcOf(k.sound.id)
        if (src) startSound(src, k.sound!, (f - k.index) / fps, 1 / fps)
      }
    },
    stopAll: () => ([...playing.keys()].forEach(stop), stopStreams()),
    stopStreams,
    close: () => ((closed = true), [...playing.keys()].forEach(stop), stopStreams()),
  }
}
