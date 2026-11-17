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
  const lines = t.text.split('\n'), track = t.tracking ?? 0
  if (measurer) (measurer.font = fontCss(t)), (measurer.letterSpacing = `${track}px`)
  const w = Math.max(...lines.map((l) => (measurer ? measurer.measureText(l).width : l.length * (t.size * 0.6 + track))))
  return { w, h: lines.length * lineHeight(t) }
}

export function drawText(ctx: CanvasRenderingContext2D, t: Text, ct?: ColorTransform) {
  ctx.font = fontCss(t)
  ctx.textBaseline = 'top'
  ctx.fillStyle = ct ? transformColor(ct, t.color) : t.color
  ctx.letterSpacing = `${t.tracking ?? 0}px`
  const lines = t.text.split('\n'), w = textSize(t).w
  lines.forEach((line, i) => {
    const y = i * lineHeight(t) + t.size * 0.1, lw = ctx.measureText(line).width
    const words = line.split(' ')
    if (t.align === 'justify' && i < lines.length - 1 && words.length > 1) {
      // every line but the last spreads its words across the block's width
      const gap = (w - words.reduce((n, word) => n + ctx.measureText(word).width, 0)) / (words.length - 1)
      let x = 0
      for (const word of words) (ctx.fillText(word, x, y), (x += ctx.measureText(word).width + gap))
    } else ctx.fillText(line, t.align === 'center' ? (w - lw) / 2 : t.align === 'right' ? w - lw : 0, y)
  })
  ctx.letterSpacing = '0px'
}

/** Where each visible letter sits in the block (left-aligned layout for justified lines): Break Apart. */
export function letters(t: Text): { ch: string; x: number; y: number }[] {
  const { w } = textSize(t)
  const width = (s: string) => {
    if (!measurer) return s.length * (t.size * 0.6 + (t.tracking ?? 0))
    measurer.font = fontCss(t)
    measurer.letterSpacing = `${t.tracking ?? 0}px`
    return measurer.measureText(s).width
  }
  return t.text.split('\n').flatMap((line, i) => {
    const lw = width(line), x0 = t.align === 'center' ? (w - lw) / 2 : t.align === 'right' ? w - lw : 0
    return [...line].flatMap((ch, j) => (ch.trim() ? [{ ch, x: x0 + width(line.slice(0, j)), y: i * lineHeight(t) }] : []))
  })
}
