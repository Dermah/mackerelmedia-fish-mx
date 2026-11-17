import { computed, signal } from '@preact/signals'
import { emptyDoc, getPaths, setPaths, type Doc, type Loc, type Path, type Point, type Rect } from '../core/model'

export const tool = signal('arrow')
// On-screen modifier keys for touch devices; tools read these alongside real key state.
export const mods = signal({ shift: false, alt: false, ctrl: false })

const phoneQuery = matchMedia('(max-width: 700px)')
export const isPhone = signal(phoneQuery.matches)
phoneQuery.addEventListener('change', (e) => (isPhone.value = e.matches))
export const coarse = matchMedia('(pointer: coarse)').matches

// Document and undo. `doc` may hold an uncommitted preview while a drag is in progress;
// history only ever holds committed documents.
const history = signal<Doc[]>([emptyDoc()])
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
export const revert = () => (doc.value = committed.value)
function step(d: number) {
  const i = at.value + d
  if (i < 0 || i >= history.value.length) return
  at.value = i
  doc.value = history.value[i]
  selection.value = new Set()
}
export const undo = () => step(-1)
export const redo = () => step(1)

// Where edits land. Fixed until the timeline goes live in M2.
export const loc = signal<Loc>({ scene: 0, layer: 0, frame: 0 })
export const paths = computed(() => getPaths(doc.value, loc.value))
/** Replace the current keyframe's paths, as a preview (default) or a committed edit. */
export function editPaths(next: Path[], final = false) {
  const d = setPaths(committed.value, loc.value, next)
  final ? commit(d) : (doc.value = d)
}

export const selection = signal<Set<string>>(new Set()) // path ids
export const marquee = signal<Rect | null>(null)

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

export const strokeColor = signal<string | null>('#000000')
export const fillColor = signal<string | null>('#0066cc')
export const strokeWidth = signal(1)
