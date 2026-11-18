/** Flash's colour transform: each channel becomes channel * multiplier + offset. Offsets are 0-255. */
export type ColorTransform = [rm: number, gm: number, bm: number, am: number, ro: number, go: number, bo: number, ao: number]
/** An instance's Color setting in the Property inspector, kept in the form the user chose. */
export type ColorEffect =
  | { kind: 'brightness'; amount: number } // -100..100
  | { kind: 'tint'; color: string; amount: number } // amount 0..100
  | { kind: 'alpha'; amount: number } // 0..100
  | { kind: 'advanced'; ct: ColorTransform }

export const noColor: ColorTransform = [1, 1, 1, 1, 0, 0, 0, 0]
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

export function effectTransform(e: ColorEffect | undefined): ColorTransform {
  if (!e) return noColor
  if (e.kind === 'advanced') return e.ct
  if (e.kind === 'alpha') return [1, 1, 1, e.amount / 100, 0, 0, 0, 0]
  if (e.kind === 'brightness') {
    const b = e.amount / 100
    const k = b < 0 ? 1 + b : 1 - b
    const o = b > 0 ? 255 * b : 0
    return [k, k, k, 1, o, o, o, 0]
  }
  const p = e.amount / 100
  const [r, g, b] = rgb(e.color)
  return [1 - p, 1 - p, 1 - p, 1, r * p, g * p, b * p, 0]
}

/** `inner` applied first, then `outer` (a nested instance inside a tinted one). */
export const combine = (outer: ColorTransform, inner: ColorTransform): ColorTransform => [
  outer[0] * inner[0], outer[1] * inner[1], outer[2] * inner[2], outer[3] * inner[3],
  outer[0] * inner[4] + outer[4], outer[1] * inner[5] + outer[5], outer[2] * inner[6] + outer[6], outer[3] * inner[7] + outer[7],
]
export const lerpTransform = (a: ColorTransform, b: ColorTransform, t: number) => a.map((v, i) => v + (b[i] - v) * t) as ColorTransform
export const isNoColor = (ct: ColorTransform) => ct.every((v, i) => v === noColor[i])

/** A '#rrggbb' or '#rrggbbaa' colour run through the transform, as a CSS colour. */
export function transformColor(ct: ColorTransform, hex: string) {
  if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return hex
  const clamp = (v: number) => Math.round(Math.max(0, Math.min(255, v)))
  const [r, g, b] = rgb(hex).map((v, i) => clamp(v * ct[i] + ct[i + 4]))
  const a = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a * ct[3] + ct[7] / 255))})`
}
