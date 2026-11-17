import type { ComponentChildren } from 'preact'
import { bounds, union } from '../core/geom'
import { ColorButton, swatches } from './ColorButton'
import { Icon } from './icons'
import { activeColor, commit, committed, doc, fillColor, paths, selection, setColor, setStrokeWidth, strokeColor, strokeWidth, tool } from './state'

// Static shells of the docked panels. Each becomes live in the milestone that needs it.

const drawingTools: Record<string, string> = { line: 'Line', oval: 'Oval', rect: 'Rectangle', pencil: 'Pencil' }
const n = (v: number) => String(Math.round(v * 10) / 10)

// Context-sensitive, like the original: document, drawing tool, or selected shape.
function Properties() {
  const sel = paths.value.filter((p) => selection.value.has(p.id))
  const toolName = drawingTools[tool.value]
  if (!sel.length && !toolName) {
    const d = doc.value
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
  const box = sel.length ? sel.map((p) => bounds(p.cmds)).reduce(union) : null
  const showFill = sel.length ? sel.some((p) => p.fill) : tool.value === 'oval' || tool.value === 'rect'
  return (
    <div class="props">
      <div class="props-item">
        <Icon name={sel.length ? 'symbol' : 'pencil'} />
        <div><b>{sel.length ? 'Shape' : toolName}</b><br />{sel.length ? '' : 'Tool'}</div>
      </div>
      <div class="props-fields shape">
        <ColorButton which="stroke" icon="pencil" />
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
        {showFill ? <ColorButton which="fill" icon="paintBucket" /> : <span />}
        <span />
        {box && ['W', 'H', 'X', 'Y'].map((k, i) => (
          <label>{k}: <input class="field" value={n([box.w, box.h, box.x, box.y][i])} size={6} readOnly /></label>
        ))}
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
  { id: 'components', title: 'Components', tab: 'Components', open: false, body: Components },
  { id: 'answers', title: 'Answers', tab: 'Answers', open: false, body: Answers },
]
