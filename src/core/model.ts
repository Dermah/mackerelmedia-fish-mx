// The document model: plain JSON, immutable, saved as a .fish file.

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

// Path commands, same meaning as SVG's absolute M/L/Q/C/Z.
export type Cmd =
  | ['M', number, number]
  | ['L', number, number]
  | ['Q', number, number, number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z']

export type Stroke = { color: string; width: number }
export type Path = { id: string; cmds: Cmd[]; fill?: string; stroke?: Stroke }

// Raw drawing on a keyframe. Fills and outlines are separate paths, as in Flash,
// so a fill can be selected and dragged away from its outline.
export type Shape = { type: 'shape'; id: string; paths: Path[] }
export type Item = Shape // grows: Instance | Group | Text | Bitmap

export type Keyframe = { index: number; duration: number; items: Item[] }
export type Layer = {
  name: string
  visible: boolean
  locked: boolean
  outline: boolean
  kind: 'normal' // grows: guide | mask | folder
  keyframes: Keyframe[]
}
export type Timeline = { layers: Layer[] } // layers[0] is the top layer
export type Scene = { name: string; timeline: Timeline }
export type Doc = {
  version: 1
  width: number
  height: number
  fps: number
  background: string
  library: Record<string, never> // grows: symbols, bitmaps, sounds
  scenes: Scene[]
}

/** Where editing happens: a frame of a layer of a scene. */
export type Loc = { scene: number; layer: number; frame: number }

export const newId = () => Math.random().toString(36).slice(2, 10)

export const emptyDoc = (): Doc => ({
  version: 1,
  width: 550,
  height: 400,
  fps: 12,
  background: '#ffffff',
  library: {},
  scenes: [
    {
      name: 'Scene 1',
      timeline: {
        layers: [
          { name: 'Layer 1', visible: true, locked: false, outline: false, kind: 'normal', keyframes: [{ index: 0, duration: 1, items: [] }] },
        ],
      },
    },
  ],
})

export const keyframeAt = (layer: Layer, frame: number) =>
  layer.keyframes.find((k) => frame >= k.index && frame < k.index + k.duration)

/** The raw-drawing paths on the keyframe at `loc` (empty if none). */
export function getPaths(doc: Doc, loc: Loc): Path[] {
  const kf = keyframeAt(doc.scenes[loc.scene].timeline.layers[loc.layer], loc.frame)
  return kf?.items.find((i) => i.type === 'shape')?.paths ?? []
}

/** Returns a new document with the raw-drawing paths at `loc` replaced. */
export function setPaths(doc: Doc, loc: Loc, paths: Path[]): Doc {
  const scene = doc.scenes[loc.scene]
  const layer = scene.timeline.layers[loc.layer]
  const kf = keyframeAt(layer, loc.frame)
  if (!kf) return doc
  const shape = kf.items.find((i) => i.type === 'shape')
  // Raw drawing always sits beneath the other items on a keyframe, as in Flash.
  const items: Item[] = shape
    ? kf.items.map((i) => (i === shape ? { ...shape, paths } : i))
    : [{ type: 'shape', id: newId(), paths }, ...kf.items]
  const keyframes = layer.keyframes.map((k) => (k === kf ? { ...kf, items } : k))
  const layers = scene.timeline.layers.map((l) => (l === layer ? { ...layer, keyframes } : l))
  const scenes = doc.scenes.map((s) => (s === scene ? { ...scene, timeline: { layers } } : s))
  return { ...doc, scenes }
}
