// An animated GIF encoder for Export Movie. Colours snap to the Web 216 palette, Flash's default for
// GIF output (no dithering); frames are whole images that loop forever.

/** Encodes RGBA frames of `w` x `h` pixels, each shown for `delay` hundredths of a second. */
export function encodeGif(w: number, h: number, frames: Uint8ClampedArray[], delay: number): Uint8Array<ArrayBuffer> {
  const out: number[] = []
  const word = (n: number) => out.push(n & 255, (n >> 8) & 255)
  const text = (s: string) => out.push(...[...s].map((c) => c.charCodeAt(0)))
  text('GIF89a')
  word(w)
  word(h)
  out.push(0xf7, 0, 0) // a global colour table of 256 entries
  for (let i = 0; i < 256; i++) out.push(...(i < 216 ? [Math.floor(i / 36) * 51, (Math.floor(i / 6) % 6) * 51, (i % 6) * 51] : [0, 0, 0]))
  out.push(0x21, 0xff, 11)
  text('NETSCAPE2.0')
  out.push(3, 1, 0, 0, 0) // loop forever
  for (const rgba of frames) {
    out.push(0x21, 0xf9, 4, 0)
    word(delay)
    out.push(0, 0)
    out.push(0x2c)
    word(0), word(0), word(w), word(h)
    out.push(0)
    const px = new Uint8Array(w * h)
    for (let i = 0; i < px.length; i++) {
      const s = (v: number) => Math.round(v / 51)
      px[i] = s(rgba[i * 4]) * 36 + s(rgba[i * 4 + 1]) * 6 + s(rgba[i * 4 + 2])
    }
    lzw(px, out)
  }
  out.push(0x3b)
  return new Uint8Array(out)
}

/** GIF's LZW with 8-bit pixels, written as data sub-blocks. */
function lzw(px: Uint8Array, out: number[]) {
  const min = 8, clear = 256, eoi = 257
  let size = min + 1, next = eoi + 1
  let table = new Map<number, number>()
  const bytes: number[] = []
  let acc = 0, bits = 0
  const emit = (code: number) => {
    acc |= code << bits
    bits += size
    while (bits >= 8) (bytes.push(acc & 255), (acc >>>= 8), (bits -= 8))
  }
  emit(clear)
  let prefix = px[0]
  for (let i = 1; i < px.length; i++) {
    const k = px[i], key = (prefix << 8) | k
    const code = table.get(key)
    if (code !== undefined) {
      prefix = code
      continue
    }
    emit(prefix)
    if (next === 4096) {
      emit(clear)
      table = new Map()
      next = eoi + 1
      size = min + 1
    } else {
      if (next >= 1 << size) size++
      table.set(key, next++)
    }
    prefix = k
  }
  emit(prefix)
  emit(eoi)
  if (bits > 0) bytes.push(acc & 255)
  out.push(min)
  for (let i = 0; i < bytes.length; i += 255) out.push(Math.min(255, bytes.length - i), ...bytes.slice(i, i + 255))
  out.push(0)
}
