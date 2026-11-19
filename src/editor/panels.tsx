import { showContext } from './MenuBar'
import { askDocument } from './Dialog'
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { bitmapUses, itemBounds, selectionBounds, symbolUses, transformSelection, wouldNest } from '../core/items'
import { identity, scaleAbout, translation } from '../core/matrix'
import { newId } from '../core/model'
import { drawItems } from '../core/render'
import { actions, duplicateSymbol, insertScene, swapBitmap, swapSymbol } from './commands'
import { overlayTick } from './stageTools'
import { duplicateScene, moveScene, renameScene } from '../core/scenes'
import { clientToLocal, viewCentre } from './Stage'
import { componentParams, componentSize, componentSymbol, componentTypes, paramOf, type ComponentType, type Param } from '../core/components'
import { ColorButton, swatches } from './ColorButton'
import { askEnvelope, effects } from './SoundDialog'
import { askBitmap } from './BitmapDialog'
import { askPublishSettings } from './PublishDialog'
import { Icon } from './icons'
import { effectTransform, type ColorEffect, type ColorTransform } from '../core/color'
import { fillCss, isBitmapFill, isGradient } from '../core/fill'
import { signal } from '@preact/signals'
import type { FrameSound, Instance, Item, Point, Text, TextAlign } from '../core/model'
import { fonts } from '../core/text'
import { setLabel, setScript, setSound, setTween } from '../core/timeline'
import { parseScript } from '../core/script'
import { defaultTween, type Tween } from '../core/tween'
import { keyframeAt, setItems } from '../core/model'
import { goScene, activeColor, baseItems, canEdit, commit, committed, doc, editItems, editSymbol, frameFocus, items, layers, textStyle, loc, parents, fillColor, paths, selection, setColor, setStrokeWidth, strokeColor, strokeWidth, tool } from './state'

// Static shells of the docked panels. Each becomes live in the milestone that needs it.

const drawingTools: Record<string, string> = { line: 'Line', oval: 'Oval', rect: 'Rectangle', pencil: 'Pencil' }
const n = (v: number) => String(Math.round(v * 10) / 10)
/** Typing into W, H, X or Y (field `i`) resizes or moves the selection from its top-left corner, as Flash did. */
function resizeTo(i: number, v: number, field: HTMLInputElement) {
  const box = selectionBounds(committed.value, baseItems.value, selection.value)
  const size = i < 2 && box && (i ? box.h : box.w)
  // a size needs something to scale (a level line has no height) and must stay positive
  if (!box || !Number.isFinite(v) || (i < 2 && (!size || v <= 0))) return (field.value = box ? n([box.w, box.h, box.x, box.y][i]) : '')
  const corner = { x: box.x, y: box.y }
  const m = i === 0 ? scaleAbout(v / box.w, 1, corner) : i === 1 ? scaleAbout(1, v / box.h, corner) : i === 2 ? translation(v - box.x, 0) : translation(0, v - box.y)
  editItems(transformSelection(baseItems.value, selection.value, m), true)
}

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
        <div><b>Frame</b><br /><input class="field" style="width:84px" placeholder="<Frame Label>" aria-label="Frame label" disabled={!k} value={k?.label ?? ''}
          onChange={(e) => k && commit(setLabel(committed.value, { ...loc.value, frame: k.index }, e.currentTarget.value.trim()))} /></div>
      </div>
      <div class="props-fields">
        <label>Tween:</label>
        <select class="field" aria-label="Tween" disabled={!k} value={tw?.kind ?? 'none'}
          onChange={(e) => { const v = e.currentTarget.value; set(v === 'none' ? undefined : { ...(tw ?? defaultTween), kind: v as Tween['kind'] }) }}>
          <option value="none">None</option>
          <option value="motion">Motion</option>
          <option value="shape">Shape</option>
        </select>
        {tw?.kind === 'shape' && (
          <>
            <label>Ease:</label>
            <span>
              <input class="field" type="number" aria-label="Ease" min="-100" max="100" value={tw.ease}
                onChange={(e) => patch({ ease: Math.max(-100, Math.min(100, Math.round(+e.currentTarget.value) || 0)) })} />{' '}
              {tw.ease > 0 ? 'Out' : tw.ease < 0 ? 'In' : ''}
            </span>
            <label>Blend:</label>
            <select class="field" aria-label="Blend" value={tw.blend ?? 'distributive'} onChange={(e) => patch({ blend: e.currentTarget.value as Tween['blend'] })}>
              <option value="distributive">Distributive</option>
              <option value="angular">Angular</option>
            </select>
          </>
        )}
        {tw?.kind === 'motion' && (
          <>
            <label><input type="checkbox" checked={tw.scale} onChange={(e) => patch({ scale: e.currentTarget.checked })} /> Scale</label>
            <label><input type="checkbox" checked={!!tw.orient} onChange={(e) => patch({ orient: e.currentTarget.checked })} /> Orient to path</label>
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
      <SoundFields />
    </div>
  )
}

// A keyframe's sound: which, how it syncs, and how many times it loops, as in Flash's frame inspector.
function SoundFields() {
  const d = committed.value
  const k = keyframeAt(layers.value[loc.value.layer], loc.value.frame)
  const snd = k?.sound
  const set = (s?: FrameSound) => k && commit(setSound(d, { ...loc.value, frame: k.index }, s))
  const patch = (p: Partial<FrameSound>) => snd && set({ ...snd, ...p })
  return (
    <div class="props-fields">
      <label>Sound:</label>
      <select class="field" aria-label="Sound" disabled={!k} value={snd?.id ?? ''}
        onChange={(e) => set(e.currentTarget.value ? { sync: 'event', loops: 0, ...snd, id: e.currentTarget.value } : undefined)}>
        <option value="">None</option>
        {Object.values(d.sounds ?? {}).map((s) => <option value={s.id}>{s.name}</option>)}
      </select>
      {snd && (
        <>
          <label>Sync:</label>
          <span>
            <select class="field" aria-label="Sync" value={snd.sync} onChange={(e) => patch({ sync: e.currentTarget.value as FrameSound['sync'] })}>
              <option value="event">Event</option>
              <option value="start">Start</option>
              <option value="stop">Stop</option>
              <option value="stream">Stream</option>
            </select>{' '}
            Loop: <input class="field" type="number" aria-label="Loop" min="0" max="999" size={3} value={snd.loops}
              onChange={(e) => patch({ loops: Math.max(0, Math.min(999, Math.round(+e.currentTarget.value) || 0)) })} /> times
          </span>
          <label>Effect:</label>
          <span>
            <select class="field" aria-label="Effect" value={snd.effect ?? ''} onChange={(e) => patch({ effect: (e.currentTarget.value || undefined) as FrameSound['effect'] })}>
              {effects.map(([v, name]) => <option value={v} disabled={v === 'custom' && !snd.envelope}>{name}</option>)}
            </select>{' '}
            <button class="btn" onClick={() => askEnvelope({ ...loc.value, frame: k!.index })}>Edit...</button>
          </span>
        </>
      )}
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
        <label>Align:</label>
        <select class="field" aria-label="Align" value={s.align ?? 'left'} onChange={(e) => set({ align: e.currentTarget.value as TextAlign })}>
          <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="justify">Justify</option>
        </select>
        <label title="Character spacing">A/V:</label>
        <input class="field" type="number" aria-label="Tracking" min="-20" max="60" value={s.tracking ?? 0}
          onChange={(e) => { const v = Math.round(+e.currentTarget.value); Number.isFinite(v) ? set({ tracking: Math.max(-20, Math.min(60, v)) || undefined }) : (e.currentTarget.value = String(s.tracking ?? 0)) }} />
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
          <button class="btn" onClick={askDocument}>{d.width} x {d.height} pixels</button>
          <label>Background:</label>
          <span class="swatch" role="button" aria-label="Background colour" style={`background-color:${d.background}`} onClick={askDocument} />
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
          <button class="btn" onClick={askPublishSettings}>Fish Player 6</button>
        </div>
      </div>
    )
  }
  const only = sel.length ? null : picked.length === 1 ? picked[0] : null
  const sym = only?.type === 'instance' ? d.library[only.symbolId] : null
  const bmp = only?.type === 'bitmap' ? d.bitmaps?.[only.bitmapId] : null
  const title = sym ? kindNames[sym.kind] : bmp ? 'Bitmap' : only ? 'Group' : sel.length || picked.length ? (picked.length ? 'Mixed' : 'Shape') : toolName
  const box = selectionBounds(d, items.value, selection.value)
  const showStroke = sel.length > 0 || (!picked.length && !!toolName)
  const showFill = sel.length ? sel.some((p) => p.fill) : !picked.length && (tool.value === 'oval' || tool.value === 'rect')
  return (
    <div class="props">
      <div class="props-item">
        <Icon name={box ? 'symbol' : 'pencil'} />
        <div>
          <b>{title}</b><br />{sym ? `Instance of: ${sym.name}` : bmp ? bmp.name : box ? '' : 'Tool'}
          {(sym || bmp) && <><br /><button class="btn" style="padding:0 6px;margin-top:2px" onClick={(e) => (sym ? swapSymbol(e) : swapBitmap(e))}>Swap...</button></>}
        </div>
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
          <label>{k}: <input class="field" aria-label={k} value={n([box.w, box.h, box.x, box.y][i])} size={6}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onChange={(e) => resizeTo(i, +e.currentTarget.value, e.currentTarget)} /></label>
        ))}
      </div>
      {only?.type === 'instance' && (sym?.component ? <ComponentParams inst={only} type={sym.component} /> : <ColorEffectFields inst={only} />)}
    </div>
  )
}

// A component's parameters (Flash MX's Parameters tab): ticks for yes/no, lists as comma-separated text.
const choices: Record<string, string[]> = { labelPlacement: ['right', 'left'], hScroll: ['auto', 'true', 'false'], vScroll: ['auto', 'true', 'false'] }
function ComponentParams({ inst, type }: { inst: Instance; type: ComponentType }) {
  const set = (name: string, v: Param) => editItems(baseItems.value.map((i) => (i.id === inst.id ? { ...inst, params: { ...inst.params, [name]: v } } : i)), true)
  const scenesAndSymbols = Object.values(committed.value.library).filter((s) => !s.component).map((s) => s.name)
  return (
    <div class="props-fields component-params">
      {componentParams[type].map(([name, def]) => {
        const v = paramOf(type, inst, name)
        return (
          <>
            <label>{name}:</label>
            {typeof def === 'boolean' ? <input type="checkbox" aria-label={name} checked={!!v} onChange={(e) => set(name, e.currentTarget.checked)} />
              : typeof def === 'number' ? <input class="field" type="number" aria-label={name} min="1" max="100" size={4} value={Number(v)} onChange={(e) => set(name, Math.max(1, Math.min(100, Math.round(+e.currentTarget.value) || 1)))} />
              : Array.isArray(def) ? <input class="field" aria-label={name} placeholder="one, two, three" value={(v as string[]).join(', ')} onChange={(e) => set(name, e.currentTarget.value.split(',').map((x) => x.trim()).filter(Boolean))} />
              : name === 'scrollContent' ? (
                <select class="field" aria-label={name} value={String(v)} onChange={(e) => set(name, e.currentTarget.value)}>
                  <option value="">(none)</option>
                  {scenesAndSymbols.map((n) => <option value={n}>{n}</option>)}
                </select>
              )
              : choices[name] ? (
                <select class="field" aria-label={name} value={String(v)} onChange={(e) => set(name, e.currentTarget.value)}>
                  {choices[name].map((c) => <option value={c}>{c}</option>)}
                </select>
              )
              : <input class="field" aria-label={name} value={String(v)} onChange={(e) => set(name, e.currentTarget.value)} />}
          </>
        )
      })}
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
        <select class="field" aria-label="Color effect" value={e?.kind ?? 'none'}
          // Advanced starts from what the current setting does
          onChange={(ev) => set(ev.currentTarget.value === 'advanced' ? { kind: 'advanced', ct: e ? effectTransform(e) : [1, 1, 1, 1, 0, 0, 0, 0] } : effectDefaults[ev.currentTarget.value])}>
          <option value="none">None</option>
          <option value="brightness">Brightness</option>
          <option value="tint">Tint</option>
          <option value="alpha">Alpha</option>
          <option value="advanced">Advanced</option>
        </select>{' '}
        {e && e.kind !== 'advanced' && (
          <>
            {e.kind === 'tint' && <input type="color" aria-label="Tint colour" value={e.color} onChange={(ev) => set({ ...e, color: ev.currentTarget.value })} />}{' '}
            <input class="field" type="number" aria-label="Amount" min={e.kind === 'brightness' ? -100 : 0} max="100" value={e.amount}
              onChange={(ev) => set({ ...e, amount: clampTo(ev.currentTarget.value, e.kind === 'brightness' ? -100 : 0) })} />%
          </>
        )}
      </span>
      {e?.kind === 'advanced' && (
        // Flash's Advanced Effect: each channel = (percent x original) + offset
        <span class="ct-grid">
          {['Red', 'Green', 'Blue', 'Alpha'].map((name, i) => (
            <span>
              <input class="field" type="number" aria-label={`${name} percent`} min="-100" max="100" value={Math.round(e.ct[i] * 100)}
                onChange={(ev) => set({ kind: 'advanced', ct: e.ct.map((v, j) => (j === i ? Math.max(-100, Math.min(100, Math.round(+ev.currentTarget.value) || 0)) / 100 : v)) as ColorTransform })} />
              % {name[0]} +{' '}
              <input class="field" type="number" aria-label={`${name} offset`} min="-255" max="255" value={e.ct[i + 4]}
                onChange={(ev) => set({ kind: 'advanced', ct: e.ct.map((v, j) => (j === i + 4 ? Math.max(-255, Math.min(255, Math.round(+ev.currentTarget.value) || 0)) : v)) as ColorTransform })} />
            </span>
          ))}
        </span>
      )}
    </div>
  )
}

const kindNames = { movieclip: 'Movie Clip', graphic: 'Graphic', button: 'Button' }

// Library: every symbol in the document. Drag one onto the stage to place an instance;
// double-click to edit it on its own.
function Library() {
  const d = doc.value
  const syms = Object.values(d.library)
  const bitmaps = Object.values(d.bitmaps ?? {})
  const sounds = Object.values(d.sounds ?? {})
  const [pickedId, setPicked] = useState<string | null>(null)
  const picked = (pickedId && d.library[pickedId]) || null
  const pickedBitmap = (pickedId && d.bitmaps?.[pickedId]) || null
  const preview = useRef<HTMLCanvasElement>(null)
  // what dragging an entry onto the stage places
  const itemFor = (id: string): Item => (d.bitmaps?.[id] ? { type: 'bitmap', id: newId(), bitmapId: id, matrix: identity } : { type: 'instance', id: newId(), symbolId: id, matrix: identity })

  useEffect(() => {
    const canvas = preview.current!
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const item = (picked || pickedBitmap) && itemFor(pickedId!)
    const box = item && itemBounds(d, item)
    if (!item || !box) return
    const k = Math.min(1, (canvas.width - 8) / (box.w || 1), (canvas.height - 8) / (box.h || 1))
    ctx.translate(canvas.width / 2 - (box.x + box.w / 2) * k, canvas.height / 2 - (box.y + box.h / 2) * k)
    ctx.scale(k, k)
    drawItems(ctx, d, [item])
  }, [pickedId, d, overlayTick.value])

  const place = (id: string, at: { x: number; y: number }) => {
    if (wouldNest(d, id, loc.value.symbol)) return alert('A symbol cannot be placed inside itself.')
    if (!canEdit.value) return
    const instance = { ...itemFor(id), matrix: translation(at.x, at.y) }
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
  const remove = (id = pickedId) => {
    const sound = id ? d.sounds?.[id] : null
    if (sound) {
      const timelines = [...d.scenes.map((s) => s.timeline), ...Object.values(d.library).map((s) => s.timeline)]
      if (timelines.some((t) => t.layers.some((l) => l.keyframes.some((k) => k.sound?.id === sound.id)))) return alert(`"${sound.name}" is in use. Remove it from its frames first.`)
      const { [sound.id]: _, ...rest } = committed.value.sounds ?? {}
      return commit({ ...committed.value, sounds: rest })
    }
    const bitmap = id ? d.bitmaps?.[id] : null
    if (bitmap) {
      if (bitmapUses(d, bitmap.id)) return alert(`"${bitmap.name}" is in use. Delete it from the stage first.`)
      const { [bitmap.id]: _, ...rest } = committed.value.bitmaps ?? {}
      return commit({ ...committed.value, bitmaps: rest })
    }
    const picked = id ? d.library[id] : null
    if (!picked) return
    if (symbolUses(d, picked.id) || loc.value.symbol === picked.id || parents.value.some((p) => p.symbol === picked.id))
      return alert(`"${picked.name}" is in use. Delete its instances first.`)
    const { [picked.id]: _, ...library } = committed.value.library
    commit({ ...committed.value, library })
  }

  return (
    <div class="library">
      <div class="library-count">{syms.length + bitmaps.length + sounds.length} item{syms.length + bitmaps.length + sounds.length === 1 ? '' : 's'}</div>
      <canvas class="library-preview" ref={preview} width={200} height={90} />
      <div class="library-head"><span>Name</span><span>Kind</span></div>
      <ul class="list library-list">
        {syms.map((s) => (
          <li
            class={s.id === pickedId ? 'selected' : ''}
            onPointerDown={() => startDrag(s.id)}
            onDblClick={() => !s.component && editSymbol(s.id)}
            onContextMenu={(e) => (setPicked(s.id), showContext(e, s.component ? ['Delete'] : ['Edit', 'Duplicate...', 'Delete'], { Edit: () => editSymbol(s.id), 'Duplicate...': () => duplicateSymbol(s.id), Delete: () => remove(s.id) }))}
          >
            <Icon name="symbol" />
            <span class="tl-name">{s.name}</span>
            <span>{s.component ? 'Component' : kindNames[s.kind]}</span>
          </li>
        ))}
        {bitmaps.map((b) => (
          <li
            class={b.id === pickedId ? 'selected' : ''}
            onPointerDown={() => startDrag(b.id)}
            onDblClick={() => askBitmap(b.id)}
            onContextMenu={(e) => (setPicked(b.id), showContext(e, ['Properties...', 'Delete'], { 'Properties...': () => askBitmap(b.id), Delete: () => remove(b.id) }))}
          >
            <Icon name="bitmap" />
            <span class="tl-name">{b.name}</span>
            <span>Bitmap</span>
          </li>
        ))}
        {sounds.map((s) => (
          <li
            class={s.id === pickedId ? 'selected' : ''}
            title="Double-click to play"
            onPointerDown={() => setPicked(s.id)}
            onDblClick={() => new Audio(s.src).play().catch(() => {})}
            onContextMenu={(e) => (setPicked(s.id), showContext(e, ['Delete'], { Delete: () => remove(s.id) }))}
          >
            <Icon name="sound" />
            <span class="tl-name">{s.name}</span>
            <span>Sound</span>
          </li>
        ))}
      </ul>
      <div class="tl-foot">
        <button class="tl-btn" title="New Symbol" aria-label="New Symbol" onClick={actions['New Symbol...']}><Icon name="newLayer" /></button>
        <span class="spacer" />
        <button class="tl-btn" title="Delete" aria-label="Delete Symbol" disabled={!picked && !pickedBitmap && !d.sounds?.[pickedId!]} onClick={() => remove()}><Icon name="trash" /></button>
      </div>
    </div>
  )
}

// Scene panel (Modify > Scene..., Shift+F2): pick, rename (double-click), reorder (drag), add, duplicate, remove.
function Scenes() {
  const scenes = doc.value.scenes, cur = loc.value.scene
  const [renaming, setRenaming] = useState<number | null>(null)
  const rename = (i: number, name: string) => {
    setRenaming(null)
    if (name.trim() && name !== scenes[i].name) commit(renameScene(committed.value, i, name.trim()))
  }
  // Pointer drag rather than HTML drag-and-drop, so it works with touch.
  const startDrag = (from: number) => {
    const done = new AbortController()
    addEventListener('pointerup', (e) => {
      done.abort()
      const to = Number((document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-scene]') as HTMLElement | null)?.dataset.scene ?? from)
      if (to !== from) commit(moveScene(committed.value, from, to)), goScene(to)
    }, { signal: done.signal })
    addEventListener('pointercancel', () => done.abort(), { signal: done.signal })
  }
  return (
    <div class="library">
      <ul class="list library-list">
        {scenes.map((s, i) => (
          <li data-scene={i} class={i === cur ? 'selected' : ''} onPointerDown={() => startDrag(i)} onClick={() => i !== cur && goScene(i)} onDblClick={() => setRenaming(i)}>
            <Icon name="scene" />
            {renaming === i ? (
              <input
                class="field tl-name"
                aria-label="Scene name"
                value={s.name}
                ref={(el) => el?.focus()}
                onBlur={(e) => rename(i, e.currentTarget.value)}
                onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' && setRenaming(null))}
              />
            ) : (
              <span class="tl-name">{s.name}</span>
            )}
          </li>
        ))}
      </ul>
      <div class="tl-foot">
        <button class="tl-btn" title="Duplicate Scene" aria-label="Duplicate Scene" onClick={() => (commit(duplicateScene(committed.value, cur)), goScene(cur + 1))}><Icon name="duplicate" /></button>
        <button class="tl-btn" title="Add Scene" aria-label="Add Scene" onClick={insertScene}><Icon name="newLayer" /></button>
        <span class="spacer" />
        <button class="tl-btn" title="Delete Scene" aria-label="Delete Scene" disabled={scenes.length < 2} onClick={actions['Remove Scene']}><Icon name="trash" /></button>
      </div>
    </div>
  )
}

const toHex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
function hsl(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  return toHex([0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))))
}
function toHsl(hex: string) {
  const [r, g, b] = toRgb(hex).map((v) => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0
  const h = !d ? 0 : max === r ? 60 * (((g - b) / d + 6) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4)
  return { h, s, l }
}
/** Pointer position inside an element as 0..1 fractions, for the colour picker areas. */
const frac = (e: PointerEvent) => {
  const r = (e.currentTarget as Element).getBoundingClientRect()
  return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }
}
const dragOn = (fn: (e: PointerEvent) => void) => ({
  onPointerDown: (e: PointerEvent) => ((e.currentTarget as Element).setPointerCapture(e.pointerId), fn(e)),
  onPointerMove: (e: PointerEvent) => e.buttons && fn(e),
})

const gradientStop = signal(0) // which gradient pointer the Mixer is editing

// Color Mixer: edits the stroke or fill (whichever was used last). Fills can be Solid, Linear or Radial;
// for gradients the colour controls edit the selected pointer on the gradient bar.
function ColorMixer() {
  const which = activeColor.value
  const c = (which === 'stroke' ? strokeColor : fillColor).value
  const g = isGradient(c) ? c : null, bmp = isBitmapFill(c) ? c : null
  const at = g ? Math.min(gradientStop.value, g.stops.length - 1) : 0
  const cur = g ? g.stops[at].color : typeof c === 'string' ? c : null
  const bitmaps = Object.values(committed.value.bitmaps ?? {})
  const alpha = cur && cur.length === 9 ? parseInt(cur.slice(7), 16) / 255 : 1
  // picking a colour keeps the alpha already set; Alpha 100% is plain '#rrggbb'
  const withAlpha = (hex: string, a = alpha) => hex.slice(0, 7) + (a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0') : '')
  const setExact = (hex: string) => (g ? setColor('fill', { ...g, stops: g.stops.map((s, i) => (i === at ? { ...s, color: hex } : s)) }) : setColor(which, hex))
  const set = (hex: string) => setExact(withAlpha(hex))
  const setKind = (kind: string) => {
    if (kind === 'solid') return setColor('fill', cur ?? '#000000')
    if (kind === 'bitmap') return bitmaps[0] ? setColor('fill', { kind: 'bitmap', bitmapId: bitmaps[0].id, matrix: [1, 0, 0, 1, 0, 0] }) : alert('Import a bitmap first (File > Import to Library).')
    const stops = g?.stops ?? [{ at: 0, color: '#ffffff' }, { at: 1, color: cur ?? '#000000' }]
    gradientStop.value = 0
    setColor('fill', { kind: kind as 'linear' | 'radial', stops, matrix: g?.matrix ?? [1, 0, 0, 1, 0, 0] })
  }
  const rgb = cur ? toRgb(cur) : null
  const tone = cur ? toHsl(cur) : { h: 0, s: 0, l: 0.5 }
  // gradient bar: drag a pointer along to move it, down off the bar to remove it; tap the bar to add one
  const grabStop = (i: number) => (e: PointerEvent) => {
    e.stopPropagation()
    gradientStop.value = i
    const bar = (e.currentTarget as Element).parentElement!
    const r = bar.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      const now = fillColor.value
      if (!isGradient(now)) return
      const x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width))
      setColor('fill', { ...now, stops: now.stops.map((s, j) => (j === i ? { ...s, at: x } : s)) })
    }
    const up = (ev: PointerEvent) => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      const now = fillColor.value
      if (isGradient(now) && ev.clientY - r.bottom > 30 && now.stops.length > 2) {
        gradientStop.value = 0
        setColor('fill', { ...now, stops: now.stops.filter((_, j) => j !== i) })
      }
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  const addStop = (e: PointerEvent) => {
    if (!g || g.stops.length >= 16) return
    gradientStop.value = g.stops.length
    setColor('fill', { ...g, stops: [...g.stops, { at: frac(e).x, color: cur ?? '#000000' }] })
  }
  return (
    <div class="mixer">
      <div class="mixer-top">
        <div class="mixer-colors">
          <ColorButton which="stroke" icon="pencil" />
          <ColorButton which="fill" icon="paintBucket" />
        </div>
        <select class="field" aria-label="Fill style" disabled={which === 'stroke'} value={bmp ? 'bitmap' : g?.kind ?? 'solid'} onChange={(e) => setKind(e.currentTarget.value)}>
          <option value="solid">Solid</option>
          <option value="linear">Linear</option>
          <option value="radial">Radial</option>
          <option value="bitmap">Bitmap</option>
        </select>
        <div class="mixer-rgb">
          {['R', 'G', 'B'].map((k, i) => (
            <label>{k}: <input class="field" aria-label={k} value={rgb?.[i] ?? ''} size={4} disabled={!rgb}
              onChange={(e) => rgb && set(toHex(rgb.map((v, j) => (j === i ? +e.currentTarget.value || 0 : v))))} /></label>
          ))}
          <label>Alpha: <input class="field" aria-label="Alpha" value={Math.round(alpha * 100) + '%'} size={4} disabled={!cur}
            onChange={(e) => cur && setExact(withAlpha(cur, Math.max(0, Math.min(100, parseFloat(e.currentTarget.value) || 0)) / 100))} /></label>
        </div>
      </div>
      <div class="mixer-pick">
        <div class="mixer-hue" {...dragOn((e) => { const f = frac(e); set(hsl(f.x * 360, 1 - f.y, 0.5)) })} />
        <div class="mixer-bright" {...dragOn((e) => set(hsl(tone.h, tone.s, 1 - frac(e).y)))} />
      </div>
      {g && (
        <div class="mixer-gradient" style={`background:${fillCss({ ...g, kind: 'linear' })}`} onPointerDown={addStop}>
          {g.stops.map((s, i) => (
            <i class={'mixer-stop' + (i === at ? ' active' : '')} style={`left:${s.at * 100}%;--c:${s.color}`} onPointerDown={grabStop(i)} />
          ))}
        </div>
      )}
      {bmp && (
        <div class="mixer-bitmaps" role="listbox" aria-label="Bitmaps">
          {bitmaps.map((b) => (
            <img src={b.src} alt={b.name} title={b.name} role="option" aria-selected={b.id === bmp.bitmapId} class={b.id === bmp.bitmapId ? 'selected' : ''}
              onClick={() => setColor('fill', { kind: 'bitmap', bitmapId: b.id, matrix: [1, 0, 0, 1, 0, 0] })} />
          ))}
        </div>
      )}
      <input class="field" aria-label="Hex colour" value={cur?.toUpperCase() ?? ''} size={8}
        onChange={(e) => { const v = e.currentTarget.value.trim(); /^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) ? setExact(((v[0] === '#' ? v : '#' + v).toLowerCase() + 'ff').slice(0, 9).replace(/ff$/, '')) : (e.currentTarget.value = cur?.toUpperCase() ?? '') }} />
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

// Components (Ctrl+F7): drag one onto the stage, or double-click to put it in the middle. Its symbol joins
// the Library the first time, as in Flash.
function placeComponent(type: ComponentType, at: Point | null) {
  if (!at || !canEdit.value) return
  const d = committed.value, sym = d.library['component-' + type] ?? componentSymbol(type)
  const size = componentSize[type]
  const inst: Instance = { type: 'instance', id: newId(), symbolId: sym.id, matrix: translation(at.x - size.w / 2, at.y - size.h / 2) }
  commit(setItems({ ...d, library: { ...d.library, [sym.id]: sym } }, loc.value, [...baseItems.value, inst]))
  selection.value = new Set([inst.id])
  tool.value = 'arrow'
}
function Components() {
  const drag = (type: ComponentType) => {
    const done = new AbortController()
    addEventListener('pointerup', (e) => (done.abort(), placeComponent(type, clientToLocal(e.clientX, e.clientY))), { signal: done.signal })
    addEventListener('pointercancel', () => done.abort(), { signal: done.signal })
  }
  return (
    <ul class="list components-list">
      {componentTypes.map((c) => (
        <li onPointerDown={() => drag(c)} onDblClick={() => placeComponent(c, viewCentre())} title="Drag onto the stage, or double-click"><Icon name="symbol" /> {c}</li>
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

// Actions: the script on the selected button instance, else on the current keyframe (Expert mode only).
const selectedButton = () => {
  const picked = baseItems.value.filter((i) => selection.value.has(i.id))
  return picked.length === 1 && picked[0].type === 'instance' && committed.value.library[picked[0].symbolId]?.kind === 'button' ? picked[0] : null
}
function Actions() {
  const inst = selectedButton()
  const k = inst ? null : keyframeAt(layers.value[loc.value.layer], loc.value.frame)
  const src = (inst ? inst.script : k?.script) ?? ''
  const target = inst ? 'b' + inst.id : `f${loc.value.scene}/${loc.value.symbol}/${loc.value.layer}/${k?.index}`
  const [draft, setDraft] = useState({ target, text: src })
  const text = draft.target === target ? draft.text : src
  let error = ''
  try {
    const s = parseScript(text)
    if (inst && s.calls.length) error = 'Button actions go inside on (release) { ... }'
    if (!inst && s.handlers.length) error = 'on (...) handlers go on a button instance, not a frame'
  } catch (e) {
    error = (e as Error).message
  }
  const save = (t: string) => {
    if (t === src) return
    if (inst) editItems(baseItems.value.map((i) => (i !== inst ? i : t ? { ...inst, script: t } : (({ script: _, ...rest }) => rest)(inst))), true)
    else if (k) commit(setScript(committed.value, { ...loc.value, frame: k.index }, t))
  }
  return (
    <div class="actions">
      <div class="actions-for">{inst ? 'Actions for the selected button' : k ? `Actions for frame ${k.index + 1} of ${layers.value[loc.value.layer].name}` : 'Current selection cannot have actions applied to it.'}</div>
      <textarea class="field" spellcheck={false} aria-label="Actions" disabled={!inst && !k} value={text}
        placeholder={inst ? 'on (release) {\n  gotoAndPlay(1);\n}' : 'stop();'}
        onInput={(e) => setDraft({ target, text: e.currentTarget.value })}
        onChange={(e) => save(e.currentTarget.value.trim())} />
      <div class={'actions-check' + (error ? ' bad' : '')}>{error || (text.trim() ? 'No errors.' : 'stop() play() gotoAndPlay() gotoAndStop() nextFrame() prevFrame() nextScene() prevScene() getURL()')}</div>
    </div>
  )
}

export type PanelDef = { id: string; title: string; tab: string; open: boolean; body: () => ComponentChildren }

export const bottomPanels: PanelDef[] = [
  { id: 'actions', get title() { return selectedButton() ? 'Actions - Button' : 'Actions - Frame' }, tab: 'Actions', open: false, body: Actions },
  { id: 'props', title: 'Properties', tab: 'Properties', open: true, body: Properties },
]
export const sidePanels: PanelDef[] = [
  { id: 'mixer', title: 'Color Mixer', tab: 'Mixer', open: true, body: ColorMixer },
  { id: 'swatches', title: 'Color Swatches', tab: 'Swatches', open: true, body: Swatches },
  { id: 'library', title: 'Library - Untitled-1', tab: 'Library', open: true, body: Library },
  { id: 'components', title: 'Components', tab: 'Components', open: false, body: Components },
  { id: 'answers', title: 'Answers', tab: 'Answers', open: false, body: Answers },
  { id: 'scene', title: 'Scene', tab: 'Scene', open: false, body: Scenes },
]
