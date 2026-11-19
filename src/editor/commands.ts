import { encodeGif } from '../core/gif'
import { drawTimeline } from '../core/render'
import { wouldNest, arrange, breakApart, clipDoc, convertToSymbol, copyItems, copyTimeline, usedSymbols, usedBitmaps, mapSelection, type ArrangeHow, deleteSelection, groupSelection, selectionBounds, transformSelection } from '../core/items'
import { viewCentre } from './Stage'
import { showContext, type Runs } from './MenuBar'
import { addScene, removeScene } from '../core/scenes'
import { textSizes } from './menus'
import { drawText, fonts, letters, textSize } from '../core/text'
import { outlineCmds, traceColors, traceMask } from '../core/trace'
import { bitmapImage } from '../core/render'
import { mergeAdd } from '../core/merge'
import { bounds, neighbours, smoothCmds, straightenCmds } from '../core/geom'
import { tweenEnd } from '../core/tween'
import { finishPen, penBusy, showShapeHints } from './stageTools'
import { muted, publish, publishPreview, testing } from './TestMovie'
import { identity, apply, multiply, rotateAbout, scaleAbout, translation, type Matrix } from '../core/matrix'
import { keyframeAt, emptyDoc, getItems, getPaths, type Path, type Text, type Doc, type Cmd, type Point, newId, newLayer, parseDoc, setItems, setPaths, type Item, type Layer, type Rect, type Sym } from '../core/model'
import { addMotionGuide, parentOf, setLayerKind, setHints, addFolder, setLayers, addLayer, reverseFrames, syncSymbols, layerLength, timelineLength, clearFrames, clearKeyframe, copyFrames, createMotionTween, pasteFrames, deleteLayer, insertFrame, insertKeyframe, removeFrame, updateLayer } from '../core/timeline'
import { showHelp, askTrace, askDocument, askLayer, askScaleRotate, askSymbol, showAbout } from './Dialog'
import {
  baseItems, basePaths, commit, frameSel, layers, drawer, hideEdges, hidePanels, isPhone, panelOpen, showAll, showFrame, showTimeline, stageSize, viewOutlines, zoomAt, committed, editItems, editSymbol, exitEdit, loadDoc, loc, parents, loopPlayback, play, playing, redo, selection, setLoc, stop, totalFrames, undo,
  tool, items, enterEdit, snapOn, textStyle, floatPaths,
  workArea, showTools, onionRange, canEdit, lasso, goScene, playAllScenes, macTheme, multiSel, editMulti, transformMulti,
} from './state'

const edit = (next: Item[]) => editItems(next, true)
const clear = () => {
  const sel = selection.value
  if (!sel.size) return
  edit(deleteSelection(baseItems.value, sel))
  selection.value = new Set()
}
const selectAll = () => {
  selection.value = new Set(baseItems.value.flatMap((i) => (i.type === 'shape' ? i.paths.map((p) => p.id) : i.locked ? [] : [i.id])))
  multiSel.value = editMulti.value && !parents.value.length
}
const deselect = () => (selection.value = new Set())

// The stage clipboard. Copies also go to the system clipboard as a small Fish MX document (the items
// and the symbols they use), so they can be pasted into another tab; pasting checks it like a file.
let clip: { items: Item[]; box: Rect; library: Doc['library']; bitmaps?: Doc['bitmaps']; sounds?: Doc['sounds'] } | null = null
const CLIP = '{"fishClip":1,'
const clipText = () => clip && CLIP + JSON.stringify(clipDoc(committed.value, clip.items)).slice(1)
/** Reads clipboard text written by clipText (from any document); false if it isn't one. */
function takeClip(text: string) {
  if (!text.startsWith(CLIP)) return false
  try {
    const d = parseDoc(text)
    const items = d.scenes[0].timeline.layers[0].keyframes[0].items
    const ids = new Set(items.flatMap((i) => (i.type === 'shape' ? i.paths.map((p) => p.id) : [i.id])))
    const box = selectionBounds(d, items, ids)
    if (box) clip = { items, box, library: d.library, bitmaps: d.bitmaps, sounds: d.sounds }
    return !!box
  } catch {
    return false // not valid: ignore it
  }
}
/** The selection as items of its own: selected raw paths in a shape, plus whole selected items. */
const picked = () => {
  const sel = selection.value
  return baseItems.value.flatMap((i): Item[] =>
    i.type === 'shape' ? (i.paths.some((p) => sel.has(p.id)) ? [{ ...i, paths: i.paths.filter((p) => sel.has(p.id)) }] : []) : sel.has(i.id) ? [i] : [])
}
const copy = () => {
  const box = selectionBounds(committed.value, baseItems.value, selection.value)
  if (box) clip = { items: picked(), box, library: committed.value.library, bitmaps: committed.value.bitmaps, sounds: committed.value.sounds }
}
const cut = () => (copy(), clear())
/** Adds copies of `src` moved by (dx, dy) on top, and selects them. */
const place = (src: Item[], dx: number, dy: number, library: Doc['library'] = {}, bitmaps: Doc['bitmaps'] = {}, sounds: Doc['sounds'] = {}) => {
  const fresh = copyItems(src)
  const ids = new Set(fresh.flatMap((i) => (i.type === 'shape' ? i.paths.map((p) => p.id) : [i.id])))
  const moved = transformSelection(fresh, ids, translation(dx, dy))
  const drawn = moved.flatMap((i) => (i.type === 'shape' ? i.paths : []))
  // symbols and bitmaps the pasted items use that this document lacks come along (ones it has stay as they are)
  const from = { ...committed.value, library, bitmaps: { ...bitmaps, ...committed.value.bitmaps } }
  let d: Doc = { ...committed.value, library: { ...usedSymbols(from, moved), ...committed.value.library }, bitmaps: { ...usedBitmaps(from, moved), ...committed.value.bitmaps }, sounds: { ...sounds, ...committed.value.sounds } }
  d = drawn.length ? setPaths(d, loc.value, [...basePaths.value, ...drawn]) : d
  d = setItems(d, loc.value, [...getItems(d, loc.value)!, ...moved.filter((i) => i.type !== 'shape')])
  commit(d)
  selection.value = ids
  floatPaths(ids) // pasted drawing merges with what's beneath once deselected
}
const paste = (inPlace: boolean) => () => {
  if (!clip) return
  const c = inPlace ? null : viewCentre()
  place(clip.items, c ? c.x - clip.box.x - clip.box.w / 2 : 0, c ? c.y - clip.box.y - clip.box.h / 2 : 0, clip.library, clip.bitmaps, clip.sounds)
}
// Keyboard copy and paste go through the browser's copy/paste events, which reach the system
// clipboard even over plain HTTP; the menu items ask the browser to raise those events.
const stageKeys = (e: Event) => !testing.value && !(e.target as Element).closest?.('input, select, textarea')
let pasteInPlace = false
for (const type of ['copy', 'cut'] as const)
  document.addEventListener(type, (e) => {
    if (!stageKeys(e) || !selection.value.size) return
    copy()
    e.clipboardData?.setData('text/plain', clipText()!)
    e.preventDefault()
    if (type === 'cut') clear()
  })
document.addEventListener('paste', (e) => {
  if (!stageKeys(e)) return
  e.preventDefault()
  takeClip(e.clipboardData?.getData('text/plain') ?? '') // otherwise the last copy made here
  paste(pasteInPlace)()
})
const menuClip = (type: 'copy' | 'cut', fallback: () => void) => () => {
  if (!document.execCommand(type)) fallback()
}
const menuPaste = (inPlace: boolean) => async () => {
  // reading the clipboard needs a secure page (HTTPS or localhost); otherwise the last copy made here
  try {
    if (navigator.clipboard?.readText) takeClip(await navigator.clipboard.readText())
  } catch {
    // permission refused: use the last copy made here
  }
  paste(inPlace)()
}
// Frames: the selected block, or just the current frame.
let frameClip: Layer[] | null = null
const frameRange = () => frameSel.value ?? { l0: loc.value.layer, l1: loc.value.layer, f0: loc.value.frame, f1: loc.value.frame }
const copyFrameRange = () => (frameClip = copyFrames(committed.value, loc.value, frameRange()))
const clearFrameRange = () => (stop(), commit(clearFrames(committed.value, loc.value, frameRange())))
const pasteFrameRange = () => {
  if (!frameClip) return
  const { l0, f0, f1 } = frameRange()
  stop()
  commit(pasteFrames(committed.value, loc.value, l0, f0, frameClip, f1 - f0 + 1))
  frameSel.value = { l0, f0, l1: Math.min(l0 + frameClip.length, layers.value.length) - 1, f1: f0 + Math.max(...frameClip.map(layerLength)) - 1 }
}
const selectAllFrames = () => (frameSel.value = { l0: 0, l1: layers.value.length - 1, f0: 0, f1: Math.max(0, totalFrames.value - 1) })

// View
const zoomBy = (k: number) => () => zoomAt(k, { x: stageSize.w / 2, y: stageSize.h / 2 })
const flip = (s: { value: boolean }) => () => (s.value = !s.value)
const magnify = Object.fromEntries([25, 50, 100, 200, 400, 800].map((z) => [z + '%', () => showFrame(z / 100)]))
// Window: open a panel (as a drawer on phones) and bring it into view.
const openPanel = (id: string) => () => {
  hidePanels.value = false
  if (id === 'timeline') return (showTimeline.value = true)
  if (isPhone.value) return (drawer.value = id)
  panelOpen.value = { ...panelOpen.value, [id]: true }
  requestAnimationFrame(() => document.querySelector(`[data-panel="${id}"]`)?.scrollIntoView({ block: 'nearest' }))
}
const windowPanels: Record<string, string> = {
  Scene: 'scene', Timeline: 'timeline', Properties: 'props', Actions: 'actions', 'Color Mixer': 'mixer', 'Color Swatches': 'swatches', Library: 'library', Components: 'components', Answers: 'answers',
}

// Shape hints (Modify > Shape): added in the middle of both shapes, then dragged into place
function shapeTweenHere() {
  const l = layers.value[loc.value.layer], k = l && keyframeAt(l, loc.value.frame)
  const end = k?.tween?.kind === 'shape' ? tweenEnd(l, k) : null
  return end ? { k: k!, end } : null
}
const middle = (items: Item[]) => {
  const all = items.flatMap((i) => (i.type === 'shape' ? i.paths.flatMap((p) => p.cmds) : []))
  const b = bounds(all)
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
}
const addHint = () => {
  const t = shapeTweenHere(), n = t?.k.hints?.length ?? 0
  if (!t || n >= 26) return
  const ends = (t.end.hints ?? []).slice(0, n)
  while (ends.length < n) ends.push(middle(t.end.items))
  let d = setHints(committed.value, loc.value, t.k.index, [...(t.k.hints ?? []), middle(t.k.items)])
  d = setHints(d, loc.value, t.end.index, [...ends, middle(t.end.items)])
  commit(d)
  setLoc({ frame: t.k.index }) // hints show on the keyframes
}
const removeHints = () => {
  const t = shapeTweenHere()
  if (t) commit(setHints(setHints(committed.value, loc.value, t.k.index, []), loc.value, t.end.index, []))
}

// Scenes: Insert > Scene, Remove Scene, View > Goto
const sceneEdit = (f: (d: Doc, i: number) => Doc, go: (i: number) => number) => () => {
  const i = loc.value.scene
  commit(f(committed.value, i))
  goScene(go(i))
}
export const insertScene = sceneEdit(addScene, (i) => i + 1)
const gotoScene = (which: string) => () => {
  const i = loc.value.scene, n = committed.value.scenes.length
  goScene({ 'First Scene': 0, 'Previous Scene': i - 1, 'Next Scene': i + 1, 'Last Scene': n - 1 }[which]!)
}
/** Submenus built when opened: View > Goto lists the scenes. */
export const dynamicSubs: Record<string, () => { items: string[]; runs: Runs; ticked?: string }> = {
  Goto: () => {
    const moves = ['First Scene\tHome', 'Previous Scene\tPgUp', 'Next Scene\tPgDn', 'Last Scene\tEnd']
    const names = committed.value.scenes.map((s, i) => `${i + 1}. ${s.name}`)
    return {
      items: [...moves, '-', ...names],
      runs: Object.fromEntries([...moves.map((m) => [m.split('\t')[0], gotoScene(m.split('\t')[0])]), ...names.map((n, i) => [n, () => goScene(i)])]),
      ticked: names[loc.value.scene],
    }
  },
}
/** Items whose label another menu also uses: Insert > Scene adds one, Window > Scene opens the panel. */
export const menuRuns: Record<string, Runs> = { Insert: { Scene: insertScene }, 'Fish MX': { 'Show All': null } }

// Modify > Transform and Arrange
const turn = (m: (c: Point) => Matrix) => () => {
  const b = selectionBounds(committed.value, baseItems.value, selection.value)
  if (b) edit(transformSelection(baseItems.value, selection.value, m({ x: b.x + b.w / 2, y: b.y + b.h / 2 })))
}
const removeTransform = () =>
  selection.value.size && edit(mapSelection(baseItems.value, selection.value, (p) => p, (i) => ({ ...i, matrix: [1, 0, 0, 1, i.matrix[4], i.matrix[5]] })))
const order = (how: ArrangeHow) => () => selection.value.size && edit(arrange(baseItems.value, selection.value, how))
/** The one selected group or symbol instance, for Edit Selected / Edit in Place. */
const editable = () => {
  const sel = selection.value
  const i = sel.size === 1 ? items.value.find((i) => sel.has(i.id)) : null
  return i && (i.type === 'group' || i.type === 'instance') ? i : null
}

// Smooth / Straighten the selected raw drawing.
const reshapeSel = (fn: (cmds: Cmd[], picked: Cmd[][]) => Cmd[]) => () => {
  const sel = selection.value
  const picked = basePaths.value.filter((p) => sel.has(p.id)).map((p) => p.cmds)
  if (picked.length) edit(mapSelection(baseItems.value, sel, (p) => ({ ...p, cmds: fn(p.cmds, picked) }), (i) => i))
}

// Symbols: Duplicate Symbol copies one (and swaps a selected instance over to the copy, as Flash did);
// Swap Symbol points the selected instance at another symbol, keeping its position and effects.
const selectedInstance = () => {
  const i = editable()
  return i?.type === 'instance' ? i : null
}
const retarget = (d: Doc, instId: string, symbolId: string) =>
  setItems(d, loc.value, mapSelection(getItems(d, loc.value)!, new Set([instId]), (p) => p, (i) => ({ ...i, symbolId }) as Item))
export function duplicateSymbol(symId = selectedInstance()?.symbolId) {
  const sym = symId && committed.value.library[symId]
  if (!sym) return
  const inst = selectedInstance()?.symbolId === symId ? selectedInstance() : null
  askSymbol('Duplicate Symbol', sym.name + ' copy', (name, kind) => {
    const id = newId()
    const timeline = copyTimeline(sym.timeline)
    const d = { ...committed.value, library: { ...committed.value.library, [id]: { id, name, kind, timeline } } }
    commit(inst ? retarget(d, inst.id, id) : d)
  })
}
export function swapSymbol(e?: MouseEvent) {
  const inst = selectedInstance()
  if (!inst) return
  const d = committed.value
  const syms = Object.values(d.library).filter((s) => !wouldNest(d, s.id, loc.value.symbol)).sort((a, b) => a.name.localeCompare(b.name))
  // numbered so symbols with the same name stay distinct; the current one is ticked
  const names = syms.map((s, i) => `${s.id === inst.symbolId ? '✓ ' : ''}${i + 1}. ${s.name}`)
  const at = e ?? ({ clientX: innerWidth / 2, clientY: innerHeight / 3, preventDefault() {} } as MouseEvent)
  showContext(at, names, Object.fromEntries(names.map((n, i) => [n, () => commit(retarget(committed.value, inst.id, syms[i].id))])))
}

/** Modify > Swap Bitmap (and the inspector's Swap... on a bitmap): pick another Library bitmap for the selected one. */
export function swapBitmap(e?: MouseEvent) {
  const sel = selection.value
  const item = sel.size === 1 ? baseItems.value.find((i) => i.type === 'bitmap' && sel.has(i.id)) : undefined
  const list = Object.values(committed.value.bitmaps ?? {}).sort((a, b) => a.name.localeCompare(b.name))
  if (item?.type !== 'bitmap') return
  const names = list.map((b, i) => `${b.id === item.bitmapId ? '✓ ' : ''}${i + 1}. ${b.name}`)
  const at = e ?? ({ clientX: innerWidth / 2, clientY: innerHeight / 3, preventDefault() {} } as MouseEvent)
  showContext(at, names, Object.fromEntries(names.map((n, i) => [n, () => edit(baseItems.value.map((x) => (x === item ? { ...item, bitmapId: list[i].id } : x)))])))
}

// Text menu: applies to the selected text blocks, or else to the Text tool's settings for new text.
const textSel = () => items.value.filter((i): i is Text => i.type === 'text' && selection.value.has(i.id))
const textNow = () => textSel()[0] ?? textStyle.value
const setText = (patch: Partial<Text>) => () => {
  const picked = textSel()
  if (!picked.length) return (textStyle.value = { ...textStyle.value, ...patch })
  edit(baseItems.value.map((i) => (i.type === 'text' && selection.value.has(i.id) ? { ...i, ...patch } : i)))
}

const duplicate = () => selection.value.size && place(picked(), 10, 10)
const nudge = (dx: number, dy: number) =>
  multiSel.value ? transformMulti(translation(dx, dy)) : selection.value.size && edit(transformSelection(baseItems.value, selection.value, translation(dx, dy)))

const group = () => {
  const made = groupSelection(baseItems.value, selection.value)
  if (!made) return
  edit(made.items)
  selection.value = new Set([made.group.id])
}
// Break Apart on text: a block of several letters splits into one block per letter; a single letter
// becomes a filled shape, traced from the letter drawn large (the browser doesn't give font outlines).
function breakText(texts: Text[]) {
  const many = texts.filter((t) => letters(t).length > 1)
  const out = new Set<string>()
  let list = baseItems.value.flatMap((i): Item[] => {
    if (i.type !== 'text' || !texts.includes(i)) return [i]
    if (many.length && !many.includes(i)) return [i]
    if (!many.length) return []
    return letters(i).map(({ ch, x, y }) => {
      const id = newId()
      out.add(id)
      return { ...i, id, text: ch, align: undefined, width: undefined, pivot: undefined, matrix: multiply(i.matrix, translation(x, y)) }
    })
  })
  if (!many.length) {
    // single letters: trace each into a filled path
    const traced = texts.flatMap((t): Path[] => {
      const { w, h } = textSize(t), k = Math.min(16, Math.max(2, 160 / t.size)), pad = 2
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil((w + t.size) * k) + 2 * pad
      canvas.height = Math.ceil((h + t.size * 0.3) * k) + 2 * pad
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.setTransform(k, 0, 0, k, pad, pad)
      drawText(ctx, { ...t, color: '#000000', tracking: 0, align: undefined })
      const a = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const loops = traceMask((x, y) => a[(y * canvas.width + x) * 4 + 3] >= 128, canvas.width, canvas.height)
      const cmds = outlineCmds(loops, 0.6, (p) => apply(t.matrix, { x: (p.x - pad) / k, y: (p.y - pad) / k }))
      return cmds.length ? [{ id: newId(), cmds, fill: t.color }] : []
    })
    const d = setItems(committed.value, loc.value, list)
    const merged = mergeAdd(getPaths(d, loc.value), traced)
    commit(setPaths(d, loc.value, merged))
    traced.forEach((p) => merged.some((q) => q.id === p.id) && out.add(p.id))
  } else edit(list)
  selection.value = out
}
/** Modify > Trace Bitmap: the selected bitmaps become filled shapes, one colour per area. */
const traceBitmap = () => {
  const picked = baseItems.value.filter((i) => i.type === 'bitmap' && selection.value.has(i.id))
  if (!picked.length) return alert('Select a bitmap on the stage first.')
  askTrace((threshold, minArea, smooth) => {
    const traced: Path[] = []
    for (const item of picked) {
      const b = item.type === 'bitmap' && committed.value.bitmaps?.[item.bitmapId]
      const img = b && bitmapImage(b.src)
      if (!b || !img) continue
      // shortcut: big images are traced at most 400 pixels across, to keep it quick on a phone; trace finer if asked for
      const k = Math.min(1, 400 / Math.max(b.width, b.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(b.width * k))
      canvas.height = Math.max(1, Math.round(b.height * k))
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      for (const { color, loops } of traceColors(px, canvas.width, canvas.height, threshold, Math.max(1, Math.round(minArea * k * k)))) {
        const cmds = outlineCmds(loops, smooth, (p) => apply(item.matrix, { x: p.x / k, y: p.y / k }))
        if (cmds.length) traced.push({ id: newId(), cmds, fill: color })
      }
    }
    const d = setItems(committed.value, loc.value, baseItems.value.filter((i) => !picked.includes(i)))
    const merged = mergeAdd(getPaths(d, loc.value), traced)
    commit(setPaths(d, loc.value, merged))
    selection.value = new Set(traced.filter((p) => merged.some((q) => q.id === p.id)).map((p) => p.id))
  })
}
const release = (instances: boolean) => () => {
  const texts = baseItems.value.filter((i): i is Text => i.type === 'text' && selection.value.has(i.id))
  if (texts.length && instances) return breakText(texts)
  const out = breakApart(committed.value, baseItems.value, selection.value, instances)
  if (!out.released.size) return
  edit(out.items)
  selection.value = out.released
}
const symbolName = () => `Symbol ${Object.keys(committed.value.library).length + 1}`
const toSymbol = () => {
  if (!selection.value.size) return
  askSymbol('Convert to Symbol', symbolName(), (name, kind, reg) => {
    const made = convertToSymbol(committed.value, loc.value, selection.value, name, kind, reg)
    if (!made) return
    commit(made.doc)
    selection.value = new Set([made.instance.id])
  }, true)
}
const newSymbol = () =>
  askSymbol('Create New Symbol', symbolName(), (name, kind) => {
    const id = newId()
    commit({ ...committed.value, library: { ...committed.value.library, [id]: { id, name, kind, timeline: { layers: [newLayer('Layer 1')] } } } })
    editSymbol(id)
  })

// Revert goes back to the document as last opened, saved or started (or as restored at launch).
let savedDoc = committed.value
const newDoc = () => {
  if (!baseItems.value.length || confirm('Discard the current document and start a new one?')) loadDoc((savedDoc = emptyDoc()))
}
const revert = () => committed.value !== savedDoc && confirm('Revert to the last saved version? Changes since then are lost.') && loadDoc(savedDoc)
/** Export Image: the current frame of the scene as a PNG at the stage size. */
const exportImage = () => {
  const d = committed.value
  const root = parents.value[0] ?? loc.value
  const canvas = document.createElement('canvas')
  canvas.width = d.width
  canvas.height = d.height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = d.background
  ctx.fillRect(0, 0, d.width, d.height)
  drawTimeline(ctx, d, d.scenes[root.scene].timeline, root.frame)
  canvas.toBlob((blob) => {
    if (!blob) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'Untitled-1.png'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
}
/** Export Movie: every frame of every scene as a looping animated GIF at the stage size (actions are ignored, as in Flash's GIF export). */
const exportMovie = () => {
  const d = committed.value
  const canvas = document.createElement('canvas')
  canvas.width = d.width
  canvas.height = d.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const frames: Uint8ClampedArray[] = []
  let clips = new Map<string, number>(), seen = new Map<string, number>()
  for (const s of d.scenes)
    for (let f = 0; f < Math.max(1, timelineLength(s.timeline)); f++) {
      const tick = frames.length
      const clip = (key: string, sym: Sym) => {
        const born = clips.get(key) ?? tick
        seen.set(key, born)
        return (tick - born) % Math.max(1, timelineLength(sym.timeline))
      }
      ctx.fillStyle = d.background
      ctx.fillRect(0, 0, d.width, d.height)
      drawTimeline(ctx, d, s.timeline, f, { clip })
      ;[clips, seen] = [seen, new Map()]
      frames.push(ctx.getImageData(0, 0, d.width, d.height).data)
    }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([encodeGif(d.width, d.height, frames, Math.round(100 / d.fps))], { type: 'image/gif' }))
  a.download = 'Untitled-1.gif'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
/** An animated GIF's frames as PNG data URLs, or null for a still image or a browser without ImageDecoder. */
async function gifFrames(file: File): Promise<string[] | null> {
  const Decoder = (globalThis as any).ImageDecoder
  if (file.type !== 'image/gif' || !Decoder) return null
  try {
    const dec = new Decoder({ data: await file.arrayBuffer(), type: 'image/gif' })
    await dec.tracks.ready
    await dec.completed
    const n = Math.min(200, dec.tracks.selectedTrack.frameCount) // shortcut: at most 200 frames; longer GIFs are cut short
    if (n < 2) return null
    const out: string[] = []
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i })
      const c = document.createElement('canvas')
      ;[c.width, c.height] = [image.displayWidth, image.displayHeight]
      c.getContext('2d')!.drawImage(image, 0, 0)
      image.close()
      out.push(c.toDataURL('image/png'))
    }
    return out
  } catch {
    return null
  }
}

/** File > Import (onto the stage at the top-left, and into the Library) and Import to Library: PNG, JPEG, GIF or WebP images, and sounds (Library only, as in Flash). */
const importImage = (toStage: boolean) => () => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/gif,image/webp,audio/*'
  input.multiple = true
  input.onchange = async () => {
    let d = committed.value
    const placed: Item[] = []
    for (const file of input.files ?? []) {
      const src = await new Promise<string>((ok) => {
        const r = new FileReader()
        r.onload = () => ok(String(r.result))
        r.onerror = () => ok('')
        r.readAsDataURL(file)
      })
      if (src.startsWith('data:audio/')) {
        const audio = new Audio(src)
        const ok = /^data:audio\/[\w.+-]+;base64,/.test(src) && (await new Promise<boolean>((done) => ((audio.onloadedmetadata = () => done(true)), (audio.onerror = () => done(false)))))
        if (!ok) alert(`"${file.name}" could not be read as a sound this browser plays.`)
        else {
          const id = newId()
          d = { ...d, sounds: { ...d.sounds, [id]: { id, name: file.name, src } } }
        }
        continue
      }
      const img = new Image()
      img.src = src
      const ok = /^data:image\/(png|jpeg|gif|webp);base64,/.test(src) && (await img.decode().then(() => true, () => false))
      if (!ok) {
        alert(`"${file.name}" could not be read as a PNG, JPEG, GIF or WebP image.`)
        continue
      }
      const frames = await gifFrames(file)
      if (frames) {
        // an animated GIF: a bitmap per frame in the Library and, on the stage, a keyframe per frame (as Flash did)
        const ids = frames.map(() => newId())
        frames.forEach((f, i) => (d = { ...d, bitmaps: { ...d.bitmaps, [ids[i]]: { id: ids[i], name: `${file.name} ${i + 1}`, src: f, width: img.naturalWidth, height: img.naturalHeight } } }))
        if (toStage && canEdit.value) {
          const f0 = loc.value.frame
          d = updateLayer(d, loc.value, loc.value.layer, (l) => {
            let x = l
            ids.forEach((id, i) => {
              if (i) x = insertKeyframe(x, f0 + i, true)
              const item: Item = { type: 'bitmap', id: newId(), bitmapId: id, matrix: identity }
              x = { ...x, keyframes: x.keyframes.map((k) => (k.index === f0 + i || (i === 0 && k === keyframeAt(x, f0)) ? { ...k, items: i ? [item] : [...k.items, item] } : k)) }
            })
            return x
          })
        }
        continue
      }
      const id = newId()
      d = { ...d, bitmaps: { ...d.bitmaps, [id]: { id, name: file.name, src, width: img.naturalWidth, height: img.naturalHeight } } }
      placed.push({ type: 'bitmap', id: newId(), bitmapId: id, matrix: identity })
    }
    if (d === committed.value) return
    if (toStage && canEdit.value && placed.length) d = setItems(d, loc.value, [...getItems(d, loc.value)!, ...placed])
    commit(d)
    if (toStage && canEdit.value && placed.length) (selection.value = new Set(placed.map((i) => i.id))), (tool.value = 'arrow')
  }
  input.click()
}
const save = () => {
  savedDoc = committed.value
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(committed.value)], { type: 'application/json' }))
  a.download = 'Untitled-1.fish'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const open = () => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.fish,application/json'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      loadDoc((savedDoc = parseDoc(await file.text())))
    } catch (e) {
      alert(`Could not open "${file.name}".\n${(e as Error).message}`)
    }
  }
  input.click()
}

// Timeline commands act on the current layer at the frame under the playhead.
/** Runs a frame edit on the current frame, or on every frame of the selected block (last first, so removals line up). */
const onLayer = (fn: (l: Layer, frame: number) => Layer) => () => {
  stop()
  const r = frameRange()
  let d = committed.value
  for (let layer = r.l0; layer <= r.l1; layer++)
    d = updateLayer(d, loc.value, layer, (l) => {
      for (let f = r.f1; f >= r.f0; f--) l = fn(l, f)
      return l
    })
  commit(d)
  selection.value = new Set()
}
const frame = onLayer(insertFrame)
const removeFrames = onLayer(removeFrame)
const keyframe = onLayer((l, f) => insertKeyframe(l, f, false))
const blankKeyframe = onLayer((l, f) => insertKeyframe(l, f, true))
const clearKey = onLayer(clearKeyframe)
const insertLayer = () => {
  stop()
  commit(addLayer(committed.value, loc.value, loc.value.layer)) // takes the current index, so it becomes current
  selection.value = new Set()
}
// Layer > Guide and Mask switch the current layer's kind on and off
const kindTo = (kind: 'guide' | 'mask') => {
  stop()
  const l = layers.value[loc.value.layer]
  commit(setLayerKind(committed.value, loc.value, loc.value.layer, l?.kind === kind ? 'normal' : kind))
}
const insertFolder = () => {
  stop()
  commit(addFolder(committed.value, loc.value, loc.value.layer))
  selection.value = new Set()
}
const removeLayer = () => {
  stop()
  commit(deleteLayer(committed.value, loc.value, loc.value.layer))
  selection.value = new Set()
  setLoc({})
}
const togglePlay = () => (playing.value ? stop() : play())
const rewind = () => (stop(), setLoc({ frame: 0 }))
const stepBy = (d: number) => () => {
  stop()
  setLoc({ frame: Math.min(loc.value.frame + d, Math.max(0, totalFrames.value - 1)) })
}

/** Menu items that do something, by label. Anything not listed here shows greyed out. */
export const actions: Record<string, () => void> = {
  New: newDoc,
  'Open...': open,
  Save: save,
  'Save As...': save,
  Undo: undo,
  Redo: redo,
  Clear: clear,
  Cut: menuClip('cut', cut),
  Copy: menuClip('copy', copy),
  Paste: menuPaste(false),
  'Paste in Place': menuPaste(true),
  Duplicate: duplicate,
  Smooth: reshapeSel((c, picked) => smoothCmds(c, neighbours(picked))),
  Straighten: reshapeSel((c) => straightenCmds(c)),
  'Snap to Objects': () => (snapOn.value = !snapOn.value),
  Scale: () => (tool.value = 'freeTransform'),
  'Rotate and Skew': () => (tool.value = 'freeTransform'),
  'Rotate 90° CW': turn((c) => rotateAbout(Math.PI / 2, c)),
  'Scale and Rotate...': () => selection.value.size && askScaleRotate((k, deg) => turn((c) => multiply(rotateAbout((deg * Math.PI) / 180, c), scaleAbout(k, k, c)))()),
  Lock: () => (edit(mapSelection(baseItems.value, selection.value, (p) => p, (i) => ({ ...i, locked: true }))), deselect()),
  'Unlock All': () => edit(baseItems.value.map((i) => (i.type !== 'shape' && i.locked ? { ...i, locked: false } : i))),
  'Align Left': setText({ align: 'left' }),
  'Align Center': setText({ align: 'center' }),
  'Align Right': setText({ align: 'right' }),
  Justify: setText({ align: 'justify' }),
  Increase: () => setText({ tracking: (textNow().tracking ?? 0) + 1 })(),
  Decrease: () => setText({ tracking: (textNow().tracking ?? 0) - 1 })(),
  Reset: setText({ tracking: 0 }),
  'Rotate 90° CCW': turn((c) => rotateAbout(-Math.PI / 2, c)),
  'Flip Vertical': turn((c) => scaleAbout(1, -1, c)),
  'Flip Horizontal': turn((c) => scaleAbout(-1, 1, c)),
  'Remove Transform': removeTransform,
  'Bring to Front': order('front'),
  'Bring Forward': order('forward'),
  'Send Backward': order('backward'),
  'Send to Back': order('back'),
  'Edit Selected': () => { const i = editable(); if (i) enterEdit(i) },
  'Edit in Place': () => { const i = editable(); if (i) enterEdit(i) },
  'Edit All': () => exitEdit(parents.value.length),
  'Document...': askDocument,
  'Layer...': () => askLayer(),
  Reverse: () => (stop(), commit(reverseFrames(committed.value, loc.value, frameRange()))),
  'Synchronize Symbols': () => (stop(), commit(syncSymbols(committed.value, loc.value, frameRange()))),
  'Convert to Keyframes': keyframe,
  'Convert to Blank Keyframes': blankKeyframe,
  Close: newDoc,
  Revert: revert,
  'Export Image...': exportImage,
  'Export Movie...': exportMovie,
  'Import...': importImage(true),
  'Import to Library...': importImage(false),
  'Trace Bitmap...': traceBitmap,
  'About Mackerelmedia Fish MX': showAbout,
  'Using Fish': showHelp,
  ...Object.fromEntries(fonts.map((f) => [f, setText({ font: f })])),
  ...Object.fromEntries(textSizes.map((n) => [String(n), setText({ size: n })])),
  Plain: setText({ bold: false, italic: false }),
  Bold: () => setText({ bold: !textNow().bold })(),
  Italic: () => setText({ italic: !textNow().italic })(),
  'Duplicate Symbol...': () => duplicateSymbol(),
  'Swap Symbol...': () => swapSymbol(),
  'Swap Bitmap...': () => swapBitmap(),
  'Zoom In': zoomBy(2),
  'Zoom Out': zoomBy(0.5),
  ...magnify,
  'Show Frame': () => showFrame(),
  'Show All': showAll,
  Outlines: flip(viewOutlines),
  'Hide Edges': flip(hideEdges),
  'Hide Panels': flip(hidePanels),
  ...Object.fromEntries(Object.entries(windowPanels).map(([label, id]) => [label, openPanel(id)])),
  // View > Timeline toggles; Window > Timeline shares the label, and opens it when hidden
  Timeline: () => (hidePanels.value || !showTimeline.value ? openPanel('timeline')() : (showTimeline.value = false)),
  'Close All Panels': () => (panelOpen.value = Object.fromEntries(Object.values(windowPanels).map((id) => [id, false])), (drawer.value = null)),
  'Cut Frames': () => (copyFrameRange(), clearFrameRange()),
  'Copy Frames': copyFrameRange,
  'Paste Frames': pasteFrameRange,
  'Clear Frames': clearFrameRange,
  'Select All Frames': selectAllFrames,
  'Select All': selectAll,
  'Deselect All': deselect,
  Group: group,
  Ungroup: release(false),
  'Break Apart': release(true),
  'Convert to Symbol...': toSymbol,
  'Test Movie': () => (stop(), (testing.value = committed.value)),
  'Work Area': () => (workArea.value = !workArea.value),
  'Mute Sounds': () => (muted.value = !muted.value),
  Tools: () => (showTools.value = !showTools.value),
  Publish: () => publish(committed.value),
  'Default - (HTML)': () => publishPreview(committed.value),
  HTML: () => publishPreview(committed.value),
  'Free Transform': () => (tool.value = 'freeTransform'),
  'Create Motion Tween': () => (commit(createMotionTween(committed.value, loc.value)), (selection.value = new Set())),
  'New Symbol...': newSymbol,
  'Edit Symbols': () => exitEdit(parents.value.length),
  Layer: insertLayer,
  Frame: frame,
  'Remove Frames': removeFrames,
  Keyframe: keyframe,
  'Blank Keyframe': blankKeyframe,
  'Clear Keyframe': clearKey,
  Play: togglePlay,
  Rewind: rewind,
  'Step Forward': stepBy(1),
  'Step Backward': stepBy(-1),
  'Loop Playback': () => (loopPlayback.value = !loopPlayback.value),
  'Play All Scenes': () => (playAllScenes.value = !playAllScenes.value),
  'Add Shape Hint': addHint,
  'Remove All Hints': removeHints,
  'Show Shape Hints': () => (showShapeHints.value = !showShapeHints.value),
  'Windows Classic': () => (macTheme.value = false),
  'Mac OS X': () => (macTheme.value = true),
  'Test Scene': () => (stop(), (testing.value = { ...committed.value, scenes: [committed.value.scenes[loc.value.scene]] })),
  'Remove Scene': () => committed.value.scenes.length > 1 && sceneEdit(removeScene, (i) => Math.max(0, i - 1))(),
  'Scene...': openPanel('scene'),
  // the same commands under their right-click names
  'Insert Layer': insertLayer,
  Guide: () => kindTo('guide'),
  Mask: () => kindTo('mask'),
  'Show Masking': () => {
    const ls = layers.value, i = loc.value.layer, m = ls[i]?.kind === 'mask' ? i : parentOf(ls, i)
    if (ls[m]?.kind === 'mask') commit(setLayers(committed.value, loc.value, ls.map((l, j) => (j === m || parentOf(ls, j) === m ? { ...l, locked: true } : l))))
  },
  'Add Motion Guide': () => (stop(), commit(addMotionGuide(committed.value, loc.value, loc.value.layer))),
  'Motion Guide': () => (stop(), commit(addMotionGuide(committed.value, loc.value, loc.value.layer))),
  'Layer Folder': insertFolder,
  'Insert Folder': insertFolder,
  'Expand All Folders': () => commit(setLayers(committed.value, loc.value, layers.value.map((l) => (l.kind === 'folder' ? { ...l, open: true } : l)))),
  'Collapse All Folders': () => commit(setLayers(committed.value, loc.value, layers.value.map((l) => (l.kind === 'folder' ? { ...l, open: false } : l)))),
  'Delete Layer': removeLayer,
  'Insert Frame': frame,
  'Insert Keyframe': keyframe,
  'Insert Blank Keyframe': blankKeyframe,
}

/** Menu items that show a tick. */
export const checks: Record<string, () => boolean> = {
  'Loop Playback': () => loopPlayback.value,
  'Play All Scenes': () => playAllScenes.value,
  'Show Shape Hints': () => showShapeHints.value,
  Guide: () => layers.value[loc.value.layer]?.kind === 'guide',
  Mask: () => layers.value[loc.value.layer]?.kind === 'mask',
  'Windows Classic': () => !macTheme.value,
  'Mac OS X': () => macTheme.value,
  Outlines: () => viewOutlines.value,
  'Hide Edges': () => hideEdges.value,
  'Snap to Objects': () => snapOn.value,
  ...Object.fromEntries(fonts.map((f) => [f, () => textNow().font === f])),
  ...Object.fromEntries(textSizes.map((n) => [String(n), () => textNow().size === n])),
  Plain: () => !textNow().bold && !textNow().italic,
  'Align Left': () => (textNow().align ?? 'left') === 'left',
  'Align Center': () => textNow().align === 'center',
  'Align Right': () => textNow().align === 'right',
  Justify: () => textNow().align === 'justify',
  Bold: () => !!textNow().bold,
  Italic: () => !!textNow().italic,
  'Hide Panels': () => hidePanels.value,
  'Work Area': () => workArea.value,
  'Mute Sounds': () => muted.value,
  Tools: () => showTools.value,
  'Onion 2': () => onionRange.value === 2,
  'Onion 5': () => onionRange.value === 5,
  'Onion All': () => onionRange.value === Infinity,
  Timeline: () => showTimeline.value && !hidePanels.value,
}

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

addEventListener('keydown', (e) => {
  const target = e.target as Element
  if (testing.value) {
    // The Test Movie window has the keyboard; Escape or Ctrl+Enter closes it.
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) testing.value = null
    return
  }
  // Enter presses a keyboard-focused button; a button merely clicked with the mouse keeps Enter for Play
  const keyButton = target.closest?.('button, [role=button]')?.matches(':focus-visible')
  if (target.closest?.('input, select, textarea') || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && keyButton)) return
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  if (penBusy() && (k === 'enter' || k === 'escape')) return finishPen()
  const run =
    // longest modifier combinations first: Ctrl+Alt+Shift+O must not reach Ctrl+O
    ctrl && e.altKey && e.shiftKey && k === 'o' ? actions.Outlines
    : ctrl && e.altKey && e.shiftKey && k === 's' ? exportMovie
    : ctrl && e.altKey && k === 's' ? actions['Scale and Rotate...']
    : ctrl && e.shiftKey && k === 'h' ? addHint
    : ctrl && e.altKey && k === 'h' ? actions['Show Shape Hints']
    : ctrl && e.altKey && k === 'l' ? actions[e.shiftKey ? 'Unlock All' : 'Lock']
    : ctrl && e.shiftKey && k === 'l' ? actions['Align Left']
    : ctrl && e.shiftKey && k === 'c' ? actions['Align Center']
    : ctrl && e.shiftKey && k === 'r' ? actions['Align Right']
    : ctrl && e.shiftKey && k === 'j' ? actions.Justify
    : ctrl && e.altKey && e.key === 'ArrowRight' ? actions.Increase
    : ctrl && e.altKey && e.key === 'ArrowLeft' ? actions.Decrease
    : ctrl && e.altKey && e.key === 'ArrowUp' ? actions.Reset
    : ctrl && e.shiftKey && e.code === 'Digit9' ? actions['Rotate 90° CW']
    : ctrl && e.shiftKey && e.code === 'Digit7' ? actions['Rotate 90° CCW']
    : ctrl && e.key === 'ArrowUp' ? actions[e.shiftKey ? 'Bring to Front' : 'Bring Forward']
    : ctrl && e.key === 'ArrowDown' ? actions[e.shiftKey ? 'Send to Back' : 'Send Backward']
    : ctrl && k === 'j' ? askDocument
    : ctrl && e.shiftKey && k === 'p' ? actions.Plain
    : ctrl && e.shiftKey && k === 'b' ? actions.Bold
    : ctrl && e.shiftKey && k === 'i' ? actions.Italic
    : ctrl && e.shiftKey && e.code === 'Slash' ? actions['Snap to Objects']
    : ctrl && e.altKey && k === 't' ? () => (showTimeline.value = !showTimeline.value)
    : ctrl && (k === '=' || k === '+') ? actions['Zoom In']
    : ctrl && k === '-' ? actions['Zoom Out']
    : ctrl && k === '1' ? actions['100%']
    : ctrl && k === '2' ? actions['Show Frame']
    : ctrl && k === '3' ? actions['Show All']
    : ctrl && k === 'h' ? actions['Hide Edges']
    : k === 'f4' ? actions['Hide Panels']
    : k === 'f8' ? (ctrl ? newSymbol : toSymbol)
    : ctrl && k === 'g' ? (e.shiftKey ? release(false) : group)
    : ctrl && k === 'b' ? release(true)
    : ctrl && k === 'e' ? () => exitEdit(parents.value.length)
    : k === 'f5' ? (e.shiftKey ? removeFrames : frame)
    : k === 'f6' ? (e.shiftKey ? clearKey : keyframe)
    : k === 'f7' ? blankKeyframe
    : k === 'enter' ? (ctrl ? actions[e.altKey ? 'Test Scene' : 'Test Movie'] : togglePlay)
    : k === 'f2' && e.shiftKey ? openPanel('scene')
    : k === 'f1' ? showHelp
    : k === 'f9' ? openPanel(e.shiftKey ? 'mixer' : ctrl ? 'swatches' : 'actions')
    : k === 'home' ? gotoScene('First Scene')
    : k === 'end' ? gotoScene('Last Scene')
    : k === 'pageup' ? gotoScene('Previous Scene')
    : k === 'pagedown' ? gotoScene('Next Scene')
    : k === 'f12' && e.shiftKey ? actions.Publish
    : k === ',' ? stepBy(-1)
    : k === '.' ? stepBy(1)
    : ctrl && e.altKey && k === 'r' ? rewind
    : ctrl && e.altKey && k === 'm' ? () => (muted.value = !muted.value)
    : ctrl && e.shiftKey && k === 'w' ? () => (workArea.value = !workArea.value)
    : ctrl && k === 'f2' ? () => (showTools.value = !showTools.value)
    : ctrl && k === 'r' ? importImage(true)
    :
    ctrl && k === 'z' ? (e.shiftKey ? redo : undo)
    : ctrl && k === 'y' ? redo
    : ctrl && k === 's' ? save
    : ctrl && k === 'o' ? open
    : ctrl && e.altKey && k === 'c' ? actions['Copy Frames']
    : ctrl && e.altKey && k === 'x' ? actions['Cut Frames']
    : ctrl && e.altKey && k === 'v' ? actions['Paste Frames']
    : ctrl && e.altKey && k === 'a' ? actions['Select All Frames']
    : e.altKey && k === 'backspace' ? actions['Clear Frames']
    : ctrl && k === 'a' ? (e.shiftKey ? deselect : selectAll)
    : ctrl && k === 'v' ? void (pasteInPlace = e.shiftKey) // the paste event that follows does it
    : ctrl && k === 'd' ? duplicate
    : k === 'delete' || k === 'backspace' ? clear
    : k === 'escape' ? () => (lasso.value ? (lasso.value = null) : deselect())
    : arrows[e.key] ? () => nudge(arrows[e.key][0] * (e.shiftKey ? 10 : 1), arrows[e.key][1] * (e.shiftKey ? 10 : 1))
    : null
  if (run) {
    e.preventDefault()
    run()
  }
})
