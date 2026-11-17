import { signal } from '@preact/signals'
import type { SymbolKind } from '../core/model'
import { commit, committed, loc, showFrame } from './state'
import { updateLayer } from '../core/timeline'
import { timelineOf } from '../core/model'

type Reg = { x: number; y: number }
type Ask = { title: string; name: string; reg?: boolean; done: (name: string, kind: SymbolKind, reg: Reg) => void }
const asking = signal<Ask | null>(null)

/** Shows the Convert to Symbol / Create New Symbol dialog; `done` runs only if the user confirms. */
export const askSymbol = (title: string, name: string, done: Ask['done'], reg = false) => (asking.value = { title, name, done, reg })

const kinds: [SymbolKind, string][] = [['movieclip', 'Movie Clip'], ['button', 'Button'], ['graphic', 'Graphic']]

/** Rendered once at the app root. */
export function SymbolDialog() {
  const a = asking.value
  if (!a) return null
  const close = () => (asking.value = null)
  const submit = (e: Event) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget as HTMLFormElement)
    const name = String(data.get('name')).trim()
    if (!name) return
    const [x, y] = String(data.get('reg') ?? '0.5,0.5').split(',').map(Number)
    close()
    a.done(name, data.get('kind') as SymbolKind, { x, y })
  }
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label={a.title} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <form class="dialog" onSubmit={submit}>
        <div class="titlebar">
          <span>{a.title}</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="dialog-body">
          <label for="sym-name">Name:</label>
          <input id="sym-name" class="field" name="name" value={a.name} ref={(el) => el?.select()} />
          <span>Behavior:</span>
          <div class="dialog-radios">
            {kinds.map(([kind, label]) => (
              <label>
                {/* Buttons arrive with interactivity; the option is shown, as in the original, but disabled. */}
                <input type="radio" name="kind" value={kind} checked={kind === 'movieclip'} disabled={kind === 'button'} /> {label}
              </label>
            ))}
          </div>
          {a.reg && (
            <>
              <span>Registration:</span>
              {/* Flash MX's 9-point grid: where the symbol's registration point goes on the selection */}
              <div class="reg-grid" role="radiogroup" aria-label="Registration">
                {[0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => (
                  <input type="radio" name="reg" value={`${x},${y}`} aria-label={`Registration ${x},${y}`} checked={x === 0.5 && y === 0.5} />
                )))}
              </div>
            </>
          )}
          <div class="dialog-buttons">
            <button class="btn" type="submit">OK</button>
            <button class="btn" type="button" onClick={close}>Cancel</button>
          </div>
        </div>
      </form>
    </div>
  )
}

const docOpen = signal(false)
/** Modify > Document (Ctrl+J): stage size, background colour and frame rate. */
export const askDocument = () => (docOpen.value = true)

export function DocumentDialog() {
  if (!docOpen.value) return null
  const d = committed.value
  const close = () => (docOpen.value = false)
  const submit = (e: Event) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget as HTMLFormElement)
    // Flash MX's limits: 18 to 2880 pixels, 0.01 to 120 fps; out-of-range values are clamped
    const px = (k: string, was: number) => Math.round(Math.min(2880, Math.max(18, +data.get(k)! || was)))
    const fps = Math.min(120, Math.max(0.01, +data.get('fps')! || d.fps))
    close()
    commit({ ...d, width: px('width', d.width), height: px('height', d.height), background: String(data.get('background')), fps })
    showFrame()
  }
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Document Properties" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <form class="dialog" onSubmit={submit}>
        <div class="titlebar">
          <span>Document Properties</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="dialog-body">
          <span>Dimensions:</span>
          <span>
            <input class="field" name="width" aria-label="Width" type="number" min="18" max="2880" size={5} value={d.width} /> (width) x{' '}
            <input class="field" name="height" aria-label="Height" type="number" min="18" max="2880" size={5} value={d.height} /> (height) pixels
          </span>
          <label for="doc-bg">Background Color:</label>
          <input id="doc-bg" name="background" type="color" value={d.background} />
          <label for="doc-fps">Frame Rate:</label>
          <span><input id="doc-fps" class="field" name="fps" type="number" min="0.01" max="120" step="any" size={5} value={d.fps} /> fps</span>
          <div class="dialog-buttons">
            <button class="btn" type="submit">OK</button>
            <button class="btn" type="button" onClick={close}>Cancel</button>
          </div>
        </div>
      </form>
    </div>
  )
}

const layerOpen = signal<number | null>(null)
/** Modify > Layer (or double-click a layer's icon): name, show, lock, outline colour. */
export const askLayer = (index = loc.value.layer) => (layerOpen.value = index)

export function LayerDialog() {
  const i = layerOpen.value
  const l = i === null ? null : timelineOf(committed.value, loc.value)?.layers[i]
  if (i === null || !l) return null
  const close = () => (layerOpen.value = null)
  const submit = (e: Event) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget as HTMLFormElement)
    const name = String(data.get('name')).trim() || l.name
    close()
    commit(updateLayer(committed.value, loc.value, i, (x) => ({
      ...x, name, visible: data.has('visible'), locked: data.has('locked'), outline: data.has('outline'), color: String(data.get('color')),
    })))
  }
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Layer Properties" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <form class="dialog" onSubmit={submit}>
        <div class="titlebar">
          <span>Layer Properties</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="dialog-body">
          <label for="layer-name">Name:</label>
          <span>
            <input id="layer-name" class="field" name="name" value={l.name} ref={(el) => el?.select()} />{' '}
            <label><input type="checkbox" name="visible" checked={l.visible} /> Show</label>{' '}
            <label><input type="checkbox" name="locked" checked={l.locked} /> Lock</label>
          </span>
          <label for="layer-color">Outline Color:</label>
          <span>
            <input id="layer-color" name="color" type="color" value={l.color ?? '#4f80ff'} />{' '}
            <label><input type="checkbox" name="outline" checked={l.outline} /> View layer as outlines</label>
          </span>
          <div class="dialog-buttons">
            <button class="btn" type="submit">OK</button>
            <button class="btn" type="button" onClick={close}>Cancel</button>
          </div>
        </div>
      </form>
    </div>
  )
}
