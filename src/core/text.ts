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
const widthOf = (t: Text) => {
  measurer ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  const track = t.tracking ?? 0
  if (!measurer) return (s: string) => s.length * (t.size * 0.6 + track)
  const m = measurer
  return (s: string) => ((m.font = fontCss(t)), (m.letterSpacing = `${track}px`), m.measureText(s).width)
}
/**
 * The lines as drawn: the text's own lines, and in a fixed-width block also wrapped at word breaks
 * (a word wider than the block gets a line to itself). `last` marks a line that ends a paragraph.
 */
export function layoutLines(t: Text): { text: string; last: boolean }[] {
  const width = widthOf(t)
  return t.text.split('\n').flatMap((para) => {
    if (!t.width) return [{ text: para, last: true }]
    const out: string[] = []
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? line + ' ' + word : word
      if (line && width(next) > t.width) out.push(line), (line = word)
      else line = next
    }
    out.push(line)
    return out.map((text, i) => ({ text, last: i === out.length - 1 }))
  })
}
/** Size of a text block in its own coordinates (top-left origin). */
export function textSize(t: Text) {
  const width = widthOf(t), lines = layoutLines(t)
  return { w: t.width ?? Math.max(...lines.map((l) => width(l.text))), h: lines.length * lineHeight(t) }
}

export function drawText(ctx: CanvasRenderingContext2D, t: Text, ct?: ColorTransform) {
  ctx.font = fontCss(t)
  ctx.textBaseline = 'top'
  ctx.fillStyle = ct ? transformColor(ct, t.color) : t.color
  ctx.letterSpacing = `${t.tracking ?? 0}px`
  const lines = layoutLines(t), w = textSize(t).w
  lines.forEach(({ text: line, last }, i) => {
    const y = i * lineHeight(t) + t.size * 0.1, lw = ctx.measureText(line).width
    const words = line.split(' ')
    if (t.align === 'justify' && !last && words.length > 1) {
      // every line but a paragraph's last spreads its words across the block's width
      const gap = (w - words.reduce((n, word) => n + ctx.measureText(word).width, 0)) / (words.length - 1)
      let x = 0
      for (const word of words) (ctx.fillText(word, x, y), (x += ctx.measureText(word).width + gap))
    } else ctx.fillText(line, t.align === 'center' ? (w - lw) / 2 : t.align === 'right' ? w - lw : 0, y)
  })
  ctx.letterSpacing = '0px'
}

/** Where each visible letter sits in the block (left-aligned layout for justified lines): Break Apart. */
export function letters(t: Text): { ch: string; x: number; y: number }[] {
  const { w } = textSize(t), width = widthOf(t)
  return layoutLines(t).flatMap(({ text: line }, i) => {
    const lw = width(line), x0 = t.align === 'center' ? (w - lw) / 2 : t.align === 'right' ? w - lw : 0
    return [...line].flatMap((ch, j) => (ch.trim() ? [{ ch, x: x0 + width(line.slice(0, j)), y: i * lineHeight(t) }] : []))
  })
}
