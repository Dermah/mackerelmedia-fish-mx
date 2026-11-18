import { expect, test } from 'vitest'
import { encodeGif } from './gif'

// Reads back the palette indices of each frame (enough of a GIF decoder to check the encoder).
function decode(g: Uint8Array) {
  const frames: number[][] = []
  let p = 13 + 768
  while (g[p] !== 0x3b) {
    if (g[p] === 0x21) {
      p += 2
      while (g[p]) p += g[p] + 1
      p++
      continue
    }
    p += 10 // image descriptor
    const min = g[p++], data: number[] = []
    while (g[p]) (data.push(...g.slice(p + 1, p + 1 + g[p])), (p += g[p] + 1))
    p++
    let size = min + 1, bit = 0, dict: number[][] = [], prev: number[] | null = null
    const px: number[] = []
    const reset = () => ((dict = Array.from({ length: 258 }, (_, i) => [i])), (size = min + 1), (prev = null))
    for (;;) {
      let code = 0
      for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i
      if (code === 256) { reset(); continue }
      if (code === 257) break
      const entry: number[] = code < dict.length ? dict[code] : [...prev!, prev![0]]
      px.push(...entry)
      if (prev) dict.push([...prev, entry[0]])
      prev = entry
      if (dict.length === 1 << size && size < 12) size++
    }
    frames.push(px)
  }
  return frames
}

test('frames round-trip through the GIF encoder, snapped to the Web 216 palette', () => {
  const w = 70, h = 70
  const noise = (seed: number) => Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => ((i * 2654435761 + seed) >>> 13) & 255)
  const flat = new Uint8ClampedArray(w * h * 4).fill(255)
  const frames = [noise(1), flat, noise(7)] // noise fills the 4096-code table, so clear codes get exercised
  const g = encodeGif(w, h, frames, 8)
  expect(String.fromCharCode(...g.slice(0, 6))).toBe('GIF89a')
  const got = decode(g)
  expect(got.length).toBe(3)
  frames.forEach((f, n) => {
    const want = Array.from({ length: w * h }, (_, i) => [0, 1, 2].reduce((a, c) => a * 6 + Math.round(f[i * 4 + c] / 51), 0))
    expect(got[n]).toEqual(want)
  })
  expect(got[1].every((i) => i === 215)).toBe(true) // white
})
