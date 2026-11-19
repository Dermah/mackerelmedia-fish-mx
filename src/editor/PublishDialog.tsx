// File > Publish Settings (Ctrl+Shift+F12, also the inspector's Fish Player 6 button) and the Export Movie
// format choice (an animated GIF, or a video recorded in real time with the movie's sounds).
import { signal } from '@preact/signals'
import { useState } from 'preact/hooks'
import type { PublishSettings } from '../core/model'
import { download, gifBlob, videoBlob, videoType } from './exporting'
import { commit, committed } from './state'
import { publish } from './TestMovie'

const settingsOpen = signal(false)
export const askPublishSettings = () => (settingsOpen.value = true)

export function PublishSettingsDialog() {
  if (!settingsOpen.value) return null
  return <Settings />
}

function Settings() {
  const d = committed.value, p: PublishSettings = d.publish ?? {}
  const [tab, setTab] = useState<'formats' | 'html' | 'fish'>('formats')
  const [s, setS] = useState<PublishSettings>({ ...p, formats: { html: true, ...p.formats } })
  const set = (patch: Partial<PublishSettings>) => setS({ ...s, ...patch })
  const fmt = (k: keyof NonNullable<PublishSettings['formats']>) => (
    <label><input type="checkbox" checked={!!s.formats?.[k]} onChange={(e) => set({ formats: { ...s.formats, [k]: e.currentTarget.checked } })} /> {{ html: 'HTML page (.html)', fish: 'Fish document (.fish)', gif: 'GIF image (.gif, animated)', png: 'PNG image (.png, first frame)' }[k]}</label>
  )
  const num = (v: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(+v) || lo))
  const close = () => (settingsOpen.value = false)
  const save = () => (commit({ ...committed.value, publish: s }), close())
  const dims = s.dimensions ?? 'percent'
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Publish Settings" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <div class="dialog publish-settings">
        <div class="titlebar">
          <span>Publish Settings</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="publish-tabs" role="tablist">
          {(['formats', 'html', 'fish'] as const).map((t) => (
            <button role="tab" aria-selected={tab === t} class={'publish-tab' + (tab === t ? ' active' : '')} onClick={() => setTab(t)}>{{ formats: 'Formats', html: 'HTML', fish: 'Fish' }[t]}</button>
          ))}
        </div>
        <div class="publish-body">
          {tab === 'formats' && (
            <div class="publish-col">
              {fmt('html')}{fmt('fish')}{fmt('gif')}{fmt('png')}
              <p class="hint">The HTML page holds the movie and its player in one file.</p>
            </div>
          )}
          {tab === 'html' && (
            <div class="publish-grid">
              <label>Title:</label>
              <input class="field" aria-label="Title" value={s.title ?? ''} placeholder="Untitled-1" onChange={(e) => set({ title: e.currentTarget.value || undefined })} />
              <label>Dimensions:</label>
              <span>
                <select class="field" aria-label="Dimensions" value={dims} onChange={(e) => set({ dimensions: e.currentTarget.value as PublishSettings['dimensions'], width: undefined, height: undefined })}>
                  <option value="match">Match Movie</option>
                  <option value="pixels">Pixels</option>
                  <option value="percent">Percent</option>
                </select>{' '}
                {dims !== 'match' && (
                  <>
                    <input class="field" aria-label="Width" size={4} value={s.width ?? (dims === 'percent' ? 100 : d.width)} onChange={(e) => set({ width: num(e.currentTarget.value, 1, dims === 'percent' ? 100 : 10000) })} /> x{' '}
                    <input class="field" aria-label="Height" size={4} value={s.height ?? (dims === 'percent' ? 100 : d.height)} onChange={(e) => set({ height: num(e.currentTarget.value, 1, dims === 'percent' ? 100 : 10000) })} />{dims === 'percent' ? ' %' : ' px'}
                  </>
                )}
              </span>
              <label>Playback:</label>
              <span>
                <label><input type="checkbox" checked={!!s.paused} onChange={(e) => set({ paused: e.currentTarget.checked || undefined })} /> Paused at start</label>{' '}
                <label><input type="checkbox" checked={s.loop !== false} onChange={(e) => set({ loop: e.currentTarget.checked ? undefined : false })} /> Loop</label>
              </span>
              <label>Scale:</label>
              <select class="field" aria-label="Scale" value={s.scale ?? 'showAll'} onChange={(e) => set({ scale: e.currentTarget.value as PublishSettings['scale'] })}>
                <option value="showAll">Default (Show all)</option>
                <option value="noBorder">No border</option>
                <option value="exactFit">Exact fit</option>
              </select>
            </div>
          )}
          {tab === 'fish' && (
            <div class="publish-grid">
              <label>Version:</label>
              <span>Fish Player 6</span>
              <label>JPEG Quality:</label>
              <span>
                <input type="range" min="0" max="100" aria-label="JPEG Quality" value={s.quality ?? 80} onInput={(e) => set({ quality: +e.currentTarget.value })} /> {s.quality ?? 80}
              </span>
              <span />
              <p class="hint">For bitmaps set to Photo compression that use the document default (see Bitmap Properties).</p>
            </div>
          )}
          <div class="dialog-buttons">
            <button class="btn" onClick={() => (save(), publish(committed.value))}>Publish</button>
            <button class="btn" onClick={save}>OK</button>
            <button class="btn" onClick={close}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  )
}

const exportOpen = signal(false)
export const askExportMovie = () => (exportOpen.value = true)
export function ExportMovieDialog() {
  const [kind, setKind] = useState<'gif' | 'video'>('gif')
  const [busy, setBusy] = useState<number | null>(null)
  if (!exportOpen.value) return null
  const video = videoType()
  const close = () => busy === null && ((exportOpen.value = false), setBusy(null))
  const go = async () => {
    const d = committed.value
    if (kind === 'gif') return download(gifBlob(d), 'Untitled-1.gif'), close()
    setBusy(0)
    const blob = await videoBlob(d, (f) => setBusy(f))
    setBusy(null)
    exportOpen.value = false
    if (blob) download(blob, 'Untitled-1.' + video!.ext)
    else alert('This browser cannot record video.')
  }
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Export Movie" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <div class="dialog">
        <div class="titlebar">
          <span>Export Movie</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="publish-body publish-col">
          <label><input type="radio" name="kind" checked={kind === 'gif'} onChange={() => setKind('gif')} /> Animated GIF (.gif)</label>
          <label><input type="radio" name="kind" checked={kind === 'video'} disabled={!video} onChange={() => setKind('video')} /> Video with sound (.{video?.ext ?? 'webm'}){video ? '' : ': not supported by this browser'}</label>
          <p class="hint">{kind === 'video' ? 'The movie plays through once in real time while it is recorded.' : 'Every frame in the Web 216 palette, looping.'} Actions are ignored, as in Flash's exports.</p>
          {busy !== null && <progress value={busy} max={1} aria-label="Recording" />}
          <div class="dialog-buttons">
            <button class="btn" disabled={busy !== null} onClick={go}>Export</button>
            <button class="btn" disabled={busy !== null} onClick={close}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  )
}
