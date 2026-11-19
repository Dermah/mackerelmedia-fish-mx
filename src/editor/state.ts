import { batch, computed, effect, signal } from '@preact/signals'
import { fillFor, isBitmapFill, isGradient, type Fill } from '../core/fill'
import { identity, multiply, scaleOf, transformRect, translation, type Matrix } from '../core/matrix'
import { itemBounds } from '../core/items'
import { union } from '../core/geom'
import { mergeAdd } from '../core/merge'
import {
  emptyDoc, getItems, getPaths, parseDoc, setItems, setPaths, timelineOf,
  type Doc, type Group, type Instance, type Item, type Loc, type Path, type Point, type Rect,
  type Text,
} from '../core/model'
import { type FrameRange, timelineLength, transformFrames } from '../core/timeline'

export const tool = signal('arrow')
// On-screen modifier keys for touch devices; tools read these alongside real key state.
export const mods = signal({ shift: false, alt: false, ctrl: false })

const phoneQuery = matchMedia('(max-width: 700px)')
export const isPhone = signal(phoneQuery.matches)
phoneQuery.addEventListener('change', (e) => (isPhone.value = e.matches))
export const coarse = matchMedia('(pointer: coarse)').matches

// Document and undo. `doc` may hold an uncommitted preview while a drag is in progress;
// history only ever holds committed documents.
// Autosave goes to IndexedDB (no practical size limit) and, while it fits, to localStorage as well.
// Each copy carries the time it was written; on start the newer one wins.
const AUTOSAVE = 'fishmx.autosave', AUTOSAVE_AT = 'fishmx.autosaveAt'
function restore(): Doc {
  try {
    const saved = localStorage.getItem(AUTOSAVE)
    if (saved) return parseDoc(saved)
  } catch {
    // unreadable or blocked storage: start fresh rather than fail to load
  }
  return emptyDoc()
}
type Saved = { at: number; text: string }
const idb = new Promise<IDBDatabase | null>((done) => {
  try {
    const req = indexedDB.open('fishmx', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('autosave')
    req.onsuccess = () => done(req.result)
    req.onerror = () => done(null)
  } catch {
    done(null) // no IndexedDB (private mode in some browsers): localStorage only
  }
})
const idbStore = (db: IDBDatabase, mode: IDBTransactionMode) => db.transaction('autosave', mode).objectStore('autosave')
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
// nothing is written until IndexedDB's copy has been read and compared, so neither copy is overwritten unseen
let idbRead = false
function autosave(d: Doc) {
  if (!idbRead) return
  const text = JSON.stringify(d), now = Date.now()
  try {
    localStorage.setItem(AUTOSAVE, text)
    localStorage.setItem(AUTOSAVE_AT, String(now))
  } catch {
    // too big or blocked: IndexedDB has it (or, failing that, the document lives in memory and can be saved to a file)
  }
  idb.then((db) => db && idbStore(db, 'readwrite').put({ at: now, text } satisfies Saved, 'doc'))
}
effect(() => autosave(committed.value))
idb.then(async (db) => {
  const saved = db && (await new Promise<Saved | null>((done) => {
    const req = idbStore(db, 'readonly').get('doc')
    req.onsuccess = () => done(req.result ?? null)
    req.onerror = () => done(null)
  }))
  let lsAt = 0
  try {
    lsAt = +(localStorage.getItem(AUTOSAVE_AT) ?? 0)
  } catch {
    // blocked: treat as older
  }
  // only if nothing has been done yet in this session
  if (saved && saved.at > lsAt && history.value.length === 1)
    try {
      loadDoc(parseDoc(saved.text))
    } catch {
      // a damaged copy: keep what localStorage gave
    }
  idbRead = true
  autosave(committed.value)
})
/** Replace the whole document (New, Open). Clears undo history. */
export function loadDoc(d: Doc) {
  stop()
  batch(() => {
    history.value = [d]
    at.value = 0
    doc.value = d
    parents.value = []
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
    // The symbol or group being edited, or the layer under the playhead, may no longer exist.
    while (parents.value.length && !getItems(doc.value, loc.value) && !(timelineOf(doc.value, loc.value) && !loc.value.groups?.length)) exitEdit()
    // the group or instance being edited in place may have moved: redraw its contents where it now is
    const chain = [...parents.value, loc.value]
    for (let i = 1; i < chain.length; i++) {
      const c = chain[i], item = c.via && !c.isolated ? getItems(doc.value, chain[i - 1])?.find((x) => x.id === c.via) : null
      if (item && item.type !== 'shape') chain[i] = { ...c, matrix: multiply(chain[i - 1].matrix ?? identity, item.matrix) }
    }
    parents.value = chain.slice(0, -1)
    loc.value = chain[chain.length - 1]
    // undoing Insert Scene can remove the scene being shown
    if (loc.value.scene >= doc.value.scenes.length) goScene(doc.value.scenes.length - 1)
    setLoc({})
  })
}
export const undo = () => step(-1)
export const redo = () => step(1)

// Where edits land: the current layer and the frame under the playhead, in the scene's
// timeline or, while editing in place, a symbol's timeline or a group. `parents` is the trail
// back out to the scene.
export const loc = signal<Loc>({ scene: 0, layer: 0, frame: 0 })
export const parents = signal<Loc[]>([])
export const layers = computed(() => timelineOf(doc.value, loc.value)?.layers ?? [])
export const totalFrames = computed(() => timelineLength(timelineOf(doc.value, loc.value)))
/** Maps the container being edited onto the stage. */
export const ctxMatrix = computed(() => loc.value.matrix ?? identity)
/** Screen pixels per unit of the container being edited. */
export const pxScale = () => view.value.zoom * scaleOf(ctxMatrix.value)

/** Move the playhead or change layer. Drops the selection, which belongs to one keyframe. */
export function setLoc(patch: { layer?: number; frame?: number }) {
  const want = { ...loc.value, ...patch }
  const moved = want.layer !== loc.value.layer || want.frame !== loc.value.frame
  batch(() => {
    // A group lives on one keyframe, so leaving that frame leaves the group.
    while (moved && loc.value.groups?.length) exitEdit()
    const next = { ...loc.value, ...patch }
    next.layer = Math.min(Math.max(0, next.layer), Math.max(0, layers.value.length - 1))
    next.frame = Math.max(0, next.frame)
    if (next.layer === loc.value.layer && next.frame === loc.value.frame) return
    selection.value = new Set()
    frameSel.value = null
    loc.value = next
  })
}
/** Double-click a group or instance: edit its contents in place. */
export function enterEdit(item: Group | Instance) {
  stop()
  const matrix = multiply(ctxMatrix.value, item.matrix)
  batch(() => {
    parents.value = [...parents.value, loc.value]
    loc.value =
      item.type === 'group'
        ? { ...loc.value, groups: [...(loc.value.groups ?? []), item.id], matrix, via: item.id }
        : { scene: loc.value.scene, symbol: item.symbolId, layer: 0, frame: 0, matrix, via: item.id }
    selection.value = new Set()
  })
}
/** Edit a symbol on its own (from the Library), with its registration point mid-stage. */
export function editSymbol(id: string) {
  stop()
  batch(() => {
    exitEdit(parents.value.length)
    parents.value = [loc.value]
    loc.value = { scene: loc.value.scene, symbol: id, layer: 0, frame: 0, isolated: true, matrix: translation(doc.value.width / 2, doc.value.height / 2) }
    selection.value = new Set()
  })
}
/** Step back out of `levels` groups or symbols. */
export function exitEdit(levels = 1) {
  const trail = parents.value
  const keep = Math.max(0, trail.length - levels)
  if (keep === trail.length) return
  stop()
  batch(() => {
    loc.value = trail[keep]
    parents.value = trail.slice(0, keep)
    selection.value = new Set()
  })
}
/** Whether the current layer can be drawn on at the current frame. */
export const canEdit = computed(() => {
  const l = layers.value[loc.value.layer]
  return !!l && l.visible && !l.locked && !!getItems(doc.value, loc.value)
})

// Playback in the editor (Control > Play). Stops at the last frame unless Loop Playback is on.
export const playing = signal(false)
export const loopPlayback = signal(false)
/** Control > Play All Scenes: playback runs on into the next scene. */
export const playAllScenes = signal(false)
/** Shows scene `i` from its first frame, leaving any symbol or group being edited. */
export function goScene(i: number) {
  if (i < 0 || i >= doc.value.scenes.length) return
  batch(() => {
    exitEdit(parents.value.length)
    loc.value = { scene: i, layer: 0, frame: 0 }
    selection.value = new Set()
    frameSel.value = null
  })
}
export const onion = signal<'off' | 'skin' | 'outline'>('off')
/** How many frames either side onion skin shows (Modify Onion Markers); Infinity for all. */
export const onionRange = signal(2)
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
    const allScenes = playAllScenes.value && !parents.value.length, scene = loc.value.scene
    if (next < totalFrames.value) setLoc({ frame: next })
    else if (allScenes && scene < doc.value.scenes.length - 1) goScene(scene + 1)
    else if (loopPlayback.value) allScenes ? goScene(0) : setLoc({ frame: 0 })
    else stop()
  }, 1000 / doc.value.fps)
}

export const items = computed(() => getItems(doc.value, loc.value) ?? [])
/** Items as last committed: the base that drag previews are rebuilt from. */
export const baseItems = computed(() => getItems(committed.value, loc.value) ?? [])
/** Replace the current container's items, as a preview (default) or a committed edit. */
export function editItems(next: Item[], final = false) {
  const d = setItems(committed.value, loc.value, next)
  final ? commit(d) : (doc.value = d)
}
// The raw-drawing paths within those items.
export const paths = computed(() => getPaths(doc.value, loc.value))
export const basePaths = computed(() => getPaths(committed.value, loc.value))
export function editPaths(next: Path[], final = false) {
  const d = setPaths(committed.value, loc.value, next)
  final ? commit(d) : (doc.value = d)
}

/** The timeline cell was clicked last, so the Property inspector shows the frame, as in Flash. */
export const frameFocus = signal(false)
/** A block of selected frames; null means just the current frame (loc). */
export const frameSel = signal<FrameRange | null>(null)
export const selection = signal<Set<string>>(new Set()) // ids of paths and of whole items (groups, instances)
export const marquee = signal<Rect | null>(null)
/** The Lasso tool's trail while dragging, in container coordinates. */
export const lasso = signal<Point[] | null>(null)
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
export const fillColor = signal<Fill | null>('#0066cc')
export const strokeWidth = signal(1)
/** Brush and Eraser sizes in screen pixels, as Flash's size menus were (they don't change with zoom). */
export const brushSize = signal(8)
/** Text tool settings, used for new text and shown in the Property inspector. */
export const textStyle = signal<Pick<Text, 'font' | 'size' | 'color' | 'bold' | 'italic' | 'align' | 'tracking'>>({ font: 'Times New Roman', size: 12, color: '#000000', bold: false, italic: false })
/** Text being typed on the stage: a new block at `pt`, or the existing item `id`. */
export const textEdit = signal<{ id: string | null; pt: Point; text: string; width?: number } | null>(null)
export const eraserSize = signal(10)
export const activeColor = signal<'stroke' | 'fill'>('fill') // which one the swatch panels edit

const editSelected = (fn: (p: Path) => Path) => {
  const sel = selection.value
  if (basePaths.value.some((p) => sel.has(p.id))) editPaths(basePaths.value.map((p) => (sel.has(p.id) ? fn(p) : p)), true)
}
export function setColor(which: 'stroke' | 'fill', c: Fill | null) {
  activeColor.value = which
  if (which === 'stroke' && typeof c === 'object' && c) return // lines are solid colours
  ;(which === 'stroke' ? strokeColor : fillColor).value = c as string
  if (!c) return
  editSelected((p) => (which === 'fill' ? (p.fill ? { ...p, fill: isGradient(c) && isGradient(p.fill) ? { ...c, matrix: p.fill.matrix } : isBitmapFill(c) && isBitmapFill(p.fill) ? { ...c, matrix: p.fill.matrix } : fillFor(c, p.cmds) } : p) : p.stroke ? { ...p, stroke: { ...p.stroke, color: c as string } } : p))
}
export function setStrokeWidth(w: number) {
  if (!(w > 0)) return
  strokeWidth.value = Math.min(10, w)
  editSelected((p) => (p.stroke ? { ...p, stroke: { ...p.stroke, width: strokeWidth.value } } : p))
}

// View and Window menu state.
export const viewOutlines = signal(false)
export const hideEdges = signal(false)
export const hidePanels = signal(false)
export const showTimeline = signal(true)
export const showTools = signal(true)
/** View > Work Area: off hides everything outside the stage. */
export const workArea = signal(true)
/** Control > Enable Live Preview: components draw themselves on the stage (off: labelled boxes). */
export const livePreview = signal(true)
/** Docked panels' open state by id, so the Window menu can open them; unset means the panel's default. */
export const panelOpen = signal<Record<string, boolean>>({})
/** Phone: the panel showing as a drawer over the stage. */
export const drawer = signal<string | null>(null)

/** Show All: zoom and centre on everything in the current frame (or the stage if it is empty). */
export function showAll() {
  const b = items.value.map((i) => itemBounds(doc.value, i)).reduce<Rect | null>((a, r) => (!r ? a : a ? union(a, r) : r), null)
  if (!b || !b.w || !b.h) return showFrame()
  const r = transformRect(b, ctxMatrix.value)
  const zoom = Math.min(20, (stageSize.w - 24) / r.w, (stageSize.h - 24) / r.h)
  view.value = { zoom, x: stageSize.w / 2 - (r.x + r.w / 2) * zoom, y: stageSize.h / 2 - (r.y + r.h / 2) * zoom }
}

/** Snap to Objects (the magnet): drawing tools snap to nearby points of existing lines and fills, on by default as in Flash. */
export const snapOn = signal(true)

// Floating drawing: raw paths that were pasted, dragged or transformed sit on top without cutting
// into anything until they are deselected, then merge with the drawing beneath, as in Flash.
let float: { ids: Set<string>; loc: Loc } | null = null
export function floatPaths(ids: Iterable<string>) {
  const own = new Set([...ids].filter((id) => paths.value.some((p) => p.id === id)))
  float = own.size ? { ids: own, loc: loc.value } : null
}
effect(() => {
  const sel = selection.value
  if (!float || [...float.ids].every((id) => sel.has(id))) return
  const { ids, loc: at } = float
  float = null
  const list = getPaths(committed.value, at)
  const top = list.filter((p) => ids.has(p.id))
  if (top.length) commit(setPaths(committed.value, at, mergeAdd(list.filter((p) => !ids.has(p.id)), top)))
})

/** Window > Theme: Windows classic or Mac OS X. Starts as Mac on Apple devices; the choice is remembered. */
const THEME = 'fishmx.theme'
const storedTheme = (() => {
  try {
    return localStorage.getItem(THEME)
  } catch {
    return null
  }
})()
export const macTheme = signal(storedTheme ? storedTheme === 'mac' : /Mac|iPhone|iPad/.test(navigator.userAgent))
effect(() => {
  document.documentElement.classList.toggle('mac', macTheme.value)
  try {
    localStorage.setItem(THEME, macTheme.value ? 'mac' : 'windows')
  } catch {
    // not remembered; fine
  }
})

/**
 * Edit Multiple Frames: the keyframes inside the onion range show at full strength, and after Select All a
 * drag or nudge moves the artwork on all of them (on unlocked layers), e.g. to shift a whole animation.
 */
export const editMulti = signal(false)
/** Select All was used with Edit Multiple Frames on, and the selection hasn't changed since. */
export const multiSel = signal(false)
effect(() => void (selection.value, (multiSel.value = false)))
export const multiRange = () => {
  const n = Math.min(onionRange.value, totalFrames.value), f = loc.value.frame
  return { f0: Math.max(0, f - n), f1: f + n, layers: layers.value.flatMap((l, i) => (l.visible && !l.locked && l.kind !== 'folder' ? [i] : [])) }
}
/** Moves or transforms everything in the Edit Multiple Frames range by `m`. */
export function transformMulti(m: Matrix) {
  const r = multiRange()
  commit(transformFrames(committed.value, loc.value, r.layers, r.f0, r.f1, m))
}
