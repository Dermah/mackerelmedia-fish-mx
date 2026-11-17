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
  color?: string // outline colour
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

const arity: Record<string, number> = { M: 3, L: 3, Q: 5, C: 7, Z: 1 }

/** Parses and validates a .fish file. Throws an Error describing the first problem found. */
export function parseDoc(text: string): Doc {
  const bad = (why: string): never => {
    throw new Error('Not a valid Fish MX document (' + why + ').')
  }
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
  const list = (v: unknown, why: string): any[] => (Array.isArray(v) ? v : bad(why))
  let d: any
  try {
    d = JSON.parse(text)
  } catch {
    bad('not JSON')
  }
  if (d?.version !== 1) bad('unsupported version')
  if (!(d.width > 0) || !(d.height > 0) || !(d.fps > 0) || !num(d.width + d.height + d.fps)) bad('bad document size or frame rate')
  if (typeof d.background !== 'string' || !/^#[0-9a-f]{6}$/i.test(d.background)) bad('bad background colour')
  if (!list(d.scenes, 'no scenes').length) bad('no scenes')
  for (const s of d.scenes) {
    if (!list(s?.timeline?.layers, 'scene without layers').length) bad('scene without layers')
    for (const l of s.timeline.layers) {
      if (typeof l?.name !== 'string') bad('bad layer')
      let next = 0
      for (const k of list(l.keyframes, 'layer without keyframes')) {
        // keyframes must be contiguous spans from frame 0; the timeline operations rely on it
        if (k?.index !== next || !Number.isInteger(k.duration) || k.duration < 1) bad('bad keyframe')
        next += k.duration
        for (const item of list(k.items, 'bad keyframe')) {
          if (item?.type !== 'shape') bad('unknown item type')
          for (const p of list(item.paths, 'bad shape')) {
            if (typeof p?.id !== 'string') bad('bad path')
            for (const c of list(p.cmds, 'bad path'))
              if (!Array.isArray(c) || arity[c[0]] !== c.length || !c.slice(1).every(num)) bad('bad path command')
            if (p.fill !== undefined && typeof p.fill !== 'string') bad('bad fill')
            if (p.stroke !== undefined && (typeof p.stroke?.color !== 'string' || !(p.stroke.width > 0))) bad('bad stroke')
          }
        }
      }
    }
  }
  return d
}
