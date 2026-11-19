// The document model: plain JSON, immutable, saved as a .fish file.
import type { ColorEffect } from './color'
import { componentTypes, type ComponentType } from './components'
import type { Fill } from './fill'
import type { Matrix } from './matrix'
import { itemsAt, type Tween } from './tween'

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
export type Path = { id: string; cmds: Cmd[]; fill?: Fill; stroke?: Stroke }

// Raw drawing on a keyframe. Fills and outlines are separate paths, as in Flash,
// so a fill can be selected and dragged away from its outline.
export type Shape = { type: 'shape'; id: string; paths: Path[] }
/** Items held together and transformed as one; its contents are in the group's own coordinates. */
/** `pivot` on groups, instances and text: the transformation point (what Free Transform and tweens turn about), in the item's own coordinates. */
export type Group = { type: 'group'; id: string; matrix: Matrix; items: Item[]; pivot?: Point; locked?: boolean }
/** A placed copy of a library symbol. Graphic instances play in step with their parent timeline. */
export type Instance = { type: 'instance'; id: string; symbolId: string; matrix: Matrix; firstFrame?: number; effect?: ColorEffect; pivot?: Point; locked?: boolean; /** a button instance's `on (...)` actions */ script?: string; /** a component's parameters (see components.ts) */ params?: Record<string, string | number | boolean | string[]> }
/** Static text, top-left at the matrix origin. Lines are separated by newlines. */
export type TextAlign = 'left' | 'center' | 'right' | 'justify'
export type Text = {
  type: 'text'; id: string; matrix: Matrix; text: string; font: string; size: number; color: string; bold?: boolean; italic?: boolean; pivot?: Point; locked?: boolean
  align?: TextAlign
  /** Extra space between letters, in pixels (Text > Tracking). */
  tracking?: number
  /** A fixed-width block (made by dragging with the Text tool): lines wrap at this width. */
  width?: number
}
/** A placed imported image, top-left at the matrix origin, drawn at the bitmap's pixel size. */
export type BitmapItem = { type: 'bitmap'; id: string; bitmapId: string; matrix: Matrix; pivot?: Point; locked?: boolean }
export type Item = Shape | Group | Instance | Text | BitmapItem
/** An imported image in the Library, kept in the document as a data URL so files stay self-contained. */
export type Bitmap = {
  id: string; name: string; src: string; width: number; height: number
  /** Bitmap Properties: Allow Smoothing (default on); Compression, applied when publishing: Photo re-encodes as JPEG at `quality` (else the document's), Lossless keeps the original. */
  smoothing?: boolean; compression?: 'photo' | 'lossless'; quality?: number
}

export type SymbolKind = 'graphic' | 'movieclip' | 'button'
export type Sym = { id: string; name: string; kind: SymbolKind; timeline: Timeline; /** a UI component, drawn by code */ component?: ComponentType }

export type Keyframe = { index: number; duration: number; items: Item[]; tween?: Tween; /** frame label */ label?: string; /** shape hints a, b, c... (on both ends of a shape tween) */ hints?: Point[]; /** frame actions (ActionScript subset, see script.ts) */ script?: string; sound?: FrameSound }
/**
 * A sound started (or stopped) when its keyframe is reached. Stream keeps pace with the playhead: it plays
 * only while its frames do, from the point the playhead is at. `effect` shapes the volume of each channel
 * over time (Flash's Effect menu); 'custom' uses `envelope`, made in the Edit Envelope dialog.
 */
export type FrameSound = { id: string; sync: 'event' | 'start' | 'stop' | 'stream'; loops: number; effect?: SoundEffect; envelope?: EnvelopePoint[] }
export type SoundEffect = 'left' | 'right' | 'fadeLR' | 'fadeRL' | 'fadeIn' | 'fadeOut' | 'custom'
/** A volume point: at `t` seconds into the sound (loops included), left and right volume 0 to 1. */
export type EnvelopePoint = { t: number; l: number; r: number }
/** An imported sound in the Library, kept as a data URL. */
export type Sound = { id: string; name: string; src: string }
export type Layer = {
  name: string
  visible: boolean
  locked: boolean
  outline: boolean
  /** guide: shown only while editing (a motion guide when layers sit inside it); mask: its shapes show the layers inside it */
  kind: 'normal' | 'folder' | 'guide' | 'mask'
  color?: string // outline colour
  keyframes: Keyframe[] // none for a folder
  /** How many folders deep it sits: a layer belongs to the nearest folder above it one level up. */
  depth?: number
  /** A folder's contents are shown in the timeline (false: collapsed). */
  open?: boolean
}
export type Timeline = { layers: Layer[] } // layers[0] is the top layer
export type Scene = { name: string; timeline: Timeline }
export type Doc = {
  version: 1
  width: number
  height: number
  fps: number
  background: string
  library: Record<string, Sym> // grows: sounds
  bitmaps?: Record<string, Bitmap>
  sounds?: Record<string, Sound>
  scenes: Scene[]
  /** File > Publish Settings (all optional: the defaults publish an HTML page that fills the window). */
  publish?: PublishSettings
}
export type PublishSettings = {
  /** Which files Publish makes: the HTML page (default), the .fish document, an animated GIF, a PNG of the first frame. */
  formats?: { html?: boolean; fish?: boolean; gif?: boolean; png?: boolean }
  /** Size on the page: the movie's own (default), set pixels, or a percentage of the window. */
  dimensions?: 'match' | 'pixels' | 'percent'; width?: number; height?: number
  /** Paused at Start: waits for a click. Loop (default on): back to frame 1 after the last. */
  paused?: boolean; loop?: boolean
  /** Fitting the movie to its box: Show All (default, letterboxed), No Border (fills, cropping), Exact Fit (stretches). */
  scale?: 'showAll' | 'noBorder' | 'exactFit'
  /** JPEG quality for bitmaps with Photo compression (default 80). */
  quality?: number
  title?: string
}

/**
 * Where editing happens: a frame of a layer of a timeline. The timeline is a scene's, or a
 * symbol's when `symbol` is set (edit in place). `groups` descends into nested groups on that
 * keyframe. `matrix` maps the container's coordinates to the stage, for drawing it in place.
 */
export type Loc = { scene: number; layer: number; frame: number; symbol?: string; groups?: string[]; matrix?: Matrix; isolated?: boolean; /** the group or instance entered to get here */ via?: string }

export const newId = () => Math.random().toString(36).slice(2, 10)

export const newLayer = (name: string, duration = 1, items: Item[] = []): Layer => ({
  name,
  visible: true,
  locked: false,
  outline: false,
  kind: 'normal',
  keyframes: [{ index: 0, duration, items }],
})

export const emptyDoc = (): Doc => ({
  version: 1,
  width: 550,
  height: 400,
  fps: 12,
  background: '#ffffff',
  library: {},
  scenes: [{ name: 'Scene 1', timeline: { layers: [newLayer('Layer 1')] } }],
})

export const keyframeAt = (layer: Layer | undefined, frame: number) =>
  layer?.keyframes.find((k) => frame >= k.index && frame < k.index + k.duration)

export const timelineOf = (doc: Doc, at: Loc): Timeline | undefined =>
  at.symbol ? doc.library[at.symbol]?.timeline : doc.scenes[at.scene]?.timeline

export function setTimeline(doc: Doc, at: Loc, timeline: Timeline): Doc {
  if (at.symbol) return { ...doc, library: { ...doc.library, [at.symbol]: { ...doc.library[at.symbol], timeline } } }
  return { ...doc, scenes: doc.scenes.map((s, i) => (i === at.scene ? { ...s, timeline } : s)) }
}

/** The items of the container being edited, or undefined if it no longer exists. */
export function getItems(doc: Doc, loc: Loc): Item[] | undefined {
  const layer = timelineOf(doc, loc)?.layers[loc.layer]
  const kf = keyframeAt(layer, loc.frame)
  let items = kf && itemsAt(layer!, kf, loc.frame) // mid-tween: where the tween has carried them
  for (const id of loc.groups ?? []) {
    const g = items?.find((i) => i.id === id)
    items = g?.type === 'group' ? g.items : undefined
  }
  return items
}

/** Returns a new document with the items of the container at `loc` replaced. */
export function setItems(doc: Doc, loc: Loc, items: Item[]): Doc {
  const timeline = timelineOf(doc, loc)
  const layer = timeline?.layers[loc.layer]
  const kf = keyframeAt(layer, loc.frame)
  if (!timeline || !layer || !kf || !getItems(doc, loc)) return doc
  const rebuild = (list: Item[], groups: string[]): Item[] =>
    groups.length ? list.map((i) => (i.id === groups[0] && i.type === 'group' ? { ...i, items: rebuild(i.items, groups.slice(1)) } : i)) : items
  // Editing part-way through a tween makes a keyframe there that carries on tweening, as in later Flash versions.
  const split = !!kf.tween && loc.frame > kf.index
  const keyframes = layer.keyframes.flatMap((k) =>
    k !== kf ? [k]
    : split ? [{ ...kf, duration: loc.frame - kf.index }, { index: loc.frame, duration: kf.index + kf.duration - loc.frame, tween: kf.tween, items: rebuild(itemsAt(layer, kf, loc.frame), loc.groups ?? []) }]
    : [{ ...kf, items: rebuild(kf.items, loc.groups ?? []) }])
  return setTimeline(doc, loc, { layers: timeline.layers.map((l) => (l === layer ? { ...layer, keyframes } : l)) })
}

const isShape = (i: Item): i is Shape => i.type === 'shape'

/** The raw-drawing paths in the container at `loc` (empty if none). */
export const getPaths = (doc: Doc, loc: Loc): Path[] => getItems(doc, loc)?.find(isShape)?.paths ?? []

/** Returns a new document with the raw-drawing paths at `loc` replaced. */
export function setPaths(doc: Doc, loc: Loc, paths: Path[]): Doc {
  const items = getItems(doc, loc)
  if (!items) return doc
  // Raw drawing always sits beneath the other items in a container, as in Flash.
  return setItems(doc, loc, items.some(isShape) ? items.map((i) => (isShape(i) ? { ...i, paths } : i)) : [{ type: 'shape', id: newId(), paths }, ...items])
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
  const library = d.library && typeof d.library === 'object' && !Array.isArray(d.library) ? d.library : bad('bad library')
  const pub = d.publish
  if (pub !== undefined && (typeof pub !== 'object' || pub === null || Array.isArray(pub) ||
    (pub.formats !== undefined && (typeof pub.formats !== 'object' || !Object.values(pub.formats ?? {}).every((v) => typeof v === 'boolean'))) ||
    (pub.dimensions !== undefined && !['match', 'pixels', 'percent'].includes(pub.dimensions)) || (pub.scale !== undefined && !['showAll', 'noBorder', 'exactFit'].includes(pub.scale)) ||
    [pub.width, pub.height, pub.quality].some((n) => n !== undefined && !(num(n) && n >= 0 && n <= 10000)) ||
    [pub.paused, pub.loop].some((b) => b !== undefined && typeof b !== 'boolean') || (pub.title !== undefined && typeof pub.title !== 'string'))) bad('bad publish settings')
  const bitmaps = d.bitmaps === undefined ? {} : d.bitmaps && typeof d.bitmaps === 'object' && !Array.isArray(d.bitmaps) ? d.bitmaps : bad('bad bitmaps')
  const sounds = d.sounds === undefined ? {} : d.sounds && typeof d.sounds === 'object' && !Array.isArray(d.sounds) ? d.sounds : bad('bad sounds')
  for (const [id, s] of Object.entries<any>(sounds))
    if (s?.id !== id || typeof s.name !== 'string' || typeof s.src !== 'string' || !/^data:audio\/[\w.+-]+;base64,[A-Za-z0-9+/=]*$/.test(s.src)) bad('bad sound')
  for (const [id, b] of Object.entries<any>(bitmaps))
    // only embedded images: a web address would be fetched just by opening the file
    if (b?.id !== id || typeof b.name !== 'string' || typeof b.src !== 'string' || !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]*$/.test(b.src) || !(b.width > 0) || !(b.height > 0) || !num(b.width + b.height)) bad('bad bitmap')
    else if ((b.smoothing !== undefined && typeof b.smoothing !== 'boolean') || (b.compression !== undefined && !['photo', 'lossless'].includes(b.compression)) || (b.quality !== undefined && !(num(b.quality) && b.quality >= 0 && b.quality <= 100))) bad('bad bitmap properties')

  const checkItems = (items: unknown, depth: number) => {
    if (depth > 32) bad('groups nested too deeply')
    for (const item of list(items, 'bad keyframe')) {
      if (typeof item?.id !== 'string') bad('bad item')
      if (item.type === 'shape') {
        for (const p of list(item.paths, 'bad shape')) {
          if (typeof p?.id !== 'string') bad('bad path')
          for (const c of list(p.cmds, 'bad path')) if (!Array.isArray(c) || arity[c[0]] !== c.length || !c.slice(1).every(num)) bad('bad path command')
          const f = p.fill
          const color = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)
          if (f !== undefined && typeof f !== 'string' && !(f?.kind === 'bitmap' && typeof f.bitmapId === 'string' && Array.isArray(f.matrix) && f.matrix.length === 6 && f.matrix.every(num)) && !(
            ['linear', 'radial'].includes(f?.kind) && Array.isArray(f.matrix) && f.matrix.length === 6 && f.matrix.every(num) &&
            Array.isArray(f.stops) && f.stops.length >= 1 && f.stops.length <= 16 && f.stops.every((s: any) => num(s?.at) && color(s.color))
          )) bad('bad fill')
          if (p.stroke !== undefined && (typeof p.stroke?.color !== 'string' || !(p.stroke.width > 0))) bad('bad stroke')
        }
        continue
      }
      if (!Array.isArray(item.matrix) || item.matrix.length !== 6 || !item.matrix.every(num)) bad('bad transform')
      if (item.pivot !== undefined && !(num(item.pivot?.x) && num(item.pivot?.y))) bad('bad transformation point')
      if (item.locked !== undefined && typeof item.locked !== 'boolean') bad('bad lock')
      if (item.type === 'group') checkItems(item.items, depth + 1)
      else if (item.type === 'text') {
        if (typeof item.text !== 'string' || typeof item.font !== 'string' || !(item.size > 0) || typeof item.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(item.color)) bad('bad text')
        if ((item.align !== undefined && !['left', 'center', 'right', 'justify'].includes(item.align)) || (item.tracking !== undefined && !num(item.tracking))) bad('bad text')
      }
      else if (item.type === 'instance') {
        if (!Object.hasOwn(library, item.symbolId)) bad('instance of a missing symbol')
        if (item.script !== undefined && typeof item.script !== 'string') bad('bad button actions')
        if (item.params !== undefined && (typeof item.params !== 'object' || item.params === null || Array.isArray(item.params) ||
          !Object.values(item.params).every((v: any) => ['string', 'number', 'boolean'].includes(typeof v) || (Array.isArray(v) && v.every((x: any) => typeof x === 'string'))))) bad('bad component parameters')
        const e = item.effect
        const hex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
        if (e !== undefined && !(['brightness', 'alpha'].includes(e?.kind) ? num(e.amount) : e?.kind === 'tint' ? num(e.amount) && hex(e.color) : e?.kind === 'advanced' && Array.isArray(e.ct) && e.ct.length === 8 && e.ct.every(num))) bad('bad colour effect')
      } else if (item.type === 'bitmap') {
        if (!Object.hasOwn(bitmaps, item.bitmapId)) bad('missing bitmap')
      } else bad('unknown item type')
    }
  }
  const checkTimeline = (t: any, why: string) => {
    if (!list(t?.layers, why).length) bad(why)
    for (const l of t.layers) {
      if (typeof l?.name !== 'string' || !['normal', 'folder', 'guide', 'mask', undefined].includes(l.kind)) bad('bad layer')
      if ((l.depth !== undefined && !(Number.isInteger(l.depth) && l.depth >= 0 && l.depth < 64)) || (l.open !== undefined && typeof l.open !== 'boolean')) bad('bad layer')
      if (l.kind === 'folder' && l.keyframes?.length) bad('folder with frames')
      let next = 0
      for (const k of list(l.keyframes, 'layer without keyframes')) {
        // keyframes must be contiguous spans from frame 0; the timeline operations rely on it
        if (k?.index !== next || !Number.isInteger(k.duration) || k.duration < 1) bad('bad keyframe')
        next += k.duration
        checkItems(k.items, 0)
        if (k.label !== undefined && typeof k.label !== 'string') bad('bad frame label')
        if (k.script !== undefined && typeof k.script !== 'string') bad('bad frame actions')
        // a sound missing from the document (say, in a pasted symbol) just doesn't play
        if (k.sound !== undefined && (typeof k.sound?.id !== 'string' || !['event', 'start', 'stop', 'stream'].includes(k.sound.sync) || !(Number.isInteger(k.sound.loops) && k.sound.loops >= 0 && k.sound.loops <= 999))) bad('bad frame sound')
        if (k.sound?.effect !== undefined && !['left', 'right', 'fadeLR', 'fadeRL', 'fadeIn', 'fadeOut', 'custom'].includes(k.sound.effect)) bad('bad sound effect')
        if (k.sound?.envelope !== undefined && !(Array.isArray(k.sound.envelope) && k.sound.envelope.length <= 8 && k.sound.envelope.every((p: any) => num(p?.t) && p.t >= 0 && [p.l, p.r].every((v) => num(v) && v >= 0 && v <= 1)))) bad('bad sound envelope')
        if (k.hints !== undefined && !(Array.isArray(k.hints) && k.hints.length <= 26 && k.hints.every((p: any) => num(p?.x) && num(p?.y)))) bad('bad shape hints')
        const t = k.tween
        if (t !== undefined && (!['motion', 'shape'].includes(t?.kind) || (t.blend !== undefined && !['distributive', 'angular'].includes(t.blend)) || !num(t.ease) || !num(t.times) || !['auto', 'none', 'cw', 'ccw'].includes(t.rotate) || typeof t.scale !== 'boolean')) bad('bad tween')
      }
    }
  }
  if (!list(d.scenes, 'no scenes').length) bad('no scenes')
  for (const s of d.scenes) checkTimeline(s?.timeline, 'scene without layers')
  for (const [id, sym] of Object.entries<any>(library)) {
    if (sym?.id !== id || typeof sym.name !== 'string' || !['graphic', 'movieclip', 'button'].includes(sym.kind)) bad('bad symbol')
    if (sym.component !== undefined && !componentTypes.includes(sym.component)) bad('bad component')
    checkTimeline(sym.timeline, 'symbol without layers')
  }
  return d
}
