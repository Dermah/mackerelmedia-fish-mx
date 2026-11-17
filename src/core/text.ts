import { transformColor, type ColorTransform } from './color'
import type { Text } from './model'

// Flash's device fonts first (they map to whatever the viewer has), then common web-safe faces.
export const fonts = ['_sans', '_serif', '_typewriter', 'Arial', 'Comic Sans MS', 'Courier New', 'Georgia', 'Impact', 'Times New Roman', 'Trebuchet MS', 'Verdana']
const families: Record<string, string> = {
  _sans: 'Arial, Helvetica, sans-serif',
  _serif: '"Times New Roman", Times, serif',
  _typewriter: '"Courier New", Courier, monospace',
}
export const fontCss = (t: Pick<Text, 'font' | 'size' | 'bold' | 'italic'>) =>
  `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${t.size}px ${families[t.font] ?? `"${t.font}", sans-serif`}`
export const lineHeight = (t: Pick<Text, 'size'>) => t.size * 1.2

let measurer: CanvasRenderingContext2D | null | undefined
/** Size of a text block in its own coordinates (top-left origin). */
export function textSize(t: Text) {
  measurer ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  const lines = t.text.split('\n')
  if (measurer) measurer.font = fontCss(t)
  const w = Math.max(...lines.map((l) => (measurer ? measurer.measureText(l).width : l.length * t.size * 0.6)))
  return { w, h: lines.length * lineHeight(t) }
}

export function drawText(ctx: CanvasRenderingContext2D, t: Text, ct?: ColorTransform) {
  ctx.font = fontCss(t)
  ctx.textBaseline = 'top'
  ctx.fillStyle = ct ? transformColor(ct, t.color) : t.color
  t.text.split('\n').forEach((line, i) => ctx.fillText(line, 0, i * lineHeight(t) + t.size * 0.1))
}
