import { signal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import type { Doc } from '../core/model'
import { playMovie } from '../player/player'
import { compressed, download, gifBlob, pngBlob } from './exporting'
// Built as a self-contained script (worker builds are bundled into one file) so Publish can inline it.
import playerUrl from '../player/standalone.ts?worker&url'

/** The document being shown in the Test Movie window, or null when it is closed. */
export const testing = signal<Doc | null>(null)
/** Control > Mute Sounds: Test Movie plays silently. */
export const muted = signal(false)

/** Rendered once at the app root: a window playing the movie, as Control > Test Movie did. */
export function TestMovie() {
  const d = testing.value
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => (d ? playMovie(ref.current!, d, muted.value) : undefined), [d])
  if (!d) return null
  const close = () => (testing.value = null)
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Test Movie" onPointerDown={(e) => (e.stopPropagation(), e.target === e.currentTarget && close())}>
      <div class="dialog test-movie">
        <div class="titlebar">
          <span>Untitled-1 - Fish Player</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="test-movie-stage" style={`aspect-ratio:${d.width}/${d.height};background:${d.background}`}>
          <canvas ref={ref} />
        </div>
      </div>
    </div>
  )
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** File > Publish: makes each format ticked in Publish Settings (the HTML page by default). */
export async function publish(doc: Doc) {
  const p = doc.publish ?? {}, f = p.formats ?? {}, name = 'Untitled-1'
  const none = !f.html && !f.fish && !f.gif && !f.png
  if (f.html !== false || none) {
    const html = await publishedHtml(doc, p.title || name)
    if (!html) return
    download(new Blob([html], { type: 'text/html' }), name + '.html')
  }
  if (f.fish) download(new Blob([JSON.stringify(doc)], { type: 'application/json' }), name + '.fish')
  if (f.gif) download(gifBlob(doc), name + '.gif')
  if (f.png) {
    const png = await pngBlob(doc)
    if (png) download(png, name + '.png')
  }
}

/** File > Publish Preview: the published page, opened in a new tab. */
export async function publishPreview(doc: Doc) {
  const tab = window.open('', '_blank') // opened now, while the click still counts, so it isn't blocked as a popup
  const html = await publishedHtml(doc, doc.publish?.title || 'Untitled-1')
  if (!html || !tab) return tab?.close()
  tab.location.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
}

/** The page's box for the movie: Publish Settings' Dimensions (default: the whole window). */
function boxCss(doc: Doc) {
  const p = doc.publish ?? {}
  if (p.dimensions === 'match') return `width:${doc.width}px;height:${doc.height}px;margin:auto;position:absolute;inset:0`
  if (p.dimensions === 'pixels') return `width:${p.width || doc.width}px;height:${p.height || doc.height}px;margin:auto;position:absolute;inset:0`
  const w = p.dimensions === 'percent' ? p.width ?? 100 : 100, h = p.dimensions === 'percent' ? p.height ?? 100 : 100
  return `width:${w}%;height:${h}%;margin:auto;position:absolute;inset:0`
}

async function publishedHtml(doc: Doc, title: string) {
  // shortcut: the dev server serves the player unbundled, so Publish only works from a production build.
  if (import.meta.env.DEV) return void alert('Publish works from the production build only (pnpm build).')
  const res = await fetch(playerUrl).catch(() => null)
  if (!res?.ok) return void alert('Could not load the player to publish' + (res ? ' (' + res.status + ').' : '.'))
  const player = await res.text()
  // JSON in a script element: only "</" could end it early, so escape the slash.
  const movie = JSON.stringify(await compressed(doc)).replace(/<\//g, '<\\/')
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>html,body{margin:0;height:100%;background:${esc(doc.background)}}body>div{${boxCss(doc)}}canvas{display:block;width:100%;height:100%}</style>
</head><body><div><canvas></canvas></div>
<script type="application/json" id="movie">${movie}</script>
<script>${player.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>
`
  return html
}
