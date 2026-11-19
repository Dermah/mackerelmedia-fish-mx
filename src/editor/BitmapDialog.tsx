// Bitmap Properties (double-click a bitmap in the Library): name, Allow Smoothing, and the compression
// used when publishing, with Test to see what JPEG at that quality would weigh.
import { signal } from '@preact/signals'
import { useState } from 'preact/hooks'
import { commit, committed } from './state'
import { compressionOf } from './exporting'

const open = signal<string | null>(null)
export const askBitmap = (id: string) => (open.value = id)
/** Bytes in a data URL's payload. */
export const dataSize = (src: string) => Math.round(((src.length - src.indexOf(',') - 1) * 3) / 4)
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`

/** The image re-encoded as JPEG at `quality` (0-100), as Publish does for Photo compression. */
export async function asJpeg(src: string, quality: number): Promise<string> {
  const img = new Image()
  img.src = src
  await img.decode()
  const c = document.createElement('canvas')
  ;[c.width, c.height] = [img.naturalWidth, img.naturalHeight]
  const g = c.getContext('2d')!
  g.fillStyle = '#fff' // JPEG has no transparency
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0)
  return c.toDataURL('image/jpeg', quality / 100)
}

export function BitmapDialog() {
  const b = open.value ? committed.value.bitmaps?.[open.value] : null
  if (!b) return null
  return <Props key={b.id} id={b.id} />
}

function Props({ id }: { id: string }) {
  const b = committed.value.bitmaps![id]
  const fallback = committed.value.publish?.quality ?? 80
  const [test, setTest] = useState('')
  const close = () => (open.value = null)
  const submit = (e: Event) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget as HTMLFormElement)
    const own = !f.has('docQuality')
    const next = {
      ...b, name: String(f.get('name')).trim() || b.name, smoothing: f.has('smoothing'),
      compression: f.get('compression') as 'photo' | 'lossless',
      quality: own ? Math.max(0, Math.min(100, Math.round(Number(f.get('quality')) || 0))) : undefined,
    }
    if (!own) delete next.quality
    close()
    commit({ ...committed.value, bitmaps: { ...committed.value.bitmaps, [id]: next } })
  }
  const runTest = async (form: HTMLFormElement) => {
    const f = new FormData(form)
    if (f.get('compression') === 'lossless') return setTest(`Lossless: ${kb(dataSize(b.src))}, as imported.`)
    const q = f.has('docQuality') ? fallback : Number(f.get('quality')) || 0
    const j = dataSize(await asJpeg(b.src, q)), o = dataSize(b.src)
    setTest(`JPEG quality ${q}: ${kb(j)}, ${Math.round((j / o) * 100)}% of the original.${j >= o ? ' Publish keeps the original, as it is smaller.' : ''}`)
  }
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Bitmap Properties" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <form class="dialog" onSubmit={submit}>
        <div class="titlebar">
          <span>Bitmap Properties</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="bitmap-props">
          <img src={b.src} alt="" />
          <div>
            <input class="field" name="name" aria-label="Name" value={b.name} />
            <p>{b.width} x {b.height} pixels, {kb(dataSize(b.src))}</p>
            <label><input type="checkbox" name="smoothing" checked={b.smoothing !== false} /> Allow smoothing</label>
            <p><label>Compression: <select class="field" name="compression" value={compressionOf(b)}>
              <option value="photo">Photo (JPEG)</option>
              <option value="lossless">Lossless (PNG/GIF)</option>
            </select></label></p>
            <label><input type="checkbox" name="docQuality" checked={b.quality === undefined} /> Use document default quality ({fallback})</label>
            <p><label>Quality: <input class="field" name="quality" type="number" min="0" max="100" size={3} value={b.quality ?? fallback} /> (100 = highest)</label></p>
            <p class="bitmap-test" aria-live="polite">{test}</p>
          </div>
          <div class="dialog-buttons">
            <button class="btn" type="button" onClick={(e) => runTest((e.currentTarget as HTMLElement).closest('form')!)}>Test</button>
            <button class="btn" type="submit">OK</button>
            <button class="btn" type="button" onClick={close}>Cancel</button>
          </div>
        </div>
      </form>
    </div>
  )
}
