// Window > Common Libraries: ready-made Buttons (each with Up, Over, Down and Hit frames) and Sounds,
// all made here by code (none is Macromedia's). Add one to the document's Library, or place a button.
import { signal } from '@preact/signals'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ovalCmds, rectCmds } from '../core/geom'
import { translation } from '../core/matrix'
import { newId, setItems, type Cmd, type Item, type Keyframe, type Sound, type Sym } from '../core/model'
import { drawItems } from '../core/render'
import type { Fill } from '../core/fill'
import { baseItems, canEdit, commit, committed, loc, selection, tool } from './state'
import { viewCentre } from './Stage'

type Which = 'Buttons' | 'Sounds'
const open = signal<Which | null>(null)
export const commonLibraries: Which[] = ['Buttons', 'Sounds']
export const askCommonLibrary = (w: Which) => (open.value = w)

// Buttons: a shape per state; Over is lighter, Down darker and nudged, Hit the plain outline.
const shade = (hex: string, k: number) =>
  '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('')
const shape = (cmds: Cmd[], fill: Fill, stroke = true): Item => ({
  type: 'shape', id: newId(), paths: [{ id: newId(), cmds, fill, ...(stroke && { stroke: { color: '#333333', width: 1 } }) }],
})
const glossy = (c: string) => ({ kind: 'radial' as const, stops: [{ at: 0, color: shade(c, 1.6) }, { at: 1, color: c }], matrix: [40, 0, 0, 40, 30, 6] as [number, number, number, number, number, number] })
function button(name: string, outline: (dx: number) => Cmd[], color: string): Sym {
  const frame = (i: number, items: Item[]): Keyframe => ({ index: i, duration: 1, items })
  return {
    id: newId(), name, kind: 'button',
    timeline: { layers: [{ name: 'Layer 1', visible: true, locked: false, outline: false, kind: 'normal', keyframes: [
      frame(0, [shape(outline(0), glossy(color))]),
      frame(1, [shape(outline(0), glossy(shade(color, 1.25)))]),
      frame(2, [shape(outline(1), glossy(shade(color, 0.75)))]),
      frame(3, [shape(outline(0), '#000000', false)]),
    ] }] },
  }
}
const oval = (dx: number) => ovalCmds({ x: dx, y: dx }, { x: 60 + dx, y: 24 + dx })
const pill = (dx: number) => rectCmds({ x: dx, y: dx }, { x: 80 + dx, y: 22 + dx })
const arrowCmds = (left: boolean) => (dx: number): Cmd[] => (left
  ? [['M', 30 + dx, dx], ['L', 30 + dx, 30 + dx], ['L', dx, 15 + dx], ['Z']]
  : [['M', dx, dx], ['L', dx, 30 + dx], ['L', 30 + dx, 15 + dx], ['Z']])
function makeButtons(): Sym[] {
  return [
    ...[['Red', '#cc2222'], ['Green', '#229933'], ['Blue', '#2255cc'], ['Grey', '#888888']].map(([n, c]) => button(`Oval Button - ${n}`, oval, c)),
    ...[['Orange', '#e07b10'], ['Purple', '#7744aa']].map(([n, c]) => button(`Bar Button - ${n}`, pill, c)),
    button('Arrow - Left', arrowCmds(true), '#2255cc'),
    button('Arrow - Right', arrowCmds(false), '#2255cc'),
  ]
}

// Sounds: short mono 16-bit WAVs, synthesised.
function wav(seconds: number, sample: (t: number) => number, rate = 22050) {
  const n = Math.round(seconds * rate), b = new DataView(new ArrayBuffer(44 + n * 2))
  const str = (o: number, s: string) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'), b.setUint32(4, 36 + n * 2, true), str(8, 'WAVEfmt '), b.setUint32(16, 16, true), b.setUint16(20, 1, true), b.setUint16(22, 1, true)
  b.setUint32(24, rate, true), b.setUint32(28, rate * 2, true), b.setUint16(32, 2, true), b.setUint16(34, 16, true), str(36, 'data'), b.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample(i / rate))) * 30000, true)
  let bin = ''
  new Uint8Array(b.buffer).forEach((x) => (bin += String.fromCharCode(x)))
  return 'data:audio/wav;base64,' + btoa(bin)
}
let seed = 1
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
const tau = Math.PI * 2
function makeSounds(): Sound[] {
  const s = (name: string, src: string): Sound => ({ id: newId(), name, src })
  return [
    s('Click', wav(0.03, (t) => noise() * Math.exp(-t * 200))),
    s('Beep', wav(0.15, (t) => Math.sin(tau * 880 * t) * 0.6 * Math.min(1, (0.15 - t) * 50))),
    s('Pop', wav(0.12, (t) => Math.sin(tau * (600 - 3000 * t) * t) * Math.exp(-t * 30))),
    s('Chime', wav(1.2, (t) => (Math.sin(tau * 1046.5 * t) + 0.6 * Math.sin(tau * 1568 * t)) * 0.4 * Math.exp(-t * 3))),
    s('Whoosh', wav(0.6, (t) => noise() * Math.sin((Math.PI * t) / 0.6) * 0.5)),
    s('Alert', wav(0.5, (t) => Math.sign(Math.sin(tau * (t < 0.25 ? 660 : 520) * t)) * 0.25)),
  ]
}

export function CommonLibraryDialog() {
  const which = open.value
  if (!which) return null
  return <Lib key={which} which={which} />
}
function Lib({ which }: { which: Which }) {
  const [syms] = useState(() => (which === 'Buttons' ? makeButtons() : []))
  const [sounds] = useState(() => (which === 'Sounds' ? makeSounds() : []))
  const [picked, setPicked] = useState(0)
  const preview = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = preview.current, sym = syms[picked]
    if (!c) return
    const g = c.getContext('2d')!
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    if (sym) (g.translate(c.width / 2 - 40, c.height / 2 - 15), drawItems(g, committed.value, sym.timeline.layers[0].keyframes[0].items))
  }, [picked])
  const close = () => (open.value = null)
  const add = (place: boolean) => {
    let d = committed.value
    if (which === 'Sounds') {
      const s = sounds[picked]
      return commit({ ...d, sounds: { ...d.sounds, [s.id]: { ...s, id: newId() } } })
    }
    const sym = { ...syms[picked], id: newId() }
    d = { ...d, library: { ...d.library, [sym.id]: sym } }
    const at = place && canEdit.value ? viewCentre() : null
    if (at) {
      const inst: Item = { type: 'instance', id: newId(), symbolId: sym.id, matrix: translation(at.x - 30, at.y - 12) }
      d = setItems(d, loc.value, [...baseItems.value, inst])
      commit(d)
      selection.value = new Set([inst.id])
      tool.value = 'arrow'
    } else commit(d)
  }
  const names = which === 'Buttons' ? syms.map((s) => s.name) : sounds.map((s) => s.name)
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label={`Library - ${which}`} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
      <div class="dialog common-library">
        <div class="titlebar">
          <span>Library - {which}</span>
          <span class="spacer" />
          <i class="wbtn" role="button" aria-label="Close" onClick={close}>×</i>
        </div>
        <div class="publish-body publish-col">
          {which === 'Buttons' && <canvas class="library-preview" ref={preview} width={200} height={70} />}
          <ul class="list library-list" role="listbox">
            {names.map((n, i) => (
              <li class={i === picked ? 'selected' : ''} role="option" aria-selected={i === picked} onClick={() => (setPicked(i), which === 'Sounds' && new Audio(sounds[i].src).play().catch(() => {}))}
                onDblClick={() => add(which === 'Buttons')}>{n}</li>
            ))}
          </ul>
          <p class="hint">{which === 'Sounds' ? 'Click to hear one.' : 'Each has Up, Over, Down and Hit frames.'} Double-click to {which === 'Buttons' ? 'place it on the stage' : 'add it to your Library'}.</p>
          <div class="dialog-buttons">
            {which === 'Buttons' && <button class="btn" onClick={() => add(true)}>Place</button>}
            <button class="btn" onClick={() => add(false)}>Add to Library</button>
            <button class="btn" onClick={close}>Close</button>
          </div>
        </div>
      </div>
    </div>
  )
}
