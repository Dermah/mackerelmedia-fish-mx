import { batch, computed, effect, signal } from '@preact/signals'
import { emptyDoc, getPaths, keyframeAt, parseDoc, setPaths, type Doc, type Loc, type Path, type Point, type Rect } from '../core/model'
import { sceneLength } from '../core/timeline'

export const tool = signal('arrow')
// On-screen modifier keys for touch devices; tools read these alongside real key state.
export const mods = signal({ shift: false, alt: false, ctrl: false })

const phoneQuery = matchMedia('(max-width: 700px)')
export const isPhone = signal(phoneQuery.matches)
phoneQuery.addEventListener('change', (e) => (isPhone.value = e.matches))
export const coarse = matchMedia('(pointer: coarse)').matches

// Document and undo. `doc` may hold an uncommitted preview while a drag is in progress;
// history only ever holds committed documents.
// shortcut: autosave is one localStorage entry (about 5 MB); move to IndexedDB when bitmaps arrive.
const AUTOSAVE = 'fishmx.autosave'
function restore(): Doc {
  try {
    const saved = localStorage.getItem(AUTOSAVE)
    if (saved) return parseDoc(saved)
  } catch {
    // unreadable or blocked storage: start fresh rather than fail to load
  }
  return emptyDoc()
}
const history = signal<Doc[]>([restore()])
const at = signal(0)
export const committed = computed(() => history.value[at.value])
export const doc = signal<Doc>(history.value[0])

export function commit(next: Doc) {
  if (next !== committed.value) {
    history.value = [...history.value.slice(0, at.value + 1), next]
    at.value++
  }
  doc.value = next
}
effect(() => {
  try {
    localStorage.setItem(AUTOSAVE, JSON.stringify(committed.value))
  } catch {
    // storage full or blocked: the document still lives in memory and can be saved to a file
  }
})
/** Replace the whole document (New, Open). Clears undo history. */
export function loadDoc(d: Doc) {
  stop()
  batch(() => {
    history.value = [d]
    at.value = 0
    doc.value = d
    loc.value = { scene: 0, layer: 0, frame: 0 }
    selection.value = new Set()
  })
  showFrame()
}
export const revert = () => (doc.value = committed.value)
function step(d: number) {
  const i = at.value + d
  if (i < 0 || i >= history.value.length) return
  stop()
  batch(() => {
    at.value = i
    doc.value = history.value[i]
    selection.value = new Set()
    setLoc({}) // the layer under the playhead may no longer exist
  })
}
export const undo = () => step(-1)
export const redo = () => step(1)

// Where edits land: the current layer and the frame under the playhead.
export const loc = signal<Loc>({ scene: 0, layer: 0, frame: 0 })
export const layers = computed(() => doc.value.scenes[loc.value.scene].timeline.layers)
export const totalFrames = computed(() => sceneLength(doc.value, loc.value.scene))
/** Move the playhead or change layer. Drops the selection, which belongs to one keyframe. */
export function setLoc(patch: Partial<Loc>) {
  const next = { ...loc.value, ...patch }
  next.layer = Math.min(Math.max(0, next.layer), doc.value.scenes[next.scene].timeline.layers.length - 1)
  next.frame = Math.max(0, next.frame)
  if (next.layer === loc.value.layer && next.frame === loc.value.frame) return
  batch(() => {
    selection.value = new Set()
    loc.value = next
  })
}
/** Whether the current layer can be drawn on at the current frame. */
export const canEdit = computed(() => {
  const l = layers.value[loc.value.layer]
  return l.visible && !l.locked && !!keyframeAt(l, loc.value.frame)
})

// Playback in the editor (Control > Play). Stops at the last frame unless Loop Playback is on.
export const playing = signal(false)
export const loopPlayback = signal(false)
export const onion = signal<'off' | 'skin' | 'outline'>('off')
let timer = 0
export function stop() {
  clearInterval(timer)
  playing.value = false
}
export function play() {
  if (playing.value || totalFrames.value < 2) return
  if (loc.value.frame >= totalFrames.value - 1) setLoc({ frame: 0 })
  playing.value = true
  timer = setInterval(() => {
    const next = loc.value.frame + 1
    if (next < totalFrames.value) setLoc({ frame: next })
    else if (loopPlayback.value) setLoc({ frame: 0 })
    else stop()
  }, 1000 / doc.value.fps)
}

export const paths = computed(() => getPaths(doc.value, loc.value))
/** Paths as last committed: the base that drag previews are rebuilt from. */
export const basePaths = computed(() => getPaths(committed.value, loc.value))
/** Replace the current keyframe's paths, as a preview (default) or a committed edit. */
export function editPaths(next: Path[], final = false) {
  const d = setPaths(committed.value, loc.value, next)
  final ? commit(d) : (doc.value = d)
}

export const selection = signal<Set<string>>(new Set()) // path ids
export const marquee = signal<Rect | null>(null)
/** While the Arrow tool drags the selection: how far, in document units. Applied to the document on drop. */
export const dragOffset = signal<Point | null>(null)

// View: stage point p appears on screen at p * zoom + (x, y).
export const view = signal({ zoom: 1, x: 0, y: 0 })

/** Zoom by `factor`, keeping the screen point `at` fixed. */
export function zoomAt(factor: number, at: Point) {
  const v = view.value
  const zoom = Math.min(20, Math.max(0.08, v.zoom * factor))
  const k = zoom / v.zoom
  view.value = { zoom, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k }
}

export const stageSize = { w: 0, h: 0 }
/** Centre the stage at `zoom`, or by default at 100% shrunk to fit the work area. */
let fit: { view: object; zoom?: number } | null = null
export function showFrame(zoom?: number) {
  const d = doc.value
  const z = zoom ?? Math.min(1, (stageSize.w - 24) / d.width, (stageSize.h - 24) / d.height)
  view.value = { zoom: z, x: (stageSize.w - d.width * z) / 2, y: (stageSize.h - d.height * z) / 2 }
  fit = { view: view.value, zoom }
}
/** After a resize: re-centre, unless the user has panned or zoomed since the last showFrame. */
export const refit = () => (!fit || fit.view === view.value) && showFrame(fit?.zoom)

// Current colours (null = no colour). Changing one also recolours the selection, as in Flash.
export const strokeColor = signal<string | null>('#000000')
export const fillColor = signal<string | null>('#0066cc')
export const strokeWidth = signal(1)
export const activeColor = signal<'stroke' | 'fill'>('fill') // which one the swatch panels edit

const editSelected = (fn: (p: Path) => Path) => {
  const sel = selection.value
  if (basePaths.value.some((p) => sel.has(p.id))) editPaths(basePaths.value.map((p) => (sel.has(p.id) ? fn(p) : p)), true)
}
export function setColor(which: 'stroke' | 'fill', c: string | null) {
  activeColor.value = which
  ;(which === 'stroke' ? strokeColor : fillColor).value = c
  if (!c) return
  editSelected((p) => (which === 'fill' ? (p.fill ? { ...p, fill: c } : p) : p.stroke ? { ...p, stroke: { ...p.stroke, color: c } } : p))
}
export function setStrokeWidth(w: number) {
  if (!(w > 0)) return
  strokeWidth.value = Math.min(10, w)
  editSelected((p) => (p.stroke ? { ...p, stroke: { ...p.stroke, width: strokeWidth.value } } : p))
}
