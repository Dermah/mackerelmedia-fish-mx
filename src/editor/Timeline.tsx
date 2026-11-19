import { askLayer } from './Dialog'
import { useEffect, useRef, useState } from 'preact/hooks'
import { hasArt } from '../core/items'
import type { Doc, Layer } from '../core/model'
import { blockEnd, copyFrames, folded, isFolder, moveFrame, pasteFrames, moveFrames, moveLayer, setLayers, updateLayer, type FrameRange } from '../core/timeline'
import { tweenEnd } from '../core/tween'
import { Icon, type IconName } from './icons'
import { showContext } from './MenuBar'
import { Panel } from './Panel'
import { onDecoded, peaks } from '../player/audio'
import { drawWave } from './SoundDialog'
import type { FrameSound } from '../core/model'

/** A keyframe's sound drawn across its frames, as in Flash (a dotted mark until it has decoded). */
function Wave({ s, frames }: { s: FrameSound; frames: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [, redraw] = useState(0)
  useEffect(() => onDecoded(() => redraw((n) => n + 1)), [])
  const src = committed.value.sounds?.[s.id]?.src, fps = committed.value.fps
  const p = src ? peaks(src) : null
  useEffect(() => {
    const c = ref.current
    if (!c || !p) return
    const w = c.clientWidth, h = c.clientHeight
    ;[c.width, c.height] = [w, h]
    const g = c.getContext('2d')!
    // one channel (the left, or a mono sound's only one) is enough at this size
    const len = frames / fps, total = (p[0].length / 100) * Math.max(1, s.loops)
    drawWave(g, p[0], 100, len, w, h, '#36c')
    if (total < len) g.clearRect((total / len) * w, 0, w, h) // the sound ends before the frames do
  })
  return p ? <canvas class="span-wave" ref={ref} aria-label="Sound" /> : <b class="span-sound" title="Sound" />
}
import { actions } from './commands'
import { multiRange, commit, committed, doc, editMulti, frameFocus, frameSel, mods, onionRange, layers, loc, onion, setLoc, stop, totalFrames } from './state'

const cssPx = (el: Element, name: string) => parseFloat(getComputedStyle(el).getPropertyValue(name))
const edit = (fn: (d: Doc) => Doc) => commit(fn(committed.value))
const patchLayer = (i: number, patch: Partial<Layer>) => edit((d) => updateLayer(d, loc.value, i, (l) => ({ ...l, ...patch })))
/** Show, lock and outline on a folder apply to everything inside it too. */
const patchBlock = (i: number, patch: Partial<Layer>) => {
  const end = isFolder(layers.value[i]) ? blockEnd(layers.value, i) : i + 1
  edit((d) => setLayers(d, loc.value, layers.value.map((l, j) => (j >= i && j < end ? { ...l, ...patch } : l))))
}
type Flag = 'visible' | 'locked' | 'outline'
type Cell = { layer: number; frame: number }
const span = (a: Cell, b: Cell): FrameRange => ({ l0: Math.min(a.layer, b.layer), l1: Math.max(a.layer, b.layer), f0: Math.min(a.frame, b.frame), f1: Math.max(a.frame, b.frame) })
let mouseDown = false // a mouse press on the frames was handled on pointerdown, so its click is ignored
// Header icons flip the whole column: on for every layer unless it already is.
const toggleAll = (key: Flag) => {
  const on = !layers.value.every((l) => l[key])
  edit((d) => setLayers(d, loc.value, layers.value.map((l) => ({ ...l, [key]: on }))))
}

const frameMenu = ['Create Motion Tween', '-', 'Cut Frames', 'Copy Frames', 'Paste Frames', 'Clear Frames', 'Select All Frames', '-', 'Insert Frame', 'Remove Frames', '-', 'Insert Keyframe', 'Insert Blank Keyframe', 'Clear Keyframe']
const layerMenu = ['Insert Layer', 'Delete Layer', '-', 'Guide', 'Add Motion Guide', '-', 'Mask', 'Show Masking', '-', 'Insert Folder', 'Expand All Folders', 'Collapse All Folders', '-', 'Layer...']
const kindIcon = (l: Layer, ls: Layer[], i: number): IconName =>
  l.kind === 'folder' ? 'folder' : l.kind === 'mask' ? 'mask' : l.kind === 'guide' ? (blockEnd(ls, i) > i + 1 ? 'guide' : 'plainGuide') : 'layer'

const Btn = ({ icon, label, run, active, onClick }: { icon: IconName; label: string; run?: () => void; active?: boolean; onClick?: (e: MouseEvent) => void }) => (
  <button class={'tl-btn' + (active ? ' active' : '')} title={label} aria-label={label} aria-pressed={active} disabled={!run && !onClick} onClick={onClick ?? run}>
    <Icon name={icon} />
  </button>
)

export function Timeline() {
  const ls = layers.value
  // the rows on show: layers inside collapsed folders are hidden
  const shown = ls.flatMap((_, i) => (folded(ls, i) ? [] : [i]))
  const rowOf = (y: number, el: Element) => shown[Math.min(shown.length - 1, Math.max(0, Math.floor(y / cssPx(el, '--row'))))]
  const { layer: cur, frame } = loc.value
  const cells = Math.max(totalFrames.value + 60, 240)
  const scroller = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [drop, setDrop] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<Cell | null>(null) // how far the dragged block has moved
  const r = frameSel.value ?? { l0: cur, l1: cur, f0: frame, f1: frame }

  const frameAt = (e: MouseEvent) => {
    const el = scroller.current!
    return Math.max(0, Math.floor((e.clientX - el.getBoundingClientRect().left + el.scrollLeft) / cssPx(el, '--fw')))
  }
  const scrub = (e: PointerEvent) => (stop(), setLoc({ frame: frameAt(e) }))
  const pick = (e: MouseEvent, layer: number) => (stop(), setLoc({ layer, frame: frameAt(e) }), (frameFocus.value = true))
  const cellAt = (ev: PointerEvent): Cell => {
    const el = scroller.current!
    const y = ev.clientY - el.firstElementChild!.getBoundingClientRect().top - cssPx(el, '--ruler')
    return { layer: rowOf(y, el), frame: frameAt(ev) }
  }
  // Mouse: drag across frames, or Shift-click, to select a block. (On touch a drag scrolls instead.)
  const rowDown = (e: PointerEvent, layer: number) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as Element).closest('.cell-sel')) return
    mouseDown = true
    const a = { layer, frame: frameAt(e) }
    frameFocus.value = true
    if (e.shiftKey) return (frameSel.value = span({ layer: cur, frame }, a))
    stop()
    setLoc(a)
    const done = new AbortController()
    addEventListener('pointermove', (ev) => {
      const b = cellAt(ev)
      frameSel.value = b.layer === a.layer && b.frame === a.frame ? null : span(a, b)
    }, { signal: done.signal })
    addEventListener('pointerup', () => done.abort(), { signal: done.signal })
  }
  const inRange = (layer: number, f: number) => layer >= r.l0 && layer <= r.l1 && f >= r.f0 && f <= r.f1
  const center = () => {
    const el = scroller.current!
    el.scrollLeft = frame * cssPx(el, '--fw') - el.clientWidth / 2
  }

  // Keep the playhead in view while playing or stepping.
  useEffect(() => {
    const el = scroller.current!
    const x = frame * cssPx(el, '--fw')
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 20) center()
  }, [frame])

  // Drag a layer row up or down to reorder it.
  const startDrag = (e: PointerEvent, from: number) => {
    if ((e.target as Element).closest('button, input')) return
    const y0 = e.clientY
    const far = (ev: PointerEvent) => Math.abs(ev.clientY - y0) > 5
    const target = (ev: PointerEvent) => {
      const el = rows.current!, y = ev.clientY - el.getBoundingClientRect().top + el.scrollTop
      return y >= shown.length * cssPx(el, '--row') ? ls.length : rowOf(y, el) // below the last row: out of any folder, to the bottom
    }
    const move = (ev: PointerEvent) => far(ev) && setDrop(target(ev))
    const end = (ev: PointerEvent) => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      setDrop(null)
      const to = target(ev)
      if (ev.type === 'pointerup' && far(ev) && to !== from) {
        const moving = ls[from]
        edit((d) => moveLayer(d, loc.value, from, to))
        setLoc({ layer: layers.value.findIndex((l) => l.keyframes === moving.keyframes) })
      }
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }

  // Drag the selected frames to another frame or layer (select first, then drag, as in Flash).
  // A long press that turns into the context menu cancels the drag.
  const startFrameDrag = (e: PointerEvent) => {
    const start = cellAt(e), block = frameSel.value
    mouseDown = e.pointerType === 'mouse' // its click must not reselect a single frame
    frameFocus.value = true // clicking the selected frame still shows its properties
    const done = new AbortController()
    const on = (type: string, fn: (ev: Event) => void) => addEventListener(type, fn, { signal: done.signal })
    const shift = (ev: PointerEvent): Cell => {
      const c = cellAt(ev)
      return { layer: Math.min(ls.length - 1 - r.l1, Math.max(-r.l0, c.layer - start.layer)), frame: Math.max(-r.f0, c.frame - start.frame) }
    }
    const end = (ev: Event) => {
      done.abort()
      setDropAt(null)
      if (ev.type !== 'pointerup') return
      const by = shift(ev as PointerEvent)
      if (!by.layer && !by.frame) return
      stop()
      // a single ordinary frame is copied, as Flash did; a block moves, or with Alt is copied
      const alt = (ev as PointerEvent).altKey || mods.value.alt
      edit((d) =>
        !block ? moveFrame(d, loc.value, cur, frame, cur + by.layer, frame + by.frame)
        : alt ? pasteFrames(d, loc.value, block.l0 + by.layer, block.f0 + by.frame, copyFrames(d, loc.value, block))
        : moveFrames(d, loc.value, block, by.layer, by.frame))
      setLoc({ layer: cur + by.layer, frame: frame + by.frame })
      if (block) frameSel.value = { l0: block.l0 + by.layer, l1: block.l1 + by.layer, f0: block.f0 + by.frame, f1: block.f1 + by.frame }
    }
    on('pointermove', (ev) => setDropAt(shift(ev as PointerEvent)))
    for (const type of ['pointerup', 'pointercancel', 'contextmenu']) on(type, end)
  }

  const rename = (i: number, name: string) => {
    setRenaming(null)
    if (name.trim() && name !== ls[i].name) patchLayer(i, { name: name.trim() })
  }

  const button = !!loc.value.symbol && committed.value.library[loc.value.symbol]?.kind === 'button'
  return (
    <Panel id="timeline" title="Timeline" class="timeline">
      {/* a button's timeline: wide frames named Up, Over, Down, Hit, as in Flash */}
      <div class="tl" style={button ? '--fw:34px' : undefined}>
        <div class="tl-layers">
          <div class="tl-head">
            <button class="tl-col" title="Show/Hide All Layers" aria-label="Show/Hide All Layers" onClick={() => toggleAll('visible')}><Icon name="eye" /></button>
            <button class="tl-col" title="Lock/Unlock All Layers" aria-label="Lock/Unlock All Layers" onClick={() => toggleAll('locked')}><Icon name="lock" /></button>
            <button class="tl-col" title="Show All Layers as Outlines" aria-label="Show All Layers as Outlines" onClick={() => toggleAll('outline')}><Icon name="box" /></button>
          </div>
          <div class="tl-rows" ref={rows}>
            {shown.map((i) => [ls[i], i] as const).map(([l, i]) => (
              <div
                class={'tl-layer' + (i === cur ? ' selected' : '') + (i === drop ? ' drop' : '')}
                style={l.depth ? `padding-left:${3 + l.depth * 12}px` : undefined}
                onPointerDown={(e) => startDrag(e, i)}
                onClick={() => setLoc({ layer: i })}
                onDblClick={() => setRenaming(i)}
                onContextMenu={(e) => (setLoc({ layer: i }), showContext(e, layerMenu))}
              >
                {isFolder(l) && (
                  <button class="tl-fold" aria-label={`${l.open === false ? 'Expand' : 'Collapse'} ${l.name}`} aria-expanded={l.open !== false} onClick={(e) => (e.stopPropagation(), patchLayer(i, { open: l.open === false }))}>
                    {l.open === false ? '▸' : '▾'}
                  </button>
                )}
                <span onDblClick={(e) => (e.stopPropagation(), askLayer(i))}><Icon name={kindIcon(l, ls, i)} /></span>
                {renaming === i ? (
                  <input
                    class="field tl-name"
                    aria-label="Layer name"
                    value={l.name}
                    ref={(el) => el?.focus()}
                    onBlur={(e) => rename(i, e.currentTarget.value)}
                    onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' && setRenaming(null))}
                  />
                ) : (
                  <span class="tl-name">{l.name}</span>
                )}
                {i === cur && !isFolder(l) && <span class="tl-pencil"><Icon name="pencil" /></span>}
                <button class="tl-col" aria-label={`Show ${l.name}`} aria-pressed={l.visible} onClick={() => patchBlock(i, { visible: !l.visible })}>
                  {l.visible ? <i class="dot" /> : <b class="tl-x">×</b>}
                </button>
                <button class="tl-col" aria-label={`Lock ${l.name}`} aria-pressed={l.locked} onClick={() => patchBlock(i, { locked: !l.locked })}>
                  {l.locked ? <Icon name="lock" /> : <i class="dot" />}
                </button>
                <button class="tl-col" aria-label={`Outline ${l.name}`} aria-pressed={l.outline} onClick={() => patchBlock(i, { outline: !l.outline })}>
                  <i class="outline-box" style={`border-color:${l.color ?? '#4f80ff'};background:${l.outline ? 'none' : (l.color ?? '#4f80ff')}`} />
                </button>
              </div>
            ))}
            {drop === ls.length && <div class="tl-drop-end" />}
          </div>
          <div class="tl-foot">
            <Btn icon="newLayer" label="Insert Layer" run={actions['Insert Layer']} />
            <Btn icon="guide" label="Add Motion Guide" run={actions['Add Motion Guide']} />
            <Btn icon="folder" label="Insert Layer Folder" run={actions['Layer Folder']} />
            <span class="spacer" />
            <Btn icon="trash" label="Delete Layer" run={ls.length > 1 ? actions['Delete Layer'] : undefined} />
          </div>
        </div>
        <div class="tl-frames">
          <div class="tl-scroll" ref={scroller} onScroll={(e) => (rows.current!.scrollTop = e.currentTarget.scrollTop)}>
            <div class="tl-content" style={`width:calc(${cells} * var(--fw))`}>
              <div
                class="tl-ruler"
                onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), scrub(e))}
                onPointerMove={(e) => e.buttons && scrub(e)}
              >
                {button
                  ? ['Up', 'Over', 'Down', 'Hit'].map((n, i) => <span style={`left:calc(${i} * var(--fw))`}>{n}</span>)
                  : [1, ...Array.from({ length: Math.floor(cells / 5) }, (_, i) => (i + 1) * 5)].map((n) => (
                      <span style={`left:calc(${n - 1} * var(--fw))`}>{n}</span>
                    ))}
                <i class="playhead" style={`left:calc(${frame} * var(--fw))`} />
                {(onion.value !== 'off' || editMulti.value) && (() => {
                  // the onion markers: a bracket over the frames shown
                  const r = multiRange(), f1 = Math.min(r.f1, Math.max(0, totalFrames.value - 1))
                  return <i class="onion-range" style={`left:calc(${r.f0} * var(--fw));width:calc(${f1 - r.f0 + 1} * var(--fw))`} />
                })()}
              </div>
              {shown.map((i) => [ls[i], i] as const).map(([l, i]) => (
                <div
                  class={'tl-row' + (isFolder(l) ? ' folder' : '')}
                  onPointerDown={(e) => rowDown(e, i)}
                  onClick={(e) => (mouseDown ? (mouseDown = false) : e.shiftKey || mods.value.shift ? (frameSel.value = span({ layer: cur, frame }, { layer: i, frame: frameAt(e) })) : pick(e, i))}
                  onContextMenu={(e) => (inRange(i, frameAt(e)) || pick(e, i), showContext(e, frameMenu))}
                >
                  {l.keyframes.map((k) => (
                    <i
                      class={'span' + (hasArt(k.items) ? ' filled' : '') + (k.duration > 1 ? ' long' : '') + (k.tween ? (tweenEnd(l, k) ? ' tween' : ' tween broken') + (k.tween.kind === 'shape' ? ' shape' : '') : '')}
                      style={`left:calc(${k.index} * var(--fw));width:calc(${k.duration} * var(--fw))`}
                    >{k.script && <b class="span-script" title={k.script}>a</b>}{k.sound && <Wave s={k.sound} frames={k.duration} />}{k.label && <b class="span-label" title={k.label}>{k.label}</b>}</i>
                  ))}
                  {i >= r.l0 && i <= r.l1 && (
                    <i class="cell-sel" style={`left:calc(${r.f0} * var(--fw));width:calc(${r.f1 - r.f0 + 1} * var(--fw))`} onPointerDown={startFrameDrag} />
                  )}
                  {dropAt && (dropAt.layer || dropAt.frame) && i >= r.l0 + dropAt.layer && i <= r.l1 + dropAt.layer ? (
                    <i class="cell-drop" style={`left:calc(${r.f0 + dropAt.frame} * var(--fw));width:calc(${r.f1 - r.f0 + 1} * var(--fw))`} />
                  ) : null}
                </div>
              ))}
              <i class="playhead-line" style={`left:calc(${frame} * var(--fw) + var(--fw) / 2 - 1px)`} />
            </div>
          </div>
          <div class="tl-foot">
            <Btn icon="center" label="Center Frame" run={center} />
            <Btn icon="onion" label="Onion Skin" active={onion.value === 'skin'} run={() => (onion.value = onion.value === 'skin' ? 'off' : 'skin')} />
            <Btn icon="onionOutline" label="Onion Skin Outlines" active={onion.value === 'outline'} run={() => (onion.value = onion.value === 'outline' ? 'off' : 'outline')} />
            <Btn icon="onionEdit" label="Edit Multiple Frames" active={editMulti.value} run={() => (editMulti.value = !editMulti.value)} />
            <Btn icon="onionMarkers" label="Modify Onion Markers" onClick={(e) => showContext(e, ['Onion 2', 'Onion 5', 'Onion All'], {
              'Onion 2': () => (onionRange.value = 2), 'Onion 5': () => (onionRange.value = 5), 'Onion All': () => (onionRange.value = Infinity),
            })} />
            <span class="tl-stat" title="Current Frame">{frame + 1}</span>
            <span class="tl-stat wide" title="Frame Rate">{doc.value.fps.toFixed(1)} fps</span>
            <span class="tl-stat" title="Elapsed Time">{(frame / doc.value.fps).toFixed(1)}s</span>
          </div>
        </div>
      </div>
    </Panel>
  )
}
