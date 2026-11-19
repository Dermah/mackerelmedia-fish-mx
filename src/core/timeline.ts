import { convertToSymbol, copyItems, transformSelection } from './items'
import type { Matrix } from './matrix'
import { defaultTween, itemsAt, type Tween } from './tween'
import { keyframeAt, newLayer, setTimeline, timelineOf, type FrameSound, type Point, type Doc, type Item, type Keyframe, type Layer, type Loc, type Timeline } from './model'

// A layer's keyframes are contiguous spans starting at frame 0. Every operation here
// keeps that true by editing durations and then renumbering.

export const layerLength = (l: Layer) => {
  const k = l.keyframes.at(-1)
  return k ? k.index + k.duration : 0
}
export const timelineLength = (t: Timeline | undefined) => Math.max(0, ...(t?.layers ?? []).map(layerLength))

// `at` names the timeline being edited (a scene's or a symbol's); its layer and frame are ignored here.
const layersOf = (doc: Doc, at: Loc) => timelineOf(doc, at)!.layers
// folders never hold frames, whatever a frame edit across several layers did to them
export const setLayers = (doc: Doc, at: Loc, layers: Layer[]): Doc =>
  setTimeline(doc, at, { layers: layers.map((l) => (l.kind === 'folder' && l.keyframes.length ? { ...l, keyframes: [] } : l)) })
export const updateLayer = (doc: Doc, at: Loc, index: number, fn: (l: Layer) => Layer): Doc =>
  setLayers(doc, at, layersOf(doc, at).map((l, i) => (i === index ? fn(l) : l)))

function renumber(keyframes: Keyframe[]): Keyframe[] {
  let at = 0
  return keyframes
    .filter((k) => k.duration > 0)
    .map((k) => {
      const out = k.index === at ? k : { ...k, index: at }
      at += k.duration
      return out
    })
}
const grow = (l: Layer, k: Keyframe | undefined, by: number): Layer =>
  k ? { ...l, keyframes: renumber(l.keyframes.map((x) => (x === k ? { ...k, duration: k.duration + by } : x))) } : l
/** F5: lengthen the span under `frame` by one, or extend the layer out to `frame` if it is past the end. */
export function insertFrame(l: Layer, frame: number): Layer {
  const len = layerLength(l)
  if (!len) return { ...l, keyframes: [{ index: 0, duration: frame + 1, items: [] }] }
  return frame >= len ? grow(l, l.keyframes.at(-1), frame - len + 1) : grow(l, keyframeAt(l, frame), 1)
}

/** Shift+F5: shorten the span under `frame` by one; a span that reaches zero disappears. */
export const removeFrame = (l: Layer, frame: number): Layer => grow(l, keyframeAt(l, frame), -1)

/** F6 / F7: start a new keyframe at `frame`, copying the artwork showing there (F6) or blank (F7). */
export function insertKeyframe(l: Layer, frame: number, blank: boolean): Layer {
  const len = layerLength(l)
  if (frame >= len) {
    const base = frame > len ? insertFrame(l, frame - 1) : l
    const items = blank ? [] : copyItems(base.keyframes.at(-1)?.items ?? [])
    return { ...base, keyframes: [...base.keyframes, { index: frame, duration: 1, items }] }
  }
  const k = keyframeAt(l, frame)!
  if (k.index === frame) return l
  const head = { ...k, duration: frame - k.index }
  // F6 part-way through a tween keeps the tweened pose and carries the tween on from there
  const tail = { index: frame, duration: k.index + k.duration - frame, items: blank ? [] : copyItems(itemsAt(l, k, frame)), ...(!blank && k.tween && { tween: k.tween }) }
  return { ...l, keyframes: l.keyframes.flatMap((x) => (x === k ? [head, tail] : [x])) }
}

/** Shift+F6: turn the keyframe at `frame` back into ordinary frames of the span before it. */
export function clearKeyframe(l: Layer, frame: number): Layer {
  const i = l.keyframes.findIndex((k) => k.index === frame)
  if (i < 0) return l
  if (i === 0) return { ...l, keyframes: l.keyframes.map((k, j) => (j ? k : { ...k, items: [] })) }
  const prev = l.keyframes[i - 1]
  const merged = { ...prev, duration: prev.duration + l.keyframes[i].duration }
  return { ...l, keyframes: l.keyframes.flatMap((k, j) => (j === i ? [] : j === i - 1 ? [merged] : [k])) }
}

/**
 * Drag a frame to another frame, on the same layer or another. A keyframe moves: its artwork
 * lands on the target and the frame it left goes back to being part of the span before it.
 * An ordinary frame is copied: the target becomes a keyframe showing the same artwork and the
 * source is untouched. Locked target layers refuse the drop.
 */
export function moveFrame(doc: Doc, at: Loc, fromLayer: number, from: number, toLayer: number, to: number): Doc {
  const layers = layersOf(doc, at)
  const k = keyframeAt(layers[fromLayer], from)
  if (!k || !layers[toLayer] || layers[toLayer].locked || (fromLayer === toLayer && from === to)) return doc
  const isKey = k.index === from
  const items = isKey ? k.items : copyItems(k.items)
  const lifted = isKey ? updateLayer(doc, at, fromLayer, (l) => clearKeyframe(l, from)) : doc
  return updateLayer(lifted, at, toLayer, (l) => {
    const made = insertKeyframe(l, to, true)
    return { ...made, keyframes: made.keyframes.map((x) => (x.index === to ? { ...x, items } : x)) }
  })
}

const layerColors = ['#4f80ff', '#9933cc', '#4fff4f', '#ff800a', '#ff4fff', '#4fffff', '#808000']

/** Adds an empty layer at position `index` (above the layer currently there), as long as the timeline. */
// Layer folders: a folder is a layer of kind 'folder' with no frames; the layers below it that sit one
// level deeper (`depth`) are inside it. A folder and its contents form a block that moves and goes together.
export const isFolder = (l: Layer | undefined) => l?.kind === 'folder'
/** Folders, masks and guides hold the layers below them that sit one level deeper. */
export const holdsLayers = (l: Layer | undefined) => l?.kind === 'folder' || l?.kind === 'mask' || l?.kind === 'guide'
/** The layer holding layer `i` (its folder, mask or guide), or -1. */
export function parentOf(layers: Layer[], i: number) {
  for (let j = i - 1; j >= 0; j--) if (depthOf(layers[j]) < depthOf(layers[i])) return j
  return -1
}
const depthOf = (l: Layer | undefined) => l?.depth ?? 0
/** End (exclusive) of layer `i`'s block: itself and, for a folder, everything inside it. */
export function blockEnd(layers: Layer[], i: number) {
  let j = i + 1
  while (j < layers.length && depthOf(layers[j]) > depthOf(layers[i])) j++
  return j
}
/** Whether layer `i` is out of sight in the timeline because a folder holding it is collapsed. */
export function folded(layers: Layer[], i: number) {
  let d = depthOf(layers[i])
  for (let j = i - 1; j >= 0 && d > 0; j--)
    if (depthOf(layers[j]) < d) {
      if (layers[j].open === false) return true
      d = depthOf(layers[j])
    }
  return false
}
const nextName = (layers: Layer[], base: string) => 1 + Math.max(0, ...layers.map((l) => +(new RegExp(`^${base} (\\d+)$`).exec(l.name)?.[1] ?? 0)))
// a new layer or folder goes in above `index`, at the same depth (inside the same folder)
const insert = (layers: Layer[], index: number, l: Layer) => [...layers.slice(0, index), { ...l, ...(depthOf(layers[index]) && { depth: depthOf(layers[index]) }) }, ...layers.slice(index)]

export function addLayer(doc: Doc, at: Loc, index: number): Doc {
  const layers = layersOf(doc, at), n = nextName(layers, 'Layer')
  const layer = { ...newLayer(`Layer ${n}`, Math.max(1, timelineLength({ layers }))), color: layerColors[(n - 1) % layerColors.length] }
  return setLayers(doc, at, insert(layers, index, layer))
}

/** Insert > Layer Folder: an empty, open folder above layer `index`. */
export function addFolder(doc: Doc, at: Loc, index: number): Doc {
  const layers = layersOf(doc, at)
  return setLayers(doc, at, insert(layers, index, { ...newLayer(`Folder ${nextName(layers, 'Folder')}`), kind: 'folder', keyframes: [] }))
}

/**
 * Deletes a layer, or a folder with everything in it. Deleting a mask or guide releases the layers inside it.
 * A timeline always keeps at least one layer that can hold drawing.
 */
export function deleteLayer(doc: Doc, at: Loc, index: number): Doc {
  const layers = layersOf(doc, at), end = blockEnd(layers, index)
  const rest = isFolder(layers[index])
    ? [...layers.slice(0, index), ...layers.slice(end)]
    : [...layers.slice(0, index), ...layers.slice(index + 1, end).map((l) => ({ ...l, depth: depthOf(l) - 1 })), ...layers.slice(end)]
  return rest.some((l) => !isFolder(l)) ? setLayers(doc, at, rest) : doc
}

/** Layer > Guide, Mask or Normal. Making a mask takes in the layer below it, and locks both so the mask shows. */
export function setLayerKind(doc: Doc, at: Loc, index: number, kind: 'normal' | 'guide' | 'mask'): Doc {
  let layers = [...layersOf(doc, at)]
  const was = layers[index]
  if (isFolder(was)) return doc
  if (holdsLayers(was) && kind === 'normal') {
    // the layers it held come out
    const end = blockEnd(layers, index)
    layers = layers.map((l, j) => (j > index && j < end ? { ...l, depth: depthOf(l) - 1 } : l))
  }
  layers[index] = { ...was, kind, ...(kind === 'mask' && { locked: true }) }
  const below = layers[index + 1]
  if (kind === 'mask' && below && blockEnd(layers, index) === index + 1 && depthOf(below) === depthOf(was) && !holdsLayers(below))
    layers[index + 1] = { ...below, depth: depthOf(was) + 1, locked: true }
  return setLayers(doc, at, layers)
}

/** Add Motion Guide: a guide layer above layer `index`, which then follows it. */
export function addMotionGuide(doc: Doc, at: Loc, index: number): Doc {
  const layers = layersOf(doc, at), l = layers[index]
  if (holdsLayers(l)) return doc
  const end = blockEnd(layers, index)
  const guide = { ...newLayer(`Guide: ${l.name}`, Math.max(1, layerLength(l))), kind: 'guide' as const, ...(depthOf(l) && { depth: depthOf(l) }) }
  return setLayers(doc, at, [...layers.slice(0, index), guide, ...layers.slice(index, end).map((x) => ({ ...x, depth: depthOf(x) + 1 })), ...layers.slice(end)])
}

/**
 * Drags layer `from` (with its contents, if a folder) onto row `to`: onto a folder it goes inside at the top,
 * otherwise it takes that row's place and depth (above it when moving up, below when moving down).
 */
export function moveLayer(doc: Doc, at: Loc, from: number, to: number): Doc {
  const layers = layersOf(doc, at), end = blockEnd(layers, from)
  if (to >= from && to < end) return doc
  if (to >= layers.length) {
    // below the last row: to the bottom, outside every folder
    const block = layers.slice(from, end), shift = -depthOf(block[0])
    return setLayers(doc, at, [...layers.slice(0, from), ...layers.slice(end), ...block.map((l) => ({ ...l, depth: depthOf(l) + shift }))])
  }
  const target = layers[to], block = layers.slice(from, end)
  const rest = [...layers.slice(0, from), ...layers.slice(end)], ti = rest.indexOf(target)
  const into = holdsLayers(target)
  const shift = (into ? depthOf(target) + 1 : depthOf(target)) - depthOf(block[0])
  rest.splice(into ? ti + 1 : to > from ? blockEnd(rest, ti) : ti, 0, ...block.map((l) => ({ ...l, depth: depthOf(l) + shift })))
  return setLayers(doc, at, rest)
}

/** Sets or (with undefined) removes the tween on the keyframe under `at.frame` on layer `at.layer`. */
export const setTween = (doc: Doc, at: Loc, tween?: Tween): Doc =>
  updateLayer(doc, at, at.layer, (l) => {
    const k = keyframeAt(l, at.frame)
    return { ...l, keyframes: l.keyframes.map((x) => (x !== k ? x : tween ? { ...x, tween } : { index: x.index, duration: x.duration, items: x.items })) }
  })

/**
 * Insert > Create Motion Tween. Flash only tweens symbols and groups, so raw drawing on the keyframe
 * is first turned into a graphic symbol ("Tween 1"). A span with no keyframe after it gets one on
 * its last frame, so the tween has somewhere to go.
 */
export function createMotionTween(doc: Doc, at: Loc): Doc {
  const k = keyframeAt(layersOf(doc, at)[at.layer], at.frame)
  if (!k) return doc
  // Only real drawing counts: Convert to Symbol can leave an empty shape behind on the keyframe.
  if (k.items.some((i) => i.type === 'shape' && i.paths.length)) {
    const all = new Set(k.items.flatMap((i) => (i.type === 'shape' ? i.paths.map((p) => p.id) : [i.id])))
    const n = Object.values(doc.library).filter((s) => /^Tween \d+$/.test(s.name)).length + 1
    doc = convertToSymbol(doc, { ...at, frame: k.index, groups: [] }, all, `Tween ${n}`, 'graphic', { x: 0.5, y: 0.5 })?.doc ?? doc
  }
  doc = updateLayer(doc, at, at.layer, (l) =>
    k.duration > 1 && k.index + k.duration === layerLength(l) ? insertKeyframe(l, k.index + k.duration - 1, false) : l,
  )
  return setTween(doc, { ...at, frame: k.index }, keyframeAt(layersOf(doc, at)[at.layer], k.index)?.tween ?? defaultTween)
}

/** A block of frames: layers l0..l1 and frames f0..f1, inclusive. */
export type FrameRange = { l0: number; l1: number; f0: number; f1: number }

// Range edits work frame by frame: each frame knows the keyframe it shows and its frame number
// there, then `rebuild` turns the frames back into keyframe spans.
type Cell = { l: Layer; k: Keyframe; f: number }
const cellsOf = (l: Layer): Cell[] => l.keyframes.flatMap((k) => Array.from({ length: k.duration }, (_, i) => ({ l, k, f: k.index + i })))
function rebuild(l: Layer, cells: (Cell | undefined)[]): Layer {
  const keyframes: Keyframe[] = []
  let prev: Cell | undefined
  for (let f = 0; f < cells.length; f++) {
    // a gap (pasting past the end) extends the span before it, as F5 does
    const c = cells[f] ?? (prev ? { ...prev, f: prev.f + 1 } : { l, k: { index: 0, duration: 0, items: [] }, f: 0 })
    // frames of one keyframe join up again; without a tween every frame looks the same, so in any order (Reverse)
    if (prev && c.k === prev.k && (c.f === prev.f + 1 || !c.k.tween)) keyframes[keyframes.length - 1].duration++
    // a span cut part-way starts a keyframe there showing the same pose, as F6 does
    else keyframes.push({ ...c.k, index: f, duration: 1, items: c.f === c.k.index ? c.k.items : copyItems(itemsAt(c.l, c.k, c.f)) })
    prev = c
  }
  return { ...l, keyframes }
}

/** The frames in `r`, one layer each, starting at frame 0 (shorter where a layer ends early). */
export function copyFrames(doc: Doc, at: Loc, r: FrameRange): Layer[] {
  return layersOf(doc, at).slice(r.l0, r.l1 + 1).map((l) => rebuild(l, cellsOf(l).slice(r.f0, r.f1 + 1)))
}

/** Writes `clip` over the frames from layer `l0`, frame `f0` on, replacing what was there. Locked layers are skipped. */
/**
 * Pastes `clip` at layer l0, frame f0, over what's there. With `replace`, as Edit > Paste Frames does in
 * Flash, the `replace` selected frames give way to the clip and the frames after them move along to make room.
 */
export function pasteFrames(doc: Doc, at: Loc, l0: number, f0: number, clip: Layer[], replace?: number): Doc {
  return setLayers(doc, at, layersOf(doc, at).map((l, i) => {
    const src = clip[i - l0]
    if (!src || l.locked || isFolder(l)) return l
    const cells: (Cell | undefined)[] = cellsOf(l)
    const fresh = cellsOf({ ...src, keyframes: src.keyframes.map((k) => ({ ...k, items: copyItems(k.items) })) })
    if (replace === undefined) fresh.forEach((c, j) => (cells[f0 + j] = c))
    else (cells.length = Math.max(cells.length, f0)), cells.splice(f0, replace, ...fresh)
    return rebuild(l, cells)
  }))
}

/** Clear Frames: the range becomes one blank keyframe per layer. */
export const clearFrames = (doc: Doc, at: Loc, r: FrameRange): Doc =>
  pasteFrames(doc, at, r.l0, r.f0, Array.from({ length: r.l1 - r.l0 + 1 }, () => newLayer('', r.f1 - r.f0 + 1)))

/** Drags a block of frames by (dl layers, df frames): the frames left behind are cleared. */
export function moveFrames(doc: Doc, at: Loc, r: FrameRange, dl: number, df: number): Doc {
  const clip = copyFrames(doc, at, r)
  return pasteFrames(clearFrames(doc, at, r), at, r.l0 + dl, r.f0 + df, clip)
}

/** Modify > Frames > Reverse: the frames of the range play backwards. */
export function reverseFrames(doc: Doc, at: Loc, r: FrameRange): Doc {
  const clip = copyFrames(doc, at, r).map((l) => rebuild(l, cellsOf(l).reverse()))
  return pasteFrames(doc, at, r.l0, r.f0, clip)
}

/** Sets (or with '' removes) the label on the keyframe under `at.frame` on layer `at.layer`. */
export const setLabel = (doc: Doc, at: Loc, label: string): Doc =>
  updateLayer(doc, at, at.layer, (l) => {
    const k = keyframeAt(l, at.frame)
    return { ...l, keyframes: l.keyframes.map((x) => (x !== k ? x : label ? { ...x, label } : (({ label: _, ...rest }) => rest)(x))) }
  })

/** Sets (or with undefined removes) the sound on the keyframe under `at.frame` on layer `at.layer`. */
export const setSound = (doc: Doc, at: Loc, sound: FrameSound | undefined): Doc =>
  updateLayer(doc, at, at.layer, (l) => {
    const k = keyframeAt(l, at.frame)
    return { ...l, keyframes: l.keyframes.map((x) => (x !== k ? x : sound ? { ...x, sound } : (({ sound: _, ...rest }) => rest)(x))) }
  })

/** Sets (or with '' removes) the actions on the keyframe under `at.frame` on layer `at.layer`. */
export const setScript = (doc: Doc, at: Loc, script: string): Doc =>
  updateLayer(doc, at, at.layer, (l) => {
    const k = keyframeAt(l, at.frame)
    return { ...l, keyframes: l.keyframes.map((x) => (x !== k ? x : script ? { ...x, script } : (({ script: _, ...rest }) => rest)(x))) }
  })

/** The keyframe at `frame` on layer `at.layer` with its shape hints replaced. */
export const setHints = (doc: Doc, at: Loc, frame: number, hints: Point[]): Doc =>
  updateLayer(doc, at, at.layer, (l) => {
    const k = keyframeAt(l, frame)
    return { ...l, keyframes: l.keyframes.map((x) => (x !== k ? x : hints.length ? { ...x, hints } : (({ hints: _, ...rest }) => rest)(x))) }
  })

/** Edit Multiple Frames: transforms everything on the keyframes showing anywhere in frames f0..f1 of the given layers. */
export function transformFrames(doc: Doc, at: Loc, layers: number[], f0: number, f1: number, m: Matrix): Doc {
  const all = (items: Item[]) => new Set(items.flatMap((i) => (i.type === 'shape' ? i.paths.map((p) => p.id) : [i.id])))
  return setLayers(doc, at, layersOf(doc, at).map((l, i) => (!layers.includes(i) ? l : {
    ...l,
    keyframes: l.keyframes.map((k) => (k.index > f1 || k.index + k.duration - 1 < f0 ? k : { ...k, items: transformSelection(k.items, all(k.items), m) })),
  })))
}

/**
 * Modify > Frames > Synchronize Symbols: a graphic symbol carried across keyframes in the range carries
 * on from the frame it had reached instead of restarting at each keyframe, so its own animation plays
 * through unbroken. Instances pair up by symbol, in stacking order. A one-frame range means the whole layer.
 */
export function syncSymbols(doc: Doc, at: Loc, r: FrameRange): Doc {
  for (let li = r.l0; li <= r.l1; li++) {
    doc = updateLayer(doc, at, li, (l) => {
      const whole = r.f0 === r.f1
      const ks = [...l.keyframes]
      for (let j = 1; j < ks.length; j++) {
        const prev = ks[j - 1], k = ks[j]
        if (!whole && (k.index < r.f0 || k.index > r.f1)) continue
        const used = new Set<Item>()
        ks[j] = { ...k, items: k.items.map((i) => {
          const sym = i.type === 'instance' && doc.library[i.symbolId]
          if (!sym || sym.kind !== 'graphic') return i
          const from = prev.items.find((p) => p.type === 'instance' && p.symbolId === i.symbolId && !used.has(p))
          if (!from || from.type !== 'instance') return i
          used.add(from)
          const firstFrame = ((from.firstFrame ?? 0) + k.index - prev.index) % Math.max(1, timelineLength(sym.timeline))
          return { ...i, firstFrame }
        }) }
      }
      return { ...l, keyframes: ks }
    })
  }
  return doc
}
