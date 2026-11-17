import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { itemBounds, selectionBounds, symbolUses, wouldNest } from '../core/items'
import { identity, translation } from '../core/matrix'
import { newId } from '../core/model'
import { drawTimeline } from '../core/render'
import { actions } from './commands'
import { clientToLocal } from './Stage'
import { ColorButton, swatches } from './ColorButton'
import { Icon } from './icons'
import type { ColorEffect } from '../core/color'
import type { Instance, Text } from '../core/model'
import { fonts } from '../core/text'
import { setTween } from '../core/timeline'
import { defaultTween, type Tween } from '../core/tween'
import { keyframeAt } from '../core/model'
import { activeColor, baseItems, canEdit, commit, committed, doc, editItems, editSymbol, frameFocus, items, layers, textStyle, loc, parents, fillColor, paths, selection, setColor, setStrokeWidth, strokeColor, strokeWidth, tool } from './state'

// Static shells of the docked panels. Each becomes live in the milestone that needs it.

const drawingTools: Record<string, string> = { line: 'Line', oval: 'Oval', rect: 'Rectangle', pencil: 'Pencil' }
const n = (v: number) => String(Math.round(v * 10) / 10)

// Context-sensitive, like the original: document, drawing tool, or selected shape.
// Frame properties: shown after clicking the timeline. Label and sound fields wait for later milestones.
function FrameProps() {
  const k = keyframeAt(layers.value[loc.value.layer], loc.value.frame)
  const tw = k?.tween
  const set = (t?: Tween) => k && commit(setTween(committed.value, { ...loc.value, frame: k.index }, t))
  const patch = (p: Partial<Tween>) => set({ ...(tw ?? defaultTween), ...p })
  return (
    <div class="props">
      <div class="props-item">
        <Icon name="layer" />
        <div><b>Frame</b><br /><input class="field" style="width:84px" placeholder="<Frame Label>" aria-label="Frame label" disabled /></div>
      </div>
      <div class="props-fields">
        <label>Tween:</label>
        <select class="field" aria-label="Tween" disabled={!k} value={tw ? 'motion' : 'none'} onChange={(e) => set(e.currentTarget.value === 'motion' ? (tw ?? defaultTween) : undefined)}>
          <option value="none">None</option>
          <option value="motion">Motion</option>
          <option value="shape" disabled>Shape</option>
        </select>
        {tw && (
          <>
            <label><input type="checkbox" checked={tw.scale} onChange={(e) => patch({ scale: e.currentTarget.checked })} /> Scale</label>
            <span />
            <label>Ease:</label>
            <span>
              <input class="field" type="number" aria-label="Ease" min="-100" max="100" value={tw.ease}
                onChange={(e) => patch({ ease: Math.max(-100, Math.min(100, Math.round(+e.currentTarget.value) || 0)) })} />{' '}
              {tw.ease > 0 ? 'Out' : tw.ease < 0 ? 'In' : ''}
            </span>
            <label>Rotate:</label>
            <span>
              <select class="field" aria-label="Rotate" value={tw.rotate} onChange={(e) => patch({ rotate: e.currentTarget.value as Tween['rotate'] })}>
                <option value="none">None</option>
                <option value="auto">Auto</option>
                <option value="cw">CW</option>
                <option value="ccw">CCW</option>
              </select>{' '}
              {(tw.rotate === 'cw' || tw.rotate === 'ccw') && (
                <><input class="field" type="number" aria-label="Rotations" min="0" max="99" value={tw.times}
                  onChange={(e) => patch({ times: Math.max(0, Math.min(99, Math.round(+e.currentTarget.value) || 0)) })} /> times</>
              )}
            </span>
          </>
        )}
      </div>
    </div>
  )
}

// Text properties: for the selected text block, or the Text tool's settings for new text.
function TextProps({ item }: { item?: Text }) {
  const s = item ?? textStyle.value
  const set = (patch: Partial<Text>) =>
    item ? editItems(baseItems.value.map((i) => (i.id === item.id ? { ...item, ...patch } : i)), true) : (textStyle.value = { ...textStyle.value, ...patch })
  return (
    <div class="props">
      <div class="props-item">
        <Icon name="text" />
        <div><b>Static Text</b><br />{item ? '' : 'Tool'}</div>
      </div>
      <div class="props-fields">
        <label>Font:</label>
        <select class="field" aria-label="Font" value={s.font} onChange={(e) => set({ font: e.currentTarget.value })}>
          {fonts.map((f) => <option value={f}>{f}</option>)}
        </select>
        <label>Size:</label>
        <input class="field" type="number" aria-label="Font size" min="4" max="200" value={s.size}
          onChange={(e) => { const v = Math.round(+e.currentTarget.value); v >= 4 && v <= 200 ? set({ size: v }) : (e.currentTarget.value = String(s.size)) }} />
        <label>Color:</label>
        <input type="color" aria-label="Text colour" value={s.color} onChange={(e) => set({ color: e.currentTarget.value })} />
        <span />
        <span>
          <button class={'btn' + (s.bold ? ' pressed' : '')} aria-pressed={!!s.bold} onClick={() => set({ bold: !s.bold })}><b>B</b></button>{' '}
          <button class={'btn' + (s.italic ? ' pressed' : '')} aria-pressed={!!s.italic} onClick={() => set({ italic: !s.italic })}><i>I</i></button>
        </span>
      </div>
    </div>
  )
}

function Properties() {
  if (frameFocus.value) return <FrameProps />
  const d = doc.value
  const pickedText = items.value.filter((i): i is Text => i.type === 'text' && selection.value.has(i.id))
  if (pickedText.length === 1 && selection.value.size === 1) return <TextProps item={pickedText[0]} />
  if (tool.value === 'text') return <TextProps />
  const sel = paths.value.filter((p) => selection.value.has(p.id))
  const picked = items.value.filter((i) => i.type !== 'shape' && selection.value.has(i.id))
  const toolName = drawingTools[tool.value]
  if (!sel.length && !picked.length && !toolName) {
    return (
      <div class="props">
        <div class="props-item">
          <Icon name="doc" />
          <div><b>Document</b><br />Untitled-1</div>
        </div>
        <div class="props-fields">
          <label>Size:</label>
          <button class="btn">{d.width} x {d.height} pixels</button>
          <label>Background:</label>
          <span class="swatch" style={`background-color:${d.background}`} />
          <label>Frame Rate:</label>
          <span>
            <input
              class="field"
              type="number"
              aria-label="Frame rate"
              min="1"
              max="120"
              value={d.fps}
              onChange={(e) => {
                const fps = +e.currentTarget.value
                if (fps >= 1 && fps <= 120) commit({ ...committed.value, fps })
                else e.currentTarget.value = String(d.fps)
              }}
            />{' '}
            fps
          </span>
          <label>Publish:</label>
          <button class="btn">Fish Player 6</button>
        </div>
      </div>
    )
  }
  const only = sel.length ? null : picked.length === 1 ? picked[0] : null
  const sym = only?.type === 'instance' ? d.library[only.symbolId] : null
  const title = sym ? kindNames[sym.kind] : only ? 'Group' : sel.length || picked.length ? (picked.length ? 'Mixed' : 'Shape') : toolName
  const box = selectionBounds(d, items.value, selection.value)
  const showStroke = sel.length > 0 || (!picked.length && !!toolName)
  const showFill = sel.length ? sel.some((p) => p.fill) : !picked.length && (tool.value === 'oval' || tool.value === 'rect')
  return (
    <div class="props">
      <div class="props-item">
        <Icon name={box ? 'symbol' : 'pencil'} />
        <div><b>{title}</b><br />{sym ? `Instance of: ${sym.name}` : box ? '' : 'Tool'}</div>
      </div>
      <div class="props-fields shape">
        {showStroke && <ColorButton which="stroke" icon="pencil" />}
        {showStroke && (
          <input
            class="field"
            type="number"
            aria-label="Stroke height"
            title="Stroke height"
            min="0.25"
            max="10"
            step="0.25"
            value={strokeWidth.value}
            onChange={(e) => setStrokeWidth(+e.currentTarget.value)}
          />
        )}
        {showFill ? <ColorButton which="fill" icon="paintBucket" /> : showStroke && <span />}
        {showStroke && <span />}
        {box && ['W', 'H', 'X', 'Y'].map((k, i) => (
          <label>{k}: <input class="field" value={n([box.w, box.h, box.x, box.y][i])} size={6} readOnly /></label>
        ))}
      </div>
      {only?.type === 'instance' && <ColorEffectFields inst={only} />}
    </div>
  )
}

const effectDefaults: Record<string, ColorEffect | undefined> = {
  none: undefined,
  brightness: { kind: 'brightness', amount: 0 },
  tint: { kind: 'tint', color: '#ff0000', amount: 50 },
  alpha: { kind: 'alpha', amount: 100 },
}
// Instance Color setting: None, Brightness, Tint or Alpha, as in Flash's Property inspector.
function ColorEffectFields({ inst }: { inst: Instance }) {
  const e = inst.effect
  const set = (effect?: ColorEffect) => editItems(baseItems.value.map((i) => (i.id === inst.id ? { ...inst, effect } : i)), true)
  const clampTo = (v: string, lo: number) => Math.max(lo, Math.min(100, Math.round(+v) || 0))
  return (
    <div class="props-fields">
      <label>Color:</label>
      <span>
        <select class="field" aria-label="Color effect" value={e?.kind ?? 'none'} onChange={(ev) => set(effectDefaults[ev.currentTarget.value])}>
          <option value="none">None</option>
          <option value="brightness">Brightness</option>
          <option value="tint">Tint</option>
          <option value="alpha">Alpha</option>
          {/* shortcut: Advanced shows only when a tween produced it; its settings dialog comes later */}
          <option value="advanced" disabled>Advanced</option>
        </select>{' '}
        {e && e.kind !== 'advanced' && (
          <>
            {e.kind === 'tint' && <input type="color" aria-label="Tint colour" value={e.color} onChange={(ev) => set({ ...e, color: ev.currentTarget.value })} />}{' '}
            <input class="field" type="number" aria-label="Amount" min={e.kind === 'brightness' ? -100 : 0} max="100" value={e.amount}
              onChange={(ev) => set({ ...e, amount: clampTo(ev.currentTarget.value, e.kind === 'brightness' ? -100 : 0) })} />%
          </>
        )}
      </span>
    </div>
  )
}

const kindNames = { movieclip: 'Movie Clip', graphic: 'Graphic', button: 'Button' }

// Library: every symbol in the document. Drag one onto the stage to place an instance;
// double-click to edit it on its own.
function Library() {
  const d = doc.value
  const syms = Object.values(d.library)
  const [pickedId, setPicked] = useState<string | null>(null)
  const picked = (pickedId && d.library[pickedId]) || null
  const preview = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = preview.current!
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const box = picked && itemBounds(d, { type: 'instance', id: '', symbolId: picked.id, matrix: identity })
    if (!picked || !box) return
    const k = Math.min(1, (canvas.width - 8) / (box.w || 1), (canvas.height - 8) / (box.h || 1))
    ctx.translate(canvas.width / 2 - (box.x + box.w / 2) * k, canvas.height / 2 - (box.y + box.h / 2) * k)
    ctx.scale(k, k)
    drawTimeline(ctx, d, picked.timeline, 0)
  }, [picked, d])

  const place = (id: string, at: { x: number; y: number }) => {
    if (wouldNest(d, id, loc.value.symbol)) return alert('A symbol cannot be placed inside itself.')
    if (!canEdit.value) return
    const instance = { type: 'instance' as const, id: newId(), symbolId: id, matrix: translation(at.x, at.y) }
    editItems([...baseItems.value, instance], true)
    selection.value = new Set([instance.id])
    tool.value = 'arrow'
  }
  // Pointer drag rather than HTML drag-and-drop, so it works with touch.
  const startDrag = (id: string) => {
    setPicked(id)
    const done = new AbortController()
    addEventListener('pointerup', (e) => {
      done.abort()
      const at = clientToLocal(e.clientX, e.clientY)
      if (at) place(id, at)
    }, { signal: done.signal })
    addEventListener('pointercancel', () => done.abort(), { signal: done.signal })
  }
  const remove = () => {
    if (!picked) return
    if (symbolUses(d, picked.id) || loc.value.symbol === picked.id || parents.value.some((p) => p.symbol === picked.id))
      return alert(`"${picked.name}" is in use. Delete its instances first.`)
    const { [picked.id]: _, ...library } = committed.value.library
    commit({ ...committed.value, library })
  }

  return (
    <div class="library">
      <div class="library-count">{syms.length} item{syms.length === 1 ? '' : 's'}</div>
      <canvas class="library-preview" ref={preview} width={200} height={90} />
      <div class="library-head"><span>Name</span><span>Kind</span></div>
      <ul class="list library-list">
        {syms.map((s) => (
          <li
            class={s.id === pickedId ? 'selected' : ''}
            onPointerDown={() => startDrag(s.id)}
            onDblClick={() => editSymbol(s.id)}
          >
            <Icon name="symbol" />
            <span class="tl-name">{s.name}</span>
            <span>{kindNames[s.kind]}</span>
          </li>
        ))}
      </ul>
      <div class="tl-foot">
        <button class="tl-btn" title="New Symbol" aria-label="New Symbol" onClick={actions['New Symbol...']}><Icon name="newLayer" /></button>
        <span class="spacer" />
        <button class="tl-btn" title="Delete" aria-label="Delete Symbol" disabled={!picked} onClick={remove}><Icon name="trash" /></button>
      </div>
    </div>
  )
}

function ColorMixer() {
  const c = (activeColor.value === 'stroke' ? strokeColor : fillColor).value
  const rgb = c ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : ['', '', '']
  return (
    <div class="mixer">
      <div class="mixer-top">
        <div class="mixer-colors">
          <ColorButton which="stroke" icon="pencil" />
          <ColorButton which="fill" icon="paintBucket" />
        </div>
        <select class="field" disabled><option>Solid</option></select>
        <div class="mixer-rgb">
          {['R', 'G', 'B'].map((k, i) => (
            <label>{k}: <input class="field" value={rgb[i]} size={4} readOnly /></label>
          ))}
          <label>Alpha: <input class="field" value="100%" size={4} readOnly /></label>
        </div>
      </div>
      <div class="mixer-pick">
        <div class="mixer-hue" />
        <div class="mixer-bright" />
      </div>
      <input class="field" value={c?.toUpperCase() ?? ''} size={8} readOnly />
    </div>
  )
}

// Clicking a swatch sets whichever of stroke/fill was used last.
function Swatches() {
  return (
    <div class="swatches">
      {swatches.map((c) => <i style={`background:${c}`} onClick={() => setColor(activeColor.value, c)} />)}
    </div>
  )
}

function Components() {
  return (
    <ul class="list">
      {['CheckBox', 'ComboBox', 'ListBox', 'PushButton', 'RadioButton', 'ScrollBar', 'ScrollPane'].map((c) => (
        <li><Icon name="symbol" /> {c}</li>
      ))}
    </ul>
  )
}

function Answers() {
  return (
    <div class="answers">
      <b>Learning Mackerelmedia Fish MX</b>
      <ul class="list">
        <li>What's New</li>
        <li>Readme</li>
        <li>Tutorials</li>
      </ul>
    </div>
  )
}

const Actions = () => <div class="answers">ActionScript is not available yet.</div>

export type PanelDef = { id: string; title: string; tab: string; open: boolean; body: () => ComponentChildren }

export const bottomPanels: PanelDef[] = [
  { id: 'actions', title: 'Actions - Frame', tab: 'Actions', open: false, body: Actions },
  { id: 'props', title: 'Properties', tab: 'Properties', open: true, body: Properties },
]
export const sidePanels: PanelDef[] = [
  { id: 'mixer', title: 'Color Mixer', tab: 'Mixer', open: true, body: ColorMixer },
  { id: 'swatches', title: 'Color Swatches', tab: 'Swatches', open: true, body: Swatches },
  { id: 'library', title: 'Library - Untitled-1', tab: 'Library', open: true, body: Library },
  { id: 'components', title: 'Components', tab: 'Components', open: false, body: Components },
  { id: 'answers', title: 'Answers', tab: 'Answers', open: false, body: Answers },
]
