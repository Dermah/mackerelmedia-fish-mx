import { expect, test } from 'vitest'
import { outlineCmds, traceMask } from './trace'

test('tracing a mask finds its outer edge and its holes', () => {
  // a 4x4 block with a 2x2 hole in the middle
  const mask = (x: number, y: number) => !(x >= 1 && x <= 2 && y >= 1 && y <= 2)
  const loops = traceMask(mask, 4, 4)
  expect(loops.length).toBe(2)
  const cmds = outlineCmds(loops, 0.1, (p) => p)
  expect(cmds.filter((c) => c[0] === 'M').length).toBe(2)
  expect(cmds.filter((c) => c[0] === 'L').length).toBe(6) // two squares: 4 corners each
  const corners = (i: number) => cmds.slice(i * 5, i * 5 + 4).map((c) => `${c[1]},${c[2]}`).sort()
  expect([corners(0), corners(1)].sort()).toEqual([['0,0', '0,4', '4,0', '4,4'], ['1,1', '1,3', '3,1', '3,3']].sort())
})

test('Trace Bitmap groups close colours, folds specks into their surroundings, and outlines each colour', async () => {
  const { traceColors } = await import('./trace')
  const w = 20, h = 10
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const left = x < 10
      px.set(left ? [250, 0, 0, 255] : [0, 0, 250, 255], i)
      if (left && x % 2) px[i] = 240 // near-red: same colour at threshold 30
      if (x === 15 && y === 5) px.set([0, 255, 0, 255], i) // a one-pixel speck
    }
  const out = traceColors(px, w, h, 30, 4)
  expect(out.map((c) => c.color)).toEqual(['#f5' + '0000', '#0000fa'])
  expect(out.map((c) => c.loops.length)).toEqual([1, 1]) // the speck joined the blue
  expect(traceColors(px, w, h, 30, 1).length).toBe(3)
})

test('Magic Wand takes the joined pixels of a similar colour', async () => {
  const { wandMask } = await import('./trace')
  // 4x2: red red blue red / red red red red  -> the blue pixel splits nothing; red is all joined but blue
  const px = [[255, 0, 0], [250, 0, 0], [0, 0, 255], [255, 0, 0], [255, 0, 0], [255, 0, 0], [255, 0, 0], [255, 0, 0]]
  const rgba = new Uint8ClampedArray(px.flatMap((p) => [...p, 255]))
  expect([...wandMask(rgba, 4, 2, 0, 0, 10)]).toEqual([1, 1, 0, 1, 1, 1, 1, 1])
  expect([...wandMask(rgba, 4, 2, 0, 0, 2)]).toEqual([1, 0, 0, 1, 1, 1, 1, 1])
  expect([...wandMask(rgba, 4, 2, 2, 0, 10)]).toEqual([0, 0, 1, 0, 0, 0, 0, 0])
})
