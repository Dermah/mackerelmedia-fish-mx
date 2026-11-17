import type { Point } from '../core/model'
import { view, zoomAt } from './state'

export type ToolEvent = { pt: Point; screen: Point; shift: boolean; alt: boolean; ctrl: boolean }
export type StageTool = {
  down?(e: ToolEvent): void
  move?(e: ToolEvent): void
  up?(e: ToolEvent): void
  cancel?(): void
}

let last: Point = { x: 0, y: 0 }

const hand: StageTool = {
  down: (e) => (last = e.screen),
  move(e) {
    const v = view.value
    view.value = { ...v, x: v.x + e.screen.x - last.x, y: v.y + e.screen.y - last.y }
    last = e.screen
  },
}

const zoom: StageTool = { up: (e) => zoomAt(e.alt ? 0.5 : 2, e.screen) }

export const tools: Record<string, StageTool> = { hand, zoom }

/** Editor decorations drawn over the document, in screen pixels. */
export function drawOverlay(_ctx: CanvasRenderingContext2D) {}
