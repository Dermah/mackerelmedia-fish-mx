import { signal } from '@preact/signals'
import type { SymbolKind } from '../core/model'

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
