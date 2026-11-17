import type { ComponentChildren } from 'preact'
import { Icon } from './icons'

// Static shells of the docked panels. Each becomes live in the milestone that needs it.

function Properties() {
  return (
    <div class="props">
      <div class="props-item">
        <Icon name="doc" />
        <div>
          <b>Document</b>
          <br />
          Untitled-1
        </div>
      </div>
      <div class="props-fields">
        <label>Size:</label>
        <button class="btn">550 x 400 pixels</button>
        <label>Background:</label>
        <span class="swatch" style="background:#fff" />
        <label>Frame Rate:</label>
        <span><input class="field" value="12" size={3} readOnly /> fps</span>
        <label>Publish:</label>
        <button class="btn">Fish Player 6</button>
      </div>
    </div>
  )
}

function ColorMixer() {
  return (
    <div class="mixer">
      <div class="mixer-top">
        <div class="mixer-colors">
          <div class="color-row"><Icon name="pencil" /><span class="swatch" style="background:#000" /></div>
          <div class="color-row"><Icon name="paintBucket" /><span class="swatch" style="background:#fff" /></div>
        </div>
        <select class="field" disabled><option>Solid</option></select>
        <div class="mixer-rgb">
          {['R', 'G', 'B', 'Alpha'].map((c) => (
            <label>{c}: <input class="field" value={c === 'Alpha' ? '100%' : '255'} size={4} readOnly /></label>
          ))}
        </div>
      </div>
      <div class="mixer-pick">
        <div class="mixer-hue" />
        <div class="mixer-bright" />
      </div>
      <input class="field" value="#FFFFFF" size={8} readOnly />
    </div>
  )
}

// Web-safe 216 laid out in six 6x6 blocks, plus a column of greys and primaries, as in Flash.
const hex = (n: number) => (n * 0x33).toString(16).padStart(2, '0')
const side = ['#000', '#333', '#666', '#999', '#ccc', '#fff', '#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f']
const swatches = Array.from({ length: 12 }, (_, row) => [
  side[row],
  ...Array.from({ length: 18 }, (_, col) => {
    const block = Math.floor(col / 6) + 3 * Math.floor(row / 6)
    return '#' + hex(block) + hex(col % 6) + hex(row % 6)
  }),
]).flat()

function Swatches() {
  return (
    <div class="swatches">
      {swatches.map((c) => <i style={`background:${c}`} />)}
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
  { id: 'components', title: 'Components', tab: 'Components', open: false, body: Components },
  { id: 'answers', title: 'Answers', tab: 'Answers', open: false, body: Answers },
]
