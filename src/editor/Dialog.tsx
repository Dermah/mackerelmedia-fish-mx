import { signal } from '@preact/signals'
import type { SymbolKind } from '../core/model'
import { commit, committed, loc, showFrame } from './state'
import { isFolder, setLayerKind, updateLayer } from '../core/timeline'
import { hasArt } from '../core/items'
import { logo } from './logo'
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
                <input type="radio" name="kind" value={kind} checked={kind === 'movieclip'} /> {label}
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

const scaleRotate = signal<((scale: number, degrees: number) => void) | null>(null)
/** Modify > Transform > Scale and Rotate (Ctrl+Alt+S): exact scale and rotation for the selection. */
export const askScaleRotate = (done: (scale: number, degrees: number) => void) => (scaleRotate.value = done)

export function ScaleRotateDialog() {
  const done = scaleRotate.value
  if (!done) return null
  const close = () => (scaleRotate.value = null)
  const submit = (e: Event) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget as HTMLFormElement)
    const scale = +data.get('scale')!, deg = +data.get('rotate')!
    close()
    if (scale > 0 && Number.isFinite(deg)) done(scale / 100, deg)
  }
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Scale and Rotate" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <form class="dialog" onSubmit={submit}>
        <div class="titlebar">
          <span>Scale and Rotate</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="dialog-body">
          <label for="sr-scale">Scale:</label>
          <span><input id="sr-scale" class="field" name="scale" type="number" min="1" step="any" size={5} value={100} ref={(el) => el?.select()} /> %</span>
          <label for="sr-rotate">Rotate:</label>
          <span><input id="sr-rotate" class="field" name="rotate" type="number" step="any" size={5} value={0} /> degrees</span>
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
    const kind = String(data.get('kind') ?? l.kind)
    let d = updateLayer(committed.value, loc.value, i, (x) => ({
      ...x, name, visible: data.has('visible'), locked: data.has('locked'), outline: data.has('outline'), color: String(data.get('color')),
    }))
    if (kind === 'folder' && l.kind !== 'folder') d = updateLayer(d, loc.value, i, (x) => ({ ...x, kind: 'folder', keyframes: [], open: true }))
    else if (kind !== l.kind && kind !== 'folder') d = setLayerKind(d, loc.value, i, kind as 'normal' | 'guide' | 'mask')
    commit(d)
  }
  // only an empty normal layer can become a folder (a folder has no frames of its own); a folder stays one
  const canFolder = l.kind === 'normal' && !l.keyframes.some((k) => hasArt(k.items) || k.script || k.sound)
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
          <span>Type:</span>
          <span class="layer-kinds">
            {(['normal', 'guide', 'mask', 'folder'] as const).map((k) => (
              <label><input type="radio" name="kind" value={k} checked={l.kind === k} disabled={isFolder(l) ? k !== 'folder' : k === 'folder' && !canFolder} /> {k[0].toUpperCase() + k.slice(1)}</label>
            ))}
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

const aboutOpen = signal(false)
export const showAbout = () => (aboutOpen.value = true)

// Credits roll, in the manner of the era's about boxes.
const credits: [string, string[]][] = [
  ['Concept, Direction & Testing', ['Sputnik']],
  ['Engineering', ['Claude Fable 5.2', 'Claude Opus 5.5']],
  ['Godfathers of Flash', ['Jonathan Gay', 'Robert Tatsumi']],
  ['Merge Drawing & Other Dark Arts', ['paper.js by Jürg Lehni & Jonathan Puckey']],
  ['Built With', ['Preact', 'Preact Signals', 'TypeScript', 'Vite', 'Vitest']],
]

/** Help > About: the splash-style about box. Click, or press Escape, to close. */
export function AboutDialog() {
  if (!aboutOpen.value) return null
  const close = () => (aboutOpen.value = false)
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="About Mackerelmedia Fish MX" tabIndex={-1} ref={(el) => el?.focus()}
      onPointerDown={(e) => (e.stopPropagation(), close())} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <div class="about">
        <div class="about-banner">
          <svg class="about-logo" viewBox="0 0 32 32" aria-hidden="true" dangerouslySetInnerHTML={{ __html: logo }} />
          <div>
            <div class="about-maker">mackerelmedia<sup>®</sup></div>
            <div class="about-name">Fish<b>MX</b></div>
            <div class="about-tag">What the Ocean can be</div>
          </div>
        </div>
        <div class="about-body">
          <div class="about-credits" aria-label="Credits">
            <div class="about-roll">
              {credits.map(([role, names]) => (
                <p><i>{role}</i>{names.map((n) => <><br />{n}</>)}</p>
              ))}
            </div>
          </div>
          <div class="about-info">
            <div>Version 0.9 (Build 2026)</div>
            <div class="about-licence">
              This copy of Fish MX is licensed to:
              <b>You</b>
              <span>The World Wide Web</span>
            </div>
            <div class="about-serial">Serial: FMX060-0000-0042-FISH</div>
          </div>
        </div>
        <div class="about-legal">
          Copyright © 2026 Mackerelmedia. All rights reserved.
        </div>
      </div>
    </div>
  )
}

type TraceDone = (threshold: number, minArea: number, smooth: number) => void
const tracing = signal<TraceDone | null>(null)
/** Modify > Trace Bitmap: Flash MX's options (Corner Threshold left out). */
export const askTrace = (done: TraceDone) => (tracing.value = done)
const curveFits: [string, number][] = [['Pixels', 0.4], ['Very Tight', 0.7], ['Tight', 1], ['Normal', 1.5], ['Smooth', 2.5], ['Very Smooth', 4]]

export function TraceDialog() {
  const done = tracing.value
  if (!done) return null
  const close = () => (tracing.value = null)
  const submit = (e: Event) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget as HTMLFormElement)
    const threshold = +data.get('threshold')!, area = +data.get('area')!
    close()
    if (threshold >= 1 && threshold <= 500 && area >= 1 && area <= 1000) done(threshold, Math.round(area), +data.get('fit')!)
    else alert('Color Threshold must be 1 to 500 and Minimum Area 1 to 1000.')
  }
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Trace Bitmap" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <form class="dialog" onSubmit={submit}>
        <div class="titlebar">
          <span>Trace Bitmap</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="dialog-body">
          <label for="tb-threshold">Color Threshold:</label>
          <input id="tb-threshold" class="field" name="threshold" type="number" min="1" max="500" size={5} value={100} ref={(el) => el?.select()} />
          <label for="tb-area">Minimum Area:</label>
          <span><input id="tb-area" class="field" name="area" type="number" min="1" max="1000" size={5} value={8} /> pixels</span>
          <label for="tb-fit">Curve Fit:</label>
          <select id="tb-fit" class="field" name="fit">{curveFits.map(([n, v]) => <option value={v} selected={n === 'Normal'}>{n}</option>)}</select>
          <div class="dialog-buttons">
            <button class="btn" type="submit">OK</button>
            <button class="btn" type="button" onClick={close}>Cancel</button>
          </div>
        </div>
      </form>
    </div>
  )
}

const helpOpen = signal(false)
/** Help > Using Fish (F1): a short guide. */
export const showHelp = () => (helpOpen.value = true)
const help: [string, string[]][] = [
  ['Drawing', [
    'Pick a tool on the left (or press its letter: V Arrow, R Rectangle, O Oval, N Line, P Pen, Y Pencil, B Brush, K Paint Bucket, E Eraser).',
    'Shapes you draw on one layer merge: a line cuts a fill, and the same colour joins up. Group (Ctrl+G) or make a symbol (F8) to keep things apart.',
    'Drag a line with the Arrow to bend it; drag a corner to move it. Free Transform (Q) scales, skews and rotates.',
  ]],
  ['Colour', ['Click the stroke or fill box for swatches. The Color Mixer makes gradients and sets Alpha; Fill Transform (F) moves and stretches a gradient.']],
  ['Symbols and the Library', [
    'Select something and press F8: a Movie Clip plays on its own, a Graphic plays in step with the timeline, a Button reacts to the mouse (frames Up, Over, Down, Hit).',
    'Drag symbols, bitmaps and sounds out of the Library. Double-click an instance to edit it in place.',
  ]],
  ['Timeline', [
    'F6 adds a keyframe, F7 a blank one, F5 adds frames. Drag frames to move them; Alt-drag copies.',
    'Click a keyframe, then choose a Tween in the Property inspector: Motion for groups and symbols, Shape for raw drawing.',
    'Layers can be guides, motion guides (Orient to Path follows the line), masks, or folders.',
  ]],
  ['Actions and sound', [
    'F9 opens the Actions panel: put stop(); on a frame, or on (release) { gotoAndPlay(2); } on a button.',
    'File > Import brings in images and sounds. Pick a keyframe and choose its Sound in the Property inspector.',
  ]],
  ['Playing and sharing', [
    'Enter plays in the editor; Ctrl+Enter is Test Movie, which also runs actions and sounds.',
    'File > Save keeps a .fish file. Publish (Shift+F12) makes one HTML file that plays anywhere; Export Movie makes a GIF.',
  ]],
  ['On a phone', ['Panels are tabs along the bottom. Pinch to zoom, two fingers to pan. The Shift and Alt buttons in the Tools strip stand in for the keys.']],
]

export function HelpDialog() {
  if (!helpOpen.value) return null
  const close = () => (helpOpen.value = false)
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label="Using Fish" onPointerDown={(e) => (e.stopPropagation(), e.target === e.currentTarget && close())} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <div class="dialog help">
        <div class="titlebar">
          <span>Using Fish</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="help-body" tabIndex={-1} ref={(el) => el?.focus()}>
          {help.map(([title, lines]) => (
            <section>
              <h3>{title}</h3>
              {lines.map((l) => <p>{l}</p>)}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
