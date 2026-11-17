import { copyItems } from './items'
import { keyframeAt, newLayer, setTimeline, timelineOf, type Doc, type Keyframe, type Layer, type Loc, type Timeline } from './model'

// A layer's keyframes are contiguous spans starting at frame 0. Every operation here
// keeps that true by editing durations and then renumbering.

export const layerLength = (l: Layer) => {
  const k = l.keyframes.at(-1)
  return k ? k.index + k.duration : 0
}
export const timelineLength = (t: Timeline | undefined) => Math.max(0, ...(t?.layers ?? []).map(layerLength))

// `at` names the timeline being edited (a scene's or a symbol's); its layer and frame are ignored here.
const layersOf = (doc: Doc, at: Loc) => timelineOf(doc, at)!.layers
export const setLayers = (doc: Doc, at: Loc, layers: Layer[]): Doc => setTimeline(doc, at, { layers })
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
  const tail = { index: frame, duration: k.index + k.duration - frame, items: blank ? [] : copyItems(k.items) }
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
export function addLayer(doc: Doc, at: Loc, index: number): Doc {
  const layers = layersOf(doc, at)
  const n = 1 + Math.max(0, ...layers.map((l) => +(/^Layer (\d+)$/.exec(l.name)?.[1] ?? 0)))
  const layer = { ...newLayer(`Layer ${n}`, Math.max(1, timelineLength({ layers }))), color: layerColors[(n - 1) % layerColors.length] }
  return setLayers(doc, at, [...layers.slice(0, index), layer, ...layers.slice(index)])
}

/** Deletes a layer. A timeline always keeps at least one. */
export function deleteLayer(doc: Doc, at: Loc, index: number): Doc {
  const layers = layersOf(doc, at)
  return layers.length > 1 ? setLayers(doc, at, layers.filter((_, i) => i !== index)) : doc
}

export function moveLayer(doc: Doc, at: Loc, from: number, to: number): Doc {
  const layers = [...layersOf(doc, at)]
  layers.splice(to, 0, ...layers.splice(from, 1))
  return setLayers(doc, at, layers)
}
