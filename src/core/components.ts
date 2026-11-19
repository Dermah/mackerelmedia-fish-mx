// Flash MX's UI components, drawn by code: a component is a library symbol with `component` set, and each
// instance carries its parameters. They draw at the size the instance is scaled to (text never stretches)
// and, in a playing movie, respond to the pointer: buttons press, boxes check, lists choose, panes scroll.
// They run no actions (there's no ActionScript for a Click Handler to name).
import type { Instance, Sym } from './model'

export type ComponentType = 'CheckBox' | 'ComboBox' | 'ListBox' | 'PushButton' | 'RadioButton' | 'ScrollBar' | 'ScrollPane'
export type Param = string | number | boolean | string[]
export const componentTypes: ComponentType[] = ['CheckBox', 'ComboBox', 'ListBox', 'PushButton', 'RadioButton', 'ScrollBar', 'ScrollPane']

/** Each component's parameters and their defaults, in the order the Property inspector lists them. */
export const componentParams: Record<ComponentType, [string, Param][]> = {
  CheckBox: [['label', 'CheckBox'], ['initialValue', false], ['labelPlacement', 'right']],
  ComboBox: [['editable', false], ['labels', []], ['rowCount', 8]],
  ListBox: [['labels', []], ['selectMultiple', false]],
  PushButton: [['label', 'Push Button']],
  RadioButton: [['label', 'Radio Button'], ['initialState', false], ['groupName', 'radioGroup'], ['labelPlacement', 'right']],
  ScrollBar: [['horizontal', false]],
  ScrollPane: [['scrollContent', ''], ['hScroll', 'auto'], ['vScroll', 'auto'], ['dragContent', false]],
}
/** The size of an unscaled instance. */
export const componentSize: Record<ComponentType, { w: number; h: number }> = {
  CheckBox: { w: 100, h: 18 }, ComboBox: { w: 100, h: 22 }, ListBox: { w: 100, h: 100 }, PushButton: { w: 100, h: 22 },
  RadioButton: { w: 100, h: 18 }, ScrollBar: { w: 16, h: 100 }, ScrollPane: { w: 100, h: 100 },
}
export const paramOf = (type: ComponentType, inst: Pick<Instance, 'params'>, name: string): Param =>
  inst.params?.[name] ?? componentParams[type].find(([n]) => n === name)?.[1] ?? ''

/** A component's library symbol: no frames of its own; the component draws itself. */
export const componentSymbol = (type: ComponentType): Sym => ({
  id: 'component-' + type, name: type, kind: 'movieclip', component: type,
  timeline: { layers: [{ name: 'Layer 1', visible: true, locked: false, outline: false, kind: 'normal', keyframes: [{ index: 0, duration: 1, items: [] }] }] },
})

/** What a playing component is showing: checked, chosen rows, open list, scroll position, pressed. */
export type ComponentState = { checked?: boolean; selected?: number[]; open?: boolean; scroll?: number; scrollX?: number; down?: boolean; text?: string }

const FACE = '#efefef', EDGE = '#919999', TEXT = '#000000', SELECT = '#5a6b9b', FONT = '11px Verdana, Arial, sans-serif', ROW = 18
const box = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = FACE) => {
  g.fillStyle = fill
  g.fillRect(x, y, w, h)
  g.strokeStyle = EDGE
  g.lineWidth = 1
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
}
const text = (g: CanvasRenderingContext2D, s: string, x: number, y: number, align: CanvasTextAlign = 'left', color = TEXT) => {
  g.font = FONT
  g.fillStyle = color
  g.textAlign = align
  g.textBaseline = 'middle'
  g.fillText(s, x, y)
  g.textAlign = 'left'
}
const arrow = (g: CanvasRenderingContext2D, cx: number, cy: number, dir: 'up' | 'down' | 'left' | 'right') => {
  g.fillStyle = '#333'
  g.beginPath()
  const s = 3
  if (dir === 'down') (g.moveTo(cx - s, cy - 1.5), g.lineTo(cx + s, cy - 1.5), g.lineTo(cx, cy + 2))
  if (dir === 'up') (g.moveTo(cx - s, cy + 1.5), g.lineTo(cx + s, cy + 1.5), g.lineTo(cx, cy - 2))
  if (dir === 'right') (g.moveTo(cx - 1.5, cy - s), g.lineTo(cx - 1.5, cy + s), g.lineTo(cx + 2, cy))
  if (dir === 'left') (g.moveTo(cx + 1.5, cy - s), g.lineTo(cx + 1.5, cy + s), g.lineTo(cx - 2, cy))
  g.fill()
}
const labels = (v: Param) => (Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim()).filter(Boolean))
/** A scroll bar's track, thumb and arrows in a w x h box. `pos` 0 to 1, `part` thumb size 0 to 1. */
function scrollbar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, horizontal: boolean, pos: number, part: number) {
  box(g, x, y, w, h, '#e6e6e6')
  const a = horizontal ? h : w, len = (horizontal ? w : h) - 2 * a
  if (horizontal) (box(g, x, y, a, h), box(g, x + w - a, y, a, h), arrow(g, x + a / 2, y + h / 2, 'left'), arrow(g, x + w - a / 2, y + h / 2, 'right'))
  else (box(g, x, y, w, a), box(g, x, y + h - a, w, a), arrow(g, x + w / 2, y + a / 2, 'up'), arrow(g, x + w / 2, y + h - a / 2, 'down'))
  if (part >= 1 || len <= 8) return
  const t = Math.max(10, len * part), at = a + (len - t) * pos
  horizontal ? box(g, x + at, y + 1, t, h - 2) : box(g, x + 1, y + at, w - 2, t)
}

/**
 * Draws a component in a w x h box at the origin (the caller has undone the instance's scale).
 * `content` draws a ScrollPane's symbol (its natural size is `contentSize`).
 */
export function drawComponent(g: CanvasRenderingContext2D, type: ComponentType, inst: Pick<Instance, 'params'>, w: number, h: number, s: ComponentState = {},
  content?: { size: { w: number; h: number }; draw: () => void }) {
  const p = (n: string) => paramOf(type, inst, n)
  g.save()
  if (type === 'PushButton') {
    box(g, 0, 0, w, h, s.down ? '#d8d8d8' : FACE)
    g.strokeStyle = s.down ? EDGE : '#fff'
    g.strokeRect(1.5, 1.5, w - 3, h - 3)
    text(g, String(p('label')), w / 2 + (s.down ? 1 : 0), h / 2 + (s.down ? 1 : 0), 'center')
  } else if (type === 'CheckBox' || type === 'RadioButton') {
    const on = s.checked ?? !!p(type === 'CheckBox' ? 'initialValue' : 'initialState'), left = p('labelPlacement') === 'left'
    const bx = left ? w - 14 : 0, by = h / 2 - 7
    if (type === 'CheckBox') {
      box(g, bx, by, 14, 14, '#fff')
      if (on) {
        g.strokeStyle = '#333'
        g.lineWidth = 2
        g.beginPath()
        g.moveTo(bx + 3, by + 7), g.lineTo(bx + 6, by + 10), g.lineTo(bx + 11, by + 3)
        g.stroke()
      }
    } else {
      g.fillStyle = '#fff'
      g.strokeStyle = EDGE
      g.beginPath()
      g.arc(bx + 7, by + 7, 6.5, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      if (on) (g.fillStyle = '#333', g.beginPath(), g.arc(bx + 7, by + 7, 3, 0, Math.PI * 2), g.fill())
    }
    text(g, String(p('label')), left ? w - 18 : 18, h / 2, left ? 'right' : 'left')
  } else if (type === 'ComboBox') {
    const rows = labels(p('labels')), sel = s.selected?.[0] ?? 0
    box(g, 0, 0, w, h, p('editable') ? '#fff' : FACE)
    box(g, w - h, 0, h, h)
    arrow(g, w - h / 2, h / 2, 'down')
    g.save()
    g.beginPath()
    g.rect(0, 0, w - h, h)
    g.clip()
    text(g, s.text ?? rows[sel] ?? '', 4, h / 2)
    g.restore()
    if (s.open && rows.length) {
      const n = Math.min(rows.length, Math.max(1, Number(p('rowCount')) || 8))
      box(g, 0, h, w, n * ROW, '#fff')
      rows.slice(0, n).forEach((r, i) => {
        if (i === sel) (g.fillStyle = SELECT, g.fillRect(1, h + i * ROW + 1, w - 2, ROW - 1))
        text(g, r, 4, h + i * ROW + ROW / 2, 'left', i === sel ? '#fff' : TEXT)
      })
    }
  } else if (type === 'ListBox') {
    const rows = labels(p('labels')), over = rows.length * ROW > h - 2, sw = over ? 16 : 0
    box(g, 0, 0, w, h, '#fff')
    const top = (s.scroll ?? 0) * Math.max(0, rows.length * ROW - (h - 2))
    g.save()
    g.beginPath()
    g.rect(1, 1, w - 2 - sw, h - 2)
    g.clip()
    rows.forEach((r, i) => {
      const y = 1 + i * ROW - top, picked = s.selected?.includes(i)
      if (picked) (g.fillStyle = SELECT, g.fillRect(1, y, w - 2 - sw, ROW))
      text(g, r, 4, y + ROW / 2, 'left', picked ? '#fff' : TEXT)
    })
    g.restore()
    if (over) scrollbar(g, w - sw, 0, sw, h, false, s.scroll ?? 0, (h - 2) / (rows.length * ROW))
  } else if (type === 'ScrollBar') {
    const horiz = !!p('horizontal')
    scrollbar(g, 0, 0, w, h, horiz, s.scroll ?? 0, 0.25)
  } else if (type === 'ScrollPane') {
    box(g, 0, 0, w, h, '#fff')
    const c = content?.size ?? { w: 0, h: 0 }
    const want = (k: 'hScroll' | 'vScroll', over: boolean) => (p(k) === 'true' || p(k) === true ? true : p(k) === 'false' || p(k) === false ? false : over)
    const vs = want('vScroll', c.h > h), hs = want('hScroll', c.w > w - (vs ? 16 : 0))
    const vw = w - (vs ? 16 : 0), vh = h - (hs ? 16 : 0)
    if (content) {
      g.save()
      g.beginPath()
      g.rect(1, 1, vw - 2, vh - 2)
      g.clip()
      g.translate(-(s.scrollX ?? 0) * Math.max(0, c.w - vw), -(s.scroll ?? 0) * Math.max(0, c.h - vh))
      content.draw()
      g.restore()
    }
    if (vs) scrollbar(g, w - 16, 0, 16, vh, false, s.scroll ?? 0, vh / Math.max(vh, c.h))
    if (hs) scrollbar(g, 0, h - 16, vw, 16, true, s.scrollX ?? 0, vw / Math.max(vw, c.w))
  }
  g.restore()
}

/** Turning off Live Preview: each component as a labelled box. */
export function drawComponentBox(g: CanvasRenderingContext2D, type: ComponentType, w: number, h: number) {
  box(g, 0, 0, w, h, '#f6f6f6')
  text(g, type, w / 2, h / 2, 'center', '#666')
}

/**
 * A press at (x, y) inside a w x h component: its next state (radio groups are settled by the caller).
 * `drag` is set for pointer moves while pressed (scroll thumbs follow it).
 */
export function pressComponent(type: ComponentType, inst: Pick<Instance, 'params'>, w: number, h: number, s: ComponentState, x: number, y: number, contentSize?: { w: number; h: number }): ComponentState {
  const p = (n: string) => paramOf(type, inst, n)
  if (type === 'PushButton') return { ...s, down: true }
  if (type === 'CheckBox') return { ...s, checked: !(s.checked ?? !!p('initialValue')) }
  if (type === 'RadioButton') return { ...s, checked: true }
  if (type === 'ComboBox') {
    const rows = labels(p('labels'))
    if (!s.open) return { ...s, open: rows.length > 0 }
    const i = Math.floor((y - h) / ROW)
    return y > h && i < rows.length ? { ...s, open: false, selected: [i] } : { ...s, open: false }
  }
  const along = (pos: number, len: number) => Math.max(0, Math.min(1, pos / len))
  if (type === 'ScrollBar') return p('horizontal') ? { ...s, scroll: along(x - h, w - 2 * h) } : { ...s, scroll: along(y - w, h - 2 * w) }
  if (type === 'ListBox') {
    const rows = labels(p('labels')), over = rows.length * ROW > h - 2
    if (over && x > w - 16) return { ...s, scroll: along(y - 16, h - 32) }
    const top = (s.scroll ?? 0) * Math.max(0, rows.length * ROW - (h - 2)), i = Math.floor((y - 1 + top) / ROW)
    if (i < 0 || i >= rows.length) return s
    const sel = s.selected ?? []
    return { ...s, selected: p('selectMultiple') ? (sel.includes(i) ? sel.filter((j) => j !== i) : [...sel, i]) : [i] }
  }
  if (type === 'ScrollPane' && contentSize) {
    if (x > w - 16 && contentSize.h > h) return { ...s, scroll: along(y - 16, h - 48) }
    if (y > h - 16 && contentSize.w > w) return { ...s, scrollX: along(x - 16, w - 48) }
  }
  return s
}
/** How tall a component reaches below its box while open (a ComboBox's list). */
export const componentDrop = (type: ComponentType, inst: Pick<Instance, 'params'>, s: ComponentState) =>
  type === 'ComboBox' && s.open ? Math.min(labels(paramOf(type, inst, 'labels')).length, Number(paramOf(type, inst, 'rowCount')) || 8) * ROW : 0
