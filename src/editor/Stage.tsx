import { effect } from '@preact/signals'
import { useEffect, useRef, useState } from 'preact/hooks'
import { showContext } from './MenuBar'
import type { Point } from '../core/model'
import { apply, invert } from '../core/matrix'
import { timelineOf } from '../core/model'
import { drawItems, drawTimeline } from '../core/render'
import { livePreview, workArea, editMulti, multiRange, multiSel, canEdit, frameFocus, viewOutlines, hideEdges, lasso, textEdit, textStyle, ctxMatrix, doc, dragOffset, items, loc, parents, pxScale, marquee, mods, onion, onionRange, playing, revert, selection, stop, totalFrames, refit, stageSize as size, tool, view, zoomAt } from './state'
import { fontCss } from '../core/text'
import { scaleOf } from '../core/matrix'
import { imageLoads } from '../core/render'
import { drawOverlay, finishText, pickLayer, selectAt, snapped, tools, overlayTick, transformCursor, arrowCursor, lassoHover, showShapeHints, type ToolEvent } from './stageTools'

// Diagnostic readout for problems that only show on a real device: open the app with ?debug.
const hud = location.search.includes('debug')
  ? document.body.appendChild(Object.assign(document.createElement('pre'), { className: 'hud' }))
  : null
const stats = { frames: 0, events: 0, slowest: 0, started: performance.now() }

let canvasEl: HTMLCanvasElement | null = null
/** A window position as a point in the container being edited, or null if it is not over the stage. */
export function clientToLocal(clientX: number, clientY: number): Point | null {
  const r = canvasEl?.getBoundingClientRect()
  if (!r || clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null
  const v = view.value
  return apply(invert(ctxMatrix.value), { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom })
}

/** The stage point at the middle of the visible work area, where Paste puts things, as Flash did. */
export function viewCentre(): Point | null {
  const r = canvasEl?.getBoundingClientRect()
  return r ? clientToLocal(r.left + r.width / 2, r.top + r.height / 2) : null
}

// Flash MX's stage menu, trimmed to commands that exist (the rest show greyed out).
const stageMenu = ['Cut', 'Copy', 'Paste', '-', 'Free Transform', 'Group', 'Ungroup', 'Break Apart', '-', 'Convert to Symbol...', '-', 'Select All', 'Deselect All', 'Clear']

let spaceDown = false
addEventListener('keydown', (e) => e.code === 'Space' && !(e.target as Element).closest?.('input, select, button') && (spaceDown = true))
addEventListener('keyup', (e) => e.code === 'Space' && (spaceDown = false))

// Pointer handling: one pointer drives the active tool, two pointers pinch-zoom and pan.
const pointers = new Map<number, Point>()
let active: (typeof tools)[string] | null = null
let pinch: { dist: number; mid: Point } | null = null

/** The box text is typed into, laid over the stage where the text will sit. */
function TextBox() {
  const te = textEdit.value
  if (!te) return null
  const item = items.value.find((i) => i.id === te.id)
  const style = item?.type === 'text' ? item : textStyle.value
  const v = view.value, k = v.zoom * scaleOf(ctxMatrix.value)
  const at = apply(ctxMatrix.value, te.pt)
  return (
    <textarea
      class="text-edit"
      aria-label="Text"
      spellcheck={false}
      style={`left:${v.x + at.x * v.zoom}px;top:${v.y + at.y * v.zoom}px;font:${fontCss({ ...style, size: style.size * k })};color:${style.color};line-height:1.2;text-align:${style.align ?? 'left'};letter-spacing:${(style.tracking ?? 0) * k}px${te.width ? `;width:${te.width * k + 6}px;white-space:pre-wrap;box-sizing:border-box` : ''}`}
      value={te.text}
      ref={(el) => el?.focus()}
      onInput={(e) => (textEdit.value = { ...te, text: e.currentTarget.value })}
      onBlur={finishText}
      onKeyDown={(e) => e.key === 'Escape' && finishText()}
    />
  )
}

export function Stage() {
  const [hover, setHover] = useState('default')
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!
    canvasEl = canvas
    const ctx = canvas.getContext('2d')!

    const draw = () => {
      const t0 = performance.now()
      const dpr = devicePixelRatio
      const v = view.value, d = doc.value
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#9a9a9a'
      ctx.fillRect(0, 0, size.w, size.h)
      ctx.translate(v.x, v.y)
      ctx.scale(v.zoom, v.zoom)
      ctx.fillStyle = d.background
      ctx.fillRect(0, 0, d.width, d.height)
      ctx.save()
      if (!workArea.value) {
        ctx.beginPath()
        ctx.rect(0, 0, d.width, d.height)
        ctx.clip()
      }
      const l = loc.value
      const timeline = timelineOf(d, l)
      const root = parents.value[0]
      const rootTimeline = root && !l.isolated && timelineOf(d, root)
      if (rootTimeline) {
        // Editing in place: everything else stays visible but faded.
        ctx.globalAlpha = 0.35
        drawTimeline(ctx, d, rootTimeline, root.frame, { editing: true, noPreview: !livePreview.value })
        ctx.globalAlpha = 1
      }
      ctx.transform(...ctxMatrix.value)
      if (l.isolated) {
        // Editing a symbol on its own: mark its registration point.
        ctx.strokeStyle = '#000'
        ctx.lineWidth = 1 / pxScale()
        const arm = 5 / pxScale()
        ctx.stroke(new Path2D(`M${-arm} 0H${arm}M0 ${-arm}V${arm}`))
      }
      const off = dragOffset.value
      const moved = off && { ids: selection.value, ...off }
      if (l.groups?.length) drawItems(ctx, d, items.value, { moved, outline: viewOutlines.value })
      else if (timeline) {
        if (editMulti.value && !playing.value && !l.groups?.length) {
          // Edit Multiple Frames: the other frames in range at full strength, carried along by a Select All drag
          const r = multiRange()
          for (let f = r.f0; f <= Math.min(r.f1, totalFrames.value - 1); f++) {
            if (f === l.frame) continue
            ctx.save()
            if (multiSel.value && off) ctx.translate(off.x, off.y)
            drawTimeline(ctx, d, timeline, f, { editing: true, noPreview: !livePreview.value })
            ctx.restore()
          }
        } else if (onion.value !== 'off' && !playing.value) {
          // Onion skin: frames either side of the playhead, fainter with distance, the farthest drawn first.
          const n = Math.min(onionRange.value, totalFrames.value)
          for (let dist = n; dist >= 1; dist--) for (const step of [-dist, dist]) {
            if (l.frame + step < 0 || l.frame + step >= totalFrames.value) continue
            ctx.globalAlpha = 0.35 - (0.17 * (dist - 1)) / Math.max(1, n - 1)
            drawTimeline(ctx, d, timeline, l.frame + step, { outline: onion.value === 'outline', editing: true, noPreview: !livePreview.value })
          }
          ctx.globalAlpha = 1
        }
        drawTimeline(ctx, d, timeline, l.frame, { moved, outline: viewOutlines.value, editing: true, noPreview: !livePreview.value })
      }
      ctx.restore()
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 1
      ctx.strokeRect(Math.round(v.x) - 0.5, Math.round(v.y) - 0.5, Math.round(d.width * v.zoom) + 1, Math.round(d.height * v.zoom) + 1)
      drawOverlay(ctx)
      if (hud) {
        const ms = performance.now() - t0
        stats.slowest = Math.max(stats.slowest, ms)
        const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory
        hud.textContent =
          `frames ${++stats.frames}  events ${stats.events}\n` +
          `draw ${ms.toFixed(1)}ms  slowest ${stats.slowest.toFixed(1)}ms\n` +
          `canvas ${canvas.width}x${canvas.height}  dpr ${devicePixelRatio}\n` +
          `heap ${heap ? (heap.usedJSHeapSize / 1e6).toFixed(1) : '?'}MB  nodes ${document.getElementsByTagName('*').length}\n` +
          `up ${((performance.now() - stats.started) / 1000).toFixed(0)}s`
      }
    }

    const resize = new ResizeObserver(() => {
      size.w = canvas.parentElement!.clientWidth
      size.h = canvas.parentElement!.clientHeight
      canvas.width = Math.round(size.w * devicePixelRatio)
      canvas.height = Math.round(size.h * devicePixelRatio)
      refit()
      draw()
    })
    resize.observe(canvas.parentElement!)
    // Redraw at most once per animation frame. Drawing on every pointer event queued canvas work
    // faster than a phone could flush it, which exhausted memory during drags.
    let queued = 0
    const stop = effect(() => {
      void [view.value, doc.value, loc.value, selection.value, marquee.value, lasso.value, dragOffset.value, onion.value, onionRange.value, playing.value, tool.value, viewOutlines.value, hideEdges.value, overlayTick.value, editMulti.value, multiSel.value, showShapeHints.value, workArea.value]
      queued ||= requestAnimationFrame(() => ((queued = 0), draw()))
    })
    return () => (resize.disconnect(), stop(), cancelAnimationFrame(queued))
  }, [])

  const toEvent = (e: PointerEvent): ToolEvent => {
    const r = ref.current!.getBoundingClientRect()
    const screen = { x: e.clientX - r.left, y: e.clientY - r.top }
    const v = view.value
    return {
      screen,
      pt: snapped(apply(invert(ctxMatrix.value), { x: (screen.x - v.x) / v.zoom, y: (screen.y - v.y) / v.zoom })),
      shift: e.shiftKey || mods.value.shift,
      alt: e.altKey || mods.value.alt,
      ctrl: e.ctrlKey || e.metaKey || mods.value.ctrl,
    }
  }
  const pinchState = () => {
    const [a, b] = [...pointers.values()]
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  }

  const down = (e: PointerEvent) => {
    if (e.button > 1) return
    frameFocus.value = false
    ref.current!.setPointerCapture(e.pointerId)
    const ev = toEvent(e)
    pointers.set(e.pointerId, ev.screen)
    if (pointers.size === 2) {
      // A second finger turns the gesture into pinch/pan; whatever the tool was drawing is dropped.
      active?.cancel?.()
      active = null
      revert()
      pinch = pinchState()
    } else if (pointers.size === 1) {
      const name = e.button === 1 || spaceDown ? 'hand' : tool.value
      const viewOnly = name === 'hand' || name === 'zoom'
      if (!viewOnly) stop()
      if (name === 'arrow') pickLayer(ev.pt)
      // Drawing needs an unlocked, visible layer with a frame under the playhead.
      active = viewOnly || canEdit.value ? (tools[name] ?? null) : null
      active?.down?.(ev)
      // the press's default mousedown would move focus off the text box it just opened, ending it
      if (textEdit.peek()) e.preventDefault()
    }
  }
  const move = (e: PointerEvent) => {
    stats.events++
    if (!pointers.size && e.pointerType === 'mouse' && (tool.value === 'freeTransform' || tool.value === 'arrow'))
      setHover((tool.value === 'arrow' ? arrowCursor : transformCursor)(toEvent(e).pt))
    if (!pointers.size && tool.value === 'lasso') lassoHover(toEvent(e).pt)
    if (!pointers.has(e.pointerId)) return
    const ev = toEvent(e)
    pointers.set(e.pointerId, ev.screen)
    if (pinch && pointers.size === 2) {
      const next = pinchState()
      const v = view.value
      view.value = { ...v, x: v.x + next.mid.x - pinch.mid.x, y: v.y + next.mid.y - pinch.mid.y }
      zoomAt(next.dist / pinch.dist, next.mid)
      pinch = next
    } else if (!pinch) active?.move?.(ev)
  }
  const up = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return
    if (pinch) {
      if (pointers.size === 0) pinch = null
    } else if (e.type === 'pointercancel') {
      active?.cancel?.()
      revert()
    } else active?.up?.(toEvent(e))
    if (pointers.size === 0) active = null
  }
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    const r = ref.current!.getBoundingClientRect()
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY / 200), { x: e.clientX - r.left, y: e.clientY - r.top })
    else view.value = { ...view.value, x: view.value.x - e.deltaX, y: view.value.y - e.deltaY }
  }

  const cursor = tool.value === 'freeTransform' || tool.value === 'arrow' ? hover : ({ hand: 'grab', zoom: 'zoom-in' }[tool.value] ?? 'crosshair')
  // Long-press on touch fires this mid-gesture: drop whatever the press started. A mouse right-click selects first.
  const contextMenu = (e: MouseEvent) => {
    const touch = pointers.size > 0
    active?.cancel?.()
    active = null
    if (touch) revert()
    pointers.clear()
    if (!touch) selectAt(toEvent(e as PointerEvent).pt)
    showContext(e, stageMenu)
  }
  return (
    // The wrapper takes the layout size; the canvas is absolutely positioned inside it so its
    // pixel size can never feed back into layout (which made it grow every frame on phones).
    <div class="workarea">
    <canvas
      ref={ref}
      style={{ cursor }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={wheel}
      onContextMenu={contextMenu}
    />
    <TextBox />
    </div>
  )
}

// an imported image finished decoding: draw it
imageLoads.onload = () => overlayTick.value++
