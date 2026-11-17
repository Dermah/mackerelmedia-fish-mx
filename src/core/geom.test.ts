import { expect, test } from 'vitest'
import { bounds, neighbours, smoothCmds, straightenCmds } from './geom'
import type { Cmd } from './model'

test('straighten turns gentle curves into lines; smooth rounds corners but keeps the kept ones', () => {
  const gentle: Cmd[] = [['M', 0, 0], ['Q', 50, 10, 100, 0], ['Q', 150, 80, 200, 0]]
  expect(straightenCmds(gentle).map((c) => c[0]).join('')).toBe('MLQ')
  const tri: Cmd[] = [['M', 0, 0], ['L', 100, 0], ['L', 50, 80], ['Z']]
  const round = smoothCmds(tri, neighbours([tri]))
  expect(round.map((c) => c[0]).join('')).toBe('MCCCZ')
  expect(bounds(round).w).toBeGreaterThan(100) // corners bulge out as the curve passes through them
  // two lines meeting end to end smooth through the join; their outer ends stay put
  const a: Cmd[] = [['M', 0, 0], ['L', 50, 50]], b: Cmd[] = [['M', 50, 50], ['L', 100, 0]]
  const nb = neighbours([a, b])
  const [sa, sb] = [smoothCmds(a, nb), smoothCmds(b, nb)]
  expect((sa[1].slice(3, 5) as number[]).map(Math.round)).toEqual([26, 50]) // handle into the join runs level
  expect((sb[1].slice(1, 3) as number[]).map(Math.round)).toEqual([74, 50])
  expect((sa[1].slice(1, 3) as number[]).map(Math.round)).toEqual([17, 17]) // the free end keeps its straight handle
})
