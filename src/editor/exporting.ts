// Export Movie, Export Image and Publish: the movie drawn frame by frame (movie clips running, actions
// ignored, as in Flash's exports) into a GIF, a video, a PNG, or the published page's bitmaps.
import { encodeGif } from '../core/gif'
import { keyframeAt, type Doc, type Sym } from '../core/model'
import { drawTimeline } from '../core/render'
import { timelineLength } from '../core/timeline'
import { audio, bufferOf, soundPlayer } from '../player/audio'
import { asJpeg } from './BitmapDialog'

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Every frame of every scene in order: `draw(ctx)` draws the next one; `at` says which scene and frame that was. */
function frames(d: Doc) {
  const list = d.scenes.flatMap((s) => Array.from({ length: Math.max(1, timelineLength(s.timeline)) }, (_, f) => ({ scene: s, f })))
  let clips = new Map<string, number>(), seen = new Map<string, number>(), tick = 0
  return {
    count: list.length,
    at: (i: number) => list[i],
    draw(ctx: CanvasRenderingContext2D) {
      const { scene, f } = list[tick]
      const now = tick
      const clip = (key: string, sym: Sym) => {
        const born = clips.get(key) ?? now
        seen.set(key, born)
        return (now - born) % Math.max(1, timelineLength(sym.timeline))
      }
      ctx.fillStyle = d.background
      ctx.fillRect(0, 0, d.width, d.height)
      drawTimeline(ctx, d, scene.timeline, f, { clip })
      ;[clips, seen] = [seen, new Map()]
      tick++
    },
  }
}
const stageCanvas = (d: Doc) => {
  const c = document.createElement('canvas')
  ;[c.width, c.height] = [d.width, d.height]
  return c
}

/** A looping animated GIF of the whole movie in the Web 216 palette (Flash's GIF defaults). */
export function gifBlob(d: Doc): Blob {
  const c = stageCanvas(d), ctx = c.getContext('2d', { willReadFrequently: true })!, fr = frames(d), out: Uint8ClampedArray[] = []
  for (let i = 0; i < fr.count; i++) (fr.draw(ctx), out.push(ctx.getImageData(0, 0, d.width, d.height).data))
  return new Blob([encodeGif(d.width, d.height, out, Math.round(100 / d.fps))], { type: 'image/gif' })
}

/** One frame (of the first scene by default) as a PNG. */
export function pngBlob(d: Doc, scene = 0, frame = 0): Promise<Blob | null> {
  const c = stageCanvas(d), ctx = c.getContext('2d')!
  ctx.fillStyle = d.background
  ctx.fillRect(0, 0, d.width, d.height)
  drawTimeline(ctx, d, d.scenes[scene].timeline, frame)
  return new Promise((ok) => c.toBlob(ok))
}

/** The video type this browser records: WebM (Chrome, Firefox) or MP4 (Safari); null if it can't. */
export function videoType(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null
  for (const [mime, ext] of [['video/webm;codecs=vp9,opus', 'webm'], ['video/webm', 'webm'], ['video/mp4', 'mp4']])
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext }
  return null
}

/**
 * Export Movie as video: the movie played through once in real time and recorded, with its sounds.
 * `progress` gets 0 to 1 as frames go by.
 */
export async function videoBlob(d: Doc, progress: (f: number) => void): Promise<Blob | null> {
  const type = videoType(), hasSound = Object.keys(d.sounds ?? {}).length > 0
  if (!type) return null
  // a sound track only when there are sounds and audio is running: a stalled track would leave the video empty
  let a = hasSound ? audio() : null
  if (a && a.state !== 'running') await Promise.race([a.resume(), new Promise((ok) => setTimeout(ok, 500))])
  if (a?.state !== 'running') a = null
  const c = stageCanvas(d), ctx = c.getContext('2d')!, fr = frames(d)
  const stream = c.captureStream(0)
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  const dest = a?.createMediaStreamDestination()
  if (dest) dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t))
  // sounds decode first so none start late
  await Promise.all(Object.values(d.sounds ?? {}).map((s) => new Promise<void>((ok) => {
    const wait = () => (bufferOf(s.src) ? ok() : setTimeout(wait, 50))
    wait()
  })))
  const sounds = dest && soundPlayer((id) => d.sounds?.[id]?.src, () => false, dest)
  const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 4_000_000 })
  const parts: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data)
  const done = new Promise<void>((ok) => (rec.onstop = () => ok()))
  rec.start()
  const step = 1000 / d.fps, t0 = performance.now()
  let last = ''
  for (let i = 0; i < fr.count; i++) {
    const { scene, f } = fr.at(i)
    if (sounds) {
      if (scene.name !== last) sounds.sync([], 0, false, d.fps) // a new scene: the last one's streams end
      for (const l of scene.timeline.layers) {
        const k = keyframeAt(l, f)
        if (k?.sound && k.index === f) sounds.sound(k.sound)
      }
      sounds.sync(scene.timeline.layers, f, true, d.fps)
      last = scene.name
    }
    fr.draw(ctx)
    track.requestFrame()
    progress(i / fr.count)
    await new Promise((ok) => setTimeout(ok, Math.max(0, t0 + (i + 1) * step - performance.now())))
  }
  sounds?.close()
  rec.stop()
  await done
  progress(1)
  return new Blob(parts, { type: type.mime.split(';')[0] })
}

/** Whether an image has any see-through pixels (JPEG can't keep them). */
async function hasAlpha(src: string) {
  const img = new Image()
  img.src = src
  await img.decode()
  const c = document.createElement('canvas')
  ;[c.width, c.height] = [img.naturalWidth, img.naturalHeight]
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0)
  const px = g.getImageData(0, 0, c.width, c.height).data
  for (let i = 3; i < px.length; i += 4) if (px[i] < 255) return true
  return false
}
/** A bitmap's compression: as set, else Photo for JPEGs and Lossless for the rest (Flash's defaults). */
export const compressionOf = (b: { src: string; compression?: 'photo' | 'lossless' }) => b.compression ?? (b.src.startsWith('data:image/jpeg') ? 'photo' : 'lossless')

/** The document as published: Photo bitmaps re-encoded as JPEG at their quality, where that is smaller and loses no transparency. */
export async function compressed(d: Doc): Promise<Doc> {
  const bitmaps = { ...d.bitmaps }
  for (const b of Object.values(bitmaps)) {
    if (compressionOf(b) !== 'photo' || (await hasAlpha(b.src))) continue
    const j = await asJpeg(b.src, b.quality ?? d.publish?.quality ?? 80)
    if (j.length < b.src.length) bitmaps[b.id] = { ...b, src: j }
  }
  return { ...d, bitmaps }
}
