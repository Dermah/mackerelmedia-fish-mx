import { signal } from '@preact/signals'
import type { SymbolKind } from '../core/model'
import { commit, committed, showFrame } from './state'

type Ask = { title: string; name: string; done: (name: string, kind: SymbolKind) => void }
const asking = signal<Ask | null>(null)

/** Shows the Convert to Symbol / Create New Symbol dialog; `done` runs only if the user confirms. */
export const askSymbol = (title: string, name: string, done: Ask['done']) => (asking.value = { title, name, done })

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
    close()
    a.done(name, data.get('kind') as SymbolKind)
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
