import { signal } from '@preact/signals'
import { Icon, type IconName } from './icons'
import { fillCss, type Fill } from '../core/fill'
import { activeColor, committed, fillColor, setColor, strokeColor } from './state'

// Web-safe 216 laid out in six 6x6 blocks, plus a column of greys and primaries, as in Flash.
const hex = (n: number) => (n * 0x33).toString(16).padStart(2, '0')
const side = ['#000000', '#333333', '#666666', '#999999', '#cccccc', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff']
export const swatches = Array.from({ length: 12 }, (_, row) => [
  side[row],
  ...Array.from({ length: 18 }, (_, col) => '#' + hex(Math.floor(col / 6) + 3 * Math.floor(row / 6)) + hex(col % 6) + hex(row % 6)),
]).flat()

type Which = 'stroke' | 'fill'
const popup = signal<{ which: Which; x: number; y: number } | null>(null)
addEventListener('pointerdown', () => (popup.value = null))
addEventListener('keydown', (e) => e.key === 'Escape' && (popup.value = null))

const current = (w: Which) => (w === 'stroke' ? strokeColor : fillColor).value

export const Swatch = ({ color }: { color: Fill | null }) => (
  <span class={'swatch' + (color ? '' : ' none')} style={color ? `background:${fillCss(color, typeof color === 'object' && color.kind === 'bitmap' ? committed.value.bitmaps?.[color.bitmapId]?.src : undefined)}` : ''} />
)

/** A stroke or fill swatch that opens the palette popup. */
export function ColorButton({ which, icon }: { which: Which; icon?: IconName }) {
  const label = which === 'stroke' ? 'Stroke Color' : 'Fill Color'
  const open = (e: MouseEvent) => {
    const r = (e.currentTarget as Element).getBoundingClientRect()
    popup.value = popup.value?.which === which ? null : { which, x: r.left, y: r.bottom }
    activeColor.value = which // the Mixer and Swatches now edit this one, as in Flash
  }
  return (
    <button class="color-row" title={label} aria-label={label} onPointerDown={(e) => e.stopPropagation()} onClick={open}>
      {icon && <Icon name={icon} />}
      <Swatch color={current(which)} />
    </button>
  )
}

/** The palette popup; rendered once at the app root. */
export function ColorPopup() {
  const p = popup.value
  if (!p) return null
  const pick = (c: string | null) => {
    setColor(p.which, c)
    popup.value = null
  }
  // Keep the popup on screen: it is at most ~310px wide and ~230px tall.
  const left = Math.max(2, Math.min(p.x, innerWidth - 314))
  const top = p.y + 234 > innerHeight ? Math.max(2, p.y - 260) : p.y
  return (
    <div class="color-popup" style={`left:${left}px;top:${top}px`} onPointerDown={(e) => e.stopPropagation()}>
      <div class="color-popup-top">
        <Swatch color={current(p.which)} />
        <span class="field">{(() => { const c = current(p.which); return !c ? 'None' : typeof c === 'string' ? c.toUpperCase() : 'Gradient' })()}</span>
        <span class="spacer" />
        <button class="tool" title="No Color" aria-label="No Color" onClick={() => pick(null)}>
          <Icon name="noColor" />
        </button>
      </div>
      <div class="swatches">
        {swatches.map((c) => <i style={`background:${c}`} onClick={() => pick(c)} />)}
      </div>
    </div>
  )
}
