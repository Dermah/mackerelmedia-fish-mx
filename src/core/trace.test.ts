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
