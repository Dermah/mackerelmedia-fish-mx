import { expect, test } from 'vitest'
import { rectCmds } from './geom'
import { arrange, breakApart, convertToSymbol, deleteSelection, groupSelection, itemBounds, selectionBounds, symbolUses, transformSelection, wouldNest } from './items'
import { apply, identity, invert, multiply, rotateAbout, scaleAbout, skewAbout, translation, type Matrix } from './matrix'
import { emptyDoc, getItems, getPaths, parseDoc, setItems, setPaths, type Item, type Loc } from './model'

const loc: Loc = { scene: 0, layer: 0, frame: 0 }
const rect = (id: string, x: number, y: number) => ({ id, cmds: rectCmds({ x, y }, { x: x + 10, y: y + 10 }), fill: '#f00' })
const start = () => setPaths(emptyDoc(), loc, [rect('a', 0, 0), rect('b', 20, 0), rect('c', 40, 0)])
const near = (p: { x: number; y: number }, x: number, y: number) => (expect(p.x).toBeCloseTo(x), expect(p.y).toBeCloseTo(y))

test('matrices compose, invert, and transform about a point', () => {
  const m = multiply(translation(5, 5), scaleAbout(2, 3, { x: 1, y: 1 }))
  near(apply(m, { x: 1, y: 1 }), 6, 6)
  near(apply(m, { x: 2, y: 2 }), 8, 9)
  near(apply(invert(m), apply(m, { x: 7, y: -3 })), 7, -3)
  near(apply(rotateAbout(Math.PI / 2, { x: 10, y: 10 }), { x: 20, y: 10 }), 10, 20)
  near(apply(skewAbout(0.5, 0, { x: 0, y: 10 }), { x: 0, y: 0 }), -5, 0)
})

test('group then ungroup gives back the same artwork', () => {
  const d = start()
  const g = groupSelection(getItems(d, loc)!, new Set(['a', 'b']))!
  expect(g.items.map((i) => i.type)).toEqual(['shape', 'group'])
  expect(getPaths(setItems(d, loc, g.items), loc).map((p) => p.id)).toEqual(['c'])
  expect(itemBounds(d, g.group)).toEqual({ x: 0, y: 0, w: 30, h: 10 })
  expect(groupSelection(getItems(d, loc)!, new Set())).toBeNull()

  // move and scale the group, then release it: the transform is baked into the paths
  const moved = transformSelection(g.items, new Set([g.group.id]), multiply(translation(100, 0), scaleAbout(2, 2, { x: 0, y: 0 })))
  const out = breakApart(d, moved, new Set([g.group.id]), false)
  expect(out.items.map((i) => i.type)).toEqual(['shape'])
  expect([...out.released].sort()).toEqual(['a', 'b'])
  expect(selectionBounds(d, out.items, out.released)).toEqual({ x: 100, y: 0, w: 60, h: 20 })
})

test('editing inside a nested group reaches the right container', () => {
  const d0 = start()
  const g = groupSelection(getItems(d0, loc)!, new Set(['a']))!
  const d = setItems(d0, loc, g.items)
  const inside: Loc = { ...loc, groups: [g.group.id] }
  expect(getPaths(d, inside).map((p) => p.id)).toEqual(['a'])
  const edited = setPaths(d, inside, [])
  expect(getPaths(edited, inside)).toEqual([])
  expect(getPaths(edited, loc).map((p) => p.id)).toEqual(['b', 'c']) // outer container untouched
  expect(getItems(d, { ...loc, groups: ['gone'] })).toBeUndefined()
  expect(setItems(d, { ...loc, groups: ['gone'] }, [])).toBe(d)
})

test('convert to symbol leaves an instance in place and the artwork in the library', () => {
  const d = setPaths(emptyDoc(), loc, [rect('a', 30, 40), rect('c', 100, 100)])
  const made = convertToSymbol(d, loc, new Set(['a']), 'Symbol 1', 'movieclip')!
  const sym = made.doc.library[made.instance.symbolId]
  expect(sym.name).toBe('Symbol 1')
  expect(itemBounds(made.doc, sym.timeline.layers[0].keyframes[0].items[0])).toEqual({ x: 0, y: 0, w: 10, h: 10 }) // registration at top-left
  expect(itemBounds(made.doc, made.instance)).toEqual({ x: 30, y: 40, w: 10, h: 10 }) // looks unmoved on stage
  expect(getPaths(made.doc, loc).map((p) => p.id)).toEqual(['c'])
  expect(symbolUses(made.doc, sym.id)).toBe(1)
  expect(parseDoc(JSON.stringify(made.doc))).toEqual(made.doc)

  // editing in place: the symbol's own timeline is the container
  const inSymbol: Loc = { ...loc, symbol: sym.id }
  expect(getPaths(made.doc, inSymbol)).toHaveLength(1)
  expect(getPaths(setPaths(made.doc, inSymbol, []), inSymbol)).toEqual([])

  // break apart puts a copy of the artwork back, in place
  const broken = breakApart(made.doc, getItems(made.doc, loc)!, new Set([made.instance.id]), true)
  expect(selectionBounds(made.doc, broken.items, broken.released)).toEqual({ x: 30, y: 40, w: 10, h: 10 })
  expect(breakApart(made.doc, getItems(made.doc, loc)!, new Set([made.instance.id]), false).released.size).toBe(0) // Ungroup ignores instances

  expect(wouldNest(made.doc, sym.id, sym.id)).toBe(true)
  expect(wouldNest(made.doc, sym.id, undefined)).toBe(false)
  const items: Item[] = deleteSelection(getItems(made.doc, loc)!, new Set([made.instance.id]))
  expect(symbolUses(setItems(made.doc, loc, items), sym.id)).toBe(0)
})

test('parseDoc rejects instances of symbols that are not in the library', () => {
  const made = convertToSymbol(start(), loc, new Set(['a']), 'S', 'graphic')!
  expect(() => parseDoc(JSON.stringify({ ...made.doc, library: {} }))).toThrow(/missing symbol/)
  expect(() => parseDoc(JSON.stringify(made.doc).replace('"matrix":[1,', '"matrix":["x",'))).toThrow(/transform/)
})

test('arrange moves items up and down the stack; raw drawing stays beneath', () => {
  const g = (id: string) => ({ type: 'group' as const, id, matrix: [1, 0, 0, 1, 0, 0] as Matrix, items: [] })
  const list: Item[] = [{ type: 'shape', id: 's', paths: [] }, g('a'), g('b'), g('c')]
  const ids = (l: Item[]) => l.map((i) => i.id).join('')
  expect(ids(arrange(list, new Set(['a']), 'front'))).toBe('sbca')
  expect(ids(arrange(list, new Set(['c']), 'back'))).toBe('scab')
  expect(ids(arrange(list, new Set(['a', 'b']), 'forward'))).toBe('scab')
  expect(ids(arrange(list, new Set(['c']), 'backward'))).toBe('sacb')
  expect(ids(arrange(list, new Set(['a']), 'backward'))).toBe('sabc')
})

test('Convert to Symbol puts the registration point where asked', () => {
  const d = setItems(emptyDoc(), { scene: 0, layer: 0, frame: 0 }, [{ type: 'shape', id: 's', paths: [{ id: 'a', cmds: rectCmds({ x: 10, y: 20 }, { x: 50, y: 60 }), fill: '#f00' }] }])
  const made = convertToSymbol(d, { scene: 0, layer: 0, frame: 0 }, new Set(['a']), 'S', 'graphic', { x: 0.5, y: 0.5 })!
  expect(made.instance.matrix).toEqual(translation(30, 40))
  expect(itemBounds(made.doc, { ...made.instance, matrix: identity })).toEqual({ x: -20, y: -20, w: 40, h: 40 })
})

test('clipboard documents carry the symbols their items use, nested ones too, and parse back', async () => {
  const { clipDoc, usedSymbols } = await import('./items')
  const { emptyDoc, newLayer, parseDoc } = await import('./model')
  const inner = { type: 'instance' as const, id: 'i2', symbolId: 'b', matrix: identity }
  const d = {
    ...emptyDoc(),
    library: {
      a: { id: 'a', name: 'A', kind: 'graphic' as const, timeline: { layers: [newLayer('L', 1, [inner])] } },
      b: { id: 'b', name: 'B', kind: 'graphic' as const, timeline: { layers: [newLayer('L')] } },
      c: { id: 'c', name: 'C', kind: 'graphic' as const, timeline: { layers: [newLayer('L')] } },
    },
  }
  const items = [{ type: 'instance' as const, id: 'i1', symbolId: 'a', matrix: identity }]
  expect(Object.keys(usedSymbols(d, items)).sort()).toEqual(['a', 'b'])
  const back = parseDoc(JSON.stringify(clipDoc(d, items)))
  expect(back.scenes[0].timeline.layers[0].keyframes[0].items).toEqual(items)
  expect(Object.keys(back.library).sort()).toEqual(['a', 'b'])
})
