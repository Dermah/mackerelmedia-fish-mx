import { bounds, union } from './geom'
import { textSize } from './text'
import { componentSize } from './components'
import { transformFill } from './fill'
import { identity, multiply, scaleOf, transformCmds, transformRect, translation, type Matrix } from './matrix'
import { getItems, keyframeAt, newId, newLayer, setItems, type Cmd, type Doc, type Group, type Instance, type Item, type Loc, type Path, type Rect, type Shape, type SymbolKind, type Timeline } from './model'

// Operations on the items in one container (a keyframe or a group). A selection is a set of
// ids: raw paths and whole items (groups, instances) can be selected together.

const isShape = (i: Item): i is Shape => i.type === 'shape'
export const hasArt = (items: Item[]) => items.some((i) => !isShape(i) || i.paths.length > 0)

const copyItem = (i: Item): Item =>
  isShape(i) ? { ...i, id: newId(), paths: i.paths.map((p) => ({ ...p, id: newId() })) }
  : i.type === 'group' ? { ...i, id: newId(), items: i.items.map(copyItem) }
  : { ...i, id: newId() }
/** Deep copy with fresh ids, so the copy can be selected and edited independently. */
export const copyItems = (items: Item[]): Item[] => items.map(copyItem)
/** Deep copy of a timeline with fresh item ids. */
export const copyTimeline = (t: Timeline): Timeline => ({ layers: t.layers.map((l) => ({ ...l, keyframes: l.keyframes.map((k) => ({ ...k, items: copyItems(k.items) })) })) })

/** Rewrites the selected paths and items; returning null from a callback deletes that one. */
export function mapSelection(
  items: Item[],
  sel: Set<string>,
  onPath: (p: Path) => Path | null,
  onItem: (i: Exclude<Item, Shape>) => Item | null,
): Item[] {
  return items.flatMap((i): Item[] => {
    if (isShape(i)) return [{ ...i, paths: i.paths.flatMap((p) => (sel.has(p.id) ? (onPath(p) ?? []) : [p])) }]
    if (!sel.has(i.id)) return [i]
    const out = onItem(i)
    return out ? [out] : []
  })
}

export const transformSelection = (items: Item[], sel: Set<string>, m: Matrix) =>
  mapSelection(items, sel, (p) => ({ ...p, cmds: transformCmds(p.cmds, m), ...(p.fill && { fill: transformFill(p.fill, m) }) }), (i) => ({ ...i, matrix: multiply(m, i.matrix) }))
export const deleteSelection = (items: Item[], sel: Set<string>) => mapSelection(items, sel, () => null, () => null)

const unite = (rects: (Rect | null)[]) => rects.filter((r): r is Rect => !!r).reduce<Rect | null>((a, b) => (a ? union(a, b) : b), null)
const timelineItems = (t: Timeline, frame: number) => [...t.layers].reverse().flatMap((l) => keyframeAt(l, frame)?.items ?? [])

/** Bounding box of an item in its container's coordinates (first frame, for symbols). Null if empty. */
export function itemBounds(doc: Doc, item: Item, depth = 0): Rect | null {
  if (isShape(item)) return unite(item.paths.map((p) => bounds(p.cmds)))
  if (item.type === 'text') return transformRect({ x: 0, y: 0, ...textSize(item) }, item.matrix)
  if (item.type === 'bitmap') {
    const b = doc.bitmaps?.[item.bitmapId]
    return b ? transformRect({ x: 0, y: 0, w: b.width, h: b.height }, item.matrix) : null
  }
  const sym = item.type === 'instance' ? doc.library[item.symbolId] : null
  if (sym?.component) return transformRect({ x: 0, y: 0, ...componentSize[sym.component] }, item.matrix)
  const inner = item.type === 'group' ? item.items : sym && depth < 12 ? timelineItems(sym.timeline, 0) : []
  const box = unite(inner.map((i) => itemBounds(doc, i, depth + 1)))
  return box && transformRect(box, item.matrix)
}

export const selectionBounds = (doc: Doc, items: Item[], sel: Set<string>): Rect | null =>
  unite(items.flatMap((i) => (isShape(i) ? i.paths.filter((p) => sel.has(p.id)).map((p) => bounds(p.cmds)) : sel.has(i.id) ? [itemBounds(doc, i)] : [])))

/** Wraps the selection in a new group on top of the container. Null if nothing is selected. */
export function groupSelection(items: Item[], sel: Set<string>): { items: Item[]; group: Group } | null {
  const paths = items.find(isShape)?.paths.filter((p) => sel.has(p.id)) ?? []
  const picked = items.filter((i) => !isShape(i) && sel.has(i.id))
  if (!paths.length && !picked.length) return null
  const shape: Item[] = paths.length ? [{ type: 'shape', id: newId(), paths }] : []
  const group: Group = { type: 'group', id: newId(), matrix: identity, items: [...shape, ...picked] }
  return { items: [...deleteSelection(items, sel), group], group }
}

/**
 * Releases the contents of the selected groups (and instances, for Break Apart) into the
 * container, with their transform baked in. Returns the ids to select afterwards.
 */
export function breakApart(doc: Doc, items: Item[], sel: Set<string>, instances: boolean): { items: Item[]; released: Set<string> } {
  const released = new Set<string>()
  const paths: Path[] = []
  const rest: Item[] = []
  for (const item of items) {
    if (isShape(item)) continue
    const bmp = item.type === 'bitmap' && instances && sel.has(item.id) && doc.bitmaps?.[item.bitmapId]
    if (bmp && item.type === 'bitmap') {
      // a bitmap breaks apart into a rectangle filled with itself, which the Magic Wand and Eraser can then cut
      const box: Cmd[] = [['M', 0, 0], ['L', bmp.width, 0], ['L', bmp.width, bmp.height], ['L', 0, bmp.height], ['Z']]
      const id = newId()
      paths.push({ id, cmds: transformCmds(box, item.matrix), fill: { kind: 'bitmap', bitmapId: item.bitmapId, matrix: item.matrix } })
      released.add(id)
      continue
    }
    const sym = item.type === 'instance' && instances ? doc.library[item.symbolId] : null
    const inner = !sel.has(item.id) ? null : item.type === 'group' ? item.items : sym ? copyItems(timelineItems(sym.timeline, 0)) : null
    if (!inner) {
      rest.push(item)
      continue
    }
    for (const child of inner) {
      if (isShape(child)) {
        for (const p of child.paths) {
          const stroke = p.stroke && { ...p.stroke, width: p.stroke.width * scaleOf(item.matrix) }
          paths.push({ ...p, cmds: transformCmds(p.cmds, item.matrix), stroke, ...(p.fill && { fill: transformFill(p.fill, item.matrix) }) })
          released.add(p.id)
        }
      } else {
        rest.push({ ...child, matrix: multiply(item.matrix, child.matrix) })
        released.add(child.id)
      }
    }
  }
  const shape = items.find(isShape)
  const raw: Item[] = shape || paths.length ? [{ type: 'shape', id: shape?.id ?? newId(), paths: [...(shape?.paths ?? []), ...paths] }] : []
  return { items: [...raw, ...rest], released }
}

/** Convert to Symbol: moves the selection into a new library symbol and leaves an instance in its place. */
/** `reg` places the registration point (what the instance turns and scales about) as a fraction of the selection's box: 0,0 is its top-left, 0.5,0.5 its centre. */
export function convertToSymbol(doc: Doc, loc: Loc, sel: Set<string>, name: string, kind: SymbolKind, reg = { x: 0, y: 0 }): { doc: Doc; instance: Instance } | null {
  const grouped = groupSelection(getItems(doc, loc) ?? [], sel)
  const box = grouped && itemBounds(doc, grouped.group)
  if (!grouped || !box) return null
  const o = { x: box.x + reg.x * box.w, y: box.y + reg.y * box.h }
  const toSymbol = translation(-o.x, -o.y)
  const content = transformSelection(grouped.group.items, new Set(grouped.group.items.flatMap((i) => (isShape(i) ? i.paths.map((p) => p.id) : [i.id]))), toSymbol)
  const id = newId()
  const instance: Instance = { type: 'instance', id: newId(), symbolId: id, matrix: translation(o.x, o.y) }
  const library = { ...doc.library, [id]: { id, name, kind, timeline: { layers: [newLayer('Layer 1', 1, content)] } } }
  return { doc: setItems({ ...doc, library }, loc, [...grouped.items.slice(0, -1), instance]), instance }
}

const eachInstance = (items: Item[], fn: (i: Instance) => void): void =>
  items.forEach((i) => (i.type === 'instance' ? fn(i) : i.type === 'group' ? eachInstance(i.items, fn) : undefined))
const instancesIn = (t: Timeline) => {
  const out: Instance[] = []
  for (const l of t.layers) for (const k of l.keyframes) eachInstance(k.items, (i) => out.push(i))
  return out
}

/** How many instances of a symbol exist anywhere in the document. */
export const symbolUses = (doc: Doc, id: string) =>
  [...doc.scenes.map((s) => s.timeline), ...Object.values(doc.library).map((s) => s.timeline)]
    .flatMap(instancesIn)
    .filter((i) => i.symbolId === id).length

/** Whether placing symbol `id` inside symbol `inside` would make a symbol contain itself. */
export function wouldNest(doc: Doc, id: string, inside: string | undefined, depth = 0): boolean {
  if (!inside) return false
  if (id === inside) return true
  const sym = doc.library[id]
  return !!sym && depth < 32 && instancesIn(sym.timeline).some((i) => wouldNest(doc, i.symbolId, inside, depth + 1))
}

export type ArrangeHow = 'front' | 'forward' | 'backward' | 'back'
/** Modify > Arrange: moves the selected groups, instances and text up or down the stacking order. Raw drawing stays beneath them. */
export function arrange(items: Item[], sel: Set<string>, how: ArrangeHow): Item[] {
  const picked = (i: Item) => sel.has(i.id)
  const rest = items.filter((i) => !isShape(i))
  let out = rest
  if (how === 'front') out = [...rest.filter((i) => !picked(i)), ...rest.filter(picked)]
  else if (how === 'back') out = [...rest.filter(picked), ...rest.filter((i) => !picked(i))]
  else {
    out = [...rest]
    const step = how === 'forward' ? 1 : -1
    const at = out.flatMap((i, n) => (picked(i) ? [n] : []))
    // step past one unselected neighbour each; the item nearest the end goes first so a block keeps its order
    for (const n of step > 0 ? at.reverse() : at) {
      const m = n + step
      if (m >= 0 && m < out.length && !picked(out[m])) [out[n], out[m]] = [out[m], out[n]]
    }
  }
  return [...items.filter(isShape), ...out]
}

/** The symbols `items` use, directly or inside other symbols. */
export function usedSymbols(doc: Doc, items: Item[]): Doc['library'] {
  const out: Doc['library'] = {}
  const visit = (list: Item[]) =>
    eachInstance(list, (i) => {
      const sym = doc.library[i.symbolId]
      if (!sym || out[sym.id]) return
      out[sym.id] = sym
      for (const l of sym.timeline.layers) for (const k of l.keyframes) visit(k.items)
    })
  visit(items)
  return out
}
/** The bitmaps `items` use, directly or inside groups and the symbols they use. */
export function usedBitmaps(doc: Doc, items: Item[]): NonNullable<Doc['bitmaps']> {
  const out: NonNullable<Doc['bitmaps']> = {}
  const visit = (list: Item[]): void =>
    list.forEach((i) => {
      const ids = i.type === 'bitmap' ? [i.bitmapId] : i.type === 'shape' ? i.paths.flatMap((p) => (typeof p.fill === 'object' && p.fill.kind === 'bitmap' ? [p.fill.bitmapId] : [])) : []
      for (const id of ids) if (doc.bitmaps?.[id]) out[id] = doc.bitmaps[id]
      if (i.type === 'group') visit(i.items)
    })
  visit(items)
  for (const s of Object.values(usedSymbols(doc, items))) for (const l of s.timeline.layers) for (const k of l.keyframes) visit(k.items)
  return out
}
/** How many times a bitmap is placed anywhere in the document. */
export const bitmapUses = (doc: Doc, id: string) => {
  let n = 0
  const visit = (list: Item[]): void =>
    list.forEach((i) => (i.type === 'group' ? visit(i.items) : i.type === 'bitmap' ? i.bitmapId === id && n++ : i.type === 'shape' && (n += i.paths.filter((p) => typeof p.fill === 'object' && p.fill.kind === 'bitmap' && p.fill.bitmapId === id).length)))
  for (const t of [...doc.scenes.map((s) => s.timeline), ...Object.values(doc.library).map((s) => s.timeline)]) for (const l of t.layers) for (const k of l.keyframes) visit(k.items)
  return n
}
/** Copied items as a small document of their own (plus the symbols and bitmaps they use), for the system clipboard. */
export const clipDoc = (doc: Doc, items: Item[]): Doc => ({
  ...doc,
  library: usedSymbols(doc, items),
  bitmaps: usedBitmaps(doc, items),
  // the sounds on the used symbols' keyframes
  sounds: Object.fromEntries(Object.values(usedSymbols(doc, items)).flatMap((s) => s.timeline.layers.flatMap((l) => l.keyframes.flatMap((k) => (k.sound && doc.sounds?.[k.sound.id] ? [[k.sound.id, doc.sounds[k.sound.id]]] : []))))),
  scenes: [{ name: 'Clipboard', timeline: { layers: [newLayer('Layer 1', 1, items)] } }],
})
